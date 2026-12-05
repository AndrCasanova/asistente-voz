const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { estaDentro, configurarLugares, rutaDe, nombresDeLugares } = require('../src/main/archivos');
const sistema = require('../src/main/sistema');
const { sintetizar, ritmoDeWindows } = require('../src/main/tts');
const { resolverBinario } = require('../src/main/stt');
const { prepararBibliotecasNativas } = require('../src/main/voz');
const { ejecutarOrden } = require('../src/main/acciones');
const { entornoDeArranque } = require('../scripts/iniciar');
const { recomendaciones } = require('../scripts/recomendar');
const { crearExtractor } = require('../src/main/voz');

const casa = 'C:\\Users\\Ana';
const entorno = {
  p: path.win32,
  casa,
  plataforma: 'win32',
  sistema: {
    Desktop: `${casa}\\OneDrive\\Escritorio`,
    Documents: `${casa}\\Documents`,
    Downloads: 'D:\\Descargas',
  },
};

test.afterEach(() => configurarLugares());

test('estaDentro con rutas de Windows: subcarpetas sí; hermanas, otra unidad y la misma carpeta no', () => {
  const w = path.win32;
  assert.equal(estaDentro('C:\\Users\\Ana', 'C:\\Users\\Ana\\Docs\\x', w), true);
  assert.equal(estaDentro('C:\\Users\\Ana', 'c:\\USERS\\ana\\Docs', w), true);
  assert.equal(estaDentro('C:\\Users\\Ana', 'C:\\Users\\Ana', w), false);
  assert.equal(estaDentro('C:\\Users\\Ana', 'C:\\Users\\Ana2\\x', w), false);
  assert.equal(estaDentro('C:\\Users\\Ana', 'C:\\Users\\Ana\\..\\Luis', w), false);
  assert.equal(estaDentro('C:\\Users\\Ana', 'D:\\Users\\Ana\\x', w), false);
  assert.equal(estaDentro('/home/ana', '/home/ana/docs', path.posix), true);
  assert.equal(estaDentro('/home/ana', '/home/ana2', path.posix), false);
});

test('en Windows las carpetas se revisan con separadores de Windows', () => {
  const rechazadas = configurarLugares({
    escritorio: '~/Desktop',
    tareas: '~\\Documents\\Tareas',
    otraUnidad: 'D:\\Datos',
    datos: 'C:\\Users\\Ana\\AppData\\Roaming',
    datosEnMinusculas: '~/appdata/local',
    oculta: '~\\.ssh',
    sistema: 'C:\\Windows',
    relativa: 'Documents',
    descargas: '~/Downloads/Clases',
  }, entorno);
  assert.deepEqual(nombresDeLugares(), ['escritorio', 'tareas', 'descargas']);
  assert.deepEqual(rechazadas.map(({ nombre }) => nombre), ['otraUnidad', 'datos', 'datosEnMinusculas', 'oculta', 'sistema', 'relativa']);
  assert.equal(rechazadas.find(({ nombre }) => nombre === 'datos').motivo, 'no puede estar dentro de AppData');
  assert.equal(rechazadas.find(({ nombre }) => nombre === 'datosEnMinusculas').motivo, 'no puede estar dentro de AppData');
});

test('en Windows el escritorio y las descargas son los que fija el sistema', () => {
  configurarLugares(undefined, entorno);
  assert.equal(rutaDe('escritorio', '', entorno), 'C:\\Users\\Ana\\OneDrive\\Escritorio');
  assert.equal(rutaDe('escritorio', 'Notas\\a.txt', entorno), 'C:\\Users\\Ana\\OneDrive\\Escritorio\\Notas\\a.txt');
  assert.equal(rutaDe('descargas', 'a.txt', entorno), 'D:\\Descargas\\a.txt');
  assert.equal(rutaDe('documentos', 'Clase', entorno), 'C:\\Users\\Ana\\Documents\\Clase');
});

test('en Windows un nombre dicho no puede salir de su carpeta', () => {
  configurarLugares(undefined, entorno);
  for (const nombre of ['..\\Documents2\\x', '../x', 'C:\\Windows\\win.ini', 'D:\\x', '\\\\servidor\\recurso']) {
    assert.throws(() => rutaDe('documentos', nombre, entorno), /sale de la carpeta/, nombre);
  }
  assert.throws(() => rutaDe('llaves', '', entorno), /no es una carpeta permitida/);
});

