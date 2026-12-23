// The few things the page may ask the window for.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  updates: () => ipcRenderer.invoke('updates'),
  onUpdates: f => { ipcRenderer.on('updates', (e, state) => f(state)); },
  check: () => ipcRenderer.invoke('updates:check'),
  restart: () => ipcRenderer.invoke('updates:restart'),
  setKey: key => ipcRenderer.invoke('updates:key', key),
});
