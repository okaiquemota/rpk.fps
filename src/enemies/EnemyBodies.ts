import * as THREE from 'three';
import { clonarComLuz } from '../world/luz';
import { makeBotBody, type BotBody, type Empunhadura } from '../comp/BotBodies';
import { armaDeFora, type ArmaDeFora, type Aderecos } from '../weapons/armasDeFora';
import { WEAPON_DEFS, type WeaponId } from '../weapons/WeaponDefs';
import { lerp, randRange, type AABB } from '../core/math';
import type { Golpe } from '../comp/Boneco';
import { Solta } from '../fx/largadas';
import { ENEMY_DEFS, type EnemyKind } from './EnemyTypes';

/**
 * Corpo dos inimigos das ondas e do confronto: os mesmos personagens dos bots,
 * com outra roupa e outra arma.
 *
 * Os corpos vivem numa reserva, criada inteira no carregamento. Clonar um
 * esqueleto custa mais que o quadro tem de folga, e uma onda poe tres inimigos
 * em campo no mesmo segundo: nascer e' pegar um pronto, morrer e' devolver.
 */

const NA_MAO: Record<EnemyKind, WeaponId | Aderecos> = {
  grunt: 'cano', runner: 'facao', shooter: 'smg', brute: 'marreta', soldier: 'rifle',
};

/** A arma de fogo que ele leva, se leva uma. */
export function fogoDe(kind: EnemyKind): WeaponId | null {
  const a = NA_MAO[kind];
  return a in WEAPON_DEFS ? a as WeaponId : null;
}

/** Quantos de cada ficam prontos: o teto de vivos (`WAVES.maxAlive`) mais os que caem. */
const RESERVA: Record<EnemyKind, number> = { grunt: 12, runner: 14, shooter: 9, brute: 4, soldier: 8 };

/** Altura do personagem do pack, em metros: a do `ENEMY_DEFS` vira escala. */
const ALTURA = 1.78;

/**
 * Tres momentos do golpe corpo a corpo, no espaco do peito: a mao em repouso, a
 * arma erguida por cima do ombro (e' o aviso, dura o `windup`) e o golpe dado.
 */
const REPOUSO = { p: [0.25, -0.34, -0.2], x: 0.62, z: 0 } as const;
const ERGUIDA = { p: [0.27, 0.3, 0.02], x: 2.15, z: -0.25 } as const;
const BATIDA = { p: [0.0, -0.1, -0.5], x: -0.65, z: 0.5 } as const;

const _peito = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _giro = new THREE.Vector3();

export interface MovimentoDoInimigo {
  frente: number;
  lado: number;
  pitch: number;
  /** 0 em repouso, 1 com a arma toda erguida. */
  ergue: number;
  /** 0 antes do golpe, 1 com ele dado. */
  bate: number;
}

export class CorpoDeInimigo {
  emUso = false;
  readonly arma: THREE.Mesh;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly peca: ArmaDeFora;
  private readonly empunhadura: Empunhadura;
  private readonly escala: number;
  private readonly solta: Solta;

  constructor(readonly kind: EnemyKind, readonly corpo: BotBody) {
    const def = ENEMY_DEFS[kind];
    this.escala = def.height / ALTURA;
    corpo.escalar(this.escala);
    // Material proprio: o clarao do acerto acende um boneco, nao a onda toda.
    this.material = clonarComLuz(corpo.malha.material as THREE.MeshStandardMaterial);
    corpo.malha.material = this.material;
    this.peca = armaDeFora(NA_MAO[kind]);
    this.empunhadura = def.ranged ? 'longa' : 'faca';
    this.arma = new THREE.Mesh(this.peca.geo, this.peca.mat);
    this.arma.castShadow = true;
    this.arma.scale.setScalar(this.escala);
    this.solta = new Solta(this.arma);
  }

  entrar(grupo: THREE.Object3D): void {
    this.brilho = 0;
    grupo.add(this.corpo.raiz, this.arma);
  }

  sair(): void {
    this.corpo.raiz.removeFromParent();
    this.arma.removeFromParent();
  }

  set brilho(v: number) { this.material.emissive.setScalar(v); }

