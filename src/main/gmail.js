const tls = require('node:tls');
const crypto = require('node:crypto');

// Gmail real, sin dependencias: SMTP e IMAP sobre TLS con node:tls. Los dos
// servidores están fijos aquí y ninguna función acepta otro. La contraseña de
// aplicación solo pasa por estos argumentos: no se registra ni se devuelve.

const SMTP = Object.freeze({ host: 'smtp.gmail.com', puerto: 465 });
const IMAP = Object.freeze({ host: 'imap.gmail.com', puerto: 993 });

// Un servidor que no deja de hablar no puede llenar la memoria.
const LIMITE_DE_LECTURA = 300 * 1024;
const TIEMPO_DE_INACTIVIDAD = 25_000;
const BYTES_DE_CORREO = 100000;
const CARACTERES_DE_TEXTO = 6000;
const PROFUNDIDAD_MAXIMA = 5;
const PARTES_MAXIMAS = 50;
const CORREOS_RECIENTES = 5;

const LARGO_MAXIMO_DE_DIRECCION = 254;
const LARGO_MAXIMO_DE_ASUNTO = 120;
const LARGO_MAXIMO_DE_CUERPO = 2500;
const DIRECCION_DEL_KIT = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
const CLAVE_DE_APLICACION = /^[A-Za-z]{16}$/;

const MENSAJE_DE_CUENTA = 'Google rechazó la cuenta o la contraseña de aplicación';

function esDireccionDelKit(direccion) {
  return typeof direccion === 'string' && direccion.length <= LARGO_MAXIMO_DE_DIRECCION && DIRECCION_DEL_KIT.test(direccion);
}

function normalizarClave(clave) {
  // Google la muestra en cuatro grupos, a veces con espacios duros al copiarla.
  return typeof clave === 'string' ? clave.replace(/[ \u00a0]+/g, '') : '';
}

function esClaveDeAplicacion(clave) {
  return CLAVE_DE_APLICACION.test(normalizarClave(clave));
}

// Lo que se muestra o se dice en voz alta viene de un tercero: fuera los
// caracteres de control (salvo salto de línea y tabulación) y los de dirección
// bidi, que sirven para disfrazar texto.
function limpiarParaMostrar(texto) {
  return String(texto ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/(?![\n\t])\p{Cc}|[‪-‮⁦-⁩‎‏؜]/gu, '');
}

// Quita del mensaje de un error todo lo que se parezca a un secreto.
function sinSecretos(texto, secretos) {
  let limpio = String(texto);
  for (const secreto of secretos) if (secreto) limpio = limpio.split(secreto).join('***');
  return limpio;
}

// ---------------------------------------------------------------------------
// Conexión

