import * as THREE from 'three';
import { clamp } from '../core/math';
import { WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from '../weapons/WeaponDefs';

/**
 * Onde cada um esta' e o que esta' fazendo, em 18 bytes, e como tocar isso de volta liso.
 *
 * A rede entrega fotos: trinta por segundo, cada uma com um atraso um pouco diferente. Desenhar
 * a ultima que chegou da' um corpo que anda aos trancos. Por isso o que se ve' de longe e' sempre
 * um tico no PASSADO (`RelogioDaTela`), entre duas fotos que ja' chegaram (`Rastro`).
 */

/** O que cabe em sim ou nao. */
export const MARCA = {
  vivo: 1, silencio: 2, chao: 4, recarrega: 8, usa: 16, capacete: 32, kit: 64,
} as const;

export interface Pose {
  x: number; y: number; z: number;
  /** Pra onde a ARMA aponta: mira mais recuo. */
  yaw: number; pitch: number;
  /** 0 em pe', 1 agachado. */
  agacha: number;
  /** O gesto do arremesso (ver `PoseDaFigura.lance`). */
  lance: number;
  arma: number; pente: number;
  vida: number; colete: number;
  marcas: number;
}

export const poseVazia = (): Pose => ({
  x: 0, y: 0, z: 0, yaw: 0, pitch: 0, agacha: 0, lance: 0, arma: 0, pente: 0, vida: 0, colete: 0, marcas: 0,
});

export const TAM_POSE = 18;
const VOLTA = Math.PI * 2;
const i16 = (v: number): number => clamp(Math.round(v), -32768, 32767);
const u8 = (v: number): number => clamp(Math.round(v), 0, 255);

export function escreverPose(b: DataView, em: number, p: Pose): number {
  b.setUint16(em, p.marcas);
  b.setInt16(em + 2, i16(p.x * 256));
  b.setInt16(em + 4, i16(p.y * 256));
  b.setInt16(em + 6, i16(p.z * 256));
  b.setUint16(em + 8, Math.round((((p.yaw % VOLTA) + VOLTA) % VOLTA) / VOLTA * 65536) & 65535);
  b.setInt16(em + 10, i16(p.pitch * 20000));
  b.setUint8(em + 12, u8(p.agacha * 255));
  b.setUint8(em + 13, u8(p.lance * 127));
  b.setUint8(em + 14, u8(p.arma));
  b.setUint8(em + 15, u8(p.pente));
  b.setUint8(em + 16, u8(Math.ceil(p.vida)));
  b.setUint8(em + 17, u8(Math.ceil(p.colete)));
  return em + TAM_POSE;
}

export function lerPose(b: DataView, em: number, p: Pose): number {
  p.marcas = b.getUint16(em);
  p.x = b.getInt16(em + 2) / 256;
  p.y = b.getInt16(em + 4) / 256;
  p.z = b.getInt16(em + 6) / 256;
  p.yaw = b.getUint16(em + 8) / 65536 * VOLTA;
  p.pitch = b.getInt16(em + 10) / 20000;
  p.agacha = b.getUint8(em + 12) / 255;
  p.lance = b.getUint8(em + 13) / 127;
  p.arma = Math.min(b.getUint8(em + 14), WEAPON_ORDER.length - 1);
  p.pente = b.getUint8(em + 15);
  p.vida = b.getUint8(em + 16);
  p.colete = b.getUint8(em + 17);
  return em + TAM_POSE;
}

export const numeroDaArma = (id: WeaponId): number => WEAPON_ORDER.indexOf(id);
export const armaDoNumero = (n: number): WeaponId | null => WEAPON_ORDER[n] ?? null;

/** O que muda todo quadro e nao e' corpo de ninguem. */
export interface Relogios {
  rodada: number;
  fase: number;
  /** Quanto falta (s) da fase, da loja e da carga armada. */
  tempo: number; compra: number; carga: number;
  /** Quem esta' com a mao na carga (-1: ninguem) e ha' quanto tempo. */
  mao: number; feito: number;
  /** Um bit por inimigo que o time enxerga agora. */
  vistos: number;
}
export const relogiosVazios = (): Relogios => ({ rodada: 0, fase: 0, tempo: 0, compra: 0, carga: 0, mao: -1, feito: 0, vistos: 0 });
export const TAM_RELOGIOS = 18;

export function escreverRelogios(b: DataView, em: number, r: Relogios): number {
  b.setUint8(em, r.rodada & 255);
  b.setUint8(em + 1, r.fase);
  b.setFloat32(em + 2, r.tempo);
  b.setFloat32(em + 6, r.compra);
  b.setInt16(em + 10, i16(r.carga * 500));
  b.setInt8(em + 12, r.mao);
  b.setUint8(em + 13, u8(r.feito * 20));
  b.setUint16(em + 14, r.vistos);
  b.setUint16(em + 16, 0);
  return em + TAM_RELOGIOS;
}

export function lerRelogios(b: DataView, em: number, r: Relogios): number {
  r.rodada = b.getUint8(em);
  r.fase = b.getUint8(em + 1);
  r.tempo = b.getFloat32(em + 2);
  r.compra = b.getFloat32(em + 6);
  r.carga = b.getInt16(em + 10) / 500;
  r.mao = b.getInt8(em + 12);
  r.feito = b.getUint8(em + 13) / 20;
  r.vistos = b.getUint16(em + 14);
  return em + TAM_RELOGIOS;
}

// ---------------------------------------------------------------------------

/** O estado de um corpo comandado de longe, pronto pra desenhar (ver `Bot.remoto`). */
export class Remoto {
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  agacha = 0;
  lance = 0;
  arma: WeaponId = 'knife';
  pente = 0;
  vida = 100;
  colete = 0;
  marcas = 0;
  /** So' na dona da sala: as balas de reserva da arma na mao, que a pessoa conta. */
  reserva = 0;
  /**
   * Na dona da sala, o corpo de quem joga de longe: o que ele carrega, a vida e o colete sao
   * decididos aqui, e ele so' diz onde esta' e o que tem na mao. Numa visita vem tudo de fora.
   */
  constructor(readonly confere: boolean) {}
  tem(marca: number): boolean { return (this.marcas & marca) !== 0; }

  /** Rodada nova: ele esta' aqui, ate' a primeira foto dizer outra coisa. */
  nascer(at: THREE.Vector3, yaw: number, arma: WeaponId): void {
    this.pos.copy(at);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = this.agacha = this.lance = 0;
    this.arma = arma;
    this.pente = WEAPON_DEFS[arma].magSize;
    this.vida = 100;
    this.marcas = MARCA.vivo | MARCA.chao;
  }
}

/** Quantas fotos guardar: mais de um segundo, que e' o quanto se volta no tempo pra conferir um tiro. */
const GUARDA = 48;
/** Passou disto entre duas fotos (m), ninguem andou: nasceu noutro lugar. */
const SALTO = 5;
/** Sem foto nova, segue no mesmo passo ate' aqui (s) e para. */
const SEGUE = 0.14;

/** As ultimas fotos de um corpo. */
export class Rastro {
  private readonly fotos: { t: number; p: Pose }[] = Array.from({ length: GUARDA }, () => ({ t: -Infinity, p: poseVazia() }));
  private fim = 0;
  private quantas = 0;

  limpar(): void { this.quantas = 0; }
  get vazio(): boolean { return this.quantas === 0; }
  get ultimo(): number { return this.quantas === 0 ? -Infinity : this.foto(0).t; }

  private foto(atras: number): { t: number; p: Pose } { return this.fotos[(this.fim - 1 - atras + GUARDA * 2) % GUARDA]!; }

  /** Foto velha, que chegou depois de uma mais nova, nao entra. */
  por(t: number, p: Pose): boolean {
    if (t <= this.ultimo) return false;
    const f = this.fotos[this.fim]!;
    f.t = t;
    Object.assign(f.p, p);
    this.fim = (this.fim + 1) % GUARDA;
    this.quantas = Math.min(this.quantas + 1, GUARDA);
    return true;
  }

  /** Como ele estava em `t`. `false` sem foto nenhuma. */
  em(t: number, r: Remoto): boolean {
    if (this.quantas === 0) return false;
    let k = 0;
    while (k < this.quantas - 1 && this.foto(k).t > t) k++;
    const a = this.foto(k);
    const { p } = a;
    r.marcas = p.marcas;
    r.arma = WEAPON_ORDER[p.arma]!;
    r.pente = p.pente;
    r.vida = p.vida;
    r.colete = p.colete;
    if (k === 0) {
      // Mais novo que a ultima foto: segue no passo das duas ultimas, so' um pouco.
      r.pos.set(p.x, p.y, p.z);
      r.vel.set(0, 0, 0);
      r.yaw = p.yaw; r.pitch = p.pitch; r.agacha = p.agacha; r.lance = p.lance;
      const falta = t - a.t;
      if (this.quantas > 1 && falta < SEGUE) {
        const b = this.foto(1);
        if (this.passo(b, a, r.vel)) r.pos.addScaledVector(r.vel, Math.max(0, falta));
      }
      return true;
    }
    const b = this.foto(k - 1);
    const u = clamp((t - a.t) / Math.max(1e-4, b.t - a.t), 0, 1);
    if (t < a.t || !this.passo(a, b, r.vel)) {
      r.pos.set(p.x, p.y, p.z);
      r.vel.set(0, 0, 0);
      r.yaw = p.yaw; r.pitch = p.pitch; r.agacha = p.agacha; r.lance = p.lance;
      return true;
    }
    const q = b.p;
    r.pos.set(p.x + (q.x - p.x) * u, p.y + (q.y - p.y) * u, p.z + (q.z - p.z) * u);
    let giro = q.yaw - p.yaw;
    if (giro > Math.PI) giro -= VOLTA; else if (giro < -Math.PI) giro += VOLTA;
    r.yaw = p.yaw + giro * u;
    r.pitch = p.pitch + (q.pitch - p.pitch) * u;
    r.agacha = p.agacha + (q.agacha - p.agacha) * u;
    // O gesto que acabou volta a zero: no meio do caminho seria o braco voltando pra tras.
    r.lance = q.lance < p.lance ? q.lance : p.lance + (q.lance - p.lance) * u;
    return true;
  }

  private passo(a: { t: number; p: Pose }, b: { t: number; p: Pose }, vel: THREE.Vector3): boolean {
    const dt = Math.max(1e-3, b.t - a.t);
    vel.set(b.p.x - a.p.x, b.p.y - a.p.y, b.p.z - a.p.z);
    if (vel.lengthSq() > SALTO * SALTO) { vel.set(0, 0, 0); return false; }
    vel.divideScalar(dt);
    return true;
  }
}

// ---------------------------------------------------------------------------

/**
 * Que horas sao na tela, no relogio de quem manda as fotos.
 *
 * Cada foto traz a hora em que foi tirada. A que chegou mais RAPIDO diz a diferenca entre os dois
 * relogios (mais a viagem); as outras, quanto a rede treme. A tela fica atras do bastante pra a
 * proxima foto ja' estar aqui, e anda sempre pra frente: ajuste de relogio e' andar um tico mais
 * depressa ou mais devagar, nunca pular.
 */
export class RelogioDaTela {
  /** A menor diferenca (chegada - foto) da janela passada e da de agora. */
  private antes = Infinity;
  private menor = Infinity;
  private janela = 0;
  private treme = 0;
  private hora = 0;
  private andou = false;

  constructor(private readonly intervalo: number) {}

  zerar(): void { this.antes = this.menor = Infinity; this.andou = false; this.treme = 0; }

  chegou(foto: number, aqui: number): void {
    const dif = aqui - foto;
    if (aqui - this.janela > 5) { this.janela = aqui; this.antes = this.menor; this.menor = dif; }
    this.menor = Math.min(this.menor, dif);
    const atraso = dif - this.base;
    // Sobe na hora, desce devagar: uma foto atrasada avisa que vem mais.
    this.treme = Math.min(0.25, Math.max(atraso, this.treme * 0.985));
  }

  private get base(): number { return Math.min(this.menor, this.antes); }

  /** Quanto (s) a tela esta' atras do que ja' poderia ter chegado. */
  get atraso(): number { return clamp(this.intervalo * 1.4 + this.treme * 1.1, 0.04, 0.3); }

  /** A hora de quem manda, agora, pelo que se sabe aqui. */
  la(aqui: number): number { return this.base === Infinity ? 0 : aqui - this.base; }

  /** Uma vez por quadro. */
  andar(dt: number, aqui: number): number {
    if (this.base === Infinity) return 0;
    const alvo = this.la(aqui) - this.atraso;
    const falta = alvo - this.hora;
    if (!this.andou || Math.abs(falta) > 0.6) { this.hora = alvo; this.andou = true; } else this.hora += dt * (1 + clamp(falta * 3, -0.12, 0.12));
    return this.hora;
  }

  get agora(): number { return this.hora; }
}
