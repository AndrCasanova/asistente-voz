const zlib = require('node:zlib');

// Un .docx es un zip con varios XML adentro. Escribirlo a mano evita una
// dependencia y deja ver exactamente qué se guarda en el disco del usuario.

function escaparXML(texto) {
  return texto
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fechaDOS(fecha) {
  return {
    hora: (fecha.getHours() << 11) | (fecha.getMinutes() << 5) | Math.floor(fecha.getSeconds() / 2),
    dia: ((fecha.getFullYear() - 1980) << 9) | ((fecha.getMonth() + 1) << 5) | fecha.getDate(),
  };
}

function empaquetarZip(entradas, fecha = new Date()) {
  const { hora, dia } = fechaDOS(fecha);
  const locales = [];
  const centrales = [];
  let desplazamiento = 0;

  for (const [nombre, contenido] of entradas) {
    const nombreEnBytes = Buffer.from(nombre, 'utf8');
    const datos = Buffer.from(contenido, 'utf8');
    const comprimidos = zlib.deflateRawSync(datos);
    const crc = zlib.crc32(datos);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(hora, 10);
    local.writeUInt16LE(dia, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimidos.length, 18);
    local.writeUInt32LE(datos.length, 22);
    local.writeUInt16LE(nombreEnBytes.length, 26);
    locales.push(local, nombreEnBytes, comprimidos);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(hora, 12);
    central.writeUInt16LE(dia, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimidos.length, 20);
    central.writeUInt32LE(datos.length, 24);
    central.writeUInt16LE(nombreEnBytes.length, 28);
    central.writeUInt32LE(desplazamiento, 42);
    centrales.push(central, nombreEnBytes);

    desplazamiento += local.length + nombreEnBytes.length + comprimidos.length;
  }

  const directorio = Buffer.concat(centrales);
  const final = Buffer.alloc(22);
  final.writeUInt32LE(0x06054b50, 0);
  final.writeUInt16LE(entradas.length, 8);
  final.writeUInt16LE(entradas.length, 10);
  final.writeUInt32LE(directorio.length, 12);
  final.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...locales, directorio, final]);
}

