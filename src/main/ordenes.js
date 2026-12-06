const { pedirJSON } = require('./llm');
const { nombresDeLugares } = require('./archivos');

// El intérprete escribe lo mínimo: cada palabra de su respuesta cuesta unos 40
// ms en un modelo local, así que el volumen va en el nombre de la acción y el
// lugar solo aparece cuando hace falta.
const VOLUMEN_DE = {
  subir_volumen: 'subir',
  bajar_volumen: 'bajar',
  quitar_sonido: 'silenciar',
  poner_sonido: 'activar',
};
const ACCIONES = [
  'abrir_aplicacion',
  'crear_carpeta',
  'abrir_carpeta',
  'mover_a_papelera',
  'buscar_en_internet',
  ...Object.keys(VOLUMEN_DE),
  'recordar',
  'olvidar',
  'leer_archivo',
  'crear_documento',
  'crear_imagen',
  'escribir_codigo',
  'crear_maqueta',
  'ajustar_maqueta',
  'mover_archivo',
  'escribir_correo',
];
const NECESITAN_TEXTO = [
  'abrir_aplicacion',
  'crear_carpeta',
  'mover_a_papelera',
  'buscar_en_internet',
  'recordar',
  'olvidar',
  'leer_archivo',
  'crear_documento',
  'crear_imagen',
  'escribir_codigo',
  'crear_maqueta',
  'ajustar_maqueta',
  'mover_archivo',
];

// Las carpetas las define el usuario en config.json, así que el esquema y las
// instrucciones se arman cada vez con la lista vigente.
function esquema() {
  return {
    type: 'object',
    properties: {
      accion: { type: 'string', enum: [...ACCIONES, 'ninguna'] },
      texto: { type: 'string' },
      lugar: { type: 'string', enum: nombresDeLugares() },
      destino: { type: 'string', enum: [...nombresDeLugares(), 'ninguno'] },
    },
    required: ['accion'],
    additionalProperties: false,
  };
}

// Lo que el modelo ve del sistema: el nombre y un ejemplo de aplicación que
// suene natural allí.
const SISTEMA_DEL_PROMPT = {
  win32: { nombre: 'Windows', ejemplo: 'abre Google Chrome -> {"accion":"abrir_aplicacion","texto":"Google Chrome"}' },
  darwin: { nombre: 'macOS', ejemplo: 'abre Safari -> {"accion":"abrir_aplicacion","texto":"Safari"}' },
};

