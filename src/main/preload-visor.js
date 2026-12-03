const { contextBridge, ipcRenderer } = require('electron');

// El visor solo recibe: no tiene ningún canal para mandar nada a main.
contextBridge.exposeInMainWorld('visor', {
  alRecibir: (atender) => ipcRenderer.on('maqueta', (_, datos) => atender(datos)),
});
