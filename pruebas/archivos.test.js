const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'archivos-'));
for (const carpeta of ['Desktop', 'Documents', 'Downloads', 'Documents/Diplomado', 'Library', '.ssh']) {
  fs.mkdirSync(path.join(casa, carpeta), { recursive: true });
}
process.env.HOME = casa;

const {
  configurarLugares,
  nombresDeLugares,
  rutaDe,
  buscarDocumentos,
  buscarLegible,
  extraerTexto,
  recortar,
  guardarSinPisar,
} = require('../src/main/archivos');
const { ejecutarOrden } = require('../src/main/acciones');
const { documentoWord } = require('../src/main/docx');
const { pdfDePrueba, maquetaDePrueba } = require('./apoyo');

const enMac = process.platform === 'darwin';

test.afterEach(() => configurarLugares());

test('el usuario define las carpetas, y las peligrosas se rechazan', () => {
  const rechazadas = configurarLugares({
    escritorio: '~/Desktop',
    Diplomado: '~/Documents/Diplomado',
    llaves: '~/.ssh',
    ajustes: '~/Library',
    raiz: '/etc',
    relativa: 'Documents',
    trampa: '~/Documents/../../etc',
  });
  assert.deepEqual(nombresDeLugares(), ['escritorio', 'diplomado']);
  assert.deepEqual(
    rechazadas.map(({ nombre }) => nombre),
    ['llaves', 'ajustes', 'raiz', 'relativa', 'trampa'],
  );
  assert.equal(rutaDe('diplomado'), path.join(casa, 'Documents/Diplomado'));
});

test('ningún nombre dicho puede salir de su carpeta', () => {
  assert.throws(() => rutaDe('documentos', '../Desktop/x'), /sale de la carpeta/);
  assert.throws(() => rutaDe('documentos', '/etc/passwd'), /sale de la carpeta/);
  assert.throws(() => rutaDe('llaves'), /no es una carpeta permitida/);
});

test('encuentra el archivo por nombre exacto, sin extensión o por palabras', async () => {
  fs.writeFileSync(path.join(casa, 'Downloads', 'Parcial de Redes.pdf'), pdfDePrueba('Examen el viernes'));
  fs.writeFileSync(path.join(casa, 'Downloads', 'Parcial de Redes.png'), 'no se lee');
  fs.writeFileSync(path.join(casa, 'Desktop', 'Notas.md'), '# Notas\nComprar café.');
  fs.writeFileSync(path.join(casa, 'Desktop', 'Notas viejas.txt'), 'nada');

  assert.deepEqual(await buscarLegible('notas.md'), { lugar: 'escritorio', archivo: 'Notas.md' });
  assert.deepEqual(await buscarLegible('notas punto md'), { lugar: 'escritorio', archivo: 'Notas.md' });
  assert.deepEqual(await buscarLegible('Notas', 'escritorio'), { lugar: 'escritorio', archivo: 'Notas.md' });
  assert.deepEqual(await buscarLegible('parcial'), { lugar: 'descargas', archivo: 'Parcial de Redes.pdf' });
  assert.equal(await buscarLegible('parcial', 'escritorio'), null);
  assert.equal(await buscarLegible('viejas notas de redes'), null);
});

test('lee markdown y texto, y recorta lo que no cabe', async () => {
  const leido = await extraerTexto(path.join(casa, 'Desktop', 'Notas.md'));
  assert.equal(leido.texto, '# Notas\nComprar café.');
  assert.deepEqual(recortar(leido, 1000), { texto: '# Notas\nComprar café.', recortado: false });

  const largo = recortar({ texto: 'palabra '.repeat(100) }, 50);
  assert.ok(largo.texto.length <= 50 && !largo.texto.endsWith(' palabr'));
  assert.equal(largo.recortado, true);
  assert.equal(recortar({ texto: 'corto', paginasLeidas: 40, paginasTotales: 90 }, 100).recortado, true);
});

test('no lee formatos desconocidos ni archivos enormes', async () => {
  await assert.rejects(extraerTexto(path.join(casa, 'Downloads', 'Parcial de Redes.png')), { code: 'FORMATO' });
  const enorme = path.join(casa, 'Desktop', 'enorme.txt');
  fs.writeFileSync(enorme, '');
  fs.truncateSync(enorme, 26 * 1024 * 1024);
  await assert.rejects(extraerTexto(enorme), { code: 'MUY_GRANDE' });
  fs.rmSync(enorme);
});

test('lee PDF con PDFKit de macOS', { skip: !enMac && 'solo en macOS' }, async () => {
  const leido = await extraerTexto(path.join(casa, 'Downloads', 'Parcial de Redes.pdf'));
  assert.match(leido.texto, /Examen el viernes/);
  assert.equal(leido.paginasTotales, 1);
  assert.equal(leido.paginasLeidas, 1);
});

test('lee .docx con textutil de macOS', { skip: !enMac && 'solo en macOS' }, async () => {
  const { datos } = documentoWord('# Informe\n\nTexto de **prueba**.', 'informe');
  fs.writeFileSync(path.join(casa, 'Desktop', 'Informe.docx'), datos);
  const leido = await extraerTexto(path.join(casa, 'Desktop', 'Informe.docx'));
  assert.match(leido.texto, /Informe/);
  assert.match(leido.texto, /Texto de prueba\./);
});

test('guarda sin pisar archivos y limpia el nombre', async () => {
  assert.equal(await guardarSinPisar('escritorio', 'Reporte.docx', 'uno'), 'Reporte.docx');
  assert.equal(await guardarSinPisar('escritorio', 'Reporte.docx', 'dos'), 'Reporte (2).docx');
  assert.equal(fs.readFileSync(path.join(casa, 'Desktop', 'Reporte.docx'), 'utf8'), 'uno');
  assert.equal(await guardarSinPisar('escritorio', '../.oculto/a:b.txt', 'x'), 'oculto a b.txt');
  assert.ok(fs.existsSync(path.join(casa, 'Desktop', 'oculto a b.txt')));
  // Caracteres que Windows no admite en un nombre.
  assert.equal(await guardarSinPisar('escritorio', 'notas<de>"clase"|hoy?*.txt', 'x'), 'notas de clase hoy.txt');
});

