const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  // Shad Web embedded browser controls
  setShadViewBounds: (bounds) => ipcRenderer.invoke('shad:set-bounds', bounds),
  hideShadView: () => ipcRenderer.invoke('shad:hide'),
  reloadShadView: () => ipcRenderer.invoke('shad:reload'),
  openShadHome: () => ipcRenderer.invoke('shad:home'),
  toggleShadPopout: () => ipcRenderer.invoke('shad:toggle-popout'),
  checkShadLogin: () => ipcRenderer.invoke('shad:check-login'),
  clearShadSession: () => ipcRenderer.invoke('shad:clear-session'),
  // Automated queue sending
  startShadQueue: (payload) => ipcRenderer.invoke('shad:start-queue', payload),
  stopShadQueue: () => ipcRenderer.invoke('shad:stop-queue'),
  sendInOpenChat: (payload) => ipcRenderer.invoke('shad:send-open-chat', payload),
  sendFileInOpenChat: (payload) => ipcRenderer.invoke('shad:send-file-open-chat', payload),
  onShadProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('shad:progress', handler);
    return () => ipcRenderer.removeListener('shad:progress', handler);
  },
  onShadState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('shad:state', handler);
    return () => ipcRenderer.removeListener('shad:state', handler);
  },
  // Desktop lifecycle, version & auto-start on boot
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  setAutoStart: (enabled) => ipcRenderer.invoke('app:set-auto-start', Boolean(enabled)),
  saveAndExit: () => ipcRenderer.invoke('app:save-and-exit'),
});
