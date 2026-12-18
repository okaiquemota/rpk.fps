import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AABB } from '../core/math';
import { scaleBoxUVs } from './textures';
import { NavGrid } from './NavGrid';

/**
 * ESTALEIRO — o mapa do modo competitivo.
 *
 * Um patio de estaleiro: os atacantes chegam pelo CAIS (embaixo) e a defesa
 * sai do ESCRITORIO (em cima). Tres caminhos ligam os dois lados — o LONGO pela
 * esquerda, o MEIO pelo patio e o CORREDOR pela direita — e cada area de bomba
 * recebe duas entradas, que e' o que obriga a defesa a se dividir.
 *
 * O mapa e' uma grade ASCII de celulas de 2 m. A MESMA grade vira tres coisas:
 * a geometria desenhada, os colisores e a malha de navegacao dos bots. Desenhar
 * a mao e colidir por outra lista ja' deu divergencia neste projeto; aqui nao
 * tem como.
 *
 * Legenda:
 *   #  muro / galpao (6 m)       H  pilha de contentores (5.2 m)
 *   C  contentor (2.6 m)         c  engradado (1.25 m, cobertura de peito)
 *   b  chapa baixa (0.9 m, da' pra subir pulando)
 *   .  chao    A B  area de bomba    T  base de ataque    D  base de defesa
 */
const MAPA = [
  '##############################################',
  '##############################################',
  '##.........HH.#####DDDDDDDD###################',
  '##.........HH......DDDCCDDD#####..........HH##',
  '##.AAAAAAb.........DDDCCDDD#####...c......HH##',
  '##.AAAAAAA....#####DDDDDDDD.................##',
  '##.AAACCAA....#####DDDDDDDD........BBBBbBB..##',
  '##cAAACCAA....#######....#######...BBBBBBB..##',
  '##cAAAAAAA....#######....#######...BBCCBBB..##',
  '##.AAAAAAA....#######..cc#######...BBCCBBB..##',
  '##.AAAAAAA.cc.#######..............BBBBBBB..##',
  '##.cc.........#######..............BBBBBBc..##',
  '##............#######............cc......c..##',
  '##............#######....#######............##',
  '##......###....######...b#######............##',
  '##......###..............###############...###',
  '##....bb####.............###############...###',
  '##CC....####.............###############...###',
  '##CC....####.............###############...###',
  '##......##############..################...###',
  '##......##############..#############......###',
  '##......#############....############......###',
  '###..################....############......###',
  '###..################....############...######',
  '##....###############....############...######',
  '##....###############cc..############...######',
  '##....###############....############...######',
  '##....###############....############..b######',
  '##....###############....############...######',
  '##..c.###############....############...######',
  '##....###############....############...######',
  '##....###############....####...........######',
  '##....##########TTTTTTTTTTTTT...........######',
  '##...............TTTTTTTTTcTT..cc.......######',
  '##...............TTCCTTTTTTTT...........######',
  '##...............TTCCTTTTTTTT...........######',
  '##...............TTTTTTTTTTTTT################',
  '##############################################',
  '##############################################',
  '##############################################',
];

export const MAP_CELL = 2;
const COLS = MAPA[0]!.length;
const ROWS = MAPA.length;

type BlockKind = '#' | 'H' | 'C' | 'c' | 'b';

/** Altura e recuo de cada tipo de bloco. O recuo afasta a peca do vizinho. */
const BLOCOS: Record<BlockKind, { h: number; inset: number }> = {
  '#': { h: 6, inset: 0 },
  H: { h: 5.2, inset: 0.05 },
  C: { h: 2.6, inset: 0.12 },
  c: { h: 1.25, inset: 0.1 },
  b: { h: 0.9, inset: 0.12 },
};

export type SiteName = 'A' | 'B';

export interface Site {
  name: SiteName;
  minX: number; maxX: number; minZ: number; maxZ: number;
  center: THREE.Vector3;
  /** Celulas livres dentro da area, pra plantar. As junto de cobertura vem antes. */
  plantSpots: THREE.Vector3[];
}

