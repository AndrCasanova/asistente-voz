const globo = document.getElementById('globo');
const botonSilenciar = document.getElementById('silenciar');
const botonMiVoz = document.getElementById('mi-voz');
const formulario = document.getElementById('escribir');
const mensaje = document.getElementById('mensaje');

const escena = document.getElementById('escena');

// Distancia en píxeles a la que el personaje ya mira del todo hacia el cursor.
const ALCANCE_DE_MIRADA = { x: 350, y: 250 };
const UMBRAL_DE_ARRASTRE = 4;

const salida = new SalidaDeAudio();

// La esfera se ve mientras no haya modelo VRM; cuando el modelo carga, la
// esfera sale de la lista. `personaje.metodo(...)` se lo pasa a quien quede.
const personajes = [];
let esfera = null;
// La esfera puede terminar de cargar después de que ya se pidió la entrada.
let debeEntrar = false;
import('./esfera.js').then(({ Esfera }) => {
  esfera = new Esfera(document.getElementById('personaje'));
  esfera.nivelDeVoz = () => salida.nivel();
  esfera.nivelDeEscucha = () => entrada.nivel;
  esfera.ponerEstado(estadoVisible);
  if (escena.classList.contains('con-modelo')) {
    esfera.pausar();
  } else {
    personajes.push(esfera);
    if (debeEntrar) esfera.entrar();
  }
});
// Cada personaje ofrece solo las reacciones que le tocan: la esfera no tiene
// todo lo del modelo 3D ni al revés.
const personaje = new Proxy({}, {
  get: (_, metodo) => (...datos) => personajes.forEach((uno) => {
    if (typeof uno[metodo] === 'function') uno[metodo](...datos);
  }),
});
let estadoVisible = 'reposo';

const SALUDO = /\b(hola|holi|buenas|buenos d[ií]as|hey)\b/i;

