import { app, BrowserWindow, ipcMain, shell, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn, ChildProcess } from 'node:child_process';

// Chromium optimizations & speech dispatcher
app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');
app.commandLine.appendSwitch('enable-speech-dispatcher');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let apiProcess: ChildProcess | null = null;

function checkUrlLive(url: string, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureBackendRunning() {
  const isRunning = await checkUrlLive('http://localhost:4000/api/v1/health');
  if (isRunning) {
    console.log('[DeskPilot Electron] Backend API server is already running on http://localhost:4000');
    return;
  }

  const apiDistPath = path.resolve(__dirname, '../../api/dist/index.js');
  if (fs.existsSync(apiDistPath)) {
    console.log('[DeskPilot Electron] Automatically starting DeskPilot API server at:', apiDistPath);
    apiProcess = spawn(process.execPath, [apiDistPath], {
      env: { ...process.env, PORT: '4000' },
      stdio: 'inherit'
    });

    apiProcess.on('error', (err) => {
      console.warn('[DeskPilot Electron] Backend API server process notice:', err.message);
    });

    apiProcess.on('exit', (code) => {
      console.log(`[DeskPilot Electron] Backend API server exited with code ${code}`);
      apiProcess = null;
    });

    // Poll until backend is ready (up to 3 seconds)
    for (let i = 0; i < 15; i++) {
      await new Promise((r) => setTimeout(r, 200));
      if (await checkUrlLive('http://localhost:4000/api/v1/health')) {
        console.log('[DeskPilot Electron] Backend API server is healthy and ready.');
        break;
      }
    }
  } else {
    console.warn('[DeskPilot Electron] Warning: api/dist/index.js not found. Please run npm run build first.');
  }
}

async function createWindow() {
  await ensureBackendRunning();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'DeskPilot AI',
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

  const devUrl = process.env.VITE_DEV_SERVER_URL || 'http://localhost:5173';
  const isDevViteUp = await checkUrlLive(devUrl, 400);

  if (isDevViteUp) {
    console.log('[DeskPilot Electron] Connecting to live Vite dev server at:', devUrl);
    mainWindow.loadURL(devUrl);
  } else {
    const prodPath = path.resolve(__dirname, '../../web/dist/index.html');
    if (fs.existsSync(prodPath)) {
      console.log('[DeskPilot Electron] Loading local production web distribution from:', prodPath);
      mainWindow.loadFile(prodPath);
    } else {
      console.error('[DeskPilot Electron] Production build not found at:', prodPath);
    }
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// IPC Handlers
ipcMain.handle('native:get-version', () => app.getVersion());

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
  shell.openExternal(url);
});

function cleanUpBackend() {
  if (apiProcess && !apiProcess.killed) {
    console.log('[DeskPilot Electron] Stopping backend API server...');
    try {
      apiProcess.kill();
    } catch {}
    apiProcess = null;
  }
}

app.on('will-quit', cleanUpBackend);
app.on('before-quit', cleanUpBackend);

app.whenReady().then(() => {
  // Grant microphone & media permissions to web renderer for Voice Agent
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
    } else {
      callback(false);
    }
  });

  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    if (permission === 'media') {
      return true;
    }
    return false;
  });

  createWindow();
});

app.on('window-all-closed', () => {
  cleanUpBackend();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
