import * as THREE from 'three';
import type { Level } from '../world/Level';
import type { SiteName, TacticalMap } from '../world/TacticalMap';
import type { GrenadeKind } from './Grenades';

/** Celula (coluna, linha) do mapa — e' assim que rotas e posicoes sao escritas. */
export type Cell = readonly [number, number];
export interface Hold { at: Cell; look: Cell }

/** Uma granada da entrada: de que celula ela sai e onde tem que cair. */
export interface Lance {
  tipo: GrenadeKind;
  de: Cell;
  em: Cell;
  /** Sai no caminho, com o time ja' andando; as outras saem antes dele. */
  depois?: true;
}

export interface Rota {
  site: SiteName;
  nome: string;
  /** Por onde passar; onde ESPERAR quem diz e' `Terreno.espera`. */
  pts: Cell[];
  entry: Cell;
  /**
   * As granadas da entrada, na ordem. Da maioria dos esconderijos nao sai nada: o muro que
   * esconde tambem para a granada. Estes `de` sao celulas de onde o lance foi conferido
   * com a fisica do jogo. Mexeu no mapa, confira de novo.
   */
  lances: Lance[];
}
export const ROTAS: Record<string, Rota> = {
  longoA: {
    site: 'A', nome: 'LONGO', pts: [[9, 34], [4, 33]], entry: [5, 12],
    lances: [
      { tipo: 'smoke', de: [2, 20], em: [6, 11] },
      { tipo: 'he', de: [2, 20], em: [8, 9] },
      { tipo: 'flash', de: [2, 19], em: [10, 12] },
    ],
  },
  meioA: {
    site: 'A', nome: 'MEIO', pts: [[23, 31], [23, 24]], entry: [10, 10],
    lances: [
      { tipo: 'smoke', de: [17, 15], em: [11, 12] },
      { tipo: 'he', de: [19, 16], em: [21, 12] },
      { tipo: 'flash', de: [19, 16], em: [9, 12] },
    ],
  },
  corredorB: {
    site: 'B', nome: 'CORREDOR', pts: [[32, 32], [38, 31]], entry: [42, 10],
    lances: [
      { tipo: 'smoke', de: [38, 24], em: [42, 13] },
      { tipo: 'flash', de: [38, 23], em: [42, 14] },
      { tipo: 'he', de: [39, 22], em: [42, 9], depois: true },
      { tipo: 'smoke', de: [42, 20], em: [38, 10], depois: true },
    ],
  },
  meioB: {
    site: 'B', nome: 'MEIO', pts: [[23, 31], [23, 24]], entry: [34, 10],
    lances: [
      { tipo: 'smoke', de: [19, 18], em: [22, 13] },
      { tipo: 'he', de: [19, 16], em: [21, 12] },
      { tipo: 'flash', de: [19, 16], em: [23, 12] },
      { tipo: 'smoke', de: [23, 11], em: [33, 10], depois: true },
    ],
  },
};
export const ROTAS_DO_SITE: Record<SiteName, readonly [string, string]> = { A: ['longoA', 'meioA'], B: ['corredorB', 'meioB'] };

/**
 * Onde a defesa segura cada area, olhando pra entrada mais provavel.
 *
 * Cada posto precisa ENXERGAR o ponto que segura, de pe', com folga dos dois
 * lados. Quatro dos dez postos originais nao enxergavam: um olhava a entrada
 * atraves de um contentor de 2.6 m, outro colado num engradado com caixa por cima —
 * o defensor passava a rodada encarando a parede. Mexeu no mapa ou aqui,
 * confira por script (linha de visada do olho a 1.66 m ate' o `look` a 1 m).
 */
export const HOLDS: Record<SiteName | 'M', Hold[]> = {
  A: [
    { at: [8, 9], look: [5, 15] },
    { at: [2, 6], look: [11, 11] },
    { at: [8, 4], look: [11, 12] },
    { at: [4, 10], look: [5, 15] },
  ],
  B: [
    { at: [36, 10], look: [42, 14] },
    { at: [39, 5], look: [30, 11] },
    { at: [36, 6], look: [30, 11] },
    { at: [42, 9], look: [42, 15] },
  ],
  M: [
    { at: [22, 9], look: [22, 20] },
    { at: [21, 12], look: [22, 20] },
  ],
};

/** Por onde a defesa volta pra retomar. */
export const RETOMADA: Record<SiteName, Cell> = { A: [14, 3], B: [33, 5] };

/** Regiao -> area que ela ameaca. Meio e bases nao denunciam nada. */
export const REGIAO_SITE: Record<string, SiteName> = {
  A: 'A', LONGO: 'A', 'CURTO A': 'A', 'FUNDO A': 'A', PATIO: 'A',
  B: 'B', CORREDOR: 'B', 'FUNDO B': 'B', CONECTOR: 'B',
};

