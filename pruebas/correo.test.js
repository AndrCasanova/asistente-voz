const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizarDireccion, esDireccionValida, buscarContacto, armarMailto, armarEnlaceDeGmail, destinoDeCorreo, leerBorrador, leerPartes, limpiarAsunto, limpiarDestinatario } = require('../src/main/correo');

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

const fs = require('node:fs');
const path = require('node:path');
const { ejecutarOrden } = require('../src/main/acciones');
const { olvidarDeteccion } = require('../src/main/envio-de-correo');
const { esCancelacion, pareceOrden, leerOrden } = require('../src/main/ordenes');

// Entorno simulado: extraer devuelve lo indicado y redactar arma un cuerpo
// predecible con los datos que recibió.
// Por omisión simula un Mac donde Outlook no se automatiza: el correo se abre con
// mailto y nada llama a osascript. Cada prueba de otro servicio da su `ejecutar`.
function correoCon({ partes = {}, contactos = {}, borrador, extra = {}, ejecutar } = {}) {
  olvidarDeteccion();
  const llamadas = [];
  const abiertos = [];
  const enlaces = [];
  const redactados = [];
  const preguntas = [];
  const entorno = {
    esperar: async () => {},
    extraerPartesDeCorreo: async () => JSON.stringify({ destinatario: '', asunto: '', contenido: '', ...partes }),
    redactarCorreo: async (datos) => {
      redactados.push(datos);
      if (borrador) return JSON.stringify(borrador);
      return JSON.stringify({ destinatario: '', asunto: datos.asunto || 'Asunto propuesto', cuerpo: `Hola ${datos.nombre || ''}\n${datos.contenido}\nUsuario` });
    },
    contactosDeCorreo: contactos,
    abrirCorreo: async (url) => abiertos.push(url),
    abrirEnlace: async (url) => enlaces.push(url),
    plataforma: 'darwin',
    correoAbrirCon: 'outlook',
    ejecutar: async (programa, argumentos, opciones) => {
      llamadas.push({ programa, argumentos, opciones });
      if (!ejecutar) throw new Error('no hay ejecutar en esta prueba');
      return ejecutar(programa, argumentos, opciones);
    },
    ...extra,
  };
  // Responde cada pregunta con el siguiente dicho y devuelve el resultado final.
  async function conversar(...respuestas) {
    let resultado = await ejecutarOrden({ accion: 'escribir_correo', texto: 'dictado', lugar: 'escritorio' }, entorno);
    while (resultado.preguntar) {
      preguntas.push(resultado.preguntar);
      assert.ok(respuestas.length, `faltó una respuesta para: ${resultado.preguntar}`);
      resultado = await resultado.alResponder(respuestas.shift());
    }
    assert.equal(respuestas.length, 0, 'sobraron respuestas');
    return resultado;
  }
  return { abiertos, enlaces, redactados, preguntas, llamadas, conversar };
}

const datosDe = (url) => {
  const [, para, asunto, cuerpo] = url.match(/^mailto:([^?]*)\?subject=([^&]*)&body=(.*)$/);
  return { para, asunto: decodeURIComponent(asunto), cuerpo: decodeURIComponent(cuerpo) };
};

test('leerPartes siempre devuelve las tres partes', () => {
  assert.deepEqual(leerPartes('{"destinatario":" Juan ","asunto":"","contenido":"hola"}'), { destinatario: 'Juan', asunto: '', contenido: 'hola' });
  assert.deepEqual(leerPartes('basura'), { destinatario: '', asunto: '', contenido: '' });
  assert.deepEqual(leerPartes('{"destinatario":3}'), { destinatario: '', asunto: '', contenido: '' });
});

test('limpiarAsunto y limpiarDestinatario ordenan lo que se dijo', () => {
  assert.equal(limpiarAsunto('el asunto es «reunión del lunes»'), 'Reunión del lunes');
  assert.equal(limpiarAsunto('Asunto: "nota"'), 'Nota');
  assert.equal(limpiarAsunto('  reunión\n del   lunes. '), 'Reunión del lunes');
  assert.equal(limpiarAsunto('x'.repeat(300)).length, 120);
  for (const nada of ['sin asunto', 'Ninguno', 'no sé', 'No sé.']) assert.equal(limpiarAsunto(nada), '', nada);
  assert.equal(limpiarDestinatario('es para mi mamá'), 'mamá');
  assert.equal(limpiarDestinatario('a mi mamá.'), 'mamá');
  assert.equal(limpiarDestinatario('se lo mando a Juan'), 'Juan');
  assert.equal(limpiarDestinatario('para juan arroba gmail punto com'), 'juan arroba gmail punto com');
});