async function montarModelo() {
  const bytes = await window.asistente.cargarModelo();
  if (!bytes) return null;
  const { Personaje3D } = await import('./personaje3d.js');
  const lienzo = document.getElementById('modelo');
  // Solo se copia si los bytes son un trozo de un búfer más grande, que es lo raro.
  const ocupaTodo = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  const modelo = await Personaje3D.crear(lienzo, ocupaTodo ? bytes.buffer : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  modelo.nivelDeVoz = () => salida.nivel();
  modelo.nivelDeEscucha = () => entrada.nivel;
  modelo.ponerEstado(estadoVisible);
  personajes.push(modelo);
  if (esfera) {
    personajes.splice(personajes.indexOf(esfera), 1);
    esfera.pausar();
  }
  lienzo.hidden = false;
  escena.classList.add('con-modelo');
  return modelo;
}

let silenciado = false;
// Si el micrófono está procesando voz ahora mismo, y si el permiso se concedió.
let micAbierto = false;
let microfonoListo = false;
let enTurno = false;
// El proceso principal avisa "fin" cuando ya mandó todos los audios, pero
// pueden quedar frases sonando; el turno acaba cuando pasan las dos cosas.
let respuestaCompleta = true;

// Con frase de activación, el personaje solo atiende lo que empiece por ella.
// Después de responder queda atento unos segundos para seguir la conversación
// sin repetirla.
let activacion = { frase: '', segundosDeConversacion: 0 };
let atentaHasta = 0;
let finDeAtencion;
let fraseParaElla = true;
let hablo = false;
// Tras mandarla callar se descartan las frases del turno que sigan llegando.
let callada = false;
// Si el turno empezó escribiendo, al terminar el cursor vuelve al campo para
// seguir la conversación sin tocar el ratón.
let escribiendo = false;
// Durante el registro de voz escucha sin la frase de activación.
let registrando = false;
// Si el turno en curso lo abrió la frase de activación, al transcribirla se
// despierta.
let despiertaPorFrase = false;
// Cada cambio de emoción sube la cuenta: la tristeza tras un error solo se
// retira si nadie puso otra emoción mientras tanto.
let versionDeEmocion = 0;
const DURACION_DE_LA_TRISTEZA = 2500;
const PREGUNTA = /\?[\s"'»)\]]*$/;

function conversando() {
  return registrando || !activacion.frase || performance.now() < atentaHasta;
}

function ponerRegistro(activo) {
  registrando = activo;
  botonMiVoz.textContent = activo ? 'Cancelar' : 'Mi voz';
  botonMiVoz.setAttribute('aria-pressed', String(activo));
}

function mostrar(texto, esError = false) {
  globo.textContent = texto;
  globo.classList.toggle('error', esError);
}

function ponerEstado(estado) {
  estadoVisible = estado;
  personaje.ponerEstado(estado);
  // Mientras piensa o habla no escucha: sin esto se oiría a sí mismo por los parlantes.
  micAbierto = estado === 'reposo' || estado === 'atenta' || estado === 'escuchando';
  entrada.atenta = micAbierto;
  actualizarOido();
}

function ponerEmocion(emocion) {
  versionDeEmocion++;
  personaje.ponerEmocion(emocion);
}

function reaccionarAlError() {
  ponerEmocion('triste');
  const version = versionDeEmocion;
  personaje.fallar();
  setTimeout(() => {
    if (version === versionDeEmocion) ponerEmocion('neutral');
  }, DURACION_DE_LA_TRISTEZA);
}

function empezarTurno() {
  enTurno = true;
  callada = false;
  respuestaCompleta = false;
  mensaje.disabled = true;
}

function descansar() {
  enTurno = false;
  mensaje.disabled = false;
  if (escribiendo) mensaje.focus();
  escribiendo = false;
  ponerEmocion('neutral');
  personaje.ladear(false);
  clearTimeout(finDeAtencion);
  if (hablo) atentaHasta = performance.now() + activacion.segundosDeConversacion * 1000;
  hablo = false;

  if (silenciado) return ponerEstado('silenciado');
  // El registro dura lo que diga el proceso principal, no la ventana de conversación.
  if (registrando) return ponerEstado('atenta');
  if (!activacion.frase || !conversando()) return ponerEstado('reposo');
  ponerEstado('atenta');
  finDeAtencion = setTimeout(descansar, atentaHasta - performance.now());
}

const entrada = new EntradaDeVoz({
  alEmpezar: () => {
    // Se decide al empezar la frase: si la atención vence a mitad, igual cuenta.
    clearTimeout(finDeAtencion);
    fraseParaElla = conversando();
    if (fraseParaElla) ponerEstado('escuchando');
  },
  alTerminar: (pcm16) => {
    empezarTurno();
    despiertaPorFrase = !fraseParaElla && Boolean(activacion.frase);
    // Sin conversación abierta no se sabe si le hablan a ella hasta transcribir,
    // así que deja de escuchar sin cambiar de cara.
    if (fraseParaElla) ponerEstado('pensando');
    else {
      micAbierto = false;
      entrada.atenta = false;
      actualizarOido();
    }
    window.asistente.enviarTurno(pcm16, fraseParaElla);
  },
});

// Si se calla pero el turno sigue (después de "dame un momento"), vuelve a
// la cara de pensar en vez de quedarse con la de hablar.
salida.alVaciar = () => {
  if (respuestaCompleta) descansar();
  else ponerEstado('pensando');
};

function cerrarRespuesta() {
  respuestaCompleta = true;
  if (!salida.ocupada) descansar();
}

window.asistente.alRecibir((evento) => {
  switch (evento.tipo) {
    case 'activacion':
      activacion = evento;
      if (activacion.frase) mostrar(`Di "${activacion.frase}" para hablarme.`);
      break;
    case 'aviso':
      mostrar(evento.texto);
      break;
    case 'progreso':
      // Solo cambia el globo: la cara de pensar sigue igual mientras trabaja.
      mostrar(evento.texto);
      break;
    case 'nota':
      // Va aparte del texto del globo, que cambia con cada frase que dice.
      globo.dataset.nota = evento.texto;
      break;
    case 'pausar-dibujo':
      personaje.pausar();
      break;
    case 'reanudar-dibujo':
      personaje.reanudar();
      break;
    case 'transcripcion':
      delete globo.dataset.nota;
      ponerEstado('pensando');
      mostrar(`${evento.ajena ? 'Voz no reconocida' : 'Tú'}: ${evento.texto}`);
      if (!evento.ajena && despiertaPorFrase) personaje.despertar();
      despiertaPorFrase = false;
      if (!evento.ajena && SALUDO.test(evento.texto)) personaje.saludar();
      break;
    case 'saludo':
      personaje.saludar();
      break;
    case 'registro':
      ponerRegistro(true);
      mostrar(evento.aviso ?? `Lee en voz alta (${evento.paso}/${evento.total}): «${evento.frase}»`);
      cerrarRespuesta();
      break;
    case 'registro-fin':
      ponerRegistro(false);
      mostrar(evento.texto, !evento.hecho);
      cerrarRespuesta();
      break;
    case 'emocion':
      ponerEmocion(evento.emocion);
      break;
    case 'cursor':
      personaje.mirarHacia(
        Math.max(-1, Math.min(1, evento.x / ALCANCE_DE_MIRADA.x)),
        Math.max(-1, Math.min(1, evento.y / ALCANCE_DE_MIRADA.y)),
      );
      break;
    case 'audio':
      if (callada) break;
      salida.encolar(evento.wav, () => {
        hablo = true;
        ponerEstado('hablando');
        mostrar(evento.texto);
        personaje.ladear(PREGUNTA.test(evento.texto.trimEnd()));
      });
      break;
    case 'nada':
      // Muestra lo que se entendió aunque no fuera para ella: así se ve por
      // qué no reaccionó cuando la frase de activación se transcribe distinto.
      if (evento.aviso) mostrar(evento.aviso);
      else if (evento.oido) mostrar(`Oí: «${evento.oido}». Di "${activacion.frase}" para hablarme.`);
      cerrarRespuesta();
      break;
    case 'fin':
      cerrarRespuesta();
      break;
    case 'error':
      mostrar(evento.texto, true);
      cerrarRespuesta();
      reaccionarAlError();
      break;
  }
});

formulario.addEventListener('submit', (e) => {
  e.preventDefault();
  const texto = mensaje.value.trim();
  if (!texto || enTurno) return;
  empezarTurno();
  escribiendo = true;
  despiertaPorFrase = false;
  mensaje.value = '';
  ponerEstado('pensando');
  window.asistente.enviarTexto(texto);
});

mensaje.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') mensaje.blur();
});

