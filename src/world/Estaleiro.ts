import * as THREE from 'three';
import { AABB, type Casca } from '../core/math';
import type { Corpo, Lampada } from './luz';
import { COR, Pedreiro } from './fachadas';
import { Fachada, sorteador, tom, type Materia, type Obra, type P3 } from './Obra';
import * as P from './pecas';
import { TINTA } from './pecas';
import type { Sinais } from './sinais';

/**
 * O ESTALEIRO vestido.
 *
 * O jogo continua sendo a grade de `TacticalMap`: rota, posto e linha de tiro
 * saem dela, e aqui nada disso muda. O que este arquivo faz e' dar DONO a cada
 * celula de muro — este pedaco e' o armazem de tijolo, aquele e' o costado do
 * navio — e vestir as paredes de cada um. Antes o mapa inteiro era a mesma
 * parede bege, e "to' no meio" ou "to' no corredor" so' se sabia pelo radar.
 *
 * Da mesma tabela saem os colisores, com a altura que se ve'.
 */
type Predio = 'navio' | 'doca' | 'norte' | 'oficina' | 'escritorio' | 'anexo' | 'hangar' | 'bomba'
  | 'armazem' | 'galpao' | 'guindaste' | 'leste' | 'fila' | 'mar';

/** [predio, coluna, linha, coluna, linha], inclusivas. A primeira que contem vence. */
const DONOS: readonly [Predio, number, number, number, number][] = [
  ['mar', 2, 37, 45, 39], ['navio', 0, 0, 1, 39], ['fila', 30, 36, 45, 36], ['doca', 2, 22, 2, 23],
  ['guindaste', 21, 19, 21, 20], ['guindaste', 24, 19, 24, 20],
  ['norte', 2, 0, 13, 1], ['oficina', 14, 0, 18, 2], ['oficina', 14, 5, 20, 14],
  ['escritorio', 19, 0, 31, 4], ['anexo', 25, 7, 31, 9],
  ['hangar', 32, 0, 45, 2], ['hangar', 44, 3, 45, 14],
  ['bomba', 8, 14, 11, 18], ['armazem', 5, 19, 20, 32], ['galpao', 24, 13, 39, 31], ['leste', 40, 15, 45, 35],
];

const ALTO: Record<Predio, number> = {
  navio: 10, doca: 5, norte: 4.4, oficina: 6.4, escritorio: 10, anexo: 8.4, hangar: 8.4, bomba: 4.6,
  armazem: 7, galpao: 8.4, guindaste: 6.4, leste: 3.2, fila: 2.6, mar: 0,
};

/** O que a parede devolve de luz, pra conta do rebatido (linear). */
const DEVOLVE: Record<Predio, [number, number, number]> = {
  navio: [0.3, 0.06, 0.04], doca: [0.32, 0.3, 0.27], norte: [0.34, 0.32, 0.29], oficina: [0.52, 0.53, 0.52],
  escritorio: [0.52, 0.36, 0.14], anexo: [0.52, 0.36, 0.14], hangar: [0.36, 0.37, 0.36], bomba: [0.32, 0.3, 0.27],
  armazem: [0.27, 0.13, 0.09], galpao: [0.08, 0.24, 0.25], guindaste: [0.5, 0.3, 0.03], leste: [0.32, 0.3, 0.27],
  fila: [0.24, 0.16, 0.12], mar: [0, 0, 0],
};

/** Do que a parede e' feita, pra bala que bate nela. */
const CASCA: Record<Predio, Casca> = {
  navio: 'metal', doca: 'concreto', norte: 'concreto', oficina: 'reboco', escritorio: 'reboco', anexo: 'reboco',
  hangar: 'metal', bomba: 'concreto', armazem: 'tijolo', galpao: 'metal', guindaste: 'metal', leste: 'concreto',
  fila: 'metal', mar: 'concreto',
};

const X = (c: number): number => -46 + 2 * c;
const Z = (r: number): number => -40 + 2 * r;
/** Beira do cais: dali pra frente e' agua. */
export const BEIRA = Z(37);
const CONVES = 10;

export interface Planta {
  /** Para bala, granada e gente. */
  colisores: AABB[];
  /** So' faz sombra na conta da luz. */
  corpos: Corpo[];
  lampadas: Lampada[];
}

export class Estaleiro implements Planta {
  readonly colisores: AABB[] = [];
  readonly corpos: Corpo[] = [];
  readonly lampadas: Lampada[] = [];
  private readonly r = sorteador(2607);
  private readonly pedreiro: Pedreiro;

  constructor(private readonly o: Obra, private readonly s: Sinais, private readonly mapa: readonly string[]) {
    this.pedreiro = new Pedreiro(o, s, this.lampadas, this.r, VAOS);
    this.erguerParedes();
    this.navio();
    this.guindaste();
    this.hangar();
    this.telhados();
    this.passarelas();
    this.cais();
    this.leste();
    this.chao();
  }

  // ------------------------------------------------------------------
  // grade -> paredes
  // ------------------------------------------------------------------

  private dono(c: number, r: number): Predio | null {
    if (this.mapa[r]?.[c] !== '#') return null;
    for (const [p, c0, r0, c1, r1] of DONOS) if (c >= c0 && c <= c1 && r >= r0 && r <= r1) return p;
    throw new Error(`muro sem dono na celula ${c},${r}`);
  }

