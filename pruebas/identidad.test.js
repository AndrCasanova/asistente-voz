const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  capacidades,
  armarInstrucciones,
  armarPresentacion,
  tipoDePedidoDeIdentidad,
  leerEstado,
  guardarEstado,
} = require('../src/main/identidad');

const base = { nombre: 'Nube', usuario: 'Andrés', personalidad: 'alegre y curiosa', plataforma: 'darwin', ahora: 'viernes' };

test('capacidades: Windows no incluye imágenes, aplicaciones ni volumen; macOS sí', () => {
  const win = capacidades('win32').join(' | ');
  assert.doesNotMatch(win, /imágenes|aplicaciones|volumen/);
  const mac = capacidades('darwin').join(' | ');
  assert.match(mac, /abrir aplicaciones/);
  assert.match(mac, /crear imágenes/);
  assert.match(mac, /cambiar el volumen/);
});

test('armarInstrucciones no empieza con "Eres" y dice el nombre en primera persona', () => {
  const texto = armarInstrucciones(base);
  assert.doesNotMatch(texto, /^Eres/);
  assert.match(texto, /Me llamo Nube/);
  assert.match(texto, /nunca le digas «eres Nube»/);
  assert.match(texto, /El usuario se llama Andrés/);
  assert.match(texto, /crear imágenes/);
  assert.doesNotMatch(armarInstrucciones({ ...base, plataforma: 'win32' }), /crear imágenes|abrir aplicaciones|cambiar el volumen/);
  assert.doesNotMatch(armarInstrucciones({ ...base, usuario: '' }), /El usuario se llama/);
});

test('armarInstrucciones pone lo estable antes que los recuerdos y la hora', () => {
  const texto = armarInstrucciones({ ...base, recuerdos: ['mi perro se llama Toby'] });
  const orden = ['Te llamas', 'El usuario se llama', 'en voz alta', 'como orden sabes', 'emoción entre corchetes', 'te pidió recordar', 'Ahora es'];
  const posiciones = orden.map((parte) => texto.indexOf(parte));
  assert.ok(posiciones.every((p) => p >= 0), posiciones.join());
  assert.deepEqual([...posiciones].sort((a, b) => a - b), posiciones);
});

test('armarInstrucciones pone la línea del perfil de fichas después de lo estable y antes de los recuerdos', () => {
  const perfilActivo = { nombre: 'Pizzería (ejemplo)', rol: 'asistente de una pizzería ficticia' };
  const texto = armarInstrucciones({ ...base, recuerdos: ['mi perro se llama Toby'], perfilActivo });
  const orden = ['Te llamas', 'como orden sabes', 'emoción entre corchetes', 'Tienes activas las fichas de «Pizzería (ejemplo)» (asistente de una pizzería ficticia).', 'te pidió recordar', 'Ahora es'];
  const posiciones = orden.map((parte) => texto.indexOf(parte));
  assert.ok(posiciones.every((p) => p >= 0), posiciones.join());
  assert.deepEqual([...posiciones].sort((a, b) => a - b), posiciones);
  assert.match(texto, /no te paso fichas, di que no tienes ese dato; no lo inventes\./);
  // Sin perfil activo no queda rastro, y el comienzo no cambia.
  const sin = armarInstrucciones({ ...base, recuerdos: ['mi perro se llama Toby'] });
  assert.doesNotMatch(sin, /fichas/);
  assert.equal(texto.slice(0, texto.indexOf('Tienes activas')), sin.slice(0, texto.indexOf('Tienes activas')));
  assert.match(armarInstrucciones({ ...base, perfilActivo: { nombre: 'X', rol: '' } }), /fichas de «X»\. Si te preguntan/);
});

test('con recuerdos distintos el comienzo es idéntico', () => {
  const uno = armarInstrucciones({ ...base, recuerdos: ['a'] });
  const dos = armarInstrucciones({ ...base, recuerdos: ['b', 'c'], ahora: 'sábado' });
  const sin = armarInstrucciones(base);
  const comun = (x) => x.slice(0, x.indexOf('El usuario te pidió') >= 0 ? x.indexOf('El usuario te pidió') : x.indexOf('Ahora es'));
  assert.equal(comun(uno), comun(dos));
  assert.equal(comun(uno), comun(sin));
});

