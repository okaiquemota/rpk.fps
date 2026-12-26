import { clamp } from '../core/math';
import { ficha, type NomeDeSom } from './catalogo';
import { Sorte, TAXA, type Onda } from './dsp';
import type { Fundicao } from './Fundicao';
import { resposta } from './porto';

/** Um ponto do mundo, pros sons que vem de algum lugar. */
export interface Lugar { x: number; y: number; z: number }

/**
 * Por onde o som sai. `mundo` e' o jogo: abafa quando voce leva um clarao, afunda na camera
 * lenta e cala na pausa. `tela` e' informacao, e chega inteira sempre.
 */
export type Barra = 'mundo' | 'ambiente' | 'musica' | 'tela';

export interface Toque {
  /** De onde vem. Ausente: colado no ouvido. */
  em?: Lugar;
  barra?: Barra;
  /** Mais alto ou mais baixo que a ficha, em dB. */
  db?: number;
  /** Velocidade da fita: 2 e' uma oitava acima, na metade do tempo. */
  taxa?: number;
  /** Daqui a quantos segundos. */
  quando?: number;
  /** Mais ou menos sala que a ficha, em dB. */
  eco?: number;
  /** Repete ate' alguem parar. */
  laco?: boolean;
  /** Onde comecar a fita, em segundos. */
  de?: number;
}

/** O que da' pra mexer num som que ja' esta' tocando. */
export interface Voz {
  volume(v: number, em?: number): void;
  taxa(v: number, em?: number): void;
  mover(p: Lugar): void;
  parar(some?: number): void;
}

interface Canal {
  volume: GainNode;
  eco: GainNode;
  /** So' em quem tem lugar no mundo. */
  parede: BiquadFilterNode | null;
  /** Fino: o panner do navegador, que sabe frente, costas e cima. Comum: so' de que lado. */
  lado: PannerNode | StereoPannerNode | null;
  fonte: AudioBufferSourceNode | null;
  /** A velocidade pedida, sem a camera lenta. */
  taxa: number;
  noMundo: boolean;
  acaba: number;
  peso: number;
}

const CANAIS = { finos: 14, comuns: 14, colados: 18 };
/** O convolver do navegador ja' iguala o volume do eco ao do som; isto e' o acerto fino, medido. */
const ECO = 1.5;
const ABERTO = 20000;
/** Miudeza ao lado nao pode sumir de um dos ouvidos: de fone, isso incomoda. */
const LARGURA = 0.7;
const MUSICA_CHEIA = 0.6;

export const linear = (db: number): number => Math.pow(10, db / 20);

/**
 * A mesa: canais prontos, dois ecos, um freio na saida.
 *
 * Os canais nascem todos juntos e sao reaproveitados. Criar um `PannerNode` por tiro numa
 * rajada e' lixo pro coletor recolher no meio da partida, e o panner de fone ainda aloca as
 * tabelas do ouvido humano cada vez que nasce.
 */
export class Mesa {
  readonly ctx: BaseAudioContext;
  private readonly mestre: GainNode;
  private readonly saida: Record<Barra, GainNode>;
  /** O que o jogador escolheu, separado do que o jogo faz por cima. */
  private readonly calado: GainNode;
  private readonly musicaVol: GainNode;
  private readonly abafador: BiquadFilterNode;
  private readonly salas: { patio: GainNode; galpao: GainNode };
  private readonly finos: Canal[];
  private readonly comuns: Canal[];
  private readonly colados: Canal[];
  private ouvido: Lugar = { x: 0, y: 0, z: 0 };
  /** O lado direito de quem ouve, no plano do chao. */
  private direita = { x: 1, z: 0 };
  private ritmo = 1;

  /** Quanto ha' de parede entre o ouvido e o ponto: 0 livre, 1 tapado. Quem sabe e' o mapa. */
  parede: (onde: Lugar) => number = () => 0;

