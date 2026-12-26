import * as THREE from 'three';
import { COMBAT } from '../config';
import { AABB, clamp } from '../core/math';
import type { ShootableTarget } from '../weapons/Combat';
import { PLANTA_DO_CAMPO } from '../world/Campo';
import { luzDoLugar } from '../world/luz';

/** Folha do alvo: vulto escuro em papel, com a zona da cabeca em laranja. */
function papelDoAlvo(): THREE.CanvasTexture {
  const W = 192, H = 464;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ece4d1'; x.fillRect(0, 0, W, H);
  // A linha da cabeca e' a mesma que o combate usa pra contar tiro na cabeca.
  const yc = H * (1 - COMBAT.headHeightFraction);
  x.fillStyle = '#1d2a31';
  x.beginPath();
  x.moveTo(W * 0.38, yc - 6); x.lineTo(W * 0.62, yc - 6); x.lineTo(W * 0.64, yc + 22);
  x.quadraticCurveTo(W * 0.92, yc + 30, W * 0.93, yc + 78);
  x.lineTo(W * 0.88, H * 0.74); x.lineTo(W * 0.74, H * 0.76); x.lineTo(W * 0.72, H - 16);
  x.lineTo(W * 0.28, H - 16); x.lineTo(W * 0.26, H * 0.76); x.lineTo(W * 0.12, H * 0.74);
  x.lineTo(W * 0.07, yc + 78); x.quadraticCurveTo(W * 0.08, yc + 30, W * 0.36, yc + 22);
  x.closePath(); x.fill();
  x.fillStyle = '#e4622a';
  x.beginPath(); x.ellipse(W / 2, yc * 0.52, W * 0.2, yc * 0.42, 0, 0, 7); x.fill();
  x.strokeStyle = '#ece4d1'; x.lineWidth = 3;
  for (const r of [18, 40, 62]) { x.beginPath(); x.ellipse(W / 2, H * 0.44, r * 0.86, r, 0, 0, 7); x.stroke(); }
  x.setLineDash([9, 7]); x.lineWidth = 2; x.strokeStyle = 'rgba(29, 42, 49, 0.75)';
  x.beginPath(); x.moveTo(6, yc); x.lineTo(W - 6, yc); x.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

interface PecasDoAlvo { placa: THREE.BufferGeometry; haste: THREE.BufferGeometry; papel: THREE.Material[]; aco: THREE.Material }

/** Alvo de placa: cai ao levar tiro e levanta sozinho. A haste fica em pe'. */
class Plate implements ShootableTarget {
  readonly aabb = new AABB();
  hittable = true;

  private group = new THREE.Group();
  private folha: THREE.Mesh;
  private downTimer = 0;
  private phase = Math.random() * Math.PI * 2;

  constructor(
    readonly origin: THREE.Vector3,
    readonly width: number,
    readonly height: number,
    /** Distancia que percorre de um lado ao outro. 0 = alvo parado. */
    readonly travel: number,
    readonly speed: number,
    pecas: PecasDoAlvo,
    parent: THREE.Object3D,
    private onScore: (points: number, headshot: boolean) => void,
  ) {
    this.folha = new THREE.Mesh(pecas.placa, pecas.papel);
    this.folha.castShadow = true;
    const haste = new THREE.Mesh(pecas.haste, pecas.aco);
    haste.castShadow = true;
    this.group.add(this.folha, haste);
    this.group.position.copy(origin);
    parent.add(this.group);
    // Chapa pintada: o tiro soa e solta faisca como metal.
    this.aabb.casca = 'metal';
    this.syncBox();
  }

  private syncBox(): void {
    const p = this.group.position;
    this.aabb.min.set(p.x - this.width / 2, p.y, p.z - 0.06);
    this.aabb.max.set(p.x + this.width / 2, p.y + this.height, p.z + 0.06);
  }

  onHit(_point: THREE.Vector3, _damage: number, headshot: boolean): void {
    if (!this.hittable) return;
    this.hittable = false;
    this.downTimer = 1.3;
    this.onScore(headshot ? 2 : 1, headshot);
  }

  update(dt: number): void {
    if (this.travel > 0) {
      this.phase += dt * this.speed;
      this.group.position.x = this.origin.x + Math.sin(this.phase) * (this.travel / 2);
    }

    if (!this.hittable) {
      this.downTimer -= dt;
      // Tomba depressa e fica deitada ate' o tempo acabar.
      this.folha.rotation.x = -Math.PI / 2 * clamp((1.3 - this.downTimer) * 7, 0, 1);
      if (this.downTimer <= 0) {
        this.hittable = true;
        this.folha.rotation.x = 0;
      }
    }

    this.syncBox();
  }

  reset(): void {
    this.hittable = true;
    this.downTimer = 0;
    this.folha.rotation.x = 0;
    this.group.position.copy(this.origin);
    this.syncBox();
  }

  detach(): void { this.group.removeFromParent(); }
}

export interface RangeStats {
  tiros: number;
  acertos: number;
  /** Raio medio dos impactos na parede de padrao, em centimetros. */
  agrupamentoCm: number;
  amostras: number;
  pontos: number;
  headshots: number;
}

/**
 * Campo de tiro: alvos que caem e levantam, e uma parede clara onde os buracos
 * de bala ficam bem visiveis.
 *
 * A parede nao e' decoracao. Ela mede o AGRUPAMENTO — o raio medio dos impactos
 * em torno do centro deles — que e' o unico jeito honesto de comparar duas armas
 * ou de saber se um ajuste de recuo mudou alguma coisa de verdade.
 */
export class ShootingRange {
  readonly group = new THREE.Group();
  private plates: Plate[] = [];
  private patternHits: THREE.Vector3[] = [];
  private readonly descartaveis: { dispose(): void }[] = [];

  private shots = 0;
  private hits = 0;
  private score = 0;
  private headshots = 0;

  /** Onde o jogador nasce nesse modo, de frente pra parede de padrao. */
  readonly spawn = new THREE.Vector3(0, 0, PLANTA_DO_CAMPO.linha);
  private readonly wallZ = PLANTA_DO_CAMPO.parede.z;
  /**
   * Colisores que o nivel adota enquanto o campo de tiro esta' em uso: so' a
   * parede de padrao. O resto do lugar e' cenario (`world/Campo.ts`).
   */
  readonly colliders: AABB[] = [];

  constructor() {
    const { z, larg, alto } = PLANTA_DO_CAMPO.parede;
    this.colliders.push(AABB.fromCenterSize(0, alto / 2, z - 0.2, larg, alto, 0.4));
    this.buildPlates();
  }

  private guardar<T extends { dispose(): void }>(x: T): T { this.descartaveis.push(x); return x; }

  private buildPlates(): void {
    const W = 0.62, H = 1.5, BASE = 0.9;
    const frente = this.guardar(new THREE.MeshStandardMaterial({ map: this.guardar(papelDoAlvo()), roughness: 0.85, metalness: 0 }));
    const aco = this.guardar(new THREE.MeshStandardMaterial({ color: 0x4a5055, roughness: 0.55, metalness: 0.7 }));
    luzDoLugar(frente);
    luzDoLugar(aco);
    // Ordem das faces da caixa: +X -X +Y -Y +Z -Z. So' a da frente tem papel, e
    // as outras cinco vao juntas: um desenho por grupo.
    const placa = this.guardar(new THREE.BoxGeometry(W, H, 0.035).translate(0, H / 2, 0));
    placa.clearGroups();
    placa.addGroup(0, 24, 1);
    placa.addGroup(24, 6, 0);
    placa.addGroup(30, 6, 1);
    const papel = [frente, aco];
    const pecas: PecasDoAlvo = {
      placa,
      haste: this.guardar(new THREE.CylinderGeometry(0.028, 0.04, BASE, 10).translate(0, -BASE / 2, -0.03)),
      papel, aco,
    };

    const score = (points: number, head: boolean): void => {
      this.score += points;
      this.hits++;
      if (head) this.headshots++;
    };

    // Tres distancias fixas, pra sentir queda de dano e alcance. Todos ficam
    // ENTRE o atirador e a parede, e fora do corredor central, que fica livre
    // pra atirar na parede de padrao sem esbarrar em alvo.
    for (const [x, z] of [[-3.4, 9], [3.4, 2], [-3.4, -4]] as const) {
      this.plates.push(new Plate(new THREE.Vector3(x, BASE, z), W, H, 0, 0, pecas, this.group, score));
    }
    // ...e dois que andam no trilho, pra treinar acompanhamento.
    PLANTA_DO_CAMPO.trilhos.forEach((t, i) => {
      this.plates.push(new Plate(new THREE.Vector3(t.x, BASE, t.z), W, H, t.curso, i ? 0.75 : 1.1, pecas, this.group, score));
    });
  }

  noteShot(pellets: number): void { this.shots += pellets; }

  /**
   * Registra um impacto na parede de padrao. So' contam os que caem nela: tiro
   * que foi pro chao nao diz nada sobre agrupamento.
   */
  notePatternHit(point: THREE.Vector3): void {
    if (Math.abs(point.z - this.wallZ) > 0.6) return;
    this.patternHits.push(point.clone());
    if (this.patternHits.length > 60) this.patternHits.shift();
  }

  clearPattern(): void { this.patternHits.length = 0; }

  get stats(): RangeStats {
    let agrupamento = 0;
    const n = this.patternHits.length;
    if (n >= 2) {
      let cx = 0, cy = 0;
      for (const h of this.patternHits) { cx += h.x; cy += h.y; }
      cx /= n; cy /= n;
      let soma = 0;
      for (const h of this.patternHits) soma += Math.hypot(h.x - cx, h.y - cy);
      agrupamento = (soma / n) * 100; // metros -> centimetros
    }
    return {
      tiros: this.shots,
      acertos: this.hits,
      agrupamentoCm: +agrupamento.toFixed(1),
      amostras: n,
      pontos: this.score,
      headshots: this.headshots,
    };
  }

  get targets(): readonly ShootableTarget[] { return this.plates; }

  update(dt: number): void {
    for (const p of this.plates) p.update(dt);
  }

  reset(): void {
    this.shots = 0;
    this.hits = 0;
    this.score = 0;
    this.headshots = 0;
    this.patternHits.length = 0;
    for (const p of this.plates) p.reset();
  }

  dispose(): void {
    for (const p of this.plates) p.detach();
    this.plates.length = 0;
    for (const d of this.descartaveis) d.dispose();
  }
}
