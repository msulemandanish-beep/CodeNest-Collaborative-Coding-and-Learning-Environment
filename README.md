# CodeNest

**Learn Python together: a private shared editor, an isolated Python runner, reviewed missions, and an optional AI tutor that runs entirely in your browser.**

CodeNest is a web application for learning Python alone or with up to two other people. Learners sign in, create a private room, and edit one shared Python file in real time. Python runs inside a sandbox in the browser (Pyodide), so nothing a learner writes executes on a server. The curriculum is ten reviewed beginner missions with fixed hints and checks. An optional tutor uses a small language model that is downloaded to the learner's own browser and runs on their GPU through WebGPU; no AI API, key or subscription is involved.

The production target is Cloudflare's Free plan: a single Worker serves the React app and the API, D1 stores accounts and progress, and Durable Objects hold live rooms.

> **Status:** deployed as a pilot at <https://codenest-pilot.mwaqarsaghir.workers.dev>. See [Limitations](#11-system-requirements-and-limitations) before relying on it: AI feedback is practice advice, room content is not end-to-end encrypted, and the repository has **no license file** yet.

## Table of contents

1. [Introduction](#1-introduction)
2. [Key features](#2-key-features)
3. [Technology stack](#3-technology-stack)
4. [Architecture](#4-architecture)
5. [Repository structure](#5-repository-structure)
6. [Application workflow](#6-application-workflow)
7. [Module reference](#7-module-reference)
8. [Installation and setup](#8-installation-and-setup)
9. [Environment variables](#9-environment-variables)
10. [Running, building and testing](#10-running-building-and-testing)
11. [System requirements and limitations](#11-system-requirements-and-limitations)
12. [Future improvements](#12-future-improvements)
13. [Contributing](#13-contributing)
14. [License](#14-license)
15. [Project history](#15-project-history)

---

## 1. Introduction

**Audience.** Beginners learning Python, and small study groups (two or three people) who want to work on the same code at the same time.

**Problem.** Setting up Python is a barrier for new learners, hosted notebooks and IDEs tend to be built for individuals, and AI coding assistants usually send a learner's code to a third-party API and hand over finished answers.

**How CodeNest differs from a traditional coding environment**

| Concern | Typical approach | CodeNest |
| --- | --- | --- |
| Running code | Local install or a remote server executes it | Pyodide (CPython compiled to WebAssembly) in a sandboxed, network-less iframe + Worker in the learner's browser |
| Collaboration | Single user, or share a file | Up to 3 members edit one file live, with presence and line-level cursor notices |
| AI help | Cloud API | Optional in-browser model; no code is sent to a model API; hints rather than solutions |
| Grading | Opaque | Measured Python check results are authoritative; AI comments are labelled as fallible style suggestions |
| Curriculum | Open-ended | Ten reviewed missions, each with notes, three hints, a prediction question and a private individual check |

---

## 2. Key features

Status legend: **Implemented** = verified in the source. **Partial** = works with caveats stated. Nothing in this table is merely planned; planned work is in [Future improvements](#12-future-improvements).

| Feature | Status | Details (source of truth) |
| --- | --- | --- |
| Email/password accounts | Implemented | Argon2id verification in a dedicated Durable Object; verifier, email and profile are AES-GCM encrypted before storage (`edge/accounts.mjs`) |
| Google sign-in | Implemented | OAuth 2.0 code flow with PKCE, state and nonce; accepts Gmail or Google Workspace accounts only. Needs `GOOGLE_CLIENT_ID/SECRET`; disabled otherwise |
| Two-step verification | Implemented | TOTP (authenticator app) with 8 single-use recovery codes; password change, MFA changes and "sign out all devices" revoke sessions |
| Rooms | Implemented | Create from a name (max 50 chars); each room stores one shared file, `main.py` (max 12,000 characters) |
| Invitations | Implemented | Host creates a secret, revocable link (`/room/<id>#invite=...`); creating a new one replaces the old one |
| Roles and permissions | Implemented | Two roles: **host** (room creator) and **member**. Only the host can invite, remove members and manage challenges. Maximum 3 active members |
| Real-time collaborative editing | Implemented | Yjs documents merged in the browser, synced over a WebSocket to a Durable Object that persists revisioned snapshots; conflicts and reconnects are handled; drafts also kept in IndexedDB |
| Presence and cursors | Implemented / Partial | Online status per member; cursor activity is shown as a line number notice ("X is editing main.py · line N"), not as a drawn remote cursor |
| Python environment | Implemented | Pyodide 0.26.4 packaged with the app; limits: 5 s run, 30,000 characters, 32 KB / 200 messages of output; no network, no stdin, no package installs |
| Practice Mode | Implemented | Free editing; pick any of 10 missions; "Test the fix", prediction question, reviewed hints, private individual check |
| Learning Mode (evaluation) | Implemented | Host generates a timed challenge (5-60 min) with local AI, starts a shared timer, submits (or the deadline freezes it), then evaluates the frozen file |
| AI task generation | Implemented / Partial | Local model produces a task + reference solution + tests; the reference is run in the sandbox and the task is rejected unless every check passes; falls back to a built-in verified task. See [limitations](#11-system-requirements-and-limitations) |
| AI code evaluation | Implemented | Score out of 10 = correctness (0-6, from measured checks) + readability (0-2) + robustness (0-2, withheld unless all checks pass); at most 8 line comments |
| AI tutor chat | Implemented | Local model gives one short hint and a question about the shared code. **It is not RAG**: there is no vector store; the prompt contains the file text plus the reviewed lesson notes |
| Progress tracking | Implemented | Per account and mission: shared-fix passed, individual check passed, attempts, draft; stored in D1 with optimistic versioning and an IndexedDB cache |
| Account management | Implemented | Display name, password, MFA, sign out all devices |
| Light/dark theme, resizable panels, focus mode, plain-text editor fallback | Implemented | `client/src/pages/RoomPage.jsx`, `client/src/services/theme-state.js` |
| Rate limiting and quotas | Implemented | Counters in the `Gate` Durable Object (per IP, per email, per day, global caps) |

**Not present in the current app** (they existed only in an earlier generation of the project, see [Project history](#15-project-history)): Gemini/cloud AI, a RAG chatbot, in-room text chat, voice/video, an Express/MongoDB backend, and a results dashboard.

---

## 3. Technology stack

| Layer | Technology | Where |
| --- | --- | --- |
| Frontend | React 18, React Router 7, Vite 8, Tailwind CSS 3 (used for the base reset only; styling is the hand-written `styles/theme.css`), lucide-react icons | `client/` |
| Code editor | Monaco Editor (`@monaco-editor/react`, `y-monaco` binding) with a plain `<textarea>` alternative | `client/src/editor/` |
| Real-time sync | Yjs (CRDT) in the browser; native WebSockets to a Cloudflare Durable Object with hibernation | `client/src/services/rooms.js`, `edge/room.mjs` |
| Backend runtime | Cloudflare Workers (single `fetch` handler), Workers Static Assets for the SPA | `edge/worker.mjs`, `wrangler.jsonc` |
| Database | Cloudflare D1 (SQLite) for accounts, sessions, memberships, progress | `edge/private-migrations/` |
| Room state | SQLite-backed Durable Objects (`PrivateRoom`) | `edge/room.mjs` |
| Authentication | Cookie sessions (random 256-bit token, SHA-256 hashed at rest, 7-day expiry), Argon2id (`@noble/hashes`), Google OIDC (`jose`), TOTP MFA | `edge/accounts.mjs` |
| Cryptography | WebCrypto: AES-256-GCM field encryption, HMAC-SHA-256 keyed indexes | `shared/crypto.mjs` |
| Code execution | Pyodide 0.26.4 in a sandboxed iframe + blob Worker with a CSP of `connect-src 'none'` | `client/src/python/` |
| AI / LLM | `@mlc-ai/web-llm` running Qwen2.5-Coder-0.5B-Instruct (4-bit) via WebGPU; SmolLM2-360M as a compatibility fallback | `client/src/ai/` |
| Model delivery | Pinned, hash-verified, resumable 8 MiB range downloads from Hugging Face + MLC's GitHub, stored in the browser Cache API | `client/src/ai/model-download.js` |
| Tooling | Wrangler 4, Playwright, `@babel/parser` (static checks) | root `package.json`, `scripts/`, `tests/` |

Not used: any server-side AI, vector database, MongoDB, Socket.IO, or WebRTC.

---

## 4. Architecture

### 4.1 Overview

```mermaid
flowchart LR
  subgraph Browser
    SPA[React SPA]
    PY[Pyodide sandbox<br/>iframe + Worker]
    AI[WebLLM Worker<br/>WebGPU model]
    IDB[(IndexedDB<br/>drafts, progress cache)]
    CACHE[(Cache API<br/>model files)]
  end
  subgraph Cloudflare
    W[Worker<br/>edge/worker.mjs]
    ASSETS[Static Assets<br/>client/dist]
    D1[(D1<br/>accounts, sessions,<br/>memberships, progress)]
    PR[PrivateRoom DO<br/>one per room]
    PB[PasswordBox DO<br/>Argon2id]
    GATE[Gate DO<br/>rate limits]
  end
  GOOGLE[Google OAuth]
  HF[Hugging Face / GitHub<br/>model files]

  SPA -- HTTPS /api/v2 --> W
  SPA -- WebSocket --> W
  W --> ASSETS
  W --> D1
  W --> PR
  W --> PB
  W --> GATE
  PR -. session check .-> D1
  W <--> GOOGLE
  SPA --> PY
  SPA --> AI
  SPA --> IDB
  AI --> CACHE
  CACHE -. one-time download after consent .-> HF
```

* **One deployable.** `wrangler.jsonc` points the Worker at `edge/worker.mjs` and serves `client/dist` as static assets. Requests to `/api/*` run the Worker first; everything else is the SPA (client-side routing falls back to `index.html`).
* **Frontend ↔ backend.** JSON over `fetch` (`client/src/services/api.js`, 15 s timeout, same-origin cookies) for everything except live editing, which uses a WebSocket per room.
* **CSRF/origin protection.** Every non-GET request and every WebSocket upgrade must carry an `Origin` equal to the request origin.
* **AI never touches the server.** Task generation, tutoring and evaluation call the local model in the browser; the Worker only stores the resulting task/report JSON in the room.

### 4.2 Authentication flow

1. `POST /api/v2/auth/password/register` or `/login`: the Worker rate-limits (per IP, per email, per day), asks a per-account `PasswordBox` Durable Object to run Argon2id (19 MiB, 2 iterations; this keeps the memory-hard work off the Worker's 10 ms CPU budget), and compares in constant time.
2. Google: `/auth/google/start` stores a hashed `state` plus encrypted `{nonce, PKCE verifier}` in D1 and redirects; `/auth/google/callback` exchanges the code, verifies the ID token (issuer, audience, nonce), requires a verified Gmail/Workspace address, and links by a keyed hash of the Google subject. Automatic linking to an existing email account is refused.
3. If MFA is on, login also needs a TOTP code or recovery code (`/auth/mfa/login` for the Google path).
4. A random 256-bit session token is set in an `HttpOnly; SameSite=Lax` cookie (`cn_account`, `Secure` on HTTPS); only its SHA-256 is stored in `account_sessions` together with the account's `auth_version`. Bumping `auth_version` (password/MFA change, sign out all) invalidates every session at once.

### 4.3 Rooms and real-time collaboration

```mermaid
sequenceDiagram
  participant A as Host browser
  participant W as Worker
  participant R as PrivateRoom DO
  participant B as Member browser
  A->>W: POST /rooms {roomId, invite, title, files[Yjs update]}
  W->>R: init (stores hash of invite, owner)
  W->>W: D1: private_memberships(account, room)
  B->>W: POST /rooms/{id}/join {invite}
  W->>R: join (invite hash match, <3 active members)
  B->>W: GET /rooms/{id}/socket (WebSocket)
  W->>R: upgrade, attach session
  R-->>B: sync {state, revision}
  A->>R: update {base revision, Yjs full-state update}
  R->>R: base == revision ? persist, revision+1 : conflict
  R-->>A: saved {revision}
  R-->>B: update {Yjs update, revision}
```

* Each room is one `PrivateRoom` Durable Object addressed by its UUID. It stores the room's metadata, member list, the single file as a base64url Yjs state, and the current task, submission and report (max 1.8 M characters in total).
* Clients merge edits with Yjs. The server does **not** merge operations; it accepts an update only if the client's `base` revision matches, otherwise it replies `conflict` with the current state, and the client re-merges and retries. Edits are debounced (~160 ms) and a local IndexedDB copy is kept while offline.
* A socket is closed (code 4001/4003) when the session expires or is revoked, when the account is removed, or when its alarm detects expiry. Sessions are re-validated against D1 about every 30 s of activity. Limits: 80 messages / 10 s per socket, 3 sockets per account per room.
* Invites are secrets in the URL **fragment** (`#invite=...`), so they are not sent in HTTP requests until the client posts them to `/join`; the server stores only their hash.

### 4.4 Learning Mode, AI and code execution

```mermaid
stateDiagram-v2
  [*] --> Practice
  Practice --> Draft: host generates + prepares task\n(reference solution already passed in sandbox)
  Draft --> Running: host starts timer (all files saved)
  Running --> Submitted: host submits or deadline passes\n(exact saved file frozen)
  Submitted --> Reported: host evaluates locally\n(checks run + AI comments)
  Reported --> Practice: host "Finish and return to practice"
  Submitted --> Practice: host "Finish and return to practice"
```

* **Generation** (`client/src/ai/learning.js`): prompt the local model for JSON (`title, brief, starter_lines, reference_lines, tests`) with a schema; parse; validate shape and sizes; run the reference solution against its own tests in the sandbox; up to two attempts, then a built-in verified fallback task.
* **Evaluation:** run the frozen file against the task's tests in the sandbox. Correctness comes only from those measured results. The model supplies readability/robustness scores and line comments; the summary text is always generated from the measured outcome so the model cannot claim passing tests that did not pass.
* **Execution** (`client/src/python/runner.js`): a hidden `iframe` with `sandbox="allow-scripts"` (opaque origin) and a CSP that blocks all network; Python runs in a blob Worker inside it; results return through a `MessageChannel`. Pyodide's files are fetched once by the parent and handed in as bytes, so the sandbox needs no network.
* **Model lifecycle** (`client/src/ai/ai.js`): consent → capability check (WebGPU adapter, free storage) → pinned download with per-file SHA-256 → load into a Worker → ready. Stop/timeout/GPU-loss paths keep downloaded files. If loading fails, the app switches to "demo guidance" (canned replies) rather than failing.

### 4.5 Database

`edge/private-migrations/` is the `migrations_dir` used by Wrangler. Applying `0002` then `0003` on an empty database yields:

| Table | Purpose |
| --- | --- |
| `accounts` | `id`, `email_index` (keyed HMAC, unique), `google_index` (keyed HMAC, unique), `profile_cipher`, `password_cipher`, `mfa_cipher`, `mfa_last_step`, `auth_version`, `created_at` |
| `account_sessions` | Hashed session token → account, `auth_version`, expiry, last authentication time |
| `oauth_requests` | Short-lived Google/MFA login challenges (hashed key, encrypted payload) |
| `private_memberships` | Which account belongs to which room (max 40 per account) |
| `private_progress` | Per account and `mission-N`: JSON progress and a version counter |
| `retired_room_ids` | Rooms from the pre-reset format that the Worker purges lazily |

Migration `0003` intentionally deleted earlier progress and memberships when the former client-side vault was removed. Do not rename existing migration files: D1 tracks applied migrations by file name.

---

## 5. Repository structure

```text
codenest/
├── client/                              React single-page app (Vite)
│   ├── index.html
│   ├── package.json                     Client dependencies
│   ├── vite.config.js                   Dev server proxies /api to the Worker (:8787); ES-module workers
│   ├── tailwind.config.js, postcss.config.js
│   ├── public/
│   │   ├── _headers                     Security headers + CSP applied by Workers Static Assets
│   │   ├── THIRD-PARTY-NOTICES.txt
│   │   ├── licenses/                    Pyodide (MPL-2.0) and Python licences
│   │   └── python/                      (generated, git-ignored) Pyodide runtime copied by `npm run build`
│   └── src/
│       ├── main.jsx                     Entry: Router + <App/>
│       ├── App.jsx                      Session bootstrap, routes, theme, invite-link handoff
│       ├── pages/                       Route-level screens
│       │   ├── AuthPage.jsx             Sign in / sign up / MFA / Google
│       │   ├── RoomsPage.jsx            Create or join a room, recent rooms
│       │   ├── SetupPage.jsx            Optional local-AI setup and consent
│       │   ├── RoomPage.jsx             The workspace (editor, run, tutor, Learning Mode, team)
│       │   ├── ProgressPage.jsx         Ten missions and individual progress
│       │   └── PrivacyPage.jsx          In-app privacy statement
│       ├── components/
│       │   ├── ui.jsx                   Shared primitives (Button, Modal, Alert, Avatar, layout, download helper)
│       │   ├── AccountDialog.jsx        Profile, password, MFA, sign out all
│       │   ├── MissionDialog.jsx        Mission picker + private individual check
│       │   ├── LearningDialog.jsx       Task generation dialog + report dialog
│       │   └── TutorPanel.jsx           Local tutor chat and reviewed hints
│       ├── editor/
│       │   ├── CodeEditor.jsx           Monaco + Yjs binding, themes
│       │   └── PlainEditor.jsx          <textarea> bound to Yjs
│       ├── python/
│       │   ├── runner.js                Creates the sandbox iframe, limits, MessageChannel protocol
│       │   └── python-worker.js         Code serialized into the sandbox Worker; loads Pyodide, runs code and checks
│       ├── ai/
│       │   ├── ai.js                    Model lifecycle store (useAI), generateReply, stop/restore
│       │   ├── ai-worker.js             WebLLM engine host (Web Worker)
│       │   ├── model-download.js        Resumable, hash-verified downloads into Cache API
│       │   ├── model-manifest.json      Pinned model files, sizes and SHA-256 hashes
│       │   └── learning.js              generateTask / evaluateTask
│       ├── services/
│       │   ├── api.js                   fetch wrapper for /api/v2
│       │   ├── rooms.js                 createRoom/joinRoom, WebSocket + Yjs sync client
│       │   ├── progress.js              Progress merge + save with retry on version conflict
│       │   ├── storage.js               IndexedDB key/value helper
│       │   └── theme-state.js           Light/dark preference hook
│       └── styles/
│           ├── index.css                Tailwind layers + base styles
│           └── theme.css                Application theme (cn-* classes)
├── edge/                                Cloudflare Worker
│   ├── worker.mjs                       Router, Gate DO, retired guest endpoints (410) and legacy Room DO
│   ├── private-api.mjs                  /api/v2 router: auth, account, rooms, progress
│   ├── accounts.mjs                     Sessions, Google OAuth, password, MFA, PasswordBox DO
│   ├── room.mjs                         PrivateRoom Durable Object (members, Yjs file, tasks, sockets)
│   ├── private-common.mjs               JSON/redirect helpers, body limits, origin check, quotas, encryption wrappers
│   └── private-migrations/              D1 migrations (0002, 0003)
├── shared/                              Code used by both Worker and browser
│   ├── crypto.mjs                       AES-GCM, HMAC index, base64url, constant-time compare
│   └── missions.mjs                     The ten reviewed missions (content, hints, tests, solutions)
├── scripts/                             Build, validation and operations scripts (see §10)
├── tests/                               Unit tests, Playwright specs and the browser runner harness
├── docs/
│   ├── DEPLOYMENT.md                    Cloudflare deployment runbook and free-plan limits
│   └── RELIABILITY-AUDIT.md             Record of defects found and fixed (13 Sep 2026)
├── wrangler.jsonc                       Worker, assets, Durable Objects, D1 bindings, vars
├── playwright.config.mjs                Playwright config (tests/e2e, Chrome + Firefox projects)
├── README.md
├── package.json, package-lock.json      Root scripts; workspace: client
├── .dev.vars.example                    Documented local secrets (placeholders only)
└── .gitignore
```

Generated and git-ignored: `node_modules/`, `client/dist/`, `client/public/python/`, `.wrangler/`, `test-results/`, `playwright-report/`, `.dev.vars`.

---

## 6. Application workflow

1. **Register / sign in** (`AuthPage`). Choose Google or email + password; password sign-ups have no email verification. Users with MFA are asked for a code. On success the app loads `/api/v2/me` and shows the room list.
2. **Rooms page** (`RoomsPage`). Shows greeting, room count, up to eight recent rooms. Two forms: *Create a room* and *Join with an invitation link* (the full link, from this site).
3. **Create a room.** The browser builds a Yjs document from a starter program, generates the room UUID and an invite secret, and `POST /rooms`. It then navigates to `/room/<id>#invite=...`, and the creator is the **host**.
4. **Join a room.** Opening an invitation link (signed out users are sent to sign in first and returned afterwards) calls `/join`. Failure cases: wrong or replaced invite (403), removed earlier (403), room already has three active members (409).
5. **Local AI setup** (`SetupPage`, first time only). Explains requirements; downloading requires an explicit checkbox; "Continue without AI" is always available. The choice is remembered for the whole browser profile.
6. **Workspace** (`RoomPage`). Edit `main.py`, press **Run** or Ctrl/Cmd+Enter, read output in the console panel, export the file, switch editors, resize panels, enter focus mode.
7. **Team management.** The Team dialog lists members with online state. The host can create a new invitation (invalidates the previous one) and remove a member (their access ends and the invitation secret is rotated). Members see the list only.
8. **Practice Mode with missions.** Choose a mission (this *replaces* `main.py`; export first). Use the prediction question, reviewed hints and **Test the fix**; the shared result is saved to your own progress. **Individual check** opens a private editor (not shared with the room) with its own tests; drafts auto-save to your account.
9. **Tutor.** Open the Tutor tab and ask or press *Give me a hint* / *Explain this code*. It answers from the current file and the mission notes and warns if the code changed while it was thinking. Reviewed hints work without AI.
10. **Learning Mode** (`/room/<id>/learn`, requires a loaded tutor):
    1. Host chooses topic, difficulty and time (5/15/30/45/60 min) and presses **Generate task**.
    2. The task's reference solution is verified in the sandbox; the host reviews it and **prepares** it in the room, which replaces the shared file with the starter code.
    3. Host **starts** the timer (the server stamps the deadline). Everyone edits and runs.
    4. Host **submits**, or the deadline passes: the server freezes the exact saved file as the submission.
    5. Host **evaluates**: the frozen file is checked in the sandbox, the local model comments, and the report (score out of 10, per-check results, comments) is stored in the room for everyone.
    6. Host returns to Practice Mode; the room is editable again and the frozen submission remains only for its report.
11. **Progress page.** Shows how many individual checks and shared fixes you have passed and your attempt count; "Practise" starts a fresh room for that mission.
12. **Account.** Change display name, password, enable or disable MFA, or sign out of all devices.

There is no in-room text chat and no voice/video.

---

## 7. Module reference

### Worker (`edge/`)

| Module | Responsibility | Talks to |
| --- | --- | --- |
| `worker.mjs` | Entry. Serves assets for non-`/api` paths; delegates `/api/v2/*` to `privateApi`; answers `/api/health`; returns 410 for retired guest endpoints; exports `Gate` (rate limiter DO) and the legacy `Room` DO, and re-exports `PasswordBox` and `PrivateRoom` | `private-api.mjs`, `env.ASSETS`, DOs |
| `private-api.mjs` | Routes `/auth/*`, `/account/*`, `/me`, `/progress`, `/rooms` and `/rooms/{id}/{join,state,socket,invite,remove,task}`. Validates identifiers, applies quotas, converts invite secrets to hashes, forwards to the room DO, records memberships | `accounts.mjs`, `private-common.mjs`, `env.PRIVATE_ROOMS`, D1 |
| `accounts.mjs` | Session lookup/issue/revocation, password registration and login, Google OAuth, TOTP MFA, account settings, progress API; `PasswordBox` DO | D1, `env.PASSWORDS`, Google endpoints |
| `room.mjs` | `PrivateRoom` DO: membership, invite hash, owner-only actions, versioned file, challenge state machine (`draft → running → submitted`), reports, WebSocket auth/expiry/rate limit, alarms | D1 (`validSession`), `Gate` via `quota` |
| `private-common.mjs` | Security headers, size-limited JSON body reader, origin check, quota client, encrypt/decrypt wrappers, cookie helpers | `shared/crypto.mjs`, `Gate` |

### Shared (`shared/`)

* `crypto.mjs`: used by both the Worker (encryption, hashing) and the browser (random tokens, base64url).
* `missions.mjs`: the curriculum. The Worker validates mission ids from it; the client renders and checks from it.

### Client (`client/src/`)

| Module | Responsibility | Key interactions |
| --- | --- | --- |
| `App.jsx` | Loads `/me`, provides `useApp()` (`data`, `refresh`, `logout`), renders auth or routes, stores a pending invite link across sign-in | `services/api.js`, all pages |
| `pages/RoomPage.jsx` | The workspace: joins the room, owns the sync client, runner, task/report state, layout preferences, and renders editor, console, inspector (tutor/task/team) and dialogs | `services/rooms.js`, `python/runner.js`, `ai/*`, `editor/*`, `components/*` |
| `services/rooms.js` | `createRoom`, `joinRoom`, `connectPrivateRoom` (WebSocket with backoff, ping, Yjs doc, revision tracking, IndexedDB draft, host actions) | Worker `/api/v2/rooms/*`, `services/storage.js` |
| `services/progress.js` | Reads/merges progress from server + IndexedDB; saves with up to 4 retries on version conflict | `/api/v2/progress`, `/me` |
| `python/runner.js` + `python-worker.js` | Sandbox lifecycle, limits (5 s, 300 messages, 8,000 chars/message), run-with-tests protocol | Pyodide assets under `/python/` |
| `ai/ai.js` | Singleton store and state machine for the local model (`checking → downloading/loading → ready/thinking → error/off`); candidate model selection by GPU features; timeouts (180 s load, 120 s inference); `generateReply` (hard-capped at 128 output tokens per call) | `ai-worker.js`, `model-download.js`, `model-manifest.json` |
| `ai/learning.js` | Task generation/validation and evaluation scoring | `ai.js`, `python/runner.js` |
| `components/TutorPanel.jsx`, `LearningDialog.jsx`, `MissionDialog.jsx`, `AccountDialog.jsx`, `ui.jsx` | Feature dialogs and shared UI | `useApp`, services |

### Tooling

| Script | Purpose |
| --- | --- |
| `scripts/prepare-python.mjs` | Copies the Pyodide runtime from `node_modules/pyodide` into `client/public/python` and writes its manifest (run by `npm run build`) |
| `scripts/check-source.mjs` | Static check: parses every JS/JSX/MJS under `edge`, `shared`, `client/src`; resolves every import; verifies the ten missions and the Python asset sizes; writes `test-results/source-checks.json` |
| `scripts/setup-local-secrets.mjs` | Creates `.dev.vars` with random `DATA_ENCRYPTION_KEY` and `IDENTITY_INDEX_KEY` (never printed) |
| `scripts/seed-private-tests.mjs` | Inserts four synthetic accounts into the **local** D1 and writes fixtures to `test-results/` for the Playwright specs |
| `scripts/prepare-ai-manifest.mjs` | Regenerates `client/src/ai/model-manifest.json` from Hugging Face metadata (needs internet) |
| `scripts/import-google-client.mjs` | One-shot loopback form for saving Google OAuth credentials into git-ignored files. It also reads/writes `.production.secret.json`, which is not part of the repo and must already exist |
| `scripts/source-fingerprint.mjs`, `deploy-guard.mjs` | Hash the source and refuse `npm run deploy` unless recorded evidence matches (see `docs/DEPLOYMENT.md`) |
| `scripts/runner-harness.mjs`, `validate-runner.mjs` | Serve and drive `tests/browser-runner.*` to verify the sandbox in a real browser |
| `scripts/validate-private-ai.mjs` | Drives a real browser through the model download and a Learning Mode run (needs `--download` the first time) |
| `scripts/verify-private-storage.mjs` | Confirms personal fields in the local D1 are ciphertext |

---

## 8. Installation and setup

### Prerequisites

| Requirement | Version | Why |
| --- | --- | --- |
| Node.js | **22.12 or newer** (Wrangler needs ≥ 22, Vite 8 needs ≥ 22.12) | Build, Wrangler, tests |
| npm | 10+ (tested with 10.9) | Workspaces |
| Chrome or Edge (desktop) | Recent, with WebGPU `shader-f16` | Optional local AI only. Everything else works in any modern browser |
| Cloudflare account | Free plan | Only for deploying; local development needs none |
| Google OAuth web client | optional | Only for "Continue with Google" |

No separate database or API key is needed locally: Wrangler emulates D1 and Durable Objects on disk (`.wrangler/`).

### Steps

```sh
git clone <your-fork-or-repo-url> codenest
cd codenest

npm ci                                   # installs root + client workspace
node scripts/setup-local-secrets.mjs     # creates .dev.vars (git-ignored) with random keys
npm run dev                              # build -> apply local D1 migrations -> wrangler dev --local
```

Open <http://localhost:8787>, choose *Create an account*, and register with any email/password (no verification email is sent).

`npm run dev` is shorthand for these three steps, which you can also run separately:

```sh
npm run build        # prepare Pyodide + vite build into client/dist
npm run db:local     # wrangler d1 migrations apply DB --local
npm start            # wrangler dev --local on http://localhost:8787
```

**Google sign-in (optional).** Create a *Web application* OAuth client, add the redirect URI `http://localhost:8787/api/v2/auth/google/callback`, and put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.dev.vars`. Only the `openid email profile` scopes are used. See `.dev.vars.example`.

**Local AI (optional).** In a room, follow the setup page. It downloads about 290 MB of model files to your browser the first time and needs WebGPU with `shader-f16`.

---

## 9. Environment variables

There is no `.env` file. Local secrets live in `.dev.vars` (read by `wrangler dev`); production secrets are Worker secrets (`wrangler secret put NAME`). `.dev.vars.example` documents them with placeholders only.

| Variable | Required | Purpose | Used in |
| --- | --- | --- | --- |
| `DATA_ENCRYPTION_KEY` | **Yes** | 256-bit base64url key for AES-GCM encryption of email, profile, password verifier, MFA data and OAuth challenges | `edge/private-common.mjs` |
| `IDENTITY_INDEX_KEY` | **Yes** | Separate 256-bit base64url key for HMAC lookup indexes (email, Google id, IP, quotas). Missing key makes signup fail with "Account setup is incomplete." | `edge/private-common.mjs` |
| `GOOGLE_CLIENT_ID` | Optional | Enables Google sign-in | `edge/accounts.mjs` |
| `GOOGLE_CLIENT_SECRET` | Optional | Same | `edge/accounts.mjs` |
| `RELEASE` (in `wrangler.jsonc` `vars`) | Set by config | Release label returned by `/api/health`; with the current value the retired guest endpoints answer 410 | `edge/worker.mjs`, `edge/accounts.mjs` |
| `PILOT_ROOM_DAILY_LIMIT`, `PILOT_SESSION_DAILY_LIMIT` (`vars`) | Set by config | Used only by the retired guest endpoints | `edge/worker.mjs` |
| `CODENEST_TEST_URL` | Optional | Base URL for Playwright (default `http://localhost:8787`) | `playwright.config.mjs` |

Losing the two keys makes encrypted account data unreadable; back up production keys outside the database and never change them on a populated database without a migration plan. Do not reuse local keys in production.

---

## 10. Running, building and testing

| Task | Command | Notes |
| --- | --- | --- |
| Run everything locally | `npm run dev` | Serves the **built** app plus API on :8787 |
| Rebuild only the frontend | `npm run build` | Output in `client/dist` |
| Run the Worker only | `npm start` | Uses the existing `client/dist` |
| Frontend with hot reload | `npm run dev -w client` | Vite on :5173, proxies `/api` to :8787. Not verified in this repo's last audit; if a POST returns "did not come from CodeNest", use `npm start` instead |
| Static source check | `npm run check` | Parse + import resolution + curriculum + Python assets |
| Unit tests | `npm run test:unit` | Crypto, model download (resume/integrity/cancel), AI lifecycle (16 tests) |
| Browser e2e | `node scripts/seed-private-tests.mjs` then `npx playwright test tests/e2e/private.spec.mjs --project=chromium` (and `private-security.spec.mjs`) | Needs the local Worker running and Chrome; uses synthetic accounts. The deadline test waits a real five minutes. Repeated runs share the local 30-logins-per-IP-per-hour limit |
| Sandbox validation | `node scripts/runner-harness.mjs` and, in another terminal, `node scripts/validate-runner.mjs --chrome` | Curriculum, network/storage isolation, limits and recovery checks for the Python sandbox in a real browser |
| Real model validation | `node scripts/validate-private-ai.mjs --download` | Downloads the model into a dedicated browser profile |
| Bundle the Worker without deploying | `npx wrangler deploy --dry-run --outdir dist-worker` | Confirms bindings and bundling |
| Deploy | `npm run deploy` | Guarded; see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) |

### Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| "Account setup is incomplete" or encryption errors on signup | `.dev.vars` missing: run `node scripts/setup-local-secrets.mjs` |
| `no such table` errors | Run `npm run db:local` |
| Blank page / 404 for assets | Run `npm run build` first; the Worker serves `client/dist` |
| "Continue with Google" is disabled | `GOOGLE_CLIENT_ID/SECRET` not set (expected) |
| Too many requests | Local rate limits (e.g. 30 auth attempts per IP per hour). Stop Wrangler and delete `.wrangler/` to reset local state |
| Python never loads | `client/public/python/` missing: run `npm run build`. Some download-manager extensions intercept archive files |
| Local AI unavailable | Needs desktop Chrome/Edge with WebGPU; error text in the setup page explains GPU, storage or network causes |
| Port 8787 in use | `npx wrangler dev --local --port <n>` (then set `CODENEST_TEST_URL` for Playwright) |

---

## 11. System requirements and limitations

**External services:** Cloudflare (Workers, D1, Durable Objects), Google (optional sign-in), Hugging Face and `raw.githubusercontent.com` (model files, only after consent).

**Hard limits (from the source)**

| Area | Limit |
| --- | --- |
| Room | 3 active members, 12 historical members, 1 file (`main.py`, 12,000 characters), 50-character name; 40 saved rooms per account |
| Python | 5 s per run, 30,000 characters, 32 KB / 200 messages of output, no network/stdin/installs |
| Learning Mode | 5-60 minute tasks; local review reads at most 6,000 characters |
| AI | Needs WebGPU; model download ≈ 290 MB (0.5B model), ≈ 945 MB GPU memory plus overhead |
| Quotas | Global and per-IP/per-account caps defined in `edge/*.mjs` and summarised in `docs/DEPLOYMENT.md`; exhausting Cloudflare's free quotas returns errors |

**Known limitations**

* **Privacy:** room content (names, code, tasks, reports) is stored readable by the service; HTTPS protects it in transit only. Progress is readable data in D1; email, profile and password verifiers are encrypted. Removing a member cannot erase what they already saw.
* **AI quality:** the 0.5B model is small and can be slow or wrong. Reports are practice feedback, not certified grades, and a browser-side grade can be tampered with. Passing a generated task's own reference check does not prove the task is correct.
* **Generation budget (unverified):** `generateReply` clamps `max_tokens` to 128, while task generation asks for 1,400. A full JSON task may not fit in 128 tokens, which would push generation to the built-in fallback task. This was noticed during the audit but not tested on a real GPU.
* **Display names (defect):** `edge/private-api.mjs` passes `user.name` to the room, but the `accounts` row has no such column (the name is inside the encrypted profile), so every member is stored as "Learner". Reproduced on the local Worker. Fix: decrypt the profile (as `publicAccount` does) and pass that name.
* **Verification coverage:** the earlier project record documents Chrome on Windows only. Firefox was not verified.
* No self-service account deletion, no email verification for password sign-ups, no server-side room restore, and a "Test the fix" or individual check result is computed in the browser.
* Dead code kept on purpose: the retired guest handler and the `Room`/`ROOMS` Durable Object in `edge/worker.mjs` (see [Project history](#15-project-history)).

---

## 12. Future improvements

These are suggestions, **not implemented**:

* Pass the real display name into rooms (see the defect above) and add a regression test for it.
* Confirm and, if needed, raise the 128-token generation cap; add a Playwright check that Learning Mode produces a non-fallback task on a real device.
* Remove the guest `Room` Durable Object and `ROOMS` binding with an explicit `deleted_classes` migration after backing up its data.
* Add a CI workflow running `npm run check`, `npm run test:unit`, a build and a Wrangler dry run.
* Add a check that every file under `client/src` is reachable from `main.jsx`, to stop dead code accumulating again.
* Account deletion, email verification, room export/restore, and Firefox/Safari verification.
* Replace the Tailwind base layer with an explicit reset (Tailwind is currently used only for its base styles) and drop three dev dependencies.

---

## 13. Contributing

1. Fork and create a branch from `main`: `feature/<short-name>`, `fix/<short-name>` or `docs/<short-name>`.
2. Keep changes focused. Do not commit secrets, `.dev.vars`, `test-results/`, or generated folders.
3. Before opening a pull request run `npm run check`, `npm run test:unit` and `npm run build`; run the relevant Playwright specs if you touched rooms, auth or the runner.
4. Write commits in the imperative with a short subject (`Fix invite rotation after member removal`); use [Conventional Commits](https://www.conventionalcommits.org/) prefixes if you like.
5. In the pull request describe the behaviour change, how you tested it, and any privacy or security impact. Changes to authentication, encryption, room permissions or the Python sandbox need extra review.
6. If you change a D1 schema, add a **new** numbered file in `edge/private-migrations/`; never edit or rename an applied migration.

---

## 14. License

**No license file exists in this repository**, so by default all rights are reserved by the authors. Choose a license (for example MIT or Apache-2.0) and add a `LICENSE` file before accepting outside contributions. Bundled third-party components keep their own licenses (Pyodide under MPL-2.0 and Python; see `client/public/licenses/` and `client/public/THIRD-PARTY-NOTICES.txt`).

---

## 15. Project history

CodeNest began as a final-year project and went through three implementations in the same repository:

1. **Express + MongoDB + Socket.IO + Gemini.** Guest rooms with a cloud-AI tutor, a RAG-style chatbot, voice/video and a results dashboard.
2. **Guest pilot on Cloudflare.** Guest sessions, Yjs relay, multiple files, in-browser tutor.
3. **Private learning release (current).** Accounts, three-person rooms, reviewed curriculum, on-device AI.

Generations 1 and 2 are no longer built or deployed and were removed from the working tree during the repository cleanup. If you need them, restore them from your Git history; consider tagging the last commit that contains them (for example `legacy-express-gemini`) before merging this cleanup.
