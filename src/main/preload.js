const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('asistente', {
  enviarTurno: (pcm16, enConversacion) => ipcRenderer.send('turno', pcm16, enConversacion),
  enviarTexto: (texto) => ipcRenderer.send('texto', texto),
  alRecibir: (atender) => ipcRenderer.on('evento', (_, evento) => atender(evento)),
  enviarFoto: (nombre, bytes) => ipcRenderer.send('foto', nombre, bytes),
  moverVentana: (dx, dy) => ipcRenderer.send('mover', dx, dy),
  cargarModelo: () => ipcRenderer.invoke('modelo'),
  escuchaLista: () => ipcRenderer.send('escucha-lista'),
  callar: () => ipcRenderer.send('callar'),
  registrarVoz: () => ipcRenderer.send('registrar-voz'),
  cancelarRegistro: () => ipcRenderer.send('cancelar-registro'),
  abrirAjustes: () => ipcRenderer.send('abrir-ajustes'),
  cerrar: () => ipcRenderer.send('cerrar'),
});