test('las mayúsculas distintas en Windows son la misma carpeta', () => {
  const rechazadas = configurarLugares({ clase: 'c:\\users\\ANA\\documents\\Clase' }, entorno);
  assert.deepEqual(rechazadas, []);
  assert.equal(rutaDe('clase', 'a.txt', entorno), 'c:\\users\\ANA\\documents\\Clase\\a.txt');
});

test('abrir en Windows usa shell.openPath y avisa si falla', async () => {
  const abiertas = [];
  const electron = (error) => () => ({ shell: { openPath: async (ruta) => { abiertas.push(ruta); return error; }, openExternal: async (url) => abiertas.push(url) } });
  await sistema.abrir('C:\\a.txt', { plataforma: 'win32', cargarElectron: electron('') });
  assert.deepEqual(abiertas, ['C:\\a.txt']);
  await assert.rejects(sistema.abrir('C:\\a.txt', { plataforma: 'win32', cargarElectron: electron('Failed to open path') }), /Failed to open path/);
  await sistema.abrirEnNavegador('https://www.google.com/search?q=hola', { plataforma: 'win32', cargarElectron: electron('') });
  assert.equal(abiertas.at(-1), 'https://www.google.com/search?q=hola');
});

test('en macOS se abre con /usr/bin/open y los mismos argumentos', async () => {
  const llamadas = [];
  const ejecutar = async (...args) => llamadas.push(args);
  await sistema.abrir('/tmp/a', { plataforma: 'darwin', ejecutar });
  await sistema.abrirComoTexto('/tmp/a.py', { plataforma: 'darwin', ejecutar });
  await sistema.abrirEnNavegador('https://www.google.com/search?q=x', { plataforma: 'darwin', ejecutar });
  assert.deepEqual(llamadas, [
    ['/usr/bin/open', ['/tmp/a']],
    ['/usr/bin/open', ['-t', '/tmp/a.py']],
    ['/usr/bin/open', ['https://www.google.com/search?q=x']],
  ]);
});

test('el código se abre en el Bloc de notas por su ruta completa, y solo se abren enlaces https', async () => {
  const llamadas = [];
  const ejecutar = async (...args) => llamadas.push(args);
  await sistema.abrirComoTexto('C:\\x\\a.py', { plataforma: 'win32', ejecutar, entorno: { SystemRoot: 'D:\\Win' } });
  await sistema.abrirComoTexto('C:\\x\\b.py', { plataforma: 'win32', ejecutar, entorno: {} });
  assert.deepEqual(llamadas, [['D:\\Win\\System32\\notepad.exe', ['C:\\x\\a.py']], ['C:\\Windows\\System32\\notepad.exe', ['C:\\x\\b.py']]]);
  for (const url of ['http://ejemplo.com', 'file:///etc/passwd', 'javascript:alert(1)']) {
    await assert.rejects(sistema.abrirEnNavegador(url, { plataforma: 'win32', ejecutar }), /Solo abro enlaces https/, url);
  }
});

test('en Windows imágenes y volumen responden que todavía no están; las aplicaciones sí existen', async () => {
  assert.equal(sistema.disponible('aplicaciones', 'win32'), true);
  assert.equal(sistema.disponible('imagenes', 'win32'), false);
  assert.equal(sistema.disponible('imagenes', 'darwin'), true);
  assert.equal(sistema.motivoNoDisponible('imagenes', 'darwin'), null);
  const pedir = (orden) => ejecutarOrden({ lugar: 'escritorio', volumen: 'subir', texto: 'Calculadora', ...orden }, { plataforma: 'win32', dibujanteDisponible: async () => assert.fail('no debe consultar a Draw Things') });
  assert.deepEqual(await pedir({ accion: 'crear_imagen' }), { hecho: false, frase: 'Crear imágenes por ahora solo funciona en Mac, con Draw Things.' });
  assert.deepEqual(await pedir({ accion: 'ajustar_volumen' }), { hecho: false, frase: 'Cambiar el volumen todavía no funciona en Windows.' });
});

const GUION = /Add-Type -AssemblyName System\.Speech/;

