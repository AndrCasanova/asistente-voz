const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FUENTE = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'entrada-de-voz.js'), 'utf8');

// Carga el script con un micrófono falso y devuelve la entrada y el envío de bloques.
async function crearEntrada() {
  let recibir;
  const nodo = { port: {}, connect() {} };
  const contexto = {
    FRECUENCIA: 0,
    navigator: { mediaDevices: { getUserMedia: async () => ({}) } },
    AudioContext: class {
      audioWorklet = { addModule: async () => {} };
      destination = {};
      createMediaStreamSource() { return { connect() {} }; }
    },
    AudioWorkletNode: class {
      constructor() {
        Object.assign(this, nodo);
        this.port = nodo.port;
        recibir = (datos) => this.port.onmessage({ data: datos });
      }
    },
  };
  vm.createContext(contexto);
  const Clase = vm.runInContext(`${FUENTE}\nEntradaDeVoz`, contexto);
  const entrada = new Clase({ alEmpezar() {}, alTerminar() {} });
  await entrada.abrir();
  return { entrada, enviar: (amplitud) => recibir(new Float32Array(480).fill(amplitud)) };
}

test('la entrada de voz expone el nivel del micrófono entre 0 y 1', async () => {
  const { entrada, enviar } = await crearEntrada();
  assert.equal(entrada.nivel, 0);
  entrada.atenta = true;
  for (let i = 0; i < 3; i++) enviar(0.05);
  const bajo = entrada.nivel;
  assert.ok(bajo > 0 && bajo < 1, `bajo ${bajo}`);
  for (let i = 0; i < 20; i++) enviar(0.5);
  assert.ok(entrada.nivel > bajo && entrada.nivel <= 1, `alto ${entrada.nivel}`);
  entrada.atenta = false;
  assert.equal(entrada.nivel, 0);
  assert.throws(() => { 'use strict'; entrada.nivel = 1; }, TypeError);
});

test('el worklet entrega tramos de exactamente 480 muestras con el mismo contenido que recibió', () => {
  const fuente = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'grabador-worklet.js'), 'utf8');
  let Clase;
  const contexto = {
    AudioWorkletProcessor: class {},
    registerProcessor: (_, clase) => { Clase = clase; },
  };
  vm.createContext(contexto);
  vm.runInContext(fuente, contexto);
  const grabador = new Clase();
  const enviados = [];
  grabador.port = { postMessage: (datos) => enviados.push(datos) };

  let contador = 0;
  const entrada = [];
  for (let b = 0; b < 15; b++) {
    const bloque = new Float32Array(128).map(() => contador++);
    entrada.push(...bloque);
    assert.equal(grabador.process([[bloque]]), true);
  }
  assert.equal(grabador.process([[]]), true);
  assert.equal(enviados.length, 4); // 1920 muestras = 4 tramos
  assert.ok(enviados.every((tramo) => tramo.length === 480));
  assert.deepEqual(enviados.flatMap((tramo) => [...tramo]), entrada.slice(0, 1920));
});
