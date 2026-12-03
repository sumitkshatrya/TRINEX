import { contextBridge, ipcRenderer } from 'electron';

const ALLOWED_CHANNELS = [
  'native:get-version',
  'native:get-backend-status',
  'native:restart-backend',
  'native:minimize',
  'native:maximize',
  'native:close',
  'native:open-external'
];

const nativeBridge = {
  platform: process.platform,
  isElectron: true,
  getVersion: () => ipcRenderer.invoke('native:get-version'),
  getBackendStatus: () => ipcRenderer.invoke('native:get-backend-status'),
  restartBackend: () => ipcRenderer.invoke('native:restart-backend'),
  onBackendStatusChanged: (listener: (status: any) => void) => {
    const handler = (_event: any, payload: any) => listener(payload);
    ipcRenderer.on('native:backend-status-changed', handler);
    return () => {
      ipcRenderer.removeListener('native:backend-status-changed', handler);
    };
  },
  minimize: () => ipcRenderer.send('native:minimize'),
  maximize: () => ipcRenderer.send('native:maximize'),
  close: () => ipcRenderer.send('native:close'),
  openExternal: (url: string) => {
    if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
      ipcRenderer.send('native:open-external', url);
    }
  }
};

contextBridge.exposeInMainWorld('trinexNative', nativeBridge);
// Preserve legacy bridge name for backward compatibility
contextBridge.exposeInMainWorld('deskPilotNative', nativeBridge);

contextBridge.exposeInMainWorld('electron', {
  isDesktop: true,
  isElectron: true,
  platform: process.platform
});
