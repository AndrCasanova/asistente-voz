const test = require('node:test');
const assert = require('node:assert/strict');

const {
  AJUSTE,
  COMPACTO,
  INSTRUCCIONES,
  medidasReducidas,
  tokensDeImagen,
  contextoNecesario,
  armarMensajes,
  SIN_FOTO,
  ESQUEMA,
  BYTES_MAXIMOS_DE_FOTO,
  validarMaqueta,
  mallaDe,
  glbDe,
  generarMaqueta,
  fotoValida,
  redondearAlPar,
} = require('../src/main/maqueta');
const { maquetaDePrueba } = require('./apoyo');

const base = { name: 'p', color: '#ffffff', x: 0, y: 0, z: 0, w: 100, h: 100, d: 100, rx: 0, ry: 0, rz: 0 };
const SECCIONES = [[-50, 50, 50], [50, 100, 100]];

function conPieza(cambios, indice = 0) {
  const maqueta = maquetaDePrueba();
  Object.assign(maqueta.parts[indice], cambios);
  return maqueta;
}

test('el esquema y las instrucciones son los del laboratorio', () => {
  assert.deepEqual(ESQUEMA.properties.parts.items.properties.shape.enum, ['box', 'rounded_box', 'sphere', 'cylinder', 'cone', 'loft', 'torus']);
  assert.equal(ESQUEMA.properties.parts.maxItems, 36);
  assert.equal(ESQUEMA.additionalProperties, false);
  assert.match(INSTRUCCIONES, /^You are a skilled 3D asset designer\./);
  assert.match(INSTRUCCIONES, /Return complete JSON, no markdown\.$/);
});

test('validarMaqueta acepta una maqueta correcta y la normaliza', () => {
  const maqueta = validarMaqueta(maquetaDePrueba());
  assert.equal(maqueta.parts.length, 5);
  assert.deepEqual(maqueta.parts[2].sections, [[-50, 60, 60], [0, 80, 80], [50, 100, 100]]);
  assert.equal(maqueta.parts[0].rx, 0);

  const sinGiros = maquetaDePrueba();
  for (const pieza of sinGiros.parts) delete pieza.rx;
  assert.equal(validarMaqueta(sinGiros).parts[0].rx, 0);

  const largo = { ...maquetaDePrueba(), observed: 'a'.repeat(2000), name: `  ${'n'.repeat(10)}` };
  assert.equal(validarMaqueta(largo).observed.length, 1500);
});

