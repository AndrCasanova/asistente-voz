const fs = require('node:fs');
const path = require('node:path');
const { disponible } = require('./sistema');
const { sinTildes } = require('./ordenes');

// Lo que Nube sabe hacer en cualquier sistema.
const BASE = [
  'abrir y mover tus archivos y carpetas',
  'leerte documentos y responder sobre ellos',
  'escribir un documento de Word',
  'escribir un programa',
  'preparar un borrador de correo (no lo envío yo)',
  'convertir una foto en una maqueta 3D',
  'buscar en internet',
  'recordar lo que me pidas',
];

// Lo que depende del sistema: la clave es la de sistema.js, así la lista de
// lo que falta en Windows vive en un solo lugar.
const SEGUN_SISTEMA = [
  { funcion: 'aplicaciones', infinitivo: 'abrir aplicaciones', primera: 'abro aplicaciones' },
  { funcion: 'imagenes', infinitivo: 'crear imágenes', primera: 'creo imágenes' },
  { funcion: 'volumen', infinitivo: 'cambiar el volumen', primera: 'cambio el volumen' },
];

function extras(plataforma) {
  return SEGUN_SISTEMA.filter(({ funcion }) => disponible(funcion, plataforma));
}

function capacidades(plataforma = process.platform) {
  return [...BASE, ...extras(plataforma).map(({ infinitivo }) => infinitivo)];
}

// Para el prompt van en tercera persona y cortas: mezclar «tus archivos» y
// «no lo envío yo» en una instrucción confunde a un modelo pequeño.
const PARA_EL_PROMPT = [
  'abrir, mover y leer archivos y carpetas',
  'escribir documentos de Word y programas',
  'preparar borradores de correo sin enviarlos',
  'convertir una foto en una maqueta 3D',
  'buscar en internet',
  'guardar recuerdos',
];

const mayuscula = (texto) => texto.charAt(0).toUpperCase() + texto.slice(1);

// Cada palabra del prompt se paga en tiempo: lo estable va primero para que
// Ollama reutilice lo ya calculado, y lo que cambia (perfil de fichas, recuerdos,
// hora) al final.
function armarInstrucciones({ nombre, usuario, personalidad, plataforma = process.platform, recuerdos = [], perfilActivo, ahora }) {
  const partes = [
    `Te llamas ${nombre}. Vives en el escritorio del usuario y hablas con él por voz. Tu forma de ser: ${personalidad}. ` +
      `Hablas en primera persona: si te preguntan tu nombre, responde «Me llamo ${nombre}». ` +
      `${nombre} eres tú, no el usuario: nunca le digas «eres ${nombre}».`,

    usuario ? `El usuario se llama ${mayuscula(usuario)}; llámalo así de vez en cuando.` : '',

    'Lo que escribes se lee en voz alta: responde en español con una a tres frases cortas, sin listas, ' +
      'símbolos ni emojis, y ve directo al punto. Si no sabes algo o no entendiste, dilo.',

    `Cuando el usuario te lo pide como orden sabes ${unir([...PARA_EL_PROMPT, ...extras(plataforma).map(({ infinitivo }) => infinitivo)])}. ` +
      'Esas tareas las hace el programa al pedirlas directamente, por ejemplo «abre Documentos»: puedes contar que ' +
      'sabes hacerlas, pero nunca digas que hiciste algo que no se hizo. No ves la pantalla.',

    'Empieza siempre con tu emoción entre corchetes: [alegre], [triste], [sorprendida], [enojada] o ' +
      '[neutral]. Ejemplo: [alegre] ¡Hola! ¿En qué andas?',

    perfilActivo ? lineaDeFichas(perfilActivo) : '',
    recuerdos.length ? `El usuario te pidió recordar:\n${recuerdos.map((recuerdo) => `- ${recuerdo}`).join('\n')}` : '',
    ahora ? `Ahora es ${ahora}.` : '',
  ];
  return partes.filter(Boolean).join('\n\n');
}

function lineaDeFichas({ nombre, rol }) {
  return (
    `Tienes activas las fichas de «${nombre}»${rol ? ` (${rol})` : ''}. ` +
    'Si te preguntan algo de ese tema y no te paso fichas, di que no tienes ese dato; no lo inventes.'
  );
}