test('la voz de Windows va por PowerShell con guion fijo y el texto solo en el entorno', async () => {
  const llamadas = [];
  const ejecutar = async (programa, args, opciones) => {
    llamadas.push({ programa, args, opciones });
    fs.writeFileSync(opciones.env.NUBE_SALIDA, 'RIFF-falso');
  };
  const texto = '"; Remove-Item C:\\* -Recurse; $(calc) `n';
  const wav = await sintetizar(`--${texto}`, { voz: 'Sabina', palabrasPorMinuto: 270 }, { plataforma: 'win32', ejecutar, entorno: { SystemRoot: 'C:\\Windows', Path: 'x' } });
  assert.equal(wav.toString(), 'RIFF-falso');
  assert.equal(llamadas.length, 1);
  const [{ programa, args, opciones }] = llamadas;
  assert.equal(programa, 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command']);
  assert.equal(args.length, 6);
  assert.match(args[5], GUION);
  assert.doesNotMatch(args.join('\n'), /Remove-Item/);
  assert.equal(opciones.env.NUBE_TEXTO, texto);
  assert.equal(opciones.env.NUBE_VOZ, 'Sabina');
  assert.equal(opciones.env.NUBE_RITMO, '5');
  assert.equal(opciones.env.Path, 'x');
  assert.match(opciones.env.NUBE_SALIDA, /voz-\d+\.wav$/);
  assert.equal(fs.existsSync(opciones.env.NUBE_SALIDA), false, 'borra el archivo temporal');
});

test('el guion de voz de Windows elige voz en español, fija 22050 Hz de 16 bits mono y no lleva el texto', () => {
  let guion;
  return sintetizar('hola', { voz: '', palabrasPorMinuto: 180 }, {
    plataforma: 'win32',
    ejecutar: async (_, args, { env }) => { guion = args[5]; fs.writeFileSync(env.NUBE_SALIDA, 'x'); },
    entorno: {},
  }).then(() => {
    assert.match(guion, /Culture\.Name -like 'es\*'/);
    assert.match(guion, /SpeechAudioFormatInfo\(22050, .*Sixteen, .*Mono\)/);
    assert.match(guion, /\$env:NUBE_TEXTO/);
    assert.doesNotMatch(guion, /hola/);
  });
});

test('el ritmo se convierte desde palabras por minuto y se limita a -10..10', () => {
  assert.equal(ritmoDeWindows(180), 0);
  assert.equal(ritmoDeWindows(185), 0);
  assert.equal(ritmoDeWindows(270), 5);
  assert.equal(ritmoDeWindows(90), -5);
  assert.equal(ritmoDeWindows(2000), 10);
  assert.equal(ritmoDeWindows(0), -10);
  assert.equal(ritmoDeWindows(undefined), 0);
});

test('si PowerShell falla, el error dice por qué y no queda el archivo temporal', async () => {
  let salida;
  await assert.rejects(
    sintetizar('hola', { voz: '', palabrasPorMinuto: 180 }, {
      plataforma: 'win32',
      ejecutar: async (_, __, { env }) => { salida = env.NUBE_SALIDA; throw Object.assign(new Error('x'), { stderr: 'No hay ninguna voz en español instalada.\n' }); },
      entorno: {},
    }),
    /No pude generar la voz con Windows: No hay ninguna voz en español instalada\./,
  );
  assert.equal(fs.existsSync(salida), false);
});

test('whisper.cpp en Windows se busca en herramientas/whisper, también en Release', () => {
  const raiz = 'C:\\Nube';
  const conArchivos = (...archivos) => ({ plataforma: 'win32', existe: (ruta) => archivos.includes(ruta) });
  assert.equal(resolverBinario('whisper-cli', raiz, conArchivos('C:\\Nube\\herramientas\\whisper\\whisper-cli.exe')), 'C:\\Nube\\herramientas\\whisper\\whisper-cli.exe');
  assert.equal(resolverBinario('whisper-server', raiz, conArchivos('C:\\Nube\\herramientas\\whisper\\Release\\whisper-server.exe')), 'C:\\Nube\\herramientas\\whisper\\Release\\whisper-server.exe');
  assert.equal(resolverBinario('whisper-cli.exe', raiz, conArchivos('C:\\Nube\\herramientas\\whisper\\whisper-cli.exe')), 'C:\\Nube\\herramientas\\whisper\\whisper-cli.exe');
  assert.equal(resolverBinario('whisper-cli', raiz, conArchivos()), 'whisper-cli');
  assert.equal(resolverBinario('C:\\otro\\whisper-cli.exe', raiz, conArchivos('C:\\Nube\\herramientas\\whisper\\whisper-cli.exe')), 'C:\\otro\\whisper-cli.exe');
  assert.equal(resolverBinario('whisper-cli', '/nube', { plataforma: 'darwin', existe: () => true }), 'whisper-cli');
});

test('sherpa-onnx en Windows pone sus DLL al principio del PATH; en Mac no toca nada', () => {
  const win = { Path: 'C:\\Windows' };
  prepararBibliotecasNativas({ plataforma: 'win32', entorno: win });
  assert.equal(win.Path, `${path.join(__dirname, '..', 'node_modules', 'sherpa-onnx-win-x64')}${path.delimiter}C:\\Windows`);
  const mac = { PATH: '/usr/bin' };
  prepararBibliotecasNativas({ plataforma: 'darwin', entorno: mac });
  assert.deepEqual(mac, { PATH: '/usr/bin' });
});

test('el arranque pasa DYLD_LIBRARY_PATH solo en macOS', () => {
  assert.match(entornoDeArranque('darwin', { A: '1' }).DYLD_LIBRARY_PATH, /sherpa-onnx-darwin-arm64$/);
  assert.deepEqual(entornoDeArranque('win32', { A: '1' }), { A: '1' });
  const scripts = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')).scripts;
  assert.equal(scripts.start, 'node scripts/iniciar.js');
});

test('recomendar imprime un modelo por tarea y --nvidia activa los modelos con aceleración', () => {
  const equipoGrande = { memoria: 16 * 1024 ** 3, plataforma: 'win32', arquitectura: 'x64' };
  assert.deepEqual(recomendaciones([], equipoGrande), [
    'conversacion llama3.2:3b',
    'programacion qwen2.5-coder:7b',
    'vision qwen3-vl:4b-instruct',
    'oido small',
  ]);
  assert.deepEqual(recomendaciones(['--nvidia'], equipoGrande), [
    'conversacion llama3.2:3b',
    'programacion qwen2.5-coder:7b',
    'vision qwen3-vl:8b-instruct',
    'oido medium',
  ]);
});

const raiz = path.join(__dirname, '..');
const instaladorPs1 = fs.readFileSync(path.join(raiz, 'instalar.ps1'), 'utf8');
const instaladorSh = fs.readFileSync(path.join(raiz, 'instalar.sh'), 'utf8');
const urlDelModeloDeHablante = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx';

test('instalar.ps1 empieza con BOM UTF-8', () => {
  const inicio = fs.readFileSync(path.join(raiz, 'instalar.ps1')).subarray(0, 3);
  assert.deepEqual([...inicio], [0xef, 0xbb, 0xbf]);
});

test('instalar.ps1 busca whisper.cpp en la API de releases y acepta solo el repositorio oficial', () => {
  assert.match(instaladorPs1, /api\.github\.com\/repos\/ggml-org\/whisper\.cpp\/releases/);
  assert.ok(instaladorPs1.includes("'https://github.com/ggml-org/whisper.cpp/releases/download/'"));
  assert.match(instaladorPs1, /StartsWith\(\$prefijoDeWhisper\)/);
});

test('instalar.ps1 comprueba la huella SHA-256 que GitHub publica para el zip de whisper', () => {
  assert.match(instaladorPs1, /Digest = \$asset\.digest/);
  assert.match(instaladorPs1, /-like 'sha256:\*'/);
  assert.match(instaladorPs1, /Substring\('sha256:'\.Length\)\.ToUpperInvariant\(\)/);
  assert.match(instaladorPs1, /Descargar \$urlDeWhisper \$zip \$huellaDeWhisper/);
  assert.match(instaladorPs1, /GitHub no publicó la huella SHA-256 de este archivo; sigo sin comprobarla\./);
});

test('instalar.ps1 descarga con curl.exe y excluye las variantes cuda, cublas y vulkan', () => {
  assert.match(instaladorPs1, /curl\.exe -L --fail --retry 3/);
  assert.match(instaladorPs1, /notmatch 'cuda\|cublas\|vulkan/);
});

test('los dos instaladores usan la misma URL y la misma huella SHA-256 del modelo de hablante', () => {
  assert.ok(instaladorPs1.includes(urlDelModeloDeHablante));
  assert.ok(instaladorSh.includes(urlDelModeloDeHablante));
  const huellaPs1 = instaladorPs1.match(/\$huellaDelModeloDeHablante = '([0-9a-f]{64})'/i)?.[1];
  const huellaSh = instaladorSh.match(/^HUELLA_DEL_MODELO_DE_HABLANTE=([0-9a-f]{64})$/im)?.[1];
  assert.ok(huellaPs1);
  assert.equal(huellaPs1.toLowerCase(), huellaSh?.toLowerCase());
});

test('ningún instalador baja el modelo de hablante de huggingface.co/wespeaker', () => {
  assert.ok(!instaladorPs1.includes('huggingface.co/wespeaker'));
  assert.ok(!instaladorSh.includes('huggingface.co/wespeaker'));
});

test('crearExtractor explica que el ONNX de Hugging Face no sirve', () => {
  const carpeta = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'voz-'));
  try {
    fs.writeFileSync(path.join(carpeta, 'voxceleb_resnet34_LM.onnx'), 'x');
    assert.throws(
      () => crearExtractor(path.join(carpeta, 'wespeaker_en_voxceleb_resnet34_LM.onnx')),
      /Hugging Face.*wespeaker_en_voxceleb_resnet34_LM\.onnx/,
    );
    const vacia = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'voz-'));
    try {
      assert.throws(() => crearExtractor(path.join(vacia, 'x.onnx')), /Falta el modelo de voz/);
    } finally {
      fs.rmSync(vacia, { recursive: true, force: true });
    }
  } finally {
    fs.rmSync(carpeta, { recursive: true, force: true });
  }
});

