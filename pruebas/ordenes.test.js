const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const casa = fs.mkdtempSync(path.join(os.tmpdir(), 'asistente-'));
for (const carpeta of ['Desktop', 'Documents', 'Downloads']) fs.mkdirSync(path.join(casa, carpeta));
process.env.HOME = casa;

const { pareceOrden, esAfirmacion, esPedidoDeEnvio, leerOrden, instrucciones } = require('../src/main/ordenes');
const { ejecutarOrden } = require('../src/main/acciones');

test('pareceOrden deja pasar las órdenes y no la conversación', () => {
  for (const orden of ['Ábreme Safari', 'crea una carpeta llamada tareas', 'Sube el volumen', 'busca el clima en Popayán', 'bórrame esa carpeta', 'quita el sonido']) {
    assert.equal(pareceOrden(orden), true, orden);
  }
  for (const charla of ['¿Cómo estás hoy?', 'Cuéntame un chiste', 'Creo que mañana llueve', '¿Qué opinas del fútbol?']) {
    assert.equal(pareceOrden(charla), false, charla);
  }
});

test('esAfirmacion solo acepta un sí claro', () => {
  for (const si of ['Sí', '¡Sí, por favor!', 'claro que sí', 'Dale', 'hazlo']) assert.equal(esAfirmacion(si), true, si);
  for (const no of ['No', 'mejor no', 'espera', 'sin duda no', 'silencio', 'claro que no', 'ok, no', 'sí, pero espera', 'dale, cancela', 'sí, nunca']) assert.equal(esAfirmacion(no), false, no);
  for (const si of ['sí, búscalo', 'claro', 'ok', 'Sí.']) assert.equal(esAfirmacion(si), true, si);
});

test('leerOrden valida lo que escribe el modelo', () => {
  assert.deepEqual(leerOrden('{"accion":"crear_carpeta","texto":" Tareas ","lugar":"documentos"}'), {
    accion: 'crear_carpeta', texto: 'Tareas', lugar: 'documentos',
  });
  assert.deepEqual(leerOrden('{"accion":"abrir_aplicacion","texto":"Safari"}'), {
    accion: 'abrir_aplicacion', texto: 'Safari', lugar: 'escritorio',
  });
  assert.equal(leerOrden('Claro: ```json\n{"accion":"abrir_carpeta","lugar":"luna"}\n```').lugar, 'escritorio');
  assert.deepEqual(leerOrden('{"accion":"bajar_volumen"}'), { accion: 'ajustar_volumen', texto: '', lugar: 'escritorio', volumen: 'bajar' });
  assert.equal(leerOrden('{"accion":"quitar_sonido"}').volumen, 'silenciar');
  assert.deepEqual(leerOrden('{"accion":"abrir_carpeta","texto":"Documentos","lugar":"escritorio"}'), { accion: 'abrir_carpeta', texto: '', lugar: 'documentos' });
  assert.equal(leerOrden('{"accion":"ninguna"}'), null);
  assert.equal(leerOrden('{"accion":"formatear_disco","texto":"x"}'), null);
  assert.equal(leerOrden('{"accion":"crear_carpeta"}'), null);
  assert.equal(leerOrden('{"accion":"ajustar_volumen","volumen":"subir"}'), null);
  assert.equal(leerOrden('no sé'), null);
  assert.equal(leerOrden('{"accion":'), null);
});

test('crear_carpeta crea la carpeta y avisa si ya existe', async () => {
  const orden = { accion: 'crear_carpeta', texto: 'Tareas', lugar: 'escritorio' };
  assert.deepEqual(await ejecutarOrden(orden), { hecho: true, frase: 'Listo, creé la carpeta Tareas en el escritorio.' });
  assert.ok(fs.statSync(path.join(casa, 'Desktop', 'Tareas')).isDirectory());
  assert.deepEqual(await ejecutarOrden(orden), { hecho: false, frase: 'Ya hay algo llamado Tareas en el escritorio.' });
});

test('crear_carpeta no sale de la carpeta elegida', async () => {
  const resultado = await ejecutarOrden({ accion: 'crear_carpeta', texto: '../../fuera', lugar: 'documentos' });
  assert.equal(resultado.hecho, false);
  assert.deepEqual(fs.readdirSync(casa).sort(), ['Desktop', 'Documents', 'Downloads']);

  await ejecutarOrden({ accion: 'crear_carpeta', texto: 'a/b', lugar: 'documentos' });
  assert.deepEqual(fs.readdirSync(path.join(casa, 'Documents')), ['a b']);
});