test('validarMaqueta rechaza lo que el laboratorio rechaza', () => {
  const rechaza = (datos, patron) =>
    assert.throws(() => validarMaqueta(datos), (error) => error.code === 'MAQUETA_INVALIDA' && patron.test(error.message), String(patron));

  rechaza(null, /objeto JSON/);
  rechaza({ ...maquetaDePrueba(), parts: [] }, /1 a 36 piezas/);
  const muchas = Array.from({ length: 37 }, (_, i) => ({ ...base, shape: 'sphere', x: i * 10, w: 5, h: 5, d: 5 }));
  rechaza({ ...maquetaDePrueba(), parts: muchas }, /1 a 36 piezas/);
  assert.equal(validarMaqueta({ ...maquetaDePrueba(), parts: muchas.slice(0, 36) }).parts.length, 36);
  rechaza({ ...maquetaDePrueba(), name: '  ' }, /nombre del objeto/);
  rechaza(conPieza({ color: '#12' }), /color inválido/);
  rechaza(conPieza({ color: 'rojo' }), /color inválido/);
  rechaza(conPieza({ shape: 'pyramid' }), /forma/);
  rechaza(conPieza({ name: ' ' }), /nombre/);
  rechaza(conPieza({ w: 900 }), /w fuera de rango \(1 a 800\)/);
  rechaza(conPieza({ w: 0 }), /w fuera de rango/);
  rechaza(conPieza({ x: 1001 }), /x fuera de rango \(-1000 a 1000\)/);
  rechaza(conPieza({ rx: 361 }), /rx fuera de rango/);
  rechaza(conPieza({ h: NaN }), /h fuera de rango/);
  rechaza(conPieza({ h: Infinity }), /h fuera de rango/);
  rechaza(conPieza({ h: true }), /h fuera de rango/);
  rechaza(conPieza({ h: '10' }), /h fuera de rango/);
  rechaza(conPieza({ rz: null }), /rz fuera de rango/);
  const sinX = maquetaDePrueba();
  delete sinX.parts[0].x;
  rechaza(sinX, /x fuera de rango/);

  rechaza(conPieza({ sections: [[-50, 60, 60], [20, 80, 80], [10, 90, 90], [50, 100, 100]] }, 2), /deben crecer de -50 a 50/);
  rechaza(conPieza({ sections: [[-50, 60, 60], [40, 100, 100]] }, 2), /deben crecer de -50 a 50/);
  rechaza(conPieza({ sections: [[-40, 60, 60], [50, 100, 100]] }, 2), /deben crecer de -50 a 50/);
  rechaza(conPieza({ sections: [[-50, 60, 60]] }, 2), /2 a 8 secciones/);
  rechaza(conPieza({ sections: undefined }, 2), /2 a 8 secciones/);
  rechaza(conPieza({ sections: [[-50, 0, 60], [50, 100, 100]] }, 2), /sección inválida/);
  rechaza(conPieza({ sections: [[-50, 60], [50, 100, 100]] }, 2), /sección inválida/);

  const amontonadas = { ...maquetaDePrueba(), parts: Array.from({ length: 4 }, (_, i) => ({ ...base, shape: 'sphere', x: i * 0.01, w: 20, h: 20, d: 20 })) };
  rechaza(amontonadas, /apiladas o concentradas/);

  const esfera = (x, y, z) => ({ ...base, shape: 'sphere', x, y, z, w: 20, h: 20, d: 20 });
  const envolvente = {
    ...maquetaDePrueba(),
    parts: [{ ...base, shape: 'box', w: 400, h: 400, d: 400 }, esfera(60, 0, 0), esfera(-60, 0, 0), esfera(0, 60, 0), esfera(0, 0, 60)],
  };
  rechaza(envolvente, /caja oculta/);
  const redondeada = { ...envolvente, parts: [{ ...envolvente.parts[0], shape: 'rounded_box' }, ...envolvente.parts.slice(1)] };
  rechaza(redondeada, /caja oculta/);
});

test('los centros se redondean al par, como round de Python', () => {
  assert.deepEqual([0.25, 0.75, 1.25, -0.25, 0.35, 0.15, 3, 12.34].map(redondearAlPar), [0.2, 0.8, 1.2, -0.2, 0.3, 0.1, 3, 12.3]);
});

function volumenFirmado({ posiciones: p, indices: ind }) {
  let volumen = 0;
  for (let t = 0; t < ind.length; t += 3) {
    const [a, b, c] = [ind[t] * 3, ind[t + 1] * 3, ind[t + 2] * 3];
    volumen += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
  }
  return volumen;
}

test('mallaDe da los conteos de cada forma, sin NaN', () => {
  const esperado = {
    box: [24, 12],
    sphere: [482, 960],
    cylinder: [64, 124],
    cone: [64, 124],
    rounded_box: [192, 380],
    torus: [384, 768],
    loft: [96, 188],
  };
  for (const [shape, [vertices, triangulos]] of Object.entries(esperado)) {
    const malla = mallaDe({ ...base, shape, sections: [[-50, 50, 50], [0, 80, 80], [50, 100, 100]] });
    assert.equal(malla.posiciones.length, vertices * 3, shape);
    assert.equal(malla.normales.length, vertices * 3, shape);
    assert.equal(malla.indices.length, triangulos * 3, shape);
    assert.ok(malla.posiciones instanceof Float32Array && malla.indices instanceof Uint32Array);
    for (const lista of [malla.posiciones, malla.normales]) assert.ok([...lista].every(Number.isFinite), shape);
    assert.ok(Math.max(...malla.indices) < vertices, shape);
    for (let i = 0; i < vertices; i++) {
      const largo = Math.hypot(malla.normales[i * 3], malla.normales[i * 3 + 1], malla.normales[i * 3 + 2]);
      assert.ok(Math.abs(largo - 1) < 1e-5, `${shape}: normal sin normalizar`);
    }
  }
});

