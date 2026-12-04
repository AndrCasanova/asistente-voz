const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { distanciaDeEdicion } = require('./texto');
const { textoDeDocx, textoDeOdt, textoDeRtf, textoDePdf } = require('./lectores');

const correr = promisify(execFile);

const OSASCRIPT = '/usr/bin/osascript';
const TEXTUTIL = '/usr/bin/textutil';
const LECTOR_DE_PDF = path.join(__dirname, 'pdf-texto.jxa');

// Carpetas con nombre propio dentro de la carpeta personal. Su ubicación real
// la fija el sistema (en Windows el Escritorio puede estar dentro de OneDrive).
const CARPETAS_DEL_SISTEMA = ['Desktop', 'Documents', 'Downloads'];

const CARPETAS_POR_DEFECTO = {
  escritorio: '~/Desktop',
  documentos: '~/Documents',
  descargas: '~/Downloads',
};
const FRASES = {
  escritorio: { en: 'en el escritorio', de: 'del escritorio' },
  documentos: { en: 'en Documentos', de: 'de Documentos' },
  descargas: { en: 'en Descargas', de: 'de Descargas' },
};

const TEXTO_PLANO = ['.md', '.markdown', '.txt'];
const CON_TEXTUTIL = ['.docx', '.doc', '.rtf', '.odt'];
const LEGIBLES = [...TEXTO_PLANO, '.pdf', ...CON_TEXTUTIL];
const PALABRAS_VACIAS = new Set(
  'el la los las de del mi mis un una unos unas archivo documento doc llamado llamada que se llama sobre en y con'.split(' '),
);
const TIPOS_PEDIDOS = {
  pdf: ['.pdf'],
  word: ['.docx', '.doc'],
  markdown: ['.md', '.markdown'],
  md: ['.md', '.markdown'],
  texto: ['.txt'],
  txt: ['.txt'],
  rtf: ['.rtf'],
  odt: ['.odt'],
};
const NIVELES_DE_SUBCARPETAS = 3;
const ENTRADAS_MAXIMAS_POR_CARPETA = 2000;
const DOCUMENTOS_MAXIMOS = 5;
const PUNTAJE_MINIMO = 30;
const VENTAJA_CLARA = 15;
const BYTES_MAXIMOS_DE_LECTURA = 25 * 1024 * 1024;
const PAGINAS_MAXIMAS = 40;

// Nombre de cada lugar -> ruta tal como la escribió el usuario (con ~).
let carpetas = { ...CARPETAS_POR_DEFECTO };

function sinAdornos(texto) {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
}

// Dónde está de verdad cada carpeta del sistema; vacío hasta que main.js la fija.
let delSistema = {};

function fijarCarpetasDelSistema({ escritorio, documentos, descargas }) {
  const fijadas = { Desktop: escritorio, Documents: documentos, Downloads: descargas };
  delSistema = Object.fromEntries(Object.entries(fijadas).filter(([, ruta]) => typeof ruta === 'string' && ruta));
}

// `entorno` existe para describir otro sistema en las pruebas.
function contextoDe({ p = path, casa = os.homedir(), plataforma = process.platform, sistema = delSistema } = {}) {
  return { p, casa, plataforma, sistema };
}

function esDeCasa(ruta) {
  return ruta === '~' || ruta.startsWith('~/') || ruta.startsWith('~\\');
}

// "~/Desktop/x" se resuelve contra la carpeta real del escritorio; el resto,
// contra la carpeta personal.
function expandir(ruta, entorno) {
  if (!esDeCasa(ruta)) return ruta;
  const { p, casa, plataforma, sistema } = contextoDe(entorno);
  const [primera, ...resto] = ruta.slice(2).split(/[\\/]/);
  const clave = CARPETAS_DEL_SISTEMA.find((nombre) => (plataforma === 'win32' ? nombre.toLowerCase() === primera.toLowerCase() : nombre === primera));
  if (clave && sistema[clave]) return p.join(sistema[clave], ...resto);
  return p.join(casa, ruta.slice(2));
}

// Dentro de `base` y distinta de ella. path.relative ya ignora las
// mayúsculas en Windows y devuelve una ruta absoluta si hay otra unidad.
function estaDentro(base, ruta, p = path) {
  const relativa = p.relative(base, ruta);
  return relativa !== '' && relativa !== '..' && !relativa.startsWith(`..${p.sep}`) && !p.isAbsolute(relativa);
}