botonMiVoz.addEventListener('click', () => {
  if (registrando) window.asistente.cancelarRegistro();
  else if (!enTurno) window.asistente.registrarVoz();
});

botonSilenciar.addEventListener('click', () => {
  silenciado = !silenciado;
  botonSilenciar.textContent = silenciado ? 'En silencio' : 'Escuchando';
  botonSilenciar.setAttribute('aria-pressed', String(silenciado));
  if (!enTurno) descansar();
  actualizarOido();
  if (!silenciado && microfonoListo) window.asistente.escuchaLista();
});

// Indicador de que el micrófono está abierto, igual para la esfera y el modelo.
// esperando y oyendo son en reposo con frase de activación: un punto tenue, y
// barras tenues cuando capta voz aunque no sea para ella.
const oido = document.getElementById('oido');
const barrasDelOido = [...oido.querySelectorAll('.barra')];
const etiquetaDelOido = oido.querySelector('.etiqueta');
const PERFIL_DE_BARRAS = [0.5, 0.8, 1, 0.8, 0.5];
const ETIQUETAS_DEL_OIDO = { escuchando: 'Te escucho', pensando: 'Pensando' };
const GANANCIA_DE_BARRAS = 1.8;
const ESCALA_MINIMA_DE_BARRA = 0.15;
const ESCALA_FIJA_DE_BARRA = 0.6;
const INTERVALO_DE_ESPERA = 66;
const menosMovimiento = matchMedia('(prefers-reduced-motion: reduce)');
let marcoDelOido = null;
let ultimoDelOido = 0;

function estadoDelOido() {
  if (silenciado || !microfonoListo) return 'oculto';
  if (estadoVisible === 'pensando') return 'pensando';
  if (estadoVisible === 'atenta' || estadoVisible === 'escuchando') return 'escuchando';
  if (estadoVisible !== 'reposo' || !micAbierto) return 'oculto';
  if (conversando()) return 'escuchando';
  return entrada.hayVoz ? 'oyendo' : 'esperando';
}

function actualizarOido() {
  const nuevo = estadoDelOido();
  if (nuevo !== oido.dataset.estado) {
    oido.dataset.estado = nuevo;
    etiquetaDelOido.textContent = ETIQUETAS_DEL_OIDO[nuevo] ?? '';
    const conBarras = nuevo === 'oyendo' || nuevo === 'escuchando';
    const fija = conBarras && menosMovimiento.matches ? `scaleY(${ESCALA_FIJA_DE_BARRA})` : '';
    // Fuera de oyendo y escuchando, el CSS manda sobre las barras.
    for (const barra of barrasDelOido) barra.style.transform = fija;
  }
  planearOido();
}