test('las caras miran hacia fuera: el volumen firmado de cada forma es positivo', () => {
  for (const shape of ['box', 'rounded_box', 'sphere', 'cylinder', 'cone', 'loft', 'torus']) {
    assert.ok(volumenFirmado(mallaDe({ ...base, shape, sections: SECCIONES })) > 0.05, shape);
  }
});

test('la normal de un triángulo del lado +X de una caja apunta a +X', () => {
  const { posiciones: p, normales: n, indices } = mallaDe({ ...base, shape: 'box', w: 200, h: 100, d: 100 });
  let revisados = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    if (![a, b, c].every((i) => p[i] === 1)) continue;
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const w = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const geometrica = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    assert.ok(geometrica[0] > 0 && geometrica[1] === 0 && geometrica[2] === 0);
    for (const i of [a, b, c]) assert.deepEqual([n[i], n[i + 1], n[i + 2]], [1, 0, 0]);
    revisados++;
  }
  assert.equal(revisados, 2);
});

test('mallaDe escala en centímetros, gira X, Y y Z en ese orden y coloca en metros', () => {
  const { posiciones } = mallaDe({ ...base, shape: 'box', x: 100, y: 50, z: 0, w: 100, h: 200, d: 100, rx: 90 });
  const xs = [], ys = [], zs = [];
  for (let i = 0; i < posiciones.length; i += 3) {
    xs.push(posiciones[i]);
    ys.push(posiciones[i + 1]);
    zs.push(posiciones[i + 2]);
  }
  const redondeado = (lista) => [Math.min(...lista), Math.max(...lista)].map((v) => Math.round(v * 1000) / 1000 + 0);
  assert.deepEqual(redondeado(xs), [0.5, 1.5]);
  assert.deepEqual(redondeado(ys), [0, 1]);
  assert.deepEqual(redondeado(zs), [-1, 1]);
});

test('glbDe escribe un glTF binario válido, una malla por pieza', () => {
  const maqueta = validarMaqueta(maquetaDePrueba());
  const glb = glbDe(maqueta);
  assert.equal(glb.toString('latin1', 0, 4), 'glTF');
  assert.equal(glb.readUInt32LE(4), 2);
  assert.equal(glb.readUInt32LE(8), glb.length);
  assert.equal(glb.length % 4, 0);

  const largoJson = glb.readUInt32LE(12);
  assert.equal(glb.toString('latin1', 16, 20), 'JSON');
  assert.equal(largoJson % 4, 0);
  const documento = JSON.parse(glb.toString('utf8', 20, 20 + largoJson));
  const inicioBin = 20 + largoJson;
  const largoBin = glb.readUInt32LE(inicioBin);
  assert.equal(glb.toString('latin1', inicioBin + 4, inicioBin + 8), 'BIN\0');
  assert.equal(largoBin % 4, 0);
  assert.equal(inicioBin + 8 + largoBin, glb.length);

  assert.equal(documento.asset.version, '2.0');
  assert.equal(documento.asset.generator, 'Nube');
  assert.equal(documento.meshes.length, 5);
  assert.deepEqual(documento.nodes.map((nodo) => nodo.name), maqueta.parts.map((pieza) => pieza.name));
  assert.deepEqual(documento.scenes[0].nodes, [0, 1, 2, 3, 4]);
  assert.ok(documento.buffers[0].byteLength <= largoBin && largoBin - documento.buffers[0].byteLength < 4);
  for (const vista of documento.bufferViews) {
    assert.equal(vista.byteOffset % 4, 0);
    assert.ok(vista.byteOffset + vista.byteLength <= documento.buffers[0].byteLength);
  }
  for (const malla of documento.meshes) {
    const { POSITION } = malla.primitives[0].attributes;
    const { min, max, count } = documento.accessors[POSITION];
    assert.ok(count > 0 && min.length === 3 && max.length === 3 && min.every((v, k) => v <= max[k]));
  }
  const material = documento.materials[0].pbrMetallicRoughness;
  assert.equal(material.metallicFactor, 0);
  assert.equal(material.roughnessFactor, 0.8);
  // #444444 en sRGB es 0.0578 en lineal.
  assert.ok(Math.abs(material.baseColorFactor[0] - 0.0578) < 0.001);
  assert.equal(material.baseColorFactor[3], 1);
});

