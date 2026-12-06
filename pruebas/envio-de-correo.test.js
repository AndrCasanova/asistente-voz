const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  detectarServicio,
  olvidarDeteccion,
  validarBorrador,
  abrirBorrador,
  leerAsuntoActual,
  enviarCorreo,
  proponerEnvio,
  vozVerificadaParaEnviar,
  motivoDeRechazoDeEnvio,
} = require('../src/main/envio-de-correo');

const PARA = 'destino.secreto@ejemplo.com';
const ASUNTO = 'Asunto confidencial 7731';
const CUERPO = 'Cuerpo reservado\ncon dos líneas 9942';
const DATOS = { para: PARA, asunto: ASUNTO, cuerpo: CUERPO };
const ENTORNO = { SystemRoot: 'C:\\Windows' };

// Registra cada llamada; `responder` decide el resultado o lanza.
function falso(responder = async () => ({ stdout: '' })) {
  const llamadas = [];
  const ejecutar = async (programa, argumentos, opciones) => {
    llamadas.push({ programa, argumentos, opciones });
    return responder(programa, argumentos, opciones);
  };
  return { ejecutar, llamadas };
}
const falla = (propiedades) => Object.assign(new Error('falló'), propiedades);
const mac = (ejecutar) => ({ plataforma: 'darwin', ejecutar, entorno: ENTORNO });
const win = (ejecutar) => ({ plataforma: 'win32', ejecutar, entorno: ENTORNO });

test.beforeEach(() => olvidarDeteccion());

test('detectarServicio en Mac: Mail con cuentas es mail; error o cero cuentas, gmail', async () => {
  const con = falso(async () => ({ stdout: '2\n' }));
  assert.equal(await detectarServicio('auto', mac(con.ejecutar)), 'mail');
  assert.equal(con.llamadas[0].programa, '/usr/bin/osascript');
  assert.deepEqual(con.llamadas[0].argumentos, ['-e', 'tell application "Mail" to count of accounts']);
  assert.equal(con.llamadas[0].opciones.timeout, 10_000);

  olvidarDeteccion();
  assert.equal(await detectarServicio('app', mac(falso(async () => ({ stdout: '0\n' })).ejecutar)), 'gmail');
  olvidarDeteccion();
  assert.equal(await detectarServicio('auto', mac(falso(async () => { throw falla({ code: 1 }); }).ejecutar)), 'gmail');
  olvidarDeteccion();
  assert.equal(await detectarServicio('auto', mac(falso(async () => ({ stdout: 'basura' })).ejecutar)), 'gmail');
});

test('detectarServicio en Mac: gmail, mail y outlook no consultan nada o no automatizan', async () => {
  const f = falso();
  assert.equal(await detectarServicio('gmail', mac(f.ejecutar)), 'gmail');
  assert.equal(await detectarServicio('mail', mac(f.ejecutar)), 'mail');
  assert.equal(await detectarServicio('outlook', mac(f.ejecutar)), 'mailto');
  assert.equal(f.llamadas.length, 0);
});

test('detectarServicio en Windows: reg.exe por ruta completa decide Outlook', async () => {
  const ok = falso();
  assert.equal(await detectarServicio('auto', win(ok.ejecutar)), 'outlook');
  assert.equal(ok.llamadas[0].programa, 'C:\\Windows\\System32\\reg.exe');
  assert.deepEqual(ok.llamadas[0].argumentos, ['query', 'HKCR\\Outlook.Application\\CLSID']);
  assert.equal(ok.llamadas[0].opciones.windowsHide, true);

  const no = falso(async () => { throw falla({ code: 1 }); });
  olvidarDeteccion();
  assert.equal(await detectarServicio('auto', win(no.ejecutar)), 'gmail');
  olvidarDeteccion();
  assert.equal(await detectarServicio('app', win(no.ejecutar)), 'mailto');
  olvidarDeteccion();
  assert.equal(await detectarServicio('outlook', win(no.ejecutar)), 'mailto');
  olvidarDeteccion();
  assert.equal(await detectarServicio('outlook', win(ok.ejecutar)), 'outlook');
  olvidarDeteccion();
  assert.equal(await detectarServicio('gmail', win(ok.ejecutar)), 'gmail');
});

