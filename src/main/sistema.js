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

async function abrir(ruta, { plataforma = process.platform, ejecutar = correr, cargarElectron = electron } = {}) {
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

module.exports = { disponible, motivoNoDisponible, rutaDeWindows, abrir, abrirComoTexto, abrirEnNavegador, abrirCorreo };
