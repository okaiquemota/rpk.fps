import type { NomeDeSom } from './catalogo';
import type { Mesa, Voz } from './Mesa';

/**
 * A musica, tocada ao vivo por uma partitura curta: quem bate e' o estaleiro (casco,
 * rebite, corrente, valvula) e quem canta sao cordas e trompa, sempre em re menor.
 *
 * Por que uma partitura e nao uma faixa gravada: a musica do jogo precisa OBEDECER. A da
 * compra acaba exatamente quando a rodada comeca, a do combate cresce com o aperto, e a da
 * carga corre com o relogio dela.
 */

/** Passo (16 por compasso), semitom acima do re do instrumento, forca de 0 a 1. */
type Nota = readonly [passo: number, semitom: number, forca: number];
interface Camada {
  som: NomeDeSom;
  db: number;
  /** A partir de que intensidade ela entra. */
  pede: number;
  notas: (compasso: number) => readonly Nota[];
}
interface Partitura { bpm: number; camadas: readonly Camada[] }

/** Desenho de ritmo: um digito por passo, ponto e' silencio. */
const bate = (desenho: string, semitom = 0): Nota[] =>
  [...desenho].flatMap((c, i) => (c === '.' ? [] : [[i, semitom, Number(c) / 9] as Nota]));

/** re menor, si bemol, fa, do: dois compassos de cada. */
const RAIZES = [0, -4, 3, -2] as const;
const ACORDES: readonly (readonly number[])[] = [[0, 7, 15], [-4, 3, 10], [-9, 3, 7], [-2, 5, 14]];
const acorde = (c: number): number => (c >> 1) & 3;

const baixoAndando = (c: number, desenho: string): Nota[] => {
  const r = RAIZES[acorde(c)]!;
  return bate(desenho).map(([p, , f]) => [p, r + (p === 14 && (c & 1) ? (r === 0 ? -2 : 2) : 0), f] as Nota);
};
const cama = (forca: number) => (c: number): Nota[] => ((c & 1) ? [] : ACORDES[acorde(c)]!.map((n, i) => [0, n - 12 * Number(i === 0 && n > 0), forca * (1 - i * 0.12)] as Nota));

/** O tema: quatro frases que so' andam de grau em grau, pra caber por baixo de um menu. */
const TEMA: readonly (readonly Nota[])[] = [
  [[0, 0, 0.9]], [[8, 3, 0.7]], [[0, 5, 0.85]], [[8, 3, 0.6]],
  [[0, 7, 0.95]], [[8, 3, 0.7]], [[0, 5, 0.8], [8, 2, 0.6]], [],
];
/** Forma longa do menu, de oito em oito compassos: o que entra em cada bloco. */
const MENU = ['cama', 'cama baixo', 'cama baixo ritmo tema', 'cama baixo ritmo', 'cama tema', 'cama baixo ritmo tema'] as const;
const bloco = (c: number, quem: string): boolean => MENU[Math.floor(c / 8) % MENU.length]!.split(' ').includes(quem);

