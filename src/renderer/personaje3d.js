import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { acercar, pasoSuave, salidaCubica } from './suavizado.js';
import { DURACION_DE_LA_SORPRESA, DURACION_DEL_FESTEJO, DURACION_DEL_SALUDO, HUESOS, poseDeBrazos } from './gestos.js';

// Encuadre de busto, en metros del modelo: distancia de la cámara y cuánto
// sube el centro del cuadro sobre el hueso de la cabeza, que queda en la nuca.
// El margen de arriba es para orejas y peinados altos.
const DISTANCIA_DE_CAMARA = 1.5;
const CENTRO_SOBRE_LA_CABEZA = 0.02;
const ANGULO_DE_CAMARA = 22;

const EXPRESION_DE = { alegre: 'happy', triste: 'sad', enojada: 'angry', sorprendida: 'surprised' };
const EMOCIONES = Object.values(EXPRESION_DE);
const DURACION_CARICIA = 1.6;

// En los modelos de VRoid, la alegría y la sorpresa ya abren la boca. Al
// hablar la emoción baja a la mitad y cede la boca a las sílabas; pasados unos
// segundos queda solo un rastro, y la sorpresa se va del todo.
const PESO_DE_EMOCION_AL_HABLAR = 0.5;
const DURACION_DE_EMOCION = 4;
const RASTRO_DE_EMOCION = 0.4;
const APERTURA_MAXIMA = 0.75;

// Constantes de tiempo del suavizado. Salen de los factores por cuadro que
// había antes (mirada 0,1; ladeo 0,12; emoción 0,15; boca 0,4) a los 30
// cuadros por segundo que dibuja: tau = -(1/30) / ln(1 - factor). Así la
// velocidad es la misma a 30 y a 12 cuadros.
const TAU_DE_MIRADA = 0.316;
const TAU_DE_LADEO = 0.261;
const TAU_DE_EMOCION = 0.205;
const TAU_DE_BOCA = 0.065;
const TAU_DE_OIDO = 0.1;

// Reacciones cortas, en segundos y radianes.
const DURACION_DEL_ASENTIMIENTO = 0.4;
const ANGULO_DEL_ASENTIMIENTO = 0.12;
const DURACION_DEL_PARPADEO_AL_DESPERTAR = 0.14;
const DURACION_DE_LA_MIRADA_AL_FRENTE = 1.2;
const DURACION_DEL_FALLO = 2.5;
const BAJADA_DE_CABEZA_AL_FALLAR = 0.1;
// Unos 8 grados.
const LADEO_DE_PREGUNTA = 0.14;
// Escucha: se nota en el ladeo, la inclinación, el tronco, la mirada y la cara.
// atenta (ventana de conversación abierta) es la mitad que escuchando.
const TAU_DE_ESCUCHA = 0.25;
const LADEO_AL_ESCUCHAR = 0.12;
const LADEO_MAXIMO = 0.2;
const INCLINACION_BASE_AL_ESCUCHAR = 0.08;
const INCLINACION_AL_OIR = 0.15;
const INCLINACION_DEL_TRONCO = [0.035, 0.02];
const FACTOR_DE_PARPADEO_AL_ESCUCHAR = 0.6;
// "Te sigo": un micro-asentimiento cuando la voz baja tras haber hablado.
const ANGULO_DE_TE_SIGO = 0.05;
const DURACION_DE_TE_SIGO = 0.35;
const PAUSA_ENTRE_TE_SIGO = 1.5;
const NIVEL_DE_VOZ_ALTO = 0.3;
const NIVEL_DE_VOZ_BAJO = 0.12;
// El modelo tiene 'relaxed', pero entrecierra los ojos y parece sueño; happy a
// este peso da una mirada amable sin abrir la boca.
const EXPRESION_AL_ESCUCHAR = 'happy';
const PESO_DE_EXPRESION_AL_ESCUCHAR = 0.12;
// Con prefers-reduced-motion las amplitudes de la escucha bajan a la mitad.
const FACTOR_DE_MENOS_MOVIMIENTO = 0.5;

