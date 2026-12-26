import type { NomeDeSom } from './catalogo';
import type { Lugar, Mesa, Voz } from './Mesa';

const entre = (a: number, b: number): number => a + Math.random() * (b - a);

/** Um acontecimento do porto: de quanto em quanto tempo, e de onde vem. */
interface Acaso { som: NomeDeSom; espera: readonly [number, number]; onde: (o: Lugar, estaleiro: boolean) => Lugar }

const ACASOS: readonly Acaso[] = [
  { som: 'apito', espera: [70, 150], onde: () => ({ x: entre(-60, 30), y: 8, z: 130 }) },
  { som: 'gaivota', espera: [7, 26], onde: (o) => ({ x: o.x + entre(-28, 28), y: entre(12, 24), z: Math.max(o.z, 10) + entre(2, 30) }) },
  { som: 'ferro-longe', espera: [11, 34], onde: (o) => { const a = entre(0, Math.PI * 2); return { x: o.x + Math.cos(a) * 42, y: 4, z: o.z + Math.sin(a) * 42 }; } },
  // O casco encostado no cais, ou os pneus do rebocador: geme quem esta' na agua.
  { som: 'rangido', espera: [16, 48], onde: (_, estaleiro) => (Math.random() < 0.5 || !estaleiro ? { x: entre(-36, 14), y: 0, z: 36 } : { x: -43, y: 3, z: entre(-34, 30) }) },
];

/** Beira do cais: a agua comeca aqui, e o mar soa de la'. */
const CAIS = 36;

/**
 * O fundo do porto: mar, vento e casa de maquinas em laco, e o que acontece de vez em quando.
 *
 * E' baixo de proposito. O papel dele num jogo de escuta e' dar o SILENCIO de um lugar, pra
 * que o passo de alguem seja a coisa que saiu dele.
 */
export class Ambiente {
  private mar: Voz | null = null;
  private vento: Voz | null = null;
  private maquinas: Voz | null = null;
  private readonly falta = ACASOS.map((a) => entre(a.espera[0] * 0.3, a.espera[1] * 0.6));

  constructor(private readonly mesa: Mesa) {}

  /** `fechado`: 0 ceu aberto, 1 galpao. `quieto`: segura os acasos, que ali seriam pista falsa. */
  quadro(dt: number, o: Lugar, fechado: number, estaleiro: boolean, quieto: boolean): void {
    const { mesa } = this;
    // O mar e' uma linha, nao um ponto: ele acompanha voce pela beira.
    const beira = { x: Math.max(-40, Math.min(18, o.x)), y: -1, z: estaleiro ? CAIS : 70 };
    this.mar ??= mesa.tocar('mar', { laco: true, barra: 'ambiente', em: beira, de: entre(0, 8) });
    this.vento ??= mesa.tocar('vento', { laco: true, barra: 'ambiente', de: entre(0, 8) });
    this.maquinas ??= mesa.tocar('maquinas', { laco: true, barra: 'ambiente' });
    this.mar.mover(beira);
    this.mar.volume(1 - 0.6 * fechado, 0.4);
    this.vento.volume(1 - 0.72 * fechado, 0.4);
    this.maquinas.volume(0.35 + 0.65 * fechado, 0.4);

    ACASOS.forEach((a, i) => {
      this.falta[i]! -= dt;
      if (this.falta[i]! > 0) return;
      this.falta[i] = entre(a.espera[0], a.espera[1]);
      if (!quieto) mesa.tocar(a.som, { barra: 'ambiente', em: a.onde(o, estaleiro) });
    });
  }
}