// Lo que valida rutaDe es léxico: un enlace simbólico dentro de una carpeta
// permitida puede apuntar fuera. Aquí se compara el destino real del enlace
// con el destino real de cada carpeta permitida.
const FUERA_DE_CARPETAS = 'Ese elemento apunta fuera de tus carpetas permitidas.';

function estaDentroDeVerdad(ruta, entorno) {
  const { p } = contextoDe(entorno);
  let real;
  try {
    real = fsSync.realpathSync(ruta);
  } catch {
    return false;
  }
  return nombresDeLugares().some((lugar) => {
    try {
      const base = fsSync.realpathSync(rutaDe(lugar, '', entorno));
      return real === base || estaDentro(base, real, p);
    } catch {
      return false;
    }
  });
}

function exigirDentroDeVerdad(ruta, entorno) {
  if (!estaDentroDeVerdad(ruta, entorno)) throw Object.assign(new Error(FUERA_DE_CARPETAS), { code: 'FUERA_DE_CARPETAS' });
}

// Solo carpetas dentro de la carpeta personal (o de una carpeta del sistema),
// fuera de Library (AppData en Windows) y de carpetas ocultas: ahí guardan sus
// datos las apps, las claves y la configuración.
function motivoDeRechazo(ruta, entorno) {
  const { p, casa, plataforma, sistema } = contextoDe(entorno);
  const expandida = expandir(ruta, entorno);
  if (!p.isAbsolute(expandida)) return 'debe empezar por ~/ o por la raíz del disco';
  const completa = p.resolve(expandida);
  // La carpeta personal no se acepta entera; Escritorio, Documentos y Descargas sí.
  const propias = Object.values(sistema).filter((carpeta) => p.relative(p.resolve(carpeta), completa) === '');
  const base = propias[0] ?? [casa, ...Object.values(sistema)].find((carpeta) => estaDentro(p.resolve(carpeta), completa, p));
  if (base === undefined) return 'debe estar dentro de tu carpeta personal';
  const partes = p.relative(p.resolve(base), completa).split(p.sep);
  const protegida = plataforma === 'win32' ? 'AppData' : 'Library';
  const primera = base === casa ? partes[0] : null;
  if (primera !== null && (plataforma === 'win32' ? primera.toLowerCase() === 'appdata' : primera === protegida)) {
    return `no puede estar dentro de ${protegida}`;
  }
  if (partes.some((parte) => parte.startsWith('.'))) return 'no puede ser una carpeta oculta';
  return null;
}

// Devuelve las entradas rechazadas, con el motivo, para avisarle al usuario.
function configurarLugares(definidas = CARPETAS_POR_DEFECTO, entorno) {
  const aceptadas = {};
  const rechazadas = [];
  for (const [nombre, ruta] of Object.entries(definidas)) {
    const clave = sinAdornos(nombre).replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ');
    const motivo = typeof ruta !== 'string' ? 'la ruta debe ser un texto' : motivoDeRechazo(ruta, entorno);
    if (!clave || motivo) rechazadas.push({ nombre, motivo: motivo ?? 'el nombre no sirve' });
    else aceptadas[clave] = ruta;
  }
  carpetas = aceptadas;
  return rechazadas;
}

function nombresDeLugares() {
  return Object.keys(carpetas);
}

function rutaDe(lugar, nombre = '', entorno) {
  if (!(lugar in carpetas)) throw new Error(`"${lugar}" no es una carpeta permitida`);
  const { p } = contextoDe(entorno);
  const base = p.resolve(expandir(carpetas[lugar], entorno));
  const ruta = p.resolve(base, nombre);
  // Los nombres vienen de lo que se oyó; nunca deben salir de la carpeta.
  if (ruta !== base && !estaDentro(base, ruta, p)) throw new Error(`"${nombre}" sale de la carpeta ${lugar}`);
  return ruta;
}

const enLugar = (lugar) => FRASES[lugar]?.en ?? `en la carpeta ${lugar}`;
const deLugar = (lugar) => FRASES[lugar]?.de ?? `de la carpeta ${lugar}`;

async function visiblesEn(lugar) {
  return (await fs.readdir(rutaDe(lugar))).filter((entrada) => !entrada.startsWith('.'));
}

// Lo dictado por voz no trae mayúsculas, tildes ni extensiones fiables, así
// que los nombres se comparan sin ellas.
async function buscarEn(lugar, nombre) {
  const buscado = sinAdornos(nombre);
  const visibles = await visiblesEn(lugar);
  return (
    visibles.find((entrada) => sinAdornos(entrada) === buscado) ??
    visibles.find((entrada) => sinAdornos(path.parse(entrada).name) === buscado)
  );
}

