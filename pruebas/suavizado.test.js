const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const cargar = () => import(path.join(__dirname, '..', 'src', 'renderer', 'suavizado.js'));

test('acercar da el mismo resultado a 60 y a 12 cuadros por segundo', async () => {
  const { acercar } = await cargar();
  for (const tau of [0.065, 0.205, 0.316]) {
    let a = 0;
    for (let i = 0; i < 60; i++) a = acercar(a, 1, 1 / 60, tau);
    let b = 0;
    for (let i = 0; i < 12; i++) b = acercar(b, 1, 1 / 12, tau);
    assert.ok(Math.abs(a - b) < 1e-9, `tau ${tau}: ${a} contra ${b}`);
  }
});

test('acercar avanza lo que dice tau y no pasa del objetivo', async () => {
  const { acercar } = await cargar();
  assert.ok(Math.abs(acercar(0, 1, 0.2, 0.2) - (1 - Math.exp(-1))) < 1e-12);
  assert.equal(acercar(5, 5, 0.1, 0.3), 5);
  assert.ok(acercar(0, 1, 100, 0.1) <= 1);
  assert.equal(acercar(0, 1, 0, 0.1), 0);
});

test('las curvas arrancan y terminan donde deben', async () => {
  const { salidaCubica, pasoSuave, elastica, rebote } = await cargar();
  assert.equal(salidaCubica(0), 0);
  assert.equal(salidaCubica(1), 1);
  assert.equal(pasoSuave(-1), 0);
  assert.equal(pasoSuave(2), 1);
  assert.equal(pasoSuave(0.5), 0.5);
  assert.equal(elastica(0), 0);
  assert.equal(elastica(1), 1);
  assert.ok(Math.max(...Array.from({ length: 100 }, (_, i) => elastica(i / 100))) > 1, 'se pasa un poco');
  assert.equal(rebote(0), 0);
  assert.equal(rebote(1), 0);
  assert.equal(rebote(2), 0);
  assert.ok(rebote(0.17) > 0.3);
});
