import { GATILHO } from '../config';
import type { Stats } from '../player/Stats';
import type { WeaponDef } from './WeaponDefs';

/** Ate' quanto atraso de quadro (s) ainda conta como tiro emendado no outro. */
const ATRASO = 0.06;

export type FireResult = 'fired' | 'empty' | 'cooldown' | 'reloading' | 'locked';

/**
 * Tudo que a dispersao precisa saber do corpo de quem atira.
 *
 * `move` vai de 0 (parado) a 1 (correndo): nos modos classicos ele e' quase um
 * liga-desliga, no competitivo e' continuo — e' isso que faz parar antes de
 * atirar (o "contra-strafe") valer a pena.
 */
export interface SpreadContext {
  ads: number;
  move: number;
  airborne: boolean;
  crouch: boolean;
  /** Regras do competitivo: primeiro tiro preciso, correr e atirar castiga. */
  tactical: boolean;
}

/** Multiplicadores da dispersao no competitivo — ver `TACTICAL` em config. */
export interface TacticalSpread {
  stand: number;
  move: number;
  crouch: number;
  air: number;
}

/**
 * Estado de UMA arma. Nao sabe nada sobre o mundo — quem faz o raycast e' o
 * CombatSystem. Aqui mora so' municao, cadencia, recarga e dispersao.
 */
export class Weapon {
  readonly def: WeaponDef;

  ammoInMag: number;
  reserve: number;
  unlocked: boolean;

  private cooldown = 0;
  private reloadTimer = 0;
  reloading = false;
  /** Dispersao que os tiros recentes deixaram (soma-se a` dispersao base). */
  bloom = 0;
  /** O que o tiro de agora vai somar ao `bloom`, depois de sair. */
  private abre = 0;
  /** Posicao do tiro dentro da rajada — e' ela que anda no padrao de recuo. */
  private burstIndex = 0;
  private timeSinceShot = 99;

  /** `stats` e' a MESMA referencia do jogador: melhoria aplicada vale na hora. */
  constructor(def: WeaponDef, unlocked: boolean, private stats: Stats) {
    this.def = def;
    this.ammoInMag = def.magSize;
    this.reserve = def.startReserve;
    this.unlocked = unlocked;
  }

  get shotInterval(): number { return 60 / (this.def.rpm * this.stats.fireRateMult); }
  get magSize(): number { return Math.round(this.def.magSize * this.stats.magSizeMult); }
  get reloadTime(): number { return this.def.reloadTime * this.stats.reloadMult; }
  get hasInfiniteReserve(): boolean { return this.def.reserveMax < 0; }
  get isMagEmpty(): boolean { return this.ammoInMag <= 0; }
  get isMelee(): boolean { return this.def.kind === 'melee'; }
  get isGrenade(): boolean { return this.def.kind === 'grenade'; }
  /**
   * Da' pra sacar agora? Granada sem nenhuma na mochila nao conta como arma:
   * sem isto o scroll parava numa mao vazia.
   */
  get available(): boolean {
    return this.unlocked && (!this.isGrenade || this.ammoInMag > 0);
  }
  get canReload(): boolean {
    // Faca nao tem pente e granada nao tem reserva: as duas nunca recarregam.
    if (this.def.kind !== 'gun') return false;
    return !this.reloading
      && this.ammoInMag < this.magSize
      && (this.hasInfiniteReserve || this.reserve > 0);
  }
  get reloadProgress(): number {
    return this.reloading ? 1 - this.reloadTimer / this.reloadTime : 1;
  }
  /** Quanto falta (s) pra ela poder atirar de novo. */
  get espera(): number { return Math.max(0, this.cooldown, this.reloading ? this.reloadTimer : 0); }

  /** Pente vazio e a mao ja' livre: hora de recarregar sem ninguem pedir. */
  get pedeRecarga(): boolean {
    return this.isMagEmpty && this.canReload && this.cooldown <= 0 && this.timeSinceShot > GATILHO.recarga;
  }

  /**
   * O que anda ate' com a arma guardada: cadencia, dispersao e o pe' da rajada.
   *
   * So' a arma da mao fazia isso, e a sniper que voce guardava voltava com o mesmo 1,4 s
   * de espera de quando saiu.
   */
  descansar(dt: number): void {
    // Fica ate' um quadro no negativo: e' o troco que o proximo tiro desconta.
    this.cooldown = Math.max(this.cooldown - dt, -dt);

    // Parar de atirar reinicia a rajada: o proximo tiro volta ao pe' do padrao.
    this.timeSinceShot += dt;
    if (this.timeSinceShot > this.def.burstReset) this.burstIndex = 0;
    this.bloom = Math.min(this.bloom + this.abre, this.def.spreadMax) * Math.exp(-this.def.spreadRecovery * dt);
    this.abre = 0;
  }