  private solido(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cor: readonly [number, number, number], casca: Casca = 'metal'): void {
    const caixa = new AABB(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1), casca);
    this.colisores.push(caixa);
    this.corpo(x0, y0, z0, x1, y1, z1, cor);
  }

  private corpo(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cor: readonly [number, number, number]): void {
    this.corpos.push({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 }, cor: { r: cor[0], g: cor[1], b: cor[2] } });
  }

  /** Luz devolvida por uma tinta: o mesmo hexadecimal que pinta a peca. */
  private de(cor: number, k = 0.55): [number, number, number] {
    const c = new THREE.Color(cor).multiplyScalar(k);
    return [c.r, c.g, c.b];
  }

  private erguerParedes(): void {
    const { mapa } = this, rows = mapa.length, cols = mapa[0]!.length;
    // Colisores: retangulos gulosos dentro de cada predio.
    const feito = new Uint8Array(rows * cols);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const p = this.dono(c, r);
      if (!p || p === 'mar' || feito[r * cols + c]) continue;
      const serve = (cc: number, rr: number): boolean => cc < cols && rr < rows && !feito[rr * cols + cc] && this.dono(cc, rr) === p;
      let w = 1, h = 1;
      while (serve(c + w, r)) w++;
      desce: while (r + h < rows) { for (let i = 0; i < w; i++) if (!serve(c + i, r + h)) break desce; h++; }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) feito[(r + j) * cols + c + i] = 1;
      if (p === 'navio') {
        this.solido(X(c), 0, Z(r), X(c + w), 3.3, Z(r + h), DEVOLVE.navio);
        this.solido(X(c), 3.3, Z(r), X(c + w), ALTO.navio, Z(r + h), [0.05, 0.06, 0.08]);
      } else this.solido(X(c), 0, Z(r), X(c + w), ALTO[p], Z(r + h), DEVOLVE[p], CASCA[p]);
    }

    // Fachadas: beiras de celula juntadas em trechos retos.
    const lados = [['s', 0, 1], ['n', 0, -1], ['l', 1, 0], ['o', -1, 0]] as const;
    for (const [lado, dc, dr] of lados) {
      const deitado = dc === 0;
      for (let a = 0; a < (deitado ? rows : cols); a++) {
        let ini = 0, atual: { p: Predio; base: number; visivel: boolean } | null = null;
        for (let b = 0; b <= (deitado ? cols : rows); b++) {
          const c = deitado ? b : a, r = deitado ? a : b;
          const novo = b < (deitado ? cols : rows) ? this.beira(c, r, dc, dr) : null;
          if (atual && (!novo || novo.p !== atual.p || novo.base !== atual.base || novo.visivel !== atual.visivel)) {
            this.fachada(lado, a, ini, b, atual);
            atual = null;
          }
          if (novo && !atual) { atual = novo; ini = b; }
        }
      }
    }
  }

  private beira(c: number, r: number, dc: number, dr: number): { p: Predio; base: number; visivel: boolean } | null {
    const p = this.dono(c, r);
    if (!p || p === 'mar') return null;
    const cc = c + dc, rr = r + dr;
    const dentro = rr >= 0 && cc >= 0 && rr < this.mapa.length && cc < this.mapa[0]!.length;
    const v = dentro ? this.dono(cc, rr) : null;
    if (v === p) return null;
    if (v && v !== 'mar') return ALTO[v] < ALTO[p] ? { p, base: ALTO[v], visivel: true } : null;
    return { p, base: 0, visivel: dentro };
  }

  private fachada(lado: 'n' | 's' | 'l' | 'o', a: number, b0: number, b1: number, t: { p: Predio; base: number; visivel: boolean }): void {
    const [x, z, nx, nz] = lado === 's' ? [X(b0), Z(a + 1), 0, 1] : lado === 'n' ? [X(b1), Z(a), 0, -1]
      : lado === 'l' ? [X(a + 1), Z(b1), 1, 0] : [X(a), Z(b0), -1, 0];
    const f = new Fachada(this.o, x!, z!, nx!, nz!, (b1 - b0) * 2, ALTO[t.p]);
    const plano = lado === 's' || lado === 'n' ? z! : x!;
    if (!t.visivel) {
      // Costas do mapa: so' a sombra passa por ali.
      if (t.p !== 'navio') f.painel('concreto', TINTA.concreto, 0, f.comp, t.base, f.alto, 0, 8);
      return;
    }
    const trecho = { f, base: t.base, chave: `${t.p}:${lado}:${plano}` };
    const m = this.pedreiro;
    switch (t.p) {
      case 'navio': case 'guindaste': case 'leste': case 'fila': break;   // vestidos a` parte
      case 'armazem': m.tijolo(trecho); break;
      case 'galpao': m.zinco(trecho, COR.petroleo); break;
      case 'hangar': m.zinco(trecho, COR.zinco); break;
      case 'oficina': m.cal(trecho); break;
      case 'escritorio': case 'anexo': m.sobrado(trecho); break;
      default: m.muro(trecho);
    }
  }

  // ------------------------------------------------------------------
  // o navio
  // ------------------------------------------------------------------

  private navio(): void {
    const { o, s, r } = this;
    const linha = 3.3, x = X(2);
    // Costado reto ao lado do mapa; daqui pro sul a proa fecha sobre o mar.
    const z0 = -58, z1 = BEIRA + 3, meio = x - 8;
    const casco = (y: number): number => (y < linha ? 0xb1382a : y < linha + 0.24 ? 0xeee8da : 0x27323d);
    const faixas = [[0, 1.6], [1.6, linha], [linha, linha + 0.24], [linha + 0.24, 6.6], [6.6, CONVES - 0.9], [CONVES - 0.9, CONVES]] as const;
    for (const [a, b] of faixas) {
      o.painel('casco', b === CONVES ? 0xeee8da : casco((a + b) / 2), [x, a, z1], [0, 0, -1], [0, 1, 0], z1 - z0, b - a, 2.4);
    }
    // Proa: a curva aperta mais embaixo do que no conves.
    const proa = (cor: number, y0: number, y1: number, lado: number): void => {
      const f = (u: number, v: number): P3 => {
        const y = y0 + (y1 - y0) * v, k = (y + 2) / (CONVES + 3.4);
        const comp = 15 + k * 9, uu = Math.min(u, 0.999);
        const larg = Math.sqrt(1 - uu ** (1.7 + k * 1.1));
        const sobe = y1 >= CONVES ? v * u * u * 1.6 : 0;
        return [meio + lado * 8 * larg, y + sobe, z1 + comp * u];
      };
      o.folha('casco', () => cor, 16, 2, lado > 0 ? (u, v) => f(1 - u, v) : f);
    };
    for (const lado of [1, -1]) for (const [a, b] of [[-2, 0], ...faixas] as const) proa(b === CONVES ? 0xeee8da : casco((a + b) / 2), a, b, lado);
    this.corpo(x - 16, 0, z1, x, CONVES, z1 + 10, [0.1, 0.05, 0.05]);
    this.corpo(x - 16, 0, z0, X(0), CONVES, z1, [0.1, 0.1, 0.1]);
    // Conves e costado de fora: quase ninguem ve', mas fazem a sombra.
    o.painel('aco', 0x7c3b30, [x - 16, CONVES - 0.7, z1 + 12], [1, 0, 0], [0, 0, -1], 16, z1 + 12 - z0, 8);
    o.painel('casco', 0x27323d, [x - 16, -2, z0], [0, 0, 1], [0, 1, 0], z1 - z0, CONVES + 2, 8);

    // Letra e marcas de casco.
    const pinta = (cor: number, z: number, y: number, w: number, h: number, nome: string): void =>
      o.sinal(cor, [x, y, z], [0, 0, -1], [0, 1, 0], w, h, s.de(nome), 6);
    pinta(0xf0eadc, 31.5, 6.7, 14, 1.92, 'navio');
    pinta(0xf0eadc, -8, 6.9, 9, 1.24, 'navio');
    for (const z of [32.6, 2.6, -33]) pinta(0xf0eadc, z, 0.35, 0.46, 3.1, 'calado');
    pinta(0xf0eadc, 13.5, 1.1, 1.7, 1.7, 'disco');

    const antes = o.miudo;
    o.miudo = true;
    // Vigia, embornal e ferrugem escorrida.
    for (let z = -34; z < 0; z += 2.3) {
      const g = new THREE.TorusGeometry(0.24, 0.045, 6, 16);
      o.solido('aco', 0xb99a4e, g, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x + 0.02, 7.2 - (z > -14 ? 1.4 : 0), z), 0.3);
      o.tubo('vidro', 0x2c3a42, [x - 0.01, 7.2 - (z > -14 ? 1.4 : 0), z], [x + 0.012, 7.2 - (z > -14 ? 1.4 : 0), z], 0.23, 14, 0.23, true);
    }
    for (let z = -30; z < 34; z += 6.4) {
      o.caixa('aco', 0x0d1012, x - 0.02, CONVES - 1.35, z - 0.28, x + 0.015, CONVES - 1.17, z + 0.28);
      o.sinal(0x7a3d22, [x, 4.2 + r(), z + 0.35], [0, 0, -1], [0, 1, 0], 0.7, CONVES - 5.5 - r(), s.de('umido'));
    }
    // Defensas de pneu, acima da cabeca de quem passa.
    for (let z = -31; z < 32; z += 7.5) {
      P.pneu(o, [x + 0.2, 3.5, z], 0.48, Math.PI / 2);
      o.tubo('aco', 0x9b8d6a, [x + 0.12, 3.95, z], [x + 0.02, CONVES, z], 0.022, 5);
    }
    o.miudo = false;

    // Guarda-corpo do conves.
    P.guardaCorpo(o, [x - 0.15, CONVES, z1], [x - 0.15, CONVES, -22], 0xeee8da);

    // Conteineres no conves.
    for (const [zc, n] of [[24, 2], [17.4, 3], [10.8, 2], [4.2, 3], [-2.4, 2]] as const) {
      for (let k = 0; k < n; k++) {
        const cor = COR.conteineres[Math.floor(r() * COR.conteineres.length)]!;
        o.caixa('chapa', cor, x - 9, CONVES + k * 2.6, zc - 3, x - 2.2, CONVES + 2.55 + k * 2.6, zc + 3, 'b', 3.2);
      }
      this.corpo(x - 9, CONVES, zc - 3, x - 2.2, CONVES + n * 2.6, zc + 3, [0.2, 0.15, 0.12]);
    }
    // Pau de carga entre os poroes.
    o.tubo('aco', 0xe9d9b0, [x - 5.5, CONVES, -8], [x - 5.5, CONVES + 13, -8], 0.42, 12, 0.3, true);
    P.trelica(o, [x - 5.5, CONVES + 3, -8], [x - 4.4, CONVES + 15.5, 6.5], 0.7, 0xe9d9b0, 0.9);
    for (const k of [-0.2, 0.2]) o.tubo('aco', 0x23272a, [x - 5.5 + k, CONVES + 13, -8], [x - 4.4 + k, CONVES + 15.6, 6.4], 0.025, 5);

    this.castelo(x);
    o.miudo = antes;
  }

  /** O castelo de popa: a ponte de comando, a chamine' e a baleeira. */
  private castelo(x: number): void {
    const { o } = this, cor = 0xf1ede2;
    const andares: [number, number, number, number][] = [[-42, -23.5, 0.6, 3], [-41, -25, 1, 2.9], [-40, -26, 1.4, 2.9], [-39, -27, 0.2, 2.9]];
    let y = CONVES;
    andares.forEach(([a, b, recuo, h], i) => {
      const x1 = x - recuo, x0 = x - 15;
      o.caixa('reboco', cor, x0, y, a, x1, y + h, b, 'b', 3);
      this.corpo(x0, y, a, x1, y + h, b, [0.6, 0.6, 0.57]);
      const f = new Fachada(o, x1, b, 1, 0, b - a, h), g = new Fachada(o, x0, b, 0, 1, x1 - x0, h);
      const antes = o.miudo;
      o.miudo = true;
      for (const p of [f, g]) {
        if (i === 3) {
          // A ponte: vidro corrido, inclinado na cabeca de quem olha de baixo.
          p.caixa('vidro', 0x2b3a44, 0.3, p.comp - 0.3, y + 1.05, y + 2.1, 0, 0.03);
          for (let k = 0.3; k < p.comp; k += 1.15) p.caixa('aco', cor, k - 0.05, k + 0.05, y + 1, y + 2.15, 0, 0.07);
        } else for (let k = 1.4; k < p.comp - 0.8; k += 1.9) {
          p.caixa('aco', 0xd8d3c6, k - 0.4, k + 0.4, y + 1.05, y + 1.85, 0, 0.05);
          p.caixa('vidro', 0x2b3a44, k - 0.32, k + 0.32, y + 1.12, y + 1.78, 0.05, 0.06);
        }
        p.caixa('aco', i === 3 ? 0xd9542b : 0xd8d3c6, 0, p.comp, y + h - 0.14, y + h, 0, i === 3 ? 0.55 : 0.4);
      }
      o.miudo = antes;
      if (i < 3) P.guardaCorpo(o, [x1 + 0.3, y + h, b], [x1 + 0.3, y + h, a], cor, 1);
      y += h;
    });
    // Asa da ponte, por cima do costado.
    o.caixa('reboco', cor, x - 1.4, y - 2.9, -30.5, x + 0.1, y - 1.7, -28);
    // Mastro e radar.
    P.trelica(o, [x - 5, y, -33], [x - 5, y + 6.5, -33], 0.7, cor, 0.8);
    o.caixa('aco', cor, x - 6.6, y + 5, -33.12, x - 3.4, y + 5.22, -32.88);
    o.caixa('aco', 0xd9542b, x - 6, y + 6.6, -33.1, x - 4, y + 6.8, -32.9);
    // Chamine'.
    const c = (yy: number): P3 => [x - 9, yy, -38.5];
    o.tubo('aco', 0xd9542b, c(CONVES + 8), c(y + 1.4), 1.75, 20, 1.68);
    o.tubo('aco', 0xf1ede2, c(y + 1.4), c(y + 2.6), 1.68, 20, 1.64);
    o.tubo('aco', 0xd9542b, c(y + 2.6), c(y + 3.8), 1.64, 20, 1.6);
    o.tubo('aco', 0x17191b, c(y + 3.8), c(y + 4.7), 1.6, 20, 1.55, true);
    // Baleeira laranja nos turcos, de cara pra area A.
    const b = new THREE.SphereGeometry(1, 18, 12);
    o.solido('aco', 0xef6a1c, b, new THREE.Matrix4().makeScale(1.05, 1.0, 3.1).setPosition(x + 0.1, CONVES + 4.6, -18.6 - 14), 0.5);
    for (const z of [-34.6, -30.6]) {
      o.viga('aco', cor, [x - 1.2, CONVES + 3, z], [x - 0.9, CONVES + 6.6, z], 0.2, 0.2);
      o.viga('aco', cor, [x - 0.9, CONVES + 6.6, z], [x + 0.2, CONVES + 6.7, z], 0.18, 0.18);
      o.tubo('aco', 0x23272a, [x + 0.1, CONVES + 6.7, z], [x + 0.1, CONVES + 5, z], 0.03, 5);
    }
  }

  // ------------------------------------------------------------------
  // o guindaste
  // ------------------------------------------------------------------

  /**
   * Guindaste de porto montado sobre a passagem do MEIO pro PATIO: as pernas do
   * portico SAO os dois blocos que ja' estreitavam o caminho ali. Amarelo e alto,
   * aparece de quase todo lugar, e e' por ele que se sabe onde e' o centro.
   */
  private guindaste(): void {
    const { o, s } = this, A = TINTA.amarelo, E = TINTA.acoEscuro;
    for (const [x0, x1] of [[X(21), X(22)], [X(24), X(25)]] as const) {
      o.caixa('aco', A, x0, 0.5, -2, x1, ALTO.guindaste, 2, 'b', 1.6);
      o.caixa('concreto', 0xd6cfc2, x0, 0, -2, x1, 0.5, 2, 'b');
      const antes = o.miudo;
      o.miudo = true;
      const dentro = x0 < 0 ? 'l' : 'o';
      const f = dentro === 'l' ? new Fachada(o, x1, 2, 1, 0, 4, 6) : new Fachada(o, x0, -2, -1, 0, 4, 6);
      const lados = [f, new Fachada(o, x0, 2, 0, 1, 2, 6), new Fachada(o, x1, -2, 0, -1, 2, 6)];
      for (const p of lados) {
        p.sinal(A, 0, 0.55, p.comp, 0.5, s.de('zebra', p.comp / 4), 0.004);
        // Nervura da perna: chapa de 20 mm nao anda lisa.
        for (const k of [0.06, p.comp - 0.06]) p.caixa('aco', tom(A, 0.82), k - 0.06, k + 0.06, 0.5, 6.4, 0, 0.05);
        for (const y of [1.15, 2.9, 4.65]) p.caixa('aco', tom(A, 0.82), 0.12, p.comp - 0.12, y, y + 0.09, 0, 0.04);
      }
      f.sinal(E, 0.6, 3.2, 2.8, 0.5, s.de('carga40'), 0.004);
      P.escada(lados[x0 < 0 ? 1 : 2]!, 1, 1.4, 6.4, E);
      o.miudo = antes;
    }
    // Mesa do portico.
    o.caixa('aco', A, -4, 6.4, -2.2, 4, 7.7, 2.2, '', 1.6);
    this.solido(-4, 6.4, -2.2, 4, 7.7, 2.2, DEVOLVE.guindaste);
    const m = new Fachada(o, -4, 2.2, 0, 1, 8, 8), v = new Fachada(o, 4, -2.2, 0, -1, 8, 8);
    for (const p of [m, v]) {
      p.sinal(E, 2.2, 6.7, 3.6, 0.64, s.de('carga40'), 0.004);
      p.sinal(A, 0, 6.42, 8, 0.24, s.de('zebra'), 0.004);
    }
    P.luminaria(m, this.lampadas, 4, 6.35, 12);
    P.luminaria(v, this.lampadas, 4, 6.35, 12);
    P.guardaCorpo(o, [-4, 7.7, 2.1], [4, 7.7, 2.1], A);
    P.guardaCorpo(o, [4, 7.7, -2.1], [-4, 7.7, -2.1], A);
    o.tubo('aco', E, [0, 7.7, 0], [0, 8.7, 0], 1.7, 24, 1.5);

    // Casa de maquinas e lanca, viradas pro patio.
    const giro = Math.atan2(-13.5, -9.5), sen = Math.sin(giro), cos = Math.cos(giro);
    const g = (lado: number, y: number, frente: number): P3 => [lado * cos + frente * sen, y, -lado * sen + frente * cos];
    const casa = new THREE.Matrix4().makeRotationY(giro);
    const bloco = (m2: Materia, cor: number, w: number, h: number, d: number, lado: number, y: number, frente: number): void =>
      o.solido(m2, cor, new THREE.BoxGeometry(w, h, d, 2, 2, 3), casa.clone().setPosition(...g(lado, y + h / 2, frente)), Math.max(w, d) / 2.4);
    bloco('aco', A, 4, 2.9, 6.6, 0, 8.7, -1.9);
    bloco('aco', tom(A, 0.8), 4.1, 0.25, 6.7, 0, 11.6, -1.9);
    bloco('aco', E, 3.2, 1.7, 1.2, 0, 8.6, -5.4);
    bloco('vidro', 0x3b4c54, 1.5, 1.5, 1.5, 2.1, 9.3, 1.9);
    bloco('aco', A, 1.6, 0.16, 1.6, 2.1, 10.8, 1.9);
    bloco('aco', A, 1.6, 0.4, 1.6, 2.1, 8.95, 1.9);
    for (const k of [-0.55, 0, 0.55]) bloco('aco', A, 0.07, 1.5, 1.56, 2.1 + k * 1.36, 9.3, 1.9);
    this.corpo(-3, 8.7, -3, 3, 11.8, 3, DEVOLVE.guindaste);

    const pe = g(0, 9.4, 1.9), ponta = g(0, 28.5, 18.6);
    P.trelica(o, pe, ponta, 1.35, A, 1.5);
    const topo = g(0, 16.6, -2.6);
    for (const k of [-1.3, 1.3]) {
      o.viga('aco', A, g(k, 11.7, 0.6), topo, 0.2, 0.2);
      o.viga('aco', A, g(k, 11.7, -4.4), topo, 0.2, 0.2);
      o.tubo('aco', E, topo, [ponta[0] + k * 0.3 * cos, ponta[1], ponta[2] - k * 0.3 * sen], 0.035, 5);
    }
    this.helice(ponta, 12.4);
  }

  /** Uma helice de navio, de bronze, pendurada no gancho por cima do patio. */
  private helice(de: P3, y: number): void {
    const { o } = this, E = TINTA.acoEscuro, [x, , z] = de;
    for (const k of [-0.16, 0.16]) o.tubo('aco', E, [x + k, de[1], z], [x + k, y + 3.1, z], 0.03, 5);
    o.caixa('aco', TINTA.amarelo, x - 0.32, y + 2.4, z - 0.2, x + 0.32, y + 3.2, z + 0.2);
    o.solido('aco', E, new THREE.TorusGeometry(0.28, 0.075, 8, 14, 4.7), new THREE.Matrix4().makeRotationZ(0.8).setPosition(x, y + 2.1, z), 0.4);
    for (const k of [-0.5, 0.5]) o.tubo('aco', E, [x, y + 1.85, z], [x + k * 0.4, y + 0.3, z + k], 0.03, 5);
    const bronze = 0xc98f3e;
    const eixo: P3 = [0.32, 0.12, 0.94];
    const ponto = (k: number): P3 => [x + eixo[0] * k, y + eixo[1] * k, z + eixo[2] * k];
    o.tubo('aco', bronze, ponto(-0.55), ponto(0.55), 0.52, 16, 0.42, true);
    o.tubo('aco', bronze, ponto(0.55), ponto(0.95), 0.42, 16, 0.06);
    // Pa': larga no meio, torcida da raiz pra ponta.
    const w = new THREE.Vector3(...eixo).normalize();
    const a = new THREE.Vector3(0, 1, 0).cross(w).normalize(), b = new THREE.Vector3().crossVectors(w, a);
    for (let q = 0; q < 4; q++) {
      const g = (q * Math.PI) / 2 + 0.5;
      for (const frente of [true, false]) {
        const f = (u: number, v: number): P3 => {
          const raio = 0.4 + v * 1.95, larg = Math.sin(Math.min(1, 0.18 + v * 0.95) * Math.PI) ** 0.6 * 0.92 + 0.12;
          const s = (u - 0.5) * larg * 2, torce = 1.05 - v * 0.62;
          const ang = g + (s * Math.cos(torce)) / Math.max(raio, 0.6);
          const fundo = s * Math.sin(torce) + (frente ? 0.03 : -0.03) * (1 - Math.abs(u - 0.5) * 2);
          const p = new THREE.Vector3().addScaledVector(a, Math.cos(ang) * raio).addScaledVector(b, Math.sin(ang) * raio).addScaledVector(w, fundo);
          return [x + p.x, y + p.y, z + p.z];
        };
        o.folha('aco', () => bronze, 6, 7, frente ? f : (u, v) => f(1 - u, v));
      }
    }
  }

  // ------------------------------------------------------------------
  // hangar da area B, telhados e passarelas
  // ------------------------------------------------------------------

  private hangar(): void {
    const { o, s } = this;
    const x0 = X(32), x1 = X(44), z0 = Z(3), z1 = Z(15), beiral = ALTO.hangar, cume = 10.9;
    const mx = (x0 + x1) / 2, meia = (x1 - x0) / 2;
    const alt = (x: number): number => cume - ((cume - beiral) * Math.abs(x - mx)) / meia;
    // Vergas: a parede continua por cima das passagens.
    const verga = 5.3;
    for (const [a, b] of [[Z(5), Z(7)], [Z(10), Z(13)]] as const) {
      this.solido(x0 - 0.5, verga, a, x0, beiral, b, DEVOLVE.hangar);
      for (const [x, nx, z] of [[x0, 1, b], [x0 - 0.5, -1, a]] as const) {
        const f = new Fachada(o, x, z, nx, 0, b - a, beiral);
        f.painel('chapa', nx > 0 ? COR.zinco : COR.petroleo, 0, b - a, verga, beiral);
        f.sinal(TINTA.amarelo, 0, verga, b - a, 0.42, s.de('zebra', Math.min(1, (b - a) / 6)), 0.01);
      }
      o.painel('aco', TINTA.zarcao, [x0 - 0.5, verga, a], [1, 0, 0], [0, 0, 1], 0.5, b - a);
    }
    const xa = X(40), xb = X(43);
    this.solido(xa, verga, z1, xb, beiral, z1 + 0.5, DEVOLVE.hangar);
    for (const [z, nz, x] of [[z1 + 0.5, 1, xa], [z1, -1, xb]] as const) {
      const f = new Fachada(o, x, z, 0, nz, xb - xa, beiral);
      f.painel('chapa', nz > 0 ? COR.petroleo : COR.zinco, 0, xb - xa, verga, beiral);
      f.sinal(TINTA.amarelo, 0, verga, xb - xa, 0.42, s.de('zebra', 1), 0.01);
    }
    o.painel('aco', TINTA.zarcao, [xa, verga, z1], [1, 0, 0], [0, 0, 1], xb - xa, 0.5);
    // O canto sudeste, por tras do muro leste.
    o.painel('chapa', COR.zinco, [x1, ALTO.leste, z1], [-1, 0, 0], [0, 1, 0], x1 - xb, beiral - ALTO.leste);
    this.corpo(xb, ALTO.leste, z1, x1, beiral, z1 + 0.4, DEVOLVE.hangar);

    // Telha dos dois lados, com quatro clarabioias abertas: o sol entra por elas
    // e desenha faixa no chao, que e' o que da' vida a um lugar coberto.
    const claras = [[z0 + 2.6, z0 + 4.4], [z0 + 8.3, z0 + 10.1], [z0 + 14, z0 + 15.8], [z0 + 19.7, z0 + 21.5]] as const;
    const agua = (sinal: number): void => {
      const de = (k: number): P3 => [mx + sinal * meia * k, alt(mx + meia * k), 0];
      const d = de(1), t = de(0), l = Math.hypot(d[0] - t[0], d[1] - t[1]);
      const u: P3 = [(t[0] - d[0]) / l, (t[1] - d[1]) / l, 0];
      const faixa = (za: number, zb: number, k0: number, k1: number): void => {
        const p: P3 = [d[0] + u[0] * l * k0, d[1] + u[1] * l * k0, 0];
        // Forro (visto de dentro) e telha (vista de longe).
        const baixo: P3 = sinal > 0 ? [p[0], p[1], zb] : [p[0], p[1], za];
        o.painel('chapa', 0xc4c9c6, baixo, [0, 0, -sinal], u, zb - za, l * (k1 - k0), 2.4);
        o.painel('chapa', 0xa9b0ae, [p[0], p[1] + 0.12, sinal > 0 ? za : zb], [0, 0, sinal], u, zb - za, l * (k1 - k0), 6);
        const q0 = Math.min(p[0], p[0] + u[0] * l * (k1 - k0)), q1 = Math.max(p[0], p[0] + u[0] * l * (k1 - k0));
        // Em fatias, porque a conta da luz so' conhece caixa reta.
        for (let i = 0; i < 4; i++) {
          const a = q0 + ((q1 - q0) * i) / 4, b = q0 + ((q1 - q0) * (i + 1)) / 4;
          this.corpo(a, alt((a + b) / 2), za, b, alt((a + b) / 2) + 0.12, zb, [0.4, 0.41, 0.4]);
        }
      };
      let z = z0;
      for (const [a, b] of claras) {
        faixa(z, a, 0, 1);
        faixa(a, b, 0, 0.24);
        faixa(a, b, 0.8, 1);
        z = b;
      }
      faixa(z, z1, 0, 1);
    };
    agua(1);
    agua(-1);
    this.colisores.push(new AABB(new THREE.Vector3(x0, beiral, z0), new THREE.Vector3(x1, cume, z1), 'metal'));
    // Oitoes.
    for (const [z, nz] of [[z0, 1], [z1, -1]] as const) {
      const esq = nz > 0 ? x0 : x1, n = 12;
      for (let i = 0; i < n; i++) {
        const a = esq + nz * ((i * (x1 - x0)) / n), w = (x1 - x0) / n, h = alt(a + (nz * w) / 2) - beiral;
        o.painel('chapa', COR.zinco, [a, beiral, z], [nz, 0, 0], [0, 1, 0], w, h + 0.1, 4);
      }
    }

    // Tesouras de zarcao.
    const Q = TINTA.zarcao;
    for (let i = 0; i <= 4; i++) {
      const z = z0 + 0.35 + (i * (z1 - z0 - 0.7)) / 4, y = beiral - 0.15;
      o.viga('aco', Q, [x0, y, z], [x1, y, z], 0.16, 0.2);
      for (const lado of [-1, 1]) o.viga('aco', Q, [mx + lado * meia, y + 0.1, z], [mx, cume - 0.1, z], 0.16, 0.2);
      for (let k = -5; k <= 5; k++) {
        const x = mx + (k * meia) / 6, h = alt(x) - 0.12;
        o.viga('aco', Q, [x, y, z], [x, h, z], 0.08, 0.08, 9);
        if (k !== 0) o.viga('aco', Q, [x, h, z], [mx + ((k - Math.sign(k)) * meia) / 6, y, z], 0.08, 0.08, 9);
      }
    }
    for (const k of [-0.66, -0.33, 0, 0.33, 0.66]) o.viga('aco', Q, [mx + k * meia, alt(mx + k * meia) - 0.1, z0], [mx + k * meia, alt(mx + k * meia) - 0.1, z1], 0.1, 0.16, 6);

    // Ponte rolante, com o gancho recolhido.
    const zp = z0 + 14.9;
    for (const x of [x0 + 0.4, x1 - 0.4]) o.viga('aco', TINTA.amarelo, [x, 7.1, z0], [x, 7.1, z1], 0.3, 0.34, 6);
    for (const k of [-0.75, 0.75]) o.viga('aco', TINTA.amarelo, [x0 + 0.4, 7.55, zp + k], [x1 - 0.4, 7.55, zp + k], 0.24, 0.55, 6);
    o.caixa('aco', TINTA.amarelo, mx + 3.1, 7.75, zp - 0.9, mx + 4.9, 8.35, zp + 0.9);
    for (const k of [-0.15, 0.15]) o.tubo('aco', TINTA.acoEscuro, [mx + 4 + k, 7.7, zp], [mx + 4 + k, 6.2, zp], 0.025, 5);
    o.caixa('aco', TINTA.amarelo, mx + 3.75, 5.7, zp - 0.16, mx + 4.25, 6.25, zp + 0.16);
    o.solido('aco', TINTA.acoEscuro, new THREE.TorusGeometry(0.2, 0.055, 8, 14, 4.7), new THREE.Matrix4().makeRotationZ(0.8).setPosition(mx + 4, 5.45, zp), 0.4);

    // Refletores do telhado: e' a luz deles que enche o fundo do galpao.
    for (const x of [mx - 7, mx, mx + 7]) for (const z of [z0 + 6.4, z0 + 12, z0 + 17.8]) {
      o.tubo('aco', TINTA.acoEscuro, [x, 8.3, z], [x, 7.7, z], 0.02, 5);
      o.tubo('aco', 0x35534e, [x, 7.75, z], [x, 7.4, z], 0.12, 12, 0.36);
      o.tubo('lampada', 0xfff0d2, [x, 7.46, z], [x, 7.42, z], 0.3, 12, 0.3, true);
      this.lampadas.push({ x, y: 7.3, z, cor: new THREE.Color(1, 0.9, 0.72).multiplyScalar(26), alcance: 14 });
    }
    // Bandeira de sinal da area, no alto da parede do fundo.
    o.sinal(0xffffff, [mx - 1.7, 4.4, z0 + 0.11], [1, 0, 0], [0, 1, 0], 3.4, 2.58, s.de('bravo'));
  }

  private telhados(): void {
    const { o } = this;
    // Armazem: dente de serra, com o vidro virado pro sul.
    const serra = (x0: number, x1: number, z0: number, z1: number, h: number): void => {
      const n = Math.max(1, Math.round((z1 - z0) / 4.4)), p = (z1 - z0) / n;
      for (let i = 0; i < n; i++) {
        const a = z0 + i * p, b = a + p, l = Math.hypot(p, 2.1), y = h - 0.1;
        o.painel('chapa', 0x9a6a55, [x1, y, a], [-1, 0, 0], [0, 2.1 / l, p / l], x1 - x0, l, 4, false);
        o.painel('vidro', 0x3b4c54, [x0, y, b], [1, 0, 0], [0, 1, 0], x1 - x0, 2.1, 4);
        for (const [x, nx] of [[x1, 1], [x0, -1]] as const) {
          // Empena em triangulo: duas faixas bastam pra ler a silhueta.
          for (let k = 0; k < 4; k++) {
            const za = a + (p * k) / 4, zb = a + (p * (k + 1)) / 4, hh = 2.1 * ((k + 0.5) / 4);
            o.painel('tijolo', COR.tijolo, [x, y, nx > 0 ? zb : za], [0, 0, -nx], [0, 1, 0], zb - za, hh, 4);
          }
        }
        for (let x = x0; x <= x1 + 0.01; x += (x1 - x0) / Math.round((x1 - x0) / 2.2)) o.viga('aco', TINTA.acoEscuro, [x, y, b + 0.03], [x, y + 2.1, b + 0.03], 0.09, 0.06, 9);
      }
    };
    serra(-34, -4, 8, 24, ALTO.armazem);
    serra(-30, -4, -2, 4, ALTO.armazem);
    // Galpao: duas aguas baixas e uma fila de exaustores.
    const [gx0, gx1, gz0, gz1] = [4, 28, 0, 22];
    const mx = (gx0 + gx1) / 2, l = Math.hypot(12, 2.2);
    o.painel('chapa', 0x3f8f95, [gx1, ALTO.galpao, gz1], [0, 0, -1], [-12 / l, 2.2 / l, 0], gz1 - gz0, l, 6);
    o.painel('chapa', 0x3f8f95, [gx0, ALTO.galpao, gz0], [0, 0, 1], [12 / l, 2.2 / l, 0], gz1 - gz0, l, 6);
    for (let i = 0; i < 6; i++) for (const nz of [1, -1]) {
      const a = gx0 + i * 4, h = 2.2 * (1 - Math.abs(a + 2 - mx) / 12);
      o.painel('chapa', COR.petroleo, [nz > 0 ? a : a + 4, ALTO.galpao, nz > 0 ? gz1 : gz0], [nz, 0, 0], [0, 1, 0], 4, h, 4);
    }
    for (const z of [4, 9, 14, 19]) {
      o.tubo('aco', 0xaeb6b6, [mx, ALTO.galpao + 1.9, z], [mx, ALTO.galpao + 2.9, z], 0.42, 12);
      o.tubo('aco', 0xaeb6b6, [mx, ALTO.galpao + 2.9, z], [mx, ALTO.galpao + 3.5, z], 0.72, 12, 0.2, true);
    }
    // Caixa d'agua, antena e casa de maquinas nos telhados de tras.
    P.caixaDagua(o, -12, ALTO.oficina, -20);
    P.caixaDagua(o, -9.6, ALTO.oficina, -21.4);
    P.caixaDagua(o, 13, ALTO.anexo, -23);
    P.caixaDagua(o, -27.5, ALTO.bomba, -6, 1.15);
    for (const [x, z, h] of [[-14, -15, ALTO.oficina], [9, -22, ALTO.anexo], [12, -37, ALTO.escritorio]] as const) {
      o.tubo('aco', TINTA.acoEscuro, [x, h, z], [x, h + 3.4, z], 0.03, 5);
      for (let k = 0; k < 4; k++) o.tubo('aco', TINTA.acoEscuro, [x - 0.5 + k * 0.08, h + 2.4 + k * 0.25, z], [x + 0.5 - k * 0.08, h + 2.4 + k * 0.25, z], 0.015, 4);
    }
    // Torre d'agua com o nome, atras do escritorio.
    const t: P3 = [-1, 0, -47];
    for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) o.viga('aco', 0x8d9aa0, [t[0] + i * 2.6, 0, t[2] + k * 2.6], [t[0] + i * 1.7, 17, t[2] + k * 1.7], 0.26, 0.26, 9);
    for (const y of [5, 10, 15]) for (const [a, b] of [[[-1, 1], [1, 1]], [[1, 1], [1, -1]], [[-1, -1], [-1, 1]]] as const) {
      const w = 2.6 - (y / 17) * 0.9;
      o.viga('aco', 0x8d9aa0, [t[0] + a[0]! * w, y, t[2] + a[1]! * w], [t[0] + b[0]! * w, y, t[2] + b[1]! * w], 0.14, 0.14, 9);
      o.viga('aco', 0x8d9aa0, [t[0] + a[0]! * w, y, t[2] + a[1]! * w], [t[0] + b[0]! * (w + 0.26), y - 5, t[2] + b[1]! * (w + 0.26)], 0.07, 0.07, 9);
    }
    o.tubo('reboco', 0xf1ede2, [t[0], 17, t[2]], [t[0], 21.6, t[2]], 3.1, 28);
    o.tubo('reboco', 0xc5502c, [t[0], 17.6, t[2]], [t[0], 18.3, t[2]], 3.13, 28);
    o.tubo('reboco', 0xc5502c, [t[0], 21.6, t[2]], [t[0], 23.2, t[2]], 3.25, 28, 0.3, true);
    o.sinal(0x2a4f7d, [t[0] - 1.35, 18.55, t[2] + 3.1], [1, 0, 0], [0, 1, 0], 2.7, 2.7, this.s.de('disco'), 1);
  }

  private passarelas(): void {
    const { o, s } = this;
    // Esteira coberta por cima do MEIO, do armazem pro galpao.
    const [x0, x1, y0, y1, z0, z1] = [X(21), X(25), 5.5, 7.6, 13.4, 15.8];
    this.solido(x0, y0, z0, x1, y1, z1, this.de(0xc5762c));
    o.caixa('chapa', 0xd07a2c, x0, y0 + 0.2, z0, x1, y1, z1, 'lob', 2);
    o.painel('aco', TINTA.acoEscuro, [x0, y0, z0], [1, 0, 0], [0, 0, 1], x1 - x0, z1 - z0, 2);
    for (const z of [z0 - 0.05, z1 - 0.05]) {
      o.caixa('aco', tom(0xd07a2c, 0.6), x0, y0, z, x1, y0 + 0.25, z + 0.1);
      o.caixa('aco', tom(0xd07a2c, 0.6), x0, y1 - 0.15, z, x1, y1, z + 0.1);
    }
    const f = new Fachada(o, x0, z1, 0, 1, x1 - x0, 8), g = new Fachada(o, x1, z0, 0, -1, x1 - x0, 8);
    for (const p of [f, g]) for (let k = 0; k < 4; k++) p.caixa('vidro', 0x3b4c54, 0.5 + k * 1.9, 1.8 + k * 1.9, 6.35, 7.05, 0, 0.04);
    for (const x of [x0 + 0.1, x1 - 0.1]) for (const z of [z0 + 0.2, z1 - 0.2]) o.viga('aco', TINTA.acoEscuro, [x, 4.3, z], [x + (x < 0 ? 1.3 : -1.3), y0, z], 0.12, 0.12);

    // Canos da casa de bombas pro navio, por cima do LONGO.
    const yc = 5.25, zc = -6;
    for (const [k, cor, raio] of [[-0.55, 0x2f7d55, 0.17], [0, 0xc9c6bb, 0.22], [0.55, TINTA.amarelo, 0.13]] as const) {
      o.tubo('aco', cor, [X(2), yc + 0.35, zc + k], [X(8), yc + 0.35, zc + k], raio, 10);
      o.tubo('aco', cor, [X(8), yc + 0.35, zc + k], [X(8), ALTO.bomba, zc + k], raio, 10);
    }
    P.trelica(o, [X(2), yc - 0.35, zc], [X(8), yc - 0.35, zc], 0.75, 0x55666a, 0.9);
    this.colisores.push(new AABB(new THREE.Vector3(X(2), yc - 0.8, zc - 0.8), new THREE.Vector3(X(8), yc + 0.6, zc + 0.8), 'metal'));

    // Prancha de embarque: do bloco da doca pro conves.
    P.trelica(o, [X(3) - 0.6, 5.6, 6], [X(2) - 0.5, CONVES + 0.4, 6], 1.1, 0xd8d3c6, 1);
    P.guardaCorpo(o, [X(2), ALTO.doca, 7.9], [X(3), ALTO.doca, 7.9], TINTA.amarelo);
    P.guardaCorpo(o, [X(3) - 0.1, ALTO.doca, 7.9], [X(3) - 0.1, ALTO.doca, 4.1], TINTA.amarelo);

    // Portico de placa na boca do patio: pra que lado fica cada area.
    const zp = Z(14) - 0.6;
    P.trelica(o, [X(21), 5.6, zp], [X(25), 5.6, zp], 0.55, 0x55666a, 0.8);
    for (const [x, nome] of [[-3.1, 'irA'], [0.7, 'irB']] as const) {
      o.sinal(0xffffff, [x, 5, zp + 0.36], [1, 0, 0], [0, 1, 0], 2.4, 1.2, s.de(nome));
      o.caixa('aco', 0x8d9aa0, x - 0.05, 4.95, zp + 0.28, x + 2.45, 6.25, zp + 0.355);
    }
    // E na saida do cais, onde o ataque se decide.
    o.sinal(0xffffff, [-23.6, 4.05, 26.115], [1, 0, 0], [0, 1, 0], 2.4, 1.2, s.de('irA'));
    o.sinal(0xffffff, [18.8, 4.4, 22.13], [1, 0, 0], [0, 1, 0], 2.4, 1.2, s.de('irB'));
    // Bandeira ALFA no muro do fundo da area A.
    o.sinal(0xffffff, [-35.4, 0.8, -35.99], [1, 0, 0], [0, 1, 0], 2.9, 2.2, s.de('alfa'));

    // Varal de lampada no DEPOSITO e no cais.
    const fio = (a: P3, b: P3, n: number, barriga: number): void => {
      let antes = a;
      for (let i = 1; i <= n; i++) {
        const k = i / n, p: P3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * barriga, a[2] + (b[2] - a[2]) * k];
        o.tubo('aco', 0x17191b, antes, p, 0.012, 4);
        if (i < n) {
          o.tubo('lampada', 0xffb765, [p[0], p[1] - 0.05, p[2]], [p[0], p[1] - 0.17, p[2]], 0.05, 7, 0.035, true);
          this.lampadas.push({ x: p[0], y: p[1] - 0.2, z: p[2], cor: new THREE.Color(1, 0.62, 0.28).multiplyScalar(2.4), alcance: 6 });
        }
        antes = p;
      }
    };
    const era = o.miudo;
    o.miudo = true;
    fio([-4, 5.8, 9.4], [4, 6.6, 10.6], 7, 0.7);
    fio([4, 6.2, 19.2], [-4, 5.8, 20.6], 7, 0.7);
    fio([-34, 5.6, 13], [-42, 7.2, 15], 7, 0.7);
    fio([-34, 5.6, 21], [-42, 7.2, 19.5], 7, 0.7);
    o.miudo = era;
  }

  // ------------------------------------------------------------------
  // cais e fundo
  // ------------------------------------------------------------------

  private cais(): void {
    const { o, s } = this, z = BEIRA, xa = X(2), xb = X(30);
    // Meio-fio com zebra, parede do cais e agua embaixo.
    o.caixa('concreto', 0xe6dfd2, xa, 0, z - 0.45, xb, 0.26, z + 0.3, 'b', 2);
    for (let x = xa; x < xb; x += 4) o.sinal(TINTA.amarelo, [x, 0.26, z + 0.25], [1, 0, 0], [0, 0, -1], 4, 0.45, s.de('zebra'));
    o.painel('concreto', 0xb9b2a6, [xa, -3, z + 0.3], [1, 0, 0], [0, 1, 0], X(46) - xa, 3, 4);
    this.colisores.push(new AABB(new THREE.Vector3(xa, 0, z - 0.45), new THREE.Vector3(xb, 0.26, z + 0.3)));
    this.corpo(xa, -3, z - 4, X(46), -0.02, z + 0.3, [0.3, 0.28, 0.25]);
    for (const x of [-38, -29, -20, -11, -2, 7]) P.cabeco(o, x, z - 0.05, 0.26);
    // Corrente entre os cabecos.
    const antes = o.miudo;
    o.miudo = true;
    for (const x of [-38, -29, -20, -11, -2]) {
      let de: P3 = [x, 0.72, z - 0.05];
      for (let i = 1; i <= 8; i++) {
        const k = i / 8, p: P3 = [x + 9 * k, 0.72 - Math.sin(k * Math.PI) * 0.34, z - 0.05];
        o.tubo('aco', 0x3b4046, de, p, 0.022, 5);
        de = p;
      }
    }
    for (let x = -36; x < 14; x += 6.5) P.pneu(o, [x, -0.75, z + 0.42], 0.5);
    o.miudo = antes;
    // Postes na beira, com a luz virada pro patio.
    for (const x of [-33.5, -15.5, 2.5]) P.poste(o, this.lampadas, x, z + 0.1, 0, -1, 6.6);
    // Cabo de amarra do navio.
    for (const [a, b] of [[[X(2) - 0.6, CONVES + 0.6, 41], [-38, 0.7, z - 0.05]], [[X(2) - 2.5, CONVES + 1, 48], [-29, 0.7, z - 0.05]]] as [P3, P3][]) {
      let de = a;
      for (let i = 1; i <= 9; i++) {
        const k = i / 9, p: P3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k - Math.sin(k * Math.PI) * 1.1, a[2] + (b[2] - a[2]) * k];
        o.tubo('aco', 0xcfc2a0, de, p, 0.05, 6);
        de = p;
      }
    }

    // Fila de conteineres que fecha o lado leste do cais.
    const cores = [COR.conteineres[1], COR.conteineres[2], COR.conteineres[3], COR.conteineres[0], COR.conteineres[7]];
    for (let i = 0; i < 5; i++) {
      P.conteiner(o, s, X(30) + i * 4.02, 0, z - 2, X(30) + i * 4.02 + 3.96, 2.6, z, cores[i]!, this.r);
      if (i > 0) {
        o.caixa('chapa', cores[(i + 2) % 5]!, X(30) + i * 4.02, 2.62, z - 1.95, X(30) + i * 4.02 + 3.96, 5.2, z - 0.05, 'b', 2);
        this.solido(X(30) + i * 4.02, 2.6, z - 2, X(30) + i * 4.02 + 3.96, 5.2, z, this.de(cores[(i + 2) % 5]!));
      }
    }

    this.rebocador(-4, 40.5);
    this.farol(74, 150);
  }

  /** Rebocador atracado: um barco inteiro perto do olho vale mais que dez no horizonte. */
  private rebocador(x: number, z: number): void {
    const { o } = this;
    const casco = (cor: number, y0: number, y1: number): void => {
      for (const lado of [1, -1]) {
        const f = (u: number, v: number): P3 => {
          const k = v * (y1 - y0) + y0, abre = 1 + (k + 1.7) * 0.07;
          const w = u < 0.62 ? 1 - (0.62 - u) ** 2 * 0.35 : Math.sqrt(Math.max(0, 1 - ((u - 0.62) / 0.38) ** 2.2));
          return [x - 7 + u * 14.5, k + (u > 0.55 ? (u - 0.55) ** 2 * 5 * v : 0), z + lado * 2.5 * abre * w];
        };
        o.folha('casco', () => cor, 14, 2, lado > 0 ? f : (u, v) => f(1 - u, v));
      }
      o.painel('casco', cor, [x - 7, y0, z - 2.18 * (1 + (y0 + 1.7) * 0.07)], [0, 0, 1], [0, 1, 0], 4.36 * (1 + (y0 + 1.7) * 0.07), y1 - y0);
    };
    casco(0x8f2f26, -2.2, -1.2);
    casco(0x1f5a6e, -1.2, 0.5);
    casco(0xeee8da, 0.5, 0.75);
    o.caixa('aco', 0x8a5a45, x - 6.9, -0.1, z - 2.2, x + 2.4, 0, z + 2.2, 'b');
    // Casaria e ponte.
    o.caixa('reboco', 0xf1ede2, x - 2.4, 0, z - 1.6, x + 2.6, 2.3, z + 1.6, 'b');
    o.caixa('reboco', 0xf1ede2, x - 0.9, 2.3, z - 1.35, x + 2, 4.3, z + 1.35, 'b');
    o.caixa('vidro', 0x2b3a44, x - 0.94, 3.15, z - 1.39, x + 2.04, 3.95, z + 1.39);
    for (const [k, w] of [[-0.95, 0.1], [0.05, 0.1], [1.05, 0.1], [1.95, 0.1]] as const) o.caixa('aco', 0xf1ede2, x + k, 3.1, z - 1.42, x + k + w, 4, z + 1.42);
    o.caixa('aco', 0xd9542b, x - 1.2, 4.3, z - 1.65, x + 2.3, 4.46, z + 1.65);
    o.tubo('aco', 0xd9542b, [x - 1.7, 2.3, z], [x - 1.8, 5.2, z], 0.5, 14, 0.46);
    o.tubo('aco', 0x17191b, [x - 1.8, 5.2, z], [x - 1.83, 5.7, z], 0.46, 14, 0.46, true);
    o.tubo('aco', 0xe9d9b0, [x + 0.6, 4.4, z], [x + 0.6, 8, z], 0.06, 7, 0.03);
    for (const k of [-0.55, 0, 0.55]) o.tubo('aco', 0xe9d9b0, [x + 0.6, 6.6 + k, z - 0.6 + Math.abs(k)], [x + 0.6, 6.6 + k, z + 0.6 - Math.abs(k)], 0.025, 5);
    for (let k = -5.5; k < 5; k += 1.6) P.pneu(o, [x + k, 0, z - 2.62], 0.42);
    for (let k = -6; k < -2.6; k += 1.1) P.tambor(o, x + k, 0, z + 1.2, k < -4.5 ? 0x2c6496 : 0xc5502c);
  }

  /** Quebra-mar com farol: da' escala ao mar aberto. */
  private farol(x: number, z: number): void {
    const { o, r } = this;
    for (let i = 0; i < 46; i++) {
      const g = new THREE.DodecahedronGeometry(2.4 + r() * 2.2, 0);
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6));
      o.solido('concreto', tom(0x9b8f80, 0.7 + r() * 0.5), g, m.setPosition(x - 4 + i * 2.6 + r() * 2, -2.2 + r() * 1.2, z + (r() - 0.5) * 6 + i * 0.5), 1.4);
    }
    const y = [1.5, 5, 8.5, 12, 15.5, 19];
    for (let i = 0; i < 5; i++) o.tubo('reboco', i % 2 ? 0xc9321f : 0xf1ede2, [x, y[i]!, z], [x, y[i + 1]!, z], 2.5 - i * 0.2, 20, 2.3 - i * 0.2);
    o.tubo('aco', 0x2b2e31, [x, 19, z], [x, 19.4, z], 2.1, 20, 2.1, true);
    o.tubo('vidro', 0xb9c6c4, [x, 19.4, z], [x, 21.4, z], 1.1, 14);
    o.tubo('lampada', 0xffe2a0, [x, 20, z], [x, 21, z], 0.4, 10, 0.4, true);
    o.tubo('aco', 0xc9321f, [x, 21.4, z], [x, 22.9, z], 1.5, 18, 0.1, true);
  }

  /** Muro leste e, por tras dele, a pilha de conteineres do porto. */
  private leste(): void {
    const { o, s, r } = this, H = ALTO.leste;
    for (const [x, z, nx, nz, l] of [[X(43), Z(15), -1, 0, 16], [X(40), Z(23), -1, 0, 24], [X(43), Z(23), 0, -1, 6], [X(44), Z(15), 0, -1, 2]] as const) {
      const f = new Fachada(o, x, z, nx, nz, l, H);
      f.painel('concreto', TINTA.concreto, 0, l, 0, H);
      f.painel('reboco', 0xe6b93f, 0, l, 0.3, 1.25, 0.008);
      f.caixa('concreto', 0xf2ece0, 0, l, H - 0.18, H, 0, 0.1);
      f.caixa('concreto', 0xcfc8bc, 0, l, 0, 0.3, 0, 0.05);
      const bordas = this.pedreiro.vaos(f, 4, (m, _w, i) => {
        if (l > 8 && i % 3 === 1) f.sinal(0xf0eadc, m - 1.3, 1.6, 2.6, 0.85, s.de('cais'), 0.006);
        if (l > 8 && i % 3 === 2) P.luminaria(f, this.lampadas, m, 2.8);
      });
      for (const b of bordas) f.caixa('concreto', 0xe6dfd2, Math.max(0, b - 0.18), Math.min(l, b + 0.18), 0, H - 0.18, 0, 0.09);
      const antes = o.miudo;
      o.miudo = true;
      for (const b of bordas) f.tubo('aco', 0x55666a, [Math.min(b + 0.02, l), H, -0.12], [Math.min(b + 0.02, l), H + 0.75, -0.02], 0.025, 5);
      for (const y of [0.25, 0.48, 0.7]) f.tubo('aco', 0x70787a, [0, H + y, -0.1 + y * 0.1], [l, H + y, -0.1 + y * 0.1], 0.011, 4);
      o.miudo = antes;
    }
    // Pilhas: 6 m de comprido, 2.6 de alto, encostadas no muro.
    const pilha = (x0: number, z0: number, n: number): void => {
      for (let k = 0; k < n; k++) {
        const cor = COR.conteineres[Math.floor(r() * COR.conteineres.length)]!, y = k * 2.62;
        if (y + 2.6 < H) continue;
        P.conteiner(o, s, x0, y, z0, x0 + 2.45, y + 2.6, z0 + 6.05, cor, r);
      }
      this.solido(x0, H, z0, x0 + 2.45, n * 2.62, z0 + 6.05, this.de(0x8c5a4a));
    };
    [3, 2, 4, 3].forEach((n, i) => pilha(X(40) + 0.6 + (i % 2) * 0.2, 6.4 + i * 6.3, n));
    [4, 3, 3, 4].forEach((n, i) => pilha(X(40) + 3.5, 7.6 + i * 6.3, n));
    [2, 3].forEach((n, i) => pilha(X(43) + 0.7, -9.2 + i * 6.4, n));
  }

  // ------------------------------------------------------------------
  // o chao
  // ------------------------------------------------------------------

  private chao(): void {
    const { o, s, mapa } = this;
    const cor = (c: number, r: number): number => {
      if (r >= 3 && r <= 14 && c >= 32) return 0xf4f6f8;                  // hangar: piso queimado
      if (r >= 31) return 0xfff6e8;                                       // cais
      if (c <= 7 && r >= 11) return 0x8f9296;                             // longo: asfalto
      if (c >= 37 && r >= 15) return 0x9a9c9e;                            // corredor
      if (c >= 21 && c <= 24 && r >= 19) return 0xc9c4bb;                 // meio
      return 0xf0ebe2;
    };
    for (let r = 0; r < mapa.length; r++) for (let c = 0; c < mapa[0]!.length; c++) {
      if (mapa[r]![c] === '#') continue;
      o.painel('piso', cor(c, r), [X(c), 0, Z(r + 1)], [1, 0, 0], [0, 0, -1], 2, 2, 1);
    }
    // Faixa de chao atras do meio-fio.
    o.painel('piso', 0xfff6e8, [X(2), 0, BEIRA + 0.1], [1, 0, 0], [0, 0, -1], X(30) - X(2), 0.1, 2);

    const deitado = (corDaTinta: number, x: number, z: number, w: number, h: number, nome: string, giro = 0, k = 1): void => {
      const u: P3 = [Math.cos(giro), 0, Math.sin(giro)], v: P3 = [u[2], 0, -u[0]];
      o.sinal(corDaTinta, [x - (u[0] * w) / 2 - (v[0] * h) / 2, 0, z - (u[2] * w) / 2 - (v[2] * h) / 2], u, v, w, h, s.de(nome, k), 2);
    };
    const AM = 0xe0ab2a, BR = 0xe6e0d2;
    // Areas: moldura zebrada e a letra.
    for (const [nome, x0, z0, x1, z1] of [['A', X(3), Z(4), X(10), Z(11)], ['B', X(35), Z(6), X(42), Z(12)]] as const) {
      const w = x1 - x0, d = z1 - z0, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      // Em pedacos do tamanho da folha: esticada, a listra vira losango de 2 m.
      const p = w / Math.round(w / 3.5), q = d / Math.round(d / 3.5);
      for (let a = x0 + p / 2; a < x1; a += p) for (const z of [z0 + 0.22, z1 - 0.22]) deitado(AM, a, z, p, 0.44, 'zebra');
      for (let a = z0 + q / 2; a < z1; a += q) for (const x of [x0 + 0.22, x1 - 0.22]) deitado(AM, x, a, q, 0.44, 'zebra', Math.PI / 2);
      deitado(BR, nome === 'A' ? mx - 3.6 : mx - 3.4, nome === 'A' ? mz + 3.4 : mz + 3, 4.6, 4.6, nome);
    }
    // Trilhos do guindaste, do cais ate' o patio.
    const antes = o.miudo;
    o.miudo = true;
    for (const x of [-2.62, 2.62]) {
      o.caixa('aco', 0x6f5a4c, x - 0.04, 0, Z(13), x + 0.04, 0.018, BEIRA - 0.5, 'b', 3);
      o.painel('aco', 0x2c2a28, [x - 0.12, 0.006, BEIRA - 0.5], [1, 0, 0], [0, 0, -1], 0.24, BEIRA - 0.5 - Z(13), 3);
    }
    o.miudo = antes;
    // Faixas de borda das vias e setas.
    for (const [x, z, l, g] of [[X(8) - 0.5, 0, 24, 1], [X(2) + 0.45, 15, 38, 1], [X(37) + 0.4, 11, 20, 1], [X(40) - 0.4, 14, 14, 1], [-3.6, 13, 22, 1], [3.6, 13, 22, 1], [-14, 25.2, 24, 0]] as const) {
      for (let k = 0; k < l; k += 4) {
        if (g) deitado(BR, x, z - l / 2 + k + 2, 3.96, 0.13, 'linha', Math.PI / 2);
        else deitado(BR, x - l / 2 + k + 2, z, 3.96, 0.13, 'linha');
      }
    }
    for (const [x, z, g] of [[-37, 20, 1], [-37, -8, 1], [33.6, 14, 1], [33.6, -4, 1], [0, 20, 1], [-24, 30, 2], [24, 27, 0]] as const) deitado(BR, x, z, 1.5, 1.5, 'seta', g === 1 ? -Math.PI / 2 : g === 2 ? Math.PI : 0);
    deitado(BR, -1, 28.4, 7.4, 2.4, 'cais');
    deitado(BR, -11, -7.5, 5, 5, 'disco');
    // Grelha de agua, tampa e mancha.
    for (const [x, z, l, g] of [[-31.2, 17, 16, 1], [29.2, 12, 16, 1], [0, 25, 7, 0], [-13, -3, 12, 0], [10, -17, 12, 0]] as const) {
      for (let k = 0; k < l; k += 3.4) deitado(0xffffff, x + (g ? 0 : k - l / 2), z + (g ? k - l / 2 : 0), 3.4, 0.48, 'grelha', g ? Math.PI / 2 : 0);
    }
    for (const [x, z] of [[-36, 2], [1.4, 8], [36, -6], [-20, -20], [-8, 30], [14, -28]] as const) deitado(0xffffff, x, z, 0.8, 0.8, 'bueiro');
    const m = sorteador(77);
    for (let i = 0; i < 120; i++) {
      const c = 2 + Math.floor(m() * 42), r = 2 + Math.floor(m() * 35);
      if (!'.ATBD'.includes(mapa[r]![c]!)) continue;
      const w = 0.9 + m() * 2.4;
      deitado(0xffffff, X(c) + 1, Z(r) + 1, w, w * (0.7 + m() * 0.5), i % 3 ? 'umido' : 'oleo', m() * 6);
    }
  }
}

