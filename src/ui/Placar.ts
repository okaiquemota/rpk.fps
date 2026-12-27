import { COMP } from '../config';
import { otherTeam, TEAM_NAME, type Team } from '../comp/types';
import { WEAPON_DEFS, type WeaponId } from '../weapons/WeaponDefs';
import { weaponIcon } from './weaponIcons';
import { ICONE } from './icones';
import { dinheiro, el, frase } from './texto';

export interface ScoreRow {
  name: string;
  team: Team;
  isPlayer: boolean;
  alive: boolean;
  kills: number;
  deaths: number;
  assists: number;
  /** Dano medio por rodada: conta quem ajuda sem levar o abate. */
  damage: number;
  /** Quantas vezes foi o destaque da rodada. */
  mvps: number;
  /** Dinheiro so' aparece pros aliados — `null` pros adversarios. */
  money: number | null;
  weapon: WeaponId | null;
  carrying: boolean;
  /** Milesimos ate' quem criou a sala. `null` em bot, e sem gente de longe. */
  ping: number | null;
}

export type ComoAcabou = 'elimination' | 'bomb' | 'defuse' | 'time';

/** Uma rodada ja' jogada. `nossa` porque os lados trocam no meio da partida. */
export interface RodadaJogada { vencedor: Team; como: ComoAcabou; nossa: boolean }

export interface DadosDoPlacar {
  rows: ScoreRow[];
  us: number;
  them: number;
  playerTeam: Team;
  historico: readonly RodadaJogada[];
}

const ICONE_DO_FIM: Record<ComoAcabou, string> = {
  elimination: ICONE.caveira, bomb: ICONE.carga, defuse: ICONE.kit, time: ICONE.relogio,
};

export const ICONE_DO_TIME: Record<Team, string> = { atk: ICONE.corsarios, def: ICONE.guarda };

/**
 * O placar completo: seu time em cima, as rodadas no meio, o adversario
 * embaixo. O mesmo serve pro Tab e pra tela de fim de partida.
 */
export function montarPlacar(root: HTMLElement, d: DadosDoPlacar): void {
  root.replaceChildren();
  // Com gente de longe, mais uma coluna: quem e' bot, e a que distancia esta' quem nao e'.
  const tabela = el('div', d.rows.some((r) => r.ping !== null) ? 'tabela online' : 'tabela', root);
  bloco(tabela, d, d.playerTeam, d.us);
  rodadas(tabela, d.historico);
  bloco(tabela, d, otherTeam(d.playerTeam), d.them);
}

function bloco(root: HTMLElement, d: DadosDoPlacar, team: Team, pontos: number): void {
  const sec = el('div', '', root);
  sec.dataset.time = team;
  const cab = el('div', 'cabeca', sec);
  cab.innerHTML = ICONE_DO_TIME[team];
  el('b', '', cab, frase(TEAM_NAME[team]));
  el('span', '', cab, team === 'atk' ? 'no ataque' : 'na defesa');
  el('strong', '', cab, String(pontos));

  const online = d.rows.some((r) => r.ping !== null);
  const rot = el('div', 'linha rotulos', sec);
  for (const t of ['Jogador', '', 'Dinheiro', 'Abates', 'Assist.', 'Mortes', 'Dano', 'Destaque', ...(online ? ['Ping'] : [])]) el('span', '', rot, t);

  const linhas = d.rows.filter((r) => r.team === team)
    .sort((a, b) => b.kills - a.kills || b.damage - a.damage || a.deaths - b.deaths);
  for (const r of linhas) {
    const l = el('div', 'linha', sec);
    if (r.isPlayer) l.classList.add('eu');
    if (!r.alive) l.classList.add('fora');
    const nome = el('span', '', l, r.name);
    if (r.carrying) {
      const m = el('i', 'marca-carga', nome);
      m.innerHTML = ICONE.carga;
    }
    const arma = el('span', '', l);
    if (r.weapon) {
      const img = el('img', '', arma);
      img.src = weaponIcon(r.weapon);
      img.alt = WEAPON_DEFS[r.weapon].name;
    }
    el('span', '', l, r.money === null ? '' : dinheiro(r.money));
    for (const n of [r.kills, r.assists, r.deaths, Math.round(r.damage)]) el('span', '', l, String(n));
    const est = el('span', 'estrelas', l);
    if (r.mvps > 0) {
      est.innerHTML = ICONE.estrela;
      est.append(String(r.mvps));
    }
    if (online) el('span', '', l, r.ping === null ? 'bot' : String(r.ping));
  }
}

/**
 * Uma coluna por rodada: a casa de cima acende quando foi nossa, a de baixo
 * quando foi deles, e o icone diz como acabou. O risco no meio e' a troca de lado.
 */
function rodadas(root: HTMLElement, historico: readonly RodadaJogada[]): void {
  const faixa = el('div', 'rodadas', root);
  const total = COMP.roundsToWin * 2 - 1;
  for (let i = 0; i < total; i++) {
    if (i === COMP.halfRounds) el('u', '', faixa);
    const r = historico[i];
    const col = el('div', '', faixa);
    for (const nossa of [true, false]) {
      const casa = el('i', '', col);
      if (r && r.nossa === nossa) {
        casa.dataset.time = r.vencedor;
        casa.innerHTML = ICONE_DO_FIM[r.como];
      }
    }
  }
}
