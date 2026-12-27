import type { SomDaMao } from '../weapons/empunhaduras';
import type { WeaponId } from '../weapons/WeaponDefs';
import { Ambiente } from '../som/Ambiente';
import type { Piso } from '../som/batidas';
import { CATALOGO, type NomeDeSom } from '../som/catalogo';
import { Fundicao } from '../som/Fundicao';
import { linear, Mesa, type Lugar } from '../som/Mesa';
import { Musica, type NomeDeVinheta } from '../som/Musica';
import { clamp, type Casca } from './math';
import { decodeShotSamples, fetchShotSamples, SHELL_KEY, type RawSamples } from './ShotSamples';

export type SoundPos = Lugar;

/** O que o som precisa saber do jogo a cada quadro. */
export interface Momento {
  /** Quanto o tempo do jogo anda: abaixo de 1 e' camera lenta. */
  escala: number;
  /** O jogo esta' correndo acelerado (ver `Game.acelerar`). */
  pressa: boolean;
  /** 0 a ceu aberto, 1 dentro do galpao. */
  fechado: number;
  /** Vida de quem esta' na tela, de 0 a 1. Zero: caido. */
  vida: number;
  estaleiro: boolean;
}

/** Peso da arma na mao: a faca sai leve, o fuzil de precisao sai devagar. */
const SACA: Partial<Record<WeaponId, number>> = { knife: 1.3, pistol: 1.16, deagle: 1.06, smg: 1.04, shotgun: 0.94, sniper: 0.86, he: 1.2, flash: 1.24, smoke: 1.2 };
/** A nota do abate na sequencia: re menor de cinco notas, subindo. */
const DEGRAUS = [0, 3, 5, 7, 10, 12, 15, 17];
/** Teclado da carga: cada digito, uma nota. */
const TECLAS = [1, 1.122, 1.26, 1.335, 1.498];
/** Depois disto o passo de ninguem chega no ouvido. */
const PASSO_ALCANCE = 24;

/**
 * O vocabulario do jogo: cada metodo e' um acontecimento, e aqui se decide que sons ele tem.
 *
 * Quem faz as ondas e' a fundicao (`src/som/`), quem as poe no lugar e' a `Mesa`. O
 * equilibrio entre elas mora numa tabela so', o `CATALOGO`.
 */
export class AudioManager {
  private readonly fundicao = new Fundicao();
  private mesa: Mesa | null = null;
  private musica: Musica | null = null;
  private ambiente: Ambiente | null = null;
  private crus: RawSamples | null = null;
  private readonly ultimos = new Map<string, number>();
  private readonly ouvido: Lugar = { x: 0, y: 0, z: 0 };
  private geral = 0.7;
  private daMusica = 0.6;
  private deFone = true;
  private onde: 'menu' | 'partida' | 'pausa' = 'menu';
  private pressa = false;
  /** Ouvido estourado, de 0 a 1, e em quantos segundos passa. */
  private surdo = 0;
  private cura = 1;
  private pulso = 0;
  private folego = 0;
  /** Quanto o fundo se encolhe por causa de um tiro ou estouro. */
  private encolhe = 0;

  /** Quanto de parede ha' entre o ouvido e o ponto. */
  parede: (p: Lugar) => number = () => 0;

  /** Baixa as gravacoes de `assets/sounds/`, se houver. Nao precisa de contexto, entao roda na carga. */
  async preloadShotSamples(): Promise<number> {
    this.crus ??= await fetchShotSamples();
    return this.crus.size;
  }

  /**
   * Precisa vir de um gesto da pessoa: antes disso o navegador nao deixa tocar.
   *
   * `externo` e' pros testes: com um OfflineAudioContext da' pra renderizar uma cena inteira
   * num buffer e MEDIR, em vez de depender de alguem escutando.
   */
  init(externo?: BaseAudioContext): void {
    if (this.mesa || (!externo && typeof AudioContext === 'undefined')) return;
    const mesa = this.mesa = new Mesa(this.fundicao, externo);
    mesa.parede = (p) => this.parede(p);
    this.musica = new Musica(mesa);
    this.ambiente = new Ambiente(mesa);
    this.volume = this.geral;
    this.volumeDaMusica = this.daMusica;
    this.fone = this.deFone;
    this.cena(this.onde);
    const crus = this.crus;
    if (crus?.size) {
      void decodeShotSamples(mesa.ctx, crus).then((banco) => {
        for (const [id, tomadas] of banco) {
          if (id === SHELL_KEY) this.fundicao.trocar('capsula', tomadas);
          else this.gravado(`tiro-${id}` as NomeDeSom, tomadas);
        }
      });
    }
  }

