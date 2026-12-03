// Utilidades compartidas por varias pruebas.
const zlib = require('node:zlib');

// Lee un zip escrito con deflate o sin comprimir y devuelve sus archivos.
function leerZip(datos) {
  const fin = datos.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cantidad = datos.readUInt16LE(fin + 10);
  let posicion = datos.readUInt32LE(fin + 16);
  const archivos = {};
  for (let i = 0; i < cantidad; i++) {
    const metodo = datos.readUInt16LE(posicion + 10);
    const crc = datos.readUInt32LE(posicion + 16);
    const comprimido = datos.readUInt32LE(posicion + 20);
    const largoNombre = datos.readUInt16LE(posicion + 28);
    const local = datos.readUInt32LE(posicion + 42);
    const nombre = datos.toString('utf8', posicion + 46, posicion + 46 + largoNombre);
    const inicio = local + 30 + datos.readUInt16LE(local + 26) + datos.readUInt16LE(local + 28);
    const crudo = datos.subarray(inicio, inicio + comprimido);
    const contenido = metodo === 8 ? zlib.inflateRawSync(crudo) : crudo;
    if (zlib.crc32(contenido) !== crc) throw new Error(`CRC incorrecto en ${nombre}`);
    archivos[nombre] = contenido.toString('utf8');
    posicion += 46 + largoNombre + datos.readUInt16LE(posicion + 30) + datos.readUInt16LE(posicion + 32);
  }
  return archivos;
}

// Un PDF mínimo de una página con el texto dado (solo ASCII).
function pdfDePrueba(texto) {
  const contenido = `BT /F1 18 Tf 72 720 Td (${texto}) Tj ET`;
  const objetos = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${contenido.length} >>\nstream\n${contenido}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const posiciones = objetos.map((objeto, i) => {
    const posicion = pdf.length;
    pdf += `${i + 1} 0 obj\n${objeto}\nendobj\n`;
    return posicion;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n`;
  pdf += posiciones.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

// Una lámpara de 5 piezas que cumple todas las reglas de la maqueta.
function maquetaDePrueba() {
  const pieza = (name, shape, color, x, y, z, w, h, d, extra = {}) => ({ name, shape, color, x, y, z, w, h, d, rx: 0, ry: 0, rz: 0, ...extra });
  return {
    name: 'Lámpara',
    observed: 'Una lámpara de mesa con pantalla ancha.',
    inferred: 'La parte de atrás de la pantalla.',
    parts: [
      pieza('base', 'cylinder', '#444444', 0, 5, 0, 40, 10, 40),
      pieza('poste', 'cylinder', '#888888', 0, 40, 0, 8, 60, 8),
      pieza('pantalla', 'loft', '#f2d9a0', 0, 85, 0, 60, 40, 60, { sections: [[-50, 60, 60], [0, 80, 80], [50, 100, 100]] }),
      pieza('bombillo', 'sphere', '#ffffcc', 0, 70, 0, 20, 20, 20),
      pieza('interruptor', 'box', '#222222', 30, 5, 20, 10, 6, 10),
    ],
  };
}

module.exports = { leerZip, pdfDePrueba, maquetaDePrueba };
