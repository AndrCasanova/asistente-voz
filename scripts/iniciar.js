// Abre Nube con Electron en cualquier sistema. Hace lo que antes hacía el
// script de npm en una sola línea de bash: en macOS, las bibliotecas nativas de
// sherpa-onnx se buscan con DYLD_LIBRARY_PATH.
const { spawn } = require('node:child_process');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');

function entornoDeArranque(plataforma = process.platform, entorno = process.env) {
  if (plataforma !== 'darwin') return { ...entorno };
  return { ...entorno, DYLD_LIBRARY_PATH: path.join(RAIZ, 'node_modules', 'sherpa-onnx-darwin-arm64') };
}

function iniciar() {
  // Fuera de Electron, require('electron') devuelve la ruta del ejecutable.
  const ejecutable = require('electron');
  const proceso = spawn(ejecutable, [RAIZ, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: entornoDeArranque(),
  });
  proceso.on('error', (error) => {
    console.error(`No pude abrir Electron: ${error.message}`);
    process.exit(1);
  });
  proceso.on('exit', (codigo, senal) => {
    if (senal) process.kill(process.pid, senal);
    else process.exit(codigo ?? 0);
  });
  for (const senal of ['SIGINT', 'SIGTERM']) process.on(senal, () => proceso.kill(senal));
}

if (require.main === module) iniciar();

module.exports = { entornoDeArranque };