/** Os materiais vem do `Level`: mesma textura, mesmo programa de shader. */
export interface MapMaterials {
  floor: THREE.Material;
  wall: THREE.Material;
  crate: THREE.Material;
  steel: THREE.Material;
  rust: THREE.Material;
}

/**
 * Regioes com nome, em celulas (coluna/linha, inclusivas). A primeira que
 * contem o ponto vence, entao as areas de bomba vem antes de tudo.
 */
const REGIOES: [string, number, number, number, number][] = [
  ['A', 2, 4, 9, 10],
  ['B', 35, 6, 41, 11],
  ['ESCRITORIO', 17, 2, 26, 6],
  ['FUNDO A', 2, 2, 16, 3],
  ['FUNDO B', 27, 3, 43, 5],
  ['CURTO A', 10, 4, 13, 13],
  ['CONECTOR', 21, 7, 34, 12],
  ['PATIO', 8, 13, 24, 18],
  ['LONGO', 2, 11, 7, 31],
  ['MEIO', 21, 19, 24, 31],
  ['CAIS', 14, 31, 29, 36],
  ['DEPOSITO', 2, 32, 15, 36],
  ['CORREDOR', 29, 6, 43, 35],
];

export class TacticalMap {
  readonly group = new THREE.Group();
  readonly colliders: AABB[] = [];
  readonly cols = COLS;
  readonly rows = ROWS;
  readonly halfX = (COLS * MAP_CELL) / 2;
  readonly halfZ = (ROWS * MAP_CELL) / 2;
  readonly nav: NavGrid;
  readonly sites: Record<SiteName, Site>;
  readonly attackSpawns: THREE.Vector3[];
  readonly defendSpawns: THREE.Vector3[];
  readonly attackBase = new THREE.Vector3();
  readonly defendBase = new THREE.Vector3();

