const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  FRASES_DE_REGISTRO,
  CONSISTENCIA_MINIMA,
  crearRegistro,
  compararVoz,
  leerHuella,
  estaCifrada,
  guardarHuella,
  similitud,
  promedio,
} = require('../src/main/voz');

// Audio de mentira: cada "voz" es un tono; el extractor simulado devuelve un
// vector distinto por tono, con un poco de variación entre frases.
function audio(segundos, tono) {
  const pcm = Buffer.alloc(Math.round(segundos * 16000) * 2);
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(tono, i * 2);
  return pcm;
}
const extractor = {
  calcular(pcm) {
    const tono = pcm.readInt16LE(0);
    const variacion = (pcm.length % 7) / 100;
    return tono === 3000 ? [1, 0.2 + variacion, 0] : [0, 0.3, 1 + variacion];
  },
};

test('similitud y promedio de huellas', () => {
  assert.equal(similitud([1, 0], [1, 0]), 1);
  assert.equal(similitud([1, 0], [0, 1]), 0);
  assert.ok(Math.abs(similitud([1, 1], [2, 2]) - 1) < 1e-9);
  assert.throws(() => similitud([1], [1, 2]), /mismo tamaño/);
  const media = promedio([[2, 0], [0, 2]]);
  assert.ok(Math.abs(Math.hypot(...media) - 1) < 1e-9);
});

// Cada frase i del registro suena como vectores[i]: el tono dice cuál.
function extractorDe(vectores) {
  return { calcular: (pcm) => vectores[pcm.readInt16LE(0) - 1000] };
}
const frase = (i) => audio(2, 1000 + i);
function registrar(extractorDeFrases, vectores = null) {
  const registro = crearRegistro(extractorDeFrases, 'm');
  for (let i = 0; i < registro.total; i++) registro.agregar(frase(vectores ? i : 0));
  return registro;
}
const A = [1, 0, 0];

test('el registro pide las cinco frases y rechaza las demasiado cortas', () => {
  const registro = crearRegistro(extractor, 'modelo.onnx');
  assert.equal(registro.total, FRASES_DE_REGISTRO.length);
  assert.equal(registro.fraseActual(), FRASES_DE_REGISTRO[0]);
  assert.deepEqual(registro.agregar(audio(0.5, 3000)), { aceptada: false, motivo: 'corta' });
  assert.equal(registro.paso, 0);
  for (let i = 0; i < registro.total; i++) {
    assert.equal(registro.completo(), false);
    assert.deepEqual(registro.agregar(audio(2 + i * 0.1, 3000)), { aceptada: true });
  }
  assert.equal(registro.completo(), true);
  const { huella, peor } = registro.terminar();
  assert.equal(huella.modelo, 'modelo.onnx');
  assert.equal(huella.version, 2);
  assert.equal(huella.muestras.length, 5);
  assert.equal(huella.vector.length, 3);
  assert.ok(peor > 0.99, `las frases de la misma voz se parecen (${peor})`);
});

test('cada frase del registro se revisa: corta, baja o saturada', () => {
  const registro = crearRegistro(extractor, 'm');
  assert.deepEqual(registro.agregar(audio(1.4, 3000)), { aceptada: false, motivo: 'corta' });
  assert.deepEqual(registro.agregar(audio(1.5, 3000)), { aceptada: true }, '1,5 s alcanza');
  assert.deepEqual(registro.agregar(audio(2, 100)), { aceptada: false, motivo: 'baja' });
  assert.deepEqual(registro.agregar(audio(2, 32500)), { aceptada: false, motivo: 'saturada' });

  const casi = audio(2, 3000);
  const saturadas = (fraccion) => {
    const pcm = Buffer.from(casi);
    for (let i = 0; i < Math.round((pcm.length / 2) * fraccion); i++) pcm.writeInt16LE(32100, i * 2);
    return pcm;
  };
  assert.deepEqual(registro.agregar(saturadas(0.005)), { aceptada: true });
  assert.deepEqual(registro.agregar(saturadas(0.02)), { aceptada: false, motivo: 'saturada' });
  assert.equal(registro.paso, 2, 'las rechazadas no cuentan');
});

