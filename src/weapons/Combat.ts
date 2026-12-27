import * as THREE from 'three';
import { COMBAT, MELEE, TACTICAL } from '../config';
import { AABB, gaussian, rayAABB } from '../core/math';
import type { Enemy } from '../enemies/Enemy';
import type { EnemyManager } from '../enemies/EnemyManager';
import type { Effects } from '../fx/Effects';
import type { Level } from '../world/Level';
import type { Player } from '../player/Player';
import type { Weapon } from './Weapon';
import type { Agent, HitGroup, Team } from '../comp/types';
import { golpeDeTiro } from '../comp/Boneco';

/** Um pellet que acertou alguem no competitivo. Quem aplica o dano e' o modo. */
export interface AgentHit {
  agent: Agent;
  group: HitGroup;
  point: THREE.Vector3;
  distance: number;
}

/** Um chumbo do tiro: pra onde foi, ate' onde, e em quem. E' o que as outras maquinas precisam pra ver o mesmo tiro. */
export interface Chumbo {
  x: number; y: number; z: number;
  longe: number;
  alvo: Agent | null;
  grupo: HitGroup;
}

export interface EnemyHit {
  enemy: Enemy;
  /** Ponto do primeiro pellet que acertou — onde o numero de dano nasce. */
  point: THREE.Vector3;
  damage: number;
  headshot: boolean;
  killed: boolean;
}

/**
 * Qualquer coisa que possa levar tiro sem ser inimigo — hoje, os alvos do campo
 * de tiro. Fica aqui pra o CombatSystem continuar sendo o unico lugar que
 * decide o que a bala acerta.
 */
export interface ShootableTarget {
  aabb: AABB;
  hittable: boolean;
  onHit(point: THREE.Vector3, damage: number, headshot: boolean): void;
}

export interface ShotReport {
  pellets: number;
  pelletsHit: number;
  totalDamage: number;
  headshots: number;
  kills: Enemy[];
  anyHit: boolean;
  /**
   * Um item por inimigo atingido, com o dano ja' somado.
   * A escopeta acerta ate' nove vezes o mesmo alvo; nove numeros de dano
   * empilhados nao dizem nada — um numero com o total diz.
   */
  hits: EnemyHit[];
  /** Pellets que bateram em geometria do nivel (pra som de ricochete). */
  surfaceHits: number;
  /** Pellets que bateram num alvo de treino. */
  targetHits: number;
  /**
   * Onde cada pellet bateu na geometria do nivel. E' com isso que o campo de
   * tiro mede o agrupamento na parede de padrao.
   */
  surfacePoints: THREE.Vector3[];
  /** Competitivo: cada pellet em bot ou jogador, com a regiao do corpo. */
  agentHits: AgentHit[];
  /** Competitivo: todos eles, tenham ou nao acertado alguem. */
  chumbos: Chumbo[];
}

const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _point = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _knock = new THREE.Vector3();
const WORLD_UP = new THREE.Vector3(0, 1, 0);

/**
 * Resolve o tiro do jogador. Hitscan puro: a bala existe por um frame.
 *
 * Detalhe que importa: o raio sai do OLHO (centro da tela), nao do cano da arma.
 * O tracer e' que sai do cano — visual e fisica separados, como todo FPS faz.
 */
export class CombatSystem {
  /** Alvos que nao sao inimigos (campo de tiro). Vazio na partida normal. */
  private extraTargets: readonly ShootableTarget[] = [];
  /** Competitivo: quem pode levar tiro, e de que time e' quem atira. */
  private agents: readonly Agent[] = [];
  private shooterTeam: Team | null = null;

  constructor(
    private level: Level,
    private enemies: EnemyManager,
    private effects: Effects,
  ) {}

  setExtraTargets(targets: readonly ShootableTarget[]): void {
    this.extraTargets = targets;
  }

  /** Liga o competitivo: bala do jogador passa a procurar estes agentes. */
  setAgents(agents: readonly Agent[], shooterTeam: Team | null): void {
    this.agents = agents;
    this.shooterTeam = shooterTeam;
  }

