import * as THREE from 'three';
import type { Casca } from '../core/math';

/** Do que e' feita cada malha do cenario, pelo nome que o `Materiais.montar` da' a ela. */
const CASCA: Record<string, Casca> = {
  piso: 'concreto', concreto: 'concreto', tijolo: 'tijolo', reboco: 'reboco', madeira: 'madeira',
  chapa: 'metal', aco: 'metal', casco: 'metal', vidro: 'vidro', lampada: 'vidro',
};
/** Lado da celula, em metros, e a altura acima da qual ninguem procura marca de bala. */
const LADO = 1;
const ALTO = 12;

interface Peca { malha: THREE.Mesh; pos: Float32Array; idx: ArrayLike<number>; casca: Casca; aparece: boolean }

const _o = new THREE.Vector3();
const _d = new THREE.Vector3();

/**
 * A superficie que se VE', consultada por raio curto.
 *
 * Quem para a bala e' caixa (`colliders`), e a parede vestida nao coincide com ela:
 * a chapa do conteiner fica 5 cm pra dentro, o pilar de tijolo 10 cm pra fora. Marca
 * de tiro posta na caixa sumia dentro do pilar ou boiava na frente da chapa. Aqui se
 * acha a face de verdade perto do ponto, e de quebra do que ela e' feita: cano na
 * frente do reboco solta faisca, janela estilhaca.
 *
 * Os triangulos ficam repartidos numa grade de 1 m vista de cima, entao cada
 * consulta testa os poucos que estao ali, e nao os cem mil do mapa.
 */
export class Pele {
  /** Da ultima face encontrada. */
  casca: Casca = 'concreto';
  private readonly pecas: Peca[] = [];
  private readonly nx: number;
  private readonly nz: number;
  private readonly inicio: Uint32Array;
  private readonly tri: Uint32Array;
  private readonly dono: Uint8Array;

  constructor(private readonly grupo: THREE.Object3D, private readonly meioX: number, private readonly meioZ: number) {
    grupo.traverse((o) => {
      const casca = CASCA[o.name.split(' ')[0]!];
      if (!(o instanceof THREE.Mesh) || !casca) return;
      const g = o.geometry as THREE.BufferGeometry;
      this.pecas.push({ malha: o, pos: g.getAttribute('position').array as Float32Array, idx: g.getIndex()!.array, casca, aparece: true });
    });
    this.nx = Math.ceil((meioX * 2) / LADO);
    this.nz = Math.ceil((meioZ * 2) / LADO);
    const conta = new Uint32Array(this.nx * this.nz + 1);
    this.cada((c) => { conta[c + 1]!++; });
    for (let i = 1; i < conta.length; i++) conta[i]! += conta[i - 1]!;
    this.inicio = conta;
    const cheio = conta.slice();
    this.tri = new Uint32Array(conta[conta.length - 1]!);
    this.dono = new Uint8Array(this.tri.length);
    this.cada((c, p, i) => {
      const k = cheio[c]!++;
      this.tri[k] = i;
      this.dono[k] = p;
    });
  }

