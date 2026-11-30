# CodeNest deployment runbook

Operational guide for deploying CodeNest to Cloudflare Workers. For what the system is and how it
works, read the [README](../README.md); for local development, see its
[installation section](../README.md#installation-and-local-setup).

> **Note.** Set `account_id` and the D1 `database_id` in `wrangler.jsonc` to your own Cloudflare
> values before deploying (see [Prerequisites](#prerequisites)). Never put tokens or keys in
> documentation.

## Architecture being deployed

| Piece | Cloudflare product | Binding / name |
| --- | --- | --- |
| Worker entry point | Workers | `edge/worker.mjs` |
| React/Vite build | Workers Static Assets | `ASSETS`, directory `client/dist`, SPA fallback, `/api/*` runs the Worker first |
| Accounts, sessions, memberships, progress | D1 (SQLite) | `DB`, migrations in `edge/private-migrations` |
| Live rooms (Yjs state, members, tasks, reports) | Durable Object `PrivateRoom` | `PRIVATE_ROOMS` |
| Argon2id password verification | Durable Object `PasswordBox` | `PASSWORDS` |
| Rate-limit and quota counters | Durable Object `Gate` | `GATE` |
| Retired guest rooms | Durable Object `Room` | `ROOMS` (kept only so the declared Durable Object migration history stays valid) |

`Gate` and `Room` are defined in `edge/worker.mjs`. Do not delete a Durable Object class without
adding a `deleted_classes` entry to a new migration in `wrangler.jsonc`, otherwise deployment fails or
data is orphaned.

## Prerequisites

- Node.js 22.12 or newer (required by Wrangler 4 and Vite) and the repository dependencies (`npm ci`).
- A Cloudflare account on the plan you intend to use, and `npx wrangler login` completed.
- A D1 database. Create one and put its ID in `wrangler.jsonc`:

  ```sh
  npx wrangler d1 create codenest-private
  ```

- Your account ID in `wrangler.jsonc` (`account_id`). `scripts/deploy-guard.mjs` refuses to deploy
  if it does not match the account recorded in the deployment evidence.
- Optional, for Google sign-in: a Google Cloud OAuth *Web application* client with the redirect URI
  `https://<your-worker-host>/api/v2/auth/google/callback`. CodeNest requests only the `openid`,
  `email` and `profile` scopes. Email/password sign-up works without Google.

## Secrets

Production secrets live in Cloudflare, never in Git, D1 or `wrangler.jsonc`.

```sh
npx wrangler secret put DATA_ENCRYPTION_KEY
npx wrangler secret put IDENTITY_INDEX_KEY
npx wrangler secret put GOOGLE_CLIENT_ID        # optional
npx wrangler secret put GOOGLE_CLIENT_SECRET    # optional
```

- Generate each key independently as 256 random bits, base64url-encoded (43 characters). Do not
  reuse the keys in your local `.dev.vars`.
- Keep a secure backup outside the database. **If `DATA_ENCRYPTION_KEY` or `IDENTITY_INDEX_KEY` is
  lost, encrypted account fields and the email/Google lookup indexes cannot be recovered.** Do not
  rotate either key on a populated database without a migration plan.

## Release procedure

1. **Build and validate**

   ```sh
   npm ci
   npm run build          # prepares Pyodide assets, then builds client/dist
   npm run check          # static source checks
   ```

   Also run `npm run lint`, `npm run format:check` and the automated tests described in the README's
   [testing section](../README.md#10-running-the-application) against a local Worker (`npm run dev`).

2. **Back up D1 before any schema change.** Export the database privately and note its Time Travel
   bookmark. D1 export does not include Durable Object rooms or Worker secrets. Rehearse restores
   in separate local storage, never over real learner data.

3. **Apply migrations**

   ```sh
   npx wrangler d1 migrations apply DB --remote
   ```

   Migration `0003_remove_workspace_vault.sql` is destructive by design: it deletes saved progress
   and room memberships created under the former client-side-encrypted workspace format, drops the
   vault columns, and queues the old room IDs for lazy cleanup. Accounts are preserved. Only apply
   it deliberately.

4. **Record deployment evidence.** `npm run deploy` runs `scripts/deploy-guard.mjs`, which requires a
   git-ignored `deployment-evidence.local.json` containing:

   - `sourceHash`: must equal the current value of `sourceFingerprint()` from
     `scripts/source-fingerprint.mjs`. Any change to source, tests, scripts or configuration
     invalidates earlier evidence, so test results must be refreshed after the last edit.
   - `cloudflarePlan: "Free"`, `additionalServiceSpending: 0` and `accountId` matching `wrangler.jsonc`.
     The guard enforces deployment to a verified Free-plan account with no paid upgrade; adapt it
     deliberately if your policy differs.
   - `tests`: each of `productionBuild`, `threeLearners`, `concurrentEdits`, `offlineReconnect`,
     `permissions`, `pythonIsolation`, `curriculum`, `unsupportedAI`, `browserCompatibility`,
     `googleOnboarding`, `passwordSignup`, `workspaceReset`, `privateProgress`, `mfaRecovery`,
     `sessionRevocation`, `localAI`, `generatedTasks` and `frozenEvaluation` set to `"passed"`.
     Record a check as passed only after running it. `offlineReconnect` has no automated test in the
     current suite; verify it by hand (drop the network in a room, keep typing, reconnect) before recording it.

5. **Deploy**

   ```sh
   npm run deploy
   ```

6. **Verify the live site.** Account creation and sign-in, room creation and invitation, three
   simultaneous learners, reconnect after a dropped connection, host-only controls, Python
   execution, the unsupported-AI path, `/privacy`, and the HTTPS security headers
   (HSTS, CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy`) on both pages and `/api/*`
   responses. Record the returned Worker version.

## Configuration variables

`wrangler.jsonc` `vars` (not secret):

| Variable | Purpose |
| --- | --- |
| `RELEASE` | Release identifier returned by `/api/health` and `/api/v2/auth/config`. It is informational; every `/api/*` path outside `/api/v2/` and `/api/health` answers `410` regardless of its value. |

## Built-in application limits

These are enforced in code (`edge/accounts.mjs`, `edge/private-api.mjs`, `edge/room.mjs`,
client modules). They exist to keep a free-tier deployment inside its quotas.

| Limit | Value |
| --- | --- |
| Accounts | 1,000 total; 100 created per day; passwords are 8 to 128 characters |
| Authentication attempts | 1,000/day overall; 30 per IP per hour; per-email throttling |
| Rooms | 5,000 total; 200/day overall; 50 created per account per day; 40 saved rooms per account |
| Members per room | 3 active |
| Progress saves | 5,000/day overall; 300 per account per hour |
| Shared file | One file (`main.py`), 12,000 characters |
| Python run | 30,000 characters; 5 s execution; 32 KB / 200 output messages |
| Local AI review | 6,000 characters of code |

## Cloudflare Free-plan allocations

Recorded from Cloudflare's documentation on **13 September 2026**. They change; re-check the linked
pages before relying on them.

| Service | Free allocation |
| --- | --- |
| Workers | 100,000 dynamic requests/day; 10 ms CPU/invocation; 128 MB memory |
| Static assets | Unlimited asset requests; 20,000 files/version; 25 MiB/file |
| SQLite Durable Objects | 100,000 requests/day; 13,000 GB-s/day; 5 million rows read/day; 100,000 rows written/day |
| D1 | 5 million rows read/day; 100,000 rows written/day; 5 GB account storage; 500 MB/database |

Sources: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/),
[static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/),
[Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/),
[Durable Objects limits](https://developers.cloudflare.com/durable-objects/platform/limits/),
[D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/),
[D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

Quotas are shared with other projects on the account. Incoming WebSocket messages are metered at
20:1; outgoing messages are free. Exhausting a free quota produces errors; it does not and must not
trigger a paid upgrade.

## Rollback and recovery

- A rollback redeploys earlier code; it does **not** roll back D1 or Durable Object data. Roll back
  only to code whose migrations, bindings and secrets match the current database.
- Schema changes are forward-only. Plan and rehearse a restore from a D1 export before changing a
  populated schema.
- There is no self-service account deletion and no administrative room-restore interface.