test('abrirCorreo usa openExternal en Windows, /usr/bin/open en Mac y solo acepta mailto', async () => {
  const abiertas = [];
  const cargarElectron = () => ({ shell: { openExternal: async (url) => abiertas.push(url) } });
  await sistema.abrirCorreo('mailto:a@b.com?subject=Hola', { plataforma: 'win32', cargarElectron });
  assert.deepEqual(abiertas, ['mailto:a@b.com?subject=Hola']);

  const llamadas = [];
  await sistema.abrirCorreo('mailto:?subject=Hola', { plataforma: 'darwin', ejecutar: async (...args) => llamadas.push(args) });
  assert.deepEqual(llamadas, [['/usr/bin/open', ['mailto:?subject=Hola']]]);

  for (const url of ['https://ejemplo.com', 'http://ejemplo.com', 'file:///etc/passwd', 'javascript:alert(1)', 'MAILTO:a@b.com', '']) {
    await assert.rejects(sistema.abrirCorreo(url, { plataforma: 'win32', cargarElectron }), /Solo abro enlaces mailto/, url);
    await assert.rejects(sistema.abrirCorreo(url, { plataforma: 'darwin', ejecutar: async () => assert.fail('no debe abrir') }), /Solo abro enlaces mailto/, url);
  }
  assert.equal(abiertas.length, 1);
});

