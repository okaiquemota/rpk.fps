import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BOTS, GRENADES, PLAYER, TACTICAL } from '../config';
import { AABB, clamp, damp, gaussian, randInt, randRange } from '../core/math';
import { moveCharacter } from '../world/Physics';
import type { Level } from '../world/Level';
import { Weapon, type SpreadContext } from '../weapons/Weapon';
import { WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from '../weapons/WeaponDefs';
import { BASE_STATS } from '../player/Stats';
import type { Agent, Team } from './types';
import { makeBotBody, type BotBody, type Empunhadura } from './BotBodies';

export const BOT_HEIGHT = 1.8;
export const BOT_RADIUS = 0.32;
const CROUCH_SCALE = 0.72;

export interface BotSkill {
  reaction: number;
  aimError: number;
  aimFloor: number;
  settle: number;
  turn: number;
  head: number;
  spray: number;
}

/** O que o bot precisa do mundo. Quem implementa e' o `Competitive`. */
export interface BotWorld {
  readonly level: Level;
  readonly skill: BotSkill;
  readonly time: number;
  enemiesOf(team: Team): readonly Agent[];
  alliesOf(team: Team): readonly Agent[];
  /** Linha de visao com muro E fumaca. */
  canSee(from: THREE.Vector3, to: THREE.Vector3): boolean;
  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[];
  /** Um disparo (som, clarao). Os pellets vem depois, um `botShoot` cada. */
  botFired(bot: Bot, weapon: Weapon): void;
  botShoot(bot: Bot, origin: THREE.Vector3, dir: THREE.Vector3, weapon: Weapon): void;
  botThrow(bot: Bot, kind: WeaponId, origin: THREE.Vector3, velocity: THREE.Vector3): void;
  botStep(bot: Bot): void;
  botSpotted(bot: Bot, enemy: Agent): void;
}

// ---------------------------------------------------------------------------
// Aparencia
//
// Um boneco de caixas como os inimigos das ondas, mas com UMA malha estatica
// por time (tronco, colete, cabeca, bracos fundidos com cor por vertice) e so'
// pernas e arma separadas. Dez bots com dez pecas cada seriam cem chamadas de
// desenho — mais que o mapa inteiro. Assim sao quatro por bot.
// ---------------------------------------------------------------------------

const PALETA: Record<Team, { shirt: string; pants: string; vest: string; accent: string; face: string }> = {
  // Corsarios: caqui e bandana cor de ferrugem.
  atk: { shirt: '#7a6a4f', pants: '#4b4234', vest: '#3a3328', accent: '#b0472a', face: '#2a2420' },
  // Guarda: azul-marinho e capacete azul claro — de longe, a cor do capacete
  // e' o que diz de que lado o boneco esta'.
  def: { shirt: '#3b4a5e', pants: '#2a3442', vest: '#1f2731', accent: '#5b93cf', face: '#c49a74' },
};

function paint(geo: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, hex: string): THREE.BufferGeometry {
  return paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
}

/** Caixa comprida de `a` ate' `b` — braco. */
function limb(a: THREE.Vector3, b: THREE.Vector3, t: number, hex: string): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const geo = new THREE.BoxGeometry(t, t, len);
  const m = new THREE.Matrix4().lookAt(a, b, new THREE.Vector3(0, 1, 0));
  geo.applyMatrix4(m);
  geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return paint(geo, hex);
}

interface SharedBotGeo {
  body: Record<Team, THREE.BufferGeometry>;
  leg: Record<Team, THREE.BufferGeometry>;
  pack: THREE.BufferGeometry;
  guns: Map<WeaponId, THREE.BufferGeometry>;
  mat: THREE.MeshStandardMaterial;
  gunMat: THREE.MeshStandardMaterial;
}
let shared: SharedBotGeo | null = null;

// Comprimento da arma na mao: o que importa e' a silhueta dizer "fuzil" ou
// "pistola" de longe.
const GUN_LENGTH: Partial<Record<WeaponId, number>> = {
  rifle: 0.8, smg: 0.5, shotgun: 0.82, sniper: 1.05, pistol: 0.22, deagle: 0.27, knife: 0.26,
};

function sharedGeo(): SharedBotGeo {
  if (shared) return shared;
  const body = {} as Record<Team, THREE.BufferGeometry>;
  const leg = {} as Record<Team, THREE.BufferGeometry>;
  for (const team of ['atk', 'def'] as Team[]) {
    const p = PALETA[team];
    const partes = [
      box(0.36, 0.18, 0.22, 0, 0.86, 0, p.pants),
      box(0.44, 0.5, 0.24, 0, 1.19, 0, p.shirt),
      box(0.48, 0.36, 0.3, 0, 1.22, 0, p.vest),
      box(0.12, 0.08, 0.12, 0, 1.47, 0, p.face),
      box(0.24, 0.26, 0.25, 0, 1.6, 0, '#c49a74'),
      box(0.29, 0.12, 0.3, 0, 1.73, 0, p.accent),
      // Corsario de bandana no rosto, guarda de oculos escuro.
      team === 'atk'
        ? box(0.25, 0.1, 0.26, 0, 1.53, -0.005, p.accent)
        : box(0.25, 0.06, 0.04, 0, 1.63, -0.125, '#16181b'),
      // Bracos segurando a arma: a mao direita no punho, a esquerda la' na frente.
      limb(new THREE.Vector3(0.25, 1.38, 0.02), new THREE.Vector3(0.08, 1.26, -0.3), 0.11, p.shirt),
      limb(new THREE.Vector3(-0.25, 1.38, 0.02), new THREE.Vector3(-0.02, 1.27, -0.5), 0.11, p.shirt),
      box(0.08, 0.08, 0.08, 0.08, 1.26, -0.31, '#2a2622'),
      box(0.08, 0.08, 0.08, -0.02, 1.27, -0.51, '#2a2622'),
    ];
    body[team] = mergeGeometries(partes, false)!;
    for (const g of partes) g.dispose();

    const pernas = [
      box(0.17, 0.78, 0.2, 0, -0.39, 0, p.pants),
      box(0.18, 0.12, 0.28, 0, -0.8, -0.03, '#1c1a18'),
    ];
    leg[team] = mergeGeometries(pernas, false)!;
    for (const g of pernas) g.dispose();
  }

  const packParts = [
    box(0.32, 0.34, 0.16, 0, 1.2, 0.22, '#4f4426'),
    box(0.33, 0.06, 0.17, 0, 1.3, 0.22, '#b03a22'),
  ];
  const pack = mergeGeometries(packParts, false)!;
  for (const g of packParts) g.dispose();

  const guns = new Map<WeaponId, THREE.BufferGeometry>();
  for (const id of WEAPON_ORDER) {
    const len = gunLength(id);
    const fino = id === 'knife' ? 0.025 : 0.07;
    const alto = id === 'knife' ? 0.05 : WEAPON_DEFS[id].kind === 'grenade' ? 0.1 : 0.12;
    guns.set(id, new THREE.BoxGeometry(fino, alto, len).translate(0, 0, -len / 2 + 0.06));
  }

  shared = {
    body, leg, pack, guns,
    mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.08 }),
    gunMat: new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.45, metalness: 0.55 }),
  };
  return shared;
}

