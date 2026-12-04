// Poses de los brazos en radianes, [x, y, z] por hueso normalizado, para un
// VRM 1.0 que mira a la cámara. Personaje3D invierte x y z en los VRM 0.x.
// Estas poses son el destino; Personaje3D llega a ellas con resortes, así que
// aquí puede haber saltos y allá se verán como movimientos.
//
// Con el brazo colgando, girar el antebrazo en y lo dobla hacia delante:
// positivo en el derecho, negativo en el izquierdo. Girar la mano -1,5 en x
// deja la palma mirando al frente, y los dedos se doblan hacia la palma con z
// positivo en la mano derecha. En el hombro derecho, z negativo lo sube.
//
// Para que el brazo no se mueva como una sola pieza, cada articulación copia la
// pose que tenía la anterior unos instantes antes: el antebrazo va detrás del
// brazo, la mano detrás del antebrazo y los dedos al final. Es el desfase que
// usan los animadores para que el movimiento se propague como un látigo, y
// sirve igual dentro de un gesto que al pasar de uno a otro.

import { pasoSuave } from './suavizado.js';

const BRAZO = ['UpperArm', 'LowerArm', 'Hand'];
const DEDOS = ['Index', 'Middle', 'Ring', 'Little'];
// Cuánto se dobla cada falange respecto a la curvatura del dedo.
const FALANGES = [['Proximal', 0.8], ['Intermediate', 1], ['Distal', 0.7]];
// Si una pose da una sola curvatura para toda la mano, el meñique se dobla más
// que el índice, como en una mano en reposo.
const CASCADA = [0.85, 1, 1.1, 1.2];
// Al separar los dedos, el índice se abre hacia el pulgar y el meñique hacia
// el otro lado.
const SEPARACION = [1, 0.3, -0.3, -1];
// Giro de cada hueso del pulgar con la mano cerrada (pulgar = 1). El pulgar
// apunta en diagonal hacia delante, así que se dobla girando en x y z a la vez,
// y con y negativo se arrima al índice.
const PULGAR = [['Metacarpal', [0.3, -0.4, 0.3]], ['Proximal', [0.35, 0, 0.35]], ['Distal', [0.4, 0, 0.4]]];
// Segundos de atraso del brazo, el antebrazo, la mano y los dedos.
const RETRASOS = [0, 0.05, 0.1, 0.16];
// Cada dedo, del índice al meñique, llega un poco después que el anterior: la
// mano se cierra como una ola y no como un bloque. El pulgar va con el índice.
const ESCALON_DE_DEDOS = 0.015;

export const HUESOS = ['right', 'left'].flatMap((lado) => [
  `${lado}Shoulder`,
  ...BRAZO.map((parte) => `${lado}${parte}`),
  ...DEDOS.flatMap((dedo) => FALANGES.map(([falange]) => `${lado}${dedo}${falange}`)),
  ...PULGAR.map(([falange]) => `${lado}Thumb${falange}`),
]);

export const DURACION_DEL_SALUDO = 2.4;
export const DURACION_DE_LA_SORPRESA = 1.2;
export const DURACION_DEL_FESTEJO = 1.4;

const PALMA_AL_FRENTE = -1.5;
// Al hablar, cada mano cambia de gesto en cada golpe, más o menos uno por
// segundo, como cuando alguien acentúa lo que dice.
const DURACION_DEL_GOLPE = 0.85;

// Formas de la mano al explicar: abierta, suelta, recogida y en pinza, con el
// índice buscando el pulgar.
const FORMAS = [
  { dedos: [0.1, 0.12, 0.15, 0.2], pulgar: 0.1, abiertos: 0.15 },
  { dedos: [0.25, 0.3, 0.38, 0.45], pulgar: 0.3, abiertos: 0.06 },
  { dedos: [0.45, 0.6, 0.7, 0.8], pulgar: 0.45, abiertos: 0 },
  { dedos: [0.6, 0.35, 0.45, 0.55], pulgar: 0.7, abiertos: 0.03 },
];

function espejo([x, y, z]) {
  return [x, -y, -z];
}

function restar(a, b) {
  return a.map((valor, i) => valor - b[i]);
}