test('instalar.cmd y iniciar.cmd tienen finales CRLF y llaman a lo que deben', () => {
  const raiz = path.join(__dirname, '..');
  const instalar = fs.readFileSync(path.join(raiz, 'instalar.cmd'), 'utf8');
  const iniciar = fs.readFileSync(path.join(raiz, 'iniciar.cmd'), 'utf8');
  for (const texto of [instalar, iniciar]) {
    assert.ok(!/(^|[^\r])\n/.test(texto), 'todos los finales de línea son CRLF');
    assert.ok(!/[^\x00-\x7f]/.test(texto), 'sin acentos: cmd no lee UTF-8');
    assert.match(texto, /cd \/d "%~dp0"/);
  }
  assert.match(instalar, /powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar\.ps1"/);
  assert.match(instalar, /pause/);
  assert.match(iniciar, /if not exist node_modules/);
  assert.match(iniciar, /call npm start/);
});

test('instalar.cmd explica cuando falta instalar.ps1 o se abrió dentro del ZIP', () => {
  const instalar = fs.readFileSync(path.join(__dirname, '..', 'instalar.cmd'), 'utf8');
  // Debe comprobarlo antes de llamar a PowerShell y otra vez si falla.
  const llamada = instalar.indexOf('powershell -NoProfile');
  assert.ok(instalar.indexOf('if not exist "%~dp0instalar.ps1"') < llamada);
  assert.ok(instalar.lastIndexOf('if not exist "%~dp0instalar.ps1"') > llamada);
  assert.match(instalar, /\\AppData\\Local\\Temp\\/);
  assert.match(instalar, /Historial de proteccion/);
});

test('instalar.ps1 no abre procesos ocultos', () => {
  const instalar = fs.readFileSync(path.join(__dirname, '..', 'instalar.ps1'), 'utf8');
  assert.doesNotMatch(instalar, /-WindowStyle\s+Hidden/i);
});

test('los .command de Mac tienen permiso de ejecución y finales LF', { skip: process.platform === 'win32' }, () => {
  const raiz = path.join(__dirname, '..');
  for (const nombre of ['instalar.command', 'iniciar.command']) {
    const ruta = path.join(raiz, nombre);
    assert.ok(fs.statSync(ruta).mode & 0o100, `${nombre} es ejecutable`);
    const texto = fs.readFileSync(ruta, 'utf8');
    assert.ok(texto.startsWith('#!/bin/bash\n'));
    assert.ok(!texto.includes('\r'));
    assert.match(texto, /cd "\$\(dirname "\$0"\)"/);
  }
});

test('instalar.ps1 conserva el BOM y los finales CRLF, y tiene -SinPreguntas', () => {
  const bytes = fs.readFileSync(path.join(__dirname, '..', 'instalar.ps1'));
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  const texto = bytes.toString('utf8');
  assert.ok(!/(^|[^\r])\n/.test(texto), 'todos los finales de línea son CRLF');
  assert.match(texto, /^param\(\[switch\]\$SinPreguntas\)\r?$/m);
  assert.match(texto, /winget install -e --id \$idDeWinget --accept-package-agreements --accept-source-agreements/);
  assert.match(texto, /CreateShortcut/);
});

test('instalar.sh tiene permiso de ejecución y la sintaxis de bash es válida', { skip: process.platform === 'win32' }, () => {
  const ruta = path.join(raiz, 'instalar.sh');
  assert.ok(fs.statSync(ruta).mode & 0o100, 'instalar.sh es ejecutable');
  assert.ok(!instaladorSh.includes('\r'));
  assert.ok(instaladorSh.startsWith('#!/bin/bash\n'));
  require('node:child_process').execFileSync('bash', ['-n', ruta]);
});

test('instalar.sh acepta --sin-preguntas, pregunta solo con terminal y ofrece el acceso directo', () => {
  assert.match(instaladorSh, /--sin-preguntas\)\s*SIN_PREGUNTAS=1/);
  // Sin terminal y sin --sin-preguntas no se instala nada.
  assert.match(instaladorSh, /\[ -t 0 \] \|\| return 1/);
  assert.match(instaladorSh, /raw\.githubusercontent\.com\/Homebrew\/install\/HEAD\/install\.sh/);
  assert.match(instaladorSh, /preguntar "¿Creo un acceso directo a Nube en el escritorio\?" n/);
  assert.match(instaladorSh, /preguntar "¿Abro Nube ahora\?"/);
  assert.match(instaladorSh, /Nube\.command/);
  const comando = fs.readFileSync(path.join(raiz, 'instalar.command'), 'utf8');
  assert.match(comando, /bash \.\/instalar\.sh "\$@"/);
});

