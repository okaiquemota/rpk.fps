import { CATALOGO, fazerTomada, ficha, type NomeDeSom, type Tomada } from './catalogo';
import { TAXA, type Onda } from './dsp';
import type { Fornada } from './forja';
import Forja from './forja?worker&inline';

/** O que toca primeiro sai do forno primeiro: botao, menu, e so' depois a guerra. */
const PRIMEIRO: readonly NomeDeSom[] = ['clique', 'passa', 'vento', 'mar', 'maquinas', 'cordas', 'casco', 'baixo', 'rebite', 'corrente', 'bumbo', 'valvula'];

/**
 * Guarda os sons ja' feitos, cada um uma vez.
 *
 * Quem faz e' a `forja`, em segundo plano, desde que a pagina abre. O que for pedido antes
 * da hora e' feito aqui mesmo, sozinho: ninguem fica sem som por estar adiantado.
 */
export class Fundicao {
  private readonly prontos = new Map<NomeDeSom, AudioBuffer[]>();
  private readonly ultima = new Map<NomeDeSom, number>();
  private forja: Worker | null = null;

  constructor() {
    const fila = [...PRIMEIRO, ...(Object.keys(CATALOGO) as NomeDeSom[]).filter((k) => !PRIMEIRO.includes(k))];
    try {
      this.forja = new Forja();
      this.forja.onmessage = (e: MessageEvent<Fornada>) => {
        const { nome, tomadas } = e.data;
        if (!this.prontos.has(nome)) this.prontos.set(nome, tomadas.map((t) => emBuffer(t)));
        if (nome === fila[fila.length - 1]) this.fechar();
      };
      this.forja.onerror = () => this.fechar();
      this.forja.postMessage(fila);
    } catch {
      // Navegador que nao deixa abrir a segunda linha: cada som nasce quando for pedido.
    }
  }

  /** Ja' saiu do forno? */
  tem(nome: NomeDeSom): boolean { return this.prontos.has(nome); }

  tomadas(nome: NomeDeSom): AudioBuffer[] {
    let t = this.prontos.get(nome);
    if (!t) {
      t = Array.from({ length: ficha(nome).n }, (_, i) => emBuffer(lados(fazerTomada(nome, i))));
      this.prontos.set(nome, t);
    }
    return t;
  }

  /** Uma versao qualquer, menos a que acabou de tocar: repetida em seguida, o ouvido pega. */
  sortear(nome: NomeDeSom): AudioBuffer {
    const t = this.tomadas(nome), antes = this.ultima.get(nome) ?? -1;
    let i = Math.floor(Math.random() * (antes < 0 || t.length === 1 ? t.length : t.length - 1));
    if (antes >= 0 && t.length > 1 && i >= antes) i++;
    this.ultima.set(nome, i);
    return t[i]!;
  }

  /** Gravacao de verdade no lugar da feita aqui. */
  trocar(nome: NomeDeSom, tomadas: AudioBuffer[]): void { this.prontos.set(nome, tomadas); }

  fechar(): void { this.forja?.terminate(); this.forja = null; }
}

const lados = (t: Tomada): readonly Onda[] => (t instanceof Float32Array ? [t] : t);

/** Do vetor pro formato do navegador. Nao precisa de contexto de audio, entao roda antes do primeiro clique. */
export function emBuffer(canais: readonly Onda[]): AudioBuffer {
  const b = new AudioBuffer({ length: canais[0]!.length, numberOfChannels: canais.length, sampleRate: TAXA });
  canais.forEach((c, i) => b.copyToChannel(c, i));
  return b;
}
