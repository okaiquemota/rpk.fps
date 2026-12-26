import * as THREE from 'three';
import { GRENADES } from '../config';
import type { AABB } from '../core/math';
import { MAR } from '../world/ceu';
import type { Level } from '../world/Level';
import { estoura, voar, type GrenadeKind } from './Grenades';

/** Forca do braco (m/s): inteira, meia, e por baixo. */
const FORCAS = [GRENADES.throwSpeed, 14.5, GRENADES.lobSpeed] as const;
const ANGULOS = [-6, 2, 10, 18, 26, 34, 42, 50, 58, 66, 74] as const;
/** Mesmo passo da granada de verdade a 60 quadros. */
const PASSO = 1 / 180;
/** A que distancia do alvo (m) ela ainda faz o servico. Pior que isso, fica na mao. */
const SERVE: Record<GrenadeKind, number> = { smoke: 2.2, he: 3.6, flash: 5 };
const GRAU = Math.PI / 180;

const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _alvo = new THREE.Vector3();

/**
 * Escolhe como jogar uma granada pra ela PARAR (ou estourar) no alvo.
 *
 * Joga de mentira, com a conta de voo da granada de verdade: parede, quique, rolagem e
 * pavio. A versao anterior so' resolvia a parabola ate' a primeira batida; a granada rolava
 * uns cinco metros adiante, e qualquer telhado no caminho fazia o bot desistir.
 *
 * Sao umas quarenta tentativas, espalhadas pelos quadros em que ele arma o braco.
 */
export class Arremesso {
  /** O melhor lance ate' agora, e a quantos metros do alvo ele acaba. */
  readonly vel = new THREE.Vector3();
  erro = Infinity;
  private readonly fila: (readonly [forca: number, angulo: number, desvio: number])[] = [];
  private melhor: readonly [number, number, number] = [0, 0, 0];
  /** So' as caixas do corredor entre a mao e o alvo. */
  private readonly caixas: AABB[];
  private readonly rumo: number;
  private readonly longe: number;
  private afina = 3;

  constructor(
    private readonly level: Level, private readonly kind: GrenadeKind,
    readonly de: THREE.Vector3, private readonly alvo: THREE.Vector3,
  ) {
    const dx = alvo.x - de.x, dz = alvo.z - de.z;
    this.rumo = Math.atan2(dx, dz);
    this.longe = Math.hypot(dx, dz);
    const x0 = Math.min(de.x, alvo.x) - 9, x1 = Math.max(de.x, alvo.x) + 9;
    const z0 = Math.min(de.z, alvo.z) - 9, z1 = Math.max(de.z, alvo.z) + 9;
    this.caixas = level.colliders.filter((b) => b.max.x > x0 && b.min.x < x1 && b.max.z > z0 && b.min.z < z1);
    for (const v of FORCAS) for (const g of ANGULOS) {
      // O chao livre sem quique: muito aquem do alvo, nem parede salva.
      const vy = Math.sin(g * GRAU) * v;
      const alcance = Math.cos(g * GRAU) * v * (vy + Math.sqrt(vy * vy + 2 * GRENADES.gravity * de.y)) / GRENADES.gravity;
      if (alcance > this.longe * 0.55) this.fila.push([v, g, 0]);
    }
  }

  get serve(): boolean { return this.erro <= SERVE[this.kind]; }

  /** Tenta mais `n` lances. Verdadeiro quando ja' escolheu. */
  pensar(n: number): boolean {
    for (; n > 0; n--) {
      const t = this.fila.shift();
      if (t) this.tentar(t);
      else if (this.afina === 0 || this.erro === Infinity || this.erro < 0.5) return true;
      else {
        // Em volta do melhor, cada vez mais perto. O desvio pro lado passa rente a um poste.
        const [v, g, d] = this.melhor, passo = [1, 2, 4][--this.afina]!;
        this.fila.push([v, g - passo, d], [v, g + passo, d], [v, g, d - passo * 0.7], [v, g, d + passo * 0.7]);
      }
    }
    return false;
  }

  private tentar(t: readonly [number, number, number]): void {
    const [forca, angulo, desvio] = t;
    const rumo = this.rumo + desvio * GRAU, reto = Math.cos(angulo * GRAU) * forca;
    _v.set(Math.sin(rumo) * reto, Math.sin(angulo * GRAU) * forca, Math.cos(rumo) * reto);
    _p.copy(this.de);
    const { x, y, z } = _v;
    for (let idade = 0; ;) {
      for (let i = 0; i < 3; i++) voar(_p, _v, PASSO, this.caixas);
      idade += PASSO * 3;
      if (_p.y < MAR || Math.hypot(_p.x - this.de.x, _p.z - this.de.z) > this.longe + 9) return;
      if (estoura(this.kind, idade, _v)) break;
    }
    const erro = this.nota();
    if (erro >= this.erro) return;
    this.erro = erro;
    this.vel.set(x, y, z);
    this.melhor = t;
  }

  /** Quao longe do servico ela acabou, em metros. */
  private nota(): number {
    const { alvo, level } = this;
    const lado = Math.hypot(_p.x - alvo.x, _p.z - alvo.z);
    // Fumaca em cima do contentor nao tapa ninguem.
    if (this.kind === 'smoke') return lado + Math.abs(_p.y - alvo.y) * 1.5;
    _alvo.copy(alvo);
    if (this.kind === 'he') _alvo.y += 0.9;
    _p.y += 0.3;
    // Atras de um engradado, o estilhaco e o clarao ficam nele.
    return Math.hypot(lado, (_p.y - _alvo.y) * 0.6) + (level.hasLineOfSight(_p, _alvo) ? 0 : 4)
      // Clarao que quem jogou enxerga cega quem jogou.
      + (this.kind === 'flash' && level.hasLineOfSight(this.de, _p) ? 1.2 : 0);
  }
}
