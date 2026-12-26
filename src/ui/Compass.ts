/** Tamanho em `em` do HUD (o mesmo do `#compass` no hud.css). */
const LARGURA = 29;
const ALTURA = 1.9;
/** Quantos graus de rumo cabem na largura da faixa. */
const VAO = 150;

const PONTOS: [number, string][] = [
  [0, 'N'], [45, 'NE'], [90, 'L'], [135, 'SE'],
  [180, 'S'], [225, 'SO'], [270, 'O'], [315, 'NO'],
];

/**
 * Faixa de rumo no topo da tela: as letras rolam conforme voce gira, com o rumo
 * atual sempre no meio. Serve pra combinar com o radar e pra chamar direcao
 * ("inimigo no norte") sem precisar de texto.
 */
export class Compass {
  private canvas = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private em = 16;
  private ultimo = -999;

  constructor(slot: HTMLElement) {
    this.canvas.id = 'compass';
    slot.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('canvas 2d indisponivel');
    this.ctx = ctx;
    this.onResize();
  }

  /** `yaw` em radianos, na convencao do jogo (0 = olhando pro norte, -Z). */
  update(yaw: number): void {
    // Rumo em graus, 0..360, crescendo pra direita como numa bussola de verdade.
    let rumo = ((-yaw * 180) / Math.PI) % 360;
    if (rumo < 0) rumo += 360;
    // So' redesenha quando o rumo muda o bastante pra aparecer na tela.
    if (Math.abs(rumo - this.ultimo) < 0.25) return;
    this.ultimo = rumo;

    const c = this.ctx;
    const em = this.em;
    const L = this.canvas.width;
    const A = this.canvas.height;
    const porGrau = L / VAO;
    c.clearRect(0, 0, L, A);
    c.textAlign = 'center';
    c.textBaseline = 'alphabetic';
    c.shadowColor = 'rgba(6, 13, 18, 0.9)';
    c.shadowBlur = em * 0.35;

    // Tres voltas cobrem as bordas quando o rumo esta' perto de 0 ou 360.
    for (let volta = -1; volta <= 1; volta++) {
      for (let g = 0; g < 360; g += 15) {
        const x = L / 2 + (g + volta * 360 - rumo) * porGrau;
        if (x < 0 || x > L) continue;
        // Some nas pontas, pra faixa nao terminar cortada.
        const a = Math.min(1, (1 - Math.abs(x - L / 2) / (L / 2)) * 2.4);
        const nome = PONTOS.find(([d]) => d === g);
        c.fillStyle = `rgba(243, 239, 230, ${nome ? a : a * 0.55})`;
        if (nome) {
          c.font = `${nome[1].length === 1 ? 850 : 650} ${em * (nome[1].length === 1 ? 1.2 : 0.95)}px Anybody, sans-serif`;
          c.fillText(nome[1], x, A - em * 0.62);
        }
        const h = em * (nome ? 0.42 : 0.26);
        c.fillRect(x - em * 0.05, A - h, em * 0.1, h);
      }
    }
    c.fillStyle = '#f7bd17';
    c.beginPath();
    c.moveTo(L / 2 - em * 0.34, A);
    c.lineTo(L / 2 + em * 0.34, A);
    c.lineTo(L / 2, A - em * 0.55);
    c.fill();
    c.shadowBlur = 0;
  }

  onResize(): void {
    const dpr = Math.min(window.devicePixelRatio, 2);
    const em = parseFloat(getComputedStyle(this.canvas.closest('#hud') ?? document.body).fontSize) || 16;
    this.em = em * dpr;
    this.canvas.width = Math.round(LARGURA * this.em);
    this.canvas.height = Math.round(ALTURA * this.em);
    this.ultimo = -999;
  }
}
