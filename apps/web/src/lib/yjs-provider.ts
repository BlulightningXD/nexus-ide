import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

export interface RemoteFilePeer {
  clientId: number;
  name: string;
  handle: string;
  color: string;
  line?: number;
  column?: number;
}

export interface NexusYjsProviderOptions {
  wsUrl: string;
  doc: Y.Doc;
  user: { name: string; color: string; handle: string };
  onStatusChange?: (status: 'connecting' | 'connected' | 'disconnected') => void;
  onSynced?: () => void;
}

/**
 * Reconnect-safe Yjs WebSocket + Awareness provider talking directly to NEXUS Realtime Server.
 * Features exponential backoff reconnection, offline edit buffering, instant resync on reconnect,
 * per-client remote cursor CSS styling, and live peer cursor metadata.
 */
export class NexusYjsProvider {
  public readonly awareness: awarenessProtocol.Awareness;
  public synced = false;
  public status: 'connecting' | 'connected' | 'disconnected' = 'connecting';
  public offlinePendingUpdates = 0;

  private ws: WebSocket | null = null;
  private destroyed = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private styleEl: HTMLStyleElement | null = null;
  private statusListeners = new Set<
    (st: 'connecting' | 'connected' | 'disconnected', pending: number) => void
  >();
  private peerListeners = new Set<(peers: RemoteFilePeer[]) => void>();
  private syncResolvers: Array<() => void> = [];

  constructor(private readonly opts: NexusYjsProviderOptions) {
    this.awareness = new awarenessProtocol.Awareness(opts.doc);
    this.awareness.setLocalStateField('user', {
      name: opts.user.name,
      color: opts.user.color,
      handle: opts.user.handle,
    });
    if (opts.onStatusChange) {
      this.statusListeners.add((st) => opts.onStatusChange?.(st));
    }

    opts.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
    this.awareness.on('change', this.handleAwarenessChange);
    window.addEventListener('online', this.handleBrowserOnline);
    this.connect();
  }