  constructor(private readonly fundicao: Fundicao, externo?: BaseAudioContext) {
    const ctx = this.ctx = externo ?? new AudioContext({ latencyHint: 'interactive' });

    // Rajada, granada e musica juntas passam de 1: o freio segura o grosso, e o que escapa
    // da frente dele arredonda na curva em vez de estalar.
    this.mestre = ctx.createGain();
    const freio = ctx.createDynamicsCompressor();
    freio.threshold.value = -7;
    freio.knee.value = 5;
    freio.ratio.value = 9;
    freio.attack.value = 0.0015;
    freio.release.value = 0.14;
    // O compressor do navegador sobe o volume sozinho pra compensar o que tirou. Aqui ele e'
    // so' um limite, entao o ganho sai de volta. A metade a mais e' folga pra curva: o que
    // entra nela acima de 1 seria cortado reto.
    const volta = ctx.createGain();
    volta.gain.value = 0.72 / 2;
    const curva = ctx.createWaveShaper();
    curva.curve = joelho(0.8, 2);
    this.mestre.connect(freio).connect(volta).connect(curva).connect(ctx.destination);

    const barra = (vai: AudioNode): GainNode => { const g = ctx.createGain(); g.connect(vai); return g; };
    this.calado = barra(this.mestre);
    this.abafador = ctx.createBiquadFilter();
    this.abafador.type = 'lowpass';
    this.abafador.frequency.value = ABERTO;
    this.abafador.Q.value = 0.4;
    this.abafador.connect(this.calado);
    this.musicaVol = barra(this.mestre);
    this.saida = { mundo: barra(this.abafador), ambiente: barra(this.abafador), musica: barra(this.musicaVol), tela: barra(this.mestre) };

    const sala = (qual: 'patio' | 'galpao', semente: number): GainNode => {
      const c = ctx.createConvolver();
      c.buffer = naTaxa(ctx, resposta(qual, new Sorte(semente)));
      const volta = ctx.createGain();
      volta.gain.value = ECO;
      c.connect(volta).connect(this.saida.mundo);
      return barra(c);
    };
    this.salas = { patio: sala('patio', 8), galpao: sala('galpao', 9) };
    this.salas.galpao.gain.value = 0;

    const criar = (n: number, lado: () => Canal['lado']): Canal[] => Array.from({ length: n }, () => this.novoCanal(lado()));
    this.finos = criar(CANAIS.finos, () => { const p = ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.maxDistance = 400; return p; });
    this.comuns = criar(CANAIS.comuns, () => ctx.createStereoPanner());
    this.colados = criar(CANAIS.colados, () => null);
  }

  private novoCanal(lado: Canal['lado']): Canal {
    const { ctx } = this;
    const volume = ctx.createGain(), eco = ctx.createGain();
    eco.connect(this.salas.patio);
    eco.connect(this.salas.galpao);
    let parede: BiquadFilterNode | null = null;
    if (lado) {
      parede = ctx.createBiquadFilter();
      parede.type = 'lowpass';
      parede.Q.value = 0.3;
      volume.connect(parede).connect(lado).connect(this.saida.mundo);
      // O eco sai DEPOIS da parede e ANTES do lado: a sala responde ao som abafado, e de todo canto.
      parede.connect(eco);
    } else volume.connect(eco);
    return { volume, eco, parede, lado, fonte: null, taxa: 1, noMundo: true, acaba: 0, peso: 0 };
  }

  // ------------------------------------------------------------------
  // tocar
  // ------------------------------------------------------------------

  get agora(): number { return this.ctx.currentTime; }

  distancia(p: Lugar): number { return Math.hypot(p.x - this.ouvido.x, p.y - this.ouvido.y, p.z - this.ouvido.z); }

