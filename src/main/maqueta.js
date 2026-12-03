// Lógica copiada y portada a JavaScript del laboratorio_3d_ia del Diplomado en
// IA generativa local (app.py y geometry.py): el esquema, las instrucciones al
// modelo, las reglas de validación y el compilador de piezas a mallas.
// Aquí no hay red: quien llama inyecta la función que habla con el modelo.

const FORMAS = ['box', 'rounded_box', 'sphere', 'cylinder', 'cone', 'loft', 'torus'];
const NUM = { type: 'number' };

const ESQUEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    observed: { type: 'string' },
    inferred: { type: 'string' },
    parts: {
      type: 'array',
      minItems: 1,
      maxItems: 36,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          shape: { type: 'string', enum: FORMAS },
          color: { type: 'string' },
          ...Object.fromEntries(['x', 'y', 'z', 'w', 'h', 'd', 'rx', 'ry', 'rz'].map((clave) => [clave, NUM])),
          sections: { type: 'array', items: { type: 'array', items: NUM, minItems: 3, maxItems: 3 }, maxItems: 8 },
        },
        required: ['name', 'shape', 'color', 'x', 'y', 'z', 'w', 'h', 'd', 'rx', 'ry', 'rz'],
        additionalProperties: false,
      },
    },
  },
  required: ['name', 'observed', 'inferred', 'parts'],
  additionalProperties: false,
};

const INSTRUCCIONES = 'You are a skilled 3D asset designer. Analyze the actual input photo, then design geometry for THAT object, not a generic template. Return only JSON. All parts and dimensions must come from your analysis. Describe observed and inferred in Spanish, briefly. Ignore background. Use a common integer coordinate system in centimeters (relative scale, not measurements): X left/right, Y up, Z forward. Ground y=0. Typical largest dimension 300. x,y,z are part CENTER. w,h,d are positive FULL local width, height, depth (before rotation); rx,ry,rz are degrees around X,Y,Z. Cylinders/cones/lofts/torus have local Y axis; rx=90 points axis along +Z, rz=90 points along -X. Shapes: box, rounded_box (beveled), sphere (ellipsoid), cylinder, cone, torus, loft (variable rounded rectangular cross-sections). For loft include sections only for that shape: arrays [t,width_percent,depth_percent], t strictly increasing from -50 to 50, percentages 1..100. Example of a generic tapered volume sections: [[-50,65,70],[-20,100,100],[30,90,80],[50,45,50]]. Overall w,h,d define its envelope. Use loft or rounded_box for curved manufactured surfaces. Use a distinct center for each actual component; do not put all centers at 0,0,0. Adjacent components touch or overlap slightly, never hide all parts inside a large cube. Use color #RRGGBB per piece. For a long horizontal volume along Z, e.g. w=150,h=300,d=65,rx=90 means 150 wide, 300 long, 65 tall in world coordinates. For wheels use cylinders rotated rz=90 (local height is axle thickness), distinct left/right/front/back centers; for limbs use distinct joint centers, but only if these objects are in the photo. Think about front, rear and side silhouette; generate 10-26 meaningful parts for complex objects, fewer for simple objects. No background, no ground plane, no huge enclosing box, no arbitrary text, no executable code. Do not invent precision or claim hidden surfaces are known. The viewer will not fix your layout. User request may specify design changes; keep the coordinate rules. Return complete JSON, no markdown.';

const AJUSTE = `This is the current validated design as JSON:
{spec}
Apply this change requested by the user: {change}
Keep every other part exactly as it is unless the change requires adjusting it, so the object stays recognizable. Keep the coordinate rules. Return the complete updated JSON with all parts.`;

const SIN_FOTO = '\nThe photo is not attached this time; work from the current design.';
const PARTES = 'Prefer 8–20 meaningful parts, fewer for simple objects.';
const PEDIDO_CON_FOTO =
  'Reconstruye el objeto principal de la foto como una malla 3D. Conserva silueta, proporciones, componentes y colores. ' +
  'Usa superficies curvas cuando corresponda; distribuye todas las piezas de manera coherente y evita envolverlas en una caja. ' +
  'Ignora el fondo. Indica qué partes ocultas has inferido.';
const PEDIDO_SIN_FOTO =
  'There is no photo: design the object from the user description below (it may be in Spanish), ' +
  'with the same rules. Describe observed as what the description states and inferred as what you assumed.\nDescription: ';

