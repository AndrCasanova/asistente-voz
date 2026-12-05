const { sinAdornos } = require('./archivos');

// Nube solo prepara borradores: una URL mailto: abre la aplicación de correo, o
// una de Gmail abre la página de redactar, y quien envía es el usuario. Todo
// aquí es puro, para poder probarlo.

// Windows corta los mailto: más largos que esto.
const LARGO_MAXIMO_DE_URL = 1800;
const LARGO_MAXIMO_DE_ASUNTO = 150;
const LARGO_MAXIMO_DE_DIRECCION = 254;

const DIRECCION = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

const ESQUEMA_DE_BORRADOR = {
  type: 'object',
  properties: {
    destinatario: { type: 'string' },
    asunto: { type: 'string' },
    cuerpo: { type: 'string' },
  },
  required: ['destinatario', 'asunto', 'cuerpo'],
  additionalProperties: false,
};

// Lo que el usuario dijo del correo, sin completar nada: "" donde calló.
const ESQUEMA_DE_PARTES = {
  type: 'object',
  properties: {
    destinatario: { type: 'string' },
    asunto: { type: 'string' },
    contenido: { type: 'string' },
  },
  required: ['destinatario', 'asunto', 'contenido'],
  additionalProperties: false,
};

// "juan arroba gmail punto com" -> "juan@gmail.com"
function normalizarDireccion(texto) {
  return texto
    .toLowerCase()
    .replace(/\s+arroba\s+/g, '@')
    .replace(/\s+punto\s+/g, '.')
    .replace(/\s+guion\s+bajo\s+/g, '_')
    .replace(/\s+gui[oó]n\s+/g, '-')
    .replace(/\s+/g, '')
    .replace(/[.,;:!?]+$/, '');
}

// Conservadora a propósito: la dirección va tal cual dentro de la URL, así que
// no puede traer nada que agregue campos (?cc=, &bcc=) ni caracteres raros.
function esDireccionValida(direccion) {
  return (
    typeof direccion === 'string' &&
    direccion.length <= LARGO_MAXIMO_DE_DIRECCION &&
    !direccion.includes('..') &&
    direccion.split('@').length === 2 &&
    DIRECCION.test(direccion)
  );
}

// Compara sin tildes ni mayúsculas, y sin "mi" o "a": "mi mamá" encuentra "mamá".
function buscarContacto(nombre, contactos = {}) {
  const limpio = (texto) => sinAdornos(texto).replace(/^(?:a|para|mi|mis|el|la)\s+/, '');
  const buscado = limpio(nombre);
  if (!buscado) return null;
  for (const [contacto, direccion] of Object.entries(contactos ?? {})) {
    const valida = typeof direccion === 'string' ? direccion.trim() : '';
    if (limpio(contacto) === buscado && esDireccionValida(valida)) return valida;
  }
  return null;
}

// Arma la URL con `armar(tema, cuerpo)` y recorta el cuerpo hasta que quepa.
// Devuelve { url, recortado }.
function ajustarAlLargo({ para, asunto, cuerpo }, armar) {
  if (para !== '' && !esDireccionValida(para)) throw new Error('la dirección de correo no es válida');
  const tema = asunto.replace(/\s+/g, ' ').trim().slice(0, LARGO_MAXIMO_DE_ASUNTO);

  let texto = cuerpo.trim();
  let url = armar(tema, texto);
  const recortado = url.length > LARGO_MAXIMO_DE_URL;
  while (url.length > LARGO_MAXIMO_DE_URL && texto) {
    const corte = texto.slice(0, Math.floor(texto.length * 0.9));
    const espacio = corte.lastIndexOf(' ');
    texto = (espacio > corte.length / 2 ? corte.slice(0, espacio) : corte).trimEnd();
    url = armar(tema, texto);
  }
  return { url, recortado };
}

