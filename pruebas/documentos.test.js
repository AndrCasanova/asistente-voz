const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { documentoWord, leerBloques } = require('../src/main/docx');
const { generarImagen, dibujanteDisponible } = require('../src/main/imagen');
const { leerZip } = require('./apoyo');

test('el markdown del modelo se convierte en bloques', () => {
  const bloques = leerBloques('# Título\n\nUna línea\nque sigue.\n\n- uno\n* dos\n1. primero\n2) segundo\n---\n## Sección');
  assert.deepEqual(bloques, [
    { tipo: 'encabezado', nivel: 1, texto: 'Título' },
    { tipo: 'parrafo', texto: 'Una línea que sigue.' },
    { tipo: 'vineta', texto: 'uno' },
    { tipo: 'vineta', texto: 'dos' },
    { tipo: 'numerado', texto: 'primero' },
    { tipo: 'numerado', texto: 'segundo' },
    { tipo: 'encabezado', nivel: 2, texto: 'Sección' },
  ]);
});

test('el .docx trae todas sus partes y un zip válido', () => {
  const { titulo, datos } = documentoWord('Claro, aquí va:\n\n# La **luna**\n\nTexto.', 'luna');
  assert.equal(titulo, 'La luna');
  const partes = leerZip(datos);
  assert.deepEqual(Object.keys(partes).sort(), [
    '[Content_Types].xml',
    '_rels/.rels',
    'docProps/core.xml',
    'word/_rels/document.xml.rels',
    'word/document.xml',
    'word/numbering.xml',
    'word/styles.xml',
  ]);
  assert.match(partes['docProps/core.xml'], /<dc:title>La luna<\/dc:title>/);
  assert.doesNotMatch(partes['word/document.xml'], /Claro, aquí va/, 'el saludo previo no entra al documento');
});

test('el texto del modelo se escapa y no puede inyectar XML', () => {
  const { datos } = documentoWord('# A & B\n\nx < y > z "comillas" \u0007 </w:t><w:t>falso', 'x');
  const documento = leerZip(datos)['word/document.xml'];
  assert.match(documento, /A &amp; B/);
  assert.match(documento, /x &lt; y &gt; z &quot;comillas&quot;  &lt;\/w:t&gt;&lt;w:t&gt;falso/);
  assert.doesNotMatch(documento, /\u0007/);
});

test('negrita, cursiva, viñetas y listas numeradas que reinician', () => {
  const { datos } = documentoWord('# T\n\nUn **fuerte** y *suave*.\n\n- a\n\n1. uno\n2. dos\n\nPausa.\n\n1. otra', 'T');
  const partes = leerZip(datos);
  const documento = partes['word/document.xml'];
  assert.match(documento, /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">fuerte<\/w:t>/);
  assert.match(documento, /<w:rPr><w:i\/><\/w:rPr><w:t xml:space="preserve">suave<\/w:t>/);
  assert.match(documento, /<w:numId w:val="1"\/>.*a<\/w:t>/);
  assert.equal((documento.match(/<w:numId w:val="2"\/>/g) ?? []).length, 2);
  assert.equal((documento.match(/<w:numId w:val="3"\/>/g) ?? []).length, 1);
  assert.match(partes['word/numbering.xml'], /<w:num w:numId="3">/);
});

function servidorDeImagenes(responder) {
  return new Promise((listo) => {
    const servidor = http.createServer((req, res) => {
      let cuerpo = '';
      req.on('data', (d) => { cuerpo += d; });
      req.on('end', () => responder(req, res, cuerpo && JSON.parse(cuerpo)));
    });
    servidor.listen(0, '127.0.0.1', () => listo(servidor));
  });
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

test('pide la imagen a Draw Things con la configuración y valida que sea imagen', async () => {
  let recibido;
  const servidor = await servidorDeImagenes((req, res, cuerpo) => {
    recibido = { ruta: req.url, cuerpo };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ images: [`data:image/png;base64,${PNG.toString('base64')}`] }));
  });
  const imagen = { servidor: `http://127.0.0.1:${servidor.address().port}`, pasos: 20, ancho: 512, alto: 512, segundosMaximos: 5 };
  const resultado = await generarImagen('a blue wolf', imagen);
  servidor.close();

  assert.deepEqual(resultado, { datos: PNG, extension: 'png' });
  assert.equal(recibido.ruta, '/sdapi/v1/txt2img');
  assert.equal(recibido.cuerpo.prompt, 'a blue wolf');
  assert.equal(recibido.cuerpo.steps, 20);
  assert.equal(recibido.cuerpo.width, 512);
});

test('rechaza respuestas que no son imágenes', async () => {
  const servidor = await servidorDeImagenes((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ images: [Buffer.from('<script>').toString('base64')] }));
  });
  const imagen = { servidor: `http://127.0.0.1:${servidor.address().port}`, pasos: 1, ancho: 64, alto: 64, segundosMaximos: 5 };
  await assert.rejects(generarImagen('x', imagen), /no es una imagen/);
  assert.equal(await dibujanteDisponible(imagen), true);
  servidor.close();
});

test('si Draw Things no está, lo dice sin esperar', async () => {
  const imagen = { servidor: 'http://127.0.0.1:9', pasos: 1, ancho: 64, alto: 64, segundosMaximos: 5 };
  assert.equal(await dibujanteDisponible(imagen), false);
  await assert.rejects(generarImagen('x', imagen), { code: 'SIN_DIBUJANTE' });
});