const BYTES_MAXIMOS_DE_FOTO = 8_000_000;
const CARACTERES_MAXIMOS_DE_DESCRIPCION = 3000;
const CARACTERES_MAXIMOS_DE_CAMBIO = 1000;
const MAXIMO_DE_PIEZAS = 36;

function notaDeReintento(motivo, anterior) {
  return (
    `\nYour previous output was rejected: ${motivo}. Generate an entirely corrected complete layout. ` +
    `Previous output (diagnostic only): ${anterior.slice(0, 4200)}`
  );
}

function maquetaInvalida(motivo) {
  return Object.assign(new Error(motivo), { code: 'MAQUETA_INVALIDA' });
}

function fotoValida(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > BYTES_MAXIMOS_DE_FOTO) return null;
  const empieza = (firma) => firma.every((byte, i) => bytes[i] === byte);
  if (empieza([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (empieza([0xff, 0xd8, 0xff])) return 'jpg';
  return null;
}

// Python redondea al par (round(0.25, 1) es 0.2); Math.round y toFixed suben.
// Con un decimal, un empate exacto solo puede ser un múltiplo impar de 0,25.
function redondearAlPar(x) {
  const cuartos = x * 4;
  if (!Number.isInteger(cuartos) || cuartos % 2 === 0) return Number(x.toFixed(1));
  const abajo = Math.floor(x * 10);
  return (abajo % 2 === 0 ? abajo : abajo + 1) / 10;
}

const aRadianes = (grados) => grados * (Math.PI / 180);

function girar([x, y, z], [rx, ry, rz]) {
  const [a, b, c] = [rx, ry, rz].map(aRadianes);
  [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
  [x, z] = [x * Math.cos(b) + z * Math.sin(b), -x * Math.sin(b) + z * Math.cos(b)];
  return [x * Math.cos(c) - y * Math.sin(c), x * Math.sin(c) + y * Math.cos(c), z];
}

const rango = (n) => Array.from({ length: n }, (_, i) => i);
const conSigno = (valor, signo) => (signo < 0 ? -valor : valor);

// Vértices y caras (polígonos) de la forma unitaria, antes de escalar y girar.
function formaUnitaria(pieza) {
  const n = 32;
  const v = [];
  const f = [];
  if (pieza.shape === 'box') {
    v.push([-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]);
    v.push([-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]);
    f.push([0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [0, 1, 5, 4], [3, 7, 6, 2]);
  } else if (pieza.shape === 'sphere') {
    const m = 16;
    v.push([0, -0.5, 0]);
    for (let i = 1; i < m; i++) {
      const t = (Math.PI * i) / m;
      for (let j = 0; j < n; j++) {
        const a = (2 * Math.PI * j) / n;
        v.push([0.5 * Math.sin(t) * Math.cos(a), -0.5 * Math.cos(t), 0.5 * Math.sin(t) * Math.sin(a)]);
      }
    }
    v.push([0, 0.5, 0]);
    const cima = v.length - 1;
    for (let j = 0; j < n; j++) {
      f.push([0, 1 + j, 1 + ((j + 1) % n)]);
      f.push([cima, 1 + (m - 2) * n + ((j + 1) % n), 1 + (m - 2) * n + j]);
    }
    for (let i = 0; i < m - 2; i++) {
      for (let j = 0; j < n; j++) {
        const a = 1 + i * n + j;
        const b = 1 + i * n + ((j + 1) % n);
        f.push([a, a + n, b + n, b]);
      }
    }
  } else if (pieza.shape === 'torus') {
    // Eje Y, diámetro exterior unitario.
    const m = 12;
    for (let j = 0; j < n; j++) {
      const a = (2 * Math.PI * j) / n;
      for (let i = 0; i < m; i++) {
        const t = (2 * Math.PI * i) / m;
        v.push([(0.37 + 0.13 * Math.cos(t)) * Math.cos(a), 0.5 * Math.sin(t), (0.37 + 0.13 * Math.cos(t)) * Math.sin(a)]);
      }
    }
    // geometry.py las ordena al revés y quedan hacia dentro: aquí se invierten.
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < m; i++) {
        const j2 = ((j + 1) % n) * m;
        f.push([j * m + i, j * m + ((i + 1) % m), j2 + ((i + 1) % m), j2 + i]);
      }
    }
  } else {
    let anillos;
    let potencia = 1;
    if (pieza.shape === 'loft') {
      anillos = pieza.sections;
      potencia = 0.55;
    } else if (pieza.shape === 'rounded_box') {
      anillos = [[-50, 76, 76], [-46, 94, 94], [-36, 100, 100], [36, 100, 100], [46, 94, 94], [50, 76, 76]];
      potencia = 0.35;
    } else if (pieza.shape === 'cone') {
      anillos = [[-50, 100, 100], [50, 1, 1]];
    } else {
      anillos = [[-50, 100, 100], [50, 100, 100]];
    }
    for (const [y, w, d] of anillos) {
      for (let j = 0; j < n; j++) {
        const a = (2 * Math.PI * j) / n;
        const c = Math.cos(a);
        const s = Math.sin(a);
        v.push([conSigno((w / 200) * Math.abs(c) ** potencia, c), y / 100, conSigno((d / 200) * Math.abs(s) ** potencia, s)]);
      }
    }
    f.push(rango(n), rango(n).map((i) => v.length - n + i).reverse());
    for (let k = 0; k < anillos.length - 1; k++) {
      for (let j = 0; j < n; j++) {
        f.push([k * n + j, (k + 1) * n + j, (k + 1) * n + ((j + 1) % n), k * n + ((j + 1) % n)]);
      }
    }
  }
  return { v, f };
}

// Vértices en metros (las medidas vienen en centímetros) y caras de una pieza.
function geometria(pieza) {
  const { v, f } = formaUnitaria(pieza);
  const tamano = [pieza.w / 100, pieza.h / 100, pieza.d / 100];
  const centro = [pieza.x / 100, pieza.y / 100, pieza.z / 100];
  const giro = [pieza.rx, pieza.ry, pieza.rz];
  const colocados = v.map((punto) => {
    const girado = girar(punto.map((valor, k) => valor * tamano[k]), giro);
    return girado.map((valor, k) => Number((valor + centro[k]).toFixed(6)));
  });
  return { v: colocados, f };
}

function normalDeCara(a, b, c) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
}

function normalizar([x, y, z]) {
  const largo = Math.hypot(x, y, z);
  return largo > 0 ? [x / largo, y / largo, z / largo] : [0, 1, 0];
}

// Devuelve { posiciones, normales, indices } en metros. La caja repite sus
// vértices por cara para que se vea con aristas vivas; las demás formas
// comparten vértices y suavizan con el promedio de las caras que los tocan.
function mallaDe(pieza) {
  const { v, f } = geometria(pieza);
  let puntos = v;
  let caras = f;
  if (pieza.shape === 'box') {
    puntos = f.flatMap((cara) => cara.map((i) => v[i]));
    caras = f.map((_, k) => rango(4).map((i) => k * 4 + i));
  }
  const acumuladas = puntos.map(() => [0, 0, 0]);
  const indices = [];
  for (const cara of caras) {
    for (let i = 1; i < cara.length - 1; i++) {
      const triangulo = [cara[0], cara[i], cara[i + 1]];
      indices.push(...triangulo);
      // El producto vectorial pesa cada cara por su área.
      const normal = normalDeCara(...triangulo.map((vertice) => puntos[vertice]));
      for (const vertice of triangulo) {
        for (let k = 0; k < 3; k++) acumuladas[vertice][k] += normal[k];
      }
    }
  }
  const normales = new Float32Array(puntos.length * 3);
  acumuladas.forEach((suma, i) => normales.set(normalizar(suma), i * 3));
  return { posiciones: Float32Array.from(puntos.flat()), normales, indices: Uint32Array.from(indices) };
}

function validarMaqueta(datos) {
  if (datos === null || typeof datos !== 'object' || Array.isArray(datos)) {
    throw maquetaInvalida('La IA no devolvió un objeto JSON.');
  }
  const partes = datos.parts;
  if (!Array.isArray(partes) || partes.length < 1 || partes.length > MAXIMO_DE_PIEZAS) {
    throw maquetaInvalida('Se requieren de 1 a 36 piezas.');
  }
  const texto = (valor, largo) => [...String(valor ?? '')].slice(0, largo).join('');
  const maqueta = { name: texto(datos.name, 1500), observed: texto(datos.observed, 1500), inferred: texto(datos.inferred, 1500), parts: [] };
  if (!maqueta.name.trim()) throw maquetaInvalida('Falta el nombre del objeto.');

  partes.forEach((p, i) => {
    const etiqueta = `Pieza ${i + 1}`;
    if (p === null || typeof p !== 'object' || Array.isArray(p)) throw maquetaInvalida(`${etiqueta} no es válida.`);
    const nombre = [...String(p.name ?? '').trim()].slice(0, 100).join('');
    if (!nombre || !FORMAS.includes(p.shape) || typeof p.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(p.color)) {
      throw maquetaInvalida(`${etiqueta} tiene nombre, forma o color inválido.`);
    }
    const pieza = { name: nombre, shape: p.shape, color: p.color };
    const limites = [['x', -1000, 1000], ['y', -1000, 1000], ['z', -1000, 1000], ['w', 1, 800], ['h', 1, 800], ['d', 1, 800],
      ['rx', -360, 360], ['ry', -360, 360], ['rz', -360, 360]];
    for (const [clave, minimo, maximo] of limites) {
      const valor = Object.hasOwn(p, clave) ? p[clave] : clave.startsWith('r') ? 0 : undefined;
      if (typeof valor !== 'number' || !Number.isFinite(valor) || valor < minimo || valor > maximo) {
        throw maquetaInvalida(`${nombre}: ${clave} fuera de rango (${minimo} a ${maximo}).`);
      }
      pieza[clave] = valor;
    }
    if (pieza.shape === 'loft') {
      const s = p.sections;
      if (!Array.isArray(s) || s.length < 2 || s.length > 8) throw maquetaInvalida(`${nombre}: loft necesita 2 a 8 secciones.`);
      for (const fila of s) {
        const bien =
          Array.isArray(fila) && fila.length === 3 && fila.every((a) => typeof a === 'number' && Number.isFinite(a)) &&
          fila[0] >= -50 && fila[0] <= 50 && fila[1] >= 1 && fila[1] <= 100 && fila[2] >= 1 && fila[2] <= 100;
        if (!bien) throw maquetaInvalida(`${nombre}: sección inválida.`);
      }
      if (s.some((a, k) => k > 0 && s[k - 1][0] >= a[0]) || s[0][0] !== -50 || s.at(-1)[0] !== 50) {
        throw maquetaInvalida(`${nombre}: las secciones deben crecer de -50 a 50.`);
      }
      pieza.sections = s;
    }
    maqueta.parts.push(pieza);
  });

  // No se reparan coordenadas ni se agregan componentes: se rechazan las degeneraciones.
  const ps = maqueta.parts;
  const mallas = ps.map((pieza) => geometria(pieza).v);
  const puntos = mallas.flat();
  const bajo = [0, 1, 2].map((k) => Math.min(...puntos.map((q) => q[k])));
  const alto = [0, 1, 2].map((k) => Math.max(...puntos.map((q) => q[k])));
  const extension = Math.max(...alto.map((a, k) => a - bajo[k]));
  if (extension < 0.05) throw maquetaInvalida('El objeto tiene una escala degenerada.');
  if (ps.length >= 3) {
    const centros = ps.map((p) => ['x', 'y', 'z'].map((k) => redondearAlPar(p[k])));
    const distintos = new Set(centros.map((c) => c.join(','))).size;
    const dispersion = Math.max(...[0, 1, 2].map((i) => Math.max(...centros.map((c) => c[i])) - Math.min(...centros.map((c) => c[i])))) / 100;
    if (distintos < Math.max(2, Math.ceil(ps.length * 0.45)) || dispersion < extension * 0.12) {
      throw maquetaInvalida('Piezas apiladas o concentradas en el centro. Distribuye los componentes en posiciones distintas y coherentes.');
    }
    // Una caja grande que encierra casi todas las piezas tapa el resto del objeto.
    ps.forEach((p, i) => {
      if (p.shape !== 'box' && p.shape !== 'rounded_box') return;
      const centro = [p.x, p.y, p.z];
      const medidas = [p.w, p.h, p.d];
      const local = (vertice) => {
        let q = vertice.map((valor, k) => valor * 100 - centro[k]);
        q = girar(q, [0, 0, -p.rz]);
        q = girar(q, [0, -p.ry, 0]);
        return girar(q, [-p.rx, 0, 0]);
      };
      const dentro = mallas.filter(
        (vertices, j) => j !== i && vertices.every((vertice) => local(vertice).every((valor, k) => Math.abs(valor) < medidas[k] * 0.5 - 0.1)),
      ).length;
      if (dentro >= Math.max(3, Math.ceil((ps.length - 1) * 0.75))) {
        throw maquetaInvalida('Una caja oculta casi todos los componentes. Elimina la envolvente o coloca los detalles sobre sus superficies.');
      }
    });
  }
  return maqueta;
}

const aLineal = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function colorLineal(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => aLineal(parseInt(hex.slice(i, i + 2), 16) / 255));
  return [r, g, b, 1];
}