test('glbDe convierte blanco a 1 y respeta los nombres con símbolos', () => {
  const maqueta = validarMaqueta({ ...maquetaDePrueba(), parts: maquetaDePrueba().parts.map((p, i) => (i ? p : { ...p, name: 'base "A"\n', color: '#ffffff' })) });
  const glb = glbDe(maqueta);
  const documento = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  assert.deepEqual(documento.materials[0].pbrMetallicRoughness.baseColorFactor, [1, 1, 1, 1]);
  assert.equal(documento.nodes[0].name, 'base "A"');
});

test('generarMaqueta devuelve la maqueta al primer intento y arma los mensajes como el laboratorio', async () => {
  const llamadas = [];
  const pedir = async (mensajes, intento) => {
    llamadas.push({ mensajes, intento });
    return JSON.stringify(maquetaDePrueba());
  };
  const { maqueta, intentos } = await generarMaqueta({ pedir, foto: 'AAAA' });
  assert.equal(maqueta.name, 'Lámpara');
  assert.deepEqual(intentos, [{ intento: 1, estado: 'válido' }]);
  assert.equal(llamadas.length, 1);
  const [sistema, usuario] = llamadas[0].mensajes;
  assert.deepEqual(sistema, { role: 'system', content: INSTRUCCIONES });
  assert.deepEqual(usuario.images, ['AAAA']);
  assert.match(usuario.content, /^Reconstruye el objeto principal de la foto/);
  assert.ok(usuario.content.endsWith(`\nPrefer 8–20 meaningful parts, fewer for simple objects.\n${COMPACTO}`));
  assert.equal(llamadas[0].intento, 0);
});

test('sin foto, diseña con la descripción', async () => {
  let usuario;
  await generarMaqueta({
    pedir: async (mensajes) => {
      usuario = mensajes[1];
      return JSON.stringify(maquetaDePrueba());
    },
    descripcion: 'una jirafa',
  });
  assert.equal(usuario.images, undefined);
  assert.match(usuario.content, /There is no photo/);
  assert.match(usuario.content, /Description: una jirafa/);
});

