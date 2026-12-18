import * as fs from 'fs';
import * as path from 'path';

export function normalizeRelPath(inputPath: string): string {
  if (!inputPath || typeof inputPath !== 'string') {
    throw new Error('Path is required');
  }
  if (inputPath.includes('\0')) {
    throw new Error('Invalid null byte in path');
  }
  const normalized = inputPath
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+$/, '');

  const segments = normalized.split('/').filter(Boolean);
  for (const seg of segments) {
    if (seg === '..' || seg === '.') {
      throw new Error(`Path traversal rejected: "${inputPath}"`);
    }
    if (seg === '.git') {
      throw new Error('Direct manipulation of .git directory is forbidden; use Git tools');
    }
  }
  return segments.join('/');
}

export function safeResolveWorkspacePath(workspaceRoot: string, relPath: string): {
  relPath: string;
  absPath: string;
} {
  const root = path.resolve(workspaceRoot);
  const cleanRel = relPath === '' || relPath === '.' ? '' : normalizeRelPath(relPath);
  const absPath = cleanRel ? path.resolve(root, cleanRel) : root;

  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (absPath !== root && !absPath.startsWith(rootWithSep)) {
    throw new Error(`Path escapes project workspace: "${relPath}"`);
  }

  // Symlink-escape defense: resolve realpath of the target or nearest existing ancestor
  if (fs.existsSync(root)) {
    const realRoot = fs.realpathSync(root);
    const realRootWithSep = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
    let probe = absPath;
    while (!fs.existsSync(probe) && probe !== root && probe !== path.dirname(probe)) {
      probe = path.dirname(probe);
    }
    if (fs.existsSync(probe)) {
      const realProbe = fs.realpathSync(probe);
      if (realProbe !== realRoot && !realProbe.startsWith(realRootWithSep)) {
        throw new Error(`Symlink escapes project workspace: "${relPath}"`);
      }
    }
  }

  return { relPath: cleanRel, absPath };
}

export function detectLanguageFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  const map: Record<string, string> = {
    '.ts': 'typescript',
    '.tsx': 'typescript',
    '.js': 'javascript',
    '.jsx': 'javascript',
    '.mjs': 'javascript',
    '.cjs': 'javascript',
    '.json': 'json',
    '.md': 'markdown',
    '.html': 'html',
    '.css': 'css',
    '.scss': 'scss',
    '.py': 'python',
    '.rs': 'rust',
    '.go': 'go',
    '.sql': 'sql',
    '.yaml': 'yaml',
    '.yml': 'yaml',
    '.sh': 'shell',
    '.env': 'plaintext',
    '.txt': 'plaintext',
    '.dockerfile': 'dockerfile',
  };
  return map[ext] ?? 'plaintext';
}

const SECRET_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /sk-ant-[A-Za-z0-9_-]{16,}/g,
  /AIza[0-9A-Za-z_-]{30,}/g,
  /Bearer\s+[A-Za-z0-9._-]{20,}/gi,
  /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /-----BEGIN [A-Z ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+ PRIVATE KEY-----/g,
];

export function redactSecrets(input: string): string {
  let out = input;
  for (const pattern of SECRET_PATTERNS) {
    out = out.replace(pattern, '[REDACTED_SECRET]');
  }
  return out;
}