test('leer_archivo devuelve el texto para el modelo, o dice por qué no pudo', async () => {
  const lectura = await ejecutarOrden({ accion: 'leer_archivo', texto: 'notas', lugar: null });
  assert.deepEqual(lectura, { lectura: { nombre: 'Notas.md', texto: '# Notas\nComprar café.', recortado: false } });

  const nada = await ejecutarOrden({ accion: 'leer_archivo', texto: 'tesis', lugar: null });
  assert.deepEqual(nada, { hecho: false, frase: 'No encontré ningún archivo para leer llamado tesis en tus carpetas.' });

  fs.writeFileSync(path.join(casa, 'Desktop', 'vacio.txt'), '  \n');
  const vacio = await ejecutarOrden({ accion: 'leer_archivo', texto: 'vacio', lugar: 'escritorio' });
  assert.equal(vacio.hecho, false);
  assert.match(vacio.frase, /no tiene texto/);
});

test('crear_documento redacta, guarda el Word y lo muestra', async () => {
  const dicho = [];
  const mostrados = [];
  const entorno = {
    esperar: async (frase) => dicho.push(frase),
    redactar: async (tema) => `Claro.\n\n# Sobre ${tema}\n\n## Idea\n\nTexto.`,
    mostrar: async (ruta) => mostrados.push(ruta),
  };
  const resultado = await ejecutarOrden({ accion: 'crear_documento', texto: 'la luna', lugar: 'documentos' }, entorno);
  assert.deepEqual(resultado, { hecho: true, frase: 'Listo, guardé Sobre la luna en Documentos y lo abrí.' });
  assert.deepEqual(dicho, ['Lo escribo, dame un momento.']);
  assert.deepEqual(mostrados, [path.join(casa, 'Documents', 'Sobre la luna.docx')]);
});

test('crear_imagen no hace esperar si Draw Things no está', async () => {
  const dicho = [];
  const entorno = {
    esperar: async (frase) => dicho.push(frase),
    dibujanteDisponible: async () => false,
    dibujar: async () => assert.fail('no debía dibujar'),
  };
  const resultado = await ejecutarOrden({ accion: 'crear_imagen', texto: 'a wolf', lugar: 'escritorio' }, entorno);
  assert.equal(resultado.hecho, false);
  assert.match(resultado.frase, /Draw Things/);
  assert.deepEqual(dicho, []);
});

test('crear_imagen guarda la imagen con un nombre que no se repite', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const mostrados = [];
  const entorno = {
    esperar: async () => {},
    dibujanteDisponible: async () => true,
    dibujar: async (descripcion) => {
      assert.equal(descripcion, 'a wolf');
      return { datos: png, extension: 'png' };
    },
    mostrar: async (ruta) => mostrados.push(ruta),
  };
  const resultado = await ejecutarOrden({ accion: 'crear_imagen', texto: 'a wolf', lugar: 'descargas' }, entorno);
  assert.deepEqual(resultado, { hecho: true, frase: 'Listo, guardé la imagen en Descargas y la abrí.' });
  assert.match(path.basename(mostrados[0]), /^Imagen de Nube \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.png$/);
  assert.deepEqual(fs.readFileSync(mostrados[0]), png);
});

test('escribir_codigo guarda el archivo y lo abre como texto, nunca lo ejecuta', async () => {
  const comoTexto = [];
  const entorno = {
    esperar: async () => {},
    programar: async () => 'Archivo: hola.py\n```python\nprint("hola")\n```',
    mostrar: async () => assert.fail('no debe abrirse con la app por defecto'),
    mostrarComoTexto: async (ruta) => comoTexto.push(ruta),
  };
  const resultado = await ejecutarOrden({ accion: 'escribir_codigo', texto: 'un hola mundo', lugar: 'documentos' }, entorno);
  assert.deepEqual(resultado, { hecho: true, frase: 'Listo, guardé hola.py en Documentos y lo abrí en el editor de texto.' });
  assert.equal(fs.readFileSync(comoTexto[0], 'utf8'), 'print("hola")\n');
  assert.equal(fs.statSync(comoTexto[0]).mode & 0o111, 0, 'el archivo no queda ejecutable');

  const vacio = await ejecutarOrden({ accion: 'escribir_codigo', texto: 'x', lugar: 'documentos' }, { ...entorno, programar: async () => 'no puedo' });
  assert.equal(vacio.hecho, false);
});

function crear(ruta, contenido = 'texto', fecha = null) {
  const completa = path.join(casa, ruta);
  fs.mkdirSync(path.dirname(completa), { recursive: true });
  fs.writeFileSync(completa, contenido);
  if (fecha) fs.utimesSync(completa, fecha, fecha);
}
const nombres = (resultados) => resultados.map(({ archivo }) => archivo);

test('rutaDe acepta subcarpetas pero no salir de la carpeta', () => {
  assert.equal(rutaDe('documentos', 'informes/Ventas 2025.pdf'), path.join(casa, 'Documents/informes/Ventas 2025.pdf'));
  assert.throws(() => rutaDe('documentos', 'informes/../../Desktop/x'), /sale de la carpeta/);
  assert.throws(() => rutaDe('documentos', '../Documents2/x'), /sale de la carpeta/);
  assert.throws(() => rutaDe('documentos', '/etc/passwd'), /sale de la carpeta/);
});

