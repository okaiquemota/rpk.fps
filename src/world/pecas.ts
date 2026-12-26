import * as THREE from 'three';
import type { Fachada, Obra, P3 } from './Obra';
import { tom } from './Obra';
import type { Lampada } from './luz';
import type { Sinais } from './sinais';

/**
 * As pecas soltas do cenario: conteiner, engradado, porta, janela, cano, poste.
 *
 * Nenhuma sabe em que mapa esta'. As que tem colisao (conteiner, engradado, pilha
 * de chapa) enchem a caixa que recebem ate' a borda, e nada passa dela: quem se
 * protege atras ve' o mesmo limite que a bala.
 */

/** Pro aco claro e pro concreto, que se repetem em quase toda peca. */
export const TINTA = {
  concreto: 0xffffff, aco: 0x8b9196, acoEscuro: 0x3b4046, amarelo: 0xe3a512, zarcao: 0xb4532e, preto: 0x17191b,
  branco: 0xe9e4d6, latao: 0xb08b3e, madeira: 0xffffff,
} as const;

const giz = (r: () => number, de: readonly number[]): number => de[Math.floor(r() * de.length)]!;

/** Conteiner: quadro de aco, chapa recuada e porta de barras numa ponta. */
export function conteiner(o: Obra, s: Sinais, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cor: number, r: () => number): void {
  const p = 0.12, quadro = tom(cor, 0.72), porX = x1 - x0 > z1 - z0;
  o.caixa('chapa', cor, x0 + 0.05, y0 + 0.08, z0 + 0.05, x1 - 0.05, y1 - 0.05, z1 - 0.05, 'b');
  for (const x of [x0, x1 - p]) for (const z of [z0, z1 - p]) o.caixa('aco', quadro, x, y0, z, x + p, y1, z + p, 'b');
  for (const y of [y0, y1 - 0.13]) {
    for (const z of [z0, z1 - p]) o.caixa('aco', quadro, x0 + p, y, z, x1 - p, y + 0.13, z + p, 'lo');
    for (const x of [x0, x1 - p]) o.caixa('aco', quadro, x, y, z0 + p, x + p, y + 0.13, z1 - p, 'sn');
  }
  const antes = o.miudo;
  o.miudo = true;
  // Porta: duas folhas lisas, quatro barras de trava e as macanetas.
  const lado = r() < 0.5 ? 0 : 1;
  const w = (porX ? z1 - z0 : x1 - x0) - p * 2, h = y1 - y0 - 0.26;
  const em = (a: number, d: number): [number, number] => (porX
    ? [lado ? x1 - 0.045 + d : x0 + 0.045 - d, z0 + p + a]
    : [x0 + p + a, lado ? z1 - 0.045 + d : z0 + 0.045 - d]);
  const placaDe = (m: 'aco' | 'chapa', c: number, a0: number, a1: number, b0: number, b1: number, d0: number, d1: number): void => {
    const [ax, az] = em(a0, d0), [bx, bz] = em(a1, d1);
    o.caixa(m, c, Math.min(ax, bx), y0 + 0.13 + b0, Math.min(az, bz), Math.max(ax, bx), y0 + 0.13 + b1, Math.max(az, bz));
  };
  for (const f of [0, 1]) {
    const a0 = f * (w / 2) + 0.01, a1 = (f + 1) * (w / 2) - 0.01;
    placaDe('aco', cor, a0, a1, 0.01, h - 0.01, -0.02, 0.022);
    for (const k of [0.24, 0.72]) {
      const a = a0 + (a1 - a0) * k;
      placaDe('aco', TINTA.aco, a - 0.017, a + 0.017, 0.02, h - 0.02, 0.022, 0.05);
      placaDe('aco', TINTA.acoEscuro, a - 0.05, a + 0.05, 0.05, 0.13, 0.022, 0.056);
      placaDe('aco', TINTA.acoEscuro, a - 0.05, a + 0.05, h - 0.14, h - 0.06, 0.022, 0.056);
      placaDe('aco', TINTA.aco, a - 0.02, a + 0.2, h * 0.36, h * 0.36 + 0.035, 0.045, 0.062);
    }
  }
  // Marca pintada nos lados compridos.
  const marca = giz(r, [0, 1, 2]), nome = ['mangue', 'sulmar', 'ilha'][marca]!;
  const l = (porX ? x1 - x0 : z1 - z0), lm = Math.min(l * 0.62, 3), hm = lm * 0.25;
  const y = y1 - 0.55 - hm;
  if (porX) {
    o.sinal(0xe9e4d6, [x0 + (l - lm) / 2, y, z1 - 0.05], [1, 0, 0], [0, 1, 0], lm, hm, s.de(nome));
    o.sinal(0xe9e4d6, [x1 - (l - lm) / 2, y, z0 + 0.05], [-1, 0, 0], [0, 1, 0], lm, hm, s.de(nome));
    o.sinal(0xe9e4d6, [x1 - 1, y1 - 0.42, z1 - 0.05], [1, 0, 0], [0, 1, 0], 0.8, 0.25, s.de('codigo'));
  } else {
    o.sinal(0xe9e4d6, [x1 - 0.05, y, z1 - (l - lm) / 2], [0, 0, -1], [0, 1, 0], lm, hm, s.de(nome));
    o.sinal(0xe9e4d6, [x0 + 0.05, y, z0 + (l - lm) / 2], [0, 0, 1], [0, 1, 0], lm, hm, s.de(nome));
    o.sinal(0xe9e4d6, [x1 - 0.05, y1 - 0.42, z0 + 1], [0, 0, -1], [0, 1, 0], 0.8, 0.25, s.de('codigo'));
  }
  o.miudo = antes;
}

