const fs = require('node:fs');
const path = require('node:path');

// config.json es de cada persona (su nombre, sus carpetas) y no se sube al
// repositorio. Sin él, Nube arranca con config.ejemplo.json.
function rutaDeConfiguracion(raiz) {
  const propia = path.join(raiz, 'config.json');
  return fs.existsSync(propia) ? propia : path.join(raiz, 'config.ejemplo.json');
}

function leerConfiguracion(raiz) {
  return JSON.parse(fs.readFileSync(rutaDeConfiguracion(raiz), 'utf8'));
}

module.exports = { leerConfiguracion, rutaDeConfiguracion };
