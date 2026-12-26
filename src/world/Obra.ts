import * as THREE from 'three';
import type { Cozinha } from './luz';
import type { NomeDaSuperficie } from './receitas';

/** Do que a peca e' feita. As tres ultimas nao saem do forno de texturas. */
export type Materia = NomeDaSuperficie | 'vidro' | 'lampada' | 'sinal';
export type P3 = readonly [number, number, number];
/** Recorte da folha de sinais: canto e tamanho, de 0 a 1. */
export type Recorte = readonly [number, number, number, number];

interface Balde { pos: number[]; nor: number[]; uv: number[]; cor: number[]; idx: number[] }

const soma = (a: P3, b: P3, k: number): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const vezes = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unitario = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Eixos (horizontal, vertical) de cada face de caixa, de frente pra quem olha. */
const FACES: Record<string, [P3, P3]> = {
  l: [[0, 0, -1], [0, 1, 0]],  // leste, +X
  o: [[0, 0, 1], [0, 1, 0]],   // oeste, -X
  s: [[1, 0, 0], [0, 1, 0]],   // sul, +Z
  n: [[-1, 0, 0], [0, 1, 0]],  // norte, -Z
  c: [[1, 0, 0], [0, 0, -1]],  // cima
  b: [[1, 0, 0], [0, 0, 1]],   // baixo
};

const _cor = new THREE.Color();
const _v = new THREE.Vector3();

/** Tres numeros por vertice viram quatro bytes, com `w` no lugar do que falta. */
function quatro<T extends Int8Array | Uint8Array>(de: number[], Tipo: new (n: number) => T, escala: number, w: number): T {
  const out = new Tipo((de.length / 3) * 4);
  for (let i = 0, j = 0; i < de.length; i += 3, j += 4) {
    for (let k = 0; k < 3; k++) out[j + k] = Math.round(Math.max(-1, Math.min(1, de[i + k]!)) * escala);
    out[j + 3] = w;
  }
  return out;
}

/**
 * Canteiro de obra: recebe pecas soltas e entrega UMA malha por material.
 *
 * O mapa vestido tem uns milhares de pecas (tubo, janela, viga, parafuso de
 * porta). Desenhadas uma a uma seriam milhares de chamadas; fundidas, sao doze.
 * A cor vai no vertice e a textura e' medida em metros do mundo, entao tijolo e
 * nervura continuam de uma peca pra vizinha sem emenda.
 */
export class Obra {
  private readonly baldes = new Map<string, Balde>();
  /**
   * Ligado, as proximas pecas sao miudeza: nao projetam sombra (o mapa de sombra
   * tem uns 3 cm por texel, nao as veria) e recebem luz com menos raios.
   */
  miudo = false;

  constructor(private readonly metros: (m: Materia) => number) {}

  private balde(m: Materia): Balde {
    const chave = `${m}${this.miudo ? '|miudo' : ''}`;
    let b = this.baldes.get(chave);
    if (!b) this.baldes.set(chave, b = { pos: [], nor: [], uv: [], cor: [], idx: [] });
    return b;
  }

  private vertice(b: Balde, p: P3, n: P3, u: number, v: number, cor: number): void {
    _cor.set(cor);
    b.pos.push(p[0], p[1], p[2]);
    b.nor.push(n[0], n[1], n[2]);
    b.uv.push(u, v);
    b.cor.push(_cor.r, _cor.g, _cor.b);
  }

