import * as THREE from 'three';

/**
 * A luz que nao vem direto do sol: a do ceu, a que rebate das paredes e a das
 * lampadas. Calculada UMA vez, na tela de carregamento, e guardada no vertice.
 *
 * E' o que separa um patio ao sol de um bloco pintado. Com uma luz ambiente
 * igual pra todo lado, o fundo de um beco recebe tanta claridade quanto o meio do
 * patio, e a sombra inteira vira uma cor chapada. Aqui cada ponto solta raios em
 * volta: o que escapa ve' o ceu, o que bate numa parede volta com a cor dela.
 * E' por isso que o chao ao lado do casco vermelho fica avermelhado.
 *
 * O sol continua sendo a luz de verdade, com sombra ao vivo: personagem em
 * movimento precisa dela. So' o que nao muda entra no forno.
 */

/**
 * De onde vem o sol. UM lugar so': a luz direcional, o disco no ceu, o
 * environment map e o rebatido calculado aqui leem daqui.
 */
export const SUN_DIR = new THREE.Vector3(30, 36, 22).normalize();
/** Luz do sol numa superficie de frente pra ele. */
export const SOL = { cor: 0xfff0da, forca: 4.7 } as const;
/** Ceu claro: o que cada direcao manda, do horizonte pro alto. */
const CEU = { baixo: [0.74, 0.73, 0.7], alto: [0.43, 0.51, 0.62] } as const;
/** Palpite do que chega no ponto rebatido alem do sol: os rebatidos seguintes. */
const RESTO = 0.75;

/** Teto da luz guardada: 8 bits por canal, em raiz, pra sobrar degrau na sombra. */
const TETO = 6;

export interface Corpo {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
  /** Quanto de cada cor a superficie devolve (linear). */
  cor: { r: number; g: number; b: number };
}

/** Luz de luminaria: entra no calculo e nao custa nada no jogo. */
export interface Lampada { x: number; y: number; z: number; cor: THREE.Color; alcance: number }

const CELULA = 2;

/** De quanto em quanto o ponto se afasta da face, em metros, procurando ar livre. */
const PRA_FORA = [0.04, 0.24, 0.7];

/** Pra que lado a face olha: de cima, dos lados (a media dos quatro) e de baixo. */
const FACES = [
  [[0, 1, 0]],
  [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]],
  [[0, -1, 0]],
] as const;

/** Raios contra as caixas do mapa, com uma grade no chao pra nao testar todas. */
export class Tracador {
  private readonly caixas: Float32Array;
  private readonly inicio: Int32Array;
  private readonly itens: Int32Array;
  readonly cols: number;
  readonly rows: number;
  private readonly teto: number;
  /** Do ultimo `perto`: qual caixa (-1 = chao) e a normal dela. */
  qual = -1;
  nx = 0; ny = 0; nz = 0;

  constructor(readonly corpos: readonly Corpo[], readonly halfX: number, readonly halfZ: number) {
    const n = corpos.length;
    this.caixas = new Float32Array(n * 6);
    this.cols = Math.ceil((halfX * 2) / CELULA);
    this.rows = Math.ceil((halfZ * 2) / CELULA);
    const listas: number[][] = Array.from({ length: this.cols * this.rows }, () => []);
    let teto = 0;
    corpos.forEach((c, i) => {
      this.caixas.set([c.min.x, c.min.y, c.min.z, c.max.x, c.max.y, c.max.z], i * 6);
      teto = Math.max(teto, c.max.y);
      const c0 = Math.max(0, Math.floor((c.min.x + halfX) / CELULA)), c1 = Math.min(this.cols - 1, Math.floor((c.max.x + halfX - 1e-4) / CELULA));
      const r0 = Math.max(0, Math.floor((c.min.z + halfZ) / CELULA)), r1 = Math.min(this.rows - 1, Math.floor((c.max.z + halfZ - 1e-4) / CELULA));
      for (let r = r0; r <= r1; r++) for (let k = c0; k <= c1; k++) listas[r * this.cols + k]!.push(i);
    });
    this.teto = teto;
    this.inicio = new Int32Array(listas.length + 1);
    this.itens = new Int32Array(listas.reduce((s, l) => s + l.length, 0));
    let p = 0;
    listas.forEach((l, i) => { this.inicio[i] = p; for (const v of l) this.itens[p++] = v; });
    this.inicio[listas.length] = p;
  }

