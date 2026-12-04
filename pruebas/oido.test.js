const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { transcribir, arrancarServidor, detenerServidor } = require('../src/main/stt');

// Un whisper-server de mentira: un guion ejecutable que levanta el mismo
// servicio HTTP, para probar el arranque y la petición sin el programa real.
function servidorDeMentira(respuesta) {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'whisper-'));
  const guion = path.join(carpeta, 'whisper-server');
  fs.writeFileSync(guion, `#!/usr/bin/env node
const http = require('node:http');
const puerto = process.argv[process.argv.indexOf('--port') + 1];
http.createServer((req, res) => {
  if (req.method !== 'POST') return res.end('listo');
  let bytes = 0;
  req.on('data', (d) => { bytes += d.length; });
  req.on('end', () => {
    if (${respuesta.estado} === 0) return;
    res.writeHead(${respuesta.estado}, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ text: ${JSON.stringify(respuesta.texto)} + (bytes > 3000 ? ' Audio recibido.' : '') }));
  });
}).listen(puerto, '127.0.0.1');
`, { mode: 0o755 });
  return guion;
}

const pcm = Buffer.alloc(3200);

test.afterEach(detenerServidor);

test('con whisper-server, la frase se transcribe por HTTP y sin tocar el disco', async () => {
  const stt = { servidor: servidorDeMentira({ estado: 200, texto: ' Abre Safari.' }), puerto: 18178, modelo: 'm.bin', idioma: 'es', binario: 'no-existe' };
  assert.equal(await arrancarServidor(stt, os.tmpdir()), true);
  assert.equal(await transcribir(pcm, stt, os.tmpdir()), 'Abre Safari. Audio recibido.');
});

test('sin whisper-server instalado, se queda con whisper-cli', async () => {
  const stt = { servidor: 'whisper-server-que-no-existe', puerto: 18179, modelo: 'm.bin', idioma: 'es', binario: 'whisper-cli-que-no-existe' };
  assert.equal(await arrancarServidor(stt, os.tmpdir()), false);
  await assert.rejects(transcribir(pcm, stt, os.tmpdir()), /No encuentro "whisper-cli-que-no-existe"/);
});

test('si el servidor falla a mitad, la frase pasa a whisper-cli', async () => {
  const stt = { servidor: servidorDeMentira({ estado: 500, texto: '' }), puerto: 18180, modelo: 'm.bin', idioma: 'es', binario: 'whisper-cli-que-no-existe' };
  assert.equal(await arrancarServidor(stt, os.tmpdir()), true);
  await assert.rejects(transcribir(pcm, stt, os.tmpdir()), /No encuentro "whisper-cli-que-no-existe"/);
});

test('se puede apagar con servidor vacío en la configuración', async () => {
  assert.equal(await arrancarServidor({ servidor: '', modelo: 'm.bin', idioma: 'es' }, os.tmpdir()), false);
});

test('si el servidor murió, se reintenta a lo sumo una vez por minuto antes de caer a whisper-cli', async () => {
  const stt = { servidor: servidorDeMentira({ estado: 500, texto: '' }), puerto: 18181, modelo: 'm.bin', idioma: 'es', binario: 'whisper-cli-que-no-existe' };
  assert.equal(await arrancarServidor(stt, os.tmpdir()), true);
  await assert.rejects(transcribir(pcm, stt, os.tmpdir()), /No encuentro/); // el 500 lo deja sin servidor

  let intentos = 0;
  const arrancar = async () => { intentos++; return false; };
  const base = Date.now();
  await assert.rejects(transcribir(pcm, stt, os.tmpdir(), { ahora: () => base + 10_000, arrancar }), /No encuentro/);
  assert.equal(intentos, 0);
  await assert.rejects(transcribir(pcm, stt, os.tmpdir(), { ahora: () => base + 61_000, arrancar }), /No encuentro/);
  assert.equal(intentos, 1);
  await assert.rejects(transcribir(pcm, stt, os.tmpdir(), { ahora: () => base + 100_000, arrancar }), /No encuentro/);
  assert.equal(intentos, 1);
  await assert.rejects(transcribir(pcm, stt, os.tmpdir(), { ahora: () => base + 122_000, arrancar }), /No encuentro/);
  assert.equal(intentos, 2);
});

test('con el servidor desactivado nunca se reintenta', async () => {
  await arrancarServidor({ servidor: '', modelo: 'm.bin', idioma: 'es' }, os.tmpdir());
  let intentos = 0;
  const stt = { servidor: '', modelo: 'm.bin', idioma: 'es', binario: 'whisper-cli-que-no-existe' };
  await assert.rejects(transcribir(pcm, stt, os.tmpdir(), { ahora: () => Date.now() + 1e9, arrancar: async () => { intentos++; return false; } }), /No encuentro/);
  assert.equal(intentos, 0);
});

test('si el servidor no responde a tiempo, la frase pasa a whisper-cli', async () => {
  const stt = { servidor: servidorDeMentira({ estado: 0, texto: '' }), puerto: 18181, modelo: 'm.bin', idioma: 'es', binario: 'whisper-cli-que-no-existe' };
  assert.equal(await arrancarServidor(stt, os.tmpdir()), true);
  const inicio = Date.now();
  await assert.rejects(transcribir(pcm, stt, os.tmpdir(), { esperaDelServidor: 300 }), /No encuentro "whisper-cli-que-no-existe"/);
  assert.ok(Date.now() - inicio < 5000, 'no se queda esperando al servidor');
});

test('la petición al servidor lleva un límite de 60 segundos', () => {
  const fuente = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'stt.js'), 'utf8');
  assert.match(fuente, /ESPERA_DEL_SERVIDOR = 60_000/);
  assert.match(fuente, /signal: AbortSignal\.timeout\(espera\)/);
});