// Vaivén irregular entre -1 y 1: tres ondas que no coinciden nunca.
function ruido(t, semilla) {
  return (Math.sin(t + semilla) + Math.sin(t * 1.618 + semilla * 2) * 0.6 + Math.sin(t * 2.718 + semilla * 3) * 0.3) / 1.9;
}

// Número entre 0 y 1 que depende solo de n: el mismo golpe da el mismo gesto.
function azar(n) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

// Sube de 0 a 1 entre desde y hasta, arrancando y frenando despacio.
function suave(x, desde, hasta) {
  return pasoSuave((x - desde) / (hasta - desde));
}

// Mezcla dos poses completas, o dos números o vectores, con k entre 0 y 1.
function mezclar(a, b, k) {
  if (typeof a === 'number') return a + (b - a) * k;
  if (Array.isArray(a)) return a.map((valor, i) => valor + (b[i] - valor) * k);
  return Object.fromEntries(Object.keys(a).map((clave) => [clave, mezclar(a[clave], b[clave], k)]));
}

// Una respiración cada cuatro segundos, entre 0 y 1.
function respiracion(t) {
  return Math.sin(t * 1.6) * 0.5 + 0.5;
}

// Las poses pueden omitir hombro, pulgar y separación, y dar los dedos como un
// solo número. Esto las deja todas con la misma forma para poder mezclarlas.
function completar(pose) {
  const dedos = typeof pose.dedos === 'number' ? CASCADA.map((k) => pose.dedos * k) : pose.dedos;
  const media = dedos.reduce((suma, curva) => suma + curva, 0) / dedos.length;
  return {
    hombro: pose.hombro ?? [0, 0, 0],
    brazo: pose.brazo,
    antebrazo: pose.antebrazo,
    mano: pose.mano,
    dedos,
    pulgar: pose.pulgar ?? 0.3 + media * 0.5,
    abiertos: pose.abiertos ?? 0,
  };
}

// Cada ocho segundos, más o menos, la mano en reposo hace algo: dobla un poco
// el codo, cierra los dedos, gira la muñeca. Casi siempre vale 0; durante un
// segundo y medio sube a 1 y vuelve.
function inquietud(t, semilla) {
  const tiempo = t + semilla * 3;
  const ventana = Math.floor(tiempo / 8);
  if (azar(ventana + semilla * 17) < 0.4) return 0;
  const x = tiempo - ventana * 8 - azar(ventana * 3 + semilla + 2) * 6;
  if (x < 0 || x > 1.5) return 0;
  return Math.sin((x / 1.5) * Math.PI) ** 2;
}

function relajado(t, semilla) {
  const inquieta = inquietud(t, semilla);
  return {
    brazo: [0, 0.12 + ruido(t * 0.5, semilla) * 0.03, 1.2 + ruido(t * 0.4, semilla + 1) * 0.025],
    antebrazo: [0, 0.25 + ruido(t * 0.6, semilla + 2) * 0.06 + inquieta * 0.2, 0],
    mano: [-0.2 * inquieta, 0, ruido(t * 0.7, semilla + 3) * 0.06 + inquieta * 0.12],
    dedos: 0.3 + ruido(t * 0.5, semilla + 4) * 0.05 + inquieta * 0.3,
  };
}

// El gesto que la mano busca en un golpe. La mano que acompaña a veces no
// gesticula y baja a medio camino del reposo.
function ademan(golpe, t, semilla, fuerza, acompana) {
  const a = azar(golpe + semilla * 31);
  const b = azar(golpe * 7 + semilla * 13 + 1);
  const forma = FORMAS[Math.floor(azar(golpe * 5 + semilla * 3 + 2) * FORMAS.length)];
  const pose = completar({
    brazo: [0, 0.4 + (a - 0.5) * 0.2 * fuerza, 0.95 + b * 0.12 * fuerza],
    antebrazo: [0, 2.1 + (b - 0.5) * 0.3 * fuerza, 0],
    mano: [-1.3 + (a - 0.5) * 0.3, 0.4, (b - 0.5) * 0.2],
    ...forma,
  });
  const descansa = acompana && azar(golpe * 11 + semilla + 3) < 0.35;
  return descansa ? mezclar(pose, completar(relajado(t, semilla)), 0.55) : pose;
}