function planearOido() {
  const estado = oido.dataset.estado;
  const animado = estado === 'esperando' || estado === 'oyendo' || (estado === 'escuchando' && !menosMovimiento.matches);
  if (marcoDelOido === null && animado && !document.hidden) marcoDelOido = requestAnimationFrame(cuadroDelOido);
}

function cuadroDelOido(t) {
  marcoDelOido = null;
  if (oido.dataset.estado === 'esperando' && t - ultimoDelOido < INTERVALO_DE_ESPERA) return planearOido();
  ultimoDelOido = t;
  actualizarOido();
  const estado = oido.dataset.estado;
  if ((estado === 'escuchando' || estado === 'oyendo') && !menosMovimiento.matches) {
    const nivel = entrada.nivel;
    barrasDelOido.forEach((barra, i) => {
      const altura = nivel * PERFIL_DE_BARRAS[i] * (0.85 + 0.15 * Math.sin(t / 120 + i * 1.7)) * GANANCIA_DE_BARRAS;
      barra.style.transform = `scaleY(${Math.max(ESCALA_MINIMA_DE_BARRA, Math.min(1, altura)).toFixed(3)})`;
    });
  }
}

document.addEventListener('visibilitychange', planearOido);
menosMovimiento.addEventListener('change', () => {
  oido.dataset.estado = 'oculto';
  actualizarOido();
});

// La ventana no tiene barra de título: se arrastra desde el personaje. Un
// clic que no llega a moverla cuenta como caricia.
let agarre = null;
escena.addEventListener('pointerdown', (e) => {
  agarre = { x: e.screenX, y: e.screenY, movido: false };
  escena.setPointerCapture(e.pointerId);
});
escena.addEventListener('pointermove', (e) => {
  if (!agarre) return;
  const dx = e.screenX - agarre.x;
  const dy = e.screenY - agarre.y;
  if (!agarre.movido && Math.hypot(dx, dy) < UMBRAL_DE_ARRASTRE) return;
  agarre = { x: e.screenX, y: e.screenY, movido: true };
  window.asistente.moverVentana(dx, dy);
});
escena.addEventListener('pointerup', () => {
  if (agarre && !agarre.movido) {
    // Mientras piensa o habla, el clic la interrumpe; el resto del tiempo es una caricia.
    if (enTurno) {
      callada = true;
      salida.callar();
      window.asistente.callar();
    } else {
      personaje.acariciar();
    }
  }
  agarre = null;
});

// Soltar una foto PNG o JPG sobre la ventana pide una maqueta 3D de ella.
const BYTES_MAXIMOS_DE_FOTO = 8_000_000;
const CARACTERES_MAXIMOS_DE_NOMBRE = 200;
const TIPOS_DE_FOTO = ['image/png', 'image/jpeg'];

window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  const foto = [...e.dataTransfer.files].find((archivo) => TIPOS_DE_FOTO.includes(archivo.type));
  if (!foto) return;
  if (foto.size > BYTES_MAXIMOS_DE_FOTO) return mostrar('Esa foto pesa más de 8 megas.', true);
  const bytes = new Uint8Array(await foto.arrayBuffer());
  if (enTurno) return mostrar('Espera a que termine lo que estoy haciendo.');
  empezarTurno();
  ponerEstado('pensando');
  window.asistente.enviarFoto(foto.name.slice(0, CARACTERES_MAXIMOS_DE_NOMBRE), bytes);
});

document.getElementById('ajustes').addEventListener('click', () => window.asistente.abrirAjustes());
document.getElementById('cerrar').addEventListener('click', () => window.asistente.cerrar());

// Hasta saber si hay modelo 3D, el dibujo 2D espera oculto; el que quede
// entra desde el borde derecho.
montarModelo()
  .catch((error) => {
    mostrar(`No pude cargar el modelo 3D (${error.message}). Si faltan las bibliotecas: npm install three @pixiv/three-vrm`, true);
    return null;
  })
  .then((modelo) => {
    escena.classList.remove('cargando');
    if (modelo && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      personaje.entrar();
    } else {
      escena.classList.add('entrando');
      // Sin modelo, además de deslizarse, la esfera crece al entrar.
      if (!modelo && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        debeEntrar = true;
        personaje.entrar();
      }
    }
  });

entrada.abrir().then(() => {
  microfonoListo = true;
  descansar();
  if (!silenciado) window.asistente.escuchaLista();
}, (error) => {
  mostrar(`No pude abrir el micrófono: ${error.message}. Revisa el permiso en Ajustes del Sistema > Privacidad y seguridad > Micrófono.`, true);
});
