const FIN_DE_STREAM = Symbol('fin');

const FRECUENCIA_MICROFONO = 16000;

function buscarCorte(texto, minimo) {
  const finDeFrase = /[.!?…]+["')\]]*\s+|\n+/g;
  let m;
  while ((m = finDeFrase.exec(texto))) {
    const fin = m.index + m[0].length;
    if (fin >= minimo) return fin;
  }
  return -1;
}

// El mínimo evita mandar a sintetizar pedacitos como "1." o "Sí.", que suenan
// entrecortados cuando van como audios separados.
function crearCortadorDeFrases(minimo = 20) {
  let pendiente = '';
  return {
    agregar(trozo) {
      pendiente += trozo;
      const frases = [];
      let corte;
      while ((corte = buscarCorte(pendiente, minimo)) !== -1) {
        frases.push(pendiente.slice(0, corte).trim());
        pendiente = pendiente.slice(corte);
      }
      return frases;
    },
    vaciar() {
      const ultima = pendiente.trim();
      pendiente = '';
      return ultima;
    },
  };
}

function limpiarParaVoz(frase) {
  return frase
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\[[^\]]{1,20}\]/g, '')
    .replace(/[*_`#>|]/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    // `say` tomaría un guion inicial como una opción de línea de comandos.
    .replace(/^[\s\-•]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const EMOCIONES = {
  neutral: 'neutral',
  alegre: 'alegre',
  feliz: 'alegre',
  contenta: 'alegre',
  emocionada: 'alegre',
  emocionado: 'alegre',
  divertida: 'alegre',
  divertido: 'alegre',
  triste: 'triste',
  preocupada: 'triste',
  preocupado: 'triste',
  apenada: 'triste',
  apenado: 'triste',
  sorprendida: 'sorprendida',
  sorprendido: 'sorprendida',
  curiosa: 'sorprendida',
  curioso: 'sorprendida',
  asombrada: 'sorprendida',
  asombrado: 'sorprendida',
  enojada: 'enojada',
  enojado: 'enojada',
  molesta: 'enojada',
  frustrada: 'enojada',
  frustrado: 'enojada',
};
const LARGO_MAXIMO_DE_ETIQUETA = 24;

// El modelo abre cada respuesta con una etiqueta como "[alegre]". Llega
// partida en trozos, así que se retiene el comienzo hasta poder leerla.
function crearLectorDeEmocion() {
  let comienzo = '';
  let leida = false;
  return {
    agregar(trozo) {
      if (leida) return { texto: trozo };
      comienzo += trozo;
      const texto = comienzo.trimStart();
      if (!texto) return { texto: '' };

      const cierre = texto.indexOf(']');
      const hayEtiqueta = texto[0] === '[' && cierre !== -1;
      if (texto[0] === '[' && !hayEtiqueta && texto.length < LARGO_MAXIMO_DE_ETIQUETA) return { texto: '' };

      leida = true;
      if (!hayEtiqueta) return { emocion: 'neutral', texto };
      const etiqueta = texto.slice(1, cierre).trim().toLowerCase();
      return { emocion: EMOCIONES[etiqueta] ?? 'neutral', texto: texto.slice(cierre + 1) };
    },
    vaciar() {
      const retenido = leida ? '' : comienzo;
      leida = true;
      return retenido;
    },
  };
}

function palabrasSinAdornos(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function distanciaDeEdicion(a, b) {
  let fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) {
      const cambio = a[i - 1] === b[j - 1] ? 0 : 1;
      nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + cambio);
    }
    fila = nueva;
  }
  return fila[b.length];
}

const SALUDOS = ['hey', 'ey', 'eh', 'hola', 'oye', 'oiga', 'ok', 'okey'];

// Whisper no siempre escribe igual la palabra ("nuve", "nubes"), así que se
// acepta una letra de diferencia por cada cuatro. La primera letra sí debe
// coincidir: sin eso "sube" o "tuve" pasarían por "nube".
function seParecen(dicha, buscada) {
  return dicha[0] === buscada[0] && distanciaDeEdicion(dicha, buscada) <= Math.floor(buscada.length / 4);
}

// Devuelve el pedido sin la frase de activación, o null si no la dijeron. El
// pedido es lo que sigue a la frase; si no sigue nada ("abre Safari, Nube"),
// lo que venía antes sin el saludo.
function quitarFraseDeActivacion(dicho, frases) {
  const originales = dicho.split(/\s+/).filter((palabra) => palabrasSinAdornos(palabra).length);
  const dichas = originales.map((palabra) => palabrasSinAdornos(palabra).join(''));

  for (const frase of frases) {
    const buscada = palabrasSinAdornos(frase);
    for (let i = 0; i + buscada.length <= dichas.length; i++) {
      if (!seParecen(dichas.slice(i, i + buscada.length).join(''), buscada.join(''))) continue;
      const despues = originales.slice(i + buscada.length);
      if (despues.length) return despues.join(' ');
      return originales.slice(0, i).filter((_, j) => !SALUDOS.includes(dichas[j])).join(' ');
    }
  }
  return null;
}

// Whisper inventa estas frases cuando recibe ruido o silencio.
const ALUCINACIONES = [
  /subt[ií]tulos (realizados|creados|hechos) por/i,
  /amara\.org/i,
  /gracias por ver/i,
  /suscr[ií]bete/i,
];

function limpiarTranscripcion(salida) {
  const texto = salida
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[\p{L}\p{N}]/u.test(texto)) return '';
  if (ALUCINACIONES.some((patron) => patron.test(texto))) return '';
  return texto;
}

function leerLineaSSE(linea) {
  if (!linea.startsWith('data:')) return null;
  const carga = linea.slice(5).trim();
  if (carga === '[DONE]') return FIN_DE_STREAM;
  if (!carga) return null;
  return JSON.parse(carga).choices?.[0]?.delta?.content || null;
}

function envolverEnWav(pcm16, frecuencia = FRECUENCIA_MICROFONO) {
  const cabecera = Buffer.alloc(44);
  cabecera.write('RIFF', 0);
  cabecera.writeUInt32LE(36 + pcm16.length, 4);
  cabecera.write('WAVE', 8);
  cabecera.write('fmt ', 12);
  cabecera.writeUInt32LE(16, 16);
  cabecera.writeUInt16LE(1, 20);
  cabecera.writeUInt16LE(1, 22);
  cabecera.writeUInt32LE(frecuencia, 24);
  cabecera.writeUInt32LE(frecuencia * 2, 28);
  cabecera.writeUInt16LE(2, 32);
  cabecera.writeUInt16LE(16, 34);
  cabecera.write('data', 36);
  cabecera.writeUInt32LE(pcm16.length, 40);
  return Buffer.concat([cabecera, pcm16]);
}

module.exports = {
  FIN_DE_STREAM,
  distanciaDeEdicion,
  crearCortadorDeFrases,
  crearLectorDeEmocion,
  limpiarParaVoz,
  limpiarTranscripcion,
  quitarFraseDeActivacion,
  leerLineaSSE,
  envolverEnWav,
};
