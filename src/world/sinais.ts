import * as THREE from 'three';
import type { Recorte } from './Obra';
import { sorteador } from './Obra';
import { pt } from '../ui/texto';

/**
 * Tudo que e' PINTADO no mapa — letra de area, faixa, nome do navio, numero de
 * galpao, cartaz, mancha de oleo — numa folha so'. Uma textura e um material:
 * a sinalizacao inteira do estaleiro sai numa chamada de desenho.
 *
 * O que e' de uma cor so' vai em branco, e quem tinge e' a cor do vertice: a
 * mesma faixa serve de linha amarela no patio e branca no cais.
 *
 * Nomes e marcas sao inventados. Nada aqui copia empresa, navio ou jogo real.
 */
const LARGURA = 2048;
const FOLGA = 12;

type Pintar = (c: CanvasRenderingContext2D, w: number, h: number) => void;

const LETRA = '"Anybody", "Arial Narrow", Impact, sans-serif';

/** Escreve uma linha centrada que ocupa a largura toda da caixa. */
function escrita(c: CanvasRenderingContext2D, texto: string, x: number, y: number, w: number, h: number, largura = 'extra-expanded', peso = 900): void {
  c.font = `${peso} ${largura} ${h * 1.36}px ${LETRA}`;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  const m = c.measureText(texto);
  const k = Math.min(1, w / m.width);
  c.save();
  c.translate(x + w / 2, y + h * 0.5 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  c.scale(k, 1);
  c.fillText(texto, 0, 0);
  c.restore();
}

/** Tinta gasta: lasca, risco e pe' que passou. `k` de 0 (nova) a 1 (quase sumindo). */
function gastar(c: CanvasRenderingContext2D, w: number, h: number, k: number, semente: number): void {
  const r = sorteador(semente);
  c.save();
  c.globalCompositeOperation = 'destination-out';
  const area = (w * h) / 5000;
  for (let i = 0; i < area * 9 * k; i++) {
    c.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.75 * k})`;
    c.beginPath();
    const x = r() * w, y = r() * h, l = 1 + r() * r() * 9;
    c.moveTo(x + l, y);
    for (let a = 1; a < 6; a++) c.lineTo(x + Math.cos(a) * l * (0.4 + r() * 0.7), y + Math.sin(a) * l * (0.4 + r() * 0.7));
    c.fill();
  }
  for (let i = 0; i < area * 0.5 * k; i++) {
    c.strokeStyle = `rgba(0,0,0,${0.2 + r() * 0.5})`;
    c.lineWidth = 0.6 + r() * 1.8;
    c.beginPath();
    const x = r() * w, y = r() * h, a = r() * 6.28, l = 12 + r() * 60;
    c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    c.stroke();
  }
  c.restore();
}

function ancora(c: CanvasRenderingContext2D, x: number, y: number, h: number, traco: number): void {
  c.lineWidth = traco; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.arc(x, y + h * 0.12, h * 0.1, 0, 7); c.stroke();
  c.beginPath(); c.moveTo(x, y + h * 0.22); c.lineTo(x, y + h * 0.94);
  c.moveTo(x - h * 0.24, y + h * 0.36); c.lineTo(x + h * 0.24, y + h * 0.36); c.stroke();
  c.beginPath(); c.arc(x, y + h * 0.52, h * 0.42, 0.18, Math.PI - 0.18); c.stroke();
  for (const l of [-1, 1]) {
    c.beginPath(); c.moveTo(x + l * h * 0.5, y + h * 0.5); c.lineTo(x + l * h * 0.41, y + h * 0.66); c.lineTo(x + l * h * 0.3, y + h * 0.52); c.closePath(); c.fill();
  }
}

/** Mancha macia feita de bolhas somadas: umidade, fuligem. */
function mancha(c: CanvasRenderingContext2D, w: number, h: number, cor: string, semente: number, forca: number): void {
  const r = sorteador(semente);
  for (let i = 0; i < 46; i++) {
    const a = r() * 6.28, d = r() * r() * 0.34, raio = (0.05 + r() * 0.16) * w;
    const x = w / 2 + Math.cos(a) * d * w, y = h / 2 + Math.sin(a) * d * h;
    const g = c.createRadialGradient(x, y, 0, x, y, raio);
    g.addColorStop(0, `rgba(${cor},${forca})`); g.addColorStop(0.6, `rgba(${cor},${forca * 0.5})`); g.addColorStop(1, `rgba(${cor},0)`);
    c.fillStyle = g;
    c.fillRect(x - raio, y - raio, raio * 2, raio * 2);
  }
}

/** Poca de oleo seca, de borda viva e com respingos. Macia como a umidade, ela lia como sombra de nada. */
function poca(c: CanvasRenderingContext2D, w: number, h: number, semente: number): void {
  const r = sorteador(semente);
  c.beginPath();
  for (let i = 0; i < 44; i++) {
    const gota = i > 13, a = r() * 6.28, d = gota ? 0.16 + r() * 0.3 : r() * 0.17, raio = (gota ? 0.004 + r() * r() * 0.022 : 0.05 + r() * 0.09) * w;
    const x = w / 2 + Math.cos(a) * d * w, y = h / 2 + Math.sin(a) * d * h * 0.8;
    c.moveTo(x + raio, y); c.arc(x, y, raio, 0, 6.3);
  }
  c.fillStyle = 'rgba(26,22,18,0.42)'; c.fill();
  // Onde ela foi mais funda seca mais escura.
  c.globalCompositeOperation = 'source-atop';
  mancha(c, w, h, '14,12,10', semente + 1, 0.045);
  c.globalCompositeOperation = 'source-over';
}

function placa(c: CanvasRenderingContext2D, w: number, h: number, fundo: string, texto: string): void {
  c.fillStyle = fundo; c.fillRect(0, 0, w, h);
  c.strokeStyle = texto; c.lineWidth = h * 0.045; c.strokeRect(h * 0.07, h * 0.07, w - h * 0.14, h - h * 0.14);
  c.fillStyle = texto; c.strokeStyle = texto;
}

function flecha(c: CanvasRenderingContext2D, x: number, y: number, l: number, lado: number): void {
  c.beginPath();
  c.moveTo(x + lado * l * 0.5, y); c.lineTo(x + lado * l * 0.02, y - l * 0.42); c.lineTo(x + lado * l * 0.02, y - l * 0.16);
  c.lineTo(x - lado * l * 0.5, y - l * 0.16); c.lineTo(x - lado * l * 0.5, y + l * 0.16); c.lineTo(x + lado * l * 0.02, y + l * 0.16);
  c.lineTo(x + lado * l * 0.02, y + l * 0.42); c.closePath(); c.fill();
}

const branco: string = '#ffffff';

/** nome -> [largura, altura, desenho]. */
const FOLHA: Record<string, [number, number, Pintar]> = {
  A: [420, 420, (c, w, h) => { c.fillStyle = branco; escrita(c, 'A', 20, 20, w - 40, h - 40); gastar(c, w, h, 0.55, 3); }],
  B: [420, 420, (c, w, h) => { c.fillStyle = branco; escrita(c, 'B', 20, 20, w - 40, h - 40); gastar(c, w, h, 0.55, 4); }],
  zebra: [512, 64, (c, w, h) => {
    c.fillStyle = branco; c.fillRect(0, 0, w, h);
    c.fillStyle = '#191714';
    for (let i = -2; i < 9; i++) { c.beginPath(); const x = i * 64; c.moveTo(x, h); c.lineTo(x + 32, h); c.lineTo(x + 32 + h, 0); c.lineTo(x + h, 0); c.fill(); }
    gastar(c, w, h, 0.4, 5);
  }],
  linha: [512, 40, (c, w, h) => { c.fillStyle = branco; c.fillRect(0, 0, w, h); gastar(c, w, h, 0.7, 6); }],
  seta: [256, 256, (c, w, h) => { c.fillStyle = branco; flecha(c, w / 2, h / 2, w * 0.86, 1); gastar(c, w, h, 0.6, 7); }],
  grelha: [512, 72, (c, w, h) => {
    c.fillStyle = '#4a4641'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#0c0b0a';
    for (let x = 6; x < w; x += 16) c.fillRect(x, 10, 9, h - 20);
    c.fillStyle = 'rgba(255,240,210,0.14)'; c.fillRect(0, 0, w, 3);
  }],
  bueiro: [200, 200, (c, w, h) => {
    c.fillStyle = '#3f3b37'; c.beginPath(); c.arc(w / 2, h / 2, w * 0.48, 0, 7); c.fill();
    c.strokeStyle = '#1b1917'; c.lineWidth = 5; c.beginPath(); c.arc(w / 2, h / 2, w * 0.42, 0, 7); c.stroke();
    c.fillStyle = '#5c5751';
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y < 18) c.fillRect(w / 2 + x * 17 - 5, h / 2 + y * 17 - 5, 10, 10);
  }],
  oleo: [300, 300, (c, w, h) => poca(c, w, h, 8)],
  umido: [300, 300, (c, w, h) => mancha(c, w, h, '40,34,26', 19, 0.09)],
  navio: [1240, 170, (c, w, h) => { c.fillStyle = branco; escrita(c, 'ALBATROZ', 10, 8, w - 20, h - 16); gastar(c, w, h, 0.12, 10); }],
  estaleiro: [1240, 300, (c, w, h) => {
    c.fillStyle = branco; c.strokeStyle = branco;
    ancora(c, 135, 18, h - 40, 26);
    escrita(c, pt('MARE\' ALTA'), 300, 16, w - 320, h * 0.54);
    escrita(c, 'ESTALEIRO E REPAROS NAVAIS', 300, h * 0.7, w - 320, h * 0.19, 'semi-expanded', 700);
    gastar(c, w, h, 0.62, 11);
  }],
  calado: [90, 620, (c, w, h) => {
    c.fillStyle = branco;
    for (let i = 0; i < 6; i++) { escrita(c, String(8 - i), 8, 14 + i * 104, w - 16, 58, 'normal', 800); c.fillRect(8, 90 + i * 104, w - 16, 10); }
    gastar(c, w, h, 0.25, 12);
  }],
  um: [220, 300, (c, w, h) => { c.fillStyle = branco; escrita(c, '1', 10, 14, w - 20, h - 28); gastar(c, w, h, 0.45, 13); }],
  dois: [260, 300, (c, w, h) => { c.fillStyle = branco; escrita(c, '2', 10, 14, w - 20, h - 28); gastar(c, w, h, 0.45, 14); }],
  tres: [260, 300, (c, w, h) => { c.fillStyle = branco; escrita(c, '3', 10, 14, w - 20, h - 28); gastar(c, w, h, 0.45, 15); }],
  irA: [300, 150, (c, w, h) => { placa(c, w, h, '#1f5fb4', '#f3efe4'); escrita(c, 'A', 158, 24, 118, h - 48); flecha(c, 88, h / 2, 100, -1); gastar(c, w, h, 0.08, 16); }],
  irB: [300, 150, (c, w, h) => { placa(c, w, h, '#c9321f', '#f3efe4'); escrita(c, 'B', 24, 24, 118, h - 48); flecha(c, 212, h / 2, 100, 1); gastar(c, w, h, 0.08, 17); }],
  alfa: [330, 250, (c, w, h) => {
    c.fillStyle = '#efe9dc'; c.fillRect(0, 0, w * 0.45, h);
    c.fillStyle = '#1f5fb4'; c.beginPath(); c.moveTo(w * 0.45, 0); c.lineTo(w, 0); c.lineTo(w * 0.78, h / 2); c.lineTo(w, h); c.lineTo(w * 0.45, h); c.fill();
    gastar(c, w, h, 0.3, 20);
  }],
  bravo: [330, 250, (c, w, h) => {
    c.fillStyle = '#c9321f'; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w * 0.78, h / 2); c.lineTo(w, h); c.lineTo(0, h); c.fill();
    gastar(c, w, h, 0.3, 21);
  }],
  mangue: [520, 130, (c, w, h) => {
    c.fillStyle = branco;
    c.beginPath(); c.arc(64, h / 2, 50, 0, 7); c.fill();
    c.globalCompositeOperation = 'destination-out'; c.lineWidth = 11; c.strokeStyle = '#000';
    for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(20, h / 2 + 6 + i * 26); c.bezierCurveTo(45, h / 2 - 18 + i * 26, 80, h / 2 + 30 + i * 26, 110, h / 2 + 2 + i * 26); c.stroke(); }
    c.globalCompositeOperation = 'source-over';
    escrita(c, 'MANGUE', 132, 26, w - 146, h - 52); gastar(c, w, h, 0.2, 22);
  }],
  sulmar: [520, 130, (c, w, h) => { c.fillStyle = branco; escrita(c, 'SULMAR', 60, 22, w - 70, h - 44, 'expanded'); for (let i = 0; i < 3; i++) c.fillRect(8 + i * 14, 24 + i * 8, 9, h - 48 - i * 16); gastar(c, w, h, 0.2, 23); }],
  ilha: [520, 130, (c, w, h) => {
    c.fillStyle = branco;
    c.beginPath(); c.moveTo(8, h - 26); c.lineTo(58, 26); c.lineTo(84, 60); c.lineTo(100, 44); c.lineTo(132, h - 26); c.fill();
    escrita(c, pt('TRES ILHAS'), 148, 34, w - 158, h - 68); gastar(c, w, h, 0.2, 24);
  }],
  codigo: [300, 96, (c, w) => { c.fillStyle = branco; escrita(c, 'MRTU 402817', 4, 6, w - 8, 36, 'normal', 700); escrita(c, 'MAX 30.480 KG', 4, 56, w * 0.7, 28, 'normal', 600); }],
  carga40: [620, 110, (c, w, h) => { c.fillStyle = branco; escrita(c, pt('MAXIMO 40 T'), 10, 10, w - 20, h - 20); gastar(c, w, h, 0.15, 25); }],
  capacete: [170, 230, (c, w, h) => {
    c.fillStyle = '#f1ece0'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#1f5fb4'; c.beginPath(); c.arc(w / 2, 86, 66, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(w / 2, 92, 38, Math.PI, 0); c.fill(); c.fillRect(w / 2 - 50, 92, 100, 11);
    c.fillStyle = '#1b2830'; escrita(c, 'USE', 20, 168, w - 40, 20, 'normal', 800); escrita(c, 'CAPACETE', 12, 194, w - 24, 22, 'normal', 800);
    gastar(c, w, h, 0.12, 26);
  }],
  perigo: [230, 210, (c, w, h) => {
    c.fillStyle = '#f2b705'; c.beginPath(); c.moveTo(w / 2, 4); c.lineTo(w - 4, h - 6); c.lineTo(4, h - 6); c.fill();
    c.strokeStyle = '#1b1712'; c.lineWidth = 11; c.lineJoin = 'round'; c.beginPath(); c.moveTo(w / 2, 24); c.lineTo(w - 26, h - 18); c.lineTo(26, h - 18); c.closePath(); c.stroke();
    c.fillStyle = '#1b1712'; c.beginPath(); c.moveTo(124, 62); c.lineTo(86, 130); c.lineTo(112, 130); c.lineTo(100, 178); c.lineTo(144, 108); c.lineTo(117, 108); c.fill();
  }],
  regata: [200, 280, (c, w, h) => {
    c.fillStyle = '#e8dcc0'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#d9542b'; c.beginPath(); c.arc(w * 0.64, 86, 46, 0, 7); c.fill();
    c.fillStyle = '#17495f'; c.fillRect(0, 168, w, h - 168);
    c.fillStyle = '#f6efe0'; c.beginPath(); c.moveTo(86, 34); c.lineTo(86, 176); c.lineTo(22, 176); c.fill(); c.beginPath(); c.moveTo(96, 58); c.lineTo(150, 176); c.lineTo(96, 176); c.fill();
    escrita(c, 'REGATA', 14, 198, w - 28, 32); escrita(c, 'DOMINGO NO CAIS', 14, 244, w - 28, 16, 'normal', 700);
    gastar(c, w, h, 0.3, 27);
  }],
  forro: [200, 280, (c, w, h) => {
    c.fillStyle = '#f0b429'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#7a1f2b';
    for (let i = 0; i < 7; i++) { c.beginPath(); c.moveTo(i * 30, 0); c.lineTo(i * 30 + 26, 0); c.lineTo(i * 30 + 13, 30); c.fill(); }
    escrita(c, pt('FORRO\''), 14, 64, w - 28, 54); escrita(c, 'DO', 70, 132, 60, 24, 'normal', 800); escrita(c, pt('GALPAO'), 14, 172, w - 28, 40);
    escrita(c, 'TODA SEXTA', 14, 238, w - 28, 18, 'normal', 700);
    gastar(c, w, h, 0.35, 28);
  }],
  cais: [520, 170, (c, w, h) => { c.fillStyle = branco; escrita(c, 'CAIS 2', 10, 12, w - 20, h - 24); gastar(c, w, h, 0.5, 29); }],
  disco: [420, 420, (c, w, h) => {
    c.strokeStyle = branco; c.lineWidth = 34; c.beginPath(); c.arc(w / 2, h / 2, w * 0.42, 0, 7); c.stroke();
    c.fillStyle = branco; c.lineWidth = 26; ancora(c, w / 2, h * 0.2, h * 0.58, 26); gastar(c, w, h, 0.6, 30);
  }],
  campo: [760, 88, (c, w, h) => { c.fillStyle = branco; escrita(c, 'CAMPO DE TIRO', 6, 6, w - 12, h - 12, 'expanded'); gastar(c, w, h, 0.12, 31); }],
  dez: [240, 120, (c, w, h) => { c.fillStyle = branco; escrita(c, '10 M', 6, 8, w - 12, h - 16); gastar(c, w, h, 0.45, 32); }],
  vinte: [240, 120, (c, w, h) => { c.fillStyle = branco; escrita(c, '20 M', 6, 8, w - 12, h - 16); gastar(c, w, h, 0.45, 33); }],
  alvo: [420, 420, (c, w, h) => {
    // Um metro vale 161 px: os aneis ficam a 35, 80 e 125 cm do centro.
    c.strokeStyle = branco;
    for (const [m, l] of [[0.35, 9], [0.8, 9], [1.25, 9]] as const) { c.lineWidth = l; c.beginPath(); c.arc(w / 2, h / 2, (m / 2.6) * w, 0, 7); c.stroke(); }
    c.fillStyle = branco; c.beginPath(); c.arc(w / 2, h / 2, 9, 0, 7); c.fill();
    c.lineWidth = 4;
    for (let i = 0; i < 4; i++) { const g = (i * Math.PI) / 2; c.beginPath(); c.moveTo(w / 2 + Math.cos(g) * 26, h / 2 + Math.sin(g) * 26); c.lineTo(w / 2 + Math.cos(g) * 205, h / 2 + Math.sin(g) * 205); c.stroke(); }
    gastar(c, w, h, 0.18, 34);
  }],
  chapado: [32, 32, (c, w, h) => { c.fillStyle = branco; c.fillRect(0, 0, w, h); }],
};

export type NomeDoSinal = keyof typeof FOLHA & string;

export class Sinais {
  readonly textura: THREE.CanvasTexture;
  private readonly recortes = new Map<string, Recorte>();

  constructor(anisotropia: number) {
    // Prateleiras: do mais alto pro mais baixo, da esquerda pra direita. A altura
    // da folha e' a que sobrar disso: sinal novo so' a faz crescer.
    const lugares: [string, number, number][] = [];
    let x = 0, y = 0, linha = 0;
    for (const [nome, [w, h]] of Object.entries(FOLHA).sort((a, b) => b[1][1] - a[1][1])) {
      if (x + w + FOLGA > LARGURA) { x = 0; y += linha + FOLGA; linha = 0; }
      linha = Math.max(linha, h);
      lugares.push([nome, x, y]);
      x += w + FOLGA;
    }
    const altura = Math.ceil((y + linha) / 64) * 64;
    const canvas = document.createElement('canvas');
    canvas.width = LARGURA;
    canvas.height = altura;
    const c = canvas.getContext('2d')!;
    for (const [nome, px, py] of lugares) {
      const [w, h, pintar] = FOLHA[nome]!;
      // Cada desenho nasce num canvas proprio: o que apaga (tinta gasta) nao
      // pode comer o vizinho.
      const um = document.createElement('canvas');
      um.width = w; um.height = h;
      const u = um.getContext('2d')!;
      // Transparente BRANCO: com o fundo preto do canvas, a borda de toda letra
      // saia escura quando a textura encolhe ao longe.
      u.fillStyle = 'rgba(255,255,255,0.004)';
      u.fillRect(0, 0, w, h);
      pintar(u, w, h);
      c.drawImage(um, px, py);
      this.recortes.set(nome, [px / LARGURA, 1 - (py + h) / altura, w / LARGURA, h / altura]);
    }
    this.textura = new THREE.CanvasTexture(canvas);
    this.textura.colorSpace = THREE.SRGBColorSpace;
    this.textura.anisotropy = anisotropia;
  }

  /** Recorte de um sinal. Com `k`, so' o comeco dele: faixa curta sem esticar. */
  de(nome: string, k = 1): Recorte {
    const r = this.recortes.get(nome);
    if (!r) throw new Error(`sinal desconhecido: ${nome}`);
    return k === 1 ? r : [r[0], r[1], r[2] * k, r[3]];
  }

  dispose(): void { this.textura.dispose(); }
}