/** Engradado: tabuas por dentro, sarrafo em volta e uma travessa em cada lado. */
export function engradado(o: Obra, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cor: number): void {
  const e = 0.045, w = 0.115, ripa = tom(cor, 1.16);
  o.caixa('madeira', cor, x0 + e, y0, z0 + e, x1 - e, y1 - e, z1 - e, 'b', 1.2);
  const antes = o.miudo;
  o.miudo = true;
  const lados: [P3, P3, number][] = [
    [[x0, y0, z1 - e], [1, 0, 0], x1 - x0], [[x1, y0, z0 + e], [-1, 0, 0], x1 - x0],
    [[x1 - e, y0, z1], [0, 0, -1], z1 - z0], [[x0 + e, y0, z0], [0, 0, 1], z1 - z0],
  ];
  const h = y1 - y0;
  for (const [c, u, l] of lados) {
    const n: P3 = [u[2] === 0 ? 0 : -u[2], 0, u[0]];
    const barra = (a: number, b: number, a1: number, b1: number, larg: number): void => {
      const p = (s: number, y: number): P3 => [c[0] + u[0] * s + n[0] * e / 2, c[1] + y, c[2] + u[2] * s + n[2] * e / 2];
      const pa = p(a, b), pb = p(a1, b1);
      // A viga nasce com a largura no plano da parede e a grossura pra fora.
      if (a === a1) o.viga('madeira', ripa, pa, pb, u[0] !== 0 ? larg : e, u[0] !== 0 ? e : larg);
      else o.viga('madeira', ripa, pa, pb, e, larg);
    };
    barra(0, w / 2, l, w / 2, w);
    barra(0, h - w / 2, l, h - w / 2, w);
    const partes = Math.max(1, Math.round(l / 2));
    for (let i = 0; i <= partes; i++) {
      const s = Math.min(Math.max((l * i) / partes, w / 2), l - w / 2);
      barra(s, w, s, h - w, w);
    }
    for (let i = 0; i < partes; i++) {
      const a = (l * i) / partes + w, b = (l * (i + 1)) / partes - w;
      barra(i % 2 ? a : b, w, i % 2 ? b : a, h - w, w * 0.9);
    }
  }
  for (const z of [z0, z1 - w]) o.caixa('madeira', ripa, x0, y1 - e, z, x1, y1, z + w, 'b');
  for (const x of [x0, x1 - w]) o.caixa('madeira', ripa, x, y1 - e, z0 + w, x + w, y1, z1 - w, 'bsn', 1.6, true);
  o.miudo = antes;
}