/** A arma solta no chao usa a mesma peca da mao do bot. */
export function gunGeometry(id: WeaponId): THREE.BufferGeometry {
  return sharedGeo().guns.get(id)!;
}
export function gunMaterial(): THREE.Material {
  return sharedGeo().gunMat;
}

export function disposeBotGeometries(): void {
  if (!shared) return;
  for (const g of Object.values(shared.body)) g.dispose();
  for (const g of Object.values(shared.leg)) g.dispose();
  for (const g of shared.guns.values()) g.dispose();
  shared.pack.dispose();
  shared.mat.dispose();
  shared.gunMat.dispose();
  shared = null;
}

/** Comprimento da arma desenhada, em metros. */
function gunLength(id: WeaponId): number {
  return GUN_LENGTH[id] ?? 0.1;
}

/**
 * Onde a arma fica em relacao ao peito da pose (no espaco do bot: X direita,
 * Y cima, -Z frente), e onde as maos pegam nela (no espaco da arma, cujo zero
 * fica 6 cm a` frente da coronha). A mao esquerda vai a uma FRACAO do
 * comprimento: a telha de um fuzil fica mais longe que a de uma submetralhadora.
 */
const PEGADA: Record<Empunhadura, {
  arma: [number, number, number];
  punho: [number, number, number];
  telha: [number, number, number];
  telhaFracao: number;
}> = {
  longa: { arma: [0.11, 0.07, -0.02], punho: [0, -0.06, -0.13], telha: [0, -0.05, 0], telhaFracao: 0.42 },
  curta: { arma: [0.05, 0.05, -0.36], punho: [0, -0.06, 0], telha: [-0.03, -0.06, 0.02], telhaFracao: 0 },
  faca: { arma: [0.2, -0.3, -0.22], punho: [0, 0, 0.02], telha: [0, 0, 0], telhaFracao: 0 },
  granada: { arma: [0.22, 0.25, 0.05], punho: [0, 0, 0], telha: [0, 0, 0], telhaFracao: 0 },
};
/** O centro da mochila da carga fica isto abaixo do peito (a geometria nasce em y=1.2). */
const PACK_ALTURA = 1.32;

const _peito = new THREE.Vector3();
const _punho = new THREE.Vector3();
const _telha = new THREE.Vector3();

// ---------------------------------------------------------------------------

const _to = new THREE.Vector3();
const _antes = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _vel = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Menor diferenca entre dois angulos, em [-PI, PI]. */
export function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Velocidade de lancamento pra uma granada cair em `to`. Arco baixo quando ele
 * passa livre; senao o alto. `null` se nenhum chega.
 */
export function solveThrow(
  from: THREE.Vector3, to: THREE.Vector3, speed: number, level: Level,
): THREE.Vector3 | null {
  const g = GRENADES.gravity;
  const dx = to.x - from.x, dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.5) return new THREE.Vector3(0, speed * 0.3, 0);
  const h = to.y - from.y;
  const v2 = speed * speed;
  const disc = v2 * v2 - g * (g * d * d + 2 * h * v2);
  if (disc < 0) return null;
  for (const sinal of [-1, 1]) {
    const tan = (v2 + sinal * Math.sqrt(disc)) / (g * d);
    const ang = Math.atan(tan);
    const vel = new THREE.Vector3(dx / d * Math.cos(ang) * speed, Math.sin(ang) * speed, dz / d * Math.cos(ang) * speed);
    if (trajectoryFree(from, vel, d, level)) return vel;
  }
  return null;
}

function trajectoryFree(from: THREE.Vector3, vel: THREE.Vector3, dist: number, level: Level): boolean {
  const vh = Math.hypot(vel.x, vel.z);
  const tEnd = dist / Math.max(vh, 0.01);
  const passos = Math.ceil(tEnd / 0.04);
  for (let i = 1; i <= passos; i++) {
    const t = (i / passos) * tEnd * 0.92;
    const x = from.x + vel.x * t;
    const y = from.y + vel.y * t - 0.5 * GRENADES.gravity * t * t;
    const z = from.z + vel.z * t;
    for (const b of level.colliders) {
      if (x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z) return false;
    }
  }
  return true;
}

/**
 * Onde quem esta' em `de` entraria no campo de visao de quem olha de `olho`: o
 * primeiro ponto do caminho dele ate' la' que se enxerga. Barulho atras de um
 * muro, ou um ponto a segurar escondido por um contentor, viravam o bot de cara
 * pra parede; o inimigo aparece e' na quina por onde o caminho passa. Devolve
 * o ponto na altura do chao, como os outros alvos de olhar.
 */
export function pontoDeAparicao(
  world: Pick<BotWorld, 'level' | 'findPath'>, de: THREE.Vector3, olho: THREE.Vector3, out: THREE.Vector3,
): boolean {
  const path = world.findPath(de, _ap.set(olho.x, 0, olho.z));
  let ax = de.x, az = de.z;
  let n = 0;
  for (let k = -1; k < path.length; k++) {
    const p = k < 0 ? de : path[k]!;
    const seg = Math.hypot(p.x - ax, p.z - az);
    const passos = k < 0 ? 1 : Math.max(1, Math.ceil(seg));
    for (let i = 1; i <= passos; i++) {
      const t = i / passos;
      // Altura da cabeca: e' ela que aparece primeiro por cima de um engradado.
      out.set(ax + (p.x - ax) * t, k < 0 && de.y > 0.5 ? de.y : 1.55, az + (p.z - az) * t);
      // Chegou perto sem nunca aparecer: nao ha' quina a olhar.
      if (Math.hypot(out.x - olho.x, out.z - olho.z) < 2) return false;
      if (world.level.hasLineOfSight(olho, out)) { out.y = 0; return true; }
      if (++n > 60) return false;
    }
    ax = p.x; az = p.z;
  }
  return false;
}
const _ap = new THREE.Vector3();

export type BotTask = 'none' | 'plant' | 'defuse';

export class Bot implements Agent {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly head = new AABB();
  readonly body = new AABB();

