const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nexusDesktop', {
  getConfig: () => ipcRenderer.invoke('nexus:get-config'),
  startLocal: () => ipcRenderer.invoke('nexus:start-local'),
  connectRemote: (url) => ipcRenderer.invoke('nexus:connect-remote', url),
  getLanUrls: () => ipcRenderer.invoke('nexus:get-lan-urls'),
  openExternal: (url) => ipcRenderer.invoke('nexus:open-external', url),
  onStatus: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('nexus:status', handler);
    return () => ipcRenderer.removeListener('nexus:status', handler);
  },
});