/** Caixa de equipamento, de aco pintado, com nervura e alca de icamento. */
export function caixaDeAco(o: Obra, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cor: number): void {
  const e = 0.05;
  o.caixa('aco', cor, x0 + e, y0 + 0.08, z0 + e, x1 - e, y1 - 0.04, z1 - e, 'b');
  const q = tom(cor, 0.7);
  for (const y of [y0, y1 - 0.12]) {
    for (const z of [z0, z1 - 0.1]) o.caixa('aco', q, x0, y, z, x1, y + 0.12, z + 0.1);
    for (const x of [x0, x1 - 0.1]) o.caixa('aco', q, x, y, z0 + 0.1, x + 0.1, y + 0.12, z1 - 0.1);
  }
  const antes = o.miudo;
  o.miudo = true;
  const nx = Math.max(2, Math.round((x1 - x0) / 0.65)), nz = Math.max(2, Math.round((z1 - z0) / 0.65));
  for (let i = 0; i <= nx; i++) for (const z of [z0, z1 - 0.05]) {
    const x = x0 + ((x1 - x0 - 0.08) * i) / nx;
    o.caixa('aco', q, x, y0 + 0.12, z, x + 0.08, y1 - 0.12, z + 0.05, 'cb');
  }
  for (let i = 0; i <= nz; i++) for (const x of [x0, x1 - 0.05]) {
    const z = z0 + ((z1 - z0 - 0.08) * i) / nz;
    o.caixa('aco', q, x, y0 + 0.12, z, x + 0.05, y1 - 0.12, z + 0.08, 'cb');
  }
  o.miudo = antes;
}

/** Pilha de chapas de aco sobre dormentes: a cobertura baixa de um estaleiro. */
export function pilhaDeChapas(o: Obra, x0: number, z0: number, x1: number, z1: number, h: number, r: () => number): void {
  const lx = x1 - x0;
  for (const k of [0.12, 0.88]) o.caixa('madeira', 0xd8cbb8, x0 + lx * k - 0.09, 0, z0 + 0.03, x0 + lx * k + 0.09, 0.12, z1 - 0.03, 'b', 1.6, true);
  let y = 0.12;
  while (y < h - 0.02) {
    const g = Math.min(0.055 + r() * 0.05, h - y);
    const a = r() * 0.05, b = r() * 0.05, c = r() * 0.05, d = r() * 0.05;
    const ultima = h - y - g < 0.03;
    const cor = giz(r, [0x8e8f90, 0x7d6f66, 0xa3563a, 0x94999c, 0xa3563a]);
    o.caixa('aco', cor, x0 + a, y, z0 + b, x1 - c, ultima ? h : y + g, z1 - d, '');
    y += g + (ultima ? h : 0.004);
  }
}

/** Janela de galpao: caixilho de ferro, verga e peitoril de concreto. */
export function janelaDeFerro(f: Fachada, s0: number, s1: number, y0: number, y1: number, r: () => number, cor: number = TINTA.acoEscuro): void {
  const o = f.obra, antes = o.miudo;
  o.miudo = true;
  const cols = Math.max(2, Math.round((s1 - s0) / 0.55)), rows = Math.max(2, Math.round((y1 - y0) / 0.6));
  f.painel('vidro', 0x33434c, s0, s1, y0, y1, 0.02);
  f.caixa('concreto', 0xd8d2c6, s0 - 0.18, s1 + 0.18, y1, y1 + 0.24, 0, 0.09);
  f.caixa('concreto', 0xd8d2c6, s0 - 0.12, s1 + 0.12, y0 - 0.12, y0, 0, 0.13);
  for (let i = 0; i <= cols; i++) {
    const s = s0 + ((s1 - s0) * i) / cols, g = i === 0 || i === cols ? 0.035 : 0.018;
    f.caixa('aco', cor, s - g, s + g, y0, y1, 0, 0.06);
  }
  for (let j = 0; j <= rows; j++) {
    const y = y0 + ((y1 - y0) * j) / rows, g = j === 0 || j === rows ? 0.035 : 0.018;
    f.caixa('aco', cor, s0, s1, y - g, y + g, 0, 0.055);
  }
  // Vidro quebrado, trocado por chapa, ou pintado: galpao velho tem dos tres.
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const k = r();
    if (k > 0.2) continue;
    const a = s0 + ((s1 - s0) * i) / cols, b = y0 + ((y1 - y0) * j) / rows;
    const w = (s1 - s0) / cols, h = (y1 - y0) / rows;
    f.painel(k < 0.05 ? 'madeira' : 'aco', k < 0.05 ? 0xffffff : k < 0.12 ? 0x9fb0ad : 0x0c0f11, a, a + w, b, b + h, 0.03, 4);
  }
  o.miudo = antes;
}

