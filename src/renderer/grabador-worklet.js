class Grabador extends AudioWorkletProcessor {
  process(entradas) {
    const canal = entradas[0][0];
    if (canal) this.port.postMessage(canal.slice());
    return true;
  }
}

registerProcessor('grabador', Grabador);
