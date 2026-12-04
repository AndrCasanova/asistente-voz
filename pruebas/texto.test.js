const test = require('node:test');
const assert = require('node:assert/strict');
const {
  FIN_DE_STREAM,
  crearCortadorDeFrases,
  crearLectorDeEmocion,
  limpiarParaVoz,
  limpiarTranscripcion,
  quitarFraseDeActivacion,
  leerLineaSSE,
  envolverEnWav,
} = require('../src/main/texto');

test('el cortador entrega frases completas aunque lleguen partidas', () => {
  const cortador = crearCortadorDeFrases();
  const frases = [];
  for (const trozo of ['Hola, ¿cómo', ' estás hoy? Yo estoy', ' muy bien, gracias. Y a', 'hora qué']) {
    frases.push(...cortador.agregar(trozo));
  }
  assert.deepEqual(frases, ['Hola, ¿cómo estás hoy?', 'Yo estoy muy bien, gracias.']);
  assert.equal(cortador.vaciar(), 'Y ahora qué');
  assert.equal(cortador.vaciar(), '');
});

test('el cortador no separa fragmentos demasiado cortos', () => {
  const cortador = crearCortadorDeFrases();
  assert.deepEqual(cortador.agregar('Sí. Claro. Eso lo puedo hacer ahora mismo. '), [
    'Sí. Claro. Eso lo puedo hacer ahora mismo.',
  ]);
});

test('limpiarParaVoz quita markdown, emojis y guiones iniciales', () => {
  assert.equal(limpiarParaVoz('- **Listo**, abrí `Safari` 🚀'), 'Listo, abrí Safari');
  assert.equal(limpiarParaVoz('Mira [este enlace](https://ejemplo.co).'), 'Mira este enlace.');
  assert.equal(limpiarParaVoz('  \n '), '');
});

test('limpiarTranscripcion descarta ruido y alucinaciones de Whisper', () => {
  assert.equal(limpiarTranscripcion(' Abre el navegador.\n'), 'Abre el navegador.');
  assert.equal(limpiarTranscripcion('[BLANK_AUDIO]'), '');
  assert.equal(limpiarTranscripcion(' (música)\n ...'), '');
  assert.equal(limpiarTranscripcion('Subtítulos realizados por la comunidad de Amara.org'), '');
});

test('leerLineaSSE extrae el texto de cada evento', () => {
  const evento = { choices: [{ delta: { content: 'Hola' } }] };
  assert.equal(leerLineaSSE(`data: ${JSON.stringify(evento)}\r`), 'Hola');
  assert.equal(leerLineaSSE('data: {"choices":[{"delta":{"role":"assistant"}}]}'), null);
  assert.equal(leerLineaSSE(': keep-alive'), null);
  assert.equal(leerLineaSSE(''), null);
  assert.equal(leerLineaSSE('data: [DONE]'), FIN_DE_STREAM);
});

test('envolverEnWav escribe una cabecera PCM mono de 16 bits', () => {
  const wav = envolverEnWav(Buffer.alloc(3200));
  assert.equal(wav.length, 3244);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(40), 3200);
});

test('el lector de emoción separa la etiqueta aunque llegue partida', () => {
  const lector = crearLectorDeEmocion();
  assert.deepEqual(lector.agregar(' ['), { texto: '' });
  assert.deepEqual(lector.agregar('Aleg'), { texto: '' });
  assert.deepEqual(lector.agregar('re] ¡Hola'), { emocion: 'alegre', texto: ' ¡Hola' });
  assert.deepEqual(lector.agregar(', Andrés!'), { texto: ', Andrés!' });
  assert.equal(lector.vaciar(), '');
});

test('el lector de emoción no se traga respuestas sin etiqueta', () => {
  const sinEtiqueta = crearLectorDeEmocion();
  assert.deepEqual(sinEtiqueta.agregar('Hola'), { emocion: 'neutral', texto: 'Hola' });

  const desconocida = crearLectorDeEmocion();
  assert.deepEqual(desconocida.agregar('[pensativa] Mmm'), { emocion: 'neutral', texto: ' Mmm' });

  const sinCerrar = crearLectorDeEmocion();
  assert.deepEqual(sinCerrar.agregar('[ale'), { texto: '' });
  assert.equal(sinCerrar.vaciar(), '[ale');

  const corcheteLargo = crearLectorDeEmocion();
  const largo = '[esto no es una etiqueta de emoción';
  assert.deepEqual(corcheteLargo.agregar(largo), { emocion: 'neutral', texto: largo });
});

test('limpiarParaVoz quita etiquetas sueltas entre corchetes', () => {
  assert.equal(limpiarParaVoz('Claro que sí. [alegre] Vamos.'), 'Claro que sí. Vamos.');
});

test('quitarFraseDeActivacion acepta el nombre solo o con saludo', () => {
  const frases = ['nube'];
  assert.equal(quitarFraseDeActivacion('Nube', frases), '');
  assert.equal(quitarFraseDeActivacion('¡Hey, Nube!', frases), '');
  assert.equal(quitarFraseDeActivacion('Hola Nube.', frases), '');
  assert.equal(quitarFraseDeActivacion('Hey Nube, ¿qué hora es?', frases), '¿qué hora es?');
  assert.equal(quitarFraseDeActivacion('Nube abre Safari', frases), 'abre Safari');
  assert.equal(quitarFraseDeActivacion('Oye, abre Safari, Nube', frases), 'abre Safari,');
});

test('quitarFraseDeActivacion tolera cómo lo escribe Whisper', () => {
  const frases = ['nube'];
  assert.equal(quitarFraseDeActivacion('Hey, nuve, cuéntame un chiste.', frases), 'cuéntame un chiste.');
  assert.equal(quitarFraseDeActivacion('Hola, nubes. Sube el volumen', frases), 'Sube el volumen');
  assert.equal(quitarFraseDeActivacion('Hey Núbe', frases), '');
  assert.equal(quitarFraseDeActivacion('Hey, no ve, abre Notas', ['nube', 'no ve']), 'abre Notas');
});

test('quitarFraseDeActivacion ignora lo que no nombra al personaje', () => {
  const frases = ['nube'];
  assert.equal(quitarFraseDeActivacion('¿Qué hora es?', frases), null);
  assert.equal(quitarFraseDeActivacion('Sube el volumen', frases), null);
  assert.equal(quitarFraseDeActivacion('Ayer tuve que salir a las nueve', frases), null);
  assert.equal(quitarFraseDeActivacion('Oye, ¿me pasas la sal?', frases), null);
});

test('el lector de emoción entiende sinónimos comunes', () => {
  const casos = {
    emocionada: 'alegre', emocionado: 'alegre', divertida: 'alegre', divertido: 'alegre',
    preocupada: 'triste', preocupado: 'triste', apenada: 'triste', apenado: 'triste',
    curiosa: 'sorprendida', curioso: 'sorprendida', asombrada: 'sorprendida', asombrado: 'sorprendida',
    frustrada: 'enojada', frustrado: 'enojada',
  };
  for (const [etiqueta, emocion] of Object.entries(casos)) {
    const lector = crearLectorDeEmocion();
    assert.deepEqual(lector.agregar(`[${etiqueta}] Hola`), { emocion, texto: ' Hola' }, etiqueta);
  }
});
