import type * as THREE from 'three';
import { AABB } from '../core/math';
import type { Obra, P3 } from './Obra';
import * as P from './pecas';
import { TINTA } from './pecas';
import type { Sinais } from './sinais';

/** O que o campo de tiro (`modes/ShootingRange.ts`) conta pra quem veste o lugar. */
export interface PlantaDoCampo {
  /** Onde o atirador fica; as distancias pintadas contam dali. */
  linha: number;
  /** Frente da parede de padrao, a largura e a altura dela. */
  parede: { z: number; larg: number; alto: number };
  /** Trilho dos alvos que andam: meio, z e curso. */
  trilhos: readonly { x: number; z: number; curso: number }[];
}

export const PLANTA_DO_CAMPO: PlantaDoCampo = {
  linha: 16,
  parede: { z: -5.8, larg: 15, alto: 5.2 },
  trilhos: [{ x: -7.5, z: 6, curso: 7 }, { x: 7.5, z: -3, curso: 8 }],
};

/**
 * O campo de tiro por cima do patio vazio: parede de padrao em concreto, portico
 * com a placa, bancada, trilhos e as distancias pintadas no chao. Devolve o que
 * tem corpo.
 */
export function vestirCampo(o: Obra, s: Sinais, tinta: (cor: number, x: number, z: number, w: number, d: number, nome: string) => void, r: () => number): AABB[] {
  const corpos: AABB[] = [];
  const solido = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, casca: AABB['casca']): void => {
    corpos.push(new AABB(vetor(x0, y0, z0), vetor(x1, y1, z1), casca));
  };
  const { parede: w, linha, trilhos } = PLANTA_DO_CAMPO;
  const x0 = -w.larg / 2, x1 = w.larg / 2, zf = w.z, zt = w.z - 0.4;

  // Parede de padrao: caiada de fresco, porque buraco de bala tem que ler de longe.
  o.painel('concreto', 0xf3eee2, [x0, 0, zf], [1, 0, 0], [0, 1, 0], w.larg, w.alto, 0.9);
  o.caixa('concreto', 0xb9b3a6, x0, 0, zt, x1, w.alto, zf, 'sb');
  for (const x of [x0, x1]) o.caixa('aco', TINTA.amarelo, x - 0.13, 0, zt - 0.08, x + 0.13, w.alto + 0.12, zf + 0.06, 'b');
  o.caixa('aco', TINTA.amarelo, x0 + 0.13, w.alto - 0.1, zt - 0.08, x1 - 0.13, w.alto + 0.12, zf + 0.06, 'lo');
  for (let k = 0; k < 4; k++) {
    const x = x0 + 1.6 + k * ((w.larg - 3.2) / 3);
    o.viga('aco', TINTA.acoEscuro, [x, w.alto * 0.8, zt], [x, 0, zt - 2.1], 0.16, 0.16);
    o.caixa('concreto', 0xb9b3a6, x - 0.35, 0, zt - 2.5, x + 0.35, 0.3, zt - 1.8, 'b');
  }
  o.sinal(0xb5342a, [-1.3, 0.3, zf], [1, 0, 0], [0, 1, 0], 2.6, 2.6, s.de('alvo'), 0.9);
  for (let k = 0; k < 3; k++) {
    o.sinal(TINTA.amarelo, [x0 + 0.13 + k * 4.91, 0, zf], [1, 0, 0], [0, 1, 0], 4.91, 0.24, s.de('zebra'), 1.6);
  }

  // Portico da linha de tiro, com a placa pendurada.
  const zp = linha - 3.6, xp = 7.2;
  for (const x of [-xp, xp]) {
    P.trelica(o, [x, 0, zp], [x, 4.1, zp], 0.36, TINTA.acoEscuro, 0.5);
    o.caixa('concreto', 0xcfc8ba, x - 0.42, 0, zp - 0.42, x + 0.42, 0.34, zp + 0.42, 'b');
    solido(x - 0.42, 0, zp - 0.42, x + 0.42, 4.1, zp + 0.42, 'metal');
  }
  P.trelica(o, [-xp - 0.6, 4.1, zp], [xp + 0.6, 4.1, zp], 0.42, TINTA.acoEscuro, 0.6);
  o.caixa('aco', 0x24485c, -2.9, 3.0, zp + 0.24, 2.9, 3.82, zp + 0.3);
  o.sinal(0xf1ecdf, [-2.7, 3.1, zp + 0.3], [1, 0, 0], [0, 1, 0], 5.4, 0.62, s.de('campo'));

  // Bancada aberta no meio: da' pra andar ate' o alvo.
  const zb = linha - 2.4;
  for (const [a, b] of [[-6.4, -1.3], [1.3, 6.4]] as const) {
    o.caixa('madeira', TINTA.madeira, a, 0.94, zb - 0.36, b, 1.0, zb + 0.36);
    o.caixa('madeira', 0xd9c7ae, a + 0.06, 0.2, zb + 0.2, b - 0.06, 0.94, zb + 0.24, 'c');
    for (const x of [a + 0.05, (a + b) / 2, b - 0.05]) for (const z of [zb - 0.3, zb + 0.26]) o.caixa('madeira', 0xc9b497, x - 0.05, 0, z - 0.05, x + 0.05, 0.94, z + 0.05, 'cb');
    solido(a, 0, zb - 0.36, b, 1.0, zb + 0.36, 'madeira');
  }
  // Caixas de municao e a lata de cartucho vazio, em cima e embaixo dela.
  o.miudo = true;
  for (const [x, cor, h] of [[-4.9, 0x55613c, 0.2], [-4.45, 0x55613c, 0.2], [-2.1, 0x7b2f24, 0.13], [3.1, 0x55613c, 0.2], [5.3, 0x7b2f24, 0.13], [5.62, 0x7b2f24, 0.13]] as const) {
    const g = (r() - 0.5) * 0.12;
    o.caixa('aco', cor, x - 0.17, 1.0, zb - 0.1 + g, x + 0.17, 1.0 + h, zb + 0.08 + g, 'b');
    o.caixa('aco', 0x22262a, x - 0.05, 1.0 + h, zb - 0.03 + g, x + 0.05, 1.0 + h + 0.02, zb + 0.01 + g, 'b');
  }
  o.miudo = false;
  P.tambor(o, 6.9, 0, zb + 0.5, 0x3c6f8a);
  P.tambor(o, -6.95, 0, zb + 0.45, 0xb0472e);
  for (const [x, z] of [[6.9, zb + 0.5], [-6.95, zb + 0.45]] as const) solido(x - 0.29, 0, z - 0.29, x + 0.29, 0.88, z + 0.29, 'metal');

  // Trilho dos alvos que andam: duas cantoneiras, dormente curto e o batente.
  for (const t of trilhos) {
    const a = t.x - t.curso / 2 - 0.6, b = t.x + t.curso / 2 + 0.6;
    for (const d of [-0.16, 0.16]) o.caixa('aco', 0x7c7f82, a, 0.04, t.z + d - 0.03, b, 0.1, t.z + d + 0.03, 'b');
    o.miudo = true;
    for (let x = a + 0.1; x < b; x += 0.62) o.caixa('madeira', 0xb9a387, x, 0, t.z - 0.3, x + 0.16, 0.045, t.z + 0.3, 'b');
    o.miudo = false;
    for (const x of [a, b]) o.caixa('aco', TINTA.zarcao, x - 0.06, 0, t.z - 0.24, x + 0.06, 0.34, t.z + 0.24, 'b');
  }

  // Muretas dos lados, de frente uma pra outra: fecham o olhar no corredor.
  for (const l of [-1, 1]) for (let k = 0; k < 4; k++) {
    const x = l * 14.4, a = -5 + k * 4.6;
    mureta(o, x, a, a + 3.8);
    solido(x - 0.3, 0, a, x + 0.3, 0.85, a + 3.8, 'concreto');
    if (k % 2) for (const dz of [0.5, 1.3, 2.1]) P.pneu(o, [x, 0.98, a + dz], 0.36, 0);
  }

  // Distancias no chao, contadas do atirador.
  for (const [d, nome] of [[10, 'dez'], [20, 'vinte']] as const) {
    tinta(0xefe8d8, 0, linha - d, 13.2, 0.14, 'chapado');
    for (const l of [-1, 1]) tinta(0xefe8d8, l * 5.6, linha - d - 0.75, 1.9, 0.95, nome);
  }
  for (let k = 0; k < 3; k++) tinta(TINTA.amarelo, -4.6 + k * 4.6, linha - 1.15, 4.6, 0.3, 'zebra');
  return corpos;
}

