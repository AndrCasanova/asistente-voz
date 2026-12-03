const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { recomendado, elegirAutomatico, archivoDeOido } = require('../src/main/catalogo');
const { validarPreferencias, leerPreferencias, guardarPreferencias, resolverModelos } = require('../src/main/modelos');

const MAC = { memoriaGB: 8, acelerador: 'apple' };
const WINDOWS = { memoriaGB: 16, acelerador: 'cpu' };
const NVIDIA = { memoriaGB: 16, acelerador: 'nvidia' };
const PEQUENO = { memoriaGB: 4, acelerador: 'cpu' };
const TAREAS = ['conversacion', 'programacion', 'vision', 'oido'];
const elegidos = (equipo) => TAREAS.map((tarea) => recomendado(tarea, equipo));

test('recomendaciones según el equipo', () => {
  assert.deepEqual(elegidos(MAC), ['llama3.2:3b', 'qwen2.5-coder:3b', 'qwen3-vl:4b-instruct', 'small']);
  assert.deepEqual(elegidos(WINDOWS), ['llama3.2:3b', 'qwen2.5-coder:7b', 'qwen3-vl:4b-instruct', 'small']);
  assert.deepEqual(elegidos(NVIDIA), ['llama3.2:3b', 'qwen2.5-coder:7b', 'qwen3-vl:8b-instruct', 'medium']);
  assert.deepEqual(elegidos(PEQUENO), ['llama3.2:1b', 'qwen2.5-coder:1.5b', 'qwen3-vl:2b-instruct', 'base']);
});

test('16 GB que el sistema reporta algo por debajo siguen contando como 16', () => {
  assert.equal(recomendado('programacion', { memoriaGB: 15.4, acelerador: 'cpu' }), 'qwen2.5-coder:7b');
  assert.equal(recomendado('programacion', { memoriaGB: 7.4, acelerador: 'cpu' }), 'qwen2.5-coder:3b');
  assert.equal(recomendado('programacion', { memoriaGB: 12, acelerador: 'cpu' }), 'qwen2.5-coder:3b');
});

test('con menos de 4 GB se recomienda lo más liviano', () => {
  assert.equal(recomendado('vision', { memoriaGB: 2, acelerador: 'cpu' }), 'qwen3-vl:2b-instruct');
});

test('automático: el recomendado si está instalado', () => {
  assert.deepEqual(elegirAutomatico('programacion', WINDOWS, ['qwen2.5-coder:7b', 'qwen2.5-coder:3b']), {
    nombre: 'qwen2.5-coder:7b',
    instalado: true,
    recomendado: 'qwen2.5-coder:7b',
  });
});

test('automático: si falta el recomendado, el mejor instalado que quepa', () => {
  const eleccion = elegirAutomatico('programacion', WINDOWS, ['qwen2.5-coder:3b', 'qwen2.5-coder:1.5b']);
  assert.deepEqual(eleccion, { nombre: 'qwen2.5-coder:3b', instalado: true, recomendado: 'qwen2.5-coder:7b' });
  // Uno instalado que no cabe en este equipo no se elige.
  assert.equal(elegirAutomatico('vision', MAC, ['qwen3-vl:8b-instruct', 'qwen3-vl:2b-instruct']).nombre, 'qwen3-vl:2b-instruct');
});

test('automático: sin nada instalado, el recomendado marcado como faltante', () => {
  assert.deepEqual(elegirAutomatico('conversacion', MAC, []), { nombre: 'llama3.2:3b', instalado: false, recomendado: 'llama3.2:3b' });
  assert.deepEqual(elegirAutomatico('oido', MAC, []), { nombre: 'small', instalado: false, recomendado: 'small' });
});

test('Ollama: "x" es lo mismo que "x:latest", pero otra etiqueta no cuenta', () => {
  assert.equal(elegirAutomatico('conversacion', MAC, ['llama3.2:3b']).instalado, true);
  assert.equal(elegirAutomatico('conversacion', MAC, ['llama3.2:latest']).instalado, false);
  assert.equal(elegirAutomatico('conversacion', MAC, ['llama3.2:1b']).nombre, 'llama3.2:1b');
  assert.equal(resolverModelos({ equipo: MAC, instalados: { ollama: ['mistral'], oido: [] }, preferencias: { conversacion: 'mistral:latest' } }).conversacion.instalado, true);
  assert.equal(resolverModelos({ equipo: MAC, instalados: { ollama: ['mistral:latest'], oido: [] }, preferencias: { conversacion: 'mistral' } }).conversacion.instalado, true);
});

test('el archivo de cada oído está en modelos/', () => {
  assert.equal(archivoDeOido('small'), 'modelos/ggml-small.bin');
});

const INSTALADOS = { ollama: ['llama3.2:3b', 'qwen2.5-coder:3b', 'qwen3-vl:4b-instruct', 'phi3:mini'], oido: ['small'] };

test('sin preferencias ni config, todo es automático', () => {
  const resultado = resolverModelos({ equipo: MAC, instalados: INSTALADOS });
  assert.deepEqual(resultado.conversacion, { nombre: 'llama3.2:3b', origen: 'automatico', instalado: true, recomendado: 'llama3.2:3b' });
  assert.equal(resultado.oido.nombre, 'small');
});