  tocar(nome: NomeDeSom, t: Toque = {}): Voz {
    const f = ficha(nome), { ctx } = this;
    const barra = t.barra ?? (f.eco === undefined ? 'tela' : 'mundo');
    const comeca = ctx.currentTime + (t.quando ?? 0);
    const buffer = this.fundicao.sortear(nome);
    const perto = f.perto ?? 4;
    const longe = t.em ? this.distancia(t.em) : 0;
    const cai = longe > perto ? perto / longe : 1;
    const db = f.db + (t.db ?? 0);
    const c = this.pegar(t.em ? (perto >= 3 && !SEM_FONE.has(nome) ? this.finos : this.comuns) : this.colados, linear(db) * cai);
    if (!c) return MUDA;
    const taxa = (t.taxa ?? 1) * (1 + (Math.random() * 2 - 1) * (f.varia ?? 0));

    let ganho = linear(db), eco = f.eco === undefined ? 0 : linear(f.eco + (t.eco ?? 0));
    if (t.em && c.lado && c.parede) {
      const tapado = barra === 'mundo' ? this.parede(t.em) : 0;
      // O ar come o agudo aos poucos; a parede, de uma vez. Laco anda com voce, entao fica aberto.
      const ar = t.laco ? ABERTO : 19000 * Math.exp(-longe / 48);
      c.parede.frequency.setValueAtTime(clamp(tapado >= 1 ? Math.min(ar, 1050) : tapado > 0 ? Math.min(ar, 3400) : ar, 300, 0.45 * ctx.sampleRate), comeca);
      ganho *= 1 - 0.42 * tapado;
      // De longe chega menos do som e quase o mesmo da sala: e' assim que se ouve distancia.
      eco *= Math.pow(cai, 0.55) * (1 + tapado * 0.5);
      if ('pan' in c.lado) {
        // Aqui a queda por distancia e' na mao, e entra no volume: o eco desconta de volta.
        ganho *= cai;
        eco /= cai;
        c.lado.pan.setValueAtTime(this.deQueLado(t.em) * LARGURA, comeca);
      } else {
        c.lado.refDistance = perto;
        colocar(c.lado, t.em);
      }
    }
    c.volume.gain.cancelScheduledValues(0);
    c.volume.gain.setValueAtTime(ganho, comeca);
    c.eco.gain.setValueAtTime(eco, comeca);

    if (!t.em) {
      c.volume.disconnect();
      c.volume.connect(c.eco);
      c.volume.connect(this.saida[barra]);
    }
    const fonte = ctx.createBufferSource();
    fonte.buffer = buffer;
    fonte.loop = t.laco ?? false;
    c.noMundo = barra === 'mundo';
    fonte.playbackRate.value = taxa * (c.noMundo ? this.ritmo : 1);
    fonte.connect(c.volume);
    fonte.start(comeca, t.de ?? 0);
    c.fonte = fonte;
    c.taxa = taxa;
    c.acaba = t.laco ? Infinity : comeca + buffer.duration / taxa;
    c.peso = t.laco ? Infinity : linear(db) * cai;
    fonte.onended = () => { if (c.fonte === fonte) { c.fonte = null; c.acaba = 0; } fonte.disconnect(); };
    return this.voz(c, fonte, ganho);
  }

  private voz(c: Canal, fonte: AudioBufferSourceNode, cheio: number): Voz {
    const vivo = (): boolean => c.fonte === fonte;
    return {
      volume: (v, em = 0.05) => { if (vivo()) c.volume.gain.setTargetAtTime(v * cheio, this.agora, em); },
      taxa: (v, em = 0.05) => { if (vivo()) { c.taxa = v; fonte.playbackRate.setTargetAtTime(v * (c.noMundo ? this.ritmo : 1), this.agora, em); } },
      mover: (p) => { if (vivo() && c.lado && !('pan' in c.lado)) colocar(c.lado, p); },
      parar: (some = 0.05) => {
        if (!vivo()) return;
        c.volume.gain.setTargetAtTime(0, this.agora, some);
        fonte.stop(this.agora + some * 5);
      },
    };
  }

  /** Um canal livre. Sem nenhum, o que toca mais baixo perde o lugar, se o novo for mais alto que ele. */
  private pegar(grupo: Canal[], peso: number): Canal | null {
    const agora = this.agora;
    let pior = grupo[0]!;
    for (const c of grupo) {
      if (!c.fonte || c.acaba <= agora) { pior = c; break; }
      if (c.peso < pior.peso) pior = c;
    }
    if (pior.fonte && pior.acaba > agora && pior.peso > peso) return null;
    if (pior.fonte) { pior.fonte.onended = null; pior.fonte.stop(); pior.fonte.disconnect(); pior.fonte = null; }
    pior.peso = peso;
    return pior;
  }

  // ------------------------------------------------------------------
  // o que muda enquanto se joga
  // ------------------------------------------------------------------

  /** De -1, tudo a` esquerda, a 1, tudo a` direita. */
  private deQueLado(p: Lugar): number {
    const x = p.x - this.ouvido.x, z = p.z - this.ouvido.z;
    return clamp((x * this.direita.x + z * this.direita.z) / Math.max(Math.hypot(x, z, p.y - this.ouvido.y), 0.3), -1, 1);
  }

  /** Som de fone: a cabeca de quem ouve entra na conta, e da' pra saber frente, costas, cima. */
  set fone(liga: boolean) { for (const c of this.finos) if (c.lado && !('pan' in c.lado)) c.lado.panningModel = liga ? 'HRTF' : 'equalpower'; }

  set volume(v: number) { this.mestre.gain.value = Math.pow(clamp(v, 0, 1), 1.5); }
  /** O controle em `MUSICA_CHEIA` e' o volume que a banda foi escrita pra ter; acima dele sobra. */
  set musica(v: number) { this.musicaVol.gain.value = Math.pow(clamp(v, 0, 1) / MUSICA_CHEIA, 1.5); }