// Convierte el markdown sencillo que escribe el modelo en bloques: título,
// encabezados, párrafos, viñetas y listas numeradas. Lo demás es párrafo.
function leerBloques(markdown) {
  const bloques = [];
  let parrafo = [];
  const cerrarParrafo = () => {
    if (parrafo.length) bloques.push({ tipo: 'parrafo', texto: parrafo.join(' ') });
    parrafo = [];
  };

  let enCodigo = false;
  for (const crudo of markdown.replace(/\r/g, '').split('\n')) {
    if (/^\s*```/.test(crudo)) {
      enCodigo = !enCodigo;
      continue;
    }
    const linea = crudo.trim();
    let m;
    if (enCodigo) {
      if (linea) parrafo.push(linea);
    } else if (!linea || /^(-{3,}|\*{3,}|_{3,})$/.test(linea)) {
      cerrarParrafo();
    } else if ((m = linea.match(/^(#{1,6})\s+(.*)$/))) {
      cerrarParrafo();
      bloques.push({ tipo: 'encabezado', nivel: m[1].length, texto: m[2].replace(/#+\s*$/, '') });
    } else if ((m = linea.match(/^[-*•+]\s+(.*)$/))) {
      cerrarParrafo();
      bloques.push({ tipo: 'vineta', texto: m[1] });
    } else if ((m = linea.match(/^\d+[.)]\s+(.*)$/))) {
      cerrarParrafo();
      bloques.push({ tipo: 'numerado', texto: m[1] });
    } else {
      parrafo.push(linea);
    }
  }
  cerrarParrafo();
  return bloques;
}

function quitarMarcas(texto) {
  return texto.replace(/\*\*|__|\*|`/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
}

// Negrita con **texto** y cursiva con *texto*; el resto queda tal cual.
function corridas(texto) {
  const limpio = texto.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/`/g, '');
  const partes = [];
  const marcas = /\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*/g;
  let ultimo = 0;
  let m;
  while ((m = marcas.exec(limpio))) {
    if (m.index > ultimo) partes.push({ texto: limpio.slice(ultimo, m.index) });
    if (m[1] ?? m[2]) partes.push({ texto: m[1] ?? m[2], negrita: true });
    else partes.push({ texto: m[3], cursiva: true });
    ultimo = marcas.lastIndex;
  }
  if (ultimo < limpio.length) partes.push({ texto: limpio.slice(ultimo) });
  return partes
    .filter(({ texto: t }) => t)
    .map(({ texto: t, negrita, cursiva }) => {
      const formato = `${negrita ? '<w:b/>' : ''}${cursiva ? '<w:i/>' : ''}`;
      return `<w:r>${formato ? `<w:rPr>${formato}</w:rPr>` : ''}<w:t xml:space="preserve">${escaparXML(t)}</w:t></w:r>`;
    })
    .join('');
}

function parrafoXML(estilo, contenido, numeracion) {
  const lista = numeracion ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${numeracion}"/></w:numPr>` : '';
  const propiedades = estilo || lista ? `<w:pPr>${estilo ? `<w:pStyle w:val="${estilo}"/>` : ''}${lista}</w:pPr>` : '';
  return `<w:p>${propiedades}${contenido}</w:p>`;
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const ESTILOS = `${XML}<w:styles ${W}>
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="es-CO"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="240"/></w:pPr><w:rPr><w:b/><w:color w:val="1F3864"/><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5496"/><w:sz w:val="32"/><w:szCs w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="2F5496"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/></w:pPr></w:style>
</w:styles>`;

function numeracionXML(listasNumeradas) {
  const nivel = (formato, texto) =>
    `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${formato}"/><w:lvlText w:val="${texto}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>`;
  // Cada lista numerada usa su propio numId para volver a empezar en 1.
  const numeradas = Array.from({ length: listasNumeradas }, (_, i) =>
    `<w:num w:numId="${i + 2}"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`,
  ).join('');
  return `${XML}<w:numbering ${W}>
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>${nivel('bullet', '•')}</w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/>${nivel('decimal', '%1.')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>${numeradas}
</w:numbering>`;
}

// Devuelve { titulo, datos }: el título sale del primer "# " del texto, o del
// tema pedido si el modelo no puso uno.
function documentoWord(markdown, tituloDeRespaldo, fecha = new Date()) {
  const bloques = leerBloques(markdown);
  // Lo que el modelo escribe antes del primer título es casi siempre un
  // saludo ("Claro, aquí tienes...") que no pertenece al documento.
  const primero = bloques.findIndex((bloque) => bloque.tipo === 'encabezado');
  if (primero > 0) bloques.splice(0, primero);
  let titulo = primero === -1 ? '' : quitarMarcas(bloques[0].texto);
  if (titulo) bloques.shift();
  else titulo = tituloDeRespaldo.charAt(0).toUpperCase() + tituloDeRespaldo.slice(1);

  const parrafos = [parrafoXML('Title', corridas(titulo))];
  let listasNumeradas = 0;
  let anterior = null;
  for (const bloque of bloques) {
    if (bloque.tipo === 'encabezado') {
      parrafos.push(parrafoXML(bloque.nivel <= 2 ? 'Heading1' : 'Heading2', corridas(bloque.texto)));
    } else if (bloque.tipo === 'vineta') {
      parrafos.push(parrafoXML('ListParagraph', corridas(bloque.texto), 1));
    } else if (bloque.tipo === 'numerado') {
      if (anterior !== 'numerado') listasNumeradas++;
      parrafos.push(parrafoXML('ListParagraph', corridas(bloque.texto), listasNumeradas + 1));
    } else {
      parrafos.push(parrafoXML('', corridas(bloque.texto)));
    }
    anterior = bloque.tipo;
  }

  const documento = `${XML}<w:document ${W}><w:body>${parrafos.join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const creado = fecha.toISOString().replace(/\.\d+Z$/, 'Z');
  const propiedades = `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escaparXML(titulo)}</dc:title><dc:creator>Nube</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${creado}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${creado}</dcterms:modified></cp:coreProperties>`;

  const tipos = `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`;
  const relaciones = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`;
  const relacionesDelDocumento = `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>
</Relationships>`;

  const datos = empaquetarZip(
    [
      ['[Content_Types].xml', tipos],
      ['_rels/.rels', relaciones],
      ['docProps/core.xml', propiedades],
      ['word/document.xml', documento],
      ['word/styles.xml', ESTILOS],
      ['word/numbering.xml', numeracionXML(listasNumeradas)],
      ['word/_rels/document.xml.rels', relacionesDelDocumento],
    ],
    fecha,
  );
  return { titulo, datos };
}

module.exports = { documentoWord, leerBloques, empaquetarZip };