/** O que cada vao mostra, da esquerda pra direita de quem olha a parede. */
const VAOS: Record<string, readonly string[]> = {
  'armazem:n:-2': ['portao', 'porta', 'portao', 'cega'],
  'armazem:o:-34': ['janela', 'portao', 'janela', 'porta'],
  'armazem:o:-30': ['cega'],
  'armazem:n:4': ['porta'],
  'armazem:s:26': ['janela', 'portao', 'porta', 'janela'],
  'armazem:s:24': ['janela', 'portao'],
  'armazem:l:-4': ['janela', 'porta', 'janela', 'cega', 'janela'],
  'galpao:o:4': ['liso', 'portao', 'porta', 'venezi', 'portao'],
  'galpao:s:22': ['placa', 'liso', 'portao'],
  'galpao:s:24': ['porta', 'liso'],
  'galpao:l:28': ['portao', 'venezi', 'placa', 'porta'],
  'galpao:l:34': ['porta', 'liso'],
  'galpao:n:-14': ['portao', 'placa', 'porta'],
  'galpao:n:-10': ['venezi', 'portao', 'liso'],
  'hangar:s:-34': ['liso', 'venezi', 'liso', 'portao', 'porta'],
  'hangar:o:42': ['portao', 'liso', 'venezi', 'portao', 'liso'],
  'oficina:o:-18': ['janela', 'portao', 'janela', 'porta'],
  'oficina:l:-4': ['janela', 'cega', 'portao', 'janela'],
  'oficina:s:-10': ['portao', 'janela', 'porta'],
  'oficina:s:-34': ['janela', 'cega'],
  'oficina:n:-30': ['porta', 'janela'],
  'escritorio:s:-36': ['casa', 'casa', 'entrada', 'entrada', 'casa', 'casa'],
  'escritorio:s:-30': ['casa', 'porta', 'casa', 'casa'],
  'anexo:s:-20': ['casa', 'porta', 'casa', 'casa', 'casa'],
};