// Palabras de un nombre o de un pedido: sin tildes, mayúsculas ni signos.
function palabrasDe(texto) {
  return sinAdornos(texto).split(/[^a-z0-9]+/).filter(Boolean);
}

const palabrasClave = (texto) => palabrasDe(texto).filter((palabra) => !PALABRAS_VACIAS.has(palabra));

// Una palabra de 4 letras o más cuenta como presente con una letra de error:
// el dictado y la transcripción no siempre escriben igual.
function estaPresente(palabra, delNombre) {
  return delNombre.some(
    (otra) => otra === palabra || (palabra.length >= 4 && otra.length >= 4 && distanciaDeEdicion(palabra, otra) <= 1),
  );
}

function puntuar(pedidas, delNombre) {
  if (pedidas.join(' ') === delNombre.join(' ')) return 100;
  const presentes = pedidas.filter((palabra) => estaPresente(palabra, delNombre)).length;
  if (presentes === pedidas.length) return 80 + Math.round((10 * pedidas.length) / delNombre.length);
  return (60 * presentes) / pedidas.length;
}

// Los archivos legibles de una carpeta permitida y sus subcarpetas (hasta 3
// niveles), con la ruta relativa a la carpeta. No entra en ocultas, en
// node_modules ni en enlaces simbólicos. Un error de permisos en la carpeta
// principal se propaga; en una subcarpeta, solo se la salta.
async function listarLegibles(lugar, extensiones) {
  const encontrados = [];
  let vistas = 0;
  const pendientes = [{ relativa: '', nivel: 0 }];
  while (pendientes.length && vistas < ENTRADAS_MAXIMAS_POR_CARPETA) {
    const { relativa, nivel } = pendientes.shift();
    let entradas;
    try {
      entradas = await fs.readdir(rutaDe(lugar, relativa), { withFileTypes: true });
    } catch (error) {
      if (nivel === 0) throw error;
      continue;
    }
    entradas.sort((a, b) => a.name.localeCompare(b.name));
    for (const entrada of entradas) {
      if (vistas++ >= ENTRADAS_MAXIMAS_POR_CARPETA) break;
      if (entrada.name.startsWith('.') || entrada.name === 'node_modules' || entrada.isSymbolicLink()) continue;
      const ruta = path.join(relativa, entrada.name);
      if (entrada.isDirectory()) {
        if (nivel < NIVELES_DE_SUBCARPETAS) pendientes.push({ relativa: ruta, nivel: nivel + 1 });
      } else if (entrada.isFile() && (!extensiones || extensiones.includes(path.extname(entrada.name).toLowerCase()))) {
        encontrados.push(ruta);
      }
    }
  }
  return encontrados;
}

// Busca documentos que se puedan leer y los ordena por parecido con lo pedido
// ("el pdf del parcial" -> "redes/Parcial de redes.pdf"). Devuelve hasta 5
// { lugar, archivo, puntaje }; `archivo` es la ruta dentro de la carpeta. Sin
// lugar, busca en todas las carpetas permitidas. `extensiones` cambia los
// tipos que se buscan (por defecto, los documentos legibles; null, cualquier
// archivo); un tipo dicho en el pedido ("el pdf") solo vale si es uno de ellos.
async function buscarDocumentos(pedido, lugar = null, extensiones = LEGIBLES) {
  const dicho = pedido.replace(/\s+punto\s+(\w+)\s*$/i, '.$1');
  const palabrasDelPedido = palabrasDe(dicho);
  const tipo = palabrasDelPedido.find(
    (palabra) => Object.hasOwn(TIPOS_PEDIDOS, palabra) && (!extensiones || TIPOS_PEDIDOS[palabra].some((extension) => extensiones.includes(extension))),
  );
  const pedidas = palabrasDelPedido.filter((palabra) => palabra !== tipo && !PALABRAS_VACIAS.has(palabra));
  if (!pedidas.length) return [];
  const buscadas = tipo ? TIPOS_PEDIDOS[tipo].filter((extension) => !extensiones || extensiones.includes(extension)) : extensiones;

  const puntuados = [];
  for (const donde of lugar ? [lugar] : nombresDeLugares()) {
    let archivos;
    try {
      archivos = await listarLegibles(donde, buscadas);
    } catch (error) {
      if (lugar || error.code === 'EPERM' || error.code === 'EACCES') throw error;
      continue;
    }
    for (const archivo of archivos) {
      const delNombre = palabrasClave(path.parse(archivo).name);
      const puntaje = delNombre.length ? puntuar(pedidas, delNombre) : 0;
      if (puntaje >= PUNTAJE_MINIMO) puntuados.push({ lugar: donde, archivo, puntaje });
    }
  }

  // La fecha solo desempata entre puntajes iguales: basta con consultarla a
  // los que pueden entrar entre los devueltos, incluidos los empatados con el último.
  const porPuntaje = puntuados.sort((a, b) => b.puntaje - a.puntaje);
  const corte = porPuntaje[DOCUMENTOS_MAXIMOS - 1]?.puntaje ?? -Infinity;
  const candidatos = porPuntaje.filter((uno) => uno.puntaje >= corte);
  const modificado = new Map();
  for (const { lugar: donde, archivo } of candidatos) {
    modificado.set(`${donde}/${archivo}`, (await fs.stat(rutaDe(donde, archivo))).mtimeMs);
  }
  return candidatos
    .sort((a, b) => b.puntaje - a.puntaje || modificado.get(`${b.lugar}/${b.archivo}`) - modificado.get(`${a.lugar}/${a.archivo}`))
    .slice(0, DOCUMENTOS_MAXIMOS);
}

