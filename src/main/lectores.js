const zlib = require('node:zlib');

// Lectores de documentos sin dependencias, para sistemas que no traen
// textutil ni PDFKit (Windows). Solo extraen texto: nunca ejecutan ni
// interpretan nada de lo que hay dentro del archivo.

const BYTES_MAXIMOS_DESCOMPRIMIDOS = 50 * 1024 * 1024;
const ENTRADAS_MAXIMAS = 5000;
const PAGINAS_MAXIMAS = 40;
const FIRMA_FINAL = 0x06054b50;
const FIRMA_CENTRAL = 0x02014b50;
const FIRMA_LOCAL = 0x04034b50;

function zipInvalido(motivo) {
  return new Error(`El archivo no es un documento válido (${motivo}).`);
}

// Lee el directorio central de un zip y devuelve `leer(nombre)`, que entrega
// el contenido descomprimido o null si la entrada no existe. Entre todas las
// lecturas no se descomprime más de `tope` bytes: frena las bombas de
// compresión, que caben en pocos KB y se expanden a gigas.
function abrirZip(buffer, { tope = BYTES_MAXIMOS_DESCOMPRIMIDOS } = {}) {
  let final = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === FIRMA_FINAL) {
      final = i;
      break;
    }
  }
  if (final < 0) throw zipInvalido('no es un zip');
  const cantidad = buffer.readUInt16LE(final + 10);
  let posicion = buffer.readUInt32LE(final + 16);
  if (cantidad === 0xffff || posicion === 0xffffffff) throw zipInvalido('zip64 no está soportado');
  if (cantidad > ENTRADAS_MAXIMAS) throw zipInvalido('tiene demasiadas entradas');

  const entradas = new Map();
  for (let i = 0; i < cantidad; i++) {
    if (posicion + 46 > buffer.length || buffer.readUInt32LE(posicion) !== FIRMA_CENTRAL) throw zipInvalido('directorio dañado');
    const largoNombre = buffer.readUInt16LE(posicion + 28);
    const largoExtra = buffer.readUInt16LE(posicion + 30);
    const largoComentario = buffer.readUInt16LE(posicion + 32);
    if (posicion + 46 + largoNombre > buffer.length) throw zipInvalido('directorio dañado');
    entradas.set(buffer.toString('utf8', posicion + 46, posicion + 46 + largoNombre), {
      cifrada: (buffer.readUInt16LE(posicion + 8) & 1) === 1,
      metodo: buffer.readUInt16LE(posicion + 10),
      comprimidos: buffer.readUInt32LE(posicion + 20),
      desplazamiento: buffer.readUInt32LE(posicion + 42),
    });
    posicion += 46 + largoNombre + largoExtra + largoComentario;
  }

  let restante = tope;
  const demasiado = () => new Error(`El documento se descomprime a más de ${Math.round(tope / 1024 / 1024)} MB; no lo abro.`);

  return {
    leer(nombre) {
      const entrada = entradas.get(nombre);
      if (!entrada) return null;
      if (entrada.cifrada) throw zipInvalido('está cifrado');
      const { desplazamiento, comprimidos } = entrada;
      if (desplazamiento + 30 > buffer.length || buffer.readUInt32LE(desplazamiento) !== FIRMA_LOCAL) throw zipInvalido('entrada dañada');
      const inicio = desplazamiento + 30 + buffer.readUInt16LE(desplazamiento + 26) + buffer.readUInt16LE(desplazamiento + 28);
      if (inicio + comprimidos > buffer.length) throw zipInvalido('entrada cortada');
      const datos = buffer.subarray(inicio, inicio + comprimidos);
      let contenido;
      if (entrada.metodo === 0) {
        contenido = datos;
      } else if (entrada.metodo === 8) {
        try {
          contenido = zlib.inflateRawSync(datos, { maxOutputLength: Math.max(1, restante) });
        } catch (error) {
          if (error.code === 'ERR_BUFFER_TOO_LARGE') throw demasiado();
          throw zipInvalido('entrada dañada');
        }
      } else {
        throw zipInvalido(`método de compresión ${entrada.metodo} no soportado`);
      }
      if (contenido.length > restante) throw demasiado();
      restante -= contenido.length;
      return contenido;
    },
  };
}

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodificarXml(texto) {
  return texto.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi, (entidad, hex, decimal, nombre) => {
    if (nombre) return ENTIDADES[nombre.toLowerCase()];
    const codigo = hex ? parseInt(hex, 16) : Number(decimal);
    return codigo > 0 && codigo <= 0x10ffff ? String.fromCodePoint(codigo) : '';
  });
}

function xmlDe(buffer, nombre) {
  const contenido = abrirZip(buffer).leer(nombre);
  if (!contenido) throw zipInvalido(`falta ${nombre}`);
  return contenido.toString('utf8');
}

function textoDeDocx(buffer) {
  const xml = xmlDe(buffer, 'word/document.xml');
  const piezas = xml.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\s*\/>|<w:(?:br|cr)\b[^>]*\/>|<\/w:p>/g);
  let texto = '';
  for (const [pieza, escrito] of piezas) {
    if (escrito !== undefined) texto += decodificarXml(escrito);
    else if (pieza.startsWith('<w:tab')) texto += '\t';
    else texto += '\n';
  }
  return texto;
}

