import * as THREE from 'three';
import { bloco, juntar, pintar } from '../core/formas';
import { clamp, type AABB } from '../core/math';
import { WEAPON_DEFS, type WeaponId } from '../weapons/WeaponDefs';
import { armaDeFora } from '../weapons/armasDeFora';
import { clonarComLuz } from '../world/luz';
import { carga } from '../world/miudezas';
import { makeBotBody, type BotBody, type Empunhadura } from './BotBodies';
import type { Golpe } from './Boneco';
import type { Team } from './types';

/**
 * O combatente visto de fora: o personagem do time, a arma na mao e a carga nas costas.
 *
 * Quem decide onde ele esta' e pra onde aponta e' o dono (o `Bot`, ou o jogador, que em
 * vida usa so' a sombra). Aqui nao ha' regra de jogo nenhuma.
 */

// Sem os modelos: UMA malha estatica por time (tronco, colete, cabeca, bracos fundidos com
// cor por vertice) e so' pernas e arma separadas. Dez bots com dez pecas cada seriam cem
// chamadas de desenho — mais que o mapa inteiro. Assim sao quatro por bot.

const PALETA: Record<Team, { shirt: number; pants: number; vest: number; accent: number; face: number }> = {
  // Corsarios: caqui e bandana cor de ferrugem.
  atk: { shirt: 0x7a6a4f, pants: 0x4b4234, vest: 0x3a3328, accent: 0xb0472a, face: 0x2a2420 },
  // Guarda: azul-marinho e capacete azul claro — de longe, a cor do capacete
  // e' o que diz de que lado o boneco esta'.
  def: { shirt: 0x3b4a5e, pants: 0x2a3442, vest: 0x1f2731, accent: 0x5b93cf, face: 0xc49a74 },
};

/** Caixa comprida de `a` ate' `b` — braco. */
function limb(a: THREE.Vector3, b: THREE.Vector3, t: number, hex: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const geo = new THREE.BoxGeometry(t, t, len);
  const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0));
  geo.applyMatrix4(m);
  geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return pintar(geo, hex);
}

interface SharedBotGeo {
  body: Record<Team, THREE.BufferGeometry>;
  leg: Record<Team, THREE.BufferGeometry>;
  pack: THREE.BufferGeometry;
  mat: THREE.MeshStandardMaterial;
}
let shared: SharedBotGeo | null = null;

function sharedGeo(): SharedBotGeo {
  if (shared) return shared;
  const body = {} as Record<Team, THREE.BufferGeometry>;
  const leg = {} as Record<Team, THREE.BufferGeometry>;
  for (const team of ['atk', 'def'] as Team[]) {
    const p = PALETA[team];
    const partes = [
      bloco(0.36, 0.18, 0.22, 0, 0.86, 0, p.pants),
      bloco(0.44, 0.5, 0.24, 0, 1.19, 0, p.shirt),
      bloco(0.48, 0.36, 0.3, 0, 1.22, 0, p.vest),
      bloco(0.12, 0.08, 0.12, 0, 1.47, 0, p.face),
      bloco(0.24, 0.26, 0.25, 0, 1.6, 0, 0xc49a74),
      bloco(0.29, 0.12, 0.3, 0, 1.73, 0, p.accent),
      // Corsario de bandana no rosto, guarda de oculos escuro.
      team === 'atk'
        ? bloco(0.25, 0.1, 0.26, 0, 1.53, -0.005, p.accent)
        : bloco(0.25, 0.06, 0.04, 0, 1.63, -0.125, 0x16181b),
      // Bracos segurando a arma: a mao direita no punho, a esquerda la' na frente.
      limb(new THREE.Vector3(0.25, 1.38, 0.02), new THREE.Vector3(0.08, 1.26, -0.3), 0.11, p.shirt),
      limb(new THREE.Vector3(-0.25, 1.38, 0.02), new THREE.Vector3(-0.02, 1.27, -0.5), 0.11, p.shirt),
      bloco(0.08, 0.08, 0.08, 0.08, 1.26, -0.31, 0x2a2622),
      bloco(0.08, 0.08, 0.08, -0.02, 1.27, -0.51, 0x2a2622),
    ];
    body[team] = juntar(partes);

    leg[team] = juntar([
      bloco(0.17, 0.78, 0.2, 0, -0.39, 0, p.pants),
      bloco(0.18, 0.12, 0.28, 0, -0.8, -0.03, 0x1c1a18),
    ]);
  }

  // A propria carga, de pe' nas costas e presa por duas cintas.
  const pack = juntar([
    carga().rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 1.2, 0.15),
    bloco(0.05, 0.4, 0.02, -0.09, 1.2, 0.14, 0x2a2722), bloco(0.05, 0.4, 0.02, 0.09, 1.2, 0.14, 0x2a2722),
  ]);

  shared = {
    body, leg, pack,
    mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 }),
  };
  return shared;
}

