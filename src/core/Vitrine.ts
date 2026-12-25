import * as THREE from 'three';
import type { Bot, JeitoDePosar } from '../comp/Bot';
import type { Team } from '../comp/types';
import type { ShootingRange } from '../modes/ShootingRange';
import type { WeaponId } from '../weapons/WeaponDefs';
import type { Level } from '../world/Level';
import type { GameMode } from './Game';

/**
 * O cenario vivo atras do menu: o proprio jogo, com o elenco parado na pose e
 * uma camera que respira.
 *
 * Nada aqui e' feito so' pro menu — mapa, bonecos e armas sao os da partida,
 * emprestados. Escolher um modo na pilha troca de cena: cada um mostra o lugar
 * onde ele acontece e quem espera la'.
 */

interface Figura {
  /** Deslocamento do centro do grupo, em metros: direita e fundo, na camera. */
  x: number;
  fundo: number;
  /** Quanto o corpo vira em relacao a` camera, em radianos. */
  giro: number;
  arma: WeaponId;
  jeito: JeitoDePosar;
}

interface Cena {
  mapa: 'estaleiro' | 'arena' | 'campo';
  /** Olho e alvo da camera. O grupo fica no alvo, no chao. */
  olho: [number, number, number];
  alvo: [number, number, number];
  fov: number;
  time: Team | 'sorteio';
  figuras: Figura[];
}

const ELENCO: Figura[] = [
  { x: 0.05, fundo: 0, giro: -0.12, arma: 'rifle', jeito: 'descanso' },
  { x: -1.02, fundo: 0.55, giro: 0.3, arma: 'shotgun', jeito: 'descanso' },
  { x: 1.08, fundo: 0.6, giro: -0.42, arma: 'smg', jeito: 'descanso' },
  { x: -1.95, fundo: 1.75, giro: 0.5, arma: 'sniper', jeito: 'descanso' },
  { x: 2.05, fundo: 1.9, giro: -0.6, arma: 'rifle', jeito: 'mirando' },
];

const CENAS: Record<GameMode, Cena> = {
  comp: {
    mapa: 'estaleiro', olho: [7.2, 1.35, 30.6], alvo: [2.2, 1.12, 28.6], fov: 34,
    time: 'sorteio', figuras: ELENCO,
  },
  firefight: {
    mapa: 'arena', olho: [10, 1.3, 14], alvo: [5.6, 1.1, 10.4], fov: 34, time: 'def',
    figuras: [
      { x: -0.75, fundo: 0, giro: 0.05, arma: 'rifle', jeito: 'mirando' },
      { x: 0.7, fundo: 0.5, giro: -0.05, arma: 'rifle', jeito: 'agachado' },
      { x: 1.9, fundo: 2.4, giro: -0.1, arma: 'rifle', jeito: 'mirando' },
    ],
  },
  waves: {
    mapa: 'arena', olho: [-9, 1.2, 15.5], alvo: [-11.6, 1.15, 9.6], fov: 36, time: 'atk',
    figuras: [
      { x: 0, fundo: 0, giro: 0, arma: 'knife', jeito: 'mirando' },
      { x: -1.2, fundo: 0.9, giro: 0.2, arma: 'knife', jeito: 'mirando' },
      { x: 1.2, fundo: 0.7, giro: -0.2, arma: 'knife', jeito: 'mirando' },
      { x: -2, fundo: 2.6, giro: 0.2, arma: 'knife', jeito: 'mirando' },
      { x: 2.1, fundo: 2.3, giro: -0.3, arma: 'knife', jeito: 'mirando' },
    ],
  },
  range: {
    mapa: 'campo', olho: [2.6, 1.75, 19.4], alvo: [0.4, 1.35, 15.2], fov: 38, time: 'def',
    figuras: [{ x: 0, fundo: 0, giro: Math.PI + 0.12, arma: 'rifle', jeito: 'mirando' }],
  },
};

/** Quanto o centro da cena anda pra direita, em fracao da tela: a pilha cobre a esquerda. */
const DESVIO = 0.1;
/** Tempo do escurecer ao trocar de cena, em segundos (casa com o CSS do canvas). */
const TROCA = 0.18;

const _frente = new THREE.Vector3();
const _direita = new THREE.Vector3();
const _p = new THREE.Vector3();