test('buscarDocumentos ignora tildes, mayúsculas, guiones bajos y busca en subcarpetas', async () => {
  crear('Documents/informes/Ventas 2025.pdf');
  crear('Documents/Árbol de decisión.md');
  crear('Documents/plan_de_trabajo-final.txt');

  const sub = await buscarDocumentos('ventas 2025', 'documentos');
  assert.deepEqual(sub, [{ lugar: 'documentos', archivo: 'informes/Ventas 2025.pdf', puntaje: 100 }]);
  assert.equal(rutaDe(sub[0].lugar, sub[0].archivo), path.join(casa, 'Documents/informes/Ventas 2025.pdf'));
  assert.equal((await buscarDocumentos('ARBOL decision', 'documentos'))[0].archivo, 'Árbol de decisión.md');
  assert.equal((await buscarDocumentos('el documento plan trabajo final', 'documentos'))[0].archivo, 'plan_de_trabajo-final.txt');
});

test('buscarDocumentos respeta el tipo pedido y acepta una letra de error', async () => {
  crear('Documents/Contrato de alquiler.pdf');
  crear('Documents/Contrato de alquiler.txt');
  crear('Documents/Presupuesto zeta.docx');

  assert.deepEqual(nombres(await buscarDocumentos('el pdf del contrato de alquiler', 'documentos')), ['Contrato de alquiler.pdf']);
  assert.deepEqual(nombres(await buscarDocumentos('contrato alquiler texto', 'documentos')), ['Contrato de alquiler.txt']);
  assert.deepEqual(nombres(await buscarDocumentos('presupuesto anuel', 'documentos')), ['Presupuesto zeta.docx']);
  assert.deepEqual(nombres(await buscarDocumentos('word presupuesto', 'documentos')), ['Presupuesto zeta.docx']);
  assert.deepEqual(await buscarDocumentos('presupuesto zeta markdown', 'documentos'), []);
  assert.deepEqual(await buscarDocumentos('el pdf', 'documentos'), []);
});

test('buscarDocumentos no sigue enlaces, ocultos ni va más allá de tres niveles', async () => {
  const afuera = fs.mkdtempSync(path.join(os.tmpdir(), 'afuera-'));
  fs.writeFileSync(path.join(afuera, 'Secreto escondido.txt'), 'x');
  fs.symlinkSync(afuera, path.join(casa, 'Documents', 'enlace'));
  fs.symlinkSync(path.join(afuera, 'Secreto escondido.txt'), path.join(casa, 'Documents', 'Secreto escondido.txt'));
  crear('Documents/.oculta/Secreto oculto.txt');
  crear('Documents/node_modules/Secreto modulo.txt');
  crear('Documents/n1/n2/n3/Hallazgo profundo.txt');
  crear('Documents/n1/n2/n3/n4/Misterio lejano.txt');

  assert.deepEqual(await buscarDocumentos('secreto escondido', 'documentos'), []);
  assert.deepEqual(await buscarDocumentos('secreto oculto', 'documentos'), []);
  assert.deepEqual(await buscarDocumentos('secreto modulo', 'documentos'), []);
  assert.deepEqual(nombres(await buscarDocumentos('hallazgo profundo', 'documentos')), ['n1/n2/n3/Hallazgo profundo.txt']);
  assert.deepEqual(await buscarDocumentos('misterio lejano', 'documentos'), []);
});

test('buscarDocumentos ordena por puntaje, desempata por fecha y limita a cinco', async () => {
  crear('Documents/Cierre contable.txt');
  crear('Documents/Cierre contable mensual 2025.txt');
  crear('Documents/Cierre.txt');
  const orden = await buscarDocumentos('cierre contable', 'documentos');
  assert.deepEqual(nombres(orden), ['Cierre contable.txt', 'Cierre contable mensual 2025.txt', 'Cierre.txt']);
  assert.deepEqual(orden.map(({ puntaje }) => puntaje), [100, 85, 30]);

  const viejo = new Date('2024-01-01');
  const nuevo = new Date('2025-01-01');
  for (let i = 1; i <= 7; i++) crear(`Documents/Boletin ${i}.txt`, 'x', i === 7 ? nuevo : viejo);
  const boletines = await buscarDocumentos('boletin', 'documentos');
  assert.equal(boletines.length, 5);
  assert.equal(boletines[0].archivo, 'Boletin 7.txt');
});

test('buscarLegible solo devuelve un documento único o claramente mejor', async () => {
  crear('Desktop/Informe mensual.txt');
  crear('Desktop/Informe anual.txt');
  assert.equal(await buscarLegible('informe', 'escritorio'), null, 'empate');
  assert.deepEqual(await buscarLegible('informe mensual', 'escritorio'), { lugar: 'escritorio', archivo: 'Informe mensual.txt' });
});

test('leer_archivo pregunta antes de buscar y luego lee', async () => {
  const entorno = { confirmarBusqueda: true };
  const pregunta = await ejecutarOrden({ accion: 'leer_archivo', texto: 'notas', lugar: null }, entorno);
  assert.equal(pregunta.confirmar, '¿Busco «notas» en Escritorio, Documentos y Descargas?');
  const lectura = await pregunta.alConfirmar();
  assert.deepEqual(lectura, { lectura: { nombre: 'Notas.md', texto: '# Notas\nComprar café.', recortado: false } });

  const enUna = await ejecutarOrden({ accion: 'leer_archivo', texto: 'notas', lugar: 'escritorio' }, entorno);
  assert.equal(enUna.confirmar, '¿Busco «notas» en el escritorio?');

  const directo = await ejecutarOrden({ accion: 'leer_archivo', texto: 'notas', lugar: null }, { confirmarBusqueda: false });
  assert.equal(directo.lectura.nombre, 'Notas.md');

  const nada = await (await ejecutarOrden({ accion: 'leer_archivo', texto: 'tesis doctoral', lugar: null }, entorno)).alConfirmar();
  assert.deepEqual(nada, { hecho: false, frase: 'No encontré ningún archivo para leer llamado tesis doctoral en tus carpetas.' });
});