test('armarPresentacion según usuario, huella y texto propio', () => {
  const conTodo = armarPresentacion({ nombre: 'Nube', usuario: 'Andrés', plataforma: 'darwin', frase: 'nube', hayHuella: true });
  assert.match(conTodo, /^¡Hola, Andrés! Soy Nube, tu compañera de escritorio\./);
  assert.match(conTodo, /también abro aplicaciones, creo imágenes y cambio el volumen\./);
  assert.match(conTodo, /di «Nube» y lo que necesites/);
  assert.doesNotMatch(conTodo, /Mi voz/);

  const sinUsuario = armarPresentacion({ nombre: 'Nube', plataforma: 'win32', frase: 'nube', hayHuella: false });
  assert.match(sinUsuario, /^¡Hola! Soy Nube/);
  assert.doesNotMatch(sinUsuario, /también|imágenes|volumen/);
  assert.match(sinUsuario, /Antes, toca el botón «Mi voz»/);

  assert.equal(armarPresentacion({ nombre: 'Nube', personalizada: 'Hola, soy yo.', hayHuella: false }), 'Hola, soy yo.');
  assert.match(armarPresentacion({ nombre: 'Nube', personalizada: '  ', hayHuella: true, plataforma: 'darwin' }), /Soy Nube/);
});

test('tipoDePedidoDeIdentidad reconoce las preguntas de identidad', () => {
  const nombre = ['¿Cómo te llamas?', 'cual es tu nombre', 'Hola Nube, ¿cómo te llamas?', 'dime tu nombre', 'tu nombre', '¿Quién eres tú?', 'oye nube cómo te llamas por favor'];
  for (const texto of nombre) assert.equal(tipoDePedidoDeIdentidad(texto), 'nombre', texto);
  const presentacion = ['Preséntate', 'presentate nube', '¿Quién eres?', '¿Qué puedes hacer?', 'hola nube, ¿qué puedes hacer?', 'qué sabes hacer', 'para qué sirves', 'Cuéntame de ti', 'háblame de ti', '¿Qué eres?', 'oye, ¿puedes presentarte?'];
  for (const texto of presentacion) assert.equal(tipoDePedidoDeIdentidad(texto), 'presentacion', texto);
});

test('tipoDePedidoDeIdentidad no confunde órdenes ni preguntas concretas', () => {
  const otros = [
    '¿Qué haces con los archivos de descargas?',
    '¿Qué haces?',
    'qué puedes hacer con esta foto',
    'mi nombre es Ana',
    '¿cómo te llamas con tus amigos?',
    'abre la carpeta de nombres',
    'quién eres tú para decirme eso',
    'cuéntame de tu día',
    'hola, ¿cómo estás?',
    'cuéntame un chiste',
    '',
    undefined,
  ];
  for (const texto of otros) assert.equal(tipoDePedidoDeIdentidad(texto), null, String(texto));
});

test('estado.json se guarda de forma atómica y con modo 0600', () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'estado-'));
  const ruta = path.join(carpeta, 'datos', 'estado.json');
  assert.deepEqual(leerEstado(ruta), {});
  guardarEstado(ruta, { presentada: true });
  assert.equal(leerEstado(ruta).presentada, true);
  assert.deepEqual(fs.readdirSync(path.dirname(ruta)), ['estado.json']);
  if (process.platform !== 'win32') assert.equal(fs.statSync(ruta).mode & 0o777, 0o600);
  fs.writeFileSync(ruta, 'no es json');
  assert.deepEqual(leerEstado(ruta), {});
});

test('main.js revisa la identidad antes de decidir si el pedido es una orden', () => {
  const principal = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
  const inicio = principal.indexOf('async function atenderPedido');
  const cuerpo = principal.slice(inicio, principal.indexOf('// Fuera de una conversación'));
  const identidad = cuerpo.indexOf('tipoDePedidoDeIdentidad(pedido)');
  assert.ok(identidad > 0);
  assert.ok(identidad < cuerpo.indexOf('pareceOrden(pedido)'));
  assert.ok(cuerpo.indexOf('porConfirmar') < identidad);
});
