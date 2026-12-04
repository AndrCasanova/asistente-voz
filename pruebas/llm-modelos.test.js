const test = require('node:test');
const assert = require('node:assert/strict');

const { modelosInstalados, tieneVision, descargarModelo } = require('../src/main/llm');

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

// Una respuesta en streaming con los fragmentos que se indiquen.
const enFragmentos = (fragmentos, estado = 200) => {
  const codificador = new TextEncoder();
  const cuerpo = new ReadableStream({
    start(controlador) {
      for (const f of fragmentos) controlador.enqueue(codificador.encode(f));
      controlador.close();
    },
  });
  return new Response(cuerpo, { status: estado });
};

test('descargarModelo pide /api/pull con stream y avisa de cada avance', conFetch(
  () => enFragmentos([
    '{"status":"pulling manifest"}\n',
    '{"status":"pulling abc","total":2000,"completed":500}\n{"status":"pulling abc","total":2000,"completed":2000}\n',
    '{"status":"verifying sha256 digest"}\n{"status":"success"}\n',
  ]),
  async (pedidos) => {
    const avances = [];
    await descargarModelo(llm, 'gemma3:4b', (a) => avances.push(a));
    assert.equal(pedidos[0].url, 'http://127.0.0.1:11434/api/pull');
    assert.deepEqual(pedidos[0].cuerpo, { model: 'gemma3:4b', stream: true });
    assert.deepEqual(avances[0], { estado: 'pulling manifest', completado: 0, total: 0 });
    assert.deepEqual(avances[2], { estado: 'pulling abc', completado: 2000, total: 2000 });
    assert.equal(avances.at(-1).estado, 'success');
    assert.equal(avances.length, 5);
  },
));

test('descargarModelo junta las líneas partidas entre fragmentos', conFetch(
  () => enFragmentos(['{"status":"pulling a","tot', 'al":100,"comple', 'ted":40}\n{"stat', 'us":"success"}']),
  async () => {
    const avances = [];
    await descargarModelo(llm, 'llama3.1:8b', (a) => avances.push(a));
    assert.deepEqual(avances, [
      { estado: 'pulling a', completado: 40, total: 100 },
      { estado: 'success', completado: 0, total: 0 },
    ]);
  },
));

test('descargarModelo lanza el error que Ollama escribe en una línea', conFetch(
  () => enFragmentos(['{"status":"pulling manifest"}\n{"error":"pull model manifest: file does not exist"}\n']),
  async () => {
    await assert.rejects(descargarModelo(llm, 'no-existe:1b', () => {}), /file does not exist/);
  },
));

test('descargarModelo lanza con el código si la respuesta no es ok', conFetch(
  () => new Response('', { status: 500 }),
  async () => {
    await assert.rejects(descargarModelo(llm, 'gemma3:4b', () => assert.fail('sin avances')), /500/);
  },
));

test('descargarModelo avisa si el flujo se corta sin success', conFetch(
  () => enFragmentos(['{"status":"pulling a","total":10,"completed":1}\n']),
  async () => {
    await assert.rejects(descargarModelo(llm, 'gemma3:4b', () => {}), /se cortó/);
  },
));

test('descargarModelo respeta la señal de cancelación', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, { signal }) => {
      const cuerpo = new ReadableStream({
        start(controlador) {
          signal.addEventListener('abort', () => controlador.error(signal.reason));
        },
      });
      return new Response(cuerpo);
    };
    const control = new AbortController();
    const promesa = descargarModelo(llm, 'gemma3:4b', () => {}, control.signal);
    control.abort();
    await assert.rejects(promesa, (e) => e.name === 'AbortError');
  } finally {
    globalThis.fetch = original;
  }
});

const { pedirJSON, redactar, conversar } = require('../src/main/llm');

// Un fetch que nunca responde y solo termina cuando se aborta su señal.
function fetchColgado(senales) {
  return (url, opciones = {}) => new Promise((_, rechazar) => {
    senales.push(opciones.signal);
    opciones.signal?.addEventListener('abort', () => rechazar(opciones.signal.reason));
  });
}

test('pedirJSON y redactar dejan de esperar al modelo pasado su límite', async () => {
  const original = globalThis.fetch;
  const senales = [];
  globalThis.fetch = fetchColgado(senales);
  // El temporizador de AbortSignal.timeout no mantiene vivo el proceso.
  const vivo = setInterval(() => {}, 20);
  try {
    await assert.rejects(pedirJSON([], {}, llm, undefined, 60, 50), /El modelo no respondió en \d+ segundos/);
    await assert.rejects(redactar([], llm, undefined, 100, 50), /El modelo no respondió/);
    assert.ok(senales.every(Boolean), 'las dos peticiones llevan señal');

    // Si el usuario cancela antes, sigue siendo una cancelación y no un tiempo vencido.
    const cancelar = new AbortController();
    const pendiente = assert.rejects(pedirJSON([], {}, llm, cancelar.signal, 60, 10_000), (error) => error.name === 'AbortError');
    cancelar.abort();
    await pendiente;
  } finally {
    clearInterval(vivo);
    globalThis.fetch = original;
  }
});

test('el límite por defecto es de 120 segundos y la conversación en streaming no lleva ninguno', () => {
  const fuente = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src', 'main', 'llm.js'), 'utf8');
  assert.match(fuente, /ESPERA_MAXIMA_DE_RESPUESTA = 120_000/);
  const cuerpo = fuente.slice(fuente.indexOf('async function* conversar'), fuente.indexOf('async function* conversar') + 400);
  assert.doesNotMatch(cuerpo, /timeout|TimeoutError/i);
  assert.equal(typeof conversar, 'function');
});