function instrucciones(plataforma = process.platform) {
  const sistema = SISTEMA_DEL_PROMPT[plataforma] ?? SISTEMA_DEL_PROMPT.darwin;
  return `Eres el intérprete de órdenes de un asistente de escritorio en ${sistema.nombre}. Lee lo que dijo el usuario y responde solo con un objeto JSON:
- "accion": abrir_aplicacion, crear_carpeta, abrir_carpeta, mover_a_papelera, buscar_en_internet, subir_volumen, bajar_volumen, quitar_sonido, poner_sonido, recordar, olvidar, leer_archivo, crear_documento, crear_imagen, escribir_codigo, crear_maqueta, ajustar_maqueta, mover_archivo, escribir_correo o ninguna.
- "texto": solo si la acción lo necesita: el nombre de la aplicación, de la carpeta o del archivo, lo que hay que buscar, el dato que hay que recordar u olvidar, el tema del documento, lo que hay que programar con las palabras del usuario, la descripción de la imagen traducida al inglés, el nombre de la foto o la descripción del objeto para una maqueta 3D, el cambio que se pide a la maqueta, el nombre del archivo que hay que mover, o, en un correo, todo lo que el usuario dijo de él (a quién, el asunto, qué decirle), sin resumir; se omite si no dijo nada más.
- "lugar": solo para carpetas y archivos, y solo si el usuario dice dónde: ${nombresDeLugares().join(', ')}. En mover_archivo es la carpeta donde está el archivo.
- "destino": solo en mover_archivo, la carpeta a la que va el archivo: ${nombresDeLugares().join(', ')}. En las demás acciones se omite.
Usa "ninguna" cuando el usuario conversa, pregunta algo o pide algo que no está en la lista, como contar o explicar. Las carpetas solo se crean cuando pide una carpeta, los documentos solo cuando pide un documento, un Word o un informe, escribir_codigo cuando pide un programa, un script, una función o una página web, crear_maqueta cuando pide una maqueta o un modelo 3D de una foto o de un objeto, ajustar_maqueta cuando pide cambiar la maqueta que acaba de hacer, mover_archivo cuando pide mover o pasar un archivo a otra carpeta, y escribir_correo cuando pide escribir, mandar o enviar un correo, un mail o un email: prepara un correo y lo abre listo para que el usuario lo revise y lo envíe.

Ejemplos:
${sistema.ejemplo}
ábreme la calculadora por favor -> {"accion":"abrir_aplicacion","texto":"Calculadora"}
crea una carpeta que se llame tareas en documentos -> {"accion":"crear_carpeta","texto":"Tareas","lugar":"documentos"}
hazme una carpeta nueva llamada fotos del viaje -> {"accion":"crear_carpeta","texto":"Fotos del viaje"}
abre la carpeta de descargas -> {"accion":"abrir_carpeta","lugar":"descargas"}
abre la carpeta proyectos que está en documentos -> {"accion":"abrir_carpeta","texto":"Proyectos","lugar":"documentos"}
borra la carpeta pruebas del escritorio -> {"accion":"mover_a_papelera","texto":"Pruebas","lugar":"escritorio"}
busca recetas de arepas -> {"accion":"buscar_en_internet","texto":"recetas de arepas"}
baja un poco el volumen -> {"accion":"bajar_volumen"}
quita el sonido -> {"accion":"quitar_sonido"}
recuerda que mi color favorito es el azul -> {"accion":"recordar","texto":"mi color favorito es el azul"}
olvida lo del parcial -> {"accion":"olvidar","texto":"parcial"}
olvida todo lo que te he dicho -> {"accion":"olvidar","texto":"todo"}
lee el archivo notas de descargas -> {"accion":"leer_archivo","texto":"notas","lugar":"descargas"}
¿qué dice el pdf del parcial sobre el examen final? -> {"accion":"leer_archivo","texto":"parcial"}
resume el documento proyecto que está en el escritorio -> {"accion":"leer_archivo","texto":"proyecto","lugar":"escritorio"}
hazme un documento de Word sobre la fotosíntesis -> {"accion":"crear_documento","texto":"la fotosíntesis"}
escribe un informe sobre redes neuronales y guárdalo en documentos -> {"accion":"crear_documento","texto":"redes neuronales","lugar":"documentos"}
dibújame un lobo azul aullándole a la luna -> {"accion":"crear_imagen","texto":"a blue wolf howling at the moon"}
crea una imagen de un gato astronauta en descargas -> {"accion":"crear_imagen","texto":"a cat astronaut in space","lugar":"descargas"}
prográmame una calculadora en Python -> {"accion":"escribir_codigo","texto":"una calculadora en Python"}
hazme un script que renombre fotos y guárdalo en documentos -> {"accion":"escribir_codigo","texto":"un script que renombre fotos","lugar":"documentos"}
escribe una página web con un botón que cambie de color -> {"accion":"escribir_codigo","texto":"una página web con un botón que cambie de color"}
hazme una maqueta 3D de la foto del gato -> {"accion":"crear_maqueta","texto":"gato"}
convierte en 3D la foto perro de descargas -> {"accion":"crear_maqueta","texto":"perro","lugar":"descargas"}
haz un modelo 3D de una silla -> {"accion":"crear_maqueta","texto":"una silla"}
a la maqueta hazle la cabeza más grande -> {"accion":"ajustar_maqueta","texto":"la cabeza más grande"}
mueve el informe de descargas a documentos -> {"accion":"mover_archivo","texto":"informe","lugar":"descargas","destino":"documentos"}
pasa la foto del viaje al escritorio -> {"accion":"mover_archivo","texto":"foto del viaje","destino":"escritorio"}
escríbele un correo a juan arroba gmail punto com diciendo que mañana llego tarde -> {"accion":"escribir_correo","texto":"a juan arroba gmail punto com diciendo que mañana llego tarde"}
manda un mail a mamá preguntando cómo sigue -> {"accion":"escribir_correo","texto":"a mamá preguntando cómo sigue"}
quiero mandar un correo -> {"accion":"escribir_correo"}
envía un correo a mamá -> {"accion":"escribir_correo","texto":"a mamá"}
manda un mail con asunto reunión del lunes -> {"accion":"escribir_correo","texto":"con asunto reunión del lunes"}
¿qué es una maqueta? -> {"accion":"ninguna"}
¿qué es una variable en programación? -> {"accion":"ninguna"}
crea un cuento corto -> {"accion":"ninguna"}
escríbeme un poema -> {"accion":"ninguna"}
¿recuerdas cómo me llamo? -> {"accion":"ninguna"}
abre los ojos -> {"accion":"ninguna"}
¿por qué sube la marea? -> {"accion":"ninguna"}`;
}