// Al abrir la app entra caminando desde el borde derecho del cuadro.
const DURACION_DE_ENTRADA = 1.6;
const DISTANCIA_DE_ENTRADA = 0.9;
const GIRO_AL_CAMINAR = -0.7;

// Cada articulación va a su pose como un resorte: acelera, frena y se pasa un
// poco. El hombro es el más firme y la mano la más suelta, así que la mano
// llega después que el brazo, como en una persona. [frecuencia, amortiguación]
const RESORTES = {
  UpperArm: [8, 0.95],
  LowerArm: [7.5, 0.8],
  Hand: [6.5, 0.6],
  dedos: [7, 0.85],
};
// Con pasos más largos el resorte se vuelve inestable.
const PASO_DEL_RESORTE = 1 / 60;

// Cada dedo, del índice al meñique, tiene el resorte un poco más lento para que
// no se muevan sincronizados.
const FRECUENCIA_POR_DEDO = { Index: 1, Middle: 0.97, Ring: 0.94, Little: 0.9 };

function resorteDe(nombre) {
  const parte = Object.keys(RESORTES).find((clave) => nombre.endsWith(clave)) ?? 'dedos';
  const [frecuencia, amortiguacion] = RESORTES[parte];
  const dedo = Object.keys(FRECUENCIA_POR_DEDO).find((clave) => nombre.includes(clave));
  return [frecuencia * (dedo ? FRECUENCIA_POR_DEDO[dedo] : 1), amortiguacion];
}

// Con la alegría da dos saltitos y festeja con las manos. Más alto, las
// orejas se salen del cuadro. Como el modelo marca alegre muchas respuestas,
// no vuelve a saltar hasta que pase un rato.
const DURACION_DEL_SALTO = 0.8;
const ALTURA_DEL_SALTO = 0.02;
const PAUSA_ENTRE_SALTOS = 20;

// Ofrece lo mismo que la esfera (ponerEstado, ponerEmocion, mirarHacia,
// acariciar, nivelDeVoz y nivelDeEscucha) sobre un modelo VRM, y además entrar,
// saludar, saltar, despertar, fallar y ladear.
export class Personaje3D {
  nivelDeVoz = () => 0;
  nivelDeEscucha = () => 0;

  #vrm;
  #render;
  #escena = new THREE.Scene();
  #camara;
  #reloj = new THREE.Clock();
  #punto = new THREE.Object3D();
  #alturaDeCabeza;

  #estado = 'reposo';
  #emocion = 'neutral';
  #cursor = { x: 0, y: 0 };
  #vista = { x: 0, y: 0 };
  #pesos = Object.fromEntries(EMOCIONES.map((nombre) => [nombre, 0]));
  #boca = 0;
  #ladeo = 0;
  #tiempo = 0;
  #pendiente = 0;
  #finDeCaricia = 0;
  #proximoParpadeo = 2;
  #inicioDeEmocion = 0;
  #finDeSaludo = 0;
  #finDeSorpresa = 0;
  #inicioDeSalto = -Infinity;
  #inicioDeDespertar = -Infinity;
  #inicioDeFallo = -Infinity;
  #pregunta = false;
  #oido = 0;
  #atencion = 0;
  #escuchando = 0;
  #conVoz = false;
  #inicioDeTeSigo = -Infinity;
  #amplitud = 1;
  #inicioDeEntrada = null;
  #giroBase;
  #sentido;
  #brazos;

  static async crear(lienzo, bytes) {
    const cargador = new GLTFLoader();
    cargador.register((analizador) => new VRMLoaderPlugin(analizador));
    const gltf = await cargador.parseAsync(bytes, '');
    const vrm = gltf.userData.vrm;
    if (!vrm) throw new Error('el archivo no es un modelo VRM');
    return new Personaje3D(lienzo, vrm);
  }

