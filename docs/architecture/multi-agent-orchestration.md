# Multi-Agent Orchestration in NEXUS

## Participant Model

1. **Human Users**: Authenticated developers with project-level RBAC (`OWNER`, `ADMIN`, `DEVELOPER`, `REVIEWER`, `VIEWER`).
2. **Personal AI Agents**: One private agent per user per project (`category = PERSONAL`). Conversation threads (`PERSONAL_AI`) are strictly isolated to `ownerUserId`.
3. **Shared Project AI**: One project-wide coordinator (`category = SHARED`, `@SharedAI`) with access to project files, Git state, tasks, and delegation tools.
4. **Specialized Agents**: Configurable role-based agents (`FRONTEND`, `BACKEND`, `DATABASE`, `TESTING`, `CODE_REVIEWER`, `SECURITY`, `DOCUMENTATION`) sharing the unified `AgentOrchestrator` runtime.

## Run State Machine

`IDLE` → `PLANNING` → (`AWAITING_APPROVAL` ⇄) `EXECUTING` → `VALIDATING` → `COMPLETED` | `FAILED` | `CANCELLED`

## Concurrency & Conflict Safety

- **Resource-Aware Locking**: Active agent runs acquire per-file locks (`${projectId}:${path}`) during mutating tool calls (`apply_patch`, `update_file`, `delete_file`, `create_file`).
- **Revision-Checked Patching**: Every file edit verifies `baseRevision === currentRevision`. Competing writes with stale revisions fail with `conflict: true` (HTTP 409) instead of silently overwriting newer edits.
- **Approval Gates**: Sensitive tools (`delete_file`, `execute_command`, `git_commit`, `git_push`) pause in `AWAITING_APPROVAL` and persist an `approvals` record until a human explicitly resolves it.
