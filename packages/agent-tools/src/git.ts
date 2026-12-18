import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { desc, eq } from 'drizzle-orm';
import { gitSnapshots, workspaces, type NexusDb } from '@nexus/database';
import type { NexusEventBus } from '@nexus/events';
import { normalizeRelPath } from './security';

const execFileAsync = promisify(execFile);

export class WorkspaceGitService {
  constructor(
    private readonly db: NexusDb,
    private readonly eventBus?: NexusEventBus,
  ) {}

  private async getRoot(projectId: string): Promise<string> {
    const rows = await this.db
      .select()
      .from(workspaces)
      .where(eq(workspaces.projectId, projectId));
    if (rows.length === 0) throw new Error(`Workspace not found for project ${projectId}`);
    return path.resolve(rows[0].rootPath);
  }

  private async runGit(cwd: string, args: string[]): Promise<string> {
    const { stdout } = await execFileAsync('git', args, {
      cwd,
      maxBuffer: 2 * 1024 * 1024,
    });
    return stdout;
  }

  async ensureRepo(projectId: string): Promise<void> {
    const root = await this.getRoot(projectId);
    if (!fs.existsSync(path.join(root, '.git'))) {
      await this.runGit(root, ['init', '-b', 'main']);
      await this.runGit(root, ['config', 'user.name', 'NEXUS Developer']);
      await this.runGit(root, ['config', 'user.email', 'dev@nexus.local']);
    }
  }

  async status(projectId: string) {
    await this.ensureRepo(projectId);
    const root = await this.getRoot(projectId);
    let branch = 'main';
    try {
      branch = (await this.runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
    } catch {
      branch = 'main';
    }
    const raw = await this.runGit(root, ['status', '--porcelain']);
    const changes = raw
      .split('\n')
      .map((line) => line.trimEnd())
      .filter(Boolean)
      .map((line) => ({
        status: line.slice(0, 2).trim(),
        path: line.slice(3).trim(),
      }));
    return { branch, clean: changes.length === 0, changes };
  }

  async diff(projectId: string, filePath?: string): Promise<string> {
    await this.ensureRepo(projectId);
    const root = await this.getRoot(projectId);
    const args = ['diff'];
    if (filePath) {
      args.push('--', normalizeRelPath(filePath));
    }
    return this.runGit(root, args);
  }

  async log(projectId: string, limit = 25) {
    await this.ensureRepo(projectId);
    const root = await this.getRoot(projectId);
    try {
      const raw = await this.runGit(root, [
        'log',
        `-${Math.min(limit, 100)}`,
        '--pretty=format:%H|%h|%an|%ai|%s',
      ]);
      const commits = raw
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [hash, shortHash, author, date, ...msgParts] = line.split('|');
          return { hash, shortHash, author, date, message: msgParts.join('|') };
        });
      const snapshots = await this.db
        .select()
        .from(gitSnapshots)
        .where(eq(gitSnapshots.projectId, projectId))
        .orderBy(desc(gitSnapshots.createdAt))
        .limit(limit);
      return { commits, snapshots };
    } catch {
      return { commits: [], snapshots: [] };
    }
  }

  async listBranches(projectId: string) {
    await this.ensureRepo(projectId);
    const root = await this.getRoot(projectId);
    try {
      const raw = await this.runGit(root, ['branch', '--format=%(refname:short)|%(HEAD)']);
      return raw
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [name, head] = line.split('|');
          return { name: name.trim(), current: head?.trim() === '*' };
        });
    } catch {
      return [{ name: 'main', current: true }];
    }
  }

  async checkoutBranch(projectId: string, branchName: string, create = false) {
    await this.ensureRepo(projectId);
    const cleanBranch = branchName.trim();
    if (
      !/^[a-zA-Z0-9._/-]{1,80}$/.test(cleanBranch) ||
      cleanBranch.startsWith('-') ||
      cleanBranch.includes('..') ||
      cleanBranch.endsWith('.lock') ||
      cleanBranch.startsWith('/') ||
      cleanBranch.endsWith('/')
    ) {
      throw new Error('Invalid git branch name');
    }
    const root = await this.getRoot(projectId);
    await this.runGit(root, create ? ['checkout', '-b', cleanBranch] : ['checkout', cleanBranch, '--']);
    return { branch: cleanBranch, created: create };
  }

  async commit(params: {
    projectId: string;
    message: string;
    authorName: string;
    authorEmail: string;
    authorId: string;
  }) {
    await this.ensureRepo(params.projectId);
    const root = await this.getRoot(params.projectId);
    const st = await this.status(params.projectId);
    if (st.changes.length === 0) {
      return { committed: false, message: 'Nothing to commit, working tree clean', branch: st.branch };
    }
    const safeAuthorName = params.authorName.replace(/[\r\n]/g, ' ').replace(/^-+/, '').trim() || 'NEXUS Developer';
    const safeAuthorEmail = params.authorEmail.replace(/[\r\n]/g, '').replace(/^-+/, '').trim() || 'dev@nexus.local';
    await this.runGit(root, ['config', '--', 'user.name', safeAuthorName]);
    await this.runGit(root, ['config', '--', 'user.email', safeAuthorEmail]);
    await this.runGit(root, ['add', '-A']);
    await this.runGit(root, ['commit', '-m', params.message]);
    const commitHash = (await this.runGit(root, ['rev-parse', '--short', 'HEAD'])).trim();

    await this.db.insert(gitSnapshots).values({
      id: `gs_${crypto.randomUUID().slice(0, 10)}`,
      projectId: params.projectId,
      branch: st.branch,
      commitHash,
      message: params.message,
      authorName: params.authorName,
      authorId: params.authorId,
      filesChanged: st.changes.length,
    });

    await this.eventBus?.publish({
      projectId: params.projectId,
      type: 'git.committed',
      actorType: 'USER',
      actorId: params.authorId,
      payload: { branch: st.branch, commitHash, message: params.message, filesChanged: st.changes.length },
    });

    return { committed: true, commitHash, branch: st.branch, filesChanged: st.changes.length };
  }

  async restore(projectId: string, commitHash: string, filePath?: string) {
    await this.ensureRepo(projectId);
    if (!/^[a-fA-F0-9]{4,40}$/.test(commitHash)) {
      throw new Error('Invalid commit hash');
    }
    const root = await this.getRoot(projectId);
    if (filePath) {
      const clean = normalizeRelPath(filePath);
      await this.runGit(root, ['checkout', commitHash, '--', clean]);
      return { restored: true, commitHash, path: clean };
    }
    await this.runGit(root, ['checkout', commitHash, '--', '.']);
    return { restored: true, commitHash, path: '*' };
  }
}