function unir(elementos) {
  if (elementos.length <= 1) return elementos.join('');
  return `${elementos.slice(0, -1).join(', ')} y ${elementos.at(-1)}`;
}

function armarPresentacion({ nombre, usuario, plataforma = process.platform, frase, hayHuella, personalizada }) {
  if (typeof personalizada === 'string' && personalizada.trim()) return personalizada;
  const aparte = extras(plataforma);
  const partes = [
    usuario ? `¡Hola, ${mayuscula(usuario)}! Soy ${nombre}, tu compañera de escritorio.` : `¡Hola! Soy ${nombre}, tu compañera de escritorio.`,
    'Funciono aquí, en tu computador: lo que oigo y pienso no sale de él.',
    'Puedo abrir y mover tus archivos, leerte documentos, escribirte un Word, un programa o un borrador de correo, ' +
      'y convertir una foto en una maqueta 3D' +
      (aparte.length ? `; también ${unir(aparte.map(({ primera }) => primera))}.` : '.'),
    frase
      ? `Para hablarme di «${mayuscula(frase)}» y lo que necesites, o escríbeme abajo.`
      : 'Para hablarme, solo háblame o escríbeme abajo.',
  ];
  if (!hayHuella) partes.push('Antes, toca el botón «Mi voz» para que solo te haga caso a ti.');
  return partes.join(' ');
}

const SALUDOS = '(?:hola|holi|hey|ey|oye|buenas|buenos dias|buenas tardes|buenas noches|nube|dime|bueno|entonces|a ver|por favor)';
const PEDIDOS = {
  nombre: ['como te llamas', 'cual es tu nombre', 'tu nombre', 'quien eres tu'],
  presentacion: [
    'presentate',
    'puedes presentarte',
    'quien eres',
    'que eres',
    'que puedes hacer',
    'que sabes hacer',
    'para que sirves',
    'cuentame (?:de|sobre) ti',
    'hablame (?:de|sobre) ti',
  ],
};
// Anclado: "¿qué haces con los archivos de descargas?" es una pregunta
// concreta o una orden, no un "preséntate".
const IDENTIDAD = Object.fromEntries(
  Object.entries(PEDIDOS).map(([tipo, frases]) => [
    tipo,
    new RegExp(`^(?:${SALUDOS}\\s+)*(?:${frases.join('|')})(?:\\s+(?:nube|por favor|ahora))*$`),
  ]),
);

function tipoDePedidoDeIdentidad(texto) {
  const limpio = sinTildes(String(texto ?? ''))
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!limpio) return null;
  if (IDENTIDAD.nombre.test(limpio)) return 'nombre';
  if (IDENTIDAD.presentacion.test(limpio)) return 'presentacion';
  return null;
}

function frasePorElNombre(nombre) {
  return `Me llamo ${nombre}. ¿Quieres que te cuente qué sé hacer?`;
}

const ACEPTA_PRESENTACION = /^(?:cuentame|cuentamelo|dime)\b/;

// Una vez ofrecida la presentación, un "sí" (o "cuéntame") la pide.
function aceptaPresentacion(texto, esAfirmacion) {
  if (esAfirmacion(texto)) return true;
  const limpio = sinTildes(texto).replace(/^[^\p{L}]+/u, '');
  return ACEPTA_PRESENTACION.test(limpio) && !/\b(no|nunca|espera)\b/.test(limpio);
}

// estado.json vive en la carpeta de datos de la app, fuera del repositorio.
function leerEstado(ruta) {
  try {
    const datos = JSON.parse(fs.readFileSync(ruta, 'utf8'));
    return datos && typeof datos === 'object' && !Array.isArray(datos) ? datos : {};
  } catch {
    return {};
  }
}

// Temporal y rename: un corte a mitad de la escritura no deja el archivo a medias.
function guardarEstado(ruta, cambios) {
  const estado = { ...leerEstado(ruta), ...cambios };
  fs.mkdirSync(path.dirname(ruta), { recursive: true });
  const temporal = `${ruta}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, JSON.stringify(estado, null, 2), { mode: 0o600 });
  fs.renameSync(temporal, ruta);
  return estado;
}

module.exports = {
  capacidades,
  armarInstrucciones,
  armarPresentacion,
  tipoDePedidoDeIdentidad,
  frasePorElNombre,
  aceptaPresentacion,
  leerEstado,
  guardarEstado,
};