test('.gitattributes fija LF para .sh y .command, y CRLF para .cmd y .ps1', () => {
  const atributos = fs.readFileSync(path.join(raiz, '.gitattributes'), 'utf8');
  for (const [patron, eol] of [['*.sh', 'lf'], ['*.command', 'lf'], ['*.cmd', 'crlf'], ['*.ps1', 'crlf']]) {
    const linea = atributos.split(/\r?\n/).find((l) => l.startsWith(`${patron} `));
    assert.ok(linea, `${patron} está en .gitattributes`);
    assert.match(linea, new RegExp(`\\beol=${eol}\\b`));
  }
});

// Abrir aplicaciones en Windows, con variables de entorno y carpetas simuladas.
const { abrirAplicacionEnWindows, esAccesoPermitido } = require('../src/main/acciones');

const MENU = 'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs';
const entornoDeApps = { ProgramData: 'C:\\ProgramData', APPDATA: 'C:\\Users\\Ana\\AppData\\Roaming', USERPROFILE: 'C:\\Users\\Ana', PUBLIC: 'C:\\Users\\Public', SystemRoot: 'C:\\Windows' };

const archivo = (name) => ({ name, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false });
const carpeta = (name) => ({ name, isFile: () => false, isDirectory: () => true, isSymbolicLink: () => false });

// `arbol` asigna a cada carpeta sus entradas; las que no están no existen.
function appsCon({ arbol = {}, tienda = [] } = {}) {
  const abiertos = [];
  const ejecutados = [];
  const opciones = {
    entorno: entornoDeApps,
    leerCarpeta: async (ruta) => {
      if (!(ruta in arbol)) throw Object.assign(new Error('no existe'), { code: 'ENOENT' });
      return arbol[ruta];
    },
    ejecutar: async (programa, args, extra) => {
      ejecutados.push([programa, args, extra]);
      if (/powershell/i.test(programa)) return { stdout: JSON.stringify(tienda) };
      return { stdout: '' };
    },
    abrirAcceso: async (ruta) => abiertos.push(ruta),
  };
  return { opciones, abiertos, ejecutados };
}

test('Windows: encuentra un .lnk en el menú Inicio, incluso en una subcarpeta', async () => {
  const { opciones, abiertos } = appsCon({ arbol: { [MENU]: [carpeta('Office'), archivo('Léeme.txt')], [`${MENU}\\Office`]: [archivo('Word.lnk')] } });
  const resultado = await abrirAplicacionEnWindows('word', opciones);
  assert.deepEqual(resultado, { hecho: true, frase: 'Listo, abrí word.' });
  assert.deepEqual(abiertos, [`${MENU}\\Office\\Word.lnk`]);
});

