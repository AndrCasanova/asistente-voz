const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { existsSync } = require('node:fs');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { leerMemoria, agregarRecuerdo, quitarRecuerdos, vaciarMemoria } = require('./memoria');
const {
  VENTAJA_CLARA,
  rutaDe,
  enLugar,
  deLugar,
  nombresDeLugares,
  buscarEn,
  buscarDocumentos,
  palabrasClave,
  extraerTexto, recortar,
  guardarSinPisar,
  moverArchivo,
  estaDentroDeVerdad,
  exigirDentroDeVerdad,
  FUERA_DE_CARPETAS,
  sinAdornos,
} = require('./archivos');
const { normalizarDireccion, esDireccionValida, buscarContacto, leerBorrador, leerPartes, limpiarDestinatario, limpiarAsunto } = require('./correo');
const { detectarServicio, abrirBorrador, NOMBRE_DEL_SERVICIO } = require('./envio-de-correo');
const { documentoWord } = require('./docx');
const { leerRespuesta } = require('./codigo');
const { glbDe, fotoValida, BYTES_MAXIMOS_DE_FOTO } = require('./maqueta');
const { motivoNoDisponible, esEjecutable, abrir, abrirComoTexto, abrirEnNavegador, abrirCorreo, rutaDeWindows } = require('./sistema');

const correr = promisify(execFile);

const PASO_DE_VOLUMEN = 15;
// Lo que cabe de un archivo en la memoria de trabajo del modelo (unas 1.800
// palabras), dejando lugar para las instrucciones y la respuesta.
const CARACTERES_POR_LECTURA = 6000;

// Rutas completas: con solo el nombre se ejecutaría el primer `open` u
// `osascript` que apareciera en el PATH, que incluye carpetas de Homebrew.
// Abrir archivos y enlaces está en sistema.js; esto es lo que solo hay en Mac.
const OPEN = '/usr/bin/open';
const OSASCRIPT = '/usr/bin/osascript';
const MDFIND = '/usr/bin/mdfind';