/** Janela de escritorio: moldura clara, duas folhas e, as vezes, o ar embaixo. */
export function janelaDeCasa(f: Fachada, s: number, y: number, w: number, h: number, r: () => number, moldura: number = TINTA.branco): void {
  const o = f.obra, antes = o.miudo;
  o.miudo = true;
  const a = s - w / 2, b = s + w / 2;
  f.painel('vidro', 0x3a4a52, a, b, y, y + h, 0.015);
  // Persiana arriada ate' uma altura sorteada.
  const cai = r() < 0.55 ? h * (0.2 + r() * 0.6) : 0;
  if (cai) for (let k = 0; k < cai - 0.05; k += 0.09) f.caixa('reboco', 0xcfc7b4, a + 0.04, b - 0.04, y + h - k - 0.075, y + h - k, 0.016, 0.028);
  for (const [s0, s1, y0, y1] of [[a - 0.07, a, y - 0.07, y + h + 0.07], [b, b + 0.07, y - 0.07, y + h + 0.07], [a, b, y + h, y + h + 0.07], [a, b, y - 0.07, y], [s - 0.03, s + 0.03, y, y + h]] as const) {
    f.caixa('aco', moldura, s0, s1, y0, y1, 0, 0.06);
  }
  f.caixa('concreto', 0xe6e0d3, a - 0.12, b + 0.12, y - 0.15, y - 0.07, 0, 0.14);
  o.miudo = antes;
}

export function arCondicionado(f: Fachada, s: number, y: number): void {
  const o = f.obra, antes = o.miudo;
  o.miudo = true;
  f.caixa('aco', 0xd9d5c9, s - 0.42, s + 0.42, y, y + 0.58, 0.04, 0.36);
  f.caixa('aco', 0x24282b, s - 0.34, s + 0.16, y + 0.06, y + 0.52, 0.36, 0.365);
  for (let k = 0; k < 5; k++) f.caixa('aco', 0xd9d5c9, s - 0.34, s + 0.16, y + 0.1 + k * 0.09, y + 0.115 + k * 0.09, 0.365, 0.372);
  for (const k of [-0.34, 0.34]) f.caixa('aco', TINTA.acoEscuro, s + k - 0.02, s + k + 0.02, y - 0.05, y, 0, 0.34);
  f.tubo('aco', 0xe8e4da, [s + 0.36, y + 0.1, 0.05], [s + 0.36, y - 1.3, 0.05], 0.022, 6);
  o.miudo = antes;
}

/** Porta de enrolar: chapa deitada entre dois trilhos, com a caixa do rolo em cima. */
export function portaDeEnrolar(f: Fachada, s: Sinais, s0: number, s1: number, h: number, cor: number): void {
  f.painel('chapa', cor, s0, s1, 0.18, h, 0.03, 1.6, true);
  f.caixa('aco', tom(cor, 0.75), s0 - 0.16, s1 + 0.16, h, h + 0.5, 0, 0.2);
  for (const k of [s0 - 0.16, s1]) f.caixa('aco', tom(cor, 0.75), k, k + 0.16, 0, h, 0, 0.14);
  const o = f.obra, antes = o.miudo;
  o.miudo = true;
  f.caixa('aco', TINTA.acoEscuro, s0, s1, 0.02, 0.2, 0, 0.07);
  f.sinal(TINTA.amarelo, s0, 0.03, s1 - s0, 0.16, s.de('zebra', Math.min(1, (s1 - s0) / 4)), 0.07);
  o.miudo = antes;
}

