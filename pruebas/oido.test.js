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
