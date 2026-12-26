import * as THREE from 'three';
import { Solta } from '../fx/largadas';
import { CARGA, carga, Visor } from '../world/miudezas';

/**
 * A carga no mundo: caida, armada com o visor contando, ou desarmada.
 *
 * LED e visor sao emissivos, NAO luz: luz nova em pleno jogo recompila todos os materiais.
 */
export class Carga {
  readonly grupo = new THREE.Group();
  readonly solta: Solta;
  private readonly led: THREE.MeshStandardMaterial;
  private readonly visor = new Visor(0.11, 0.05);
  private readonly corpo: THREE.Mesh;

  constructor() {
    this.corpo = new THREE.Mesh(carga(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.2 }));
    this.corpo.castShadow = true;
    this.led = new THREE.MeshStandardMaterial({ color: 0x2a0402, emissive: 0xff1206, emissiveIntensity: 0.2 });
    const led = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.011, 0.012, 10), this.led);
    led.position.set(...CARGA.led);
    this.visor.malha.position.set(...CARGA.visor).setY(CARGA.visor[1] + 0.0018);
    this.grupo.add(this.corpo, led, this.visor.malha);
    this.solta = new Solta(this.grupo, new THREE.Box3().setFromObject(this.corpo));
    this.grupo.visible = false;
  }

  /** `falta`: segundos ate' explodir; `bipe`: o LED aceso neste instante. */
  armada(falta: number, bipe: boolean): void {
    this.grupo.visible = true;
    const s = Math.max(0, falta);
    // No fim os decimos correm: e' quando cada um conta.
    this.visor.mostrar(s > 10 ? `00:${String(Math.ceil(s)).padStart(2, '0')}` : s.toFixed(1).padStart(4, '0'));
    this.led.emissiveIntensity = bipe ? 6 : 0.15;
  }

  caida(tempo: number): void {
    this.grupo.visible = true;
    this.visor.mostrar('--:--');
    this.led.emissiveIntensity = Math.sin(tempo * 6) > 0 ? 4 : 0.1;
  }

  desarmada(): void {
    this.grupo.visible = true;
    this.visor.mostrar('OFF');
    this.led.emissiveIntensity = 0;
  }

  sumir(): void { this.grupo.visible = false; }

  dispose(): void {
    this.corpo.geometry.dispose();
    (this.corpo.material as THREE.Material).dispose();
    this.led.dispose();
    this.visor.dispose();
  }
}
