const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Las grabaciones pasan por disco un instante para dárselas a whisper y a
// `say`. Van en una carpeta propia que solo puede leer este usuario, con un
// nombre que no se puede adivinar de antemano.
let carpeta;

function rutaTemporal(nombre) {
  carpeta ??= fs.mkdtempSync(path.join(os.tmpdir(), 'asistente-'));
  return path.join(carpeta, nombre);
}

function borrarTemporales() {
  if (carpeta) fs.rmSync(carpeta, { recursive: true, force: true });
  carpeta = undefined;
}

module.exports = { rutaTemporal, borrarTemporales };
