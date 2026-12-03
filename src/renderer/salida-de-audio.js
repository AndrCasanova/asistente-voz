class SalidaDeAudio {
  #contexto = new AudioContext();
  #analizador = this.#contexto.createAnalyser();
  #muestras = new Float32Array(512);
  #cola = [];
  #decodificando = Promise.resolve();
  #porDecodificar = 0;
  #sonando = false;
  #fuente = null;
  #tanda = 0;

  alVaciar = () => {};

  constructor() {
    this.#analizador.fftSize = 512;
    this.#analizador.connect(this.#contexto.destination);
  }

  get ocupada() {
    return this.#sonando || this.#porDecodificar > 0;
  }

  encolar(wav, alSonar) {
    this.#porDecodificar++;
    const tanda = this.#tanda;
    const bytes = wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength);
    // Decodificar en cadena mantiene el orden de las frases.
    this.#decodificando = this.#decodificando
      .then(() => this.#contexto.decodeAudioData(bytes))
      .then((audio) => {
        if (tanda === this.#tanda) this.#cola.push({ audio, alSonar });
      })
      .catch((error) => console.error('No se pudo decodificar una frase:', error))
      .finally(() => {
        this.#porDecodificar--;
        if (!this.#sonando) this.#siguiente();
      });
  }

  // Corta lo que suena y descarta lo que estaba por sonar.
  callar() {
    this.#tanda++;
    this.#cola = [];
    this.#fuente?.stop();
  }

  // Volumen de lo que suena ahora, de 0 a 1; mueve la boca del personaje.
  nivel() {
    if (!this.#sonando) return 0;
    this.#analizador.getFloatTimeDomainData(this.#muestras);
    let suma = 0;
    for (const muestra of this.#muestras) suma += muestra * muestra;
    return Math.min(1, Math.sqrt(suma / this.#muestras.length) * 5);
  }

  #siguiente() {
    const frase = this.#cola.shift();
    if (!frase) {
      this.#sonando = false;
      if (!this.ocupada) this.alVaciar();
      return;
    }
    this.#sonando = true;
    const fuente = this.#contexto.createBufferSource();
    fuente.buffer = frase.audio;
    fuente.connect(this.#analizador);
    fuente.onended = () => this.#siguiente();
    this.#fuente = fuente;
    frase.alSonar();
    fuente.start();
  }
}