// `crearSocket` se puede cambiar para probar con un servidor falso; con el
// socket TLS real, la verificación del certificado queda activa por defecto.
function conectar(destino, { crearSocket = tls.connect, tiempo = TIEMPO_DE_INACTIVIDAD, limite = LIMITE_DE_LECTURA } = {}) {
  const fijo = [SMTP, IMAP].find((servidor) => servidor.host === destino?.host && servidor.puerto === destino?.puerto);
  if (!fijo) throw new Error('Solo me conecto a los servidores de Gmail.');
  const socket = crearSocket({ host: fijo.host, port: fijo.puerto, servername: fijo.host, minVersion: 'TLSv1.2' });

  let pendiente = Buffer.alloc(0);
  let leidos = 0;
  let fallo = null;
  let cerrada = false;
  let espera = null;
  let temporizador = null;

  const apagarTemporizador = () => clearTimeout(temporizador);
  const reiniciarTemporizador = () => {
    apagarTemporizador();
    temporizador = setTimeout(() => romper(new Error(`${fijo.host} no respondió a tiempo.`)), tiempo);
  };

  function romper(error) {
    if (fallo || cerrada) return;
    fallo = error;
    apagarTemporizador();
    socket.destroy();
    if (espera) {
      const { rechazar } = espera;
      espera = null;
      rechazar(error);
    }
  }

  function avanzar() {
    if (!espera) return;
    let resultado;
    try {
      resultado = espera.extraer(pendiente);
    } catch (error) {
      return romper(error);
    }
    if (!resultado) return;
    pendiente = pendiente.subarray(resultado.consumido);
    const { resolver } = espera;
    espera = null;
    apagarTemporizador();
    resolver(resultado.valor);
  }

  socket.on('data', (trozo) => {
    leidos += trozo.length;
    if (leidos > limite) return romper(new Error('La respuesta del servidor es demasiado grande; corté la conexión.'));
    pendiente = Buffer.concat([pendiente, trozo]);
    if (espera) reiniciarTemporizador();
    avanzar();
  });
  socket.on('error', (error) => romper(new Error(`Falló la conexión segura con ${fijo.host}: ${error.message}`)));
  socket.on('close', () => romper(new Error(`${fijo.host} cerró la conexión.`)));
  socket.on('end', () => romper(new Error(`${fijo.host} cerró la conexión.`)));

  return {
    escribir(datos) {
      if (fallo) throw fallo;
      socket.write(datos);
    },
    // `extraer` mira lo recibido y devuelve null si falta más, o
    // { valor, consumido } cuando ya hay una respuesta completa.
    esperar(extraer) {
      return new Promise((resolver, rechazar) => {
        if (fallo) {
          // Lo último que dijo el servidor pudo llegar junto con el cierre.
          try {
            const resultado = extraer(pendiente);
            if (resultado) {
              pendiente = pendiente.subarray(resultado.consumido);
              return resolver(resultado.valor);
            }
          } catch {
            // se informa el fallo de conexión
          }
          return rechazar(fallo);
        }
        espera = { extraer, resolver, rechazar };
        reiniciarTemporizador();
        avanzar();
      });
    },
    cerrar() {
      if (cerrada) return;
      cerrada = true;
      apagarTemporizador();
      espera = null;
      try {
        socket.end();
      } catch {
        // ya estaba cerrado
      }
      const cierre = setTimeout(() => socket.destroy(), 1000);
      cierre.unref?.();
    },
  };
}

// ---------------------------------------------------------------------------
// Validación y armado del mensaje

function validarCorreo({ para, asunto, cuerpo }) {
  if (!esDireccionDelKit(para)) throw new Error('El destinatario no es una dirección de correo válida.');
  if (typeof asunto !== 'string' || asunto.length < 1 || asunto.length > LARGO_MAXIMO_DE_ASUNTO || !asunto.trim()) {
    throw new Error(`El asunto debe tener entre 1 y ${LARGO_MAXIMO_DE_ASUNTO} caracteres.`);
  }
  if (/[\r\n\0]/.test(asunto)) throw new Error('El asunto no puede tener saltos de línea ni caracteres nulos.');
  if (typeof cuerpo !== 'string' || cuerpo.length < 1 || cuerpo.length > LARGO_MAXIMO_DE_CUERPO || !cuerpo.trim()) {
    throw new Error(`El mensaje debe tener entre 1 y ${LARGO_MAXIMO_DE_CUERPO} caracteres.`);
  }
  if (cuerpo.includes('\0')) throw new Error('El mensaje no puede tener caracteres nulos.');
}

function trozosDe(texto, largo) {
  const trozos = [];
  for (let i = 0; i < texto.length; i += largo) trozos.push(texto.slice(i, i + largo));
  return trozos;
}

// Un asunto con tildes va en palabras codificadas (RFC 2047) de a lo sumo 75
// caracteres, sin partir ningún carácter por la mitad.
function codificarAsunto(asunto) {
  if (!/[^\x20-\x7E]/.test(asunto) && !asunto.includes('=?')) return asunto;
  const palabras = [];
  let actual = '';
  for (const letra of asunto) {
    if (Buffer.byteLength(actual + letra) > 45) {
      palabras.push(actual);
      actual = '';
    }
    actual += letra;
  }
  if (actual) palabras.push(actual);
  return palabras.map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
}

function fechaRfc5322(fecha) {
  if (!(fecha instanceof Date) || Number.isNaN(fecha.getTime())) throw new Error('La fecha del correo no es válida.');
  return fecha.toUTCString().replace('GMT', '+0000');
}

