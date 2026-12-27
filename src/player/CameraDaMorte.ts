import * as THREE from 'three';
import { MORTE } from '../config';
import { clamp, lerp } from '../core/math';
import type { Level } from '../world/Level';

/** Quem derrubou: a camera guarda a referencia e segue enquanto ele anda. */
export interface Algoz { readonly position: THREE.Vector3; readonly height: number }

/** Giros em volta do corpo a tentar, do melhor (atras de quem caiu) pro pior. */
const GIROS = [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.5, -2.5, Math.PI];

const CIMA = new THREE.Vector3(0, 1, 0);
/** Folga entre a camera e a parede. */
const FOLGA = 0.3;

const _peito = new THREE.Vector3();
const _chao = new THREE.Vector3();
const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _p2 = new THREE.Vector3();
const _olho = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

function entre(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

/**
 * Ao morrer, a camera sai da cabeca e recua por cima do corpo caindo, do lado oposto ao de
 * quem atirou: o seu corpo na frente, e quem te derrubou no fundo.
 *
 * O lado e' escolhido uma vez, na hora da queda. Quem morre costuma estar colado numa
 * parede, e a melhor vista e' a que tem espaco pra recuar E enxerga o outro.
 */
export class CameraDaMorte {
  ativa = false;
  private t = 0;
  private readonly olho = new THREE.Vector3();
  private readonly giro = new THREE.Quaternion();
  private readonly foco = new THREE.Vector3();
  private fov = 85;
  private azimute = 0;
  private lado = 1;
  private recuo = 1;
  private altura = 1;
  /** Vezes o recuo de `MORTE`. */
  private longe = 1;
  private algoz: Algoz | null = null;

  /**
   * `daCarga`: e' a carga armada que ela mostra. Corta direto pra la' em vez de voar pelo mapa,
   * e fica mais longe, senao a explosao e' uma tela branca.
   */
  comecar(
    camera: THREE.PerspectiveCamera, pes: THREE.Vector3, de: THREE.Vector3 | null, algoz: Algoz | null, level: Level, daCarga = false,
  ): void {
    this.ativa = true;
    this.t = daCarga ? MORTE.sai : 0;
    this.longe = daCarga ? MORTE.naCarga : 1;
    this.olho.copy(camera.position);
    this.giro.copy(camera.quaternion);
    this.fov = camera.fov;
    this.algoz = algoz;
    this.foco.copy(pes).setY(pes.y + (daCarga ? 0 : 0.9));

    // De quem atirou pra ca'. Sem culpado, as costas de quem caiu.
    const origem = algoz?.position ?? de;
    if (origem) _d.subVectors(pes, origem); else camera.getWorldDirection(_d).negate();
    const rumo = Math.hypot(_d.x, _d.z) > 0.3 ? Math.atan2(_d.x, _d.z) : camera.rotation.y;
    _peito.copy(pes).setY(pes.y + 0.5);
    _chao.copy(pes).setY(pes.y + 0.12);
    this.altura = this.teto(_peito, level);
    let melhor = -Infinity;
    for (const g of GIROS) {
      const livre = this.espaco(_peito, rumo + g, level);
      let nota = Math.min(livre, 1) * 1.4 - Math.abs(g) * 0.4;
      if (this.ve(rumo + g, livre, level)) nota += 1.6;
      if (algoz) {
        _p.copy(algoz.position).setY(algoz.position.y + algoz.height * 0.85);
        if (level.hasLineOfSight(this.ponto(_peito, rumo + g, livre, _olho), _p)) nota += 1.1;
      }
      if (nota > melhor) {
        melhor = nota;
        this.azimute = rumo + g;
        this.recuo = livre;
        this.lado = g === 0 ? (Math.random() < 0.5 ? -1 : 1) : -Math.sign(g);
      }
    }
  }

  /** Um ponto logo acima de quem atirou, em NDC; `null` sem culpado ou com ele atras da camera. */
  algozNaTela(camera: THREE.Camera): THREE.Vector3 | null {
    if (!this.ativa || !this.algoz) return null;
    camera.updateMatrixWorld();
    _p.copy(this.algoz.position).setY(this.algoz.position.y + this.algoz.height + 0.18).project(camera);
    return _p.z < 1 ? _p : null;
  }

  parar(): void { this.ativa = false; this.algoz = null; }

  /**
   * A camera sobe primeiro e recua depois: na diagonal, qualquer parede atras a deixava
   * rente ao chao, com meia tela de engradado.
   */
  private teto(de: THREE.Vector3, level: Level): number {
    return Math.max(0.3, level.tocar(de, CIMA, MORTE.altura + FOLGA) - FOLGA);
  }

  /**
   * Quanto da' pra recuar naquele rumo, la' em cima, em fracao do recuo cheio. Um leque de
   * tres raios: um so' passava rente a uma parede lateral, que enchia meia tela.
   */
  private espaco(de: THREE.Vector3, azimute: number, level: Level): number {
    _p2.copy(de).setY(de.y + this.altura);
    const recuo = MORTE.recuo * this.longe;
    let livre = Infinity;
    for (const abre of [-0.24, 0, 0.24]) {
      _d.set(Math.sin(azimute + abre), 0, Math.cos(azimute + abre));
      livre = Math.min(livre, level.tocar(_p2, _d, recuo + FOLGA));
    }
    return Math.max(0.05, (livre - FOLGA) / recuo);
  }

  /** De la' da' pra ver o que esta' no chao (`_chao`), ou tem um engradado no meio? */
  private ve(azimute: number, k: number, level: Level): boolean {
    return level.hasLineOfSight(this.ponto(_peito, azimute, k, _olho), _chao);
  }

  private nota(azimute: number, level: Level): number {
    const livre = this.espaco(_peito, azimute, level);
    return Math.min(livre, 1) + (this.ve(azimute, livre, level) ? 1 : 0);
  }

  private ponto(de: THREE.Vector3, azimute: number, k: number, out: THREE.Vector3): THREE.Vector3 {
    const recuo = MORTE.recuo * this.longe * k;
    return out.set(de.x + Math.sin(azimute) * recuo, de.y + this.altura, de.z + Math.cos(azimute) * recuo);
  }

  /** Depois do `updateCamera` do jogador. `corpo`: o meio do corpo caido, agora. */
  update(dt: number, camera: THREE.PerspectiveCamera, corpo: THREE.Vector3, tremor: THREE.Vector3, level: Level): void {
    if (!this.ativa) return;
    this.t += dt;
    const k = 1 - Math.pow(1 - clamp(this.t / MORTE.sai, 0, 1), 3);
    this.foco.lerp(corpo, 1 - Math.exp(-6 * dt));
    this.azimute += this.lado * MORTE.volta * dt;

    // O corpo pode ter voado pra outro canto: a camera roda pro lado com mais espaco e o
    // recuo se ajusta ao que ha' ali.
    _peito.copy(this.foco).setY(Math.max(this.foco.y, 0.2) + 0.3);
    this.altura = lerp(this.altura, this.teto(_peito, level), 1 - Math.exp(-5 * dt));
    _chao.copy(this.foco).setY(this.foco.y + 0.12);
    const livre = this.espaco(_peito, this.azimute, level);
    if (livre < 0.8 || !this.ve(this.azimute, livre, level)) {
      const nota = this.nota(this.azimute, level);
      const a = this.nota(this.azimute + 0.5, level), b = this.nota(this.azimute - 0.5, level);
      if (Math.max(a, b) > nota + 0.05) this.azimute += (a > b ? 1 : -1) * 1.8 * dt;
    }
    this.recuo = lerp(this.recuo, livre, 1 - Math.exp(-(livre < this.recuo ? 14 : 3) * dt));
    this.ponto(_peito, this.azimute, this.recuo, _p);
    camera.position.lerpVectors(this.olho, _p, k).add(tremor);

    // O olhar parte do corpo e sobe na direcao de quem atirou, sem largar nenhum dos dois.
    _d.copy(this.foco).setY(this.foco.y + 0.15).sub(_p);
    let yaw = Math.atan2(-_d.x, -_d.z);
    let pitch = Math.atan2(_d.y, Math.hypot(_d.x, _d.z));
    if (this.algoz) {
      _d.copy(this.algoz.position).setY(this.algoz.position.y + this.algoz.height * 0.7).sub(_p);
      yaw += clamp(entre(yaw, Math.atan2(-_d.x, -_d.z)), -0.7, 0.7) * 0.5;
      pitch += clamp(Math.atan2(_d.y, Math.hypot(_d.x, _d.z)) - pitch, -0.3, 0.75) * 0.55;
    } else pitch += 0.14;
    camera.quaternion.slerpQuaternions(this.giro, _q.setFromEuler(_e.set(pitch, yaw, 0)), k);
    camera.fov = lerp(this.fov, MORTE.fov, k);
    camera.updateProjectionMatrix();
  }
}
