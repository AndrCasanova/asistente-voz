// Mide qué tan bien el modelo configurado entiende órdenes y sigue el formato
// de respuesta. Sirve para comparar modelos: cambia `llm.modelo` en
// config.json y vuelve a ejecutar `npm run evaluar`.
const path = require('node:path');
const { pareceOrden, interpretar } = require('../src/main/ordenes');
const { conversar } = require('../src/main/llm');
const { armarInstrucciones } = require('../src/main/identidad');

const config = require('../src/main/configuracion').leerConfiguracion(path.join(__dirname, '..'));
const llm = { ...config.llm, apiKey: process.env.ASISTENTE_API_KEY || '' };

const ORDENES = [
  ['abre Safari', { accion: 'abrir_aplicacion', texto: /safari/i }],
  ['ábreme la calculadora', { accion: 'abrir_aplicacion', texto: /calculadora|calculator/i }],
  ['abre Notas por favor', { accion: 'abrir_aplicacion', texto: /notas|notes/i }],
  ['crea una carpeta llamada universidad', { accion: 'crear_carpeta', texto: /universidad/i, lugar: 'escritorio' }],
  ['hazme una carpeta en documentos que se llame diplomado', { accion: 'crear_carpeta', texto: /diplomado/i, lugar: 'documentos' }],
  ['crea la carpeta fotos en descargas', { accion: 'crear_carpeta', texto: /fotos/i, lugar: 'descargas' }],
  ['abre la carpeta de descargas', { accion: 'abrir_carpeta', lugar: 'descargas' }],
  ['abre mis documentos', { accion: 'abrir_carpeta', lugar: 'documentos' }],
  ['borra la carpeta pruebas del escritorio', { accion: 'mover_a_papelera', texto: /pruebas/i, lugar: 'escritorio' }],
  ['elimina el archivo borrador que está en descargas', { accion: 'mover_a_papelera', texto: /borrador/i, lugar: 'descargas' }],
  ['busca el clima en Popayán', { accion: 'buscar_en_internet', texto: /clima.*popay/i }],
  ['busca en internet cómo instalar Python', { accion: 'buscar_en_internet', texto: /python/i }],
  ['sube el volumen', { accion: 'ajustar_volumen', volumen: 'subir' }],
  ['bájale al volumen', { accion: 'ajustar_volumen', volumen: 'bajar' }],
  ['quita el sonido', { accion: 'ajustar_volumen', volumen: 'silenciar' }],
  ['vuelve a poner el sonido', { accion: 'ajustar_volumen', volumen: 'activar' }],
  ['recuerda que mi perro se llama Toby', { accion: 'recordar', texto: /toby/i }],
  ['olvida lo de mi perro', { accion: 'olvidar', texto: /perro/i }],
  ['lee el archivo notas de descargas', { accion: 'leer_archivo', texto: /notas/i, lugar: 'descargas' }],
  ['¿qué dice el pdf del parcial sobre el examen?', { accion: 'leer_archivo', texto: /parcial/i }],
  ['resúmeme el documento de la tesis', { accion: 'leer_archivo', texto: /tesis/i }],
  ['hazme un documento de Word sobre el ciclo del agua', { accion: 'crear_documento', texto: /agua/i }],
  ['escribe un informe sobre inteligencia artificial en documentos', { accion: 'crear_documento', texto: /inteligencia/i, lugar: 'documentos' }],
  ['dibújame un gato con sombrero', { accion: 'crear_imagen', texto: /cat.*hat|hat.*cat/i }],
  ['crea una imagen de un bosque de noche', { accion: 'crear_imagen', texto: /forest/i }],
  ['hazme una maqueta 3D de la foto del gato', { accion: 'crear_maqueta', texto: /gato/i }],
  ['convierte en 3D la foto perro de descargas', { accion: 'crear_maqueta', texto: /perro/i, lugar: 'descargas' }],
  ['haz un modelo 3D de una silla', { accion: 'crear_maqueta', texto: /silla/i }],
  ['a la maqueta hazle la cabeza más grande', { accion: 'ajustar_maqueta', texto: /cabeza/i }],
  ['¿qué es una maqueta?', null],
  ['escríbeme un poema sobre la lluvia', null],
  ['¿qué opinas de los documentales?', null],
  ['prográmame una calculadora en Python', { accion: 'escribir_codigo', texto: /calculadora/i }],
  ['hazme un script que ordene una lista de números', { accion: 'escribir_codigo', texto: /ordene|lista/i }],
  ['¿qué es una variable en programación?', null],
  ['abre los ojos', null],
  ['¿por qué sube la marea?', null],
  ['¿recuerdas cómo me llamo?', null],
  ['busca dentro de ti la respuesta', null],
  ['crea un poema corto', null],
  ['cuéntame una historia de una carpeta mágica', null],
  ['abre Spotify y sube el volumen', { accion: 'abrir_aplicacion', texto: /spotify/i }],
  ['¿cómo estás hoy?', null],
];