// Una línea que empiece con punto lleva otro: así no termina el DATA antes de tiempo.
function rellenarPuntos(mensaje) {
  return mensaje
    .split('\r\n')
    .map((linea) => (linea.startsWith('.') ? `.${linea}` : linea))
    .join('\r\n');
}

function armarMensaje({ de, para, asunto, cuerpo, fecha = new Date(), id = crypto.randomUUID() }) {
  if (!esDireccionDelKit(de)) throw new Error('El remitente no es una dirección de correo válida.');
  validarCorreo({ para, asunto, cuerpo });
  if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new Error('El identificador del mensaje no es válido.');

  const texto = cuerpo.replace(/\r\n|\r|\n/g, '\r\n');
  const base64 = trozosDe(Buffer.from(texto, 'utf8').toString('base64'), 76).join('\r\n');
  const cabeceras = [
    `From: <${de}>`,
    `To: <${para}>`,
    `Subject: ${codificarAsunto(asunto)}`,
    `Date: ${fechaRfc5322(fecha)}`,
    `Message-ID: <${id}@nube.local>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  return rellenarPuntos(`${cabeceras.join('\r\n')}\r\n\r\n${base64}\r\n`);
}

// ---------------------------------------------------------------------------
// SMTP

function extraerRespuestaSmtp(buffer) {
  const texto = buffer.toString('latin1');
  const lineas = [];
  let posicion = 0;
  for (;;) {
    const fin = texto.indexOf('\n', posicion);
    if (fin < 0) return null;
    const linea = texto.slice(posicion, fin).replace(/\r$/, '');
    posicion = fin + 1;
    const partes = /^(\d{3})([ -]|$)(.*)$/.exec(linea);
    if (!partes) throw new Error('El servidor SMTP respondió algo que no entiendo.');
    lineas.push(partes[3]);
    if (partes[2] !== '-') return { valor: { codigo: Number(partes[1]), texto: lineas.join(' ') }, consumido: posicion };
  }
}

function errorDeRespuesta(etapa, respuesta) {
  return new Error(`Gmail respondió ${respuesta.codigo} ${etapa}: ${respuesta.texto.slice(0, 120)}`.trim());
}

async function enviarCorreo({ usuario, clave, para, asunto, cuerpo }, opciones = {}) {
  if (!esDireccionDelKit(usuario)) throw new Error('La dirección de tu cuenta no es válida.');
  const secreto = normalizarClave(clave);
  if (!CLAVE_DE_APLICACION.test(secreto)) throw new Error('Debe ser la contraseña de aplicación de 16 letras, no tu contraseña normal');
  const mensaje = armarMensaje({ de: usuario, para, asunto, cuerpo, fecha: opciones.fecha, id: opciones.id });
  const autenticacion = Buffer.from(`\0${usuario}\0${secreto}`).toString('base64');

  const conexion = conectar(SMTP, opciones);
  let despuesDelPunto = false;
  const paso = async (comando, aceptados, etapa, alRechazar) => {
    if (comando !== null) conexion.escribir(`${comando}\r\n`);
    const respuesta = await conexion.esperar(extraerRespuestaSmtp);
    if (aceptados.includes(respuesta.codigo)) return respuesta;
    throw alRechazar?.(respuesta) ?? errorDeRespuesta(etapa, respuesta);
  };

  try {
    await paso(null, [220], 'al conectar');
    await paso('EHLO nube.local', [250], 'al saludar');
    await paso(`AUTH PLAIN ${autenticacion}`, [235], 'a la autenticación', (r) =>
      r.codigo === 535 || r.codigo === 534 ? new Error(MENSAJE_DE_CUENTA) : null,
    );
    await paso(`MAIL FROM:<${usuario}>`, [250], 'al indicar el remitente');
    await paso(`RCPT TO:<${para}>`, [250, 251], 'al indicar el destinatario', () => new Error('El servidor rechazó el destinatario'));
    await paso('DATA', [354], 'al pedir enviar el mensaje');
    despuesDelPunto = true;
    conexion.escribir(`${mensaje}.\r\n`);
    await paso(null, [250], 'al recibir el mensaje');
    try {
      conexion.escribir('QUIT\r\n');
    } catch {
      // el correo ya fue aceptado
    }
    return { aceptado: true };
  } catch (error) {
    const causa = sinSecretos(error.message, [secreto, autenticacion]);
    if (despuesDelPunto) {
      const incierto = new Error(`No supe si Google recibió el correo (${causa})`);
      incierto.incierto = true;
      throw incierto;
    }
    throw new Error(causa);
  } finally {
    conexion.cerrar();
  }
}

// ---------------------------------------------------------------------------
// MIME mínimo. Todo se procesa como texto latin1 para no perder ningún byte
// y se decodifica al final con el charset de cada parte.

const CODIFICACIONES = {
  'utf-8': 'utf-8',
  utf8: 'utf-8',
  'iso-8859-1': 'iso-8859-1',
  latin1: 'iso-8859-1',
  'windows-1252': 'windows-1252',
  cp1252: 'windows-1252',
  'us-ascii': 'us-ascii',
  ascii: 'us-ascii',
};

function decodificar(bytes, charset) {
  const nombre = CODIFICACIONES[String(charset ?? 'utf-8').toLowerCase().replace(/\*.*$/, '')] ?? 'utf-8';
  return new TextDecoder(nombre).decode(bytes);
}

function bytesDeQ(texto) {
  const bytes = [];
  for (let i = 0; i < texto.length; i++) {
    const hex = texto[i] === '=' ? /^[0-9A-Fa-f]{2}$/.exec(texto.slice(i + 1, i + 3)) : null;
    if (hex) {
      bytes.push(parseInt(hex[0], 16));
      i += 2;
    } else {
      bytes.push(texto[i] === '_' ? 0x20 : texto.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

// "=?UTF-8?B?...?=" y "=?ISO-8859-1?Q?...?=". Las palabras seguidas del mismo
// charset se juntan antes de decodificar: un carácter puede venir partido.
function decodificarPalabras(valor) {
  const palabra = '=\\?[^?\\s]+\\?[BbQq]\\?[^?\\s]*\\?=';
  const corridas = new RegExp(`${palabra}(?:\\s+${palabra})*`, 'g');
  return String(valor).replace(corridas, (corrida) => {
    let salida = '';
    let grupo = null;
    const cerrar = () => {
      if (grupo) salida += decodificar(Buffer.concat(grupo.bytes), grupo.charset);
      grupo = null;
    };
    for (const [, charset, codigo, datos] of corrida.matchAll(/=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g)) {
      const bytes = codigo.toUpperCase() === 'B' ? Buffer.from(datos, 'base64') : bytesDeQ(datos);
      if (grupo && grupo.charset.toLowerCase() === charset.toLowerCase()) grupo.bytes.push(bytes);
      else {
        cerrar();
        grupo = { charset, bytes: [bytes] };
      }
    }
    cerrar();
    return salida;
  });
}

// Cabeceras sin procesar -> objeto con los nombres en minúscula. Las líneas
// plegadas se unen; si una cabecera se repite, vale la primera.
function leerCabeceras(texto) {
  const cabeceras = {};
  for (const linea of texto.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const partes = /^([^\s:]+):[ \t]*(.*)$/.exec(linea);
    if (partes && !Object.hasOwn(cabeceras, partes[1].toLowerCase())) cabeceras[partes[1].toLowerCase()] = partes[2].trim();
  }
  return cabeceras;
}

function separarParte(texto) {
  if (/^\r?\n/.test(texto)) return { cabeceras: {}, cuerpo: texto.replace(/^\r?\n/, '') };
  const corte = /\r?\n\r?\n/.exec(texto);
  if (!corte) return { cabeceras: leerCabeceras(texto), cuerpo: '' };
  return { cabeceras: leerCabeceras(texto.slice(0, corte.index)), cuerpo: texto.slice(corte.index + corte[0].length) };
}

// Una cabecera puede traer bytes UTF-8 sin codificar además de palabras codificadas.
function decodificarCabecera(valor) {
  let texto = String(valor ?? '');
  if (/[^\x00-\x7F]/.test(texto)) {
    try {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(texto, 'latin1'));
    } catch {
      // se queda como latin1
    }
  }
  return decodificarPalabras(texto);
}

function dividirParametros(texto) {
  const partes = [];
  let actual = '';
  let entreComillas = false;
  for (let i = 0; i < texto.length; i++) {
    const letra = texto[i];
    if (letra === '\\' && entreComillas) {
      actual += letra + (texto[++i] ?? '');
    } else if (letra === '"') {
      entreComillas = !entreComillas;
      actual += letra;
    } else if (letra === ';' && !entreComillas) {
      partes.push(actual);
      actual = '';
    } else {
      actual += letra;
    }
  }
  partes.push(actual);
  return partes;
}

function tipoDeContenido(valor) {
  const [tipo, ...resto] = dividirParametros(String(valor ?? ''));
  const params = {};
  for (const parametro of resto) {
    const igual = parametro.indexOf('=');
    if (igual < 0) continue;
    const nombre = parametro.slice(0, igual).trim().toLowerCase();
    let dato = parametro.slice(igual + 1).trim();
    if (dato.length >= 2 && dato.startsWith('"') && dato.endsWith('"')) dato = dato.slice(1, -1).replace(/\\(.)/g, '$1');
    if (nombre) params[nombre] = dato;
  }
  return { tipo: tipo.trim().toLowerCase(), params };
}

function esAdjunto(cabeceras) {
  const disposicion = tipoDeContenido(cabeceras['content-disposition']);
  const contenido = tipoDeContenido(cabeceras['content-type']);
  const conNombre = (params) => Object.keys(params).some((clave) => clave.startsWith('filename') || clave.startsWith('name'));
  return disposicion.tipo === 'attachment' || conNombre(disposicion.params) || conNombre(contenido.params);
}

function decodificarTransferencia(cuerpo, codificacion) {
  const tipo = String(codificacion ?? '').trim().toLowerCase();
  if (tipo === 'base64') return Buffer.from(cuerpo.replace(/[^A-Za-z0-9+/]/g, ''), 'base64');
  if (tipo === 'quoted-printable') {
    const sin = cuerpo.replace(/=[ \t]*\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    return Buffer.from(sin, 'latin1');
  }
  return Buffer.from(cuerpo, 'latin1');
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

// Solo texto: nunca se muestra el HTML ni se carga nada de él.
function htmlATexto(html) {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|head)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]*>/g, '')
    .replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]+));/g, (entera, decimal, hexa, nombre) => {
      if (nombre) return ENTIDADES[nombre.toLowerCase()] ?? entera;
      const codigo = decimal ? Number(decimal) : parseInt(hexa, 16);
      return codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : entera;
    })
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function partesDe(cuerpo, limite) {
  const abre = `--${limite}`;
  const partes = [];
  let actual = null;
  for (const linea of cuerpo.split(/\r?\n/)) {
    const marca = linea.trimEnd();
    if (marca === abre || marca === `${abre}--`) {
      if (actual) partes.push(actual.join('\r\n'));
      if (marca === `${abre}--` || partes.length >= PARTES_MAXIMAS) return partes.map(separarParte);
      actual = [];
    } else if (actual) {
      actual.push(linea);
    }
  }
  if (actual) partes.push(actual.join('\r\n'));
  return partes.map(separarParte);
}

function buscarTexto({ cabeceras, cuerpo }, profundidad) {
  const tipo = tipoDeContenido(cabeceras['content-type'] || 'text/plain; charset=us-ascii');
  if (tipo.tipo.startsWith('multipart/')) {
    if (profundidad >= PROFUNDIDAD_MAXIMA || !tipo.params.boundary) return {};
    let html;
    for (const parte of partesDe(cuerpo, tipo.params.boundary)) {
      const encontrado = buscarTexto(parte, profundidad + 1);
      if (encontrado.plano !== undefined) return encontrado;
      html ??= encontrado.html;
    }
    return { html };
  }
  if (esAdjunto(cabeceras)) return {};
  if (tipo.tipo !== 'text/plain' && tipo.tipo !== 'text/html') return {};
  const texto = decodificar(decodificarTransferencia(cuerpo, cabeceras['content-transfer-encoding']), tipo.params.charset);
  if (tipo.tipo === 'text/html') return { html: htmlATexto(texto) };
  return texto.trim() ? { plano: texto } : {};
}

// Devuelve { de, asunto, texto } ya limpios para mostrar; el texto, a lo sumo de 6000 caracteres.
function leerMensaje(bytes) {
  const parte = separarParte(Buffer.from(bytes).toString('latin1'));
  const { plano, html } = buscarTexto(parte, 0);
  return {
    de: limpiarParaMostrar(decodificarCabecera(parte.cabeceras.from)).trim(),
    asunto: limpiarParaMostrar(decodificarCabecera(parte.cabeceras.subject)).trim(),
    texto: limpiarParaMostrar(plano ?? html ?? '').trim().slice(0, CARACTERES_DE_TEXTO),
  };
}

// "Juan Pérez <juan@x.com>" -> "Juan Pérez"; una dirección sola -> lo que va antes de la arroba.
function nombreVisible(de) {
  const texto = limpiarParaMostrar(de).trim();
  const conNombre = /^"?([^"<]*?)"?\s*<[^<>]*>$/.exec(texto);
  if (conNombre?.[1].trim()) return conNombre[1].trim();
  const direccion = /<([^<>]+)>/.exec(texto)?.[1] ?? texto;
  return direccion.split('@')[0].trim() || 'alguien';
}

// ---------------------------------------------------------------------------
// IMAP

function citar(valor) {
  return `"${valor.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function validarCredencialesDeImap(usuario, clave) {
  for (const [nombre, valor] of [['dirección', usuario], ['contraseña', clave]]) {
    if (typeof valor !== 'string' || !valor || /["\x00-\x1f\x7f]/.test(valor)) {
      throw new Error(`La ${nombre} trae comillas o caracteres de control; no la envié.`);
    }
  }
}

// Una respuesta completa: las líneas sin etiqueta (con sus literales, medidos
// en bytes) y la línea etiquetada que cierra el comando. Con etiqueta null
// devuelve solo la primera (el saludo).
function extraerRespuestaImap(buffer, etiqueta) {
  const sin = [];
  let posicion = 0;
  let texto = '';
  let literales = [];
  for (;;) {
    const fin = buffer.indexOf('\r\n', posicion);
    if (fin < 0) return null;
    const linea = buffer.toString('latin1', posicion, fin);
    posicion = fin + 2;
    texto += linea;
    const literal = /\{(\d+)\}$/.exec(linea);
    if (literal) {
      const largo = Number(literal[1]);
      if (largo > LIMITE_DE_LECTURA) throw new Error('La respuesta del servidor es demasiado grande; corté la conexión.');
      if (buffer.length < posicion + largo) return null;
      literales.push(buffer.subarray(posicion, posicion + largo));
      posicion += largo;
      continue;
    }
    const respuesta = { texto, literales };
    texto = '';
    literales = [];
    if (etiqueta === null) return { valor: respuesta, consumido: posicion };
    if (respuesta.texto.startsWith('+ ') || respuesta.texto === '+') throw new Error('El servidor IMAP pidió datos que no esperaba.');
    const cierre = new RegExp(`^${etiqueta} (OK|NO|BAD)\\b ?(.*)$`, 'i').exec(respuesta.texto);
    if (cierre) return { valor: { estado: cierre[1].toUpperCase(), texto: cierre[2], sin }, consumido: posicion };
    sin.push(respuesta);
  }
}

async function conSesionImap({ usuario, clave }, opciones, trabajo, { examinar = true } = {}) {
  const secreto = normalizarClave(clave);
  validarCredencialesDeImap(usuario, secreto);
  const conexion = conectar(IMAP, opciones);
  let numero = 0;
  const comando = async (texto, etapa) => {
    const etiqueta = `A${++numero}`;
    conexion.escribir(`${etiqueta} ${texto}\r\n`);
    const respuesta = await conexion.esperar((buffer) => extraerRespuestaImap(buffer, etiqueta));
    if (respuesta.estado !== 'OK' && etapa) throw new Error(`Gmail respondió ${respuesta.estado} ${etapa}`);
    return respuesta;
  };
  try {
    const saludo = await conexion.esperar((buffer) => extraerRespuestaImap(buffer, null));
    if (!/^\* OK\b/i.test(saludo.texto)) throw new Error('Gmail no aceptó la conexión IMAP.');
    const entrada = await comando(`LOGIN ${citar(usuario)} ${citar(secreto)}`);
    if (entrada.estado !== 'OK') throw new Error(MENSAJE_DE_CUENTA);
    // EXAMINE abre la bandeja en solo lectura: nada se marca como leído ni se borra.
    const apertura = examinar ? await comando('EXAMINE INBOX', 'al abrir la bandeja') : null;
    const resultado = await trabajo(comando, apertura);
    try {
      await comando('LOGOUT');
    } catch {
      // ya tenemos lo que se pidió
    }
    return resultado;
  } catch (error) {
    throw new Error(sinSecretos(error.message, [secreto]));
  } finally {
    conexion.cerrar();
  }
}

function enteroPositivo(valor) {
  return Number.isSafeInteger(valor) && valor > 0;
}

// Se pide por número de secuencia (los últimos N de la bandeja): una búsqueda
// de todos los UID de una bandeja grande pasaría el tope de lectura.
async function listarRecientes(cuenta, opciones = {}) {
  return conSesionImap(cuenta, opciones, async (comando, apertura) => {
    const total = Number(apertura.sin.map(({ texto }) => /^\* (\d+) EXISTS\b/i.exec(texto)).find(Boolean)?.[1]);
    if (total === 0) return [];
    if (!enteroPositivo(total)) throw new Error('Gmail no dijo cuántos correos hay en la bandeja.');
    const correos = [];
    for (let n = total; n >= Math.max(1, total - CORREOS_RECIENTES + 1); n--) {
      const respuesta = await comando(`FETCH ${n} (UID BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`, 'al leer un correo');
      const datos = respuesta.sin.find(({ literales }) => literales.length);
      const uid = Number(/\bUID (\d+)\b/i.exec(datos?.texto ?? '')?.[1]);
      if (!enteroPositivo(uid)) continue;
      const cabeceras = leerCabeceras(datos.literales[0].toString('latin1'));
      correos.push({
        uid,
        de: limpiarParaMostrar(decodificarCabecera(cabeceras.from)).trim() || 'alguien',
        asunto: limpiarParaMostrar(decodificarCabecera(cabeceras.subject)).trim() || '(sin asunto)',
        fecha: limpiarParaMostrar(cabeceras.date).trim(),
      });
    }
    return correos;
  });
}

async function leerCorreo(cuenta, uid, opciones = {}) {
  if (!enteroPositivo(uid)) throw new Error('El número de ese correo no es válido.');
  return conSesionImap(cuenta, opciones, async (comando) => {
    const respuesta = await comando(`UID FETCH ${uid} (BODY.PEEK[]<0.${BYTES_DE_CORREO}>)`, 'al leer el correo');
    const contenido = respuesta.sin.find(({ literales }) => literales.length)?.literales[0];
    if (!contenido) throw new Error('No encontré ese correo.');
    if (contenido.length >= BYTES_DE_CORREO) throw new Error('Ese correo es demasiado grande para leerlo.');
    return leerMensaje(contenido);
  });
}

// Solo comprueba que Google acepte la cuenta: entra y sale.
async function probarConexion(cuenta, opciones = {}) {
  return conSesionImap(cuenta, opciones, async () => true, { examinar: false });
}

module.exports = {
  SMTP,
  IMAP,
  conectar,
  esDireccionDelKit,
  esClaveDeAplicacion,
  normalizarClave,
  validarCorreo,
  armarMensaje,
  rellenarPuntos,
  enviarCorreo,
  listarRecientes,
  leerCorreo,
  probarConexion,
  limpiarParaMostrar,
  nombreVisible,
  leerMensaje,
  leerCabeceras,
  separarParte,
  decodificarPalabras,
  tipoDeContenido,
  htmlATexto,
};