// `para` puede ir vacío: el borrador queda sin destinatario.
function armarMailto({ para = '', asunto = '', cuerpo = '' }) {
  return ajustarAlLargo({ para, asunto, cuerpo }, (tema, texto) => `mailto:${para}?subject=${encodeURIComponent(tema)}&body=${encodeURIComponent(texto)}`);
}

// Lo mismo para la página de redactar de Gmail, que se abre en el navegador.
function armarEnlaceDeGmail({ para = '', asunto = '', cuerpo = '' }) {
  return ajustarAlLargo(
    { para, asunto, cuerpo },
    (tema, texto) => `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(para)}&su=${encodeURIComponent(tema)}&body=${encodeURIComponent(texto)}`,
  );
}

// "auto" elige Gmail en Windows, donde casi nadie tiene una app de correo
// configurada, y la app del sistema en lo demás.
function destinoDeCorreo(abrirCon, plataforma = process.platform) {
  if (abrirCon === 'app' || abrirCon === 'gmail') return abrirCon;
  return plataforma === 'win32' ? 'gmail' : 'app';
}

// Lee las partes dichas por el usuario; siempre devuelve las tres, vacías si faltan.
function leerPartes(salida) {
  const vacias = { destinatario: '', asunto: '', contenido: '' };
  const json = typeof salida === 'string' ? salida.match(/\{[\s\S]*\}/)?.[0] : null;
  if (!json) return vacias;
  let partes;
  try {
    partes = JSON.parse(json);
  } catch {
    return vacias;
  }
  const texto = (valor) => (typeof valor === 'string' ? valor.trim() : '');
  return { destinatario: texto(partes?.destinatario), asunto: texto(partes?.asunto), contenido: texto(partes?.contenido) };
}

// Quita lo que sobra de una respuesta hablada a "¿a quién va?": "es para mi mamá" -> "mamá".
function limpiarDestinatario(dicho) {
  return dicho
    .trim()
    .replace(/^[\s"'«“¿¡]+|[\s"'»”.,;!?]+$/g, '')
    .replace(/^(?:(?:es|va|lo\s+mando|se\s+lo\s+mando|mandaselo|mándaselo|envíaselo|enviaselo|escríbele|escribele)\s+)*(?:a|para)\s+/i, '')
    .replace(/^(?:mi|mis)\s+/i, '')
    .trim();
}

// Deja un asunto presentable: sin comillas ni saltos de línea, con mayúscula y corto.
// "" si el usuario no quiere ponerlo.
function limpiarAsunto(dicho) {
  let asunto = dicho
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'«“]+|[\s"'»”]+$/g, '');
  const sinTilde = asunto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[.!¡¿?]/g, '').trim();
  if (['sin asunto', 'ninguno', 'ninguna', 'no se', 'no tiene', 'nada', 'cualquiera', 'el que quieras', 'tu eliges'].includes(sinTilde)) return '';
  asunto = asunto.replace(/^(?:(?:el|con\s+el|con)\s+)?asunto\s*(?:es|sería|seria|:)?\s*/i, '');
  asunto = asunto.replace(/^[\s"'«“:]+|[\s"'»”.]+$/g, '').trim();
  if (!asunto) return '';
  asunto = asunto.slice(0, 120).trim();
  return asunto.charAt(0).toUpperCase() + asunto.slice(1);
}

// Lee la respuesta del modelo; null si no es un borrador utilizable.
function leerBorrador(salida) {
  const json = salida.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  let borrador;
  try {
    borrador = JSON.parse(json);
  } catch {
    return null;
  }
  const texto = (valor) => (typeof valor === 'string' ? valor.trim() : '');
  const resultado = { destinatario: texto(borrador.destinatario), asunto: texto(borrador.asunto), cuerpo: texto(borrador.cuerpo) };
  return resultado.cuerpo ? resultado : null;
}

module.exports = { ESQUEMA_DE_BORRADOR, ESQUEMA_DE_PARTES, leerPartes, limpiarDestinatario, limpiarAsunto, normalizarDireccion, esDireccionValida, buscarContacto, armarMailto, armarEnlaceDeGmail, destinoDeCorreo, leerBorrador };
