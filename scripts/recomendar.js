// Imprime, una línea por tarea, el modelo que Nube elegiría solo en este equipo
// ("conversacion llama3.2:3b"). Lo usan instalar.sh e instalar.ps1 para bajar
// lo justo. Funciona sin Electron, así que no puede consultar la gráfica:
// --nvidia le dice que hay una NVIDIA con CUDA.
const { describirEquipo } = require('../src/main/equipo');
const { NOMBRES_DE_TAREAS, recomendado } = require('../src/main/catalogo');

const NVIDIA = { gpuDevice: [{ vendorId: 0x10de, deviceString: 'NVIDIA', active: true }] };

function recomendaciones(argumentos = process.argv.slice(2), equipoBase = {}) {
  const equipo = describirEquipo({ ...equipoBase, gpu: argumentos.includes('--nvidia') ? NVIDIA : null });
  return NOMBRES_DE_TAREAS.map((tarea) => `${tarea} ${recomendado(tarea, equipo)}`);
}

if (require.main === module) console.log(recomendaciones().join('\n'));

module.exports = { recomendaciones };
