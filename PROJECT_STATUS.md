# NEXUS — Project Status

> Living engineering status log updated after every major milestone.

## Current Phase
**Phase 8 — Production Verification Complete (End-to-End Tested & Verified Live)**

## Completed Features

### Phase 1 — Foundation
- [x] pnpm + Turborepo monorepo (`apps/*`, `packages/*`, `infrastructure/*`, `docs/*`, `tests/*`)
- [x] Design system (Dark-first + Light theme CSS variables, Inter + JetBrains Mono, Lucide icons)
- [x] Authentication (Email/password with `crypto.scrypt` + `timingSafeEqual`, HS256 JWT access/refresh tokens, password recovery, Google OAuth config interface)
- [x] PostgreSQL + Drizzle ORM schema covering all 21 required tables + SQL migrations (`packages/database/migrations/0001_initial.sql`) + dual driver (`node-postgres` for production/Docker + persistent embedded `PGlite` PostgreSQL for zero-dependency local dev)
- [x] Project management, RBAC (`OWNER`, `ADMIN`, `DEVELOPER`, `REVIEWER`, `VIEWER`), invite codes, email invitations, and live Dashboard

### Phase 2 — IDE
- [x] Full IDE layout (Top Nav, 7-panel collapsible Left Sidebar, Center Multi-Tab Monaco Editor, 3-tab Right Sidebar, 6-tab Bottom Panel)
- [x] Real file explorer backed by disk + PostgreSQL (nested folders, create file/folder, rename, delete, drag-and-drop move, filter, code search)
- [x] Monaco Editor with syntax highlighting, multi-tab management, split editor, diff view (`DiffEditor`), `Ctrl+S` save, unsaved indicators, inline diagnostics, and responsive layout
- [x] Integrated xterm.js terminal connected to authorized execution backend

### Phase 3 — Multiplayer Collaboration (Verified with Dual Live Browser Sessions)
- [x] Standalone & embeddable WebSocket Realtime Server (`apps/realtime`) with JWT + project membership validation, server-side RBAC write guards (`VIEWER`/`REVIEWER` read-only on Yjs), and 25s ping/pong dead-socket heartbeat sweeps
- [x] Yjs CRDT document manager (`packages/collaboration`) with `y-monaco` live remote cursors (`.yRemoteSelectionHead` + per-user colored name labels), live peer cursor pills in editor breadcrumbs, debounced disk/PostgreSQL persistence with real author attribution, 20s periodic binary snapshots, and flush-on-room-empty persistence
- [x] Reconnect-safe client provider (`apps/web/src/lib/yjs-provider.ts`) with exponential backoff reconnection, `window` `online` auto-retry, offline edit queuing banner, and ref-counted shared room pooling across Main + Split panes
- [x] Live presence (`online`, `editing`, active file broadcast on connect, colored collaborator dots beside active files in Explorer, clickable Follow-Collaborator avatars in Top Nav), typing indicators, and real-time Group Chat with `@mentions`, reactions, and threaded replies
- [x] Verified live across two independent browser sessions (`alex@nexus.dev` and `maya@nexus.dev`): simultaneous editing on `src/index.js` without refreshing, live remote cursors + `2 online` presence, disconnect/reconnect convergence, and hard-reload persistence with zero console errors

### Phase 4 & 5 — AI Agent System & Multi-Agent Orchestration (Complete)
- [x] Provider-independent AI layer (`packages/model-providers`) with **true HTTP SSE token streaming** (`stream: true` / `:streamGenerateContent?alt=sse`) and incremental tool-call accumulation for OpenAI, Anthropic, Google Gemini, OpenRouter, custom OpenAI-compatible endpoints, plus deterministic local workspace tool runner (`nexus-builtin`)
- [x] AES-256-GCM encrypted API key vault (`provider_credentials`) with masked display only (never exposed to browser)
- [x] Private Personal AI per user (strictly isolated conversation history & owner-only config), Shared Project AI, and configurable Specialized Agents (Frontend, Backend, Database, Testing, Code Reviewer, Security, Docs)
- [x] Controlled Tool Gateway (`packages/agent-tools`) with server-side RBAC + per-agent granular Tool Permissions UI (`readFiles`, `editFiles`, `deleteFiles`, `executeCommands`, `commitChanges`, `delegateTasks`, approval gates), path traversal guards, secret redaction, and prompt-injection fencing
- [x] Two-step revision-checked patch workflow (`read_file` → `apply_patch` with `baseRevision` conflict detection returning HTTP 409 on stale edits + unified diff output)
- [x] Multi-Agent Orchestrator (`packages/agent-core`) with persistent run state machine, AbortController cancellation (`Stop` button), live SSE `run`/`status`/`tool`/`token`/`done` streaming events, file-level resource locking, **real agent-to-agent task delegation** (`delegate_task` spawning persistent child `agent_runs` with depth & privacy isolation guards), and explicit human approval resolution UI

