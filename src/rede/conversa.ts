import { BOTS, ECONOMY, type BotLevel } from '../config';
import type { GrenadeKind } from '../comp/Grenades';
import type { HitGroup, Team } from '../comp/types';
import { WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from '../weapons/WeaponDefs';
import type { SiteName } from '../world/TacticalMap';
import type { BuyItem } from '../ui/CompHUD';
import type { ComoAcabou } from '../ui/Placar';

/**
 * O que as paginas de uma partida dizem umas pras outras, fora as fotos (`retrato.ts`).
 *
 * Tudo que chega veio de outra maquina, e ninguem garante que ela roda este jogo: cada campo passa
 * por uma conferencia, e recado fora do combinado e' jogado fora. Os tipos do resto do codigo saem
 * das duas tabelas daqui, entao o que se confere e o que se usa nunca discordam.
 */

type Campo<T> = (v: unknown) => T;
type De<S> = { [K in keyof S]: S[K] extends Campo<infer T> ? T : never };
type Recado<S> = { [K in keyof S]: { t: K } & De<S[K]> }[keyof S];

export type V3 = [number, number, number];
/** Um chumbo: rumo (x, y, z), ate' onde foi, quem pegou (-1: ninguem) e onde (`GRUPOS`). */
export type ChumboNoFio = [number, number, number, number, number, number];
export const GRUPOS: readonly HitGroup[] = ['head', 'chest', 'stomach', 'legs'];

const ruim = (): never => { throw new Error('recado fora do combinado'); };
const numero = (de: number, ate: number): Campo<number> => (v) => (typeof v === 'number' && v >= de && v <= ate ? v : ruim());
const inteiro = (de: number, ate: number): Campo<number> => (v) => (Number.isInteger(v) && (v as number) >= de && (v as number) <= ate ? v as number : ruim());
const texto = (ate: number): Campo<string> => (v) => (typeof v === 'string' && v.length <= ate ? v : ruim());
const sim: Campo<boolean> = (v) => (typeof v === 'boolean' ? v : ruim());
const umDe = <T>(quais: readonly T[]): Campo<T> => (v) => (quais.includes(v as T) ? v as T : ruim());
const talvez = <T>(c: Campo<T>): Campo<T | null> => (v) => (v === null || v === undefined ? null : c(v));
const lista = <T>(c: Campo<T>, ate: number): Campo<T[]> => (v) => (Array.isArray(v) && v.length <= ate ? v.map((x) => c(x)) : ruim());
const objeto = <S extends Record<string, Campo<unknown>>>(campos: S): Campo<De<S>> => (v) => {
  if (typeof v !== 'object' || v === null) return ruim();
  const fora: Record<string, unknown> = {};
  for (const k in campos) fora[k] = campos[k]!((v as Record<string, unknown>)[k]);
  return fora as De<S>;
};
const ponto: Campo<V3> = (v) => (lista(numero(-1000, 1000), 3)(v).length === 3 ? v as V3 : ruim());
const chumbo: Campo<ChumboNoFio> = (v) => (lista(numero(-1, 500), 6)(v).length === 6 ? v as ChumboNoFio : ruim());

const quem = inteiro(0, 9);
const ninguem = inteiro(-1, 9);
const time = umDe<Team>(['atk', 'def']);
const arma = umDe<WeaponId>(WEAPON_ORDER);
const granada = umDe<GrenadeKind>(['he', 'flash', 'smoke']);
const nivel = umDe(Object.keys(BOTS.levels) as BotLevel[]);
const rumo = numero(-7, 7);
const municao = inteiro(0, 999);
/** O chao tem lugar pra dezesseis armas. */
const vaga = inteiro(0, 15);
const numeroDaGranada = inteiro(0, 1e7);
const ITENS: readonly BuyItem[] = ['vest', 'vesthelm', 'kit', ...WEAPON_ORDER.filter((id) => WEAPON_DEFS[id].price > 0)];

/** Quem criou a sala conta. */
const CONTA = {
  /** Quem esta' na sala, e onde cada um senta. */
  sala: {
    voce: ninguem, nivel, jogando: sim,
    gente: lista(objeto({ id: quem, nome: texto(14), dona: sim, ping: inteiro(0, 9999) }), 10),
  },
  /** A partida vai comecar pra voce (do zero, ou no meio dela). */
  comecar: {
    voce: quem,
    assentos: lista(objeto({ id: quem, nome: texto(14), time, humano: sim }), 10),
    historico: lista(objeto({ v: time, como: umDe<ComoAcabou>(['elimination', 'bomb', 'defuse', 'time']), nossa: sim }), 60),
  },
  /** Trocou quem joga num assento: alguem entrou, ou saiu e ficou o bot. */
  assento: { id: quem, nome: texto(14), humano: sim },
  /** `pontos`: do ataque e da defesa de agora. */
  rodada: {
    n: inteiro(1, 200), pontos: lista(inteiro(0, 99), 2), carga: quem,
    lugares: lista(objeto({ id: quem, time, x: numero(-200, 200), z: numero(-200, 200), yaw: rumo }), 10),
  },
  /** Quem ja' apertou Enter pra nao esperar. */
  prontos: { q: lista(quem, 10) },
  valendo: {},
  fim: { v: time, como: umDe<ComoAcabou>(['elimination', 'bomb', 'defuse', 'time']), q: ninguem, motivo: texto(40) },
  acabou: {},
  /** Quem criou a sala largou a partida no meio: todo mundo volta pra sala. */
  parou: {},
  /** O placar, de tempos em tempos. Dinheiro e arma, so' do proprio time. */
  tabela: {
    linhas: lista(objeto({
      id: quem, k: municao, d: municao, a: municao, dano: numero(0, 1e6), c: municao, m: municao, p: municao, x: municao,
      grana: talvez(inteiro(0, ECONOMY.max)), arma: talvez(arma), ping: inteiro(-1, 9999),
    }), 10),
  },

  // ---- o que se ve' e se ouve ----
  /** `forte`: a estocada da faca. */
  tiro: { q: quem, a: arma, o: ponto, p: lista(chumbo, 12), forte: sim },
  granada: { n: numeroDaGranada, k: granada, q: quem, o: ponto, v: ponto },
  estoura: { n: numeroDaGranada, k: granada, q: ninguem, p: ponto },
  /** `dir` vazio: explosao. `aj`: quem leva assistencia. `tirei`: quanto a vitima tinha tirado de quem a matou. */
  abate: {
    q: ninguem, v: quem, a: arma, c: sim, dir: talvez(ponto), onde: ponto, forca: numero(0, 500),
    aj: lista(quem, 10), tirei: inteiro(0, 9999),
  },
  /** Uma arma cai no chao, na vaga `i`. `r`: o giro com que ela sai. */
  cai: { i: vaga, a: arma, p: ponto, r: lista(numero(-1.01, 1.01), 4), v: ponto, g: ponto, m: municao, s: municao },
  sumiu: { i: vaga },
  carga: { q: quem },
  solta: { p: ponto, de: ponto, y: rumo, v: ponto, g: ponto },
  armou: { q: quem, p: ponto, s: umDe<SiteName>(['A', 'B']), y: rumo },
  desarmou: { q: quem },
  explodiu: {},

  // ---- so' com voce ----
  dano: { v: numero(0, 9999), c: numero(0, 200), de: ponto, vida: numero(0, 100) },
  /** Sua granada acertou alguem. */
  acerto: { p: ponto, v: numero(0, 9999), m: sim },
  grana: { v: inteiro(-99999, 99999), m: texto(40), tem: inteiro(0, ECONOMY.max) },
  /** Tudo que voce carrega agora. `cheia`: municao inclusive. `usa`: saque esta. */
  bolsa: {
    armas: lista(objeto({ a: arma, m: municao, s: municao }), 14), colete: numero(0, 100), capacete: sim, kit: sim,
    grana: inteiro(0, ECONOMY.max), cheia: sim, usa: talvez(arma), som: umDe(['', 'compra', 'pega'] as const),
  },
  radio: { q: texto(14), m: texto(80) },
};

/** Quem entrou pede. */
const PEDE = {
  ola: { nome: texto(14) },
  /** Quer sentar ali. */
  lugar: { id: quem },
  pronto: {},
  /** `h`: que horas a tela dele mostrava, no relogio de quem criou a sala. */
  tiro: { h: numero(0, 1e9), a: arma, o: ponto, p: lista(chumbo, 12), forte: sim },
  granada: { n: numeroDaGranada, k: granada, o: ponto, v: ponto },
  compra: { i: umDe(ITENS) },
  /** O que esta' na mao, ou a carga. */
  larga: { m: municao, s: municao },
  pega: { i: vaga },
};

export type Acontecimento = Recado<typeof CONTA>;
export type Pedido = Recado<typeof PEDE>;

const conferir = <S extends Record<string, Record<string, Campo<unknown>>>>(tabela: S, m: unknown): Recado<S> => {
  const t = (m as { t?: unknown } | null)?.t;
  if (typeof t !== 'string' || !Object.hasOwn(tabela, t)) return ruim();
  return { t, ...objeto(tabela[t]!)(m) } as Recado<S>;
};
/** Confere um recado de quem criou a sala. Fora do combinado, estoura. */
export const lerAcontecimento = (m: unknown): Acontecimento => conferir(CONTA, m);
/** Confere um pedido de quem entrou. Fora do combinado, estoura. */
export const lerPedido = (m: unknown): Pedido => conferir(PEDE, m);

const milesimo = (v: number): number => Math.round(v * 1000) / 1000;
export const v3 = (p: { x: number; y: number; z: number }): V3 => [milesimo(p.x), milesimo(p.y), milesimo(p.z)];
/** Rumo entre -pi e pi. */
export const volta = (a: number): number => Math.round(Math.atan2(Math.sin(a), Math.cos(a)) * 10000) / 10000;
/** Municao que cabe no fio: a infinita vira o maior numero que ele aceita. */
export const noFio = (n: number): number => Math.max(0, Math.min(999, Math.round(n)));
