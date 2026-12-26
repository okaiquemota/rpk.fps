import * as THREE from 'three';
import { luzDoLugar } from '../world/luz';

/**
 * Pedaco que voa da parede: pedra, ripa de madeira, casca de tinta. Uma malha de
 * dez lados pra todos — quem muda a peca e' a proporcao dela.
 *
 * Cada um cai, quica e fica um tempo no chao antes de encolher. E' o que sobra
 * na cena depois que a poeira baixa, e o que diz que ali teve tiro.
 */
const FORMAS = {
  pedra: [1, 0.68, 0.84],
  ripa: [0.2, 0.13, 2],
  tinta: [1, 0.09, 0.8],
} as const;
export type Lasca = keyof typeof FORMAS;

interface Caco {
  vida: number; tam: number; forma: Lasca; chao: number; parada: boolean;
  pos: THREE.Vector3; vel: THREE.Vector3; giro: THREE.Quaternion; eixo: THREE.Vector3; roda: number;
}

const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();

export class Lascas {
  readonly malha: THREE.InstancedMesh;
  private n = 0;
  private readonly cacos: Caco[] = [];
  private readonly mat: THREE.MeshStandardMaterial;

  constructor(private readonly max: number) {
    // Esfera de vinte faces com cada ponto puxado pra um lado: pedra quebrada.
    const geo = new THREE.IcosahedronGeometry(1, 0);
    const p = geo.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 0.62 + 0.5 * Math.abs(Math.sin(x * 12.7 + y * 5.1 + z * 9.3));
      p.setXYZ(i, x * k, y * k, z * k);
    }
    geo.computeVertexNormals();
    this.mat = luzDoLugar(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, flatShading: true }));
    this.malha = new THREE.InstancedMesh(geo, this.mat, max);
    this.malha.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.malha.setColorAt(0, new THREE.Color(1, 1, 1));
    this.malha.frustumCulled = false;
    this.malha.receiveShadow = true;
    this.malha.count = 0;
    for (let i = 0; i < max; i++) {
      this.cacos.push({
        vida: 0, tam: 1, forma: 'pedra', chao: 0, parada: false, roda: 0,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), giro: new THREE.Quaternion(), eixo: new THREE.Vector3(),
      });
    }
  }

  /** `tam` em metros (raio). `chao`: a altura em que ela para. */
  solta(pos: THREE.Vector3, vel: THREE.Vector3, tam: number, forma: Lasca, cor: THREE.Color, vida: number, chao: number): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    const c = this.cacos[i]!;
    c.vida = vida; c.tam = tam; c.forma = forma; c.chao = chao; c.parada = false;
    c.pos.copy(pos); c.vel.copy(vel);
    c.eixo.randomDirection();
    c.giro.random();
    c.roda = 6 + Math.random() * 22;
    this.malha.setColorAt(i, cor);
    this.malha.instanceColor!.needsUpdate = true;
  }

  update(dt: number): void {
    if (!this.n) return;
    const cores = this.malha.instanceColor!.array;
    let i = 0;
    while (i < this.n) {
      const c = this.cacos[i]!;
      c.vida -= dt;
      if (c.vida <= 0) {
        const u = --this.n;
        this.cacos[i] = this.cacos[u]!;
        this.cacos[u] = c;
        for (let k = 0; k < 3; k++) cores[i * 3 + k] = cores[u * 3 + k]!;
        this.malha.instanceColor!.needsUpdate = true;
        continue;
      }
      if (!c.parada) {
        c.vel.y -= 15 * dt;
        c.vel.multiplyScalar(Math.max(0, 1 - (c.forma === 'tinta' ? 3.2 : 0.7) * dt));
        c.pos.addScaledVector(c.vel, dt);
        c.giro.premultiply(_q.setFromAxisAngle(c.eixo, c.roda * dt));
        const piso = c.chao + c.tam * FORMAS[c.forma][1] * 0.6;
        if (c.pos.y < piso && c.vel.y < 0) {
          c.pos.y = piso;
          if (c.vel.y > -0.7) {
            c.parada = true;
            // Assenta de barriga: peca fina em pe' no chao parece bug.
            c.giro.setFromAxisAngle(_s.set(0, 1, 0), c.roda);
          }
          c.vel.set(c.vel.x * 0.5, -c.vel.y * 0.32, c.vel.z * 0.5);
          c.roda *= 0.5;
        }
      }
      i++;
    }
    for (let k = 0; k < this.n; k++) {
      const c = this.cacos[k]!, f = FORMAS[c.forma];
      const t = c.tam * Math.min(1, c.vida / 0.5);
      this.malha.setMatrixAt(k, _m.compose(c.pos, c.giro, _s.set(f[0] * t, f[1] * t, f[2] * t)));
    }
    this.malha.count = this.n;
    this.malha.visible = this.n > 0;
    this.malha.instanceMatrix.needsUpdate = true;
  }

  clear(): void { this.n = 0; this.malha.count = 0; this.malha.visible = false; }

  aquecer(on: boolean): void { this.malha.visible = on; this.malha.count = on ? 1 : 0; }

  dispose(): void { this.malha.geometry.dispose(); this.mat.dispose(); this.malha.dispose(); }
}