  fire(player: Player, weapon: Weapon, muzzleWorld: THREE.Vector3, scale = 1): ShotReport {
    const report: ShotReport = {
      pellets: weapon.def.pellets, pelletsHit: 0, totalDamage: 0,
      headshots: 0, kills: [], anyHit: false, surfaceHits: 0, targetHits: 0, surfacePoints: [], hits: [],
      agentHits: [], chumbos: [],
    };

    const origin = player.eyePosition;
    const forward = player.forward();
    const spread = weapon.currentSpread(player.spreadContext, TACTICAL.spread);

    // Base ortonormal pra espalhar os pellets em torno da direcao de mira.
    _right.crossVectors(forward, WORLD_UP).normalize();
    if (_right.lengthSq() < 0.0001) _right.set(1, 0, 0);
    _up.crossVectors(_right, forward).normalize();

    const targets = this.enemies.targetables();
    const folga = weapon.isMelee ? MELEE.folga : 0;

    for (let i = 0; i < weapon.def.pellets; i++) {
      _dir.copy(forward);
      if (spread > 0) {
        _dir.addScaledVector(_right, gaussian() * spread);
        _dir.addScaledVector(_up, gaussian() * spread);
        _dir.normalize();
      }

      const maxDist = Math.min(weapon.def.range, COMBAT.maxRange);
      let closest = maxDist;
      let hitEnemy: Enemy | null = null;
      let hitTarget: ShootableTarget | null = null;
      let hitAgent: Agent | null = null;
      let group: HitGroup = 'chest';

      // --- geometria do nivel ---
      closest = this.level.tocar(origin, _dir, closest, _normal);
      const parede = this.level.tocada;

      // --- inimigos (podem estar na frente da parede) ---
      for (const enemy of targets) {
        const t = enemy.silhueta.toca(origin, _dir, closest, folga);
        if (t >= 0) { closest = t; hitEnemy = enemy; group = enemy.silhueta.grupo; }
      }

      // --- competitivo ---
      for (const a of this.agents) {
        if (!a.alive || a.team === this.shooterTeam) continue;
        const t = a.silhueta.toca(origin, _dir, closest, folga);
        if (t >= 0) { closest = t; hitAgent = a; hitEnemy = null; group = a.silhueta.grupo; }
      }

      // --- alvos de treino ---
      for (const target of this.extraTargets) {
        if (!target.hittable) continue;
        const t = rayAABB(origin, _dir, target.aabb, closest);
        if (t >= 0 && t < closest) {
          closest = t;
          hitEnemy = null;
          hitAgent = null;
          hitTarget = target;
        }
      }

      _point.copy(origin).addScaledVector(_dir, closest);
      if (this.shooterTeam) report.chumbos.push({ x: _dir.x, y: _dir.y, z: _dir.z, longe: closest, alvo: hitAgent, grupo: group });

      if (hitAgent) {
        report.agentHits.push({ agent: hitAgent, group, point: _point.clone(), distance: closest });
        this.effects.blood(_point, _dir, group === 'head' || weapon.def.pellets > 1);
        report.pelletsHit++;
        report.anyHit = true;
        if (group === 'head') report.headshots++;
      } else if (hitEnemy) {
        const headshot = group === 'head';
        const damage = weapon.def.damage * scale
          * weapon.damageAt(closest)
          * player.stats.damageMult
          * (headshot ? COMBAT.headshotMultiplier * player.stats.headshotMult : 1);

        const result = hitEnemy.takeDamage(damage);
        _knock.copy(_dir).setY(0).normalize();
        hitEnemy.applyKnockback(_knock, weapon.def.kickback * 8);
        // Este tiro matou (ou o chumbo anterior ja' tinha matado): o corpo vai com ele.
        if (!hitEnemy.isAlive) hitEnemy.empurrar(golpeDeTiro(weapon.def.id, headshot, _dir, _point));

        this.effects.blood(_point, _dir, headshot || weapon.def.pellets > 1);

        report.pelletsHit++;
        report.totalDamage += result.applied;
        report.anyHit = true;
        if (headshot) report.headshots++;
        if (result.killed) report.kills.push(hitEnemy);

        const entry = report.hits.find((x) => x.enemy === hitEnemy);
        if (entry) {
          entry.damage += result.applied;
          entry.headshot ||= headshot;
          entry.killed ||= result.killed;
        } else {
          report.hits.push({
            enemy: hitEnemy, point: _point.clone(),
            damage: result.applied, headshot, killed: result.killed,
          });
        }
      } else if (hitTarget) {
        const damage = weapon.def.damage * weapon.damageAt(closest) * player.stats.damageMult;
        const headshot = _point.y >= hitTarget.aabb.min.y
          + (hitTarget.aabb.max.y - hitTarget.aabb.min.y) * COMBAT.headHeightFraction;
        hitTarget.onHit(_point.clone(), damage, headshot);
        this.effects.impact(_point, _normal.copy(_dir).negate(), _dir, hitTarget.aabb, false);
        report.pelletsHit++;
        report.targetHits++;
        report.anyHit = true;
        if (headshot) report.headshots++;
      } else if (closest < maxDist) {
        // Um buraco por pellet empilha 9 decais no mesmo palmo de parede e vira
        // uma mancha preta; espalhar em alguns ja' le' como padrao de chumbo.
        const withDecal = !weapon.isMelee && (weapon.def.pellets === 1 || i % 3 === 0);
        this.effects.impact(_point, _normal, _dir, parede, withDecal, weapon.def.pellets > 1 ? 0.55 : weapon.def.muzzleScale > 1.2 ? 1.3 : 1);
        report.surfaceHits++;
        report.surfacePoints.push(_point.clone());
      }

      // Um tracer por pellet polui demais na escopeta; um a cada tres resolve.
      if (!weapon.isMelee && (weapon.def.pellets === 1 || i % 3 === 0)) {
        this.effects.tracer(muzzleWorld, _point);
      }
    }

    return report;
  }

}