export class Vitrine {
  readonly group = new THREE.Group();
  readonly camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 400);
  private atual: GameMode | null = null;
  private proximo: GameMode | null = null;
  private troca = 0;
  private relogio = 0;
  private emCena: { bot: Bot; jeito: JeitoDePosar }[] = [];
  private readonly olho = new THREE.Vector3();
  private readonly alvo = new THREE.Vector3();

  constructor(
    private readonly level: Level,
    private readonly range: ShootingRange,
    /** O elenco e o grupo dele na cena, emprestados do competitivo. */
    private readonly comp: { readonly elenco: readonly Bot[]; readonly group: THREE.Group },
  ) {
    this.onResize();
  }

  /** Troca a cena. A primeira entra direto; as outras passam por um escurecer. */
  mostrar(modo: GameMode): void {
    if (this.atual === null) { this.montar(modo); return; }
    if (modo === (this.proximo ?? this.atual)) return;
    this.proximo = modo;
    this.troca = TROCA;
    document.getElementById('viewport')?.classList.add('trocando');
  }

  /** Devolve o elenco: a partida vai comecar. */
  sair(): void {
    this.desmontar();
    this.atual = null;
    this.proximo = null;
    document.getElementById('viewport')?.classList.remove('trocando');
  }

  private montar(modo: GameMode): void {
    this.desmontar();
    this.atual = modo;
    const cena = CENAS[modo];
    if (cena.mapa === 'estaleiro') this.level.useTacticalLayout();
    else if (cena.mapa === 'campo') this.level.useRangeLayout(this.range.colliders);
    else this.level.useArenaLayout();
    this.range.group.visible = cena.mapa === 'campo';

    this.olho.set(...cena.olho);
    this.alvo.set(...cena.alvo);
    this.camera.fov = cena.fov;
    this.onResize();

    // Eixos do chao vistos da camera: as figuras se arrumam pra quem olha.
    _frente.subVectors(this.alvo, this.olho).setY(0).normalize();
    _direita.set(-_frente.z, 0, _frente.x);
    // Yaw de quem olha DE VOLTA pra camera (frente do bot e' (-sen, 0, -cos)).
    const deFrente = Math.atan2(_frente.x, _frente.z);
    const time: Team = cena.time === 'sorteio' ? (Math.random() < 0.5 ? 'atk' : 'def') : cena.time;
    this.comp.group.visible = true;
    cena.figuras.forEach((f, i) => {
      const bot = this.comp.elenco[i];
      if (!bot) return;
      _p.copy(this.alvo).setY(0).addScaledVector(_direita, f.x).addScaledVector(_frente, f.fundo);
      bot.setTeam(time);
      bot.strip();
      bot.give(f.arma);
      bot.spawn(_p, deFrente + f.giro);
      this.emCena.push({ bot, jeito: f.jeito });
    });
    this.animar(0);
  }

  private desmontar(): void {
    for (const { bot } of this.emCena) {
      bot.strip();
      bot.alive = false;
      bot.group.visible = false;
    }
    this.emCena.length = 0;
    this.comp.group.visible = false;
    this.range.group.visible = false;
  }

  update(dt: number): void {
    if (this.troca > 0) {
      this.troca -= dt;
      if (this.troca <= 0 && this.proximo) {
        this.montar(this.proximo);
        this.proximo = null;
        document.getElementById('viewport')?.classList.remove('trocando');
      }
    }
    this.animar(dt);
  }

  private animar(dt: number): void {
    this.relogio += dt;
    const t = this.relogio;
    this.emCena.forEach(({ bot, jeito }, i) => bot.posar(dt, jeito, Math.sin(t * 0.37 + i * 2.1) * 0.22));
    // A camera respira em volta do ponto dela, sem nunca parar nem dar volta.
    _frente.subVectors(this.alvo, this.olho).setY(0).normalize();
    _direita.set(-_frente.z, 0, _frente.x);
    this.camera.position.copy(this.olho)
      .addScaledVector(_direita, Math.sin(t * 0.21) * 0.28)
      .addScaledVector(_frente, Math.sin(t * 0.13 + 1) * 0.16);
    this.camera.position.y += Math.sin(t * 0.17 + 2) * 0.07;
    this.camera.lookAt(this.alvo);
    this.camera.updateMatrixWorld();
  }

  onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    // Uma tela virtual mais larga, da qual se mostra a parte esquerda: o alvo
    // cai a` direita do meio sem entortar a perspectiva.
    this.camera.setViewOffset(w * (1 + DESVIO), h, 0, 0, w, h);
    this.camera.updateProjectionMatrix();
  }
}