test('detectarServicio trata un valor inválido como "auto" y guarda el resultado en la sesión', async () => {
  const f = falso(async () => ({ stdout: '1\n' }));
  assert.equal(await detectarServicio('quien sabe', mac(f.ejecutar)), 'mail');
  assert.equal(await detectarServicio('auto', mac(f.ejecutar)), 'mail');
  assert.equal(await detectarServicio(undefined, mac(f.ejecutar)), 'mail');
  assert.equal(f.llamadas.length, 1, 'Mail se consulta una sola vez');
  assert.equal(await detectarServicio('app', mac(f.ejecutar)), 'mail');
  assert.equal(f.llamadas.length, 2, 'otro valor de abrirCon se consulta aparte');
});

test('Mail: los datos van en argv y no dentro del guion', async () => {
  const f = falso(async () => ({ stdout: '314\n' }));
  const abierto = await abrirBorrador('mail', DATOS, { ...mac(f.ejecutar) });
  assert.equal(abierto.referencia, '314');
  const [llamada] = f.llamadas;
  assert.equal(llamada.programa, '/usr/bin/osascript');
  assert.equal(llamada.argumentos.length, 4);
  assert.match(llamada.argumentos[0], /correo-mail-abrir\.applescript$/);
  assert.deepEqual(llamada.argumentos.slice(1), [PARA, ASUNTO, CUERPO]);
  assert.equal(llamada.opciones.timeout, 20_000);
  // El guion es un archivo fijo: no contiene lo que escribió el usuario.
  const guion = fs.readFileSync(llamada.argumentos[0], 'utf8');
  for (const dato of [PARA, ASUNTO, '9942']) assert.ok(!guion.includes(dato), dato);
  assert.ok(!llamada.argumentos[0].includes(ASUNTO));
});

test('Mail sin id utilizable deja la referencia en null (no se podrá enviar por voz)', async () => {
  const abierto = await abrirBorrador('mail', DATOS, mac(falso(async () => ({ stdout: 'sinid\n' })).ejecutar));
  assert.equal(abierto.referencia, null);
  assert.equal(abierto.servicio, 'mail');
});

test('Mail: enviar y leer el asunto pasan el id por argv y devuelven el asunto editado', async () => {
  const f = falso(async () => ({ stdout: 'Asunto editado\n' }));
  const correo = { servicio: 'mail', referencia: '314', para: PARA, asunto: ASUNTO };
  assert.equal(await leerAsuntoActual(correo, mac(f.ejecutar)), 'Asunto editado');
  assert.deepEqual(f.llamadas[0].argumentos.slice(1), ['asunto', '314']);
  await enviarCorreo(correo, mac(f.ejecutar));
  assert.deepEqual(f.llamadas[1].argumentos.slice(1), ['enviar', '314']);
  assert.match(f.llamadas[1].argumentos[0], /correo-mail-enviar\.applescript$/);
  // Una referencia que no es un número nunca llega al guion.
  await assert.rejects(enviarCorreo({ ...correo, referencia: '1; do shell script' }, mac(f.ejecutar)), { tipo: 'invalido' });
  assert.equal(f.llamadas.length, 2);
});

test('Mail: si el borrador ya no está, el mensaje es claro', async () => {
  const f = falso(async () => {
    throw falla({ code: 1, stderr: 'execution error: ya no encuentro ese borrador en Mail; ¿lo cerraste? (3)' });
  });
  const correo = { servicio: 'mail', referencia: '314', para: PARA, asunto: ASUNTO };
  await assert.rejects(enviarCorreo(correo, mac(f.ejecutar)), { tipo: 'sin-borrador', message: 'Ya no encuentro ese borrador en Mail; ¿lo cerraste?' });
});

