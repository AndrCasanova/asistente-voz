const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizarDireccion, esDireccionValida, buscarContacto, armarMailto, leerBorrador } = require('../src/main/correo');

test('normalizarDireccion convierte lo dictado en una dirección', () => {
  assert.equal(normalizarDireccion('juan arroba gmail punto com'), 'juan@gmail.com');
  assert.equal(normalizarDireccion('Juan.Perez @ Gmail.com'), 'juan.perez@gmail.com');
  assert.equal(normalizarDireccion('ana guion bajo lopez arroba correo punto edu punto co'), 'ana_lopez@correo.edu.co');
  assert.equal(normalizarDireccion('pedro guion gomez arroba x punto com.'), 'pedro-gomez@x.com');
});

test('esDireccionValida acepta direcciones normales y rechaza lo que cuela campos', () => {
  for (const buena of ['juan@gmail.com', 'ana_lopez+nube@correo.edu.co', 'a-b@x.io']) assert.equal(esDireccionValida(buena), true, buena);
  for (const mala of ['a@b.com?cc=x@y.com', 'a@b.com&bcc=x@y.com', 'a@b.com\nbcc: x@y.com', 'a@b.com,c@d.com', 'a b@c.com', 'a@@b.com', 'a@b@c.com', 'a@b', '"a"@b.com', "a'b@c.com", 'a@b.com#x', '', 'a@b..com', `${'a'.repeat(250)}@b.com`, null]) {
    assert.equal(esDireccionValida(mala), false, String(mala));
  }
});

test('buscarContacto compara sin tildes ni mayúsculas y solo devuelve direcciones válidas', () => {
  const contactos = { 'mamá': 'mama@casa.com', Papá: 'papa@casa.com', roto: 'no es correo' };
  assert.equal(buscarContacto('MAMA', contactos), 'mama@casa.com');
  assert.equal(buscarContacto('mi mamá', contactos), 'mama@casa.com');
  assert.equal(buscarContacto('papa', contactos), 'papa@casa.com');
  assert.equal(buscarContacto('roto', contactos), null);
  assert.equal(buscarContacto('Juan', contactos), null);
  assert.equal(buscarContacto('Juan', undefined), null);
});

test('armarMailto codifica asunto y cuerpo y acepta un borrador sin destinatario', () => {
  const { url, recortado } = armarMailto({ para: 'juan@gmail.com', asunto: 'Llego tarde mañana', cuerpo: 'Hola Juan,\nllego tarde & sin prisa.' });
  assert.equal(url, 'mailto:juan@gmail.com?subject=Llego%20tarde%20ma%C3%B1ana&body=Hola%20Juan%2C%0Allego%20tarde%20%26%20sin%20prisa.');
  assert.equal(recortado, false);
  assert.match(armarMailto({ para: '', asunto: 'Hola', cuerpo: 'x' }).url, /^mailto:\?subject=Hola&body=x$/);
  assert.throws(() => armarMailto({ para: 'a@b.com?cc=x@y.com', asunto: '', cuerpo: '' }), /no es válida/);
});

test('armarMailto recorta un cuerpo largo para que la URL quepa', () => {
  const largo = 'palabra '.repeat(600);
  const { url, recortado } = armarMailto({ para: 'a@b.com', asunto: 'Largo', cuerpo: largo });
  assert.equal(recortado, true);
  assert.ok(url.length <= 1800, String(url.length));
  assert.match(decodeURIComponent(url), /body=palabra palabra/);
  assert.equal(armarMailto({ para: '', asunto: 'x'.repeat(500), cuerpo: 'hola' }).recortado, false);
});

test('leerBorrador valida lo que escribe el modelo', () => {
  assert.deepEqual(leerBorrador('{"destinatario":" juan ","asunto":"Hola","cuerpo":"Texto"}'), { destinatario: 'juan', asunto: 'Hola', cuerpo: 'Texto' });
  assert.equal(leerBorrador('{"destinatario":"juan","asunto":"Hola","cuerpo":""}'), null);
  assert.equal(leerBorrador('no sé'), null);
  assert.equal(leerBorrador('{"cuerpo":'), null);
});

const { ejecutarOrden } = require('../src/main/acciones');

function correoCon(borrador, contactos = {}) {
  const abiertos = [];
  const entorno = {
    esperar: async () => {},
    redactarCorreo: async () => JSON.stringify(borrador),
    contactosDeCorreo: contactos,
    abrirCorreo: async (url) => abiertos.push(url),
  };
  return { abiertos, enviar: () => ejecutarOrden({ accion: 'escribir_correo', texto: 'dictado', lugar: 'escritorio' }, entorno) };
}

test('escribir_correo abre un borrador con la dirección dictada y no pide confirmación', async () => {
  const { abiertos, enviar } = correoCon({ destinatario: 'juan arroba gmail punto com', asunto: 'Llego tarde mañana', cuerpo: 'Hola Juan, mañana llego tarde.' });
  const resultado = await enviar();
  assert.deepEqual(resultado, { hecho: true, frase: "Te abrí un borrador para juan@gmail.com con el asunto 'Llego tarde mañana'. Revísalo y envíalo tú." });
  assert.equal(abiertos.length, 1);
  assert.match(abiertos[0], /^mailto:juan@gmail\.com\?subject=/);
});

test('escribir_correo busca el nombre en los contactos y, si no está, deja el destinatario vacío', async () => {
  const conocido = correoCon({ destinatario: 'Mamá', asunto: 'Hola', cuerpo: 'Cómo sigues?' }, { mama: 'mama@casa.com' });
  assert.match((await conocido.enviar()).frase, /para mama@casa\.com/);

  const desconocido = correoCon({ destinatario: 'Juan', asunto: 'Hola', cuerpo: 'Hola' });
  const resultado = await desconocido.enviar();
  assert.match(resultado.frase, /^No tengo el correo de Juan; lo dejé vacío\. Puedes agregarlo en config\.json, en correo\.contactos\./);
  assert.match(desconocido.abiertos[0], /^mailto:\?subject=Hola/);

  const sin = correoCon({ destinatario: '', asunto: 'Nota', cuerpo: 'Recordatorio' });
  assert.match((await sin.enviar()).frase, /^Te abrí un borrador sin destinatario/);
});

test('escribir_correo avisa si el modelo no devolvió un borrador y no abre nada', async () => {
  const { abiertos, enviar } = correoCon({ destinatario: 'x', asunto: 'y', cuerpo: '' });
  assert.equal((await enviar()).hecho, false);
  assert.deepEqual(abiertos, []);
});