  team: Team;
  alive = false;
  health = 100;
  armor = 0;
  helmet = false;
  kit = false;
  yaw = 0;
  pitch = 0;
  crouching = false;
  /** Quanto o corpo esta' agachado (0..1), suavizado pra animacao e caixa. */
  private crouchT = 0;
  /**
   * Agachado, o olho do bot desce pra baixo da borda de um engradado (1.25 m).
   * Atras de cobertura de peito ele nao via nada — nem era visto — e passava a
   * rodada inteira encarando a caixa. So' agacha onde o olho baixo ainda
   * alcanca o ponto que segura; a conta e' feita uma vez por ordem.
   */
  private agachaVe = true;
  /**
   * Quanto o olhar balanca em volta do ponto segurado. Num posto colado numa
   * quina, o balanco cheio levava a visao pra dentro da parede a maior parte do
   * tempo; aqui ele encolhe pro que cabe sem bater em nada a 2.5 m.
   */
  private balanco = 0.18;
  /** Pra onde olhar de fato no posto: o `holdLook`, ou onde o perigo dele aparece. */
  private olharEf = new THREE.Vector3();
  private visadaOrdem = -1;
  private ordem = 0;

  readonly weapons = new Map<WeaponId, Weapon>();
  current: WeaponId = 'knife';

  // ---- ordens (quem da' e' o cerebro do time, no Competitive) ----
  /** Pontos a visitar em ordem; cada trecho e' resolvido pelo A*. */
  route: THREE.Vector3[] = [];
  private path: THREE.Vector3[] = [];
  /** Para onde olhar quando chega e nao ha' nada acontecendo. */
  holdLook: THREE.Vector3 | null = null;
  /**
   * Andando, mira no `holdLook` em vez de olhar pro caminho. E' pra quando o
   * perigo esta' num ponto conhecido (a carga sendo desarmada): correr olhando
   * pro chao da frente e' chegar de lado pra quem esta' la'.
   */
  mirarAndando = false;
  walk = false;
  task: BotTask = 'none';
  /** Bot parado no comeco da rodada. */
  frozen = false;
  /** Papel na rodada, so' pra o cerebro do time lembrar. */
  role = '';
  /** Rota do plano de ataque desta rodada. */
  plan = '';
  /** Instante em que este bot recebeu a ultima ordem. */
  orderTime = 0;

  // ---- combate ----
  target: Agent | null = null;
  targetVisible = false;
  lastKnown: THREE.Vector3 | null = null;
  lastKnownTime = -99;
  private alertPos: THREE.Vector3 | null = null;
  private alertTime = -99;
  /** Quanto dura a atencao no ultimo barulho — mais perto, mais tempo. */
  private alertDur = 2.5;
  /** Onde quem fez o barulho entraria no campo de visao (ver `pontoDeAparicao`). */
  private alertLook = new THREE.Vector3();
  private alertDe = new THREE.Vector3(Infinity, 0, 0);
  private reaction = 0;
  private errYaw = 0;
  private errPitch = 0;
  private aimHead = false;
  private recPitch = 0;
  private recYaw = 0;
  private burstLeft = 0;
  private burstPause = 0;
  private drawTime = 0;
  /** Segundos de cegueira restantes (flash). */
  blind = 0;
  private thinkTimer = Math.random() * BOTS.think;
  private stuckTimer = 0;
  private stuckFrom = new THREE.Vector3();
  private stepDist = 0;
  private legPhase = 0;
  private deathT = 0;
  private pendingThrow: { kind: WeaponId; target: THREE.Vector3; t: number; lob: boolean } | null = null;
  private strafeDir = 1;
  private strafeTimer = 0;

  private bodyMesh: THREE.Mesh;
  private legs: THREE.Mesh[] = [];
  private gunMesh: THREE.Mesh;
  private packMesh: THREE.Mesh;
  /**
   * Corpo de modelo, um por time: o figurino e' o que diz de que lado o bot
   * esta', e ele troca de lado no meio da partida. Os dois nascem aqui, e nao
   * na troca, pra nada ser alocado com o jogo rodando. `null` sem os .glb —
   * ai' vale o boneco de caixas.
   */
  private corpos: Record<Team, BotBody> | null = null;
  /** O espectador esta' nos olhos deste bot: o corpo some pra nao tapar a camera. */
  povHidden = false;

  constructor(readonly id: number, readonly name: string, team: Team) {
    this.team = team;
    const g = sharedGeo();
    this.bodyMesh = new THREE.Mesh(g.body[team], g.mat);
    this.bodyMesh.castShadow = true;
    this.group.add(this.bodyMesh);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(g.leg[team], g.mat);
      leg.position.set(side * 0.1, 0.86, 0);
      leg.castShadow = true;
      this.group.add(leg);
      this.legs.push(leg);
    }
    const atk = makeBotBody('atk', id - 1);
    const def = makeBotBody('def', id - 1);
    if (atk && def) {
      this.corpos = { atk, def };
      this.group.add(atk.raiz, def.raiz);
      this.bodyMesh.visible = false;
      for (const l of this.legs) l.visible = false;
      atk.raiz.visible = team === 'atk';
      def.raiz.visible = team === 'def';
    }
    this.gunMesh = new THREE.Mesh(g.guns.get('rifle')!, g.gunMat);
    this.gunMesh.position.set(0.06, 1.27, -0.2);
    this.gunMesh.castShadow = true;
    this.group.add(this.gunMesh);
    this.packMesh = new THREE.Mesh(g.pack, g.mat);
    this.packMesh.visible = false;
    this.group.add(this.packMesh);