test('si hay varios documentos parecidos, pregunta cuál y entiende la elección', async () => {
  crear('Desktop/Balance mensual.txt', 'mensual', new Date('2024-01-01'));
  crear('Downloads/Balance anual.txt', 'anual', new Date('2025-01-01'));
  crear('Documents/Balance trimestral.txt', 'trimestral', new Date('2023-01-01'));
  const preguntar = async () => ejecutarOrden({ accion: 'leer_archivo', texto: 'balance', lugar: null }, { confirmarBusqueda: false });

  const eleccion = await preguntar();
  assert.equal(
    eleccion.preguntar,
    'Encontré varios: uno, «Balance anual» en Descargas; dos, «Balance mensual» en el escritorio; tres, «Balance trimestral» en Documentos. ¿Cuál leo?',
  );
  const lee = async (dicho) => (await (await preguntar()).alResponder(dicho)).lectura?.texto;
  assert.equal(await lee('uno'), 'anual');
  assert.equal(await lee('el segundo'), 'mensual');
  assert.equal(await lee('3'), 'trimestral');
  assert.equal(await lee('el último'), 'trimestral');
  assert.equal(await lee('el de descargas'), 'anual');
  assert.equal(await lee('trimestral'), 'trimestral');

  const noEntendido = { hecho: false, frase: 'No entendí cuál. Pídemelo otra vez.' };
  for (const dicho of ['cualquiera', 'el balance', 'cuarto', 'constructor']) {
    assert.deepEqual(await (await preguntar()).alResponder(dicho), noEntendido, dicho);
  }

  const encadenado = await (await ejecutarOrden({ accion: 'leer_archivo', texto: 'balance', lugar: null }, { confirmarBusqueda: true })).alConfirmar();
  assert.equal(typeof encadenado.alResponder, 'function');
  assert.equal((await encadenado.alResponder('dos')).lectura.texto, 'mensual');
});

test('los documentos se siguen ofreciendo de a tres, aunque haya más y existan "cuatro" y "cinco" para los correos', async () => {
  crear('Desktop/Cuenta enero.txt', 'enero', new Date('2024-01-01'));
  crear('Desktop/Cuenta febrero.txt', 'febrero', new Date('2024-02-01'));
  crear('Desktop/Cuenta marzo.txt', 'marzo', new Date('2024-03-01'));
  crear('Desktop/Cuenta abril.txt', 'abril', new Date('2024-04-01'));
  crear('Desktop/Cuenta mayo.txt', 'mayo', new Date('2024-05-01'));
  const pregunta = await ejecutarOrden({ accion: 'leer_archivo', texto: 'cuenta', lugar: 'escritorio' }, {});
  assert.match(pregunta.preguntar, /^Encontré varios: uno, [^;]+; dos, [^;]+; tres, [^;]+\. ¿Cuál leo\?$/);
  assert.doesNotMatch(pregunta.preguntar, /cuatro|cinco/);
  const noEntendido = { hecho: false, frase: 'No entendí cuál. Pídemelo otra vez.' };
  for (const dicho of ['cuatro', 'el cuarto', '5', 'quinto']) assert.deepEqual(await pregunta.alResponder(dicho), noEntendido, dicho);
});

test('dos opciones con el mismo nombre se distinguen por la extensión', async () => {
  crear('Desktop/Agenda.txt', 'a', new Date('2024-01-01'));
  crear('Desktop/Agenda.md', 'b', new Date('2025-01-01'));
  const { preguntar } = await ejecutarOrden({ accion: 'leer_archivo', texto: 'agenda', lugar: 'escritorio' }, {});
  assert.equal(preguntar, 'Encontré varios: uno, «Agenda.md» en el escritorio; dos, «Agenda.txt» en el escritorio. ¿Cuál leo?');
});

test('buscarDocumentos acepta otras extensiones y no confunde palabras con tipos heredados', async () => {
  crear('Desktop/Gato negro.png');
  crear('Desktop/Gato negro.txt');
  crear('Desktop/Gato blanco.JPG');
  const fotos = ['.jpg', '.jpeg', '.png'];
  assert.equal((await buscarDocumentos('gato negro', 'escritorio', fotos))[0].archivo, 'Gato negro.png');
  assert.equal((await buscarDocumentos('gato blanco', 'escritorio', fotos))[0].archivo, 'Gato blanco.JPG');
  assert.equal((await buscarDocumentos('gato negro', 'escritorio'))[0].archivo, 'Gato negro.txt');
  // "pdf" no es un tipo de foto: cuenta como una palabra más del nombre.
  assert.deepEqual(await buscarDocumentos('pdf', 'escritorio', fotos), []);

  // `in` aceptaba propiedades heredadas como "constructor" y "toString".
  crear('Documents/Constructor ventas.txt');
  assert.equal((await buscarDocumentos('constructor ventas', 'documentos'))[0].archivo, 'Constructor ventas.txt');
  assert.equal((await buscarDocumentos('tostring', 'documentos')).length, 0);
});

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

// Un entorno con generador falso: nunca se llama a Ollama.
function entornoDeMaquetas(extra = {}) {
  const registro = { dicho: [], pedidos: [], mostrados: [] };
  let ultima = null;
  return {
    registro,
    esperar: async (frase) => registro.dicho.push(frase),
    hacerMaqueta: async (datos) => {
      registro.pedidos.push(datos);
      return { maqueta: maquetaDePrueba(), intentos: [] };
    },
    ultimaMaqueta: () => ultima,
    recordarMaqueta: (maqueta) => { ultima = maqueta; },
    mostrarMaqueta: async (datos) => registro.mostrados.push(datos),
    ...extra,
  };
}

