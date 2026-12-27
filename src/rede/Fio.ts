/**
 * Recados garantidos e em ordem entre duas pessoas, por cima de um caminho que TROCA no meio.
 *
 * Os dois caminhos (o canal direto e o tubo do servidor) ja' sao em ordem e sem perda, cada um
 * por si. Mas na hora de passar de um pro outro, o que estava no ar se perde, ou chega depois do
 * que saiu mais tarde pelo caminho novo. Um abate a menos e a sua partida nao e' mais a mesma dos
 * outros. Por isso cada recado leva um numero: quem recebe entrega na ordem, joga fora o
 * repetido e diz ate' onde ja' tem; quem manda guarda ate' ouvir isso.
 *
 * Todo pacote diz tambem de que conversa ele e'. Quem ficou fora do ar tempo bastante pra ser
 * dado como perdido volta achando que a conversa continua, com os numeros de antes; do outro lado
 * ela ja' recomecou do 1, e os dois ficariam esperando um numero que nao vem nunca.
 */
export class Fio {
  /** O numero desta conversa aqui, e o da ponta de la' (0: ainda nao se sabe). */
  private readonly era = 1 + Math.floor(Math.random() * 1e9);
  private outra = 0;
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

  /** `recomecou`: a ponta de la' comecou outra conversa. Vem com o pacote que contou isso. */
  constructor(private readonly entrega: (recado: unknown) => void, private readonly recomecou: (pacote: string) => void) {}

  dizer(recado: unknown): void {
    const item: [number, unknown] = [this.proximo++, recado];
    this.espera.push(item);
    this.caixa.push(item);
  }

  /** O proximo pacote a mandar, ou `null` se nao ha' o que dizer. */
  pacote(agora: number): string | null {
    // Sem nunca ter ouvido a outra ponta, fala mesmo sem assunto: e' assim que ela descobre que a
    // conversa recomecou. Calados, os dois esperavam o outro falar primeiro.
    if (agora - this.mandouEm > Fio.REPETE && (this.outra === 0 || this.espera.length > 0)) {
      this.deve = true;
      if (this.caixa.length === 0) this.repetir();
    }
    if (this.caixa.length === 0 && !this.deve) return null;
    const lote = this.caixa.splice(0, Fio.LOTE);
    this.deve = false;
    this.mandouEm = agora;
    return JSON.stringify([this.era, this.outra, this.esperado, ...lote]);
  }

  /** O caminho mudou: o que nao foi confirmado vai de novo pelo novo. */
  repetir(): void { this.caixa = this.espera.slice(); }

  get pendentes(): number { return this.espera.length; }

  receber(texto: string): void {
    const pacote: unknown = JSON.parse(texto);
    if (!Array.isArray(pacote)) return;
    const [de, pra, ate] = pacote as unknown[];
    if (typeof de !== 'number' || typeof pra !== 'number' || typeof ate !== 'number') return;
    // Falando com a conversa de antes: uma resposta conta que esta e' outra.
    if (pra !== 0 && pra !== this.era) { this.deve = true; return; }
    if (this.outra !== 0 && de !== this.outra) { this.recomecou(texto); return; }
    this.outra = de;
    while (this.espera.length > 0 && this.espera[0]![0] < ate) this.espera.shift();
    for (let i = 3; i < pacote.length; i++) {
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
