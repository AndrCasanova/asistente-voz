const test = require('node:test');
const assert = require('node:assert/strict');

const { pedirMaqueta, liberarOtrosModelos } = require('../src/main/llm');

const MODELO = 'qwen3-vl:4b-instruct';
const config = { llm: { baseUrl: 'http://127.0.0.1:11434/v1', modelo: 'llama3.2:3b' }, maqueta: { modelo: MODELO, tokens: 3000 } };

// Ollama falso: responde lo justo para /api/show, /api/ps, /api/chat y /api/generate.
function ollamaFalso({ cargados = [{ name: MODELO, size: 4_000, size_vram: 4_000 }], lineas }) {
  const pedidos = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, opciones = {}) => {
    const ruta = new URL(url).pathname;
    const cuerpo = opciones.body ? JSON.parse(opciones.body) : null;
    pedidos.push({ ruta, cuerpo });
    if (ruta === '/api/show') return Response.json({ capabilities: ['completion', 'vision'] });
    if (ruta === '/api/ps') return Response.json({ models: cargados });
    if (ruta === '/api/generate') return Response.json({});
    if (ruta === '/api/chat') return new Response(lineas.map((l) => JSON.stringify(l)).join('\n'));
    throw new Error(`ruta inesperada ${ruta}`);
  };
  return { pedidos, restaurar: () => { globalThis.fetch = original; } };
}

const FIN = {
  done: true,
  done_reason: 'stop',
  load_duration: 6e9,
  prompt_eval_count: 900,
  prompt_eval_duration: 9e9,
  eval_count: 1200,
  eval_duration: 60e9,
  total_duration: 75e9,
};

test('pide el contexto calculado, junta el texto y reporta el rendimiento', async () => {
  const falso = ollamaFalso({ lineas: [{ message: { content: '{"name":' } }, { message: { content: '"x"}' } }, FIN] });
  let rendimiento;
  try {
    const texto = await pedirMaqueta([{ role: 'user', content: 'hola' }], config, 0, undefined, () => {}, {
      contexto: 4608,
      alTerminar: (r) => { rendimiento = r; },
    });
    assert.equal(texto, '{"name":"x"}');
  } finally {
    falso.restaurar();
  }
  const chat = falso.pedidos.find((p) => p.ruta === '/api/chat').cuerpo;
  assert.equal(chat.options.num_ctx, 4608);
  assert.equal(chat.options.num_predict, 3000);
  assert.equal(chat.keep_alive, 0);
  assert.equal(chat.think, undefined);
  assert.deepEqual(rendimiento, {
    cargaS: 6,
    tokensEntrada: 900,
    lecturaTps: 100,
    tokensSalida: 1200,
    escrituraTps: 20,
    totalS: 75,
    gpu: 1,
    contexto: 4608,
  });
});

test('una respuesta cortada por largo cuenta como rechazo y trae lo escrito', async () => {
  const falso = ollamaFalso({ lineas: [{ message: { content: '{"parts":[' } }, { ...FIN, done_reason: 'length' }] });
  try {
    await assert.rejects(pedirMaqueta([{ role: 'user', content: 'hola' }], config, 0), { code: 'MAQUETA_TRUNCADA', salida: '{"parts":[' });
  } finally {
    falso.restaurar();
  }
});

test('antes de una maqueta saca de la memoria todos los modelos menos el de visión', async () => {
  const falso = ollamaFalso({
    cargados: [{ name: 'llama3.2:3b' }, { name: 'qwen2.5-coder:3b' }, { name: MODELO }],
    lineas: [],
  });
  try {
    await liberarOtrosModelos(config.llm, MODELO);
  } finally {
    falso.restaurar();
  }
  const descargados = falso.pedidos.filter((p) => p.ruta === '/api/generate').map((p) => p.cuerpo);
  assert.deepEqual(descargados, [
    { model: 'llama3.2:3b', keep_alive: 0 },
    { model: 'qwen2.5-coder:3b', keep_alive: 0 },
  ]);
});

test('si un modelo no se deja descargar, los demás igual se descargan', async () => {
  const falso = ollamaFalso({ cargados: [{ name: 'llama3.2:3b' }, { name: 'qwen2.5-coder:3b' }], lineas: [] });
  const sinFalla = globalThis.fetch;
  let generados = 0;
  globalThis.fetch = async (url, opciones) => {
    if (new URL(url).pathname === '/api/generate' && generados++ === 0) throw new Error('no responde');
    return sinFalla(url, opciones);
  };
  try {
    await liberarOtrosModelos(config.llm, MODELO);
  } finally {
    globalThis.fetch = sinFalla;
    falso.restaurar();
  }
  const intentados = falso.pedidos.filter((p) => p.ruta === '/api/generate').map((p) => p.cuerpo.model);
  assert.deepEqual(intentados, ['qwen2.5-coder:3b']);
  assert.equal(generados, 2);
});

test('habla con Ollama en 127.0.0.1 aunque la configuración diga localhost', async () => {
  const falso = ollamaFalso({ cargados: [{ name: 'llama3.2:3b' }], lineas: [] });
  const urls = [];
  const conRegistro = globalThis.fetch;
  globalThis.fetch = (url, opciones) => { urls.push(String(url)); return conRegistro(url, opciones); };
  try {
    await liberarOtrosModelos({ baseUrl: 'http://localhost:11434/v1' }, MODELO);
  } finally {
    globalThis.fetch = conRegistro;
    falso.restaurar();
  }
  assert.ok(urls.length > 0);
  assert.ok(urls.every((url) => url.startsWith('http://127.0.0.1:11434/')), urls.join(', '));
});

test('si Ollama no responde, el error dice la causa y cómo revisarlo', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' }) });
  };
  try {
    await assert.rejects(pedirMaqueta([{ role: 'user', content: 'hola' }], config, 0), {
      code: 'SIN_MODELO',
      message: /127\.0\.0\.1:11434 \(ECONNREFUSED\).*Ollama is running/,
    });
  } finally {
    globalThis.fetch = original;
  }
});

