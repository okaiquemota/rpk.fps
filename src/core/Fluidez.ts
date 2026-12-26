import { FLUIDEZ } from '../config';

const JANELA = 0.5;

/**
 * Resolucao que se ajusta sozinha pra segurar os 60 quadros.
 *
 * O gargalo do jogo e' por pixel, entao e' na quantidade de pixels que da' pra
 * mexer sem ninguem perder nada de jogo: uma explosao com fumaca na cara baixa
 * a nitidez por alguns segundos em vez de engasgar o mouse.
 *
 * Desce rapido e sobe devagar. Subiu e engasgou, a proxima tentativa demora o
 * dobro — senao ficaria indo e voltando na beirada pra sempre. E se encolher
 * NAO adiantou (o problema e' outro: navegador limitando a 30, processador
 * ocupado), devolve a resolucao: imagem borrada sem ganho e' so' perda.
 */
export class Fluidez {
  escala = 1;
  private tempo = 0;
  private quadros = 0;
  private ruins = 0;
  private bons = 0;
  private espera = 6;
  private desdeQueSubiu = 99;
  /** Media de antes de encolher, pra saber se encolher adiantou. */
  private antes = 0;
  private semEfeito = 0;
  private trava = 0;

  reiniciar(): void {
    this.escala = 1;
    this.tempo = this.quadros = this.ruins = this.bons = this.antes = this.semEfeito = this.trava = 0;
    this.espera = 6;
    this.desdeQueSubiu = 99;
  }

  /** Um quadro que levou `dt` segundos de verdade. Diz se a escala mudou. */
  quadro(dt: number): boolean {
    // Troca de aba, compilacao, janela arrastada: nao e' ritmo, e' soluco.
    if (dt > 0.25) { this.tempo = this.quadros = 0; return false; }
    this.tempo += dt;
    this.quadros++;
    if (this.tempo < JANELA) return false;
    const media = this.tempo / this.quadros;
    this.trava = Math.max(0, this.trava - this.tempo);
    this.desdeQueSubiu += this.tempo;
    this.tempo = this.quadros = 0;
    if (this.trava > 0) return false;

    if (media > FLUIDEZ.lento) {
      this.bons = 0;
      if (++this.ruins < 2) return false;
      this.ruins = 0;
      if (this.desdeQueSubiu < 3) this.espera = Math.min(this.espera * 2, 90);
      if (this.antes > 0) this.semEfeito = media > this.antes * 0.96 ? this.semEfeito + 1 : 0;
      this.antes = media;
      if (this.semEfeito >= 2) {
        this.escala = 1;
        this.semEfeito = this.antes = 0;
        this.trava = 45;
        return true;
      }
      if (this.escala <= FLUIDEZ.minimo) return false;
      const passo = Math.min(0.95, Math.max(0.84, Math.sqrt(FLUIDEZ.lento / media)));
      this.escala = Math.max(FLUIDEZ.minimo, this.escala * passo);
      return true;
    }

    this.ruins = 0;
    if (media < FLUIDEZ.folga && this.escala < 1) {
      this.bons += JANELA;
      if (this.bons >= this.espera) {
        this.bons = this.antes = this.semEfeito = 0;
        this.desdeQueSubiu = 0;
        this.escala = Math.min(1, this.escala + 0.06);
        return true;
      }
    }
    return false;
  }
}
