const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ajustes', {
  leer: () => ipcRenderer.invoke('ajustes-leer'),
  guardar: (preferencias) => ipcRenderer.invoke('ajustes-guardar', preferencias),
  instalar: (nombre) => ipcRenderer.invoke('ajustes-instalar', nombre),
  cancelar: () => ipcRenderer.invoke('ajustes-cancelar'),
  // No se entrega el evento de Electron a la página, solo los datos.
  alProgresar: (funcion) => {
    const escucha = (_evento, datos) => funcion(datos);
    ipcRenderer.on('ajustes-progreso', escucha);
    return () => ipcRenderer.removeListener('ajustes-progreso', escucha);
  },
});
