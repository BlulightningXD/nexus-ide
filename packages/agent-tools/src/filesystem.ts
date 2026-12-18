import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { and, desc, eq } from 'drizzle-orm';
import { files, fileVersions, workspaces, type NexusDb } from '@nexus/database';
import type { NexusEventBus } from '@nexus/events';
import type { FilePatchRequest, FilePatchResult, FileTreeNode } from '@nexus/shared-types';
import {
  detectLanguageFromPath,
  normalizeRelPath,
  safeResolveWorkspacePath,
} from './security';

function sha256(content: string): string {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

function buildUnifiedDiffPreview(oldText: string, newText: string, filePath: string): string {
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  const out: string[] = [`--- a/${filePath}`, `+++ b/${filePath}`];
  const max = Math.max(oldLines.length, newLines.length);
  for (let i = 0; i < max; i++) {
    const o = oldLines[i];
    const n = newLines[i];
    if (o !== n) {
      if (o !== undefined) out.push(`- ${o}`);
      if (n !== undefined) out.push(`+ ${n}`);
    }
  }
  return out.slice(0, 120).join('\n');
}

export class WorkspaceFilesystemService {
  private readonly patchLocks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly db: NexusDb,
    private readonly eventBus?: NexusEventBus,
    private readonly onExternalFileChange?: (projectId: string, relPath: string, content: string, revision: number) => void,
    private readonly onExternalFileRemoved?: (projectId: string, relPath: string) => void,
  ) {}

  private async withFileLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.patchLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next);
    this.patchLocks.set(key, chained);
    await prev;
    try {
      return await fn();
    } finally {
      release();
      if (this.patchLocks.get(key) === chained) {
        this.patchLocks.delete(key);
      }
    }
  }

  async getWorkspaceRoot(projectId: string): Promise<string> {
    const rows = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.projectId, projectId));
    if (rows.length === 0) {
      throw new Error(`Workspace not found for project ${projectId}`);
    }
    const root = path.resolve(rows[0].rootPath);
    fs.mkdirSync(root, { recursive: true });
    return root;
  }

  async syncDiskToDb(projectId: string): Promise<void> {
    const root = await this.getWorkspaceRoot(projectId);
    const existing = await this.db
      .select()
      .from(files)
      .where(eq(files.projectId, projectId));
    const existingMap = new Map(existing.map((f) => [f.path, f]));

    const IGNORED_DIRS = new Set(['.git', 'node_modules', 'npm-cache', '.npm', '.cache', '.nexus-tmp']);
    const seenPaths = new Set<string>();

    const walk = async (dir: string, relPrefix: string) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
        const full = path.join(dir, entry.name);
        seenPaths.add(rel);
        if (entry.isDirectory()) {
          if (!existingMap.has(rel)) {
            await this.db
              .insert(files)
              .values({
                id: `dir_${crypto.randomUUID().slice(0, 10)}`,
                projectId,
                path: rel,
                name: entry.name,
                isDirectory: true,
                sizeBytes: 0,
                revision: 1,
              })
              .onConflictDoNothing();
          }
          await walk(full, rel);
        } else if (entry.isFile()) {
          let content = '';
          try {
            content = fs.readFileSync(full, 'utf8');
          } catch {
            continue;
          }
          const hash = sha256(content);
          const rec = existingMap.get(rel);
          if (!rec) {
            await this.db
              .insert(files)
              .values({
                id: `fil_${crypto.randomUUID().slice(0, 10)}`,
                projectId,
                path: rel,
                name: entry.name,
                isDirectory: false,
                language: detectLanguageFromPath(rel),
                sizeBytes: Buffer.byteLength(content, 'utf8'),
                revision: 1,
                contentHash: hash,
              })
              .onConflictDoNothing();
          }
        }
      }
    };

    await walk(root, '');

    // Prune stale DB entries that no longer exist on disk or belong to ignored directories
    for (const rec of existing) {
      if (!seenPaths.has(rec.path)) {
        await this.db.delete(files).where(eq(files.id, rec.id));
      }
    }
  }

  async listTree(projectId: string): Promise<FileTreeNode[]> {
    await this.syncDiskToDb(projectId);
    const rows = await this.db
      .select()
      .from(files)
      .where(eq(files.projectId, projectId));

    const sorted = rows.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.path.localeCompare(b.path);
    });

    const nodeMap = new Map<string, FileTreeNode>();
    const roots: FileTreeNode[] = [];

    for (const r of sorted) {
      nodeMap.set(r.path, {
        id: r.id,
        path: r.path,
        name: r.name,
        isDirectory: r.isDirectory,
        language: r.language,
        sizeBytes: r.sizeBytes,
        revision: r.revision,
        updatedAt: r.updatedAt.toISOString(),
        children: r.isDirectory ? [] : undefined,
      });
    }

    for (const r of sorted) {
      const node = nodeMap.get(r.path)!;
      const slashIdx = r.path.lastIndexOf('/');
      if (slashIdx === -1) {
        roots.push(node);
      } else {
        const parentPath = r.path.slice(0, slashIdx);
        const parent = nodeMap.get(parentPath);
        if (parent && parent.children) {
          parent.children.push(node);
        } else {
          roots.push(node);
        }
      }
    }

    return roots;
  }

  async listFlatFiles(projectId: string): Promise<Array<{ path: string; isDirectory: boolean; revision: number; sizeBytes: number }>> {
    await this.syncDiskToDb(projectId);
    const rows = await this.db
      .select()
      .from(files)
      .where(eq(files.projectId, projectId));
    return rows
      .map((r) => ({
        path: r.path,
        isDirectory: r.isDirectory,
        revision: r.revision,
        sizeBytes: r.sizeBytes,
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }

  async readFile(projectId: string, relPath: string): Promise<{
    id: string;
    path: string;
    content: string;
    revision: number;
    language: string;
    contentHash: string;
  }> {
    const root = await this.getWorkspaceRoot(projectId);
    const resolved = safeResolveWorkspacePath(root, relPath);
    if (!fs.existsSync(resolved.absPath) || fs.statSync(resolved.absPath).isDirectory()) {
      throw new Error(`File not found: ${resolved.relPath}`);
    }
    const content = fs.readFileSync(resolved.absPath, 'utf8');
    const hash = sha256(content);

    const rows = await this.db
      .select()
      .from(files)
      .where(and(eq(files.projectId, projectId), eq(files.path, resolved.relPath)));

    if (rows.length === 0) {
      const id = `fil_${crypto.randomUUID().slice(0, 10)}`;
      const language = detectLanguageFromPath(resolved.relPath);
      await this.db.insert(files).values({
        id,
        projectId,
        path: resolved.relPath,
        name: path.basename(resolved.relPath),
        isDirectory: false,
        language,
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        revision: 1,
        contentHash: hash,
      });
      return { id, path: resolved.relPath, content, revision: 1, language, contentHash: hash };
    }

    const row = rows[0];
    return {
      id: row.id,
      path: row.path,
      content,
      revision: row.revision,
      language: row.language ?? detectLanguageFromPath(row.path),
      contentHash: hash,
    };
  }

  async createEntry(params: {
    projectId: string;
    path: string;
    isDirectory: boolean;
    content?: string;
    authorType: 'USER' | 'AGENT';
    authorId: string;
  }) {
    const root = await this.getWorkspaceRoot(params.projectId);
    const resolved = safeResolveWorkspacePath(root, params.path);
    if (!resolved.relPath) throw new Error('File or folder path cannot be empty');

    // Ensure parent directory records exist
    const parts = resolved.relPath.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parentRel = parts.slice(0, i).join('/');
      const parentAbs = path.join(root, parentRel);
      fs.mkdirSync(parentAbs, { recursive: true });
      const existingDir = await this.db
        .select()
        .from(files)
        .where(and(eq(files.projectId, params.projectId), eq(files.path, parentRel)));
      if (existingDir.length === 0) {
        await this.db.insert(files).values({
          id: `dir_${crypto.randomUUID().slice(0, 10)}`,
          projectId: params.projectId,
          path: parentRel,
          name: parts[i - 1],
          isDirectory: true,
          sizeBytes: 0,
          revision: 1,
          lastModifiedBy: params.authorId,
        });
      }
    }

    if (params.isDirectory) {
      fs.mkdirSync(resolved.absPath, { recursive: true });
      const existing = await this.db
        .select()
        .from(files)
        .where(and(eq(files.projectId, params.projectId), eq(files.path, resolved.relPath)));
      if (existing.length > 0) return existing[0];
      const id = `dir_${crypto.randomUUID().slice(0, 10)}`;
      await this.db.insert(files).values({
        id,
        projectId: params.projectId,
        path: resolved.relPath,
        name: path.basename(resolved.relPath),
        isDirectory: true,
        sizeBytes: 0,
        revision: 1,
        lastModifiedBy: params.authorId,
      });
      await this.eventBus?.publish({
        projectId: params.projectId,
        type: 'file.created',
        actorType: params.authorType,
        actorId: params.authorId,
        payload: { path: resolved.relPath, isDirectory: true },
      });
      return { id, path: resolved.relPath, isDirectory: true, revision: 1 };
    }

    const existing = await this.db
      .select()
      .from(files)
      .where(and(eq(files.projectId, params.projectId), eq(files.path, resolved.relPath)));

    if (existing.length > 0 || fs.existsSync(resolved.absPath)) {
      throw new Error(`File already exists: ${resolved.relPath}`);
    }

    const content = params.content ?? '';
    fs.mkdirSync(path.dirname(resolved.absPath), { recursive: true });
    fs.writeFileSync(resolved.absPath, content, 'utf8');
    const hash = sha256(content);
    const language = detectLanguageFromPath(resolved.relPath);
    const id = `fil_${crypto.randomUUID().slice(0, 10)}`;

    await this.db.insert(files).values({
      id,
      projectId: params.projectId,
      path: resolved.relPath,
      name: path.basename(resolved.relPath),
      isDirectory: false,
      language,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      revision: 1,
      contentHash: hash,
      lastModifiedBy: params.authorId,
    });

    await this.db.insert(fileVersions).values({
      id: `fv_${crypto.randomUUID().slice(0, 10)}`,
      projectId: params.projectId,
      fileId: id,
      path: resolved.relPath,
      revision: 1,
      content,
      contentHash: hash,
      authorType: params.authorType,
      authorId: params.authorId,
      summary: 'Created file',
    });

    await this.eventBus?.publish({
      projectId: params.projectId,
      type: 'file.created',
      actorType: params.authorType,
      actorId: params.authorId,
      payload: { path: resolved.relPath, isDirectory: false, revision: 1 },
    });

    this.onExternalFileChange?.(params.projectId, resolved.relPath, content, 1);

    return { id, path: resolved.relPath, isDirectory: false, revision: 1, language };
  }

  /**
   * Revision-aware patch application with explicit conflict detection.
   * Never silently overwrites concurrent changes when baseRevision < currentRevision.
   */
  async applyPatch(projectId: string, req: FilePatchRequest): Promise<FilePatchResult> {
    const cleanKey = `${projectId}::${normalizeRelPath(req.path)}`;
    return this.withFileLock(cleanKey, async () => {
      const current = await this.readFile(projectId, req.path);
      const root = await this.getWorkspaceRoot(projectId);
      const resolved = safeResolveWorkspacePath(root, req.path);

      if (req.baseRevision !== undefined && req.baseRevision !== current.revision) {
        return {
          applied: false,
          conflict: true,
          path: resolved.relPath,
          previousRevision: req.baseRevision,
          newRevision: current.revision,
          currentRevision: current.revision,
          conflictReason: `Concurrent modification detected: expected revision ${req.baseRevision}, but file is at revision ${current.revision}. Reload latest content and reconcile before applying patch.`,
          currentContent: current.content,
        };
      }

      let nextContent: string;
      if (typeof req.search === 'string' && typeof req.replace === 'string') {
        if (!current.content.includes(req.search)) {
          return {
            applied: false,
            conflict: true,
            path: resolved.relPath,
            previousRevision: current.revision,
            newRevision: current.revision,
            currentRevision: current.revision,
            conflictReason: 'Patch target snippet no longer matches current file content (overlapping concurrent edit).',
            currentContent: current.content,
          };
        }
        nextContent = current.content.replace(req.search, req.replace);
      } else if (typeof req.fullContent === 'string') {
        nextContent = req.fullContent;
      } else {
        throw new Error('Patch requires either {search, replace} or {fullContent}');
      }

      const newRevision = current.revision + 1;
      const hash = sha256(nextContent);
      const diff = buildUnifiedDiffPreview(current.content, nextContent, resolved.relPath);

      // Optimistic concurrency update in DB before/with atomic disk write
      const updatedRows = await this.db
        .update(files)
        .set({
          revision: newRevision,
          sizeBytes: Buffer.byteLength(nextContent, 'utf8'),
          contentHash: hash,
          lastModifiedBy: req.authorId,
          updatedAt: new Date(),
        })
        .where(and(eq(files.id, current.id), eq(files.revision, current.revision)))
        .returning();

      if (updatedRows.length === 0) {
        const latest = await this.readFile(projectId, req.path);
        return {
          applied: false,
          conflict: true,
          path: resolved.relPath,
          previousRevision: req.baseRevision ?? current.revision,
          newRevision: latest.revision,
          currentRevision: latest.revision,
          conflictReason: `Concurrent modification detected while committing revision ${newRevision}; current revision is ${latest.revision}.`,
          currentContent: latest.content,
        };
      }

      // Atomic write (temp file + rename)
      const tmpPath = `${resolved.absPath}.nexus-tmp-${crypto.randomUUID().slice(0, 6)}`;
      fs.writeFileSync(tmpPath, nextContent, 'utf8');
      fs.renameSync(tmpPath, resolved.absPath);

      await this.db.insert(fileVersions).values({
        id: `fv_${crypto.randomUUID().slice(0, 10)}`,
        projectId,
        fileId: current.id,
        path: resolved.relPath,
        revision: newRevision,
        content: nextContent,
        contentHash: hash,
        authorType: req.authorType,
        authorId: req.authorId,
        summary: req.summary ?? 'Updated file',
      });

      await this.eventBus?.publish({
        projectId,
        type: 'file.updated',
        actorType: req.authorType,
        actorId: req.authorId,
        payload: {
          path: resolved.relPath,
          previousRevision: current.revision,
          revision: newRevision,
          summary: req.summary ?? 'Updated file',
        },
      });

      this.onExternalFileChange?.(projectId, resolved.relPath, nextContent, newRevision);

      return {
        applied: true,
        conflict: false,
        path: resolved.relPath,
        previousRevision: current.revision,
        newRevision,
        currentRevision: newRevision,
        diff,
      };
    });
  }

  async deleteEntry(params: {
    projectId: string;
    path: string;
    authorType: 'USER' | 'AGENT';
    authorId: string;
  }) {
    const root = await this.getWorkspaceRoot(params.projectId);
    const resolved = safeResolveWorkspacePath(root, params.path);
    if (!resolved.relPath) throw new Error('Cannot delete workspace root');

    if (fs.existsSync(resolved.absPath)) {
      fs.rmSync(resolved.absPath, { recursive: true, force: true });
    }

    const allFiles = await this.db
      .select()
      .from(files)
      .where(eq(files.projectId, params.projectId));

    const prefix = `${resolved.relPath}/`;
    for (const f of allFiles) {
      if (f.path === resolved.relPath || f.path.startsWith(prefix)) {
        await this.db.delete(files).where(eq(files.id, f.id));
      }
    }

    await this.eventBus?.publish({
      projectId: params.projectId,
      type: 'file.deleted',
      actorType: params.authorType,
      actorId: params.authorId,
      payload: { path: resolved.relPath },
    });

    this.onExternalFileRemoved?.(params.projectId, resolved.relPath);

    return { deleted: true, path: resolved.relPath };
  }

  async renameEntry(params: {
    projectId: string;
    fromPath: string;
    toPath: string;
    authorType: 'USER' | 'AGENT';
    authorId: string;
  }) {
    const root = await this.getWorkspaceRoot(params.projectId);
    const fromRes = safeResolveWorkspacePath(root, params.fromPath);
    const toRes = safeResolveWorkspacePath(root, params.toPath);
    if (!fs.existsSync(fromRes.absPath)) {
      throw new Error(`Source not found: ${fromRes.relPath}`);
    }
    if (toRes.relPath === fromRes.relPath) {
      return { renamed: true, fromPath: fromRes.relPath, toPath: toRes.relPath };
    }
    if (toRes.relPath.startsWith(`${fromRes.relPath}/`)) {
      throw new Error('Cannot move a folder into itself');
    }
    if (fs.existsSync(toRes.absPath)) {
      throw new Error(`Destination already exists: ${toRes.relPath}`);
    }
    fs.mkdirSync(path.dirname(toRes.absPath), { recursive: true });
    fs.renameSync(fromRes.absPath, toRes.absPath);
    this.onExternalFileRemoved?.(params.projectId, fromRes.relPath);

    const allFiles = await this.db
      .select()
      .from(files)
      .where(eq(files.projectId, params.projectId));

    const prefix = `${fromRes.relPath}/`;
    for (const f of allFiles) {
      if (f.path === fromRes.relPath) {
        await this.db
          .update(files)
          .set({
            path: toRes.relPath,
            name: path.basename(toRes.relPath),
            language: f.isDirectory ? null : detectLanguageFromPath(toRes.relPath),
            updatedAt: new Date(),
          })
          .where(eq(files.id, f.id));
      } else if (f.path.startsWith(prefix)) {
        const nextRel = `${toRes.relPath}/${f.path.slice(prefix.length)}`;
        await this.db
          .update(files)
          .set({ path: nextRel, updatedAt: new Date() })
          .where(eq(files.id, f.id));
      }
    }

    await this.eventBus?.publish({
      projectId: params.projectId,
      type: 'file.renamed',
      actorType: params.authorType,
      actorId: params.authorId,
      payload: { fromPath: fromRes.relPath, toPath: toRes.relPath },
    });

    return { renamed: true, fromPath: fromRes.relPath, toPath: toRes.relPath };
  }

  async searchCode(projectId: string, query: string): Promise<Array<{ path: string; line: number; preview: string }>> {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const root = await this.getWorkspaceRoot(projectId);
    const flat = await this.listFlatFiles(projectId);
    const lowerQ = trimmed.toLowerCase();
    const matches: Array<{ path: string; line: number; preview: string }> = [];

    for (const f of flat) {
      if (f.isDirectory) continue;
      const abs = path.join(root, f.path);
      if (!fs.existsSync(abs)) continue;
      const content = fs.readFileSync(abs, 'utf8');
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(lowerQ)) {
          matches.push({
            path: f.path,
            line: i + 1,
            preview: lines[i].trim().slice(0, 180),
          });
          if (matches.length >= 100) return matches;
        }
      }
    }
    return matches;
  }

  async searchFiles(projectId: string, query: string) {
    const flat = await this.listFlatFiles(projectId);
    const lowerQ = query.trim().toLowerCase();
    if (!lowerQ) return flat;
    return flat.filter((f) => f.path.toLowerCase().includes(lowerQ));
  }

  async getVersions(projectId: string, relPath?: string) {
    if (relPath) {
      const clean = normalizeRelPath(relPath);
      return this.db
        .select()
        .from(fileVersions)
        .where(and(eq(fileVersions.projectId, projectId), eq(fileVersions.path, clean)))
        .orderBy(desc(fileVersions.revision))
        .limit(50);
    }
    return this.db
      .select()
      .from(fileVersions)
      .where(eq(fileVersions.projectId, projectId))
      .orderBy(desc(fileVersions.createdAt))
      .limit(50);
  }
}
