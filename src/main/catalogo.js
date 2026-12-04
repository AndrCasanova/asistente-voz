// Candidatos por tarea, del mejor al más liviano. `minimoGB` es la memoria total
// del equipo; `requiereAceleracion` marca los que en el procesador serían
// demasiado lentos.
const TAREAS = {
  conversacion: {
    titulo: 'Conversación',
    para: 'Habla contigo y entiende tus órdenes.',
    // El intérprete de órdenes está evaluado con llama3.2:3b (25 de 26): no se sube de ahí por defecto.
    candidatos: [
      { nombre: 'llama3.2:3b', minimoGB: 8 },
      { nombre: 'llama3.2:1b', minimoGB: 4 },
    ],
    extras: [
      { nombre: 'qwen2.5:3b', minimoGB: 8, nota: 'no está evaluado con las órdenes de Nube' },
      { nombre: 'gemma3:4b', minimoGB: 8, nota: 'no está evaluado con las órdenes de Nube' },
      { nombre: 'qwen2.5:7b', minimoGB: 16, nota: 'no está evaluado con las órdenes de Nube' },
      { nombre: 'llama3.1:8b', minimoGB: 16, nota: 'no está evaluado con las órdenes de Nube' },
    ],
  },
  programacion: {
    titulo: 'Programación',
    para: 'Escribe el código cuando le pides un programa.',
    candidatos: [
      { nombre: 'qwen2.5-coder:7b', minimoGB: 16 },
      { nombre: 'qwen2.5-coder:3b', minimoGB: 8 },
      { nombre: 'qwen2.5-coder:1.5b', minimoGB: 4 },
    ],
    extras: [
      { nombre: 'deepseek-coder:6.7b', minimoGB: 16, nota: 'alternativa para escribir código' },
      { nombre: 'qwen2.5-coder:14b', minimoGB: 32, requiereAceleracion: true, nota: 'el más capaz; necesita gráfica o chip con aceleración' },
    ],
  },
  vision: {
    titulo: 'Visión',
    para: 'Mira una foto y diseña la maqueta 3D.',
    candidatos: [
      { nombre: 'qwen3-vl:8b-instruct', minimoGB: 16, requiereAceleracion: true },
      { nombre: 'qwen3-vl:4b-instruct', minimoGB: 8 },
      { nombre: 'qwen3-vl:2b-instruct', minimoGB: 4 },
    ],
    extras: [
      { nombre: 'gemma3:4b', minimoGB: 8, nota: 'las maquetas están afinadas con qwen3-vl' },
      { nombre: 'qwen2.5vl:3b', minimoGB: 8, nota: 'las maquetas están afinadas con qwen3-vl' },
      { nombre: 'qwen2.5vl:7b', minimoGB: 16, nota: 'las maquetas están afinadas con qwen3-vl' },
      { nombre: 'llava:7b', minimoGB: 16, nota: 'las maquetas están afinadas con qwen3-vl' },
    ],
  },
  oido: {
    titulo: 'Oído',
    para: 'Convierte tu voz en texto (whisper.cpp).',
    candidatos: [
      { nombre: 'medium', minimoGB: 16, requiereAceleracion: true },
      { nombre: 'small', minimoGB: 8 },
      { nombre: 'base', minimoGB: 4 },
    ],
  },
};

const NOMBRES_DE_TAREAS = Object.keys(TAREAS);
const OIDOS = TAREAS.oido.candidatos.map((c) => c.nombre);
const archivoDeOido = (nombre) => `modelos/ggml-${nombre}.bin`;

// Una memoria de 16 GB instalada se reporta algo por debajo (la gráfica
// integrada se queda con una parte): se acepta hasta un 10 % menos.
const TOLERANCIA_DE_MEMORIA = 0.9;

function cabe(candidato, equipo) {
  if (equipo.memoriaGB < candidato.minimoGB * TOLERANCIA_DE_MEMORIA) return false;
  return !(candidato.requiereAceleracion && equipo.acelerador === 'cpu');
}

// Si ninguno cabe (menos de 4 GB), se devuelve el más liviano.
function recomendado(tarea, equipo) {
  const { candidatos } = TAREAS[tarea];
  return (candidatos.find((c) => cabe(c, equipo)) ?? candidatos.at(-1)).nombre;
}

// Ollama llama 'x:latest' a lo que se descargó sin etiqueta.
const conEtiqueta = (nombre) => (nombre.includes(':') ? nombre : `${nombre}:latest`);

function estaInstalado(nombre, instalados) {
  const buscado = conEtiqueta(nombre);
  return instalados.some((i) => conEtiqueta(i) === buscado);
}

function elegirAutomatico(tarea, equipo, instalados) {
  const sugerido = recomendado(tarea, equipo);
  if (estaInstalado(sugerido, instalados)) return { nombre: sugerido, instalado: true, recomendado: sugerido };
  const alternativa = TAREAS[tarea].candidatos.find((c) => cabe(c, equipo) && estaInstalado(c.nombre, instalados));
  if (alternativa) return { nombre: alternativa.nombre, instalado: true, recomendado: sugerido };
  return { nombre: sugerido, instalado: false, recomendado: sugerido };
}

// Lo que se puede instalar desde Ajustes para una tarea: candidatos y extras
// que aún no están, primero los que caben. El oído lo descarga el instalador.
function instalables(tarea, equipo, instalados) {
  if (tarea === 'oido') return [];
  const { candidatos, extras = [] } = TAREAS[tarea];
  const sugerido = recomendado(tarea, equipo);
  const lista = [...candidatos, ...extras]
    .filter((c) => !estaInstalado(c.nombre, instalados))
    .map((c) => ({ nombre: c.nombre, cabe: cabe(c, equipo), recomendado: c.nombre === sugerido, nota: c.nota ?? null }));
  return [...lista.filter((c) => c.cabe), ...lista.filter((c) => !c.cabe)];
}

// Lista blanca de lo que Ajustes puede descargar.
function esDelCatalogo(nombre) {
  return NOMBRES_DE_TAREAS.some(
    (tarea) => tarea !== 'oido' && [...TAREAS[tarea].candidatos, ...(TAREAS[tarea].extras ?? [])].some((c) => c.nombre === nombre),
  );
}

module.exports = { TAREAS, NOMBRES_DE_TAREAS, OIDOS, archivoDeOido, recomendado, elegirAutomatico, estaInstalado, instalables, esDelCatalogo };