  /** Dentro de alguma caixa? */
  dentro(x: number, y: number, z: number): boolean {
    const c = Math.floor((x + this.halfX) / CELULA), r = Math.floor((z + this.halfZ) / CELULA);
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return false;
    const b = this.caixas, k = r * this.cols + c;
    for (let i = this.inicio[k]!; i < this.inicio[k + 1]!; i++) {
      const j = this.itens[i]! * 6;
      if (x > b[j]! && y > b[j + 1]! && z > b[j + 2]! && x < b[j + 3]! && y < b[j + 4]! && z < b[j + 5]!) return true;
    }
    return false;
  }

  /**
   * Distancia ate' o primeiro obstaculo, ou Infinity. Com `qualquer`, para no
   * primeiro que aparecer: pro sol so' interessa se ha' alguma coisa no caminho.
   */
  raio(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max = 1e9, qualquer = false): number {
    const b = this.caixas;
    let limite = max;
    if (dy > 1e-6) limite = Math.min(limite, (this.teto - oy) / dy);
    let chao = Infinity;
    if (dy < -1e-6) { chao = oy / -dy; if (chao < limite) limite = chao; }

    let c = Math.floor((ox + this.halfX) / CELULA), r = Math.floor((oz + this.halfZ) / CELULA);
    const sc = dx > 0 ? 1 : -1, sr = dz > 0 ? 1 : -1;
    const ix = Math.abs(dx) > 1e-9 ? 1 / dx : 1e18, iy = Math.abs(dy) > 1e-9 ? 1 / dy : 1e18, iz = Math.abs(dz) > 1e-9 ? 1 / dz : 1e18;
    let tc = ((c + (dx > 0 ? 1 : 0)) * CELULA - this.halfX - ox) * ix;
    let tr = ((r + (dz > 0 ? 1 : 0)) * CELULA - this.halfZ - oz) * iz;
    const pc = Math.abs(CELULA * ix), pr = Math.abs(CELULA * iz);
    let entrou = 0, melhor = Infinity, eixo = 0;
    this.qual = -1;
    while (entrou <= limite) {
      const sai = Math.min(tc, tr);
      if (c >= 0 && r >= 0 && c < this.cols && r < this.rows) {
        const k = r * this.cols + c;
        for (let i = this.inicio[k]!; i < this.inicio[k + 1]!; i++) {
          const q = this.itens[i]!, j = q * 6;
          const x1 = (b[j]! - ox) * ix, x2 = (b[j + 3]! - ox) * ix;
          const y1 = (b[j + 1]! - oy) * iy, y2 = (b[j + 4]! - oy) * iy;
          const z1 = (b[j + 2]! - oz) * iz, z2 = (b[j + 5]! - oz) * iz;
          const ax = x1 < x2 ? x1 : x2, ay = y1 < y2 ? y1 : y2, az = z1 < z2 ? z1 : z2;
          const t0 = Math.max(ax, ay, az);
          if (t0 < 0 || t0 >= melhor || t0 > limite) continue;
          const t1 = Math.min(x1 > x2 ? x1 : x2, y1 > y2 ? y1 : y2, z1 > z2 ? z1 : z2);
          if (t0 > t1) continue;
          if (qualquer) return t0;
          melhor = t0; this.qual = q; eixo = t0 === ax ? 0 : t0 === ay ? 1 : 2;
        }
        if (melhor <= sai) break;
      } else if ((c < 0 && dx <= 0) || (r < 0 && dz <= 0) || (c >= this.cols && dx >= 0) || (r >= this.rows && dz >= 0)) break;
      entrou = sai;
      if (tc < tr) { c += sc; tc += pc; } else { r += sr; tr += pr; }
    }
    this.nx = this.ny = this.nz = 0;
    if (melhor < Infinity) {
      if (eixo === 0) this.nx = -Math.sign(dx); else if (eixo === 1) this.ny = -Math.sign(dy); else this.nz = -Math.sign(dz);
      return melhor;
    }
    if (chao <= limite) { this.ny = 1; return chao; }
    return Infinity;
  }

