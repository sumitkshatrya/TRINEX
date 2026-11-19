import { contextBridge, ipcRenderer } from 'electron';

const ALLOWED_CHANNELS = [
  'native:get-version',
  'native:minimize',
  'native:maximize',
  'native:close',
  'native:open-external'
];

contextBridge.exposeInMainWorld('deskPilotNative', {
  platform: process.platform,
  isElectron: true,
  getVersion: () => ipcRenderer.invoke('native:get-version'),
  minimize: () => ipcRenderer.send('native:minimize'),
  maximize: () => ipcRenderer.send('native:maximize'),
  close: () => ipcRenderer.send('native:close'),
  openExternal: (url: string) => {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      ipcRenderer.send('native:open-external', url);
    }
  }
});

contextBridge.exposeInMainWorld('electron', {
  isDesktop: true,
  isElectron: true,
  platform: process.platform
});
