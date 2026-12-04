const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RENDERER = path.join(__dirname, '..', 'src', 'renderer');
const cargar = () => import(path.join(RENDERER, 'gestos.js'));

// Con una instancia nueva por prueba, sin historial de las anteriores. Se
// reposa medio segundo y luego se pasa al caso, para que el retraso de cada
// articulación (hasta 0,16 s) ya haya pasado cuando se mira la pose.
async function poseTras(caso, hasta) {
  const { crearBrazos } = await cargar();
  const brazos = crearBrazos();
  for (let t = 0; t < 0.5; t += 0.05) brazos({ estado: 'reposo', t });
  let pose;
  for (let t = 0.5; t <= hasta + 1e-9; t += 0.05) pose = brazos({ ...caso, t });
  return pose;
}

const CASOS = [
  { estado: 'reposo' },
  { estado: 'hablando', voz: 0.8 },
  { estado: 'pensando' },
  { estado: 'reposo', saludo: true },
  { estado: 'reposo', sorpresa: true },
  { estado: 'reposo', entrando: true },
  { estado: 'reposo', festejo: true },
  { estado: 'hablando', enojo: true },
];

test('cada pose trae todos los huesos de brazos y dedos con tres números', async () => {
  const { poseDeBrazos, HUESOS } = await cargar();
  for (const caso of CASOS) {
    for (const t of [0, 0.7, 3.1]) {
      const pose = poseDeBrazos({ ...caso, t });
      assert.deepEqual(Object.keys(pose).sort(), [...HUESOS].sort());
      for (const nombre of HUESOS) {
        assert.equal(pose[nombre].length, 3);
        assert.ok(pose[nombre].every(Number.isFinite), `${caso.estado} ${nombre}`);
      }
    }
  }
});

test('el brazo izquierdo es el espejo del derecho', async () => {
  const { poseDeBrazos } = await cargar();
  const pose = poseDeBrazos({ estado: 'reposo', t: 0, sorpresa: true });
  const [x, y, z] = pose.rightUpperArm;
  assert.deepEqual(pose.leftUpperArm, [x, -y, -z]);
});

test('al hablar las manos no se cruzan delante del cuerpo', async () => {
  const { poseDeBrazos } = await cargar();
  for (let t = 0; t < 10; t += 0.05) {
    const pose = poseDeBrazos({ estado: 'hablando', t, voz: 1 });
    assert.ok(pose.rightUpperArm[2] >= 0.8, `brazo derecho cerrado en t=${t.toFixed(2)}`);
    assert.ok(-pose.leftUpperArm[2] >= 0.8, `brazo izquierdo cerrado en t=${t.toFixed(2)}`);
  }
});

test('el saludo levanta el antebrazo y el resto no', async () => {
  const saludo = await poseTras({ estado: 'reposo', saludo: true }, 2);
  const quieta = await poseTras({ estado: 'reposo' }, 2);
  assert.ok(saludo.rightLowerArm[2] < -1.8);
  assert.ok(quieta.rightLowerArm[2] === 0);
});

test('al festejar sube las dos manos, aunque esté pensando', async () => {
  const pose = await poseTras({ estado: 'pensando', festejo: true }, 2);
  assert.ok(pose.rightLowerArm[2] < -1.8);
  assert.ok(pose.leftLowerArm[2] > 1.8);
});

test('enojada cruza los brazos también mientras habla', async () => {
  const pose = await poseTras({ estado: 'hablando', voz: 1, enojo: true }, 2);
  assert.ok(pose.rightUpperArm[1] > 1.2 && pose.rightLowerArm[1] >= 2);
  assert.ok(pose.leftUpperArm[1] < -1.1 && pose.leftLowerArm[1] <= -1.9);
});

test('al saludar, festejar y hablar la palma mira al frente', async () => {
  const { poseDeBrazos } = await cargar();
  for (const caso of [{ saludo: true }, { festejo: true }, { estado: 'hablando', voz: 0.6 }]) {
    for (const t of [0.3, 1.7, 4.2]) {
      const pose = poseDeBrazos({ estado: 'reposo', ...caso, t });
      assert.ok(pose.rightHand[0] <= -1.1, `${JSON.stringify(caso)} t=${t}`);
    }
  }
});

test('los dedos se doblan hacia la palma en las dos manos', async () => {
  const { poseDeBrazos } = await cargar();
  const pose = poseDeBrazos({ estado: 'reposo', t: 1 });
  assert.ok(pose.rightIndexIntermediate[2] > 0);
  assert.ok(pose.leftIndexIntermediate[2] < 0);
});

test('la boca se cierra fuera de hablar y las emociones no se suman a las sílabas', () => {
  const fuente = fs.readFileSync(path.join(RENDERER, 'personaje3d.js'), 'utf8');
  assert.match(fuente, /overrideMouth = 'blend'/);
  assert.match(fuente, /estado === 'hablando' \? Math\.min\(voz, 1\) \* APERTURA_MAXIMA : 0/);
});

async function dedosCruzados(hasta) {
  const { crearBrazos } = await cargar();
  const brazos = crearBrazos();
  const serie = [];
  for (let t = 0; t <= hasta + 1e-9; t += 0.05) {
    const pose = brazos({ estado: 'reposo', enojo: true, t });
    serie.push([pose.rightIndexIntermediate[2], pose.rightMiddleIntermediate[2], pose.rightRingIntermediate[2], pose.rightLittleIntermediate[2]]);
  }
  return serie;
}

test('con los brazos cruzados los dedos varían en el tiempo y de un dedo a otro', async () => {
  const serie = await dedosCruzados(10);
  const anular = serie.map((fila) => fila[2]);
  assert.ok(Math.max(...anular) - Math.min(...anular) > 0.01, 'el anular no se mueve');
  const quieto = serie.slice(60);
  const [indice, medio, anularQuieto, menique] = [0, 1, 2, 3].map((i) => quieto.reduce((suma, fila) => suma + fila[i], 0) / quieto.length);
  assert.ok(indice < medio && medio < anularQuieto && anularQuieto < menique, 'cada dedo con su curva');
});

test('con los brazos cruzados la mano de delante da golpecitos de impaciencia', async () => {
  const serie = await dedosCruzados(10);
  const indice = serie.map((fila) => fila[0]);
  // La curva base es 0,35 y el ruido no pasa de 0,04.
  assert.ok(Math.max(...indice) > 0.35 + 0.04 + 0.1, `máximo ${Math.max(...indice)}`);
});

test('los dedos cruzados son deterministas: mismas entradas, misma salida', async () => {
  const a = await dedosCruzados(8);
  const b = await dedosCruzados(8);
  assert.deepEqual(a, b);
});
