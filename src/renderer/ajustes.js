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
const fichas = document.getElementById('fichas');
const correo = document.getElementById('correo');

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

function pintarFichas(datos) {
  const elegida = fichas.querySelector('select')?.value;
  const etiqueta = document.createElement('label');
  etiqueta.htmlFor = 'fichas-activas';
  etiqueta.textContent = 'Fichas activas';
  const ayuda = document.createElement('small');
  ayuda.textContent = 'Si lo que preguntas coincide con las fichas del perfil, Nube responde solo con esos datos.';

  const selector = document.createElement('select');
  selector.id = 'fichas-activas';
  const ninguna = document.createElement('option');
  ninguna.value = '';
  ninguna.textContent = 'Ninguna';
  selector.append(ninguna);
  for (const perfil of datos.perfiles) {
    const opcion = document.createElement('option');
    opcion.value = perfil.nombre;
    opcion.textContent = `${perfil.nombre} (${perfil.cantidad} ${perfil.cantidad === 1 ? 'ficha' : 'fichas'})`;
    selector.append(opcion);
  }
  // Al volver de editar el archivo se conserva lo que ya había elegido sin guardar.
  const nombres = datos.perfiles.map((perfil) => perfil.nombre);
  selector.value = [elegida, datos.activas].find((nombre) => nombre !== undefined && (nombre === '' || nombres.includes(nombre))) ?? '';

  const rol = document.createElement('p');
  rol.className = 'uso';
  const rolDe = () => datos.perfiles.find((perfil) => perfil.nombre === selector.value)?.rol ?? '';
  rol.textContent = rolDe();
  selector.addEventListener('change', () => {
    rol.textContent = rolDe();
    mostrarEstado('');
  });

  const editar = document.createElement('button');
  editar.type = 'button';
  editar.className = 'fichas-editar';
  editar.textContent = 'Editar fichas';
  editar.addEventListener('click', editarFichas);

  fichas.replaceChildren(etiqueta, ayuda, selector, rol, editar);
  if (datos.avisos.length) {
    const lista = document.createElement('ul');
    lista.className = 'avisos-de-fichas';
    for (const aviso of datos.avisos) {
      const item = document.createElement('li');
      item.textContent = aviso;
      lista.append(item);
    }
    fichas.append(lista);
  }
}

async function editarFichas() {
  try {
    const respuesta = await window.ajustes.editarFichas();
    if (respuesta?.error) return mostrarEstado(respuesta.error, true);
    pintarFichas(respuesta);
    mostrarEstado('Abrí fichas.json. Al guardarlo en el editor, vuelve aquí para verlo.');
  } catch {
    mostrarEstado('No pude abrir las fichas.', true);
  }
}

// Al volver del editor se relee solo la sección de fichas, para no pisar
// elecciones de modelos que aún no se guardaron.
function recargarFichas() {
  window.ajustes.leer().then((datos) => datos?.fichas && pintarFichas(datos.fichas), () => {});
}

// La sección de correo se arma una sola vez: así lo escrito en los campos no se
// pierde cuando el resto de Ajustes se vuelve a pintar.
const campos = {};