  /** O ponto esta' ao sol? */
  aoSol(x: number, y: number, z: number): boolean {
    return this.raio(x, y, z, SUN_DIR.x, SUN_DIR.y, SUN_DIR.z, 1e9, true) === Infinity;
  }
}

/** Direcoes com peso de cosseno em volta de uma normal, as mesmas pra todo ponto. */
interface Leque { dir: Float32Array; ceu: Float32Array }

/** O que um ponto recebe: cor da luz e quanto do ceu ele enxerga. */
interface Recebe { r: number; g: number; b: number; ceu: number }

export class Cozinha {
  private leques = new Map<string, Leque>();
  private readonly sol: THREE.Color;
  private readonly chao: { r: number; g: number; b: number };
  /** O que as lampadas mandam em cada celula, virado pra cima, pros lados e pra baixo. */
  private readonly acesas: Float32Array;

  constructor(readonly tr: Tracador, private readonly lampadas: readonly Lampada[], corDoChao: THREE.Color) {
    this.sol = new THREE.Color(SOL.cor).multiplyScalar(SOL.forca);
    this.chao = corDoChao;
    this.acesas = this.acender();
  }

  /**
   * Lampada tambem rebate. Sem isto, toda face virada pra longe dos refletores do
   * galpao ficava no piso do calculo, e um caixote no meio da area B saia preto.
   * Uma conta por celula basta: e' luz que chega ao outro lado ja' espalhada.
   */
  private acender(): Float32Array {
    const { cols, rows, halfX, halfZ } = this.tr;
    const mapa = new Float32Array(cols * rows * 9);
    const tapada: number[] = [];
    const o = { r: 0, g: 0, b: 0 };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = -halfX + (c + 0.5) * CELULA, z = -halfZ + (r + 0.5) * CELULA;
      if (!this.lampadas.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < p.alcance ** 2)) continue;
      const y = this.tr.dentro(x, 1.1, z) ? 1.9 : 1.1;
      if (this.tr.dentro(x, y, z)) { tapada.push(r * cols + c); continue; }
      FACES.forEach((lados, f) => {
        o.r = o.g = o.b = 0;
        for (const [nx, ny, nz] of lados) this.dasLampadas(x, y, z, nx, ny, nz, o);
        mapa.set([o.r / lados.length, o.g / lados.length, o.b / lados.length], ((r * cols + c) * 3 + f) * 3);
      });
    }
    // Celula tomada por uma pilha herda de quem encosta nela: o tampo do engradado
    // de baixo tambem esta' aceso.
    const muro = new Set(tapada);
    for (const k of tapada) {
      const vizinhas = [k - 1, k + 1, k - cols, k + cols].filter((v) => v >= 0 && v < cols * rows && !muro.has(v));
      for (let i = 0; i < 9 && vizinhas.length; i++) mapa[k * 9 + i] = vizinhas.reduce((s, v) => s + mapa[v * 9 + i]!, 0) / vizinhas.length;
    }
    return mapa;
  }

  /** Soma em `out` a luz direta das lampadas que este ponto enxerga. */
  private dasLampadas(x: number, y: number, z: number, nx: number, ny: number, nz: number, out: { r: number; g: number; b: number }): void {
    for (const p of this.lampadas) {
      const dx = p.x - x, dy = p.y - y, dz = p.z - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > p.alcance * p.alcance) continue;
      const d = Math.sqrt(d2);
      const cos = (dx * nx + dy * ny + dz * nz) / d;
      if (cos <= 0 || this.tr.raio(x, y, z, dx / d, dy / d, dz / d, d - 0.3, true) !== Infinity) continue;
      const some = Math.max(0, 1 - (d2 / (p.alcance * p.alcance)) ** 2);
      const k = (cos * some * some) / (d2 + 0.6);
      out.r += p.cor.r * k; out.g += p.cor.g * k; out.b += p.cor.b * k;
    }
  }

  private leque(nx: number, ny: number, nz: number, n: number): Leque {
    const chave = `${nx.toFixed(2)},${ny.toFixed(2)},${nz.toFixed(2)},${n}`;
    let l = this.leques.get(chave);
    if (l) return l;
    const N = new THREE.Vector3(nx, ny, nz);
    const T = new THREE.Vector3(Math.abs(ny) > 0.9 ? 1 : 0, Math.abs(ny) > 0.9 ? 0 : 1, 0).cross(N).normalize();
    const B = new THREE.Vector3().crossVectors(N, T);
    l = { dir: new Float32Array(n * 3), ceu: new Float32Array(n * 3) };
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, a = i * 2.399963;
      const s = Math.sqrt(u), c = Math.sqrt(1 - u);
      const x = T.x * Math.cos(a) * s + B.x * Math.sin(a) * s + N.x * c;
      const y = T.y * Math.cos(a) * s + B.y * Math.sin(a) * s + N.y * c;
      const z = T.z * Math.cos(a) * s + B.z * Math.sin(a) * s + N.z * c;
      l.dir.set([x, y, z], i * 3);
      const alto = 1 - Math.exp(-2.6 * Math.max(y, 0));
      for (let k = 0; k < 3; k++) l.ceu[i * 3 + k] = Math.PI * (CEU.baixo[k]! + (CEU.alto[k]! - CEU.baixo[k]!) * alto);
    }
    this.leques.set(chave, l);
    return l;
  }

  /** A luz que chega num ponto com esta normal, em `n` raios. */
  ponto(x: number, y: number, z: number, nx: number, ny: number, nz: number, n: number, out: Recebe): Recebe {
    const { tr, sol, acesas } = this;
    const l = this.leque(nx, ny, nz, n);
    let r = 0, g = 0, b = 0, ceu = 0;
    for (let i = 0; i < n * 3; i += 3) {
      const dx = l.dir[i]!, dy = l.dir[i + 1]!, dz = l.dir[i + 2]!;
      const t = tr.raio(x, y, z, dx, dy, dz);
      if (t === Infinity) {
        // Fora do mapa e abaixo do horizonte ainda ha' chao e mar: meio ceu.
        const k = dy > 0 ? 1 : 0.35;
        r += l.ceu[i]! * k; g += l.ceu[i + 1]! * k; b += l.ceu[i + 2]! * k;
        ceu += k;
        continue;
      }
      const hx = tr.nx, hy = tr.ny, hz = tr.nz;
      const cor = tr.qual < 0 ? this.chao : tr.corpos[tr.qual]!.cor;
      const px = x + dx * t, py = y + dy * t, pz = z + dz * t;
      const cosseno = hx * SUN_DIR.x + hy * SUN_DIR.y + hz * SUN_DIR.z;
      let luz = 0;
      if (cosseno > 0 && tr.aoSol(px + hx * 0.02, py + hy * 0.02, pz + hz * 0.02)) luz = cosseno;
      // A face pertence a celula da frente dela; o alto do telhado nao ve' lampada.
      const c = Math.floor((px + hx * 0.6 + tr.halfX) / CELULA), f = Math.floor((pz + hz * 0.6 + tr.halfZ) / CELULA);
      const k = py < 6 && c >= 0 && f >= 0 && c < tr.cols && f < tr.rows ? ((f * tr.cols + c) * 3 + (hy > 0 ? 0 : hy < 0 ? 2 : 1)) * 3 : -1;
      r += cor.r * (sol.r * luz + RESTO + (k < 0 ? 0 : acesas[k]!));
      g += cor.g * (sol.g * luz + RESTO + (k < 0 ? 0 : acesas[k + 1]!));
      b += cor.b * (sol.b * luz + RESTO + (k < 0 ? 0 : acesas[k + 2]!));
    }
    out.r = r / n; out.g = g / n; out.b = b / n; out.ceu = ceu / n;
    this.dasLampadas(x, y, z, nx, ny, nz, out);
    return out;
  }

  /**
   * Poe o atributo `luz` numa geometria. Vertice que nasce dentro de outra peca
   * (o pe' do muro atras do conteiner) nao tem o que ver: fica com a media dos
   * vizinhos de triangulo, senao o preto dele escorre pelo muro.
   *
   * Vertices no mesmo lugar e virados pro mesmo lado dividem a conta. `grao` e'
   * quantos lugares ha' num metro: o parafuso de uma porta nao precisa de luz
   * propria, e com grao 2 os milhares de miudezas custam menos que uma parede.
   * So' quem enxerga reparte: o preto de um vertice enterrado passava pras ripas de
   * fora, e a quina do engradado saia com um risco preto.
   */
  assar(geo: THREE.BufferGeometry, raios: number, grao: number): THREE.BufferAttribute {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
    const n = pos.count;
    const luz = new Uint8Array(n * 4);
    const cego: number[] = [];
    const feitos = new Map<number, number>();
    const o: Recebe = { r: 0, g: 0, b: 0, ceu: 0 };
    for (let i = 0; i < n; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
      const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);
      const chave = Math.round((px + 260) * grao) + Math.round((pz + 260) * grao) * 8320 + Math.round((py + 8) * grao) * 8320 * 8320
        + ((Math.round(nx * 2) + 2) * 25 + (Math.round(ny * 2) + 2) * 5 + Math.round(nz * 2) + 2) * 8320 * 8320 * 1024;
      const ja = feitos.get(chave);
      if (ja !== undefined) {
        for (let k = 0; k < 4; k++) luz[i * 4 + k] = luz[ja * 4 + k]!;
        continue;
      }
      // A caixa do calculo e' mais gorda que a peca desenhada: anda pra fora ate' sair.
      let x = 0, y = 0, z = 0, preso = true;
      for (const d of PRA_FORA) {
        x = px + nx * d; y = Math.max(py + ny * d, 0.03); z = pz + nz * d;
        if (!(preso = this.tr.dentro(x, y, z))) break;
      }
      if (preso) { cego.push(i); continue; }
      feitos.set(chave, i);
      this.ponto(x, y, z, nx, ny, nz, raios, o);
      guardar(luz, i, o);
    }
    if (cego.length) this.emprestar(geo, luz, cego);
    return new THREE.BufferAttribute(luz, 4, true);
  }

  private emprestar(geo: THREE.BufferGeometry, luz: Uint8Array, cego: number[]): void {
    const idx = geo.getIndex();
    if (!idx) return;
    const falta = new Set(cego);
    for (let volta = 0; volta < 3 && falta.size; volta++) {
      const soma = new Map<number, number[]>();
      for (let t = 0; t < idx.count; t += 3) {
        const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
        for (const a of v) {
          if (!falta.has(a)) continue;
          for (const c of v) {
            if (falta.has(c)) continue;
            const s = soma.get(a) ?? [0, 0, 0, 0, 0];
            for (let k = 0; k < 4; k++) s[k]! += luz[c * 4 + k]!;
            s[4]!++;
            soma.set(a, s);
          }
        }
      }
      for (const [a, s] of soma) {
        for (let k = 0; k < 4; k++) luz[a * 4 + k] = s[k]! / s[4]!;
        falta.delete(a);
      }
    }
  }

  /**
   * A carta de luz: o que recebe quem anda pelo mapa, num ponto a cada 2 m, a
   * 1,1 m do chao. Tres faixas empilhadas: de cima, dos lados e de baixo.
   */
  carta(): CartaDeLuz {
    const { cols, rows, halfX: hx, halfZ: hz } = this.tr;
    const dados = new Uint8Array(cols * rows * 3 * 4);
    const livre = new Uint8Array(cols * rows);
    const o: Recebe = { r: 0, g: 0, b: 0, ceu: 0 };
    const m: Recebe = { r: 0, g: 0, b: 0, ceu: 0 };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = -hx + (c + 0.5) * CELULA, z = -hz + (r + 0.5) * CELULA;
      const y = this.tr.dentro(x, 1.1, z) ? 1.9 : 1.1;
      if (this.tr.dentro(x, y, z)) continue;
      const k = r * cols + c;
      livre[k] = 1;
      guardar(dados, k, this.ponto(x, y, z, 0, 1, 0, 40, o));
      m.r = m.g = m.b = m.ceu = 0;
      for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        this.ponto(x, y, z, nx, 0, nz, 24, o);
        m.r += o.r / 4; m.g += o.g / 4; m.b += o.b / 4; m.ceu += o.ceu / 4;
      }
      guardar(dados, cols * rows + k, m);
      guardar(dados, cols * rows * 2 + k, this.ponto(x, y, z, 0, -1, 0, 24, o));
    }
    // Celula de muro herda dos vizinhos: a interpolacao na beira passa por ela.
    for (let volta = 0; volta < 2; volta++) {
      const antes = livre.slice();
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const k = r * cols + c;
        if (antes[k]) continue;
        const s = new Float32Array(12);
        let n = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const rr = r + j, cc = c + i;
          if (rr < 0 || cc < 0 || rr >= rows || cc >= cols || !antes[rr * cols + cc]) continue;
          n++;
          for (let f = 0; f < 3; f++) for (let q = 0; q < 4; q++) s[f * 4 + q]! += dados[(f * cols * rows + rr * cols + cc) * 4 + q]!;
        }
        if (!n) continue;
        livre[k] = 1;
        for (let f = 0; f < 3; f++) for (let q = 0; q < 4; q++) dados[(f * cols * rows + k) * 4 + q] = s[f * 4 + q]! / n;
      }
    }
    return new CartaDeLuz(dados, cols, rows, hx, hz);
  }
}