test('un intento inválido se reintenta con la nota del rechazo', async () => {
  const respuestas = ['{"name":"x","observed":"","inferred":"","parts":[]}', JSON.stringify(maquetaDePrueba())];
  const mensajes = [];
  const intentosPedidos = [];
  const pedir = async (m, intento) => {
    mensajes.push(m);
    intentosPedidos.push(intento);
    return respuestas.shift();
  };
  const { intentos } = await generarMaqueta({ pedir, foto: 'AAAA' });
  assert.deepEqual(intentosPedidos, [0, 1]);
  assert.equal(intentos.length, 2);
  assert.equal(intentos[0].estado, 'rechazado');
  const segundo = mensajes[1][1].content;
  assert.match(segundo, /\nYour previous output was rejected: Se requieren de 1 a 36 piezas\.\. Generate an entirely corrected complete layout\. Previous output \(diagnostic only\): \{"name":"x"/);
  assert.equal(mensajes[0][1].content.includes('rejected'), false);
});

test('una respuesta truncada o que no es JSON cuenta como rechazo', async () => {
  let n = 0;
  const pedir = async (m) => {
    n++;
    if (n === 1) throw Object.assign(new Error('La respuesta se cortó.'), { code: 'MAQUETA_TRUNCADA', salida: '{"parts":[' });
    assert.match(m[1].content, /rejected: La respuesta se cortó\..*\{"parts":\[/s);
    return 'esto no es json';
  };
  await assert.rejects(generarMaqueta({ pedir }), (error) => error.code === 'MAQUETA_INVALIDA' && /JSON válido/.test(error.message) && error.intentos.length === 2);
});

test('sin reintento, un intento inválido lanza', async () => {
  let llamadas = 0;
  const pedir = async () => {
    llamadas++;
    return '{"name":"x","observed":"","inferred":"","parts":[]}';
  };
  await assert.rejects(generarMaqueta({ pedir, reintentar: false }), (error) => error.code === 'MAQUETA_INVALIDA' && /1 a 36 piezas/.test(error.message));
  assert.equal(llamadas, 1);
  llamadas = 0;
  await assert.rejects(generarMaqueta({ pedir }), { code: 'MAQUETA_INVALIDA' });
  assert.equal(llamadas, 2);
});

test('los demás errores no se reintentan', async () => {
  let llamadas = 0;
  const pedir = async () => {
    llamadas++;
    throw Object.assign(new Error('sin modelo'), { code: 'SIN_MODELO' });
  };
  await assert.rejects(generarMaqueta({ pedir }), { code: 'SIN_MODELO' });
  assert.equal(llamadas, 1);
});

test('el modo ajuste usa AJUSTE, no adjunta la foto y avisa que no va', async () => {
  const anterior = validarMaqueta(maquetaDePrueba());
  let usuario;
  await generarMaqueta({
    pedir: async (mensajes) => {
      usuario = mensajes[1];
      return JSON.stringify(maquetaDePrueba());
    },
    anterior,
    cambio: 'la pantalla más grande $& {change}',
  });
  assert.equal(usuario.images, undefined);
  const esperado = AJUSTE.replace('{spec}', () => JSON.stringify(anterior)).replace('{change}', () => 'la pantalla más grande $& {change}') + SIN_FOTO + `\n${COMPACTO}`;
  assert.equal(usuario.content, esperado);
  assert.match(usuario.content, /Apply this change requested by the user: la pantalla más grande/);
});

test('fotoValida reconoce PNG y JPG y respeta el tamaño máximo', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]);
  assert.equal(fotoValida(png), 'png');
  assert.equal(fotoValida(new Uint8Array(png)), 'png');
  assert.equal(fotoValida(jpg), 'jpg');
  assert.equal(fotoValida(Buffer.from('GIF89a....')), null);
  assert.equal(fotoValida(Buffer.alloc(0)), null);
  assert.equal(fotoValida('no son bytes'), null);
  assert.equal(fotoValida(Buffer.from([0x89, 0x50, 0x4e, 0x47])), null, 'firma de PNG incompleta');

  const justa = Buffer.alloc(BYTES_MAXIMOS_DE_FOTO);
  jpg.copy(justa);
  assert.equal(fotoValida(justa), 'jpg');
  const grande = Buffer.alloc(BYTES_MAXIMOS_DE_FOTO + 1);
  jpg.copy(grande);
  assert.equal(fotoValida(grande), null);
});

test('la foto se reduce al lado máximo sin deformarse y nunca se agranda', () => {
  assert.deepEqual(medidasReducidas(4032, 3024, 768), { ancho: 768, alto: 576 });
  assert.deepEqual(medidasReducidas(3024, 4032, 768), { ancho: 576, alto: 768 });
  assert.deepEqual(medidasReducidas(640, 480, 768), { ancho: 640, alto: 480 });
});

test('los tokens de imagen cuentan parches de 32 px', () => {
  assert.equal(tokensDeImagen(768, 576), 24 * 18);
  assert.equal(tokensDeImagen(100, 33), 4 * 2);
});

test('el contexto se ajusta al pedido y queda entre 2048 y 8192', () => {
  const corto = armarMensajes({ descripcion: 'una silla' }, '');
  const conFoto = contextoNecesario(armarMensajes({ foto: 'AAAA' }, ''), 432, 3000);
  assert.equal(contextoNecesario(corto, 0, 0), 2048);
  assert.equal(conFoto % 512, 0);
  assert.ok(conFoto < 8192, `con una foto de 768 px y 3000 de salida reserva ${conFoto}`);
  const caracteres = armarMensajes({ foto: 'AAAA' }, '').reduce((t, m) => t + m.content.length, 0);
  assert.ok(conFoto >= caracteres / 3 + 432 + 3000, 'reserva al menos lo estimado');
  assert.equal(contextoNecesario(corto, 0, 20000), 8192);
});

test('el JSON compacto se puede apagar para comparar', () => {
  const [, con] = armarMensajes({ descripcion: 'una silla' }, '');
  const [, sin] = armarMensajes({ descripcion: 'una silla', compacto: false }, '');
  assert.ok(con.content.includes(COMPACTO));
  assert.equal(sin.content.includes(COMPACTO), false);
});