  private geometries: THREE.BufferGeometry[] = [];
  private ownMaterials: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];

  constructor(mats: MapMaterials, private blueContainer: THREE.Material) {
    const walk = new Uint8Array(COLS * ROWS);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        walk[r * COLS + c] = '.ATBD'.includes(MAPA[r]![c]!) ? 1 : 0;
      }
    }
    this.nav = new NavGrid(walk, COLS, ROWS, MAP_CELL, -this.halfX, -this.halfZ);

    this.buildFloor(mats.floor);
    this.buildBlocks(mats);

    this.sites = {
      A: this.buildSite('A'),
      B: this.buildSite('B'),
    };
    this.attackSpawns = this.spreadPoints('T', 5);
    this.defendSpawns = this.spreadPoints('D', 5);
    for (const p of this.attackSpawns) this.attackBase.add(p);
    this.attackBase.divideScalar(this.attackSpawns.length);
    for (const p of this.defendSpawns) this.defendBase.add(p);
    this.defendBase.divideScalar(this.defendSpawns.length);

    this.buildSigns();
    this.group.visible = false;
  }

  // ------------------------------------------------------------------
  // grade
  // ------------------------------------------------------------------

  charAt(c: number, r: number): string {
    return MAPA[r]?.[c] ?? '#';
  }

  /** Centro da celula em coordenadas do mundo. */
  cellCenter(c: number, r: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(-this.halfX + (c + 0.5) * MAP_CELL, 0, -this.halfZ + (r + 0.5) * MAP_CELL);
  }

  /** Nome da regiao (como no radio dos bots) onde o ponto esta'. */
  regionAt(x: number, z: number): string {
    const c = Math.floor((x + this.halfX) / MAP_CELL);
    const r = Math.floor((z + this.halfZ) / MAP_CELL);
    for (const [nome, c0, r0, c1, r1] of REGIOES) {
      if (c >= c0 && c <= c1 && r >= r0 && r <= r1) return nome;
    }
    return '';
  }

  siteAt(x: number, z: number): SiteName | null {
    for (const s of [this.sites.A, this.sites.B]) {
      if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) return s.name;
    }
    return null;
  }

  /** Ponto do mundo a partir de linha/coluna — e' assim que as rotas sao escritas. */
  at(c: number, r: number): THREE.Vector3 {
    return this.cellCenter(c, r);
  }

  // ------------------------------------------------------------------
  // construcao
  // ------------------------------------------------------------------

  private buildFloor(mat: THREE.Material): void {
    const w = COLS * MAP_CELL;
    const d = ROWS * MAP_CELL;
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    // O material do chao e' o mesmo da arena, onde a textura repete 22 vezes
    // em 62 m. Escalar a UV pelo tamanho mantem a laje do mesmo tamanho em
    // metros, sem precisar de uma segunda textura so' pra repetir diferente.
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / 62), uv.getY(i) * (d / 62));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.geometries.push(geo);
    this.colliders.push(new AABB(
      new THREE.Vector3(-this.halfX, -4, -this.halfZ),
      new THREE.Vector3(this.halfX, 0, this.halfZ),
    ));
  }

  /**
   * Junta celulas iguais em retangulos (guloso: estica na linha, depois desce)
   * e funde a geometria por material. Sao ~70 caixas no mapa; desenhadas uma a
   * uma seriam 70 chamadas de desenho, fundidas sao cinco.
   */
  private buildBlocks(mats: MapMaterials): void {
    const used = new Uint8Array(COLS * ROWS);
    const porMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const matDe: Record<BlockKind, THREE.Material> = {
      '#': mats.wall, H: this.blueContainer, C: mats.rust, c: mats.crate, b: mats.steel,
    };
    const unidade: Record<BlockKind, number> = { '#': 4.5, H: 2.6, C: 2.6, c: 1.6, b: 2.6 };

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const k = MAPA[r]![c]! as BlockKind;
        if (!(k in BLOCOS) || used[r * COLS + c]) continue;
        let w = 1;
        while (c + w < COLS && MAPA[r]![c + w] === k && !used[r * COLS + c + w]) w++;
        let h = 1;
        descer: while (r + h < ROWS) {
          for (let i = 0; i < w; i++) {
            if (MAPA[r + h]![c + i] !== k || used[(r + h) * COLS + c + i]) break descer;
          }
          h++;
        }
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) used[(r + j) * COLS + c + i] = 1;

        const spec = BLOCOS[k];
        const x0 = -this.halfX + c * MAP_CELL + spec.inset;
        const x1 = -this.halfX + (c + w) * MAP_CELL - spec.inset;
        const z0 = -this.halfZ + r * MAP_CELL + spec.inset;
        const z1 = -this.halfZ + (r + h) * MAP_CELL - spec.inset;
        const bw = x1 - x0, bd = z1 - z0;
        // Contentores empilhados de alturas um pouco diferentes: a fileira de
        // pilhas toda no mesmo nivel parecia um muro pintado de azul.
        const bh = k === 'H' ? spec.h + ((c + r) % 3) * 0.35 : spec.h;
        this.addBox(porMaterial, matDe[k], unidade[k], x0, z0, bw, bh, bd);

        // Engradado comprido ganha um menor por cima numa ponta: quebra a
        // linha reta e da' um canto alto pra se esconder de pe'.
        if (k === 'c' && w * h >= 2 && (c + r) % 2 === 0) {
          const s = 1.3;
          this.addBox(porMaterial, mats.crate, 1.6, x0 + 0.15, z0 + 0.15, s, 1.0, s, spec.h);
        }
      }
    }

    for (const [mat, geos] of porMaterial) {
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.geometries.push(merged);
    }
  }

  private addBox(
    lista: Map<THREE.Material, THREE.BufferGeometry[]>,
    mat: THREE.Material, unidade: number,
    x0: number, z0: number, w: number, h: number, d: number, y0 = 0,
  ): void {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleBoxUVs(geo, w, h, d, unidade);
    geo.translate(x0 + w / 2, y0 + h / 2, z0 + d / 2);
    const arr = lista.get(mat) ?? [];
    arr.push(geo);
    lista.set(mat, arr);
    this.colliders.push(new AABB(
      new THREE.Vector3(x0, y0, z0),
      new THREE.Vector3(x0 + w, y0 + h, z0 + d),
    ));
  }

  private buildSite(name: SiteName): Site {
    let c0 = COLS, c1 = -1, r0 = ROWS, r1 = -1;
    const livres: { p: THREE.Vector3; perto: number }[] = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (MAPA[r]![c] !== name) continue;
        c0 = Math.min(c0, c); c1 = Math.max(c1, c);
        r0 = Math.min(r0, r); r1 = Math.max(r1, r);
        // Quantos vizinhos sao cobertura: plantar colado num contentor e' o
        // que um jogador faria, e o que deixa o desarme arriscado.
        let perto = 0;
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          if ('CcHb'.includes(this.charAt(c + dc, r + dr))) perto++;
        }
        livres.push({ p: this.cellCenter(c, r), perto });
      }
    }
    // O retangulo da area inclui a cobertura que esta' dentro dela.
    const minX = -this.halfX + c0 * MAP_CELL;
    const maxX = -this.halfX + (c1 + 1) * MAP_CELL;
    const minZ = -this.halfZ + r0 * MAP_CELL;
    const maxZ = -this.halfZ + (r1 + 1) * MAP_CELL;
    livres.sort((a, b) => b.perto - a.perto || Math.random() - 0.5);
    const center = new THREE.Vector3((minX + maxX) / 2, 0, (minZ + maxZ) / 2);

    this.paintSite(name, minX, maxX, minZ, maxZ);
    return { name, minX, maxX, minZ, maxZ, center, plantSpots: livres.map((l) => l.p) };
  }

  /**
   * Os `n` pontos mais espalhados de uma base (amostragem do mais distante).
   * Cinco jogadores nascendo amontoados num canto se atrapalham no primeiro
   * passo; espalhados, cada um ja' sai pra um lado.
   */
  private spreadPoints(ch: string, n: number): THREE.Vector3[] {
    const cells: THREE.Vector3[] = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) if (MAPA[r]![c] === ch) cells.push(this.cellCenter(c, r));
    }
    const centro = new THREE.Vector3();
    for (const p of cells) centro.add(p);
    centro.divideScalar(cells.length);
    let primeiro = cells[0]!;
    for (const p of cells) if (p.distanceToSquared(centro) < primeiro.distanceToSquared(centro)) primeiro = p;
    const out = [primeiro];
    while (out.length < n) {
      let melhor = cells[0]!, melhorD = -1;
      for (const p of cells) {
        let d = Infinity;
        for (const q of out) d = Math.min(d, p.distanceToSquared(q));
        // Sem ir longe demais do centro: a base tem que continuar parecendo base.
        d -= p.distanceToSquared(centro) * 0.15;
        if (d > melhorD) { melhorD = d; melhor = p; }
      }
      out.push(melhor);
    }
    return out;
  }

  // ------------------------------------------------------------------
  // marcacoes
  // ------------------------------------------------------------------

  /** Faixa zebrada em volta da area e a letra grande pintada no chao. */
  private paintSite(name: SiteName, minX: number, maxX: number, minZ: number, maxZ: number): void {
    const w = maxX - minX, d = maxZ - minZ;
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S; canvas.height = Math.round(S * (d / w));
    const ctx = canvas.getContext('2d')!;
    const H = canvas.height;
    ctx.clearRect(0, 0, S, H);

    // Faixa zebrada, como a de area de carga no chao de galpao.
    const faixa = 14;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, S, H);
    ctx.rect(faixa, faixa, S - faixa * 2, H - faixa * 2);
    ctx.clip('evenodd');
    ctx.fillStyle = 'rgba(214, 170, 52, 0.85)';
    ctx.fillRect(0, 0, S, H);
    ctx.fillStyle = 'rgba(24, 22, 20, 0.8)';
    for (let i = -H; i < S + H; i += 34) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i + 17, 0); ctx.lineTo(i + 17 + H, H); ctx.lineTo(i + H, H);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();

    // A letra: tinta gasta, nao vetor limpo. O gasto vem de apagar pingos.
    ctx.font = `900 ${Math.round(H * 0.62)}px Impact, "Arial Black", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(214, 170, 52, 0.62)';
    ctx.fillText(name, S / 2, H / 2 + H * 0.03);
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.5})`;
      ctx.fillRect(Math.random() * S, Math.random() * H, 1 + Math.random() * 5, 1 + Math.random() * 3);
    }
    ctx.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false, roughness: 0.9, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set((minX + maxX) / 2, 0.012, (minZ + maxZ) / 2);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.geometries.push(geo);
    this.ownMaterials.push(mat);
    this.textures.push(tex);
  }

  /** Placas nas paredes apontando as areas — leitura de mapa sem abrir o radar. */
  private buildSigns(): void {
    // [texto, seta (-1 esquerda, 1 direita), x, z] — todas na face sul de um
    // muro, viradas pra +Z, ou seja, pra quem vem do cais.
    const placas: [string, number, number, number][] = [
      ['A', -1, -10, -9.98],
      ['B', 1, 11, 0.02],
      ['A', -1, -24, 26.02],
      ['B', 1, 20, 22.02],
    ];
    const mats = new Map<string, THREE.Material>();
    const geo = new THREE.PlaneGeometry(2.4, 1.2);
    this.geometries.push(geo);

    for (const [letra, seta, x, z] of placas) {
      const chave = `${letra}${seta}`;
      let mat = mats.get(chave);
      if (!mat) {
        const c = document.createElement('canvas');
        c.width = 256; c.height = 128;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#1d4f86';
        ctx.fillRect(0, 0, 256, 128);
        ctx.strokeStyle = '#e8e4d8';
        ctx.lineWidth = 6;
        ctx.strokeRect(8, 8, 240, 112);
        ctx.fillStyle = '#f1ede2';
        ctx.font = '900 84px Impact, "Arial Black", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const xl = seta < 0 ? 158 : 98;
        ctx.fillText(letra, xl, 68);
        // Seta desenhada, nao caractere: fonte sem o glifo vira quadradinho.
        const xs = seta < 0 ? 66 : 190;
        ctx.beginPath();
        ctx.moveTo(xs + seta * 36, 64);
        ctx.lineTo(xs - seta * 6, 30);
        ctx.lineTo(xs - seta * 6, 50);
        ctx.lineTo(xs - seta * 34, 50);
        ctx.lineTo(xs - seta * 34, 78);
        ctx.lineTo(xs - seta * 6, 78);
        ctx.lineTo(xs - seta * 6, 98);
        ctx.closePath();
        ctx.fill();
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        this.textures.push(tex);
        mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, metalness: 0.1 });
        mats.set(chave, mat);
        this.ownMaterials.push(mat);
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, 2.7, z);
      this.group.add(mesh);
    }
  }

  /** Celula livre mais proxima de um ponto (pra quem caiu em cima de caixa). */
  nearestFree(p: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
    const cell = this.nav.cellOf(p.x, p.z);
    const best = this.nav.nearestWalkable(cell.c, cell.r);
    return best ? this.cellCenter(best.c, best.r, out) : out.copy(p);
  }

  /** Um ponto aleatorio livre perto de `p`, dentro de `raio` celulas. */
  randomNear(p: THREE.Vector3, raio: number, out = new THREE.Vector3()): THREE.Vector3 {
    const { c, r } = this.nav.cellOf(p.x, p.z);
    for (let i = 0; i < 20; i++) {
      const cc = c + Math.round((Math.random() * 2 - 1) * raio);
      const rr = r + Math.round((Math.random() * 2 - 1) * raio);
      if (this.nav.walkable(cc, rr)) return this.cellCenter(cc, rr, out);
    }
    return this.nearestFree(p, out);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.ownMaterials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
