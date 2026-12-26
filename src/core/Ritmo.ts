import { clamp } from './math';

/**
 * Camera lenta: o tempo do JOGO anda mais devagar por um instante e volta sozinho.
 *
 * Mira, teclado e telas seguem no relogio de verdade, entao segurar o tempo nao segura a
 * mao de quem joga.
 */
export class Ritmo {
  private resta = 0;
  private dura = 1;
  private fundo = 1;
  /** Quanto o jogo andou por segundo real no ultimo quadro. */
  escala = 1;

  /** Cai a `fundo` na hora, segura, e volta ao normal no fim dos `dura` segundos. */
  frear({ fundo, dura }: { fundo: number; dura: number }): void {
    // Um freio mais fraco nao corta o que ja' esta' valendo.
    if (this.resta > 0 && this.fundo < fundo) return;
    this.fundo = fundo;
    this.dura = this.resta = dura;
  }

  soltar(): void { this.resta = 0; this.escala = 1; }
  get lento(): boolean { return this.resta > 0; }

  /** Quanto o jogo anda por segundo real. Uma vez por quadro. */
  passo(dt: number): number {
    if (this.resta <= 0) return this.escala = 1;
    this.resta -= dt;
    const k = clamp(this.resta / (this.dura * 0.45), 0, 1);
    return this.escala = 1 - (1 - this.fundo) * k * k * (3 - 2 * k);
  }
}