  onStatus(
    cb: (st: 'connecting' | 'connected' | 'disconnected', pending: number) => void,
  ): () => void {
    this.statusListeners.add(cb);
    cb(this.status, this.offlinePendingUpdates);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  onPeersChange(cb: (peers: RemoteFilePeer[]) => void): () => void {
    this.peerListeners.add(cb);
    cb(this.getRemotePeers());
    return () => {
      this.peerListeners.delete(cb);
    };
  }

  updateCursor(line: number, column: number): void {
    if (this.destroyed) return;
    this.awareness.setLocalStateField('cursor', { line, column });
  }

  getRemotePeers(): RemoteFilePeer[] {
    const peers: RemoteFilePeer[] = [];
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.opts.doc.clientID) return;
      const u = state.user as { name?: string; handle?: string; color?: string } | undefined;
      if (!u?.name) return;
      const cur = state.cursor as { line?: number; column?: number } | undefined;
      peers.push({
        clientId,
        name: u.name,
        handle: u.handle ?? u.name.toLowerCase(),
        color: u.color ?? '#6366f1',
        line: cur?.line,
        column: cur?.column,
      });
    });
    return peers;
  }

  waitUntilSynced(timeoutMs = 3000): Promise<void> {
    if (this.synced) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = window.setTimeout(finish, timeoutMs);
      this.syncResolvers.push(finish);
    });
  }

  forceReconnect(): void {
    if (this.destroyed) return;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.connect();
  }

  private handleBrowserOnline = () => {
    if (!this.destroyed && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
      this.forceReconnect();
    }
  };

  private emitStatus(st: 'connecting' | 'connected' | 'disconnected') {
    this.status = st;
    for (const cb of this.statusListeners) cb(st, this.offlinePendingUpdates);
  }

  private connect() {
    if (this.destroyed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.emitStatus('connecting');
    const ws = new WebSocket(this.opts.wsUrl);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onopen = () => {
      this.reconnectAttempt = 0;
      this.emitStatus('connected');

      // Exchange state vectors so both server edits and any local offline edits merge cleanly
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_SYNC);
      syncProtocol.writeSyncStep1(encoder, this.opts.doc);
      ws.send(encoding.toUint8Array(encoder));

      // Re-publish local awareness (user identity + cursor)
      const awEncoder = encoding.createEncoder();
      encoding.writeVarUint(awEncoder, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        awEncoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.opts.doc.clientID]),
      );
      ws.send(encoding.toUint8Array(awEncoder));
    };

    ws.onmessage = (event) => {
      try {
        const data = new Uint8Array(event.data as ArrayBuffer);
        const decoder = decoding.createDecoder(data);
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MSG_SYNC) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_SYNC);
          const syncType = syncProtocol.readSyncMessage(decoder, encoder, this.opts.doc, this);
          if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
            ws.send(encoding.toUint8Array(encoder));
          }
          if (syncType === syncProtocol.messageYjsSyncStep2) {
            this.offlinePendingUpdates = 0;
            this.emitStatus('connected');
            if (!this.synced) {
              this.synced = true;
              this.opts.onSynced?.();
              const pending = this.syncResolvers.splice(0);
              pending.forEach((fn) => fn());
            }
          }
        } else if (messageType === MSG_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(
            this.awareness,
            decoding.readVarUint8Array(decoder),
            this,
          );
        }
      } catch {
        // ignore malformed binary frames
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.emitStatus('disconnected');
      if (!this.destroyed) {
        const delay = Math.min(5000, 500 * Math.pow(2, this.reconnectAttempt)) + Math.random() * 250;
        this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 5);
        this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
      }
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private handleDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.offlinePendingUpdates += 1;
      this.emitStatus(this.status);
      return;
    }
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeUpdate(encoder, update);
    this.ws.send(encoding.toUint8Array(encoder));
  };

  private handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => {
    if (origin === this) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const changed = added.concat(updated).concat(removed);
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_AWARENESS);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
    );
    this.ws.send(encoding.toUint8Array(encoder));
  };

  private handleAwarenessChange = () => {
    this.injectCursorStyles();
    const peers = this.getRemotePeers();
    for (const cb of this.peerListeners) cb(peers);
  };

  private injectCursorStyles = () => {
    const cssRules: string[] = [];
    this.awareness.getStates().forEach((state, clientId) => {
      if (clientId === this.opts.doc.clientID) return;
      const u = state.user as { name?: string; color?: string } | undefined;
      if (!u?.color) return;
      const safeName = (u.name ?? 'Collaborator').replace(/["\\]/g, '');
      cssRules.push(
        `.yRemoteSelection-${clientId} { background-color: ${u.color}38; border-radius: 2px; }`,
        `.yRemoteSelectionHead-${clientId} { border-color: ${u.color}; }`,
        `.yRemoteSelectionHead-${clientId}::after { content: "${safeName}"; background-color: ${u.color}; }`,
      );
    });
    if (!this.styleEl) {
      this.styleEl = document.createElement('style');
      this.styleEl.setAttribute('data-nexus-yjs-cursors', 'true');
      document.head.appendChild(this.styleEl);
    }
    this.styleEl.textContent = cssRules.join('\n');
  };

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    window.removeEventListener('online', this.handleBrowserOnline);
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.opts.doc.off('update', this.handleDocUpdate);
    } catch {
      // already detached
    }
    try {
      this.awareness.off('update', this.handleAwarenessUpdate);
      this.awareness.off('change', this.handleAwarenessChange);
      awarenessProtocol.removeAwarenessStates(this.awareness, [this.opts.doc.clientID], 'local');
    } catch {
      // already destroyed
    }
    this.ws?.close();
    this.ws = null;
    this.styleEl?.remove();
    this.styleEl = null;
    this.statusListeners.clear();
    this.peerListeners.clear();
  }
}

export interface SharedYjsRoom {
  key: string;
  doc: Y.Doc;
  yText: Y.Text;
  provider: NexusYjsProvider;
  refs: number;
  cleanupTimer?: number;
}

const sharedRooms = new Map<string, SharedYjsRoom>();

export function acquireYjsRoom(
  key: string,
  wsUrl: string,
  user: { name: string; color: string; handle: string },
): SharedYjsRoom {
  const existing = sharedRooms.get(key);
  if (existing) {
    if (existing.cleanupTimer !== undefined) {
      clearTimeout(existing.cleanupTimer);
      existing.cleanupTimer = undefined;
    }
    existing.refs += 1;
    return existing;
  }

  const doc = new Y.Doc();
  const yText = doc.getText('monaco');
  const provider = new NexusYjsProvider({ wsUrl, doc, user });
  const room: SharedYjsRoom = { key, doc, yText, provider, refs: 1 };
  sharedRooms.set(key, room);
  return room;
}

export function releaseYjsRoom(key: string): void {
  const room = sharedRooms.get(key);
  if (!room) return;
  room.refs = Math.max(0, room.refs - 1);
  if (room.refs === 0) {
    room.cleanupTimer = window.setTimeout(() => {
      const current = sharedRooms.get(key);
      if (current && current.refs === 0) {
        sharedRooms.delete(key);
        current.provider.destroy();
        current.doc.destroy();
      }
    }, 3000);
  }
}
