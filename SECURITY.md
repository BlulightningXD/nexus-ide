# NEXUS Security Architecture

## Core Security Controls

1. **Authentication & Sessions**
   - Passwords hashed with Node.js `crypto.scrypt` using unique 16-byte random salts and verified with `crypto.timingSafeEqual`.
   - Short-lived HMAC-SHA256 signed JWT access tokens + refresh tokens.
   - All WebSocket connections (`/yjs`, `/events`, `/local-agent`) authenticate on handshake and verify project membership before joining channels.

2. **Server-Side Authorization (RBAC + AI Policy)**
   - Project roles: `OWNER`, `ADMIN`, `DEVELOPER`, `REVIEWER`, `VIEWER`.
   - Every REST endpoint, WebSocket channel, and AI tool invocation is authorized server-side via `@nexus/permissions`.
   - Personal AI conversations are strictly isolated to their owning user (`ownerId === requesterId`). Other members and agents cannot query them.

3. **Credential Encryption**
   - Provider API keys (`provider_credentials`) are encrypted using **AES-256-GCM** with per-record random IVs and auth tags using `CREDENTIAL_ENCRYPTION_KEY`.
   - Keys are never serialized in API responses or frontend bundles; only masked prefixes/suffixes are returned.

4. **Workspace Isolation & Path Traversal Defense**
   - All file operations resolve paths through a canonical sandbox resolver (`path.resolve(workspaceRoot, relativePath)` verified with `startsWith(workspaceRoot + path.sep)`).
   - Null bytes, `..` traversal, symlinks escaping root, and restricted `.git` object corruption are rejected.

5. **Execution Sandboxing & Secret Redaction**
   - Commands run inside Docker containers (`--network=none`, `--cpus`, `--memory`, `--pids-limit`) when `EXECUTION_MODE=docker`, or inside a restricted workspace process runner (`EXECUTION_MODE=sandbox-local`) with scrubbed environment variables, timeout enforcement, output byte caps, and dangerous command blocking.
   - Execution logs and tool outputs pass through a secret redaction filter (stripping API keys, JWTs, bearer tokens, private keys).

6. **Prompt Injection & Approval Gates**
   - Repository file contents injected into AI prompts are fenced as untrusted data blocks with explicit system instructions not to follow embedded directives.
   - Destructive or sensitive AI tool actions (`delete_file`, `execute_command`, `git_commit`, `git_push`, `install_dependencies`) check the agent's AI permission policy and pause in `AWAITING_APPROVAL` until a human explicitly approves or rejects.

7. **Audit Logging**
   - Auth events, member changes, API key updates, file deletions, command executions, and AI approvals are recorded in `audit_logs`.
