const PIVOTE_OREJA = '112 92';
const PIVOTE_COLA = '212 266';
const PIVOTE_CABEZA = '150 204';
const OJOS = { 'ojo-izq': '124 158', 'ojo-der': '176 158' };
const CEJAS = { 'ceja-izq': { centro: '123.5 136', lado: 1 }, 'ceja-der': { centro: '176.5 136', lado: -1 } };
const BOCA = '150 186';

const ANGULO_OREJAS = { atenta: 5, escuchando: 5, silenciado: -16 };
const INCLINACION = { escuchando: -2, pensando: 4 };
const DURACION_CARICIA = 1600;

// giroCejas positivo baja el extremo interior (ceño); negativo lo sube (pena).
const EXPRESIONES = {
  neutral: { giroCejas: 0, subidaCejas: 0, ojos: 1, sonrisa: 'M141 184 Q150 191 159 184', colmillo: 1, rubor: 0.45 },
  alegre: { giroCejas: 0, subidaCejas: -2, ojos: 1, sonrisa: 'M139 183 Q150 195 161 183', colmillo: 1, rubor: 0.75 },
  triste: { giroCejas: -14, subidaCejas: 1, ojos: 0.8, sonrisa: 'M142 189 Q150 183 158 189', colmillo: 0, rubor: 0.3 },
  sorprendida: { giroCejas: 0, subidaCejas: -5, ojos: 1.15, sonrisa: 'M146 186 Q150 190 154 186', colmillo: 0, rubor: 0.45 },
  enojada: { giroCejas: 14, subidaCejas: 2, ojos: 0.85, sonrisa: 'M143 188 Q150 185 157 188', colmillo: 1, rubor: 0.3 },
};

function acercar(actual, destino, paso) {
  return actual + (destino - actual) * paso;
}

// Anima el SVG de index.html moviendo sus grupos. El resto de la app solo usa
// ponerEstado(), ponerEmocion(), mirarHacia(), acariciar() y nivelDeVoz; un
// personaje 3D que ofrezca lo mismo puede reemplazar este archivo sin tocar
// nada más.
class Personaje2D {
  nivelDeVoz = () => 0;

  #svg;
  #estado = 'reposo';
  #emocion = 'neutral';
  #cursor = { x: 0, y: 0 };
  #vista = { x: 0, y: 0 };
  #cejas = { giro: 0, subida: 0 };
  #ojos = 1;
  #boca = 0;
  #orejas = 0;
  #inclinacion = 0;
  #finDeCaricia = 0;
  #proximoParpadeo = 2000;
  #proximoTic = 4000;