  /**
   * Retangulo a partir do canto `o`, andando `lu` em `u` e `lv` em `v`; a frente
   * e' `u` x `v`. E' repartido a cada `passo` metros, pra luz do vertice ter onde
   * mudar. `vira` deita a textura: nervura de chapa num telhado, tabua em pe'.
   */
  painel(m: Materia, cor: number, o: P3, u: P3, v: P3, lu: number, lv: number, passo = 1.6, vira = false): void {
    const b = this.balde(m);
    const n = cruz(u, v), k = 1 / this.metros(m);
    const nu = Math.max(1, Math.round(lu / passo)), nv = Math.max(1, Math.round(lv / passo));
    const base = b.pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = soma(soma(o, u, (lu * i) / nu), v, (lv * j) / nv);
      const s = vezes(p, u) * k, t = vezes(p, v) * k;
      this.vertice(b, p, n, vira ? t : s, vira ? -s : t, cor);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, c = a + nu + 1;
      b.idx.push(a, a + 1, c + 1, a, c + 1, c);
    }
  }

  /** Desenho da folha de sinais num retangulo, um dedo a` frente da superficie. */
  sinal(cor: number, o: P3, u: P3, v: P3, lu: number, lv: number, r: Recorte, passo = 4): void {
    const b = this.balde('sinal');
    const n = cruz(u, v);
    const nu = Math.max(1, Math.round(lu / passo)), nv = Math.max(1, Math.round(lv / passo));
    const base = b.pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = soma(soma(soma(o, u, (lu * i) / nu), v, (lv * j) / nv), n, 0.012);
      this.vertice(b, p, n, r[0] + (r[2] * i) / nu, r[1] + (r[3] * j) / nv, cor);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, c = a + nu + 1;
      b.idx.push(a, a + 1, c + 1, a, c + 1, c);
    }
  }

  /** Caixa entre dois cantos. `sem` lista as faces que ninguem ve' (l o s n c b). */
  caixa(m: Materia, cor: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    sem = '', passo = 1.6, vira = false): void {
    const lx = x1 - x0, ly = y1 - y0, lz = z1 - z0;
    const canto: Record<string, [P3, number, number]> = {
      l: [[x1, y0, z1], lz, ly], o: [[x0, y0, z0], lz, ly],
      s: [[x0, y0, z1], lx, ly], n: [[x1, y0, z0], lx, ly],
      c: [[x0, y1, z1], lx, lz], b: [[x0, y0, z0], lx, lz],
    };
    for (const f in FACES) {
      if (sem.includes(f)) continue;
      const [u, v] = FACES[f]!, [o, lu, lv] = canto[f]!;
      this.painel(m, cor, o, u, v, lu, lv, passo, vira);
    }
  }

  /** Barra de secao retangular de `a` ate' `b`: trelica, escora, corrimao. */
  viga(m: Materia, cor: number, a: P3, b: P3, larg: number, alt: number, passo = 3): void {
    const d: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d), w = unitario(d);
    const s = unitario(cruz(Math.abs(w[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0], w));
    const t = cruz(w, s);
    const menos = (v: P3): P3 => [-v[0], -v[1], -v[2]];
    const canto = (i: number, j: number): P3 => soma(soma(a, s, (i * larg) / 2), t, (j * alt) / 2);
    this.painel(m, cor, canto(1, -1), w, t, l, alt, passo);
    this.painel(m, cor, canto(-1, 1), w, menos(t), l, alt, passo);
    this.painel(m, cor, canto(-1, -1), w, s, l, larg, passo);
    this.painel(m, cor, canto(1, 1), w, menos(s), l, larg, passo);
    this.painel(m, cor, soma(canto(-1, -1), w, l), s, t, larg, alt, passo);
    this.painel(m, cor, canto(1, -1), menos(s), t, larg, alt, passo);
  }

  /** Cano, corda ou poste redondo de `a` ate' `b`. */
  tubo(m: Materia, cor: number, a: P3, b: P3, raio: number, lados = 8, raioFim = raio, tampas = false): void {
    const bd = this.balde(m), k = 1 / this.metros(m);
    const d: P3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...d), w = unitario(d);
    const s = unitario(cruz(Math.abs(w[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0], w)), t = cruz(w, s);
    const partes = Math.max(1, Math.round(l / 3));
    const base = bd.pos.length / 3;
    const anel = (i: number): P3 => {
      const g = (i / lados) * Math.PI * 2, c = Math.cos(g), e = Math.sin(g);
      return [s[0] * c + t[0] * e, s[1] * c + t[1] * e, s[2] * c + t[2] * e];
    };
    for (let j = 0; j <= partes; j++) for (let i = 0; i <= lados; i++) {
      const n = anel(i), f = j / partes;
      this.vertice(bd, soma(soma(a, w, l * f), n, raio + (raioFim - raio) * f), n,
        (i / lados) * Math.PI * 2 * raio * k, l * f * k, cor);
    }
    for (let j = 0; j < partes; j++) for (let i = 0; i < lados; i++) {
      const p = base + j * (lados + 1) + i, q = p + lados + 1;
      bd.idx.push(p, p + 1, q + 1, p, q + 1, q);
    }
    if (!tampas) return;
    for (const [centro, n, r] of [[b, w, raioFim], [a, [-w[0], -w[1], -w[2]] as P3, raio]] as const) {
      const meio = bd.pos.length / 3;
      this.vertice(bd, centro, n, 0, 0, cor);
      for (let i = 0; i <= lados; i++) {
        const q = anel(i);
        this.vertice(bd, soma(centro, q, r), n, vezes(q, s) * r * k, vezes(q, t) * r * k, cor);
      }
      for (let i = 1; i <= lados; i++) bd.idx.push(meio, n === w ? meio + i : meio + i + 1, n === w ? meio + i + 1 : meio + i);
    }
  }

  /** Qualquer geometria pronta do three, posta no lugar por uma matriz. */
  solido(m: Materia, cor: number, geo: THREE.BufferGeometry, em: THREE.Matrix4, escalaUv = 1): void {
    const b = this.balde(m), base = b.pos.length / 3;
    const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal'), uv = geo.getAttribute('uv');
    const giro = new THREE.Matrix3().getNormalMatrix(em);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(em);
      const p: P3 = [_v.x, _v.y, _v.z];
      _v.fromBufferAttribute(nor, i).applyMatrix3(giro).normalize();
      this.vertice(b, p, [_v.x, _v.y, _v.z], uv ? uv.getX(i) * escalaUv : 0, uv ? uv.getY(i) * escalaUv : 0, cor);
    }
    const idx = geo.getIndex();
    if (idx) for (let i = 0; i < idx.count; i++) b.idx.push(base + idx.getX(i));
    else for (let i = 0; i < pos.count; i++) b.idx.push(base + i);
    geo.dispose();
  }

  /** Superficie curva dada por uma funcao de (0..1, 0..1): costado, lona, duna. */
  folha(m: Materia, cor: (u: number, v: number) => number, nu: number, nv: number, f: (u: number, v: number) => P3): void {
    const b = this.balde(m), base = b.pos.length / 3, k = 1 / this.metros(m);
    for (let j = 0; j <= nv; j++) {
      let s = 0;
      for (let i = 0; i <= nu; i++) {
        const u = i / nu, v = j / nv, p = f(u, v), e = 0.002;
        const n = unitario(cruz(soma(f(Math.min(u + e, 1), v), f(Math.max(u - e, 0), v), -1), soma(f(u, Math.min(v + e, 1)), f(u, Math.max(v - e, 0)), -1)));
        if (i > 0) { const q = f((i - 1) / nu, v); s += Math.hypot(p[0] - q[0], p[2] - q[2]); }
        this.vertice(b, p, n, s * k, p[1] * k, cor(u, v));
      }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, c = a + nu + 1;
      b.idx.push(a, a + 1, c + 1, a, c + 1, c);
    }
  }

  /** Fecha a obra: uma geometria por material, ja' com a luz assada. */
  entregar(cozinha: Cozinha, outra?: Cozinha): { materia: Materia; geo: THREE.BufferGeometry; miudo: boolean }[] {
    const out: { materia: Materia; geo: THREE.BufferGeometry; miudo: boolean }[] = [];
    for (const [chave, b] of this.baldes) {
      const [materia, miudo] = chave.split('|') as [Materia, string?];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      // Quatro bytes por atributo, mesmo usando tres: fora do alinhamento, parte
      // das placas converte o buffer inteiro na CPU.
      geo.setAttribute('normal', new THREE.BufferAttribute(quatro(b.nor, Int8Array, 127, 0), 4, true));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      geo.setAttribute('color', new THREE.BufferAttribute(quatro(b.cor, Uint8Array, 255, 255), 4, true));
      geo.setIndex(b.idx);
      if (materia !== 'lampada') {
        geo.setAttribute('luz', cozinha.assar(geo, miudo ? 20 : 48, miudo ? 2 : 16));
        if (outra) geo.userData.luz2 = outra.assar(geo, miudo ? 20 : 48, miudo ? 2 : 16);
      }
      out.push({ materia, geo, miudo: !!miudo });
    }
    this.baldes.clear();
    return out;
  }
}