export function disposeBotGeometries(): void {
  if (!shared) return;
  for (const g of Object.values(shared.body)) g.dispose();
  for (const g of Object.values(shared.leg)) g.dispose();
  shared.pack.dispose();
  shared.mat.dispose();
  shared = null;
  for (const m of sombras.values()) m.dispose();
  sombras.clear();
}

/**
 * Onde o PUNHO da arma fica em relacao ao peito da pose (no espaco do bot: X
 * direita, Y cima, -Z frente). A mao direita vai ate' ele, e a esquerda ate' a
 * telha da propria arma (ver `armasDeFora`).
 */
const PEGADA: Record<Empunhadura, [number, number, number]> = {
  longa: [0.11, 0.055, -0.18],
  curta: [0.05, 0.02, -0.36],
  faca: [0.2, -0.3, -0.24],
  granada: [0, 0, 0],
};
/** O caminho da mao no arremesso, como a `PEGADA`: fase do gesto, lugar e giro da mao em X. */
const LANCE: readonly (readonly [number, number, number, number, number])[] = [
  [0, 0.12, -0.08, -0.3, 0.3],
  [0.7, 0.27, 0.2, 0.13, 2.1],
  [1, 0.15, 0.34, -0.34, 0.9],
  [1.45, 0, -0.06, -0.44, -0.5],
  [2, -0.04, -0.24, -0.34, -0.9],
];
/** A fase do arremesso em que o braco esta' armado, atras da orelha: e' ali que o bot espera pra soltar. */
export const LANCE_ARMADO = 0.7;
/** Em descanso a arma longa cruza o corpo, com o cano pra baixo e pra esquerda. */
const DESCANSO = { arma: [0.1, -0.2, -0.24], giro: [-0.5, 1.02] } as const;
/** O centro da mochila da carga fica isto abaixo do peito (a geometria nasce em y=1.2). */
const PACK_ALTURA = 1.32;

/** Quanto o corpo encolhe agachado: as caixas de acerto do `Bot` usam o mesmo numero. */
export const CROUCH_SCALE = 0.72;

const _peito = new THREE.Vector3();
const _lance: [number, number, number, number] = [0, 0, 0, 0];

/** Onde a mao esta' em `t` do arremesso. */
function maoDoLance(t: number): typeof _lance {
  let i = 1;
  while (i < LANCE.length - 1 && LANCE[i]![0] < t) i++;
  const a = LANCE[i - 1]!;
  const b = LANCE[i]!;
  const k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
  const s = k * k * (3 - 2 * k);
  for (let j = 0; j < 4; j++) _lance[j] = a[j + 1]! + (b[j + 1]! - a[j + 1]!) * s;
  return _lance;
}

const sombras = new Map<THREE.Material, THREE.Material>();

/**
 * O par de um material que so' existe no passe de sombra. Esconder a malha tiraria a
 * sombra junto; este usa o mesmo programa e reprova todo pixel antes de sombrear.
 */
function soSombra(m: THREE.Material): THREE.Material {
  if (m.userData.visivel) return m;
  let s = sombras.get(m);
  if (!s) {
    s = m instanceof THREE.MeshStandardMaterial ? clonarComLuz(m) : m.clone();
    s.colorWrite = s.depthWrite = false;
    s.depthFunc = THREE.NeverDepth;
    s.userData = { ...s.userData, visivel: m };
    sombras.set(m, s);
  }
  return s;
}

export interface PoseDaFigura {
  /** Pes, no mundo. */
  readonly position: THREE.Vector3;
  readonly velocity: THREE.Vector3;
  readonly yaw: number;
  readonly pitch: number;
  /** 0 em pe', 1 agachado. */
  readonly agachado: number;
  readonly arma: WeaponId;
  /**
   * O gesto do arremesso: 0 e' nenhum (granada na mao, bracos soltos na clipe), de 0 a 1 o
   * braco arma e solta, e de 1 a 2 acompanha o lance de mao vazia.
   */
  readonly lance: number;
  /** So' no menu: arma baixa, e a cabeca olhando pro lado. */
  readonly descanso?: boolean;
  readonly cabeca?: number;
}

