import * as THREE from 'three';
import { FX } from '../config';

/**
 * Riscos de luz: faisca, tracante e ricochete, todos num desenho so'.
 *
 * Faisca nao e' ponto. O que o olho pega e' o caminho que a brasa fez enquanto a
 * imagem durou, entao cada uma e' uma fita virada pra camera, de onde ela estava
 * ate' onde ela esta'. Ponto redondo voando le' como confete.
 *
 * A cor passa de 1 de proposito: e' o brilho do `Pos` que faz a brasa parecer
 * quente, e ela esfria sozinha, de branco pra laranja e pra vermelho.
 */
const VERTICE = /* glsl */`
  attribute vec3 ini;
  attribute vec3 fim;
  attribute vec3 cor;
  attribute vec2 forma;
  uniform float uPixel;
  varying vec2 vP;
  varying vec3 vCor;
  varying float vRabo;
  void main() {
    vec3 a = (modelViewMatrix * vec4(ini, 1.0)).xyz, b = (modelViewMatrix * vec4(fim, 1.0)).xyz;
    // O que passa do olho e' cortado antes de virar fita, senao ela da' a volta na tela.
    const float PERTO = -0.1;
    if (a.z > PERTO && b.z > PERTO) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    if (a.z > PERTO) a = mix(b, a, (PERTO - b.z) / (a.z - b.z));
    else if (b.z > PERTO) b = mix(a, b, (PERTO - a.z) / (b.z - a.z));
    vec3 d = b - a;
    float l = length(d);
    d = l > 1e-5 ? d / l : vec3(0.0, 1.0, 0.0);
    vec3 p = mix(a, b, position.y);
    vec3 lado = cross(d, p);
    float ll = length(lado);
    lado = ll > 1e-6 ? lado / ll : vec3(1.0, 0.0, 0.0);
    // Mais fino que um pixel, engorda ate' ele e paga em brilho: senao pisca.
    float larg = max(forma.x, -p.z * uPixel * 0.7);
    p += lado * position.x * larg + d * (position.y * 2.0 - 1.0) * larg;
    vP = position.xy;
    vCor = cor * pow(forma.x / larg, 0.6);
    vRabo = forma.y;
    gl_Position = projectionMatrix * vec4(p, 1.0);
  }`;

