import * as crypto from 'crypto';
import * as http from 'http';
import { URL } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { and, eq } from 'drizzle-orm';
import { executions, projectMembers, workspaceDevices, type NexusDb } from '@nexus/database';
import { YjsDocumentManager } from '@nexus/collaboration';
import { WorkspaceFilesystemService, normalizeRelPath } from '@nexus/agent-tools';
import type { NexusEventBus } from '@nexus/events';
import { canPerformProjectAction } from '@nexus/permissions';
import type { AuthTokenPayload, PresenceUser, ProjectRole } from '@nexus/shared-types';
import type { LocalAgentMessage, ServerToLocalAgentMessage } from '@nexus/workspace-protocol';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

export function verifyHs256Jwt(token: string, secret: string): AuthTokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      typ?: string;
    };
    if (header.alg !== 'HS256') return null;
    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');
    const sigBuf = Buffer.from(sigB64);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AuthTokenPayload;
    if (payload.type !== 'access') return null;
    if (payload.exp && Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

interface YjsConnMeta {
  ws: WebSocket;
  userId: string;
  role: ProjectRole;
  canWrite: boolean;
  isAlive: boolean;
  controlledClientIds: Set<number>;
}

interface YjsRoom {
  key: string;
  projectId: string;
  filePath: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, YjsConnMeta>;
}

export interface RealtimeServerHandle {
  server: http.Server;
  port: number;
  getPresence: (projectId: string) => PresenceUser[];
  sendToLocalAgent: (deviceId: string, msg: ServerToLocalAgentMessage) => boolean;
  disconnectLocalAgent: (deviceId: string) => boolean;
  close: () => Promise<void>;
}

export interface StartRealtimeOptions {
  port: number;
  db: NexusDb;
  eventBus: NexusEventBus;
  fsService: WorkspaceFilesystemService;
  yjsManager: YjsDocumentManager;
  jwtSecret: string;
}

export async function startRealtimeServer(opts: StartRealtimeOptions): Promise<RealtimeServerHandle> {
  const { port, db, eventBus, fsService, yjsManager, jwtSecret } = opts;

  const yjsRooms = new Map<string, YjsRoom>();
  const eventClients = new Map<string, Set<{ ws: WebSocket; user: PresenceUser }>>();
  const localAgentSockets = new Map<string, { ws: WebSocket; projectId: string; deviceId: string }>();
  const localExecBuffers = new Map<string, string>();

  const getPresence = (projectId: string): PresenceUser[] => {
    const set = eventClients.get(projectId);
    if (!set) return [];
    const byUser = new Map<string, PresenceUser>();
    for (const c of set) {
      byUser.set(c.user.userId, c.user);
    }
    return Array.from(byUser.values());
  };

  const broadcastPresence = (projectId: string) => {
    const set = eventClients.get(projectId);
    if (!set) return;
    const payload = JSON.stringify({
      type: 'presence.update',
      projectId,
      users: getPresence(projectId),
    });
    for (const c of set) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(payload);
      }
    }
  };

  // Forward project events to authorized WebSocket clients (respecting targetUserId privacy)
  // AND propagate cloud file changes bidirectionally to connected Local Workspace Agents
  const unsubAll = eventBus.subscribeAll((event) => {
    const set = eventClients.get(event.projectId);
    const targetUserId =
      typeof event.payload?.targetUserId === 'string' ? event.payload.targetUserId : null;
    if (set) {
      const payload = JSON.stringify({ type: 'project.event', event });
      for (const c of set) {
        if (targetUserId && c.user.userId !== targetUserId) continue;
        if (c.ws.readyState === WebSocket.OPEN) {
          c.ws.send(payload);
        }
      }
    }

    // Bidirectional Cloud -> Local sync for connected project devices
    if (event.type === 'file.created' || event.type === 'file.updated') {
      const relPath = typeof event.payload?.path === 'string' ? event.payload.path : null;
      const isDir = Boolean(event.payload?.isDirectory);
      if (relPath && !isDir) {
        const projectDevices = Array.from(localAgentSockets.values()).filter(
          (d) => d.projectId === event.projectId && d.ws.readyState === WebSocket.OPEN,
        );
        if (projectDevices.length > 0) {
          void fsService
            .readFile(event.projectId, relPath)
            .then((fileData) => {
              const syncMsg: ServerToLocalAgentMessage = {
                type: 'file.sync.write',
                path: fileData.path,
                content: fileData.content,
                revision: fileData.revision,
              };
              const serialized = JSON.stringify(syncMsg);
              for (const dev of projectDevices) {
                if (dev.ws.readyState === WebSocket.OPEN) dev.ws.send(serialized);
              }
            })
            .catch(() => {});
        }
      }
    } else if (event.type === 'file.deleted') {
      const relPath = typeof event.payload?.path === 'string' ? event.payload.path : null;
      if (relPath) {
        const syncMsg: ServerToLocalAgentMessage = {
          type: 'file.sync.delete',
          path: relPath,
        };
        const serialized = JSON.stringify(syncMsg);
        for (const dev of localAgentSockets.values()) {
          if (dev.projectId === event.projectId && dev.ws.readyState === WebSocket.OPEN) {
            dev.ws.send(serialized);
          }
        }
      }
    }
  });

  const getOrCreateRoom = async (projectId: string, filePath: string): Promise<YjsRoom> => {
    const key = `${projectId}::${filePath}`;
    const existing = yjsRooms.get(key);
    if (existing) return existing;

    const managed = await yjsManager.getOrCreateDoc(projectId, filePath);
    const awareness = new awarenessProtocol.Awareness(managed.doc);
    const room: YjsRoom = {
      key,
      projectId,
      filePath,
      doc: managed.doc,
      awareness,
      conns: new Map(),
    };

    managed.doc.on('update', (update: Uint8Array, origin: unknown) => {
      const originWs =
        origin && typeof origin === 'object' && 'ws' in (origin as Record<string, unknown>)
          ? (origin as YjsConnMeta).ws
          : origin;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);
      for (const conn of room.conns.keys()) {
        if (conn !== originWs && conn.readyState === WebSocket.OPEN) {
          conn.send(message);
        }
      }
    });

    awareness.on(
      'update',
      ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
        const changed = added.concat(updated).concat(removed);
        if (origin && room.conns.has(origin as WebSocket)) {
          const controlled = room.conns.get(origin as WebSocket)!.controlledClientIds;
          added.forEach((id) => controlled.add(id));
          removed.forEach((id) => controlled.delete(id));
        }
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_AWARENESS);
        encoding.writeVarUint8Array(encoder, awarenessProtocol.encodeAwarenessUpdate(awareness, changed));
        const buff = encoding.toUint8Array(encoder);
        for (const conn of room.conns.keys()) {
          if (conn.readyState === WebSocket.OPEN) {
            conn.send(buff);
          }
        }
      },
    );

    yjsRooms.set(key, room);
    return room;
  };

  const server = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'nexus-realtime',
          activeRooms: yjsRooms.size,
          connectedLocalAgents: localAgentSockets.size,
          yjs: yjsManager.getStats(),
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const token = url.searchParams.get('token') ?? '';

      // Route 1: Local Workspace Agent (/local-agent?token=<rawToken>)
      if (url.pathname === '/local-agent') {
        const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
        const devices = await db
          .select()
          .from(workspaceDevices)
          .where(eq(workspaceDevices.tokenHash, tokenHash));
        if (devices.length === 0) {
          socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
          socket.destroy();
          return;
        }
        const device = devices[0];
        wss.handleUpgrade(req, socket, head, (ws) => {
          localAgentSockets.set(device.id, { ws, projectId: device.projectId, deviceId: device.id });
          void db
            .update(workspaceDevices)
            .set({ status: 'online', lastSeenAt: new Date() })
            .where(eq(workspaceDevices.id, device.id));

          void eventBus.publish({
            projectId: device.projectId,
            type: 'device.connected',
            actorType: 'SYSTEM',
            actorId: device.id,
            payload: { deviceId: device.id, name: device.name, platform: device.platform },
          });

          const ack: ServerToLocalAgentMessage = {
            type: 'server.ack',
            deviceId: device.id,
            projectId: device.projectId,
          };
          ws.send(JSON.stringify(ack));

          // Initial Cloud -> Local workspace sync on connect
          void fsService
            .listFlatFiles(device.projectId)
            .then(async (flat) => {
              for (const entry of flat) {
                if (entry.isDirectory || ws.readyState !== WebSocket.OPEN) continue;
                try {
                  const f = await fsService.readFile(device.projectId, entry.path);
                  const syncMsg: ServerToLocalAgentMessage = {
                    type: 'file.sync.write',
                    path: f.path,
                    content: f.content,
                    revision: f.revision,
                  };
                  ws.send(JSON.stringify(syncMsg));
                } catch {
                  // skip unreadable
                }
              }
            })
            .catch(() => {});

          ws.on('message', async (raw) => {
            try {
              const msg = JSON.parse(raw.toString()) as LocalAgentMessage;
              if (msg.type === 'agent.hello') {
                await db
                  .update(workspaceDevices)
                  .set({
                    platform: msg.platform,
                    localPath: msg.localPath,
                    status: 'online',
                    lastSeenAt: new Date(),
                  })
                  .where(eq(workspaceDevices.id, device.id));
              } else if (msg.type === 'file.changed') {
                try {
                  const cur = await fsService.readFile(device.projectId, msg.path);
                  if (cur.content !== msg.content) {
                    await fsService.applyPatch(device.projectId, {
                      path: msg.path,
                      baseRevision: cur.revision,
                      fullContent: msg.content,
                      authorType: 'USER',
                      authorId: device.userId,
                      summary: `Synced from local device ${device.name}`,
                    });
                  }
                } catch {
                  await fsService.createEntry({
                    projectId: device.projectId,
                    path: msg.path,
                    isDirectory: false,
                    content: msg.content,
                    authorType: 'USER',
                    authorId: device.userId,
                  });
                }
              } else if (msg.type === 'file.deleted') {
                await fsService.deleteEntry({
                  projectId: device.projectId,
                  path: msg.path,
                  authorType: 'USER',
                  authorId: device.userId,
                });
              } else if (msg.type === 'exec.output') {
                const prev = localExecBuffers.get(msg.executionId) ?? '';
                if (prev.length < 262144) {
                  localExecBuffers.set(msg.executionId, prev + msg.chunk);
                }
                await eventBus.publish({
                  projectId: device.projectId,
                  type: 'execution.output',
                  actorType: 'SYSTEM',
                  actorId: device.id,
                  payload: { executionId: msg.executionId, chunk: msg.chunk, deviceId: device.id },
                });
              } else if (msg.type === 'exec.completed') {
                const collectedOutput = localExecBuffers.get(msg.executionId) ?? '';
                localExecBuffers.delete(msg.executionId);
                const status = msg.exitCode === 0 ? 'COMPLETED' : 'FAILED';
                await db
                  .update(executions)
                  .set({
                    status,
                    exitCode: msg.exitCode,
                    output: collectedOutput,
                    durationMs: msg.durationMs,
                    completedAt: new Date(),
                  })
                  .where(and(eq(executions.id, msg.executionId), eq(executions.projectId, device.projectId)));
                await eventBus.publish({
                  projectId: device.projectId,
                  type: 'execution.completed',
                  actorType: 'SYSTEM',
                  actorId: device.id,
                  payload: {
                    executionId: msg.executionId,
                    deviceId: device.id,
                    status,
                    exitCode: msg.exitCode,
                    durationMs: msg.durationMs,
                  },
                });
              } else if (msg.type === 'heartbeat') {
                await db
                  .update(workspaceDevices)
                  .set({ lastSeenAt: new Date() })
                  .where(eq(workspaceDevices.id, device.id));
              }
            } catch {
              // ignore bad payload
            }
          });

          ws.on('close', () => {
            localAgentSockets.delete(device.id);
            void db
              .update(workspaceDevices)
              .set({ status: 'offline', lastSeenAt: new Date() })
              .where(eq(workspaceDevices.id, device.id));
            void eventBus.publish({
              projectId: device.projectId,
              type: 'device.disconnected',
              actorType: 'SYSTEM',
              actorId: device.id,
              payload: { deviceId: device.id, name: device.name },
            });
          });
        });
        return;
      }

      // Routes 2 & 3 require JWT + Project Membership
      const userPayload = verifyHs256Jwt(token, jwtSecret);
      if (!userPayload) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      const pathParts = url.pathname.split('/').filter(Boolean);
      const mode = pathParts[0]; // 'yjs' | 'events'
      const projectId = pathParts[1];
      if (!projectId || (mode !== 'yjs' && mode !== 'events')) {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      const membership = await db
        .select()
        .from(projectMembers)
        .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userPayload.sub)));
      if (membership.length === 0) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      if (mode === 'events') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          const presence: PresenceUser = {
            userId: userPayload.sub,
            name: userPayload.name,
            handle: userPayload.handle,
            avatarColor: userPayload.avatarColor,
            activeFile: null,
            status: 'online',
            lastSeenAt: new Date().toISOString(),
          };
          const clientEntry = { ws, user: presence };
          if (!eventClients.has(projectId)) eventClients.set(projectId, new Set());
          eventClients.get(projectId)!.add(clientEntry);

          broadcastPresence(projectId);
          void eventBus.publish({
            projectId,
            type: 'user.joined',
            actorType: 'USER',
            actorId: userPayload.sub,
            payload: { user: presence },
          });

          ws.on('message', (raw) => {
            try {
              const data = JSON.parse(raw.toString()) as any;
              if (data.type === 'presence.active_file') {
                clientEntry.user.activeFile = typeof data.path === 'string' ? data.path : null;
                clientEntry.user.status = data.path ? 'editing' : 'online';
                clientEntry.user.lastSeenAt = new Date().toISOString();
                broadcastPresence(projectId);
              } else if (data.type === 'chat.typing') {
                void eventBus.publish({
                  projectId,
                  type: 'chat.typing',
                  actorType: 'USER',
                  actorId: userPayload.sub,
                  payload: {
                    conversationId: data.conversationId,
                    userId: userPayload.sub,
                    name: userPayload.name,
                    isTyping: Boolean(data.isTyping),
                  },
                });
              }
            } catch {
              // ignore invalid JSON
            }
          });

          ws.on('close', () => {
            eventClients.get(projectId)?.delete(clientEntry);
            broadcastPresence(projectId);
            void eventBus.publish({
              projectId,
              type: 'user.left',
              actorType: 'USER',
              actorId: userPayload.sub,
              payload: { userId: userPayload.sub, name: userPayload.name },
            });
          });
        });
        return;
      }

      // mode === 'yjs': /yjs/:projectId/:encodedFilePath (or y-websocket appends /<roomName>)
      const encodedFile = pathParts.slice(2).join('/');
      let filePath = '';
      try {
        filePath = normalizeRelPath(decodeURIComponent(encodedFile));
      } catch {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }
      if (!filePath) {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      const room = await getOrCreateRoom(projectId, filePath);
      const memberRole = membership[0].role as ProjectRole;
      const canWrite = canPerformProjectAction(memberRole, 'files.write');

      wss.handleUpgrade(req, socket, head, (ws) => {
        const meta: YjsConnMeta = {
          ws,
          userId: userPayload.sub,
          role: memberRole,
          canWrite,
          isAlive: true,
          controlledClientIds: new Set(),
        };
        room.conns.set(ws, meta);
        void yjsManager.getOrCreateDoc(projectId, filePath).then((m) => {
          m.activeClients = room.conns.size;
        });

        ws.on('pong', () => {
          meta.isAlive = true;
        });

        // Send sync step 1
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MSG_SYNC);
        syncProtocol.writeSyncStep1(encoder, room.doc);
        ws.send(encoding.toUint8Array(encoder));

        // Send current awareness states (cursors / selections)
        const awarenessStates = room.awareness.getStates();
        if (awarenessStates.size > 0) {
          const awEncoder = encoding.createEncoder();
          encoding.writeVarUint(awEncoder, MSG_AWARENESS);
          encoding.writeVarUint8Array(
            awEncoder,
            awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(awarenessStates.keys())),
          );
          ws.send(encoding.toUint8Array(awEncoder));
        }

        ws.on('message', (data: Buffer) => {
          meta.isAlive = true;
          try {
            const uint8 = new Uint8Array(data);
            const decoder = decoding.createDecoder(uint8);
            const messageType = decoding.readVarUint(decoder);

            if (messageType === MSG_SYNC) {
              // Enforce RBAC on write mutations: VIEWER/REVIEWER can sync-read (SyncStep1), never apply document updates
              const peekDecoder = decoding.createDecoder(uint8);
              decoding.readVarUint(peekDecoder); // MSG_SYNC
              const syncSubType = decoding.readVarUint(peekDecoder);
              const isMutation =
                syncSubType === syncProtocol.messageYjsSyncStep2 ||
                syncSubType === syncProtocol.messageYjsUpdate;
              if (isMutation && !meta.canWrite) {
                return;
              }

              const respEncoder = encoding.createEncoder();
              encoding.writeVarUint(respEncoder, MSG_SYNC);
              syncProtocol.readSyncMessage(decoder, respEncoder, room.doc, meta);
              if (encoding.length(respEncoder) > 1) {
                ws.send(encoding.toUint8Array(respEncoder));
              }
            } else if (messageType === MSG_AWARENESS) {
              awarenessProtocol.applyAwarenessUpdate(
                room.awareness,
                decoding.readVarUint8Array(decoder),
                ws,
              );
            }
          } catch {
            // ignore malformed binary frames
          }
        });

        ws.on('close', () => {
          const closedMeta = room.conns.get(ws);
          room.conns.delete(ws);
          if (closedMeta && closedMeta.controlledClientIds.size > 0) {
            awarenessProtocol.removeAwarenessStates(
              room.awareness,
              Array.from(closedMeta.controlledClientIds),
              null,
            );
          }
          void yjsManager.getOrCreateDoc(projectId, filePath).then((m) => {
            m.activeClients = room.conns.size;
          });
          if (room.conns.size === 0) {
            void yjsManager.onRoomEmpty(projectId, filePath);
          }
        });
      });
    } catch {
      socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
      socket.destroy();
    }
  });

  // Heartbeat sweep every 25s to detect dropped TCP connections and clear stale cursors
  const heartbeatInterval = setInterval(() => {
    for (const room of yjsRooms.values()) {
      for (const [ws, meta] of room.conns.entries()) {
        if (!meta.isAlive) {
          ws.terminate();
          continue;
        }
        meta.isAlive = false;
        try {
          ws.ping();
        } catch {
          ws.terminate();
        }
      }
    }
  }, 25000);

  await new Promise<void>((resolve) => {
    server.listen(port, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;

  return {
    server,
    port: actualPort,
    getPresence,
    sendToLocalAgent: (deviceId, msg) => {
      const target = localAgentSockets.get(deviceId);
      if (!target || target.ws.readyState !== WebSocket.OPEN) return false;
      target.ws.send(JSON.stringify(msg));
      return true;
    },
    disconnectLocalAgent: (deviceId) => {
      const target = localAgentSockets.get(deviceId);
      if (!target) return false;
      localAgentSockets.delete(deviceId);
      try {
        target.ws.close(4001, 'Device revoked');
      } catch {
        target.ws.terminate();
      }
      return true;
    },
    close: async () => {
      clearInterval(heartbeatInterval);
      unsubAll();
      await yjsManager.flushAll();
      wss.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