test('el umbral se calibra con la frase más distinta y tiene límites', () => {
  const con = (parecido) => {
    const raro = [parecido, Math.sqrt(1 - parecido ** 2), 0];
    return registrar(extractorDe([A, A, A, A, raro]), true).terminar();
  };
  const medio = con(0.6);
  assert.equal(medio.indicePeor, 4);
  assert.ok(Math.abs(medio.peor - 0.6) < 1e-9);
  assert.equal(medio.huella.umbral, 0.52);
  assert.equal(con(0).huella.umbral, 0.45, 'nunca baja de 0,45');
  assert.equal(registrar(extractor).terminar().huella.umbral, 0.7, 'nunca pasa de 0,70');
  assert.equal(con(0.9).huella.umbral, 0.7);
});

test('una frase distinta se repite sin empezar de cero', () => {
  const registro = registrar(extractorDe([A, A, A, A, [0, 1, 0]]), true);
  const { peor, indicePeor } = registro.terminar();
  assert.ok(peor < CONSISTENCIA_MINIMA);
  assert.equal(indicePeor, 4);

  registro.repetir(indicePeor);
  assert.equal(registro.fraseActual(), FRASES_DE_REGISTRO[4]);
  assert.equal(registro.paso, 4);
  assert.deepEqual(registro.agregar(audio(2, 100)), { aceptada: false, motivo: 'baja' });
  assert.equal(registro.fraseActual(), FRASES_DE_REGISTRO[4], 'sigue esperando esa frase');
  assert.deepEqual(registro.agregar(frase(0)), { aceptada: true });
  assert.equal(registro.completo(), true);
  assert.equal(registro.terminar().huella.muestras.length, 5);
  assert.ok(registro.terminar().peor > 0.99);
  assert.throws(() => registro.repetir(9), /no se ha registrado/);
});

test('reconoce la voz registrada y rechaza otra', () => {
  const registro = crearRegistro(extractor, 'm');
  for (let i = 0; i < registro.total; i++) registro.agregar(audio(2, 3000));
  const { huella } = registro.terminar();

  const propia = compararVoz(extractor, huella, audio(3, 3000), 0.55);
  assert.equal(propia.coincide, true);
  const ajena = compararVoz(extractor, huella, audio(3, 9000), 0.55);
  assert.equal(ajena.coincide, false);
  assert.ok(ajena.puntaje < 0.55);
  assert.deepEqual(compararVoz(extractor, huella, audio(0.4, 3000), 0.55), { coincide: false, puntaje: null, motivo: 'corta' });
});

test('el puntaje es el promedio de las tres muestras más parecidas', () => {
  const igual = { calcular: () => A };
  const huella = { vector: A, muestras: [A, [0, 1, 0], [0, 0, 1], [1, 0.1, 0]] };
  const esperado = (1 + similitud(A, [1, 0.1, 0]) + 0) / 3;
  assert.ok(Math.abs(compararVoz(igual, huella, audio(2, 3000), 0.5).puntaje - esperado) < 1e-9);

  const sola = compararVoz(igual, { vector: [1, 1, 0] }, audio(2, 3000), 0.5);
  assert.ok(Math.abs(sola.puntaje - similitud(A, [1, 1, 0])) < 1e-9, 'con una muestra, la similitud con ella');
  const dos = compararVoz(igual, { vector: A, muestras: [A, [0, 1, 0]] }, audio(2, 3000), 0.5);
  assert.ok(Math.abs(dos.puntaje - 0.5) < 1e-9, 'con menos de tres, todas');
});

function cifradorFalso(disponible = true) {
  const mezclar = (datos) => Buffer.from(datos).map((byte) => byte ^ 0x5a);
  return {
    disponible: () => disponible,
    cifrar: (texto) => mezclar(Buffer.from(texto, 'utf8')),
    descifrar: (datos) => mezclar(datos).toString('utf8'),
  };
}

test('la huella se guarda cifrada, solo legible por el usuario, y se valida al leerla', () => {
  const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'voz-'));
  const archivo = path.join(carpeta, 'voz.json');
  assert.equal(leerHuella(archivo), null, 'sin archivo no hay huella');

  guardarHuella({ version: 2, vector: [0.6, 0.8], muestras: [[0.6, 0.8], [0.8, 0.6]], umbral: 0.5 }, archivo, cifradorFalso());
  assert.equal(fs.statSync(archivo).mode & 0o777, 0o600);
  const leida = leerHuella(archivo, cifradorFalso());
  assert.deepEqual(leida.vector, [0.6, 0.8]);
  assert.equal(leida.muestras.length, 2);
  assert.equal(leida.umbral, 0.5);
  assert.equal(estaCifrada(archivo), true);
});