  constructor(lienzo, vrm) {
    this.#vrm = vrm;
    // Los VRM 0.x miran hacia atrás; esto los gira. A los 1.0 no les hace nada.
    VRMUtils.rotateVRM0(vrm);
    // Sin esto, three.js deja de dibujar partes del modelo cuando el hueso que
    // las mueve se sale de su caja original.
    vrm.scene.traverse((objeto) => { objeto.frustumCulled = false; });
    this.#escena.add(vrm.scene);

    const luz = new THREE.DirectionalLight(0xffffff, Math.PI);
    luz.position.set(0.6, 1, 1.5).normalize();
    this.#escena.add(luz);

    // overrideMouth 'blend': mientras una emoción pesa, las sílabas abren menos
    // la boca, en vez de sumarse a la que ya abre la emoción.
    for (const nombre of EMOCIONES) {
      const expresion = vrm.expressionManager?.getExpression(nombre);
      if (expresion) expresion.overrideMouth = 'blend';
    }

    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) this.#amplitud = FACTOR_DE_MENOS_MOVIMIENTO;
    this.#giroBase = vrm.scene.rotation.y;
    this.#sentido = vrm.meta?.metaVersion === '0' ? -1 : 1;
    const inicial = poseDeBrazos({ estado: 'reposo', t: 0 });
    this.#brazos = Object.fromEntries(HUESOS.map((nombre) => [nombre, {
      angulos: [...inicial[nombre]],
      velocidades: [0, 0, 0],
      resorte: resorteDe(nombre),
    }]));
    this.#ponerBrazos();

    vrm.scene.updateMatrixWorld(true);
    this.#alturaDeCabeza = this.#hueso('head').getWorldPosition(new THREE.Vector3()).y;
    const centro = this.#alturaDeCabeza + CENTRO_SOBRE_LA_CABEZA;
    this.#camara = new THREE.PerspectiveCamera(ANGULO_DE_CAMARA, lienzo.width / lienzo.height, 0.1, 20);
    this.#camara.position.set(0, centro, DISTANCIA_DE_CAMARA);
    this.#camara.lookAt(0, centro, 0);

    this.#escena.add(this.#punto);
    if (vrm.lookAt) vrm.lookAt.target = this.#punto;

    this.#render = new THREE.WebGLRenderer({ canvas: lienzo, alpha: true, antialias: true });
    this.#render.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.#render.setSize(lienzo.width, lienzo.height, false);
    this.#render.setAnimationLoop(() => this.#animar());
  }

  // Mientras una maqueta ocupa la GPU, el personaje se queda quieto en el
  // último cuadro. Al volver, getDelta descarta el tiempo pausado.
  pausar() {
    this.#render.setAnimationLoop(null);
  }

  reanudar() {
    this.#reloj.getDelta();
    this.#render.setAnimationLoop(() => this.#animar());
  }

  ponerEstado(estado) {
    this.#estado = estado;
  }

  ponerEmocion(emocion) {
    const nueva = emocion in EXPRESION_DE ? emocion : 'neutral';
    if (nueva !== this.#emocion) this.#inicioDeEmocion = this.#tiempo;
    if (nueva === 'sorprendida' && nueva !== this.#emocion) this.#finDeSorpresa = this.#tiempo + DURACION_DE_LA_SORPRESA;
    if (nueva === 'alegre' && nueva !== this.#emocion) this.saltar();
    this.#emocion = nueva;
  }

  saltar() {
    if (this.#tiempo - this.#inicioDeSalto < PAUSA_ENTRE_SALTOS) return;
    this.#inicioDeSalto = this.#tiempo;
  }

  saludar() {
    this.#finDeSaludo = this.#tiempo + DURACION_DEL_SALUDO;
  }

  // Al oír la frase de activación: parpadea, asiente y mira al frente.
  despertar() {
    this.#inicioDeDespertar = this.#tiempo;
  }

  // Tras un error baja un poco la cabeza.
  fallar() {
    this.#inicioDeFallo = this.#tiempo;
  }

  // Inclina la cabeza mientras lo que dice es una pregunta.
  ladear(activo) {
    this.#pregunta = Boolean(activo);
  }

  // Empieza fuera del cuadro, a la derecha, y saluda al llegar.
  entrar() {
    this.#inicioDeEntrada = this.#tiempo;
    this.#vrm.scene.position.x = DISTANCIA_DE_ENTRADA;
  }

  mirarHacia(x, y) {
    this.#cursor = { x, y };
  }

  acariciar() {
    this.#finDeCaricia = this.#tiempo + DURACION_CARICIA;
  }

  #hueso(nombre) {
    return this.#vrm.humanoid.getNormalizedBoneNode(nombre);
  }

  // El cuello y algunos huesos del torso son opcionales en el formato.
  #girar(nombre, x, y, z) {
    this.#hueso(nombre)?.rotation.set(x, y, z);
  }

  // Los VRM 0.x quedan girados media vuelta: x y z de cada giro cambian de signo.
  #ponerBrazos() {
    for (const nombre of HUESOS) {
      const [x, y, z] = this.#brazos[nombre].angulos;
      this.#girar(nombre, x * this.#sentido, y, z * this.#sentido);
    }
  }

  #moverBrazos(pose, paso) {
    const pasos = Math.ceil(paso / PASO_DEL_RESORTE);
    const dt = paso / pasos;
    for (const nombre of HUESOS) {
      const { angulos, velocidades, resorte: [frecuencia, amortiguacion] } = this.#brazos[nombre];
      const destino = pose[nombre];
      for (let i = 0; i < pasos; i++) {
        for (let eje = 0; eje < 3; eje++) {
          const aceleracion = frecuencia ** 2 * (destino[eje] - angulos[eje]) - 2 * amortiguacion * frecuencia * velocidades[eje];
          velocidades[eje] += aceleracion * dt;
          angulos[eje] += velocidades[eje] * dt;
        }
      }
    }
    this.#ponerBrazos();
  }

  // Devuelve si sigue entrando.
  #caminar(t) {
    if (this.#inicioDeEntrada === null) return false;
    const avance = Math.min(1, (t - this.#inicioDeEntrada) / DURACION_DE_ENTRADA);
    const escena = this.#vrm.scene;
    escena.position.x = DISTANCIA_DE_ENTRADA * (1 - salidaCubica(avance));
    escena.position.y = avance < 1 ? Math.abs(Math.sin(t * 7)) * 0.012 : 0;
    // Camina mirando hacia donde va y al final gira hacia la cámara.
    const giro = avance < 0.7 ? 1 : 1 - (avance - 0.7) / 0.3;
    escena.rotation.y = this.#giroBase + GIRO_AL_CAMINAR * this.#sentido * giro;
    if (avance < 1) return true;
    this.#inicioDeEntrada = null;
    this.saludar();
    return false;
  }

  #alturaDeSalto(t) {
    const avance = (t - this.#inicioDeSalto) / DURACION_DEL_SALTO;
    if (avance < 0 || avance > 1) return 0;
    return Math.abs(Math.sin(avance * 2 * Math.PI)) * ALTURA_DEL_SALTO;
  }

  #pesoDeEmocion(t) {
    const pasado = t - this.#inicioDeEmocion;
    let peso = 1;
    if (pasado > DURACION_DE_EMOCION) peso = this.#emocion === 'sorprendida' ? 0 : RASTRO_DE_EMOCION;
    if (this.#estado === 'hablando') peso = Math.min(peso, PESO_DE_EMOCION_AL_HABLAR);
    return peso;
  }

  #parpadea(factor = 1) {
    if (this.#tiempo > this.#proximoParpadeo + 0.14) this.#proximoParpadeo = this.#tiempo + (2.5 + Math.random() * 3) / factor;
    return this.#tiempo >= this.#proximoParpadeo;
  }

  #animar() {
    // El modelo de lenguaje y este dibujo comparten la misma tarjeta gráfica.
    // A 30 cuadros se ve fluido y le deja libre la mitad del tiempo; mientras
    // piensa, que es cuando el modelo más la necesita, baja a 12.
    // El reloj sigue corriendo aunque no se dibuje, para que al volver a ser
    // visible no haya un salto de tiempo acumulado.
    const transcurrido = this.#reloj.getDelta();
    if (document.hidden) {
      this.#pendiente = 0;
      return;
    }
    this.#pendiente += transcurrido;
    if (this.#pendiente < 1 / (this.#estado === 'pensando' ? 12 : 30)) return;
    const paso = Math.min(this.#pendiente, 0.1);
    this.#pendiente = 0;
    this.#tiempo += paso;
    const t = this.#tiempo;
    const estado = this.#estado;
    const enSilencio = estado === 'silenciado';
    const acariciada = t < this.#finDeCaricia && !enSilencio;

    const k = this.#amplitud;
    this.#atencion = acercar(this.#atencion, estado === 'escuchando' ? 1 : estado === 'atenta' ? 0.5 : 0, paso, TAU_DE_ESCUCHA);
    this.#escuchando = acercar(this.#escuchando, estado === 'escuchando' ? 1 : 0, paso, TAU_DE_ESCUCHA);

    const despertando = t - this.#inicioDeDespertar < DURACION_DE_LA_MIRADA_AL_FRENTE;
    const destino = despertando && !enSilencio
      ? { x: 0, y: 0 }
      : estado === 'pensando' ? { x: 0.6, y: -0.8 }
        // Al escucharte te mira a ti, con un temblor mínimo para que no sea fija.
        : estado === 'escuchando' ? { x: Math.sin(t * 0.7) * 0.05 * k, y: Math.sin(t * 0.5 + 1) * 0.04 * k } : enSilencio ? { x: 0, y: 0.5 } : this.#cursor;
    this.#vista.x = acercar(this.#vista.x, destino.x, paso, TAU_DE_MIRADA);
    this.#vista.y = acercar(this.#vista.y, destino.y, paso, TAU_DE_MIRADA);
    const { x: vx, y: vy } = this.#vista;

    // Los ojos apuntan a un punto delante de la cara; la cabeza y el cuello
    // lo siguen a medias, como haría una persona.
    this.#punto.position.set(vx * 1.2, this.#alturaDeCabeza - vy * 0.8, 2);
    const entrando = this.#caminar(t);
    if (!entrando) this.#vrm.scene.position.y = this.#alturaDeSalto(t);
    const voz = this.nivelDeVoz();
    this.#moverBrazos(poseDeBrazos({
      estado,
      t,
      voz,
      entrando,
      saludo: t < this.#finDeSaludo,
      sorpresa: t < this.#finDeSorpresa,
      festejo: t - this.#inicioDeSalto < DURACION_DEL_FESTEJO,
      enojo: this.#emocion === 'enojada',
    }), paso);

    const ladeoBase = acariciada ? Math.sin(t * 9) * 0.08 : estado === 'pensando' ? 0.12 : Math.sin(t * 0.6) * 0.02;
    const ladeoBuscado = ladeoBase
      + Math.min(this.#atencion * LADEO_AL_ESCUCHAR * k + (this.#pregunta ? LADEO_DE_PREGUNTA : 0), LADEO_MAXIMO);
    this.#ladeo = acercar(this.#ladeo, ladeoBuscado, paso, TAU_DE_LADEO);
    const nivelOido = estado === 'escuchando' ? Math.max(0, Math.min(1, this.nivelDeEscucha())) : 0;
    this.#oido = acercar(this.#oido, nivelOido, paso, TAU_DE_OIDO);
    const inclinada = this.#atencion * INCLINACION_BASE_AL_ESCUCHAR * k;
    if (estado !== 'escuchando') {
      this.#conVoz = false;
    } else if (this.#oido > NIVEL_DE_VOZ_ALTO) {
      this.#conVoz = true;
    } else if (this.#conVoz && this.#oido < NIVEL_DE_VOZ_BAJO) {
      this.#conVoz = false;
      if (t - this.#inicioDeTeSigo >= PAUSA_ENTRE_TE_SIGO) this.#inicioDeTeSigo = t;
    }
    const avanceDeTeSigo = (t - this.#inicioDeTeSigo) / DURACION_DE_TE_SIGO;
    const teSigo = avanceDeTeSigo >= 0 && avanceDeTeSigo < 1 ? Math.sin(avanceDeTeSigo * Math.PI) * ANGULO_DE_TE_SIGO * k : 0;
    const avanceDelAsentimiento = (t - this.#inicioDeDespertar) / DURACION_DEL_ASENTIMIENTO;
    const asentimiento = avanceDelAsentimiento >= 0 && avanceDelAsentimiento < 1
      ? Math.sin(avanceDelAsentimiento * Math.PI) * ANGULO_DEL_ASENTIMIENTO
      : 0;
    const avanceDelFallo = (t - this.#inicioDeFallo) / DURACION_DEL_FALLO;
    const bajada = avanceDelFallo >= 0 && avanceDelFallo < 1
      ? pasoSuave(avanceDelFallo / 0.2) * (1 - pasoSuave((avanceDelFallo - 0.7) / 0.3)) * BAJADA_DE_CABEZA_AL_FALLAR
      : 0;
    this.#girar('head', vy * 0.22 + inclinada + this.#oido * INCLINACION_AL_OIR * k + teSigo + asentimiento + bajada, vx * 0.3, this.#ladeo);
    this.#girar('neck', vy * 0.1, vx * 0.15, 0);
    this.#girar('spine', Math.sin(t * 1.6) * 0.012 + this.#escuchando * INCLINACION_DEL_TRONCO[0] * k, vx * 0.05, 0);
    this.#girar('chest', this.#escuchando * INCLINACION_DEL_TRONCO[1] * k, 0, 0);

    const expresiones = this.#vrm.expressionManager;
    if (expresiones) {
      const buscada = acariciada ? 'happy' : EXPRESION_DE[this.#emocion];
      const peso = acariciada ? 1 : this.#pesoDeEmocion(t);
      const pesoDeAtencion = this.#atencion * PESO_DE_EXPRESION_AL_ESCUCHAR * k;
      let masFuerte = 0;
      for (const nombre of EMOCIONES) {
        const objetivo = Math.max(nombre === buscada ? peso : 0, nombre === EXPRESION_AL_ESCUCHAR ? pesoDeAtencion : 0);
        this.#pesos[nombre] = acercar(this.#pesos[nombre], objetivo, paso, TAU_DE_EMOCION);
        expresiones.setValue(nombre, this.#pesos[nombre]);
        masFuerte = Math.max(masFuerte, this.#pesos[nombre]);
      }

      // Varias expresiones ya cierran los ojos; parpadear encima los deforma.
      const despiertaParpadeando = t - this.#inicioDeDespertar < DURACION_DEL_PARPADEO_AL_DESPERTAR;
      const cerrados = enSilencio || (masFuerte < 0.5 && (this.#parpadea(estado === 'escuchando' ? FACTOR_DE_PARPADEO_AL_ESCUCHAR : 1) || despiertaParpadeando));
      expresiones.setValue('blink', cerrados ? 1 : 0);

      // Suavizado para que la boca no tiemble con cada muestra de audio. Fuera
      // de 'hablando' se cierra aunque el audio siga dando nivel.
      const apertura = estado === 'hablando' ? Math.min(voz, 1) * APERTURA_MAXIMA : 0;
      this.#boca = acercar(this.#boca, apertura, paso, TAU_DE_BOCA);
      const redonda = (Math.sin(t * 11) + 1) / 2;
      expresiones.setValue('aa', this.#boca * (1 - redonda * 0.5));
      expresiones.setValue('oh', this.#boca * redonda * 0.5);
    }

    this.#vrm.update(paso);
    this.#render.render(this.#escena, this.#camara);
  }
}