test('precedencia: modelos.json gana a config.json, y config.json al automático', () => {
  const config = { conversacion: 'phi3:mini', programacion: 'qwen2.5-coder:3b', vision: 'qwen3-vl:4b-instruct', oido: 'small' };
  const sinAjustes = resolverModelos({ equipo: WINDOWS, instalados: INSTALADOS, config });
  assert.deepEqual(sinAjustes.conversacion, { nombre: 'phi3:mini', origen: 'config', instalado: true, recomendado: 'llama3.2:3b' });
  assert.equal(sinAjustes.programacion.origen, 'config');

  const conAjustes = resolverModelos({ equipo: WINDOWS, instalados: INSTALADOS, config, preferencias: { conversacion: 'llama3.2:3b', oido: 'base' } });
  assert.deepEqual(conAjustes.conversacion, { nombre: 'llama3.2:3b', origen: 'ajustes', instalado: true, recomendado: 'llama3.2:3b' });
  assert.deepEqual(conAjustes.oido, { nombre: 'base', origen: 'ajustes', instalado: false, recomendado: 'small' });
  assert.equal(conAjustes.vision.origen, 'config');
});

test('"auto" en modelos.json gana a lo que traiga config.json', () => {
  const resultado = resolverModelos({
    equipo: WINDOWS,
    instalados: { ollama: ['qwen2.5-coder:7b', 'qwen2.5-coder:3b'], oido: [] },
    preferencias: { programacion: 'auto' },
    config: { programacion: 'qwen2.5-coder:3b' },
  });
  assert.deepEqual(resultado.programacion, { nombre: 'qwen2.5-coder:7b', origen: 'automatico', instalado: true, recomendado: 'qwen2.5-coder:7b' });
});

test('un modelo elegido que no está instalado se marca como faltante', () => {
  const resultado = resolverModelos({ equipo: MAC, instalados: INSTALADOS, preferencias: { vision: 'qwen3-vl:8b-instruct' } });
  assert.equal(resultado.vision.instalado, false);
  assert.equal(resultado.vision.origen, 'ajustes');
});

test('la validación acepta lo bueno y avisa de lo malo', () => {
  const { preferencias, avisos } = validarPreferencias({
    conversacion: 'auto',
    programacion: 'qwen2.5-coder:7b',
    vision: 'hf.co/usuario/modelo:Q4_K_M',
    oido: 'enorme',
    cerebro: 'llama3.2:3b',
  });
  assert.deepEqual(preferencias, { conversacion: 'auto', programacion: 'qwen2.5-coder:7b', vision: 'hf.co/usuario/modelo:Q4_K_M' });
  assert.equal(avisos.length, 2);
  assert.match(avisos.join(' '), /oido/);
  assert.match(avisos.join(' '), /cerebro/);

  for (const malo of ['../x', '-x', 'a b', 'a;b', '', 'x'.repeat(101), 5, null, ['a']]) {
    assert.equal('conversacion' in validarPreferencias({ conversacion: malo }).preferencias, false, String(malo));
  }
  for (const bueno of ['base', 'small', 'medium', 'auto']) assert.equal(validarPreferencias({ oido: bueno }).avisos.length, 0, bueno);
  assert.equal(validarPreferencias([]).avisos.length, 1);
  assert.equal(validarPreferencias(null).avisos.length, 1);
});

function carpeta() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'nube-modelos-'));
}

test('modelos.json: sin archivo no hay preferencias; con basura se ignora con aviso', () => {
  const raiz = carpeta();
  assert.deepEqual(leerPreferencias(raiz), { preferencias: {}, avisos: [] });
  fs.writeFileSync(path.join(raiz, 'modelos.json'), '{no es json');
  const roto = leerPreferencias(raiz);
  assert.deepEqual(roto.preferencias, {});
  assert.match(roto.avisos[0], /no es un JSON válido/);
  fs.writeFileSync(path.join(raiz, 'modelos.json'), JSON.stringify({ oido: 'enorme', vision: 'auto' }));
  const parcial = leerPreferencias(raiz);
  assert.deepEqual(parcial.preferencias, { vision: 'auto' });
  assert.equal(parcial.avisos.length, 1);
});

test('guardar escribe con archivo temporal y rename, sin dejar sobras', () => {
  const raiz = carpeta();
  const guardado = guardarPreferencias(raiz, { conversacion: 'auto', oido: 'base' });
  assert.deepEqual(guardado, { conversacion: 'auto', oido: 'base' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(raiz, 'modelos.json'), 'utf8')), guardado);
  assert.deepEqual(fs.readdirSync(raiz), ['modelos.json']);

  assert.throws(() => guardarPreferencias(raiz, { oido: 'enorme' }), /oido/);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(raiz, 'modelos.json'), 'utf8')), guardado, 'lo inválido no toca el archivo');
  assert.deepEqual(fs.readdirSync(raiz), ['modelos.json']);
});
