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

test('en Windows imágenes, aplicaciones y volumen responden que todavía no están', async () => {
  assert.equal(sistema.disponible('imagenes', 'win32'), false);
  assert.equal(sistema.disponible('imagenes', 'darwin'), true);
  assert.equal(sistema.motivoNoDisponible('imagenes', 'darwin'), null);
  const pedir = (orden) => ejecutarOrden({ lugar: 'escritorio', volumen: 'subir', texto: 'Calculadora', ...orden }, { plataforma: 'win32', dibujanteDisponible: async () => assert.fail('no debe consultar a Draw Things') });
  assert.deepEqual(await pedir({ accion: 'crear_imagen' }), { hecho: false, frase: 'Crear imágenes por ahora solo funciona en Mac, con Draw Things.' });
  assert.deepEqual(await pedir({ accion: 'abrir_aplicacion' }), { hecho: false, frase: 'Abrir aplicaciones todavía no funciona en Windows.' });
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
