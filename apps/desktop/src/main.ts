import { app, BrowserWindow, ipcMain, shell, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

// Chromium optimizations & speech dispatcher
app.commandLine.appendSwitch('disable-features', 'OutOfBlinkCors');
app.commandLine.appendSwitch('enable-speech-dispatcher');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;

function createWindow() {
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
  mainWindow.loadURL(devUrl).catch(() => {
    console.log('[Electron] Vite dev server not detected, loading local web build...');
    const prodPath = path.join(__dirname, '../../web/dist/index.html');
    if (fs.existsSync(prodPath)) {
      mainWindow?.loadFile(prodPath);
    }
  });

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

app.whenReady().then(() => {
  // Grant microphone & media permissions to web renderer for Voice Agent
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') {
      callback(true);
    } else {
      callback(false);
    }
  });

  createWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