// Palmas al frente, dedos hacia arriba y las manos separadas. Con el brazo
// abierto menos de 0,9 las manos se juntan delante del cuerpo.
//
// En cada golpe la mano viaja del ademán anterior al nuevo y llega con un
// acento hacia abajo, como quien marca una palabra. Los golpes no son parejos:
// el tiempo se estira y se encoge un poco para que no suene a metrónomo.
function explicando(t, voz, semilla, acompana) {
  const tiempo = t + semilla + Math.sin(t * 0.9 + semilla * 5) * 0.3;
  const golpe = Math.floor(tiempo / DURACION_DEL_GOLPE);
  const fase = tiempo / DURACION_DEL_GOLPE - golpe;
  const fuerza = Math.min(1, voz * 1.4);
  const pose = mezclar(
    ademan(golpe - 1, t, semilla, fuerza, acompana),
    ademan(golpe, t, semilla, fuerza, acompana),
    suave(fase, 0, 0.45),
  );
  const acento = Math.exp(-(((fase - 0.4) / 0.15) ** 2)) * fuerza;
  pose.brazo[1] += ruido(t * 0.8, semilla) * 0.03;
  pose.antebrazo[1] += ruido(t, semilla + 1) * 0.04 - acento * 0.18;
  pose.mano[0] += acento * 0.12;
  pose.mano[1] += ruido(t * 1.3, semilla + 2) * 0.12;
  return pose;
}

// Sube el brazo, saluda y lo baja. El vaivén crece y se apaga despacio para
// que la mano no empiece a agitarse antes de llegar arriba. Los resortes
// recortan cerca de la mitad de un vaivén tan rápido; estas amplitudes ya
// cuentan con eso. La muñeca va detrás del antebrazo por el atraso de la mano.
function saludando(t, fase) {
  const fin = DURACION_DEL_SALUDO;
  const vaiven = Math.sin(t * 8) * suave(fase, 0.2, 0.6) * (1 - suave(fase, fin - 0.7, fin - 0.3));
  return {
    hombro: [0, 0, -0.08],
    brazo: [0, 0.4, 0.6],
    antebrazo: [0, 0, -2.4 + vaiven * 0.45],
    mano: [PALMA_AL_FRENTE, 0, vaiven * 0.35],
    dedos: 0.08,
    pulgar: 0.15,
    abiertos: 0.12,
  };
}

function festejando(t, fase) {
  const fin = DURACION_DEL_FESTEJO;
  const vaiven = Math.sin(t * 9) * suave(fase, 0.15, 0.45) * (1 - suave(fase, fin - 0.5, fin - 0.2));
  return {
    hombro: [0, 0, -0.1],
    brazo: [0, 0.45, 0.5],
    antebrazo: [0, 0, -2.3 + vaiven * 0.4],
    mano: [PALMA_AL_FRENTE, 0, 0.3 + vaiven * 0.2],
    dedos: 0.08,
    pulgar: 0.15,
    abiertos: 0.15,
  };
}

// Cada tres segundos y medio el índice da dos golpecitos, como quien piensa.
function mentonEnLaMano(t) {
  const ciclo = t % 3.5;
  const golpecito = ciclo < 0.6 ? Math.sin((ciclo / 0.3) * Math.PI) ** 2 : 0;
  return {
    brazo: [0, 1.2, 0.75],
    antebrazo: [0, 2.6, 0],
    mano: [0, 0, -0.5 + ruido(t * 0.6, 5) * 0.05],
    dedos: [0.35 + golpecito * 0.35, 0.55, 0.6, 0.65],
  };
}

// Curvatura de cada dedo de la mano que queda delante al cruzar los brazos,
// del índice al meñique: rodean el brazo con curvas distintas.
const DEDOS_CRUZADOS_DELANTE = [0.62, 0.78, 0.92, 1.05];
// La que queda escondida bajo el brazo está más cerrada.
const DEDOS_CRUZADOS_ATRAS = [0.55, 0.6, 0.65, 0.7];
const PULGAR_CRUZADO_DELANTE = 0.35;
const PULGAR_CRUZADO_ATRAS = 0.4;
const SEPARACION_CRUZADA = 0.04;
const VARIACION_DE_DEDO = 0.04;
// Giro de la muñeca para que la palma descanse sobre el brazo.
const MUNECA_CRUZADA = [0.2, 0, 0.18];
// Sin llevar los brazos adelante, el cruce queda bajo el borde de la ventana.
const ADELANTE_CRUZADO = -0.35;
// Los golpecitos de impaciencia: cada ventana de 4,5 s hay uno, con inicio
// entre 0 y 1,5 s dentro de ella, así que pasan de 3 a 6 s entre uno y otro.
const VENTANA_DE_GOLPECITOS = 4.5;
const DURACION_DE_GOLPECITO = 0.25;
const CURVA_DE_GOLPECITO = 0.25;