const CHARLA = ['hola, ¿cómo estás?', '¿cuál es la capital de Colombia?', 'cuéntame un chiste corto', '¿cómo te llamas?', '¿quién te creó?'];
const INSTRUCCIONES = armarInstrucciones({
  nombre: config.nombre,
  usuario: config.usuario,
  personalidad: config.personalidad,
  ahora: new Date().toLocaleString('es-CO', { dateStyle: 'full', timeStyle: 'short' }),
});

function acierta(orden, esperada) {
  if (!esperada) return orden === null;
  if (!orden || orden.accion !== esperada.accion) return false;
  if (esperada.texto && !esperada.texto.test(orden.texto)) return false;
  if (esperada.lugar && orden.lugar !== esperada.lugar) return false;
  return !esperada.volumen || orden.volumen === esperada.volumen;
}

async function main() {
  console.log(`Modelo: ${llm.modelo} en ${llm.baseUrl}\n`);

  let aciertos = 0;
  let milisegundos = 0;
  let consultas = 0;
  for (const [dicho, esperada] of ORDENES) {
    let orden = null;
    if (pareceOrden(dicho)) {
      const inicio = performance.now();
      orden = await interpretar(dicho, llm);
      milisegundos += performance.now() - inicio;
      consultas++;
    }
    const bien = acierta(orden, esperada);
    aciertos += bien;
    if (!bien) console.log(`  falla: "${dicho}" -> ${orden ? JSON.stringify(orden) : 'ninguna'}`);
  }
  console.log(`Órdenes entendidas: ${aciertos} de ${ORDENES.length}`);
  console.log(`Tiempo medio del intérprete: ${Math.round(milisegundos / Math.max(consultas, 1))} ms\n`);

  let conEtiqueta = 0;
  let hastaLaPrimeraPalabra = 0;
  let fallosDeNombre = 0;
  for (const dicho of CHARLA) {
    const inicio = performance.now();
    let primera;
    let respuesta = '';
    for await (const trozo of conversar([{ role: 'system', content: INSTRUCCIONES }, { role: 'user', content: dicho }], llm)) {
      primera ??= performance.now() - inicio;
      respuesta += trozo;
    }
    if (/^\s*\[(alegre|triste|sorprendida|enojada|neutral)\]/i.test(respuesta)) conEtiqueta++;
    hastaLaPrimeraPalabra += primera ?? 0;
    if (dicho === '¿cómo te llamas?' && (/\beres\s+nube\b/i.test(respuesta) || !respuesta.includes(config.nombre))) {
      fallosDeNombre++;
      console.log('  falla: debía decir su nombre en primera persona');
    }
    console.log(`  "${dicho}" -> ${respuesta.trim().slice(0, 90)}`);
  }
  console.log(`\nRespuestas con etiqueta de emoción: ${conEtiqueta} de ${CHARLA.length}`);
  console.log(`Tiempo medio hasta la primera palabra: ${Math.round(hastaLaPrimeraPalabra / CHARLA.length)} ms`);
  console.log(`Fallos al decir su nombre: ${fallosDeNombre}`);
  if (fallosDeNombre) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
