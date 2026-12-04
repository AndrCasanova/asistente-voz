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
} = require('./archivos');
const { normalizarDireccion, esDireccionValida, buscarContacto, armarMailto, leerBorrador } = require('./correo');
const { limpiarParaMostrar, nombreVisible } = require('./gmail');
const { documentoWord } = require('./docx');
const { leerRespuesta } = require('./codigo');
const { glbDe, fotoValida, BYTES_MAXIMOS_DE_FOTO } = require('./maqueta');
const { motivoNoDisponible, esEjecutable, abrir, abrirComoTexto, abrirEnNavegador, abrirCorreo } = require('./sistema');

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

async function abrirAplicacion({ texto }, { plataforma }) {
  const motivo = motivoNoDisponible('aplicaciones', plataforma);
  if (motivo) return fallo(motivo);
  // El nombre lo escribe el modelo a partir de lo que oyó. Sin barras no puede
  // ser la ruta de un programa cualquiera, y sin guion inicial no puede pasar
  // por una opción de `open`.
  if (!NOMBRE_DE_APLICACION.test(texto)) return fallo('Ese no parece el nombre de una aplicación.');
  try {
    await correr(OPEN, ['-a', texto]);
  } catch {
    // `open -a` busca por el nombre del paquete, que suele estar en inglés
    // ("Calculator"). Spotlight sí conoce el nombre traducido que ve el usuario.
    const consulta = `kMDItemContentType == "com.apple.application-bundle" && kMDItemDisplayName == "*${texto}*"cd`;
    const dondeBuscar = carpetasDeAplicaciones().filter(existsSync).flatMap((carpeta) => ['-onlyin', carpeta]);
    const { stdout } = await correr(MDFIND, [...dondeBuscar, consulta]);
    const [app] = stdout.split('\n').filter(esAplicacionInstalada).sort((a, b) => a.length - b.length);
    if (!app) return fallo(`No encontré ninguna aplicación llamada ${texto}.`);
    await correr(OPEN, [app]);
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

const ORDINALES = {
  uno: 0, primero: 0, primera: 0, 1: 0,
  dos: 1, segundo: 1, segunda: 1, 2: 1,
  tres: 2, tercero: 2, tercera: 2, 3: 2,
  cuatro: 3, cuarto: 3, cuarta: 3, 4: 3,
  cinco: 4, quinto: 4, quinta: 4, 5: 4,
};

const clavesDeArchivo = (opcion) => [...palabrasClave(path.parse(opcion.archivo).name), ...palabrasClave(opcion.lugar)];

// Dice cuál de las opciones eligió el usuario, o -1 si no se entiende: por
// número, "el último" o una parte del nombre o de la carpeta que solo una
// opción tenga.
function opcionElegida(dicho, opciones, clavesDe = clavesDeArchivo) {
  const palabras = palabrasClave(dicho);
  const ordinal = palabras.find((palabra) => Object.hasOwn(ORDINALES, palabra) || palabra === 'ultimo' || palabra === 'ultima');
  if (ordinal) {
    const indice = ordinal === 'ultimo' || ordinal === 'ultima' ? opciones.length - 1 : ORDINALES[ordinal];
    return indice < opciones.length ? indice : -1;
  }
  if (!palabras.length) return -1;
  const coinciden = opciones.flatMap((opcion, indice) => {
    const claves = clavesDe(opcion);
    return palabras.every((palabra) => claves.includes(palabra)) ? [indice] : [];
  });
  return coinciden.length === 1 ? coinciden[0] : -1;
}

// Los documentos se ofrecen de a tres; los correos, de a cinco.
const NUMEROS = ['uno', 'dos', 'tres'];
const NUMEROS_DE_CORREO = [...NUMEROS, 'cuatro', 'cinco'];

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

// Pide el borrador al modelo y resuelve el destinatario: una dirección dictada
// o un nombre de correo.contactos. `para` queda vacío si no hay ninguno.
async function prepararBorrador(texto, { redactarCorreo, contactosDeCorreo }) {
  const borrador = leerBorrador(await redactarCorreo(texto));
  if (!borrador) return null;
  const dicho = borrador.destinatario;
  let para = '';
  if (dicho) {
    const dictada = normalizarDireccion(dicho);
    para = esDireccionValida(dictada) ? dictada : (buscarContacto(dicho, contactosDeCorreo) ?? '');
  }
  return { borrador, para, dicho, sinContacto: dicho && !para ? dicho : null };
}

// Solo prepara un borrador: no pide confirmación porque abrirlo no envía nada.
// `sinCuenta` es cuando se pidió enviar y no hay Gmail configurado.
async function escribirCorreo({ texto }, entorno, { sinCuenta = false } = {}) {
  const { esperar, abrirCorreo: abrirBorrador } = entorno;
  await esperar('Te preparo el borrador, dame un momento.');
  const preparado = await prepararBorrador(texto, entorno);
  if (!preparado) return fallo('No me salió el borrador. Pídemelo con otras palabras.');
  const { borrador, para, sinContacto } = preparado;
  const { url, recortado } = armarMailto({ para, asunto: borrador.asunto, cuerpo: borrador.cuerpo });
  await abrirBorrador(url);

  const tema = borrador.asunto.replace(/\s+/g, ' ');
  const aviso = recortado ? ' El mensaje era muy largo y lo recorté.' : '';
  const previo = sinCuenta ? 'No tengo tu Gmail configurado; te dejé un borrador. ' : '';
  if (sinContacto) {
    return hecho(`${previo}No tengo el correo de ${sinContacto}; lo dejé vacío. Puedes agregarlo en config.json, en correo.contactos. Abrí el borrador con el asunto '${tema}'.${aviso} Revísalo y envíalo tú.`);
  }
  const quien = para ? `para ${para}` : 'sin destinatario';
  if (sinCuenta) return hecho(`${previo}Es ${quien}, con el asunto '${tema}'.${aviso} Revísalo y envíalo tú.`);
  return hecho(`Te abrí un borrador ${quien} con el asunto '${tema}'.${aviso} Revísalo y envíalo tú.`);
}

// Nunca envía por su cuenta: deja el correo pendiente en la ventana de
// revisión, y solo el botón Enviar de esa ventana lo manda.
async function enviarCorreoReal(orden, entorno) {
  if (!entorno.cuentaDeCorreo?.()) return escribirCorreo(orden, entorno, { sinCuenta: true });
  await entorno.esperar('Te preparo el correo, dame un momento.');
  const preparado = await prepararBorrador(orden.texto, entorno);
  if (!preparado) return fallo('No me salió el correo. Pídemelo con otras palabras.');
  const { borrador, para, dicho } = preparado;
  if (!para) return fallo('¿A qué dirección lo envío? Puedes agregarla en contactos.');

  const asunto = borrador.asunto.replace(/[\r\n\0]+/g, ' ').trim().slice(0, 120) || 'Sin asunto';
  const cuerpo = borrador.cuerpo.replace(/\0/g, '');
  if (cuerpo.length > 2500) return fallo('El correo me salió de más de 2.500 caracteres. Pídemelo más corto.');
  const quien = limpiarParaMostrar(esDireccionValida(normalizarDireccion(dicho)) ? para : dicho).replace(/\s+/g, ' ').trim().slice(0, 40) || para;
  if (!entorno.proponerEnvio({ para, asunto, cuerpo, quien })) return fallo('Estoy enviando otro correo; espera a que termine.');
  return hecho(`Te muestro el correo para ${quien}. Revísalo y pulsa Enviar si está bien.`);
}

const caracteres = (texto, maximo) => (texto.length > maximo ? `${texto.slice(0, maximo - 1).trimEnd()}…` : texto);

// El correo es de un tercero: solo se lee, se resume y se cuenta. Nada de lo
// que diga el texto puede disparar otra acción.
async function revisarCorreo(_orden, entorno) {
  const { cuentaDeCorreo, listarCorreos, leerUnCorreo, resumirCorreo, nota, esperar } = entorno;
  if (!cuentaDeCorreo?.()) return fallo('Primero configura tu Gmail en Ajustes.');
  await esperar('Reviso tu bandeja, dame un momento.');
  let correos;
  try {
    correos = await listarCorreos();
  } catch (error) {
    return fallo(`No pude revisar tu correo: ${error.message}`);
  }
  if (!correos.length) return hecho('No tienes correos en la bandeja de entrada.');

  const lista = correos.map(({ de, asunto }, i) => `${NUMEROS_DE_CORREO[i]}, de ${nombreVisible(de)}, «${caracteres(asunto.replace(/\s+/g, ' '), 60)}»`);
  const claves = ({ de, asunto }) => [...palabrasClave(nombreVisible(de)), ...palabrasClave(asunto)];
  return {
    preguntar: `Tus últimos correos: ${lista.join('; ')}. ¿Cuál te resumo?`,
    alResponder: async (dicho) => {
      const indice = opcionElegida(dicho, correos, claves);
      if (indice < 0) return fallo('No entendí cuál. Pídemelo otra vez.');
      const { uid, de, asunto } = correos[indice];
      await esperar('Déjame leerlo.');
      let correo;
      try {
        correo = await leerUnCorreo(uid);
      } catch (error) {
        return fallo(`No pude leer ese correo: ${error.message}`);
      }
      if (!correo.texto) return fallo('Ese correo no tiene texto que pueda leer.');
      const resumen = await resumirCorreo(`De: ${correo.de}\nAsunto: ${correo.asunto}\n\n${correo.texto}`);
      nota?.(`De: ${de}  Asunto: ${asunto}`);
      return hecho(resumen);
    },
  };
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
  enviar_correo: enviarCorreoReal,
  revisar_correo: revisarCorreo,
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
    ...entorno,
    plataforma,
  };
  return protegido(await intentar(() => ACCIONES[orden.accion](orden, completo), plataforma), plataforma);
}

module.exports = { ejecutarOrden, esAplicacionInstalada };
