import * as THREE from 'three';
import { luzDoLugar } from '../world/luz';
import type { Pele } from '../world/Pele';
import type { Folhas } from './folhas';

/**
 * O que o tiro deixa na parede: buraco, risco, sangue, queimado. Uma malha
 * instanciada em anel — a mais nova toma o lugar da mais velha — com relevo e
 * aspereza de verdade, entao a lasca acende de um lado e sombreia do outro.
 *
 * Marca perto da quina e' cortada onde a superficie acaba (`corte`: quantos metros
 * ela tem pra cada lado). Sem isso metade do buraco ficava pendurada no ar.
 */
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _v = new THREE.Vector3();

export class Marcas {
  readonly malha: THREE.InstancedMesh;
  private readonly quadro: THREE.InstancedBufferAttribute;
  /** Metros de parede pra direita, esquerda, cima e baixo. */
  private readonly corte: THREE.InstancedBufferAttribute;
  /** Os dois lados da figura, ja' girados, no plano da parede. */
  private readonly base: THREE.InstancedBufferAttribute;
  private readonly mat: THREE.MeshStandardMaterial;
  private vez = 0;

  constructor(private readonly max: number, folha: Folhas['marcas'], private readonly pele: () => Pele) {
    const geo = new THREE.PlaneGeometry(1, 1);
    this.quadro = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    this.corte = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.base = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    geo.setAttribute('quadro', this.quadro);
    geo.setAttribute('corte', this.corte);
    geo.setAttribute('base', this.base);
    this.mat = luzDoLugar(new THREE.MeshStandardMaterial({
      map: folha.map, normalMap: folha.normalMap, roughnessMap: folha.orm, metalnessMap: folha.orm,
      roughness: 1, metalness: 1, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    }), '-marca', (s) => {
      s.vertexShader = `attribute vec2 quadro;\nattribute vec4 corte, base;\nvarying float vForca;\nvarying vec4 vSobra;\n${s.vertexShader
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vec2 noQuadro = ( uv + vec2( mod( quadro.x, 4.0 ), floor( quadro.x / 4.0 + 0.01 ) ) ) * 0.25;
          vMapUv = vNormalMapUv = vRoughnessMapUv = vMetalnessMapUv = noQuadro;
          vForca = quadro.y;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec2 noPlano = position.x * base.xy + position.y * base.zw;
          vSobra = corte + vec4( - noPlano.x, noPlano.x, - noPlano.y, noPlano.y );`)}`;
      s.fragmentShader = `varying float vForca;\nvarying vec4 vSobra;\n${s.fragmentShader
        .replace('#include <map_fragment>', `
          if ( min( min( vSobra.x, vSobra.y ), min( vSobra.z, vSobra.w ) ) < 0.0 ) discard;
          #include <map_fragment>
          diffuseColor.a *= vForca;`)}`;
    });
    this.malha = new THREE.InstancedMesh(geo, this.mat, max);
    this.malha.frustumCulled = false;
    this.malha.receiveShadow = true;
    this.malha.renderOrder = 1;
    this.malha.count = 0;
  }

  /**
   * `quadro` da folha, `lado` em metros. `giro` 0 deixa o alto da figura pro alto
   * da parede; `alonga` estica no eixo X dela (bala de raspao).
   */
  por(ponto: THREE.Vector3, normal: THREE.Vector3, quadro: number, lado: number, giro: number, forca: number, alonga = 1): void {
    const i = this.vez;
    this.vez = (i + 1) % this.max;
    _z.copy(normal);
    _y.set(0, Math.abs(_z.y) > 0.9 ? 0 : 1, Math.abs(_z.y) > 0.9 ? -1 : 0);
    _x.crossVectors(_y, _z).normalize();
    _y.crossVectors(_z, _x);
    const c = Math.cos(giro), s = Math.sin(giro);
    const largo = lado * alonga;
    const raio = Math.max(largo, lado) * 0.6;
    const pele = this.pele();
    const ate = (eixo: THREE.Vector3, sinal: number): number => pele.alcance(ponto, normal, _v.copy(eixo).multiplyScalar(sinal), raio);
    // Chegou ate' o fim do que se procurou: a parede segue, nao ha' o que cortar.
    const sobra = (m: number): number => (m >= raio ? 99 : m);
    this.corte.setXYZW(i, sobra(ate(_x, 1)), sobra(ate(_x, -1)), sobra(ate(_y, 1)), sobra(ate(_y, -1)));
    this.base.setXYZW(i, c * largo, s * largo, -s * lado, c * lado);
    _v.copy(_x);
    _x.multiplyScalar(c).addScaledVector(_y, s).multiplyScalar(largo);
    _y.multiplyScalar(c).addScaledVector(_v, -s).multiplyScalar(lado);
    _m.makeBasis(_x, _y, _z).setPosition(_v.copy(ponto).addScaledVector(normal, 0.003));
    this.malha.setMatrixAt(i, _m);
    this.quadro.setXY(i, quadro, forca);
    if (this.malha.count <= i) this.malha.count = i + 1;
    this.malha.visible = true;
    for (const [a, n] of [[this.malha.instanceMatrix, 16], [this.quadro, 2], [this.corte, 4], [this.base, 4]] as const) {
      a.addUpdateRange(i * n, n);
      a.needsUpdate = true;
    }
  }

  /** O `clearUpdateRanges` do three acontece depois do envio; aqui so' se zera a conta. */
  clear(): void { this.vez = 0; this.malha.count = 0; this.malha.visible = false; }

  aquecer(on: boolean): void {
    this.malha.visible = on;
    this.malha.count = on ? 1 : 0;
  }

  dispose(): void { this.malha.geometry.dispose(); this.mat.dispose(); this.malha.dispose(); }
}