function construirCorreo() {
  const estadoDeCuenta = document.createElement('p');
  estadoDeCuenta.className = 'uso';
  const etiquetaDireccion = document.createElement('label');
  etiquetaDireccion.htmlFor = 'correo-usuario';
  etiquetaDireccion.textContent = 'Dirección de Gmail';
  const direccion = document.createElement('input');
  direccion.id = 'correo-usuario';
  direccion.type = 'text';
  direccion.autocomplete = 'off';
  direccion.maxLength = 254;
  const etiquetaClave = document.createElement('label');
  etiquetaClave.htmlFor = 'correo-clave';
  etiquetaClave.textContent = 'Contraseña de aplicación (16 letras)';
  const clave = document.createElement('input');
  clave.id = 'correo-clave';
  clave.type = 'password';
  clave.autocomplete = 'off';
  clave.maxLength = 64;

  const boton = (texto, clase, accion) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = clase;
    b.textContent = texto;
    b.addEventListener('click', accion);
    return b;
  };
  const guardarBoton = boton('Guardar', 'correo-boton', guardarCorreo);
  const probarBoton = boton('Probar conexión', 'correo-boton secundario', probarCorreo);
  const quitarBoton = boton('Quitar cuenta', 'correo-boton secundario', quitarCorreo);
  const filaDeBotones = document.createElement('div');
  filaDeBotones.className = 'correo-botones';
  filaDeBotones.append(guardarBoton, probarBoton, quitarBoton);

  const enlace = boton('Crear contraseña de aplicación', 'correo-boton secundario', abrirEnlaceDeContrasenas);
  const mensaje = document.createElement('p');
  mensaje.setAttribute('role', 'status');
  const ayuda = document.createElement('small');
  ayuda.className = 'correo-ayuda';
  ayuda.textContent =
    'Hace falta tener activada la verificación en dos pasos en tu cuenta de Google. ' +
    'La contraseña se guarda cifrada en este equipo y puedes revocarla cuando quieras en tu cuenta de Google.';

  correo.append(estadoDeCuenta, etiquetaDireccion, direccion, etiquetaClave, clave, filaDeBotones, enlace, mensaje, ayuda);
  Object.assign(campos, { estadoDeCuenta, direccion, clave, mensaje, botones: [guardarBoton, probarBoton, quitarBoton, enlace] });
}

function mostrarCorreo(texto, error = false) {
  campos.mensaje.textContent = texto;
  campos.mensaje.classList.toggle('error', error);
}

function pintarCorreo(datos) {
  const usuario = datos?.usuario ?? null;
  campos.estadoDeCuenta.textContent = usuario ? `Conectado como ${usuario}` : 'Sin configurar';
  if (usuario && !campos.direccion.value) campos.direccion.value = usuario;
}

// Nunca se vuelve a pintar la contraseña: después de guardar, el campo queda vacío.
async function conCorreo(trabajo, falla) {
  for (const b of campos.botones) b.disabled = true;
  try {
    return await trabajo();
  } catch {
    mostrarCorreo(falla, true);
    return null;
  } finally {
    for (const b of campos.botones) b.disabled = false;
  }
}

async function guardarCorreo() {
  const respuesta = await conCorreo(() => window.ajustes.correoGuardar(campos.direccion.value.trim(), campos.clave.value), 'No pude guardar la cuenta.');
  if (!respuesta) return;
  if (respuesta.error) return mostrarCorreo(respuesta.error, true);
  campos.clave.value = '';
  pintarCorreo(respuesta.correo);
  mostrarCorreo(respuesta.aviso ? `Guardada. ${respuesta.aviso}` : 'Guardada.');
}

async function probarCorreo() {
  mostrarCorreo('Probando...');
  const respuesta = await conCorreo(() => window.ajustes.correoProbar(), 'No pude probar la conexión.');
  if (!respuesta) return;
  mostrarCorreo(respuesta.error ?? respuesta.mensaje, Boolean(respuesta.error));
}

async function quitarCorreo() {
  const respuesta = await conCorreo(() => window.ajustes.correoQuitar(), 'No pude quitar la cuenta.');
  if (!respuesta) return;
  if (respuesta.error) return mostrarCorreo(respuesta.error, true);
  campos.direccion.value = '';
  campos.clave.value = '';
  pintarCorreo(respuesta.correo);
  mostrarCorreo('Cuenta quitada.');
}

async function abrirEnlaceDeContrasenas() {
  const respuesta = await conCorreo(() => window.ajustes.correoEnlace(), 'No pude abrir el navegador.');
  if (respuesta?.error) mostrarCorreo(respuesta.error, true);
}

construirCorreo();

function pintar(datos) {
  pintarEquipo(datos.equipo);
  pintarFichas(datos.fichas);
  pintarCorreo(datos.correo);
  avisos.textContent = datos.avisos.join(' ');
  tareas.replaceChildren(...datos.tareas.map(pintarTarea));
}

async function guardar() {
  const preferencias = {};
  for (const selector of tareas.querySelectorAll('select')) preferencias[selector.dataset.tarea] = selector.value;
  const perfil = document.getElementById('fichas-activas');
  if (perfil) preferencias.fichas = perfil.value || null;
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
window.addEventListener('focus', recargarFichas);
window.ajustes.leer().then(pintar, () => mostrarEstado('No pude leer los ajustes.', true));
