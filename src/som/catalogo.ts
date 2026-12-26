import * as M from './banda';
import {
  armaNoChao, arremesso, bipe, capsula, capsulaDePlastico, carne, corpoNoChao, facada, facaNaParede, facaNoAr,
  ferragem, gas, impacto, mergulho, passo, pulo, ricochete, tombo, zumbido, zunido,
} from './batidas';
import { Sorte, type Onda } from './dsp';
import * as P from './porto';
import { clarao, DISPAROS, explosao, tiro } from './tiros';
import { dor, morte, ofego, rosnado } from './vozes';

/** Mono, ou um lado pra cada ouvido. */
export type Tomada = Onda | readonly [Onda, Onda];

/** Um som do jogo: quantas versoes dele existem, como se faz e onde ele senta na mistura. */
export interface Ficha {
  n: number;
  faz: (s: Sorte) => Tomada;
  /** Volume do pico, em dB. Com lugar no mundo, e' o volume a `perto` metros dele. */
  db: number;
  /** Quanto o lugar responde, em dB abaixo do proprio som. Ausente: som sem lugar. */
  eco?: number;
  perto?: number;
  /** Quanto a altura varia de um toque pro outro. */
  varia?: number;
}

/**
 * A mesa de som. Mexer no equilibrio do jogo e' mexer aqui, e so' aqui.
 *
 * O que manda na escala: o tiro na mao em -3, o passo de quem vem em -12 a 3 m (a 20 m ele
 * ainda passa por cima do vento), a interface sempre abaixo do tiroteio.
 */
