import * as THREE from 'three';
import type { Level } from '../world/Level';
import type { Enemy } from '../enemies/Enemy';
import { BANDEIRA } from './icones';

/** Lado do radar em `em` do HUD: acompanha o tamanho da tela (ver hud.css). */
const LADO_EM = 14;
const RAIO_MUNDO = 30;     // metros visiveis do centro ate' a borda
/** Abertura do cone de visao desenhado a` frente do jogador, em radianos. */
const CONE = 1.25;

/** Cores da carta: aco escuro onde ha' muro, chao mais claro, contorno de cal. */
const COR = {
  fora: 'rgba(14, 26, 36, 0.86)',
  chao: 'rgba(92, 120, 135, 0.92)',
  cal: '#f3efe6',
  casco: '#12202b',
  inimigo: '#ff4a2e',
  item: '#f7bd17',
};

export interface RadarDot {
  x: number;
  z: number;
  cor: string;
  tipo: 'aliado' | 'inimigo' | 'carga';
  /** Pra onde ele olha: vira a ponta do marcador. */
  yaw?: number;
}
/** Bandeira de area, desenhada sempre de pe' e presa na borda quando longe. */
export interface RadarMark { x: number; z: number; area: 'A' | 'B' }
interface Zona { minX: number; maxX: number; minZ: number; maxZ: number }

/**
 * O radar: uma carta nautica do mapa, que gira em volta de voce.
 *
 * A planta do nivel nao muda durante a partida, entao ela e' desenhada UMA vez
 * num canvas de apoio e depois so' rotacionada e transladada. Redesenhar
 * cem caixas por quadro seria desperdicio.
 */
export class Minimap {
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private plan!: HTMLCanvasElement;
  private lado = 224;
  /** Pixels do canvas por `em` do HUD: tudo aqui se mede nele. */
  private em = 16;
  /** Pixels do canvas de planta por metro do mundo. */
  private planScale = 6;
  private planOffset = 0;
  private marks: RadarMark[] = [];
  private zones: Zona[] = [];
  private bandeiras = new Map<string, HTMLImageElement>();

