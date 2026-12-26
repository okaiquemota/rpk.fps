import * as THREE from 'three';

/**
 * Navegacao dos bots: A* na mesma grade de celulas que desenha o mapa.
 *
 * O inimigo das ondas anda "na direcao do jogador e desvia do que bater" — num
 * patio aberto isso basta. Num mapa de corredores, nao: o caminho certo pro
 * outro lado quase sempre comeca andando pra LONGE do alvo. Daí a grade.
 *
 * O caminho cru anda de centro em centro de celula, em degraus de 45 graus. O
 * `smooth` corta os degraus sempre que a reta entre dois pontos e' livre — com
 * folga do raio do corpo, senao o bot raspa a quina e fica preso nela.
 */
export class NavGrid {
  private gScore: Float32Array;
  private came: Int32Array;
  private closed: Uint8Array;
  private stamp = 0;
  private stampOf: Uint32Array;
  /** Fila de prioridade (heap binario) reaproveitada entre buscas. */
  private heap: number[] = [];
  private fScore: Float32Array;

  constructor(
    readonly walk: Uint8Array,
    readonly cols: number,
    readonly rows: number,
    readonly cell: number,
    readonly originX: number,
    readonly originZ: number,
  ) {
    const n = cols * rows;
    this.gScore = new Float32Array(n);
    this.fScore = new Float32Array(n);
    this.came = new Int32Array(n);
    this.closed = new Uint8Array(n);
    this.stampOf = new Uint32Array(n);
  }

  walkable(c: number, r: number): boolean {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows && this.walk[r * this.cols + c] === 1;
  }

  cellOf(x: number, z: number): { c: number; r: number } {
    return {
      c: Math.floor((x - this.originX) / this.cell),
      r: Math.floor((z - this.originZ) / this.cell),
    };
  }

