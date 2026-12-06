const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const { esDireccionValida, armarMailto, armarEnlaceDeGmail } = require('./correo');
const { rutaDeWindows } = require('./sistema');

// Un adaptador por servicio para abrir el correo ya redactado y, solo cuando el
// usuario lo pide con su voz verificada o por escrito y lo confirma, enviarlo
// manejando la aplicación que ya tiene. Los guiones son fijos: los datos viajan
// por argv (AppleScript) o por variables de entorno (PowerShell), nunca dentro
// del texto del guion. `ejecutar`, `plataforma` y `entorno` se inyectan en las pruebas.

const correr = promisify(execFile);

const OSASCRIPT = '/usr/bin/osascript';
const ABRIR_EN_MAIL = path.join(__dirname, 'correo-mail-abrir.applescript');
const ENVIAR_EN_MAIL = path.join(__dirname, 'correo-mail-enviar.applescript');
const PULSAR_ENVIAR_EN_GMAIL_MAC = path.join(__dirname, 'correo-gmail-enviar.applescript');
const CONTAR_CUENTAS_DE_MAIL = 'tell application "Mail" to count of accounts';

const TIEMPO_DE_DETECCION = 10_000;
const TIEMPO_DE_AUTOMATIZACION = 20_000;

const LARGO_MAXIMO_DE_ASUNTO = 120;
const LARGO_MAXIMO_DE_CUERPO = 5000;

const MODOS = ['auto', 'app', 'gmail', 'mail', 'outlook'];
const NOMBRE_DEL_SERVICIO = { mail: 'Mail', outlook: 'Outlook', gmail: 'Gmail', mailto: 'tu app de correo' };

const FRASE_MAILTO = 'Con tu app de correo predeterminada no puedo enviarlo; pulsa Enviar tú.';
const FRASE_SIN_VOZ_REGISTRADA = 'Para enviar por voz necesito reconocer tu voz: toca «Mi voz». Mientras tanto, púlsalo tú.';
const FRASE_VOZ_AJENA = 'Esa no es la voz que tengo registrada; no lo envío.';
const FRASE_VOZ_SIN_COMPROBAR = 'No pude comprobar tu voz, así que no lo envío. Púlsalo tú.';
const FRASE_SIN_PENDIENTE = 'Ya no tengo un correo pendiente.';
const FRASE_SI_NO_LO_ENVIA = 'Vale, no lo envío; el borrador sigue abierto.';

// Las referencias vuelven de la aplicación y se vuelven a pasar como dato:
// se revisan igual.
const ID_DE_MAIL = /^\d{1,12}$/;
const ID_DE_OUTLOOK = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Outlook clásico, por COM. Un guion fijo por operación; los datos van en NUBE_*.
// La marca NubeId identifica el borrador: Node genera un id aleatorio por correo.
const GUION_DE_OUTLOOK_ABRIR = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $o = New-Object -ComObject Outlook.Application
  $m = $o.CreateItem(0)
  $m.To = $env:NUBE_PARA
  $m.Subject = $env:NUBE_ASUNTO
  $m.Body = $env:NUBE_CUERPO -replace '\r?\n', [Environment]::NewLine
  $p = $m.UserProperties.Add('NubeId', 1)
  $p.Value = $env:NUBE_ID
  $m.Display()
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

// Recorre las ventanas de redacción abiertas hasta dar con la que lleva la
// marca NubeId; si el usuario la cerró, sale con código 3.
const GUION_DE_OUTLOOK_ASUNTO = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $o = New-Object -ComObject Outlook.Application
  $encontrado = $null
  foreach ($i in $o.Inspectors) {
    try {
      $p = $i.CurrentItem.UserProperties.Find('NubeId')
      if ($p -and $p.Value -eq $env:NUBE_ID) { $encontrado = $i; break }
    } catch { }
  }
  if (-not $encontrado) {
    [Console]::Error.WriteLine('borrador no encontrado')
    exit 3
  }
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
  [Console]::Out.Write($encontrado.CurrentItem.Subject)
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