// Un documento solo si coincide con todo lo pedido y es el único o claramente
// mejor que el segundo; si no, null y que el usuario elija.
async function buscarLegible(nombre, lugar = null) {
  const [primero, segundo] = await buscarDocumentos(nombre, lugar);
  if (!primero || primero.puntaje < 80) return null;
  if (segundo && primero.puntaje - segundo.puntaje < VENTAJA_CLARA) return null;
  return { lugar: primero.lugar, archivo: primero.archivo };
}

// Fuera de macOS no hay textutil ni PDFKit: los lee lectores.js.
async function extraerSinMac(ruta, extension, cargarPdf) {
  if (extension === '.doc') {
    throw Object.assign(new Error('En Windows no puedo leer .doc; guárdalo como .docx.'), { code: 'FORMATO' });
  }
  if (extension === '.pdf') return textoDePdf(await fs.readFile(ruta), { cargar: cargarPdf, paginasMaximas: PAGINAS_MAXIMAS });
  const contenido = await fs.readFile(ruta);
  if (extension === '.docx') return { texto: textoDeDocx(contenido) };
  if (extension === '.odt') return { texto: textoDeOdt(contenido) };
  if (extension === '.rtf') return { texto: textoDeRtf(contenido.toString('latin1')) };
  throw Object.assign(new Error(`no sé leer archivos ${extension}`), { code: 'FORMATO' });
}

// Devuelve { texto, paginasLeidas, paginasTotales }; las páginas solo en PDF.
// `cargarPdf` solo sirve para probar la lectura de PDF fuera de macOS.
async function extraerTexto(ruta, { plataforma = process.platform, cargarPdf } = {}) {
  const { size } = await fs.stat(ruta);
  if (size > BYTES_MAXIMOS_DE_LECTURA) throw Object.assign(new Error('archivo demasiado grande'), { code: 'MUY_GRANDE' });
  const extension = path.extname(ruta).toLowerCase();

  if (TEXTO_PLANO.includes(extension)) return { texto: await fs.readFile(ruta, 'utf8') };

  if (plataforma !== 'darwin') return extraerSinMac(ruta, extension, cargarPdf);

  if (extension === '.pdf') {
    // PDFKit viene con macOS: no hace falta instalar nada para leer PDF.
    const { stdout } = await correr(OSASCRIPT, ['-l', 'JavaScript', LECTOR_DE_PDF, ruta, String(PAGINAS_MAXIMAS)], {
      timeout: 60_000,
      maxBuffer: 20 * 1024 * 1024,
    });
    const leido = JSON.parse(stdout);
    if (leido.bloqueado) throw Object.assign(new Error('PDF con contraseña'), { code: 'BLOQUEADO' });
    return { texto: leido.texto, paginasLeidas: leido.leidas, paginasTotales: leido.paginas };
  }

  if (CON_TEXTUTIL.includes(extension)) {
    const { stdout } = await correr(TEXTUTIL, ['-convert', 'txt', '-stdout', ruta], {
      timeout: 60_000,
      maxBuffer: 20 * 1024 * 1024,
    });
    return { texto: stdout };
  }

  throw Object.assign(new Error(`no sé leer archivos ${extension}`), { code: 'FORMATO' });
}

