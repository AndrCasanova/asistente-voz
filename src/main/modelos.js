const fs = require('node:fs');
const path = require('node:path');
const { NOMBRES_DE_TAREAS, OIDOS, elegirAutomatico, estaInstalado } = require('./catalogo');

const NOMBRE_DE_OLLAMA = /^[a-z0-9][a-z0-9._:/-]{0,99}$/i;
const ARCHIVO = 'modelos.json';

function valorValido(tarea, valor) {
  if (valor === 'auto') return true;
  if (typeof valor !== 'string') return false;
  return tarea === 'oido' ? OIDOS.includes(valor) : NOMBRE_DE_OLLAMA.test(valor);
}

// Devuelve solo lo válido y, aparte, un aviso por cada cosa que se ignoró.
function validarPreferencias(datos) {
  const preferencias = {};
  const avisos = [];
  if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) {
    return { preferencias, avisos: ['modelos.json no tiene el formato esperado; se ignora.'] };
  }
  for (const [tarea, valor] of Object.entries(datos)) {
    if (!NOMBRES_DE_TAREAS.includes(tarea)) avisos.push(`modelos.json: ignoré la tarea desconocida "${tarea}".`);
    else if (!valorValido(tarea, valor)) avisos.push(`modelos.json: ignoré el valor de "${tarea}" porque no es válido.`);
    else preferencias[tarea] = valor;
  }
  return { preferencias, avisos };
}

function leerPreferencias(raiz) {
  let texto;
  try {
    texto = fs.readFileSync(path.join(raiz, ARCHIVO), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { preferencias: {}, avisos: [] };
    return { preferencias: {}, avisos: [`No pude leer ${ARCHIVO}: ${error.message}`] };
  }
  try {
    return validarPreferencias(JSON.parse(texto));
  } catch {
    return { preferencias: {}, avisos: [`${ARCHIVO} no es un JSON válido; se ignora.`] };
  }
}

// Escribe en un archivo temporal y lo renombra, para que un corte a mitad de
// la escritura no deje el archivo a medias.
function guardarPreferencias(raiz, datos) {
  const { preferencias, avisos } = validarPreferencias(datos);
  if (avisos.length) throw new Error(avisos[0]);
  const destino = path.join(raiz, ARCHIVO);
  const temporal = `${destino}.${process.pid}.tmp`;
  fs.writeFileSync(temporal, `${JSON.stringify(preferencias, null, 2)}\n`);
  fs.renameSync(temporal, destino);
  return preferencias;
}

// instalados: { ollama: nombres de los modelos de Ollama, oido: ['base', ...] }.
// preferencias: lo de modelos.json. config: lo que traiga config.json por tarea.
// Orden: modelos.json (incluido "auto") > config.json > automático.
function resolverModelos({ equipo, instalados, preferencias = {}, config = {} }) {
  const resultado = {};
  for (const tarea of NOMBRES_DE_TAREAS) {
    const disponibles = tarea === 'oido' ? instalados.oido : instalados.ollama;
    const automatico = elegirAutomatico(tarea, equipo, disponibles);
    const preferida = preferencias[tarea];
    const deConfig = config[tarea];
    let nombre = automatico.nombre;
    let origen = 'automatico';
    if (preferida && preferida !== 'auto') {
      nombre = preferida;
      origen = 'ajustes';
    } else if (!preferida && deConfig) {
      nombre = deConfig;
      origen = 'config';
    }
    resultado[tarea] = {
      nombre,
      origen,
      instalado: origen === 'automatico' ? automatico.instalado : estaInstalado(nombre, disponibles),
      recomendado: automatico.recomendado,
    };
  }
  return resultado;
}

module.exports = { validarPreferencias, leerPreferencias, guardarPreferencias, resolverModelos };
