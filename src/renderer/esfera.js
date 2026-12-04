// Orbe animado que se ve cuando no hay modelo VRM. Ofrece la misma API que
// espera app.js: ponerEstado, ponerEmocion, mirarHacia, acariciar, nivelDeVoz y
// nivelDeEscucha, más las reacciones saludar, saltar, entrar, despertar, fallar
// y ladear.

import { acercar, elastica, pasoSuave, rebote, salidaCubica } from './suavizado.js';

const ANCHO = 300;
const ALTO = 290;
const RADIO = 88;
const DURACION_TRANSICION = 600;
const DURACION_CARICIA = 1000;
const DURACION_DESTELLO = 700;
// Constantes de tiempo del suavizado. La de la voz sale del factor 0,35 por
// cuadro a 60 cuadros por segundo: tau = -(1/60) / ln(1 - 0,35). La del resto
// es la de antes, 1 - exp(-dt * 5).
const TAU_DE_VOZ = 0.039;
const TAU_DE_ESTADO = 0.2;
const TAU_DE_OIDO = 0.06;
const TAU_DE_PREGUNTA = 0.3;
const TAU_DE_ANILLO = 0.25;
// Anillo exterior que respira mientras escucha: radio sobre R, cuánto respira,
// periodo en milisegundos y opacidad máxima.
const ANILLO_RADIO = 1.2;
const ANILLO_RESPIRO = 0.04;
const ANILLO_PERIODO = 1600;
const ANILLO_OPACIDAD = 0.4;

// Reacciones, en milisegundos.
const DURACION_DEL_PULSO = 600;
const DURACION_DEL_FALLO = 800;
const DURACION_DEL_SALUDO = 800;
const DURACION_DEL_SALTO = 600;
const DURACION_DE_ENTRADA = 900;
const PAUSA_ENTRE_SALTOS = 20000;

const PALETAS = {
  neutral: [[64, 120, 255], [150, 90, 255], [40, 215, 245], [255, 105, 190]],
  alegre: [[255, 95, 170], [255, 150, 50], [255, 220, 70], [230, 60, 200]],
  triste: [[70, 100, 170], [95, 115, 150], [60, 80, 130], [120, 135, 160]],
  sorprendida: [[60, 225, 255], [255, 255, 255], [120, 190, 255], [190, 245, 255]],
  enojada: [[255, 50, 50], [255, 120, 30], [225, 35, 130], [190, 20, 30]],
};

// velocidad multiplica el ritmo de las manchas; temblor solo lo usa el enojo.
const AJUSTE_DE_EMOCION = {
  neutral: { velocidad: 1, temblor: 0 },
  alegre: { velocidad: 1.2, temblor: 0 },
  triste: { velocidad: 0.6, temblor: 0 },
  sorprendida: { velocidad: 1.1, temblor: 0 },
  enojada: { velocidad: 1.6, temblor: 1 },
};

const OBJETIVOS = {
  reposo: { escala: 1, brillo: 0.7, velocidad: 0.5, giro: 0 },
  atenta: { escala: 1.02, brillo: 0.88, velocidad: 0.8, giro: 0 },
  escuchando: { escala: 1.02, brillo: 1.1, velocidad: 1, giro: 0 },
  pensando: { escala: 1, brillo: 1, velocidad: 1.6, giro: 1 },
  hablando: { escala: 1.03, brillo: 1.05, velocidad: 1.3, giro: 0 },
  silenciado: { escala: 0.96, brillo: 0.25, velocidad: 0.3, giro: 0 },
};

// Fase, velocidad y tamaño propios de cada mancha para que nunca coincidan.
const MANCHAS = [
  { fase: 0, a: [0.34, 0.14], f: [0.9, 1.7], tam: 0.62 },
  { fase: 1.9, a: [0.3, 0.16], f: [0.7, 1.3], tam: 0.58 },
  { fase: 3.7, a: [0.36, 0.12], f: [1.1, 2.1], tam: 0.55 },
  { fase: 5.1, a: [0.28, 0.18], f: [0.8, 1.5], tam: 0.6 },
  { fase: 2.6, a: [0.2, 0.2], f: [1.3, 0.6], tam: 0.5 },
];

