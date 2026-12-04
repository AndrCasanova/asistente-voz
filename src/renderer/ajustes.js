const ORIGENES = {
  automatico: 'automático, según este equipo',
  ajustes: 'elegido por ti',
  config: 'de config.json',
};

const equipo = document.getElementById('equipo');
const avisos = document.getElementById('avisos');
const tareas = document.getElementById('tareas');
const botonGuardar = document.getElementById('guardar');
const estado = document.getElementById('estado');

const etiquetas = { sistema: 'Sistema', procesador: 'Procesador', memoria: 'Memoria', grafica: 'Gráfica', aceleracion: 'Aceleración' };

function mostrarEstado(texto, error = false) {
  estado.textContent = texto;
  estado.classList.toggle('error', error);
}

function pintarEquipo(resumen) {
  equipo.replaceChildren();
  for (const [clave, titulo] of Object.entries(etiquetas)) {
    const dt = document.createElement('dt');
    dt.textContent = titulo;
    const dd = document.createElement('dd');
    dd.textContent = resumen[clave];
    equipo.append(dt, dd);
  }
}

function etiquetaDeOpcion(opcion, recomendado) {
  const notas = [];
  if (opcion.nombre === recomendado) notas.push('recomendado');
  if (!opcion.instalado) notas.push('falta');
  return notas.length ? `${opcion.nombre} (${notas.join(', ')})` : opcion.nombre;
}

const FORMATO = { minimumFractionDigits: 1, maximumFractionDigits: 1 };

function tamano(bytes, unidad) {
  return (bytes / (unidad === 'GB' ? 1e9 : 1e6)).toLocaleString('es', FORMATO);
}

function textoDeProgreso({ estado, completado, total }) {
  if (!total) return estado;
  const unidad = total >= 1e9 ? 'GB' : 'MB';
  return `descargando ${tamano(completado, unidad)} de ${tamano(total, unidad)} ${unidad}`;
}

const ETIQUETAS_DE_CABIDA = { recomendado: 'recomendado', cabe: 'cabe en tu equipo', justo: 'puede ir lento o no caber' };

function etiquetaDeCabida(modelo) {
  if (modelo.recomendado) return ETIQUETAS_DE_CABIDA.recomendado;
  return modelo.cabe ? ETIQUETAS_DE_CABIDA.cabe : ETIQUETAS_DE_CABIDA.justo;
}

// Solo hay una descarga a la vez: una barra y un botón de cancelar para toda la ventana.
let quitarEscucha = null;

function ocuparBotones(ocupado) {
  for (const boton of tareas.querySelectorAll('button.instalar')) boton.disabled = ocupado;
}

async function instalar(nombre, fila) {
  ocuparBotones(true);
  mostrarEstado('');
  const barra = document.createElement('progress');
  barra.max = 100;
  const texto = document.createElement('span');
  texto.className = 'avance';
  const cancelar = document.createElement('button');
  cancelar.type = 'button';
  cancelar.className = 'cancelar';
  cancelar.textContent = 'Cancelar';
  cancelar.addEventListener('click', () => {
    cancelar.disabled = true;
    window.ajustes.cancelar();
  });
  const avance = document.createElement('div');
  avance.className = 'progreso';
  avance.append(barra, texto, cancelar);
  fila.append(avance);
  texto.textContent = 'iniciando...';

  quitarEscucha?.();
  quitarEscucha = window.ajustes.alProgresar((datos) => {
    if (datos.nombre !== nombre) return;
    if (datos.total) barra.value = Math.min(100, (datos.completado / datos.total) * 100);
    else barra.removeAttribute('value');
    texto.textContent = textoDeProgreso(datos);
  });
  try {
    const respuesta = await window.ajustes.instalar(nombre);
    if (respuesta?.error) {
      avance.remove();
      mostrarEstado(respuesta.error, true);
    } else {
      pintar(respuesta);
      mostrarEstado(`${nombre} instalado.`);
    }
  } catch {
    avance.remove();
    mostrarEstado('No pude instalar el modelo.', true);
  } finally {
    quitarEscucha?.();
    quitarEscucha = null;
    ocuparBotones(false);
  }
}

