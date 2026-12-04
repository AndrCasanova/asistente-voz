const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ajustes', {
  leer: () => ipcRenderer.invoke('ajustes-leer'),
  guardar: (preferencias) => ipcRenderer.invoke('ajustes-guardar', preferencias),
  instalar: (nombre) => ipcRenderer.invoke('ajustes-instalar', nombre),
  cancelar: () => ipcRenderer.invoke('ajustes-cancelar'),
  editarFichas: () => ipcRenderer.invoke('ajustes-editar-fichas'),
  correoGuardar: (usuario, clave) => ipcRenderer.invoke('ajustes-correo-guardar', usuario, clave),
  correoProbar: () => ipcRenderer.invoke('ajustes-correo-probar'),
  correoQuitar: () => ipcRenderer.invoke('ajustes-correo-quitar'),
  correoEnlace: () => ipcRenderer.invoke('ajustes-correo-enlace'),
  // No se entrega el evento de Electron a la página, solo los datos.
  alProgresar: (funcion) => {
    const escucha = (_evento, datos) => funcion(datos);
    ipcRenderer.on('ajustes-progreso', escucha);
    return () => ipcRenderer.removeListener('ajustes-progreso', escucha);
  },
});
