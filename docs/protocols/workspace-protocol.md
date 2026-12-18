# NEXUS Workspace & Realtime Protocols

## 1. Yjs CRDT Channel
- **Endpoint**: `ws://<realtime-host>/yjs/:projectId/:encodedFilePath?token=<jwt>`
- **Authorization**: Validates HS256 JWT + PostgreSQL `project_members` membership before WebSocket upgrade.
- **Framing**: Binary `lib0` frames:
  - `0`: `y-protocols/sync` (SyncStep1, SyncStep2, Update)
  - `1`: `y-protocols/awareness` (Remote user cursors, names, colors, selection ranges)
- **Persistence**: Server debounces Yjs text updates back to `WorkspaceFilesystemService` (incrementing revision + writing `file_versions`) and saves binary Yjs state snapshots (`yjs_state_base64`) to PostgreSQL `files`.

## 2. Project Events & Presence Channel
- **Endpoint**: `ws://<realtime-host>/events/:projectId?token=<jwt>`
- **Server → Client JSON**:
  - `{ "type": "presence.update", "projectId": "...", "users": [...] }`
  - `{ "type": "project.event", "event": { "id", "type", "actorType", "actorId", "payload", "timestamp" } }`
- **Client → Server JSON**:
  - `{ "type": "presence.active_file", "path": "src/index.js" }`
  - `{ "type": "chat.typing", "conversationId": "...", "isTyping": true }`

## 3. Local Workspace Agent Channel
- **Endpoint**: `ws://<realtime-host>/local-agent?token=<devicePairingToken>`
- **Authorization**: SHA-256 hash of pairing token verified against `workspace_devices.token_hash`.
- **Direction**: Outbound authenticated WebSocket from the developer's local workstation (`apps/local-agent` / Tauri 2 desktop) to NEXUS server.
- **Messages**: `server.ack`, `agent.hello`, `sync.manifest`, `file.changed`, `file.deleted`, `file.sync.write`, `file.sync.delete`, `exec.request`, `exec.output`, `exec.completed`, `exec.stop`, `heartbeat`.