test('Mail sin permiso de Automatización dice dónde activarlo', async () => {
  const f = falso(async () => {
    throw falla({ code: 1, stderr: 'Not authorized to send Apple events to Mail. (-1743)' });
  });
  await assert.rejects(enviarCorreo({ servicio: 'mail', referencia: '1' }, mac(f.ejecutar)), { tipo: 'permiso', message: /Automatización/ });
});

test('un tiempo agotado al enviar manda a revisar Enviados y no reintenta', async () => {
  const f = falso(async () => {
    throw falla({ killed: true, signal: 'SIGTERM' });
  });
  await assert.rejects(enviarCorreo({ servicio: 'mail', referencia: '1' }, mac(f.ejecutar)), /revisa Enviados antes de repetir/);
  assert.equal(f.llamadas.length, 1);
});

test('Outlook: los datos van en variables de entorno y el guion no los contiene', async () => {
  const f = falso();
  const abierto = await abrirBorrador('outlook', DATOS, { ...win(f.ejecutar), nuevoId: () => '11111111-2222-3333-4444-555555555555' });
  assert.equal(abierto.referencia, '11111111-2222-3333-4444-555555555555');
  const [llamada] = f.llamadas;
  assert.equal(llamada.programa, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(llamada.argumentos.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  assert.equal(llamada.argumentos.length, 4);
  assert.equal(llamada.opciones.windowsHide, true);
  assert.equal(llamada.opciones.timeout, 20_000);
  const { env } = llamada.opciones;
  assert.equal(env.NUBE_PARA, PARA);
  assert.equal(env.NUBE_ASUNTO, ASUNTO);
  assert.equal(env.NUBE_CUERPO, CUERPO);
  assert.equal(env.NUBE_ID, '11111111-2222-3333-4444-555555555555');
  const guion = llamada.argumentos[3];
  for (const dato of [PARA, ASUNTO, '9942', 'Cuerpo reservado']) assert.ok(!guion.includes(dato), dato);
  assert.match(guion, /\$env:NUBE_PARA/);
  assert.match(guion, /Display\(\)/);
});

test('Outlook: leer el asunto y enviar buscan por NUBE_ID y sin borrador sale el código 3', async () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const correo = { servicio: 'outlook', referencia: id, para: PARA, asunto: ASUNTO };
  const f = falso(async () => ({ stdout: 'Reunión editada' }));
  assert.equal(await leerAsuntoActual(correo, win(f.ejecutar)), 'Reunión editada');
  await enviarCorreo(correo, win(f.ejecutar));
  assert.equal(f.llamadas[0].opciones.env.NUBE_ID, id);
  assert.match(f.llamadas[0].argumentos[3], /CurrentItem\.Subject/);
  assert.match(f.llamadas[1].argumentos[3], /CurrentItem\.Send\(\)/);
  assert.doesNotMatch(f.llamadas[0].argumentos[3], /Send\(\)/);
  for (const llamada of f.llamadas) assert.match(llamada.argumentos[3], /Find\('NubeId'\)/);

  const sin = falso(async () => {
    throw falla({ code: 3, stderr: 'borrador no encontrado' });
  });
  await assert.rejects(enviarCorreo(correo, win(sin.ejecutar)), { tipo: 'sin-borrador', message: 'Ya no encuentro ese borrador en Outlook; ¿lo cerraste?' });
  await assert.rejects(enviarCorreo({ ...correo, referencia: 'no-es-un-id' }, win(f.ejecutar)), { tipo: 'invalido' });
});

test('Gmail: abrir usa la URL de Gmail y la referencia es una marca de tiempo', async () => {
  const enlaces = [];
  const abierto = await abrirBorrador('gmail', DATOS, { abrirEnlace: async (url) => enlaces.push(url), ahora: () => 1234 });
  assert.equal(abierto.referencia, '1234');
  assert.match(enlaces[0], /^https:\/\/mail\.google\.com\/mail\/\?view=cm&fs=1&to=/);
});

test('Gmail en Windows: guion fijo con AppActivate y código 4 da el mensaje de púlsalo tú', async () => {
  const correo = { servicio: 'gmail', referencia: '1', para: PARA, asunto: ASUNTO };
  const ok = falso();
  assert.deepEqual(await enviarCorreo(correo, win(ok.ejecutar)), { pulsado: true });
  const guion = ok.llamadas[0].argumentos[3];
  assert.match(guion, /MainWindowTitle -like '\*Gmail\*'/);
  assert.match(guion, /AppActivate\(\$p\.Id\)\)/);
  assert.match(guion, /SendKeys\('\^\{ENTER\}'\)/);
  assert.doesNotMatch(guion, /Add-Type/);
  assert.ok(!guion.includes(PARA) && !guion.includes(ASUNTO));

  const cuatro = falso(async () => { throw falla({ code: 4 }); });
  await assert.rejects(enviarCorreo(correo, win(cuatro.ejecutar)), { tipo: 'no-pulse', message: 'No pude pulsar Enviar en Gmail; púlsalo tú.' });
});