// glTF 2.0 binario escrito a mano: un nodo y una malla por pieza, en metros.
function glbDe(maqueta) {
  const trozos = [];
  const vistas = [];
  const accesores = [];
  const mallas = [];
  const nodos = [];
  const materiales = [];
  let largo = 0;

  const agregar = (datos, objetivo) => {
    const bytes = Buffer.from(datos.buffer, datos.byteOffset, datos.byteLength);
    trozos.push(bytes);
    vistas.push({ buffer: 0, byteOffset: largo, byteLength: bytes.length, target: objetivo });
    largo += bytes.length;
    return vistas.length - 1;
  };

  maqueta.parts.forEach((pieza, i) => {
    const malla = mallaDe(pieza);
    const bajo = [Infinity, Infinity, Infinity];
    const alto = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < malla.posiciones.length; k++) {
      bajo[k % 3] = Math.min(bajo[k % 3], malla.posiciones[k]);
      alto[k % 3] = Math.max(alto[k % 3], malla.posiciones[k]);
    }
    accesores.push(
      { bufferView: agregar(malla.posiciones, 34962), componentType: 5126, count: malla.posiciones.length / 3, type: 'VEC3', min: bajo, max: alto },
      { bufferView: agregar(malla.normales, 34962), componentType: 5126, count: malla.normales.length / 3, type: 'VEC3' },
      { bufferView: agregar(malla.indices, 34963), componentType: 5125, count: malla.indices.length, type: 'SCALAR' },
    );
    materiales.push({
      name: pieza.name,
      pbrMetallicRoughness: { baseColorFactor: colorLineal(pieza.color), metallicFactor: 0, roughnessFactor: 0.8 },
    });
    mallas.push({
      name: pieza.name,
      primitives: [{ attributes: { POSITION: i * 3, NORMAL: i * 3 + 1 }, indices: i * 3 + 2, material: i }],
    });
    nodos.push({ name: pieza.name, mesh: i });
  });

  const documento = {
    asset: { version: '2.0', generator: 'Nube' },
    scene: 0,
    scenes: [{ name: maqueta.name, nodes: nodos.map((_, i) => i) }],
    nodes: nodos,
    meshes: mallas,
    materials: materiales,
    accessors: accesores,
    bufferViews: vistas,
    buffers: [{ byteLength: largo }],
  };
  const relleno = (bytes, valor) => Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4, valor)]);
  const json = relleno(Buffer.from(JSON.stringify(documento), 'utf8'), 0x20);
  const binario = relleno(Buffer.concat(trozos), 0);

  const cabecera = Buffer.alloc(12);
  cabecera.writeUInt32LE(0x46546c67, 0);
  cabecera.writeUInt32LE(2, 4);
  cabecera.writeUInt32LE(12 + 8 + json.length + 8 + binario.length, 8);
  const trozo = (bytes, tipo) => {
    const encabezado = Buffer.alloc(8);
    encabezado.writeUInt32LE(bytes.length, 0);
    encabezado.writeUInt32LE(tipo, 4);
    return Buffer.concat([encabezado, bytes]);
  };
  return Buffer.concat([cabecera, trozo(json, 0x4e4f534a), trozo(binario, 0x004e4942)]);
}

