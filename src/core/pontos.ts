import * as THREE from 'three';
import { TOMBO } from '../config';
import { clamp, type AABB } from './math';

/** Distancia entre dois pontos, presa entre `min` e `max`. */
export interface Liga { a: number; b: number; min: number; max: number }

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _i = new THREE.Matrix3();
const _w = new THREE.Vector3();

/** Giro cujo eixo X e' `lado` e o Y o mais perto possivel de `cima`. */
export function quadro(lado: THREE.Vector3, cima: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _x.copy(lado).normalize();
  _z.crossVectors(_x, cima).normalize();
  _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/**
 * Pontos com peso ligados por varas: a fisica de tudo que cai solto no mapa (o corpo em
 * `comp/Boneco.ts`, a arma e a carga em `fx/largadas.ts`).
 *
 * Nao e' motor de fisica. E' posicao corrigida em volta (PBD): anda cada ponto pela
 * velocidade, conserta as distancias, tira de dentro do cenario, e a velocidade nova e'
 * o quanto ele andou de fato. Nao explode, seja qual for o tempo do quadro.
 */
export class Pontos {
  readonly p: Float64Array;
  readonly v: Float64Array;
  readonly raio: Float64Array;
  readonly ligas: Liga[] = [];
  /** Parado ha' tempo bastante: nao custa mais nada ate' alguem mexer nele. */
  dormindo = true;
  /** Segundos desde que comecou a cair. */
  t = 0;
  /** A pancada mais forte no chao, em m/s; quem faz o barulho le' e zera. */
  baque = 0;
  private readonly antes: Float64Array;
  private readonly perto: AABB[] = [];
  private juntouX = Infinity;
  private juntouZ = 0;
  private juntouY = 0;
  private quieto = 0;
  /**
   * Quanto o movimento INTERNO morre por segundo: as partes se mexendo entre si, sem
   * tocar no corpo como um todo. E' o que separa carne de elastico — sem isto a perna
   * que bate no chao devolve tudo e o corpo da' cambalhota.
   */
  amortece = 0;

  /** `leve` e' o inverso da massa de cada ponto; `alcance`, ate' onde as caixas interessam. */
  constructor(readonly n: number, private readonly leve: readonly number[], private readonly alcance: number) {
    this.p = new Float64Array(n * 3);
    this.v = new Float64Array(n * 3);
    this.antes = new Float64Array(n * 3);
    this.raio = new Float64Array(n);
  }

  /** Depois de por os pontos em `p`: comeca a cair com a velocidade `vel`. */
  largar(vel: THREE.Vector3): void {
    this.antes.set(this.p);
    for (let i = 0; i < this.n; i++) vel.toArray(this.v, i * 3);
    this.t = 0;
    this.juntouX = Infinity;
    this.acordar();
  }

  acordar(): void { this.dormindo = false; this.quieto = 0; }

  /** Soma velocidade ao ponto `i`. */
  chutar(i: number, x: number, y: number, z: number): void {
    const k = i * 3;
    this.v[k] = this.v[k]! + x;
    this.v[k + 1] = this.v[k + 1]! + y;
    this.v[k + 2] = this.v[k + 2]! + z;
  }

  ler(i: number, out: THREE.Vector3): THREE.Vector3 { return out.fromArray(this.p, i * 3); }

  /** De `a` ate' `de`. */
  dif(de: number, a: number, out: THREE.Vector3): THREE.Vector3 {
    const { p } = this;
    return out.set(p[de * 3]! - p[a * 3]!, p[de * 3 + 1]! - p[a * 3 + 1]!, p[de * 3 + 2]! - p[a * 3 + 2]!);
  }

  distancia(a: number, b: number): number {
    const { p } = this;
    return Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!);
  }

  /** `junta` roda a cada volta, antes das varas: e' onde o dono poe o que e' so' dele. */
  update(dt: number, colisores: readonly AABB[], junta?: () => void): void {
    this.juntar(colisores);
    const partes = clamp(Math.ceil(dt * 125), 1, 7);
    const h = dt / partes;
    for (let k = 0; k < partes; k++) this.passo(h, junta);
    this.t += dt;

    let maior = 0;
    for (let i = 0; i < this.n * 3; i++) maior = Math.max(maior, Math.abs(this.v[i]!));
    this.quieto = maior < 0.06 ? this.quieto + dt : 0;
    if (this.quieto > 0.5 || this.t > TOMBO.dorme) this.dormindo = true;
  }

  private passo(h: number, junta?: () => void): void {
    const { p, v, antes, n } = this;
    const solto = Math.exp(-TOMBO.ar * h);
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      v[k + 1] = v[k + 1]! - TOMBO.gravidade * h;
      for (let e = 0; e < 3; e++) {
        v[k + e] = v[k + e]! * solto;
        antes[k + e] = p[k + e]!;
        p[k + e] = p[k + e]! + v[k + e]! * h;
      }
    }
    for (let volta = 0; volta < 4; volta++) {
      junta?.();
      for (const l of this.ligas) this.puxa(l.a, l.b, l.min, l.max, 1);
      this.bater(h);
    }
    for (let i = 0; i < n * 3; i++) v[i] = clamp((p[i]! - antes[i]!) / h, -14, 14);
    if (this.amortece > 0) this.amortecer(1 - Math.exp(-this.amortece * h));
  }

  /** Leva a velocidade de cada ponto pra do corpo rigido que o conjunto seria agora. */
  private amortecer(k: number): void {
    const { p, v, leve, n } = this;
    let m = 0, cx = 0, cy = 0, cz = 0, ux = 0, uy = 0, uz = 0;
    for (let i = 0; i < n; i++) {
      const w = 1 / leve[i]!, j = i * 3;
      m += w;
      cx += p[j]! * w; cy += p[j + 1]! * w; cz += p[j + 2]! * w;
      ux += v[j]! * w; uy += v[j + 1]! * w; uz += v[j + 2]! * w;
    }
    cx /= m; cy /= m; cz /= m; ux /= m; uy /= m; uz /= m;
    let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0, lx = 0, ly = 0, lz = 0;
    for (let i = 0; i < n; i++) {
      const w = 1 / leve[i]!, j = i * 3;
      const x = p[j]! - cx, y = p[j + 1]! - cy, z = p[j + 2]! - cz;
      const a = v[j]!, b = v[j + 1]!, c = v[j + 2]!;
      xx += w * (y * y + z * z); yy += w * (x * x + z * z); zz += w * (x * x + y * y);
      xy -= w * x * y; xz -= w * x * z; yz -= w * y * z;
      lx += w * (y * c - z * b); ly += w * (z * a - x * c); lz += w * (x * b - y * a);
    }
    _w.set(lx, ly, lz).applyMatrix3(_i.set(xx, xy, xz, xy, yy, yz, xz, yz, zz).invert());
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const x = p[j]! - cx, y = p[j + 1]! - cy, z = p[j + 2]! - cz;
      v[j] = v[j]! + k * (ux + _w.y * z - _w.z * y - v[j]!);
      v[j + 1] = v[j + 1]! + k * (uy + _w.z * x - _w.x * z - v[j + 1]!);
      v[j + 2] = v[j + 2]! + k * (uz + _w.x * y - _w.y * x - v[j + 2]!);
    }
  }

  /** Poe a distancia de volta entre `min` e `max`, cada ponto andando conforme o peso. */
  puxa(a: number, b: number, min: number, max: number, k: number): void {
    const { p } = this;
    const i = a * 3, j = b * 3;
    const dx = p[j]! - p[i]!, dy = p[j + 1]! - p[i + 1]!, dz = p[j + 2]! - p[i + 2]!;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const alvo = d < min ? min : d > max ? max : d;
    if (alvo === d || d < 1e-6) return;
    const wa = this.leve[a]!, wb = this.leve[b]!;
    const f = (k * (d - alvo)) / d / (wa + wb);
    p[i] = p[i]! + dx * f * wa; p[i + 1] = p[i + 1]! + dy * f * wa; p[i + 2] = p[i + 2]! + dz * f * wa;
    p[j] = p[j]! - dx * f * wb; p[j + 1] = p[j + 1]! - dy * f * wb; p[j + 2] = p[j + 2]! - dz * f * wb;
  }

  /**
   * Limite de junta: `i` anda `falta` metros na direcao, com `j` recuando do outro lado.
   *
   * O ponto de partida anda junto, entao a correcao nao vira velocidade, e ela tem teto
   * por volta. Como distancia comum, cada limite estourado de uma vez devolvia o golpe
   * inteiro: corpo ja' caido pulava dois metros (medido: ganho de energia mediano de
   * 5,9 por quilo, contra 0,02 sem limite nenhum).
   */
  afasta(i: number, j: number, dir: THREE.Vector3, falta: number): void {
    const wi = this.leve[i]!, wj = this.leve[j]!, s = Math.min(falta, 0.005) / (wi + wj);
    const { p, antes } = this;
    for (const [k, w] of [[i * 3, s * wi], [j * 3, -s * wj]] as const) {
      p[k] = p[k]! + dir.x * w; p[k + 1] = p[k + 1]! + dir.y * w; p[k + 2] = p[k + 2]! + dir.z * w;
      antes[k] = antes[k]! + dir.x * w; antes[k + 1] = antes[k + 1]! + dir.y * w; antes[k + 2] = antes[k + 2]! + dir.z * w;
    }
  }

  /**
   * Tira cada ponto de dentro do cenario, pela face por onde ele ENTROU. Pela face mais
   * perta, quem cai rapido junto de uma parede fina sairia do outro lado dela.
   */
  private bater(h: number): void {
    const { p, antes, v } = this;
    for (let i = 0; i < this.n; i++) {
      const r = this.raio[i]!, k = i * 3;
      for (const b of this.perto) {
        const x = p[k]!, y = p[k + 1]!, z = p[k + 2]!;
        const x0 = b.min.x - r, x1 = b.max.x + r, y0 = b.min.y - r, y1 = b.max.y + r, z0 = b.min.z - r, z1 = b.max.z + r;
        if (x <= x0 || x >= x1 || y <= y0 || y >= y1 || z <= z0 || z >= z1) continue;
        const ax = antes[k]!, ay = antes[k + 1]!, az = antes[k + 2]!;
        // Quanto ele estava pra fora de cada face no comeco do passo; dentro das seis,
        // vale a mais rasa. Quem ja' vinha por cima fica por cima: no encontro de duas
        // caixas da mesma altura, a emenda seguraria o corpo no meio do deslize.
        let eixo = 1, alvo = y1, melhor = ay - y1;
        if (melhor < -0.03) {
          let f = ax - x1;
          if (f > melhor) { melhor = f; eixo = 0; alvo = x1; }
          f = x0 - ax;
          if (f > melhor) { melhor = f; eixo = 0; alvo = x0; }
          f = az - z1;
          if (f > melhor) { melhor = f; eixo = 2; alvo = z1; }
          f = z0 - az;
          if (f > melhor) { melhor = f; eixo = 2; alvo = z0; }
          if (y0 - ay > melhor) { eixo = 1; alvo = y0; }
        }
        const fundo = Math.abs(alvo - p[k + eixo]!);
        if (eixo === 1 && alvo === y1) this.baque = Math.max(this.baque, -v[k + 1]! / this.leve[i]!);
        p[k + eixo] = alvo;
        // Atrito: segura o deslize ate' uma fracao do quanto a parede empurrou.
        const u = (eixo + 1) % 3, w = (eixo + 2) % 3;
        const du = p[k + u]! - antes[k + u]!, dw = p[k + w]! - antes[k + w]!;
        const anda = Math.hypot(du, dw);
        if (anda < 1e-7) continue;
        const segura = Math.min(1, (TOMBO.atrito * fundo + 0.006 * h) / anda);
        p[k + u] = p[k + u]! - du * segura;
        p[k + w] = p[k + w]! - dw * segura;
      }
    }
  }

  /** So' as caixas em volta: ponto contra o mapa inteiro seria duzentas contas por ponto. */
  private juntar(colisores: readonly AABB[]): void {
    const x = this.p[0]!, y = this.p[1]!, z = this.p[2]!;
    if ((x - this.juntouX) ** 2 + (y - this.juntouY) ** 2 + (z - this.juntouZ) ** 2 < 0.5) return;
    this.juntouX = x; this.juntouY = y; this.juntouZ = z;
    this.perto.length = 0;
    const r = this.alcance;
    for (const b of colisores) {
      if (x + r < b.min.x || x - r > b.max.x || z + r < b.min.z || z - r > b.max.z) continue;
      if (y + r < b.min.y || y - r > b.max.y) continue;
      this.perto.push(b);
    }
  }
}