/**
 * O que a defesa faz com gente chegando por uma regiao: `fecha` e' onde a fumaca tapa a
 * passagem, `pega` e' onde quem vem correndo vai estar DOIS SEGUNDOS depois de ouvido, que e'
 * quando o clarao e o estilhaco estouram.
 */
export const UTIL_DEFESA: Record<string, { fecha: Cell; pega: Cell }> = {
  LONGO: { fecha: [5, 16], pega: [5, 13] },
  CORREDOR: { fecha: [41, 17], pega: [42, 13] },
  PATIO: { fecha: [13, 14], pega: [12, 13] },
  'CURTO A': { fecha: [12, 13], pega: [11, 11] },
  CONECTOR: { fecha: [27, 11], pega: [30, 11] },
  MEIO: { fecha: [22, 18], pega: [22, 15] },
};

/** O centro da celula e meio corpo pra cada lado: escondido e' escondido inteiro. */
const FOLGA = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]] as const;
const _p = new THREE.Vector3();

/** O mapa pelos olhos de quem planeja: o que um posto da defesa ve', e onde ninguem ve'. */
export class Terreno {
  private readonly esperas = new Map<string, readonly THREE.Vector3[]>();

  constructor(private readonly map: TacticalMap, private readonly level: Level) {}

  ponto(c: Cell): THREE.Vector3 { return this.map.at(c[0], c[1]); }

  /** Onde um clarao pega a celula inteira: acima do que houver nela. */
  noAlto(c: Cell): THREE.Vector3 {
    const p = this.ponto(c);
    return p.setY(this.level.groundHeightAt(p.x, p.z, 8) + 1.8);
  }

  alvo(l: Lance): THREE.Vector3 { return l.tipo === 'flash' ? this.noAlto(l.em) : this.ponto(l.em); }

  /**
   * Onde o ataque espera a hora de entrar: perto da entrada, fora da vista de todos os
   * postos da defesa, e por um caminho que se expoe pouco. Do melhor pro pior.
   *
   * Eram pontos escritos a mao, e os quatro ficavam na mira de dois a cinco postos. O time
   * parava no descampado, trocava tiro ali mesmo, e quando chegava a hora de entrar ja' nao
   * havia area pra tomar. Calculado, acompanha o mapa e os `HOLDS`. Uma vez por rota.
   */
  espera(rota: string): readonly THREE.Vector3[] {
    const pronta = this.esperas.get(rota);
    if (pronta) return pronta;
    const { nav, attackBase } = this.map, R = ROTAS[rota]!;
    const olhos = [...HOLDS[R.site], ...HOLDS.M].map((h) => this.ponto(h.at).setY(1.66));
    const vista = new Int8Array(nav.walk.length).fill(-1);
    const seVe = (i: number): boolean => {
      if (vista[i] === -1) {
        const p = nav.center(i % nav.cols, Math.floor(i / nav.cols));
        vista[i] = olhos.some((o) => FOLGA.some(([dx, dz]) => this.level.hasLineOfSight(o, _p.set(p.x + dx, 1.6, p.z + dz)))) ? 1 : 0;
      }
      return vista[i] === 1;
    };
    const de = this.ponto(R.pts[R.pts.length - 1]!), entrada = this.ponto(R.entry);
    const daEntrada = nav.passosAte(entrada), daBase = nav.passosAte(attackBase), daRota = nav.passosAte(de);
    // Mais longe da base que a entrada ja' e' do lado de la'.
    const limite = daBase[nav.indice(entrada)]!;
    const perto = [...daEntrada.keys()]
      .filter((i) => daEntrada[i]! >= 0 && daBase[i]! < limite)
      .sort((a, b) => daEntrada[a]! - daEntrada[b]!);
    const lances = new Set(R.lances.filter((l) => !l.depois).map((l) => nav.indice(this.ponto(l.de))));
    const cand: { p: THREE.Vector3; nota: number }[] = [];
    for (const i of perto) {
      if (seVe(i)) continue;
      const p = nav.center(i % nav.cols, Math.floor(i / nav.cols));
      let aVista = 0, ant = de;
      for (const q of nav.findPath(de, p)) {
        const n = Math.ceil(ant.distanceTo(q) / nav.cell);
        for (let k = 1; k <= n; k++) if (seVe(nav.indice(_a.lerpVectors(ant, q, k / n)))) aVista++;
        ant = q;
      }
      // A volta tambem conta: um bom esconderijo do outro lado do galpao nao e' desta rota.
      // E de onde sai granada vale andar mais.
      cand.push({ p, nota: daEntrada[i]! + (daRota[i]! + aVista) / 2 - (lances.has(i) ? 4 : 0) });
      if (cand.length === 24) break;
    }
    const out = cand.sort((a, b) => a.nota - b.nota).slice(0, 6).map((k) => k.p);
    if (out.length === 0) out.push(de);
    this.esperas.set(rota, out);
    return out;
  }
}
const _a = new THREE.Vector3();
