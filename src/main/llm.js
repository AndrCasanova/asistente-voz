const { FIN_DE_STREAM, leerLineaSSE } = require('./texto');
const { ESQUEMA } = require('./maqueta');

// Habla el formato de chat de OpenAI porque lo aceptan Ollama, LM Studio y casi
// todos los proveedores en la nube: cambiar de cerebro es cambiar config.json.
async function pedir(cuerpo, llm, corte) {
  const cabeceras = { 'Content-Type': 'application/json' };
  if (llm.apiKey) cabeceras.Authorization = `Bearer ${llm.apiKey}`;

  let respuesta;
  try {
    respuesta = await fetch(`${llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: cabeceras,
      body: JSON.stringify({ model: llm.modelo, ...cuerpo }),
      signal: corte,
    });
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') throw error;
    const causa = error.cause?.code || error.cause?.errors?.[0]?.code || error.message;
    const sinModelo = new Error(`No pude conectar con el modelo en ${llm.baseUrl} (${causa}).`);
    sinModelo.code = 'SIN_MODELO';
    throw sinModelo;
  }
  if (!respuesta.ok) {
    const detalle = (await respuesta.text()).slice(0, 200);
    throw new Error(`El modelo "${llm.modelo}" respondió ${respuesta.status}: ${detalle}`);
  }
  return respuesta;
}

const EQUIPO_LOCAL = ['localhost', '127.0.0.1', '[::1]'];

// Dice a dónde viaja lo que el usuario le habla al personaje. Fuera de este
// equipo solo se acepta HTTPS: sin cifrado, la conversación y la clave
// quedarían a la vista de cualquiera en la misma red.
function destinoDelModelo(baseUrl) {
  const { protocol, hostname } = new URL(baseUrl);
  const local = EQUIPO_LOCAL.includes(hostname);
  if (!local && protocol !== 'https:') {
    throw new Error(`El modelo está en ${hostname} sin HTTPS. Usa una dirección https:// en config.json.`);
  }
  return { local, servidor: hostname };
}

async function* conversar(mensajes, llm, corte) {
  const cuerpo = { messages: mensajes, stream: true, temperature: 0.6, max_tokens: llm.tokensPorRespuesta };
  const respuesta = await pedir(cuerpo, llm, corte);
  const decodificador = new TextDecoder();
  let resto = '';
  for await (const trozo of respuesta.body) {
    resto += decodificador.decode(trozo, { stream: true });
    const lineas = resto.split('\n');
    resto = lineas.pop();
    for (const linea of lineas) {
      const texto = leerLineaSSE(linea);
      if (texto === FIN_DE_STREAM) return;
      if (texto) yield texto;
    }
  }
}

// Devuelve el texto tal cual lo escribió el modelo. El esquema obliga a los
// servidores que lo soportan a producir JSON válido; los que no, lo ignoran,
// así que quien llama debe validar igual.
// La primera petición puede incluir la carga del modelo, que tarda; pasado
// este tiempo es mejor fallar que dejar al asistente colgado. La conversación
// en streaming no lleva límite: la corta el usuario.
const ESPERA_MAXIMA_DE_RESPUESTA = 120_000;

// Pide una respuesta completa (no en streaming) y devuelve su texto.
async function pedirCompleto(cuerpo, llm, corte, esperaMaxima) {
  const limite = AbortSignal.timeout(esperaMaxima);
  try {
    const respuesta = await pedir(cuerpo, llm, corte ? AbortSignal.any([corte, limite]) : limite);
    const resultado = await respuesta.json();
    return resultado.choices?.[0]?.message?.content ?? '';
  } catch (error) {
    if (error.name !== 'TimeoutError') throw error;
    throw new Error(`El modelo no respondió en ${Math.round(esperaMaxima / 1000)} segundos.`);
  }
}

async function pedirJSON(mensajes, esquema, llm, corte, tokensMaximos = 60, esperaMaxima = ESPERA_MAXIMA_DE_RESPUESTA) {
  return pedirCompleto(
    {
      messages: mensajes,
      temperature: 0,
      // Una orden cabe de sobra; el tope evita que un modelo que divague haga esperar.
      max_tokens: tokensMaximos,
      response_format: { type: 'json_schema', json_schema: { name: 'orden', strict: true, schema: esquema } },
    },
    llm,
    corte,
    esperaMaxima,
  );
}

// Hace que el modelo lea estos mensajes y los deje en caché, pidiéndole una
// sola palabra. También lo carga en memoria si Ollama lo había descargado.
async function precalentar(mensajes, llm) {
  await pedir({ messages: [...mensajes, { role: 'user', content: 'hola' }], max_tokens: 1 }, llm);
}

// Pide un texto largo de una vez, sin ir leyéndolo por partes: lo usa la
// redacción de documentos, que se guarda entero y no se dice en voz alta.
async function redactar(mensajes, llm, corte, tokensMaximos, esperaMaxima = ESPERA_MAXIMA_DE_RESPUESTA) {
  return pedirCompleto({ messages: mensajes, temperature: 0.5, max_tokens: tokensMaximos }, llm, corte, esperaMaxima);
}

// Ollama también habla su formato propio, que es el único donde se puede pedir
// que el modelo se descargue al terminar y que no piense en voz alta.
// Ollama escucha solo en 127.0.0.1. Algunas versiones de Node traducen
// "localhost" primero a ::1 (IPv6) y ahí no hay nadie.
const baseNativa = (llm) => llm.baseUrl.replace(/\/v1\/?$/, '').replace('//localhost:', '//127.0.0.1:');

const SEGUNDOS_MAXIMOS_DE_MAQUETA = 1800;
const MILISEGUNDOS_ENTRE_AVANCES = 5000;
const capacidadesConocidas = new Map();

// Lo que Ollama dice que sabe hacer un modelo ("thinking", "vision"...). Solo
// se recuerda lo que respondió bien.
async function capacidadesDe(servidor, modelo) {
  if (capacidadesConocidas.has(modelo)) return capacidadesConocidas.get(modelo);
  try {
    const respuesta = await fetch(`${servidor}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: modelo }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!respuesta.ok) return [];
    const { capabilities } = await respuesta.json();
    const lista = Array.isArray(capabilities) ? capabilities : [];
    capacidadesConocidas.set(modelo, lista);
    return lista;
  } catch {
    return [];
  }
}

// Los modelos con "thinking" gastan los tokens razonando si no se les apaga.
const sabePensar = async (servidor, modelo) => (await capacidadesDe(servidor, modelo)).includes('thinking');

// Los modelos que Ollama tiene descargados; sin Ollama, ninguno.
async function modelosInstalados(llm) {
  try {
    const respuesta = await fetch(`${baseNativa(llm)}/api/tags`, { signal: AbortSignal.timeout(5_000) });
    if (!respuesta.ok) return [];
    const { models } = await respuesta.json();
    return Array.isArray(models) ? models.map((m) => m.name).filter((n) => typeof n === 'string') : [];
  } catch {
    return [];
  }
}

// Baja un modelo con /api/pull. Ollama responde con una línea JSON por avance;
// una línea puede llegar partida entre dos fragmentos, por eso se acumula.
async function descargarModelo(llm, nombre, alAvanzar, senal) {
  const respuesta = await fetch(`${baseNativa(llm)}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: nombre, stream: true }),
    signal: senal,
  });
  if (!respuesta.ok) throw new Error(`Ollama respondió ${respuesta.status} al descargar ${nombre}.`);
  if (!respuesta.body) throw new Error('Ollama no envió el avance de la descarga.');

  let terminado = false;
  const procesar = (linea) => {
    if (!linea.trim()) return;
    let datos;
    try {
      datos = JSON.parse(linea);
    } catch {
      return;
    }
    if (datos.error) throw new Error(String(datos.error));
    alAvanzar({ estado: datos.status ?? '', completado: datos.completed ?? 0, total: datos.total ?? 0 });
    if (datos.status === 'success') terminado = true;
  };

  const decodificador = new TextDecoder();
  let pendiente = '';
  for await (const trozo of respuesta.body) {
    pendiente += decodificador.decode(trozo, { stream: true });
    const lineas = pendiente.split('\n');
    pendiente = lineas.pop();
    lineas.forEach(procesar);
  }
  procesar(pendiente + decodificador.decode());
  if (!terminado) throw new Error(`La descarga de ${nombre} se cortó antes de terminar.`);
}