const GUION_DE_OUTLOOK_ENVIAR = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $o = New-Object -ComObject Outlook.Application
  $encontrado = $null
  foreach ($i in $o.Inspectors) {
    try {
      $p = $i.CurrentItem.UserProperties.Find('NubeId')
      if ($p -and $p.Value -eq $env:NUBE_ID) { $encontrado = $i; break }
    } catch { }
  }
  if (-not $encontrado) {
    [Console]::Error.WriteLine('borrador no encontrado')
    exit 3
  }
  $encontrado.CurrentItem.Send()
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`;

// Solo se pulsa si Windows activa una ventana titulada Gmail (AppActivate
// coincide con títulos que terminan en "Gmail"). Sin Add-Type: los antivirus desconfían.
// AppActivate con un título solo acepta ventanas que empiezan o terminan con
// él, y los navegadores terminan en "- Google Chrome" o "- Brave". Por eso se
// busca el proceso cuya ventana menciona Gmail y se activa por su número.
const GUION_DE_GMAIL_EN_WINDOWS = String.raw`
$w = New-Object -ComObject WScript.Shell
$p = Get-Process | Where-Object { $_.MainWindowTitle -like '*Gmail*' } | Select-Object -First 1
if (-not $p) { exit 4 }
if (-not $w.AppActivate($p.Id)) { exit 4 }
Start-Sleep -Milliseconds 400
$w.SendKeys('^{ENTER}')
`;

class ErrorDeCorreo extends Error {
  // tipo: invalido, permiso, no-pulse, sin-borrador, tiempo, otro
  constructor(mensaje, tipo = 'otro') {
    super(mensaje);
    this.tipo = tipo;
  }
}

const salidaDe = (resultado) => String(typeof resultado === 'string' ? resultado : (resultado?.stdout ?? '')).replace(/^﻿/, '').trim();

// ---- Qué servicio usar ----

const detecciones = new Map();

// Para las pruebas y para quien cambie de cuenta de Mail con la app abierta.
function olvidarDeteccion() {
  detecciones.clear();
}

async function macTieneCuentaEnMail(ejecutar) {
  try {
    const resultado = await ejecutar(OSASCRIPT, ['-e', CONTAR_CUENTAS_DE_MAIL], { timeout: TIEMPO_DE_DETECCION });
    return Number.parseInt(salidaDe(resultado), 10) > 0;
  } catch {
    return false;
  }
}

async function windowsTieneOutlookClasico(ejecutar, entorno) {
  try {
    await ejecutar(rutaDeWindows(['System32', 'reg.exe'], entorno), ['query', 'HKCR\\Outlook.Application\\CLSID'], {
      windowsHide: true,
      timeout: TIEMPO_DE_DETECCION,
    });
    return true;
  } catch {
    return false;
  }
}

async function elegirServicio(modo, plataforma, ejecutar, entorno) {
  if (modo === 'gmail') return 'gmail';
  if (plataforma === 'win32') {
    if (modo === 'mail') return 'mailto';
    const hay = await windowsTieneOutlookClasico(ejecutar, entorno);
    if (modo === 'auto') return hay ? 'outlook' : 'gmail';
    return hay ? 'outlook' : 'mailto';
  }
  // Outlook en Mac no se automatiza.
  if (modo === 'outlook') return 'mailto';
  if (modo === 'mail') return 'mail';
  return (await macTieneCuentaEnMail(ejecutar)) ? 'mail' : 'gmail';
}

// Devuelve 'mail', 'outlook', 'gmail' o 'mailto'. Un valor desconocido cuenta como "auto".
// Se calcula una vez por sesión para no lanzar Mail ni reg.exe con cada correo.
function detectarServicio(abrirCon, { plataforma = process.platform, ejecutar = correr, entorno = process.env } = {}) {
  const modo = MODOS.includes(abrirCon) ? abrirCon : 'auto';
  const clave = `${plataforma === 'win32' ? 'win32' : 'mac'}:${modo}`;
  if (!detecciones.has(clave)) detecciones.set(clave, elegirServicio(modo, plataforma, ejecutar, entorno));
  return detecciones.get(clave);
}

// ---- Validación: los datos entran a un guion o a una aplicación ----

function invalido(motivo) {
  return new ErrorDeCorreo(motivo, 'invalido');
}

// `para` puede ir vacío: el borrador queda abierto para completarlo, pero no se envía por voz.
function validarBorrador({ para = '', asunto, cuerpo }) {
  if (para !== '' && !esDireccionValida(para)) throw invalido('la dirección de correo no es válida');
  if (typeof asunto !== 'string' || asunto.length < 1 || asunto.length > LARGO_MAXIMO_DE_ASUNTO || /[\r\n\0]/.test(asunto)) {
    throw invalido(`el asunto debe tener de 1 a ${LARGO_MAXIMO_DE_ASUNTO} caracteres en una sola línea`);
  }
  if (typeof cuerpo !== 'string' || cuerpo.length < 1 || cuerpo.length > LARGO_MAXIMO_DE_CUERPO || cuerpo.includes('\0')) {
    throw invalido(`el mensaje debe tener de 1 a ${LARGO_MAXIMO_DE_CUERPO} caracteres`);
  }
}

// ---- Errores en lenguaje hablado ----

function traducirError(error, { servicio, operacion }) {
  if (error instanceof ErrorDeCorreo) return error;
  const texto = `${error?.stderr ?? ''} ${error?.message ?? ''}`;
  const nombre = NOMBRE_DEL_SERVICIO[servicio];
  const enviando = operacion === 'enviar';
  if (error?.killed || error?.signal === 'SIGTERM' || error?.code === 'ETIMEDOUT') {
    return new ErrorDeCorreo(
      enviando ? `${nombre} tardó demasiado en responder; revisa Enviados antes de repetir.` : `${nombre} no respondió a tiempo.`,
      'tiempo',
    );
  }
  if (error?.code === 3 || /ya no encuentro ese borrador|borrador no encontrado/i.test(texto)) {
    return new ErrorDeCorreo(`Ya no encuentro ese borrador en ${nombre}; ¿lo cerraste?`, 'sin-borrador');
  }
  const sinAutorizacion = /-1743|not authorized|no autoriz/i.test(texto);
  const sinAccesibilidad = /\b1002\b|-25211|not allowed (?:to send keystrokes|assistive)/i.test(texto);
  if (servicio === 'gmail') {
    // Código 4: ninguna ventana de Gmail. Cualquier otro fallo también deja el botón sin pulsar.
    const aclaracion = sinAccesibilidad ? ' Dale permiso de Accesibilidad a Nube en Ajustes del Sistema, Privacidad y seguridad.' : '';
    return new ErrorDeCorreo(`No pude pulsar Enviar en Gmail; púlsalo tú.${aclaracion}`, 'no-pulse');
  }
  if (sinAutorizacion) {
    return new ErrorDeCorreo(`macOS no me dejó controlar ${nombre}. Actívalo en Ajustes del Sistema, Privacidad y seguridad, Automatización.`, 'permiso');
  }
  if (enviando) return new ErrorDeCorreo(`No sé si ${nombre} lo envió; revisa Enviados antes de repetir.`, 'otro');
  return new ErrorDeCorreo(`No pude hablar con ${nombre}.`, 'otro');
}

// ---- Abrir ----

async function abrirEnMail(datos, { ejecutar }) {
  validarBorrador(datos);
  const resultado = await ejecutar(OSASCRIPT, [ABRIR_EN_MAIL, datos.para, datos.asunto, datos.cuerpo], { timeout: TIEMPO_DE_AUTOMATIZACION });
  const id = salidaDe(resultado);
  return { referencia: ID_DE_MAIL.test(id) ? id : null, recortado: false };
}

async function abrirEnOutlook(datos, { ejecutar, entorno, nuevoId }) {
  validarBorrador(datos);
  const id = nuevoId();
  await ejecutar(rutaDePowerShell(entorno), ['-NoProfile', '-NonInteractive', '-Command', GUION_DE_OUTLOOK_ABRIR], {
    env: { ...entorno, NUBE_PARA: datos.para, NUBE_ASUNTO: datos.asunto, NUBE_CUERPO: datos.cuerpo, NUBE_ID: id },
    windowsHide: true,
    timeout: TIEMPO_DE_AUTOMATIZACION,
  });
  return { referencia: id, recortado: false };
}

async function abrirEnGmail(datos, { abrirEnlace, ahora }) {
  const { url, recortado } = armarEnlaceDeGmail(datos);
  await abrirEnlace(url);
  // Gmail no da id: la marca de tiempo solo distingue un correo de otro.
  return { referencia: String(ahora()), recortado };
}

async function abrirPorMailto(datos, { abrirMailto }) {
  const { url, recortado } = armarMailto(datos);
  await abrirMailto(url);
  return { referencia: null, recortado };
}

const ABRIR = { mail: abrirEnMail, outlook: abrirEnOutlook, gmail: abrirEnGmail, mailto: abrirPorMailto };

// Lo que llega undefined (acciones.js pasa lo que tiene el entorno) usa el valor real.
function dependencias(deps = {}) {
  const dadas = Object.fromEntries(Object.entries(deps).filter(([, valor]) => valor !== undefined));
  return {
    plataforma: process.platform,
    ejecutar: correr,
    entorno: process.env,
    ahora: Date.now,
    nuevoId: randomUUID,
    ...dadas,
  };
}

function rutaDePowerShell(entorno) {
  return rutaDeWindows(['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'], entorno);
}

// Abre el borrador en `servicio`. Si Mail u Outlook fallan (permiso de
// Automatización, Outlook que no responde, datos que no caben), cae a Gmail y
// lo dice en `aviso`. Devuelve { servicio, referencia, recortado, aviso }.
async function abrirBorrador(servicio, datos, deps) {
  const d = dependencias(deps);
  try {
    return { servicio, aviso: '', ...(await ABRIR[servicio](datos, d)) };
  } catch (error) {
    if (servicio !== 'mail' && servicio !== 'outlook') throw error;
    const motivo = traducirError(error, { servicio, operacion: 'abrir' });
    const abierto = await abrirEnGmail(datos, d);
    const porQue = motivo.tipo === 'otro' ? '' : ` (${motivo.message.replace(/\.$/, '')})`;
    return { servicio: 'gmail', aviso: `No pude abrirlo en ${NOMBRE_DEL_SERVICIO[servicio]}${porQue}; lo abrí en Gmail.`, ...abierto };
  }
}

// ---- Leer el asunto y enviar ----

function referenciaValida(servicio, referencia) {
  if (servicio === 'mail') return ID_DE_MAIL.test(referencia ?? '');
  if (servicio === 'outlook') return ID_DE_OUTLOOK.test(referencia ?? '');
  return false;
}

async function operarEnMail(modo, correo, { ejecutar }) {
  const resultado = await ejecutar(OSASCRIPT, [ENVIAR_EN_MAIL, modo, correo.referencia], { timeout: TIEMPO_DE_AUTOMATIZACION });
  return salidaDe(resultado);
}

async function operarEnOutlook(guion, correo, { ejecutar, entorno }) {
  const resultado = await ejecutar(rutaDePowerShell(entorno), ['-NoProfile', '-NonInteractive', '-Command', guion], {
    env: { ...entorno, NUBE_ID: correo.referencia },
    windowsHide: true,
    timeout: TIEMPO_DE_AUTOMATIZACION,
  });
  return salidaDe(resultado);
}

async function pulsarEnviarEnGmail({ ejecutar, plataforma, entorno }) {
  if (plataforma === 'win32') {
    await ejecutar(rutaDePowerShell(entorno), ['-NoProfile', '-NonInteractive', '-Command', GUION_DE_GMAIL_EN_WINDOWS], {
      windowsHide: true,
      timeout: TIEMPO_DE_AUTOMATIZACION,
    });
    return;
  }
  await ejecutar(OSASCRIPT, [PULSAR_ENVIAR_EN_GMAIL_MAC], { timeout: TIEMPO_DE_AUTOMATIZACION });
}

// El asunto que tiene ahora el borrador, para leerlo antes de confirmar. En
// Gmail no hay manera de leerlo: se usa el original.
async function leerAsuntoActual(correo, deps) {
  const d = dependencias(deps);
  if (correo.servicio === 'gmail') return correo.asunto;
  try {
    if (!referenciaValida(correo.servicio, correo.referencia)) throw invalido('no tengo cómo identificar ese borrador');
    if (correo.servicio === 'mail') return (await operarEnMail('asunto', correo, d)) || correo.asunto;
    if (correo.servicio === 'outlook') return (await operarEnOutlook(GUION_DE_OUTLOOK_ASUNTO, correo, d)) || correo.asunto;
  } catch (error) {
    throw traducirError(error, { servicio: correo.servicio, operacion: 'leer' });
  }
  throw invalido(FRASE_MAILTO);
}

// Envía lo que esté en la ventana del correo. Devuelve { pulsado } (true en
// Gmail, donde no se puede comprobar el resultado). Lanza ErrorDeCorreo.
async function enviarCorreo(correo, deps) {
  const d = dependencias(deps);
  try {
    if (correo.servicio === 'gmail') {
      await pulsarEnviarEnGmail(d);
      return { pulsado: true };
    }
    if (!referenciaValida(correo.servicio, correo.referencia)) throw invalido('no tengo cómo identificar ese borrador');
    if (correo.servicio === 'mail') await operarEnMail('enviar', correo, d);
    else if (correo.servicio === 'outlook') await operarEnOutlook(GUION_DE_OUTLOOK_ENVIAR, correo, d);
    else throw invalido(FRASE_MAILTO);
    return { pulsado: false };
  } catch (error) {
    throw traducirError(error, { servicio: correo.servicio, operacion: 'enviar' });
  }
}

// ---- Quién puede pedir el envío ----

// Más estricto que puedeOrdenar: sin huella de voz, cualquier voz pasa ahí,
// pero enviar un correo exige el teclado o una voz que coincida con la registrada.
function vozVerificadaParaEnviar(origen) {
  if (origen?.via === 'texto') return true;
  return origen?.via === 'voz' && origen.voz?.aplica === true && origen.voz?.coincide === true;
}

function motivoDeRechazoDeEnvio(origen) {
  if (origen?.via === 'voz' && !origen.voz?.aplica) return FRASE_SIN_VOZ_REGISTRADA;
  if (origen?.voz?.error) return FRASE_VOZ_SIN_COMPROBAR;
  return FRASE_VOZ_AJENA;
}

// Prepara la pregunta de confirmación. Devuelve un resultado como el de las
// acciones: { confirmar, alConfirmar, ... } o { hecho: false, frase }.
// `limpiar` borra el correo pendiente; se llama cuando ya no tiene sentido repetir.
async function proponerEnvio(correo, { limpiar = () => {}, ...deps } = {}) {
  const fallo = (frase) => ({ hecho: false, frase });
  if (correo.servicio === 'mailto') return fallo(FRASE_MAILTO);
  if (!correo.para) return fallo('Ese correo no tiene destinatario; complétalo y púlsalo tú.');
  if ((correo.servicio === 'mail' || correo.servicio === 'outlook') && !referenciaValida(correo.servicio, correo.referencia)) {
    return fallo(`No pude identificar ese borrador en ${NOMBRE_DEL_SERVICIO[correo.servicio]}; pulsa Enviar tú.`);
  }

  let asunto;
  try {
    asunto = await leerAsuntoActual(correo, deps);
  } catch (error) {
    if (error.tipo === 'sin-borrador') limpiar();
    return fallo(error.message);
  }

  const quien = correo.nombre || correo.para;
  return {
    confirmar: `¿Envío el correo a ${quien} con el asunto «${asunto}»?`,
    exigeVozVerificada: true,
    siNo: FRASE_SI_NO_LO_ENVIA,
    alConfirmar: async () => {
      try {
        const { pulsado } = await enviarCorreo(correo, deps);
        limpiar();
        return { hecho: true, frase: pulsado ? 'Pulsé Enviar en Gmail; revisa que haya salido.' : `Listo, envié el correo a ${quien}.` };
      } catch (error) {
        // Con un permiso que falta o un botón que no se pudo pulsar no salió
        // nada: se conserva el correo para volver a pedirlo. Lo demás no se reintenta.
        if (error.tipo !== 'permiso' && error.tipo !== 'no-pulse') limpiar();
        return fallo(error.message);
      }
    },
  };
}

module.exports = {
  FRASE_SIN_PENDIENTE,
  NOMBRE_DEL_SERVICIO,
  ErrorDeCorreo,
  detectarServicio,
  olvidarDeteccion,
  validarBorrador,
  abrirBorrador,
  leerAsuntoActual,
  enviarCorreo,
  proponerEnvio,
  vozVerificadaParaEnviar,
  motivoDeRechazoDeEnvio,
};
