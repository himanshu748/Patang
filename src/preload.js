// SmartSpectra's preload bridge plus a small Patang API. Bundled by esbuild.
require('@smartspectra/node-sdk/preload');
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('patang', {
  config: () => ipcRenderer.invoke('patang:config'),
  saveKey: (key) => ipcRenderer.invoke('patang:saveKey', key),
  forget: () => ipcRenderer.invoke('patang:forget'),
  open: (which) => ipcRenderer.invoke('patang:openExternal', which),
});
