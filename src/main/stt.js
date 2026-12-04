const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');
const { existsSync } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { envolverEnWav, limpiarTranscripcion } = require('./texto');
const { rutaTemporal } = require('./temporal');

const ejecutar = promisify(execFile);

const ESPERA_DE_ARRANQUE = 30_000;
const ESPERA_ENTRE_REINTENTOS = 60_000;

// En Windows whisper.cpp no se instala con un gestor de paquetes: instalar.ps1
// lo descarga a herramientas/whisper (el zip a veces trae una carpeta Release).
// Un binario con ruta, o uno que no está ahí, se deja como lo escribió el
// usuario para que lo resuelva el PATH.
function resolverBinario(nombre, raiz, { plataforma = process.platform, existe = existsSync } = {}) {
  if (plataforma !== 'win32' || /[\\/]/.test(nombre)) return nombre;
  const archivo = path.win32.extname(nombre).toLowerCase() === '.exe' ? nombre : `${nombre}.exe`;
  const carpeta = path.win32.join(raiz, 'herramientas', 'whisper');
  return [path.win32.join(carpeta, archivo), path.win32.join(carpeta, 'Release', archivo)].find(existe) ?? nombre;
}

const instalador = (plataforma = process.platform) => (plataforma === 'win32' ? 'instalar.ps1' : './instalar.sh');

// whisper-cli carga el modelo desde el disco en cada frase. whisper-server lo
// carga una vez y se queda esperando, así que cada transcripción solo paga el
// tiempo de transcribir. Si no está instalado, se sigue usando whisper-cli.
let servidor = null;
// Instante del último arranque intentado; 0 si nunca se intentó o si el
// servidor está desactivado en la configuración.
let ultimoIntento = 0;

function pausa(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

async function arrancarServidor(stt, raiz) {
  detenerServidor();
  const nombre = stt.servidor ?? 'whisper-server';
  if (!nombre) return false;
  ultimoIntento = Date.now();
  const binario = resolverBinario(nombre, raiz);
  const puerto = stt.puerto ?? 8178;
  const direccion = `http://127.0.0.1:${puerto}`;

  const proceso = spawn(
    binario,
    ['-m', path.resolve(raiz, stt.modelo), '-l', stt.idioma, '--host', '127.0.0.1', '--port', String(puerto)],
    { stdio: 'ignore' },
  );
  let vivo = true;
  proceso.on('error', () => { vivo = false; });
  proceso.on('exit', () => {
    vivo = false;
    if (servidor?.proceso === proceso) servidor = null;
  });

  const limite = Date.now() + ESPERA_DE_ARRANQUE;
  while (vivo && Date.now() < limite) {
    // Mientras carga el modelo todavía no acepta conexiones.
    const responde = await fetch(direccion).then(() => true, () => false);
    if (responde) {
      servidor = { direccion, proceso };
      return true;
    }
    await pausa(300);
  }
  proceso.kill();
  return false;
}

function detenerServidor() {
  servidor?.proceso.kill();
  servidor = null;
}

// Un servidor colgado no debe dejar al asistente sin oír: pasado el tiempo,
// la frase va por whisper-cli.
const ESPERA_DEL_SERVIDOR = 60_000;

async function transcribirConServidor(pcm16, espera = ESPERA_DEL_SERVIDOR) {
  const formulario = new FormData();
  formulario.append('file', new Blob([envolverEnWav(pcm16)], { type: 'audio/wav' }), 'oido.wav');
  formulario.append('response_format', 'json');
  formulario.append('temperature', '0');
  const respuesta = await fetch(`${servidor.direccion}/inference`, { method: 'POST', body: formulario, signal: AbortSignal.timeout(espera) });
  if (!respuesta.ok) throw new Error(`whisper-server respondió ${respuesta.status}`);
  const { text } = await respuesta.json();
  return limpiarTranscripcion(text ?? '');
}

async function transcribirConCli(pcm16, stt, raiz) {
  const wav = rutaTemporal('oido.wav');
  await fs.writeFile(wav, envolverEnWav(pcm16), { mode: 0o600 });
  try {
    const { stdout } = await ejecutar(
      resolverBinario(stt.binario, raiz),
      ['-m', path.resolve(raiz, stt.modelo), '-f', wav, '-l', stt.idioma, '-nt', '-np'],
      { timeout: 60_000 },
    );
    return limpiarTranscripcion(stdout);
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error(`No encuentro "${stt.binario}". Ejecuta ${instalador()} para instalar whisper.cpp.`);
    }
    throw new Error(`whisper.cpp falló: ${(error.stderr || error.message).trim().slice(-300)}`);
  } finally {
    await fs.rm(wav, { force: true });
  }
}

// Si el servidor murió o no llegó a arrancar, se reintenta en el turno
// siguiente, como mucho una vez por minuto, antes de caer al camino lento.
async function transcribir(pcm16, stt, raiz, { ahora = Date.now, arrancar = arrancarServidor, esperaDelServidor = ESPERA_DEL_SERVIDOR } = {}) {
  if (!servidor && ultimoIntento && (stt.servidor ?? 'whisper-server') && ahora() - ultimoIntento >= ESPERA_ENTRE_REINTENTOS) {
    ultimoIntento = ahora();
    await arrancar(stt, raiz).catch(() => false);
  }
  if (servidor) {
    try {
      return await transcribirConServidor(pcm16, esperaDelServidor);
    } catch {
      // Si el servidor se cayó o respondió mal, esta frase no se pierde: va
      // por el camino lento y las siguientes también.
      detenerServidor();
    }
  }
  return transcribirConCli(pcm16, stt, raiz);
}

async function comprobarModelo(stt, raiz) {
  const modelo = path.resolve(raiz, stt.modelo);
  try {
    await fs.access(modelo);
  } catch {
    throw new Error(`Falta el modelo de voz en ${modelo}. Ejecuta ${instalador()} para descargarlo.`);
  }
}

module.exports = { resolverBinario, transcribir, comprobarModelo, arrancarServidor, detenerServidor };