function archivosDeMaqueta(carpeta) {
  const lista = fs.readdirSync(path.join(casa, carpeta)).filter((nombre) => nombre.startsWith('Maqueta Lámpara'));
  const glb = lista.filter((nombre) => nombre.endsWith('.glb'));
  const json = lista.filter((nombre) => nombre.endsWith('.json'));
  return { glb, json };
}

test('crear_maqueta con foto pide confirmación y al confirmar guarda el .glb y el .json', async () => {
  fs.writeFileSync(path.join(casa, 'Downloads', 'Perro callejero.png'), PNG);
  const entorno = entornoDeMaquetas();
  const pregunta = await ejecutarOrden({ accion: 'crear_maqueta', texto: 'perro callejero', lugar: null }, entorno);
  assert.equal(pregunta.confirmar, '¿Hago una maqueta 3D de la foto «Perro callejero» de Descargas? Tardo unos cinco minutos.');
  assert.deepEqual(entorno.registro.pedidos, []);

  const resultado = await pregunta.alConfirmar();
  assert.deepEqual(resultado, { hecho: true, frase: 'Listo, guardé la maqueta «Lámpara» en Descargas y te la muestro.' });
  assert.deepEqual(entorno.registro.dicho, ['Voy con la maqueta. Tardo unos cinco minutos; si quieres cancelar, tócame.']);
  assert.deepEqual(entorno.registro.pedidos[0].foto, PNG);

  const { glb, json } = archivosDeMaqueta('Downloads');
  assert.equal(glb.length, 1);
  assert.match(glb[0], /^Maqueta Lámpara \d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.glb$/);
  assert.deepEqual(json, [glb[0].replace(/\.glb$/, '.json')]);
  assert.equal(fs.readFileSync(path.join(casa, 'Downloads', glb[0])).toString('latin1', 0, 4), 'glTF');
  assert.equal(JSON.parse(fs.readFileSync(path.join(casa, 'Downloads', json[0]), 'utf8')).parts.length, 5);

  const [mostrado] = entorno.registro.mostrados;
  assert.equal(mostrado.ruta, path.join(casa, 'Downloads', glb[0]));
  assert.equal(mostrado.nombre, 'Lámpara');
  assert.match(mostrado.observado, /lámpara/);
  assert.equal(mostrado.glb.toString('latin1', 0, 4), 'glTF');
  assert.equal(entorno.ultimaMaqueta().name, 'Lámpara');
});

test('crear_maqueta sin foto ofrece diseñarla solo con la descripción', async () => {
  const entorno = entornoDeMaquetas();
  const pregunta = await ejecutarOrden({ accion: 'crear_maqueta', texto: 'una jirafa', lugar: 'documentos' }, entorno);
  assert.equal(
    pregunta.confirmar,
    'No encontré una foto con ese nombre. ¿Diseño la maqueta solo con la descripción «una jirafa»? Tardo unos cinco minutos.',
  );
  const resultado = await pregunta.alConfirmar();
  assert.equal(resultado.hecho, true);
  assert.match(resultado.frase, /en Documentos y te la muestro\.$/);
  assert.deepEqual(entorno.registro.pedidos, [{ foto: undefined, descripcion: 'una jirafa', anterior: undefined, cambio: undefined }]);
  assert.equal(archivosDeMaqueta('Documents').glb.length, 1);
});