  /**
   * Gravacao no lugar do tiro feito aqui. Com poucas tomadas, cada copia leva por baixo um
   * tiro diferente dos nossos: a mesma gravacao doze vezes por segundo vira zumbido.
   */
  private gravado(nome: NomeDeSom, tomadas: AudioBuffer[]): void {
    const nossas = this.fundicao.tomadas(nome);
    if (tomadas.length >= 3) { this.fundicao.trocar(nome, tomadas.map((t) => misturar(t, null))); return; }
    this.fundicao.trocar(nome, nossas.map((n, i) => misturar(tomadas[i % tomadas.length]!, n)));
  }

  // ------------------------------------------------------------------
  // ajustes e ciclo de vida
  // ------------------------------------------------------------------

  private get aoVivo(): AudioContext | null {
    const c = this.mesa?.ctx;
    return typeof AudioContext !== 'undefined' && c instanceof AudioContext ? c : null;
  }

  resume(): void { const c = this.aoVivo; if (c && c.state !== 'running' && !document.hidden) void c.resume(); }
  suspend(): void { void this.aoVivo?.suspend(); }

  get volume(): number { return this.geral; }
  set volume(v: number) { this.geral = clamp(v, 0, 1); if (this.mesa) this.mesa.volume = this.geral; }
  set volumeDaMusica(v: number) { this.daMusica = clamp(v, 0, 1); if (this.mesa) this.mesa.musica = this.daMusica; }
  set fone(v: boolean) { this.deFone = v; if (this.mesa) this.mesa.fone = v; }

  /** Onde a pessoa esta': a musica, o fundo e o quanto se ouve do jogo dependem disso. */
  cena(onde: 'menu' | 'partida' | 'pausa'): void {
    this.onde = onde;
    const { mesa, musica } = this;
    if (!mesa || !musica) return;
    if (onde === 'menu') { mesa.silenciar(); this.surdo = 0; musica.intensidade = 0; musica.tocar('menu', 1.1); }
    if (onde === 'pausa') musica.pausar(); else if (onde === 'partida') musica.retomar();
    mesa.nivel('mundo', this.nivelDoMundo, 0.05);
    mesa.nivel('musica', onde === 'pausa' ? 0.4 : 1, 0.15);
  }

  /** Com o jogo acelerado ha' quatro vezes mais tiros por segundo: cada um vale menos. */
  private get nivelDoMundo(): number { return this.onde === 'pausa' ? 0 : this.pressa ? 0.35 : 1; }

  /** Partida nova: cala o que sobrou da outra, inclusive a musica. */
  comecar(): void {
    this.mesa?.silenciar();
    this.musica?.parar();
    if (this.musica) this.musica.intensidade = 0;
    this.surdo = 0;
    this.cena('partida');
  }

  /** Uma vez por quadro, com o relogio de verdade. */
  quadro(dt: number, m: Momento): void {
    const { mesa, musica } = this;
    if (!mesa || !musica || !this.ambiente) return;
    musica.quadro();
    this.ambiente.quadro(dt, this.ouvido, m.fechado, m.estaleiro, musica.tema === 'carga');
    mesa.lugar(m.fechado);
    const jogando = this.onde === 'partida';
    mesa.lentidao = jogando ? m.escala : 1;
    if (this.pressa !== m.pressa) { this.pressa = m.pressa; mesa.nivel('mundo', this.nivelDoMundo, 0.2); }

    this.surdo = Math.max(0, this.surdo - dt / this.cura);
    const morto = jogando && m.vida <= 0;
    const tapa = Math.max(this.surdo, jogando ? (1 - m.escala) * 0.7 : 0, morto ? 0.5 : 0, this.onde === 'pausa' ? 0.78 : 0);
    mesa.abafar(20000 * Math.pow(0.018, tapa), 0.06);

    this.encolhe = Math.max(0, this.encolhe - dt * 1.4);
    mesa.nivel('ambiente', (this.onde === 'menu' ? 1 : 0.7) * (1 - 0.6 * this.encolhe), 0.06);

    // Por um fio: o coracao aperta conforme a vida vai embora, e o ar falta.
    if (jogando && m.vida > 0 && m.vida < 0.35) {
      const aperto = 1 - m.vida / 0.35;
      this.pulso -= dt;
      if (this.pulso <= 0) { this.pulso = 1.02 - 0.4 * aperto; mesa.tocar('coracao', { db: -9 + 9 * aperto }); }
      this.folego -= dt;
      if (this.folego <= 0) { this.folego = 2.5 - 0.6 * aperto; if (aperto > 0.25) mesa.tocar('ofego', { db: -8 + 8 * aperto }); }
    } else { this.pulso = 0.25; this.folego = 1; }
  }