test('mover_a_papelera pregunta antes y no toca nada', async () => {
  fs.mkdirSync(path.join(casa, 'Downloads', 'Público viejo'));
  const resultado = await ejecutarOrden({ accion: 'mover_a_papelera', texto: 'publico viejo', lugar: 'descargas' });
  assert.equal(resultado.confirmar, '¿Muevo Público viejo de Descargas a la papelera? Di sí o no.');
  assert.equal(typeof resultado.alConfirmar, 'function');
  assert.ok(fs.existsSync(path.join(casa, 'Downloads', 'Público viejo')));

  const nada = await ejecutarOrden({ accion: 'mover_a_papelera', texto: 'no existe', lugar: 'descargas' });
  assert.deepEqual(nada, { hecho: false, frase: 'No encontré nada llamado no existe en Descargas.' });
});

// A root no lo detienen los permisos de la carpeta, así que no hay cómo provocar el caso.
test('sin permiso de macOS la acción lo explica en vez de fallar', { skip: process.getuid() === 0 }, async () => {
  fs.chmodSync(path.join(casa, 'Documents'), 0o500);
  const resultado = await ejecutarOrden({ accion: 'crear_carpeta', texto: 'Bloqueada', lugar: 'documentos' });
  fs.chmodSync(path.join(casa, 'Documents'), 0o700);
  assert.equal(resultado.hecho, false);
  assert.match(resultado.frase, /permiso/);
});

test('las órdenes de maqueta se entienden y no se confunden con la charla', () => {
  for (const orden of ['hazme una maqueta 3D de la foto del gato', 'haz un modelo 3D de una silla', 'convierte en 3D la foto perro', 'a la maqueta hazle la cabeza más grande']) {
    assert.equal(pareceOrden(orden), true, orden);
  }
  assert.deepEqual(leerOrden('{"accion":"crear_maqueta","texto":"gato"}'), { accion: 'crear_maqueta', texto: 'gato', lugar: null });
  assert.deepEqual(leerOrden('{"accion":"crear_maqueta","texto":"perro","lugar":"descargas"}'), { accion: 'crear_maqueta', texto: 'perro', lugar: 'descargas' });
  assert.equal(leerOrden('{"accion":"ajustar_maqueta","texto":"la cabeza más grande"}').texto, 'la cabeza más grande');
  assert.equal(leerOrden('{"accion":"crear_maqueta"}'), null);
  assert.equal(leerOrden('{"accion":"ajustar_maqueta","texto":" "}'), null);
  // Esta acción solo la origina una foto soltada en la ventana, nunca el modelo.
  assert.equal(leerOrden('{"accion":"maqueta_de_foto_soltada","texto":"x"}'), null);
});

test('pareceOrden reconoce mover archivos y escribir correos', () => {
  for (const orden of ['mueve el informe de descargas a documentos', 'Muévelo al escritorio', 'pasa la foto del viaje al escritorio', 'pásame ese archivo a la carpeta de fotos', 'traslada las notas a documentos', 'escríbele un correo a Juan', 'manda un mail a mamá', 'envía un email al profe', 'redacta un e-mail']) {
    assert.equal(pareceOrden(orden), true, orden);
  }
  for (const charla of ['¿Qué pasa hoy?', 'Pasa que estoy cansado', 'Pasa por mi casa mañana', 'Se me pasó la hora']) {
    assert.equal(pareceOrden(charla), false, charla);
  }
});

test('leerOrden valida mover_archivo: el origen es opcional y el destino obligatorio', () => {
  assert.deepEqual(leerOrden('{"accion":"mover_archivo","texto":"informe","lugar":"descargas","destino":"documentos"}'), {
    accion: 'mover_archivo', texto: 'informe', lugar: 'descargas', destino: 'documentos',
  });
  // Sin origen válido se busca en todas las carpetas, no en el escritorio.
  assert.deepEqual(leerOrden('{"accion":"mover_archivo","texto":"foto del viaje","destino":"escritorio"}'), {
    accion: 'mover_archivo', texto: 'foto del viaje', lugar: null, destino: 'escritorio',
  });
  assert.equal(leerOrden('{"accion":"mover_archivo","texto":"foto","lugar":"luna","destino":"escritorio"}').lugar, null);
  assert.equal(leerOrden('{"accion":"mover_archivo","texto":"foto","destino":"ninguno"}'), null);
  assert.equal(leerOrden('{"accion":"mover_archivo","texto":"foto","destino":"luna"}'), null);
  assert.equal(leerOrden('{"accion":"mover_archivo","texto":"foto"}'), null);
  assert.equal(leerOrden('{"accion":"mover_archivo","destino":"documentos"}'), null);
});

