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

  caja.append(etiqueta, ayuda, selector, uso, pista);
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