  /** Ondas e confronto: quanto o cerco aperta, de 0 a 1. A musica anda atras disso. */
  tensao(v: number): void {
    const { musica } = this;
    if (!musica) return;
    if (musica.tema !== 'combate') musica.tocar('combate', 0.75);
    musica.intensidade += (clamp(v, 0, 1) - musica.intensidade) * 0.02;
  }

  /** Onde estao os ouvidos: junto da camera. Uma vez por quadro. */
  setListener(pos: SoundPos, forward: SoundPos, up: SoundPos): void {
    this.ouvido.x = pos.x; this.ouvido.y = pos.y; this.ouvido.z = pos.z;
    this.mesa?.ouvir(pos, forward, up);
  }

  private toca(nome: NomeDeSom, t?: Parameters<Mesa['tocar']>[1]): void { this.mesa?.tocar(nome, t); }
  private toque(qual: NomeDeVinheta, db?: number): void { this.musica?.vinheta(qual, db); }

  /**
   * Ha' lugar pra mais um destes? Nove chumbos batem na parede no mesmo quadro, e nove
   * copias do mesmo som somadas sao um estouro, e nao nove impactos.
   */
  private cabe(chave: string, intervalo: number): boolean {
    const t = this.mesa?.agora ?? 0;
    if (t - (this.ultimos.get(chave) ?? -1) < intervalo) return false;
    this.ultimos.set(chave, t);
    return true;
  }

  private longe(p: Lugar): number { return this.mesa?.distancia(p) ?? 0; }

  /** O ouvido leva um tranco: fecha na hora e reabre em `segundos`. */
  private ensurdecer(quanto: number, segundos: number): void {
    if (quanto <= this.surdo) return;
    this.surdo = clamp(quanto, 0, 1);
    this.cura = segundos / this.surdo;
  }

  // ================= armas =================

  /** Disparo: colado no ouvido se for seu, com lugar no mundo se for dos outros. */
  shot(id: WeaponId, at?: SoundPos): void {
    const nome = `tiro-${id}`;
    this.toca(nome in CATALOGO ? (nome as NomeDeSom) : 'tiro-pistol', at && { em: at });
    this.encolhe = Math.min(1, this.encolhe + (at ? 0.25 : 0.7));
  }

  dryFire(): void { this.toca('seco'); }

  /**
   * As maos na arma: pente saindo, pente entrando, ferrolho puxado e solto. Quem diz a hora
   * e' a sequencia da propria arma (`empunhaduras.ts`), entao o som cai junto com o gesto.
   */
  mao(som: SomDaMao): void { this.toca(som); }

  /** Alguem recarregando perto: pente fora, pente dentro, ferrolho. Da' pra decidir avancar por isto. */
  recargaDe(at: SoundPos, dura: number): void {
    if (this.longe(at) > 14) return;
    ([['solta', 0.12], ['encaixa', 0.58], ['bate', 0.86]] as const).forEach(([som, k]) => this.toca(som, { em: at, quando: dura * k, db: 3 }));
  }

  weaponSwitch(id?: WeaponId): void { this.toca('saca', { taxa: (id && SACA[id]) ?? 1 }); }

  /** Bala na parede, com a voz do material. `zuniu`: ela saiu de raspao. */
  impact(at: SoundPos, casca: Casca, zuniu = false): void {
    const longe = this.longe(at);
    if (longe > 48 || !this.cabe(longe < 14 ? 'impacto' : 'impacto-longe', longe < 14 ? 0.022 : 0.06)) return;
    this.toca(`impacto-${casca}`, { em: at });
    if (zuniu && this.cabe('ricochete', 0.25)) this.toca('ricochete', { em: at, quando: 0.012 });
  }