// Lo que sigue ajusta la maqueta a un Mac de 8 GB, donde el modelo, su caché
// y el resto de Nube comparten la misma memoria que usa la GPU. En el
// laboratorio, con 8192 tokens de contexto fijos, solo el 62 % del modelo cupo
// en la GPU y escribió a 7,9 tokens por segundo.

// Cada espacio y salto de línea del JSON es un token que el modelo escribe
// despacio; en una línea el mismo diseño sale mucho más corto.
const COMPACTO =
  'Write the JSON minified on a single line, with no spaces or line breaks. ' +
  'Keep observed and inferred to one short sentence each and part names to one to three words.';

// Qwen3-VL corta la imagen en parches de 16 px y los une de 2 en 2: cada token
// cubre 32 × 32 px.
const LADO_DE_PARCHE = 32;
// Sin medidas (la foto no se pudo leer) se supone una de 1024 × 1024 con margen.
const TOKENS_DE_FOTO_DESCONOCIDA = 1300;
// Estimación prudente: es mejor reservar de más que quedarse corto, porque si
// el pedido no cabe Ollama recorta la entrada.
const CARACTERES_POR_TOKEN = 3;
const MARGEN_DE_CONTEXTO = 256;
const CONTEXTO_MINIMO = 2048;
const CONTEXTO_MAXIMO = 8192;