    for (const wid of WEAPON_ORDER) {
      this.weapons.set(wid, new Weapon(WEAPON_DEFS[wid], wid === 'knife', { ...BASE_STATS }));
    }
    this.group.visible = false;
  }

  get height(): number { return BOT_HEIGHT * (1 - (1 - CROUCH_SCALE) * this.crouchT); }
  get weapon(): Weapon { return this.weapons.get(this.current)!; }
  eye(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + this.height - 0.14, this.position.z);
  }
  get primary(): WeaponId | null {
    for (const id of WEAPON_ORDER) {
      if (WEAPON_DEFS[id].compSlot === 1 && this.weapons.get(id)!.unlocked) return id;
    }
    return null;
  }
  get secondary(): WeaponId | null {
    for (const id of WEAPON_ORDER) {
      if (WEAPON_DEFS[id].compSlot === 2 && this.weapons.get(id)!.unlocked) return id;
    }
    return null;
  }
  grenades(kind: WeaponId): number {
    const w = this.weapons.get(kind)!;
    return w.unlocked ? w.ammoInMag : 0;
  }
  get idle(): boolean { return this.route.length === 0 && this.path.length === 0; }
  set carrying(on: boolean) { this.packMesh.visible = on; }
  get carrying(): boolean { return this.packMesh.visible; }

  setTeam(team: Team): void {
    this.team = team;
    const g = sharedGeo();
    this.bodyMesh.geometry = g.body[team];
    for (const l of this.legs) l.geometry = g.leg[team];
    if (this.corpos) {
      this.corpos.atk.raiz.visible = team === 'atk';
      this.corpos.def.raiz.visible = team === 'def';
    }
  }

  /**
   * Aquecimento: os dois figurinos aparecem juntos, pra que o esqueleto de cada
   * um suba pra GPU na tela de carregamento e nao na troca de lado.
   */
  showBothBodies(on: boolean): void {
    if (!this.corpos) return;
    this.corpos.atk.raiz.visible = on || this.team === 'atk';
    this.corpos.def.raiz.visible = on || this.team === 'def';
  }

  /** O corpo de modelo em uso, se houver. */
  private get corpo(): BotBody | null {
    return this.corpos ? this.corpos[this.team] : null;
  }

  // ------------------------------------------------------------------
  // inventario
  // ------------------------------------------------------------------

  /** Da' uma arma ja' cheia. Primaria/secundaria nova substitui a antiga. */
  give(id: WeaponId): void {
    const def = WEAPON_DEFS[id];
    if (def.kind === 'gun') {
      for (const other of WEAPON_ORDER) {
        if (other !== id && WEAPON_DEFS[other].compSlot === def.compSlot) this.weapons.get(other)!.unlocked = false;
      }
    }
    const w = this.weapons.get(id)!;
    if (def.kind === 'grenade') {
      w.ammoInMag = w.unlocked ? w.ammoInMag + 1 : 1;
      w.unlocked = true;
      return;
    }
    w.unlocked = true;
    w.reset();
  }

  /** Morreu: perde tudo menos a faca. A pistola volta na proxima rodada. */
  strip(): void {
    for (const [id, w] of this.weapons) {
      w.unlocked = id === 'knife';
      w.reset();
    }
    this.armor = 0;
    this.helmet = false;
    this.kit = false;
  }

  /** Rodada nova pra quem sobreviveu: municao cheia, granada e colete ficam. */
  refill(): void {
    for (const w of this.weapons.values()) {
      if (w.unlocked && w.def.kind === 'gun') { w.ammoInMag = w.magSize; w.reserve = w.def.startReserve; w.cancelReload(); }
    }
  }

  equip(id: WeaponId): void {
    if (this.current === id || !this.weapons.get(id)!.available) return;
    this.weapon.cancelReload();
    this.current = id;
    this.gunMesh.geometry = sharedGeo().guns.get(id)!;
    this.drawTime = id === 'knife' ? 0.3 : 0.55;
    this.burstLeft = 0;
  }

  equipBest(): void {
    const p = this.primary;
    if (p && this.weapons.get(p)!.ammoInMag + Math.max(0, this.weapons.get(p)!.reserve) > 0) { this.equip(p); return; }
    const s = this.secondary;
    if (s) { this.equip(s); return; }
    this.equip('knife');
  }

  // ------------------------------------------------------------------
  // ordens
  // ------------------------------------------------------------------

  spawn(at: THREE.Vector3, yaw: number): void {
    this.position.copy(at);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.alive = true;
    this.health = 100;
    this.group.visible = true;
    this.group.rotation.set(0, yaw, 0);
    this.group.position.copy(at);
    this.deathT = 0;
    this.clearCombat();
    this.route = [];
    this.path = [];
    this.holdLook = null;
    this.task = 'none';
    this.blind = 0;
    this.crouching = false;
    this.crouchT = 0;
    this.pendingThrow = null;
    this.role = '';
    if (!this.weapons.get('knife')!.unlocked) this.weapons.get('knife')!.unlocked = true;
    this.current = 'knife';
    this.equipBest();
    this.drawTime = 0;
    this.syncBoxes();
  }

  clearCombat(): void {
    this.target = null;
    this.targetVisible = false;
    this.lastKnown = null;
    this.alertPos = null;
    this.recPitch = this.recYaw = 0;
  }

  /** Ir visitando estes pontos. `look` e' pra onde mirar ao chegar. */
  goTo(points: THREE.Vector3[], walk = false, look: THREE.Vector3 | null = null, time = 0, mirar = false): void {
    this.route = points.map((p) => p.clone());
    this.path = [];
    this.walk = walk;
    this.holdLook = look ? look.clone() : null;
    this.mirarAndando = mirar && look !== null;
    this.orderTime = time;
    this.ordem++;
  }

  stop(): void {
    this.route = [];
    this.path = [];
  }

  /** Levou tiro sem ver de onde: vira pra la'. */
  onHurt(from: THREE.Vector3, time: number): void {
    if (this.targetVisible) return;
    (this.alertPos ??= new THREE.Vector3()).copy(from);
    this.alertTime = time;
    this.alertDur = BOTS.alertNear;
    // Susto: a mira do proximo encontro comeca pior.
    this.task = 'none';
  }

  hear(pos: THREE.Vector3, time: number): void {
    if (this.targetVisible) return;
    const d = this.position.distanceTo(pos);
    // Barulho novo logo em seguida so' rouba a atencao se vier de mais perto.
    if (this.alertPos && time - this.alertTime < 0.8 && d >= this.position.distanceTo(this.alertPos) - 1) return;
    (this.alertPos ??= new THREE.Vector3()).copy(pos);
    this.alertTime = time;
    this.alertDur = BOTS.alertNear + (BOTS.alertFar - BOTS.alertNear) * clamp(d / 20, 0, 1);
  }

  flash(seconds: number): void {
    this.blind = Math.max(this.blind, seconds);
    this.targetVisible = false;
  }

  throwGrenade(kind: WeaponId, target: THREE.Vector3, lob = false): boolean {
    if (this.grenades(kind) <= 0 || this.pendingThrow || this.targetVisible) return false;
    this.pendingThrow = { kind, target: target.clone(), t: 0, lob };
    this.equip(kind);
    return true;
  }

  get throwing(): boolean { return this.pendingThrow !== null; }

  // ------------------------------------------------------------------
  // quadro
  // ------------------------------------------------------------------

  update(dt: number, world: BotWorld): void {
    if (!this.alive) { this.updateDeath(dt); return; }

    this.blind = Math.max(0, this.blind - dt);
    this.drawTime = Math.max(0, this.drawTime - dt);
    const reload = this.weapon.update(dt);
    if (reload === 'reload-finished') this.burstLeft = 0;

    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) {
      this.thinkTimer = BOTS.think * randRange(0.85, 1.15);
      this.think(world);
    }

    this.updateAim(dt, world);
    this.updateFire(dt, world);
    this.updateThrow(dt, world);
    this.updateMove(dt, world);
    this.updateAnim(dt);
    this.syncBoxes();
  }

  /** Visao, alvo e memoria. Roda poucas vezes por segundo, como um humano. */
  private think(world: BotWorld): void {
    const sk = world.skill;
    this.eye(_eye);
    const cosHalf = Math.cos((BOTS.fovDeg * Math.PI / 180) / 2);
    const fwdX = -Math.sin(this.yaw), fwdZ = -Math.cos(this.yaw);

    let best: Agent | null = null;
    let bestD = Infinity;
    let stillSees = false;
    if (this.blind <= 0.3) {
      for (const e of world.enemiesOf(this.team)) {
        if (!e.alive) continue;
        e.eye(_aim);
        _to.subVectors(_aim, _eye);
        const d = _to.length();
        if (d > BOTS.viewRange) continue;
        const hx = _to.x / Math.max(d, 0.001), hz = _to.z / Math.max(d, 0.001);
        const naFrente = fwdX * hx + fwdZ * hz;
        const tracking = e === this.target;
        if (!tracking && naFrente < cosHalf && d > 2.5) continue;
        // Cabeca ou peito a vista bastam: o pedaco de cabeca saindo da caixa
        // tambem e' alvo.
        let visivel = world.canSee(_eye, _aim);
        if (!visivel) {
          _aim.set(e.position.x, e.position.y + e.height * 0.62, e.position.z);
          visivel = world.canSee(_eye, _aim);
        }
        if (!visivel) continue;
        if (tracking) stillSees = true;
        // Prefere quem ja' esta' na mira: trocar de alvo a cada pensada e'
        // o jeito mais rapido de nao matar ninguem.
        const peso = tracking ? d * 0.5 : d;
        if (peso < bestD) { bestD = peso; best = e; }
      }
    }

    if (best) {
      const novo = best !== this.target || !this.targetVisible;
      if (novo && !(best === this.target && stillSees)) {
        best.eye(_aim);
        const d = _aim.distanceTo(_eye);
        const lateral = 1 - Math.max(0, fwdX * (_aim.x - _eye.x) / d + fwdZ * (_aim.z - _eye.z) / d);
        // Reacao: base da dificuldade, mais lenta pra quem aparece no canto do olho.
        this.reaction = sk.reaction * randRange(0.8, 1.3) * (1 + lateral * 0.8);
        if (best === this.target && world.time - this.lastKnownTime < 1.2) this.reaction *= 0.4;
        const speed = Math.hypot(best.velocity.x, best.velocity.z);
        const erro = sk.aimError * (1 + speed / 5) * randRange(0.7, 1.2);
        const a = Math.random() * Math.PI * 2;
        this.errYaw = Math.cos(a) * erro;
        this.errPitch = Math.sin(a) * erro * 0.6;
        this.aimHead = Math.random() < sk.head;
        this.burstLeft = 0;
        if (best !== this.target) world.botSpotted(this, best);
      }
      this.target = best;
      this.targetVisible = true;
      this.lastKnown = (this.lastKnown ?? new THREE.Vector3()).copy(best.position);
      this.lastKnownTime = world.time;
    } else {
      this.targetVisible = false;
      if (this.target && (!this.target.alive || world.time - this.lastKnownTime > BOTS.memory)) {
        this.target = null;
      }
    }

    if (this.holdLook && this.idle && this.visadaOrdem !== this.ordem) this.conferirVisada(world);
    if (this.alertPos && world.time - this.alertTime < this.alertDur && this.alertPos.distanceToSquared(this.alertDe) > 2) {
      this.alertDe.copy(this.alertPos);
      if (!this.pontoDeAparicao(world, this.alertPos, this.alertLook)) this.alertLook.copy(this.alertPos);
    }

    // Recarrega quando esta' calmo e o pente esta' baixo.
    const w = this.weapon;
    if (!this.targetVisible && w.def.kind === 'gun' && !w.reloading
      && w.ammoInMag < w.magSize * 0.45 && world.time - this.lastKnownTime > 1.5) {
      w.startReload();
    }
    // Sem bala na principal e nenhuma reserva: saca a pistola.
    if (w.def.kind === 'gun' && w.ammoInMag === 0 && !w.canReload) this.equipBest();
    if (!this.pendingThrow && w.def.kind === 'grenade') this.equipBest();
  }

  /** `pontoDeAparicao` visto do olho deste bot. */
  private pontoDeAparicao(world: BotWorld, de: THREE.Vector3, out: THREE.Vector3): boolean {
    return pontoDeAparicao(world, de, this.eye(_eye), out);
  }

  /** Chegou no posto: pra onde olhar, da' pra agachar, e quanto o olhar balanca? */
  private conferirVisada(world: BotWorld): void {
    const look = this.holdLook!;
    this.visadaOrdem = this.ordem;
    this.eye(_eye);
    if (world.level.hasLineOfSight(_eye, _to.set(look.x, look.y + 1.0, look.z))
      || !this.pontoDeAparicao(world, look, this.olharEf)) this.olharEf.copy(look);
    const olhar = this.olharEf;
    _aim.set(this.position.x, this.position.y + BOT_HEIGHT * CROUCH_SCALE - 0.14, this.position.z);
    _to.set(olhar.x, olhar.y + 1.0, olhar.z);
    this.agachaVe = !this.crouching || world.level.hasLineOfSight(_aim, _to);
    if (!this.crouching || !this.agachaVe) _aim.y = this.position.y + BOT_HEIGHT - 0.14;
    const base = Math.atan2(-(olhar.x - this.position.x), -(olhar.z - this.position.z));
    const livre = (yaw: number): boolean =>
      world.level.hasLineOfSight(_aim, _to.set(_aim.x - Math.sin(yaw) * 2.5, _aim.y, _aim.z - Math.cos(yaw) * 2.5));
    this.balanco = 0;
    for (const amp of [0.18, 0.09]) {
      if (livre(base + amp) && livre(base - amp)) { this.balanco = amp; break; }
    }
  }

  private aimPoint(out: THREE.Vector3): THREE.Vector3 | null {
    const t = this.target;
    if (t && this.targetVisible) {
      if (this.aimHead) t.head.center(out);
      else out.set(t.position.x, t.position.y + t.height * 0.68, t.position.z);
      // Um tico de antecipacao: mira onde o alvo vai estar no proximo tiro.
      out.addScaledVector(t.velocity, 0.06);
      return out;
    }
    return null;
  }

  private updateAim(dt: number, world: BotWorld): void {
    const sk = world.skill;
    this.eye(_eye);
    let wantYaw = this.yaw;
    let wantPitch = 0;
    let rate = sk.turn;

    const alvo = this.aimPoint(_aim);
    if (this.pendingThrow) {
      _to.subVectors(this.pendingThrow.target, _eye);
      wantYaw = Math.atan2(-_to.x, -_to.z);
      wantPitch = 0.35;
    } else if (alvo) {
      _to.subVectors(alvo, _eye);
      wantYaw = Math.atan2(-_to.x, -_to.z) + this.errYaw;
      wantPitch = Math.atan2(_to.y, Math.hypot(_to.x, _to.z)) + this.errPitch;
      // O erro encolhe com o tempo olhando pro alvo, ate' um piso.
      const k = Math.exp(-sk.settle * dt);
      this.errYaw *= k; this.errPitch *= k;
      const piso = sk.aimFloor;
      if (Math.abs(this.errYaw) < piso) this.errYaw = (Math.random() - 0.5) * piso * 2;
      if (Math.abs(this.errPitch) < piso * 0.6) this.errPitch = (Math.random() - 0.5) * piso * 1.2;
      if (this.blind > 0) { wantYaw += Math.sin(world.time * 3 + this.id) * 0.6; }
    } else if (this.lastKnown && world.time - this.lastKnownTime < BOTS.memory) {
      _aim.set(this.lastKnown.x, this.lastKnown.y + 1.4, this.lastKnown.z);
      _to.subVectors(_aim, _eye);
      wantYaw = Math.atan2(-_to.x, -_to.z);
      wantPitch = Math.atan2(_to.y, Math.hypot(_to.x, _to.z));
    } else if (this.alertPos && world.time - this.alertTime < this.alertDur) {
      const ouvido = this.alertPos.distanceToSquared(this.alertDe) <= 2 ? this.alertLook : this.alertPos;
      _to.subVectors(ouvido, _eye);
      wantYaw = Math.atan2(-_to.x, -_to.z);
      wantPitch = clamp(Math.atan2(_to.y + 1.2, Math.hypot(_to.x, _to.z)), -0.3, 0.3);
      rate *= 0.8;
    } else if (this.mirarAndando && this.holdLook && this.path.length > 0) {
      _to.subVectors(this.holdLook, _eye);
      wantYaw = Math.atan2(-_to.x, -_to.z);
      wantPitch = clamp(Math.atan2(_to.y + 0.6, Math.hypot(_to.x, _to.z)), -0.4, 0.3);
    } else if (Math.hypot(this.velocity.x, this.velocity.z) > 1.2 && this.path.length > 0) {
      // Andando: olha pra onde vai, com um tico de antecedencia na curva.
      const next = this.path[0]!;
      wantYaw = Math.atan2(-(next.x - this.position.x), -(next.z - this.position.z));
      rate *= 0.6;
    } else if (this.holdLook) {
      _to.subVectors(this.visadaOrdem === this.ordem ? this.olharEf : this.holdLook, _eye);
      const balanco = this.visadaOrdem === this.ordem ? this.balanco : 0;
      wantYaw = Math.atan2(-_to.x, -_to.z) + Math.sin(world.time * 0.6 + this.id * 1.7) * balanco;
      wantPitch = clamp(Math.atan2(_to.y + 1.2, Math.hypot(_to.x, _to.z)), -0.25, 0.25);
      rate *= 0.5;
    }

    // Giro com teto de velocidade: e' isso que deixa flanquear valer a pena.
    const dy = angleDiff(this.yaw, wantYaw);
    const passo = rate * dt;
    this.yaw += clamp(dy * Math.min(1, dt * 14), -passo, passo);
    this.pitch = damp(this.pitch, clamp(wantPitch, -1.2, 1.2), 10, dt);

    // O recuo do bot volta como o do jogador.
    const rec = this.weapon.def.recoilRecovery;
    this.recPitch = damp(this.recPitch, 0, rec, dt);
    this.recYaw = damp(this.recYaw, 0, rec, dt);
  }

  private updateFire(dt: number, world: BotWorld): void {
    this.burstPause = Math.max(0, this.burstPause - dt);
    if (!this.targetVisible || !this.target || this.pendingThrow || this.frozen) return;
    this.reaction -= dt;
    if (this.reaction > 0 || this.drawTime > 0 || this.blind > 0.6) return;

    const w = this.weapon;
    if (w.def.kind === 'grenade') { this.equipBest(); return; }
    if (w.reloading) return;
    if (w.def.kind === 'gun' && w.ammoInMag === 0) {
      if (!w.startReload()) this.equipBest();
      return;
    }

    this.eye(_eye);
    const t = this.target;
    t.eye(_aim);
    const dist = _aim.distanceTo(_eye);
    if (w.isMelee && dist > 2.2) return;

    // Aponta perto o bastante do alvo? Tolerancia = largura do corpo naquela
    // distancia: bot nao atira pro nada esperando acertar.
    _to.subVectors(_aim, _eye);
    const yawAlvo = Math.atan2(-_to.x, -_to.z);
    const pitchAlvo = Math.atan2(_to.y - t.height * 0.25, Math.hypot(_to.x, _to.z));
    const tol = Math.max(0.025, Math.atan2(0.42, dist)) * 1.5;
    if (Math.abs(angleDiff(this.yaw, yawAlvo)) > tol + Math.abs(this.errYaw)
      || Math.abs(this.pitch - pitchAlvo) > tol * 1.4 + Math.abs(this.errPitch)) return;

    // Rajada controlada de longe, spray de perto.
    if (this.burstPause > 0) return;
    if (w.def.automatic && dist > 16) {
      if (this.burstLeft <= 0) this.burstLeft = randInt(2, dist > 30 ? 3 : 5);
    }

    const r = w.tryFire();
    if (r !== 'fired') return;

    // Direcao: mira + recuo + dispersao da propria arma.
    const p = this.pitch + this.recPitch;
    const y = this.yaw + this.recYaw;
    _dir.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)).normalize();
    const ctx: SpreadContext = {
      ads: w.def.scoped ? 1 : 0,
      move: clamp((Math.hypot(this.velocity.x, this.velocity.z) - TACTICAL.accurateSpeed) / 3, 0, 1),
      airborne: false,
      crouch: this.crouchT > 0.5,
      tactical: true,
    };
    const spread = w.currentSpread(ctx, TACTICAL.spread);
    _right.crossVectors(_dir, UP).normalize();
    _up.crossVectors(_right, _dir).normalize();
    world.botFired(this, w);
    for (let i = 0; i < w.def.pellets; i++) {
      _vel.copy(_dir);
      if (spread > 0) {
        _vel.addScaledVector(_right, gaussian() * spread).addScaledVector(_up, gaussian() * spread).normalize();
      }
      world.botShoot(this, _eye, _vel, w);
    }

    if (w.def.kind === 'gun') {
      const kick = w.recoilStep();
      const sobra = 1 - world.skill.spray;
      this.recPitch += kick.pitch * sobra;
      this.recYaw += kick.yaw * sobra;
      if (this.burstLeft > 0) {
        this.burstLeft--;
        if (this.burstLeft === 0) this.burstPause = randRange(0.22, 0.42);
      }
      // Sniper e arma de tiro unico: um tempinho entre um e outro, como um
      // humano reenquadrando.
      if (!w.def.automatic) w.addCooldown(w.shotInterval + randRange(0.05, 0.18));
    }
  }

  private updateThrow(dt: number, world: BotWorld): void {
    const pt = this.pendingThrow;
    if (!pt) return;
    if (this.targetVisible) { this.pendingThrow = null; this.equipBest(); return; }
    pt.t += dt;
    if (pt.t < 0.55) return;
    this.eye(_eye);
    _eye.y += 0.1;
    const vel = solveThrow(_eye, pt.target, pt.lob ? GRENADES.lobSpeed : GRENADES.throwSpeed, world.level)
      ?? solveThrow(_eye, pt.target, GRENADES.throwSpeed, world.level);
    this.pendingThrow = null;
    if (vel) {
      const w = this.weapons.get(pt.kind)!;
      w.ammoInMag = Math.max(0, w.ammoInMag - 1);
      if (w.ammoInMag === 0) w.unlocked = false;
      vel.add(_to.copy(this.velocity).multiplyScalar(0.5));
      world.botThrow(this, pt.kind, _eye.clone(), vel);
    }
    this.equipBest();
  }

  private updateMove(dt: number, world: BotWorld): void {
    let wishX = 0, wishZ = 0;
    let speed = TACTICAL.speedRun * this.weapon.def.moveMult;

    const parado = this.frozen || this.task !== 'none' || this.pendingThrow !== null;
    const engajado = this.targetVisible && this.target !== null && this.reaction < 0.15;

    if (!parado && engajado) {
      const w = this.weapon;
      if (w.isMelee && this.target) {
        // Faca: corre pra cima.
        _to.subVectors(this.target.position, this.position);
        const d = Math.hypot(_to.x, _to.z);
        if (d > 1.2) { wishX = _to.x / d; wishZ = _to.z / d; }
      } else if (!w.def.automatic || w.def.compSlot === 2 || w.def.id === 'smg') {
        // Pistola e arma leve: passinho de lado entre os tiros.
        this.strafeTimer -= dt;
        if (this.strafeTimer <= 0) { this.strafeTimer = randRange(0.35, 0.8); this.strafeDir *= -1; }
        if (w.def.id !== 'sniper' && w.def.id !== 'deagle') {
          wishX = Math.cos(this.yaw) * this.strafeDir;
          wishZ = -Math.sin(this.yaw) * this.strafeDir;
          speed *= TACTICAL.walkMult * 0.6;
        }
      }
      // Fuzil: para pra atirar (o tiro andando erra de proposito).
    } else if (!parado) {
      this.followPath(world);
      const next = this.path[0];
      if (next) {
        _to.subVectors(next, this.position);
        const d = Math.hypot(_to.x, _to.z);
        if (d > 0.01) { wishX = _to.x / d; wishZ = _to.z / d; }
        // Devagar e em silencio chegando perto do inimigo lembrado.
        const lembrando = this.lastKnown && world.time - this.lastKnownTime < BOTS.memory + 2;
        if (this.walk || lembrando) speed *= TACTICAL.walkMult;
      }
    }

    // Afasta de quem esta' colado: cinco bots no mesmo corredor viravam um so'.
    //
    // Aliado A FRENTE nao e' empurrao pra tras, e' desvio de lado. Empurrando
    // direto, a forca de separacao empatava com a vontade de andar a ~27 cm do
    // outro e o bot ficava parado ali pra sempre — foi o que travava quem
    // tinha um aliado (ou o jogador parado) no meio do caminho.
    const wx0 = wishX, wz0 = wishZ;
    const querAndar = Math.hypot(wx0, wz0) > 0.5;
    // Congelado (tempo de compra) nao escorrega nem por empurrao de aliado.
    if (!this.frozen) for (const a of world.alliesOf(this.team)) {
      if (a === this || !a.alive) continue;
      const dx = this.position.x - a.position.x, dz = this.position.z - a.position.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.81 && d2 > 0.0001) {
        const d = Math.sqrt(d2);
        let px = (dx / d) * (0.9 - d) * 1.6;
        let pz = (dz / d) * (0.9 - d) * 1.6;
        const contra = px * wx0 + pz * wz0;
        if (querAndar && contra < 0) {
          px -= contra * wx0;
          pz -= contra * wz0;
          // Lado do desvio: pra onde o outro NAO esta'; de frente exata, direita.
          const lado = px * -wz0 + pz * wx0 >= 0 ? 1 : -1;
          px += -wz0 * lado * 0.7;
          pz += wx0 * lado * 0.7;
        }
        wishX += px;
        wishZ += pz;
      }
    }

    const wl = Math.hypot(wishX, wishZ);
    if (wl > 1) { wishX /= wl; wishZ /= wl; }
    const alvoX = wishX * speed, alvoZ = wishZ * speed;
    const k = 1 - Math.exp(-12 * dt);
    this.velocity.x += (alvoX - this.velocity.x) * k;
    this.velocity.z += (alvoZ - this.velocity.z) * k;
    this.velocity.y = Math.max(this.velocity.y - PLAYER.gravity * dt, -PLAYER.maxFallSpeed);

    const antes = _antes.copy(this.position);
    moveCharacter(this.position, this.velocity, BOT_RADIUS, this.height, world.level.colliders, dt, PLAYER.stepHeight);

    // Passos: so' correndo. Andando e' em silencio, como o jogador.
    const hs = Math.hypot(this.position.x - antes.x, this.position.z - antes.z);
    if (hs > 0 && !this.walk && Math.hypot(this.velocity.x, this.velocity.z) > 2.6) {
      this.stepDist += hs;
      if (this.stepDist > 2.0) { this.stepDist = 0; world.botStep(this); }
    }

    // Preso numa quina: refaz o caminho; insistindo, da' um passo de lado.
    if (wl > 0.5 && !engajado) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 1.2) {
        if (this.position.distanceTo(this.stuckFrom) < 0.4) {
          this.path = [];
          this.velocity.x += randRange(-3, 3);
          this.velocity.z += randRange(-3, 3);
        }
        this.stuckTimer = 0;
        this.stuckFrom.copy(this.position);
      }
    } else {
      this.stuckTimer = 0;
      this.stuckFrom.copy(this.position);
    }
  }

  private followPath(world: BotWorld): void {
    if (this.path.length === 0 && this.route.length > 0) {
      this.path = world.findPath(this.position, this.route[0]!);
      if (this.path.length === 0) this.route.shift();
    }
    while (this.path.length > 0) {
      const next = this.path[0]!;
      const d = Math.hypot(next.x - this.position.x, next.z - this.position.z);
      const ultimo = this.path.length === 1;
      if (d > (ultimo ? 0.35 : 0.7)) break;
      this.path.shift();
      if (this.path.length === 0) {
        this.route.shift();
        if (this.route.length > 0) this.path = world.findPath(this.position, this.route[0]!);
      }
    }
  }

  private updateAnim(dt: number): void {
    // `crouching` e' "agachar quando chegar": a defesa recebe a ordem junto com
    // o lugar a segurar, e sem esta conta corria o caminho inteiro agachada (a
    // toda velocidade, com a caixa de acerto de quem esta' abaixado).
    const parado = Math.hypot(this.velocity.x, this.velocity.z) < 1.2;
    const agacha = this.crouching && this.agachaVe && this.visadaOrdem === this.ordem;
    const want = (agacha && parado) || this.task !== 'none' ? 1 : 0;
    this.crouchT = damp(this.crouchT, want, 10, dt);
    if (this.corpo) { this.updateBody(dt); return; }
    const sy = 1 - (1 - CROUCH_SCALE) * this.crouchT;

    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    this.legPhase += hs * dt * 3.4;
    const amp = Math.min(hs / 5, 1) * 0.55;
    this.legs[0]!.rotation.x = Math.sin(this.legPhase) * amp;
    this.legs[1]!.rotation.x = -Math.sin(this.legPhase) * amp;

    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw, 0);
    this.group.scale.set(1, sy, 1);
    this.gunMesh.rotation.x = clamp(this.pitch, -0.6, 0.6) * 0.8;
    this.gunMesh.visible = this.weapon.def.kind !== 'grenade' || this.pendingThrow !== null;
  }

  die(): void {
    this.alive = false;
    this.deathT = 0;
    this.target = null;
    this.targetVisible = false;
    this.task = 'none';
    this.pendingThrow = null;
    this.carrying = false;
    this.route = [];
    this.path = [];
  }

  /**
   * Corpo de modelo: a clipe de andar no tronco e nas pernas, e os bracos indo
   * ate' a arma por IK. A arma sai do PEITO da pose (e nao de um ponto fixo),
   * pra balancar junto com o passo — e e' a mira, nao a clipe, que diz pra onde
   * ela aponta.
   */
  private updateBody(dt: number): void {
    const corpo = this.corpo!;
    this.group.position.copy(this.position);
    this.group.rotation.set(0, this.yaw, 0);
    this.group.scale.set(1, 1, 1);
    this.group.updateMatrixWorld(true);

    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    // Frente do bot e' (-sen, 0, -cos); a direita, (cos, 0, -sen).
    const frente = -this.velocity.x * sy - this.velocity.z * cy;
    const lado = this.velocity.x * cy - this.velocity.z * sy;
    const def = this.weapon.def;
    const empunhadura: Empunhadura = def.kind === 'melee' ? 'faca'
      : def.kind === 'grenade' ? 'granada'
        : def.compSlot === 2 ? 'curta' : 'longa';
    const pitch = clamp(this.pitch, -0.9, 0.9);
    corpo.animar(dt, { frente, lado, agachado: this.crouchT, pitch, empunhadura });

    const pega = PEGADA[empunhadura];
    const peito = corpo.peito(_peito);
    this.gunMesh.position.set(peito.x + pega.arma[0], peito.y + pega.arma[1], peito.z + pega.arma[2]);
    this.gunMesh.rotation.set(empunhadura === 'faca' ? pitch * 0.3 - 0.5 : pitch, 0, 0);
    this.gunMesh.visible = !this.povHidden && (def.kind !== 'grenade' || this.pendingThrow !== null);
    const len = gunLength(this.current);
    _telha.set(pega.telha[0], pega.telha[1], pega.telha[2] - len * pega.telhaFracao);
    _punho.set(pega.punho[0], pega.punho[1], pega.punho[2]);
    corpo.bracos({ frente, lado, agachado: this.crouchT, pitch, empunhadura, arma: this.gunMesh, punho: _punho, telha: _telha });

    this.packMesh.position.set(peito.x, peito.y - PACK_ALTURA, peito.z - 0.02);
    corpo.raiz.visible = !this.povHidden;
  }

  /** Cai de costas e fica: o corpo no chao e' informacao pro resto da rodada. */
  private updateDeath(dt: number): void {
    if (!this.group.visible) return;
    this.deathT = Math.min(1, this.deathT + dt * 2.4);
    const e = 1 - Math.pow(1 - this.deathT, 3);
    this.group.rotation.set(-Math.PI / 2 * e * 0.97, this.yaw, 0);
    this.group.position.set(this.position.x, this.position.y + 0.12 * e, this.position.z);
    this.group.scale.set(1, 1, 1);
    const corpo = this.corpo;
    if (corpo) {
      // A arma ja' esta' no chao (o Competitive solta uma); o corpo para de
      // respirar enquanto cai.
      this.gunMesh.visible = false;
      this.group.updateMatrixWorld(true);
      corpo.animar(dt * (1 - this.deathT), { frente: 0, lado: 0, agachado: 0, pitch: 0, empunhadura: 'granada' });
      corpo.raiz.visible = !this.povHidden;
    }
  }

  syncBoxes(): void {
    const h = this.height;
    const p = this.position;
    const headY = p.y + h - 0.16;
    this.head.min.set(p.x - 0.15, headY - 0.15, p.z - 0.15);
    this.head.max.set(p.x + 0.15, headY + 0.16, p.z + 0.15);
    this.body.min.set(p.x - 0.27, p.y, p.z - 0.27);
    this.body.max.set(p.x + 0.27, headY - 0.15, p.z + 0.27);
  }

  /** Ponto de onde o tracer sai: a ponta da arma desenhada. */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    if (this.corpo) {
      out.set(0, 0, 0.06 - gunLength(this.current));
      return this.gunMesh.localToWorld(out);
    }
    const len = (sharedGeo().guns.get(this.current)!.boundingBox?.min.z ?? -0.7);
    out.set(0.06, 1.27 * (1 - (1 - CROUCH_SCALE) * this.crouchT), -0.2 + len);
    out.applyAxisAngle(UP, this.yaw);
    return out.add(this.position);
  }
}

/** Precisa existir no aquecimento: compila o material e sobe a geometria. */
export function botWarmupMeshes(): THREE.Object3D {
  const g = sharedGeo();
  const grupo = new THREE.Group();
  for (const [id, geo] of g.guns) {
    geo.computeBoundingBox();
    if (id === 'rifle') grupo.add(new THREE.Mesh(geo, g.gunMat));
  }
  return grupo;
}