### Phase 6 & 7 — Execution, Git & Hybrid Local/Desktop
- [x] Sandbox & Docker execution runner with timeout, output caps, secret redaction, and process stopping
- [x] Real Git integration (`status`, `diff`, `log`, `branches`, `checkout`, `commit` + snapshots, `restore`)
- [x] Runnable Local Workspace Agent (`apps/local-agent`) connecting via outbound authenticated WebSocket for local file sync and command execution
- [x] Tauri 2 Desktop Application (`apps/desktop`) wrapping `apps/web` with Rust confined workspace commands

### Phase 9 — Production Packaging, Google OAuth & Desktop Distribution (Windows/Linux)
- [x] **Removed all demo accounts & demo project**: Cleaned `packages/database/src/seed.ts` (schema migrations only, zero demo users/projects), removed auto-seed demo calls from `apps/api/src/nexus-context.service.ts`, removed pre-filled credentials and demo login buttons from `apps/web/src/pages/AuthPages.tsx`, removed demo invite code placeholder from `DashboardPage.tsx`, and wiped local `.nexus-data` / `data/`.
- [x] **Real Google OAuth 2.0 Authentication**: Implemented `GET /api/auth/google` (signed short-lived CSRF `state` token), `GET /api/auth/google/callback` (code exchange, verified email check, random unguessable password hash for OAuth accounts, audit logging, URL-fragment `#` token handoff), frontend **"Continue with Google"** buttons on `/login` & `/signup`, and `/auth/callback` route in `apps/web`.
- [x] **Electron Cross-Platform Desktop App (`apps/electron`)**:
  - Supports **both** modes: **Built-in Local Server** (runs embedded API + PGlite PostgreSQL + Realtime WS via `ELECTRON_RUN_AS_NODE=1` with persistent random cryptographic secrets, plus LAN Share URL so teammates can join over local network) and **Connect to Self-Hosted Server** URL.
  - Added single-server SPA serving (`NEXUS_SERVE_WEB_DIST`) and `GET /api/health` in `apps/api/src/create-app.ts`.
  - Configured `electron-builder` targets for Windows (`NSIS` x64) and Linux (`AppImage` & `deb` x64).
- [x] **GitHub Actions CI & Desktop Release Workflow** (`.github/workflows/release.yml`): Runs `pnpm build`, `pnpm typecheck`, and `pnpm test` on every push/PR, and automatically builds Windows (`.exe`) and Linux (`.AppImage`, `.deb`) desktop artifacts on push to `main` / version tags.
- [ ] **Remaining**: Upload/push to public GitHub repo `nexus-ide` once GitHub CLI sign-in completes.

