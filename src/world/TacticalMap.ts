import * as THREE from 'three';
import { AABB, type Casca } from '../core/math';
import { BEIRA, Estaleiro } from './Estaleiro';
import { Cozinha, Tracador, type CartaDeLuz } from './luz';
import type { Materiais } from './Materiais';
import { NavGrid } from './NavGrid';
import { sorteador } from './Obra';
import * as P from './pecas';
import { TINTA } from './pecas';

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
 * tem como. Os muros sao vestidos em `Estaleiro.ts`; aqui ficam o jogo (areas,
 * bases, regioes, navegacao) e as pecas soltas de cobertura.
 *
 * Legenda:
 *   #  predio, navio ou agua     H  pilha de contentores (5.2 m)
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
  '##....###############HH..############...######',
  '##....###############....############...######',
  '##....###############....############..b######',
  '##....###############....############...######',
  '##..c.###############.HHH############...######',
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

type BlockKind = 'H' | 'C' | 'c' | 'b';

/** Altura e recuo de cada tipo de bloco. O recuo afasta a peca do vizinho. */
const BLOCOS: Record<BlockKind, { h: number; inset: number }> = {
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

  /** O que so' segura gente: a beira do cais, por onde a bala passa. */
  readonly barreiras: AABB[] = [];
  /** A luz que recebe quem anda por aqui. */
  readonly carta: CartaDeLuz;

  private readonly geometrias: THREE.BufferGeometry[];

  constructor(mats: Materiais) {
    const walk = new Uint8Array(COLS * ROWS);
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        walk[r * COLS + c] = '.ATBD'.includes(MAPA[r]![c]!) ? 1 : 0;
      }
    }
    this.nav = new NavGrid(walk, COLS, ROWS, MAP_CELL, -this.halfX, -this.halfZ);

    // Laje grossa ate' a beira do cais; dali em diante e' agua.
    this.colliders.push(new AABB(
      new THREE.Vector3(-this.halfX, -4, -this.halfZ),
      new THREE.Vector3(this.halfX, 0, BEIRA + 0.3),
    ));
    this.barreiras.push(new AABB(
      new THREE.Vector3(-this.halfX, -4, BEIRA - 0.05),
      new THREE.Vector3(this.halfX, 40, BEIRA + 3),
    ));

    const obra = mats.obra();
    const estaleiro = new Estaleiro(obra, mats.sinais, MAPA);
    this.colliders.push(...estaleiro.colisores);
    this.buildBlocks(obra, mats, estaleiro);
    const cozinha = new Cozinha(
      new Tracador(estaleiro.corpos, this.halfX, this.halfZ), estaleiro.lampadas, new THREE.Color(0.29, 0.275, 0.25),
    );
    this.geometrias = mats.montar(obra, cozinha, this.group);
    this.carta = cozinha.carta();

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

  /**
   * As coberturas: celulas iguais viram um retangulo (guloso: estica na linha,
   * depois desce), e o retangulo vira a peca de verdade que tem aquele tamanho. A
   * peca enche a caixa do colisor ate' a borda.
   */
  private buildBlocks(obra: ReturnType<Materiais['obra']>, mats: Materiais, planta: Estaleiro): void {
    const used = new Uint8Array(COLS * ROWS);
    const sorteio = sorteador(1953);
    const tintas = [0xb23a2c, 0x2c6496, 0xd87b2a, 0x3c7d55, 0xd9d2c0, 0x3a4d63];
    let vez = 0;
    const por = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, cor: [number, number, number], casca: Casca): void => {
      const caixa = new AABB(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1), casca);
      this.colliders.push(caixa);
      planta.corpos.push({ min: caixa.min, max: caixa.max, cor: { r: cor[0], g: cor[1], b: cor[2] } });
    };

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

        const { h: alto, inset } = BLOCOS[k];
        const x0 = -this.halfX + c * MAP_CELL + inset, x1 = -this.halfX + (c + w) * MAP_CELL - inset;
        const z0 = -this.halfZ + r * MAP_CELL + inset, z1 = -this.halfZ + (r + h) * MAP_CELL - inset;
        if (k === 'H' || k === 'C') {
          // Bloco largo sao dois contentores lado a lado; pilha, dois andares, cada
          // um da sua cor.
          const lado = h > 1 ? 2 : 1, andares = k === 'H' ? 2 : 1;
          for (let a = 0; a < andares; a++) for (let i = 0; i < lado; i++) {
            const lz = (z1 - z0) / lado, cor = tintas[vez++ % tintas.length]!;
            P.conteiner(obra, mats.sinais, x0, (a * alto) / andares, z0 + i * lz + (i ? 0.02 : 0), x1,
              ((a + 1) * alto) / andares, z0 + (i + 1) * lz - (i < lado - 1 ? 0.02 : 0), cor, sorteio);
          }
          por(x0, 0, z0, x1, alto, z1, [0.2, 0.14, 0.12], 'metal');
        } else if (k === 'c') {
          P.engradado(obra, x0, 0, z0, x1, alto, z1, TINTA.madeira);
          por(x0, 0, z0, x1, alto, z1, [0.34, 0.24, 0.14], 'madeira');
          // Engradado comprido ganha um menor por cima numa ponta: quebra a
          // linha reta e da' um canto alto pra se esconder de pe'.
          if (w * h >= 2 && (c + r) % 2 === 0) {
            const s = 1.3;
            P.engradado(obra, x0 + 0.15, alto, z0 + 0.15, x0 + 0.15 + s, alto + 1, z0 + 0.15 + s, 0xe9d9c2);
            por(x0 + 0.15, alto, z0 + 0.15, x0 + 0.15 + s, alto + 1, z0 + 0.15 + s, [0.34, 0.24, 0.14], 'madeira');
          }
        } else {
          P.pilhaDeChapas(obra, x0, z0, x1, z1, alto, sorteio);
          por(x0, 0, z0, x1, alto, z1, [0.26, 0.2, 0.17], 'metal');
        }
      }
    }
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
    for (const g of this.geometrias) g.dispose();
    this.carta.dispose();
  }
}
