const test = require('node:test');
const assert = require('node:assert/strict');
const { Duplex } = require('node:stream');

const {
  SMTP,
  IMAP,
  conectar,
  armarMensaje,
  rellenarPuntos,
  enviarCorreo,
  listarRecientes,
  leerCorreo,
  probarConexion,
  limpiarParaMostrar,
  nombreVisible,
  leerMensaje,
  decodificarPalabras,
  htmlATexto,
  validarCorreo,
} = require('../src/main/gmail');

const CLAVE = 'abcdefghijklmnop';
const CUENTA = { usuario: 'yo@gmail.com', clave: 'abcd efgh ijkl mnop' };
const FECHA = new Date('2026-12-04T15:30:00Z');

// Un socket falso: lo que el programa escribe llega a `alRecibir`, y lo que ese
// devuelve con `decir` llega al programa como si lo mandara el servidor.
function socketFalso(alRecibir) {
  const pedido = [];
  const socket = new Duplex({
    read() {},
    write(trozo, _codificacion, listo) {
      pedido.push(trozo);
      alRecibir(trozo);
      listo();
    },
  });
  const decir = (texto) => setImmediate(() => socket.push(Buffer.isBuffer(texto) ? texto : Buffer.from(texto, 'latin1')));
  return { socket, decir, pedido };
}

function servidorSmtp({ auth = 'ok', rcpt = 'ok', cortarDespuesDelPunto = false, final = '250 2.0.0 OK' } = {}) {
  const comandos = [];
  const estado = { datos: null, opciones: null };
  let buffer = '';
  let enDatos = false;
  const falso = socketFalso((trozo) => {
    buffer += trozo.toString('latin1');
    for (;;) {
      if (enDatos) {
        const fin = buffer.indexOf('\r\n.\r\n');
        if (fin < 0) return;
        estado.datos = buffer.slice(0, fin + 2);
        buffer = buffer.slice(fin + 5);
        enDatos = false;
        if (cortarDespuesDelPunto) return setImmediate(() => falso.socket.destroy());
        falso.decir(`${final}\r\n`);
        continue;
      }
      const fin = buffer.indexOf('\r\n');
      if (fin < 0) return;
      const linea = buffer.slice(0, fin);
      buffer = buffer.slice(fin + 2);
      comandos.push(linea);
      if (linea.startsWith('EHLO')) falso.decir('250-smtp.gmail.com at your service\r\n250-SIZE 35882577\r\n250 AUTH LOGIN PLAIN\r\n');
      else if (linea.startsWith('AUTH PLAIN')) {
        falso.decir(auth === 'ok' ? '235 2.7.0 Accepted\r\n' : `${auth}-5.7.8 Username and Password not accepted.\r\n${auth} 5.7.8 Learn more\r\n`);
      } else if (linea.startsWith('MAIL FROM')) falso.decir('250 2.1.0 OK\r\n');
      else if (linea.startsWith('RCPT TO')) falso.decir(rcpt === 'ok' ? '250 2.1.5 OK\r\n' : '550 5.1.1 No such user\r\n');
      else if (linea === 'DATA') {
        enDatos = true;
        falso.decir('354 Go ahead\r\n');
      } else if (linea === 'QUIT') falso.decir('221 2.0.0 closing connection\r\n');
    }
  });
  falso.decir('220 smtp.gmail.com ESMTP listo\r\n');
  const pedidos = [];
  return {
    comandos,
    estado,
    pedidos,
    opciones: {
      crearSocket: (parametros) => {
        pedidos.push(parametros);
        return falso.socket;
      },
      fecha: FECHA,
      id: 'id-de-prueba',
    },
  };
}

const correo = { para: 'juan@gmail.com', asunto: 'Llego tarde mañana', cuerpo: 'Hola Juan,\nmañana llego tarde.' };

