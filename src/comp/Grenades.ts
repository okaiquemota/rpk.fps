import * as THREE from 'three';
import { GRENADES } from '../config';
import { clamp, damp, randRange, type AABB } from '../core/math';
import type { NuvemNaTela } from '../core/Pos';
import { Figuras } from '../fx/nuvens';
import { NUVEM } from '../fx/folhas';
import { armaDeFora } from '../weapons/armasDeFora';
import type { WeaponId } from '../weapons/WeaponDefs';
import { MAR } from '../world/ceu';
import type { Level } from '../world/Level';
import { luzDoPo, SUN_DIR } from '../world/luz';
import type { Team } from './types';

/** Quem jogou: pra dar o abate (HE) e pra saber de que lado veio. */
export interface GrenadeOwner {
  id: number;
  team: Team | null;
}

export interface GrenadeEvents {
  onBounce(pos: THREE.Vector3, speed: number): void;
  onExplode(pos: THREE.Vector3, owner: GrenadeOwner): void;
  onFlash(pos: THREE.Vector3, owner: GrenadeOwner): void;
  onSmoke(pos: THREE.Vector3): void;
  /** A fumaca tambem se ouve: o chiado de quando ela abre. */
  onSmokeEnd?(pos: THREE.Vector3): void;
  /** Caiu no mar: afunda e nao estoura. */
  onSplash?(pos: THREE.Vector3): void;
  /** Acabou de estourar: na partida online, e' o que avisa as outras maquinas. */
  onEstoura?(n: number, kind: GrenadeKind, pos: THREE.Vector3, owner: GrenadeOwner): void;
}

export type GrenadeKind = 'he' | 'flash' | 'smoke';

interface Live {
  active: boolean;
  kind: GrenadeKind;
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  owner: GrenadeOwner;
  /** Ultimo quique tocado: sem isso um quique miudo vira metralhadora de som. */
  lastBounce: number;
  /** O numero dela na partida online, o mesmo em todas as maquinas. */
  n: number;
  /** Tempo que ainda nao virou passo de voo, e quantos passos ja' deu. */
  sobra: number;
  passos: number;
}

/** Um pedaco da nuvem: onde ele fica nela aberta, e a luz que recebe ali. */
interface Tufo {
  de: Smoke;
  onde: THREE.Vector3;
  tam: number;
  quadro: number;
  fase: number;
  luz: THREE.Color;
  /** Posicao de agora, e o quadrado da distancia ate' o olho (negativo: apagado). */
  pos: THREE.Vector3;
  fundo: number;
}

interface Smoke {
  active: boolean;
  pos: THREE.Vector3;
  age: number;
  tufos: Tufo[];
  naTela: NuvemNaTela;
}

const MAX_GRENADES = 12;
/** O passo do voo (s), o mesmo pra todo mundo: com o do quadro, cada maquina via um voo diferente. */
export const PASSO_DO_VOO = 1 / 180;
/** De quantos em quantos passos se confere o pavio. */
const CONFERE = 3;
const MAX_SMOKES = 5;
const TUFOS = 44;
const RADIUS = 0.07;
/** Fumaca branca-suja: devolve quase toda a luz que recebe. */
const FUMACA = new THREE.Color(0.66, 0.65, 0.63);

const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _q = new THREE.Vector3();
const _sombra = new THREE.Color();
const _sol = new THREE.Color();

const EIXOS = ['x', 'y', 'z'] as const;

/**
 * Um passo do voo: cai, quica e rola, um eixo por vez (o mesmo truque do personagem).
 *
 * Fora da classe porque quem ESCOLHE o arremesso (`arremesso.ts`) roda esta mesma conta.
 */
