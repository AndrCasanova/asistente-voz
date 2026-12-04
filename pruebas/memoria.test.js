const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { leerMemoria, agregarRecuerdo, quitarRecuerdos, vaciarMemoria } = require('../src/main/memoria');
const { pareceOrden, leerOrden } = require('../src/main/ordenes');

const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'memoria-')), 'memoria.json');

test('sin archivo no hay recuerdos', () => {
  assert.deepEqual(leerMemoria(archivo), []);
});

test('agrega recuerdos sin repetirlos y solo los puede leer el usuario', () => {
  assert.equal(agregarRecuerdo('  mi color favorito   es el azul ', archivo), true);
  assert.equal(agregarRecuerdo('Mi color favorito es el AZUL.', archivo), false);
  assert.equal(agregarRecuerdo('el parcial de redes es el viernes', archivo), true);
  assert.deepEqual(leerMemoria(archivo), ['mi color favorito es el azul', 'el parcial de redes es el viernes']);
  assert.equal(fs.statSync(archivo).mode & 0o777, 0o600);
});

test('olvida por tema, sin importar tildes ni mayúsculas', () => {
  assert.deepEqual(quitarRecuerdos('Parcial', archivo), ['el parcial de redes es el viernes']);
  assert.deepEqual(quitarRecuerdos('vacaciones', archivo), []);
  assert.deepEqual(leerMemoria(archivo), ['mi color favorito es el azul']);
});

test('la memoria tiene tope de cantidad y de largo', () => {
  for (let i = 0; i < 40; i++) agregarRecuerdo(`dato número ${i} ${'x'.repeat(400)}`, archivo);
  const recuerdos = leerMemoria(archivo);
  assert.equal(recuerdos.length, 30);
  assert.ok(recuerdos.every((recuerdo) => recuerdo.length <= 200));
  vaciarMemoria(archivo);
  assert.deepEqual(leerMemoria(archivo), []);
});

test('recordar y olvidar pasan por el intérprete; preguntar por un recuerdo no es una orden', () => {
  assert.equal(pareceOrden('Recuerda que mi hermana se llama Laura'), true);
  assert.equal(pareceOrden('olvida lo del parcial'), true);
  assert.equal(leerOrden('{"accion":"recordar","texto":"mi hermana se llama Laura","lugar":"escritorio","volumen":"subir"}').accion, 'recordar');
  assert.equal(leerOrden('{"accion":"recordar","texto":"","lugar":"escritorio","volumen":"subir"}'), null);
});

test('la memoria en caché no relee el archivo si no cambió y nota las ediciones externas', () => {
  const propio = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'memoria-cache-')), 'memoria.json');
  agregarRecuerdo('uno', propio);
  const original = fs.readFileSync;
  let lecturas = 0;
  fs.readFileSync = (...args) => {
    lecturas++;
    return original(...args);
  };
  try {
    assert.deepEqual(leerMemoria(propio), ['uno']);
    assert.deepEqual(leerMemoria(propio), ['uno']);
    assert.equal(lecturas, 0);
    const copia = leerMemoria(propio);
    copia.push('intruso');
    assert.deepEqual(leerMemoria(propio), ['uno']);

    fs.writeFileSync(propio, '["editado a mano", "dos"]\n');
    const futuro = new Date(Date.now() + 5000);
    fs.utimesSync(propio, futuro, futuro);
    assert.deepEqual(leerMemoria(propio), ['editado a mano', 'dos']);
    assert.equal(lecturas, 1);
  } finally {
    fs.readFileSync = original;
  }
  fs.rmSync(propio);
  assert.deepEqual(leerMemoria(propio), []);
});