test('escribir_correo con destinatario, asunto y contenido no pregunta nada', async () => {
  const c = correoCon({ partes: { destinatario: 'juan arroba gmail punto com', asunto: 'reunión del lunes', contenido: 'mañana llego tarde' } });
  const resultado = await c.conversar();
  assert.deepEqual(c.preguntas, []);
  assert.equal(resultado.hecho, true);
  assert.equal(resultado.frase, 'Listo, te abrí el correo para juan@gmail.com con el asunto «Reunión del lunes». Revísalo en tu app de correo y envíalo desde ahí.');
  assert.equal(c.abiertos.length, 1);
  const abierto = datosDe(c.abiertos[0]);
  assert.equal(abierto.para, 'juan@gmail.com');
  assert.equal(abierto.asunto, 'Reunión del lunes');
  assert.match(abierto.cuerpo, /mañana llego tarde/);
  assert.deepEqual(c.redactados[0], { contenido: 'mañana llego tarde', asunto: 'Reunión del lunes', nombre: '' });
});

test('escribir_correo vacío pregunta para, asunto y contenido en ese orden y abre el correo', async () => {
  const c = correoCon();
  const resultado = await c.conversar('a juan arroba gmail punto com', 'reunión del lunes', 'que la reunión se mueve a las tres');
  assert.deepEqual(c.preguntas, ['¿A quién va el correo?', '¿Cuál es el asunto?', '¿Qué quieres decir en el correo?']);
  assert.match(resultado.frase, /^Listo, te abrí el correo para juan@gmail\.com con el asunto «Reunión del lunes»/);
  const abierto = datosDe(c.abiertos[0]);
  assert.equal(abierto.para, 'juan@gmail.com');
  assert.match(abierto.cuerpo, /se mueve a las tres/);
});

test('solo pregunta lo que falta', async () => {
  const c = correoCon({ partes: { destinatario: 'juan arroba gmail punto com', contenido: 'hola' } });
  await c.conversar('mi asunto');
  assert.deepEqual(c.preguntas, ['¿Cuál es el asunto?']);
});

test('un contacto desconocido da un segundo intento y luego sigue sin destinatario', async () => {
  const c = correoCon({ partes: { asunto: 'Hola', contenido: 'qué tal' } });
  const resultado = await c.conversar('Juan', 'Pedro');
  assert.equal(c.preguntas[0], '¿A quién va el correo?');
  assert.equal(c.preguntas[1], 'No tengo el correo de Juan. Dímelo como juan arroba gmail punto com, o agrégalo en contactos en config.json.');
  assert.equal(c.preguntas.length, 2);
  assert.match(resultado.frase, /sin destinatario/);
  assert.match(resultado.frase, /Lo dejé sin destinatario; complétalo en el correo\./);
  assert.equal(datosDe(c.abiertos[0]).para, '');
});

test('el segundo intento puede acertar con una dirección dictada', async () => {
  const c = correoCon({ partes: { destinatario: 'Juan', asunto: 'Hola', contenido: 'qué tal' } });
  const resultado = await c.conversar('es para juan arroba gmail punto com');
  assert.match(c.preguntas[0], /^No tengo el correo de Juan\./);
  assert.match(resultado.frase, /para juan@gmail\.com/);
  assert.doesNotMatch(resultado.frase, /sin destinatario/);
});

test('"a mi mamá" se resuelve con los contactos y el saludo lleva su nombre', async () => {
  const c = correoCon({ contactos: { 'mamá': 'mama@casa.com' }, partes: { asunto: 'Hola', contenido: 'cómo sigues' } });
  const resultado = await c.conversar('a mi mamá');
  assert.match(resultado.frase, /para Mamá con el asunto «Hola»/);
  assert.equal(datosDe(c.abiertos[0]).para, 'mama@casa.com');
  assert.equal(c.redactados[0].nombre, 'Mamá');
});

test('"sin asunto" deja que la redacción proponga el asunto', async () => {
  const c = correoCon({ partes: { destinatario: 'juan arroba gmail punto com', contenido: 'hola' } });
  const resultado = await c.conversar('sin asunto');
  assert.equal(c.redactados[0].asunto, '');
  assert.match(resultado.frase, /con el asunto «Asunto propuesto»/);
  assert.equal(datosDe(c.abiertos[0]).asunto, 'Asunto propuesto');
});

