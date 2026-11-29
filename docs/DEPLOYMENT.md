# Deploying CodeNest to Cloudflare

CodeNest is one Cloudflare Worker (`edge/worker.mjs`) that serves the built SPA (`client/dist`) and the API, with D1 and Durable Objects as storage. The project targets the **Free plan with $0 additional spending**: never enable a paid plan, billing trial, paid API, purchased domain or automatic upgrade. Exhausting a free quota returns errors; it does not authorise an upgrade.

For architecture and local development see the root [README](../README.md).

## 1. Cloudflare resources

`wrangler.jsonc` binds:

| Binding | Type | Purpose |
| --- | --- | --- |
| `ASSETS` | Workers Static Assets (`client/dist`, SPA fallback, Worker runs first for `/api/*`) | React app |
| `DB` | D1 database `codenest-private`, migrations in `edge/private-migrations` | Accounts, sessions, memberships, progress |
| `PRIVATE_ROOMS` | Durable Object `PrivateRoom` | Live rooms |
| `PASSWORDS` | Durable Object `PasswordBox` | Argon2id outside the 10 ms Worker CPU budget |
| `GATE` | Durable Object `Gate` | Rate-limit counters |
| `ROOMS` | Durable Object `Room` | Retired guest rooms. Kept only because removing a class needs a `deleted_classes` migration that destroys its data |

The `account_id` and D1 `database_id` in `wrangler.jsonc` belong to the original deployment. **If you deploy your own copy, create your own D1 database (`wrangler d1 create codenest-private`) and replace both values.** `scripts/deploy-guard.mjs` refuses to deploy if `account_id` differs from the account recorded in the deployment evidence.

## 2. Secrets

Required Worker secrets: `DATA_ENCRYPTION_KEY`, `IDENTITY_INDEX_KEY`. Optional: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"   # run twice, one value per key
npx wrangler secret put DATA_ENCRYPTION_KEY
npx wrangler secret put IDENTITY_INDEX_KEY
```

* Use independent random production keys; never reuse the values in `.dev.vars`.
* Keep a secure backup outside the database. Lost keys make encrypted account fields unrecoverable; do not change them on a populated database without a migration plan.
* Never print secrets or commit them.

### Google sign-in (optional)

Create a *Web application* OAuth client with these redirect URIs (replace the host with your Worker URL):

* `https://<your-worker>.workers.dev/api/v2/auth/google/callback`
* `http://localhost:8787/api/v2/auth/google/callback`

Request only the `openid`, `email` and `profile` scopes, and publish a privacy page URL (`/privacy` is built in). New Google accounts must be Gmail or Google Workspace addresses.

## 3. Release gate

1. Build and verify: `npm ci`, `npm run build`, `npm run check`, `npm run test:unit`, `npx wrangler deploy --dry-run --outdir dist-worker`.
2. Run the browser suites against a local Worker (`tests/e2e/private.spec.mjs`, `tests/e2e/private-security.spec.mjs`, the runner harness) and a real-device AI run (`scripts/validate-private-ai.mjs`).
3. Verify Google onboarding and password signup/login.
4. Back up D1 (`wrangler d1 export`) and note its Time Travel bookmark **before** applying any migration to an existing database. Migration `0003` deletes earlier progress and room memberships by design.
5. Record the outcome of every check in the git-ignored `deployment-evidence.local.json`, including the `sourceHash` from `scripts/source-fingerprint.mjs`. The named checks required by `scripts/deploy-guard.mjs` are mandatory; never mark an unrun check as passed.
6. Set secrets, apply migrations (`npx wrangler d1 migrations apply DB --remote`), then `npm run deploy`.
7. After deploying, check `/api/health`, the privacy page, HTTPS headers, sign-up, three real sessions editing one room, reconnect, permissions, Python and the unsupported-AI path.

Any change to the source after testing changes the fingerprint and requires refreshed evidence.

## 4. Local AI model assets

The pinned manifest is `client/src/ai/model-manifest.json` (Qwen2.5-Coder-0.5B-Instruct q4f16 from Hugging Face plus the MLC WebGPU library from GitHub, 289,982,567 bytes in total, ≈ 945 MB GPU memory, ≈ 420 MB browser storage). Files are downloaded by the visitor's browser only after consent, in resumable 8 MiB ranges, and verified by SHA-256. `client/public/_headers` allows those hosts in the CSP (`connect-src`). Regenerate the manifest with `node scripts/prepare-ai-manifest.mjs` if you change the model; this also needs the matching `MODEL_IDS` handling in `client/src/ai/ai.js`.

## 5. Free-plan allocations (checked 13 Sep 2026)

| Service | Free allocation |
| --- | --- |
| Workers | 100,000 dynamic requests/day; 10 ms CPU per invocation; 128 MB memory |
| Static assets | Unlimited requests; 20,000 files/version; 25 MiB/file |
| SQLite Durable Objects | 100,000 metered requests/day; 13,000 GB-s/day; 5 M rows read/day; 100,000 rows written/day; 5 GB storage |
| D1 | 5 M rows read/day; 100,000 rows written/day; 5 GB account, 500 MB per database; Time Travel 7 days |

Quotas are shared with other projects in the account. Incoming WebSocket messages are metered at 20:1. Re-check Cloudflare's current limits before relying on these figures.

Application caps in code: 1,000 accounts total and 100 new per day; 1,000 auth attempts/day, 30 per IP per hour and 10 per email per 15 minutes; 5,000 rooms total, 200 per day and 50 per account per day; 40 saved rooms per account; 15,000 shared saves per day; 5,000 progress saves per day and 300 per account per hour. Each room: 3 active and at most 12 historical members, one `main.py` (12,000 characters), a room-record ceiling of 1.8 million JSON characters.

## 6. Recovery and rollback

* D1 export does not include Durable Object room data or Worker secrets.
* Rehearse restores into separate local storage; never overwrite real learner data as a test.
* A code rollback must use the matching recorded code, bindings and secrets; it is not a database rollback.
* There is no self-service account deletion or server-side room restore yet.
