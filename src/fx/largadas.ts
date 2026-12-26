import * as THREE from 'three';
import { clamp, type AABB } from '../core/math';
import { Pontos, quadro } from '../core/pontos';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qPai = new THREE.Quaternion();

/**
 * Coisa dura solta no mapa: a arma de quem morreu, a carga caindo das costas.
 *
 * Tres pontos rigidos bastam: dao o giro inteiro, e ficam no plano da face LARGA, que e'
 * onde a peca descansa (a arma e' fina de lado, a carga e' fina de altura). Quem usa e' dono
 * da malha; aqui so' a posicao e o giro mudam.
 */
export class Solta {
  private readonly pts = new Pontos(3, [1, 1, 1.3], 1.6);
  private readonly locais = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly giro0 = new THREE.Quaternion();
  private readonly meio0 = new THREE.Vector3();
  private readonly paiInv = new THREE.Matrix4();
  private readonly paiGiro = new THREE.Quaternion();

  /** Sem `caixa`, mede a geometria da malha a cada queda: a arma do chao troca de malha. */
  constructor(readonly malha: THREE.Object3D, private readonly caixa: THREE.Box3 | null = null) {}

  get parada(): boolean { return this.pts.dormindo; }
  /** A pancada mais forte no chao desde a ultima pergunta, em m/s. */
  baque(): number { const b = this.pts.baque; this.pts.baque = 0; return b; }

  /** Cai de onde a malha esta' agora, com `vel` e rodando `giro` (rad/s, no mundo). */
  soltar(vel: THREE.Vector3, giro: THREE.Vector3): void {
    const { malha, pts, locais } = this;
    let caixa = this.caixa;
    if (!caixa) {
      const geo = (malha as THREE.Mesh).geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      caixa = geo.boundingBox!;
    }
    const { min, max } = caixa;
    const x = (min.x + max.x) / 2, y = (min.y + max.y) / 2, z = (min.z + max.z) / 2;
    const deitada = max.y - min.y < max.x - min.x;
    const grosso = clamp((deitada ? max.y - min.y : max.x - min.x) / 2, 0.012, 0.09);
    if (deitada) {
      locais[0]!.set(min.x + grosso, y, min.z + grosso);
      locais[1]!.set(max.x - grosso, y, z);
      locais[2]!.set(min.x + grosso, y, max.z - grosso);
    } else {
      locais[0]!.set(x, y + (max.y - y) * 0.4, min.z + grosso);
      locais[1]!.set(x, y, max.z - grosso);
      locais[2]!.set(x, min.y + grosso, z);
    }

    malha.updateWorldMatrix(true, false);
    const escala = malha.scale.x;
    for (let i = 0; i < 3; i++) {
      _a.copy(locais[i]!).applyMatrix4(malha.matrixWorld).toArray(pts.p, i * 3);
      pts.raio[i] = grosso * escala;
    }
    pts.ligas.length = 0;
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const d = pts.distancia(a, b);
      pts.ligas.push({ a, b, min: d, max: d });
    }
    this.meio0.copy(locais[0]!).add(locais[1]!).add(locais[2]!).multiplyScalar(escala / 3);
    quadro(_a.subVectors(locais[0]!, locais[1]!), _b.subVectors(locais[1]!, locais[2]!), this.giro0).invert();
    const pai = malha.parent!;
    this.paiInv.copy(pai.matrixWorld).invert();
    this.paiGiro.copy(pai.getWorldQuaternion(_qPai)).invert();

    pts.largar(vel);
    this.meio(_c);
    for (let i = 0; i < 3; i++) {
      pts.ler(i, _a).sub(_c);
      _b.crossVectors(giro, _a);
      pts.chutar(i, _b.x, _b.y, _b.z);
    }
  }

  update(dt: number, colisores: readonly AABB[]): void {
    const { pts, malha } = this;
    if (pts.dormindo || dt <= 0) return;
    pts.update(dt, colisores);
    quadro(pts.dif(0, 1, _a), pts.dif(1, 2, _b), _q).multiply(this.giro0);
    malha.position.copy(this.meio(_c)).sub(_a.copy(this.meio0).applyQuaternion(_q)).applyMatrix4(this.paiInv);
    malha.quaternion.copy(this.paiGiro).multiply(_q);
  }

  private meio(out: THREE.Vector3): THREE.Vector3 {
    const { p } = this.pts;
    return out.set((p[0]! + p[3]! + p[6]!) / 3, (p[1]! + p[4]! + p[7]!) / 3, (p[2]! + p[5]! + p[8]!) / 3);
  }
}
