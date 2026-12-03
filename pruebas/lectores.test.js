const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { documentoWord, empaquetarZip } = require('../src/main/docx');
const { abrirZip, textoDeDocx, textoDeOdt, textoDeRtf, textoDePdf } = require('../src/main/lectores');
const { extraerTexto } = require('../src/main/archivos');

test('lee el texto de un .docx hecho por Nube, con sus entidades', () => {
  const { datos } = documentoWord('# Tarea & más\n\nUn **fuerte** párrafo con <ángulos>.\n\n- uno\n- dos', 'tarea');
  const texto = textoDeDocx(datos);
  assert.match(texto, /Tarea & más\n/);
  assert.match(texto, /Un fuerte párrafo con <ángulos>\.\n/);
  assert.match(texto, /uno\ndos\n/);
});

test('el .docx entiende tabulaciones, saltos de línea y entidades numéricas', () => {
  const xml = '<w:document><w:body><w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>'
    + '<w:r><w:t>a</w:t><w:tab/><w:t xml:space="preserve"> b&#233;&#x41;</w:t><w:br/><w:t>c</w:t></w:r></w:p></w:body></w:document>';
  const datos = empaquetarZip([['word/document.xml', xml]]);
  assert.equal(textoDeDocx(datos), 'a\t béA\nc\n');
});

test('un zip sin word/document.xml o que no es zip da un error claro', () => {
  assert.throws(() => textoDeDocx(empaquetarZip([['otro.xml', '<a/>']])), /falta word\/document\.xml/);
  assert.throws(() => textoDeDocx(Buffer.from('esto no es un zip')), /no es un zip/);
});

test('lee un .odt mínimo: párrafos, títulos, tabulaciones, espacios y saltos', () => {
  const xml = '<office:document-content><office:body><office:text>\n  <text:h text:outline-level="1">Título &amp; co</text:h>\n'
    + '  <text:p text:style-name="P1">Hola<text:s text:c="3"/>mundo<text:tab/>fin<text:line-break/>otra <text:span>con estilo</text:span>'
    + '<text:soft-page-break/>.</text:p>\n  <text:p/>\n  <text:p>Último</text:p>\n</office:text></office:body></office:document-content>';
  const datos = empaquetarZip([['mimetype', 'application/vnd.oasis.opendocument.text'], ['content.xml', xml]]);
  assert.equal(textoDeOdt(datos), 'Título & co\nHola   mundo\tfin\notra con estilo.\n\nÚltimo\n');
});

test('lee RTF con acentos, \\uN, grupos de control y párrafos', () => {
  const rtf = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0 Arial;}}{\\colortbl;\\red0\\green0\\blue0;}'
    + '{\\*\\generator Word;}\\pard Canci\\\'f3n de ma\\u241?ana \\b negrita\\b0\\par Segundo\\tab p\\\'e1rrafo \\{llaves\\}\\par}';
  assert.equal(textoDeRtf(rtf), 'Canción de mañana negrita\nSegundo\tpárrafo {llaves}\n');
});

test('un zip que se infla más allá del tope se rechaza', () => {
  const datos = empaquetarZip([['grande.txt', 'a'.repeat(200_000)], ['chico.txt', 'hola']]);
  assert.ok(datos.length < 2000, 'la prueba necesita un zip muy comprimido');
  const zip = abrirZip(datos, { tope: 100_000 });
  assert.throws(() => zip.leer('grande.txt'), /se descomprime a más de/);
  assert.equal(abrirZip(datos, { tope: 100_000 }).leer('chico.txt').toString(), 'hola');
  // El tope vale entre todas las lecturas, no solo por entrada.
  const dos = abrirZip(empaquetarZip([['a', 'x'.repeat(60)], ['b', 'y'.repeat(60)]]), { tope: 100 });
  dos.leer('a');
  assert.throws(() => dos.leer('b'), /se descomprime a más de/);
});

