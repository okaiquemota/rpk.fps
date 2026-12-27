import * as THREE from 'three';
import { clamp, rayCapsula } from '../core/math';
import type { HitGroup } from './types';

/**
 * A forma que a bala acerta: uma capsula por osso, no lugar em que o corpo esta' DESENHADO.
 *
 * Eram duas caixas em volta dos pes. Medido contra a pele de verdade: correndo de lado, a
 * cabeca que se ve' ficava 10 cm fora da caixa dela, e agachado, 24 cm a` frente — de um
 * quarto a nove decimos do rosto eram so' desenho, e a bala passava. Do outro lado, metade
 * da area das caixas era ar, e o tiro no nada contava.
 *
 * Os ossos so' sao lidos quando uma bala passa perto, ou quando alguem mira: corpo que
 * ninguem olha nao custa nada.
 */
export class Silhueta {
  /** Regiao da ultima parte tocada. */
  grupo: HitGroup = 'chest';
  private readonly partes: { a: THREE.Vector3; b: THREE.Vector3; r: number; grupo: HitGroup | 'braco' }[] = [];
  private usadas = 0;
  private velha = true;
  /** Esfera folgada em volta do corpo: fora dela o tiro nem olha os ossos. */
  private readonly meio = new THREE.Vector3();
  private alcance = 0;

  /** `contorno` poe as partes (`por`), a cabeca primeiro e o peito em segundo. */
  constructor(private readonly contorno: (s: Silhueta) => void) {}

  /** O corpo andou ou mudou de pose. */
  mexeu(pes: THREE.Vector3, altura: number): void {
    this.meio.set(pes.x, pes.y + altura * 0.5, pes.z);
    this.alcance = altura * 0.5 + 0.55;
    this.velha = true;
  }

  por(a: THREE.Vector3, b: THREE.Vector3, r: number, grupo: HitGroup | 'braco'): void {
    const p = this.partes[this.usadas++] ??= { a: new THREE.Vector3(), b: new THREE.Vector3(), r, grupo };
    p.a.copy(a);
    p.b.copy(b);
    p.r = r;
    p.grupo = grupo;
  }

  private ler(): void {
    if (!this.velha) return;
    this.velha = false;
    this.usadas = 0;
    this.contorno(this);
  }

  /** Distancia ate' o corpo, ou -1, com a regiao em `grupo`. `folga` engorda tudo: a faca varre, nao fura. */
  toca(o: THREE.Vector3, d: THREE.Vector3, max: number, folga = 0): number {
    const { meio } = this;
    const x = meio.x - o.x, y = meio.y - o.y, z = meio.z - o.z;
    const s = clamp(x * d.x + y * d.y + z * d.z, 0, max);
    if ((x - d.x * s) ** 2 + (y - d.y * s) ** 2 + (z - d.z * s) ** 2 > (this.alcance + folga) ** 2) return -1;
    this.ler();
    let perto = -1;
    let braco = -1;
    for (let i = 0; i < this.usadas; i++) {
      const p = this.partes[i]!;
      const t = rayCapsula(o, d, p.a, p.b, p.r + folga, max);
      if (t < 0) continue;
      if (p.grupo === 'braco') { if (braco < 0 || t < braco) braco = t; }
      else if (perto < 0 || t < perto) { perto = t; this.grupo = p.grupo; }
    }
    // Braco e' peito, e nunca segura o tiro que ia na cabeca: quem segura uma arma tem sempre
    // uma mao na frente do rosto.
    if (braco >= 0 && (perto < 0 || (braco < perto && this.grupo !== 'head'))) { perto = braco; this.grupo = 'chest'; }
    return perto;
  }

  cabeca(out: THREE.Vector3): THREE.Vector3 { return this.centro(0, out); }
  peito(out: THREE.Vector3): THREE.Vector3 { return this.centro(1, out); }

  private centro(i: number, out: THREE.Vector3): THREE.Vector3 {
    this.ler();
    const p = this.partes[i]!;
    return out.addVectors(p.a, p.b).multiplyScalar(0.5);
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** De pe', ou agachado com menos `altura`, sem ossos pra ler: o jogador, e o boneco de caixas. */
export function corpoSemOssos(s: Silhueta, pes: THREE.Vector3, yaw: number, altura: number, largura = 1): void {
  const cos = Math.cos(yaw) * largura, sen = -Math.sin(yaw) * largura;
  const em = (out: THREE.Vector3, lado: number, y: number): THREE.Vector3 =>
    out.set(pes.x + cos * lado, pes.y + y, pes.z + sen * lado);
  const k = largura, h = altura;
  s.por(em(_a, 0, h - 0.17), em(_b, 0, h - 0.13), 0.125 * k, 'head');
  s.por(em(_a, 0, h * 0.62), em(_b, 0, h - 0.38), 0.16 * k, 'chest');
  s.por(em(_a, -0.14, h - 0.38), em(_b, 0.14, h - 0.38), 0.1 * k, 'chest');
  s.por(em(_a, 0, h * 0.5), em(_b, 0, h * 0.6), 0.15 * k, 'stomach');
  for (const lado of [-0.1, 0.1]) s.por(em(_a, lado, h * 0.48), em(_b, lado, 0.09), 0.09 * k, 'legs');
}