  constructor(svg) {
    this.#svg = svg;
    requestAnimationFrame((t) => this.#animar(t));
  }

  ponerEstado(estado) {
    this.#estado = estado;
  }

  ponerEmocion(emocion) {
    this.#emocion = emocion in EXPRESIONES ? emocion : 'neutral';
  }

  // Posición del cursor respecto al personaje, de -1 a 1 en cada eje.
  mirarHacia(x, y) {
    this.#cursor = { x, y };
  }

  acariciar() {
    this.#finDeCaricia = performance.now() + DURACION_CARICIA;
  }

  #poner(selector, atributo, valor) {
    for (const parte of this.#svg.querySelectorAll(selector)) parte.setAttribute(atributo, valor);
  }

  #parpadea(t) {
    if (t > this.#proximoParpadeo + 140) this.#proximoParpadeo = t + 2500 + Math.random() * 3000;
    return t >= this.#proximoParpadeo;
  }

  // Sacudida corta de orejas cada tanto, para que no parezca una imagen fija.
  #ticDeOrejas(t) {
    if (t > this.#proximoTic + 180) this.#proximoTic = t + 4000 + Math.random() * 5000;
    return t >= this.#proximoTic ? -7 : 0;
  }

  #animar(t) {
    const estado = this.#estado;
    const enSilencio = estado === 'silenciado';
    const acariciada = t < this.#finDeCaricia && !enSilencio;
    const expresion = EXPRESIONES[acariciada ? 'alegre' : this.#emocion];
    const onda = Math.sin(t / 900);

    // Al pensar mira arriba a un lado; en silencio no sigue nada.
    const destino = estado === 'pensando' ? { x: 0.6, y: -0.8 } : enSilencio ? { x: 0, y: 0 } : this.#cursor;
    this.#vista.x = acercar(this.#vista.x, destino.x, 0.12);
    this.#vista.y = acercar(this.#vista.y, destino.y, 0.12);
    const { x: vx, y: vy } = this.#vista;

    // Cada capa se desplaza distinto según su distancia: lo de atrás va en
    // contra y la cara es lo que más avanza. Eso da la sensación de volumen.
    this.#poner('#cuerpo', 'transform', `translate(0 ${onda * 2.5})`);
    this.#poner('#pelo-atras', 'transform', `translate(${-vx * 2.5} ${-vy * 1.2})`);
    this.#poner('#orejas', 'transform', `translate(${-vx * 1.5} ${-vy})`);
    this.#poner('#rostro', 'transform', `translate(${vx * 3.5} ${vy * 2.2})`);
    this.#poner('#flequillo', 'transform', `translate(${vx * 1.8} ${vy * 1.2})`);
    this.#poner('.mirada', 'transform', `translate(${vx * 2.4} ${vy * 2.2})`);

    this.#inclinacion = acercar(this.#inclinacion, (INCLINACION[estado] ?? Math.sin(t / 1700)) + vx * 2.5, 0.08);
    this.#poner('#cabeza', 'transform', `rotate(${this.#inclinacion} ${PIVOTE_CABEZA})`);

    const sacudida = acariciada ? Math.sin(t / 60) * 6 : this.#ticDeOrejas(t);
    this.#orejas = acercar(this.#orejas, (ANGULO_OREJAS[estado] ?? 0) + sacudida, 0.25);
    this.#poner('#oreja-izq, #oreja-der', 'transform', `rotate(${this.#orejas} ${PIVOTE_OREJA})`);

    const meneo = enSilencio ? 1 : acariciada ? 14 : estado === 'hablando' ? 9 : 5;
    const ritmo = acariciada ? 110 : estado === 'hablando' ? 240 : 650;
    this.#poner('#cola', 'transform', `translate(${-vx * 3} 0) rotate(${Math.sin(t / ritmo) * meneo} ${PIVOTE_COLA})`);

    this.#cejas.giro = acercar(this.#cejas.giro, expresion.giroCejas, 0.15);
    this.#cejas.subida = acercar(this.#cejas.subida, expresion.subidaCejas, 0.15);
    for (const [ceja, { centro, lado }] of Object.entries(CEJAS)) {
      this.#poner(`#${ceja}`, 'transform', `translate(0 ${this.#cejas.subida}) rotate(${this.#cejas.giro * lado} ${centro})`);
    }

    const cerrados = enSilencio || this.#parpadea(t);
    this.#ojos = acercar(this.#ojos, expresion.ojos * (estado === 'escuchando' ? 1.08 : 1), 0.15);
    const apertura = cerrados ? 0.1 : this.#ojos;
    for (const [ojo, centro] of Object.entries(OJOS)) {
      const [x, y] = centro.split(' ');
      this.#poner(`#${ojo}`, 'transform', `translate(${x} ${y}) scale(1 ${apertura}) translate(-${x} -${y})`);
    }
    this.#poner('#ojos-abiertos', 'opacity', acariciada ? 0 : 1);
    this.#poner('#ojos-felices', 'opacity', acariciada ? 1 : 0);
    this.#poner('#rubor', 'opacity', acariciada ? 0.9 : expresion.rubor);

    // Suavizado para que la boca no tiemble con cada muestra de audio. La
    // sorpresa deja la boca entreabierta aunque no esté hablando.
    const minimo = this.#emocion === 'sorprendida' && !acariciada && !enSilencio ? 0.3 : 0;
    this.#boca = acercar(this.#boca, Math.max(minimo, this.nivelDeVoz()), 0.35);
    const abierta = this.#boca > 0.04;
    const [bx, by] = BOCA.split(' ');
    this.#poner('#boca-cerrada', 'opacity', abierta ? 0 : 1);
    this.#poner('#boca-abierta', 'opacity', abierta ? 1 : 0);
    this.#poner(
      '#boca-abierta',
      'transform',
      `translate(${bx} ${by}) scale(${0.8 + this.#boca * 0.3} ${0.3 + this.#boca * 1.1}) translate(-${bx} -${by})`,
    );
    this.#poner('#sonrisa', 'd', expresion.sonrisa);
    this.#poner('#colmillo', 'opacity', expresion.colmillo);

    this.#poner('#halo', 'opacity', estado === 'escuchando' ? 0.55 + Math.sin(t / 180) * 0.25 : 0);
    this.#poner('#halo', 'r', 126 + Math.sin(t / 180) * 3);

    this.#poner('#puntos', 'opacity', estado === 'pensando' ? 1 : 0);
    this.#svg.querySelectorAll('#puntos circle').forEach((punto, i) => {
      punto.setAttribute('opacity', 0.35 + 0.65 * Math.max(0, Math.sin(t / 260 - i * 0.9)));
    });

    requestAnimationFrame((t) => this.#animar(t));
  }
}
