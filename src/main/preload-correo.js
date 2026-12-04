const { contextBridge, ipcRenderer } = require('electron');

// La ventana de revisión solo pide el borrador y manda de vuelta asunto y
// cuerpo: el destinatario y el remitente nunca salen de main.
contextBridge.exposeInMainWorld('correo', {
  leer: () => ipcRenderer.invoke('correo-borrador'),
  enviar: (datos) => ipcRenderer.invoke('correo-enviar', datos),
  borrador: (datos) => ipcRenderer.invoke('correo-como-borrador', datos),
  cancelar: () => ipcRenderer.invoke('correo-cancelar'),
});
