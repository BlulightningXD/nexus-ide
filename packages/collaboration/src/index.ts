import * as Y from 'yjs';
import { and, eq } from 'drizzle-orm';
import { files, type NexusDb } from '@nexus/database';
import { WorkspaceFilesystemService } from '@nexus/agent-tools';

export interface ManagedYDoc {
  key: string;
  projectId: string;
  filePath: string;
  doc: Y.Doc;
  yText: Y.Text;
  lastSavedText: string;
  lastAuthorId: string;
  dirtySinceLastSnapshot: boolean;
  saveTimer?: NodeJS.Timeout;
  snapshotTimer?: NodeJS.Timeout;
  activeClients: number;
}

export class YjsDocumentManager {
  private readonly docs = new Map<string, ManagedYDoc>();
  private persistCount = 0;

  constructor(
    private readonly db: NexusDb,
    private readonly fsService: WorkspaceFilesystemService,
  ) {}

  private docKey(projectId: string, filePath: string): string {
    return `${projectId}::${filePath}`;
  }

  getStats() {
    return {
      activeDocs: this.docs.size,
      totalClients: Array.from(this.docs.values()).reduce((sum, d) => sum + d.activeClients, 0),
      persistsCompleted: this.persistCount,
    };
  }

  async getOrCreateDoc(projectId: string, filePath: string): Promise<ManagedYDoc> {
    const key = this.docKey(projectId, filePath);
    const existing = this.docs.get(key);
    if (existing) {
      if (!existing.snapshotTimer) {
        existing.snapshotTimer = setInterval(() => {
          if (existing.dirtySinceLastSnapshot) {
            void this.persistNow(existing, existing.lastAuthorId);
          }
        }, 20000);
      }
      return existing;
    }

    const doc = new Y.Doc();
    const yText = doc.getText('monaco');

    const fileRow = await this.db
      .select()
      .from(files)
      .where(and(eq(files.projectId, projectId), eq(files.path, filePath)));

    let initialText = '';
    try {
      const diskFile = await this.fsService.readFile(projectId, filePath);
      initialText = diskFile.content;
    } catch {
      initialText = '';
    }

    if (fileRow.length > 0 && fileRow[0].yjsStateBase64) {
      try {
        const stateBuf = Buffer.from(fileRow[0].yjsStateBase64, 'base64');
        Y.applyUpdate(doc, new Uint8Array(stateBuf));
        // If disk content diverged externally while offline (e.g. git checkout), reconcile cleanly
        if (yText.toString() !== initialText && initialText.length > 0) {
          doc.transact(() => {
            yText.delete(0, yText.length);
            yText.insert(0, initialText);
          }, 'external-sync');
        }
      } catch {
        yText.insert(0, initialText);
      }
    } else if (initialText.length > 0) {
      yText.insert(0, initialText);
    }

    const managed: ManagedYDoc = {
      key,
      projectId,
      filePath,
      doc,
      yText,
      lastSavedText: yText.toString(),
      lastAuthorId: 'collab-sync',
      dirtySinceLastSnapshot: false,
      activeClients: 0,
    };

    doc.on('update', (_update: Uint8Array, origin: unknown) => {
      if (origin === 'external-sync') return;
      if (origin && typeof origin === 'object' && 'userId' in (origin as Record<string, unknown>)) {
        managed.lastAuthorId = String((origin as { userId: string }).userId);
      }
      managed.dirtySinceLastSnapshot = true;
      this.schedulePersist(managed);
    });

    // Periodic binary snapshot every 20s while dirty
    managed.snapshotTimer = setInterval(() => {
      if (managed.dirtySinceLastSnapshot) {
        void this.persistNow(managed, managed.lastAuthorId);
      }
    }, 20000);

    this.docs.set(key, managed);
    return managed;
  }

  private schedulePersist(managed: ManagedYDoc): void {
    if (managed.saveTimer) clearTimeout(managed.saveTimer);
    managed.saveTimer = setTimeout(() => {
      void this.persistNow(managed, managed.lastAuthorId);
    }, 600);
  }

