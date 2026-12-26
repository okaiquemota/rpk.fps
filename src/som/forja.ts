import { fazerTomada, ficha, type NomeDeSom } from './catalogo';
import { TAXA } from './dsp';

/**
 * A forja, numa linha de execucao so' dela: fazer o catalogo inteiro leva mais de um segundo
 * de conta, e aqui isso nao rouba um quadro sequer de quem esta' olhando o menu.
 */
export interface Fornada { nome: NomeDeSom; tomadas: Float32Array<ArrayBuffer>[][]; taxa: number }

const escopo = self as unknown as {
  onmessage: ((e: MessageEvent<NomeDeSom[]>) => void) | null;
  postMessage(m: Fornada, solta: ArrayBuffer[]): void;
};

escopo.onmessage = (e) => {
  for (const nome of e.data) {
    const tomadas = Array.from({ length: ficha(nome).n }, (_, i) => {
      const t = fazerTomada(nome, i);
      return (t instanceof Float32Array ? [t] : [...t]) as Float32Array<ArrayBuffer>[];
    });
    // `solta`: os bytes mudam de dono em vez de serem copiados.
    escopo.postMessage({ nome, tomadas, taxa: TAXA }, tomadas.flat().map((c) => c.buffer));
  }
};