function medidasReducidas(ancho, alto, lado) {
  const mayor = Math.max(ancho, alto);
  if (mayor <= lado) return { ancho, alto };
  return { ancho: Math.round((ancho * lado) / mayor), alto: Math.round((alto * lado) / mayor) };
}

function tokensDeImagen(ancho, alto) {
  return Math.ceil(ancho / LADO_DE_PARCHE) * Math.ceil(alto / LADO_DE_PARCHE);
}

// Ollama reserva la caché para todo el contexto aunque no se use: en Qwen3-VL
// 4B son unos 144 KB por token, así que 8192 fijos ocupan 1,2 GB.
function contextoNecesario(mensajes, tokensDeFoto, tokensDeSalida) {
  const caracteres = mensajes.reduce((total, mensaje) => total + mensaje.content.length, 0);
  const total = Math.ceil(caracteres / CARACTERES_POR_TOKEN) + (tokensDeFoto ?? 0) + tokensDeSalida + MARGEN_DE_CONTEXTO;
  return Math.min(CONTEXTO_MAXIMO, Math.max(CONTEXTO_MINIMO, Math.ceil(total / 512) * 512));
}

function armarMensajes({ foto, descripcion, anterior, cambio, compacto = true }, nota) {
  let texto;
  if (anterior && cambio) {
    const actual = JSON.stringify(anterior);
    const valores = { spec: actual, change: cambio.slice(0, CARACTERES_MAXIMOS_DE_CAMBIO) };
    texto = AJUSTE.replace(/\{(spec|change)\}/g, (_, clave) => valores[clave]) + (foto ? '' : SIN_FOTO);
  } else {
    const pedido = foto ? PEDIDO_CON_FOTO : PEDIDO_SIN_FOTO + (descripcion ?? '').slice(0, CARACTERES_MAXIMOS_DE_DESCRIPCION);
    texto = `${pedido}\n${PARTES}`;
  }
  const usuario = { role: 'user', content: texto + (compacto ? `\n${COMPACTO}` : '') + nota };
  if (foto) usuario.images = [foto];
  return [{ role: 'system', content: INSTRUCCIONES }, usuario];
}

