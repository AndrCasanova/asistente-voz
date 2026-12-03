const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ajustes', {
  leer: () => ipcRenderer.invoke('ajustes-leer'),
  guardar: (preferencias) => ipcRenderer.invoke('ajustes-guardar', preferencias),
});