/** Porta de gente: batente, folha, visor e macaneta. */
export function portaDeFerro(f: Fachada, s: number, cor: number, w = 1, h = 2.15): void {
  const o = f.obra, antes = o.miudo;
  o.miudo = true;
  const a = s - w / 2, b = s + w / 2;
  f.caixa('aco', cor, a, b, 0.02, h, 0, 0.04);
  for (const [s0, s1, y0, y1] of [[a - 0.09, a, 0, h + 0.09], [b, b + 0.09, 0, h + 0.09], [a, b, h, h + 0.09]] as const) f.caixa('aco', tom(cor, 0.6), s0, s1, y0, y1, 0, 0.09);
  f.caixa('vidro', 0x33434c, s - 0.14, s + 0.14, h - 0.72, h - 0.32, 0.04, 0.048);
  f.caixa('aco', TINTA.latao, b - 0.17, b - 0.07, 1, 1.05, 0.04, 0.1);
  f.caixa('aco', tom(cor, 0.8), a + 0.06, b - 0.06, 0.06, 0.36, 0.04, 0.048);
  f.caixa('concreto', 0xd8d2c6, a - 0.12, b + 0.12, 0, 0.05, 0, 0.2);
  o.miudo = antes;
}

/** Luminaria de parede. A luz dela entra no calculo da `Cozinha`, sem custo no jogo. */
export function luminaria(f: Fachada, lampadas: Lampada[], s: number, y: number, forca = 9): void {
  const o = f.obra, antes = o.miudo;
  o.miudo = true;
  f.caixa('aco', TINTA.acoEscuro, s - 0.06, s + 0.06, y - 0.12, y + 0.12, 0, 0.05);
  f.tubo('aco', TINTA.acoEscuro, [s, y, 0.04], [s, y + 0.1, 0.34], 0.02, 6);
  const p = f.ponto(s, y + 0.02, 0.36);
  o.tubo('aco', 0x35534e, [p[0], p[1] + 0.1, p[2]], [p[0], p[1] - 0.06, p[2]], 0.05, 10, 0.17);
  o.tubo('lampada', 0xffc98a, [p[0], p[1] - 0.03, p[2]], [p[0], p[1] - 0.1, p[2]], 0.075, 8, 0.05, true);
  o.miudo = antes;
  const l = f.ponto(s, y - 0.2, 0.5);
  lampadas.push({ x: l[0], y: l[1], z: l[2], cor: new THREE.Color(1, 0.68, 0.36).multiplyScalar(forca), alcance: 9 });
}

/** Cano na parede, com luva a cada trecho e bracadeira. Pontos em (s, y). */
export function cano(f: Fachada, pontos: readonly (readonly [number, number])[], raio: number, cor: number, d = raio + 0.05): void {
  const o = f.obra, antes = o.miudo;
  o.miudo = raio < 0.12;
  for (let i = 1; i < pontos.length; i++) {
    const [s0, y0] = pontos[i - 1]!, [s1, y1] = pontos[i]!;
    f.tubo('aco', cor, [s0, y0, d], [s1, y1, d], raio, raio > 0.07 ? 10 : 6);
    o.miudo = true;
    const l = Math.hypot(s1 - s0, y1 - y0), k = (v: number): P3 => [s0 + ((s1 - s0) * v) / l, y0 + ((y1 - y0) * v) / l, d];
    for (let v = Math.min(0.5, l / 2); v < l; v += 2.4) f.tubo('aco', tom(cor, 0.62), k(v), k(Math.min(v + 0.09, l)), raio * 1.3, raio > 0.07 ? 10 : 6);
    if (i < pontos.length - 1) {
      const g = new THREE.SphereGeometry(raio * 1.18, 8, 6);
      const p = f.ponto(s1, y1, d);
      o.solido('aco', tom(cor, 0.8), g, new THREE.Matrix4().makeTranslation(...p), 0.2);
    }
    o.miudo = raio < 0.12;
  }
  o.miudo = antes;
}