  update(dt: number): 'reload-finished' | null {
    this.descansar(dt);
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.finishReload();
        return 'reload-finished';
      }
    }
    return null;
  }

  tryFire(): FireResult {
    if (!this.unlocked) return 'locked';
    if (this.reloading) return 'reloading';
    if (this.cooldown > 0) return 'cooldown';
    if (this.isMelee) {
      // Golpe nao gasta nada; so' a cadencia segura.
      this.cooldown = this.shotInterval;
      return 'fired';
    }
    if (this.ammoInMag <= 0) return 'empty';

    this.ammoInMag--;
    // O quadro quase nunca cai no instante do tiro. Descontando o atraso do tiro seguinte, a
    // cadencia e' a da ficha em qualquer taxa de quadros; sem isso o fuzil de 720 por minuto
    // dava 640 a 75 fps e 700 a 144.
    const atrasou = this.timeSinceShot < this.shotInterval + ATRASO ? Math.min(0, this.cooldown) : 0;
    this.cooldown = atrasou + this.shotInterval;
    // A bala sai com a dispersao de ANTES dela. Somando aqui, o tiro carregava o proprio
    // coice: parado, com a mira no meio da cabeca a 20 m, o fuzil errava 39% dos primeiros
    // tiros e a luneta 68%.
    this.abre = this.def.spreadPerShot;
    this.timeSinceShot = 0;
    this.burstIndex++;
    return 'fired';
  }

  startReload(): boolean {
    if (!this.canReload) return false;
    this.reloading = true;
    this.reloadTimer = this.reloadTime;
    return true;
  }

  cancelReload(): void {
    this.reloading = false;
    this.reloadTimer = 0;
  }

  private finishReload(): void {
    const missing = this.magSize - this.ammoInMag;
    const taken = this.hasInfiniteReserve ? missing : Math.min(missing, this.reserve);
    this.ammoInMag += taken;
    if (!this.hasInfiniteReserve) this.reserve -= taken;
    this.reloading = false;
    this.reloadTimer = 0;
  }

  /**
   * Deslocamento de mira deste tiro.
   *
   * Nao e' ruido: o rastro e' DETERMINISTICO, com so' um tico de aleatorio por
   * cima. E' isso que permite decorar o desenho de uma arma e compensar puxando
   * o mouse ao contrario — a diferenca entre um FPS que se aprende e um que so'
   * sacode a tela.
   */
  recoilStep(): { pitch: number; yaw: number } {
    const d = this.def;
    const n = Math.max(0, this.burstIndex - 1);

    // Sobe rapido nos primeiros tiros e satura: o comeco da rajada e' o que
    // mais sobe, como numa arma de verdade.
    const ramp = 1 - Math.exp(-(n + 1) / d.recoilRamp);
    const pitch = d.recoilPitch * (0.4 + 0.6 * ramp);

    // A serpentina lateral so' entra depois dos primeiros tiros, senao a arma
    // ficaria imprecisa ja' no tiro de abertura.
    const lateral = Math.sin(n * d.recoilSway) * d.recoilYaw * Math.min(1, n / 3);
    const jitter = (Math.random() - 0.5) * d.recoilYaw * 0.3;

    return { pitch, yaw: lateral + jitter };
  }

  /** Em que ponto da rajada estamos (0 = primeiro tiro). */
  get burstShot(): number { return Math.max(0, this.burstIndex - 1); }

  /** Atrasa o proximo uso — a estocada da faca demora mais que o golpe. */
  addCooldown(seconds: number): void {
    this.cooldown = Math.max(this.cooldown, seconds);
  }

  /**
   * Dispersao efetiva agora, em radianos.
   *
   * No competitivo a conta muda de carater, nao so' de numero: a base parada
   * encolhe (o primeiro tiro vai onde a mira esta'), e o movimento passa a
   * pesar MUITO mais — correr e atirar com fuzil erra de proposito. Agachar
   * aperta, e no ar a bala vai pra qualquer lado.
   */
  currentSpread(ctx: SpreadContext, tac?: TacticalSpread): number {
    const ads = ctx.ads;
    const base = this.def.spreadHip + (this.def.spreadAds - this.def.spreadHip) * ads;
    if (ctx.tactical && tac) {
      let spread = (base * tac.stand + this.bloom * (1 - ads * 0.4)) * this.stats.spreadMult;
      spread += this.def.spreadMoving * tac.move * ctx.move * (1 - ads * 0.35);
      if (ctx.crouch) spread *= tac.crouch;
      if (ctx.airborne) spread = spread * tac.air + 0.04;
      return spread;
    }
    let spread = (base + this.bloom * (1 - ads * 0.55)) * this.stats.spreadMult;
    spread += this.def.spreadMoving * (1 - ads * 0.5) * ctx.move;
    if (ctx.airborne) spread *= 1.8;
    return spread;
  }

  /** Multiplicador de dano pela distancia. */
  damageAt(distance: number): number {
    const d = this.def;
    if (distance <= d.falloffStart) return 1;
    if (distance >= d.falloffEnd) return d.falloffMin;
    const t = (distance - d.falloffStart) / (d.falloffEnd - d.falloffStart);
    return 1 + (d.falloffMin - 1) * t;
  }

  /** Devolve parte do carregador — usado pela melhoria "catador". */
  refillFraction(fraction: number): void {
    if (fraction <= 0) return;
    this.ammoInMag = Math.min(this.magSize, this.ammoInMag + Math.ceil(this.magSize * fraction));
  }

  /** Retorna quanta municao foi realmente aceita. */
  addAmmo(amount: number): number {
    if (this.hasInfiniteReserve) return 0;
    const before = this.reserve;
    this.reserve = Math.min(this.def.reserveMax, this.reserve + amount);
    return this.reserve - before;
  }

  reset(): void {
    // Granada nao "recarrega" entre partidas: quem da' as do campo de tiro e as
    // compradas no competitivo e' o modo. Aqui ela volta vazia.
    this.ammoInMag = this.isGrenade ? 0 : this.magSize;
    this.reserve = this.def.startReserve;
    this.cooldown = 0;
    this.reloadTimer = 0;
    this.reloading = false;
    this.bloom = this.abre = 0;
    this.burstIndex = 0;
    this.timeSinceShot = 99;
  }
}
