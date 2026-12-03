import { app, BrowserWindow, dialog, ipcMain, shell, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn, execFile, ChildProcess } from 'node:child_process';
import {
  BackendRuntimeStatus,
  buildBackendSpawnSpec,
  isSafeExternalUrl,
  isTrustedMediaOrigin,
  resolveApiPaths
} from './backend-launcher.js';

// Chromium flags & audio playback policy
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const API_PORT = Number(process.env.PORT) || 4000;
const API_HOST = '127.0.0.1';
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
const PROD_HTML_PATH = path.resolve(__dirname, '../../web/dist/index.html');
const EXTRA_TRUSTED_ORIGINS = (process.env.TRINEX_TRUSTED_APP_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const MAX_AUTO_RESTARTS = 3;
const STARTUP_TIMEOUT_MS = 12000;

let mainWindow: BrowserWindow | null = null;
let apiProcess: ChildProcess | null = null;
let isQuitting = false;
let isRestarting = false;
let healthySinceMs = 0;

const backendStatus: BackendRuntimeStatus = {
  state: 'starting',
  port: API_PORT,
  pid: null,
  restarts: 0,
  lastError: null,
  recentLogs: [],
  updatedAt: new Date().toISOString()
};

function appendBackendLog(line: string): void {
  const clean = line.replace(/\r?\n$/, '').trim();
  if (!clean) return;
  backendStatus.recentLogs.push(clean.slice(0, 500));
  if (backendStatus.recentLogs.length > 50) {
    backendStatus.recentLogs.shift();
  }
}

function updateBackendStatus(patch: Partial<BackendRuntimeStatus>): void {
  Object.assign(backendStatus, patch, { updatedAt: new Date().toISOString() });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('native:backend-status-changed', { ...backendStatus });
  }
}

function checkUrlLive(url: string, timeoutMs = 500): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function reportFatalBackendFailure(title: string, message: string): void {
  console.error(`[TRINEX Electron] ${title}: ${message}`);
  updateBackendStatus({ state: 'failed', lastError: message, pid: null });
  const tail = backendStatus.recentLogs.slice(-8).join('\n');
  const detail = tail ? `${message}\n\nRecent backend output:\n${tail}` : message;
  try {
    dialog.showErrorBox(title, detail);
  } catch {}
}

async function killProcessTree(proc: ChildProcess): Promise<void> {
  const pid = proc.pid;
  try {
    if (!proc.killed) {
      proc.kill('SIGTERM');
    }
  } catch {}

  const exited = await new Promise<boolean>((resolve) => {
    if (proc.exitCode !== null || proc.signalCode !== null) {
      resolve(true);
      return;
    }
    const timer = setTimeout(() => resolve(false), 2000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });

  if (!exited && pid) {
    if (process.platform === 'win32') {
      await new Promise<void>((resolve) => {
        execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => resolve());
      });
    } else {
      try {
        proc.kill('SIGKILL');
      } catch {}
    }
  }
}