test('SMTP: envía con la secuencia exacta, AUTH en base64 y el mensaje en base64 con CRLF', async () => {
  const servidor = servidorSmtp();
  const resultado = await enviarCorreo({ ...CUENTA, ...correo }, servidor.opciones);
  assert.deepEqual(resultado, { aceptado: true });
  await new Promise((r) => setImmediate(r));

  const autenticacion = Buffer.from(`\0yo@gmail.com\0${CLAVE}`).toString('base64');
  assert.deepEqual(servidor.comandos, [
    'EHLO nube.local',
    `AUTH PLAIN ${autenticacion}`,
    'MAIL FROM:<yo@gmail.com>',
    'RCPT TO:<juan@gmail.com>',
    'DATA',
    'QUIT',
  ]);
  assert.deepEqual(servidor.pedidos, [{ host: 'smtp.gmail.com', port: 465, servername: 'smtp.gmail.com', minVersion: 'TLSv1.2' }]);

  const [cabeceras, cuerpo] = servidor.estado.datos.split('\r\n\r\n');
  assert.equal(
    cabeceras,
    [
      'From: <yo@gmail.com>',
      'To: <juan@gmail.com>',
      `Subject: =?UTF-8?B?${Buffer.from('Llego tarde mañana').toString('base64')}?=`,
      'Date: Fri, 04 Dec 2026 15:30:00 +0000',
      'Message-ID: <id-de-prueba@nube.local>',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
    ].join('\r\n'),
  );
  assert.equal(Buffer.from(cuerpo.replace(/\r\n/g, ''), 'base64').toString('utf8'), 'Hola Juan,\r\nmañana llego tarde.');
  assert.ok(servidor.estado.datos.endsWith('\r\n'));
  assert.doesNotMatch(servidor.estado.datos, /(^|\r\n)\./, 'ninguna línea empieza con punto');
});

test('rellenarPuntos agrega un punto a las líneas que empiezan con punto', () => {
  assert.equal(rellenarPuntos('a\r\n.b\r\n..c\r\nd.\r\n'), 'a\r\n..b\r\n...c\r\nd.\r\n');
});