test('Gmail en Mac: guion fijo sin argumentos de usuario; sin ventana o sin permiso explica y no envía', async () => {
  const correo = { servicio: 'gmail', referencia: '1', para: PARA, asunto: ASUNTO };
  const ok = falso();
  await enviarCorreo(correo, mac(ok.ejecutar));
  assert.equal(ok.llamadas[0].programa, '/usr/bin/osascript');
  assert.equal(ok.llamadas[0].argumentos.length, 1);
  assert.match(ok.llamadas[0].argumentos[0], /correo-gmail-enviar\.applescript$/);

  const sinVentana = falso(async () => { throw falla({ code: 1, stderr: 'execution error: no encontré una ventana de Gmail (4)' }); });
  await assert.rejects(enviarCorreo(correo, mac(sinVentana.ejecutar)), { tipo: 'no-pulse', message: 'No pude pulsar Enviar en Gmail; púlsalo tú.' });

  const sinPermiso = falso(async () => { throw falla({ code: 1, stderr: 'osascript is not allowed to send keystrokes. (1002)' }); });
  await assert.rejects(enviarCorreo(correo, mac(sinPermiso.ejecutar)), { tipo: 'no-pulse', message: /púlsalo tú\. Dale permiso de Accesibilidad/ });
});

test('validaciones: dirección, asunto y cuerpo', async () => {
  const bien = { para: PARA, asunto: 'Hola', cuerpo: 'x' };
  assert.doesNotThrow(() => validarBorrador(bien));
  assert.doesNotThrow(() => validarBorrador({ ...bien, para: '' }));
  const casos = [
    { ...bien, para: 'a@b.com&bcc=x@y.com' },
    { ...bien, asunto: 'uno\ndos' },
    { ...bien, asunto: 'uno\rdos' },
    { ...bien, asunto: 'uno\0dos' },
    { ...bien, asunto: '' },
    { ...bien, asunto: 'a'.repeat(121) },
    { ...bien, cuerpo: '' },
    { ...bien, cuerpo: 'a\0b' },
    { ...bien, cuerpo: 'a'.repeat(5001) },
  ];
  for (const caso of casos) assert.throws(() => validarBorrador(caso), (e) => e.tipo === 'invalido', JSON.stringify(caso).slice(0, 60));
  assert.doesNotThrow(() => validarBorrador({ ...bien, asunto: 'a'.repeat(120), cuerpo: 'a'.repeat(5000) }));

  const f = falso();
  const enlaces = [];
  // Con datos inválidos Mail no se invoca: cae a Gmail, que valida por su cuenta.
  const abierto = await abrirBorrador('mail', { ...bien, asunto: 'uno\ndos' }, { ...mac(f.ejecutar), abrirEnlace: async (u) => enlaces.push(u) });
  assert.equal(f.llamadas.length, 0);
  assert.equal(abierto.servicio, 'gmail');
  assert.match(abierto.aviso, /^No pude abrirlo en Mail/);
  await assert.rejects(abrirBorrador('mail', { ...bien, para: 'mala' }, { ...mac(f.ejecutar), abrirEnlace: async () => {} }), /no es válida/);
});