// Entre 0 y 1: el índice y el medio golpean uno o dos golpecitos de 0,25 s.
// Depende solo de t, sin azar de verdad, para que los mismos tiempos den lo mismo.
function golpecitos(t) {
  const ventana = Math.floor(t / VENTANA_DE_GOLPECITOS);
  const inicio = ventana * VENTANA_DE_GOLPECITOS + azar(ventana + 7) * 1.5;
  const cuantos = azar(ventana + 11) > 0.5 ? 2 : 1;
  const x = t - inicio;
  if (x < 0 || x >= cuantos * DURACION_DE_GOLPECITO) return 0;
  return Math.sin(((x % DURACION_DE_GOLPECITO) / DURACION_DE_GOLPECITO) * Math.PI) ** 2;
}

// El derecho queda delante: cruza un poco más alto, con los dedos rodeando el
// brazo y la mano sobre él. La de atrás queda escondida y más cerrada.
function cruzados(t, delante) {
  const respiro = ruido(t * 0.8, delante ? 1 : 2) * 0.02;
  const lado = delante ? 0 : 20;
  const variacion = (i, amplitud) => ruido(t * 0.35, lado + 10 + i * 3.1) * amplitud;
  if (!delante) {
    return {
      brazo: [ADELANTE_CRUZADO, 1.2, 1.25 + respiro],
      antebrazo: [0, 1.9, 0],
      mano: [variacion(5, 0.03), 0, variacion(6, 0.03)],
      dedos: DEDOS_CRUZADOS_ATRAS.map((curva, i) => curva + variacion(i, 0.02)),
      pulgar: PULGAR_CRUZADO_ATRAS + variacion(4, 0.02),
    };
  }
  const golpe = golpecitos(t) * CURVA_DE_GOLPECITO;
  return {
    brazo: [ADELANTE_CRUZADO, 1.3, 1.15 + respiro],
    antebrazo: [0, 2.0, 0],
    mano: MUNECA_CRUZADA.map((giro, eje) => giro + variacion(5 + eje, 0.03)),
    dedos: DEDOS_CRUZADOS_DELANTE.map((curva, i) => curva + variacion(i, VARIACION_DE_DEDO) + (i < 2 ? golpe : 0)),
    pulgar: PULGAR_CRUZADO_DELANTE + variacion(4, 0.03),
    abiertos: SEPARACION_CRUZADA,
  };
}

// Al principio las manos saltan, los hombros suben y los dedos se abren;
// después se aflojan un poco mientras dura la sorpresa.
function sorprendida(fase) {
  const susto = 1 - suave(fase, 0.15, 0.9);
  return {
    hombro: [0, 0, -0.03 - 0.12 * susto],
    brazo: [0, 0.4, 0.78 - 0.08 * susto],
    antebrazo: [0, 2.4 + 0.15 * susto, 0],
    mano: [-1.2, 0, 0],
    dedos: 0.15 - 0.12 * susto,
    abiertos: 0.08 + 0.15 * susto,
  };
}

// Mientras entra camina: los brazos se balancean en contra de cada paso.
function caminando(t, fase) {
  const paso = Math.sin(t * 7 + fase) * 0.3;
  return { brazo: [0, 0.12 + paso, 1.2], antebrazo: [0, 0.3 + Math.max(0, paso), 0], mano: [0, 0, 0], dedos: 0.3 };
}

// Cada gesto recibe el tiempo, los segundos que lleva activo y la voz, y
// devuelve [derecho, izquierdo].
const GESTOS = {
  entrando: (t) => [caminando(t, 0), caminando(t, Math.PI)],
  saludo: (t, fase) => [saludando(t, fase), relajado(t, 1)],
  festejo: (t, fase) => [festejando(t, fase), festejando(t + 0.3, fase)],
  sorpresa: (t, fase) => [sorprendida(fase), sorprendida(fase)],
  enojo: (t) => [cruzados(t, true), cruzados(t, false)],
  pensando: (t) => [mentonEnLaMano(t), relajado(t, 1)],
  hablando: (t, fase, voz) => [explicando(t, voz, 0, false), explicando(t, voz, 0.45, true)],
  reposo: (t) => [relajado(t, 0), relajado(t, 1)],
};

