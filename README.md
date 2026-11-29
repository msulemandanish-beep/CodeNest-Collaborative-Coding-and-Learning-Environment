# CodeNest

**A collaborative Python learning workspace with an optional, fully local AI tutor.**

CodeNest lets up to three people learn Python together in a private room. They edit one shared
Python file in real time, run it safely in the browser, work through ten reviewed beginner missions,
and, on capable devices, use a small AI model that runs entirely on the learner's own machine to
generate timed team challenges and give practice feedback.

## Table of contents

1. [Project overview](#project-overview)
2. [Features](#features)
3. [Screenshots](#screenshots)
4. [Technology stack](#technology-stack)
5. [System architecture](#system-architecture)
6. [Complete project flow](#complete-project-flow)
7. [Directory and file hierarchy](#directory-and-file-hierarchy)
8. [Application architecture in detail](#application-architecture-in-detail)
9. [Prerequisites](#prerequisites)
10. [Installation and local setup](#installation-and-local-setup)
11. [Environment variables](#environment-variables)
12. [Running the project](#running-the-project)
13. [Testing and quality assurance](#testing-and-quality-assurance)
14. [Deployment](#deployment)
15. [Security and privacy](#security-and-privacy)
16. [Limitations and scope](#limitations-and-scope)
17. [Troubleshooting](#troubleshooting)
18. [Contributing](#contributing)
19. [License](#license)
20. [Acknowledgments and references](#acknowledgments-and-references)

## Project overview

### The problem

Beginners learn programming fastest with feedback, but most online editors are solitary, and most AI
tutors require sending code to a third-party service and paying for access. CodeNest explores a
different design: small peer groups working in one shared file, with all code execution and all AI
inference happening in the learner's browser rather than on a remote service.

### Who it is for

Students learning introductory Python, and small study groups (two to three people) or a student
with one or two friends. CodeNest was developed as a final-year software engineering project.

### How collaborative learning works

- A **host** creates a private room and shares an invitation link. Anyone with the link who signs in
  can join, up to three members.
- Everyone edits the same `main.py` live. Presence and cursor positions are shared.
- In **Practice Mode** the group explores freely and can open any of ten reviewed beginner missions
  with predictions, notes and hints that need no AI.
- In **Learning Mode** the host starts a timed team challenge. The task is generated and validated
  on the host's device, everyone works on the same file, and when the host submits (or the timer
  expires) the exact saved code is frozen, run against checks, and given practice feedback out of 10.
- Each learner also has **individual checks** and a private progress record.

### What makes it technically interesting

- Real-time collaboration built on Yjs, synchronised through a Cloudflare Durable Object with
  revision checks, host-only controls and server-enforced deadlines.
- Python runs client-side via Pyodide inside an opaque-origin sandboxed iframe and worker with no
  network or application-storage access and hard time and output limits.
- A local language model (via WebLLM and WebGPU) with consent, resumable, hash-verified downloads,
  cache reuse and cancellation, plus automatic validation of AI-generated tasks by actually running
  their reference solutions.
- Sensitive account data is encrypted at the application layer before it is stored in D1.
- A free-tier-friendly design: Argon2id verification is moved into a Durable Object to stay inside
  Worker CPU limits, and application-level quotas protect platform allowances.

### The role of local AI

The AI is **optional**. Without it, collaborative editing, Python execution, the ten reviewed
missions, hints and individual checks all work. With it, the host can generate Learning Mode tasks,
and learners can ask the tutor questions. The model is downloaded once after explicit consent,
cached in the browser, and run on the device's GPU. No code is sent to an AI API and there is no
paid fallback. Output is practice feedback from a small model and can be wrong.

### Why browser-based Python

Executing learner code on a server would require sandboxing arbitrary code and paying for compute.
Pyodide (CPython compiled to WebAssembly) lets each learner run code locally. A bad program can
only harm its own sandbox, which is terminated after five seconds or when it produces too much
output.

## Features

Only functionality present in the current source is listed.

### Collaboration

| Feature | Details |
| --- | --- |
| Shared workspace | One shared Python file, `main.py`, per room, edited by all members |
| Real-time sync | Yjs document updates over a WebSocket to a per-room Durable Object |
| Presence | Online/offline state for each member; collaborator cursor line notices |
| Invitations | Host creates a revocable invitation link; a new link replaces unused earlier ones |
| Host controls | Host creates invitations, removes members, generates and starts challenges, submits and evaluates |
| Offline resilience | Local copy kept in IndexedDB; automatic reconnect with backoff; visible connection and save status |
| Capacity | Three active members per room; 40 saved rooms per account |

### Python development

| Feature | Details |
| --- | --- |
| Editor | Monaco Editor with Python highlighting and Yjs collaborative binding (`y-monaco`) |
| Lightweight editor | A plain textarea editor (also collaborative) used by default at 700 px wide or less and selectable on any screen |
| Themes | Dark, light and system themes applied to the whole application and to Monaco itself |
| Editor settings | Font size, word wrap, minimap, export of `main.py` |
| Workspace layout | Collapsible, resizable sidebar, inspector and console; editor maximise; keyboard shortcuts (see the in-app shortcuts dialog) |
| Execution | Pyodide 0.26.4, packaged with the app (about 14 MB), run in an opaque-origin iframe and worker |
| Limits | 5 s run time, 32 KB / 200 output messages, 30,000 characters of code, no remote package installation |
| Console | Streamed stdout/stderr, errors, run status, clear and stop controls |

### AI learning

| Feature | Details |
| --- | --- |
| Local AI tutor | Optional, on-device Qwen2.5-Coder 0.5B (with compatible fallbacks); chat and one-click hints |
| Reviewed missions | Ten beginner missions (strings through whole-function debugging) with predictions, notes, hints and a shared fix test; they work without AI |
| Individual checks | A private per-learner check for each mission with saved progress |
| Practice Mode | Free practice, always editable, including after a Learning Mode submission |
| Learning Mode | Host picks topic, level (Beginner, Intermediate, Advanced) and time (5 to 60 minutes) |
| Task generation | The local model drafts a task; CodeNest runs its reference solution and checks in the isolated runner and refuses tasks that fail, after at most two attempts |
| Submission freezing | Submitting (or the deadline) stores an immutable snapshot used for evaluation; live editing continues separately |
| Evaluation | Score out of 10: correctness (up to 6, from measured test results), readability (up to 2) and robustness (up to 2, awarded only if all provided checks pass). Model comments are labelled fallible |

### Accounts and privacy

| Feature | Details |
| --- | --- |
| Email and password | Argon2id verification; session cookie, seven-day lifetime |
| Google sign-in | Available when OAuth credentials are configured (OpenID, email and profile scopes only) |
| Two-step verification | Optional TOTP with single-use recovery codes |
| Session control | Sign out, sign out of all devices, session revocation on credential change |
| Data protection | Email, profile, password verifier, two-step secret and individual progress are encrypted before storage in D1 |
| AI consent | No model request is made before the learner consents to the download |
| Privacy page | In-app `/privacy` page describing stored data |

## Screenshots

Screenshots are stored in `docs/images/`. To add one, place the image there and reference it:

```markdown
![Workspace in dark theme](docs/images/workspace-dark.png)
```

## Technology stack

| Technology | Responsibility in CodeNest |
| --- | --- |
| React 18 | Single-page application UI (`client/src/private`) |
| React Router | Client routes, invitation and authentication redirects |
| Vite | Development server and production build; bundles web workers as ES modules |
| JavaScript (ES modules) | All application, Worker and tooling code; no TypeScript |
| Lucide React | Interface icons |
| Monaco Editor and `@monaco-editor/react` | Code editor, with custom light and dark themes |
| Yjs | CRDT document model for the shared file |
| `y-monaco` | Binds a Yjs text to a Monaco model; uses `y-protocols` for awareness |
| WebSocket (native) | Live room channel between browser and Durable Object |
| Cloudflare Workers | HTTP API, authentication, routing, static-asset serving |
| Workers Static Assets | Serves the built SPA with `/api/*` handled by the Worker first |
| Durable Objects (SQLite-backed) | `PrivateRoom` (room state and sockets), `PasswordBox` (Argon2id), `Gate` (quota counters) |
| D1 (SQLite) | Accounts, sessions, memberships, OAuth requests, individual progress |
| `@noble/hashes` | Argon2id password hashing in the Worker |
| `jose` | Verification of Google ID tokens against Google's key set |
| Web Crypto | AES-GCM encryption, SHA-256 digests, HMAC keyed indexes (`shared/crypto.mjs`) |
| Pyodide 0.26.4 | CPython in WebAssembly for browser-side execution |
| WebLLM (`@mlc-ai/web-llm`) and WebGPU | On-device model inference |
| Qwen2.5-Coder 0.5B Instruct (q4f16_1) | The pinned local tutor model; compatible fallbacks are tried when needed |
| Node.js and npm workspaces | Tooling; the root workspace manages the `client` package |
| Wrangler | Local Worker emulation, D1 migrations, deployment |
| Playwright | Browser end-to-end tests and runner validation |
| Node's built-in test runner | Cryptography, model-download and AI-lifecycle tests |


## System architecture

CodeNest is a static single-page application plus one Cloudflare Worker. Code execution and AI run
in the browser; the Worker holds accounts, memberships and the authoritative room state.

```mermaid
flowchart LR
  subgraph Browser["Learner's browser"]
    UI["React SPA<br/>client/src/private"]
    ED["Monaco / plain editor<br/>+ Yjs document"]
    PY["Python sandbox<br/>opaque iframe + worker<br/>Pyodide"]
    AI["Local AI worker<br/>WebLLM + WebGPU"]
    LS[("IndexedDB / Cache API / localStorage<br/>offline copy, model files, preferences")]
  end

  subgraph CF["Cloudflare"]
    W["Worker<br/>edge/worker.mjs"]
    A["Static Assets<br/>client/dist"]
    PR["Durable Object<br/>PrivateRoom"]
    PB["Durable Object<br/>PasswordBox (Argon2id)"]
    G["Durable Object<br/>Gate (quotas)"]
    D1[("D1 database<br/>accounts, sessions,<br/>memberships, progress")]
  end

  GO["Google OAuth<br/>(optional)"]
  HF["Model host<br/>Hugging Face / GitHub raw<br/>(after consent)"]

  UI -->|HTTPS /api/v2| W
  UI <-->|WebSocket /api/v2/rooms/:id/socket| W
  W --> A
  W --> PR
  W --> PB
  W --> G
  W --> D1
  W <-->|OIDC| GO
  UI --> ED
  ED --> PY
  UI --> AI
  AI -->|one-time download| HF
  UI --- LS
```

### What runs where

| Runs in the browser | Runs on Cloudflare |
| --- | --- |
| React UI, routing, theme and layout | Static asset hosting |
| Editors and the Yjs document | Account, session and Google OAuth handling |
| Python execution (Pyodide sandbox) | Room membership, invitations and host authorization |
| Local AI download, inference, task generation and review | Authoritative room state, deadlines and snapshots (Durable Object) |
| Reference-solution validation of generated tasks | Argon2id password verification, rate limits and quotas |
| Mission checks and local progress cache | Encrypted account data and progress in D1 |

### Authentication and rooms

Requests to `/api/v2/*` are handled by `edge/private-api.mjs`. Non-GET requests and WebSocket
upgrades must carry an `Origin` header matching the site. The Worker authenticates the session
cookie, checks room membership in D1, and forwards room operations to the `PrivateRoom` Durable
Object addressed by room ID.

## Complete project flow

```mermaid
flowchart TD
  A["Open CodeNest"] --> B{"Signed in?"}
  B -->|No| C["Sign in: email/password or Google<br/>optional two-step code"]
  B -->|Yes| D
  C --> D["Rooms dashboard"]
  D --> E["Create room"]
  D --> F["Join with invitation link"]
  E --> G
  F --> G["Local AI setup"]
  G -->|Skip| H
  G -->|Consent, download or reuse cache| I["Tutor ready"]
  I --> H["Collaborative workspace (Practice Mode)"]
  H --> J["Edit main.py together<br/>Yjs over WebSocket"]
  J --> K["Run Python in isolated sandbox"]
  H --> L["Reviewed missions, hints, individual checks"]
  L --> M["Progress saved to account"]
  H -->|Start Learning Mode| N{"Local tutor loaded?"}
  N -->|No| G
  N -->|Yes| O["Host picks topic, level and time"]
  O --> P["Generate task on host device"]
  P --> Q["Run reference solution + checks in sandbox"]
  Q -->|Fails after 2 attempts| O
  Q -->|Verified| R["Host starts shared timer"]
  R --> S["Everyone edits and runs"]
  S -->|Host submits or deadline passes| T["Freeze exact saved code"]
  T --> U["Run checks, local AI feedback, score out of 10"]
  U --> V["Report shown; host returns everyone to Practice Mode"]
  V --> H
```

1. **Open and sign in.** Unauthenticated visitors see the sign-in page. Invitation links
   (`/room/<id>#<invitation>`) are preserved across sign-in so the learner lands in the right room.
2. **Dashboard.** Create a room, join one with an invitation, or reopen a recent room.
3. **Local AI setup.** Each room entry points to an optional setup page that explains device
   requirements and storage, asks for consent, downloads with progress, resumes interrupted
   downloads, or lets the learner continue without AI. The choice is remembered per browser.
4. **Workspace.** Members edit `main.py`; the connection and save status are always visible.
5. **Execute.** *Run* sends the code to the sandboxed runner; output streams to the console.
6. **Practise.** Reviewed missions, hints, predictions and individual checks need no AI.
7. **Learning Mode.** Requires a loaded local tutor on the host. The generated task's reference
   solution must pass its own checks in the sandbox before anyone sees it.
8. **Submission.** The host submits or the server-side deadline passes; the exact saved files are
   frozen. Editing in Practice Mode remains possible without altering the frozen snapshot.
9. **Evaluation and progress.** Results come from measured Python runs plus labelled model comments.
   Individual progress is stored against the learner's account.

## Directory and file hierarchy

```text
CodeNest/
├── client/                                  # React/Vite single-page application (npm workspace)
│   ├── public/                              # Static files copied verbatim into the build
│   │   ├── licenses/                        # Pyodide and Python licence texts
│   │   │   ├── Pyodide-MPL-2.0.txt          # Pyodide licence
│   │   │   └── Python-3.12.1.txt            # Python licence
│   │   ├── _headers                         # Security headers (CSP, HSTS, frame denial) for static assets
│   │   └── THIRD-PARTY-NOTICES.txt          # Third-party software notices
│   ├── src/                                 # Frontend source
│   │   ├── editor/                          # Editor components
│   │   │   ├── CodeEditor.jsx               # Monaco editor, themes and Yjs binding
│   │   │   └── PlainEditor.jsx              # Textarea editor bound to the same Yjs document
│   │   ├── private/                         # The application: routes, pages, dialogs, design system, client logic
│   │   │   ├── AccountDialog.jsx            # Account, password, two-step and session settings
│   │   │   ├── ai-worker.js                 # Web worker hosting the WebLLM engine
│   │   │   ├── ai.js                        # Local AI lifecycle: setup, cache, inference, cancellation
│   │   │   ├── api.js                       # Fetch wrapper for /api/v2 (CSRF-safe same-origin requests)
│   │   │   ├── App.jsx                      # Route table, session loading, authentication redirects, invitation fragments
│   │   │   ├── AuthPage.jsx                 # Sign-in, sign-up and two-step verification
│   │   │   ├── components.jsx               # Shared UI: buttons, menus, theme menu, app bar, modal
│   │   │   ├── layout.jsx                   # Resizable splitters, tabs and persisted layout state
│   │   │   ├── learning.js                  # Task generation, validation, evaluation and scoring
│   │   │   ├── LearningDialog.jsx           # Learning Mode task generation dialog and report view
│   │   │   ├── MissionDialog.jsx            # Mission picker and individual check dialog
│   │   │   ├── model-download.js            # Resumable, hash-verified model download into the Cache API
│   │   │   ├── model-manifest.json          # Pinned model files, sizes and SHA-256 hashes (generated)
│   │   │   ├── PrivacyPage.jsx              # Public privacy disclosure
│   │   │   ├── progress.js                  # Individual progress API client
│   │   │   ├── ProgressPage.jsx             # Mission list and individual progress
│   │   │   ├── RoomPage.jsx                 # Coding workspace (practice and learning modes)
│   │   │   ├── rooms.js                     # Room client: WebSocket, Yjs sync, reconnect, offline copy
│   │   │   ├── RoomsPage.jsx                # Dashboard: create/join rooms, recent rooms
│   │   │   ├── SetupPage.jsx                # Local AI consent, requirements, download and cache status
│   │   │   ├── storage.js                   # IndexedDB helper for local copies
│   │   │   ├── theme.css                    # Design tokens (dark and light), reset, components and workspace styles
│   │   │   ├── theme.js                     # Dark/light/system theme store (localStorage, html[data-theme])
│   │   │   └── TutorPanel.jsx               # AI tutor chat and reviewed hints
│   │   └── main.jsx                         # ACTIVE ENTRY POINT: initialises the theme, mounts the router and private/App.jsx
│   ├── index.html                           # HTML shell; contains the first-paint background style
│   ├── package.json                         # Frontend dependencies and scripts
│   └── vite.config.js                       # Vite config: React plugin, ES-module workers, dev proxy of /api to the Worker
├── docs/                                    # Operational documentation and reliability register
│   ├── DEPLOYMENT.md                        # Cloudflare deployment runbook
│   └── RELIABILITY-AUDIT.md                 # Register of reliability defects and their resolutions
├── edge/                                    # Cloudflare Worker backend
│   ├── private-migrations/                  # D1 migrations applied by Wrangler (the active schema)
│   │   ├── 0002_private_accounts.sql        # Accounts, sessions, OAuth requests, memberships, progress
│   │   └── 0003_remove_workspace_vault.sql  # Replaces the earlier workspace storage format
│   ├── accounts.mjs                         # Authentication, Google OAuth, two-step, account routes; PasswordBox Durable Object
│   ├── private-api.mjs                      # /api/v2 dispatcher: origin check, sessions, rooms
│   ├── private-common.mjs                   # Shared helpers: JSON, errors, origin check, cookies, quotas
│   ├── room.mjs                             # PrivateRoom Durable Object: membership, Yjs state, tasks, deadlines, WebSockets
│   └── worker.mjs                           # WORKER ENTRY POINT: routing, security headers, Durable Object exports
├── scripts/                                 # Development, validation and deployment utilities
│   ├── check-source.mjs                     # Static source validation (npm run check)
│   ├── deploy-guard.mjs                     # Pre-deploy gate (npm run deploy)
│   ├── import-google-client.mjs             # Local-only helper to store Google OAuth credentials without logging them
│   ├── prepare-ai-manifest.mjs              # Regenerates the pinned model manifest from the model host
│   ├── prepare-python.mjs                   # Copies Pyodide assets into client/public/python (run by npm run build)
│   ├── runner-harness.mjs                   # Local server for the browser runner test page
│   ├── seed-private-tests.mjs               # Creates four synthetic accounts in the local database
│   ├── setup-local-secrets.mjs              # Generates local encryption keys into .dev.vars
│   ├── source-fingerprint.mjs               # Hashes the source tree for deployment evidence
│   ├── validate-private-ai.mjs              # End-to-end local AI journey with a persistent test profile
│   ├── validate-runner.mjs                  # Runs the Python sandbox checks in a real browser
│   └── verify-private-storage.mjs           # Confirms personal fields are ciphertext in the local database
├── shared/                                  # Modules used by both the Worker and the browser
│   ├── crypto.mjs                           # AES-GCM, SHA-256, keyed indexes, constant-time compare
│   └── missions.mjs                         # The ten reviewed missions with tests, hints and notes
├── tests/                                   # Automated tests
│   ├── e2e/                                 # Playwright browser journeys
│   │   ├── private-security.spec.mjs        # Privacy, CSRF, two-step, sessions, curriculum and progress
│   │   └── private.spec.mjs                 # Accounts, rooms, three-member collaboration
│   ├── ai-lifecycle.mjs                     # AI lifecycle and report tests with simulated devices
│   ├── browser-runner.html                  # Page used by the sandbox validation
│   ├── browser-runner.mjs                   # Sandbox checks that run all ten missions and isolation probes
│   ├── model-download.test.mjs              # Model download, resume and cache tests
│   ├── private-helpers.mjs                  # Shared Playwright helpers for the private journeys
│   └── security.test.mjs                    # Cryptography unit tests
├── .dev.vars.example                        # Template for local Worker secrets
├── .gitignore                               # Ignored files
├── package-lock.json                        # Locked dependency tree
├── package.json                             # Root manifest: scripts, workspace, Wrangler and test tooling
├── playwright.config.mjs                    # Playwright configuration
├── README.md                                # This document
└── wrangler.jsonc                           # Worker, assets, Durable Object and D1 configuration
```

The tree above is generated from the repository after cleanup; build output, `node_modules/`, local
secrets and test artifacts are excluded. A few points that are easy to get wrong:

- **Frontend entry point:** `client/src/main.jsx` mounts `client/src/private/App.jsx`. The `private`
  directory is the application namespace: routes, pages, dialogs, design system and client logic.
  Editors live in `editor/`, the Python sandbox in `python/`, and code shared with the Worker in
  `shared/`.
- **Backend entry point:** `edge/worker.mjs`, a Cloudflare Worker. There is no Node server.
- **Durable Objects:** `edge/worker.mjs` exports the `Gate` (quota counters) and `Room` classes
  alongside `PrivateRoom` and `PasswordBox`. All exported classes are declared in the Durable Object
  migrations in `wrangler.jsonc` and are kept so that migration history stays consistent.
- **Routing:** `client/src/private/App.jsx` for browser routes; `edge/private-api.mjs` for API routes.
- **Database migrations:** `edge/private-migrations/` (`migrations_dir` in `wrangler.jsonc`).
- **Configuration:** `wrangler.jsonc` (Worker, assets, Durable Objects, D1), `client/vite.config.js`,
  `playwright.config.mjs`, `client/public/_headers` (static-asset security headers).

## Application architecture in detail

### Frontend architecture

- **Entry and routing.** `main.jsx` calls `initTheme()` and renders `BrowserRouter` around `App.jsx`,
  which loads the session (`GET /api/v2/me`) and provides it through context. Routes:

  | Route | Page |
  | --- | --- |
  | `/login` (when signed out) | Sign-in, sign-up, two-step verification |
  | `/rooms` (default) | Dashboard |
  | `/room/:roomId` | Workspace in Practice Mode (invitation in the URL fragment) |
  | `/room/:roomId/setup` | Local AI setup |
  | `/room/:roomId/learn` | Workspace in Learning Mode |
  | `/progress` | Missions and individual progress |
  | `/privacy` | Privacy disclosure (public) |

  An invitation fragment is stored in `sessionStorage` while the visitor signs in, then replayed.
- **Design system.** `theme.css` defines CSS custom properties for two deliberately separate palettes
  (`:root[data-theme=dark]` and `[data-theme=light]`), a small reset, control sizes and all component
  styles. `theme.js` stores the preference (`light`, `dark`, `system`) in `localStorage`, applies it to
  `<html data-theme>` before first render and follows the operating-system setting in System mode.
  `components.jsx` holds shared controls (buttons, icon buttons with tooltips, accessible menus, theme
  and account menus, the application bar, the modal built on `<dialog>`).
- **Workspace.** `RoomPage.jsx` composes a top bar, an icon rail, an Explorer/Team sidebar, an editor
  with a file tab and toolbar, a resizable console, and an inspector with Lesson/Challenge and Tutor
  tabs. `layout.jsx` provides keyboard-accessible splitters and persists panel sizes. Shortcuts use
  the Alt key to avoid Monaco's own bindings and are listed in the in-app dialog.
- **Monaco integration.** `editor/CodeEditor.jsx` registers two Monaco themes that mirror the design
  tokens and switches them with the application theme. Monaco's accessibility mode is left on automatic
  detection (screen-reader optimisation is applied when a screen reader is detected, not forced). A
  `MonacoBinding` connects the Yjs text to the Monaco model. `PlainEditor.jsx` offers the same Yjs-bound document in a textarea.
- **Responsive behaviour.** Above 1000 px the panels are docked; between 760 and 1000 px the sidebar
  becomes an overlay; at 760 px and below the workspace becomes a single scrolling column. At 700 px
  and below the plain editor is the default (the Monaco editor can still be selected).

### Backend and API architecture

`edge/worker.mjs` serves static assets and routes `/api/v2/*` to `edge/private-api.mjs`.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v2/auth/config` | Whether Google sign-in is configured, signup mode, release |
| `POST /api/v2/auth/password/register`, `.../password/login`, `.../mfa/login` | Email/password sign-up, sign-in, two-step sign-in |
| `GET /api/v2/auth/google/start`, `.../google/callback` | Google OpenID Connect with state, nonce and PKCE |
| `POST /api/v2/auth/logout`, `.../logout-all` | End this session, or all sessions |
| `GET /api/v2/me` | Current account, saved rooms and individual progress |
| `POST /api/v2/account/profile`, `.../password`, `.../mfa`, `.../mfa/disable` | Account management |
| `POST /api/v2/progress` | Save individual progress for the signed-in account |
| `POST /api/v2/rooms` | Create a room |
| `POST /api/v2/rooms/:id/join` | Join with an invitation |
| `GET /api/v2/rooms/:id/state` | Room state for a member |
| `GET /api/v2/rooms/:id/socket` | WebSocket upgrade for live editing |
| `POST /api/v2/rooms/:id/invite`, `.../remove`, `.../task` | Host actions: invitations, removal, challenge lifecycle |

- **Authorization.** Every route except authentication requires a valid session. Room routes also
  require membership; host actions require the owner role, checked inside the Durable Object.
- **Validation.** Room IDs, invitation tokens and request sizes are validated; bodies are
  size-capped; mutating requests and WebSocket upgrades must carry a same-origin `Origin` header.
- **Persistence.** D1 for accounts and progress, Durable Object storage for rooms (below).
- **Errors.** Application errors return a message and status; unexpected failures return a generic
  message without logging paths, query strings, profiles or workspace content.

### Real-time collaboration

1. The client opens `wss://<host>/api/v2/rooms/:id/socket`. The Worker authenticates the session and
   membership and forwards the upgrade to the room's `PrivateRoom` Durable Object.
2. The room sends its current state and Yjs snapshot. The client applies it to a local `Y.Doc`.
3. Local edits become Yjs updates tagged with a sequence number and the room revision they build on.
   The Durable Object validates and applies them, then broadcasts to other members.
4. Presence is derived from the sockets currently attached to the object; cursor lines are broadcast
   as lightweight messages. Closing codes distinguish expired sessions (`4001`) from removal or lost
   access.
5. On disconnect the client keeps a copy in IndexedDB, shows its connection and save state,
   reconnects with exponential backoff, and resends unsaved changes.
6. Learning tasks, submissions, reports and deadlines are also held in the Durable Object. An
   alarm freezes the submission when the deadline passes, even if no one is connected.

### Python execution architecture

`python/runner.js` creates a hidden `<iframe sandbox="allow-scripts">` (no `allow-same-origin`, so it
has an opaque origin) whose `srcdoc` carries a Content-Security-Policy of `default-src 'none'` with
`connect-src 'none'`. Inside, a blob worker (`python/python-worker.js`) loads the packaged Pyodide
from `client/public/python` (copied there by `scripts/prepare-python.mjs`) and runs the code.
Output is streamed back with `postMessage`. Limits: five seconds of execution, 200 messages and
32 KB of output, 30,000 characters of code, two minutes to load Pyodide on first use. When a limit
is hit or the learner presses Stop, the iframe is destroyed and a fresh one is created for the next
run. The same runner executes reference solutions during task generation and the checks during
evaluation.

### AI architecture

- **Consent and device check.** `SetupPage.jsx` explains requirements and requires explicit consent
  before any model request. `ai.js` inspects WebGPU adapter features and storage.
- **Model selection.** The pinned model is Qwen2.5-Coder 0.5B Instruct (q4f16_1), described in
  `model-manifest.json` (about 290 MB, 4,096-token context, about 945 MB of GPU memory). Compatible
  alternatives (a q4f32 build and SmolLM2 360M) are tried when `shader-f16` is unavailable.
- **Download.** `model-download.js` fetches files in 8 MiB parts into the Cache API, resumes
  interrupted downloads, and verifies pinned SHA-256 hashes before the model is considered ready.
- **Inference.** `ai-worker.js` hosts the WebLLM engine in a worker so the UI stays responsive.
  Requests have a timeout, a Stop button, elapsed-time feedback, and error recovery messages. GPU
  loss terminates the engine and keeps the cache.
- **Use.** The tutor answers questions about the shared code; `learning.js` asks for structured JSON
  tasks and reviews. Generated tasks must pass their own reference solution in the Python sandbox.
  Evaluation points for correctness come from measured test results; the model contributes
  readability and robustness estimates and labelled comments.
- **Caching and preference.** The browser keeps the downloaded files; the Local AI choice is stored
  once per browser profile; a previously enabled tutor is restored automatically on room entry.
- **Limitations.** WebGPU is required; small models are slow and make mistakes; clearing site data or
  switching browsers/devices means downloading again.

### Database architecture

D1 (migrations in `edge/private-migrations/`):

| Table | Purpose |
| --- | --- |
| `accounts` | Account ID, keyed email and Google indexes, encrypted profile, encrypted password verifier, encrypted two-step secret, `auth_version`, creation time |
| `account_sessions` | Hashed session token, account, `auth_version`, expiry, authentication time |
| `oauth_requests` | Short-lived encrypted state, nonce and PKCE verifier for Google sign-in |
| `private_memberships` | Which account belongs to which room |
| `private_progress` | Individual progress (JSON) keyed by account and item |
| `retired_room_ids` | Room identifiers queued for Durable Object storage cleanup |

Durable Objects (SQLite-backed): `PrivateRoom` stores room metadata (members, roles, invitation
hash, current challenge, submission, report) and the shared file's Yjs state; `PasswordBox` performs
Argon2id verification; `Gate` stores quota counters.

### Security architecture

See [Security and privacy](#security-and-privacy).

## Prerequisites

| Requirement | Detail |
| --- | --- |
| Node.js | **22 or newer.** Wrangler 4 requires `>=22.0.0` and Vite 8 requires `^20.19 \|\| >=22.12`; the root `package.json` declares `engines.node >=22.0.0` |
| npm | Bundled with Node 22 |
| Git | To clone the repository |
| Browser | Current desktop Chrome or Edge (recommended; required for local AI) |
| WebGPU (optional AI) | Desktop Chrome/Edge with WebGPU. The preferred model needs the `shader-f16` feature |
| AI hardware | About 290 MB download, about 945 MB GPU memory plus browser overhead, and roughly 420 MB browser storage |
| Cloudflare tooling | Wrangler is installed as a dev dependency (`npx wrangler`). Local development needs **no** Cloudflare account or login; remote deployment does |
| Playwright browsers | Browser tests use the system Chrome channel (`channel: 'chrome'`) |

## Installation and local setup

```sh
# 1. Clone and enter the repository
git clone <repository-url> CodeNest
cd CodeNest

# 2. Install dependencies for the root and the client workspace
npm ci

# 3. Generate local encryption secrets into the git-ignored .dev.vars
node scripts/setup-local-secrets.mjs

# 4. Build the client (also copies Pyodide into client/public/python),
#    apply local D1 migrations, and start the local Worker on http://localhost:8787
npm run dev
```

1. `npm ci` installs exactly what `package-lock.json` specifies.
2. `setup-local-secrets.mjs` creates `.dev.vars` with `DATA_ENCRYPTION_KEY` and `IDENTITY_INDEX_KEY`
   if they are missing, and prints no secret values. See [Environment variables](#environment-variables).
3. `npm run dev` runs `npm run build`, then `wrangler d1 migrations apply DB --local`, then
   `wrangler dev --local`. Local state is stored under `.wrangler/`.
4. Open <http://localhost:8787>.

**Verify it works.** The sign-in page loads; create an account with email and password; create a room;
choose **Continue without AI**; press **Run** in the workspace and see the output in the console.
(Google sign-in shows as not configured until you add OAuth credentials.)

Optional: `node scripts/seed-private-tests.mjs` creates four synthetic accounts in the local database
for browser tests; their credentials are written to `test-results/private-fixtures.local.json`.

## Environment variables

Worker secrets are read from `.dev.vars` locally and from Cloudflare secrets in production. A template
is provided as [`.dev.vars.example`](.dev.vars.example). There is no `.env` file for the application.

| Variable | Purpose | Required? | Example |
| --- | --- | --- | --- |
| `DATA_ENCRYPTION_KEY` | AES-GCM key for encrypted account fields | Yes | `<43-character base64url string>` |
| `IDENTITY_INDEX_KEY` | HMAC key for email and Google identity lookup indexes | Yes | `<43-character base64url string>` |
| `GOOGLE_CLIENT_ID` | Google OAuth Web client ID | No (Google sign-in only) | `<id>.apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Web client secret | No (Google sign-in only) | `<secret>` |
| `RELEASE` | Release identifier; set in `wrangler.jsonc` `vars`, not a secret | Preconfigured | `private-learning-2` |
| `CODENEST_TEST_URL` | Base URL for Playwright (default `http://localhost:8787`) | No | `http://localhost:8787` |

If either key is missing, account routes respond with "Account setup is incomplete." Local and
production keys must be different. For Google OAuth locally, register the redirect URI
`http://localhost:8787/api/v2/auth/google/callback`. `scripts/import-google-client.mjs` is a
local-only helper that accepts the client credentials through a loopback form so they are not echoed
in a terminal.

## Running the project

| Command | What it does |
| --- | --- |
| `npm ci` | Install locked dependencies |
| `npm run dev` | Build, apply local migrations, run the Worker locally (primary workflow) |
| `npm start` | Run the Worker locally without rebuilding |
| `npm run build` | Copy Pyodide assets, then produce `client/dist` |
| `npm run db:local` | Apply D1 migrations to the local database |
| `npm run dev -w client` | Vite dev server on port 5173 with hot reload; proxies `/api` to a Worker already running on 8787 (start it with `npm start`) |
| `npm run preview -w client` | Preview the static build only (no API) |
| `npm run check` | Static source validation (run `npm run build` first; it reads the Pyodide assets) |
| `npm run test:e2e` | All Playwright journeys. Add `--project=chromium` to run them in Chrome only |
| `npm run deploy` | Run the deployment guard, then `wrangler deploy` (see [Deployment](#deployment)) |

## Testing and quality assurance

Run browser tests against a local Worker (`npm run dev`). Tests use synthetic local accounts and
never touch production.

| Category | Command | Verifies |
| --- | --- | --- |
| Source validation | `npm run build && npm run check` | Parses every Worker, shared and client module and resolves its imports; checks the ten missions' reviewed content and reference tests are complete; checks the Pyodide asset manifest and sizes (so it needs the build's `client/public/python` first) |
| Cryptography | `node --test tests/security.test.mjs` | Encryption, nonce freshness, tamper and context-substitution rejection, keyed indexes |
| Model download | `node --test tests/model-download.test.mjs` | Resume, bad ranges, hash failure, cancellation, zero-fetch cache reuse |
| AI lifecycle | `node --experimental-vm-modules --test tests/ai-lifecycle.mjs` | Cancellation, stalled setup, retry, stale workers, GPU loss, report accuracy, using simulated devices |
| Collaboration (E2E) | `npx playwright test tests/e2e/private.spec.mjs --project=chromium` | Sign-up, room creation, invitations, three members editing together, presence |
| Privacy and curriculum (E2E) | `npx playwright test tests/e2e/private-security.spec.mjs --project=chromium` | Privacy page, CSRF rejection, two-step recovery, session revocation, mission flow on a phone-sized viewport, progress |
| Python sandbox | `node scripts/runner-harness.mjs`, then `node scripts/validate-runner.mjs --chrome` | All ten missions, network/WebSocket/storage isolation, time and output limits, recovery |
| Local AI journey | `node scripts/validate-private-ai.mjs` | Consented download, task generation, validation, frozen evaluation, cache reuse (needs WebGPU and the model download) |
| Storage inspection | `node scripts/verify-private-storage.mjs` | Personal fields in the local D1 database are ciphertext |

The Playwright configuration uses a system Chrome installation. Sign-in is rate limited to 30
attempts per IP per hour, so repeated runs against one local emulator may need to wait for the
window to reset.

### Reliability record

Resolved reliability and security defects, with the checks that cover them, are listed in
[docs/RELIABILITY-AUDIT.md](docs/RELIABILITY-AUDIT.md).

## Deployment

CodeNest deploys to Cloudflare Workers with Static Assets, D1 and SQLite-backed Durable Objects. The
full runbook (prerequisites, secrets, migrations, the deployment guard and its required evidence,
verification and rollback) is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). In outline:

```sh
npm run build && npm run check          # validate
npx wrangler d1 migrations apply DB --remote
npx wrangler secret put DATA_ENCRYPTION_KEY   # and IDENTITY_INDEX_KEY, optional Google secrets
npm run deploy                          # guard, then wrangler deploy
```

Before deploying your own instance, set `account_id` and the D1 `database_id` in `wrangler.jsonc` to
your own Cloudflare values.

## Security and privacy

| Area | How it works |
| --- | --- |
| Authentication | Argon2id (2 iterations, 19 MiB, one lane) in a Durable Object; Google OpenID Connect with `state`, `nonce` and PKCE; optional TOTP with single-use recovery codes. Session tokens are random, stored only as hashes, and sent in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS) valid for seven days |
| Session control | Sessions carry an `auth_version`; sign-out, sign-out-everywhere and credential changes invalidate sessions; rooms close sockets of revoked sessions |
| Request integrity | Mutating requests and WebSocket upgrades require a same-origin `Origin`; request bodies are size-limited and validated |
| Authorization | Room routes require membership; host-only actions are enforced in the room Durable Object; removed members cannot rejoin |
| Rate limiting | Per-IP, per-email and global quotas via the `Gate` Durable Object |
| Data protection | Email, profile, password verifier and two-step secret are AES-GCM encrypted before D1; unique indexes use HMAC keys. Secrets live outside Git and D1 |
| Python sandbox | Opaque-origin iframe, no network, no application storage, bounded time and output, destroyed after each run |
| AI | Consent before download; pinned, hash-verified model files; inference stays in the browser; no model API |
| Transport headers | HSTS, `nosniff`, `Referrer-Policy: no-referrer`, frame denial, `Permissions-Policy` and a CSP on pages; API responses repeat the transport headers |
| Testing | Cryptography unit tests, a CSRF/privacy/session E2E test, sandbox isolation probes |

### Data protection boundaries

- Room content (code, challenges, submissions and reports) is protected in transit by HTTPS and is
  stored in the room's Durable Object; it is not end-to-end encrypted.
- Individual progress is stored in D1 and returned only to the account that owns it.
- Operational metadata such as member IDs, roles, timestamps and deadlines is stored unencrypted.
- Removing a member ends their future access; it cannot recall copies they already saved or exported.
- The page Content-Security-Policy is one layer of protection alongside input validation,
  same-origin checks and the sandboxed runner.
- The Python sandbox relies on browser isolation features and is intended as defence in depth.
- AI scores and comments are practice feedback from a small on-device model, not formal grades.
- Operators must keep a secure backup of the encryption keys; encrypted fields cannot be recovered
  without them.

## Limitations and scope

- **Rooms:** three members per room and one shared Python file (`main.py`).
- **Local AI:** requires desktop Chrome or Edge with WebGPU. The model must be downloaded once per
  browser profile and runs more slowly than hosted models. All other features work without it.
- **Accounts:** account deletion and administrative room restoration are not currently offered.
- **Capacity:** per-account and per-deployment limits keep an instance within platform quotas; see
  [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#built-in-application-limits).
- **Python:** code runs in an isolated browser sandbox with no network access and no package
  installation; each run starts from a clean environment.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `npm ci` or Wrangler errors about Node | Use Node 22 or newer (`node --version`) |
| `npm run dev` warns "Unable to fetch the Request.cf object" | Harmless offline warning from Wrangler; local development continues |
| Port 8787 already in use | Stop the other Wrangler process, or pass another `--port` to `npx wrangler dev --local` (and set `CODENEST_TEST_URL` for tests) |
| Wrangler asks you to log in | Not needed for `--local` development; only remote D1 and deployment require `wrangler login` |
| "Account setup is incomplete." | `.dev.vars` is missing `DATA_ENCRYPTION_KEY` or `IDENTITY_INDEX_KEY`; run `node scripts/setup-local-secrets.mjs` and restart |
| Database errors after pulling changes | Run `npm run db:local`; to start clean, stop Wrangler and delete `.wrangler/state` (this removes all local data) |
| "Google sign-in is not configured" | Add `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` to `.dev.vars` with the localhost redirect URI; email/password works without them |
| Too many sign-in attempts during tests | The local limit is 30 per IP per hour; wait or reset the stopped local state |
| Run fails with an `importScripts` / "Unexpected token '<'" error | Pyodide assets are missing from the build; run `npm run build` (it runs `scripts/prepare-python.mjs`) |
| "Python took too long to load" | First run downloads about 14 MB of Pyodide; retry once loaded. After 5 s a run is stopped (check for an infinite loop) |
| Local AI setup says the device is unsupported | WebGPU or `shader-f16` is unavailable; use desktop Chrome/Edge, or continue without AI (reviewed missions and hints still work) |
| Model download interrupted | Reopen setup; saved 8 MiB parts are reused and hashes are re-verified. Clearing site data requires a full download |
| "This browser could not save an offline copy" | Browser storage is blocked or full; export `main.py` from the editor menu and free storage |
| Connection shows "Connecting…" repeatedly | The client retries with backoff; check that the Worker is running and the network allows WebSockets. "Access ended" means your session or membership was revoked; sign in again or ask the host |
| Build failure after editing styles or components | Run `npm run build` and read the first error; `npm run check` reports syntax and import problems |

## Contributing

1. Fork and clone the repository; follow [Installation and local setup](#installation-and-local-setup).
2. Create a branch per change (`fix/...`, `feature/...`, `docs/...`).
3. Keep to the existing structure: UI and client logic in `client/src/private`, editor code in
   `client/src/editor`, the sandbox in `client/src/python`, backend in `edge`, code shared by both in
   `shared`. Match the surrounding style (the code base is plain ES modules without a formatter
   configuration).
4. Run `npm run check`, the unit tests and the relevant browser tests before opening a pull request,
   and describe what you ran.
5. Treat authentication, encryption, room permissions, migrations and sandbox code as protected: keep
   changes minimal, add tests, never log secrets or workspace content, and never weaken a rate limit
   or origin check to make a test pass.
6. Update this README (and `docs/` where relevant) when behaviour, commands or limits change.

## License

All rights reserved. No license for reuse or redistribution has been granted; please contact the
maintainer for permission. Third-party components are covered by their own licenses; see
[`client/public/THIRD-PARTY-NOTICES.txt`](client/public/THIRD-PARTY-NOTICES.txt) and
[`client/public/licenses/`](client/public/licenses).

## Acknowledgments and references

- [React](https://react.dev/), [React Router](https://reactrouter.com/), [Vite](https://vite.dev/), [Lucide](https://lucide.dev/)
- [Monaco Editor](https://microsoft.github.io/monaco-editor/), [`@monaco-editor/react`](https://github.com/suren-atoyan/monaco-react)
- [Yjs](https://docs.yjs.dev/) and [`y-monaco`](https://github.com/yjs/y-monaco)
- [Cloudflare Workers](https://developers.cloudflare.com/workers/), [Durable Objects](https://developers.cloudflare.com/durable-objects/), [D1](https://developers.cloudflare.com/d1/), [Wrangler](https://developers.cloudflare.com/workers/wrangler/)
- [Pyodide](https://pyodide.org/)
- [WebLLM](https://webllm.mlc.ai/) and [Qwen2.5-Coder](https://qwenlm.github.io/blog/qwen2.5-coder-family/)
- [Playwright](https://playwright.dev/)
- [`@noble/hashes`](https://github.com/paulmillr/noble-hashes) and [`jose`](https://github.com/panva/jose)
- [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect)