const FRAGMENTO = /* glsl */`
  varying vec2 vP;
  varying vec3 vCor;
  varying float vRabo;
  void main() {
    float s = 1.0 - vP.x * vP.x;
    gl_FragColor = vec4(vCor * s * s * mix(1.0, vP.y * vP.y, vRabo), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Numeros por risco no buffer: ini (3), fim (3), cor (3), forma (2). */
const PASSO = 11;
/** Tempo de "obturador" da faisca: quanto do caminho dela aparece. */
const OBTURADOR = 0.02;

const _vista = new THREE.Vector4();

export class Riscos {
  readonly malha: THREE.Mesh;
  private readonly dados: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;

  // ---- faiscas ----
  private n = 0;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  /** vida, vida total, peso, arrasto, largura, calor, altura do chao, quantas vezes quica */
  private readonly ficha: Float32Array;

  // ---- tracantes ----
  private readonly tiros: { de: THREE.Vector3; dir: THREE.Vector3; total: number; anda: number; calor: number; comp: number; vel: number }[] = [];

  constructor(private readonly max: number, maxTiros: number) {
    const total = max + maxTiros;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.ficha = new Float32Array(max * 8);
    this.dados = new Float32Array(total * PASSO);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.dados, PASSO, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('ini', new THREE.InterleavedBufferAttribute(this.buffer, 3, 0));
    this.geo.setAttribute('fim', new THREE.InterleavedBufferAttribute(this.buffer, 3, 3));
    this.geo.setAttribute('cor', new THREE.InterleavedBufferAttribute(this.buffer, 3, 6));
    this.geo.setAttribute('forma', new THREE.InterleavedBufferAttribute(this.buffer, 2, 9));
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERTICE, fragmentShader: FRAGMENTO, uniforms: { uPixel: { value: 0.001 } },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    this.malha = new THREE.Mesh(this.geo, this.mat);
    this.malha.frustumCulled = false;
    this.malha.renderOrder = 3;
    this.malha.onBeforeRender = (r, _cena, camera) => {
      r.getCurrentViewport(_vista);
      this.mat.uniforms.uPixel!.value = 2 / (camera.projectionMatrix.elements[5]! * Math.max(_vista.w, 1));
    };
    for (let i = 0; i < maxTiros; i++) {
      this.tiros.push({ de: new THREE.Vector3(), dir: new THREE.Vector3(), total: 0, anda: -1, calor: 1, comp: 1, vel: 1 });
    }
  }

  /** Uma brasa. `calor` 1 e' faisca de aco; `chao` e' onde ela quica (use -99 pra nao quicar). */
  faisca(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    vida: number, largura: number, calor = 1, chao = -99, peso = 14, arrasto = 1.6,
  ): void {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.ficha.set([vida, vida, peso, arrasto, largura, calor, chao, 2], i * 8);
  }

  /** Bala riscando o ar. Com todos os riscos em uso, esta nao aparece. */
  tracante(de: THREE.Vector3, ate: THREE.Vector3, calor = 1, comprimento: number = FX.tracerLength, velocidade: number = FX.tracerSpeed): void {
    const t = this.tiros.find((x) => x.anda < 0);
    if (!t) return;
    t.de.copy(de);
    t.dir.subVectors(ate, de);
    t.total = t.dir.length();
    if (t.total < 0.4) return;
    t.dir.divideScalar(t.total);
    // Ja' nasce andado: no quadro do tiro a bala saiu do cano faz um instante.
    t.anda = Math.min(comprimento * 0.6, t.total * 0.5);
    t.calor = calor;
    t.comp = comprimento;
    t.vel = velocidade;
  }

  update(dt: number): void {
    const { pos, vel, ficha, dados } = this;
    let i = 0;
    while (i < this.n) {
      const f = i * 8, p = i * 3;
      ficha[f]! -= dt;
      if (ficha[f]! <= 0) {
        const u = --this.n;
        if (u !== i) {
          for (let k = 0; k < 3; k++) { pos[p + k] = pos[u * 3 + k]!; vel[p + k] = vel[u * 3 + k]!; }
          for (let k = 0; k < 8; k++) ficha[f + k] = ficha[u * 8 + k]!;
        }
        continue;
      }
      vel[p + 1]! -= ficha[f + 2]! * dt;
      const freia = Math.max(0, 1 - ficha[f + 3]! * dt);
      for (let k = 0; k < 3; k++) { vel[p + k]! *= freia; pos[p + k]! += vel[p + k]! * dt; }
      const chao = ficha[f + 6]!;
      if (pos[p + 1]! < chao && vel[p + 1]! < 0) {
        pos[p + 1] = chao;
        if (ficha[f + 7]! > 0) {
          ficha[f + 7]!--;
          // Quica pra um lado qualquer: chao de patio nao e' espelho.
          const v = Math.abs(vel[p + 1]!);
          vel[p + 1] = v * (0.25 + Math.random() * 0.25);
          vel[p] = vel[p]! * 0.6 + (Math.random() - 0.5) * v * 0.5;
          vel[p + 2] = vel[p + 2]! * 0.6 + (Math.random() - 0.5) * v * 0.5;
        } else vel[p] = vel[p + 1] = vel[p + 2] = 0;
      }
      i++;
    }

    let d = 0;
    for (let j = 0; j < this.n; j++, d += PASSO) {
      const f = j * 8, p = j * 3;
      const t = ficha[f]! / ficha[f + 1]!, calor = ficha[f + 5]!;
      const vx = vel[p]!, vy = vel[p + 1]!, vz = vel[p + 2]!;
      const x = pos[p]!, y = pos[p + 1]!, z = pos[p + 2]!;
      // Parada no chao ela ainda e' uma brasa, e nao um risco de comprimento zero.
      const k = Math.max(OBTURADOR, 0.006 / Math.max(Math.hypot(vx, vy, vz), 0.01));
      dados[d] = x - vx * k; dados[d + 1] = y - vy * k; dados[d + 2] = z - vz * k;
      dados[d + 3] = x; dados[d + 4] = y; dados[d + 5] = z;
      const brasa = calor * Math.min(1, t * 6);
      dados[d + 6] = brasa * (1.4 + 11 * t);
      dados[d + 7] = brasa * (0.25 + 7.6 * t * t);
      dados[d + 8] = brasa * (0.03 + 4 * t * t * t * t);
      dados[d + 9] = ficha[f + 4]!;
      dados[d + 10] = 0.85;
    }
    let vivos = 0;
    for (const t of this.tiros) {
      if (t.anda < 0) continue;
      t.anda += t.vel * dt;
      const rabo = Math.max(0, t.anda - t.comp), ponta = Math.min(t.anda, t.total);
      if (rabo >= t.total) { t.anda = -1; continue; }
      vivos++;
      for (let k = 0; k < 3; k++) {
        const o = t.de.getComponent(k), v = t.dir.getComponent(k);
        dados[d + k] = o + v * rabo;
        dados[d + 3 + k] = o + v * ponta;
      }
      dados[d + 6] = 9 * t.calor; dados[d + 7] = 5.4 * t.calor; dados[d + 8] = 2.1 * t.calor;
      dados[d + 9] = 0.011; dados[d + 10] = 1;
      d += PASSO;
    }
    this.geo.instanceCount = this.n + vivos;
    this.malha.visible = this.geo.instanceCount > 0;
    if (!this.malha.visible) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, d);
    this.buffer.needsUpdate = true;
  }

  clear(): void {
    this.n = 0;
    for (const t of this.tiros) t.anda = -1;
    this.geo.instanceCount = 0;
    this.malha.visible = false;
  }

  /** Um risco de mentira, pro aquecimento ter o que desenhar. */
  aquecer(on: boolean): void {
    this.malha.visible = on;
    this.geo.instanceCount = on ? 1 : 0;
  }

  dispose(): void { this.geo.dispose(); this.mat.dispose(); }
}
