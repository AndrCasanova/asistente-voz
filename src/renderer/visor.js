import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const lienzo = document.getElementById('lienzo');
const campos = {
  nombre: document.getElementById('nombre'),
  observado: document.getElementById('observado'),
  inferido: document.getElementById('inferido'),
  ruta: document.getElementById('ruta'),
  aviso: document.getElementById('aviso'),
};

const CAMPO_DE_VISION = 40;
// Dirección desde la que se mira al abrir, y cuánto margen se deja alrededor.
const DIRECCION_INICIAL = new THREE.Vector3(0.8, 0.5, 1).normalize();
const MARGEN = 1.5;

const dibujante = new THREE.WebGLRenderer({ canvas: lienzo, antialias: true });
dibujante.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const escena = new THREE.Scene();
escena.background = new THREE.Color(0x14181f);
escena.add(new THREE.HemisphereLight(0xffffff, 0x303844, 1.4));
const sol = new THREE.DirectionalLight(0xffffff, 2.2);
sol.position.set(2, 4, 3);
escena.add(sol);

const camara = new THREE.PerspectiveCamera(CAMPO_DE_VISION, 1, 0.01, 100);
const controles = new OrbitControls(camara, lienzo);
controles.enableDamping = true;
controles.autoRotate = true;
controles.autoRotateSpeed = 1.2;

// Solo se dibuja cuando algo cambia: mientras gira sola, se amortigua un
// movimiento o se mueve la maqueta. Quieta, la GPU descansa.
const MILISEGUNDOS_DE_GIRO = 12_000;
let cuadroPendiente = 0;
let giroHasta = 0;

function dibujar() {
  cuadroPendiente = 0;
  if (controles.autoRotate && performance.now() > giroHasta) controles.autoRotate = false;
  const amortiguando = controles.update();
  dibujante.render(escena, camara);
  if (controles.autoRotate || amortiguando) agendar();
}

function agendar() {
  if (!cuadroPendiente) cuadroPendiente = requestAnimationFrame(dibujar);
}

function girarSolo() {
  controles.autoRotate = true;
  giroHasta = performance.now() + MILISEGUNDOS_DE_GIRO;
  agendar();
}

function dejarDeGirar() {
  controles.autoRotate = false;
}

// Al agarrar la maqueta deja de girar sola: seguiría peleando con la mano.
controles.addEventListener('start', dejarDeGirar);
controles.addEventListener('change', agendar);
document.addEventListener('visibilitychange', () => { if (document.hidden) dejarDeGirar(); });
window.addEventListener('blur', dejarDeGirar);

function ajustarTamano() {
  const { clientWidth: ancho, clientHeight: alto } = lienzo;
  if (!ancho || !alto) return;
  dibujante.setSize(ancho, alto, false);
  camara.aspect = ancho / alto;
  camara.updateProjectionMatrix();
  agendar();
}
new ResizeObserver(ajustarTamano).observe(lienzo);

let maqueta = null;

function soltarMaqueta() {
  if (!maqueta) return;
  escena.remove(maqueta);
  maqueta.traverse((parte) => {
    parte.geometry?.dispose();
    for (const material of [parte.material].flat()) {
      if (!material) continue;
      for (const valor of Object.values(material)) if (valor?.isTexture) valor.dispose();
      material.dispose();
    }
  });
  maqueta = null;
}

// Aleja la cámara lo justo para que la caja de la maqueta quepa entera.
function encuadrar(objeto) {
  const caja = new THREE.Box3().setFromObject(objeto);
  const centro = caja.getCenter(new THREE.Vector3());
  const lado = Math.max(...caja.getSize(new THREE.Vector3()).toArray(), 0.01);
  const distancia = (lado * MARGEN) / (2 * Math.tan(THREE.MathUtils.degToRad(CAMPO_DE_VISION / 2)));
  camara.position.copy(centro).addScaledVector(DIRECCION_INICIAL, distancia);
  camara.near = lado / 100;
  camara.far = lado * 100;
  camara.updateProjectionMatrix();
  controles.target.copy(centro);
  controles.update();
  girarSolo();
}

function aBuffer(glb) {
  if (glb instanceof ArrayBuffer) return glb;
  if (ArrayBuffer.isView(glb)) return glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength);
  return null;
}

window.visor.alRecibir((datos) => {
  campos.nombre.textContent = String(datos.nombre ?? 'Maqueta 3D');
  campos.observado.textContent = String(datos.observado ?? '—');
  campos.inferido.textContent = String(datos.inferido ?? '—');
  campos.ruta.textContent = datos.ruta ? `Guardada en ${datos.ruta}` : '';
  campos.aviso.textContent = '';
  const bytes = aBuffer(datos.glb);
  if (!bytes) {
    campos.aviso.textContent = 'No llegó la maqueta.';
    return;
  }
  new GLTFLoader().parse(
    bytes,
    '',
    (gltf) => {
      soltarMaqueta();
      maqueta = gltf.scene;
      escena.add(maqueta);
      encuadrar(maqueta);
    },
    (error) => { campos.aviso.textContent = `No pude abrir la maqueta: ${error.message ?? error}`; },
  );
});