  async persistNow(managed: ManagedYDoc, authorId?: string): Promise<void> {
    const currentText = managed.yText.toString();
    const stateUpdate = Y.encodeStateAsUpdate(managed.doc);
    const base64State = Buffer.from(stateUpdate).toString('base64');
    const resolvedAuthor = authorId ?? managed.lastAuthorId ?? 'collab-sync';

    try {
      if (currentText !== managed.lastSavedText) {
        const currentFile = await this.fsService.readFile(managed.projectId, managed.filePath);
        await this.fsService.applyPatch(managed.projectId, {
          path: managed.filePath,
          baseRevision: currentFile.revision,
          fullContent: currentText,
          authorType: 'USER',
          authorId: resolvedAuthor,
          summary: 'Collaborative Yjs sync',
        });
        managed.lastSavedText = currentText;
      }

      await this.db
        .update(files)
        .set({ yjsStateBase64: base64State, updatedAt: new Date() })
        .where(and(eq(files.projectId, managed.projectId), eq(files.path, managed.filePath)));

      managed.dirtySinceLastSnapshot = false;
      this.persistCount += 1;
    } catch {
      // Ignore transient persist races during file delete/rename
    }
  }

  async onRoomEmpty(projectId: string, filePath: string): Promise<void> {
    const key = this.docKey(projectId, filePath);
    const managed = this.docs.get(key);
    if (!managed) return;
    if (managed.saveTimer) {
      clearTimeout(managed.saveTimer);
      managed.saveTimer = undefined;
    }
    await this.persistNow(managed, managed.lastAuthorId);
    // Re-check after async persist: if still empty, release periodic timer to avoid leaks
    if (managed.activeClients === 0 && managed.snapshotTimer) {
      clearInterval(managed.snapshotTimer);
      managed.snapshotTimer = undefined;
    }
  }

  closeDoc(projectId: string, filePath: string): void {
    const key = this.docKey(projectId, filePath);
    const managed = this.docs.get(key);
    if (!managed) return;
    if (managed.saveTimer) clearTimeout(managed.saveTimer);
    if (managed.snapshotTimer) clearInterval(managed.snapshotTimer);
    managed.doc.destroy();
    this.docs.delete(key);
  }

  closeProjectDocs(projectId: string): void {
    for (const [key, managed] of this.docs.entries()) {
      if (managed.projectId === projectId) {
        if (managed.saveTimer) clearTimeout(managed.saveTimer);
        if (managed.snapshotTimer) clearInterval(managed.snapshotTimer);
        managed.doc.destroy();
        this.docs.delete(key);
      }
    }
  }

  /**
   * Propagate an AI agent or REST API file update into a live Yjs document
   * so all connected Monaco editors see the change instantaneously.
   */
  applyExternalUpdate(projectId: string, filePath: string, nextContent: string): void {
    const key = this.docKey(projectId, filePath);
    const managed = this.docs.get(key);
    if (!managed) return;

    const current = managed.yText.toString();
    if (current === nextContent) return;

    // Compute minimal common prefix/suffix delta to preserve collaborator cursors
    let prefix = 0;
    const minLen = Math.min(current.length, nextContent.length);
    while (prefix < minLen && current[prefix] === nextContent[prefix]) {
      prefix++;
    }
    let suffix = 0;
    while (
      suffix < minLen - prefix &&
      current[current.length - 1 - suffix] === nextContent[nextContent.length - 1 - suffix]
    ) {
      suffix++;
    }

    const deleteLen = current.length - prefix - suffix;
    const insertText = nextContent.slice(prefix, nextContent.length - suffix);

    managed.doc.transact(() => {
      if (deleteLen > 0) managed.yText.delete(prefix, deleteLen);
      if (insertText.length > 0) managed.yText.insert(prefix, insertText);
    }, 'external-sync');

    managed.lastSavedText = nextContent;
  }

  async flushAll(): Promise<void> {
    for (const managed of this.docs.values()) {
      if (managed.saveTimer) clearTimeout(managed.saveTimer);
      if (managed.snapshotTimer) clearInterval(managed.snapshotTimer);
      await this.persistNow(managed, managed.lastAuthorId);
    }
  }
}
