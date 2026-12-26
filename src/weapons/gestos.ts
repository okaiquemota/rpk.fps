import * as THREE from 'three';
import type { Quadro } from './empunhaduras';

/** Leitura das sequencias de `empunhaduras.ts`: quadros-chave viram pose no tempo. */

const macio = (k: number): number => k * k * (3 - 2 * k);

function ritmo(q: Quadro, k: number): number {
  switch (q[7]) {
    case 'cai': return k * k;
    case 'freia': return 1 - (1 - k) * (1 - k);
    case 'reto': return 1;
    default: return macio(k);
  }
}

/** Pose no tempo `t`: seis numeros (x, y, z e os tres giros) em `fora`. */
export function lerTrilha(quadros: readonly Quadro[], t: number, fora: Float32Array): Float32Array {
  let i = 0;
  while (i < quadros.length && quadros[i]![0] <= t) i++;
  const a = quadros[Math.max(0, i - 1)]!, b = quadros[Math.min(i, quadros.length - 1)]!;
  const k = b[0] > a[0] ? ritmo(b, THREE.MathUtils.clamp((t - a[0]) / (b[0] - a[0]), 0, 1)) : 0;
  for (let e = 0; e < 6; e++) {
    const de = a[e + 1] as number;
    fora[e] = de + ((b[e + 1] as number) - de) * k;
  }
  return fora;
}

export interface Trecho { de: string; para: string; k: number }

/** Entre que postos a mao esta' no tempo `t`, e quanto ja' andou. */
export function lerPostos(trilha: readonly (readonly [number, string])[], t: number, fora: Trecho): Trecho {
  let i = 0;
  while (i < trilha.length && trilha[i]![0] <= t) i++;
  const a = trilha[Math.max(0, i - 1)]!, b = trilha[Math.min(i, trilha.length - 1)]!;
  fora.de = a[1];
  fora.para = b[1];
  fora.k = b[0] > a[0] && a[1] !== b[1] ? macio(THREE.MathUtils.clamp((t - a[0]) / (b[0] - a[0]), 0, 1)) : 0;
  return fora;
}