test('contenido vacío se repregunta una vez y luego se renuncia sin abrir nada', async () => {
  const c = correoCon({ partes: { destinatario: 'juan arroba gmail punto com', asunto: 'Hola' } });
  const resultado = await c.conversar('', '  ');
  assert.equal(c.preguntas.length, 2);
  assert.equal(resultado.hecho, false);
  assert.deepEqual(c.abiertos, []);
});

test('avisa si el cuerpo quedó recortado y si el modelo no devolvió un correo', async () => {
  const largo = correoCon({ partes: { destinatario: 'a@b.com', asunto: 'x', contenido: 'y' }, borrador: { destinatario: '', asunto: 'x', cuerpo: 'palabra '.repeat(600) } });
  assert.match((await largo.conversar()).frase, /quedó recortado\.$/);
  const roto = correoCon({ partes: { destinatario: 'a@b.com', asunto: 'x', contenido: 'y' }, borrador: { destinatario: '', asunto: 'x', cuerpo: '' } });
  assert.equal((await roto.conversar()).hecho, false);
  assert.deepEqual(roto.abiertos, []);
});

test('escribir_correo puede venir sin texto y el intérprete reconoce mandar o enviar un correo', () => {
  assert.deepEqual(leerOrden('{"accion":"escribir_correo"}'), { accion: 'escribir_correo', texto: '', lugar: 'escritorio' });
  for (const frase of ['quiero mandar un correo', 'enviar un correo a mamá', 'mandar un mail', 'voy a escribir un correo', 'Manda un email con asunto reunión']) {
    assert.equal(pareceOrden(frase), true, frase);
  }
});

test('esCancelacion reconoce cancelar solo si la frase es eso', () => {
  for (const si of ['cancela', 'Cancelar', 'cancélalo', 'olvídalo', 'olvida eso', 'déjalo', 'no importa', 'Ya no.', 'nada', 'Nube, cancela por favor', 'no, déjalo']) {
    assert.equal(esCancelacion(si), true, si);
  }
  for (const no of ['no dice nada importante', 'el primero', 'cancela la reunión del lunes', 'ya no sé', 'nada más que decir hoy', 'juan arroba gmail punto com', '']) {
    assert.equal(esCancelacion(no), false, no);
  }
});

test('atenderPedido revisa la cancelación antes de llamar a alResponder', () => {
  const principal = fs.readFileSync(path.join(__dirname, '..', 'src/main/main.js'), 'utf8');
  const cuerpo = principal.slice(principal.indexOf('async function atenderPedido'));
  const cancelacion = cuerpo.indexOf('esCancelacion(pedido)');
  assert.ok(cancelacion > 0, 'atenderPedido llama a esCancelacion');
  assert.ok(cancelacion < cuerpo.indexOf('pendiente.alResponder(pedido)'), 'la cancelación va antes de alResponder');
  assert.match(cuerpo.slice(cancelacion, cancelacion + 160), /Vale, lo dejo como está\./);
});

test('armarEnlaceDeGmail codifica los tres campos y acepta un borrador sin destinatario', () => {
  const { url, recortado } = armarEnlaceDeGmail({ para: 'juan@gmail.com', asunto: 'Llego tarde mañana', cuerpo: 'Hola Juan,\nllego tarde & sin prisa.' });
  assert.equal(url, 'https://mail.google.com/mail/?view=cm&fs=1&to=juan%40gmail.com&su=Llego%20tarde%20ma%C3%B1ana&body=Hola%20Juan%2C%0Allego%20tarde%20%26%20sin%20prisa.');
  assert.equal(recortado, false);
  assert.match(armarEnlaceDeGmail({ asunto: 'Hola', cuerpo: 'x' }).url, /&to=&su=Hola&body=x$/);
});

test('armarEnlaceDeGmail recorta el cuerpo y rechaza direcciones que cuelan campos', () => {
  const { url, recortado } = armarEnlaceDeGmail({ para: 'a@b.com', asunto: 'Largo', cuerpo: 'palabra '.repeat(600) });
  assert.equal(recortado, true);
  assert.ok(url.length <= 1800, String(url.length));
  assert.match(decodeURIComponent(url), /body=palabra palabra/);
  for (const mala of ['a@b.com&bcc=x@y.com', 'a@b.com?cc=x@y.com', 'no es correo', 'a@b.com\nbcc: x@y.com']) {
    assert.throws(() => armarEnlaceDeGmail({ para: mala, asunto: 'x', cuerpo: 'y' }), /no es válida/, mala);
  }
});

