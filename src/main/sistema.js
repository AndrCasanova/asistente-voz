const { execFile } = require('node:child_process');
const path = require('node:path');
const { promisify } = require('node:util');

// Todo lo que cambia según el sistema operativo: cómo se abre un archivo, un
// enlace o el editor de texto, y qué funciones existen. Las dependencias
// (plataforma, ejecutar, electron) se pueden inyectar para probarlo.

const correr = promisify(execFile);

// Ruta completa: con solo el nombre se ejecutaría el primer `open` que
// apareciera en el PATH, que incluye carpetas de Homebrew.
const OPEN = '/usr/bin/open';

const NO_DISPONIBLE_EN_WINDOWS = {
  imagenes: 'Crear imágenes por ahora solo funciona en Mac, con Draw Things.',
  aplicaciones: 'Abrir aplicaciones todavía no funciona en Windows.',
  volumen: 'Cambiar el volumen todavía no funciona en Windows.',
};

function motivoNoDisponible(funcion, plataforma = process.platform) {
  return plataforma === 'win32' ? (NO_DISPONIBLE_EN_WINDOWS[funcion] ?? null) : null;
}

function disponible(funcion, plataforma = process.platform) {
  return motivoNoDisponible(funcion, plataforma) === null;
}

// Programas de Windows siempre por ruta completa, partiendo de SystemRoot.
function rutaDeWindows(subruta, entorno = process.env) {
  return path.win32.join(entorno.SystemRoot || 'C:\\Windows', ...subruta);
}

const electron = () => require('electron');

// Lo que el sistema ejecuta al abrirlo, en vez de mostrarlo. Windows lanza
// scripts con Windows Script Host y accesos directos; macOS, paquetes y
// archivos .command en Terminal.
const EJECUTABLES = {
  win32: new Set(
    'exe com bat cmd ps1 psm1 vbs vbe js jse wsf wsh msi msp scr pif lnk hta cpl jar py pyw reg appref-ms application'.split(' '),
  ),
  darwin: new Set('app command tool terminal pkg mpkg workflow action jar'.split(' ')),
};

// Por la extensión real: "foto.jpg.exe" es un .exe. Windows ignora los puntos
// y espacios del final, así que "x.exe." también lo es. Fuera de Windows se usa
// la lista de macOS, que es el otro sistema que se admite.
function esEjecutable(nombre, plataforma = process.platform) {
  const lista = plataforma === 'win32' ? EJECUTABLES.win32 : EJECUTABLES.darwin;
  const limpio = plataforma === 'win32' ? String(nombre).replace(/[. ]+$/, '') : String(nombre);
  const extension = path.extname(limpio).slice(1).toLowerCase();
  return lista.has(extension);
}

// `permitirEjecutable` solo lo pasa quien ya le preguntó al usuario.
async function abrir(ruta, { plataforma = process.platform, ejecutar = correr, cargarElectron = electron, permitirEjecutable = false } = {}) {
  if (!permitirEjecutable && esEjecutable(path.basename(ruta), plataforma)) {
    throw new Error(`${path.basename(ruta)} es un programa y no lo abro sin preguntarte.`);
  }
  if (plataforma !== 'win32') {
    await ejecutar(OPEN, [ruta]);
    return;
  }
  const error = await cargarElectron().shell.openPath(ruta);
  if (error) throw new Error(error);
}

// -t abre con el editor de texto: un .py o un .sh nunca llega a un intérprete.
async function abrirComoTexto(ruta, { plataforma = process.platform, ejecutar = correr, entorno = process.env } = {}) {
  if (plataforma !== 'win32') {
    await ejecutar(OPEN, ['-t', ruta]);
    return;
  }
  await ejecutar(rutaDeWindows(['System32', 'notepad.exe'], entorno), [ruta]);
}

async function abrirEnNavegador(url, { plataforma = process.platform, ejecutar = correr, cargarElectron = electron } = {}) {
  if (new URL(url).protocol !== 'https:') throw new Error('Solo abro enlaces https.');
  if (plataforma !== 'win32') {
    await ejecutar(OPEN, [url]);
    return;
  }
  await cargarElectron().shell.openExternal(url);
}

// Abre un borrador en la aplicación de correo del sistema. Solo mailto:, y
// nunca envía nada: quien lo revisa y lo manda es el usuario.
async function abrirCorreo(url, { plataforma = process.platform, ejecutar = correr, cargarElectron = electron } = {}) {
  if (typeof url !== 'string' || !url.startsWith('mailto:')) throw new Error('Solo abro enlaces mailto.');
  if (plataforma !== 'win32') {
    await ejecutar(OPEN, [url]);
    return;
  }
  await cargarElectron().shell.openExternal(url);
}

module.exports = { NO_DISPONIBLE_EN_WINDOWS, esEjecutable, disponible, motivoNoDisponible, rutaDeWindows, abrir, abrirComoTexto, abrirEnNavegador, abrirCorreo };
