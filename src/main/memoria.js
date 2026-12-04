const fs = require('node:fs');
const path = require('node:path');

const ARCHIVO = path.join(__dirname, '..', '..', 'memoria.json');
const RECUERDOS_MAXIMOS = 30;
const LARGO_MAXIMO = 200;

function sinAdornos(texto) {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Contenido ya leído por archivo, validado con mtime y tamaño: un statSync
// cuesta mucho menos que leer y parsear el JSON en cada turno, y sigue
// notando si el usuario edita el archivo a mano.
const cache = new Map();

function huella(archivo) {
  try {
    const { mtimeMs, size } = fs.statSync(archivo);
    return `${mtimeMs}:${size}`;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

// Solo guarda lo que el usuario pide recordar, en un archivo de texto que él
// mismo puede abrir, corregir o borrar.
function leerMemoria(archivo = ARCHIVO) {
  const actual = huella(archivo);
  if (actual === null) {
    cache.delete(archivo);
    return [];
  }
  const guardado = cache.get(archivo);
  if (guardado?.huella === actual) return [...guardado.recuerdos];
  const recuerdos = JSON.parse(fs.readFileSync(archivo, 'utf8'));
  const validos = Array.isArray(recuerdos) ? recuerdos.filter((recuerdo) => typeof recuerdo === 'string') : [];
  cache.set(archivo, { huella: actual, recuerdos: validos });
  return [...validos];
}

function guardar(recuerdos, archivo) {
  fs.writeFileSync(archivo, `${JSON.stringify(recuerdos, null, 2)}\n`, { mode: 0o600 });
  cache.set(archivo, { huella: huella(archivo), recuerdos: [...recuerdos] });
}

// Devuelve false si ya lo sabía.
function agregarRecuerdo(texto, archivo = ARCHIVO) {
  const recuerdo = texto.replace(/\s+/g, ' ').trim().slice(0, LARGO_MAXIMO);
  const recuerdos = leerMemoria(archivo);
  if (recuerdos.some((otro) => sinAdornos(otro) === sinAdornos(recuerdo))) return false;
  guardar([...recuerdos, recuerdo].slice(-RECUERDOS_MAXIMOS), archivo);
  return true;
}

// Quita los recuerdos que mencionan lo pedido y devuelve los que quitó.
function quitarRecuerdos(texto, archivo = ARCHIVO) {
  const buscado = sinAdornos(texto);
  const recuerdos = leerMemoria(archivo);
  const quitados = recuerdos.filter((recuerdo) => sinAdornos(recuerdo).includes(buscado));
  if (quitados.length) guardar(recuerdos.filter((recuerdo) => !quitados.includes(recuerdo)), archivo);
  return quitados;
}

function vaciarMemoria(archivo = ARCHIVO) {
  guardar([], archivo);
}

module.exports = { leerMemoria, agregarRecuerdo, quitarRecuerdos, vaciarMemoria };
