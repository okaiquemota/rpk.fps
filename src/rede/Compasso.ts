/**
 * Um relogio que bate com a aba escondida.
 *
 * O navegador para o `requestAnimationFrame` e estica o `setTimeout` de quem esta' em outra aba.
 * Num jogo de um so' isso e' otimo; quem criou a sala, trocando de janela pra mandar o codigo,
 * parava a partida de todo mundo. Dentro de um Worker o relogio segue batendo.
 */
export class Compasso {
  private readonly worker: Worker | null = null;
  private reserva = 0;

  constructor(private readonly bate: () => void) {
    try {
      const url = URL.createObjectURL(new Blob(
        ['let t;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),e.data)}'],
        { type: 'text/javascript' },
      ));
      this.worker = new Worker(url);
      URL.revokeObjectURL(url);
      this.worker.onmessage = () => this.bate();
    } catch { /* navegador sem Worker de blob: fica o setInterval, mais lento */ }
  }

  ligar(ms: number): void {
    if (this.worker) { this.worker.postMessage(ms); return; }
    window.clearInterval(this.reserva);
    this.reserva = window.setInterval(this.bate, ms);
  }

  desligar(): void {
    this.worker?.postMessage(0);
    window.clearInterval(this.reserva);
  }
}
