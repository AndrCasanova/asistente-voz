const datos = document.getElementById('datos');
const asunto = document.getElementById('asunto');
const cuerpo = document.getElementById('cuerpo');
const resultado = document.getElementById('resultado');
const botonEnviar = document.getElementById('enviar');
const botonBorrador = document.getElementById('borrador');
const botonCancelar = document.getElementById('cancelar');

let destinatario = '';

function mostrar(texto, clase = '') {
  resultado.textContent = texto;
  resultado.className = clase;
}

function ocupar(ocupado) {
  for (const control of [asunto, cuerpo, botonEnviar, botonBorrador]) control.disabled = ocupado;
}

function fila(titulo, valor) {
  const dt = document.createElement('dt');
  dt.textContent = titulo;
  const dd = document.createElement('dd');
  dd.textContent = valor;
  datos.append(dt, dd);
}

function pedido() {
  return { asunto: asunto.value, cuerpo: cuerpo.value };
}

// Después de un envío (bien o mal) ya no queda nada pendiente: solo se puede cerrar.
function terminar() {
  ocupar(true);
  botonCancelar.textContent = 'Cerrar';
}

async function enviar() {
  ocupar(true);
  botonCancelar.disabled = true;
  mostrar('Enviando...');
  try {
    const respuesta = await window.correo.enviar(pedido());
    if (respuesta?.ok) {
      mostrar(`Google aceptó el correo para ${destinatario}. Eso no garantiza que llegue.`, 'listo');
      terminar();
    } else if (respuesta?.incierto) {
      mostrar(respuesta.error, 'error');
      terminar();
    } else {
      mostrar(respuesta?.error ?? 'No pude enviar el correo.', 'error');
      // Sin correo pendiente no hay nada más que hacer aquí.
      if (!(await window.correo.leer())) terminar();
      else ocupar(false);
    }
  } catch {
    mostrar('No supe si el correo salió. Revisa Enviados antes de repetir.', 'error');
    terminar();
  } finally {
    botonCancelar.disabled = false;
  }
}

async function comoBorrador() {
  ocupar(true);
  try {
    const respuesta = await window.correo.borrador(pedido());
    if (respuesta?.error) {
      mostrar(respuesta.error, 'error');
      ocupar(false);
    }
  } catch {
    mostrar('No pude abrir el borrador.', 'error');
    ocupar(false);
  }
}

async function iniciar() {
  const borrador = await window.correo.leer();
  if (!borrador) {
    mostrar('No hay ningún correo pendiente.');
    botonCancelar.textContent = 'Cerrar';
    return;
  }
  destinatario = borrador.para;
  fila('De', borrador.de);
  fila('Para', borrador.para);
  asunto.value = borrador.asunto;
  cuerpo.value = borrador.cuerpo;
  ocupar(false);
}

botonEnviar.addEventListener('click', enviar);
botonBorrador.addEventListener('click', comoBorrador);
botonCancelar.addEventListener('click', () => window.correo.cancelar());
iniciar().catch(() => mostrar('No pude leer el correo pendiente.', 'error'));