function pintarInstalables(tarea, modelos) {
  const seccion = document.createElement('div');
  seccion.className = 'instalables';
  if (tarea === 'oido') {
    const aviso = document.createElement('p');
    aviso.className = 'uso';
    aviso.textContent = 'Los modelos de oído los descarga el instalador.';
    seccion.append(aviso);
    return seccion;
  }
  if (!modelos.length) return seccion;
  const titulo = document.createElement('h3');
  titulo.textContent = 'Otros modelos que puedes instalar';
  seccion.append(titulo);
  for (const modelo of modelos) {
    const fila = document.createElement('div');
    fila.className = 'modelo';
    const cabecera = document.createElement('div');
    cabecera.className = 'cabecera';
    const nombre = document.createElement('strong');
    nombre.textContent = modelo.nombre;
    const cabida = document.createElement('span');
    cabida.className = modelo.cabe ? 'etiqueta' : 'etiqueta justo';
    cabida.textContent = etiquetaDeCabida(modelo);
    const boton = document.createElement('button');
    boton.type = 'button';
    boton.className = 'instalar';
    boton.textContent = 'Instalar';
    boton.addEventListener('click', () => instalar(modelo.nombre, fila));
    cabecera.append(nombre, cabida, boton);
    fila.append(cabecera);
    if (modelo.nota) {
      const nota = document.createElement('small');
      nota.textContent = modelo.nota;
      fila.append(nota);
    }
    seccion.append(fila);
  }
  return seccion;
}

function pintarTarea(datos) {
  const { tarea, titulo, para, eleccion, efectivo, opciones } = datos;
  const caja = document.createElement('div');
  caja.className = 'tarea';

  const etiqueta = document.createElement('label');
  etiqueta.htmlFor = `modelo-${tarea}`;
  etiqueta.textContent = titulo;
  const ayuda = document.createElement('small');
  ayuda.textContent = para;

  const selector = document.createElement('select');
  selector.id = `modelo-${tarea}`;
  selector.dataset.tarea = tarea;
  const automatico = document.createElement('option');
  automatico.value = 'auto';
  automatico.textContent = `Automático (recomendado: ${efectivo.recomendado})`;
  selector.append(automatico);
  for (const opcion of opciones) {
    const elemento = document.createElement('option');
    elemento.value = opcion.nombre;
    elemento.textContent = etiquetaDeOpcion(opcion, efectivo.recomendado);
    selector.append(elemento);
  }
  selector.value = eleccion;

  const uso = document.createElement('p');
  uso.className = 'uso';
  uso.textContent = `Ahora usa ${efectivo.nombre}: ${ORIGENES[efectivo.origen]}.`;

  const pista = document.createElement('p');
  pista.className = 'pista';
  const pistaDe = () => {
    const nombre = selector.value === 'auto' ? efectivo.recomendado : selector.value;
    return opciones.find((o) => o.nombre === nombre)?.pista ?? '';
  };
  pista.textContent = pistaDe();
  selector.addEventListener('change', () => {
    pista.textContent = pistaDe();
    mostrarEstado('');
  });

  caja.append(etiqueta, ayuda, selector, uso, pista, pintarInstalables(tarea, datos.instalables ?? []));
  return caja;
}

function pintar(datos) {
  pintarEquipo(datos.equipo);
  avisos.textContent = datos.avisos.join(' ');
  tareas.replaceChildren(...datos.tareas.map(pintarTarea));
}

async function guardar() {
  const preferencias = {};
  for (const selector of tareas.querySelectorAll('select')) preferencias[selector.dataset.tarea] = selector.value;
  botonGuardar.disabled = true;
  try {
    const respuesta = await window.ajustes.guardar(preferencias);
    if (respuesta?.error) return mostrarEstado(respuesta.error, true);
    pintar(respuesta);
    mostrarEstado('Guardado, ya se usa.');
  } catch {
    mostrarEstado('No pude guardar los ajustes.', true);
  } finally {
    botonGuardar.disabled = false;
  }
}

botonGuardar.addEventListener('click', guardar);
window.ajustes.leer().then(pintar, () => mostrarEstado('No pude leer los ajustes.', true));
