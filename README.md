# CodeNest

**A shared Python practice room where learners code together and get help from an AI tutor that runs on their own device.**

CodeNest 1.2 is a browser-based collaborative Python learning environment. Up to three signed-in learners share one Python file in real time, run it in an isolated in-browser Python runtime, work through reviewed debugging missions, and can optionally enable a small language model that runs locally in the browser through WebGPU to give hints, generate practice challenges and review submissions.

> This document describes the implementation in this repository. Features that are not implemented
> (for example retrieval-augmented generation) are listed explicitly in
> [Feature status](#feature-status) and [Limitations](#12-limitations-and-future-improvements).

## Table of contents

1. [Project introduction](#1-project-introduction)
2. [Features](#2-features)
3. [Technology stack](#3-technology-stack)
4. [System architecture](#4-system-architecture)
5. [Repository structure](#5-repository-structure)
6. [Module reference](#6-module-reference)
7. [Application workflow](#7-application-workflow)
8. [Installation and local setup](#8-installation-and-local-setup)
9. [Environment variables](#9-environment-variables)
10. [Running the application](#10-running-the-application)
11. [Data flow and API reference](#11-data-flow-and-api-reference)
12. [Limitations and future improvements](#12-limitations-and-future-improvements)
13. [Contributing](#13-contributing)
14. [License](#14-license)

---

## 1. Project introduction

### Overview

CodeNest combines three things that are usually separate tools:

- a **real-time shared editor** (Yjs CRDT documents, live cursors, a three-learner room limit),
- a **sandboxed Python runner** (Pyodide in a Web Worker inside a sandboxed iframe, with no network and no access to application storage), and
- an **optional on-device AI tutor** (a quantised Qwen2.5-Coder 0.5B model executed with WebLLM on WebGPU) that never sends code to a server.

Accounts, room membership and progress are stored in Cloudflare D1. Live room state is held in Cloudflare Durable Objects. The whole application is a single Cloudflare Worker that also serves the built React single-page app.

### Purpose and objectives

- Let small groups practise Python together with a shared, always-saved file.
- Teach debugging and code reading through ten reviewed missions that work without any AI.
- Offer AI help (hints, generated challenges, review) without server-side inference and without sending code to an AI provider.
- Keep the service small enough to run inside Cloudflare Free-plan quotas.

### Problem statement

Learners who practise together usually need a shared editor, a safe way to run untrusted beginner code, and feedback, and each of those normally means accounts on several services or sending code to a hosted AI. CodeNest provides all three in one place and keeps AI inference on the learner's own machine.

### Target users

- Learners practising Python in groups of up to three.
- A room **host** (the creator) who invites learners and runs timed challenges.
- Developers maintaining or extending the project.

### Main advantages

- **Private AI.** Model weights are downloaded into the browser; prompts and code stay on the device (see [`/privacy`](client/src/pages/PrivacyPage.jsx) in the app for the exact data statement).
- **Works without AI.** Collaboration, the Python runner, ten missions and reviewed hints do not need the model.
- **Isolated execution.** Learner code runs in a sandboxed iframe and worker with a character limit, a 5-second execution limit and capped output.
- **Verified AI output.** Generated challenges are only shared after their reference solution passes the generated tests in the Python runner; reports are built from measured test results rather than model prose.
- **Single deployable.** One Worker, one D1 database, three Durable Object classes in use.

---

## 2. Features

### Feature status

| Feature | Status | Notes |
| --- | --- | --- |
| Email/password sign-up and sign-in | Implemented | Password 8 to 128 characters, Argon2id verification. |
| Google sign-in | Implemented, optional | Only active when `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` are set. Accepts Gmail or Google Workspace accounts with a verified email. |
| Two-step verification (TOTP) and recovery codes | Implemented | Eight single-use recovery codes. |
| Session management | Implemented | 7-day sessions, sign out, sign out everywhere. |
| Room creation, invitations, joining | Implemented | Invitation link carries a secret in the URL fragment; creating a new invitation replaces the old one. |
| Room management (host) | Implemented | Rotate invitation, remove a member. Removal rotates the invitation. |
| Collaborative editing | Implemented | One shared `main.py`, Yjs state, optimistic revisions with conflict recovery. |
| Multiple users and cursors | Implemented | Live selections/cursors in Monaco and in the plain editor, colour per member, up to 3 active members. |
| Roles and permissions | Implemented | `owner` (host) and `member`; host-only invitation, removal and challenge controls, enforced on the server. |
| Python environment | Implemented | Pyodide 0.26.4 (Python 3.12) in an isolated worker; stop button; 5 s limit. |
| Practice Mode | Implemented | Free editing, running, and an optional tutor chat. |
| Reviewed missions and hints | Implemented | Ten debugging missions with progressive hints and individual practice, no AI required. |
| Learning Mode (timed challenge) | Implemented | Host picks topic, difficulty and 5/15/30/45/60 minutes; members see the same task and timer. |
| AI-generated tasks | Implemented | Local model proposes a task; two attempts; verified in Python; otherwise a built-in verified task. |
| AI code evaluation | Implemented | Frozen submission scored out of 10: correctness (0 to 6, measured), readability (0 to 2) and robustness (0 to 2) from the model. |
| Local AI tutor chat | Implemented | WebLLM in a dedicated worker; optional; needs WebGPU. |
| Demo guidance when AI cannot load | Implemented (see [limitations](#12-limitations-and-future-improvements)) | A fixed placeholder, not a model. |
| Progress tracking | Implemented | Per-mission progress saved to the account with optimistic versioning. |
| Real-time communication | Implemented | One WebSocket per room (Durable Object, hibernation API). |
| Light, dark and system themes | Implemented | Persisted per browser. |
| Team chat in rooms | Removed | Retired in an earlier release; the server strips legacy chat data. |
| Workspace vault / client-side encryption | Removed | Retired; migration `0003` removes it. |
| Retrieval-augmented generation (RAG), vector database | **Not implemented** | The tutor is a local LLM prompted with the current code and recent chat only. |
| Server-side LLM or API-key based AI | **Not implemented** | By design there is no AI provider key. |
| Multi-file projects | Not implemented | A room holds exactly one file, `main.py`. |
| Self-service account deletion | Not implemented | |

### Authentication and accounts

- Register with name, email and password, or continue with Google.
- Passwords are verified with Argon2id (`t=2`, `m=19456 KiB`, `p=1`) inside a dedicated Durable Object so the CPU-heavy hash does not block request handling.
- Email, display name, password verifier, Google subject and two-step secret are encrypted with AES-GCM before they are written to D1; lookups use keyed HMAC indexes (see [Data protection](#data-protection-boundaries)).
- Sensitive account changes (password change, enabling or disabling two-step verification) require authentication within the last 10 minutes.
- Sign-in is rate limited per IP, per email and globally.

### Coding rooms

- Any signed-in user can create a room (title up to 50 characters). The creator becomes the `owner`.
- Joining requires an invitation link of the form `/room/<id>#invite=<token>`. The token is sent to the server only in the join request and is stored only as a hash.
- A room allows three active members. Up to twelve membership records are kept in total.
- The host can create a fresh invitation (invalidating the previous one) and remove members. A removed member cannot rejoin with an old link.

### Collaborative editing

- The shared document is a Yjs `Y.Text` bound to Monaco (`y-monaco`) or to a plain textarea editor (`PlainEditor`). The editor choice is a per-browser toggle in the room toolbar and defaults to the plain editor on screens 700 px wide or narrower.
- Clients send the full document state with the revision it was based on. The Durable Object accepts it only if the revision is current; otherwise it replies with a `conflict` message containing the latest state, which the client merges and resends. Updates are persisted in Durable Object storage and relayed to the other members.
- Awareness (selection and cursor) is relayed with the identity replaced by the server-verified member (id, name, colour), so a client cannot impersonate another member.
- The shared file is capped at 12,000 characters.

### Practice Mode

The default room view: edit the shared file, run it, read output in the console panel, and optionally chat with the local tutor. The tutor adds the current code to its prompt when a question refers to it. Reviewed hints and missions are available without AI.

### Learning Mode (evaluation)

1. The host chooses a topic, difficulty (Beginner/Intermediate/Advanced) and duration (5, 15, 30, 45 or 60 minutes) and the local model generates a challenge.
2. The challenge is a pure `solve()` function with three tests. It is shown to everyone as a draft; the host starts the timer.
3. On submission (host action or deadline) the room's file is **frozen** into an immutable submission snapshot. Editing may continue in the live file; the snapshot is unchanged.
4. The host's browser runs the tests in the isolated runner and asks the local model for readability and robustness scores. The report (out of 10) is saved to the room for all members.

### AI components

- **Tutor chat.** A friendly general-purpose assistant prompt. The current file (first 1,400 characters) is added when you press *Give me a hint* or your question refers to your code, and only the last four chat messages are sent as history.
- **Task generation.** Structured JSON output (schema-constrained), two attempts, reference solution executed against the generated tests, then a built-in verified fallback task bank if both attempts fail.
- **Evaluation.** Correctness is measured; model-assigned scores are clamped to 0 to 2; robustness points are withheld unless every test passes; the summary text comes from measured results.
- **Capability detection.** The browser is checked for WebGPU and the `shader-f16` feature; the 4-bit `f16` model is used when available, otherwise a 4-bit `f32` variant is tried.

### Additional implemented features

- Keyboard-accessible tooltips, responsive layout (sidebar, explorer and inspector panels collapse at narrower widths), zen mode.
- A progress page that lists mission completion and per-mission attempts.
- A privacy page that states what is stored, where, and what is not.
- Local drafts for individual practice stored in the browser (IndexedDB) and synced to the account.

---

## 3. Technology stack

| Category | Technology |
| --- | --- |
| **Frontend** | React 18, React Router 7, Vite 8 (`@vitejs/plugin-react`), `lucide-react` icons, plain CSS (`client/src/styles/theme.css`) with PostCSS Autoprefixer |
| **Editor** | Monaco Editor 0.52 via `@monaco-editor/react`, `y-monaco`; selectable plain textarea editor |
| **Backend** | Cloudflare Workers (ES modules, `edge/`) with Workers Static Assets serving the SPA |
| **Database** | Cloudflare D1 (SQLite) for accounts, sessions, memberships, progress |
| **Authentication** | Email/password (Argon2id via `@noble/hashes`), Google OpenID Connect (authorization code + PKCE + nonce, ID token verified with `jose`), TOTP two-step verification, HttpOnly cookie sessions |
| **Cryptography** | AES-GCM field encryption and HMAC-SHA-256 keyed indexes using the Web Crypto API (`shared/crypto.mjs`) |
| **Real-time** | WebSocket per room into a Durable Object (hibernation API); Yjs 13 and `y-protocols` awareness |
| **State / quotas** | Durable Objects with SQLite storage: `PrivateRoom` (rooms), `PasswordBox` (password hashing), `Gate` (rate limits) |
| **AI / LLM** | `@mlc-ai/web-llm` running Qwen2.5-Coder-0.5B-Instruct (q4f16_1 MLC build) in a Web Worker on WebGPU |
| **RAG and vector database** | None |
| **Code execution** | Pyodide 0.26.4 (CPython 3.12) in a Web Worker inside a sandboxed iframe |
| **External services** | Cloudflare (Workers, D1, Durable Objects); Google OAuth (optional); Hugging Face and GitHub raw hosts, fetched by the browser only when the learner enables local AI |
| **Testing / tooling** | Node test runner, Playwright, ESLint 9, Prettier 3, Wrangler 4, Babel parser (source checks) |

---

## 4. System architecture

CodeNest is a single-page app served by one Worker. The Worker handles `/api/*`; everything else is a static asset. Real-time room state lives in Durable Objects, relational account data in D1, and all AI and Python execution happens in the browser.

```mermaid
flowchart LR
  subgraph Browser["Learner's browser"]
    SPA["React SPA<br/>(Vite build)"]
    Monaco["Monaco / PlainEditor<br/>+ Yjs doc"]
    Runner["Python runner<br/>sandboxed iframe + Pyodide worker"]
    AI["Local AI<br/>WebLLM worker (WebGPU)"]
    IDB[("IndexedDB<br/>drafts")]
    SPA --- Monaco
    SPA --- Runner
    SPA --- AI
    SPA --- IDB
  end

  subgraph Cloudflare["Cloudflare"]
    Worker["Worker<br/>edge/worker.mjs"]
    Assets["Static assets<br/>client/dist"]
    D1[("D1<br/>accounts, sessions,<br/>memberships, progress")]
    Room["Durable Object<br/>PrivateRoom"]
    Pass["Durable Object<br/>PasswordBox"]
    Gate["Durable Object<br/>Gate (quotas)"]
  end

  Google["Google OAuth<br/>(optional)"]
  HF["Hugging Face / GitHub raw<br/>model files (opt-in)"]

  SPA -- "HTTPS /api/v2" --> Worker
  SPA -- "WebSocket" --> Worker
  Worker --> Assets
  Worker --> D1
  Worker --> Room
  Worker --> Pass
  Worker --> Gate
  Worker <-- "OIDC" --> Google
  AI -. "downloads weights<br/>once, cached" .-> HF
```

### Request routing

```mermaid
flowchart TD
  R["Incoming request"] --> A{"Path starts<br/>with /api/ ?"}
  A -- no --> S["Static assets<br/>(SPA fallback)"]
  A -- yes --> B{"/api/v2/ ?"}
  B -- yes --> P["privateApi()<br/>origin check, auth, quotas"]
  B -- no --> H{"GET /api/health ?"}
  H -- yes --> OK["200 health JSON"]
  H -- no --> G["410 retired guest endpoint"]
  P --> X{"Route"}
  X -- "auth / account / progress" --> AC["accounts.mjs + D1"]
  X -- "/rooms ..." --> PR["PrivateRoom Durable Object"]
```

### Responsibilities

| Component | Responsibility |
| --- | --- |
| **Frontend** | UI, routing, Yjs document, Monaco binding, Python execution, local AI, task generation and evaluation, theme. |
| **Worker** | Routing, CSRF origin checks, security headers, authentication, rate limits, forwarding room requests. |
| **D1** | Accounts, sessions, OAuth attempts, room membership index, per-mission progress. |
| **`PrivateRoom` DO** | Authoritative room state: members, file revisions, invitation hash, challenge, submission, report, WebSocket fan-out. |
| **`PasswordBox` DO** | Argon2id verification, serialised so hashing does not stall other work. |
| **`Gate` DO** | Fixed-window counters for quotas and rate limits. |
| **AI services** | None on the server. Inference runs in the browser. |

### Data protection boundaries

| Data | Where it lives | Protection |
| --- | --- | --- |
| Email, name, Google subject, password verifier, two-step secret and recovery hashes | D1 `accounts` | AES-GCM encrypted with `DATA_ENCRYPTION_KEY`; lookups use HMAC indexes keyed with `IDENTITY_INDEX_KEY`. |
| Session tokens | Cookie `cn_account` (HttpOnly, SameSite=Lax, Secure over HTTPS) | Only a hash is stored in D1. |
| Room title, Python code, challenge, submission, report | `PrivateRoom` Durable Object storage | Readable by the platform; access limited to room members by the Worker. **Not** encrypted at the application layer. |
| Learning progress | D1 `private_progress.data_json` | Stored as readable JSON; returned only to the owning account. **Not** encrypted at the application layer. |
| Tutor prompts, model, drafts of local chat | Browser only | Never sent to the server. |

---

## 5. Repository structure

Generated directories (`node_modules/`, `client/dist/`, `client/public/python/`, `.wrangler/`, `test-results/`, `playwright-report/`) and local secrets (`.dev.vars`) are not part of the repository and are git-ignored.

```text
.
├── README.md                          # This document
├── package.json                       # Root scripts and Worker/tooling dependencies (npm workspace: client)
├── package-lock.json
├── wrangler.jsonc                     # Worker, assets, Durable Object bindings/migrations, D1, vars
├── playwright.config.mjs              # E2E configuration (Chrome and Firefox projects)
├── eslint.config.mjs                  # ESLint flat config (Worker/Node and browser rule sets)
├── .prettierrc.json / .prettierignore # Formatting rules
├── .dev.vars.example                  # Template for local Worker secrets
├── .gitignore
├── docs/
│   └── DEPLOYMENT.md                  # Cloudflare deployment, secrets, release and rollback runbook
├── edge/                              # Cloudflare Worker (backend)
│   ├── worker.mjs                     # Entry point: routing, Gate DO, retired Room DO stub
│   ├── private-api.mjs                # /api/v2 router: rooms, progress hand-off, origin and quota checks
│   ├── private-common.mjs             # Shared helpers: JSON, errors, headers, quota(), Origin check
│   ├── accounts.mjs                   # Auth, sessions, Google OIDC, TOTP, progress; PasswordBox DO
│   ├── room.mjs                       # PrivateRoom Durable Object: sync, members, tasks, WebSockets
│   └── private-migrations/
│       ├── 0002_private_accounts.sql  # Accounts, sessions, OAuth requests, memberships, progress
│       └── 0003_remove_workspace_vault.sql  # Drops the vault, recreates progress as plain JSON
├── shared/                            # Code imported by both Worker and browser
│   ├── crypto.mjs                     # base64url, AES-GCM, HMAC indexes, digests
│   ├── missions.mjs                   # The ten reviewed missions, tests and hints
│   └── presence.mjs                   # Member colours and awareness/selection sanitising
├── client/                            # React single-page application
│   ├── package.json                   # Frontend dependencies and Vite scripts
│   ├── vite.config.js                 # Build config (workers, chunking, dev proxy)
│   ├── postcss.config.js              # Autoprefixer
│   ├── index.html
│   ├── public/
│   │   ├── _headers                   # Static-asset security headers (CSP, HSTS, ...)
│   │   ├── favicon.svg, codenest-mark.svg
│   │   ├── THIRD-PARTY-NOTICES.txt
│   │   └── licenses/
│   │       ├── Pyodide-MPL-2.0.txt    # Pyodide licence text
│   │       └── Python-3.12.1.txt      # Python licence text
│   └── src/
│       ├── main.jsx                   # React entry
│       ├── App.jsx                    # Shell, routes, auth bootstrap, sidebar/topbar
│       ├── pages/
│       │   ├── AuthPage.jsx           # Sign-in / sign-up / two-step / Google
│       │   ├── RoomsPage.jsx          # Dashboard: create and join rooms
│       │   ├── SetupPage.jsx          # Optional local AI setup before entering a room
│       │   ├── RoomPage.jsx           # Workspace: editor, runner, tutor, Learning Mode
│       │   ├── ProgressPage.jsx       # Mission progress
│       │   └── PrivacyPage.jsx        # Data statement
│       ├── components/
│       │   ├── ui.jsx                 # Brand, Avatar, Button, Modal, ThemeToggle, layout pieces
│       │   ├── Tooltip.jsx
│       │   ├── AccountDialog.jsx      # Profile, password, two-step, sessions
│       │   ├── MissionDialog.jsx      # Mission picker and individual practice
│       │   ├── LearningDialog.jsx     # Challenge setup, task view, report
│       │   └── TutorPanel.jsx         # Tutor chat and reviewed hints
│       ├── editor/
│       │   ├── CodeEditor.jsx         # Monaco + Yjs binding + remote cursors
│       │   └── PlainEditor.jsx        # Textarea fallback with shared selections
│       ├── services/
│       │   ├── api.js                 # fetch wrapper for /api/v2
│       │   ├── rooms.js               # Create/join, Yjs sync client, WebSocket reconnect
│       │   ├── progress.js            # Mission progress read/save
│       │   ├── storage.js             # IndexedDB helpers (local drafts)
│       │   └── theme-state.js         # Theme preference hook
│       ├── ai/
│       │   ├── ai.js                  # Capability check, model loading, completion, demo fallback
│       │   ├── ai-worker.js           # WebLLM worker entry
│       │   ├── learning.js            # Task schema, generation, validation, evaluation
│       │   ├── model-download.js      # Hash-verified downloader/inspector (see limitations)
│       │   └── model-manifest.json    # Pinned model files, sizes, SHA-256 (generated)
│       ├── python/
│       │   ├── runner.js              # Sandboxed iframe + worker controller, limits
│       │   └── python-worker.js       # Worker body that loads Pyodide and runs code
│       └── styles/
│           ├── index.css              # Scrollbar rules
│           └── theme.css              # Application styles and theme tokens
├── scripts/                           # Tooling (not shipped)
│   ├── prepare-python.mjs             # Copies Pyodide assets into client/public/python
│   ├── prepare-ai-manifest.mjs        # Regenerates model-manifest.json from Hugging Face
│   ├── setup-local-secrets.mjs        # Creates .dev.vars with fresh local keys
│   ├── import-google-client.mjs       # Saves a Google OAuth client JSON into .dev.vars
│   ├── check-source.mjs               # Static source and configuration checks
│   ├── source-fingerprint.mjs         # Hash of source used by the deploy guard
│   ├── deploy-guard.mjs               # Refuses deploy without matching test evidence
│   ├── seed-private-tests.mjs         # Inserts synthetic test accounts into local D1
│   ├── verify-private-storage.mjs     # Inspects local D1 rows for encrypted fields
│   ├── runner-harness.mjs             # Local server for the sandbox test page
│   ├── validate-runner.mjs            # Runs sandbox checks in a real browser
│   └── validate-private-ai.mjs        # Real local-AI journey (needs WebGPU and the model)
└── tests/
    ├── api-smoke.mjs                  # Browser-free API + WebSocket test against a local Worker
    ├── security.test.mjs              # Crypto and key-handling unit tests
    ├── model-download.test.mjs        # Downloader unit tests
    ├── ai-lifecycle.mjs               # AI lifecycle/cancellation/report unit tests
    ├── private-helpers.mjs            # Shared Playwright helpers
    ├── browser-runner.html            # Page used by the sandbox validation
    ├── browser-runner.mjs             # Sandbox checks: ten missions and isolation probes
    └── e2e/
        ├── private.spec.mjs           # Account, room, collaboration, runner, AI fallback
        ├── private-security.spec.mjs  # Privacy, CSRF, two-step, session revocation, progress
        └── presence-and-theme.spec.mjs# Themes, responsive shell, three-client Monaco presence
```

---

## 6. Module reference

### Worker entry (`edge/worker.mjs`)

- **Purpose.** Route requests and host two small Durable Objects.
- **Responsibilities.** Serve static assets for non-API paths; dispatch `/api/v2/*` to `privateApi`; answer `GET /api/health`; return `410` for any other `/api/*` path (retired guest pilot).
- **Classes.** `Gate` (rate-limit counters, used) and `Room` (a retired stub that answers `410`; it stays exported because `wrangler.jsonc` migration `v1` declares it and removing a Durable Object class needs a destructive `deleted_classes` migration).
- **Re-exports.** `PasswordBox` and `PrivateRoom`.

### API router (`edge/private-api.mjs`, `edge/private-common.mjs`)

- **Purpose.** Gatekeeper for `/api/v2`.
- **Workflow.** Reject unexpected `Origin` on state-changing requests (CSRF) → try account routes → require a session → handle `/rooms` creation and `/rooms/:id/{join,state,socket,invite,remove,task}` by validating input, applying quotas, then forwarding to the room's Durable Object with the verified account identity.
- **Dependencies.** `accounts.mjs`, `room.mjs` (through the DO binding), D1, `Gate`.

### Accounts (`edge/accounts.mjs`)

- **Purpose.** Everything about identity.
- **Responsibilities.** Register, password login, Google OIDC (PKCE + nonce, ID-token verification), TOTP set-up/verification/recovery, session issue/revoke, profile and password change, progress storage, and revoking live room sockets when sessions end.
- **Internal workflow.** Personal fields are encrypted with `shared/crypto.mjs`; sessions are random tokens stored hashed with an `auth_version` so password changes invalidate old cookies; progress uses per-item optimistic `version` values.
- **Dependencies.** D1, `PasswordBox`, `Gate`, secrets `DATA_ENCRYPTION_KEY`, `IDENTITY_INDEX_KEY`, optional Google credentials.

### Room Durable Object (`edge/room.mjs`)

- **Purpose.** The authoritative state of one room.
- **State.** Members (id, role, name, colour, removed flag), invitation hash, `epoch`, one file (`update`, `revision`), challenge, frozen submission, report.
- **WebSocket messages.** `update`, `awareness`, `cursor` from clients; `sync`, `saved`, `update`, `conflict`, `presence`, `awareness`, `cursor`, `task`, `rotated`, `error` from the server. Messages are size-checked and rate limited.
- **HTTP actions.** `init`, `join`, `state`, `invite`, `remove`, `task` (`prepare`, `start`, `submit`, `report`, `practice`).
- **Rules.** Only the owner may invite, remove or run challenges. At most 3 active members and 3 sockets per member. Edits are accepted only with the current revision. Awareness identity is overwritten with the verified member.

### Shared code (`shared/`)

`crypto.mjs` provides base64url helpers, AES-GCM and HMAC primitives; `missions.mjs` defines the ten missions (starter code, tests, hints) used by both client and tests; `presence.mjs` assigns member colours and sanitises awareness/selection data on both sides.

### Frontend shell and pages (`client/src/App.jsx`, `pages/`)

`App.jsx` loads `/api/v2/me`, shows `AuthPage` when signed out, and otherwise renders routes `/rooms`, `/room/:id`, `/room/:id/setup`, `/room/:id/learn`, `/progress`. `RoomPage` is the main workspace: it connects the room (`services/rooms.js`), mounts the editor, drives the runner, tutor and Learning Mode, and shows members and invitations.

### Collaboration client (`client/src/services/rooms.js`, `editor/`)

Creates and joins rooms and opens the WebSocket. It keeps a Yjs document, sends full-state updates with the base revision and sequence number, merges on `conflict`, reconnects with back-off, and mirrors awareness. `CodeEditor` binds Monaco to the Yjs text and renders remote cursors; `PlainEditor` does the same for a textarea.

### Python runner (`client/src/python/`)

`runner.js` creates a sandboxed iframe whose script starts the Pyodide worker. It enforces 30,000 characters of code, a 5-second run limit, output limits and an explicit stop. `python-worker.js` loads the locally served Pyodide files, blocks network access from user code, and returns output and per-test checks. Test harnesses live in `tests/browser-runner.*`.

### Local AI (`client/src/ai/`)

- `ai.js`: `useAI` store, capability detection, `enableAI`/`restoreAI`/`stopAI`, `localCompletion`, and the demo fallback.
- `ai-worker.js`: hosts the WebLLM engine.
- `learning.js`: task schema and validation, `generateTask`, `evaluateTask`, built-in fallback tasks.
- `model-manifest.json`: pinned Hugging Face revision, file list, sizes and SHA-256 (generated by `scripts/prepare-ai-manifest.mjs`).
- `model-download.js`: a resumable, hash-verified downloader and cache inspector. See [limitations](#12-limitations-and-future-improvements) for how it is currently used.

### Reviewed curriculum (`shared/missions.mjs`)

Ten missions: *A greeting with a gap*, *Text is not a total*, *The boundary bug*, *Find the final item*, *The missing last step*, *A total that keeps resetting*, *Printing is not returning*, *The missing dictionary key*, *Do not remove as you walk*, *Review the AI receipt*. Progress per mission is saved through `POST /api/v2/progress`.

---

## 7. Application workflow

### Sign-in and dashboard

1. Visiting the site loads the SPA, which calls `GET /api/v2/me`. A `401` shows the sign-in page.
2. The user registers or signs in with email/password, or continues with Google. If two-step verification is enabled, a TOTP or recovery code is also required (sent as `code` with the password login; for Google sign-in the browser is redirected to `/login?mfa=1` and completes the second step with `POST /auth/mfa/login`).
3. The Worker sets the `cn_account` cookie. The dashboard (`/rooms`) lists the user's rooms (an account may hold up to 40 saved rooms) and offers *Create room* and *Join with an invitation link*.

```mermaid
sequenceDiagram
  participant U as Browser
  participant W as Worker
  participant P as PasswordBox DO
  participant D as D1
  U->>W: POST /api/v2/auth/password/login
  W->>W: Origin check, rate limits
  W->>D: look up account by email index
  W->>P: verify Argon2id(password, salt)
  opt two-step enabled
    W->>W: require `code` (TOTP or recovery code) in the same request
  end
  W->>D: insert session (hash, expiry 7 days)
  W-->>U: Set-Cookie cn_account (HttpOnly)
  U->>W: GET /api/v2/me
  W-->>U: user, rooms, progress
```

### Creating and joining a room

```mermaid
flowchart TD
  A["Dashboard: Create room"] --> B["Browser creates roomId, invitation secret,<br/>starter file (Yjs update)"]
  B --> C["POST /api/v2/rooms"]
  C --> D["PrivateRoom 'init': owner = creator, stores invitation hash"]
  D --> E["Navigate to /room/id#invite=secret"]
  F["Invitee opens link"] --> G{"Signed in?"}
  G -- no --> H["Sign in, then continue"]
  G -- yes --> I["POST /rooms/id/join with secret"]
  H --> I
  I --> J{"Valid secret, not removed,<br/>fewer than 3 active members?"}
  J -- yes --> K["Added as member, /setup then room"]
  J -- no --> L["403 or 409 with message"]
```

### Collaboration and permissions

```mermaid
sequenceDiagram
  participant A as Member A
  participant R as PrivateRoom DO
  participant B as Member B
  A->>R: WebSocket upgrade (cookie + Origin checked by Worker)
  R-->>A: sync { files, members, task, ... }
  A->>R: update { base: 7, update }
  R->>R: revision == 7? store, revision = 8
  R-->>A: saved { revision: 8 }
  R-->>B: update { revision: 8, update }
  B->>R: update { base: 7 } (stale)
  R-->>B: conflict { revision: 8, update }
  B->>R: update { base: 8, merged }
  A->>R: awareness { cursor }
  R-->>B: awareness (identity replaced by verified member)
```

- The host alone can create invitations, remove members and run challenges; the server rejects the same requests from members with `403`.
- Removing a member closes their WebSocket, marks them removed and rotates the invitation hash.
- Signing out everywhere (or changing the password) closes that account's room sockets.

### Practice, reviewed missions and the tutor

In Practice Mode a learner edits the shared file, presses *Run* and reads output. *Missions* opens one of ten reviewed debugging tasks with progressive hints (no AI). With local AI enabled the *Tutor* panel answers questions; asking about "my code" (or pressing *Give me a hint*) includes the current file in the prompt.

### Learning Mode

```mermaid
flowchart TD
  A["Host: Start Learning Mode"] --> B{"Local AI ready?"}
  B -- no --> B1["/setup: enable local AI or continue"]
  B -- yes --> C["Choose topic, difficulty, minutes"]
  C --> D["Model proposes task as JSON (attempt 1)"]
  D --> E{"Valid + reference passes<br/>3 tests in Python runner?"}
  E -- no --> F["Attempt 2 with feedback"]
  F --> G{"Passes?"}
  G -- no --> H["Built-in verified fallback task"]
  E -- yes --> I
  G -- yes --> I
  H --> I["task:prepare (draft shared with room)"]
  I --> J["Host: Start, deadline = now + minutes"]
  J --> K["Learners edit the shared file"]
  K --> L["Submit (host) or deadline: file frozen as submission"]
  L --> M["Host browser runs tests in sandbox"]
  M --> N["Local model scores readability and robustness"]
  N --> O["Report /10 saved to room: task:report"]
  O --> P["Finish: back to Practice Mode"]
```

Score = correctness (passed/total × 6, measured) + readability (0 to 2, model) + robustness (0 to 2, model, awarded only if all tests pass). The summary and pass counts come from the test run, not the model's prose.

### Individual progress

Mission completion and attempts are saved to the account (`POST /api/v2/progress`) with an `itemId` such as `mission-3` and an optimistic `version`; a stale version returns `409`. `/progress` displays the saved state.

---

## 8. Installation and local setup

### Prerequisites

| Requirement | Version / note |
| --- | --- |
| Node.js | **22.12 or newer** (`engines` in `package.json`; required by Wrangler 4 and Vite) |
| npm | Bundled with Node.js (workspaces are used) |
| Git | To clone the repository |
| Browser | Desktop Chrome or Edge for local AI (WebGPU with `shader-f16`); any modern browser for everything else |
| Cloudflare account | **Not needed** for local development. Needed only to deploy. |

No Docker, database server or API keys are required locally. Wrangler emulates D1 and Durable Objects on disk under `.wrangler/`.

### Steps

```sh
git clone <your-repository-url> codenest
cd codenest

# 1. Install dependencies (root + client workspace)
npm ci

# 2. Create local secrets (.dev.vars). Prints no values.
node scripts/setup-local-secrets.mjs

# 3. Build the client (also copies Pyodide into client/public/python)
npm run build

# 4. Create the local D1 schema
npm run db:local

# 5. Start the Worker with the built app
npm start
```

Open <http://localhost:8787>. `npm run dev` runs steps 3 to 5 in one command.

### Frontend and backend setup

There is no separate frontend server: the Worker serves `client/dist`. After changing frontend code run `npm run build` again (or `npm run dev -w client` for the Vite dev server on port 5173, which proxies `/api` (including WebSockets) to the Worker on port 8787, so `npm start` must be running too). Backend code in `edge/` is reloaded by `wrangler dev`.

### Database configuration

D1 is configured in `wrangler.jsonc` (binding `DB`, migrations in `edge/private-migrations`). `npm run db:local` applies migrations to the local emulated database. To reset local data, stop the server and delete `.wrangler/state`, then run `npm run db:local` again.

### AI and external services

- **Local AI** needs no configuration. The browser downloads the pinned model (about 290 MB) when a learner opts in on the setup page. The files come from Hugging Face and `raw.githubusercontent.com` (allowed by the CSP in `client/public/_headers`).
- **Google sign-in (optional).** Create a Google Cloud OAuth *Web application* client with redirect URI `http://localhost:8787/api/v2/auth/google/callback`, then either add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to `.dev.vars` or run `node scripts/import-google-client.mjs` (see the script header for the accepted JSON file).
- **Cloudflare** is only required for [deployment](docs/DEPLOYMENT.md).

---

## 9. Environment variables

### Worker secrets (`.dev.vars` locally, `wrangler secret put` in production)

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATA_ENCRYPTION_KEY` | Yes | 256-bit key, base64url (43 chars). AES-GCM key for account fields (email, name, password verifier, MFA data, OAuth state). Losing it makes encrypted data unrecoverable. |
| `IDENTITY_INDEX_KEY` | Yes | A *different* 256-bit base64url key for HMAC indexes (email/Google uniqueness, rate-limit keys). |
| `GOOGLE_CLIENT_ID` | No | Enables "Continue with Google". |
| `GOOGLE_CLIENT_SECRET` | No | Paired with the client id. |

`node scripts/setup-local-secrets.mjs` generates the two required keys. [`.dev.vars.example`](.dev.vars.example) documents every variable with commented placeholders; never commit `.dev.vars`.

### Non-secret configuration (`wrangler.jsonc` `vars`)

| Variable | Purpose |
| --- | --- |
| `RELEASE` | Release label returned by `/api/health` and `/api/v2/auth/config`. Informational. |

### Test-only

| Variable | Purpose |
| --- | --- |
| `CODENEST_TEST_URL` | Base URL for Playwright and `tests/api-smoke.mjs` (default `http://localhost:8787`). |

The client has no build-time environment variables.

---

## 10. Running the application

| Task | Command |
| --- | --- |
| Install | `npm ci` |
| Production build | `npm run build` |
| Start Worker (serves `client/dist`) | `npm start` |
| Build, migrate and start | `npm run dev` |
| Apply local migrations | `npm run db:local` |
| Frontend dev server only | `npm run dev -w client` |
| Static source checks | `npm run check` |
| Lint | `npm run lint` |
| Format check / fix | `npm run format:check` / `npm run format` |
| Unit tests | `npm run test:unit` |
| API and WebSocket smoke test (Worker must be running) | `npm run test:api` |
| Browser E2E tests (Worker running, seeded accounts) | `node scripts/seed-private-tests.mjs` then `npm run test:e2e -- --project=chromium` |
| Python sandbox validation | `node scripts/runner-harness.mjs`, then `node scripts/validate-runner.mjs` (add `--chrome` to use installed Chrome) |
| Local AI journey (WebGPU + model download) | `node scripts/validate-private-ai.mjs` |
| Dry-run deploy | `npx wrangler deploy --dry-run` |
| Deploy | `npm run deploy` (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)) |

### Testing overview

| Layer | What it covers |
| --- | --- |
| `npm run check` | Parses source, verifies bindings, headers, migrations and policy invariants. |
| `npm run test:unit` | Cryptography and key handling, model download logic, AI lifecycle (cancel, stalled setup, retry, GPU loss, report accuracy). |
| `npm run test:api` | Auth, CSRF, validation, progress versioning, room capacity and roles, Yjs sync, conflict handling, awareness identity, challenge lifecycle, removal and revocation. |
| Playwright E2E | Real browser journeys: sign-up, room collaboration with three clients, permissions, runner, privacy and session revocation, themes. |
| Sandbox validation | 52 checks: all ten missions, blocked network/WebSocket, storage isolation, limits, stop and recovery. |

E2E tests create synthetic `example.invalid` accounts directly in the local database through `scripts/seed-private-tests.mjs`; the application has no test login endpoint. Sign-in is rate limited to 30 attempts per IP per hour even locally, so reset `.wrangler/state` if you repeat suites many times.

---

## 11. Data flow and API reference

All application endpoints are under `/api/v2`. State-changing requests must carry an `Origin` header equal to the site origin (CSRF defence). Request bodies are JSON (`Content-Type: application/json`). Errors are `{ "error": "message" }`.

### Public

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness: `{ ok, service, release, ai: "local-only" }` |
| GET | `/api/v2/auth/config` | `{ googleConfigured, signup, release }` |
| POST | `/api/v2/auth/password/register` | Create account (`email`, `name`, `password` 8 to 128 chars); sets cookie |
| POST | `/api/v2/auth/password/login` | Password sign-in (`email`, `password`, and `code` when two-step is enabled) |
| POST | `/api/v2/auth/mfa/login` | Second step of Google sign-in with `{ code }` (uses the short-lived `cn_mfa` cookie) |
| GET | `/api/v2/auth/google/start` | Begin Google sign-in (redirect) |
| GET | `/api/v2/auth/google/callback` | Google callback; on failure redirects to `/login?signin=failed` |

### Authenticated (cookie required)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v2/me` | Current user, rooms, progress |
| POST | `/api/v2/auth/logout`, `/auth/logout-all` | End this / every session |
| POST | `/api/v2/account/profile` | Update display name |
| POST | `/api/v2/account/password` | Change password (recent authentication required) |
| POST | `/api/v2/account/mfa`, `/account/mfa/disable` | Enable / disable two-step verification; enabling returns eight recovery codes |
| POST | `/api/v2/progress` | Save `{ itemId: "mission-1".."mission-10", data, version }`; `409` on stale version |
| POST | `/api/v2/rooms` | Create room `{ roomId, invite, title, files: [yjsUpdate] }` |
| POST | `/api/v2/rooms/:id/join` | Join with `{ invite }` (members may rejoin without it) |
| GET | `/api/v2/rooms/:id/state` | Room state for members |
| GET | `/api/v2/rooms/:id/socket` | WebSocket upgrade for live sync |
| POST | `/api/v2/rooms/:id/invite` | Host: new invitation (`{ invite }`) |
| POST | `/api/v2/rooms/:id/remove` | Host: `{ removeId }` |
| POST | `/api/v2/rooms/:id/task` | Host: `{ action: prepare \| start \| submit \| report \| practice, epoch, ... }` |

Any other `/api/*` path returns `410` (retired guest pilot).

### How data moves

- **Sign-in:** browser → Worker → D1 (account, session) and `PasswordBox` (hash check) → cookie.
- **Editing:** Monaco ↔ Yjs document in the browser → WebSocket → `PrivateRoom` (revision check, persist) → other members' sockets.
- **Running code:** entirely in the browser (iframe + Pyodide worker); the server never receives code except as the shared file.
- **AI:** entirely in the browser. The generated task and the final report are posted to the room only by the host (`task:prepare`, `task:report`).
- **Progress:** browser → `POST /progress` → D1 (`private_progress`).
- **Rate limits:** the Worker calls the `Gate` Durable Object before costly operations; quota exhaustion returns `429`.

### Built-in limits

3 active members per room; 12,000 characters in the shared file; 30,000 characters per Python run, 5 s execution; 1,000 accounts total, 100 created per day; 30 authentication attempts per IP per hour; 50 rooms created per account per day. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#built-in-application-limits) for the full table.

---

## 12. Limitations and future improvements

### Current limitations

- **Local AI requirements.** Desktop Chrome or Edge with WebGPU (`shader-f16` for the preferred model), roughly 945 MB of GPU memory and 290 MB of download. Small-model output can be slow or imperfect; generated tasks are verified, but review comments are labelled as fallible.
- **Demo guidance is not AI.** If the model cannot load, `ai.js` switches to a built-in placeholder and reports status `ready`. In that state the tutor answers with a fixed message, task generation returns a fixed "Double a number" challenge, and the AI review returns fixed readability and robustness values of 1. Treat Learning Mode scores in that state as demonstration only.
- **Model download path.** `client/src/ai/model-download.js` implements a resumable, SHA-256-verified downloader, but the current loader hands downloading and caching to WebLLM and does not call `downloadModel`. `inspectModel` looks for a hash header that only `downloadModel` writes, so the "already downloaded" indicator after a reload depends on the tutor being re-enabled. The module is covered by unit tests and kept pending a maintainer decision to either wire it back in or remove it.
- **Application-layer encryption.** Account fields are encrypted; room content and learning progress are stored as readable data in Cloudflare storage (stated on the in-app privacy page).
- **Single file.** One Python file (`main.py`) of at most 12,000 characters per room.
- **Three learners per room**, 1,000 accounts and other free-tier-driven quotas.
- **No account deletion**, no admin interface and no room restore.
- **Monaco accessibility mode** is forced on (`accessibilitySupport: "on"` in `CodeEditor.jsx`) rather than auto-detected.
- **Browser coverage.** Browser tests in this repository were run in Chromium; Firefox is configured in Playwright but was not run for this release.
- **`unsafe-inline` scripts.** The page CSP in `client/public/_headers` allows `'unsafe-inline'` scripts, and the runner frame is built from inline `srcdoc`; the frame itself has a stricter CSP (no network, no styles, no images).
- **Fail-open rate limiting.** If the `Gate` object is unavailable, quota checks log and allow the request.
- **Offline reconnect** has no automated test (the deployment evidence item `offlineReconnect` must be verified by hand).

### Possible future improvements (proposed, not implemented)

- Wire `model-download.js` into model loading (or replace the cache inspection with WebLLM's own cache check) so downloads are resumable, verified and detected after reload.
- Disable Learning Mode actions while only demo guidance is available.
- Retrieval-augmented tutoring over the reviewed curriculum with a local embedding model.
- Multi-file projects, more missions and additional languages.
- Self-service account deletion and an export of room content.
- An automated offline/reconnect test using Playwright network emulation.

---

## 13. Contributing

1. Fork or clone the repository and create a branch from `main`: `git checkout -b feature/short-description`.
2. Install and prepare the local environment as in [section 8](#8-installation-and-local-setup).
3. Make focused changes. Keep user-visible behaviour, quotas and security headers consistent with the documentation, and update this README in the same change if behaviour changes.
4. Before opening a pull request run:

   ```sh
   npm run format
   npm run lint
   npm run check
   npm run build
   npm run test:unit
   npm start          # in one terminal
   npm run test:api   # in another
   ```

   Run the Playwright suite when you touch editor, room, runner or account flows.
5. Never commit `.dev.vars`, `*.secret.json`, `deployment-evidence.local.json` or any credential.
6. Open a pull request that describes the change, how you tested it, and any migration or deployment impact. Database changes must be new forward-only files in `edge/private-migrations`.

---

## 14. License

This repository does not contain a license file. No open-source license has been granted, so default copyright applies until the maintainer adds one. Third-party components keep their own licenses; notices for bundled Pyodide and Python are in [`client/public/THIRD-PARTY-NOTICES.txt`](client/public/THIRD-PARTY-NOTICES.txt) and [`client/public/licenses/`](client/public/licenses).