function guardar(em: Uint8Array, i: number, v: Recebe): void {
  em[i * 4] = Math.min(255, Math.sqrt(Math.max(v.r, 0) / TETO) * 255);
  em[i * 4 + 1] = Math.min(255, Math.sqrt(Math.max(v.g, 0) / TETO) * 255);
  em[i * 4 + 2] = Math.min(255, Math.sqrt(Math.max(v.b, 0) / TETO) * 255);
  em[i * 4 + 3] = Math.max(1, Math.min(255, v.ceu * 255));
}

export class CartaDeLuz {
  readonly textura: THREE.DataTexture;

  constructor(private readonly dados: Uint8Array, private readonly cols: number, private readonly rows: number,
    readonly halfX: number, readonly halfZ: number) {
    this.textura = new THREE.DataTexture(dados as Uint8Array<ArrayBuffer>, cols, rows * 3, THREE.RGBAFormat);
    this.textura.minFilter = this.textura.magFilter = THREE.LinearFilter;
    this.textura.needsUpdate = true;
  }

  /** Luz num ponto do chao, na conta do processador: e' o que ilumina a arma na mao. */
  em(x: number, z: number, faixa: 0 | 1 | 2, out: THREE.Color): number {
    const u = THREE.MathUtils.clamp((x + this.halfX) / CELULA - 0.5, 0, this.cols - 1);
    const v = THREE.MathUtils.clamp((z + this.halfZ) / CELULA - 0.5, 0, this.rows - 1);
    const c = Math.min(Math.floor(u), this.cols - 2), r = Math.min(Math.floor(v), this.rows - 2);
    const fu = u - c, fv = v - r;
    let R = 0, G = 0, B = 0, A = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const w = (i ? fu : 1 - fu) * (j ? fv : 1 - fv);
      const k = (faixa * this.cols * this.rows + (r + j) * this.cols + c + i) * 4;
      R += (this.dados[k]! / 255) ** 2 * TETO * w;
      G += (this.dados[k + 1]! / 255) ** 2 * TETO * w;
      B += (this.dados[k + 2]! / 255) ** 2 * TETO * w;
      A += (this.dados[k + 3]! / 255) * w;
    }
    out.setRGB(R, G, B);
    return A;
  }

  dispose(): void { this.textura.dispose(); }
}

