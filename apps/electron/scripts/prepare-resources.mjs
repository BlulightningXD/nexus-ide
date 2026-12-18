import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const electronDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(electronDir, '../..');
const resourcesDir = path.join(electronDir, 'resources');
const webTarget = path.join(resourcesDir, 'web');
const serverTarget = path.join(resourcesDir, 'server');

console.log('[NEXUS Electron] Preparing bundled resources...');

// Clean previous staging
fs.rmSync(resourcesDir, { recursive: true, force: true });
fs.mkdirSync(webTarget, { recursive: true });
fs.mkdirSync(serverTarget, { recursive: true });

// 1. Copy compiled React web app
const webDist = path.join(repoRoot, 'apps/web/dist');
if (!fs.existsSync(path.join(webDist, 'index.html'))) {
  throw new Error(`Missing compiled web build at ${webDist}. Run "pnpm build" first.`);
}
fs.cpSync(webDist, webTarget, { recursive: true });

// 2. Deploy self-contained @nexus/api (all workspace packages + runtime node_modules) via pnpm deploy
execSync(`pnpm --config.inject-workspace-packages=true --filter @nexus/api --prod deploy --legacy "${serverTarget}"`, {
  cwd: repoRoot,
  stdio: 'inherit',
});

// Ensure compiled dist/main.js exists inside deployed server
const serverEntry = path.join(serverTarget, 'dist', 'main.js');
if (!fs.existsSync(serverEntry)) {
  fs.cpSync(path.join(repoRoot, 'apps/api/dist'), path.join(serverTarget, 'dist'), {
    recursive: true,
  });
}

// Rename entry path expectation: main.js looks for resources/server/dist/main.js or main.js
const shimPath = path.join(serverTarget, 'main.js');
if (!fs.existsSync(shimPath)) {
  fs.writeFileSync(shimPath, "require('./dist/main.js');\n", 'utf8');
}

// 3. Copy database SQL migrations so PGlite can always find them
const migrationsSrc = path.join(repoRoot, 'packages/database/migrations');
if (fs.existsSync(migrationsSrc)) {
  fs.cpSync(migrationsSrc, path.join(serverTarget, 'migrations'), { recursive: true });
}

console.log('[NEXUS Electron] Bundled resources ready at', resourcesDir);