function textoDeOdt(buffer) {
  const xml = xmlDe(buffer, 'content.xml');
  const piezas = xml.matchAll(
    /(?<abre><text:(?:p|h)(?:\s[^>]*?)?(?<vacio>\/)?>)|(?<cierre><\/text:(?:p|h)>)|(?<tab><text:tab\s*\/>)|(?<salto><text:line-break\s*\/>)|(?<espacio><text:s(?=[\s/])(?:\s+text:c="(?<espacios>\d+)")?[^>]*\/>)|<[^>]*>|(?<suelto>[^<]+)/g,
  );
  let texto = '';
  let dentro = 0;
  for (const pieza of piezas) {
    const { abre, vacio, cierre, tab, salto, espacio, espacios, suelto } = pieza.groups;
    if (suelto !== undefined) {
      if (dentro) texto += decodificarXml(suelto);
    } else if (cierre) {
      dentro = Math.max(0, dentro - 1);
      texto += '\n';
    } else if (abre) {
      if (vacio) texto += '\n';
      else dentro++;
    } else if (dentro && tab) {
      texto += '\t';
    } else if (dentro && salto) {
      texto += '\n';
    } else if (dentro && espacio) {
      texto += ' '.repeat(Math.min(Number(espacios ?? 1), 1000));
    }
  }
  return texto;
}

// Grupos de RTF que guardan datos y no texto del documento.
const DESTINOS_SIN_TEXTO = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl',
  'footerr', 'footerf', 'themedata', 'colorschememapping', 'datastore', 'listtable', 'listoverridetable', 'rsidtbl',
  'generator', 'latentstyles', 'xmlnstbl', 'object', 'fldinst',
]);

const WINDOWS_1252 = new TextDecoder('windows-1252');

// Entiende lo habitual del RTF: grupos, \par, \tab, \'hh (Windows-1252) y
// \uN con su carácter de reemplazo.
function textoDeRtf(rtf) {
  let texto = '';
  const pila = [];
  let ignorar = false;
  let reemplazo = 1;
  let i = 0;
  while (i < rtf.length) {
    const c = rtf[i];
    if (c === '{') {
      pila.push({ ignorar, reemplazo });
      i++;
      if (rtf[i] === '\\' && rtf[i + 1] === '*') ignorar = true;
    } else if (c === '}') {
      ({ ignorar, reemplazo } = pila.pop() ?? { ignorar: false, reemplazo: 1 });
      i++;
    } else if (c === '\\') {
      const n = rtf[i + 1];
      if (n === "'") {
        const byte = parseInt(rtf.slice(i + 2, i + 4), 16);
        if (!ignorar && Number.isFinite(byte)) texto += WINDOWS_1252.decode(Uint8Array.of(byte));
        i += 4;
      } else if (n !== undefined && /[a-z]/i.test(n)) {
        const palabra = /^\\([a-z]+)(-?\d+)?\s?/i.exec(rtf.slice(i, i + 40));
        const [entero, nombre, numero] = palabra;
        i += entero.length;
        if (DESTINOS_SIN_TEXTO.has(nombre)) ignorar = true;
        else if (nombre === 'uc') reemplazo = Number(numero ?? 1);
        else if (nombre === 'u' && numero !== undefined) {
          if (!ignorar) texto += String.fromCharCode(Number(numero) < 0 ? Number(numero) + 65536 : Number(numero));
          for (let k = 0; k < reemplazo && i < rtf.length; k++) i += rtf[i] === '\\' && rtf[i + 1] === "'" ? 4 : 1;
        } else if (!ignorar) {
          if (nombre === 'par' || nombre === 'line' || nombre === 'row') texto += '\n';
          else if (nombre === 'tab' || nombre === 'cell') texto += '\t';
        }
      } else {
        if (!ignorar) {
          if (n === '~') texto += ' ';
          else if (n === '_') texto += '-';
          else if (n === '\n' || n === '\r') texto += '\n';
          else if (n === '\\' || n === '{' || n === '}') texto += n;
        }
        i += 2;
      }
    } else {
      if (!ignorar && c !== '\n' && c !== '\r') texto += c;
      i++;
    }
  }
  return texto;
}

async function cargarPdfjs() {
  try {
    return await import('pdfjs-dist/legacy/build/pdf.mjs');
  } catch (error) {
    if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
    throw Object.assign(new Error('Para leer PDF en Windows falta un paquete: corre npm install en la carpeta de Nube.'), { code: 'FALTA_PAQUETE' });
  }
}

// Devuelve { texto, paginasLeidas, paginasTotales }. `cargar` se puede
// reemplazar en las pruebas por un pdfjs falso.
async function textoDePdf(buffer, { cargar = cargarPdfjs, paginasMaximas = PAGINAS_MAXIMAS } = {}) {
  const pdfjs = await cargar();
  const tarea = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
  });
  let documento;
  try {
    documento = await tarea.promise;
  } catch (error) {
    if (error?.name === 'PasswordException') throw Object.assign(new Error('PDF con contraseña'), { code: 'BLOQUEADO' });
    throw error;
  }
  try {
    const leidas = Math.min(documento.numPages, paginasMaximas);
    const paginas = [];
    for (let numero = 1; numero <= leidas; numero++) {
      const pagina = await documento.getPage(numero);
      const { items } = await pagina.getTextContent();
      paginas.push(items.map((pieza) => `${pieza.str ?? ''}${pieza.hasEOL ? '\n' : ' '}`).join(''));
    }
    return { texto: paginas.join('\n\n'), paginasLeidas: leidas, paginasTotales: documento.numPages };
  } finally {
    await documento.destroy();
  }
}

module.exports = { abrirZip, textoDeDocx, textoDeOdt, textoDeRtf, textoDePdf };