// ------------------------------------------------------------------
// materiais
// ------------------------------------------------------------------

/**
 * Troca a luz ambiente do three pela calculada, nos dois tipos de peca. O relevo
 * do mapa de normal some numa luz que e' igual pra toda a face; na sombra ela vem
 * de cima, entao quina virada pro alto clareia e a virada pro chao escurece.
 */
const trocarAmbiente = (fragmento: string, ler: string, cima = 'viewMatrix[ 1 ].xyz'): string => fragmento
  .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin
    .replace('vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', `
      vec4 lugar = ${ler};
      float quina = dot( normal - nonPerturbedNormal, ${cima} );
      vec3 irradiance = lugar.rgb * clamp( 1.0 + 0.6 * quina, 0.45, 1.5 );`)
    .replace('irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );', ''))
  .replace('#include <lights_fragment_maps>', `
    #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
      // Onde nao se ve' o ceu ele nao reflete: o brilho vira a luz do lugar.
      radiance += mix( lugar.rgb * RECIPROCAL_PI, getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ),
        smoothstep( 0.05, 0.75, lugar.a ) );
    #endif`);

/** `PINTADO`: o que ha' por baixo, mais a camada de tinta vezes a cor da peca. */
const COR_DA_PECA = `
  #ifdef PINTADO
    diffuseColor.rgb = diffuse * ( sampledDiffuseColor.rgb + sampledDiffuseColor.a * vColor.rgb );
  #else
    #include <color_fragment>
  #endif`;

