// Mide una maqueta 3D en este Mac, como el panel 04 del laboratorio.
//
//   npm run medir-maqueta -- foto.jpg              ajustes actuales de Nube
//   npm run medir-maqueta -- foto.jpg --comparar   también como el laboratorio
//
// Con --comparar hace dos maquetas seguidas (unos 10 minutos): la primera con la
// foto entera, 8192 tokens de contexto y JSON con espacios; la segunda con los
// ajustes de Nube. Antes de cada una saca de la memoria todos los modelos de
// Ollama. Cierra Nube mientras mide: comparte la misma memoria.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const { pedirMaqueta, liberarOtrosModelos } = require('../src/main/llm');
const { generarMaqueta, fotoValida, medidasReducidas, tokensDeImagen, contextoNecesario } = require('../src/main/maqueta');

const ejecutar = promisify(execFile);
const SIPS = '/usr/bin/sips';

function leerConfig() {
  const config = require('../src/main/configuracion').leerConfiguracion(path.join(__dirname, '..'));
  config.maqueta = { modelo: 'qwen3-vl:4b-instruct', tokens: 3000, ladoMaximo: 768, ...config.maqueta };
  return config;
}

async function medidas(ruta) {
  const { stdout } = await ejecutar(SIPS, ['-g', 'pixelWidth', '-g', 'pixelHeight', ruta]);
  const ancho = Number(stdout.match(/pixelWidth: (\d+)/)?.[1]);
  const alto = Number(stdout.match(/pixelHeight: (\d+)/)?.[1]);
  if (!ancho || !alto) throw new Error(`sips no pudo leer las medidas de ${ruta}`);
  return { ancho, alto };
}

// Reduce con sips (viene con macOS) a una copia temporal; el original no se toca.
async function prepararFoto(ruta, lado) {
  const original = await medidas(ruta);
  const { ancho, alto } = lado ? medidasReducidas(original.ancho, original.alto, lado) : original;
  let datos = fs.readFileSync(ruta);
  if (ancho !== original.ancho) {
    const copia = path.join(os.tmpdir(), `medir-maqueta-${process.pid}${path.extname(ruta)}`);
    await ejecutar(SIPS, ['-Z', String(lado), ruta, '--out', copia]);
    datos = fs.readFileSync(copia);
    fs.rmSync(copia, { force: true });
  }
  return { base64: datos.toString('base64'), tokens: tokensDeImagen(ancho, alto), ancho, alto };
}

async function medir(nombre, ruta, config, { lado, contextoFijo, compacto }) {
  const foto = await prepararFoto(ruta, lado);
  await liberarOtrosModelos(config.llm, '').catch(() => {});
  const rendimientos = [];
  const inicio = Date.now();
  let resultado;
  try {
    resultado = await generarMaqueta({
      foto: foto.base64,
      compacto,
      reintentar: config.maqueta.reintentar !== false,
      pedir: (mensajes, intento) =>
        pedirMaqueta(mensajes, config, intento, undefined, (tokens) => process.stdout.write(`\r  ${nombre}: ${tokens} tokens…   `), {
          contexto: contextoFijo ?? contextoNecesario(mensajes, foto.tokens, config.maqueta.tokens),
          alTerminar: (r) => rendimientos.push(r),
        }),
    });
  } catch (error) {
    resultado = { error: error.message, intentos: error.intentos ?? [] };
  }
  process.stdout.write('\n');
  const ultimo = rendimientos.at(-1) ?? {};
  return {
    nombre,
    foto: `${foto.ancho}×${foto.alto}`,
    contexto: ultimo.contexto,
    cargaS: ultimo.cargaS,
    tokensEntrada: ultimo.tokensEntrada,
    lecturaTps: ultimo.lecturaTps,
    tokensSalida: ultimo.tokensSalida,
    escrituraTps: ultimo.escrituraTps,
    gpu: ultimo.gpu,
    intentos: rendimientos.length,
    totalS: (Date.now() - inicio) / 1000,
    resultado: resultado.error ? `falló: ${resultado.error}` : `válida, ${resultado.maqueta.parts.length} piezas`,
  };
}

function imprimir(filas) {
  const uno = (valor) => (valor == null ? '?' : Number(valor).toFixed(1));
  const columnas = [
    ['Foto', (f) => f.foto],
    ['Contexto', (f) => f.contexto],
    ['Carga s', (f) => uno(f.cargaS)],
    ['Entrada', (f) => f.tokensEntrada],
    ['Lectura tok/s', (f) => uno(f.lecturaTps)],
    ['Salida', (f) => f.tokensSalida],
    ['Escritura tok/s', (f) => uno(f.escrituraTps)],
    ['GPU %', (f) => (f.gpu == null ? '?' : Math.round(f.gpu * 100))],
    ['Intentos', (f) => f.intentos],
    ['Total s', (f) => uno(f.totalS)],
    ['Resultado', (f) => f.resultado],
  ];
  for (const fila of filas) {
    console.log(`\n${fila.nombre}`);
    for (const [titulo, valor] of columnas) console.log(`  ${titulo.padEnd(16)} ${valor(fila)}`);
  }
}

async function principal() {
  const ruta = process.argv[2];
  if (!ruta || !fs.existsSync(ruta)) {
    console.error('Uso: npm run medir-maqueta -- foto.jpg [--comparar]');
    process.exit(1);
  }
  if (!fotoValida(fs.readFileSync(ruta))) {
    console.error('La foto tiene que ser PNG o JPG de hasta 8 MB.');
    process.exit(1);
  }
  const config = leerConfig();
  console.log(`Modelo: ${config.maqueta.modelo}. Cierra Nube mientras mide.`);
  const filas = [];
  if (process.argv.includes('--comparar')) {
    filas.push(await medir('Como el laboratorio', ruta, config, { lado: null, contextoFijo: 8192, compacto: false }));
  }
  filas.push(await medir('Ajustes de Nube', ruta, config, { lado: config.maqueta.ladoMaximo, compacto: true }));
  imprimir(filas);
}

principal().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
