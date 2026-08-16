const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  loadData: () => ipcRenderer.invoke('data:load'),
  saveData: (data) => ipcRenderer.invoke('data:save', data),
  scanGames: (opts) => ipcRenderer.invoke('games:scan', opts || {}),
  getDrives: () => ipcRenderer.invoke('system:getDrives'),
  extractIcon: (p) => ipcRenderer.invoke('games:extractIcon', p),
  launchGame: (game, rawArgs) => ipcRenderer.invoke('games:launch', game, rawArgs),
  validateGame: (game) => ipcRenderer.invoke('games:validate', game),
  detectPaths: (game) => ipcRenderer.invoke('games:detectPaths', game),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  pickWallpaper: () => ipcRenderer.invoke('dialog:pickWallpaper'),
  pickVideo: () => ipcRenderer.invoke('dialog:pickVideo'),
  pickIcon: () => ipcRenderer.invoke('dialog:pickIcon'),
  pickExe: () => ipcRenderer.invoke('dialog:pickExe'),
  minimize: () => ipcRenderer.send('app:minimize'),
  hideToTray: () => ipcRenderer.send('app:hideToTray'),
  showWindow: () => ipcRenderer.send('app:show'),
  quit: () => ipcRenderer.send('app:quit'),
  setBounds: (w, h) => ipcRenderer.send('app:setBounds', w, h),
  toggleFullscreen: () => ipcRenderer.send('app:toggleFullscreen'),
  onLaunchError: (cb) => ipcRenderer.on('launch-error', (_e, msg) => cb(msg))
});
