const test = require('node:test');
const assert = require('node:assert/strict');

const { modelosInstalados, tieneVision } = require('../src/main/llm');

const llm = { baseUrl: 'http://localhost:11434/v1' };

function conFetch(manejador, prueba) {
  return async () => {
    const original = globalThis.fetch;
    const pedidos = [];
    globalThis.fetch = async (url, opciones = {}) => {
      pedidos.push({ url: String(url), cuerpo: opciones.body ? JSON.parse(opciones.body) : null });
      return manejador(new URL(url).pathname);
    };
    try {
      await prueba(pedidos);
    } finally {
      globalThis.fetch = original;
    }
  };
}

test('modelosInstalados lee /api/tags en 127.0.0.1', conFetch(
  () => Response.json({ models: [{ name: 'llama3.2:3b' }, { name: 'qwen3-vl:4b-instruct' }, {}] }),
  async (pedidos) => {
    assert.deepEqual(await modelosInstalados(llm), ['llama3.2:3b', 'qwen3-vl:4b-instruct']);
    assert.equal(pedidos[0].url, 'http://127.0.0.1:11434/api/tags');
  },
));

test('modelosInstalados devuelve [] si Ollama no responde bien', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    assert.deepEqual(await modelosInstalados(llm), []);
    globalThis.fetch = async () => new Response('', { status: 500 });
    assert.deepEqual(await modelosInstalados(llm), []);
    globalThis.fetch = async () => Response.json({ otra: 'cosa' });
    assert.deepEqual(await modelosInstalados(llm), []);
  } finally {
    globalThis.fetch = original;
  }
});

test('tieneVision lee las capacidades de /api/show y las recuerda', conFetch(
  () => Response.json({ capabilities: ['completion', 'vision'] }),
  async (pedidos) => {
    assert.equal(await tieneVision(llm, 'vl-de-prueba:1b'), true);
    assert.equal(await tieneVision(llm, 'vl-de-prueba:1b'), true);
    assert.equal(pedidos.length, 1);
    assert.deepEqual(pedidos[0].cuerpo, { model: 'vl-de-prueba:1b' });
    assert.equal(pedidos[0].url, 'http://127.0.0.1:11434/api/show');
  },
));

test('tieneVision es falso para un modelo de solo texto o si falla', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ capabilities: ['completion'] });
    assert.equal(await tieneVision(llm, 'texto-de-prueba:1b'), false);
    globalThis.fetch = async () => { throw new TypeError('fetch failed'); };
    assert.equal(await tieneVision(llm, 'caido-de-prueba:1b'), false);
    globalThis.fetch = async () => new Response('', { status: 404 });
    assert.equal(await tieneVision(llm, 'no-existe-de-prueba:1b'), false);
  } finally {
    globalThis.fetch = original;
  }
});
