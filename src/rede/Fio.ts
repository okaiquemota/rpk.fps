/**
 * Recados garantidos e em ordem entre duas pessoas, por cima de um caminho que TROCA no meio.
 *
 * Os dois caminhos (o canal direto e o tubo do servidor) ja' sao em ordem e sem perda, cada um
 * por si. Mas na hora de passar de um pro outro, o que estava no ar se perde, ou chega depois do
 * que saiu mais tarde pelo caminho novo. Um abate a menos e a sua partida nao e' mais a mesma dos
 * outros. Por isso cada recado leva um numero: quem recebe entrega na ordem, joga fora o
 * repetido e diz ate' onde ja' tem; quem manda guarda ate' ouvir isso.
 */
export class Fio {
  private proximo = 1;
  private readonly espera: [n: number, recado: unknown][] = [];
  private caixa: [n: number, recado: unknown][] = [];
  private esperado = 1;
  private readonly adiantado = new Map<number, unknown>();
  private deve = false;
  private mandouEm = -1;

  /** Sem resposta por isto (s), manda tudo de novo. */
  private static readonly REPETE = 2;
  /** Recados por pacote, e quantos adiantados se guarda: passou disto, nao e' o jogo falando. */
  private static readonly LOTE = 60;
  private static readonly FOLGA = 2000;

  constructor(private readonly entrega: (recado: unknown) => void) {}

  dizer(recado: unknown): void {
    const item: [number, unknown] = [this.proximo++, recado];
    this.espera.push(item);
    this.caixa.push(item);
  }

  /** O proximo pacote a mandar, ou `null` se nao ha' o que dizer. */
  pacote(agora: number): string | null {
    if (this.caixa.length === 0 && this.espera.length > 0 && agora - this.mandouEm > Fio.REPETE) this.repetir();
    if (this.caixa.length === 0 && !this.deve) return null;
    const lote = this.caixa.splice(0, Fio.LOTE);
    this.deve = false;
    this.mandouEm = agora;
    return JSON.stringify([this.esperado, ...lote]);
  }

  /** O caminho mudou: o que nao foi confirmado vai de novo pelo novo. */
  repetir(): void { this.caixa = this.espera.slice(); }

  get pendentes(): number { return this.espera.length; }

  receber(texto: string): void {
    const pacote: unknown = JSON.parse(texto);
    if (!Array.isArray(pacote)) return;
    const ate: unknown = pacote[0];
    if (typeof ate === 'number') while (this.espera.length > 0 && this.espera[0]![0] < ate) this.espera.shift();
    for (let i = 1; i < pacote.length; i++) {
      const item: unknown = pacote[i];
      if (!Array.isArray(item) || typeof item[0] !== 'number') continue;
      this.deve = true;
      if (item[0] >= this.esperado && item[0] < this.esperado + Fio.FOLGA) this.adiantado.set(item[0], item[1]);
    }
    // Um recado pode fechar a ligacao no meio da entrega: o contador anda antes dela.
    while (this.adiantado.has(this.esperado)) {
      const m = this.adiantado.get(this.esperado);
      this.adiantado.delete(this.esperado++);
      this.entrega(m);
    }
  }
}
