const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  load: () => ipcRenderer.invoke('data:load'),
  save: (data) => ipcRenderer.invoke('data:save', data),
  navHistory: (code, opts) => ipcRenderer.invoke('mf:history', code, opts),
  schemes: (force) => ipcRenderer.invoke('mf:schemes', force),
  getJSON: (url) => ipcRenderer.invoke('net:json', url),
  setTheme: (t) => ipcRenderer.invoke('theme:set', t),
  exportBackup: (data) => ipcRenderer.invoke('backup:export', data),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  show: () => ipcRenderer.invoke('app:show'),
  loginItem: (on) => ipcRenderer.invoke('app:login', on),
  version: () => ipcRenderer.invoke('app:version'),
  updateState: () => ipcRenderer.invoke('update:get'),
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  onUpdate: (cb) => ipcRenderer.on('update:state', (_e, s) => cb(s)),
  casPick: () => ipcRenderer.invoke('cas:pick'),
  casParse: (file, password) => ipcRenderer.invoke('cas:parse', file, password),
  saveText: (name, content, ext) => ipcRenderer.invoke('file:saveText', name, content, ext),
  openDataFolder: () => ipcRenderer.invoke('data:openFolder'),
});
