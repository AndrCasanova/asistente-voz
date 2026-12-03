const test = require('node:test');
const assert = require('node:assert/strict');
const { leerRespuesta, extensionPara, nombreDesdePedido } = require('../src/main/codigo');

test('saca el código y el nombre propuesto por el modelo', () => {
  const respuesta = 'Archivo: calculadora.py\n\n```python\nprint(2 + 2)\n```\nEspero que te sirva.';
  assert.deepEqual(leerRespuesta(respuesta, 'una calculadora'), { codigo: 'print(2 + 2)\n', nombre: 'calculadora.py' });
});

test('la extensión sale de una lista cerrada, no de lo que escriba el modelo', () => {
  assert.equal(leerRespuesta('Archivo: x.command\n```bash\nls\n```', 'x').nombre, 'x.sh');
  assert.equal(leerRespuesta('Archivo: abrir.app\n```applescript\nbeep\n```', 'x').nombre, 'abrir.txt');
  assert.equal(leerRespuesta('Archivo: pagina.html\n```\n<p>hola</p>\n```', 'x').nombre, 'pagina.html');
  assert.equal(leerRespuesta('Archivo: virus.exe\n```\nnada\n```', 'x').nombre, 'virus.txt');
  for (const peligroso of ['command', 'applescript', 'bat', 'exe', 'app', 'terminal', 'workflow']) {
    assert.equal(extensionPara(peligroso), 'txt', peligroso);
  }
  assert.equal(extensionPara('C++'), 'cpp');
  assert.equal(extensionPara('JavaScript'), 'js');
});

test('el nombre nunca trae rutas ni caracteres raros', () => {
  assert.equal(leerRespuesta('Archivo: ../../.ssh/autorizado.py\n```python\nx=1\n```', 'x').nombre, 'ssh_autorizado.py');
  assert.equal(leerRespuesta('Archivo: .oculto.py\n```python\nx=1\n```', 'x').nombre, 'oculto.py');
  assert.equal(leerRespuesta('```python\nx=1\n```', 'una calculadora de propinas en Python').nombre, 'calculadora_propinas.py');
  assert.equal(nombreDesdePedido('¿?'), 'programa');
});

test('sin bloque de código no hay archivo', () => {
  assert.equal(leerRespuesta('No sé hacer eso.', 'x'), null);
  assert.equal(leerRespuesta('```python\n   \n```', 'x'), null);
});
