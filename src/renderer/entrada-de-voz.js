// Tramos de 30 ms a 16 kHz, la frecuencia que espera Whisper.
const FRECUENCIA = 16000;
const MUESTRAS_POR_TRAMO = 480;
const TRAMOS_PARA_EMPEZAR = 4;
// 600 ms de silencio dan la frase por terminada. Menos corta a quien hace
// pausas al hablar; más se suma entero a la espera de cada respuesta.
const TRAMOS_DE_SILENCIO = 20;
const TRAMOS_PREVIOS = 10;
const TRAMOS_MAXIMOS = 660;
const UMBRAL_MINIMO = 0.012;
// Volumen (RMS) que cuenta como nivel 1 y cuánto sigue cada tramo al anterior.
const VOLUMEN_PLENO = 0.2;
const SEGUIMIENTO_DEL_NIVEL = 0.3;

function volumen(tramo) {
  let suma = 0;
  for (const muestra of tramo) suma += muestra * muestra;
  return Math.sqrt(suma / tramo.length);
}

function aPcm16(tramos) {
  const pcm = new Int16Array(tramos.length * MUESTRAS_POR_TRAMO);
  let i = 0;
  for (const tramo of tramos) {
    for (const muestra of tramo) pcm[i++] = Math.max(-1, Math.min(1, muestra)) * 32767;
  }
  return pcm;
}

// Detecta dónde empieza y termina una frase por volumen, comparando contra el
// ruido de fondo medido mientras nadie habla.
class EntradaDeVoz {
  #alEmpezar;
  #alTerminar;
  #atenta = false;
  #tramo = new Float32Array(MUESTRAS_POR_TRAMO);
  #llenado = 0;
  #ruido = 0.004;
  #seguidosConVoz = 0;
  #seguidosEnSilencio = 0;
  #hablando = false;
  #previos = [];
  #frase = [];
  #nivel = 0;

  constructor({ alEmpezar, alTerminar }) {
    this.#alEmpezar = alEmpezar;
    this.#alTerminar = alTerminar;
  }

  set atenta(valor) {
    if (valor === this.#atenta) return;
    this.#atenta = valor;
    this.#llenado = 0;
    this.#seguidosConVoz = 0;
    this.#hablando = false;
    this.#previos = [];
    this.#frase = [];
    this.#nivel = 0;
  }

  // Volumen del micrófono entre 0 y 1, suavizado; 0 si no está atento.
  get nivel() {
    return this.#atenta ? this.#nivel : 0;
  }

  // Si ya empezó una frase; sirve para saber que oye voz aunque nadie le hable a ella.
  get hayVoz() {
    return this.#atenta && this.#hablando;
  }

  async abrir() {
    const microfono = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    const contexto = new AudioContext({ sampleRate: FRECUENCIA });
    await contexto.audioWorklet.addModule('grabador-worklet.js');
    const grabador = new AudioWorkletNode(contexto, 'grabador');
    grabador.port.onmessage = ({ data }) => this.#recibir(data);
    contexto.createMediaStreamSource(microfono).connect(grabador);
    // El grabador no emite sonido, pero Chromium solo procesa los nodos que
    // llegan hasta la salida.
    grabador.connect(contexto.destination);
  }

  #recibir(bloque) {
    if (!this.#atenta) return;
    let leido = 0;
    while (leido < bloque.length) {
      const cabe = Math.min(bloque.length - leido, MUESTRAS_POR_TRAMO - this.#llenado);
      this.#tramo.set(bloque.subarray(leido, leido + cabe), this.#llenado);
      this.#llenado += cabe;
      leido += cabe;
      if (this.#llenado === MUESTRAS_POR_TRAMO) {
        this.#llenado = 0;
        this.#procesar(this.#tramo.slice());
        if (!this.#atenta) return;
      }
    }
  }

  #procesar(tramo) {
    const nivel = volumen(tramo);
    this.#nivel += (Math.min(1, nivel / VOLUMEN_PLENO) - this.#nivel) * SEGUIMIENTO_DEL_NIVEL;
    const hayVoz = nivel > Math.max(UMBRAL_MINIMO, this.#ruido * 3);

    if (!this.#hablando) {
      this.#previos.push(tramo);
      if (this.#previos.length > TRAMOS_PREVIOS) this.#previos.shift();
      if (hayVoz) {
        this.#seguidosConVoz++;
      } else {
        this.#seguidosConVoz = 0;
        this.#ruido = 0.95 * this.#ruido + 0.05 * nivel;
      }
      if (this.#seguidosConVoz >= TRAMOS_PARA_EMPEZAR) {
        this.#hablando = true;
        this.#seguidosEnSilencio = 0;
        // Los tramos previos conservan el arranque de la primera palabra.
        this.#frase = this.#previos;
        this.#previos = [];
        this.#alEmpezar();
      }
      return;
    }

    this.#frase.push(tramo);
    this.#seguidosEnSilencio = hayVoz ? 0 : this.#seguidosEnSilencio + 1;
    if (this.#seguidosEnSilencio >= TRAMOS_DE_SILENCIO || this.#frase.length >= TRAMOS_MAXIMOS) {
      const pcm = aPcm16(this.#frase);
      this.#hablando = false;
      this.#seguidosConVoz = 0;
      this.#frase = [];
      this.#alTerminar(pcm.buffer);
    }
  }
}