async function ensureBackendRunning(): Promise<boolean> {
  const healthUrl = `http://${API_HOST}:${API_PORT}/api/v1/health/readiness`;
  const fallbackHealthUrl = `http://${API_HOST}:${API_PORT}/api/v1/health`;

  if ((await checkUrlLive(healthUrl)) || (await checkUrlLive(fallbackHealthUrl))) {
    console.log(`[TRINEX Electron] Backend API server already running on http://${API_HOST}:${API_PORT}`);
    updateBackendStatus({ state: 'external', lastError: null, pid: null });
    return true;
  }

  const resolved = resolveApiPaths(__dirname, process.resourcesPath);
  if (!resolved.found) {
    reportFatalBackendFailure(
      'TRINEX Backend Build Missing',
      `Could not locate TRINEX API server entry point. Checked:\n${resolved.searchedPaths.join('\n')}\n\nRun "npm run build" before starting Desktop.`
    );
    return false;
  }

  const spawnSpec = buildBackendSpawnSpec({
    execPath: process.execPath,
    apiDistPath: resolved.apiDistPath,
    workingDir: resolved.workingDir,
    port: API_PORT,
    host: API_HOST
  });

  console.log('[TRINEX Electron] Starting TRINEX API server via ELECTRON_RUN_AS_NODE:', resolved.apiDistPath);
  updateBackendStatus({ state: 'starting', lastError: null });

  const child = spawn(spawnSpec.command, spawnSpec.args, {
    cwd: spawnSpec.cwd,
    env: spawnSpec.env,
    windowsHide: spawnSpec.windowsHide,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  apiProcess = child;
  updateBackendStatus({ pid: child.pid ?? null });

  let earlyFailureReason: string | null = null;

  child.stdout?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      if (line.trim()) {
        appendBackendLog(line);
        console.log(`[TRINEX API] ${line}`);
      }
    }
  });

  child.stderr?.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      if (line.trim()) {
        appendBackendLog(`[stderr] ${line}`);
        console.error(`[TRINEX API STDERR] ${line}`);
      }
    }
  });

  child.on('error', (err) => {
    earlyFailureReason = `Backend process spawn error: ${err.message}`;
    appendBackendLog(earlyFailureReason);
  });

  child.on('exit', (code, signal) => {
    const exitMsg = `Backend API exited unexpectedly (code=${code ?? 'null'}, signal=${signal ?? 'none'})`;
    console.warn(`[TRINEX Electron] ${exitMsg}`);
    if (apiProcess === child) {
      apiProcess = null;
    }

    if (backendStatus.state === 'starting') {
      earlyFailureReason = exitMsg;
      return;
    }

    if (isQuitting) {
      updateBackendStatus({ state: 'stopped', pid: null });
      return;
    }

    // Reset restart counter if backend stayed healthy for > 60s
    if (healthySinceMs > 0 && Date.now() - healthySinceMs > 60000) {
      backendStatus.restarts = 0;
    }

    if (backendStatus.restarts < MAX_AUTO_RESTARTS && !isRestarting) {
      backendStatus.restarts += 1;
      const delayMs = 1200 * backendStatus.restarts;
      isRestarting = true;
      updateBackendStatus({
        state: 'restarting',
        pid: null,
        lastError: `${exitMsg}. Restart attempt ${backendStatus.restarts}/${MAX_AUTO_RESTARTS}...`
      });
      setTimeout(() => {
        void ensureBackendRunning().finally(() => {
          isRestarting = false;
        });
      }, delayMs);
    } else {
      reportFatalBackendFailure('TRINEX Backend Crashed', exitMsg);
    }
  });

  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (earlyFailureReason) {
      reportFatalBackendFailure('TRINEX Backend Startup Failed', earlyFailureReason);
      return false;
    }
    if ((await checkUrlLive(healthUrl, 500)) || (await checkUrlLive(fallbackHealthUrl, 500))) {
      healthySinceMs = Date.now();
      console.log('[TRINEX Electron] Backend API server is healthy and ready.');
      updateBackendStatus({ state: 'running', lastError: null, pid: child.pid ?? null });
      return true;
    }
    await new Promise((r) => setTimeout(r, 200));
  }

  await killProcessTree(child);
  if (apiProcess === child) apiProcess = null;
  reportFatalBackendFailure(
    'TRINEX Backend Startup Timeout',
    `Backend API did not pass health check within ${STARTUP_TIMEOUT_MS / 1000}s on http://${API_HOST}:${API_PORT}.`
  );
  return false;
}

