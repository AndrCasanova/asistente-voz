// Cliente de la API local de Draw Things, que habla el mismo formato que
// Automatic1111 (/sdapi/v1/txt2img). Cualquier servidor compatible sirve.

const NEGATIVO = 'blurry, low quality, deformed, distorted, extra fingers, watermark, text, signature';
const ESPERA_PARA_SABER_SI_ESTA = 2000;

const FIRMAS = [
  { extension: 'png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { extension: 'jpg', bytes: [0xff, 0xd8, 0xff] },
];

function sinDibujante(servidor) {
  return Object.assign(
    new Error(`No encuentro Draw Things en ${servidor}. Ábrelo y activa su servidor HTTP en los ajustes.`),
    { code: 'SIN_DIBUJANTE' },
  );
}

// Responde rápido si el servidor no está, antes de hacer esperar al usuario.
async function dibujanteDisponible(imagen) {
  try {
    await fetch(imagen.servidor, { signal: AbortSignal.timeout(ESPERA_PARA_SABER_SI_ESTA) });
    return true;
  } catch {
    return false;
  }
}

// Devuelve { datos, extension }. La descripción debe venir en inglés: los
// modelos de Stable Diffusion entienden mucho mejor ese idioma.
async function generarImagen(descripcion, imagen, corte) {
  const limite = AbortSignal.timeout(imagen.segundosMaximos * 1000);
  let respuesta;
  try {
    respuesta = await fetch(`${imagen.servidor}/sdapi/v1/txt2img`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: descripcion,
        negative_prompt: NEGATIVO,
        steps: imagen.pasos,
        width: imagen.ancho,
        height: imagen.alto,
        cfg_scale: 7,
        seed: -1,
        batch_size: 1,
      }),
      signal: corte ? AbortSignal.any([corte, limite]) : limite,
    });
  } catch (error) {
    if (error.name === 'AbortError' || error.name === 'TimeoutError') throw error;
    throw sinDibujante(imagen.servidor);
  }
  if (!respuesta.ok) {
    const detalle = (await respuesta.text()).slice(0, 200);
    throw new Error(`Draw Things respondió ${respuesta.status}: ${detalle}`);
  }

  const { images } = await respuesta.json();
  const base64 = images?.[0]?.replace(/^data:image\/\w+;base64,/, '');
  if (!base64) throw new Error('Draw Things no devolvió ninguna imagen');
  const datos = Buffer.from(base64, 'base64');
  const firma = FIRMAS.find(({ bytes }) => bytes.every((byte, i) => datos[i] === byte));
  if (!firma) throw new Error('Draw Things devolvió algo que no es una imagen');
  return { datos, extension: firma.extension };
}

module.exports = { generarImagen, dibujanteDisponible };
