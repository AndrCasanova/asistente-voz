// Con 8 GB compartidos entre la memoria y la GPU, una tarea pesada (dibujar una
// imagen, hacer una maqueta) solo cabe si todo lo demás suelta lo que usa.

function crearTareaPesada({ pausarDibujo, reanudarDibujo, detenerOido, arrancarOido, liberarModelos }) {
  return async (tarea, { conservar } = {}) => {
    pausarDibujo();
    try {
      detenerOido();
      try {
        await liberarModelos(conservar);
      } catch {
        // Si no se pudo soltar un modelo, la tarea igual se intenta.
      }
      return await tarea();
    } finally {
      reanudarDibujo();
      try {
        Promise.resolve(arrancarOido()).catch(() => {});
      } catch {
        // Un fallo al reabrir el oído no debe tapar el resultado de la tarea.
      }
    }
  };
}

module.exports = { crearTareaPesada };
