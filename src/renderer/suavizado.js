// Suavizado que no depende de los cuadros por segundo: el avance sale del
// tiempo que pasó (dt, en segundos) y no de cuántas veces se dibuje. tau es el
// tiempo que tarda en cubrir el 63 % del camino.
export function acercar(actual, objetivo, dt, tau) {
  return actual + (objetivo - actual) * (1 - Math.exp(-dt / tau));
}

// Sube de 0 a 1 arrancando fuerte y frenando despacio.
export function salidaCubica(x) {
  return 1 - (1 - x) ** 3;
}

// Sube de 0 a 1 arrancando y frenando despacio. Recorta x a [0, 1].
export function pasoSuave(x) {
  const u = Math.min(1, Math.max(0, x));
  return u * u * (3 - 2 * u);
}

// Sube de 0 a 1 pasándose un poco y oscilando hasta asentarse.
export function elastica(u) {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  return 2 ** (-10 * u) * Math.sin(((10 * u - 0.75) * 2 * Math.PI) / 3) + 1;
}

// Impulso que arranca en 0, rebota y se apaga: vale 0 fuera de [0, 1].
export function rebote(u) {
  if (u <= 0 || u >= 1) return 0;
  return Math.sin(u * Math.PI * 3) * Math.exp(-4 * u);
}