export const CATALOGO = {
  // ---- armas
  'tiro-rifle': { n: 4, faz: (s) => tiro(DISPAROS.rifle, s), db: -3, eco: -11, perto: 9, varia: 0.02 },
  'tiro-pistol': { n: 4, faz: (s) => tiro(DISPAROS.pistol, s), db: -5, eco: -11, perto: 7, varia: 0.02 },
  'tiro-deagle': { n: 3, faz: (s) => tiro(DISPAROS.deagle, s), db: -2.5, eco: -9, perto: 9, varia: 0.02 },
  'tiro-smg': { n: 4, faz: (s) => tiro(DISPAROS.smg, s), db: -5.5, eco: -13, perto: 7, varia: 0.025 },
  'tiro-shotgun': { n: 3, faz: (s) => tiro(DISPAROS.shotgun, s), db: -2, eco: -9, perto: 9, varia: 0.02 },
  'tiro-sniper': { n: 3, faz: (s) => tiro(DISPAROS.sniper, s), db: -1, eco: -7, perto: 13, varia: 0.015 },
  solta: { n: 2, faz: (s) => ferragem('solta', s), db: -17, eco: -14, perto: 2, varia: 0.05 },
  encaixa: { n: 3, faz: (s) => ferragem('encaixa', s), db: -14, eco: -14, perto: 2, varia: 0.05 },
  puxa: { n: 2, faz: (s) => ferragem('puxa', s), db: -15, eco: -14, perto: 2, varia: 0.05 },
  bate: { n: 3, faz: (s) => ferragem('bate', s), db: -13, eco: -13, perto: 2, varia: 0.05 },
  cartucho: { n: 3, faz: (s) => ferragem('cartucho', s), db: -16, eco: -14, perto: 2, varia: 0.06 },
  saca: { n: 3, faz: (s) => ferragem('saca', s), db: -19, eco: -16, perto: 2, varia: 0.06 },
  seco: { n: 2, faz: (s) => ferragem('seco', s), db: -17, eco: -16, perto: 2, varia: 0.05 },
  // ---- bala chegando
  'impacto-concreto': { n: 5, faz: (s) => impacto('concreto', s), db: -11, eco: -9, perto: 3.4, varia: 0.12 },
  'impacto-tijolo': { n: 4, faz: (s) => impacto('tijolo', s), db: -11, eco: -9, perto: 3.4, varia: 0.12 },
  'impacto-reboco': { n: 4, faz: (s) => impacto('reboco', s), db: -12, eco: -10, perto: 3.4, varia: 0.12 },
  'impacto-metal': { n: 5, faz: (s) => impacto('metal', s), db: -11, eco: -7, perto: 3.6, varia: 0.14 },
  'impacto-madeira': { n: 4, faz: (s) => impacto('madeira', s), db: -11, eco: -10, perto: 3.4, varia: 0.12 },
  'impacto-vidro': { n: 3, faz: (s) => impacto('vidro', s), db: -9, eco: -8, perto: 4, varia: 0.08 },
  ricochete: { n: 5, faz: ricochete, db: -19, eco: -5, perto: 4, varia: 0.1 },
  zunido: { n: 4, faz: zunido, db: -9, eco: -14, perto: 1.6, varia: 0.1 },
  capsula: { n: 4, faz: capsula, db: -24, eco: -10, perto: 1.8, varia: 0.08 },
  'capsula-plastico': { n: 3, faz: capsulaDePlastico, db: -22, eco: -12, perto: 1.8, varia: 0.08 },
  carne: { n: 4, faz: (s) => carne(false, s), db: -12, eco: -13, perto: 5, varia: 0.08 },
  'carne-cabeca': { n: 3, faz: (s) => carne(true, s), db: -9, eco: -10, perto: 6, varia: 0.06 },
  // ---- corpo
  'passo-concreto': { n: 7, faz: (s) => passo('concreto', s), db: -11, eco: -11, perto: 3, varia: 0.07 },
  'passo-metal': { n: 5, faz: (s) => passo('metal', s), db: -13, eco: -8, perto: 3.2, varia: 0.06 },
  'passo-madeira': { n: 5, faz: (s) => passo('madeira', s), db: -11, eco: -11, perto: 3, varia: 0.07 },
  'tombo-concreto': { n: 2, faz: (s) => tombo('concreto', s), db: -9, eco: -11, perto: 3, varia: 0.06 },
  'tombo-metal': { n: 2, faz: (s) => tombo('metal', s), db: -8, eco: -8, perto: 3, varia: 0.06 },
  'tombo-madeira': { n: 2, faz: (s) => tombo('madeira', s), db: -9, eco: -11, perto: 3, varia: 0.06 },
  pulo: { n: 3, faz: pulo, db: -14, eco: -14, perto: 2.4, varia: 0.07 },
  'corpo-chao': { n: 4, faz: corpoNoChao, db: -9, eco: -10, perto: 4, varia: 0.08 },
  'arma-chao': { n: 4, faz: armaNoChao, db: -13, eco: -9, perto: 3.4, varia: 0.12 },
  dor: { n: 5, faz: dor, db: -14, eco: -12, perto: 5, varia: 0.05 },
  morte: { n: 5, faz: morte, db: -11, eco: -9, perto: 6, varia: 0.05 },
  rosnado: { n: 4, faz: rosnado, db: -13, eco: -8, perto: 6, varia: 0.1 },
  ofego: { n: 2, faz: ofego, db: -23, varia: 0.05 },
  coracao: { n: 1, faz: M.coracao, db: -13, varia: 0.02 },
  // ---- faca e granada
  'faca-ar': { n: 3, faz: (s) => facaNoAr(false, s), db: -19, eco: -18, perto: 2, varia: 0.08 },
  'faca-ar-forte': { n: 2, faz: (s) => facaNoAr(true, s), db: -17, eco: -17, perto: 2, varia: 0.06 },
  facada: { n: 3, faz: facada, db: -10, eco: -13, perto: 3, varia: 0.06 },
  'faca-parede': { n: 3, faz: facaNaParede, db: -13, eco: -9, perto: 3, varia: 0.08 },
  pino: { n: 2, faz: (s) => ferragem('pino', s), db: -16, eco: -15, perto: 2, varia: 0.05 },
  arremesso: { n: 2, faz: arremesso, db: -18, eco: -18, perto: 2, varia: 0.08 },
  quica: { n: 4, faz: (s) => ferragem('quica', s), db: -12, eco: -9, perto: 4, varia: 0.1 },
  explosao: { n: 3, faz: (s) => explosao(false, s), db: 0, eco: -7, perto: 13, varia: 0.05 },
  'explosao-carga': { n: 1, faz: (s) => explosao(true, s), db: 1, eco: -6, perto: 30, varia: 0.02 },
  clarao: { n: 2, faz: clarao, db: -2, eco: -7, perto: 11, varia: 0.04 },
  gas: { n: 2, faz: gas, db: -11, eco: -10, perto: 5, varia: 0.05 },
  mergulho: { n: 2, faz: mergulho, db: -9, eco: -10, perto: 6, varia: 0.06 },
  // ---- carga
  bipe: { n: 1, faz: (s) => bipe(2050, s), db: -13, eco: -9, perto: 7 },
  tecla: { n: 3, faz: (s) => ferragem('tecla', s), db: -17, eco: -10, perto: 4, varia: 0.02 },
  alicate: { n: 3, faz: (s) => ferragem('alicate', s), db: -15, eco: -11, perto: 4, varia: 0.06 },
  // ---- tela
  mala: { n: 2, faz: (s) => ferragem('mala', s), db: -16, varia: 0.04 },
  zumbido: { n: 1, faz: zumbido, db: -31 },
  clique: { n: 2, faz: (s) => ferragem('clique', s), db: -18, varia: 0.03 },
  passa: { n: 2, faz: (s) => ferragem('passa', s), db: -31, varia: 0.04 },
  compra: { n: 2, faz: (s) => ferragem('compra', s), db: -17, varia: 0.02 },
  nega: { n: 1, faz: (s) => ferragem('nega', s), db: -19 },
  acerto: { n: 3, faz: (s) => ferragem('acerto', s), db: -15, varia: 0.03 },
  'acerto-cabeca': { n: 2, faz: (s) => ferragem('acertoCabeca', s), db: -12, varia: 0.02 },
  bigorna: { n: 2, faz: (s) => ferragem('bigorna', s), db: -11 },
  radio: { n: 3, faz: (s) => ferragem('radio', s), db: -25, varia: 0.06 },
  // ---- porto
  mar: { n: 1, faz: P.mar, db: -20, perto: 16 },
  vento: { n: 1, faz: (s) => [P.vento(s), P.vento(s)], db: -21 },
  maquinas: { n: 1, faz: P.maquinas, db: -27 },
  apito: { n: 2, faz: P.apito, db: -28, eco: 4, perto: 60, varia: 0.05 },
  gaivota: { n: 6, faz: P.gaivota, db: -27, eco: -3, perto: 12, varia: 0.12 },
  'ferro-longe': { n: 5, faz: P.ferroLonge, db: -23, eco: 3, perto: 26, varia: 0.12 },
  rangido: { n: 3, faz: P.rangido, db: -26, eco: -2, perto: 14, varia: 0.12 },
  // ---- banda
  bumbo: { n: 2, faz: M.bumbo, db: -5 },
  casco: { n: 2, faz: M.casco, db: -5, eco: -7 },
  rebite: { n: 4, faz: M.rebite, db: -17, eco: -8 },
  corrente: { n: 4, faz: M.corrente, db: -21, eco: -14 },
  valvula: { n: 3, faz: M.valvula, db: -11, eco: -9 },
  baixo: { n: 3, faz: M.baixo, db: -11 },
  cordas: { n: 2, faz: M.cordas, db: -18, eco: -9 },
  trompa: { n: 2, faz: M.trompa, db: -13, eco: -5 },
  subida: { n: 1, faz: M.subida, db: -13, eco: -10 },
  'grave-lento': { n: 1, faz: M.mergulhoGrave, db: -6 },
  sino: { n: 1, faz: M.sino, db: -17, eco: -5 },
} satisfies Record<string, Ficha>;

export type NomeDeSom = keyof typeof CATALOGO;
export const ficha = (nome: NomeDeSom): Ficha => CATALOGO[nome];

/** Uma das versoes de um som. A semente vem do nome: o mesmo som em toda carga, e medir hoje vale amanha. */
export function fazerTomada(nome: NomeDeSom, i: number): Tomada {
  let semente = 17 + i * 7919;
  for (let k = 0; k < nome.length; k++) semente = Math.imul(semente ^ nome.charCodeAt(k), 16777619);
  return ficha(nome).faz(new Sorte(semente));
}