test('lee la huella de la versión 1 como una sola muestra, sin umbral', () => {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voz-')), 'voz.json');
  fs.writeFileSync(archivo, JSON.stringify({ version: 1, modelo: 'm', vector: [0.6, 0.8] }), { mode: 0o644 });
  const huella = leerHuella(archivo);
  assert.deepEqual(huella.muestras, [[0.6, 0.8]]);
  assert.equal(huella.umbral, undefined);
  guardarHuella(huella, archivo, cifradorFalso());
  assert.equal(fs.statSync(archivo).mode & 0o777, 0o600, 'al guardar de nuevo corrige los permisos');
});

test('con cifrador, el vector no queda en claro y se lee de vuelta', () => {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voz-')), 'voz.json');
  const huella = { version: 2, modelo: 'm', vector: [0.123456, 0.8], muestras: [[0.123456, 0.8]], umbral: 0.55 };
  guardarHuella(huella, archivo, cifradorFalso());
  const crudo = fs.readFileSync(archivo, 'utf8');
  assert.doesNotMatch(crudo, /0\.123456/);
  const { version, cifrado, datos } = JSON.parse(crudo);
  assert.deepEqual({ version, cifrado, tipo: typeof datos }, { version: 2, cifrado: true, tipo: 'string' });
  assert.equal(fs.statSync(archivo).mode & 0o777, 0o600);
  assert.equal(estaCifrada(archivo), true);
  assert.deepEqual(leerHuella(archivo, cifradorFalso()), huella);

});

test('sin llavero la huella no se guarda en claro y el archivo anterior no se toca', () => {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voz-')), 'voz.json');
  const huella = { version: 2, modelo: 'm', vector: [0.123456, 0.8], muestras: [[0.123456, 0.8]], umbral: 0.55 };
  const mensaje = /No puedo cifrar tu huella de voz en este equipo; no la guardé\./;
  assert.throws(() => guardarHuella(huella, archivo, cifradorFalso(false)), mensaje);
  assert.throws(() => guardarHuella(huella, archivo), mensaje);
  assert.equal(fs.existsSync(archivo), false);

  guardarHuella(huella, archivo, cifradorFalso());
  const antes = fs.readFileSync(archivo, 'utf8');
  assert.throws(() => guardarHuella({ ...huella, vector: [1, 0] }, archivo, cifradorFalso(false)), mensaje);
  assert.equal(fs.readFileSync(archivo, 'utf8'), antes);
});

test('una huella vieja en claro se sigue leyendo (la migración la cifra)', () => {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voz-')), 'voz.json');
  fs.writeFileSync(archivo, JSON.stringify({ version: 2, vector: [0.6, 0.8], muestras: [[0.6, 0.8]] }));
  assert.deepEqual(leerHuella(archivo).vector, [0.6, 0.8]);
  assert.equal(estaCifrada(archivo), false);
});

test('una huella que existe pero no sirve lanza un error en vez de ignorarse', () => {
  const archivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voz-')), 'voz.json');
  const escribir = (contenido) => fs.writeFileSync(archivo, typeof contenido === 'string' ? contenido : JSON.stringify(contenido));

  escribir('{no es json');
  assert.throws(() => leerHuella(archivo), /dañado/);
  for (const invalido of [{}, { vector: [1, 'x'] }, { vector: [] }, { vector: [1, 0], muestras: [[1]] }, { vector: [1, 0], umbral: 'x' }]) {
    escribir(invalido);
    assert.throws(() => leerHuella(archivo), /huella/, JSON.stringify(invalido));
  }

  guardarHuella({ version: 2, vector: [1, 0] }, archivo, cifradorFalso());
  assert.throws(() => leerHuella(archivo), /cifrado/, 'cifrada y sin cifrador');
  assert.throws(() => leerHuella(archivo, cifradorFalso(false)), /cifrado/, 'cifrador no disponible');
  escribir({ version: 2, cifrado: true, datos: Buffer.from('basura').toString('base64') });
  assert.throws(() => leerHuella(archivo, cifradorFalso()), /descifrar/);
});

test('el vector de voz no usa memoria externa, que Electron rechaza', () => {
  const fuente = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'voz.js'), 'utf8');
  assert.match(fuente, /extractor\.compute\(flujo, false\)/);
});