  /** Quanto o lugar e' fechado: troca o eco do patio pelo do galpao. */
  lugar(fechado: number): void {
    const t = this.agora, a = clamp(fechado, 0, 1) * Math.PI / 2;
    this.salas.patio.gain.setTargetAtTime(Math.cos(a), t, 0.18);
    this.salas.galpao.gain.setTargetAtTime(Math.sin(a), t, 0.18);
  }

  /** Fecha o agudo do mundo todo em `hz`, chegando la' em `em` segundos. */
  abafar(hz: number, em = 0.08): void { this.abafador.frequency.setTargetAtTime(clamp(hz, 120, ABERTO), this.agora, em); }

  nivel(barra: Barra, v: number, em = 0.1): void { this.saida[barra].gain.setTargetAtTime(v, this.agora, em); }

  /** A camera lenta puxa a fita junto: tudo que esta' no ar desce de tom. */
  set lentidao(escala: number) {
    const r = 0.5 + 0.5 * escala;
    if (Math.abs(r - this.ritmo) < 0.004) return;
    this.ritmo = r;
    const t = this.agora;
    for (const g of [this.finos, this.comuns, this.colados]) for (const c of g) if (c.fonte && c.noMundo) c.fonte.playbackRate.setTargetAtTime(c.taxa * r, t, 0.03);
  }

  ouvir(p: Lugar, frente: Lugar, cima: Lugar): void {
    this.ouvido.x = p.x; this.ouvido.y = p.y; this.ouvido.z = p.z;
    const n = Math.hypot(frente.x, frente.z) || 1;
    this.direita.x = -frente.z / n; this.direita.z = frente.x / n;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = frente.x; l.forwardY.value = frente.y; l.forwardZ.value = frente.z;
      l.upX.value = cima.x; l.upY.value = cima.y; l.upZ.value = cima.z;
    } else {
      // Firefox ainda nao tem os parametros do ouvinte.
      const velho = l as unknown as { setPosition(...v: number[]): void; setOrientation(...v: number[]): void };
      velho.setPosition(p.x, p.y, p.z);
      velho.setOrientation(frente.x, frente.y, frente.z, cima.x, cima.y, cima.z);
    }
  }

  /** Cala o que e' do mundo e ainda esta' soando: troca de modo, volta pro menu. */
  silenciar(): void {
    for (const g of [this.finos, this.comuns, this.colados]) for (const c of g) {
      if (!c.fonte || !c.noMundo) continue;
      c.volume.gain.setTargetAtTime(0, this.agora, 0.04);
      c.fonte.stop(this.agora + 0.25);
    }
  }
}

const MUDA: Voz = { volume() {}, taxa() {}, mover() {}, parar() {} };

/** Miudeza que cai aos montes: a direcao grosseira basta, e sobra canal bom pro passo e pro tiro. */
const SEM_FONE = new Set<NomeDeSom>([
  'impacto-concreto', 'impacto-tijolo', 'impacto-reboco', 'impacto-metal', 'impacto-madeira', 'impacto-vidro', 'ricochete', 'arma-chao', 'corpo-chao',
]);

function colocar(n: PannerNode, p: Lugar): void {
  if (n.positionX) { n.positionX.value = p.x; n.positionY.value = p.y; n.positionZ.value = p.z; }
  else (n as unknown as { setPosition(...v: number[]): void }).setPosition(p.x, p.y, p.z);
}

/** Reta ate' `a`, e dali em diante uma curva que encosta em 1 sem quina. Entra dividido por `folga`. */
function joelho(a: number, folga: number): Float32Array<ArrayBuffer> {
  const n = 4097, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * folga, m = Math.abs(x);
    c[i] = Math.sign(x) * (m <= a ? m : a + (1 - a) * Math.tanh((m - a) / (1 - a)) * 0.98);
  }
  return c;
}

/** O convolver exige a resposta na taxa do aparelho; os outros sons o navegador converte sozinho. */
function naTaxa(ctx: BaseAudioContext, canais: readonly Onda[]): AudioBuffer {
  const k = TAXA / ctx.sampleRate, n = Math.floor(canais[0]!.length / k);
  const b = ctx.createBuffer(canais.length, n, ctx.sampleRate);
  canais.forEach((c, ch) => {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) {
      const p = i * k, j = Math.floor(p), f = p - j;
      d[i] = c[j]! * (1 - f) + (c[j + 1] ?? 0) * f;
    }
  });
  return b;
}