test('un zip cortado o con el directorio dañado no se lee', () => {
  const datos = empaquetarZip([['word/document.xml', '<w:t>x</w:t>']]);
  assert.throws(() => abrirZip(datos.subarray(0, datos.length - 10)), /no es un zip/);
  const roto = Buffer.from(datos);
  roto.writeUInt32LE(0, roto.readUInt32LE(roto.length - 6));
  assert.throws(() => abrirZip(roto), /directorio dañado/);
});

function pdfjsFalso({ paginas, contraseña = false }) {
  return async () => ({
    getDocument(opciones) {
      assert.equal(opciones.isEvalSupported, false);
      assert.equal(opciones.disableFontFace, true);
      assert.equal(opciones.useSystemFonts, false);
      assert.ok(opciones.data instanceof Uint8Array);
      return {
        promise: contraseña
          ? Promise.reject(Object.assign(new Error('No password given'), { name: 'PasswordException' }))
          : Promise.resolve({
            numPages: paginas.length,
            getPage: async (n) => ({ getTextContent: async () => ({ items: paginas[n - 1].map((str, i, todo) => ({ str, hasEOL: i === todo.length - 1 })) }) }),
            destroy: async () => {},
          }),
      };
    },
  });
}

test('el PDF se lee con pdfjs hasta 40 páginas', async () => {
  const paginas = Array.from({ length: 45 }, (_, i) => [`Hola`, `página ${i + 1}`]);
  const leido = await textoDePdf(Buffer.from('%PDF'), { cargar: pdfjsFalso({ paginas }) });
  assert.equal(leido.paginasLeidas, 40);
  assert.equal(leido.paginasTotales, 45);
  assert.match(leido.texto, /^Hola página 1\n/);
  assert.doesNotMatch(leido.texto, /página 41/);
});

test('un PDF con contraseña da el código BLOQUEADO', async () => {
  await assert.rejects(textoDePdf(Buffer.from('%PDF'), { cargar: pdfjsFalso({ paginas: [], contraseña: true }) }), { code: 'BLOQUEADO' });
});

test('sin pdfjs-dist instalado el error dice qué hacer', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'lectores-'));
  const ruta = path.join(carpeta, 'a.pdf');
  fs.writeFileSync(ruta, '%PDF-1.4');
  try {
    await extraerTexto(ruta, { plataforma: 'win32' });
    assert.fail('debía fallar');
  } catch (error) {
    if (fs.existsSync(path.join(__dirname, '..', 'node_modules', 'pdfjs-dist'))) return;
    assert.match(error.message, /Para leer PDF en Windows falta un paquete: corre npm install en la carpeta de Nube\./);
    assert.equal(error.code, 'FALTA_PAQUETE');
  }
});

test('fuera de macOS, extraerTexto lee docx, odt, rtf y pdf; el .doc se rechaza con una frase', async () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'lectores-'));
  const en = (nombre, datos) => {
    const ruta = path.join(carpeta, nombre);
    fs.writeFileSync(ruta, datos);
    return ruta;
  };
  const opciones = { plataforma: 'win32', cargarPdf: pdfjsFalso({ paginas: [['Contenido']] }) };
  const { datos } = documentoWord('# Informe\n\nTexto del informe.', 'informe');
  assert.match((await extraerTexto(en('a.docx', datos), opciones)).texto, /Texto del informe\./);
  assert.match((await extraerTexto(en('a.odt', empaquetarZip([['content.xml', '<text:p>Hola odt</text:p>']])), opciones)).texto, /Hola odt/);
  assert.match((await extraerTexto(en('a.rtf', '{\\rtf1 Hola \\\'e1}'), opciones)).texto, /Hola á/);
  assert.deepEqual(await extraerTexto(en('a.pdf', '%PDF'), opciones), { texto: 'Contenido\n', paginasLeidas: 1, paginasTotales: 1 });
  await assert.rejects(extraerTexto(en('a.doc', 'x'), opciones), { message: 'En Windows no puedo leer .doc; guárdalo como .docx.', code: 'FORMATO' });
});