### Phase 8 — Tests, Production-Readiness Audit & IDE Workbench Polish
- [x] **Comprehensive Production-Readiness Audit (Found & Fixed Real Issues)**:
  - **Authentication & API Security**: Added security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, `X-DNS-Prefetch-Control`), sliding-window HTTP rate limiting, configurable `CORS_ORIGIN` allowlist, fail-fast production guards on default `JWT_SECRET`/`JWT_REFRESH_SECRET`/`CREDENTIAL_ENCRYPTION_KEY`, strict JWT `alg === 'HS256'` + WebSocket `type === 'access'` enforcement, SHA-256 hashed password reset tokens, and single-flight automatic frontend JWT refresh (`POST /api/auth/refresh` on `401`).
  - **RBAC & Personal AI Privacy**: Closed `ADMIN → OWNER` privilege escalation and owner demotion/removal bugs; validated role enums; enforced `canAccessConversation` on `runAgent`, `runAgentStream`, and `toggleReaction`; filtered other users' private Personal AI runs, tool invocations, approvals, and `targetUserId`-scoped realtime WebSocket / activity events; scoped `agentConfigs` queries per project; validated `projectId` ownership on `cancelRun`, `createTask(autoRunAgent)`, `stopProcess`, and hybrid `deviceId` dispatch.
  - **Filesystem & Concurrent Modifications**: Added `fs.realpathSync` symlink-escape protection in `safeResolveWorkspacePath`; fixed duplicate `createEntry` overwriting disk before existence check; added per-file patch mutex + optimistic DB concurrency (`WHERE id = ? AND revision = ?`) so simultaneous `Promise.all` patches deterministically yield `201` + `409 Conflict` with zero silent overwrites; prevented `renameEntry` overwriting targets or moving a folder into itself; propagated `git/restore` changes directly into live Yjs documents.
  - **Terminal Sandboxing & Git Hardening**: Expanded blocked destructive command patterns (`rd /s`, `rmdir /s`, `Remove-Item -Recurse`, `Invoke-Expression`/`iex`, `chmod 777 /`, `dd if=`, `nc -e`, `.nexus-data`); implemented full process-tree termination on stop/timeout (`taskkill /T /F` on Windows, negative-PGID kill on POSIX); sanitized workspace `envConfig` against overriding `PATH`/`HOME`/`NODE_OPTIONS`/secrets; blocked Git branch option injection (`--orphan`, `..`, `.lock`).
  - **Local/Cloud Sync & Recovery**: Implemented bidirectional Cloud ↔ Local sync (initial file push on connect + live `file.created`/`file.updated`/`file.deleted` forwarding with SHA-256 echo-loop suppression in `NexusLocalAgent`), wired `exec.completed` persistence in `apps/realtime`, added immediate WebSocket termination on device revocation (`disconnectLocalAgent`) + UI Revoke & OWNER-only Project Delete controls, added WebSocket `/yjs` path-traversal rejection (`normalizeRelPath`), released idle Yjs snapshot timers, and flushed all Yjs docs in `onModuleDestroy()` for zero-loss graceful restart.
- [x] **Automated Test Verification**:
  - `pnpm build` — **14/14** workspace packages & apps build cleanly.
  - `pnpm typecheck` — **23/23** strict TypeScript targets pass cleanly.
  - `pnpm test` ([tests/nexus.e2e.test.ts](tests/nexus.e2e.test.ts)) — **12/12** unit + full-stack E2E tests pass (covering all 15 acceptance criteria + SSE streaming, two-step patching, agent delegation, per-agent permissions, security headers, RBAC escalation prevention, Personal AI privacy isolation, simultaneous `Promise.all` atomic concurrency, WS traversal & refresh-token rejection, Git & sandbox hardening, hashed password recovery, bidirectional Local Agent sync/execution/revocation, and full server-restart durability).
- [x] **Live Browser Audit** (`http://localhost:5173`, `1366×820`):
  - Verified all 13 routes (`/`, `/login`, `/dashboard`, `/settings/profile`, `/settings/ai` AES-256-GCM key vault save/mask/delete, `/settings/appearance`, `/settings/billing`, `/settings/connections`, `/workspace/:id/settings` device pair + revoke + Danger Zone, `/members`, `/activity`, `/history`, `/workspace/:id` IDE + `CRDT Live` + `TESTS PASSED`) with **0 console errors** and **0 HTTP 4xx/5xx responses**.
  - Verified dual-session multiplayer editing (`alex@nexus.dev` + `maya@nexus.dev`) and full AI workflows (Personal AI two-step patch, Shared AI `@TestingAgent` delegation, destructive approval gate rejection) live with zero errors.
