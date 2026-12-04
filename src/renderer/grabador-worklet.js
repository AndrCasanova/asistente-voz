// Mismo tamaño de tramo que arma entrada-de-voz.js (30 ms a 16 kHz): así llega
// un mensaje por tramo, unos 33 por segundo, en vez de uno por cada bloque de
// 128 muestras.
const MUESTRAS_POR_TRAMO = 480;

class Grabador extends AudioWorkletProcessor {
  tramo = new Float32Array(MUESTRAS_POR_TRAMO);
  llenado = 0;

  process(entradas) {
    const canal = entradas[0][0];
    if (!canal) return true;
    let leido = 0;
    while (leido < canal.length) {
      const cabe = Math.min(canal.length - leido, MUESTRAS_POR_TRAMO - this.llenado);
      this.tramo.set(canal.subarray(leido, leido + cabe), this.llenado);
      this.llenado += cabe;
      leido += cabe;
      if (this.llenado === MUESTRAS_POR_TRAMO) {
        this.llenado = 0;
        const copia = this.tramo.slice();
        this.port.postMessage(copia, [copia.buffer]);
      }
    }
    return true;
  }
}

registerProcessor('grabador', Grabador);