export function voar(pos: THREE.Vector3, vel: THREE.Vector3, dt: number, caixas: readonly AABB[], bateu?: (v: number) => void): void {
  vel.y -= GRENADES.gravity * dt;
  for (const eixo of EIXOS) {
    const delta = vel[eixo] * dt;
    if (delta === 0) continue;
    pos[eixo] += delta;
    for (const b of caixas) {
      if (pos.x + RADIUS <= b.min.x || pos.x - RADIUS >= b.max.x) continue;
      if (pos.y + RADIUS <= b.min.y || pos.y - RADIUS >= b.max.y) continue;
      if (pos.z + RADIUS <= b.min.z || pos.z - RADIUS >= b.max.z) continue;
      // Bateu: volta pra fora da caixa nesse eixo e rebate.
      pos[eixo] = delta > 0 ? b.min[eixo] - RADIUS - 0.001 : b.max[eixo] + RADIUS + 0.001;
      const v = Math.abs(vel[eixo]);
      vel[eixo] = -vel[eixo] * GRENADES.bounce;
      if (eixo === 'y') {
        // No chao: atrito no resto e para de quicar quando ficar miudo.
        const f = GRENADES.friction ** (dt * 60 * 0.1 + 0.9);
        vel.x *= f;
        vel.z *= f;
        if (Math.abs(vel.y) < 0.9) vel.y = 0;
      } else {
        vel.multiplyScalar(0.8);
      }
      bateu?.(v);
      break;
    }
  }
  // Rolando no chao: freia.
  if (vel.y === 0) {
    const f = Math.max(0, 1 - 3.2 * dt);
    vel.x *= f;
    vel.z *= f;
  }
}

/** Esta' na hora? A fumaca espera parar; as outras tem pavio. */
export function estoura(kind: GrenadeKind, idade: number, vel: THREE.Vector3): boolean {
  if (kind === 'he') return idade >= GRENADES.heFuse;
  if (kind === 'flash') return idade >= GRENADES.flashFuse;
  return idade >= GRENADES.smokeFuse || (idade > 0.6 && vel.length() < 0.25);
}

/**
 * Granadas: fisica de quique, espoleta e os tres efeitos.
 *
 * A fumaca e' a que mais importa pro jogo e a que mais engana: o que o jogador
 * VE e' um monte de planos virados pra camera (e, no meio deles, a nevoa do `Pos`),
 * mas o que os bots usam e' um cilindro (`blocksSight`). Os dois precisam concordar,
 * senao bot atira atraves de fumaca que pra voce e' parede.
 */
export class GrenadeSystem {
  readonly group = new THREE.Group();
  private live: Live[] = [];
  private smokes: Smoke[] = [];
  private naTela: NuvemNaTela[] = [];
  /** Numa visita: quem diz que a granada estourou, e onde, e' a dona da sala (`estourar`). */
  espera = false;
  private readonly figuras: Figuras;
  /** Todos os tufos, dos mais longe pros mais perto. */
  private readonly fila: Tufo[] = [];

  /** `nuvens`: a folha de `assarFolhas`, a mesma da poeira dos tiros. */
  constructor(private readonly level: Level, nuvens: THREE.Texture, private events: GrenadeEvents) {
    const { geo, mat } = armaDeFora('he');
    for (let i = 0; i < MAX_GRENADES; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.live.push({
        active: false, kind: 'he', mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        age: 0, owner: { id: -1, team: null }, lastBounce: 0, n: 0, sobra: 0, passos: 0,
      });
    }
    this.figuras = new Figuras(MAX_SMOKES * TUFOS, nuvens);
    this.group.add(this.figuras.malha);
    for (let k = 0; k < MAX_SMOKES; k++) {
      const s: Smoke = {
        active: false, pos: new THREE.Vector3(), age: 0, tufos: [],
        naTela: { pos: new THREE.Vector3(), chao: 0, raio: 0, dentro: 0, luz: new THREE.Color(), idade: 0 },
      };
      for (let i = 0; i < TUFOS; i++) {
        const tufo: Tufo = {
          de: s, onde: new THREE.Vector3(), tam: 1, quadro: NUVEM.po[i % NUVEM.po.length]!, fase: Math.random() * 6.283,
          luz: new THREE.Color(), pos: new THREE.Vector3(), fundo: -1,
        };
        s.tufos.push(tufo);
        this.fila.push(tufo);
      }
      this.smokes.push(s);
    }
  }