const tieneVision = async (llm, modelo) => (await capacidadesDe(baseNativa(llm), modelo)).includes('vision');

// Pide el diseño de una maqueta 3D al modelo de visión y devuelve el JSON como
// texto. Dura minutos: `alAvanzar(tokens)` se llama cada unos segundos. El
// modelo se descarga al terminar para dejarle la memoria al de conversación.
// Con 8 GB, cualquier otro modelo que siga cargado le quita al de visión la
// memoria que necesita para quedar entero en la GPU (el de programación, por
// ejemplo, Ollama lo deja 5 minutos).
async function liberarOtrosModelos(llm, excepto) {
  const servidor = baseNativa(llm);
  const respuesta = await fetch(`${servidor}/api/ps`, { signal: AbortSignal.timeout(5_000) });
  if (!respuesta.ok) return;
  const { models = [] } = await respuesta.json();
  for (const { name } of models) {
    if (name === excepto) continue;
    try {
      await fetch(`${servidor}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: name, keep_alive: 0 }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Un modelo que no responde no impide soltar los demás.
    }
  }
}

// Qué fracción del modelo quedó en la GPU: el resto corre en la CPU, mucho
// más despacio.
async function fraccionEnGpu(servidor, modelo) {
  try {
    const respuesta = await fetch(`${servidor}/api/ps`, { signal: AbortSignal.timeout(5_000) });
    const { models = [] } = await respuesta.json();
    const cargado = models.find((m) => m.name === modelo || m.model === modelo);
    return cargado?.size ? cargado.size_vram / cargado.size : null;
  } catch {
    return null;
  }
}

function rendimientoDe(fin, gpu, contexto) {
  const segundos = (nanos) => (nanos ?? 0) / 1e9;
  const ritmo = (tokens, nanos) => (nanos ? tokens / segundos(nanos) : null);
  return {
    cargaS: segundos(fin.load_duration),
    tokensEntrada: fin.prompt_eval_count ?? null,
    lecturaTps: ritmo(fin.prompt_eval_count, fin.prompt_eval_duration),
    tokensSalida: fin.eval_count ?? null,
    escrituraTps: ritmo(fin.eval_count, fin.eval_duration),
    totalS: segundos(fin.total_duration),
    gpu,
    contexto,
  };
}

// `opciones.contexto`: tokens de contexto a reservar. `opciones.alTerminar`
// recibe el rendimiento de la respuesta (como el panel 04 del laboratorio).
async function pedirMaqueta(mensajes, config, intento, corte, alAvanzar = () => {}, opciones = {}) {
  const { local } = destinoDelModelo(config.llm.baseUrl);
  if (!local) throw new Error('Las maquetas solo se hacen con un modelo en este equipo.');
  const servidor = baseNativa(config.llm);
  const modelo = config.maqueta.modelo;
  const cuerpo = {
    model: modelo,
    messages: mensajes,
    format: ESQUEMA,
    stream: true,
    keep_alive: 0,
    options: { temperature: intento ? 0.18 : 0.12, num_ctx: opciones.contexto ?? 8192, num_predict: config.maqueta.tokens },
  };
  if (await sabePensar(servidor, modelo)) cuerpo.think = false;

  const limite = AbortSignal.timeout(SEGUNDOS_MAXIMOS_DE_MAQUETA * 1000);
  let respuesta;
  try {
    respuesta = await fetch(`${servidor}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: corte ? AbortSignal.any([corte, limite]) : limite,
    });
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') throw error;
    const causa = error.cause?.code ? ` (${error.cause.code})` : '';
    const sinModelo = new Error(`No pude conectar con Ollama en ${servidor}${causa}. Revisa que Ollama esté abierto: curl ${servidor} debe responder "Ollama is running".`);
    sinModelo.code = 'SIN_MODELO';
    throw sinModelo;
  }
  if (!respuesta.ok) {
    const detalle = (await respuesta.text()).slice(0, 200);
    const pista = respuesta.status === 404 ? ` Descárgalo con: ollama pull ${modelo}` : '';
    throw new Error(`El modelo "${modelo}" respondió ${respuesta.status}: ${detalle}${pista}`);
  }

  const decodificador = new TextDecoder();
  let resto = '';
  let texto = '';
  let trozos = 0;
  let ultimoAviso = Date.now();
  let motivoDeFin = '';
  let inicioDeEscritura = null;
  let gpu = Promise.resolve(null);
  let fin = null;
  const leer = (linea) => {
    if (!linea.trim()) return;
    const dato = JSON.parse(linea);
    if (dato.error) throw new Error(`Ollama falló: ${String(dato.error).slice(0, 200)}`);
    const contenido = dato.message?.content ?? '';
    if (contenido) {
      // Con el primer token el modelo ya está cargado: es cuando /api/ps dice
      // cuánto quedó en la GPU.
      if (inicioDeEscritura === null) {
        inicioDeEscritura = Date.now();
        gpu = fraccionEnGpu(servidor, modelo);
      }
      texto += contenido;
      trozos++;
    }
    if (dato.done) {
      motivoDeFin = dato.done_reason ?? '';
      fin = dato;
    }
    if (Date.now() - ultimoAviso >= MILISEGUNDOS_ENTRE_AVANCES) {
      ultimoAviso = Date.now();
      const segundos = inicioDeEscritura === null ? 0 : (Date.now() - inicioDeEscritura) / 1000;
      alAvanzar(trozos, segundos ? trozos / segundos : null);
    }
  };
  try {
    for await (const trozo of respuesta.body) {
      resto += decodificador.decode(trozo, { stream: true });
      const lineas = resto.split('\n');
      resto = lineas.pop();
      lineas.forEach(leer);
    }
    leer(resto);
  } catch (error) {
    if (error.name === 'TimeoutError') throw new Error('La maqueta tardó más de 30 minutos y la dejé.');
    throw error;
  }
  if (fin) opciones.alTerminar?.(rendimientoDe(fin, await gpu, opciones.contexto ?? 8192));
  if (motivoDeFin === 'length') {
    throw Object.assign(new Error('La respuesta se cortó antes de terminar: el diseño era demasiado largo.'), {
      code: 'MAQUETA_TRUNCADA',
      salida: texto,
    });
  }
  return texto;
}

module.exports = {
  conversar,
  pedirJSON,
  destinoDelModelo,
  precalentar,
  redactar,
  liberarOtrosModelos,
  pedirMaqueta,
  modelosInstalados,
  descargarModelo,
  tieneVision,
};
