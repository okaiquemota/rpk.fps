import * as THREE from 'three';
import { PLAYER } from '../config';
import { clamp, randRange, type AABB } from '../core/math';
import type { Golpe } from '../comp/Boneco';
import { Figura } from '../comp/Figura';
import type { Team } from '../comp/types';
import { Solta } from '../fx/largadas';
import type { Player } from './Player';

/** O quinto personagem de cada time: os quatro bots aliados vestem os outros. */
const PERSONAGEM = 4;

const _vel = new THREE.Vector3();
const _giro = new THREE.Vector3();

/**
 * O corpo do jogador visto de fora.
 *
 * Vivo, a camera mora dentro da cabeca dele: so' a SOMBRA existe, com a arma na mao. Morto,
 * ele aparece e cai como qualquer outro (quem mostra a queda e' a `CameraDaMorte`).
 */
export class CorpoDoJogador {
  private readonly figura = new Figura(PERSONAGEM, 'def');
  private readonly solta = new Solta(this.figura.arma);
  private time: Team = 'def';
  private armaVoa = false;
  private caido = false;

  get group(): THREE.Group { return this.figura.group; }
  /** A arma na mao dele, pra soltar uma igual do mesmo lugar. */
  get arma(): THREE.Mesh { return this.figura.arma; }

  /** Em campo, de pe', com a cor do time. */
  entrar(time: Team, player: Player): void {
    if (time !== this.time) { this.time = time; this.figura.vestirTime(time); }
    this.caido = false;
    this.figura.soSombra = true;
    this.figura.nascer(player.position, player.yaw);
  }

  sair(): void { this.figura.group.visible = false; }

  /** `soltaArma`: a arma da mao cai aqui. No competitivo ela vira item do chao, e quem solta e' ele. */
  tombar(vel: THREE.Vector3, golpe: Golpe, soltaArma: boolean): void {
    const { figura } = this;
    this.caido = true;
    figura.soSombra = false;
    const tinha = figura.arma.visible;
    figura.tombar(vel, golpe);
    this.armaVoa = soltaArma && tinha;
    if (!this.armaVoa) return;
    figura.arma.visible = true;
    _vel.copy(vel).add(_giro.set(randRange(-1, 1), randRange(0.8, 1.8), randRange(-1, 1)));
    this.solta.soltar(_vel, _giro.set(randRange(-4, 4), randRange(-3, 3), randRange(-4, 4)));
  }

  empurrar(g: Golpe): void { if (this.caido) this.figura.empurrar(g); }

  /** Onde o corpo caiu, e quanto ele bateu no chao desde a ultima pergunta (m/s). */
  onde(out: THREE.Vector3): number { return this.figura.caido(out); }

  /** `lance`: ver `PoseDaFigura.lance`. */
  update(dt: number, player: Player, time: Team, lance: number, colisores: readonly AABB[]): void {
    if (!this.figura.group.visible) return;
    if (!player.alive) {
      if (!this.caido) return;
      this.figura.cair(dt, colisores);
      if (this.armaVoa) this.solta.update(dt, colisores);
      return;
    }
    // Rodada nova, ou o respawn do confronto: levanta onde o jogador esta'.
    if (this.caido || time !== this.time) this.entrar(time, player);
    this.figura.vestirArma(player.currentWeaponId);
    this.figura.animar(dt, {
      position: player.position, velocity: player.velocity, yaw: player.yaw, pitch: player.pitch,
      agachado: clamp((PLAYER.heightStand - player.bodyHeight) / (PLAYER.heightStand - PLAYER.heightCrouch), 0, 1),
      arma: player.currentWeaponId, lance,
    });
  }

  /** Aquecimento: os dois figurinos, de corpo e de sombra, em quadro. */
  aquecer(em: THREE.Vector3 | null, sombra = false): void {
    this.figura.osDois(em !== null);
    if (!em) { this.sair(); return; }
    this.figura.nascer(em, 0);
    this.figura.soSombra = sombra;
  }
}