  /** `ja`: ha' quanto tempo (s) ela saiu da mao, pra quem fica sabendo atrasado. */
  throw(kind: WeaponId, origin: THREE.Vector3, vel: THREE.Vector3, owner: GrenadeOwner, n = 0, ja = 0): void {
    if (kind !== 'he' && kind !== 'flash' && kind !== 'smoke') return;
    const g = this.live.find((x) => !x.active) ?? this.live[0]!;
    g.active = true;
    g.kind = kind;
    g.mesh.geometry = armaDeFora(kind).geo;
    g.mesh.visible = true;
    g.pos.copy(origin);
    g.vel.copy(vel);
    g.age = 0;
    g.owner = owner;
    g.lastBounce = 0;
    g.n = n;
    g.sobra = ja;
    g.passos = 0;
  }

  /** Numa visita: a granada `n` estourou ali. Vale tambem pra que ela nem viu sair da mao. */
  estourar(n: number, kind: GrenadeKind, pos: THREE.Vector3, owner: GrenadeOwner): void {
    const g = this.live.find((x) => x.active && x.n === n);
    if (g) g.active = g.mesh.visible = false;
    this.abrir(kind, pos, owner);
  }

  /** As fumacas abertas e ha' quanto tempo, pra quem chega no meio da rodada. */
  *abertas(): Iterable<{ pos: THREE.Vector3; age: number }> {
    for (const s of this.smokes) if (s.active) yield s;
  }

  /** Uma nuvem que ja' estava aberta ha' `age` segundos. */
  porFumaca(pos: THREE.Vector3, age: number): void { this.nuvem(pos).age = age; }

  update(dt: number, camera: THREE.Camera): void {
    for (const g of this.live) {
      if (!g.active) continue;
      g.sobra += dt;
      while (g.active && g.sobra > PASSO_DO_VOO - 1e-9) {
        g.sobra -= PASSO_DO_VOO;
        g.age += PASSO_DO_VOO;
        this.integrate(g, PASSO_DO_VOO);
        if (++g.passos % CONFERE === 0) this.conferir(g);
      }
      if (!g.active) continue;
      // Entre um passo e outro ela segue reto: sem isto, numa tela rapida ela anda aos pulinhos.
      g.mesh.position.copy(g.pos).addScaledVector(g.vel, g.sobra);
      g.mesh.rotation.x += g.vel.length() * dt * 2.5;
      g.mesh.rotation.z += g.vel.x * dt;
    }

    this.moverFumaca(dt, camera);
    this.naTela.length = 0;
    for (const s of this.smokes) if (s.active) this.naTela.push(this.medirDeDentro(s, dt));
  }

  /**
   * Quanto o olho (`_p`) esta' dentro da nuvem. Entra aos poucos, no trecho em que os tufos
   * da beira somem de perto do olho: um toma o lugar do outro. E parede no meio e' parede.
   */
  private medirDeDentro(s: Smoke, dt: number): NuvemNaTela {
    const n = s.naTela, r = this.smokeRadiusNow(s), y = _p.y - s.pos.y;
    n.raio = r;
    n.idade = s.age;
    n.pos.set(s.pos.x, s.pos.y + GRENADES.smokeHeight / 2, s.pos.z);
    n.chao = s.pos.y;
    let quanto = clamp((r + 0.6 - Math.hypot(_p.x - s.pos.x, _p.z - s.pos.z)) / 1.5, 0, 1)
      * clamp((GRENADES.smokeHeight + 0.7 - y) / 0.9, 0, 1) * clamp((y + 0.6) / 0.4, 0, 1);
    if (quanto > 0 && !this.alcanca(s, _p)) quanto = 0;
    quanto *= Math.min(1, (GRENADES.smokeLife - s.age) / 2.6);
    n.dentro = quanto > 0 || n.dentro > 0.01 ? damp(n.dentro, quanto, 9, dt) : 0;
    return n;
  }

