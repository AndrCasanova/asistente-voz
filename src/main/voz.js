const fs = require('node:fs');
const path = require('node:path');

// Reconocimiento de la voz del dueño. Cada frase se convierte en una "huella"
// (un vector de números que resume cómo suena esa voz) y se compara con la
// huella guardada al registrarse. Es una comprobación de comodidad, no una
// contraseña: una grabación de la voz del dueño también pasa.

const RAIZ = path.join(__dirname, '..', '..');
const ARCHIVO = path.join(RAIZ, 'voz.json');
const FRECUENCIA = 16000;
// Con menos de un segundo de voz la huella sale demasiado inestable; al
// registrarse se exige más porque esas frases son la referencia.
const SEGUNDOS_MINIMOS = 1;
const SEGUNDOS_MINIMOS_DE_REGISTRO = 1.5;
// Nivel RMS mínimo, como fracción de la escala completa (unos 330 en PCM16).
const NIVEL_MINIMO = 0.01;
const PICO_DE_SATURACION = 32000;
const FRACCION_SATURADA_MAXIMA = 0.01;
// Si una frase se parece menos que esto al promedio de las demás, se repite.
const CONSISTENCIA_MINIMA = 0.5;
const UMBRAL_POR_DEFECTO = 0.55;
const MUESTRAS_QUE_CUENTAN = 3;

const FRASES_DE_REGISTRO = [
  'Hola Nube, esta es mi voz y quiero que la reconozcas.',
  'El viento del páramo sopla fuerte sobre las montañas.',
  'Mañana tengo que revisar el código y enviar el informe.',
  'Seis gatos grises juegan con una pelota roja en el jardín.',
  'Me gusta escuchar música mientras programo por la noche.',
];

function aMuestras(pcm16) {
  const enteros = new Int16Array(pcm16.buffer, pcm16.byteOffset, Math.floor(pcm16.byteLength / 2));
  return Float32Array.from(enteros, (muestra) => muestra / 32768);
}

function duracion(pcm16) {
  return pcm16.byteLength / 2 / FRECUENCIA;
}

function normalizar(vector) {
  const largo = Math.hypot(...vector);
  return largo ? vector.map((valor) => valor / largo) : vector;
}

function similitud(a, b) {
  if (a.length !== b.length) throw new Error('las huellas no tienen el mismo tamaño');
  let producto = 0;
  for (let i = 0; i < a.length; i++) producto += a[i] * b[i];
  return producto / (Math.hypot(...a) * Math.hypot(...b) || 1);
}

function promedio(vectores) {
  const suma = new Array(vectores[0].length).fill(0);
  for (const vector of vectores) {
    const unitario = normalizar(Array.from(vector));
    unitario.forEach((valor, i) => { suma[i] += valor; });
  }
  return normalizar(suma);
}

// En Windows las DLL de onnxruntime viven junto al complemento nativo y solo se
// encuentran si esa carpeta está en el PATH del proceso.
function prepararBibliotecasNativas({ plataforma = process.platform, entorno = process.env } = {}) {
  if (plataforma !== 'win32') return;
  const carpeta = path.join(RAIZ, 'node_modules', 'sherpa-onnx-win-x64');
  const variable = Object.keys(entorno).find((nombre) => nombre.toLowerCase() === 'path') ?? 'PATH';
  entorno[variable] = [carpeta, entorno[variable]].filter(Boolean).join(path.delimiter);
}