const NOMBRE_DE_APLICACION = /^[\p{L}\p{N}][\p{L}\p{N} .+&'-]*$/u;

function carpetasDeAplicaciones() {
  return [
    '/Applications',
    '/System/Applications',
    '/System/Cryptexes/App/System/Applications',
    path.join(os.homedir(), 'Applications'),
  ];
}

function esAplicacionInstalada(ruta) {
  const normal = path.normalize(ruta);
  return normal.endsWith('.app') && carpetasDeAplicaciones().some((carpeta) => normal.startsWith(`${carpeta}/`));
}

// Toda acción termina en una frase para decir en voz alta. "Listo" solo sale
// de aquí, después de que el sistema hizo lo pedido.
const hecho = (frase) => ({ hecho: true, frase });
const fallo = (frase) => ({ hecho: false, frase });

// Abrir aplicaciones en Windows. Solo se abre lo que está en el menú Inicio, en
// el escritorio o en la lista de aplicaciones de la Tienda: lo que dice el
// modelo nunca se convierte en una ruta ni en un comando.
const ALIAS_WINDOWS = {
  'bloc de notas': ['notepad'],
  'calculadora': ['calculator', 'calc'],
  'explorador': ['file explorer', 'explorer'],
  'explorador de archivos': ['file explorer', 'explorer'],
  'configuracion': ['ms-settings:'],
  'ajustes': ['ms-settings:'],
  'panel de control': ['control panel', 'control'],
  'pintura': ['paint', 'mspaint'],
  'paint': ['paint', 'mspaint'],
  'recortes': ['snipping tool', 'snippingtool'],
  'administrador de tareas': ['task manager', 'taskmgr'],
  'terminal': ['windows terminal', 'powershell', 'cmd'],
  'consola': ['cmd', 'powershell', 'windows terminal'],
  'navegador': ['chrome', 'edge', 'brave', 'firefox'],
  'word': ['winword', 'word'],
  'excel': ['excel'],
  'powerpoint': ['powerpnt', 'powerpoint'],
};

// Lo único que se abre como protocolo; todo lo demás debe ser un acceso o una
// aplicación de la Tienda.
const PROTOCOLOS_WINDOWS = ['ms-settings:'];

const GMAIL = 'https://mail.google.com/';
const NIVELES_DE_ACCESOS = 3;
const ENTRADAS_MAXIMAS = 3000;
const SEGUNDOS_DE_TIENDA = 10;
const APPID_PROHIBIDO = /["'`&|<>^%\p{Cc}]/u;

function carpetasDeAccesosWindows(entorno = process.env) {
  return [
    entorno.ProgramData && path.win32.join(entorno.ProgramData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    entorno.APPDATA && path.win32.join(entorno.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    entorno.USERPROFILE && path.win32.join(entorno.USERPROFILE, 'Desktop'),
    entorno.PUBLIC && path.win32.join(entorno.PUBLIC, 'Desktop'),
  ].filter(Boolean);
}

// Lo que se va a abrir debe ser un .lnk o .url que esté de verdad dentro de una
// de las carpetas de accesos, sin importar cómo se haya armado la ruta.
function esAccesoPermitido(ruta, carpetas) {
  if (typeof ruta !== 'string' || !['.lnk', '.url'].includes(path.win32.extname(ruta).toLowerCase())) return false;
  return carpetas.some((carpeta) => {
    const relativa = path.win32.relative(carpeta, ruta);
    return relativa !== '' && !relativa.startsWith('..') && !path.win32.isAbsolute(relativa);
  });
}

// Recorre la carpeta sin seguir enlaces simbólicos. `cuenta` se comparte entre
// carpetas para que el total de entradas leídas no pase de ENTRADAS_MAXIMAS.
async function listarAccesosDirectos(carpeta, { leerCarpeta = (ruta) => fs.readdir(ruta, { withFileTypes: true }), cuenta = { entradas: 0 }, nivel = 0 } = {}) {
  if (nivel > NIVELES_DE_ACCESOS || cuenta.entradas >= ENTRADAS_MAXIMAS) return [];
  let entradas;
  try {
    entradas = await leerCarpeta(carpeta);
  } catch {
    return [];
  }
  const encontrados = [];
  for (const entrada of entradas) {
    if (cuenta.entradas >= ENTRADAS_MAXIMAS) break;
    cuenta.entradas += 1;
    if (entrada.name.startsWith('.') || entrada.isSymbolicLink()) continue;
    const ruta = path.win32.join(carpeta, entrada.name);
    if (entrada.isDirectory()) {
      encontrados.push(...(await listarAccesosDirectos(ruta, { leerCarpeta, cuenta, nivel: nivel + 1 })));
    } else if (entrada.isFile() && ['.lnk', '.url'].includes(path.win32.extname(entrada.name).toLowerCase())) {
      encontrados.push(ruta);
    }
  }
  return encontrados;
}

function appIdValido(appId) {
  return typeof appId === 'string' && appId.length >= 1 && appId.length <= 260 && !APPID_PROHIBIDO.test(appId);
}

// El mejor candidato para un término: el nombre exacto, y si no, el más corto.
// "Desinstalar X" nunca cuenta.
function mejorCoincidencia(candidatos, termino) {
  return candidatos
    .filter(({ nombre }) => !nombre.startsWith('desinstalar') && !nombre.startsWith('uninstall'))
    .filter(({ nombre }) => nombre === termino || nombre.includes(termino))
    .sort((a, b) => (a.nombre === termino ? -1 : b.nombre === termino ? 1 : a.nombre.length - b.nombre.length))[0];
}

async function listarAppsDeLaTienda({ entorno, ejecutar }) {
  try {
    const powershell = rutaDeWindows(['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'], entorno);
    const { stdout } = await ejecutar(powershell, ['-NoProfile', '-NonInteractive', '-Command', 'Get-StartApps | ConvertTo-Json -Compress'], {
      timeout: SEGUNDOS_DE_TIENDA * 1000,
      windowsHide: true,
    });
    const lista = JSON.parse(stdout || '[]');
    return (Array.isArray(lista) ? lista : [lista])
      .filter((app) => typeof app?.Name === 'string' && app.AppID !== undefined)
      .map((app) => ({ nombre: sinAdornos(app.Name), appId: app.AppID }));
  } catch {
    return [];
  }
}

// Todo se inyecta para probarlo desde otro sistema: el entorno (variables),
// cómo leer carpetas, cómo ejecutar programas y cómo abrir un acceso.
async function abrirAplicacionEnWindows(texto, { entorno = process.env, leerCarpeta, ejecutar = correr, abrirAcceso } = {}) {
  const buscado = sinAdornos(texto);
  const listo = hecho(`Listo, abrí ${texto}.`);
  const terminos = [buscado, ...(ALIAS_WINDOWS[buscado] ?? [])].map(sinAdornos);

  const protocolo = terminos.find((termino) => PROTOCOLOS_WINDOWS.includes(termino));
  if (protocolo) {
    await ejecutar(rutaDeWindows(['explorer.exe'], entorno), [protocolo]);
    return listo;
  }

  const carpetas = carpetasDeAccesosWindows(entorno);
  const cuenta = { entradas: 0 };
  const accesos = [];
  for (const carpeta of carpetas) accesos.push(...(await listarAccesosDirectos(carpeta, { leerCarpeta, cuenta })));
  const candidatosDeAccesos = accesos
    .filter((ruta) => esAccesoPermitido(ruta, carpetas))
    .map((ruta) => ({ ruta, nombre: sinAdornos(path.win32.parse(ruta).name) }));
  for (const termino of terminos) {
    const acceso = mejorCoincidencia(candidatosDeAccesos, termino);
    if (acceso) {
      await abrirAcceso(acceso.ruta);
      return listo;
    }
  }

  const apps = await listarAppsDeLaTienda({ entorno, ejecutar });
  for (const termino of terminos) {
    const app = mejorCoincidencia(apps, termino);
    if (app && appIdValido(app.appId)) {
      await ejecutar(rutaDeWindows(['explorer.exe'], entorno), [`shell:AppsFolder\\${app.appId}`]);
      return listo;
    }
  }
  return fallo(`No encontré ninguna aplicación llamada ${texto}.`);
}

async function abrirAplicacion({ texto }, { plataforma, abrirRuta, abrirEnlace, ejecutar = correr }) {
  // El nombre lo escribe el modelo a partir de lo que oyó. Sin barras no puede
  // ser la ruta de un programa cualquiera, y sin guion inicial no puede pasar
  // por una opción de `open`.
  if (!NOMBRE_DE_APLICACION.test(texto)) return fallo('Ese no parece el nombre de una aplicación.');
  const pedida = sinAdornos(texto);
  if (pedida === 'gmail') {
    await abrirEnlace(GMAIL);
    return hecho('Listo, abrí Gmail.');
  }
  if (pedida === 'correo' && plataforma === 'win32') {
    await abrirEnlace(GMAIL);
    return hecho('Listo, abrí tu correo en Gmail.');
  }
  if (plataforma === 'win32') {
    return abrirAplicacionEnWindows(texto, { ejecutar, abrirAcceso: (ruta) => abrirRuta(ruta, { permitirEjecutable: true }) });
  }
  // En Mac "correo" es la app Mail; el nombre del paquete no se traduce.
  if (pedida === 'correo') texto = 'Mail';
  try {
    await ejecutar(OPEN, ['-a', texto]);
  } catch {
    // `open -a` busca por el nombre del paquete, que suele estar en inglés
    // ("Calculator"). Spotlight sí conoce el nombre traducido que ve el usuario.
    const consulta = `kMDItemContentType == "com.apple.application-bundle" && kMDItemDisplayName == "*${texto}*"cd`;
    const dondeBuscar = carpetasDeAplicaciones().filter(existsSync).flatMap((carpeta) => ['-onlyin', carpeta]);
    const { stdout } = await ejecutar(MDFIND, [...dondeBuscar, consulta]);
    const [app] = stdout.split('\n').filter(esAplicacionInstalada).sort((a, b) => a.length - b.length);
    if (!app) return fallo(`No encontré ninguna aplicación llamada ${texto}.`);
    await ejecutar(OPEN, [app]);
  }
  return hecho(`Listo, abrí ${texto}.`);
}

async function crearCarpeta({ texto, lugar }) {
  // Windows no admite < > " | ? * en los nombres; en macOS tampoco estorban.
  const nombre = texto.replace(/[/:\\<>"|?*\p{Cc}]/gu, ' ').trim();
  if (!nombre || nombre.startsWith('.')) return fallo('Ese nombre no sirve para una carpeta.');
  try {
    await fs.mkdir(rutaDe(lugar, nombre));
  } catch (error) {
    if (error.code === 'EEXIST') return fallo(`Ya hay algo llamado ${nombre} ${enLugar(lugar)}.`);
    throw error;
  }
  return hecho(`Listo, creé la carpeta ${nombre} ${enLugar(lugar)}.`);
}

async function abrirCarpeta({ texto, lugar }, { plataforma, abrirRuta }) {
  if (!texto) {
    if (!estaDentroDeVerdad(rutaDe(lugar))) return fallo(FUERA_DE_CARPETAS);
    await abrirRuta(rutaDe(lugar));
    return hecho(`Listo, abrí la carpeta ${deLugar(lugar)}.`);
  }
  const encontrada = await buscarEn(lugar, texto);
  if (!encontrada) return fallo(`No encontré nada llamado ${texto} ${enLugar(lugar)}.`);
  const ruta = rutaDe(lugar, encontrada);
  if (!estaDentroDeVerdad(ruta)) return fallo(FUERA_DE_CARPETAS);
  if (await esPrograma(ruta, encontrada, plataforma)) {
    // Abrir un programa lo ejecuta: solo después de que el usuario diga que sí.
    return {
      confirmar: `${encontrada} es un programa. ¿Lo ejecuto? Di sí o no.`,
      alConfirmar: async () => {
        if (!estaDentroDeVerdad(ruta)) return fallo(FUERA_DE_CARPETAS);
        await abrirRuta(ruta, { permitirEjecutable: true });
        return hecho(`Listo, ejecuté ${encontrada}.`);
      },
    };
  }
  await abrirRuta(ruta);
  return hecho(`Listo, abrí ${encontrada}.`);
}

// Por la extensión, y en Mac también un archivo sin extensión con permiso de
// ejecución, que `open` corre en Terminal.
async function esPrograma(ruta, nombre, plataforma) {
  if (esEjecutable(nombre, plataforma)) return true;
  if (plataforma === 'win32') return false;
  const info = await fs.stat(ruta);
  return info.isFile() && (info.mode & 0o111) !== 0;
}

async function moverAPapelera({ texto, lugar }) {
  const encontrada = await buscarEn(lugar, texto);
  if (!encontrada) return fallo(`No encontré nada llamado ${texto} ${enLugar(lugar)}.`);
  return {
    confirmar: `¿Muevo ${encontrada} ${deLugar(lugar)} a la papelera? Di sí o no.`,
    alConfirmar: async () => {
      await require('electron').shell.trashItem(rutaDe(lugar, encontrada));
      return hecho(`Listo, moví ${encontrada} a la papelera.`);
    },
  };
}

async function buscarEnInternet({ texto }, { plataforma }) {
  await abrirEnNavegador(`https://www.google.com/search?q=${encodeURIComponent(texto)}`, { plataforma });
  return hecho(`Listo, busqué ${texto} en el navegador.`);
}

async function ajustarVolumen({ volumen }, { plataforma }) {
  const motivo = motivoNoDisponible('volumen', plataforma);
  if (motivo) return fallo(motivo);
  if (volumen === 'silenciar' || volumen === 'activar') {
    const silencio = volumen === 'silenciar';
    await correr(OSASCRIPT, ['-e', `set volume ${silencio ? 'with' : 'without'} output muted`]);
    return hecho(silencio ? 'Listo, quité el sonido.' : 'Listo, volvió el sonido.');
  }
  const { stdout } = await correr(OSASCRIPT, ['-e', 'output volume of (get volume settings)']);
  const actual = Number(stdout);
  if (Number.isNaN(actual)) return fallo('No pude leer el volumen de esta salida de audio.');
  const nuevo = Math.max(0, Math.min(100, actual + (volumen === 'subir' ? PASO_DE_VOLUMEN : -PASO_DE_VOLUMEN)));
  await correr(OSASCRIPT, ['-e', `set volume output volume ${nuevo}`]);
  return hecho(`Listo, el volumen quedó en ${nuevo} por ciento.`);
}

function recordar({ texto }) {
  return agregarRecuerdo(texto) ? hecho('Listo, lo voy a recordar.') : hecho('Eso ya lo tenía anotado.');
}

function olvidar({ texto }) {
  if (/^todo\b/i.test(texto)) {
    const cuantos = leerMemoria().length;
    if (!cuantos) return fallo('No tengo nada anotado.');
    return {
      confirmar: `¿Borro las ${cuantos} cosas que tengo anotadas? Di sí o no.`,
      alConfirmar: async () => {
        vaciarMemoria();
        return hecho('Listo, borré todo lo que tenía anotado.');
      },
    };
  }
  const quitados = quitarRecuerdos(texto);
  if (!quitados.length) return fallo(`No tengo nada anotado sobre ${texto}.`);
  return hecho(quitados.length === 1 ? 'Listo, ya lo olvidé.' : `Listo, olvidé ${quitados.length} cosas.`);
}

async function leerEncontrado({ lugar, archivo }) {
  const nombre = path.basename(archivo);
  let extraido;
  try {
    const ruta = rutaDe(lugar, archivo);
    exigirDentroDeVerdad(ruta);
    extraido = await extraerTexto(ruta);
  } catch (error) {
    if (error.code === 'FUERA_DE_CARPETAS') return fallo(error.message);
    if (error.code === 'BLOQUEADO') return fallo(`${nombre} tiene contraseña y no lo puedo abrir.`);
    if (error.code === 'MUY_GRANDE') return fallo(`${nombre} es demasiado grande para leerlo.`);
    if (error.code === 'FORMATO' || error.code === 'FALTA_PAQUETE') return fallo(error.message);
    throw error;
  }
  if (!extraido.texto.trim()) {
    return fallo(`${nombre} no tiene texto que pueda leer. Si es un PDF escaneado, solo tiene imágenes.`);
  }
  // No se dice nada todavía: quien llama le pasa este texto al modelo para
  // que responda lo que el usuario preguntó sobre el archivo.
  return { lectura: { nombre, ...recortar(extraido, CARACTERES_POR_LECTURA) } };
}

const ORDINALES = { uno: 0, primero: 0, primera: 0, 1: 0, dos: 1, segundo: 1, segunda: 1, 2: 1, tres: 2, tercero: 2, tercera: 2, 3: 2 };

// Dice cuál de las opciones eligió el usuario, o -1 si no se entiende: por
// número, "el último" o una parte del nombre o de la carpeta que solo una
// opción tenga.
function opcionElegida(dicho, opciones) {
  const palabras = palabrasClave(dicho);
  const ordinal = palabras.find((palabra) => Object.hasOwn(ORDINALES, palabra) || palabra === 'ultimo' || palabra === 'ultima');
  if (ordinal) {
    const indice = ordinal === 'ultimo' || ordinal === 'ultima' ? opciones.length - 1 : ORDINALES[ordinal];
    return indice < opciones.length ? indice : -1;
  }
  if (!palabras.length) return -1;
  const coinciden = opciones.flatMap((opcion, indice) => {
    const delArchivo = [...palabrasClave(path.parse(opcion.archivo).name), ...palabrasClave(opcion.lugar)];
    return palabras.every((palabra) => delArchivo.includes(palabra)) ? [indice] : [];
  });
  return coinciden.length === 1 ? coinciden[0] : -1;
}

const NUMEROS = ['uno', 'dos', 'tres'];

function elegirDocumento(opciones, { encabezado = 'Encontré varios', pregunta = '¿Cuál leo?', alElegir = leerEncontrado } = {}) {
  const nombres = opciones.map(({ archivo }) => path.parse(archivo).name);
  const lista = opciones.map(({ lugar, archivo }, i) => {
    const repetido = nombres.filter((nombre) => nombre === nombres[i]).length > 1;
    return `${NUMEROS[i]}, «${repetido ? path.basename(archivo) : nombres[i]}» ${enLugar(lugar)}`;
  });
  return {
    preguntar: `${encabezado}: ${lista.join('; ')}. ${pregunta}`,
    alResponder: async (dicho) => {
      const indice = opcionElegida(dicho, opciones);
      return indice < 0 ? fallo('No entendí cuál. Pídemelo otra vez.') : alElegir(opciones[indice]);
    },
  };
}

async function buscarYLeer({ texto, lugar }) {
  const encontrados = await buscarDocumentos(texto, lugar);
  if (!encontrados.length) {
    const donde = lugar ? enLugar(lugar) : 'en tus carpetas';
    return fallo(`No encontré ningún archivo para leer llamado ${texto} ${donde}.`);
  }
  const [primero, segundo] = encontrados;
  if (!segundo || primero.puntaje - segundo.puntaje >= VENTAJA_CLARA) return leerEncontrado(primero);
  return elegirDocumento(encontrados.slice(0, NUMEROS.length));
}

function listaDeCarpetas() {
  const nombres = nombresDeLugares().map((nombre) => nombre.charAt(0).toUpperCase() + nombre.slice(1));
  return nombres.length > 1 ? `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}` : nombres.join('');
}

async function leerArchivo(orden, { confirmarBusqueda }) {
  if (!confirmarBusqueda) return buscarYLeer(orden);
  const donde = orden.lugar ? enLugar(orden.lugar) : `en ${listaDeCarpetas()}`;
  return { confirmar: `¿Busco «${orden.texto}» ${donde}?`, alConfirmar: () => buscarYLeer(orden) };
}

async function crearDocumento({ texto, lugar }, { esperar, redactar, mostrar }) {
  await esperar('Lo escribo, dame un momento.');
  const { titulo, datos } = documentoWord(await redactar(texto), texto);
  const nombre = await guardarSinPisar(lugar, `${titulo}.docx`, datos);
  await mostrar(rutaDe(lugar, nombre));
  return hecho(`Listo, guardé ${path.parse(nombre).name} ${enLugar(lugar)} y lo abrí.`);
}

// El código se guarda y se abre como texto: nunca se ejecuta.
async function escribirCodigo({ texto, lugar }, { esperar, programar, mostrarComoTexto }) {
  await esperar('Lo programo, dame un momento.');
  const archivo = leerRespuesta(await programar(texto), texto);
  if (!archivo) return fallo('No me salió el código. Pídemelo con otras palabras.');
  const nombre = await guardarSinPisar(lugar, archivo.nombre, archivo.codigo);
  await mostrarComoTexto(rutaDe(lugar, nombre));
  return hecho(`Listo, guardé ${nombre} ${enLugar(lugar)} y lo abrí en el editor de texto.`);
}

function marcaDeTiempo(fecha = new Date()) {
  const dos = (n) => String(n).padStart(2, '0');
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())} ${dos(fecha.getHours())}.${dos(fecha.getMinutes())}`;
}

async function crearImagen({ texto, lugar }, { esperar, dibujar, dibujanteDisponible, mostrar, plataforma }) {
  const motivo = motivoNoDisponible('imagenes', plataforma);
  if (motivo) return fallo(motivo);
  if (!(await dibujanteDisponible())) {
    return fallo('Para pintar necesito que abras Draw Things y actives su servidor HTTP.');
  }
  await esperar('Voy a pintarla, dame unos segundos.');
  const { datos, extension } = await dibujar(texto);
  const nombre = await guardarSinPisar(lugar, `Imagen de Nube ${marcaDeTiempo()}.${extension}`, datos);
  await mostrar(rutaDe(lugar, nombre));
  return hecho(`Listo, guardé la imagen ${enLugar(lugar)} y la abrí.`);
}

const FOTOS = ['.jpg', '.jpeg', '.png'];
const AVISO_DE_ESPERA_DE_MAQUETA = 'Voy con la maqueta. Tardo unos cinco minutos; si quieres cancelar, tócame.';

function lugarPorDefecto() {
  const lugares = nombresDeLugares();
  return lugares.includes('escritorio') ? 'escritorio' : lugares[0];
}

// Genera la maqueta (con foto, solo con palabras o a partir de otra maqueta),
// guarda el .glb y el .json con el mismo nombre y la muestra en el visor.
async function construirMaqueta({ foto, descripcion, anterior, cambio, lugar }, entorno) {
  const { esperar, hacerMaqueta, recordarMaqueta, mostrarMaqueta } = entorno;
  await esperar(AVISO_DE_ESPERA_DE_MAQUETA);
  let hecha;
  try {
    hecha = await hacerMaqueta({ foto, descripcion, anterior, cambio });
  } catch (error) {
    if (error.code !== 'MAQUETA_INVALIDA') throw error;
    return fallo(`No me salió una maqueta válida: ${error.message.replace(/\.$/, '')}. Prueba con otra foto o pídemela otra vez.`);
  }
  const { maqueta } = hecha;
  const glb = glbDe(maqueta);
  const archivo = await guardarSinPisar(lugar, `Maqueta ${maqueta.name} ${marcaDeTiempo()}.glb`, glb);
  await guardarSinPisar(lugar, `${path.parse(archivo).name}.json`, JSON.stringify(maqueta, null, 2));
  recordarMaqueta(maqueta);
  await mostrarMaqueta({
    nombre: maqueta.name,
    observado: maqueta.observed,
    inferido: maqueta.inferred,
    ruta: rutaDe(lugar, archivo),
    glb,
  });
  return hecho(`Listo, guardé la maqueta «${maqueta.name}» ${enLugar(lugar)} y te la muestro.`);
}

async function maquetaDeFotoEncontrada({ lugar, archivo }, entorno, lugarDePedido) {
  const ruta = rutaDe(lugar, archivo);
  // lstat: un enlace simbólico podría apuntar fuera de las carpetas permitidas.
  const info = await fs.lstat(ruta);
  const foto = info.isFile() && info.size <= BYTES_MAXIMOS_DE_FOTO ? await fs.readFile(ruta) : null;
  if (!fotoValida(foto)) return fallo(`${path.basename(archivo)} no es una foto PNG o JPG que pueda usar; el máximo son 8 megas.`);
  return construirMaqueta({ foto, lugar: lugarDePedido ?? lugar }, entorno);
}

async function crearMaqueta({ texto, lugar }, entorno) {
  const encontradas = await buscarDocumentos(texto, lugar, FOTOS);
  const [primera, segunda] = encontradas;
  const hacerla = (foto) => maquetaDeFotoEncontrada(foto, entorno, lugar);
  if (!primera) {
    return {
      confirmar: `No encontré una foto con ese nombre. ¿Diseño la maqueta solo con la descripción «${texto}»? Tardo unos cinco minutos.`,
      alConfirmar: () => construirMaqueta({ descripcion: texto, lugar: lugar ?? lugarPorDefecto() }, entorno),
    };
  }
  if (segunda && primera.puntaje - segunda.puntaje < VENTAJA_CLARA) {
    return elegirDocumento(encontradas.slice(0, NUMEROS.length), {
      encabezado: 'Encontré varias fotos',
      pregunta: '¿De cuál hago la maqueta? Tardo unos cinco minutos.',
      alElegir: hacerla,
    });
  }
  return {
    confirmar: `¿Hago una maqueta 3D de la foto «${path.parse(primera.archivo).name}» ${deLugar(primera.lugar)}? Tardo unos cinco minutos.`,
    alConfirmar: () => hacerla(primera),
  };
}

async function ajustarMaqueta({ texto, lugar }, entorno) {
  const anterior = entorno.ultimaMaqueta();
  if (!anterior) return fallo('Todavía no he hecho ninguna maqueta en esta sesión.');
  return {
    confirmar: `¿Le hago este cambio a la maqueta «${anterior.name}»? Tardo unos minutos.`,
    alConfirmar: () => construirMaqueta({ anterior, cambio: texto, lugar: lugar ?? lugarPorDefecto() }, entorno),
  };
}

// "a el escritorio" no se dice: enLugar() dice "en el escritorio".
const haciaLugar = (lugar) => enLugar(lugar).replace(/^en el /, 'al ').replace(/^en /, 'a ');

function proponerMover({ lugar, archivo }, destino) {
  const nombre = path.basename(archivo);
  return {
    confirmar: `¿Muevo ${nombre} ${deLugar(lugar)} ${haciaLugar(destino)}? Di sí o no.`,
    alConfirmar: async () => {
      let final;
      try {
        final = path.basename(moverArchivo(rutaDe(lugar, archivo), destino));
      } catch (error) {
        if (error.code === 'MISMA_CARPETA') return fallo(`${error.message}.`);
        if (error.code === 'FUERA_DE_CARPETAS') return fallo(error.message);
        throw error;
      }
      return hecho(`Listo, moví ${nombre} ${haciaLugar(destino)}${final === nombre ? '' : ` con el nombre ${final}`}.`);
    },
  };
}

// Sin lugar de origen se busca en todas las carpetas permitidas.
async function moverUnArchivo({ texto, lugar, destino }) {
  const encontrados = await buscarDocumentos(texto, lugar, null);
  if (!encontrados.length) return fallo(`No encontré «${texto}» ${lugar ? enLugar(lugar) : 'en tus carpetas'}.`);
  // Lo que ya está suelto en la carpeta de destino no hay que moverlo.
  const porMover = encontrados.filter((c) => !(c.lugar === destino && path.dirname(c.archivo) === '.'));
  if (!porMover.length) return fallo(`${path.basename(encontrados[0].archivo)} ya está ${enLugar(destino)}.`);
  const [primero, segundo] = porMover;
  if (!segundo || primero.puntaje - segundo.puntaje >= VENTAJA_CLARA) return proponerMover(primero, destino);
  return elegirDocumento(porMover.slice(0, NUMEROS.length), {
    pregunta: `¿Cuál muevo ${haciaLugar(destino)}?`,
    alElegir: (elegido) => proponerMover(elegido, destino),
  });
}

// Resuelve lo que dijo el usuario a una dirección: dictada ("juan arroba gmail
// punto com") o un nombre de correo.contactos. `nombre` sirve para el saludo.
function resolverDestinatario(dicho, contactos) {
  const limpio = limpiarDestinatario(dicho);
  if (!limpio) return null;
  const dictada = normalizarDireccion(limpio);
  if (esDireccionValida(dictada)) return { direccion: dictada, nombre: '' };
  const direccion = buscarContacto(limpio, contactos);
  if (!direccion) return null;
  return { direccion, nombre: limpio.charAt(0).toUpperCase() + limpio.slice(1) };
}

// Pregunta a quién va, el asunto y el contenido (solo lo que el usuario no dijo
// ya), prepara el borrador y lo abre en la app de correo o en Gmail para que lo
// edite. Aquí nunca se envía: el envío lo pide después el usuario ("Nube,
// envíalo") y lo atiende main.js con voz verificada y una confirmación.
// El estado de las preguntas encadenadas vive en este cierre.
async function escribirCorreo({ texto }, entorno) {
  const { esperar, redactarCorreo, extraerPartesDeCorreo, contactosDeCorreo, abrirCorreo: abrirMailto, correoAbrirCon, plataforma, abrirEnlace, ejecutar } = entorno;
  const dicho = leerPartes(await extraerPartesDeCorreo(texto ?? ''));
  const estado = {
    para: '',
    nombre: '',
    paraListo: false,
    sinDestinatario: false,
    intentosDePara: 0,
    ultimoNombre: '',
    asunto: limpiarAsunto(dicho.asunto),
    asuntoListo: false,
    contenido: dicho.contenido,
    intentosDeContenido: 0,
  };
  estado.asuntoListo = estado.asunto !== '';

  if (dicho.destinatario) {
    const resuelto = resolverDestinatario(dicho.destinatario, contactosDeCorreo);
    if (resuelto) Object.assign(estado, { para: resuelto.direccion, nombre: resuelto.nombre, paraListo: true });
    else Object.assign(estado, { intentosDePara: 1, ultimoNombre: limpiarDestinatario(dicho.destinatario) });
  }

  const preguntarPara = () => ({
    preguntar:
      estado.intentosDePara === 0
        ? '¿A quién va el correo?'
        : `No tengo el correo de ${estado.ultimoNombre}. Dímelo como juan arroba gmail punto com, o agrégalo en contactos en config.json.`,
    alResponder: async (respuesta) => {
      const resuelto = resolverDestinatario(respuesta, contactosDeCorreo);
      if (resuelto) Object.assign(estado, { para: resuelto.direccion, nombre: resuelto.nombre, paraListo: true });
      else {
        estado.intentosDePara += 1;
        estado.ultimoNombre = limpiarDestinatario(respuesta) || estado.ultimoNombre;
        if (estado.intentosDePara >= 2) Object.assign(estado, { paraListo: true, sinDestinatario: true });
      }
      return siguiente();
    },
  });

  const preguntarAsunto = () => ({
    preguntar: '¿Cuál es el asunto?',
    alResponder: async (respuesta) => {
      // Vacío (sin asunto, ninguno, no sé): lo propone la redacción.
      estado.asunto = limpiarAsunto(respuesta);
      estado.asuntoListo = true;
      return siguiente();
    },
  });

  const preguntarContenido = () => ({
    preguntar: '¿Qué quieres decir en el correo?',
    alResponder: async (respuesta) => {
      estado.contenido = respuesta.trim();
      if (!estado.contenido) {
        estado.intentosDeContenido += 1;
        if (estado.intentosDeContenido >= 2) return fallo('Sin saber qué decir no puedo preparar el correo. Pídemelo otra vez cuando quieras.');
      }
      return siguiente();
    },
  });

  async function terminar() {
    await esperar('Te preparo el correo, dame un momento.');
    const borrador = leerBorrador(await redactarCorreo({ contenido: estado.contenido, asunto: estado.asunto, nombre: estado.nombre }));
    if (!borrador) return fallo('No me salió el correo. Pídemelo con otras palabras.');

    // La app de correo exige un asunto de 1 a 120 caracteres en una línea.
    const asunto = (estado.asunto || borrador.asunto).replace(/\s+/g, ' ').trim().slice(0, 120).trim() || 'Sin asunto';
    const datos = { para: estado.para, asunto, cuerpo: borrador.cuerpo };
    const servicio = await detectarServicio(correoAbrirCon, { plataforma, ejecutar });
    const abierto = await abrirBorrador(servicio, datos, { plataforma, ejecutar, abrirEnlace, abrirMailto });

    const quien = estado.para ? `para ${estado.nombre || estado.para}` : 'sin destinatario';
    const base = `Listo, te abrí el correo ${quien} con el asunto «${asunto}»`;
    const partes = [];
    if (abierto.aviso) partes.push(abierto.aviso);
    if (abierto.servicio === 'mailto') partes.push(`${base}. Revísalo en tu app de correo y envíalo desde ahí.`);
    else if (estado.para) partes.push(`${base} en ${NOMBRE_DEL_SERVICIO[abierto.servicio]}. Edítalo si quieres y, cuando esté listo, di «Nube, envíalo».`);
    else partes.push(`${base} en ${NOMBRE_DEL_SERVICIO[abierto.servicio]}.`);
    if (estado.sinDestinatario) partes.push('Lo dejé sin destinatario; complétalo en el correo.');
    if (abierto.recortado) partes.push('El mensaje era muy largo y quedó recortado.');
    return {
      ...hecho(partes.join(' ')),
      correoAbierto: { servicio: abierto.servicio, referencia: abierto.referencia, para: estado.para, nombre: estado.nombre, asunto },
    };
  }

  function siguiente() {
    if (!estado.paraListo) return preguntarPara();
    if (!estado.asuntoListo) return preguntarAsunto();
    if (!estado.contenido) return preguntarContenido();
    return terminar();
  }

  return siguiente();
}

// La foto la soltó el usuario en la ventana: no sale del modelo, así que esta
// acción no está en la lista de órdenes que el intérprete puede elegir.
function maquetaDeFotoSoltada({ texto, foto }, entorno) {
  if (!fotoValida(foto)) return fallo('Esa foto no es un PNG ni un JPG, o pesa más de 8 megas.');
  const nombre = path.parse(texto).name.replace(/\p{Cc}/gu, ' ').trim() || 'foto';
  return {
    confirmar: `¿Hago una maqueta 3D de «${nombre}»? Tardo unos cinco minutos.`,
    alConfirmar: () => construirMaqueta({ foto: Buffer.from(foto), lugar: lugarPorDefecto() }, entorno),
  };
}

const ACCIONES = {
  abrir_aplicacion: abrirAplicacion,
  crear_carpeta: crearCarpeta,
  abrir_carpeta: abrirCarpeta,
  mover_a_papelera: moverAPapelera,
  buscar_en_internet: buscarEnInternet,
  ajustar_volumen: ajustarVolumen,
  recordar,
  olvidar,
  leer_archivo: leerArchivo,
  crear_documento: crearDocumento,
  crear_imagen: crearImagen,
  escribir_codigo: escribirCodigo,
  crear_maqueta: crearMaqueta,
  ajustar_maqueta: ajustarMaqueta,
  mover_archivo: moverUnArchivo,
  escribir_correo: escribirCorreo,
  maqueta_de_foto_soltada: maquetaDeFotoSoltada,
};

// macOS bloquea el escritorio, Documentos y Descargas hasta que el usuario da
// permiso; ese caso merece una explicación hablada y no un error técnico.
async function intentar(accion, plataforma) {
  try {
    return await accion();
  } catch (error) {
    if (error.code !== 'EPERM' && error.code !== 'EACCES') throw error;
    if (plataforma === 'win32') return fallo('Windows no me dio permiso para esa carpeta.');
    return fallo('macOS no me dio permiso para esa carpeta. Actívalo en Ajustes, Privacidad y seguridad, Archivos y carpetas.');
  }
}

// Las acciones delicadas no se ejecutan aquí: devuelven una pregunta en
// `confirmar` y la función `alConfirmar` para cuando el usuario diga que sí.
// Si hay que elegir entre opciones, devuelven `preguntar` y `alResponder`, que
// recibe lo que dijo el usuario.
// `entorno` trae lo que algunas acciones necesitan del resto del programa:
// hablar mientras trabajan, redactar con el modelo y dibujar.
// Lo que devuelven alConfirmar y alResponder puede ser otra pregunta: todas
// pasan por el mismo manejo de permisos.
function protegido(resultado, plataforma) {
  const { alConfirmar, alResponder } = resultado;
  if (!alConfirmar && !alResponder) return resultado;
  return {
    ...resultado,
    ...(alConfirmar && { alConfirmar: async () => protegido(await intentar(alConfirmar, plataforma), plataforma) }),
    ...(alResponder && { alResponder: async (dicho) => protegido(await intentar(() => alResponder(dicho), plataforma), plataforma) }),
  };
}

async function ejecutarOrden(orden, entorno = {}) {
  const plataforma = entorno.plataforma ?? process.platform;
  const completo = {
    mostrar: (ruta) => abrir(ruta, { plataforma }),
    abrirRuta: (ruta, opciones) => abrir(ruta, { plataforma, ...opciones }),
    mostrarComoTexto: (ruta) => abrirComoTexto(ruta, { plataforma }),
    abrirCorreo: (url) => abrirCorreo(url, { plataforma }),
    abrirEnlace: (url) => abrirEnNavegador(url, { plataforma }),
    ...entorno,
    plataforma,
  };
  return protegido(await intentar(() => ACCIONES[orden.accion](orden, completo), plataforma), plataforma);
}

module.exports = { ejecutarOrden, esAplicacionInstalada, abrirAplicacionEnWindows, esAccesoPermitido };