  constructor(private level: Level, slot: HTMLElement) {
    slot.prepend(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d indisponivel');
    this.ctx = ctx;
    for (const [area, svg] of Object.entries(BANDEIRA)) {
      const img = new Image();
      img.src = 'data:image/svg+xml,' + encodeURIComponent(
        svg.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" '));
      this.bandeiras.set(area, img);
    }
    this.onResize();
    this.rebuild();
  }

  /** Redesenha a planta depois de trocar o layout do nivel. */
  rebuild(marks: RadarMark[] = [], zones: Zona[] = []): void {
    this.marks = marks;
    this.zones = zones;
    this.plan = this.buildPlan();
  }

  /** Desenha a planta do nivel vista de cima, uma unica vez por layout. */
  private buildPlan(): HTMLCanvasElement {
    const { halfX, halfZ } = this.level;
    this.planOffset = Math.max(halfX, halfZ) + 3;
    const s = this.planScale;
    const px = Math.ceil(this.planOffset * 2 * s);
    const plan = document.createElement('canvas');
    plan.width = plan.height = px;
    const g = plan.getContext('2d');
    if (!g) return plan;
    const X = (v: number): number => (v + this.planOffset) * s;

    g.fillStyle = COR.chao;
    g.fillRect(X(-halfX), X(-halfZ), halfX * 2 * s, halfZ * 2 * s);

    // Areas de carga: hachura, como zona restrita numa carta de verdade.
    for (const z of this.zones) {
      g.save();
      g.beginPath();
      g.rect(X(z.minX), X(z.minZ), (z.maxX - z.minX) * s, (z.maxZ - z.minZ) * s);
      g.fillStyle = 'rgba(234, 75, 44, 0.3)';
      g.fill();
      g.clip();
      g.strokeStyle = 'rgba(255, 176, 150, 0.5)';
      g.lineWidth = 2;
      for (let k = X(z.minX) - (z.maxZ - z.minZ) * s; k < X(z.maxX); k += 11) {
        g.beginPath();
        g.moveTo(k, X(z.maxZ));
        g.lineTo(k + (z.maxZ - z.minZ) * s, X(z.minZ));
        g.stroke();
      }
      g.restore();
    }

    // Duas passadas: primeiro todos os contornos, depois todos os miolos. Com
    // contorno e miolo juntos, dois blocos encostados ganham um risco entre
    // eles, e um muro continuo parece uma fileira de caixas.
    const caixas = this.level.colliders
      .filter((b) => b.max.y > 0.05 && b.max.y - b.min.y >= 0.4 && b.min.y < 2.5)
      .sort((a, b) => a.max.y - b.max.y);
    for (const contorno of [true, false]) {
      for (const b of caixas) {
        const alto = b.max.y >= 2;
        const folga = contorno ? 1.5 : 0;
        g.fillStyle = contorno
          ? (alto ? 'rgba(243, 239, 230, 0.8)' : 'rgba(18, 32, 43, 0.75)')
          : (alto ? '#1a2c39' : '#7f98a2');
        g.fillRect(X(b.min.x) - folga, X(b.min.z) - folga,
          (b.max.x - b.min.x) * s + folga * 2, (b.max.z - b.min.z) * s + folga * 2);
      }
    }
    return plan;
  }

  update(
    centro: THREE.Vector3,
    yaw: number,
    enemies: readonly Enemy[],
    items: readonly THREE.Vector3[],
    dots: readonly RadarDot[] = [],
  ): void {
    const c = this.ctx;
    const s = this.lado;
    const m = s / 2;
    const em = this.em;
    const raio = m - em * 0.25;
    const escala = raio / RAIO_MUNDO;

    c.clearRect(0, 0, s, s);
    c.save();
    c.beginPath();
    c.arc(m, m, raio, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = COR.fora;
    c.fillRect(0, 0, s, s);

    // Voce no centro, olhando pra cima: gira o mundo, nao o icone.
    c.save();
    c.translate(m, m);
    c.rotate(yaw);
    c.scale(escala / this.planScale, escala / this.planScale);
    c.translate(-(centro.x + this.planOffset) * this.planScale, -(centro.z + this.planOffset) * this.planScale);
    c.drawImage(this.plan, 0, 0);
    c.restore();

    // O que esta' na sua frente: metade da utilidade de um radar que gira.
    const luz = c.createRadialGradient(m, m, 0, m, m, raio);
    luz.addColorStop(0, 'rgba(243, 239, 230, 0.34)');
    luz.addColorStop(1, 'rgba(243, 239, 230, 0)');
    c.fillStyle = luz;
    c.beginPath();
    c.moveTo(m, m);
    c.arc(m, m, raio, -Math.PI / 2 - CONE / 2, -Math.PI / 2 + CONE / 2);
    c.fill();
    c.restore();

    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    /** Mundo -> canvas, preso na borda quando sai do raio (`fora` diz se saiu). */
    const ponto = (wx: number, wz: number, folga: number): { x: number; y: number; fora: boolean } => {
      const dx = wx - centro.x;
      const dz = wz - centro.z;
      let x = (dx * cos - dz * sin) * escala;
      let y = (dx * sin + dz * cos) * escala;
      const d = Math.hypot(x, y);
      const max = raio - folga;
      const fora = d > max;
      if (fora) { x *= max / d; y *= max / d; }
      return { x: m + x, y: m + y, fora };
    };

    for (const a of this.marks) {
      const p = ponto(a.x, a.z, em * 1.05);
      const img = this.bandeiras.get(a.area);
      const t = em * (p.fora ? 1.25 : 1.7);
      if (img?.complete) c.drawImage(img, p.x - t / 2, p.y - t / 2, t, t);
    }

    for (const it of items) {
      const p = ponto(it.x, it.z, em * 0.3);
      if (!p.fora) this.losango(p.x, p.y, em * 0.3, COR.item);
    }
    // Primeiro os aliados, por cima os inimigos e a carga: o urgente nunca some.
    for (const tipo of ['aliado', 'inimigo', 'carga'] as const) {
      for (const d of dots) {
        if (d.tipo !== tipo) continue;
        const p = ponto(d.x, d.z, em * 0.6);
        if (tipo === 'carga') this.losango(p.x, p.y, em * 0.52, d.cor);
        else if (!p.fora || tipo === 'inimigo') this.boneco(p.x, p.y, em * 0.4, d.cor, d.yaw === undefined ? null : yaw - d.yaw);
      }
    }
    for (const e of enemies) {
      if (!e.isAlive) continue;
      const p = ponto(e.position.x, e.position.z, em * 0.5);
      if (!p.fora) this.boneco(p.x, p.y, em * (e.def.kind === 'brute' ? 0.5 : 0.36), COR.inimigo, null);
    }

    // ---- voce ----
    c.beginPath();
    c.moveTo(m, m - em * 0.72);
    c.lineTo(m + em * 0.52, m + em * 0.56);
    c.lineTo(m, m + em * 0.28);
    c.lineTo(m - em * 0.52, m + em * 0.56);
    c.closePath();
    c.lineJoin = 'round';
    c.lineWidth = em * 0.26;
    c.strokeStyle = COR.casco;
    c.stroke();
    c.fillStyle = COR.cal;
    c.fill();

    // ---- aro, com o norte ----
    c.beginPath();
    c.arc(m, m, raio, 0, Math.PI * 2);
    c.lineWidth = em * 0.16;
    c.strokeStyle = 'rgba(243, 239, 230, 0.85)';
    c.stroke();
    c.save();
    c.translate(m, m);
    c.rotate(yaw);
    c.translate(0, -raio);
    c.beginPath();
    c.arc(0, 0, em * 0.5, 0, Math.PI * 2);
    c.fillStyle = COR.casco;
    c.fill();
    c.rotate(-yaw);
    c.font = `800 ${em * 0.82}px Anybody, sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = COR.cal;
    c.fillText('N', 0, em * 0.04);
    c.restore();
  }

  private boneco(x: number, y: number, r: number, cor: string, giro: number | null): void {
    const c = this.ctx;
    c.save();
    c.translate(x, y);
    if (giro !== null) c.rotate(giro);
    c.beginPath();
    if (giro === null) c.arc(0, 0, r, 0, Math.PI * 2);
    else {
      // Gota: o corpo redondo com a ponta pra onde ele olha.
      c.arc(0, 0, r, Math.PI * -0.12, Math.PI * 1.12);
      c.lineTo(0, -r * 1.85);
      c.closePath();
    }
    c.lineWidth = r * 0.75;
    c.lineJoin = 'round';
    c.strokeStyle = COR.casco;
    c.stroke();
    c.fillStyle = cor;
    c.fill();
    c.restore();
  }

  private losango(x: number, y: number, r: number, cor: string): void {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(x, y - r);
    c.lineTo(x + r, y);
    c.lineTo(x, y + r);
    c.lineTo(x - r, y);
    c.closePath();
    c.lineWidth = r * 0.6;
    c.lineJoin = 'round';
    c.strokeStyle = COR.casco;
    c.stroke();
    c.fillStyle = cor;
    c.fill();
  }

  /**
   * O tamanho sai do `font-size` do HUD, e nao de `clientWidth`: escondido (no
   * menu), o canvas mede zero, e era assim que o radar nascia vazio.
   */
  onResize(): void {
    const dpr = Math.min(window.devicePixelRatio, 2);
    const em = parseFloat(getComputedStyle(this.canvas.closest('#hud') ?? document.body).fontSize) || 16;
    this.em = em * dpr;
    this.lado = Math.round(LADO_EM * this.em);
    if (this.canvas.width === this.lado) return;
    this.canvas.width = this.canvas.height = this.lado;
  }
}