// Devuelve { calcular(pcm16) } o lanza un error que explica qué falta.
// sherpa-onnx es opcional: sin él, Nube funciona igual pero sin reconocer voces.
function crearExtractor(rutaModelo) {
  if (!fs.existsSync(rutaModelo)) {
    const deHuggingFace = path.join(path.dirname(rutaModelo), 'voxceleb_resnet34_LM.onnx');
    if (fs.existsSync(deHuggingFace)) {
      throw new Error(`${deHuggingFace} viene de Hugging Face y no trae los datos que necesita sherpa-onnx. Ejecuta ${process.platform === 'win32' ? 'instalar.ps1' : './instalar.sh'} de nuevo para descargar wespeaker_en_voxceleb_resnet34_LM.onnx.`);
    }
    throw new Error(`Falta el modelo de voz en ${rutaModelo}. Ejecuta ${process.platform === 'win32' ? 'instalar.ps1' : './instalar.sh'} para descargarlo.`);
  }
  let sherpa;
  try {
    prepararBibliotecasNativas();
    sherpa = require('sherpa-onnx-node');
  } catch (error) {
    throw new Error(`No pude cargar sherpa-onnx-node (${error.message.split('\n')[0]}). Ejecuta npm install y abre con npm start.`);
  }
  const extractor = new sherpa.SpeakerEmbeddingExtractor({ model: rutaModelo, numThreads: 2, debug: false });
  return {
    calcular(pcm16) {
      const flujo = extractor.createStream();
      flujo.acceptWaveform({ sampleRate: FRECUENCIA, samples: aMuestras(pcm16) });
      // Electron no admite memoria externa de complementos nativos; con false,
      // sherpa-onnx copia el vector en memoria de V8.
      return Array.from(extractor.compute(flujo, false));
    },
  };
}

const limitar = (valor, minimo, maximo) => Math.min(maximo, Math.max(minimo, valor));

function esVector(vector) {
  return Array.isArray(vector) && vector.length > 0 && vector.every(Number.isFinite);
}

// Acepta la versión 1 (solo `vector`) y la 2 (varias muestras y umbral).
function validarHuella(huella) {
  if (!huella || !esVector(huella.vector)) throw new Error('la huella de voz no tiene un vector válido');
  const muestras = huella.muestras ?? [huella.vector];
  const mismoTamano = Array.isArray(muestras) && muestras.length > 0 && muestras.every((m) => esVector(m) && m.length === huella.vector.length);
  if (!mismoTamano) throw new Error('las muestras de la huella de voz no son válidas');
  if (huella.umbral !== undefined && !Number.isFinite(huella.umbral)) throw new Error('el umbral de la huella de voz no es válido');
  return { ...huella, version: 2, muestras };
}

