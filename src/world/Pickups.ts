import * as THREE from 'three';
import { juntar, pintar } from '../core/formas';
import { clamp, randRange } from '../core/math';
import { armaDeFora } from '../weapons/armasDeFora';
import { WEAPON_ORDER, type WeaponId } from '../weapons/WeaponDefs';
import { caixaDeMunicao, colete, maleta } from './miudezas';

export type PickupKind = 'health' | 'armor' | 'ammo' | `weapon-${WeaponId}`;

type Suprimento = 'health' | 'armor' | 'ammo';

const SUPRIMENTOS: Record<Suprimento, { geo: () => THREE.BufferGeometry; cor: number; vida: number }> = {
  health: { geo: maleta, cor: 0x37d67a, vida: 40 },
  armor: { geo: colete, cor: 0x4f9dff, vida: 40 },
  ammo: { geo: caixaDeMunicao, cor: 0xffb52e, vida: 35 },
};
const COR_DA_ARMA = 0xffc766;

const PICKUP_RADIUS = 1.15;
/** Itens ao mesmo tempo. Passou disso, o mais velho da' o lugar. */
const LUGARES = 28;
/** Do toque ate' sumir: o item voa pra quem pegou. */
const VOA = 0.16;

interface Lugar {
  kind: PickupKind | null;
  /** Gira em pe'; a peca fica dentro, com o meio no eixo. */
  giro: THREE.Group;
  peca: THREE.Mesh;
  halo: THREE.Mesh;
  position: THREE.Vector3;
  vida: number;
  idade: number;
  fase: number;
  /** Segundos desde que foi pego, ou negativo. */
  pego: number;
}

const _alvo = new THREE.Vector3();
const _centro = new THREE.Vector3();

/**
 * Itens no chao: giram, flutuam e somem sozinhos.
 *
 * Cada item ja' teve uma PointLight propria, e era um dos motivos do jogo travar
 * ao matar inimigo: entrar e sair uma luz da cena refaz os shaders de todos os
 * materiais. O brilho agora e' um halo desenhado no chao, que nao custa nada disso.
 */