test('destinoDeCorreo: auto es Gmail en Windows y la app en lo demás; app y gmail se respetan', () => {
  assert.equal(destinoDeCorreo('auto', 'win32'), 'gmail');
  assert.equal(destinoDeCorreo(undefined, 'win32'), 'gmail');
  assert.equal(destinoDeCorreo('auto', 'darwin'), 'app');
  assert.equal(destinoDeCorreo(undefined, 'linux'), 'app');
  assert.equal(destinoDeCorreo('gmail', 'darwin'), 'gmail');
  assert.equal(destinoDeCorreo('app', 'win32'), 'app');
  assert.equal(destinoDeCorreo('otra cosa', 'win32'), 'gmail');
});

const completo = { destinatario: 'juan arroba gmail punto com', asunto: 'Reunión del lunes', contenido: 'se mueve a las tres' };

// Mail con una cuenta: la primera llamada cuenta cuentas y la segunda abre el borrador.
const conMail = (id = '42') => async (programa, argumentos) => ({ stdout: argumentos[0] === '-e' ? '1\n' : `${id}\n` });
const sinReg = async () => {
  throw new Error('reg: no existe');
};

test('en Windows con "auto" y sin Outlook abre Gmail con para, asunto y cuerpo codificados', async () => {
  const c = correoCon({ partes: completo, ejecutar: sinReg, extra: { plataforma: 'win32', correoAbrirCon: 'auto' } });
  const resultado = await c.conversar();
  assert.deepEqual(c.abiertos, []);
  assert.equal(c.enlaces.length, 1);
  const url = new URL(c.enlaces[0]);
  assert.equal(url.origin + url.pathname, 'https://mail.google.com/mail/');
  assert.equal(url.searchParams.get('view'), 'cm');
  assert.equal(url.searchParams.get('to'), 'juan@gmail.com');
  assert.equal(url.searchParams.get('su'), 'Reunión del lunes');
  assert.match(url.searchParams.get('body'), /se mueve a las tres/);
  assert.equal(resultado.frase, 'Listo, te abrí el correo para juan@gmail.com con el asunto «Reunión del lunes» en Gmail. Edítalo si quieres y, cuando esté listo, di «Nube, envíalo».');
  assert.equal(resultado.correoAbierto.servicio, 'gmail');
  assert.match(resultado.correoAbierto.referencia, /^\d+$/);
});

test('sin config.correo (undefined) también elige según el sistema', async () => {
  const win = correoCon({ partes: completo, ejecutar: sinReg, extra: { plataforma: 'win32', correoAbrirCon: undefined } });
  assert.equal((await win.conversar()).correoAbierto.servicio, 'gmail');
  const mac = correoCon({ partes: completo, ejecutar: conMail(), extra: { plataforma: 'darwin', correoAbrirCon: undefined } });
  assert.equal((await mac.conversar()).correoAbierto.servicio, 'mail');
});

test('terminar() devuelve correoAbierto con lo que hace falta para enviarlo después', async () => {
  const c = correoCon({ partes: completo, ejecutar: conMail('7'), extra: { correoAbrirCon: 'auto' } });
  const resultado = await c.conversar();
  assert.deepEqual(c.enlaces, []);
  assert.deepEqual(resultado.correoAbierto, { servicio: 'mail', referencia: '7', para: 'juan@gmail.com', nombre: '', asunto: 'Reunión del lunes' });
  assert.match(resultado.frase, /en Mail\. Edítalo si quieres y, cuando esté listo, di «Nube, envíalo»\.$/);
  const abrir = c.llamadas[1];
  assert.equal(abrir.programa, '/usr/bin/osascript');
  assert.match(abrir.argumentos[0], /correo-mail-abrir\.applescript$/);
  assert.deepEqual(abrir.argumentos.slice(1, 3), ['juan@gmail.com', 'Reunión del lunes']);
  assert.match(abrir.argumentos[3], /se mueve a las tres/);
});

test('si abrir en Mail falla cae a Gmail y lo dice', async () => {
  const ejecutar = async (programa, argumentos) => {
    if (argumentos[0] === '-e') return { stdout: '1\n' };
    throw Object.assign(new Error('falló'), { stderr: 'execution error: Not authorized to send Apple events to Mail. (-1743)' });
  };
  const c = correoCon({ partes: completo, ejecutar, extra: { correoAbrirCon: 'auto' } });
  const resultado = await c.conversar();
  assert.equal(c.enlaces.length, 1);
  assert.equal(resultado.correoAbierto.servicio, 'gmail');
  assert.match(resultado.frase, /^No pude abrirlo en Mail \(macOS no me dejó controlar Mail\. Actívalo en Ajustes del Sistema, Privacidad y seguridad, Automatización\); lo abrí en Gmail\. Listo, te abrí el correo para juan@gmail\.com .* en Gmail\./);
});