function gestoDe({ estado, saludo, sorpresa, festejo, enojo, entrando }) {
  if (entrando) return 'entrando';
  if (saludo) return 'saludo';
  if (festejo) return 'festejo';
  if (sorpresa) return 'sorpresa';
  if (enojo) return 'enojo';
  if (estado === 'pensando') return 'pensando';
  if (estado === 'hablando') return 'hablando';
  return 'reposo';
}

function huesosDe(lado, pose, reflejar) {
  const girar = reflejar ? espejo : (valor) => valor;
  // Al brazo se le descuenta el giro del hombro: si el hombro sube, el brazo
  // sigue apuntando adonde dice la pose y solo se levanta desde su raíz.
  const huesos = {
    [`${lado}Shoulder`]: girar(pose.hombro),
    [`${lado}UpperArm`]: girar(restar(pose.brazo, pose.hombro)),
    [`${lado}LowerArm`]: girar(pose.antebrazo),
    [`${lado}Hand`]: girar(pose.mano),
  };
  DEDOS.forEach((dedo, i) => {
    for (const [falange, proporcion] of FALANGES) {
      const separacion = falange === 'Proximal' ? pose.abiertos * SEPARACION[i] : 0;
      huesos[`${lado}${dedo}${falange}`] = girar([0, separacion, pose.dedos[i] * proporcion]);
    }
  });
  for (const [falange, cerrado] of PULGAR) {
    huesos[`${lado}Thumb${falange}`] = girar(cerrado.map((giro) => giro * pose.pulgar));
  }
  return huesos;
}

// Guarda cuándo empezó cada gesto: así las articulaciones atrasadas siguen un
// momento en el gesto anterior y cada gesto sabe cuánto lleva. También suaviza
// la voz, que llega sílaba por sílaba: los gestos siguen la energía de la
// frase, no cada sílaba.
export function crearBrazos() {
  let cambios = [];
  let voz = 0;
  let tAnterior = null;
  return function poseDeBrazos(entrada) {
    const { t } = entrada;
    const paso = tAnterior === null ? 0 : Math.max(0, t - tAnterior);
    tAnterior = t;
    voz += ((entrada.voz ?? 0) - voz) * (1 - Math.exp(-paso / 0.2));
    const gesto = gestoDe(entrada);
    const ultimo = cambios.at(-1);
    if (!ultimo || t < ultimo.desde) {
      cambios = [{ gesto, desde: t }];
    } else if (gesto !== ultimo.gesto) {
      cambios = [...cambios.slice(-3), { gesto, desde: t }];
    }

    const evaluar = (retraso) => {
      const antes = t - retraso;
      const cambio = cambios.findLast(({ desde }) => desde <= antes) ?? cambios[0];
      return GESTOS[cambio.gesto](antes, Math.max(0, antes - cambio.desde), voz).map(completar);
    };
    const [brazos, antebrazos, manos, dedosBase] = RETRASOS.map(evaluar);
    const porDedo = DEDOS.map((_, i) => (i === 0 ? dedosBase : evaluar(RETRASOS[3] + i * ESCALON_DE_DEDOS)));
    const respiro = [0, 0, 0.04 * respiracion(t)];
    const lado = (i) => ({
      hombro: restar(brazos[i].hombro, respiro),
      brazo: brazos[i].brazo,
      antebrazo: antebrazos[i].antebrazo,
      mano: manos[i].mano,
      dedos: porDedo.map((pose, dedo) => pose[i].dedos[dedo]),
      pulgar: dedosBase[i].pulgar,
      abiertos: dedosBase[i].abiertos,
    });
    return { ...huesosDe('right', lado(0), false), ...huesosDe('left', lado(1), true) };
  };
}

// Personaje3D puede seguir importando esta. Si algún día hay dos personajes en
// pantalla, cada uno necesita la suya, hecha con crearBrazos().
export const poseDeBrazos = crearBrazos();