test('armarMensaje: líneas de 76, asunto largo en palabras codificadas y fecha RFC 5322', () => {
  const cuerpo = 'ñ'.repeat(1000);
  const mensaje = armarMensaje({ de: 'yo@gmail.com', para: 'juan@gmail.com', asunto: 'ó'.repeat(100), cuerpo, fecha: FECHA });
  assert.doesNotMatch(mensaje.replace(/\r\n/g, ''), /[\r\n]/);
  assert.equal(mensaje.split('\r\n').filter((l) => !l.includes(':') && l).every((l) => l.length <= 76), true);
  const asunto = mensaje.split('\r\n\r\n')[0].match(/Subject: ([^]*?)\r\nDate:/)[1];
  const palabras = asunto.split('\r\n ');
  assert.ok(palabras.length > 1);
  for (const palabra of palabras) assert.ok(palabra.length <= 75 && /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/.test(palabra), palabra);
  assert.equal(decodificarPalabras(asunto.replace(/\r\n /g, ' ')), 'ó'.repeat(100));
  assert.match(mensaje, /^Date: [A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d \+0000$/m);
  assert.match(mensaje, /^Message-ID: <[0-9a-f-]{36}@nube\.local>$/m);
  assert.match(armarMensaje({ de: 'yo@gmail.com', para: 'a@b.com', asunto: 'Solo ASCII', cuerpo: 'x' }), /^Subject: Solo ASCII\r\n/m);
});

test('las reglas del kit rechazan direcciones, asuntos y cuerpos peligrosos antes de conectar', async () => {
  const malos = [
    { para: 'a@b.com,c@d.com' },
    { para: 'a@b.com\r\nBcc: x@y.com' },
    { para: 'ñandú@b.com' },
    { para: 'a@b' },
    { para: `${'a'.repeat(250)}@b.com` },
    { asunto: 'Hola\r\nBcc: x@y.com' },
    { asunto: 'Hola\nBcc: x@y.com' },
    { asunto: 'Hola\0' },
    { asunto: '' },
    { asunto: 'x'.repeat(121) },
    { cuerpo: '' },
    { cuerpo: 'x'.repeat(2501) },
    { cuerpo: 'a\0b' },
  ];
  for (const malo of malos) {
    assert.throws(() => validarCorreo({ ...correo, ...malo }), Error, JSON.stringify(malo).slice(0, 40));
    let conexiones = 0;
    await assert.rejects(enviarCorreo({ ...CUENTA, ...correo, ...malo }, { crearSocket: () => { conexiones++; } }));
    assert.equal(conexiones, 0);
  }
  validarCorreo({ ...correo, asunto: 'x'.repeat(120), cuerpo: 'x'.repeat(2500) });
  assert.throws(() => armarMensaje({ de: 'yo@gmail.com', ...correo, id: 'a>\r\nBcc: x@y.com' }), /identificador/);
  for (const clave of ['abc', 'abcdefghijklmno1', 'tu contraseña normal 123']) {
    await assert.rejects(enviarCorreo({ usuario: 'yo@gmail.com', clave, ...correo }, { crearSocket: () => assert.fail('no debía conectar') }), /16 letras/);
  }
});

test('SMTP: Google rechaza la contraseña (535 y 534) sin repetir la clave en el error', async () => {
  for (const codigo of ['535', '534']) {
    const servidor = servidorSmtp({ auth: codigo });
    const error = await enviarCorreo({ ...CUENTA, ...correo }, servidor.opciones).catch((e) => e);
    assert.equal(error.message, 'Google rechazó la cuenta o la contraseña de aplicación');
    assert.equal(error.incierto, undefined);
    assert.doesNotMatch(`${error.message}${error.stack}`, new RegExp(`${CLAVE}|AUTH|${Buffer.from(`\0yo@gmail.com\0${CLAVE}`).toString('base64')}`));
    assert.deepEqual(servidor.comandos.slice(-1)[0].startsWith('AUTH PLAIN'), true);
  }
});

test('SMTP: un destinatario rechazado no llega a DATA', async () => {
  const servidor = servidorSmtp({ rcpt: 'no' });
  const error = await enviarCorreo({ ...CUENTA, ...correo }, servidor.opciones).catch((e) => e);
  assert.equal(error.message, 'El servidor rechazó el destinatario');
  assert.equal(servidor.comandos.includes('DATA'), false);
  assert.equal(servidor.estado.datos, null);
});

test('SMTP: si la conexión se corta después del punto, el resultado es incierto', async () => {
  const servidor = servidorSmtp({ cortarDespuesDelPunto: true });
  const error = await enviarCorreo({ ...CUENTA, ...correo }, servidor.opciones).catch((e) => e);
  assert.equal(error.incierto, true);
  assert.match(error.message, /No supe si Google recibió el correo/);
  assert.doesNotMatch(error.message, new RegExp(CLAVE));
  assert.notEqual(servidor.estado.datos, null);
});

test('SMTP: una respuesta de error después del punto también es incierta', async () => {
  const servidor = servidorSmtp({ final: '451 4.3.0 Try again later' });
  const error = await enviarCorreo({ ...CUENTA, ...correo }, servidor.opciones).catch((e) => e);
  assert.equal(error.incierto, true);
});

test('un fallo antes del punto no es incierto', async () => {
  const falso = socketFalso(() => {});
  falso.decir('220 listo\r\n');
  setImmediate(() => setImmediate(() => falso.socket.destroy()));
  const error = await enviarCorreo({ ...CUENTA, ...correo }, { crearSocket: () => falso.socket }).catch((e) => e);
  assert.equal(error.incierto, undefined);
  assert.match(error.message, /cerró la conexión/);
});

// ---------------------------------------------------------------------------

function literal(texto) {
  const bytes = Buffer.isBuffer(texto) ? texto : Buffer.from(texto, 'utf8');
  return Buffer.concat([Buffer.from(`{${bytes.length}}\r\n`), bytes]);
}

// `correos` es { uid: { cabeceras, completo } }. Las respuestas llevan literales.
// `existe` es el total que dice EXAMINE (por defecto, cuántos correos hay) y
// `secuencias` fija qué UID tiene cada número de secuencia (por defecto, el orden de `correos`).
function servidorImap({ correos = {}, login = 'OK', existe, secuencias } = {}) {
  const comandos = [];
  const uids = Object.keys(correos);
  const uidDe = (n) => secuencias?.[n] ?? uids[n - 1];
  let buffer = '';
  const falso = socketFalso((trozo) => {
    buffer += trozo.toString('latin1');
    for (;;) {
      const fin = buffer.indexOf('\r\n');
      if (fin < 0) return;
      const linea = buffer.slice(0, fin);
      buffer = buffer.slice(fin + 2);
      comandos.push(linea);
      const [etiqueta, ...resto] = linea.split(' ');
      const orden = resto.join(' ');
      const ok = (extra = '') => `${extra}${etiqueta} OK listo\r\n`;
      if (orden.startsWith('LOGIN')) falso.decir(login === 'OK' ? ok() : `${etiqueta} NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)\r\n`);
      else if (orden === 'EXAMINE INBOX') falso.decir(ok(`* ${existe ?? uids.length} EXISTS\r\n* OK [UIDNEXT 100]\r\n`));
      else if (/^FETCH \d+ /.test(orden)) {
        const n = Number(orden.split(' ')[1]);
        const uid = uidDe(n);
        const correo = correos[uid];
        if (!correo) falso.decir(ok());
        else {
          const partes = [Buffer.from(`* ${n} FETCH (UID ${uid} BODY[HEADER.FIELDS (FROM SUBJECT DATE)] `), literal(correo.cabeceras), Buffer.from(')\r\n'), Buffer.from(ok())];
          falso.decir(Buffer.concat(partes));
        }
      } else if (orden.startsWith('UID FETCH')) {
        const uid = orden.split(' ')[2];
        const correo = correos[uid];
        if (!correo) falso.decir(ok());
        else {
          const partes = [Buffer.from(`* 1 FETCH (UID ${uid} BODY[]<0> `), literal(correo.completo), Buffer.from(')\r\n'), Buffer.from(ok())];
          falso.decir(Buffer.concat(partes));
        }
      } else if (orden === 'LOGOUT') falso.decir(ok('* BYE saliendo\r\n'));
    }
  });
  falso.decir('* OK Gimap ready for requests\r\n');
  const pedidos = [];
  return {
    comandos,
    pedidos,
    opciones: {
      crearSocket: (parametros) => {
        pedidos.push(parametros);
        return falso.socket;
      },
    },
  };
}

test('IMAP: lista los 5 últimos, el más nuevo primero, leyendo literales por bytes y solo lectura', async () => {
  const correos = {};
  for (const uid of [3, 9, 15, 21, 22, 30, 41]) {
    correos[uid] = { cabeceras: `From: Remitente ${uid} <r${uid}@x.com>\r\nSubject: Asunto ${uid} ñandú\r\nDate: Thu, 03 Dec 2026 10:00:00 +0000\r\n\r\n` };
  }
  // Un remitente con nombre codificado y un asunto con bytes UTF-8 sin codificar.
  correos[41].cabeceras = 'From: =?UTF-8?B?Sm9zw6kgUMOpcmV6?= <jose@x.com>\r\nSubject: =?ISO-8859-1?Q?Reuni=F3n_ma=F1ana?=\r\nDate: Fri, 04 Dec 2026 09:00:00 +0000\r\n\r\n';
  correos[30].cabeceras = 'From: "Ana, la jefa" <ana@x.com>\r\nSubject: Café ☕ con leche\r\n\r\n';
  const servidor = servidorImap({ correos });
  const lista = await listarRecientes(CUENTA, servidor.opciones);

  assert.deepEqual(lista.map(({ uid }) => uid), [41, 30, 22, 21, 15]);
  assert.deepEqual(lista[0], { uid: 41, de: 'José Pérez <jose@x.com>', asunto: 'Reunión mañana', fecha: 'Fri, 04 Dec 2026 09:00:00 +0000' });
  assert.equal(lista[1].asunto, 'Café ☕ con leche');
  assert.equal(lista[1].de, '"Ana, la jefa" <ana@x.com>');
  assert.equal(nombreVisible(lista[1].de), 'Ana, la jefa');
  assert.equal(nombreVisible(lista[0].de), 'José Pérez');
  assert.equal(lista[2].fecha, 'Thu, 03 Dec 2026 10:00:00 +0000');

  const autenticacion = `A1 LOGIN "yo@gmail.com" "${CLAVE}"`;
  assert.deepEqual(servidor.comandos, [
    autenticacion,
    'A2 EXAMINE INBOX',
    ...[7, 6, 5, 4, 3].map((n, i) => `A${3 + i} FETCH ${n} (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`),
    'A8 LOGOUT',
  ]);
  assert.deepEqual(servidor.pedidos, [{ host: 'imap.gmail.com', port: 993, servername: 'imap.gmail.com', minVersion: 'TLSv1.2' }]);
  assert.equal(servidor.comandos.some((c) => /SELECT|STORE|EXPUNGE|COPY|DELETE|APPEND|SEARCH/.test(c)), false);
});

test('IMAP: en una bandeja enorme pide solo los últimos por número de secuencia y toma el UID de la respuesta', async () => {
  const cabeceras = (n) => `From: R${n} <r@x.com>\r\nSubject: Correo ${n}\r\n\r\n`;
  const secuencias = { 1234: 9876, 1233: 9870, 1232: 9801, 1231: 9800, 1230: 9799 };
  const correos = Object.fromEntries(Object.entries(secuencias).map(([n, uid]) => [uid, { cabeceras: cabeceras(n) }]));
  const servidor = servidorImap({ correos, existe: 1234, secuencias });
  const lista = await listarRecientes(CUENTA, servidor.opciones);
  assert.deepEqual(lista.map(({ uid, asunto }) => [uid, asunto]), [[9876, 'Correo 1234'], [9870, 'Correo 1233'], [9801, 'Correo 1232'], [9800, 'Correo 1231'], [9799, 'Correo 1230']]);
  assert.deepEqual(servidor.comandos.slice(2, 7), [1234, 1233, 1232, 1231, 1230].map((n, i) => `A${3 + i} FETCH ${n} (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`));
  assert.equal(servidor.comandos.length, 8);
  assert.equal(servidor.comandos.some((c) => /SEARCH/.test(c)), false);
});

test('IMAP: con 3 correos pide solo 3, y con la bandeja vacía no pide ninguno', async () => {
  const correos = {};
  for (const uid of [5, 6, 8]) correos[uid] = { cabeceras: `From: a@x.com\r\nSubject: Uno ${uid}\r\n\r\n` };
  const tres = servidorImap({ correos });
  assert.deepEqual((await listarRecientes(CUENTA, tres.opciones)).map(({ uid }) => uid), [8, 6, 5]);
  assert.deepEqual(tres.comandos.slice(2), ['A3 FETCH 3 (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])', 'A4 FETCH 2 (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])', 'A5 FETCH 1 (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])', 'A6 LOGOUT']);

  const vacia = servidorImap({ existe: 0 });
  assert.deepEqual(await listarRecientes(CUENTA, vacia.opciones), []);
  assert.deepEqual(vacia.comandos, [`A1 LOGIN "yo@gmail.com" "${CLAVE}"`, 'A2 EXAMINE INBOX', 'A3 LOGOUT']);
});

test('IMAP: una respuesta sin UID se salta, y un total ilegible es un error', async () => {
  const correos = { 11: { cabeceras: 'From: a@x.com\r\nSubject: Bueno\r\n\r\n' } };
  const servidor = servidorImap({ correos, existe: 2, secuencias: { 2: 11, 1: 999 } });
  assert.deepEqual((await listarRecientes(CUENTA, servidor.opciones)).map(({ asunto }) => asunto), ['Bueno']);
  const sinTotal = servidorImap({ existe: 'x' });
  await assert.rejects(listarRecientes(CUENTA, sinTotal.opciones), /cuántos correos hay/);
});

function multipart() {
  const latin1 = Buffer.from('Hola, ¿cómo estás? Canción ñandú', 'latin1').toString('base64');
  return Buffer.from(
    [
      'From: =?UTF-8?Q?Mar=C3=ADa_G=C3=B3mez?= <maria@x.com>',
      'Subject: Plan de la semana',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary="externo"',
      '',
      'Este texto previo no cuenta.',
      '--externo',
      'Content-Type: multipart/alternative; boundary=interno',
      '',
      '--interno',
      'Content-Type: text/plain; charset="iso-8859-1"',
      'Content-Transfer-Encoding: base64',
      '',
      latin1,
      '--interno',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>No debe usarse</p>',
      '--interno--',
      '--externo',
      'Content-Type: text/plain; name="otro.txt"',
      'Content-Disposition: attachment; filename="otro.txt"',
      '',
      'CONTENIDO DEL ADJUNTO',
      '--externo--',
      '',
    ].join('\r\n'),
  );
}

test('IMAP: lee un multipart y elige el text/plain en base64 e iso-8859-1, no el adjunto', async () => {
  const servidor = servidorImap({ correos: { 7: { completo: multipart() } } });
  const resultado = await leerCorreo(CUENTA, 7, servidor.opciones);
  assert.deepEqual(resultado, { de: 'María Gómez <maria@x.com>', asunto: 'Plan de la semana', texto: 'Hola, ¿cómo estás? Canción ñandú' });
  assert.ok(servidor.comandos.includes('A3 UID FETCH 7 (BODY.PEEK[]<0.100000>)'));
  assert.equal(servidor.comandos.at(-1), 'A4 LOGOUT');
});

test('un correo solo HTML se muestra como texto, sin etiquetas, scripts ni estilos', async () => {
  const html = [
    'From: tienda@x.com',
    'Subject: Oferta',
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    '<html><head><style>p{color:red}</style><script>alert(1)</script></head><body>',
    '<p>Hola&nbsp;Ana &amp; Luis</p><p>Precio: 5 &lt; 10 =E2=82=AC</p><br>Fin<!-- oculto --></body></html>',
  ].join('\r\n');
  const { texto } = await leerCorreo(CUENTA, 1, servidorImap({ correos: { 1: { completo: Buffer.from(html) } } }).opciones);
  assert.equal(texto, 'Hola Ana & Luis\nPrecio: 5 < 10 €\n\nFin');
  assert.doesNotMatch(texto, /alert|color|oculto|<p>/);
  assert.equal(htmlATexto('<script>mal()</script>x &#65;&#x42; &desconocida;'), 'x AB &desconocida;');
});

test('se rechaza un correo de 100000 bytes o más y se recorta el texto a 6000 caracteres', async () => {
  const grande = Buffer.concat([Buffer.from('Subject: Grande\r\n\r\n'), Buffer.alloc(100000 - 19, 0x61)]);
  assert.equal(grande.length, 100000);
  await assert.rejects(leerCorreo(CUENTA, 1, servidorImap({ correos: { 1: { completo: grande } } }).opciones), /demasiado grande/);

  const justo = Buffer.concat([Buffer.from('Subject: Largo\r\n\r\n'), Buffer.alloc(50000, 0x62)]);
  const { texto } = await leerCorreo(CUENTA, 1, servidorImap({ correos: { 1: { completo: justo } } }).opciones);
  assert.equal(texto.length, 6000);
  await assert.rejects(leerCorreo(CUENTA, 2, servidorImap({ correos: {} }).opciones), /No encontré ese correo/);
});

test('el número de correo debe ser un entero positivo', async () => {
  for (const uid of [0, -1, 1.5, '1', '1 (BODY[])', NaN, Infinity, null]) {
    await assert.rejects(leerCorreo(CUENTA, uid, { crearSocket: () => assert.fail('no debía conectar') }), /no es válido/, String(uid));
  }
});

test('LOGIN rechaza comillas y caracteres de control antes de enviar, y escapa la barra invertida', async () => {
  for (const cuenta of [
    { usuario: 'yo@gmail.com', clave: 'ab"cdefghijklmnop' },
    { usuario: 'yo"@gmail.com', clave: CLAVE },
    { usuario: 'yo@gmail.com', clave: 'abcdefgh\r\nA2 DELETE' },
    { usuario: 'yo@gmail.com\n', clave: CLAVE },
    { usuario: 'yo@gmail.com', clave: 'abc\0defghijklmnop' },
  ]) {
    await assert.rejects(listarRecientes(cuenta, { crearSocket: () => assert.fail('no debía conectar') }), /comillas o caracteres de control/);
    await assert.rejects(probarConexion(cuenta, { crearSocket: () => assert.fail('no debía conectar') }), /comillas o caracteres de control/);
  }
  const servidor = servidorImap();
  await probarConexion({ usuario: 'yo@gmail.com', clave: 'ab\\cd' }, servidor.opciones);
  assert.deepEqual(servidor.comandos, ['A1 LOGIN "yo@gmail.com" "ab\\\\cd"', 'A2 LOGOUT']);
});

test('IMAP: una cuenta rechazada da el mensaje fijo, sin la clave', async () => {
  const error = await listarRecientes(CUENTA, servidorImap({ login: 'NO' }).opciones).catch((e) => e);
  assert.equal(error.message, 'Google rechazó la cuenta o la contraseña de aplicación');
  assert.doesNotMatch(error.message, new RegExp(CLAVE));
  assert.equal(await probarConexion(CUENTA, servidorImap().opciones), true);
});

test('cabeceras con RFC 2047 en B y Q, incluidos caracteres partidos entre palabras', () => {
  assert.equal(decodificarPalabras('=?UTF-8?B?SG9sYSBtdW5kbyDDsQ==?='), 'Hola mundo ñ');
  assert.equal(decodificarPalabras('=?iso-8859-1?q?Mam=E1_y_pap=E1?='), 'Mamá y papá');
  assert.equal(decodificarPalabras('=?UTF-8?Q?Mar=C3?= =?UTF-8?Q?=ADa?= y más'), 'María y más');
  assert.equal(decodificarPalabras('antes =?UTF-8?B?w6E=?= después'), 'antes á después');
  assert.equal(decodificarPalabras('=?desconocido?B?w6E=?='), 'á');
  assert.equal(decodificarPalabras('sin nada'), 'sin nada');
  const crudo = Buffer.from('From: =?UTF-8?B?w4FuZ2Vs?= <a@x.com>\r\nSubject: Hola\r\n  continuado\r\n\r\nCuerpo');
  const { de, asunto, texto } = leerMensaje(crudo);
  assert.deepEqual({ de, asunto, texto }, { de: 'Ángel <a@x.com>', asunto: 'Hola continuado', texto: 'Cuerpo' });
});

test('multipart anidado: se acepta hasta profundidad 5 y no se sigue más', () => {
  const anidar = (nivel, hoja) => {
    const limite = `b${nivel}`;
    const dentro = nivel === 0 ? hoja : anidar(nivel - 1, hoja);
    return `Content-Type: multipart/mixed; boundary="${limite}"\r\n\r\n--${limite}\r\n${dentro}\r\n--${limite}--`;
  };
  const hoja = 'Content-Type: text/plain\r\n\r\nllegué';
  const con = (niveles) => leerMensaje(Buffer.from(`Subject: x\r\n${anidar(niveles, hoja)}`)).texto;
  assert.equal(con(0), 'llegué');
  assert.equal(con(4), 'llegué');
  assert.equal(con(5), '');
});

test('limpiarParaMostrar quita controles y marcas de dirección, y conserva saltos y tabulaciones', () => {
  assert.equal(limpiarParaMostrar('a\u0000b\u0007c\u001bd\u007fe\u0085f'), 'abcdef');
  assert.equal(limpiarParaMostrar('uno\r\ndos\ttres\ncuatro'), 'uno\ndos\ttres\ncuatro');
  assert.equal(limpiarParaMostrar('gpj.\u202Etxt \u2066x\u2069 \u202A\u202B\u202C\u202D'), 'gpj.txt x ');
  assert.equal(limpiarParaMostrar(undefined), '');
  assert.equal(nombreVisible('juan@x.com'), 'juan');
  assert.equal(nombreVisible('Juan \u202E<j@x.com>'), 'Juan');
});

test('el tope de 300 KB corta la conexión', async () => {
  const falso = socketFalso(() => {});
  falso.decir('* OK listo\r\n');
  setTimeout(() => falso.socket.push(Buffer.alloc(310 * 1024, 0x61)), 5);
  const error = await listarRecientes(CUENTA, { crearSocket: () => falso.socket }).catch((e) => e);
  assert.match(error.message, /demasiado grande/);
  assert.equal(falso.socket.destroyed, true);
});

test('un servidor que no responde se corta por inactividad', async () => {
  const falso = socketFalso(() => {});
  const error = await listarRecientes(CUENTA, { crearSocket: () => falso.socket, tiempo: 30 }).catch((e) => e);
  assert.match(error.message, /no respondió a tiempo/);
});

test('conectar solo acepta los dos servidores de Gmail y deja la verificación del certificado activa', () => {
  assert.throws(() => conectar({ host: 'otro.ejemplo.com', puerto: 465 }), /Solo me conecto a los servidores de Gmail/);
  assert.throws(() => conectar({ host: 'smtp.gmail.com', puerto: 25 }), /Solo me conecto/);
  assert.throws(() => conectar(undefined), /Solo me conecto/);
  const parametros = [];
  for (const destino of [SMTP, IMAP, { host: IMAP.host, puerto: IMAP.puerto }]) {
    const falso = socketFalso(() => {});
    conectar(destino, { crearSocket: (p) => { parametros.push(p); return falso.socket; } }).cerrar();
  }
  assert.deepEqual(parametros.map((p) => Object.keys(p).sort()), Array(3).fill(['host', 'minVersion', 'port', 'servername']));
  assert.deepEqual(parametros.map((p) => `${p.host}:${p.port}`), ['smtp.gmail.com:465', 'imap.gmail.com:993', 'imap.gmail.com:993']);
});