  center(c: number, r: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.originX + (c + 0.5) * this.cell, 0, this.originZ + (r + 0.5) * this.cell);
  }

  /** Posicao da celula deste ponto em `walk`. */
  indice(p: THREE.Vector3): number {
    const { c, r } = this.cellOf(p.x, p.z);
    return r * this.cols + c;
  }

  /** Quantos passos, andando, de cada celula ate' `p`; -1 de onde nao se chega. */
  passosAte(p: THREE.Vector3): Int16Array {
    const out = new Int16Array(this.walk.length).fill(-1);
    const fila = [this.indice(p)];
    out[fila[0]!] = 0;
    for (const i of fila) for (const d of [1, -1, this.cols, -this.cols]) {
      if (this.walk[i + d] !== 1 || out[i + d] !== -1) continue;
      out[i + d] = out[i]! + 1;
      fila.push(i + d);
    }
    return out;
  }

  /** Celula andavel mais proxima, em aneis crescentes. */
  nearestWalkable(c: number, r: number): { c: number; r: number } | null {
    if (this.walkable(c, r)) return { c, r };
    for (let raio = 1; raio < 8; raio++) {
      for (let dr = -raio; dr <= raio; dr++) {
        for (let dc = -raio; dc <= raio; dc++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) !== raio) continue;
          if (this.walkable(c + dc, r + dr)) return { c: c + dc, r: r + dr };
        }
      }
    }
    return null;
  }

  /**
   * Caminho de `from` ate' `to`, ja' suavizado. O ultimo ponto e' o proprio
   * `to` (nao o centro da celula dele) quando ele e' alcancavel em linha reta.
   */
  findPath(from: THREE.Vector3, to: THREE.Vector3, radius = 0.45): THREE.Vector3[] {
    const a0 = this.cellOf(from.x, from.z);
    const b0 = this.cellOf(to.x, to.z);
    const a = this.nearestWalkable(a0.c, a0.r);
    const b = this.nearestWalkable(b0.c, b0.r);
    if (!a || !b) return [to.clone()];

    const cells = this.astar(a.c, a.r, b.c, b.r);
    if (cells.length === 0) return [to.clone()];

    const pts = cells.map((i) => this.center(i % this.cols, Math.floor(i / this.cols)));
    // O destino exato substitui o centro da ultima celula, se der pra chegar nele.
    const last = pts[pts.length - 1]!;
    if (this.lineWalkable(last, to, radius)) pts[pts.length - 1] = to.clone();
    return this.smooth([from.clone(), ...pts], radius).slice(1);
  }

  private astar(ac: number, ar: number, bc: number, br: number): number[] {
    const cols = this.cols;
    const start = ar * cols + ac;
    const goal = br * cols + bc;
    this.stamp++;
    const heap = this.heap;
    heap.length = 0;

    const touch = (i: number): void => {
      if (this.stampOf[i] !== this.stamp) {
        this.stampOf[i] = this.stamp;
        this.gScore[i] = Infinity;
        this.closed[i] = 0;
        this.came[i] = -1;
      }
    };
    const h = (i: number): number => {
      const dc = Math.abs((i % cols) - bc);
      const dr = Math.abs(Math.floor(i / cols) - br);
      return Math.max(dc, dr) + 0.414 * Math.min(dc, dr);
    };

    touch(start);
    this.gScore[start] = 0;
    this.fScore[start] = h(start);
    this.push(start);

    while (heap.length > 0) {
      const cur = this.pop();
      if (cur === goal) break;
      if (this.closed[cur]) continue;
      this.closed[cur] = 1;
      const cc = cur % cols;
      const cr = Math.floor(cur / cols);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dc === 0 && dr === 0) continue;
          const nc = cc + dc, nr = cr + dr;
          if (!this.walkable(nc, nr)) continue;
          // Diagonal so' com os dois lados livres: sem isso o caminho corta a
          // quina da parede, e o corpo (que tem raio) nao passa ali.
          if (dc !== 0 && dr !== 0 && (!this.walkable(cc + dc, cr) || !this.walkable(cc, cr + dr))) continue;
          const ni = nr * cols + nc;
          touch(ni);
          if (this.closed[ni]) continue;
          const g = this.gScore[cur]! + (dc !== 0 && dr !== 0 ? 1.414 : 1);
          if (g < this.gScore[ni]!) {
            this.gScore[ni] = g;
            this.came[ni] = cur;
            this.fScore[ni] = g + h(ni);
            this.push(ni);
          }
        }
      }
    }

    if (this.stampOf[goal] !== this.stamp || this.gScore[goal] === Infinity) return [];
    const path: number[] = [];
    for (let i = goal; i !== -1 && i !== start; i = this.came[i]!) path.push(i);
    path.reverse();
    return path;
  }

  private push(i: number): void {
    const heap = this.heap;
    heap.push(i);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (this.fScore[heap[p]!]! <= this.fScore[heap[k]!]!) break;
      [heap[p], heap[k]] = [heap[k]!, heap[p]!];
      k = p;
    }
  }

  private pop(): number {
    const heap = this.heap;
    const top = heap[0]!;
    const last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1, r = l + 1;
        let m = k;
        if (l < heap.length && this.fScore[heap[l]!]! < this.fScore[heap[m]!]!) m = l;
        if (r < heap.length && this.fScore[heap[r]!]! < this.fScore[heap[m]!]!) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!];
        k = m;
      }
    }
    return top;
  }

  /** A reta entre dois pontos passa so' por chao livre, com folga de `radius`? */
  lineWalkable(a: THREE.Vector3, b: THREE.Vector3, radius: number): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    const passos = Math.max(1, Math.ceil(len / 0.3));
    for (let i = 0; i <= passos; i++) {
      const t = i / passos;
      const x = a.x + dx * t, z = a.z + dz * t;
      if (!this.pointFree(x + radius, z + radius) || !this.pointFree(x - radius, z - radius)
        || !this.pointFree(x + radius, z - radius) || !this.pointFree(x - radius, z + radius)) return false;
    }
    return true;
  }

  private pointFree(x: number, z: number): boolean {
    const c = Math.floor((x - this.originX) / this.cell);
    const r = Math.floor((z - this.originZ) / this.cell);
    return this.walkable(c, r);
  }

  /** Corta degraus: liga cada ponto ao mais distante visivel em linha livre. */
  private smooth(pts: THREE.Vector3[], radius: number): THREE.Vector3[] {
    if (pts.length <= 2) return pts;
    const out = [pts[0]!];
    let i = 0;
    while (i < pts.length - 1) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.lineWalkable(pts[i]!, pts[j]!, radius)) j--;
      out.push(pts[j]!);
      i = j;
    }
    return out;
  }

  /** Distancia andando (em metros) — pra escolher qual bot vai buscar a bomba. */
  pathLength(from: THREE.Vector3, to: THREE.Vector3): number {
    const pts = this.findPath(from, to);
    let d = 0;
    let prev = from;
    for (const p of pts) { d += Math.hypot(p.x - prev.x, p.z - prev.z); prev = p; }
    return d;
  }
}