function leerJson(texto) {
  try {
    return JSON.parse(texto);
  } catch {
    throw maquetaInvalida('La respuesta no es un JSON válido.');
  }
}

// `pedir(mensajes, intento)` devuelve el texto que escribió el modelo; el
// primer intento es el 0. Si lo cortó por largo, lanza un error con code
// 'MAQUETA_TRUNCADA' (y `salida` con lo escrito), que cuenta como rechazo.
// `foto` va en base64. Con `anterior` y `cambio` ajusta una maqueta ya hecha.
async function generarMaqueta({ pedir, foto, descripcion = '', anterior, cambio, reintentar = true, compacto = true }) {
  const intentos = [];
  let motivo = '';
  let previo = '';
  for (let i = 0; i < (reintentar ? 2 : 1); i++) {
    const nota = i ? notaDeReintento(motivo, previo) : '';
    try {
      previo = await pedir(armarMensajes({ foto, descripcion, anterior, cambio, compacto }, nota), i);
      const maqueta = validarMaqueta(leerJson(previo));
      intentos.push({ intento: i + 1, estado: 'válido' });
      return { maqueta, intentos };
    } catch (error) {
      if (error.code !== 'MAQUETA_INVALIDA' && error.code !== 'MAQUETA_TRUNCADA') throw error;
      if (error.code === 'MAQUETA_TRUNCADA') previo = error.salida ?? '';
      motivo = error.message;
      intentos.push({ intento: i + 1, estado: 'rechazado', motivo });
    }
  }
  throw Object.assign(maquetaInvalida(motivo), { intentos });
}

module.exports = {
  ESQUEMA,
  INSTRUCCIONES,
  AJUSTE,
  SIN_FOTO,
  PARTES,
  BYTES_MAXIMOS_DE_FOTO,
  notaDeReintento,
  validarMaqueta,
  mallaDe,
  glbDe,
  generarMaqueta,
  fotoValida,
  redondearAlPar,
  COMPACTO,
  TOKENS_DE_FOTO_DESCONOCIDA,
  armarMensajes,
  medidasReducidas,
  tokensDeImagen,
  contextoNecesario,
};