test('crear_maqueta pregunta cuál foto si hay varias parecidas', async () => {
  fs.writeFileSync(path.join(casa, 'Desktop', 'Mesa roja.png'), PNG);
  fs.writeFileSync(path.join(casa, 'Desktop', 'Mesa roja.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 5]));
  const entorno = entornoDeMaquetas();
  const { preguntar, alResponder } = await ejecutarOrden({ accion: 'crear_maqueta', texto: 'mesa roja', lugar: 'escritorio' }, entorno);
  assert.match(preguntar, /^Encontré varias fotos: uno, «Mesa roja\.\w+» en el escritorio; dos, «Mesa roja\.\w+» en el escritorio\. ¿De cuál hago la maqueta\? Tardo unos cinco minutos\.$/);
  assert.equal((await alResponder('hmm')).hecho, false);
  assert.equal((await alResponder('la primera')).hecho, true);
  assert.equal(entorno.registro.pedidos.length, 1);
  assert.ok(entorno.registro.pedidos[0].foto);
});

test('una foto que no es PNG ni JPG no se manda al modelo', async () => {
  fs.writeFileSync(path.join(casa, 'Desktop', 'Falsa.png'), 'esto es texto');
  const entorno = entornoDeMaquetas();
  const pregunta = await ejecutarOrden({ accion: 'crear_maqueta', texto: 'falsa', lugar: 'escritorio' }, entorno);
  const resultado = await pregunta.alConfirmar();
  assert.equal(resultado.hecho, false);
  assert.match(resultado.frase, /Falsa\.png no es una foto PNG o JPG/);
  assert.deepEqual(entorno.registro.pedidos, []);
  assert.deepEqual(entorno.registro.dicho, []);
});

test('si el modelo no logra una maqueta válida, lo dice', async () => {
  const entorno = entornoDeMaquetas({
    hacerMaqueta: async () => {
      throw Object.assign(new Error('Se requieren de 1 a 36 piezas.'), { code: 'MAQUETA_INVALIDA' });
    },
  });
  const pregunta = await ejecutarOrden({ accion: 'crear_maqueta', texto: 'una nave', lugar: 'escritorio' }, entorno);
  assert.deepEqual(await pregunta.alConfirmar(), {
    hecho: false,
    frase: 'No me salió una maqueta válida: Se requieren de 1 a 36 piezas. Prueba con otra foto o pídemela otra vez.',
  });
  assert.deepEqual(entorno.registro.mostrados, []);

  const cancelada = entornoDeMaquetas({
    hacerMaqueta: async () => {
      throw Object.assign(new Error('cancelado'), { name: 'AbortError' });
    },
  });
  const otra = await ejecutarOrden({ accion: 'crear_maqueta', texto: 'una nave', lugar: 'escritorio' }, cancelada);
  await assert.rejects(otra.alConfirmar(), { name: 'AbortError' });
});

test('ajustar_maqueta falla sin maqueta previa y, con ella, ajusta la última', async () => {
  const entorno = entornoDeMaquetas();
  assert.deepEqual(await ejecutarOrden({ accion: 'ajustar_maqueta', texto: 'más grande', lugar: 'escritorio' }, entorno), {
    hecho: false,
    frase: 'Todavía no he hecho ninguna maqueta en esta sesión.',
  });

  const previa = maquetaDePrueba();
  entorno.recordarMaqueta(previa);
  const pregunta = await ejecutarOrden({ accion: 'ajustar_maqueta', texto: 'la pantalla más grande', lugar: 'escritorio' }, entorno);
  assert.equal(pregunta.confirmar, '¿Le hago este cambio a la maqueta «Lámpara»? Tardo unos minutos.');
  const resultado = await pregunta.alConfirmar();
  assert.equal(resultado.hecho, true);
  assert.deepEqual(entorno.registro.pedidos, [{ foto: undefined, descripcion: undefined, anterior: previa, cambio: 'la pantalla más grande' }]);
  const { glb, json } = archivosDeMaqueta('Desktop');
  assert.ok(json.length >= 1 && json.length === glb.length);
});

test('una foto soltada en la ventana pregunta antes de hacer la maqueta', async () => {
  const entorno = entornoDeMaquetas();
  const pregunta = await ejecutarOrden({ accion: 'maqueta_de_foto_soltada', texto: 'Mi silla.png', foto: new Uint8Array(PNG) }, entorno);
  assert.equal(pregunta.confirmar, '¿Hago una maqueta 3D de «Mi silla»? Tardo unos cinco minutos.');
  assert.deepEqual(entorno.registro.pedidos, []);
  assert.equal((await pregunta.alConfirmar()).hecho, true);
  assert.deepEqual(entorno.registro.pedidos[0].foto, PNG);

  const mala = await ejecutarOrden({ accion: 'maqueta_de_foto_soltada', texto: 'x.gif', foto: new Uint8Array(Buffer.from('GIF89a')) }, entorno);
  assert.equal(mala.hecho, false);
});

const { moverArchivo } = require('../src/main/archivos');

function archivoDePrueba(carpeta, nombre, contenido = 'x') {
  const ruta = path.join(casa, carpeta, nombre);
  fs.writeFileSync(ruta, contenido);
  return ruta;
}

test('moverArchivo mueve el archivo y devuelve la ruta final', () => {
  configurarLugares();
  const origen = archivoDePrueba('Downloads', 'mover-uno.pdf', 'datos');
  const final = moverArchivo(origen, 'documentos');
  assert.equal(final, path.join(casa, 'Documents', 'mover-uno.pdf'));
  assert.equal(fs.readFileSync(final, 'utf8'), 'datos');
  assert.equal(fs.existsSync(origen), false);
});

test('moverArchivo no pisa un archivo que ya existe: usa (2), (3)', () => {
  configurarLugares();
  fs.writeFileSync(path.join(casa, 'Documents', 'pisar.txt'), 'viejo');
  const primero = moverArchivo(archivoDePrueba('Downloads', 'pisar.txt', 'nuevo 1'), 'documentos');
  const segundo = moverArchivo(archivoDePrueba('Downloads', 'pisar.txt', 'nuevo 2'), 'documentos');
  assert.equal(path.basename(primero), 'pisar (2).txt');
  assert.equal(path.basename(segundo), 'pisar (3).txt');
  assert.equal(fs.readFileSync(path.join(casa, 'Documents', 'pisar.txt'), 'utf8'), 'viejo');
  assert.equal(fs.readFileSync(primero, 'utf8'), 'nuevo 1');
});

test('moverArchivo rechaza carpetas y enlaces simbólicos', () => {
  configurarLugares();
  fs.mkdirSync(path.join(casa, 'Downloads', 'una-carpeta'));
  assert.throws(() => moverArchivo(path.join(casa, 'Downloads', 'una-carpeta'), 'documentos'), /no es un archivo normal/);
  const real = archivoDePrueba('Downloads', 'real.txt');
  const enlace = path.join(casa, 'Downloads', 'enlace.txt');
  fs.symlinkSync(real, enlace);
  assert.throws(() => moverArchivo(enlace, 'documentos'), /no es un archivo normal/);
  assert.ok(fs.existsSync(real));
});

test('moverArchivo rechaza destinos u orígenes fuera de las carpetas permitidas', () => {
  configurarLugares();
  const origen = archivoDePrueba('Downloads', 'destino-malo.txt');
  assert.throws(() => moverArchivo(origen, 'llaves'), /no es una carpeta permitida/);
  assert.throws(() => moverArchivo(path.join(casa, '.ssh', 'id_rsa'), 'documentos'), /no está en una carpeta permitida/);
  assert.throws(() => moverArchivo('/etc/hosts', 'documentos'), /no está en una carpeta permitida/);
  assert.ok(fs.existsSync(origen));
});

test('moverArchivo rechaza la misma carpeta', () => {
  configurarLugares();
  const origen = archivoDePrueba('Documents', 'ya-aqui.txt');
  assert.throws(() => moverArchivo(origen, 'documentos'), /ya-aqui\.txt ya está en Documentos/);
  assert.ok(fs.existsSync(origen));
});

test('moverArchivo copia y borra el original si el disco es otro (EXDEV)', () => {
  configurarLugares();
  const origen = archivoDePrueba('Downloads', 'otro-disco.txt', 'contenido');
  const otroDisco = () => { throw Object.assign(new Error('cross-device'), { code: 'EXDEV' }); };
  const final = moverArchivo(origen, 'escritorio', undefined, { renombrar: otroDisco });
  assert.equal(fs.readFileSync(final, 'utf8'), 'contenido');
  assert.equal(fs.existsSync(origen), false);
  const otroError = () => { throw Object.assign(new Error('x'), { code: 'EIO' }); };
  const segundo = archivoDePrueba('Downloads', 'otro-error.txt');
  assert.throws(() => moverArchivo(segundo, 'escritorio', undefined, { renombrar: otroError }), /x/);
  assert.ok(fs.existsSync(segundo));
});

test('mover_archivo busca cualquier extensión, pregunta y mueve solo al confirmar', async () => {
  configurarLugares();
  const origen = archivoDePrueba('Downloads', 'Presupuesto zeta.xlsx');
  const orden = { accion: 'mover_archivo', texto: 'presupuesto zeta', lugar: null, destino: 'documentos' };
  const pregunta = await ejecutarOrden(orden);
  assert.equal(pregunta.confirmar, '¿Muevo Presupuesto zeta.xlsx de Descargas a Documentos? Di sí o no.');
  assert.ok(fs.existsSync(origen));
  assert.deepEqual(await pregunta.alConfirmar(), { hecho: true, frase: 'Listo, moví Presupuesto zeta.xlsx a Documentos.' });
  assert.ok(fs.existsSync(path.join(casa, 'Documents', 'Presupuesto zeta.xlsx')));

  assert.deepEqual(await ejecutarOrden({ ...orden, texto: 'no existe nada así', lugar: 'descargas' }), {
    hecho: false, frase: 'No encontré «no existe nada así» en Descargas.',
  });
  assert.deepEqual(await ejecutarOrden(orden), { hecho: false, frase: 'Presupuesto zeta.xlsx ya está en Documentos.' });
});

test('mover_archivo dice el nombre final si cambió y pregunta si hay varios', async () => {
  configurarLugares();
  fs.writeFileSync(path.join(casa, 'Desktop', 'Plan semanal.txt'), 'a');
  archivoDePrueba('Downloads', 'Plan semanal.txt');
  const unico = await ejecutarOrden({ accion: 'mover_archivo', texto: 'plan semanal', lugar: 'descargas', destino: 'escritorio' });
  assert.deepEqual(await unico.alConfirmar(), { hecho: true, frase: 'Listo, moví Plan semanal.txt al escritorio con el nombre Plan semanal (2).txt.' });

  archivoDePrueba('Documents', 'Contrato casa.pdf');
  archivoDePrueba('Downloads', 'Contrato casa.pdf');
  const varios = await ejecutarOrden({ accion: 'mover_archivo', texto: 'contrato casa', lugar: null, destino: 'escritorio' });
  assert.match(varios.preguntar, /Encontré varios/);
  const elegido = await varios.alResponder('el de descargas');
  assert.match(elegido.confirmar, /^¿Muevo Contrato casa\.pdf de Descargas al escritorio\?/);
});

const sistema = require('../src/main/sistema');

test('esEjecutable usa la extensión real y la lista de cada sistema', () => {
  for (const nombre of ['a.exe', 'A.BAT', 'foto.jpg.exe', 'x.ps1', 'x.js', 'x.vbs', 'x.lnk', 'x.msi', 'x.py', 'x.exe.', 'x.exe ']) {
    assert.equal(sistema.esEjecutable(nombre, 'win32'), true, `win32 ${nombre}`);
  }
  for (const nombre of ['Juego.app', 'a.COMMAND', 'x.pkg', 'x.workflow', 'x.terminal', 'foto.jpg.command']) {
    assert.equal(sistema.esEjecutable(nombre, 'darwin'), true, `darwin ${nombre}`);
  }
  for (const nombre of ['notas.txt', 'foto.jpg', 'informe.docx', 'exe', 'x.exe.txt', 'sin extension']) {
    assert.equal(sistema.esEjecutable(nombre, 'win32'), false, `win32 ${nombre}`);
    assert.equal(sistema.esEjecutable(nombre, 'darwin'), false, `darwin ${nombre}`);
  }
  // Cada sistema tiene lo suyo: .exe no es nada en Mac y .app no es nada en Windows.
  assert.equal(sistema.esEjecutable('a.exe', 'darwin'), false);
  assert.equal(sistema.esEjecutable('a.app', 'win32'), false);
});

test('abrir se niega a ejecutar un programa salvo que quien llama ya preguntó', async () => {
  const llamadas = [];
  const ejecutar = async (...args) => llamadas.push(args);
  await assert.rejects(sistema.abrir('/tmp/Juego.app', { plataforma: 'darwin', ejecutar }), /es un programa/);
  await assert.rejects(sistema.abrir('C:\\Users\\a\\x.bat', { plataforma: 'win32', cargarElectron: () => assert.fail('no debe abrir') }), /es un programa/);
  assert.deepEqual(llamadas, []);
  await sistema.abrir('/tmp/Juego.app', { plataforma: 'darwin', ejecutar, permitirEjecutable: true });
  assert.deepEqual(llamadas, [['/usr/bin/open', ['/tmp/Juego.app']]]);
});

test('abrir_carpeta no ejecuta un programa sin confirmación, en Windows ni en Mac', async () => {
  configurarLugares();
  const casos = [
    ['win32', 'Instalador falso.exe', 'instalador falso'],
    ['win32', 'guion.js', 'guion'],
    ['win32', 'foto.jpg.exe', 'foto.jpg'],
    ['darwin', 'Programa falso.command', 'programa falso'],
  ];
  for (const [plataforma, nombre, dicho] of casos) {
    fs.writeFileSync(path.join(casa, 'Downloads', nombre), 'x');
    const abiertas = [];
    const entorno = { plataforma, abrirRuta: async (ruta, opciones) => abiertas.push([ruta, opciones]) };
    const resultado = await ejecutarOrden({ accion: 'abrir_carpeta', texto: dicho, lugar: 'descargas' }, entorno);
    assert.equal(resultado.confirmar, `${nombre} es un programa. ¿Lo ejecuto? Di sí o no.`, nombre);
    assert.deepEqual(abiertas, [], `${nombre} no se abre antes de confirmar`);
    assert.deepEqual(await resultado.alConfirmar(), { hecho: true, frase: `Listo, ejecuté ${nombre}.` });
    assert.deepEqual(abiertas, [[path.join(casa, 'Downloads', nombre), { permitirEjecutable: true }]]);
  }
});

test('abrir_carpeta trata una carpeta .app de Mac como programa y un archivo con permiso de ejecución también', async () => {
  configurarLugares();
  fs.mkdirSync(path.join(casa, 'Downloads', 'Trampa.app'));
  fs.writeFileSync(path.join(casa, 'Downloads', 'corre-solo'), '#!/bin/sh\n', { mode: 0o755 });
  for (const dicho of ['trampa', 'corre-solo']) {
    const abiertas = [];
    const resultado = await ejecutarOrden({ accion: 'abrir_carpeta', texto: dicho, lugar: 'descargas' }, { plataforma: 'darwin', abrirRuta: async (...a) => abiertas.push(a) });
    assert.match(resultado.confirmar, /es un programa/, dicho);
    assert.deepEqual(abiertas, []);
  }
});

test('abrir_carpeta abre sin preguntar lo que no es un programa', async () => {
  configurarLugares();
  fs.writeFileSync(path.join(casa, 'Downloads', 'apuntes simples.txt'), 'x', { mode: 0o644 });
  const abiertas = [];
  const resultado = await ejecutarOrden({ accion: 'abrir_carpeta', texto: 'apuntes simples', lugar: 'descargas' }, { plataforma: 'darwin', abrirRuta: async (ruta, opciones) => abiertas.push([ruta, opciones]) });
  assert.deepEqual(resultado, { hecho: true, frase: 'Listo, abrí apuntes simples.txt.' });
  assert.deepEqual(abiertas, [[path.join(casa, 'Downloads', 'apuntes simples.txt'), undefined]]);
});

// Crear un enlace simbólico en Windows pide permisos especiales.
const sinEnlaces = process.platform === 'win32' ? { skip: 'crear enlaces simbólicos en Windows requiere permisos' } : {};

test('un enlace simbólico que sale de las carpetas permitidas no se abre, ni se lee, ni se mueve', sinEnlaces, async () => {
  configurarLugares();
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'fuera-'));
  fs.writeFileSync(path.join(fuera, 'secreto.txt'), 'contenido secreto');
  fs.writeFileSync(path.join(fuera, 'otro.txt'), 'otro');
  fs.symlinkSync(path.join(fuera, 'secreto.txt'), path.join(casa, 'Downloads', 'enlace-secreto.txt'));
  fs.symlinkSync(fuera, path.join(casa, 'Downloads', 'carpeta-enlazada'));
  const mensaje = 'Ese elemento apunta fuera de tus carpetas permitidas.';

  const abiertas = [];
  const entorno = { plataforma: 'darwin', abrirRuta: async (...a) => abiertas.push(a) };
  assert.deepEqual(await ejecutarOrden({ accion: 'abrir_carpeta', texto: 'enlace-secreto.txt', lugar: 'descargas' }, entorno), { hecho: false, frase: mensaje });
  assert.deepEqual(await ejecutarOrden({ accion: 'abrir_carpeta', texto: 'carpeta-enlazada', lugar: 'descargas' }, entorno), { hecho: false, frase: mensaje });
  assert.deepEqual(abiertas, []);

  const { moverArchivo, estaDentroDeVerdad } = require('../src/main/archivos');
  assert.equal(estaDentroDeVerdad(path.join(casa, 'Downloads', 'enlace-secreto.txt')), false);
  assert.equal(estaDentroDeVerdad(path.join(casa, 'Downloads', 'carpeta-enlazada', 'otro.txt')), false);
  assert.equal(estaDentroDeVerdad(path.join(casa, 'Downloads')), true);
  assert.equal(estaDentroDeVerdad(path.join(casa, 'Downloads', 'no-existe.txt')), false);

  // Un origen dentro de una carpeta enlazada pasa el lstat pero no la ruta real.
  assert.throws(() => moverArchivo(path.join(casa, 'Downloads', 'carpeta-enlazada', 'otro.txt'), 'documentos'), /apunta fuera de tus carpetas/);
  assert.ok(fs.existsSync(path.join(fuera, 'otro.txt')));

  // Una carpeta permitida que el usuario eligió y que es un enlace sí vale: su destino real es el que cuenta.
  fs.symlinkSync(fuera, path.join(casa, 'Documents', 'Salida'));
  configurarLugares({ descargas: '~/Downloads', documentos: '~/Documents', salida: '~/Documents/Salida' });
  const origen = archivoDePrueba('Downloads', 'hacia-salida.txt');
  assert.equal(path.dirname(moverArchivo(origen, 'salida')), path.join(casa, 'Documents', 'Salida'));
});

test('leer_archivo no llega a un documento dentro de una carpeta enlazada hacia fuera', sinEnlaces, async () => {
  configurarLugares();
  const fuera = fs.mkdtempSync(path.join(os.tmpdir(), 'fuera-'));
  fs.writeFileSync(path.join(fuera, 'nota.txt'), 'contenido secreto');
  fs.symlinkSync(fuera, path.join(casa, 'Documents', 'Diplomado', 'enlazada'));
  const pregunta = await ejecutarOrden({ accion: 'leer_archivo', texto: 'nota', lugar: 'documentos' }, {});
  // listarLegibles no entra en enlaces: no hay nada que leer.
  assert.equal(pregunta.hecho, false);
  assert.doesNotMatch(JSON.stringify(pregunta), /contenido secreto/);
});