const PARTITURAS = {
  menu: {
    bpm: 84,
    camadas: [
      { som: 'cordas', db: 0, pede: 0, notas: cama(0.9) },
      { som: 'casco', db: -9, pede: 0, notas: (c) => (c % 4 === 0 ? [[0, 0, 0.9]] : c % 8 === 6 ? [[8, 0, 0.45]] : []) },
      { som: 'baixo', db: -4, pede: 0, notas: (c) => (bloco(c, 'baixo') ? baixoAndando(c, '7..4..6...7.5.4.') : []) },
      { som: 'rebite', db: -4, pede: 0, notas: (c) => (bloco(c, 'ritmo') ? bate(c & 1 ? '....6..3....7.45' : '....6..3....7...') : c % 4 === 3 ? bate('............4.3.') : []) },
      { som: 'corrente', db: -2, pede: 0, notas: (c) => (bloco(c, 'ritmo') ? bate('5.3.7.3.5.3.7.4.') : []) },
      { som: 'bumbo', db: -8, pede: 0, notas: (c) => (bloco(c, 'ritmo') ? bate(c & 1 ? '9......5..8.....' : '9.........8.....') : []) },
      { som: 'trompa', db: -5, pede: 0, notas: (c) => (bloco(c, 'tema') ? TEMA[c & 7]! : []) },
    ],
  },
  /** Fase de compra: so' cresce, e corta quando a rodada comeca. */
  compra: {
    bpm: 92,
    camadas: [
      { som: 'cordas', db: -3, pede: 0, notas: (c) => (c % 2 === 0 ? [[0, -12, 0.8], [0, 0, 0.6], [0, 7, 0.5]] : []) },
      { som: 'baixo', db: -5, pede: 0, notas: (c) => bate(c === 0 ? '5...4...5...4...' : c < 2 ? '6.4.5.4.6.4.5.4.' : '8.5.7.5.8.5.7.77') },
      { som: 'rebite', db: -5, pede: 0, notas: (c) => bate(c < 1 ? '............3...' : c < 2 ? '....5.......5.3.' : '..4.6.4...4.6.67') },
      { som: 'bumbo', db: -8, pede: 0, notas: (c) => (c < 1 ? [] : bate(c < 2 ? '7.......6.......' : '8...7...8...8.8.')) },
    ],
  },
  /** Os ultimos segundos da carga: o pulso aperta e a segunda menor nao deixa descansar. */
  carga: {
    bpm: 132,
    camadas: [
      { som: 'bumbo', db: -8, pede: 0, notas: (c) => bate(c < 3 ? '9...6...8...6...' : '9.6.8.6.9.6.8.67') },
      { som: 'baixo', db: -5, pede: 0, notas: (c) => bate('7.7.7.7.7.7.7.7.', 0).map(([p, , f]) => [p, p >= 12 && (c & 1) ? 1 : 0, f] as Nota) },
      { som: 'cordas', db: -4, pede: 0, notas: (c) => (c % 2 === 0 ? [[0, 12, 0.7], [0, 13, 0.5]] : []) },
      { som: 'corrente', db: -4, pede: 0, notas: () => bate('4.4.7.4.4.4.7.4.') },
    ],
  },
  /** Ondas e confronto: as camadas entram com o aperto. */
  combate: {
    bpm: 112,
    camadas: [
      { som: 'cordas', db: -6, pede: 0, notas: cama(0.8) },
      { som: 'casco', db: -13, pede: 0.1, notas: (c) => (c % 4 === 0 ? [[0, 0, 0.8]] : []) },
      { som: 'baixo', db: -6, pede: 0.22, notas: (c) => baixoAndando(c, '8..6..7...8.6.5.') },
      { som: 'rebite', db: -7, pede: 0.35, notas: () => bate('..4...4...4...5.') },
      { som: 'bumbo', db: -9, pede: 0.42, notas: (c) => bate(c & 1 ? '9..6..8...7..6..' : '9.....8...7.....') },
      { som: 'corrente', db: -5, pede: 0.55, notas: () => bate('6.4.7.4.6.4.7.45') },
      { som: 'valvula', db: -10, pede: 0.66, notas: (c) => bate((c & 3) === 3 ? '....8.......8.67' : '....8.......8...') },
      { som: 'trompa', db: -9, pede: 0.8, notas: (c) => (c & 1 ? [] : [[0, RAIZES[acorde(c)]!, 0.9], [6, RAIZES[acorde(c)]! + 7, 0.6]]) },
    ],
  },
} satisfies Record<string, Partitura>;
export type NomeDeTema = keyof typeof PARTITURAS;

/** Acontecimentos: poucas notas, tocadas de uma vez. `quando` em segundos, forca em dB. */
type Toque = readonly [som: NomeDeSom, quando: number, semitom: number, db: number];
const VINHETAS = {
  /** Valeu: a rodada comecou. */
  rodada: [['casco', 0, 0, -8], ['bumbo', 0, 0, -6], ['trompa', 0, 0, -8], ['trompa', 0, 7, -11]],
  /** Troca de lado, ultima rodada, comeco da compra. */
  aviso: [['casco', 0, -5, -13], ['sino', 0.02, 0, -9]],
  venceu: [
    ['casco', 0, 0, -8], ['bumbo', 0, 0, -8], ['trompa', 0, -4, -6], ['trompa', 0, 3, -8],
    ['trompa', 0.42, -2, -6], ['trompa', 0.42, 5, -8], ['bumbo', 0.42, 0, -11],
    ['casco', 0.84, 0, -7], ['bumbo', 0.84, 0, -6], ['trompa', 0.84, 0, -4], ['trompa', 0.84, 4, -7], ['trompa', 0.84, 7, -6], ['trompa', 0.84, 12, -8], ['sino', 0.86, 0, -10],
  ],
  perdeu: [
    ['casco', 0, -5, -9], ['trompa', 0, 3, -9], ['trompa', 0, -5, -11],
    ['trompa', 0.55, 2, -10], ['trompa', 0.55, -7, -11], ['trompa', 1.15, 0, -9], ['trompa', 1.15, -12, -9], ['casco', 1.15, -12, -10],
  ],
  armada: [['casco', 0, -7, -8], ['sino', 0, -2, -9], ['trompa', 0.03, 0, -9], ['trompa', 0.03, 1, -13], ['sino', 0.34, -2, -13]],
  desarmada: [['sino', 0, 0, -8], ['trompa', 0, 0, -9], ['trompa', 0.2, 7, -8], ['sino', 0.2, 7, -11]],
  onda: [['casco', 0, -5, -7], ['trompa', 0, 0, -6], ['trompa', 0, 7, -9], ['trompa', 0.5, 3, -7], ['bumbo', 0.5, 0, -8], ['bumbo', 0.68, 0, -10]],
  limpa: [['sino', 0, 0, -9], ['trompa', 0, 3, -10], ['trompa', 0.26, 7, -9], ['trompa', 0.52, 12, -9], ['casco', 0.52, 0, -12]],
} satisfies Record<string, readonly Toque[]>;
export type NomeDeVinheta = keyof typeof VINHETAS;