  /** Bala passando rente a` cabeca. */
  zunido(at: SoundPos): void { if (this.cabe('zunido', 0.07)) this.toca('zunido', { em: at }); }

  /** Capsula caindo no chao; a da escopeta e' plastico, e nao tilinta. */
  shellDrop(at?: SoundPos, plastico = false): void {
    if (this.cabe('capsula', 0.03)) this.toca(plastico ? 'capsula-plastico' : 'capsula', at && { em: at });
  }

  armaNoChao(at: SoundPos): void { if (this.cabe('arma-chao', 0.09)) this.toca('arma-chao', { em: at }); }
  /** Corpo desabando: o baque do tronco e o equipamento junto. */
  corpoNoChao(at: SoundPos, forte = 1): void { if (this.cabe('corpo', 0.12)) this.toca('corpo-chao', { em: at, db: 20 * Math.log10(forte) }); }

  // ================= acertos =================

  hitFlesh(head: boolean, at?: SoundPos): void {
    this.toca(head ? 'carne-cabeca' : 'carne', at && { em: at });
    if (at && Math.random() < 0.4 && this.cabe('gemido', 0.35)) this.toca('dor', { em: at, quando: 0.03 });
  }

  /** Confirmacao de acerto: seca e sem lugar, e' informacao. */
  hitmarker(head: boolean): void { this.toca(head ? 'acerto-cabeca' : 'acerto'); }

  /** Abate seu: marretada no casco, um degrau acima a cada um da sequencia. */
  abate(sequencia: number, cabeca: boolean): void {
    this.toca('bigorna', { taxa: Math.pow(2, DEGRAUS[Math.min(sequencia, DEGRAUS.length) - 1]! / 12) });
    if (cabeca) this.toca('acerto-cabeca', { quando: 0.05, db: -4, taxa: 1.19 });
  }

  playerHurt(): void {
    this.toca('carne', { barra: 'tela', db: -2 });
    if (this.cabe('minha-dor', 0.4)) this.toca('dor', { db: -5, taxa: 0.96 });
  }

  playerDeath(): void {
    this.toca('morte', { db: -4, taxa: 0.94 });
    this.lenta(0);
  }

  /** O mundo prende a respiracao: a camera lenta entrou. */
  lenta(db = -5): void { this.toca('grave-lento', { db }); }

  // ================= corpo =================

  footstep(piso: Piso): void { this.toca(`passo-${piso}`, { db: -8 }); }
  jump(): void { this.toca('pulo', { db: -5 }); }
  land(force: number, piso: Piso): void { this.toca(`tombo-${piso}`, { db: clamp(-16 + force * 0.75, -13, 0) }); }

  /** Passo dos outros. `amigo`: um pouco mais baixo, pra nao cobrir quem importa. */
  enemyStep(at: SoundPos, piso: Piso, amigo = false): void {
    if (this.longe(at) < PASSO_ALCANCE) this.toca(`passo-${piso}`, { em: at, db: amigo ? -5 : 0 });
  }

  enemyDeath(at: SoundPos): void { this.toca('morte', { em: at }); }
  /** Alguem da horda chegou. */
  enemyAlert(at: SoundPos): void { if (this.cabe('rosnado', 0.6)) this.toca('rosnado', { em: at }); }

  // ================= faca e granadas =================

  knifeSwing(heavy: boolean, at?: SoundPos): void { this.toca(heavy ? 'faca-ar-forte' : 'faca-ar', at && { em: at }); }
  knifeHit(flesh: boolean, at?: SoundPos): void { this.toca(flesh ? 'facada' : 'faca-parede', at && { em: at }); }

  grenadeThrow(): void { this.toca('pino'); this.toca('arremesso', { quando: 0.1 }); }
  grenadeBounce(at: SoundPos, forca = 8): void { if (this.cabe('quica', 0.04)) this.toca('quica', { em: at, db: clamp(-14 + forca * 1.6, -14, 0) }); }
  splash(at: SoundPos): void { this.toca('mergulho', { em: at }); }

  explosion(at: SoundPos, big = false): void {
    this.toca(big ? 'explosao-carga' : 'explosao', { em: at });
    this.encolhe = 1;
    const perto = 1 - this.longe(at) / (big ? 34 : 13);
    if (perto > 0) { this.ensurdecer(0.35 + 0.5 * perto, big ? 3.2 : 1.7); if (perto > 0.45) this.toca('zumbido', { db: -14 + 10 * perto }); }
  }