/** Peca do cenario: a luz vem do vertice (atributo `luz`, posto pela `Cozinha`). */
export function luzNoVertice<T extends THREE.MeshStandardMaterial>(m: T): T {
  m.onBeforeCompile = (s) => {
    s.vertexShader = `attribute vec4 luz;\nvarying vec4 vLuz;\n${s.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>\n\tvLuz = vec4( luz.rgb * luz.rgb * ${TETO.toFixed(1)}, luz.a );`)}`;
    s.fragmentShader = `varying vec4 vLuz;\n${trocarAmbiente(s.fragmentShader, 'vLuz')}`.replace('#include <color_fragment>', COR_DA_PECA);
  };
  m.customProgramCacheKey = () => 'luz-no-vertice';
  m.userData.luz = true;
  return m;
}

/** A carta em uso: os materiais de quem se mexe leem todos daqui. */
const CARTA = {
  tCarta: { value: null as THREE.Texture | null },
  uCarta: { value: new THREE.Vector4() },
  uFaixas: { value: 1 },
};

let cartaEmUso: CartaDeLuz | null = null;

export function usarCarta(c: CartaDeLuz): void {
  cartaEmUso = c;
  CARTA.tCarta.value = c.textura;
  CARTA.uCarta.value.set(c.halfX, c.halfZ, 1 / (c.halfX * 2), 1 / (c.halfZ * 2));
  CARTA.uFaixas.value = c.textura.image.height / 3;
}

/**
 * A luz que um grao de po' com albedo 1 devolve ali, na conta do processador:
 * fumaca e poeira nao tem normal, entao recebem a media do que vem de cima e dos
 * lados. `sol`: ele chega ate' o ponto?
 */
export function luzDoPo(x: number, z: number, sol: boolean, out: THREE.Color): THREE.Color {
  if (cartaEmUso) {
    cartaEmUso.em(x, z, 0, out);
    cartaEmUso.em(x, z, 1, _cor);
    out.lerp(_cor, 0.6);
  } else out.setScalar(1.3);
  if (sol) out.add(_cor.setHex(SOL.cor).multiplyScalar(SOL.forca * 0.55));
  return out.multiplyScalar(1 / Math.PI);
}

/**
 * Quem se mexe: bots, armas no chao, granadas. A luz vem da carta, pelo lugar.
 * `remendo` mexe no shader antes; `chave` separa os programas.
 */
export function luzDoLugar<T extends THREE.MeshStandardMaterial>(m: T, chave = '', remendo?: (s: Remendo) => void): T {
  if (m.userData.luz) return m;
  m.onBeforeCompile = (s) => {
    remendo?.(s);
    Object.assign(s.uniforms, CARTA);
    s.fragmentShader = `
      uniform sampler2D tCarta;
      uniform vec4 uCarta;
      uniform float uFaixas;
      vec4 faixaDeLuz( vec2 uv, float f ) {
        vec4 c = texture2D( tCarta, vec2( uv.x, ( clamp( uv.y, 0.5 / uFaixas, 1.0 - 0.5 / uFaixas ) + f ) / 3.0 ) );
        return vec4( c.rgb * c.rgb * ${TETO.toFixed(1)}, c.a );
      }
      vec4 cartaDeLuz( vec3 p, vec3 n ) {
        vec2 uv = ( p.xz + uCarta.xy ) * uCarta.zw;
        float h = n.y * n.y;
        return mix( faixaDeLuz( uv, 1.0 ), faixaDeLuz( uv, n.y > 0.0 ? 0.0 : 2.0 ), h );
      }
      ${trocarAmbiente(s.fragmentShader, `cartaDeLuz(
        ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz,
        ( vec4( normal, 0.0 ) * viewMatrix ).xyz )`)}`;
  };
  m.customProgramCacheKey = () => `luz-do-lugar${chave}`;
  m.userData.luz = true;
  return m;
}

/** Copia de um material ja' com a luz do lugar: `clone` leva a marca mas nao o remendo. */
export function clonarComLuz(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const c = m.clone();
  c.userData.luz = false;
  return luzDoLugar(c);
}

/**
 * A luz de onde o jogador esta', pra cena da arma. Ela vive no espaco da camera,
 * entao le' tres faixas prontas em vez do lugar no mundo, e gira a normal de volta.
 */
const NA_MAO = {
  // Um patio aberto, ate' a primeira carta: e' o que `scratchpad/empunhadura.html` mostra.
  uCima: { value: new THREE.Vector4(1.42, 1.58, 1.83, 0.92) },
  uLados: { value: new THREE.Vector4(1.06, 1.02, 0.98, 0.29) },
  uBaixo: { value: new THREE.Vector4(1.18, 1, 0.76, 0) },
  uGiro: { value: new THREE.Matrix3() },
};
const _cor = new THREE.Color();
const _giro = new THREE.Matrix4();

/** Uma vez por quadro: a luz do ponto (x, z) e pra onde a camera esta' virada. */
export function iluminarMao(x: number, z: number, camera: THREE.Quaternion): void {
  const c = cartaEmUso;
  if (!c) return;
  ([NA_MAO.uCima, NA_MAO.uLados, NA_MAO.uBaixo] as const).forEach((u, faixa) => {
    const ceu = c.em(x, z, faixa as 0 | 1 | 2, _cor);
    u.value.set(_cor.r, _cor.g, _cor.b, ceu);
  });
  NA_MAO.uGiro.value.setFromMatrix4(_giro.makeRotationFromQuaternion(camera));
}

/** Quanto de ceu se ve' do chao em (x, z), de 0 a 1. O som usa a mesma conta: teto e' eco. */
export const ceuVisto = (x: number, z: number): number => cartaEmUso?.em(x, z, 0, _cor) ?? 1;

type Remendo = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Arma e bracos na tela. `remendo` mexe no shader antes; `chave` separa os programas. */
export function luzNaMao<T extends THREE.MeshStandardMaterial>(m: T, chave = '', remendo?: (s: Remendo) => void): T {
  m.onBeforeCompile = (s) => {
    remendo?.(s);
    Object.assign(s.uniforms, NA_MAO);
    s.fragmentShader = `
      uniform vec4 uCima, uLados, uBaixo;
      uniform mat3 uGiro;
      vec4 luzNaMao( vec3 n ) {
        float y = dot( vec3( uGiro[ 0 ].y, uGiro[ 1 ].y, uGiro[ 2 ].y ), n );
        return mix( uLados, y > 0.0 ? uCima : uBaixo, y * y );
      }
      ${trocarAmbiente(s.fragmentShader, 'luzNaMao( normal )', 'vec3( uGiro[ 0 ].y, uGiro[ 1 ].y, uGiro[ 2 ].y )')}`;
  };
  m.customProgramCacheKey = () => `luz-na-mao${chave}`;
  m.userData.luz = true;
  return m;
}