async function createWindow() {
  const backendOk = await ensureBackendRunning();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'TRINEX AI',
    frame: true,
    backgroundColor: '#0d0f14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  // Never allow remote pages to open inside Electron BrowserWindow; route external http(s) URLs to OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url.trim());
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    const trusted = isTrustedMediaOrigin(targetUrl, {
      devServerUrl: DEV_SERVER_URL,
      prodHtmlPath: PROD_HTML_PATH,
      extraTrustedOrigins: EXTRA_TRUSTED_ORIGINS
    });
    if (!trusted) {
      event.preventDefault();
      if (isSafeExternalUrl(targetUrl)) {
        void shell.openExternal(targetUrl);
      }
    }
  });

  const isDevViteUp = await checkUrlLive(DEV_SERVER_URL, 400);

  if (isDevViteUp) {
    console.log('[TRINEX Electron] Connecting to live Vite dev server at:', DEV_SERVER_URL);
    await mainWindow.loadURL(DEV_SERVER_URL);
  } else if (fs.existsSync(PROD_HTML_PATH)) {
    console.log('[TRINEX Electron] Loading local production web distribution from:', PROD_HTML_PATH);
    await mainWindow.loadFile(PROD_HTML_PATH);
  } else {
    const errMsg = `Web UI distribution not found at ${PROD_HTML_PATH} and Vite dev server is offline.`;
    console.error('[TRINEX Electron]', errMsg);
    dialog.showErrorBox('TRINEX UI Missing', errMsg);
  }

  if (!backendOk && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('native:backend-status-changed', { ...backendStatus });
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC Handlers
ipcMain.handle('native:get-version', () => app.getVersion());
ipcMain.handle('native:get-backend-status', () => ({ ...backendStatus }));
ipcMain.handle('native:restart-backend', async () => {
  if (apiProcess) {
    await killProcessTree(apiProcess);
    apiProcess = null;
  }
  backendStatus.restarts = 0;
  const ok = await ensureBackendRunning();
  return { ok, status: { ...backendStatus } };
});

ipcMain.on('native:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.on('native:maximize', () => {
  if (mainWindow?.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow?.maximize();
  }
});

ipcMain.on('native:close', () => {
  mainWindow?.close();
});

ipcMain.on('native:open-external', (_, url: string) => {
  if (isSafeExternalUrl(url)) {
    void shell.openExternal(url.trim());
  }
});

async function cleanUpBackend(): Promise<void> {
  isQuitting = true;
  if (apiProcess) {
    const proc = apiProcess;
    apiProcess = null;
    console.log('[TRINEX Electron] Stopping backend API server...');
    await killProcessTree(proc);
  }
}

app.on('before-quit', (event) => {
  if (apiProcess && !isQuitting) {
    event.preventDefault();
    void cleanUpBackend().finally(() => {
      app.quit();
    });
  }
});

app.whenReady().then(() => {
  const trustOpts = {
    devServerUrl: DEV_SERVER_URL,
    prodHtmlPath: PROD_HTML_PATH,
    extraTrustedOrigins: EXTRA_TRUSTED_ORIGINS
  };

  // Grant microphone permissions ONLY to verified TRINEX application origins
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl = (details as any)?.requestingUrl || webContents.getURL();
    const isMediaPerm = permission === 'media' || (permission as string) === 'audioCapture';
    if (!isMediaPerm) {
      callback(false);
      return;
    }

    const mediaTypes: string[] = Array.isArray((details as any)?.mediaTypes)
      ? (details as any).mediaTypes
      : [];
    // Restrict to audio capture (allow empty mediaTypes for generic SpeechRecognition/media probes)
    const requestsOnlyAudio =
      mediaTypes.length === 0 || mediaTypes.every((t) => t === 'audio');

    const trusted = isTrustedMediaOrigin(requestingUrl, trustOpts);
    callback(Boolean(trusted && requestsOnlyAudio));
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const isMediaPerm = permission === 'media' || (permission as string) === 'audioCapture';
    if (!isMediaPerm) {
      return false;
    }
    const candidateUrl = requestingOrigin || webContents?.getURL() || '';
    return isTrustedMediaOrigin(candidateUrl, trustOpts);
  });

  void createWindow();
});

app.on('window-all-closed', () => {
  void cleanUpBackend().finally(() => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow();
  }
});
