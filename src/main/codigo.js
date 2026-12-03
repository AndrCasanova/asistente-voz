// Convierte la respuesta del modelo de programación en un archivo: el código
// del primer bloque ``` y un nombre seguro. Nada de esto se ejecuta nunca.

const EXTENSIONES = {
  python: 'py',
  py: 'py',
  javascript: 'js',
  js: 'js',
  node: 'js',
  typescript: 'ts',
  ts: 'ts',
  html: 'html',
  css: 'css',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  csharp: 'cs',
  'c#': 'cs',
  cs: 'cs',
  go: 'go',
  golang: 'go',
  rust: 'rs',
  php: 'php',
  ruby: 'rb',
  swift: 'swift',
  kotlin: 'kt',
  dart: 'dart',
  sql: 'sql',
  bash: 'sh',
  sh: 'sh',
  shell: 'sh',
  zsh: 'sh',
  json: 'json',
  yaml: 'yml',
  yml: 'yml',
  markdown: 'md',
  md: 'md',
  r: 'r',
};
// Lo que no está en la lista (applescript, command, bat...) se guarda como
// texto: así un doble clic nunca puede ejecutarlo.
const PERMITIDAS = new Set(Object.values(EXTENSIONES));

const PALABRAS_VACIAS = new Set([
  'un', 'una', 'unos', 'unas', 'el', 'la', 'los', 'las', 'de', 'del', 'que', 'en', 'con', 'para', 'por',
  'y', 'o', 'a', 'al', 'me', 'mi', 'programa', 'script', 'codigo', 'hazme', 'haz', 'crea', 'escribe',
  'python', 'javascript', 'java', 'html', 'css',
]);

function sinTildes(texto) {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

function extensionPara(lenguaje) {
  return EXTENSIONES[sinTildes(lenguaje ?? '').trim()] ?? 'txt';
}

// Nombre de archivo en minúsculas con guiones bajos, sin rutas ni puntos.
function nombreLimpio(texto) {
  return sinTildes(texto)
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 40)
    .replace(/[_-]+$/, '');
}

function nombreDesdePedido(pedido) {
  const palabras = sinTildes(pedido)
    .split(/[^a-z0-9]+/)
    .filter((palabra) => palabra && !PALABRAS_VACIAS.has(palabra));
  return nombreLimpio(palabras.slice(0, 4).join('_')) || 'programa';
}

// Devuelve { codigo, nombre } o null si la respuesta no trae un bloque de código.
function leerRespuesta(respuesta, pedido) {
  const bloque = respuesta.match(/```([^\n`]*)\n([\s\S]*?)```/);
  if (!bloque || !bloque[2].trim()) return null;
  const lenguaje = bloque[1].trim().split(/\s+/)[0];
  const codigo = bloque[2].replace(/\s+$/, '\n');

  // El modelo propone un nombre en una línea "Archivo: x.ext". Se usa la base,
  // pero la extensión siempre sale de la lista, nunca de lo que escribió.
  const propuesto = respuesta.match(/archivo:\s*`?([^\s`]+)`?/i)?.[1];
  const [base, extensionPropuesta] = propuesto ? [propuesto.replace(/\.[^.]*$/, ''), propuesto.split('.').pop()] : [];
  let extension = extensionPara(lenguaje);
  if (extension === 'txt' && extensionPropuesta && PERMITIDAS.has(sinTildes(extensionPropuesta))) {
    extension = sinTildes(extensionPropuesta);
  }
  const nombre = (base && nombreLimpio(base)) || nombreDesdePedido(pedido);
  return { codigo, nombre: `${nombre}.${extension}` };
}

module.exports = { leerRespuesta, extensionPara, nombreDesdePedido };