/** Escada de marinheiro presa na parede. */
export function escada(f: Fachada, s: number, y0: number, y1: number, cor: number = TINTA.amarelo): void {
  const o = f.obra, antes = o.miudo;
  o.miudo = true;
  for (const k of [-0.22, 0.22]) f.tubo('aco', cor, [s + k, y0, 0.16], [s + k, y1, 0.16], 0.022, 6);
  for (let y = y0 + 0.2; y < y1; y += 0.3) f.tubo('aco', cor, [s - 0.22, y, 0.16], [s + 0.22, y, 0.16], 0.014, 5);
  for (let y = y0 + 0.4; y < y1; y += 1.8) for (const k of [-0.22, 0.22]) f.tubo('aco', cor, [s + k, y, 0], [s + k, y, 0.16], 0.014, 5);
  o.miudo = antes;
}

/** Toldo de lona sobre uma porta. */
export function toldo(f: Fachada, s0: number, s1: number, y: number, cor: number): void {
  const o = f.obra, n = Math.round((s1 - s0) / 0.3), antes = o.miudo;
  o.miudo = true;
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, w = (s1 - s0) / n;
    const c = i % 2 ? 0xe9e2d0 : cor;
    const alto = f.ponto(a, y + 0.55, 0.02), baixo = f.ponto(a, y, 1);
    const l = Math.hypot(0.55, 0.98);
    const v: P3 = [(alto[0] - baixo[0]) / l, 0.55 / l, (alto[2] - baixo[2]) / l];
    o.painel('reboco', c, baixo, f.u, v, w, l, 4);
    // Avesso: de baixo e' por onde mais se ve'.
    o.painel('reboco', tom(c, 0.7), f.ponto(a + w, y - 0.01, 1), [-f.u[0], 0, -f.u[2]], v, w, l, 4);
    f.painel('reboco', c, a, a + w, y - 0.16, y, 1, 4);
  }
  for (const s of [s0 + 0.05, s1 - 0.05]) f.tubo('aco', TINTA.acoEscuro, [s, y - 0.3, 0.02], [s, y, 0.98], 0.016, 5);
  o.miudo = antes;
}

export function cabeco(o: Obra, x: number, z: number, y = 0): void {
  o.tubo('aco', 0x2b2e31, [x, y, z], [x, y + 0.06, z], 0.34, 14, 0.34, true);
  o.tubo('aco', 0xd8a017, [x, y + 0.06, z], [x, y + 0.42, z], 0.19, 14, 0.15);
  o.tubo('aco', 0xd8a017, [x, y + 0.42, z], [x, y + 0.56, z], 0.26, 14, 0.2, true);
}

/** Defensa de cais. Borracha nao enferruja: vai na superficie sem tinta, bem escura. */
export function pneu(o: Obra, em: P3, raio: number, giroY = 0): void {
  const g = new THREE.TorusGeometry(raio, raio * 0.36, 8, 16);
  o.solido('concreto', 0x24262a, g, new THREE.Matrix4().makeRotationY(giroY).setPosition(...em), 0.3);
}

/** Poste de cais: haste, braco e luminaria. */
export function poste(o: Obra, lampadas: Lampada[], x: number, z: number, dx: number, dz: number, h = 6.4): void {
  o.tubo('aco', 0x4b5a5c, [x, 0, z], [x, h, z], 0.09, 10, 0.055);
  o.caixa('concreto', 0xd8d2c6, x - 0.2, 0, z - 0.2, x + 0.2, 0.3, z + 0.2, 'b');
  o.tubo('aco', 0x4b5a5c, [x, h - 0.1, z], [x + dx * 1.4, h + 0.2, z + dz * 1.4], 0.04, 8);
  const p: P3 = [x + dx * 1.6, h + 0.17, z + dz * 1.6];
  o.caixa('aco', 0x4b5a5c, p[0] - 0.22 - Math.abs(dx) * 0.12, p[1], p[2] - 0.22 - Math.abs(dz) * 0.12, p[0] + 0.22 + Math.abs(dx) * 0.12, p[1] + 0.12, p[2] + 0.22 + Math.abs(dz) * 0.12);
  o.caixa('lampada', 0xffd7a0, p[0] - 0.18, p[1] - 0.03, p[2] - 0.18, p[0] + 0.18, p[1], p[2] + 0.18);
  lampadas.push({ x: p[0], y: p[1] - 0.15, z: p[2], cor: new THREE.Color(1, 0.74, 0.44).multiplyScalar(14), alcance: 13 });
}