test('si abrir en Outlook falla cae a Gmail; si funciona guarda un id aleatorio', async () => {
  const roto = correoCon({
    partes: completo,
    ejecutar: async (programa) => {
      if (programa.endsWith('reg.exe')) return { stdout: '' };
      throw new Error('Outlook no responde');
    },
    extra: { plataforma: 'win32', correoAbrirCon: 'auto' },
  });
  const caido = await roto.conversar();
  assert.equal(caido.correoAbierto.servicio, 'gmail');
  assert.match(caido.frase, /^No pude abrirlo en Outlook; lo abrí en Gmail\./);

  const bueno = correoCon({ partes: completo, ejecutar: async () => ({ stdout: '' }), extra: { plataforma: 'win32', correoAbrirCon: 'auto' } });
  const abierto = await bueno.conversar();
  assert.equal(abierto.correoAbierto.servicio, 'outlook');
  assert.match(abierto.correoAbierto.referencia, /^[0-9a-f-]{36}$/);
  assert.equal(bueno.llamadas[1].opciones.env.NUBE_ID, abierto.correoAbierto.referencia);
  assert.equal(bueno.llamadas[1].opciones.env.NUBE_PARA, 'juan@gmail.com');
  assert.deepEqual(bueno.enlaces, []);
});

test('en Mac sin cuenta en Mail y con "outlook" o "app": Gmail y mailto', async () => {
  const sinCuenta = correoCon({ partes: completo, ejecutar: async () => ({ stdout: '0\n' }), extra: { correoAbrirCon: 'auto' } });
  assert.equal((await sinCuenta.conversar()).correoAbierto.servicio, 'gmail');
  const outlook = correoCon({ partes: completo, extra: { correoAbrirCon: 'outlook' } });
  const resultado = await outlook.conversar();
  assert.equal(resultado.correoAbierto.servicio, 'mailto');
  assert.equal(datosDe(outlook.abiertos[0]).para, 'juan@gmail.com');
  assert.match(resultado.frase, /Revísalo en tu app de correo y envíalo desde ahí\.$/);
});

test('"gmail" forzado en Mac abre Gmail y "app" en Windows sin Outlook usa mailto', async () => {
  const mac = correoCon({ partes: completo, extra: { plataforma: 'darwin', correoAbrirCon: 'gmail' } });
  await mac.conversar();
  assert.equal(mac.enlaces.length, 1);
  assert.deepEqual(mac.abiertos, []);
  assert.deepEqual(mac.llamadas, []);
  const win = correoCon({ partes: completo, ejecutar: sinReg, extra: { plataforma: 'win32', correoAbrirCon: 'app' } });
  await win.conversar();
  assert.equal(win.abiertos.length, 1);
  assert.deepEqual(win.enlaces, []);
});

test('en Gmail el cuerpo largo se recorta; sin destinatario se avisa y no se ofrece enviarlo', async () => {
  const c = correoCon({
    partes: { asunto: 'Hola', contenido: 'x' },
    contactos: {},
    borrador: { destinatario: '', asunto: 'Hola', cuerpo: 'palabra '.repeat(600) },
    extra: { plataforma: 'win32', correoAbrirCon: 'gmail' },
  });
  const resultado = await c.conversar('Juan', 'Pedro');
  assert.ok(c.enlaces[0].length <= 1800);
  assert.match(resultado.frase, /sin destinatario/);
  assert.match(resultado.frase, /Lo dejé sin destinatario; complétalo en el correo\./);
  assert.match(resultado.frase, /quedó recortado\.$/);
  assert.doesNotMatch(resultado.frase, /envíalo/);
  assert.equal(resultado.correoAbierto.para, '');
  assert.equal(new URL(c.enlaces[0]).searchParams.get('to'), '');
});

test('el asunto que propone el modelo se acota a 120 caracteres y nunca queda vacío', async () => {
  const largo = correoCon({ partes: { destinatario: 'a@b.com', contenido: 'y', asunto: '' }, borrador: { destinatario: '', asunto: `${'a'.repeat(200)}\nlínea`, cuerpo: 'hola' }, ejecutar: conMail(), extra: { correoAbrirCon: 'auto' } });
  const resultado = await largo.conversar('sin asunto');
  assert.equal(resultado.correoAbierto.asunto.length, 120);
  const vacio = correoCon({ partes: { destinatario: 'a@b.com', contenido: 'y' }, borrador: { destinatario: '', asunto: '', cuerpo: 'hola' } });
  assert.equal((await vacio.conversar('sin asunto')).correoAbierto.asunto, 'Sin asunto');
});