  /** A nuvem se espalha a partir de onde abriu: ela chega ate' aqui, ou ha' parede no meio? */
  private alcanca(s: Smoke, p: THREE.Vector3): boolean {
    return this.level.hasLineOfSight(_e.copy(s.pos).setY(s.pos.y + 1.2), p);
  }

  /** Cresce, fica, se desfaz; e os tufos em ordem, senao o de tras cobre o da frente. */
  private moverFumaca(dt: number, camera: THREE.Camera): void {
    const m = camera.matrixWorld.elements;
    _p.set(m[12]!, m[13]!, m[14]!);
    let quantos = 0;
    for (const s of this.smokes) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= GRENADES.smokeLife) {
        s.active = false;
        for (const tufo of s.tufos) tufo.fundo = -1;
        this.events.onSmokeEnd?.(s.pos);
        continue;
      }
      const abre = Math.min(1, s.age / GRENADES.smokeGrow);
      const k = abre * (2 - abre);
      for (const tufo of s.tufos) {
        const gira = s.age * 0.35 + tufo.fase;
        tufo.pos.copy(tufo.onde).multiplyScalar(0.25 + 0.75 * k).add(s.pos);
        tufo.pos.x += Math.sin(gira) * 0.16;
        tufo.pos.z += Math.cos(gira * 0.83) * 0.16;
        tufo.fundo = tufo.pos.distanceToSquared(_p);
      }
      quantos += TUFOS;
    }
    const f = this.fila;
    for (let a = 1; a < f.length; a++) {
      const tufo = f[a]!;
      let b = a - 1;
      while (b >= 0 && f[b]!.fundo < tufo.fundo) { f[b + 1] = f[b]!; b--; }
      f[b + 1] = tufo;
    }
    for (let i = 0; i < quantos; i++) {
      const tufo = f[i]!, { age, pos } = tufo.de;
      const abre = Math.min(1, age / GRENADES.smokeGrow), resta = clamp((GRENADES.smokeLife - age) / 2.6, 0, 1);
      this.figuras.por(i, tufo.pos, tufo.tam * (0.3 + 0.7 * abre * (2 - abre)), FUMACA, tufo.luz,
        Math.min(1, age * 5) * Math.min(1, resta * 1.6), Math.sin(age * 0.22 + tufo.fase) * 0.4, tufo.quadro, 0, (1 - resta) * 0.75, pos.y - 0.05);
    }
    this.figuras.mostrar(quantos);
  }

  /**
   * Arruma os tufos no lugar onde ela abriu: o que cairia atras de uma parede fica
   * deste lado, como fumaca de verdade. E ja' resolve a luz de cada um: o lado do sol
   * e o de cima ficam claros, e o miolo de baixo escurece.
   */
  private encher(s: Smoke): void {
    const { smokeRadius: R, smokeHeight: H } = GRENADES;
    luzDoPo(s.pos.x, s.pos.z, false, _sombra);
    luzDoPo(s.pos.x, s.pos.z, true, _sol);
    const media = s.naTela.luz.setRGB(0, 0, 0);
    s.naTela.dentro = 0;
    _sol.r -= _sombra.r; _sol.g -= _sombra.g; _sol.b -= _sombra.b;
    _p.copy(s.pos).setY(s.pos.y + 0.5);
    s.tufos.forEach((tufo, i) => {
      const a = i * 2.39996, r = R * 0.74 * Math.sqrt((i + 0.5) / TUFOS);
      const alto = (0.4 + (((i * 0.618034) % 1) ** 1.2) * (H - 0.7)) * (1 - 0.28 * (r / R) ** 2);
      tufo.tam = randRange(1.05, 1.5);
      _d.set(Math.cos(a) * r, alto - 0.5, Math.sin(a) * r);
      const longe = _d.length();
      _d.divideScalar(longe);
      const livre = this.level.tocar(_p, _d, longe + tufo.tam * 0.45) - tufo.tam * 0.45;
      _d.multiplyScalar(clamp(livre, 0.1, longe));
      tufo.onde.set(_d.x, _d.y + 0.5, _d.z);
      // Varias amostras em volta: a luz se espalha na fumaca, e sem isso a sombra de
      // uma quina a cortava em duas, metade branca e metade marrom.
      let bate = 0;
      for (let k = 0; k < 8; k++) {
        tufo.pos.copy(s.pos).add(tufo.onde).add(_d.randomDirection().multiplyScalar(k * 0.24));
        if (tufo.pos.y > 0.1 && this.level.aoSol(tufo.pos)) bate += 1 / 8;
      }
      const virado = clamp((tufo.onde.x * SUN_DIR.x + (tufo.onde.y - H * 0.45) * SUN_DIR.y + tufo.onde.z * SUN_DIR.z) / R * 0.75 + 0.55, 0, 1);
      tufo.luz.copy(_sombra).multiplyScalar(0.62 + 0.5 * (tufo.onde.y / H));
      tufo.luz.r += _sol.r * bate * virado; tufo.luz.g += _sol.g * bate * virado; tufo.luz.b += _sol.b * bate * virado;
      media.r += tufo.luz.r / TUFOS; media.g += tufo.luz.g / TUFOS; media.b += tufo.luz.b / TUFOS;
    });
    // De dentro a luz chega de todo lado, ja' misturada: mais clara que a media, e sem cor.
    media.multiply(FUMACA).multiplyScalar(1.5).lerp(_sol.setScalar(media.r * 0.3 + media.g * 0.59 + media.b * 0.11), 0.45);
  }

  private integrate(g: Live, dt: number): void {
    voar(g.pos, g.vel, dt, this.level.colliders, (v) => {
      if (v <= 1.5 || g.age - g.lastBounce <= 0.12) return;
      g.lastBounce = g.age;
      this.events.onBounce(g.pos, v);
    });
  }

  /** Afundou, ou esta' na hora? */
  private conferir(g: Live): void {
    if (g.pos.y < MAR) {
      g.active = g.mesh.visible = false;
      this.events.onSplash?.(g.pos.setY(MAR));
    } else if (estoura(g.kind, g.age, g.vel)) {
      // O aviso da dona vem um tico depois. Se nunca vier, ela some sem barulho.
      if (this.espera && g.age < GRENADES.smokeFuse + 3) return;
      g.active = g.mesh.visible = false;
      if (this.espera) return;
      this.events.onEstoura?.(g.n, g.kind, g.pos, g.owner);
      this.abrir(g.kind, g.pos.clone(), g.owner);
    }
  }

  private abrir(kind: GrenadeKind, pos: THREE.Vector3, owner: GrenadeOwner): void {
    if (kind === 'he') this.events.onExplode(pos, owner);
    else if (kind === 'flash') this.events.onFlash(pos, owner);
    else this.events.onSmoke(this.nuvem(_e.set(pos.x, Math.max(0, pos.y - RADIUS), pos.z)).pos);
  }

  private nuvem(pos: THREE.Vector3): Smoke {
    const s = this.smokes.find((x) => !x.active) ?? this.smokes.reduce((a, b) => (a.age > b.age ? a : b));
    s.active = true;
    s.age = 0;
    s.pos.copy(pos);
    this.encher(s);
    return s;
  }

  /**
   * A fumaca corta esta linha? Cilindro vertical de raio do tamanho atual da
   * nuvem; a conta e' a distancia entre o segmento de visao e o eixo dele.
   */
  blocksSight(a: THREE.Vector3, b: THREE.Vector3): boolean {
    for (const s of this.smokes) {
      if (!s.active) continue;
      const r = this.smokeRadiusNow(s);
      if (r <= 0.3) continue;
      const trecho = segmentInCylinder(a, b, s.pos, r * 0.92, GRENADES.smokeHeight + 0.4);
      if (!trecho) continue;
      // O cilindro atravessa parede e a nuvem nao: conta se ela chega em algum ponto do trecho.
      for (const t of trecho) if (this.alcanca(s, _q.lerpVectors(a, b, t))) return true;
    }
    return false;
  }

  private smokeRadiusNow(s: Smoke): number {
    const cresce = Math.min(1, s.age / GRENADES.smokeGrow);
    const some = Math.min(1, (GRENADES.smokeLife - s.age) / 2.2);
    return GRENADES.smokeRadius * Math.min(cresce * (2 - cresce), some);
  }

  /** As nuvens abertas agora, como o `Pos` precisa delas. */
  nuvens(): readonly NuvemNaTela[] { return this.naTela; }

  /** Pra bot nao jogar fumaca em cima de fumaca. */
  smokeNear(p: THREE.Vector3, dist: number): boolean {
    return this.smokes.some((s) => s.active && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < dist);
  }

  clear(): void {
    for (const g of this.live) { g.active = false; g.mesh.visible = false; }
    for (const s of this.smokes) s.active = false;
    this.naTela.length = 0;
    for (const tufo of this.fila) tufo.fundo = -1;
    this.figuras.mostrar(0);
  }

  /** Aquecimento: uma granada de cada na frente da camera, e a malha da fumaca. */
  setVisibleForWarmup(on: boolean, at?: THREE.Vector3): void {
    this.clear();
    if (!on) return;
    this.figuras.mostrar(1);
    (['he', 'flash', 'smoke'] as GrenadeKind[]).forEach((k, i) => {
      const { mesh } = this.live[i]!;
      mesh.geometry = armaDeFora(k).geo;
      mesh.visible = true;
      if (at) mesh.position.set(at.x + i * 0.3, at.y, at.z);
    });
  }

  /** As malhas das granadas sao de `armasDeFora`, que se descarta sozinho. */
  dispose(): void { this.figuras.dispose(); }
}