// Con `destino` escribe el resultado ahí y lo devuelve, para no crear un
// arreglo nuevo en cada cuadro.
export function mezclarColor(a, b, t, destino = null) {
  const k = Math.min(1, Math.max(0, t));
  if (!destino) return a.map((valor, i) => valor + (b[i] - valor) * k);
  for (let i = 0; i < a.length; i++) destino[i] = a[i] + (b[i] - a[i]) * k;
  return destino;
}

export function paletaDe(emocion) {
  return Object.hasOwn(PALETAS, emocion) ? PALETAS[emocion] : PALETAS.neutral;
}

export function objetivoDe(estado) {
  return Object.hasOwn(OBJETIVOS, estado) ? OBJETIVOS[estado] : OBJETIVOS.reposo;
}

// Avance de 0 a 1 de una reacción que empezó en inicio, o null si no está en curso.
function progreso(t, inicio, duracion) {
  const avance = (t - inicio) / duracion;
  return avance >= 0 && avance < 1 ? avance : null;
}

const rgba = ([r, g, b], alfa) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alfa})`;

export class Esfera {
  nivelDeVoz = () => 0;
  nivelDeEscucha = () => 0;

  #canvas;
  #ctx;
  #estado = 'reposo';
  #emocion = 'neutral';
  #nombrePaleta = 'neutral';
  #colores = paletaDe('neutral').map((c) => [...c]);
  #desde = paletaDe('neutral').map((c) => [...c]);
  #hasta = paletaDe('neutral');
  // Los colores con el gris del silencio ya aplicado; se reescribe en cada cuadro.
  #coloresVisibles = paletaDe('neutral').map((c) => [...c]);
  #tinteGris = [0, 0, 0];
  #inicioTransicion = 0;
  #actual = { ...OBJETIVOS.reposo, gris: 0, temblor: 0, ritmo: 1 };
  #voz = 0;
  #mirada = { x: 0, y: 0 };
  #vista = { x: 0, y: 0 };
  #fase = 0;
  #giro = 0;
  #finDeCaricia = 0;
  #inicioDeCaricia = 0;
  #inicioDeDestello = -Infinity;
  #inicioDeDespertar = -Infinity;
  #inicioDeFallo = -Infinity;
  #inicioDeSaludo = -Infinity;
  #inicioDeSalto = -Infinity;
  #inicioDeEntrada = -Infinity;
  #pregunta = false;
  #ladeo = 0;
  #oido = 0;
  #anillo = 0;
  #ultimo = null;
  #marco = null;
  #lento = 1;

  constructor(canvas) {
    this.#canvas = canvas;
    this.#ctx = canvas.getContext('2d');
    const dpr = globalThis.devicePixelRatio || 1;
    canvas.width = Math.round(ANCHO * dpr);
    canvas.height = Math.round(ALTO * dpr);
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this.#lento = 0.5;
    this.reanudar();
  }

  ponerEstado(estado) {
    this.#estado = estado;
  }

  ponerEmocion(emocion) {
    const nueva = Object.hasOwn(PALETAS, emocion) ? emocion : 'neutral';
    if (nueva === 'sorprendida') this.#inicioDeDestello = performance.now();
    if (nueva === 'alegre' && nueva !== this.#emocion) this.saltar();
    this.#emocion = nueva;
  }

  // Como el modelo marca alegres muchas respuestas, no vuelve a saltar hasta
  // que pase un rato.
  saltar() {
    const ahora = performance.now();
    if (ahora - this.#inicioDeSalto < PAUSA_ENTRE_SALTOS) return;
    this.#inicioDeSalto = ahora;
  }

  saludar() {
    this.#inicioDeSaludo = performance.now();
  }

  entrar() {
    this.#inicioDeEntrada = performance.now();
  }

  // Al oír la frase de activación: un pulso de brillo.
  despertar() {
    this.#inicioDeDespertar = performance.now();
  }

  // Tras un error el brillo se apaga un instante.
  fallar() {
    this.#inicioDeFallo = performance.now();
  }

  // Mientras lo que dice es una pregunta, se mece de arriba abajo.
  ladear(activo) {
    this.#pregunta = Boolean(activo);
  }

  // x e y llegan de -1 a 1 desde app.js.
  mirarHacia(x, y) {
    this.#mirada = { x, y };
  }

  acariciar() {
    this.#inicioDeCaricia = performance.now();
    this.#finDeCaricia = this.#inicioDeCaricia + DURACION_CARICIA;
  }

  pausar() {
    if (this.#marco !== null) cancelAnimationFrame(this.#marco);
    this.#marco = null;
    this.#ultimo = null;
  }

  reanudar() {
    if (this.#marco !== null) return;
    this.#marco = requestAnimationFrame((t) => this.#cuadro(t));
  }

  #cuadro(t) {
    this.#marco = requestAnimationFrame((otro) => this.#cuadro(otro));
    if (document.hidden) {
      this.#ultimo = null;
      return;
    }
    const activa = ['hablando', 'escuchando', 'pensando'].includes(this.#estado);
    if (this.#ultimo !== null && t - this.#ultimo < (activa ? 14 : 32)) return;
    const dt = this.#ultimo === null ? 1 / 60 : Math.min(0.1, (t - this.#ultimo) / 1000);
    this.#ultimo = t;
    this.#dibujar(t, dt);
  }

  #actualizar(t, dt) {
    const enSilencio = this.#estado === 'silenciado';
    const acariciada = t < this.#finDeCaricia && !enSilencio;
    const nombre = acariciada ? 'alegre' : this.#emocion;
    if (nombre !== this.#nombrePaleta) {
      this.#colores.forEach((c, i) => { for (let k = 0; k < c.length; k++) this.#desde[i][k] = c[k]; });
      this.#hasta = paletaDe(nombre);
      this.#inicioTransicion = t;
      this.#nombrePaleta = nombre;
    }
    const avance = pasoSuave((t - this.#inicioTransicion) / DURACION_TRANSICION);
    this.#desde.forEach((c, i) => mezclarColor(c, this.#hasta[i], avance, this.#colores[i]));

    const meta = objetivoDe(this.#estado);
    const ajuste = AJUSTE_DE_EMOCION[nombre];
    const a = this.#actual;
    a.escala = acercar(a.escala, meta.escala, dt, TAU_DE_ESTADO);
    a.brillo = acercar(a.brillo, meta.brillo, dt, TAU_DE_ESTADO);
    a.velocidad = acercar(a.velocidad, meta.velocidad * ajuste.velocidad, dt, TAU_DE_ESTADO);
    a.giro = acercar(a.giro, meta.giro, dt, TAU_DE_ESTADO);
    a.gris = acercar(a.gris, enSilencio ? 1 : 0, dt, TAU_DE_ESTADO);
    a.temblor = acercar(a.temblor, enSilencio ? 0 : ajuste.temblor, dt, TAU_DE_ESTADO);

    const objetivoVoz = this.#estado === 'hablando' ? Math.max(0, Math.min(1, this.nivelDeVoz())) : 0;
    this.#voz = acercar(this.#voz, objetivoVoz, dt, TAU_DE_VOZ);
    const objetivoOido = this.#estado === 'escuchando' ? Math.max(0, Math.min(1, this.nivelDeEscucha())) : 0;
    this.#oido = acercar(this.#oido, objetivoOido, dt, TAU_DE_OIDO);
    this.#anillo = acercar(this.#anillo, this.#estado === 'escuchando' ? 1 : 0, dt, TAU_DE_ANILLO);
    this.#ladeo = acercar(this.#ladeo, this.#pregunta ? 1 : 0, dt, TAU_DE_PREGUNTA);

    const destino = enSilencio ? { x: 0, y: 0 } : this.#mirada;
    this.#vista.x = acercar(this.#vista.x, destino.x, dt, TAU_DE_ESTADO);
    this.#vista.y = acercar(this.#vista.y, destino.y, dt, TAU_DE_ESTADO);

    this.#fase += dt * a.velocidad * this.#lento;
    this.#giro += dt * a.giro * 2.2 * this.#lento;
    return { acariciada };
  }

  #dibujar(t, dt) {
    const { acariciada } = this.#actualizar(t, dt);
    const ctx = this.#ctx;
    const a = this.#actual;
    const voz = this.#voz;
    const fase = this.#fase;

    const pulso = this.#estado === 'escuchando' ? 1 + 0.035 * Math.sin((t / 260) * this.#lento) : 1;
    const respiro = 1 + 0.015 * Math.sin((t / 1400) * this.#lento);
    const progresoDestello = (t - this.#inicioDeDestello) / DURACION_DESTELLO;
    const destello = progresoDestello >= 0 && progresoDestello < 1 ? Math.sin(progresoDestello * Math.PI) : 0;
    const despertar = progreso(t, this.#inicioDeDespertar, DURACION_DEL_PULSO);
    const pulsoDeDespertar = despertar === null ? 0 : Math.sin(despertar * Math.PI);
    const fallo = progreso(t, this.#inicioDeFallo, DURACION_DEL_FALLO);
    const apagon = fallo === null ? 0 : Math.sin(fallo * Math.PI);
    const salto = progreso(t, this.#inicioDeSalto, DURACION_DEL_SALTO);
    const entrada = progreso(t, this.#inicioDeEntrada, DURACION_DE_ENTRADA);
    const saludo = progreso(t, this.#inicioDeSaludo, DURACION_DEL_SALUDO);
    const escalaDeReaccion = (1 + 0.08 * pulsoDeDespertar) * (1 + 0.2 * rebote(salto ?? 0)) * (entrada === null ? 1 : elastica(entrada));
    const giroDeSaludo = saludo === null ? 0 : salidaCubica(saludo) * Math.PI * 2;

    const R = RADIO * (a.escala + voz * 0.14) * pulso * respiro * (1 + destello * 0.12) * (1 + this.#oido * 0.1) * escalaDeReaccion;
    if (R < 0.5) {
      ctx.clearRect(0, 0, ANCHO, ALTO);
      return;
    }

    const temblor = a.temblor * 1.6;
    const cx = ANCHO / 2 + Math.sin(t / 23) * temblor;
    const cy = ALTO / 2 + Math.cos(t / 29) * temblor + Math.sin(t / 450) * 5 * this.#ladeo;
    const brillo = Math.max(0, a.brillo + this.#oido * 0.25 + pulsoDeDespertar * 0.3 - apagon * 0.5);

    // Con el silencio los colores pierden saturación hacia un gris azulado.
    const colores = this.#coloresVisibles;
    const tinte = this.#tinteGris;
    this.#colores.forEach((c, i) => {
      const gris = ((c[0] + c[1] + c[2]) / 3) * 0.55;
      tinte[0] = gris;
      tinte[1] = gris + 4;
      tinte[2] = gris + 10;
      mezclarColor(c, tinte, a.gris, colores[i]);
    });

    ctx.clearRect(0, 0, ANCHO, ALTO);

    // Resplandor exterior.
    const exterior = Math.min(R * 1.32, Math.min(ANCHO, ALTO) / 2 - 1);
    const resplandor = ctx.createRadialGradient(cx, cy, R * 0.85, cx, cy, exterior);
    resplandor.addColorStop(0, rgba(colores[0], 0.4 * brillo));
    resplandor.addColorStop(1, rgba(colores[0], 0));
    ctx.fillStyle = resplandor;
    ctx.beginPath();
    ctx.arc(cx, cy, exterior, 0, Math.PI * 2);
    ctx.fill();

    // Base oscura translúcida.
    const base = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
    base.addColorStop(0, 'rgba(28,32,56,0.92)');
    base.addColorStop(1, 'rgba(6,8,18,0.9)');
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();

    ctx.globalCompositeOperation = 'lighter';
    MANCHAS.forEach((m, i) => {
      const ang = this.#giro * (1 + i * 0.25) * (i % 2 ? -1 : 1) + giroDeSaludo;
      const alcance = 1 + voz * 0.55;
      const ox = m.a[0] * Math.sin(fase * m.f[0] + m.fase) + m.a[1] * Math.sin(fase * m.f[1] + m.fase * 1.7);
      const oy = m.a[0] * Math.cos(fase * m.f[0] * 0.8 + m.fase) + m.a[1] * Math.cos(fase * m.f[1] + m.fase * 0.6);
      const gx = (ox * Math.cos(ang) - oy * Math.sin(ang)) * R * alcance;
      const gy = (ox * Math.sin(ang) + oy * Math.cos(ang)) * R * alcance;
      const profundidad = 0.06 + i * 0.025;
      const x = cx + gx + this.#vista.x * R * profundidad;
      const y = cy + gy + this.#vista.y * R * profundidad;
      const radio = R * m.tam * (1 + 0.08 * Math.sin(fase * 1.4 + m.fase) + voz * 0.25);
      const color = colores[i % colores.length];
      const mancha = ctx.createRadialGradient(x, y, 0, x, y, radio);
      mancha.addColorStop(0, rgba(color, Math.min(1, 0.7 * brillo)));
      mancha.addColorStop(0.55, rgba(color, 0.28 * brillo));
      mancha.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = mancha;
      ctx.beginPath();
      ctx.arc(x, y, radio, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalCompositeOperation = 'source-over';

    // Sombra hacia el borde para que parezca una esfera y no un disco.
    const volumen = ctx.createRadialGradient(cx, cy, R * 0.45, cx, cy, R);
    volumen.addColorStop(0, 'rgba(0,0,0,0)');
    volumen.addColorStop(1, 'rgba(0,0,0,0.4)');
    ctx.fillStyle = volumen;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    if (destello > 0) {
      const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
      flash.addColorStop(0, `rgba(255,255,255,${0.55 * destello})`);
      flash.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = flash;
      ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
    }

    // Brillo especular arriba a la izquierda, con un poco de paralaje.
    const bx = cx - R * 0.36 + this.#vista.x * 5;
    const by = cy - R * 0.46 + this.#vista.y * 4;
    const brilloEspecular = ctx.createRadialGradient(bx, by, 0, bx, by, R * 0.42);
    brilloEspecular.addColorStop(0, `rgba(255,255,255,${0.5 * Math.min(1, brillo)})`);
    brilloEspecular.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = brilloEspecular;
    ctx.beginPath();
    ctx.ellipse(bx, by, R * 0.42, R * 0.3, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Borde sutil de luz.
    const borde = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
    borde.addColorStop(0, `rgba(255,255,255,${0.55 * Math.min(1, brillo)})`);
    borde.addColorStop(0.5, 'rgba(255,255,255,0.06)');
    borde.addColorStop(1, `rgba(255,255,255,${0.22 * Math.min(1, brillo)})`);
    ctx.strokeStyle = borde;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R - 0.6, 0, Math.PI * 2);
    ctx.stroke();

    if (this.#anillo > 0.01) {
      const respira = (Math.sin((t / ANILLO_PERIODO) * 2 * Math.PI * this.#lento) + 1) / 2;
      const radioAnillo = R * (ANILLO_RADIO + ANILLO_RESPIRO * respira);
      ctx.strokeStyle = rgba(colores[2], ANILLO_OPACIDAD * this.#anillo * (0.5 + 0.5 * respira));
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(radioAnillo, Math.min(ANCHO, ALTO) / 2 - 2), 0, Math.PI * 2);
      ctx.stroke();
    }

    // Onda de la caricia y del saludo: un anillo de luz que se expande y se apaga.
    if (acariciada) this.#onda(cx, cy, R, Math.min(1, (t - this.#inicioDeCaricia) / DURACION_CARICIA));
    if (saludo !== null) this.#onda(cx, cy, R, saludo);
  }

  #onda(cx, cy, R, avance) {
    const ctx = this.#ctx;
    const radioOnda = Math.min(R * (1 + avance * 0.28), Math.min(ANCHO, ALTO) / 2 - 2);
    ctx.strokeStyle = `rgba(255,255,255,${0.7 * (1 - avance)})`;
    ctx.lineWidth = 2.5 * (1 - avance) + 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, radioOnda, 0, Math.PI * 2);
    ctx.stroke();
  }
}