export class PickupManager {
  readonly group = new THREE.Group();
  /** Onde ha' item no chao: o minimapa marca cada um. */
  readonly positions: THREE.Vector3[] = [];
  private readonly lugares: Lugar[] = [];
  private readonly geos = new Map<Suprimento, THREE.BufferGeometry>();
  private readonly halos = new Map<number, THREE.MeshBasicMaterial>();
  private readonly fosco = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.12 });
  private readonly geoHalo = haloNoChao();
  private t = 0;

  constructor() {
    for (const [k, s] of Object.entries(SUPRIMENTOS)) {
      this.geos.set(k as Suprimento, s.geo());
      this.novoHalo(s.cor);
    }
    this.novoHalo(COR_DA_ARMA);
    for (let i = 0; i < LUGARES; i++) {
      const giro = new THREE.Group();
      const peca = new THREE.Mesh(this.geos.get('health')!, this.fosco);
      peca.castShadow = true;
      const halo = new THREE.Mesh(this.geoHalo, this.halos.get(COR_DA_ARMA)!);
      giro.add(peca);
      giro.visible = halo.visible = false;
      this.group.add(giro, halo);
      this.lugares.push({ kind: null, giro, peca, halo, position: new THREE.Vector3(), vida: 0, idade: 0, fase: 0, pego: -1 });
    }
  }

  private novoHalo(cor: number): void {
    this.halos.set(cor, new THREE.MeshBasicMaterial({
      color: cor, vertexColors: true, transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    }));
  }

  spawn(kind: PickupKind, position: THREE.Vector3): void {
    const l = this.lugares.find((q) => q.kind === null)
      ?? this.lugares.reduce((a, b) => (b.vida < a.vida ? b : a));
    const arma = kind.startsWith('weapon-') ? kind.slice(7) as WeaponId : null;
    const sup = arma ? null : SUPRIMENTOS[kind as Suprimento];
    l.kind = kind;
    l.position.copy(position);
    l.vida = sup?.vida ?? Infinity;
    l.idade = 0;
    l.pego = -1;
    l.fase = randRange(0, Math.PI * 2);
    if (arma) { const { geo, mat } = armaDeFora(arma); l.peca.geometry = geo; l.peca.material = mat; }
    else { l.peca.geometry = this.geos.get(kind as Suprimento)!; l.peca.material = this.fosco; }
    l.halo.material = this.halos.get(sup?.cor ?? COR_DA_ARMA)!;
    const geo = l.peca.geometry;
    if (!geo.boundingBox) geo.computeBoundingBox();
    geo.boundingBox!.getCenter(_centro);
    // Arma de perfil, com a boca um pouco pra cima; suprimento de frente pra quem olha de cima.
    l.peca.rotation.set(arma ? 0.32 : 0.2, 0, 0);
    l.peca.position.copy(_centro).applyEuler(l.peca.rotation).negate();
    l.giro.rotation.y = l.fase;
    l.giro.visible = l.halo.visible = true;
    l.halo.position.copy(position).setY(position.y + 0.02);
    this.posar(l);
    this.listar();
  }

  /** Move os itens e devolve os que o jogador encostou. */
  update(dt: number, jogador: THREE.Vector3): PickupKind[] {
    const pegos: PickupKind[] = [];
    this.t += dt;
    for (const l of this.lugares) {
      if (!l.kind) continue;
      l.idade += dt;
      l.giro.rotation.y += dt * 1.3;
      if (l.pego >= 0) {
        l.pego += dt;
        const k = clamp(l.pego / VOA, 0, 1);
        l.giro.position.lerp(_alvo.copy(jogador).setY(jogador.y + 1.05), k * k);
        l.giro.scale.setScalar(1 - 0.75 * k);
        if (k >= 1) this.liberar(l);
        continue;
      }
      l.vida -= dt;
      if (l.vida <= 0) { this.liberar(l); continue; }
      this.posar(l);

      const dx = jogador.x - l.position.x, dy = jogador.y - l.position.y, dz = jogador.z - l.position.z;
      if (dx * dx + dz * dz < PICKUP_RADIUS * PICKUP_RADIUS && Math.abs(dy) < 2.2) {
        pegos.push(l.kind);
        l.pego = 0;
        l.halo.visible = false;
        l.giro.visible = true;
        this.listar();
      }
    }
    return pegos;
  }

  /** Salta do chao ao nascer, flutua, e pisca antes de sumir. */
  private posar(l: Lugar): void {
    const k = clamp(l.idade / 0.35, 0, 1);
    const salta = k < 1 ? 1 - Math.pow(1 - k, 3) + Math.sin(k * Math.PI) * 0.22 : 1;
    l.giro.position.set(l.position.x, l.position.y + 0.62 * salta + Math.sin(this.t * 2.2 + l.fase) * 0.05 * k, l.position.z);
    l.giro.scale.setScalar(Math.max(0.05, salta) * 1.25);
    l.halo.scale.set(1, k * (0.92 + 0.08 * Math.sin(this.t * 3 + l.fase)), 1);
    l.giro.visible = l.halo.visible = l.vida > 5 || Math.sin(l.vida * 14) > -0.2;
  }

  private liberar(l: Lugar): void {
    l.kind = null;
    l.giro.visible = l.halo.visible = false;
    this.listar();
  }

  private listar(): void {
    this.positions.length = 0;
    for (const l of this.lugares) if (l.kind && l.pego < 0) this.positions.push(l.position);
  }

  clear(): void { for (const l of this.lugares) if (l.kind) this.liberar(l); }

  dispose(): void {
    this.clear();
    for (const g of this.geos.values()) g.dispose();
    for (const m of this.halos.values()) m.dispose();
    this.geoHalo.dispose();
    this.fosco.dispose();
  }
}

/** Anel no chao e um veu curto que sobe dele. O brilho e' a cor do vertice. */
function haloNoChao(): THREE.BufferGeometry {
  const LADOS = 48, ALTO = 0.42;
  const anel = pintar(new THREE.RingGeometry(0.36, 0.6, LADOS, 6).rotateX(-Math.PI / 2), 0xffffff);
  const veu = pintar(new THREE.CylinderGeometry(0.5, 0.49, ALTO, LADOS, 6, true).translate(0, ALTO / 2, 0), 0xffffff);
  const pinta = (g: THREE.BufferGeometry, brilho: (r: number, y: number) => number): void => {
    const p = g.getAttribute('position'), c = g.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const b = brilho(Math.hypot(p.getX(i), p.getZ(i)), p.getY(i));
      c.setXYZ(i, b, b, b);
    }
  };
  pinta(anel, (r) => Math.pow(Math.max(0, 1 - Math.abs(r - 0.49) / 0.11), 2) * 1.1);
  pinta(veu, (_, y) => 0.32 * Math.pow(1 - y / ALTO, 2.6));
  return juntar([anel, veu]);
}

/** Todo tipo de item, pro aquecimento de shaders. */
export const PICKUP_KINDS: PickupKind[] = ['health', 'armor', 'ammo', ...WEAPON_ORDER.map((id) => `weapon-${id}` as const)];