export class Figura {
  readonly group = new THREE.Group();
  readonly arma: THREE.Mesh;
  /** A camera esta' nos olhos dele: o corpo some pra nao tapar a vista. */
  oculta = false;
  private readonly tronco: THREE.Mesh;
  private readonly pernas: THREE.Mesh[] = [];
  private readonly costas: THREE.Mesh;
  /**
   * Corpo de modelo, um por time: o figurino e' o que diz de que lado ele esta', e o lado
   * troca no meio da partida. Os dois nascem aqui, e nao na troca, pra nada ser alocado
   * com o jogo rodando. `null` sem os .glb — ai' vale o boneco de caixas.
   */
  private readonly corpos: Record<Team, BotBody> | null = null;
  private id: WeaponId = 'rifle';
  private sombra = false;
  private passo = 0;
  private tomba = 0;

  /** `i` escolhe o personagem do elenco. */
  constructor(i: number, private team: Team) {
    const g = sharedGeo();
    this.tronco = new THREE.Mesh(g.body[team], g.mat);
    this.tronco.castShadow = true;
    this.group.add(this.tronco);
    for (const side of [-1, 1]) {
      const perna = new THREE.Mesh(g.leg[team], g.mat);
      perna.position.set(side * 0.1, 0.86, 0);
      perna.castShadow = true;
      this.group.add(perna);
      this.pernas.push(perna);
    }
    const atk = makeBotBody('atk', i);
    const def = makeBotBody('def', i);
    if (atk && def) {
      this.corpos = { atk, def };
      this.group.add(atk.raiz, def.raiz);
      this.tronco.visible = false;
      for (const p of this.pernas) p.visible = false;
      atk.raiz.visible = team === 'atk';
      def.raiz.visible = team === 'def';
    }
    const arma = armaDeFora('rifle');
    this.arma = new THREE.Mesh(arma.geo, arma.mat);
    this.arma.position.set(0.06, 1.21, -0.33);
    this.arma.castShadow = true;
    this.costas = new THREE.Mesh(g.pack, g.mat);
    this.costas.visible = false;
    this.group.add(this.arma, this.costas);
    this.group.visible = false;
  }

  /** O corpo de modelo em uso, se houver. */
  get corpo(): BotBody | null { return this.corpos ? this.corpos[this.team] : null; }

  /** A mochila da carga. */
  get mochila(): boolean { return this.costas.visible; }
  set mochila(on: boolean) { this.costas.visible = on; }

  vestirTime(team: Team): void {
    this.team = team;
    const g = sharedGeo();
    this.tronco.geometry = g.body[team];
    for (const p of this.pernas) p.geometry = g.leg[team];
    this.osDois(false);
  }

  /**
   * Aquecimento: os dois figurinos aparecem juntos, pra que o esqueleto de cada um suba
   * pra GPU na tela de carregamento e nao na troca de lado.
   */
  osDois(on: boolean): void {
    if (!this.corpos) return;
    this.corpos.atk.raiz.visible = on || this.team === 'atk';
    this.corpos.def.raiz.visible = on || this.team === 'def';
  }

  vestirArma(id: WeaponId): void {
    const arma = armaDeFora(id);
    this.id = id;
    this.arma.geometry = arma.geo;
    this.arma.material = this.sombra ? soSombra(arma.mat) : arma.mat;
  }