const _trecho: [number, number, number] = [0, 0, 0];
/**
 * O segmento `a`-`b` passa a menos de `r` do eixo vertical [base, base+altura]? Devolve onde, em
 * fracao dele: o ponto mais perto do eixo, a entrada e a saida.
 */
function segmentInCylinder(a: THREE.Vector3, b: THREE.Vector3, base: THREE.Vector3, r: number, altura: number): typeof _trecho | null {
  // Ponto do segmento mais perto do eixo, no plano XZ.
  const dx = b.x - a.x, dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 1e-6 ? ((base.x - a.x) * dx + (base.z - a.z) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + dx * t, pz = a.z + dz * t;
  if (Math.hypot(px - base.x, pz - base.z) > r) return null;
  // O trecho dentro do circulo precisa cruzar a faixa de altura.
  const meia = Math.sqrt(Math.max(0, r * r - (px - base.x) ** 2 - (pz - base.z) ** 2));
  const lenXZ = Math.sqrt(len2);
  const dt = lenXZ > 1e-6 ? meia / lenXZ : 1;
  const t0 = Math.max(0, t - dt), t1 = Math.min(1, t + dt);
  const y0 = a.y + (b.y - a.y) * t0, y1 = a.y + (b.y - a.y) * t1;
  const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
  if (hi < base.y - 0.1 || lo > base.y + altura) return null;
  _trecho[0] = t; _trecho[1] = t0; _trecho[2] = t1;
  return _trecho;
}