test('Windows: prefiere la coincidencia exacta y, si no, el nombre más corto', async () => {
  const arbol = { [MENU]: [archivo('Notepad++ Portable Edition.lnk'), archivo('Notepad.lnk'), archivo('Notepad++.lnk')] };
  const a = appsCon({ arbol });
  await abrirAplicacionEnWindows('Notepad', a.opciones);
  assert.deepEqual(a.abiertos, [`${MENU}\\Notepad.lnk`]);
  const b = appsCon({ arbol: { [MENU]: [archivo('Notepad++ Portable Edition.lnk'), archivo('Notepad++.lnk')] } });
  await abrirAplicacionEnWindows('notepad', b.opciones);
  assert.deepEqual(b.abiertos, [`${MENU}\\Notepad++.lnk`]);
});

test('Windows: ignora los accesos de desinstalar', async () => {
  const { opciones, abiertos } = appsCon({ arbol: { [MENU]: [archivo('Desinstalar Zoom.lnk'), archivo('Uninstall Zoom.lnk')] } });
  const resultado = await abrirAplicacionEnWindows('zoom', opciones);
  assert.equal(resultado.hecho, false);
  assert.deepEqual(abiertos, []);
});

test('Windows: usa el alias de la calculadora', async () => {
  const { opciones, abiertos } = appsCon({ arbol: { [MENU]: [archivo('Calculator.lnk')] } });
  assert.equal((await abrirAplicacionEnWindows('Calculadora', opciones)).hecho, true);
  assert.deepEqual(abiertos, [`${MENU}\\Calculator.lnk`]);
});

