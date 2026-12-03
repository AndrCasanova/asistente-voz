const os = require('node:os');

// Fabricantes de GPU por su identificador PCI.
const FABRICANTES = { 0x106b: 'Apple', 0x1002: 'AMD', 0x10de: 'NVIDIA', 0x8086: 'Intel' };

// Qué hace correr a los modelos de Ollama en este equipo:
// - 'apple': GPU de Apple Silicon con memoria unificada (Metal).
// - 'nvidia': GPU NVIDIA con CUDA.
// - 'cpu': el procesador. Es el caso de las gráficas AMD e Intel integradas en
//   Windows: Ollama no las usa por defecto y, aunque Vulkan puede activarse a
//   mano, la recomendación se hace pensando en el procesador.
function aceleradorDe(plataforma, arquitectura, fabricante) {
  if (plataforma === 'darwin' && arquitectura === 'arm64') return 'apple';
  if (fabricante === 'NVIDIA') return 'nvidia';
  return 'cpu';
}

// `gpu` es lo que devuelve app.getGPUInfo('basic') de Electron, o nada si no se
// pudo consultar. Los demás parámetros existen para poder describir otro equipo
// en las pruebas.
function describirEquipo({
  plataforma = process.platform,
  arquitectura = process.arch,
  memoria = os.totalmem(),
  procesadores = os.cpus(),
  gpu = null,
} = {}) {
  const dispositivos = gpu?.gpuDevice ?? [];
  const principal = dispositivos.find((d) => d.active) ?? dispositivos[0];
  const fabricante = principal ? (FABRICANTES[principal.vendorId] ?? 'otro') : null;
  return {
    plataforma,
    arquitectura,
    memoriaGB: Math.round((memoria / 1024 ** 3) * 10) / 10,
    procesador: procesadores[0]?.model?.trim() || 'desconocido',
    nucleos: procesadores.length,
    gpu: principal ? { fabricante, nombre: principal.deviceString || principal.driverVendor || '' } : null,
    acelerador: aceleradorDe(plataforma, arquitectura, fabricante),
  };
}

const NOMBRES_DE_SISTEMA = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };

const DESCRIPCION_DEL_ACELERADOR = {
  apple: 'GPU de Apple (memoria compartida con el sistema)',
  nvidia: 'GPU NVIDIA',
  cpu: 'Procesador (la gráfica integrada no se usa por defecto)',
};

// El nombre suele traer ya el fabricante ("AMD Radeon(TM) Graphics").
function nombreDeGrafica({ fabricante, nombre }) {
  if (!nombre) return fabricante;
  return nombre.toLowerCase().startsWith(fabricante.toLowerCase()) ? nombre : `${fabricante} ${nombre}`;
}

function resumenDelEquipo(equipo) {
  return {
    sistema: `${NOMBRES_DE_SISTEMA[equipo.plataforma] ?? equipo.plataforma} (${equipo.arquitectura})`,
    procesador: `${equipo.procesador}, ${equipo.nucleos} hilos`,
    memoria: `${equipo.memoriaGB} GB`,
    grafica: equipo.gpu ? nombreDeGrafica(equipo.gpu) : 'no detectada',
    aceleracion: DESCRIPCION_DEL_ACELERADOR[equipo.acelerador],
  };
}

module.exports = { describirEquipo, resumenDelEquipo };
