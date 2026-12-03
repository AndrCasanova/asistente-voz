const test = require('node:test');
const assert = require('node:assert/strict');
const { crearTareaPesada } = require('../src/main/tareas');

function montar({ liberar, arrancar } = {}) {
  const llamadas = [];
  const tarea = crearTareaPesada({
    pausarDibujo: () => llamadas.push('pausar'),
    reanudarDibujo: () => llamadas.push('reanudar'),
    detenerOido: () => llamadas.push('detener oído'),
    arrancarOido: arrancar ?? (async () => { llamadas.push('arrancar oído'); }),
    liberarModelos: liberar ?? (async (conservar) => { llamadas.push(`liberar ${conservar}`); }),
  });
  return { llamadas, tarea };
}

test('ejecuta los pasos en orden y devuelve el resultado de la tarea', async () => {
  const { llamadas, tarea } = montar();
  const resultado = await tarea(async () => { llamadas.push('tarea'); return 42; }, { conservar: 'visión' });
  assert.equal(resultado, 42);
  assert.deepEqual(llamadas, ['pausar', 'detener oído', 'liberar visión', 'tarea', 'reanudar', 'arrancar oído']);
});

test('pausa el dibujo antes de cualquier espera', () => {
  const { llamadas, tarea } = montar();
  const promesa = tarea(async () => { llamadas.push('tarea'); });
  assert.equal(llamadas[0], 'pausar');
  assert.ok(!llamadas.includes('tarea') && !llamadas.includes('reanudar'));
  return promesa;
});

test('si la tarea falla, igual reanuda y el error se propaga', async () => {
  const { llamadas, tarea } = montar();
  await assert.rejects(tarea(async () => { throw new Error('se cayó'); }), /se cayó/);
  assert.deepEqual(llamadas.slice(-2), ['reanudar', 'arrancar oído']);
});

test('un fallo al liberar modelos no detiene la tarea', async () => {
  const { llamadas, tarea } = montar({ liberar: async () => { throw new Error('Ollama no responde'); } });
  assert.equal(await tarea(async () => 'hecha'), 'hecha');
  assert.ok(llamadas.includes('reanudar'));
});

test('sin conservar, liberarModelos recibe undefined', async () => {
  let recibido = 'nada';
  const { tarea } = montar({ liberar: async (conservar) => { recibido = conservar; } });
  await tarea(async () => 1);
  assert.equal(recibido, undefined);
});

test('si reabrir el oído falla, no tapa el resultado', async () => {
  const { tarea } = montar({ arrancar: async () => { throw new Error('sin whisper'); } });
  assert.equal(await tarea(async () => 'ok'), 'ok');
  const otra = montar({ arrancar: () => { throw new Error('sync'); } });
  assert.equal(await otra.tarea(async () => 'ok'), 'ok');
});
