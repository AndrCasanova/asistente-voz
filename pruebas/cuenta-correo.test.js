const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { crearAlmacen } = require('../src/main/cuenta-correo');

const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'correo-'));
const ruta = path.join(carpeta, 'datos', 'correo.json');

// Un cifrador de mentira: invierte los bytes, para comprobar que lo guardado no es la clave.
const cifradorFalso = (disponible = true) => ({
  disponible: () => disponible,
  cifrar: (texto) => Buffer.from(texto, 'utf8').reverse(),
  descifrar: (datos) => Buffer.from(datos).reverse().toString('utf8'),
});

test('sin cifrador disponible no guarda nada y lo dice', () => {
  const almacen = crearAlmacen(ruta, cifradorFalso(false));
  assert.throws(() => almacen.guardarCuenta('yo@gmail.com', 'abcdefghijklmnop'), /No puedo cifrar la contraseña en este equipo; no la guardé/);
  assert.equal(fs.existsSync(ruta), false);
  assert.equal(almacen.leerCuenta(), null);
});

test('la clave se valida: 16 letras, sin espacios, y no la contraseña normal', () => {
  const almacen = crearAlmacen(ruta, cifradorFalso());
  for (const mala of ['', 'abc', 'abcdefghijklmno', 'abcdefghijklmnopq', 'abcdefghijklmno1', 'MiContraseña123456', 'abcd-efgh-ijkl-mnop', null, 42]) {
    assert.throws(() => almacen.guardarCuenta('yo@gmail.com', mala), /Debe ser la contraseña de aplicación de 16 letras, no tu contraseña normal/, String(mala));
  }
  for (const mala of ['', 'sin arroba', 'a@b', 'a@b.com,c@d.com', 'a@b.com\nx', null]) {
    assert.throws(() => almacen.guardarCuenta(mala, 'abcdefghijklmnop'), /dirección de correo válida/, String(mala));
  }
  assert.equal(fs.existsSync(ruta), false);
});

test('guarda la clave cifrada con modo 0600, leerCuenta no la devuelve y obtenerClave la descifra', () => {
  const almacen = crearAlmacen(ruta, cifradorFalso());
  const respuesta = almacen.guardarCuenta(' yo@gmail.com ', 'abcd efgh ijkl mnop');
  assert.deepEqual(respuesta, { usuario: 'yo@gmail.com', aviso: null });

  const texto = fs.readFileSync(ruta, 'utf8');
  assert.doesNotMatch(texto, /abcdefghijklmnop|ponmlkjihgfedcba/);
  const guardado = JSON.parse(texto);
  assert.deepEqual(Object.keys(guardado).sort(), ['clave', 'usuario', 'version']);
  assert.equal(guardado.version, 1);
  assert.equal(Buffer.from(guardado.clave, 'base64').toString(), 'ponmlkjihgfedcba');
  assert.equal(fs.statSync(ruta).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(path.dirname(ruta)), ['correo.json'], 'no quedan temporales');

  assert.deepEqual(almacen.leerCuenta(), { usuario: 'yo@gmail.com' });
  assert.equal(JSON.stringify(almacen.leerCuenta()).includes('abcd'), false);
  assert.equal(almacen.obtenerClave(), 'abcdefghijklmnop');
});

test('una dirección que no es de Gmail se acepta con aviso', () => {
  const almacen = crearAlmacen(ruta, cifradorFalso());
  assert.equal(almacen.guardarCuenta('ana@googlemail.com', 'abcdefghijklmnop').aviso, null);
  const { aviso } = almacen.guardarCuenta('ana@empresa.co', 'abcdefghijklmnop');
  assert.match(aviso, /Workspace/);
  assert.deepEqual(almacen.leerCuenta(), { usuario: 'ana@empresa.co' });
});

test('obtenerClave falla con mensajes claros y sin revelar nada', () => {
  const almacen = crearAlmacen(ruta, cifradorFalso());
  almacen.guardarCuenta('yo@gmail.com', 'abcdefghijklmnop');
  assert.throws(() => crearAlmacen(ruta, cifradorFalso(false)).obtenerClave(), /No puedo descifrar/);
  const roto = { ...cifradorFalso(), descifrar: () => { throw new Error('clave abcdefghijklmnop corrupta'); } };
  const error = (() => { try { crearAlmacen(ruta, roto).obtenerClave(); } catch (e) { return e; } })();
  assert.match(error.message, /No pude descifrar la contraseña guardada/);
  assert.doesNotMatch(error.message, /abcdefghijklmnop/);
});

test('borrarCuenta quita solo correo.json y es idempotente', () => {
  const almacen = crearAlmacen(ruta, cifradorFalso());
  almacen.guardarCuenta('yo@gmail.com', 'abcdefghijklmnop');
  almacen.borrarCuenta();
  almacen.borrarCuenta();
  assert.equal(almacen.leerCuenta(), null);
  assert.throws(() => almacen.obtenerClave(), /Todavía no configuraste tu Gmail/);
  assert.equal(fs.existsSync(path.dirname(ruta)), true);
});

test('un correo.json dañado cuenta como sin cuenta', () => {
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  for (const contenido of ['no es json', '{"version":2,"usuario":"a@b.com","clave":"x"}', '{"version":1}', '[]']) {
    fs.writeFileSync(ruta, contenido);
    assert.equal(crearAlmacen(ruta, cifradorFalso()).leerCuenta(), null, contenido);
  }
});
