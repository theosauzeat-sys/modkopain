const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcher', {
  init: () => ipcRenderer.invoke('init'),
  packInfo: () => ipcRenderer.invoke('pack-info'),
  login: () => ipcRenderer.invoke('login'),
  getPlaytime: (uuid) => ipcRenderer.invoke('get-playtime', uuid),
  onPlaytime: (cb) => ipcRenderer.on('playtime', (_e, p) => cb(p)),
  logout: () => ipcRenderer.invoke('logout'),
  play: () => ipcRenderer.invoke('play'),
  saveSettings: (s) => ipcRenderer.invoke('save-settings', s),
  openFolder: (which) => ipcRenderer.invoke('open-folder', which),
  repair: () => ipcRenderer.invoke('repair'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  windowAction: (a) => ipcRenderer.send('window', a),
  onProgress: (cb) => ipcRenderer.on('progress', (_e, p) => cb(p)),
  onGameState: (cb) => ipcRenderer.on('game-state', (_e, s) => cb(s)),
  onUpdateReady: (cb) => ipcRenderer.on('update-ready', (_e, v) => cb(v)),
});