  /** So' a sombra em cena: e' o jogador, com a camera dentro da cabeca. */
  set soSombra(on: boolean) {
    if (on === this.sombra) return;
    this.sombra = on;
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const m = o.material as THREE.Material;
      o.material = on ? soSombra(m) : (m.userData.visivel as THREE.Material | undefined) ?? m;
    });
  }

  /** Volta de pe', no lugar. */
  nascer(at: THREE.Vector3, yaw: number): void {
    this.group.visible = true;
    this.group.rotation.set(0, yaw, 0);
    this.group.position.copy(at);
    this.tomba = 0;
  }

  /**
   * Com modelo: a clipe de andar no tronco e nas pernas, e os bracos indo ate' a arma por
   * IK. A arma sai do PEITO da pose (e nao de um ponto fixo), pra balancar junto com o
   * passo — e e' a mira, nao a clipe, que diz pra onde ela aponta.
   */
  animar(dt: number, m: PoseDaFigura): void {
    const { corpo, arma, group } = this;
    const def = WEAPON_DEFS[m.arma];
    const lancando = def.kind === 'grenade' && m.lance > 0;
    const temNaMao = def.kind !== 'grenade' || (lancando && m.lance <= 1);
    group.position.copy(m.position);
    group.rotation.set(0, m.yaw, 0);
    if (!corpo) { this.animarCaixas(dt, m, temNaMao); return; }
    group.scale.set(1, 1, 1);
    group.updateMatrixWorld(true);

    const sy = Math.sin(m.yaw);
    const cy = Math.cos(m.yaw);
    // A frente dele e' (-sen, 0, -cos); a direita, (cos, 0, -sen).
    const frente = -m.velocity.x * sy - m.velocity.z * cy;
    const lado = m.velocity.x * cy - m.velocity.z * sy;
    const empunhadura: Empunhadura = def.kind === 'melee' ? 'faca'
      : def.kind === 'grenade' ? 'granada'
        : def.compSlot === 2 ? 'curta' : 'longa';
    const pitch = clamp(m.pitch, -0.9, 0.9);
    const pose = { frente, lado, agachado: m.agachado, pitch, empunhadura, descanso: m.descanso, cabeca: m.cabeca };
    corpo.animar(dt, pose);

    const pega = m.descanso ? DESCANSO.arma : lancando ? maoDoLance(m.lance) : PEGADA[empunhadura];
    const peito = corpo.peito(_peito);
    arma.position.set(peito.x + pega[0], peito.y + pega[1], peito.z + pega[2]);
    if (m.descanso) arma.rotation.set(DESCANSO.giro[0], DESCANSO.giro[1], 0, 'YXZ');
    else arma.rotation.set(lancando ? _lance[3] : empunhadura === 'faca' ? pitch * 0.3 + 0.55 : pitch, 0, 0, 'XYZ');
    arma.visible = !this.oculta && temNaMao;
    if (empunhadura === 'granada' && !lancando) corpo.soltarMaos();
    else {
      const { telha, inclinaPunho } = armaDeFora(m.arma);
      corpo.bracos({ ...pose, arma, telha, inclinaPunho });
    }

    this.costas.position.set(peito.x, peito.y - PACK_ALTURA, peito.z - 0.02);
    corpo.raiz.visible = !this.oculta;
  }

  private animarCaixas(dt: number, m: PoseDaFigura, temNaMao: boolean): void {
    const v = Math.hypot(m.velocity.x, m.velocity.z);
    this.passo += v * dt * 3.4;
    const amp = Math.min(v / 5, 1) * 0.55;
    this.pernas[0]!.rotation.x = Math.sin(this.passo) * amp;
    this.pernas[1]!.rotation.x = -Math.sin(this.passo) * amp;
    this.group.scale.set(1, 1 - (1 - CROUCH_SCALE) * m.agachado, 1);
    this.arma.rotation.x = clamp(m.pitch, -0.6, 0.6) * 0.8;
    this.arma.visible = temNaMao;
  }

  /** Cai com o empurrao do que o matou. A arma da mao some: o dono solta uma igual dali. */
  tombar(vel: THREE.Vector3, golpe: Golpe | null): void {
    // A arma da mao cai no chao pela mao de quem chamou: aqui ela so' some.
    this.arma.visible = false;
    if (!this.corpo) return;
    this.corpo.tombar(vel);
    if (golpe) this.corpo.empurrar(golpe);
  }

  empurrar(g: Golpe): void { if (this.group.visible) this.corpo?.empurrar(g); }

  cair(dt: number, colisores: readonly AABB[]): void {
    if (!this.group.visible) return;
    const { corpo, group } = this;
    if (corpo) {
      corpo.cair(dt, colisores);
      corpo.raiz.visible = !this.oculta;
      return;
    }
    // Boneco de caixas: tomba inteiro, de costas.
    const antes = 1 - Math.pow(1 - this.tomba, 3);
    this.tomba = Math.min(1, this.tomba + dt * 2.4);
    const e = 1 - Math.pow(1 - this.tomba, 3);
    group.rotation.x = -Math.PI / 2 * e * 0.97;
    group.position.y += 0.12 * (e - antes);
    group.scale.set(1, 1, 1);
  }

  /** Onde o corpo caiu, e quanto ele bateu no chao desde a ultima pergunta (m/s). */
  caido(out: THREE.Vector3): number {
    if (!this.corpo) { out.copy(this.group.position); return 0; }
    this.corpo.centroCaido(out);
    return this.corpo.baque();
  }

  /** Ponto de onde o tracer sai: a ponta da arma desenhada. */
  boca(out: THREE.Vector3): THREE.Vector3 {
    return this.arma.localToWorld(out.copy(armaDeFora(this.id).boca));
  }
}