  flashPop(at: SoundPos): void { this.toca('clarao', { em: at }); this.encolhe = 1; }
  /** Tomou o clarao: o mundo some junto com a vista, e volta com ela. */
  flashRing(strength: number): void {
    if (strength <= 0.05) return;
    this.ensurdecer(0.35 + 0.6 * strength, 0.8 + 3 * strength);
    this.toca('zumbido', { db: -10 + 10 * Math.min(1, strength) });
  }
  smokePop(at: SoundPos): void { this.toca('gas', { em: at }); }

  // ================= itens, loja, radio =================

  pickup(kind: 'health' | 'ammo' | 'weapon'): void {
    if (kind === 'health') this.toca('mala');
    else { this.toca(kind === 'weapon' ? 'saca' : 'cartucho', { db: 2 }); this.toca(kind === 'weapon' ? 'bate' : 'encaixa', { quando: 0.09 }); }
  }
  buy(): void { this.toca('compra'); }
  deny(): void { if (this.cabe('nega', 0.15)) this.toca('nega'); }
  radio(): void { if (this.cabe('radio', 0.3)) this.toca('radio'); }
  clique(): void { this.toca('clique'); }
  passa(): void { if (this.cabe('passa', 0.04)) this.toca('passa'); }

  // ================= a carga =================

  /** Bipe da carga armada. Nos ultimos segundos ele sobe de tom, pra se saber sem olhar. */
  bombBeep(at: SoundPos, falta: number): void { this.toca('bipe', { em: at, taxa: 1 + 0.26 * clamp(1 - falta / 10, 0, 1) }); }

  /** Voce digitando, ou cortando o fio. */
  progressTick(defusing: boolean): void { this.dedos(defusing); }
  /** O mesmo, vindo de outra pessoa: tem lugar no mundo, e e' assim que se descobre um desarme. */
  progressTickAt(defusing: boolean, at: SoundPos): void { this.dedos(defusing, at); }
  private dedos(defusing: boolean, em?: SoundPos): void {
    this.toca(defusing ? 'alicate' : 'tecla', { em, taxa: defusing ? 1 : TECLAS[Math.floor(Math.random() * TECLAS.length)] });
  }

  bombPlanted(): void { this.toque('armada'); }
  bombDefused(): void { this.musica?.parar(); this.toque('desarmada'); }
  /** Faltam `segundos`: a musica entra e corre com o relogio. */
  cargaNoFim(segundos: number): void { this.musica?.tocar('carga', 0.75, segundos); this.musica?.subir(segundos); }

  // ================= rodada e onda =================

  /** A compra abriu, por `segundos`: a musica cresce e corta na hora de valer. */
  compraAberta(segundos: number): void {
    this.toque('aviso');
    this.musica?.tocar('compra', 0.8, segundos);
    this.musica?.subir(segundos);
  }
  roundStart(): void { this.musica?.parar(); this.toque('rodada'); }
  roundEnd(won: boolean): void { this.musica?.parar(); this.toque(won ? 'venceu' : 'perdeu'); }
  waveStart(): void { this.toque('onda'); }
  waveClear(): void { this.toque('limpa'); }
}

/** Gravacao com o pico no mesmo lugar dos nossos sons e, por baixo dela, um pouco de `nosso`. */
function misturar(grava: AudioBuffer, nosso: AudioBuffer | null): AudioBuffer {
  const canais = grava.numberOfChannels, taxa = grava.sampleRate;
  const b = new AudioBuffer({ length: grava.length, numberOfChannels: canais, sampleRate: taxa });
  const pico = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-6);
  let teto = 1e-6;
  for (let c = 0; c < canais; c++) teto = Math.max(teto, pico(grava.getChannelData(c)));
  const cobre = nosso?.getChannelData(0), k = (nosso?.sampleRate ?? taxa) / taxa, baixo = linear(-11);
  let alto = 1e-6;
  for (let c = 0; c < canais; c++) {
    const d = b.getChannelData(c), g = grava.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] = g[i]! / teto + (cobre?.[Math.floor(i * k)] ?? 0) * baixo;
    alto = Math.max(alto, pico(d));
  }
  for (let c = 0; c < canais; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i++) d[i]! /= alto; }
  return b;
}