function sinTildes(texto) {
  return texto.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
}

// Palabras que aparecen en casi cualquier orden de la lista. Consultar al
// intérprete cuesta alrededor de un segundo, y con este filtro la conversación
// normal no lo paga.
const PISTAS = new RegExp(
  '\\b(' +
    [
      'abr\\w*', 'lanza\\w*', 'inicia\\w*', 'ejecuta\\w*', 'carpeta\\w*', 'crea\\w*', 'busca\\w*', 'googlea\\w*',
      'investiga\\w*', 'volumen', 'sonido', 'sub[aei]\\w*', 'baj[aeo]\\w*', 'silenci\\w*', 'borr\\w*', 'elimin\\w*',
      'papelera', 'recuerd\\w*', 'acuerd\\w*', 'olvid\\w*', 'anota\\w*',
      'lee\\w*', 'leer\\w*', 'resum\\w*', 'archivo\\w*', 'pdf', 'documento\\w*', 'word', 'informe\\w*', 'redact\\w*',
      'escrib\\w*', 'program\\w*', 'codigo\\w*', 'script\\w*', 'funcion\\w*', 'pagina\\w*', 'imagen\\w*', 'dibuj\\w*', 'pinta\\w*', 'ilustra\\w*', 'foto\\w*',
      'maqueta\\w*', '3d', 'tridimensional\\w*',
      'mueve\\w*', 'mover\\w*', 'traslad\\w*',
      // "pasa" solo cuenta si va hacia una carpeta: "pasa algo" es conversación.
      'pas[ae]\\w*(?:\\s+\\S+){0,6}?\\s+(?:al\\s+escritorio|a\\s+(?:la\\s+carpeta|documentos|descargas))',
      'correo\\w*', 'e-?mail\\w*', 'mails?',
    ].join('|') +
    ')\\b',
);

function pareceOrden(dicho) {
  return PISTAS.test(sinTildes(dicho));
}

const AFIRMACIONES = /^(si|claro|dale|hazlo|confirmo|confirmado|de una|por supuesto|afirmativo|ok|okey|adelante)\b/;

// "Claro que no" o "sí, pero espera" empiezan como un sí y no lo son.
const NEGACIONES = /\b(no|nunca|cancela|cancelar|espera|para|detente)\b/;

function esAfirmacion(dicho) {
  const limpio = sinTildes(dicho).replace(/^[^\p{L}]+/u, '');
  return AFIRMACIONES.test(limpio) && !NEGACIONES.test(limpio);
}

