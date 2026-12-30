const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('deskKogepan', {
  isElectron: true,
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (partial) => ipcRenderer.invoke('settings:save', partial),
  setIgnoreMouseEvents: (ignore) => ipcRenderer.send('window:set-ignore-mouse', ignore),
  focusWindow: () => ipcRenderer.send('window:focus'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  captureScreenSnapshot: () => ipcRenderer.invoke('screen:capture-snapshot'),
  hidePet: () => ipcRenderer.send('app:hide'),
  quitApp: () => ipcRenderer.send('app:quit'),

  onSettingsUpdated: (cb) => ipcRenderer.on('settings:updated', (_e, data) => cb(data)),
  onTriggerAction: (cb) => ipcRenderer.on('pet:trigger-action', (_e, actionId) => cb(actionId)),
  onOpenMiniChat: (cb) => ipcRenderer.on('ui:open-mini-chat', () => cb()),
  onToggleMiniChat: (cb) => ipcRenderer.on('ui:toggle-mini-chat', () => cb()),
  onToggleLive: (cb) => ipcRenderer.on('ui:toggle-live', () => cb()),
  onOpenSettings: (cb) => ipcRenderer.on('ui:open-settings', () => cb()),
  onDisplayResized: (cb) => ipcRenderer.on('display:resized', (_e, wa) => cb(wa)),
});
