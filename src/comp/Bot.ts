import * as THREE from 'three';
import { BOTS, GRENADES, PLAYER, TACTICAL } from '../config';
import { clamp, damp, gaussian, randInt, randRange } from '../core/math';
import { moveCharacter } from '../world/Physics';
import type { Level } from '../world/Level';
import { Weapon, type SpreadContext } from '../weapons/Weapon';
import { WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from '../weapons/WeaponDefs';
import { freioDoTiro, trancoDaMira } from '../player/Player';
import { BASE_STATS } from '../player/Stats';
import { corpoSemOssos, Silhueta } from './silhueta';
import type { Agent, Team } from './types';
import { Arremesso } from './arremesso';
import { CROUCH_SCALE, Figura, LANCE_ARMADO } from './Figura';
import type { GrenadeKind } from './Grenades';
import type { Golpe } from './Boneco';
import { MARCA, type Remoto } from '../rede/retrato';

export const BOT_HEIGHT = 1.8;
export const BOT_RADIUS = 0.32;

export interface BotSkill {
  reaction: number;
  aimError: number;
  aimFloor: number;
  settle: number;
  turn: number;
  head: number;
  spray: number;
  desvia: number;
  esquiva: number;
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
  /** O braco comecou a ir: a granada sai em `GRENADES.solta`. */
  botArremessa(bot: Bot): void;
  botThrow(bot: Bot, kind: WeaponId, origin: THREE.Vector3, velocity: THREE.Vector3): void;
  /** A granada ficou na mao: apareceu inimigo, ou (`semAngulo`) dali nao ha' lance que preste. */
  botDesistiu(bot: Bot, jogada: string, semAngulo: boolean): void;
  botStep(bot: Bot): void;
  botReload(bot: Bot): void;
  botSpotted(bot: Bot, enemy: Agent): void;
}


// ---------------------------------------------------------------------------

/** Quanto antes do proximo tiro (s) ele para de andar: a freada ate' a arma contar como parada. */
const FREADA = 0.13;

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

/**
 * Quem espera alguem sair de tras da parede mira um palmo PRA FORA da quina, e nao na
 * aresta: raspando nela, metade da visao e' parede, e um passo de lado vira o nariz pra
 * dentro dela. Gira `alvo` em volta do olho, o menos que der, ate' a frente ficar livre.
 */
function abrirDaParede(level: Level, olho: THREE.Vector3, alvo: THREE.Vector3): void {
  const dx = alvo.x - olho.x, dz = alvo.z - olho.z, base = Math.atan2(-dx, -dz);
  const livre = (yaw: number): boolean =>
    level.hasLineOfSight(olho, _ap.set(olho.x - Math.sin(yaw) * 2.5, olho.y, olho.z - Math.cos(yaw) * 2.5));
  for (let k = 0; k <= 10; k++) for (const lado of [k * 0.1, k * -0.1]) {
    if (!livre(base + lado - 0.1) || !livre(base + lado + 0.1)) continue;
    const d = Math.max(Math.hypot(dx, dz), 2.5);
    if (k) alvo.set(olho.x - Math.sin(base + lado) * d, alvo.y, olho.z - Math.cos(base + lado) * d);
    return;
  }
}

export type BotTask = 'none' | 'plant' | 'defuse';
/** Como o boneco fica no menu: de mira feita, com a arma baixa, ou agachado. */
export type JeitoDePosar = 'mirando' | 'descanso' | 'agachado';

export class Bot implements Agent {
  id: number;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly silhueta = new Silhueta((s) => {
    const { corpo } = this.figura;
    if (corpo) corpo.contorno(s); else corpoSemOssos(s, this.position, this.yaw, this.height);
  });

  team: Team;
  alive = false;
  health = 100;
  armor = 0;
  helmet = false;
  kit = false;
  yaw = 0;
  pitch = 0;
  crouching = false;
  /** Quanto o corpo esta' agachado (0..1), suavizado. */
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
  /** De onde a visada foi conferida: escorregou um palmo, confere de novo. */
  private visadaDe = new THREE.Vector3();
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
  /** De quem e' a lembranca: morreu, ninguem mais espera ele sair dali. */
  private lembrado: Agent | null = null;
  private alertPos: THREE.Vector3 | null = null;
  private alertTime = -99;
  /** Quanto dura a atencao no ultimo barulho — mais perto, mais tempo. */
  private alertDur = 2.5;
  /** Onde quem fez o barulho entraria no campo de visao (ver `pontoDeAparicao`). */
  private alertLook = new THREE.Vector3();
  /** Onde o inimigo sumiu, ja' com o olhar fora da parede. */
  private lembraLook = new THREE.Vector3();
  private alertDe = new THREE.Vector3(Infinity, 0, 0);
  private reaction = 0;
  private errYaw = 0;
  private errPitch = 0;
  private aimHead = false;
  private recPitch = 0;
  private recYaw = 0;
  /** O que falta do freio por ter levado tiro. */
  private tagTimer = 0;
  private burstLeft = 0;
  private burstPause = 0;
  private drawTime = 0;
  /** Segundos de cegueira restantes (flash). */
  blind = 0;
  private thinkTimer = Math.random() * BOTS.think;
  private stuckTimer = 0;
  private stuckFrom = new THREE.Vector3();
  private stepDist = 0;
  /** `solta`: quanto falta pra granada sair da mao. Negativo enquanto ele ainda procura o lance. */
  private pendingThrow: {
    kind: GrenadeKind; target: THREE.Vector3; t: number; plano: Arremesso | null; jogada: string; solta: number;
  } | null = null;
  private depoisDoLance = 0;
  private strafeDir = 1;
  private strafeTimer = 0;
  /** Nesta pausa do tiro ele anda de lado. */
  private danca = false;
  /** Onde a ultima ordem o deixou: o passo de lado nao pode tirar ele do posto pra sempre. */
  private posto: THREE.Vector3 | null = null;

  private readonly figura: Figura;
  /** O que esta' na cena; o corpo mora no `Figura`. */
  get group(): THREE.Group { return this.figura.group; }
  /** O espectador esta' nos olhos deste bot. */
  set povHidden(on: boolean) { this.figura.oculta = on; }

  /**
   * Quem manda neste corpo e' outra maquina: gente jogando de longe e, na pagina de uma visita,
   * todos os outros. Preenchido, ele nao pensa nem colide: copia o estado que chegou e anima.
   */
  remoto: Remoto | null = null;
  private lanceDeAntes = 0;
  private recarregava = false;

  /** `lugar`: de 1 a 9, so' pra escolher a roupa. O numero e o nome mudam a cada partida. */
  constructor(lugar: number, public name: string, team: Team) {
    this.id = lugar;
    this.team = team;
    this.figura = new Figura(lugar - 1, team);
    for (const wid of WEAPON_ORDER) {
      this.weapons.set(wid, new Weapon(WEAPON_DEFS[wid], wid === 'knife', { ...BASE_STATS }));
    }
  }

  /** A dispersao dele e' a mesma conta do jogador. */
  get spreadContext(): SpreadContext {
    return {
      ads: this.weapon.def.scoped ? 1 : 0,
      move: clamp((Math.hypot(this.velocity.x, this.velocity.z) - TACTICAL.accurateSpeed) / 3, 0, 1),
      airborne: false,
      crouch: this.crouchT > 0.5,
      tactical: true,
    };
  }

  /** Poe a camera nos olhos dele, com o recuo da arma que ele segura. */
  verPelosOlhos(camera: THREE.Camera): void {
    this.eye(camera.position);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(this.pitch + this.recPitch, this.yaw + this.recYaw, 0);
  }

  /** Pra onde a arma aponta agora, com o recuo: e' o que os outros precisam ver. */
  get mira(): { yaw: number; pitch: number } { return { yaw: this.yaw + this.recYaw, pitch: this.pitch + this.recPitch }; }
  /** 0 em pe', 1 agachado. */
  get agachado(): number { return this.crouchT; }
  /** Andando em silencio. */
  get andando(): boolean { return this.walk; }

  /** O meio do corpo caido, que rola e para longe de onde ele morreu. */
  ondeCaiu(out: THREE.Vector3): void { this.figura.caido(out); }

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
  set carrying(on: boolean) { this.figura.mochila = on; }
  get carrying(): boolean { return this.figura.mochila; }

  setTeam(team: Team): void {
    this.team = team;
    this.figura.vestirTime(team);
  }

  /** Aquecimento: os dois figurinos em quadro. */
  showBothBodies(on: boolean): void { this.figura.osDois(on); }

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
    this.figura.vestirArma(id);
    this.drawTime = id === 'knife' ? 0.3 : 0.55;
    // Acompanhar o lance ja' era tempo de saque: surpreendido no meio do gesto, ele nao paga os dois.
    if (this.depoisDoLance > 0) this.drawTime = Math.max(0, this.drawTime - (GRENADES.recover - this.depoisDoLance));
    this.depoisDoLance = 0;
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
    this.figura.nascer(at, yaw);
    this.clearCombat();
    this.stop();
    this.holdLook = null;
    this.task = 'none';
    this.blind = 0;
    this.crouching = false;
    this.crouchT = 0;
    this.pendingThrow = null;
    this.role = '';
    if (!this.weapons.get('knife')!.unlocked) this.weapons.get('knife')!.unlocked = true;
    this.current = 'knife';
    this.figura.vestirArma('knife');
    this.equipBest();
    this.drawTime = 0;
    this.remoto?.nascer(at, yaw, this.current);
    this.lanceDeAntes = 0;
    this.recarregava = false;
    this.silhueta.mexeu(this.position, this.height);
  }

  clearCombat(): void {
    this.depoisDoLance = 0;
    this.target = null;
    this.targetVisible = false;
    this.lastKnown = null;
    this.alertPos = null;
    this.recPitch = this.recYaw = this.tagTimer = 0;
  }

  /** Ir visitando estes pontos. `look` e' pra onde mirar ao chegar. */
  goTo(points: THREE.Vector3[], walk = false, look: THREE.Vector3 | null = null, time = 0, mirar = false): void {
    this.route = points.map((p) => p.clone());
    this.posto = points[points.length - 1]?.clone() ?? null;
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
    this.posto = null;
  }

  /**
   * Levou tiro: a mira pula e o passo trava, pela mesma conta do jogador. Sem isso, acertar
   * primeiro nao valia nada contra bot. E, se nao via quem foi, vira pra la'.
   */
  onHurt(from: THREE.Vector3, time: number, dano: number, comColete: boolean): void {
    const tranco = trancoDaMira(dano, comColete);
    this.recPitch += tranco;
    this.recYaw += (Math.random() - 0.5) * tranco;
    this.tagTimer = TACTICAL.tagTime;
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

  /** Onde ele esta' no gesto do arremesso (ver `PoseDaFigura.lance`). */
  get lance(): number {
    if (this.remoto) return this.remoto.lance;
    const pt = this.pendingThrow;
    if (pt) {
      return pt.solta >= 0 ? 1 - (1 - LANCE_ARMADO) * (pt.solta / GRENADES.solta)
        : Math.max(0.01, LANCE_ARMADO * Math.min(1, pt.t / (BOTS.windup - GRENADES.solta)));
    }
    return this.depoisDoLance > 0 ? 2 - this.depoisDoLance / GRENADES.recover : 0;
  }

  /** `jogada`: o nome da jogada combinada, pra outro poder faze-la se esta granada nao sair. */
  throwGrenade(kind: GrenadeKind, target: THREE.Vector3, jogada = ''): boolean {
    if (this.grenades(kind) <= 0 || this.pendingThrow || this.targetVisible) return false;
    this.pendingThrow = { kind, target: target.clone(), t: 0, plano: null, jogada, solta: -1 };
    this.depoisDoLance = 0;
    this.equip(kind);
    return true;
  }

  get throwing(): boolean { return this.pendingThrow !== null; }
  get jogada(): string { return this.pendingThrow?.jogada ?? ''; }

  // ------------------------------------------------------------------
  // quadro
  // ------------------------------------------------------------------

  update(dt: number, world: BotWorld): void {
    if (!this.alive) { this.figura.cair(dt, world.level.paraCorpo); return; }

    this.blind = Math.max(0, this.blind - dt);
    this.drawTime = Math.max(0, this.drawTime - dt);
    this.tagTimer = Math.max(0, this.tagTimer - dt);
    for (const w of this.weapons.values()) if (w !== this.weapon) w.descansar(dt);
    const reload = this.weapon.update(dt);
    if (this.remoto) { this.seguir(dt, world, this.remoto); return; }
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
    this.silhueta.mexeu(this.position, this.height);
  }

  /** Comandado de longe: o corpo vai pra onde a outra maquina diz que ele esta'. */
  private seguir(dt: number, world: BotWorld, r: Remoto): void {
    if (r.arma !== this.current) this.empunhar(r.arma, r.confere);
    if (!r.confere) {
      this.health = r.vida;
      this.armor = r.colete;
      this.helmet = r.tem(MARCA.capacete);
      this.kit = r.tem(MARCA.kit);
    }
    const w = this.weapon;
    if (w.def.kind === 'gun' && r.arma === this.current) {
      w.ammoInMag = Math.min(r.pente, w.magSize);
      // Numa visita ninguem sabe a reserva dos outros: basta pra a recarga dele aparecer.
      w.reserve = r.confere ? Math.min(r.reserva, w.def.reserveMax) : 1;
      const recarrega = r.tem(MARCA.recarrega);
      if (recarrega && !this.recarregava && w.startReload()) world.botReload(this);
      else if (!recarrega && w.reloading) w.cancelReload();
      this.recarregava = recarrega;
    } else this.recarregava = false;
    _antes.copy(this.position);
    this.position.copy(r.pos);
    this.velocity.copy(r.vel);
    this.yaw = r.yaw;
    this.pitch = r.pitch;
    this.crouchT = r.agacha;
    this.crouching = r.agacha > 0.5;
    this.walk = r.tem(MARCA.silencio);
    if (r.lance > 0 && this.lanceDeAntes === 0) world.botArremessa(this);
    this.lanceDeAntes = r.lance;
    this.pisar(world, Math.hypot(this.position.x - _antes.x, this.position.z - _antes.z), !r.tem(MARCA.chao));
    this.vestir(dt);
    this.silhueta.mexeu(this.position, this.height);
  }

  /** A arma que a outra maquina diz que esta' na mao dele. `confere`: so' se ele tiver mesmo essa. */
  private empunhar(id: WeaponId, confere: boolean): void {
    const w = this.weapons.get(id)!;
    // Lancada a ultima granada, a mao ainda acompanha o gesto com ela.
    if (confere && !w.unlocked) return;
    w.unlocked = true;
    if (w.isGrenade && w.ammoInMag === 0 && !confere) w.ammoInMag = 1;
    this.weapon.cancelReload();
    this.current = id;
    this.figura.vestirArma(id);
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
        _to.subVectors(e.eye(_aim), _eye);
        const d = _to.length();
        if (d > BOTS.viewRange) continue;
        const hx = _to.x / Math.max(d, 0.001), hz = _to.z / Math.max(d, 0.001);
        const naFrente = fwdX * hx + fwdZ * hz;
        const tracking = e === this.target;
        if (!tracking && naFrente < cosHalf && d > 2.5) continue;
        // Cabeca ou peito a vista bastam: o pedaco de cabeca saindo do engradado
        // tambem e' alvo.
        if (!world.canSee(_eye, e.silhueta.cabeca(_aim)) && !world.canSee(_eye, e.silhueta.peito(_aim))) continue;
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
        const v = Math.hypot(this.velocity.x, this.velocity.z);
        this.reaction = sk.reaction * randRange(0.8, 1.3) * (1 + lateral * 0.8)
          * (v < 0.3 && this.idle ? BOTS.reactHolding : v > 3 ? BOTS.reactRunning : 1);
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
      this.lembraLook.copy(best.position);
      this.lastKnownTime = world.time;
      this.lembrado = best;
    } else {
      this.targetVisible = false;
      if (this.lembrado && !this.lembrado.alive && world.time - this.lastKnownTime > 0.7) {
        this.lastKnown = null;
        this.lembrado = null;
      }
      if (this.target && (!this.target.alive || world.time - this.lastKnownTime > BOTS.memory)) {
        this.target = null;
      }
      if (this.lastKnown && world.time - this.lastKnownTime < BOTS.memory) {
        abrirDaParede(world.level, _eye, this.lembraLook.copy(this.lastKnown));
      }
    }

    if (this.holdLook && this.idle
      && (this.visadaOrdem !== this.ordem || this.visadaDe.distanceToSquared(this.position) > 0.01)) this.conferirVisada(world);
    if (this.alertPos && world.time - this.alertTime < this.alertDur && this.alertPos.distanceToSquared(this.alertDe) > 2) {
      this.alertDe.copy(this.alertPos);
      if (!this.pontoDeAparicao(world, this.alertPos, this.alertLook)) this.alertLook.copy(this.alertPos);
      abrirDaParede(world.level, _eye, this.alertLook);
    }

    // Recarrega quando esta' calmo e o pente esta' baixo.
    const w = this.weapon;
    if (!this.targetVisible && w.def.kind === 'gun' && !w.reloading
      && w.ammoInMag < w.magSize * 0.45 && world.time - this.lastKnownTime > 1.5 && w.startReload()) {
      world.botReload(this);
    }
    // Sem bala na principal e nenhuma reserva: saca a pistola. E, passado o aperto, volta pra ela.
    if (w.def.kind === 'gun' && w.ammoInMag === 0 && !w.canReload) this.equipBest();
    if (!this.targetVisible && this.primary && w.def.id === this.secondary && world.time - this.lastKnownTime > 1.5) this.equipBest();
    if (!this.pendingThrow && this.depoisDoLance <= 0 && w.def.kind === 'grenade') this.equipBest();
  }

  /** `pontoDeAparicao` visto do olho deste bot. */
  private pontoDeAparicao(world: BotWorld, de: THREE.Vector3, out: THREE.Vector3): boolean {
    return pontoDeAparicao(world, de, this.eye(_eye), out);
  }

  /** Chegou no posto: pra onde olhar, da' pra agachar, e quanto o olhar balanca? */
  private conferirVisada(world: BotWorld): void {
    const look = this.holdLook!;
    this.visadaOrdem = this.ordem;
    this.visadaDe.copy(this.position);
    this.eye(_eye);
    if (world.level.hasLineOfSight(_eye, _to.set(look.x, look.y + 1.0, look.z))
      || !this.pontoDeAparicao(world, look, this.olharEf)) this.olharEf.copy(look);
    abrirDaParede(world.level, _eye, this.olharEf);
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
      if (this.aimHead) t.silhueta.cabeca(out); else t.silhueta.peito(out);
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
      _aim.set(this.lembraLook.x, this.lastKnown.y + 1.4, this.lembraLook.z);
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
    this.eye(_eye);
    const t = this.target;
    t.eye(_aim);
    const dist = _aim.distanceTo(_eye);
    if (w.def.kind === 'gun' && w.ammoInMag === 0) {
      // Com o inimigo perto, sacar a pistola e' mais rapido que trocar o pente.
      const s = this.secondary;
      if (dist < 18 && s && s !== this.current && this.weapons.get(s)!.ammoInMag > 0) { this.equip(s); return; }
      this.danca = true;
      if (w.startReload()) world.botReload(this); else this.equipBest();
      return;
    }
    if (w.isMelee && dist > 2.2) return;

    // Aponta perto o bastante do alvo? Tolerancia = largura do corpo naquela
    // distancia: bot nao atira pro nada esperando acertar.
    _to.subVectors(_aim, _eye);
    const yawAlvo = Math.atan2(-_to.x, -_to.z);
    const pitchAlvo = Math.atan2(_to.y - t.height * 0.25, Math.hypot(_to.x, _to.z));
    const tol = Math.max(0.025, Math.atan2(0.42, dist)) * 1.5;
    if (Math.abs(angleDiff(this.yaw, yawAlvo)) > tol + Math.abs(this.errYaw)
      || Math.abs(this.pitch - pitchAlvo) > tol * 1.4 + Math.abs(this.errPitch)) return;

    // Rajada curta de longe, comprida de perto, e nunca o pente inteiro: segurando o gatilho a
    // 10 m, o recuo subia ate' passar por cima da cabeca do alvo e um em cada dez duelos era
    // um bot parado na sua frente errando trinta tiros.
    if (this.burstPause > 0) return;
    if (w.def.automatic && this.burstLeft <= 0) {
      this.burstLeft = dist > 30 ? randInt(2, 3) : dist > 16 ? randInt(3, 5) : randInt(5, 9);
    }

    const r = w.tryFire();
    if (r !== 'fired') return;

    // Direcao: mira + recuo + dispersao da propria arma.
    const p = this.pitch + this.recPitch;
    const y = this.yaw + this.recYaw;
    _dir.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)).normalize();
    const spread = w.currentSpread(this.spreadContext, TACTICAL.spread);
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
        if (this.burstLeft === 0) {
          this.danca = Math.random() < world.skill.esquiva;
          this.burstPause = this.danca ? randRange(0.34, 0.6) : dist > 16 ? randRange(0.22, 0.42) : randRange(0.16, 0.3);
        }
      }
      // Sniper e arma de tiro unico: um tempinho entre um e outro, como um
      // humano reenquadrando.
      if (!w.def.automatic) {
        this.danca = Math.random() < world.skill.esquiva;
        w.addCooldown(w.shotInterval + randRange(0.05, 0.18));
      }
    }
  }

  private updateThrow(dt: number, world: BotWorld): void {
    const pt = this.pendingThrow;
    if (!pt) {
      // A mao acompanha o lance antes de buscar a arma.
      if (this.depoisDoLance <= 0) return;
      this.depoisDoLance = Math.max(1e-3, this.depoisDoLance - dt);
      if (this.depoisDoLance <= 1e-3) this.equipBest();
      return;
    }
    if (this.targetVisible && pt.solta < 0) {
      this.pendingThrow = null;
      world.botDesistiu(this, pt.jogada, false);
      this.equipBest();
      return;
    }
    pt.t += dt;
    if (!pt.plano) {
      // Planejar correndo erra: o lance sairia de outro lugar.
      if (Math.hypot(this.velocity.x, this.velocity.z) > 0.3 && pt.t < 1) return;
      this.eye(_eye);
      pt.plano = new Arremesso(world.level, pt.kind, new THREE.Vector3(_eye.x, _eye.y + 0.1, _eye.z), pt.target);
    }
    if (pt.solta < 0) {
      if (!pt.plano.pensar(2) || pt.t < BOTS.windup - GRENADES.solta) return;
      if (!pt.plano.serve) {
        // Sem lance que preste, a granada fica na mao: melhor que na parede.
        this.pendingThrow = null;
        world.botDesistiu(this, pt.jogada, true);
        this.equipBest();
        return;
      }
      pt.solta = GRENADES.solta;
      world.botArremessa(this);
    }
    pt.solta -= dt;
    if (pt.solta > 0) return;
    this.pendingThrow = null;
    this.depoisDoLance = GRENADES.recover;
    const w = this.weapons.get(pt.kind)!;
    w.ammoInMag = Math.max(0, w.ammoInMag - 1);
    if (w.ammoInMag === 0) w.unlocked = false;
    world.botThrow(this, pt.kind, pt.plano.de, pt.plano.vel);
  }

  private updateMove(dt: number, world: BotWorld): void {
    let wishX = 0, wishZ = 0;
    let speed = TACTICAL.speedRun * this.weapon.def.moveMult * freioDoTiro(this.tagTimer);

    const parado = this.frozen || this.task !== 'none' || this.pendingThrow !== null;
    const engajado = this.targetVisible && this.target !== null && this.reaction < 0.15;

    if (!parado && engajado) {
      const w = this.weapon;
      if (w.isMelee && this.target) {
        // Faca: corre pra cima.
        _to.subVectors(this.target.position, this.position);
        const d = Math.hypot(_to.x, _to.z);
        if (d > 1.2) { wishX = _to.x / d; wishZ = _to.z / d; }
      } else {
        // Pistola e arma leve: passinho de lado o tempo todo. O resto para pra atirar (andando, o
        // tiro erra de proposito) e anda enquanto nao pode: entre as rajadas, puxando o ferrolho,
        // trocando o pente. Parado o duelo inteiro, ele era um alvo de treino.
        const leve = w.def.compSlot === 2 ? w.def.id !== 'deagle' : w.def.id === 'smg';
        const solto = this.danca && Math.max(this.burstPause, w.espera) > (leve ? 0.4 : FREADA);
        if (leve || solto) {
          this.strafeTimer -= dt;
          if (this.strafeTimer <= 0) this.escolherLado(world);
          wishX = Math.cos(this.yaw) * this.strafeDir;
          wishZ = -Math.sin(this.yaw) * this.strafeDir;
          if (!solto) speed *= TACTICAL.walkMult * 0.6;
        }
      }
    } else if (!parado) {
      if (this.posto && this.idle && world.time - this.lastKnownTime > BOTS.memory
        && Math.hypot(this.posto.x - this.position.x, this.posto.z - this.position.z) > 0.7) this.route.push(this.posto.clone());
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
    moveCharacter(this.position, this.velocity, BOT_RADIUS, this.height, world.level.paraCorpo, dt, PLAYER.stepHeight);

    this.pisar(world, Math.hypot(this.position.x - antes.x, this.position.z - antes.z), false);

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

  /** Passos: so' correndo. Andando e' em silencio, como o jogador. */
  private pisar(world: BotWorld, andou: number, noAr: boolean): void {
    if (andou <= 0 || andou > 2 || noAr || this.walk || Math.hypot(this.velocity.x, this.velocity.z) <= 2.6) return;
    this.stepDist += andou;
    if (this.stepDist > 2.0) { this.stepDist = 0; world.botStep(this); }
  }

  /** Um lado sem parede, de onde ainda se ve' o alvo. Sem nenhum, fica onde esta'. */
  private escolherLado(world: BotWorld): void {
    this.strafeTimer = randRange(0.35, 0.8);
    const alvo = this.target!.silhueta.peito(_aim);
    this.eye(_eye);
    const antes = this.strafeDir || (Math.random() < 0.5 ? 1 : -1);
    const quer = Math.random() < 0.75 ? -antes : antes;
    this.strafeDir = 0;
    for (const lado of [quer, -quer]) {
      _to.set(_eye.x + Math.cos(this.yaw) * lado, _eye.y - 0.5, _eye.z - Math.sin(this.yaw) * lado);
      if (!world.level.hasLineOfSight(_eye, _to)) continue;
      _to.y = _eye.y;
      if (world.canSee(_to, alvo)) { this.strafeDir = lado; return; }
    }
  }

  private followPath(world: BotWorld): void {
    if (this.path.length === 0 && this.route.length > 0) {
      this.path = world.findPath(this.position, this.route[0]!);
      if (this.path.length === 0) { this.route.shift(); this.posto = null; }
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
    this.vestir(dt);
  }

  private vestir(dt: number, descanso = false, cabeca = 0): void {
    this.figura.animar(dt, {
      position: this.position, velocity: this.velocity, yaw: this.yaw, pitch: this.pitch,
      agachado: this.crouchT, arma: this.current, lance: this.lance, descanso, cabeca,
    });
  }

  /** So' pro menu: anima parado onde esta', sem pensar, mirar nem colidir. */
  posar(dt: number, jeito: JeitoDePosar, cabeca: number): void {
    this.velocity.set(0, 0, 0);
    this.crouchT = jeito === 'agachado' ? 1 : 0;
    this.vestir(dt, jeito === 'descanso', cabeca);
  }

  /** Cai com o empurrao do que o matou. O corpo no chao fica pro resto da rodada. */
  die(golpe: Golpe | null = null): void {
    this.figura.tombar(this.velocity, golpe);
    this.alive = false;
    this.target = null;
    this.targetVisible = false;
    this.task = 'none';
    this.pendingThrow = null;
    this.carrying = false;
    this.route = [];
    this.path = [];
  }

  /** Bala ou explosao num corpo que ja' caiu: ele responde. */
  empurrar(g: Golpe): void { if (!this.alive) this.figura.empurrar(g); }

  /** Onde o corpo caiu, e quanto ele bateu no chao desde a ultima pergunta. */
  caido(out: THREE.Vector3): number { return this.figura.caido(out); }

  /** A arma na mao, pra soltar uma igual do mesmo lugar. */
  get armaNaMao(): THREE.Mesh { return this.figura.arma; }

  /** Ponto de onde o tracer sai: a ponta da arma desenhada. */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    return this.figura.boca(out);
  }
}