test('abrirBorrador cae de Mail y de Outlook a Gmail, pero Gmail y mailto no tienen respaldo', async () => {
  const enlaces = [];
  const base = { abrirEnlace: async (u) => enlaces.push(u), ahora: () => 5 };
  const roto = falso(async () => { throw falla({ code: 1, stderr: 'Not authorized (-1743)' }); });
  const deMail = await abrirBorrador('mail', DATOS, { ...base, ...mac(roto.ejecutar) });
  assert.equal(deMail.servicio, 'gmail');
  assert.match(deMail.aviso, /No pude abrirlo en Mail \(.*\); lo abrí en Gmail\.$/);
  const deOutlook = await abrirBorrador('outlook', DATOS, { ...base, ...win(roto.ejecutar) });
  assert.equal(deOutlook.servicio, 'gmail');
  assert.equal(enlaces.length, 2);
  await assert.rejects(abrirBorrador('gmail', DATOS, { abrirEnlace: async () => { throw new Error('sin navegador'); } }), /sin navegador/);
  const mailtos = [];
  const m = await abrirBorrador('mailto', DATOS, { abrirMailto: async (u) => mailtos.push(u) });
  assert.equal(m.servicio, 'mailto');
  assert.match(mailtos[0], /^mailto:/);
});

test('vozVerificadaParaEnviar: teclado o voz registrada que coincide; nada más', () => {
  assert.equal(vozVerificadaParaEnviar({ via: 'texto' }), true);
  assert.equal(vozVerificadaParaEnviar({ via: 'voz', voz: { aplica: true, coincide: true } }), true);
  assert.equal(vozVerificadaParaEnviar({ via: 'voz', voz: { aplica: false } }), false, 'sin huella no se envía por voz');
  assert.equal(vozVerificadaParaEnviar({ via: 'voz', voz: { aplica: true, coincide: false } }), false);
  assert.equal(vozVerificadaParaEnviar({ via: 'voz', voz: { aplica: true, coincide: false, error: 'x' } }), false);
  assert.equal(vozVerificadaParaEnviar({ via: 'voz', voz: { aplica: true } }), false);
  assert.equal(vozVerificadaParaEnviar({ via: 'voz' }), false);
  assert.equal(vozVerificadaParaEnviar({ via: 'otra' }), false);
  assert.equal(vozVerificadaParaEnviar(undefined), false);
});

test('motivoDeRechazoDeEnvio da la frase de cada caso', () => {
  assert.equal(motivoDeRechazoDeEnvio({ via: 'voz', voz: { aplica: false } }), 'Para enviar por voz necesito reconocer tu voz: toca «Mi voz». Mientras tanto, púlsalo tú.');
  assert.equal(motivoDeRechazoDeEnvio({ via: 'voz', voz: { aplica: true, coincide: false } }), 'Esa no es la voz que tengo registrada; no lo envío.');
  assert.match(motivoDeRechazoDeEnvio({ via: 'voz', voz: { aplica: true, coincide: false, error: 'x' } }), /No pude comprobar tu voz/);
});