  /** Cada triangulo em cada celula que ele toca. */
  private cada(f: (celula: number, peca: number, i: number) => void): void {
    this.pecas.forEach(({ pos, idx }, p) => {
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i]! * 3, b = idx[i + 1]! * 3, c = idx[i + 2]! * 3;
        if (Math.min(pos[a + 1]!, pos[b + 1]!, pos[c + 1]!) > ALTO) continue;
        const x0 = this.coluna(Math.min(pos[a]!, pos[b]!, pos[c]!)), x1 = this.coluna(Math.max(pos[a]!, pos[b]!, pos[c]!));
        const z0 = this.linha(Math.min(pos[a + 2]!, pos[b + 2]!, pos[c + 2]!)), z1 = this.linha(Math.max(pos[a + 2]!, pos[b + 2]!, pos[c + 2]!));
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) f(z * this.nx + x, p, i);
      }
    });
  }

  private coluna(x: number): number { return Math.max(0, Math.min(this.nx - 1, Math.floor((x + this.meioX) / LADO))); }
  private linha(z: number): number { return Math.max(0, Math.min(this.nz - 1, Math.floor((z + this.meioZ) / LADO))); }

  /** O arranjo mudou (arena com ou sem obstaculos): anota de novo o que esta' na tela. */
  conferir(): void {
    for (const p of this.pecas) {
      p.aparece = true;
      for (let o: THREE.Object3D | null = p.malha; o && o !== this.grupo; o = o.parent) if (!o.visible) p.aparece = false;
    }
  }

  /**
   * Distancia ate' a primeira face de frente pro raio, em ate' `max` metros, ou -1.
   * A normal dela sai em `normal`, e o material em `casca`.
   */
  raio(o: THREE.Vector3, d: THREE.Vector3, max: number, normal?: THREE.Vector3): number {
    const x0 = this.coluna(Math.min(o.x, o.x + d.x * max)), x1 = this.coluna(Math.max(o.x, o.x + d.x * max));
    const z0 = this.linha(Math.min(o.z, o.z + d.z * max)), z1 = this.linha(Math.max(o.z, o.z + d.z * max));
    let perto = max, achou = false;
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const c = z * this.nx + x;
      for (let k = this.inicio[c]!; k < this.inicio[c + 1]!; k++) {
        const p = this.pecas[this.dono[k]!]!;
        if (!p.aparece) continue;
        const { pos, idx } = p, i = this.tri[k]!;
        const a = idx[i]! * 3, b = idx[i + 1]! * 3, q = idx[i + 2]! * 3;
        const ax = pos[a]!, ay = pos[a + 1]!, az = pos[a + 2]!;
        const e1x = pos[b]! - ax, e1y = pos[b + 1]! - ay, e1z = pos[b + 2]! - az;
        const e2x = pos[q]! - ax, e2y = pos[q + 1]! - ay, e2z = pos[q + 2]! - az;
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        const det = -(d.x * nx + d.y * ny + d.z * nz);
        if (det < 1e-9) continue; // de costas ou de perfil
        const sx = o.x - ax, sy = o.y - ay, sz = o.z - az;
        const t = (sx * nx + sy * ny + sz * nz) / det;
        if (t < 0 || t >= perto) continue;
        const cx = sy * d.z - sz * d.y, cy = sz * d.x - sx * d.z, cz = sx * d.y - sy * d.x;
        const u = e2x * cx + e2y * cy + e2z * cz;
        if (u < 0 || u > det) continue;
        const v = -(e1x * cx + e1y * cy + e1z * cz);
        if (v < 0 || u + v > det) continue;
        perto = t;
        achou = true;
        this.casca = p.casca;
        normal?.set(nx, ny, nz);
      }
    }
    if (!achou) return -1;
    normal?.normalize();
    return perto;
  }

  /**
   * Leva um ponto da colisao pra superficie que se ve', ao longo do raio que chegou
   * nele. Devolve se achou; o ponto e a normal ja' saem corrigidos.
   */
  pousar(ponto: THREE.Vector3, dir: THREE.Vector3, normal: THREE.Vector3): boolean {
    const cos = Math.max(0.15, Math.abs(dir.dot(normal)));
    const antes = 0.2 / cos;
    _o.copy(ponto).addScaledVector(dir, -antes);
    const t = this.raio(_o, dir, antes + 0.14 / cos, normal);
    if (t < 0) return false;
    ponto.copy(_o).addScaledVector(dir, t);
    return true;
  }

  /** Quanto a superficie continua, a partir de `p`, andando neste rumo: de 0 a `max`. */
  alcance(p: THREE.Vector3, normal: THREE.Vector3, rumo: THREE.Vector3, max: number): number {
    _d.copy(normal).negate();
    const continua = (s: number): boolean => this.raio(_o.copy(p).addScaledVector(rumo, s).addScaledVector(normal, 0.03), _d, 0.055) >= 0;
    let ate = 0;
    for (const s of [max * 0.34, max * 0.67, max]) {
      if (continua(s)) { ate = s; continue; }
      let fim = s;
      for (let i = 0; i < 4; i++) {
        const meio = (ate + fim) / 2;
        if (continua(meio)) ate = meio; else fim = meio;
      }
      return ate;
    }
    return max;
  }
}