test('Windows: abre una app de la Tienda con un AppID válido, por ruta completa y con límite de tiempo', async () => {
  const id = 'Microsoft.WindowsCalculator_8wekyb3d8bbwe!App';
  const { opciones, abiertos, ejecutados } = appsCon({ tienda: [{ Name: 'Calculadora', AppID: id }] });
  assert.equal((await abrirAplicacionEnWindows('calculadora', opciones)).hecho, true);
  assert.deepEqual(abiertos, []);
  const [consulta, apertura] = ejecutados;
  assert.equal(consulta[0], 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  assert.deepEqual(consulta[1], ['-NoProfile', '-NonInteractive', '-Command', 'Get-StartApps | ConvertTo-Json -Compress']);
  assert.deepEqual(consulta[2], { timeout: 10000, windowsHide: true });
  assert.deepEqual(apertura, ['C:\\Windows\\explorer.exe', [`shell:AppsFolder\\${id}`], undefined]);
});

test('Windows: rechaza un AppID con comillas, &, otros símbolos o demasiado largo', async () => {
  for (const id of ['App" /c calc', "App' x", 'a&calc', 'a|b', 'a<b', 'a>b', 'a^b', '100%', 'a\nb', '', 'x'.repeat(261)]) {
    const { opciones, ejecutados } = appsCon({ tienda: [{ Name: 'Truco', AppID: id }] });
    const resultado = await abrirAplicacionEnWindows('truco', opciones);
    assert.equal(resultado.hecho, false, JSON.stringify(id));
    assert.equal(ejecutados.length, 1, 'solo la consulta, nunca explorer.exe');
  }
  const { opciones, ejecutados } = appsCon({ tienda: [{ Name: 'Largo', AppID: 'x'.repeat(260) }] });
  assert.equal((await abrirAplicacionEnWindows('largo', opciones)).hecho, true);
  assert.equal(ejecutados.length, 2);
});

test('Windows: ms-settings: va por explorer.exe y no por cmd.exe', async () => {
  for (const dicho of ['configuración', 'Ajustes']) {
    const { opciones, ejecutados, abiertos } = appsCon();
    assert.equal((await abrirAplicacionEnWindows(dicho, opciones)).hecho, true);
    assert.deepEqual(ejecutados, [['C:\\Windows\\explorer.exe', ['ms-settings:'], undefined]]);
    assert.deepEqual(abiertos, []);
  }
});

test('Windows: un nombre con barras o guion inicial se rechaza antes de buscar nada', async () => {
  const llamadas = [];
  const entorno = { plataforma: 'win32', abrirRuta: async (...a) => llamadas.push(a) };
  for (const texto of ['C:\\Windows\\System32\\cmd.exe', '..\\Trampa', 'a/b', '-Embedding', 'x; calc']) {
    assert.deepEqual(await ejecutarOrden({ accion: 'abrir_aplicacion', texto, lugar: 'escritorio' }, entorno), { hecho: false, frase: 'Ese no parece el nombre de una aplicación.' }, texto);
  }
  assert.deepEqual(llamadas, []);
});

test('Windows: no abre nada que quede fuera de las carpetas de accesos ni que no sea .lnk o .url', async () => {
  const carpetas = [MENU, 'C:\\Users\\Ana\\Desktop'];
  assert.equal(esAccesoPermitido(`${MENU}\\Office\\Word.lnk`, carpetas), true);
  assert.equal(esAccesoPermitido('C:\\Users\\Ana\\Desktop\\Juego.URL', carpetas), true);
  assert.equal(esAccesoPermitido('C:\\Users\\Ana\\Downloads\\Word.lnk', carpetas), false);
  assert.equal(esAccesoPermitido(`${MENU}\\..\\..\\Word.lnk`, carpetas), false);
  assert.equal(esAccesoPermitido(`${MENU}2\\Word.lnk`, carpetas), false);
  assert.equal(esAccesoPermitido('D:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\Word.lnk', carpetas), false);
  assert.equal(esAccesoPermitido(`${MENU}\\Word.exe`, carpetas), false);
  assert.equal(esAccesoPermitido(MENU, carpetas), false);

  // Un nombre de entrada que intenta salirse de la carpeta no se abre.
  const { opciones, abiertos } = appsCon({ arbol: { [MENU]: [archivo('..\\..\\..\\..\\Users\\Ana\\Downloads\\Trampa.lnk')] } });
  assert.equal((await abrirAplicacionEnWindows('trampa', opciones)).hecho, false);
  assert.deepEqual(abiertos, []);
});

test('Windows: no sigue enlaces simbólicos, baja hasta 3 niveles y lee como mucho 3000 entradas', async () => {
  const enlace = { ...carpeta('Enlace'), isSymbolicLink: () => true };
  const profundo = { [MENU]: [enlace, carpeta('a')], [`${MENU}\\a`]: [carpeta('b')], [`${MENU}\\a\\b`]: [carpeta('c')], [`${MENU}\\a\\b\\c`]: [carpeta('d'), archivo('Tres.lnk')], [`${MENU}\\a\\b\\c\\d`]: [archivo('Cuatro.lnk')], [`${MENU}\\Enlace`]: [archivo('Oculto.lnk')] };
  const uno = appsCon({ arbol: profundo });
  await abrirAplicacionEnWindows('tres', uno.opciones);
  assert.deepEqual(uno.abiertos, [`${MENU}\\a\\b\\c\\Tres.lnk`]);
  const dos = appsCon({ arbol: profundo });
  assert.equal((await abrirAplicacionEnWindows('cuatro', dos.opciones)).hecho, false);
  assert.equal((await abrirAplicacionEnWindows('oculto', dos.opciones)).hecho, false);

  let leidas = 0;
  const muchas = Array.from({ length: 5000 }, (_, i) => archivo(`Programa ${i}.lnk`));
  const tope = appsCon();
  tope.opciones.leerCarpeta = async () => { leidas += 1; return muchas; };
  await abrirAplicacionEnWindows('programa 4999', tope.opciones);
  assert.deepEqual(tope.abiertos, [], 'la entrada 4999 queda más allá del tope');
  assert.equal(leidas, 1, 'con el tope alcanzado no se leen más carpetas');
});

test('gmail abre la web en cualquier sistema; correo es Gmail en Windows y la app Mail en Mac', async () => {
  const enlaces = [];
  const ejecutados = [];
  const entornoDe = (plataforma) => ({ plataforma, abrirEnlace: async (url) => enlaces.push(url), ejecutar: async (...a) => ejecutados.push(a), abrirRuta: async () => assert.fail('no es un acceso') });
  const pedir = (texto, plataforma) => ejecutarOrden({ accion: 'abrir_aplicacion', texto, lugar: 'escritorio' }, entornoDe(plataforma));

  assert.equal((await pedir('Gmail', 'win32')).hecho, true);
  assert.equal((await pedir('correo', 'win32')).hecho, true);
  assert.equal((await pedir('gmail', 'darwin')).hecho, true);
  assert.deepEqual(enlaces, ['https://mail.google.com/', 'https://mail.google.com/', 'https://mail.google.com/']);
  assert.deepEqual(ejecutados, []);

  assert.equal((await pedir('correo', 'darwin')).hecho, true);
  assert.deepEqual(ejecutados, [['/usr/bin/open', ['-a', 'Mail']]]);
  assert.equal(enlaces.length, 3);
});