export function guardaCorpo(o: Obra, a: P3, b: P3, cor: number, h = 1.05): void {
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(l / 1.9));
  const p = (k: number, y: number): P3 => [a[0] + (b[0] - a[0]) * k, a[1] + y, a[2] + (b[2] - a[2]) * k];
  for (let i = 0; i <= n; i++) o.tubo('aco', cor, p(i / n, 0), p(i / n, h), 0.026, 6);
  for (const y of [h * 0.52, h]) o.tubo('aco', cor, p(0, y), p(1, y), 0.024, 6);
}

/**
 * Trelica quadrada de `a` ate' `b`: quatro banzos e o ziguezague em cada lado.
 * E' ela que faz guindaste e telhado parecerem estrutura, e nao caixa pintada.
 */
export function trelica(o: Obra, a: P3, b: P3, lado: number, cor: number, passo = lado, grosso = lado * 0.11): void {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const l = d.length();
  d.normalize();
  const s = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize();
  const t = new THREE.Vector3().crossVectors(d, s);
  const m = lado / 2;
  const p = (k: number, i: number, j: number): P3 => [
    a[0] + d.x * k + s.x * i * m + t.x * j * m, a[1] + d.y * k + s.y * i * m + t.y * j * m, a[2] + d.z * k + s.z * i * m + t.z * j * m];
  const cantos = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  for (const [i, j] of cantos) o.viga('aco', cor, p(0, i, j), p(l, i, j), grosso, grosso);
  const n = Math.max(1, Math.round(l / passo));
  const antes = o.miudo;
  cantos.forEach(([i, j], q) => {
    const [i2, j2] = cantos[(q + 1) % 4]!;
    for (let k = 0; k < n; k++) {
      const k0 = (l * k) / n, k1 = (l * (k + 1)) / n;
      o.viga('aco', cor, k % 2 ? p(k0, i2, j2) : p(k0, i, j), k % 2 ? p(k1, i, j) : p(k1, i2, j2), grosso * 0.6, grosso * 0.6, 9);
    }
  });
  o.miudo = antes;
}

/** Caixa d'agua azul: todo telhado daqui tem uma. */
export function caixaDagua(o: Obra, x: number, y: number, z: number, raio = 0.9): void {
  o.tubo('aco', 0x2f7fc1, [x, y, z], [x, y + raio * 1.05, z], raio * 0.86, 18, raio);
  o.tubo('aco', 0x2a71ad, [x, y + raio * 1.05, z], [x, y + raio * 1.14, z], raio * 1.06, 18, raio * 1.06, true);
  o.tubo('aco', 0x2f7fc1, [x, y + raio * 1.14, z], [x, y + raio * 1.34, z], raio, 18, raio * 0.35, true);
}

export function tambor(o: Obra, x: number, y: number, z: number, cor: number): void {
  o.tubo('aco', cor, [x, y, z], [x, y + 0.88, z], 0.29, 14, 0.29, true);
  for (const k of [0.29, 0.58]) o.tubo('aco', cor, [x, y + k, z], [x, y + k + 0.03, z], 0.31, 14);
}

export function palete(o: Obra, x0: number, y: number, z0: number, lx: number, lz: number): void {
  for (const k of [0, 0.5, 1]) o.caixa('madeira', 0xffffff, x0, y, z0 + (lz - 0.1) * k, x0 + lx, y + 0.09, z0 + (lz - 0.1) * k + 0.1, 'b');
  for (let k = 0; k < 6; k++) o.caixa('madeira', 0xffffff, x0 + ((lx - 0.12) * k) / 5, y + 0.09, z0, x0 + ((lx - 0.12) * k) / 5 + 0.12, y + 0.12, z0 + lz, 'b', 1.6, true);
}