/** Mureta de concreto de perfil inclinado, daquelas de estrada. */
function mureta(o: Obra, x: number, z0: number, z1: number): void {
  const perfil: [number, number][] = [[0.3, 0], [0.3, 0.1], [0.14, 0.34], [0.1, 0.85]];
  for (const l of [-1, 1]) {
    for (let i = 0; i < perfil.length - 1; i++) {
      const [a, ya] = perfil[i]!, [b, yb] = perfil[i + 1]!;
      const alt = Math.hypot(b - a, yb - ya), v: P3 = [(l * (b - a)) / alt, (yb - ya) / alt, 0];
      o.painel('concreto', 0xe2dccf, [x + l * a, ya, l > 0 ? z1 : z0], [0, 0, -l], v, z1 - z0, alt);
    }
  }
  o.painel('concreto', 0xe2dccf, [x - 0.1, 0.85, z1], [1, 0, 0], [0, 0, -1], 0.2, z1 - z0);
  for (const z of [z0, z1]) {
    // As duas pontas, em tres fatias.
    const f = z === z1 ? 1 : -1;
    for (let i = 0; i < perfil.length - 1; i++) {
      const larg = (perfil[i]![0] + perfil[i + 1]![0]) / 2, ya = perfil[i]![1], yb = perfil[i + 1]![1];
      o.painel('concreto', 0xe2dccf, [x - f * larg, ya, z], [f, 0, 0], [0, 1, 0], larg * 2, yb - ya);
    }
  }
}

const vetor = (x: number, y: number, z: number): THREE.Vector3 => new AABB().min.set(x, y, z);
