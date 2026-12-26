import * as THREE from 'three';
import { GRENADES } from '../config';
import { AABB, randRange } from '../core/math';
import type { WeaponId } from '../weapons/WeaponDefs';
import type { NuvemNaTela } from '../core/Pos';
import type { Team } from './types';
import { MAR } from '../world/ceu';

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
}

type GrenadeKind = 'he' | 'flash' | 'smoke';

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
}

interface Smoke {
  active: boolean;
  pos: THREE.Vector3;
  age: number;
  /** Primeiro puff deste fumo no InstancedMesh. */
  base: number;
}

const MAX_GRENADES = 12;
const MAX_SMOKES = 5;
const PUFFS = 30;
const RADIUS = 0.07;

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _c = new THREE.Color();

/** Bolinha difusa pros puffs: borda sumindo, com um pouco de textura. */
function puffTexture(): THREE.Texture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.85)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // Grao: sem ele a nuvem le' como bolha de sabao cinza.
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.18})`;
    ctx.beginPath();
    ctx.arc(Math.random() * S, Math.random() * S, 3 + Math.random() * 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Granadas: fisica de quique, espoleta e os tres efeitos.
 *
 * A fumaca e' a que mais importa pro jogo e a que mais engana: o que o jogador
 * VE e' um monte de planos virados pra camera, mas o que os bots usam e' um
 * cilindro (`blocksSight`). Os dois precisam concordar, senao bot atira atraves
 * de fumaca que pra voce e' parede.
 */
export class GrenadeSystem {
  readonly group = new THREE.Group();
  private live: Live[] = [];
  private smokes: Smoke[] = [];
  private naTela: NuvemNaTela[] = [];
  private reservaDeNuvens: NuvemNaTela[] = Array.from({ length: MAX_SMOKES }, () => ({ pos: new THREE.Vector3(), raio: 0 }));
  private puffs: THREE.InstancedMesh;
  /** Deslocamento e tamanho de cada puff, sorteados uma vez. */
  private puffOffset: THREE.Vector3[] = [];
  private puffSize: number[] = [];
  private disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

  constructor(private colliders: () => readonly AABB[], private events: GrenadeEvents) {
    const geos: Record<GrenadeKind, THREE.BufferGeometry> = {
      he: new THREE.SphereGeometry(0.055, 10, 8),
      flash: new THREE.CylinderGeometry(0.035, 0.035, 0.11, 10),
      smoke: new THREE.CylinderGeometry(0.04, 0.04, 0.12, 10),
    };
    const mats: Record<GrenadeKind, THREE.Material> = {
      he: new THREE.MeshStandardMaterial({ color: 0x3d4a2c, roughness: 0.6, metalness: 0.4 }),
      flash: new THREE.MeshStandardMaterial({ color: 0x8d939b, roughness: 0.4, metalness: 0.7 }),
      smoke: new THREE.MeshStandardMaterial({ color: 0x55604f, roughness: 0.6, metalness: 0.4 }),
    };
    this.disposables.push(...Object.values(geos), ...Object.values(mats));
    for (let i = 0; i < MAX_GRENADES; i++) {
      const mesh = new THREE.Mesh(geos.he, mats.he);
      mesh.visible = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.live.push({
        active: false, kind: 'he', mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
        age: 0, owner: { id: -1, team: null }, lastBounce: 0,
      });
    }
    this.geoOf = geos;
    this.matOf = mats;

    // Fumaca: um InstancedMesh com todos os puffs de todas as nuvens. Material
    // iluminado de proposito — o sol bate de um lado e a nuvem ganha volume.
    const tex = puffTexture();
    const plane = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, depthWrite: false, roughness: 1, metalness: 0,
      color: 0xc9c7c2, alphaTest: 0.02,
    });
    this.disposables.push(tex, plane, mat);
    this.puffs = new THREE.InstancedMesh(plane, mat, MAX_SMOKES * PUFFS);
    this.puffs.frustumCulled = false;
    this.puffs.count = MAX_SMOKES * PUFFS;
    for (let i = 0; i < MAX_SMOKES * PUFFS; i++) {
      _m.makeScale(0, 0, 0);
      this.puffs.setMatrixAt(i, _m);
      const v = randRange(0.78, 1);
      this.puffs.setColorAt(i, _c.setRGB(v, v, v * 0.98));
    }
    this.group.add(this.puffs);
    for (let i = 0; i < PUFFS; i++) {
      // Distribuicao num cilindro achatado em cima: mais denso no miolo.
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * GRENADES.smokeRadius * 0.75;
      const y = Math.pow(Math.random(), 0.8) * GRENADES.smokeHeight * 0.8 + 0.5;
      this.puffOffset.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      this.puffSize.push(randRange(2.4, 3.4));
    }
    for (let i = 0; i < MAX_SMOKES; i++) {
      this.smokes.push({ active: false, pos: new THREE.Vector3(), age: 0, base: i * PUFFS });
    }
  }

  private geoOf: Record<GrenadeKind, THREE.BufferGeometry>;
  private matOf: Record<GrenadeKind, THREE.Material>;

  throw(kind: WeaponId, origin: THREE.Vector3, vel: THREE.Vector3, owner: GrenadeOwner): void {
    if (kind !== 'he' && kind !== 'flash' && kind !== 'smoke') return;
    const g = this.live.find((x) => !x.active) ?? this.live[0]!;
    g.active = true;
    g.kind = kind;
    g.mesh.geometry = this.geoOf[kind];
    g.mesh.material = this.matOf[kind];
    g.mesh.visible = true;
    g.pos.copy(origin);
    g.vel.copy(vel);
    g.age = 0;
    g.owner = owner;
    g.lastBounce = 0;
  }

  update(dt: number, camera: THREE.Camera): void {
    const passos = 3;
    const h = dt / passos;
    for (const g of this.live) {
      if (!g.active) continue;
      g.age += dt;
      for (let i = 0; i < passos; i++) this.integrate(g, h);
      if (g.pos.y < MAR) {
        g.active = false;
        g.mesh.visible = false;
        this.events.onSplash?.(g.pos.setY(MAR));
        continue;
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += g.vel.length() * dt * 2.5;
      g.mesh.rotation.z += g.vel.x * dt;

      const speed = g.vel.length();
      if (g.kind === 'he' && g.age >= GRENADES.heFuse) this.detonate(g);
      else if (g.kind === 'flash' && g.age >= GRENADES.flashFuse) this.detonate(g);
      else if (g.kind === 'smoke' && ((speed < 0.25 && g.age > 0.6) || g.age >= GRENADES.smokeFuse)) this.detonate(g);
    }

    // Fumaca: cresce, fica, encolhe. Os puffs giram com a camera (billboard).
    _q.copy(camera.quaternion);
    for (const s of this.smokes) {
      if (!s.active) continue;
      s.age += dt;
      const vida = GRENADES.smokeLife;
      if (s.age >= vida) {
        s.active = false;
        this.events.onSmokeEnd?.(s.pos);
        for (let i = 0; i < PUFFS; i++) { _m.makeScale(0, 0, 0); this.puffs.setMatrixAt(s.base + i, _m); }
        continue;
      }
      const cresce = Math.min(1, s.age / GRENADES.smokeGrow);
      const some = Math.min(1, (vida - s.age) / 2.2);
      const k = Math.min(cresce * (2 - cresce), some);
      for (let i = 0; i < PUFFS; i++) {
        const off = this.puffOffset[i]!;
        const deriva = Math.sin(s.age * 0.4 + i) * 0.25;
        _p.set(
          s.pos.x + off.x * (0.4 + 0.6 * k) + deriva,
          s.pos.y + off.y * (0.35 + 0.65 * k),
          s.pos.z + off.z * (0.4 + 0.6 * k),
        );
        const sz = this.puffSize[i]! * k;
        _s.set(sz, sz, sz);
        _m.compose(_p, _q, _s);
        this.puffs.setMatrixAt(s.base + i, _m);
      }
    }
    this.puffs.instanceMatrix.needsUpdate = true;
  }

  /** Movimento com quique, um eixo por vez (o mesmo truque do personagem). */
  private integrate(g: Live, dt: number): void {
    g.vel.y -= GRENADES.gravity * dt;
    const cols = this.colliders();
    for (const eixo of ['x', 'y', 'z'] as const) {
      const delta = g.vel[eixo] * dt;
      if (delta === 0) continue;
      g.pos[eixo] += delta;
      for (const b of cols) {
        if (g.pos.x + RADIUS <= b.min.x || g.pos.x - RADIUS >= b.max.x) continue;
        if (g.pos.y + RADIUS <= b.min.y || g.pos.y - RADIUS >= b.max.y) continue;
        if (g.pos.z + RADIUS <= b.min.z || g.pos.z - RADIUS >= b.max.z) continue;
        // Bateu: volta pra fora da caixa nesse eixo e rebate.
        g.pos[eixo] = delta > 0 ? b.min[eixo] - RADIUS - 0.001 : b.max[eixo] + RADIUS + 0.001;
        const v = Math.abs(g.vel[eixo]);
        g.vel[eixo] = -g.vel[eixo] * GRENADES.bounce;
        if (eixo === 'y') {
          // No chao: atrito no resto e para de quicar quando ficar miudo.
          g.vel.x *= GRENADES.friction ** (dt * 60 * 0.1 + 0.9);
          g.vel.z *= GRENADES.friction ** (dt * 60 * 0.1 + 0.9);
          if (Math.abs(g.vel.y) < 0.9) g.vel.y = 0;
        } else {
          g.vel.multiplyScalar(0.8);
        }
        if (v > 1.5 && g.age - g.lastBounce > 0.12) {
          g.lastBounce = g.age;
          this.events.onBounce(g.pos, v);
        }
        break;
      }
    }
    // Rolando no chao: freia.
    if (g.vel.y === 0) {
      const f = Math.max(0, 1 - 3.2 * dt);
      g.vel.x *= f;
      g.vel.z *= f;
    }
  }

  private detonate(g: Live): void {
    g.active = false;
    g.mesh.visible = false;
    if (g.kind === 'he') this.events.onExplode(g.pos.clone(), g.owner);
    else if (g.kind === 'flash') this.events.onFlash(g.pos.clone(), g.owner);
    else {
      const s = this.smokes.find((x) => !x.active)
        ?? this.smokes.reduce((a, b) => (a.age > b.age ? a : b));
      s.active = true;
      s.age = 0;
      s.pos.set(g.pos.x, Math.max(0, g.pos.y - RADIUS), g.pos.z);
      this.events.onSmoke(s.pos);
    }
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
      if (segmentHitsCylinder(a, b, s.pos, r * 0.92, GRENADES.smokeHeight + 0.4)) return true;
    }
    return false;
  }

  /** 0..1: quanto o ponto esta' afundado numa nuvem (pro veu na tela). */
  densityAt(p: THREE.Vector3): number {
    let best = 0;
    for (const s of this.smokes) {
      if (!s.active) continue;
      const r = this.smokeRadiusNow(s);
      if (r <= 0.1) continue;
      const dy = p.y - s.pos.y;
      if (dy < -0.2 || dy > GRENADES.smokeHeight + 0.6) continue;
      const d = Math.hypot(p.x - s.pos.x, p.z - s.pos.z);
      best = Math.max(best, Math.min(1, (1 - d / r) * 1.6));
    }
    return best;
  }

  private smokeRadiusNow(s: Smoke): number {
    const cresce = Math.min(1, s.age / GRENADES.smokeGrow);
    const some = Math.min(1, (GRENADES.smokeLife - s.age) / 2.2);
    return GRENADES.smokeRadius * Math.min(cresce * (2 - cresce), some);
  }

  /** As nuvens abertas agora, como esferas: a oclusao some atras delas. */
  nuvens(): readonly NuvemNaTela[] {
    this.naTela.length = 0;
    this.smokes.forEach((s, i) => {
      if (!s.active) return;
      const n = this.reservaDeNuvens[i]!;
      n.pos.set(s.pos.x, s.pos.y + GRENADES.smokeHeight / 2, s.pos.z);
      n.raio = this.smokeRadiusNow(s);
      this.naTela.push(n);
    });
    return this.naTela;
  }

  /** Pra bot nao jogar fumaca em cima de fumaca. */
  smokeNear(p: THREE.Vector3, dist: number): boolean {
    return this.smokes.some((s) => s.active && Math.hypot(s.pos.x - p.x, s.pos.z - p.z) < dist);
  }

  clear(): void {
    for (const g of this.live) { g.active = false; g.mesh.visible = false; }
    for (const s of this.smokes) s.active = false;
    for (let i = 0; i < MAX_SMOKES * PUFFS; i++) { _m.makeScale(0, 0, 0); this.puffs.setMatrixAt(i, _m); }
    this.puffs.instanceMatrix.needsUpdate = true;
  }

  /** Aquecimento: uma granada de cada e uma nuvem cheia na frente da camera. */
  setVisibleForWarmup(on: boolean, at?: THREE.Vector3): void {
    if (!on) { this.clear(); return; }
    const p = at ?? new THREE.Vector3();
    (['he', 'flash', 'smoke'] as GrenadeKind[]).forEach((k, i) => {
      const g = this.live[i]!;
      g.mesh.geometry = this.geoOf[k];
      g.mesh.material = this.matOf[k];
      g.mesh.visible = true;
      g.mesh.position.set(p.x + i * 0.3, p.y, p.z);
    });
    for (let i = 0; i < PUFFS; i++) {
      _m.compose(_p.copy(p).add(this.puffOffset[i]!), _q.identity(), _s.set(2, 2, 2));
      this.puffs.setMatrixAt(i, _m);
    }
    this.puffs.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.puffs.dispose();
  }
}

/** Segmento `a`-`b` passa a menos de `r` do eixo vertical [base, base+altura]? */
function segmentHitsCylinder(a: THREE.Vector3, b: THREE.Vector3, base: THREE.Vector3, r: number, altura: number): boolean {
  // Ponto do segmento mais perto do eixo, no plano XZ.
  const dx = b.x - a.x, dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 1e-6 ? ((base.x - a.x) * dx + (base.z - a.z) * dz) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  const px = a.x + dx * t, pz = a.z + dz * t;
  if (Math.hypot(px - base.x, pz - base.z) > r) return false;
  // O trecho dentro do circulo precisa cruzar a faixa de altura.
  const meia = Math.sqrt(Math.max(0, r * r - (px - base.x) ** 2 - (pz - base.z) ** 2));
  const lenXZ = Math.sqrt(len2);
  const dt = lenXZ > 1e-6 ? meia / lenXZ : 1;
  const t0 = Math.max(0, t - dt), t1 = Math.min(1, t + dt);
  const y0 = a.y + (b.y - a.y) * t0, y1 = a.y + (b.y - a.y) * t1;
  const lo = Math.min(y0, y1), hi = Math.max(y0, y1);
  return hi >= base.y - 0.1 && lo <= base.y + altura;
}
