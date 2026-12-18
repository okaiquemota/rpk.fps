import type * as THREE from 'three';
import { HITGROUPS } from '../config';
import type { AABB } from '../core/math';
import type { WeaponDef } from '../weapons/WeaponDefs';

/** Ataque arma a carga; defesa impede. Os lados trocam no meio da partida. */
export type Team = 'atk' | 'def';

export const TEAM_NAME: Record<Team, string> = { atk: 'CORSARIOS', def: 'GUARDA' };
export const TEAM_ROLE: Record<Team, string> = { atk: 'ATAQUE', def: 'DEFESA' };

export const otherTeam = (t: Team): Team => (t === 'atk' ? 'def' : 'atk');

/**
 * Qualquer um que leva tiro no competitivo — bot ou jogador. O CombatSystem e
 * os bots so' enxergam isto; quem e' quem fica no `Competitive`.
 */
export interface Agent {
  readonly id: number;
  readonly name: string;
  readonly team: Team;
  readonly alive: boolean;
  /** Pes. */
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  /** Altura do corpo agora — agachado e' mais baixo, e a caixa acompanha. */
  readonly height: number;
  readonly head: AABB;
  readonly body: AABB;
  eye(out: THREE.Vector3): THREE.Vector3;
}

export type HitGroup = 'head' | 'chest' | 'stomach' | 'legs';

/** Regiao do corpo pela altura do impacto. */
export function hitGroupAt(y: number, feetY: number, height: number, head: boolean): HitGroup {
  if (head) return 'head';
  const f = (y - feetY) / Math.max(height, 0.01);
  if (f >= HITGROUPS.headFrom) return 'head';
  if (f >= HITGROUPS.chestFrom) return 'chest';
  if (f >= HITGROUPS.stomachFrom) return 'stomach';
  return 'legs';
}

export interface TacticalDamage {
  health: number;
  armorLost: number;
}

/**
 * Dano de um impacto, com regiao, distancia e colete.
 *
 * O colete reduz pelo `armorPen` da arma e paga metade do que segurou com a
 * propria durabilidade. Perna nunca e' protegida; cabeca so' com capacete. A
 * faca nao tem bonus de cabeca: golpe e' golpe.
 */
export function tacticalDamage(
  def: WeaponDef, group: HitGroup, falloff: number, armor: number, helmet: boolean, scale = 1,
): TacticalDamage {
  const mult = def.kind === 'melee' ? 1 : HITGROUPS[group];
  let dmg = def.compDamage * mult * falloff * scale;
  let armorLost = 0;
  const protegido = armor > 0 && group !== 'legs' && (group !== 'head' || helmet);
  if (protegido) {
    const reduzido = dmg * def.armorPen;
    armorLost = Math.min(armor, (dmg - reduzido) * 0.5);
    // Colete acabando no meio do impacto deixa passar o resto.
    const segurado = armorLost * 2;
    dmg = dmg - segurado;
  }
  return { health: Math.max(1, Math.round(dmg)), armorLost: Math.round(armorLost) };
}
