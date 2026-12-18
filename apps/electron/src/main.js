const { app, BrowserWindow, Menu, clipboard, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const API_PORT = 4000;
const REALTIME_PORT = 4001;

let mainWindow = null;
let serverProc = null;

function getConfigPath() {
  return path.join(app.getPath('userData'), 'nexus-desktop-config.json');
}

function loadConfig() {
  const configPath = getConfigPath();
  if (fs.existsSync(configPath)) {
    try {
      return JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch {
      // regenerate below
    }
  }
  const fresh = {
    mode: 'local', // 'local' | 'remote'
    remoteUrl: '',
    jwtSecret: crypto.randomBytes(32).toString('hex'),
    jwtRefreshSecret: crypto.randomBytes(32).toString('hex'),
    encryptionKey: crypto.randomBytes(32).toString('hex'),
  };
  saveConfig(fresh);
  return fresh;
}

function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(getConfigPath()), { recursive: true });
  fs.writeFileSync(getConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
}

function getLanUrls() {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const info of entries || []) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${API_PORT}`);
      }
    }
  }
  return urls;
}

function resolveServerResourcesDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'nexus-server');
  }
  return path.resolve(__dirname, '../resources');
}

function emitStatus(message, error = false) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('nexus:status', { message, error });
  }
}

function checkHealth(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForLocalServer(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const ok = await checkHealth(`http://127.0.0.1:${API_PORT}/api/health`);
    if (ok) return true;
    await new Promise((r) => setTimeout(r, 350));
  }
  return false;
}

function stopLocalServer() {
  if (!serverProc) return;
  try {
    serverProc.kill('SIGTERM');
  } catch {
    // ignore
  }
  serverProc = null;
}

async function startLocalServer() {
  const alreadyUp = await checkHealth(`http://127.0.0.1:${API_PORT}/api/health`);
  if (alreadyUp) {
    return `http://127.0.0.1:${API_PORT}`;
  }

  const resDir = resolveServerResourcesDir();
  const entry = path.join(resDir, 'server', 'main.js');
  const webDist = path.join(resDir, 'web');

  if (!fs.existsSync(entry)) {
    throw new Error(`Bundled NEXUS server not found at ${entry}. Run prepare:resources first.`);
  }

  const cfg = loadConfig();
  const dataRoot = path.join(app.getPath('userData'), 'nexus-data');
  const dbPath = path.join(dataRoot, 'pglite');
  const workspacesRoot = path.join(dataRoot, 'workspaces');
  fs.mkdirSync(dbPath, { recursive: true });
  fs.mkdirSync(workspacesRoot, { recursive: true });

  emitStatus('Booting embedded database & realtime server...');

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    API_PORT: String(API_PORT),
    REALTIME_PORT: String(REALTIME_PORT),
    WEB_URL: `http://localhost:${API_PORT}`,
    DATABASE_URL: `pglite://${dbPath}`,
    WORKSPACES_ROOT: workspacesRoot,
    NEXUS_SERVE_WEB_DIST: webDist,
    EMBED_REALTIME: 'true',
    EXECUTION_MODE: 'sandbox-local',
    JWT_SECRET: cfg.jwtSecret,
    JWT_REFRESH_SECRET: cfg.jwtRefreshSecret,
    CREDENTIAL_ENCRYPTION_KEY: cfg.encryptionKey,
  };

  serverProc = spawn(process.execPath, [entry], {
    cwd: path.join(resDir, 'server'),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProc.stdout.on('data', (chunk) => {
    const line = chunk.toString('utf8').trim();
    if (line) console.log('[NEXUS Server]', line);
  });
  serverProc.stderr.on('data', (chunk) => {
    const line = chunk.toString('utf8').trim();
    if (line) console.error('[NEXUS Server ERR]', line);
  });
  serverProc.on('exit', (code) => {
    if (code !== null && code !== 0) {
      emitStatus(`Local server exited with code ${code}.`, true);
    }
    serverProc = null;
  });

  const ready = await waitForLocalServer(30000);
  if (!ready) {
    stopLocalServer();
    throw new Error('Timed out waiting for embedded NEXUS server to become ready.');
  }

  cfg.mode = 'local';
  saveConfig(cfg);
  return `http://127.0.0.1:${API_PORT}`;
}

function buildAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [
        { role: 'quit' },
      ],
    },
    {
      label: 'Server',
      submenu: [
        {
          label: 'Switch Server / Connection Mode…',
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              void mainWindow.loadFile(path.join(__dirname, 'launcher.html'));
            }
          },
        },
        {
          label: 'Copy LAN Share URL',
          click: () => {
            const urls = getLanUrls();
            const text = urls[0] || `http://localhost:${API_PORT}`;
            clipboard.writeText(text);
            void dialog.showMessageBox(mainWindow, {
              type: 'info',
              title: 'LAN Share URL Copied',
              message: `Teammates on your local network can open:\n${text}`,
            });
          },
        },
        { type: 'separator' },
        {
          label: 'Open Data Folder',
          click: () => {
            const dataDir = path.join(app.getPath('userData'), 'nexus-data');
            fs.mkdirSync(dataDir, { recursive: true });
            void shell.openPath(dataDir);
          },
        },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#0b0d12',
    title: 'NEXUS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  void mainWindow.loadFile(path.join(__dirname, 'launcher.html'));
}

ipcMain.handle('nexus:get-config', () => {
  const cfg = loadConfig();
  return { mode: cfg.mode, remoteUrl: cfg.remoteUrl };
});

ipcMain.handle('nexus:get-lan-urls', () => getLanUrls());

ipcMain.handle('nexus:open-external', (_ev, url) => {
  if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
    return shell.openExternal(url);
  }
});

ipcMain.handle('nexus:start-local', async () => {
  try {
    const url = await startLocalServer();
    await mainWindow.loadURL(url);
    return { ok: true, url };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('nexus:connect-remote', async (_ev, rawUrl) => {
  try {
    const parsed = new URL(String(rawUrl).trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Server URL must start with http:// or https://');
    }
    const cleanUrl = parsed.origin;
    const cfg = loadConfig();
    cfg.mode = 'remote';
    cfg.remoteUrl = cleanUrl;
    saveConfig(cfg);
    await mainWindow.loadURL(cleanUrl);
    return { ok: true, url: cleanUrl };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

app.whenReady().then(() => {
  buildAppMenu();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  stopLocalServer();
});

app.on('window-all-closed', () => {
  stopLocalServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