// Deja el texto en un tamaño que quepa en la memoria de trabajo del modelo y
// dice si quedó por fuera una parte.
function recortar({ texto, paginasLeidas, paginasTotales }, caracteresMaximos) {
  const limpio = texto.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const cabe = limpio.length <= caracteresMaximos;
  const corte = cabe ? limpio.length : limpio.lastIndexOf(' ', caracteresMaximos);
  return {
    texto: limpio.slice(0, corte > 0 ? corte : caracteresMaximos),
    recortado: !cabe || (paginasTotales ?? 0) > (paginasLeidas ?? 0),
  };
}

function nombreSeguro(nombre) {
  const limpio = nombre
    .replace(/[/:\\<>"|?*\p{Cc}]/gu, ' ')
    .replace(/^[.\s-]+/, '')
    .replace(/\s+/g, ' ')
    // Windows tampoco admite un espacio justo antes de la extensión.
    .replace(/ (\.[^.\s]+)$/, '$1')
    .trim()
    .slice(0, 80)
    .trim();
  return limpio || 'Sin título';
}

// Guarda sin pisar nada: si el nombre existe, prueba "Nombre (2)", "(3)"...
async function guardarSinPisar(lugar, nombre, datos) {
  const { name, ext } = path.parse(nombreSeguro(nombre));
  for (let intento = 1; intento < 100; intento++) {
    const final = intento === 1 ? `${name}${ext}` : `${name} (${intento})${ext}`;
    try {
      await fs.writeFile(rutaDe(lugar, final), datos, { flag: 'wx' });
      return final;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`ya hay demasiados archivos llamados ${name}`);
}

// La carpeta permitida que contiene esta ruta, o null.
function lugarDeRuta(ruta, entorno) {
  const { p } = contextoDe(entorno);
  return nombresDeLugares().find((lugar) => estaDentro(rutaDe(lugar, '', entorno), ruta, p)) ?? null;
}

// Mueve un archivo permitido a otra carpeta permitida sin pisar nada: si el
// nombre ya existe allí, queda como "nombre (2).ext". Devuelve la ruta final.
// `renombrar` se puede cambiar para probar el cambio de disco.
function moverArchivo(rutaOrigen, lugarDestino, entorno, { renombrar = fsSync.renameSync } = {}) {
  const { p } = contextoDe(entorno);
  const origen = p.resolve(rutaOrigen);
  const lugarOrigen = lugarDeRuta(origen, entorno);
  if (lugarOrigen === null) throw new Error('ese archivo no está en una carpeta permitida');
  const info = fsSync.lstatSync(origen);
  if (!info.isFile()) throw new Error(`${p.basename(origen)} no es un archivo normal; solo muevo archivos`);
  // lstat dice que el origen no es un enlace, pero una carpeta del camino sí
  // podría serlo.
  exigirDentroDeVerdad(origen, entorno);

  const base = rutaDe(lugarDestino, '', entorno);
  exigirDentroDeVerdad(base, entorno);
  const nombre = p.basename(origen);
  if (p.relative(p.dirname(origen), base) === '') {
    throw Object.assign(new Error(`${nombre} ya está ${enLugar(lugarDestino)}`), { code: 'MISMA_CARPETA' });
  }

  const { name, ext } = p.parse(nombre);
  for (let intento = 1; intento < 100; intento++) {
    const final = rutaDe(lugarDestino, intento === 1 ? nombre : `${name} (${intento})${ext}`, entorno);
    if (fsSync.existsSync(final)) continue;
    try {
      renombrar(origen, final);
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      // Otro disco: se copia sin pisar y solo entonces se quita el original.
      fsSync.copyFileSync(origen, final, fsSync.constants.COPYFILE_EXCL);
      fsSync.unlinkSync(origen);
    }
    return final;
  }
  throw new Error(`ya hay demasiados archivos llamados ${name} en ${lugarDestino}`);
}

module.exports = {
  moverArchivo,
  configurarLugares,
  nombresDeLugares,
  rutaDe,
  estaDentro,
  estaDentroDeVerdad,
  exigirDentroDeVerdad,
  FUERA_DE_CARPETAS,
  fijarCarpetasDelSistema,
  enLugar,
  deLugar,
  sinAdornos,
  buscarEn,
  buscarDocumentos,
  palabrasClave,
  buscarLegible,
  VENTAJA_CLARA,
  extraerTexto,
  recortar,
  guardarSinPisar,
};