  animar(dt: number, m: MovimentoDoInimigo): void {
    const e = this.empunhadura;
    const pose = { frente: m.frente, lado: m.lado, agachado: 0, pitch: m.pitch, empunhadura: e };
    this.corpo.animar(dt, pose);
    const peito = this.corpo.peito(_peito);
    const k = this.escala;
    if (e === 'longa') {
      this.arma.position.set(peito.x + 0.11 * k, peito.y + 0.055 * k, peito.z - 0.18 * k);
      this.arma.rotation.set(m.pitch, 0, 0);
    } else {
      const em = (i: number): number => lerp(lerp(REPOUSO.p[i]!, ERGUIDA.p[i]!, m.ergue), BATIDA.p[i]!, m.bate);
      this.arma.position.set(peito.x + em(0) * k, peito.y + em(1) * k, peito.z + em(2) * k);
      this.arma.rotation.set(
        lerp(lerp(REPOUSO.x, ERGUIDA.x, m.ergue), BATIDA.x, m.bate), 0,
        lerp(lerp(REPOUSO.z, ERGUIDA.z, m.ergue), BATIDA.z, m.bate),
      );
    }
    this.corpo.bracos({ ...pose, arma: this.arma, telha: this.peca.telha, inclinaPunho: this.peca.inclinaPunho });
  }

  /** Morreu: o corpo cai pra um lado e a arma escapa pro outro. */
  tombar(vel: THREE.Vector3): void {
    this.corpo.tombar(vel);
    _vel.copy(vel).add(_giro.set(randRange(-1, 1), randRange(0.6, 1.8), randRange(-1, 1)));
    this.solta.soltar(_vel, _giro.set(randRange(-4, 4), randRange(-3, 3), randRange(-4, 4)));
  }

  empurrar(g: Golpe): void { this.corpo.empurrar(g); }

  cair(dt: number, colisores: readonly AABB[]): void {
    this.corpo.cair(dt, colisores);
    this.solta.update(dt, colisores);
  }

  /** Boca do cano, no mundo. */
  boca(out: THREE.Vector3): THREE.Vector3 {
    return this.arma.localToWorld(out.copy(this.peca.boca));
  }

  dispose(): void {
    this.sair();
    this.corpo.dispose();
    this.material.dispose();
  }
}

const reserva: CorpoDeInimigo[] = [];

/** Chamar depois de `prepararArmasDeFora`. Sem os modelos nao faz nada. */
export function prepararCorposDeInimigo(): void {
  descartarCorposDeInimigo();
  for (const kind of Object.keys(RESERVA) as EnemyKind[]) {
    for (let i = 0; i < RESERVA[kind]; i++) {
      const corpo = makeBotBody(kind, i);
      if (!corpo) return;
      reserva.push(new CorpoDeInimigo(kind, corpo));
    }
  }
}

export function temCorpos(): boolean { return reserva.length > 0; }

/** `null` sem os modelos: o inimigo monta o corpo de caixas. */
export function pegarCorpo(kind: EnemyKind): CorpoDeInimigo | null {
  let livre = reserva.find((c) => !c.emUso && c.kind === kind);
  if (!livre) {
    const corpo = makeBotBody(kind, reserva.length);
    if (!corpo) return null;
    livre = new CorpoDeInimigo(kind, corpo);
    reserva.push(livre);
  }
  livre.emUso = true;
  return livre;
}

/** Ha' um corpo pronto pra este tipo? Clonar um na hora custa um engasgo. */
export function haCorpoLivre(kind: EnemyKind): boolean {
  return reserva.length === 0 || reserva.some((c) => !c.emUso && c.kind === kind);
}

export function devolverCorpo(c: CorpoDeInimigo): void {
  c.sair();
  c.emUso = false;
}

/** Aquecimento: todos em quadro, porque cada esqueleto sobe uma textura de ossos. */
export function corposNoAquecimento(grupo: THREE.Object3D, em: THREE.Vector3 | null): void {
  reserva.forEach((c, i) => {
    if (c.emUso) return;
    if (!em) { c.sair(); return; }
    c.entrar(grupo);
    c.corpo.raiz.position.set(em.x + ((i % 12) - 6) * 0.5, em.y, em.z - Math.floor(i / 12) * 0.6);
  });
  if (!em) for (const c of reserva) c.corpo.raiz.position.set(0, 0, 0);
}

export function descartarCorposDeInimigo(): void {
  for (const c of reserva) c.dispose();
  reserva.length = 0;
}