function leerJson(archivo) {
  try {
    return JSON.parse(fs.readFileSync(archivo, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error instanceof SyntaxError) throw new Error('voz.json está dañado');
    throw new Error(`no pude leer voz.json (${error.message})`);
  }
}

// Devuelve null solo si no hay huella guardada; si existe y no sirve, lanza
// un error, para que una huella rota no deje pasar a cualquier voz.
function leerHuella(archivo = ARCHIVO, cifrador = null) {
  const contenido = leerJson(archivo);
  if (contenido === null) return null;
  if (!contenido.cifrado) return validarHuella(contenido);
  if (!cifrador?.disponible()) throw new Error('voz.json está cifrado y el llavero de macOS no está disponible');
  try {
    return validarHuella(JSON.parse(cifrador.descifrar(Buffer.from(String(contenido.datos), 'base64'))));
  } catch (error) {
    throw new Error(`no pude descifrar voz.json (${error.message})`);
  }
}

function estaCifrada(archivo = ARCHIVO) {
  return leerJson(archivo)?.cifrado === true;
}

// La huella identifica a quien da las órdenes: no se guarda en claro. Sin
// llavero se rechaza en vez de dejarla legible por cualquier programa del usuario.
function guardarHuella(huella, archivo = ARCHIVO, cifrador = null) {
  if (!cifrador?.disponible()) throw new Error('No puedo cifrar tu huella de voz en este equipo; no la guardé.');
  const contenido = { version: 2, cifrado: true, datos: cifrador.cifrar(JSON.stringify(huella)).toString('base64') };
  fs.writeFileSync(archivo, `${JSON.stringify(contenido)}\n`, { mode: 0o600 });
  // writeFileSync no cambia los permisos de un archivo que ya existía.
  fs.chmodSync(archivo, 0o600);
}

// Compara una frase con la huella guardada. `puntaje` va de -1 a 1 y es el
// promedio de las tres muestras registradas que más se le parecen.
function compararVoz(extractor, huella, pcm16, umbral) {
  if (duracion(pcm16) < SEGUNDOS_MINIMOS) return { coincide: false, puntaje: null, motivo: 'corta' };
  const nueva = extractor.calcular(pcm16);
  const mejores = (huella.muestras ?? [huella.vector])
    .map((muestra) => similitud(nueva, muestra))
    .sort((a, b) => b - a)
    .slice(0, MUESTRAS_QUE_CUENTAN);
  const puntaje = mejores.reduce((suma, valor) => suma + valor, 0) / mejores.length;
  return { coincide: puntaje >= umbral, puntaje };
}

// Por qué una frase no sirve para registrarse, o null si sirve.
function motivoDeRechazo(pcm16) {
  if (duracion(pcm16) < SEGUNDOS_MINIMOS_DE_REGISTRO) return 'corta';
  const muestras = aMuestras(pcm16);
  const rms = Math.sqrt(muestras.reduce((suma, valor) => suma + valor * valor, 0) / muestras.length);
  if (rms < NIVEL_MINIMO) return 'baja';
  const limite = PICO_DE_SATURACION / 32768;
  const saturadas = muestras.reduce((cuenta, valor) => cuenta + (Math.abs(valor) >= limite ? 1 : 0), 0);
  if (saturadas / muestras.length > FRACCION_SATURADA_MAXIMA) return 'saturada';
  return null;
}

// Registro guiado: junta una muestra por frase y al final arma la huella.
function crearRegistro(extractor, modelo) {
  const muestras = [];
  let repitiendo = null;
  return {
    // Frases ya registradas; al repetir una, el número de esa frase.
    get paso() {
      return repitiendo ?? muestras.length;
    },
    total: FRASES_DE_REGISTRO.length,
    fraseActual() {
      return FRASES_DE_REGISTRO[repitiendo ?? muestras.length];
    },
    agregar(pcm16) {
      const motivo = motivoDeRechazo(pcm16);
      if (motivo) return { aceptada: false, motivo };
      const muestra = extractor.calcular(pcm16);
      if (repitiendo === null) muestras.push(muestra);
      else muestras[repitiendo] = muestra;
      repitiendo = null;
      return { aceptada: true };
    },
    // La próxima frase que se agregue reemplaza la de ese índice.
    repetir(indice) {
      if (!Number.isInteger(indice) || indice < 0 || indice >= muestras.length) throw new Error('esa frase no se ha registrado');
      repitiendo = indice;
    },
    completo() {
      return muestras.length >= FRASES_DE_REGISTRO.length;
    },
    // Cada muestra se compara con el promedio de las otras: la que menos se
    // parece dice si alguna salió mal (ruido, otra persona hablando encima).
    terminar() {
      const parecidos = muestras.map((muestra, i) => {
        const otras = muestras.filter((_, j) => j !== i);
        return otras.length ? similitud(muestra, promedio(otras)) : 1;
      });
      const peor = Math.min(...parecidos);
      const umbral = Math.round(limitar(peor - 0.08, 0.45, 0.7) * 100) / 100;
      const huella = { version: 2, modelo, fecha: new Date().toISOString(), muestras, vector: promedio(muestras), umbral };
      return { huella, peor, indicePeor: parecidos.indexOf(peor) };
    },
  };
}

module.exports = {
  prepararBibliotecasNativas,
  FRASES_DE_REGISTRO,
  CONSISTENCIA_MINIMA,
  UMBRAL_POR_DEFECTO,
  crearExtractor,
  crearRegistro,
  compararVoz,
  leerHuella,
  estaCifrada,
  guardarHuella,
  similitud,
  promedio,
};