// "Envíalo", "mándalo ya", "ya puedes enviarlo", "envía el correo": pedir que se
// envíe el borrador abierto. Es determinista y exige que la frase sea solo eso:
// "envía un correo a mamá" es un correo nuevo y "no lo envíes" no es un pedido.
const ADORNOS_DE_ENVIO = '(?:nube|por favor|si|ya|ahora|vale|ok|listo|bueno|pues|gracias)';
const PEDIDO_DE_ENVIO = new RegExp(
  `^(?:${ADORNOS_DE_ENVIO}\\s+)*(?:(?:puedes|podrias)\\s+)?` +
    '(?:(?:envia|manda)(?:lo|selo)|(?:enviar|mandar)(?:lo|selo)|(?:envia|manda)\\s+(?:el|ese)\\s+(?:correo|mail|email|mensaje))' +
    `(?:\\s+${ADORNOS_DE_ENVIO})*$`,
);

function esPedidoDeEnvio(dicho) {
  const limpio = sinTildes(String(dicho)).replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return limpio !== '' && PEDIDO_DE_ENVIO.test(limpio);
}

// "Cancela", "olvídalo", "nada"... pero solo si la frase es esencialmente eso:
// "no dice nada importante" no cancela nada.
const CANCELACION = /^(?:(?:nube|pues|mejor|eh|ah|oye|no)\s+)*(?:cancela(?:lo|r)?|olvidalo|olvida\s+eso|dejalo|no\s+importa|ya\s+no|nada)(?:\s+(?:por\s+favor|gracias|nube|eso|mejor|ya))*$/;

function esCancelacion(dicho) {
  const limpio = sinTildes(dicho).replace(/[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  return limpio !== '' && CANCELACION.test(limpio);
}

// Devuelve la orden validada, o null si el modelo no eligió una acción de la
// lista o le faltó el dato que esa acción necesita.
function leerOrden(salida) {
  const json = salida.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return null;
  let orden;
  try {
    orden = JSON.parse(json);
  } catch {
    return null;
  }

  if (!ACCIONES.includes(orden.accion)) return null;
  const texto = typeof orden.texto === 'string' ? orden.texto.trim() : '';
  if (NECESITAN_TEXTO.includes(orden.accion) && !texto) return null;
  const lugares = nombresDeLugares();
  // "Abre mis documentos": el modelo a veces pone el lugar como nombre.
  const nombrado = sinTildes(texto);
  if (orden.accion === 'abrir_carpeta' && lugares.includes(nombrado)) {
    return { accion: 'abrir_carpeta', texto: '', lugar: nombrado };
  }
  // Para leer o buscar una foto, si no dijo dónde, se busca en todas las carpetas permitidas.
  // Al mover, sin origen se busca el archivo en todas las carpetas permitidas.
  const porDefecto = ['leer_archivo', 'crear_maqueta', 'mover_archivo'].includes(orden.accion) ? null : 'escritorio';
  const lugar = lugares.includes(orden.lugar) ? orden.lugar : porDefecto;

  if (orden.accion === 'mover_archivo') {
    if (!lugares.includes(orden.destino)) return null;
    return { accion: orden.accion, texto, lugar, destino: orden.destino };
  }

  const volumen = VOLUMEN_DE[orden.accion];
  if (volumen) return { accion: 'ajustar_volumen', texto: '', lugar, volumen };
  return { accion: orden.accion, texto, lugar };
}

async function interpretar(dicho, llm, corte, plataforma = process.platform) {
  const mensajes = [
    { role: 'system', content: instrucciones(plataforma) },
    { role: 'user', content: dicho },
  ];
  // El correo se transcribe entero en "texto": necesita más espacio que una orden corta.
  return leerOrden(await pedirJSON(mensajes, esquema(), llm, corte, 150));
}

module.exports = { instrucciones, sinTildes, pareceOrden, esAfirmacion, esCancelacion, esPedidoDeEnvio, leerOrden, interpretar };