/**
 * Uma parede vista de frente: `s` anda pra direita, `y` pra cima, `d` pra fora.
 * Porta, janela e cano sao escritos uma vez e servem pra qualquer lado do predio.
 */
export class Fachada {
  readonly u: P3;
  readonly n: P3;
  /** (x, z) e' o canto esquerdo de quem olha a parede de frente. */
  constructor(readonly obra: Obra, readonly x: number, readonly z: number, nx: number, nz: number, readonly comp: number, readonly alto: number) {
    this.n = [nx, 0, nz];
    this.u = [nz, 0, -nx];
  }

  ponto(s: number, y: number, d: number): P3 {
    return [this.x + this.u[0] * s + this.n[0] * d, y, this.z + this.u[2] * s + this.n[2] * d];
  }

  caixa(m: Materia, cor: number, s0: number, s1: number, y0: number, y1: number, d0: number, d1: number, vira = false): void {
    const a = this.ponto(s0, y0, d0), b = this.ponto(s1, y1, d1);
    // A face encostada na parede ninguem ve'.
    const costas = this.n[0] > 0 ? 'o' : this.n[0] < 0 ? 'l' : this.n[2] > 0 ? 'n' : 's';
    this.obra.caixa(m, cor, Math.min(a[0], b[0]), y0, Math.min(a[2], b[2]), Math.max(a[0], b[0]), y1, Math.max(a[2], b[2]),
      costas + (y0 <= 0.001 ? 'b' : ''), 1.6, vira);
  }

  painel(m: Materia, cor: number, s0: number, s1: number, y0: number, y1: number, d = 0, passo = 1.6, vira = false): void {
    this.obra.painel(m, cor, this.ponto(s0, y0, d), this.u, [0, 1, 0], s1 - s0, y1 - y0, passo, vira);
  }

  tubo(m: Materia, cor: number, a: P3, b: P3, raio: number, lados = 8): void {
    this.obra.tubo(m, cor, this.ponto(...a), this.ponto(...b), raio, lados);
  }

  sinal(cor: number, s0: number, y0: number, lu: number, lv: number, r: Recorte, d = 0): void {
    this.obra.sinal(cor, this.ponto(s0, y0, d), this.u, [0, 1, 0], lu, lv, r);
  }
}

/** Sorteio com semente: o mapa sai igual em todo carregamento. */
export function sorteador(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A mesma cor, mais clara ou mais escura. */
export function tom(cor: number, k: number): number {
  return _cor.set(cor).multiplyScalar(k).getHex();
}