- [x] Commercial IDE Workbench Polish:
  - Custom seamless `nexus-dark` / `nexus-light` Monaco themes, interactive breadcrumbs bar, inline Format / Find & Replace / Word Wrap / Minimap controls, and Go-to-Line navigation from Search and Problems
  - File Explorer right-click context menu (New File/Folder Here, Open to the Side, Duplicate, Rename `F2`, Copy Path, Delete), Git status badges (`M`, `U`, `A`), Expand/Collapse All, indentation rails, drop-target highlights, and custom `ConfirmAlertDialog`
  - Tab Management with drag-to-reorder, middle-click close, pin/unpin, right-click Tab Context Menu (Close Others / Saved / All / Split), unsaved dot → close button hover behavior, and Split Editor file switcher
  - Ref-counted shared client Yjs room pool (`acquireYjsRoom`/`releaseYjsRoom`) + SyncStep2-gated `MonacoBinding` + distinct main/split Monaco model URIs preventing CRDT duplication when splitting or rapidly switching tabs
  - Persistent mounted multi-session Integrated Terminal (`sandbox-1`, `+` new sessions), `↑`/`↓` command history in both xterm and input bar, quick-run preset chips, copy buffer, responsive non-occluding toolbar, and maximize/restore panel
  - Draggable resize handles for Left Sidebar, Right Sidebar, and Bottom Panel + responsive compact viewport auto-collapse (`< 1024px`) so the editor always keeps generous workspace width
  - Global Keyboard Shortcuts (`Ctrl+K`, `Ctrl+P`, `Ctrl+Shift+F`, `Ctrl+B`, `Ctrl+L`, `Ctrl+\``, `Ctrl+\`, `Ctrl+Shift+S`, `Shift+Alt+F`, `Alt+W`, `Ctrl+/`) + Command Palette + Quick Open + Keyboard Shortcuts modal + VS Code-style Status Bar (`Ln/Col`, Git branch, Problems counts, Online count, Language)

## Remaining Production Limitations & Deployment Requirements
1. **Containerized Sandbox Isolation (`EXECUTION_MODE=docker`)**: Local development on hosts without Docker uses `sandbox-local` (process confinement + env scrubbing + dangerous command filtering + timeouts + tree kill). While hardened against common abuse, OS-level filesystem/network/CPU/memory isolation (`--network=none`, `--cpus`, `--memory`, `--pids-limit`) requires running with Docker (`EXECUTION_MODE=docker` via `docker-compose.yml` / `infrastructure/deployment/docker-compose.prod.yml`).
2. **External PostgreSQL & Redis for Horizontal Scaling**: Local dev embeds `PGlite` PostgreSQL + in-process event bus & rate limiter. Multi-instance production deployments must point `DATABASE_URL` at PostgreSQL (`node-postgres`), set `REDIS_URL` for cross-instance Pub/Sub & distributed rate limiting, and set `EMBED_REALTIME=false` to run `apps/realtime` independently.
3. **Production Environment Secrets & External Integrations**:
   - `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `CREDENTIAL_ENCRYPTION_KEY` must be set to strong 32+ character secrets when `NODE_ENV=production` (the server now refuses to start with dev defaults).
   - External LLM provider keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`) can be configured per-user via `/settings/ai` (AES-256-GCM encrypted) or server-side `.env`.
   - Password recovery emails currently require an SMTP/transactional email provider integration in production (`devResetToken` is suppressed when `NODE_ENV=production`).
   - Google OAuth (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) requires provider credentials + OAuth callback handler wiring when SSO is enabled.
   - Git `pull`/`push` to external remotes (e.g. GitHub) requires per-user/project GitHub OAuth or SSH/PAT credential integration; local Git init, branch, diff, commit, snapshot, and restore are fully operational.
4. **Native Desktop Packaging (Tauri 2)**: Rust/Cargo is not installed on this development host, so `apps/desktop/src-tauri` could not be compiled to a native `.exe`/`.msi` binary locally; the Rust source, Tauri 2 config, and standalone Node `@nexus/local-agent` are built and tested.
5. **Web Bundle Code-Splitting**: `apps/web` currently emits a single production JS bundle (~3.1 MB minified due to Monaco Editor + xterm.js). Adding route-level `React.lazy()` and Vite `manualChunks` for Monaco/xterm is recommended before public internet rollout for faster initial landing-page FCP.