test('proponerEnvio lee el asunto actual, pide confirmación y limpia al enviar', async () => {
  const f = falso(async () => ({ stdout: 'Asunto editado\n' }));
  let limpiado = 0;
  const correo = { servicio: 'mail', referencia: '9', para: PARA, nombre: 'Juan', asunto: ASUNTO };
  const propuesta = await proponerEnvio(correo, { ...mac(f.ejecutar), limpiar: () => limpiado++ });
  assert.equal(propuesta.confirmar, '¿Envío el correo a Juan con el asunto «Asunto editado»?');
  assert.equal(propuesta.exigeVozVerificada, true);
  assert.equal(propuesta.siNo, 'Vale, no lo envío; el borrador sigue abierto.');
  assert.equal(f.llamadas.length, 1, 'todavía no se envió');
  assert.equal(limpiado, 0);
  const resultado = await propuesta.alConfirmar();
  assert.deepEqual(resultado, { hecho: true, frase: 'Listo, envié el correo a Juan.' });
  assert.equal(f.llamadas[1].argumentos[1], 'enviar');
  assert.equal(limpiado, 1);
});

test('proponerEnvio en Gmail usa el asunto original y avisa que no puede comprobar el envío', async () => {
  const f = falso();
  const propuesta = await proponerEnvio({ servicio: 'gmail', referencia: '1', para: PARA, nombre: '', asunto: ASUNTO }, win(f.ejecutar));
  assert.equal(propuesta.confirmar, `¿Envío el correo a ${PARA} con el asunto «${ASUNTO}»?`);
  assert.equal(f.llamadas.length, 0);
  assert.deepEqual(await propuesta.alConfirmar(), { hecho: true, frase: 'Pulsé Enviar en Gmail; revisa que haya salido.' });
});

test('proponerEnvio: mailto, sin destinatario, sin id o borrador cerrado no piden confirmar', async () => {
  const f = falso();
  assert.equal((await proponerEnvio({ servicio: 'mailto', para: PARA }, mac(f.ejecutar))).frase, 'Con tu app de correo predeterminada no puedo enviarlo; pulsa Enviar tú.');
  assert.match((await proponerEnvio({ servicio: 'mail', referencia: '1', para: '' }, mac(f.ejecutar))).frase, /no tiene destinatario/);
  assert.match((await proponerEnvio({ servicio: 'mail', referencia: null, para: PARA }, mac(f.ejecutar))).frase, /pulsa Enviar tú/);
  assert.equal(f.llamadas.length, 0);

  let limpiado = 0;
  const cerrado = falso(async () => { throw falla({ code: 1, stderr: 'ya no encuentro ese borrador en Mail; ¿lo cerraste? (3)' }); });
  const r = await proponerEnvio({ servicio: 'mail', referencia: '1', para: PARA }, { ...mac(cerrado.ejecutar), limpiar: () => limpiado++ });
  assert.equal(r.hecho, false);
  assert.match(r.frase, /Ya no encuentro ese borrador en Mail/);
  assert.equal(limpiado, 1);
});

test('si el envío es incierto se limpia y no se reintenta; si falta un permiso se conserva', async () => {
  const correo = { servicio: 'mail', referencia: '9', para: PARA, nombre: '', asunto: ASUNTO };
  let paso = 0;
  const tiempo = falso(async () => {
    if (paso++ === 0) return { stdout: 'Hola' };
    throw falla({ killed: true, signal: 'SIGTERM' });
  });
  let limpiado = 0;
  const propuesta = await proponerEnvio(correo, { ...mac(tiempo.ejecutar), limpiar: () => limpiado++ });
  const incierto = await propuesta.alConfirmar();
  assert.equal(incierto.hecho, false);
  assert.match(incierto.frase, /revisa Enviados antes de repetir/);
  assert.equal(limpiado, 1);
  assert.equal(tiempo.llamadas.length, 2);

  let pasos = 0;
  const permiso = falso(async () => {
    if (pasos++ === 0) return { stdout: 'Hola' };
    throw falla({ code: 1, stderr: '(-1743)' });
  });
  let limpio2 = 0;
  const otra = await proponerEnvio(correo, { ...mac(permiso.ejecutar), limpiar: () => limpio2++ });
  assert.match((await otra.alConfirmar()).frase, /Automatización/);
  assert.equal(limpio2, 0);
});
