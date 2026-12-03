const fs = require('node:fs');
const path = require('node:path');

const ARCHIVO = path.join(__dirname, '..', '..', 'memoria.json');
const RECUERDOS_MAXIMOS = 30;
const LARGO_MAXIMO = 200;

function sinAdornos(texto) {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

// Solo guarda lo que el usuario pide recordar, en un archivo de texto que él
// mismo puede abrir, corregir o borrar.
function leerMemoria(archivo = ARCHIVO) {
  let contenido;
  try {
    contenido = fs.readFileSync(archivo, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const recuerdos = JSON.parse(contenido);
  return Array.isArray(recuerdos) ? recuerdos.filter((recuerdo) => typeof recuerdo === 'string') : [];
}

function guardar(recuerdos, archivo) {
  fs.writeFileSync(archivo, `${JSON.stringify(recuerdos, null, 2)}\n`, { mode: 0o600 });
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
