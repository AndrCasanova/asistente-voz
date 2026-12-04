const { sinAdornos } = require('./archivos');

// Nube solo prepara borradores: la URL mailto: abre la aplicación de correo y
// quien envía es el usuario. Todo aquí es puro, para poder probarlo.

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

// Devuelve { url, recortado }. `para` puede ir vacío: el borrador queda sin
// destinatario. El cuerpo se recorta si la URL no cabe.
function armarMailto({ para = '', asunto = '', cuerpo = '' }) {
  if (para !== '' && !esDireccionValida(para)) throw new Error('la dirección de correo no es válida');
  const tema = asunto.replace(/\s+/g, ' ').trim().slice(0, LARGO_MAXIMO_DE_ASUNTO);
  const armar = (texto) => `mailto:${para}?subject=${encodeURIComponent(tema)}&body=${encodeURIComponent(texto)}`;

  let texto = cuerpo.trim();
  let url = armar(texto);
  const recortado = url.length > LARGO_MAXIMO_DE_URL;
  while (url.length > LARGO_MAXIMO_DE_URL && texto) {
    const corte = texto.slice(0, Math.floor(texto.length * 0.9));
    const espacio = corte.lastIndexOf(' ');
    texto = (espacio > corte.length / 2 ? corte.slice(0, espacio) : corte).trimEnd();
    url = armar(texto);
  }
  return { url, recortado };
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

module.exports = { ESQUEMA_DE_BORRADOR, normalizarDireccion, esDireccionValida, buscarContacto, armarMailto, leerBorrador };