test('leerOrden valida escribir_correo: el texto es opcional', () => {
  const dictado = 'a juan arroba gmail punto com diciendo que mañana llego tarde';
  assert.equal(leerOrden(JSON.stringify({ accion: 'escribir_correo', texto: dictado })).texto, dictado);
  assert.equal(leerOrden('{"accion":"escribir_correo"}').texto, '');
});

test('el prompt del intérprete cambia con el sistema y no agrega envío directo de correo', () => {
  const mac = instrucciones('darwin');
  const win = instrucciones('win32');
  assert.match(mac, /asistente de escritorio en macOS/);
  assert.match(mac, /abre Safari -> \{"accion":"abrir_aplicacion","texto":"Safari"\}/);
  assert.doesNotMatch(mac, /Windows|Google Chrome/);
  assert.match(win, /asistente de escritorio en Windows/);
  assert.match(win, /abre Google Chrome -> \{"accion":"abrir_aplicacion","texto":"Google Chrome"\}/);
  assert.doesNotMatch(win, /macOS|Safari/);
  assert.doesNotMatch(win, /enviar_correo/);
  assert.equal(instrucciones(), instrucciones(process.platform));
});

test('esPedidoDeEnvio reconoce pedir que se envíe el borrador abierto', () => {
  for (const si of ['envíalo', 'Envíalo.', 'envía el correo', 'envíaselo', 'mándalo', 'manda el correo', 'ya puedes enviarlo', 'envíalo ya', 'sí, envíalo', 'Nube, envíalo', 'envíalo, por favor', 'por favor, mándalo', 'Nube, ya puedes enviarlo por favor', 'envía ese mensaje', 'ENVÍALO']) {
    assert.equal(esPedidoDeEnvio(si), true, si);
  }
});

test('esPedidoDeEnvio no confunde un correo nuevo, una negación ni otras frases', () => {
  for (const no of ['no lo envíes', 'no lo mandes', 'envía un correo a mamá', 'manda un mail con asunto reunión', 'qué envío', 'cancela el envío', 'envíalo mañana a las tres', 'envíalo, pero espera', 'quiero enviarlo después', 'el envío falló', 'envía el correo a juan', '', '   ', '¿lo envío?']) {
    assert.equal(esPedidoDeEnvio(no), false, no);
  }
});

test('atenderPedido atiende "envíalo" antes del intérprete y exige voz verificada en el pedido y en el sí', () => {
  const principal = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
  const cuerpo = principal.slice(principal.indexOf('async function atenderPedido'), principal.indexOf('async function atenderEnvio'));
  const envio = cuerpo.indexOf('esPedidoDeEnvio(pedido)');
  assert.ok(envio > 0, 'atenderPedido llama a esPedidoDeEnvio');
  assert.ok(envio < cuerpo.indexOf('tipoDePedidoDeIdentidad(pedido)'), 'antes de la identidad');
  assert.ok(envio < cuerpo.indexOf('pareceOrden(pedido)'), 'antes de pareceOrden');
  assert.ok(envio < cuerpo.indexOf('interpretar('), 'antes del intérprete');

  // El sí: la verificación estricta va antes de alConfirmar.
  const estricta = cuerpo.indexOf('pendiente.exigeVozVerificada && !vozVerificadaParaEnviar(origen)');
  assert.ok(estricta > 0, 'el sí revisa la voz verificada');
  assert.ok(estricta < cuerpo.indexOf('pendiente.alConfirmar()'), 'antes de confirmar');

  // El pedido: atenderEnvio mira correoPendiente y la voz antes de proponer nada.
  const resto = principal.slice(principal.indexOf('async function atenderEnvio'));
  const funcion = resto.slice(0, resto.indexOf('\n}\n'));
  assert.ok(funcion.indexOf('correoPendiente') >= 0);
  assert.ok(funcion.indexOf('vozVerificadaParaEnviar(origen)') < funcion.indexOf('proponerEnvio('), 'la voz se revisa antes de proponer');
  assert.match(funcion, /Date\.now\(\) >= correo\.vence/);

  // porConfirmar conserva la exigencia que trae el resultado.
  assert.match(principal, /exigeVozVerificada: resultado\.exigeVozVerificada === true/);
  // Un correo nuevo reemplaza al anterior; solo hay uno.
  assert.match(principal, /if \(resultado\.correoAbierto\) correoPendiente = \{ \.\.\.resultado\.correoAbierto, vence: Date\.now\(\) \+ VIGENCIA_DE_CORREO \};/);
  assert.match(principal, /VIGENCIA_DE_CORREO = 15 \* 60_000/);
});
