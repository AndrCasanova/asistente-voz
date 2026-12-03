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
  },
  programacion: {
    titulo: 'Programación',
    para: 'Escribe el código cuando le pides un programa.',
    candidatos: [
      { nombre: 'qwen2.5-coder:7b', minimoGB: 16 },
      { nombre: 'qwen2.5-coder:3b', minimoGB: 8 },
      { nombre: 'qwen2.5-coder:1.5b', minimoGB: 4 },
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

module.exports = { TAREAS, NOMBRES_DE_TAREAS, OIDOS, archivoDeOido, recomendado, elegirAutomatico, estaInstalado };