/** Quanto se escreve adiante do relogio: um engasgo de quadro nao pode virar um buraco na musica. */
const ADIANTE = 0.45;
/** Quanto dura a nota que sobe, em segundos. */
const SUBIDA = 2.6;

export class Musica {
  /** 0 a 1: quantas camadas do tema entram. */
  intensidade = 0;
  private nome: NomeDeTema | null = null;
  private passo = 0;
  private proximo = 0;
  private ate = Infinity;
  private volume = 1;
  private crescendo: Voz | null = null;
  private espera: { nome: NomeDeTema; volume: number; resta: number } | null = null;

  constructor(private readonly mesa: Mesa) {}

  get tema(): NomeDeTema | null { return this.nome; }

  /** Comeca um tema do compasso zero. `duraCerto`: acaba (e o ultimo compasso fecha) nesse tanto de segundos. */
  tocar(nome: NomeDeTema, volume = 1, duraCerto?: number): void {
    if (this.nome === nome && duraCerto === undefined) { this.volume = volume; return; }
    this.nome = nome;
    this.volume = volume;
    const agora = this.mesa.agora + 0.06;
    if (duraCerto === undefined) { this.passo = 0; this.proximo = agora; this.ate = Infinity; return; }
    // De tras pra frente: o fim cai no tempo forte, entao quem sobra e' o comeco.
    const compasso = (60 / PARTITURAS[nome].bpm) * 4;
    const inteiros = Math.floor(duraCerto / compasso);
    this.passo = 0;
    this.proximo = agora + (duraCerto - inteiros * compasso);
    this.ate = agora + duraCerto - 0.02;
  }

  parar(): void {
    this.nome = null;
    this.espera = null;
    this.crescendo?.parar(0.02);
    this.crescendo = null;
  }

  /** Tema com hora marcada para junto com o relogio do jogo, e `retomar` segue do que faltava. */
  pausar(): void {
    const { nome, volume } = this, resta = this.ate - this.mesa.agora;
    if (!nome || !Number.isFinite(resta)) return;
    this.parar();
    this.espera = { nome, volume, resta };
  }

  retomar(): void {
    const e = this.espera;
    this.espera = null;
    if (!e || e.resta < 0.5) return;
    this.tocar(e.nome, e.volume, e.resta);
    this.subir(e.resta);
  }

  vinheta(qual: NomeDeVinheta, db = 0): void {
    for (const [som, quando, semitom, forca] of VINHETAS[qual]) {
      this.mesa.tocar(som, { barra: 'musica', quando, taxa: Math.pow(2, semitom / 12), db: forca + db });
    }
  }

  /** A nota que sobe ate' o corte, terminando daqui a `em` segundos. */
  subir(em: number): void {
    this.crescendo = this.mesa.tocar('subida', { barra: 'musica', quando: Math.max(0, em - SUBIDA), de: Math.max(0, SUBIDA - em), db: -8 });
  }

  /** Uma vez por quadro: escreve o que cabe ate' logo adiante. */
  quadro(): void {
    if (!this.nome) return;
    const p: Partitura = PARTITURAS[this.nome], agora = this.mesa.agora;
    const dezesseis = 60 / p.bpm / 4;
    // Ficou pra tras (aba escondida): segue daqui, sem despejar o atraso de uma vez.
    if (this.proximo < agora - 0.3) this.proximo = agora + 0.05;
    while (this.proximo < agora + ADIANTE) {
      if (this.proximo >= this.ate) { this.nome = null; return; }
      const compasso = Math.floor(this.passo / 16), s = this.passo % 16;
      for (const c of p.camadas) {
        if (this.intensidade < c.pede) continue;
        for (const [passo, semitom, forca] of c.notas(compasso)) {
          if (passo !== s) continue;
          this.mesa.tocar(c.som, {
            barra: 'musica', quando: Math.max(0, this.proximo - agora), taxa: Math.pow(2, semitom / 12),
            db: c.db + 20 * Math.log10(Math.max(0.05, forca * this.volume)),
          });
        }
      }
      this.passo++;
      this.proximo += dezesseis;
    }
  }
}
