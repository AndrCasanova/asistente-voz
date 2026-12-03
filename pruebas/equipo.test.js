const test = require('node:test');
const assert = require('node:assert/strict');

const { describirEquipo, resumenDelEquipo } = require('../src/main/equipo');

const GB = 1024 ** 3;
const nucleos = (modelo, cantidad) => Array.from({ length: cantidad }, () => ({ model: modelo }));
const gpu = (vendorId, deviceString) => ({ gpuDevice: [{ vendorId, deviceString, active: true }] });

test('un Mac con Apple Silicon usa la GPU de Apple', () => {
  const equipo = describirEquipo({
    plataforma: 'darwin',
    arquitectura: 'arm64',
    memoria: 8 * GB,
    procesadores: nucleos('Apple M1', 8),
    gpu: gpu(0x106b, 'Apple M1'),
  });
  assert.equal(equipo.acelerador, 'apple');
  assert.equal(equipo.memoriaGB, 8);
  assert.equal(equipo.nucleos, 8);
  assert.deepEqual(equipo.gpu, { fabricante: 'Apple', nombre: 'Apple M1' });
});

test('una Radeon integrada en Windows se trata como procesador', () => {
  const equipo = describirEquipo({
    plataforma: 'win32',
    arquitectura: 'x64',
    memoria: 15.4 * GB,
    procesadores: nucleos('AMD Ryzen 5 7535HS with Radeon Graphics', 12),
    gpu: gpu(0x1002, 'AMD Radeon(TM) Graphics'),
  });
  assert.equal(equipo.acelerador, 'cpu');
  assert.equal(equipo.gpu.fabricante, 'AMD');
  assert.equal(equipo.memoriaGB, 15.4);
});

test('una GPU NVIDIA acelera', () => {
  const equipo = describirEquipo({ plataforma: 'win32', arquitectura: 'x64', memoria: 16 * GB, procesadores: nucleos('Intel', 8), gpu: gpu(0x10de, 'RTX 4060') });
  assert.equal(equipo.acelerador, 'nvidia');
});

test('sin datos de la gráfica se cae al procesador', () => {
  const equipo = describirEquipo({ plataforma: 'linux', arquitectura: 'x64', memoria: 4 * GB, procesadores: [], gpu: null });
  assert.equal(equipo.acelerador, 'cpu');
  assert.equal(equipo.gpu, null);
  assert.equal(equipo.procesador, 'desconocido');
  assert.equal(resumenDelEquipo(equipo).grafica, 'no detectada');
});

test('el resumen está en español y trae lo que muestra Ajustes', () => {
  const resumen = resumenDelEquipo(describirEquipo({ plataforma: 'darwin', arquitectura: 'arm64', memoria: 8 * GB, procesadores: nucleos('Apple M1', 8), gpu: gpu(0x106b, 'Apple M1') }));
  assert.deepEqual(Object.keys(resumen), ['sistema', 'procesador', 'memoria', 'grafica', 'aceleracion']);
  assert.equal(resumen.sistema, 'macOS (arm64)');
  assert.equal(resumen.memoria, '8 GB');
});

test('el nombre de la gráfica no repite el fabricante', () => {
  const amd = describirEquipo({ plataforma: 'win32', arquitectura: 'x64', memoria: 16 * 1024 ** 3, procesadores: [{ model: 'AMD Ryzen 5 7535HS' }], gpu: { gpuDevice: [{ active: true, vendorId: 0x1002, deviceString: 'AMD Radeon(TM) Graphics' }] } });
  assert.equal(resumenDelEquipo(amd).grafica, 'AMD Radeon(TM) Graphics');
  const sinNombre = describirEquipo({ plataforma: 'win32', arquitectura: 'x64', memoria: 16 * 1024 ** 3, procesadores: [], gpu: { gpuDevice: [{ active: true, vendorId: 0x10de }] } });
  assert.equal(resumenDelEquipo(sinNombre).grafica, 'NVIDIA');
});

