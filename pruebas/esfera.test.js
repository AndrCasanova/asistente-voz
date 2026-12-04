const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '..', 'src', 'renderer');
const cargar = () => import(path.join(RENDERER, 'esfera.js'));

test('mezclarColor interpola y respeta los extremos', async () => {
  const { mezclarColor } = await cargar();
  const a = [0, 100, 255];
  const b = [100, 200, 55];
  assert.deepEqual(mezclarColor(a, b, 0), a);
  assert.deepEqual(mezclarColor(a, b, 1), b);
  assert.deepEqual(mezclarColor(a, b, 0.5), [50, 150, 155]);
  assert.deepEqual(mezclarColor(a, b, 2), b);
  assert.deepEqual(mezclarColor(a, b, -1), a);
});

test('paletaDe devuelve la neutral para emociones desconocidas', async () => {
  const { paletaDe } = await cargar();
  assert.equal(paletaDe('inventada'), paletaDe('neutral'));
  assert.equal(paletaDe(undefined), paletaDe('neutral'));
  assert.notEqual(paletaDe('enojada'), paletaDe('neutral'));
  for (const emocion of ['neutral', 'alegre', 'triste', 'sorprendida', 'enojada']) {
    assert.ok(paletaDe(emocion).length >= 4, emocion);
  }
});

test('objetivoDe distingue los estados', async () => {
  const { objetivoDe } = await cargar();
  assert.ok(objetivoDe('hablando').velocidad > objetivoDe('reposo').velocidad);
  assert.ok(objetivoDe('silenciado').brillo < objetivoDe('reposo').brillo);
  assert.deepEqual(objetivoDe('no existe'), objetivoDe('reposo'));
  assert.ok(objetivoDe('pensando').giro > objetivoDe('reposo').giro);
});

test('escuchando se ve más activa que atenta y que en reposo', async () => {
  const { objetivoDe } = await cargar();
  assert.ok(objetivoDe('escuchando').brillo >= 1.05);
  assert.ok(objetivoDe('atenta').brillo > objetivoDe('reposo').brillo);
  assert.ok(objetivoDe('atenta').brillo < objetivoDe('escuchando').brillo);
});

test('la esfera ofrece la API del personaje y reemplaza al dibujo 2D', () => {
  const codigo = fs.readFileSync(path.join(RENDERER, 'esfera.js'), 'utf8');
  for (const metodo of ['ponerEstado', 'ponerEmocion', 'mirarHacia', 'acariciar', 'pausar', 'reanudar']) {
    assert.match(codigo, new RegExp(`\\n  ${metodo}\\(`), metodo);
  }
  assert.match(codigo, /nivelDeVoz = \(\) => 0/);
  const pagina = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  assert.doesNotMatch(pagina, /<svg id="personaje"/);
  assert.match(pagina, /<canvas id="personaje"/);
  assert.doesNotMatch(pagina, /personaje2d/);
  const app = fs.readFileSync(path.join(RENDERER, 'app.js'), 'utf8');
  assert.doesNotMatch(app, /personaje2d|Personaje2D/);
});

test('la esfera reacciona como el modelo 3D: despertar, ladear, saludar, saltar y entrar', () => {
  const codigo = fs.readFileSync(path.join(RENDERER, 'esfera.js'), 'utf8');
  for (const metodo of ['despertar', 'ladear', 'saludar', 'saltar', 'entrar', 'fallar']) {
    assert.match(codigo, new RegExp(`\\n  ${metodo}\\(`), metodo);
  }
  assert.match(codigo, /nivelDeEscucha = \(\) => 0/);
  assert.match(codigo, /PAUSA_ENTRE_SALTOS = 20000/);
  assert.doesNotMatch(codigo, /const (acercar|suave) =/);
});

test('el modelo 3D no guarda copias del suavizado', () => {
  const codigo = fs.readFileSync(path.join(RENDERER, 'personaje3d.js'), 'utf8');
  assert.doesNotMatch(codigo, /\nfunction (acercar|suave)\(/);
  assert.match(codigo, /from '\.\/suavizado\.js'/);
  for (const metodo of ['despertar', 'fallar', 'ladear']) {
    assert.match(codigo, new RegExp(`\\n  ${metodo}\\(`), metodo);
  }
});

test('app.js llama a los personajes solo si tienen el método', () => {
  const app = fs.readFileSync(path.join(RENDERER, 'app.js'), 'utf8');
  assert.match(app, /typeof uno\[metodo\] === 'function'/);
  assert.doesNotMatch(app, /modelo3d/);
  assert.match(app, /esfera\.nivelDeEscucha = /);
  assert.match(app, /modelo\.nivelDeEscucha = /);
});

test('mezclarColor con destino escribe ahí sin crear otro arreglo', async () => {
  const { mezclarColor } = await cargar();
  const destino = [0, 0, 0];
  assert.equal(mezclarColor([0, 100, 200], [100, 100, 0], 0.5, destino), destino);
  assert.deepEqual(destino, [50, 100, 100]);
});
