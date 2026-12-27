import type * as THREE from 'three';
import { COMP, REDE, type BotLevel } from '../config';
import { lerAcontecimento, lerPedido, type Acontecimento, type Pedido } from '../rede/conversa';
import {
  escreverPose, escreverRelogios, lerPose, lerRelogios, poseVazia, Rastro, RelogioDaTela, relogiosVazios, Remoto, TAM_POSE, TAM_RELOGIOS,
} from '../rede/retrato';
import { Rede, type EventosDaRede, type Motivo, type Papel, type Par } from '../rede/Rede';
import type { RodadaJogada } from '../ui/Placar';
import { nomeDeBot, type Assento, type Competitive, type RedeDaPartida } from './Competitive';
import { otherTeam, type Team } from './types';

/**
 * A partida com gente de longe: quem esta' na sala, onde cada um senta, e o que vai e volta.
 *
 * Quem criou a sala joga a partida de VERDADE: e' na pagina dele que os bots pensam, o dano vale e
 * a rodada acaba. As outras mostram. Cada um manda no proprio corpo (andar esperando resposta de
 * longe seria horrivel) e diz onde esta'; o resto ele pede.
 *
 * Por causa da viagem, ninguem ve' ninguem no lugar em que esta' agora. A tela de cada um fica
 * um tico no passado, de proposito (`RelogioDaTela`), pra sempre ter a foto de antes e a de depois
 * e andar liso entre as duas. O que se ve' e se ouve (tiro, queda, explosao) espera a mesma hora
 * das fotos; o que e' so' com voce (dano, dinheiro) vale na chegada.
 */

const ASSENTOS = COMP.teamSize * 2;
const agora = (): number => performance.now() / 1000;

/** Alguem na sala. */
export interface Gente { id: number; nome: string; dona: boolean; ping: number }

/** O que a sala pede ao resto do jogo. */
export interface CasaDaSala {
  readonly comp: Competitive;
  /** Comeca a partida nesta pagina (ou voce entra no meio de uma). */
  comecar(assentos: readonly Assento[], meu: number, historico: readonly RodadaJogada[]): void;
  /** A partida parou nesta pagina sem chegar ao fim (`caiu`: foi a sua ligacao): volta pra sala. */
  parou(caiu: boolean): void;
  /** Mudou quem esta' na sala, um lugar, o nivel. */
  mudou(): void;
  aviso(titulo: string, detalhe: string): void;
  acabou(motivo: Motivo): void;
}

/** Uma visita, vista por quem criou a sala. */
interface Visita {
  readonly par: Par;
  id: number;
  nome: string;
  /** Esta' na partida, e nao so' na sala esperando a proxima rodada. */
  dentro: boolean;
  readonly remoto: Remoto;
  readonly rastro: Rastro;
  readonly relogio: RelogioDaTela;
}

/** Primeiro byte dos pacotes rapidos. */
const FOTO = 1, MINHA = 2;
const CABECA = 9;

/** Vale na chegada: o resto espera a hora da tela. */
const NA_HORA = new Set<Acontecimento['t']>([
  'sala', 'comecar', 'parou', 'assento', 'rodada', 'prontos', 'tabela', 'dano', 'acerto', 'grana', 'bolsa', 'radio',
]);

/** Quanto (s) um tiro pode voltar no tempo pra ser conferido. */
const VOLTA_ATE = 0.7;

export class Online implements RedeDaPartida, EventosDaRede {
  readonly espelho: boolean;
  readonly rede: Rede;
  /** O servidor respondeu: a sala existe. */
  aberta = false;
  gente: Gente[] = [];
  /** O seu lugar na sala. -1: ainda nao tem. */
  meu = -1;
  nivel: BotLevel = 'normal';
  /** Ha' uma partida em curso na sala, com voce nela ou nao. */
  jogando = false;
  /** Voce esta' nela. */
  dentro = false;

  private readonly visitas = new Map<Par, Visita>();
  private readonly pose = poseVazia();
  private readonly relogios = relogiosVazios();
  private readonly buf = new Uint8Array(CABECA + TAM_RELOGIOS + TAM_POSE * ASSENTOS);
  private readonly ver = new DataView(this.buf.buffer);
  private proximaSala = 0;
  private proximaTabela = 0;

  // ---- em quem criou a sala ----
  /** Onde cada um esteve no ultimo segundo e pouco: o que as visitas viram, e quando. */
  private readonly historia = Array.from({ length: ASSENTOS }, () => new Rastro());
  private readonly fantasma = new Remoto(false);
  private proximaFoto = 0;
  /** Pelo servidor vai menos: cada mensagem que chega la' conta na cota. */
  private proximaReserva = 0;

  // ---- numa visita ----
  private readonly relogio = new RelogioDaTela(1 / REDE.retratos);
  private readonly rastros = Array.from({ length: ASSENTOS }, () => new Rastro());
  private readonly corpos = Array.from({ length: ASSENTOS }, () => new Remoto(false));
  private readonly fila: { h: number; a: Acontecimento }[] = [];
  private rodada = -1;
  private temFoto = false;
  private proximaMinha = 0;

  constructor(papel: Papel, readonly codigo: string, chave: string, public nome: string, private readonly casa: CasaDaSala) {
    this.espelho = papel === 'visita';
    if (!this.espelho) { this.meu = 0; this.nivel = casa.comp.skillLevel; }
    this.rede = new Rede(papel, codigo, chave, this);
    if (!this.espelho) this.refazer();
  }

  get dona(): string { return this.gente.find((g) => g.dona)?.nome ?? ''; }

  // ==================================================================
  // a sala
  // ==================================================================

  pronta(): void {
    this.aberta = true;
    if (this.espelho) this.apresentar();
    this.casa.mudou();
  }

  private apresentar(): void { this.pedir({ t: 'ola', nome: this.nome }); }

  entrou(par: Par, novo: boolean): void {
    if (!novo) return;
    if (this.espelho) {
      // Fiquei fora tempo demais e um bot assumiu: entro de novo, como quem chega.
      if (this.dentro) this.casa.parou(true);
      this.apresentar();
      return;
    }
    const velha = this.visitas.get(par);
    if (velha?.dentro) this.entregarAoBot(velha);
    if (velha) return;
    this.visitas.set(par, {
      par, id: -1, nome: '', dentro: false, remoto: new Remoto(true), rastro: new Rastro(), relogio: new RelogioDaTela(1 / REDE.meus),
    });
  }

  saiu(par: Par): void {
    const v = this.visitas.get(par);
    if (!v) return;
    this.visitas.delete(par);
    if (v.dentro) this.entregarAoBot(v);
    if (v.nome) this.casa.aviso(`${v.nome} saiu`, this.dentro ? 'Um bot assume o lugar.' : '');
    this.refazer();
  }

  acabou(motivo: Motivo): void { this.casa.acabou(motivo); }

  fechar(): void { this.rede.fechar(); }

  /** Refaz a lista de quem criou a sala e conta pra todo mundo. */
  private refazer(): void {
    const ping = (p: Par): number => Math.min(9999, Math.round(p.ping * 1000));
    this.gente = [
      { id: this.meu, nome: this.nome, dona: true, ping: 0 },
      ...[...this.visitas.values()].filter((v) => v.id >= 0).map((v) => ({ id: v.id, nome: v.nome, dona: false, ping: ping(v.par) })),
    ].sort((a, b) => a.id - b.id);
    for (const v of this.visitas.values()) {
      if (v.id >= 0) this.dizer(v.par, { t: 'sala', voce: v.id, nivel: this.nivel, jogando: this.jogando, gente: this.gente });
    }
    this.proximaSala = agora() + 2;
    this.casa.mudou();
  }

  private ocupado(id: number): boolean { return id === this.meu || [...this.visitas.values()].some((v) => v.id === id); }

  /** Primeiro lugar livre do time com menos gente. */
  private vaga(): number {
    const livres = Array.from({ length: ASSENTOS }, (_, id) => id).filter((id) => !this.ocupado(id));
    const lado = (id: number): number => Math.floor(id / COMP.teamSize);
    const gente = [0, 0];
    for (let id = 0; id < ASSENTOS; id++) if (this.ocupado(id)) gente[lado(id)]!++;
    return livres.sort((a, b) => gente[lado(a)]! - gente[lado(b)]! || a - b)[0] ?? -1;
  }

  /** Dois com o mesmo nome no placar, ninguem sabe quem matou quem. */
  private semRepetir(nome: string, menos: Visita | null): string {
    const usados = new Set([this.nome, ...[...this.visitas.values()].filter((v) => v !== menos).map((v) => v.nome)].map((n) => n.toLowerCase()));
    let n = nome;
    for (let k = 2; usados.has(n.toLowerCase()); k++) n = `${nome.slice(0, 13 - String(k).length)} ${k}`;
    return n;
  }

  /** Sentar noutro lugar vazio. */
  sentar(id: number): void {
    if (this.dentro || id === this.meu || this.gente.some((g) => g.id === id)) return;
    if (this.espelho) { this.pedir({ t: 'lugar', id }); return; }
    this.meu = id;
    this.refazer();
  }

  mudarNivel(n: BotLevel): void {
    if (this.espelho || n === this.nivel) return;
    this.nivel = n;
    this.refazer();
  }

  // ==================================================================
  // a partida, em quem criou a sala
  // ==================================================================

  /** Comeca, com bots onde nao ha' ninguem. */
  comecar(): void {
    if (this.espelho || this.jogando) return;
    const nomes = new Set<string>(this.gente.map((g) => g.nome.toLowerCase()));
    const assentos = Array.from({ length: ASSENTOS }, (_, id): Assento => {
      const g = this.gente.find((x) => x.id === id);
      const nome = g?.nome ?? nomeDeBot(nomes);
      nomes.add(nome.toLowerCase());
      return { id, nome, time: id < COMP.teamSize ? 'atk' : 'def', humano: g !== undefined };
    });
    this.jogando = this.dentro = true;
    for (const h of this.historia) h.limpar();
    for (const v of this.visitas.values()) {
      if (v.id < 0) continue;
      this.zerarVisita(v);
      this.dizer(v.par, { t: 'comecar', voce: v.id, assentos, historico: [] });
      v.dentro = true;
    }
    this.casa.comecar(assentos, this.meu, []);
    this.refazer();
  }

  private zerarVisita(v: Visita): void {
    v.rastro.limpar();
    v.relogio.zerar();
  }

  /** Quem chegou no meio senta no comeco da rodada, no lugar de um bot. */
  antesDaRodada(): void {
    const { comp } = this.casa;
    for (const v of this.visitas.values()) {
      if (v.dentro || v.id < 0) continue;
      this.zerarVisita(v);
      comp.assumir(v.id, v.nome, true);
      this.dizer(v.par, { t: 'comecar', voce: v.id, assentos: comp.fichas(), historico: comp.rodadas(v.id) });
      v.dentro = true;
      this.casa.aviso(`${v.nome} entrou`, 'No lugar de um bot.');
    }
  }

  private entregarAoBot(v: Visita): void {
    v.dentro = false;
    const nomes = new Set(this.casa.comp.fichas().map((f) => f.nome.toLowerCase()));
    this.casa.comp.assumir(v.id, nomeDeBot(nomes), false);
  }

  /** A partida acabou nesta pagina, no fim ou no meio. */
  partidaAcabou(): void {
    if (!this.dentro) return;
    if (this.espelho) { this.sairDaPartida(); return; }
    // Quem ficou sem o fim (quem criou a sala largou a partida) volta junto pra sala.
    for (const v of this.visitas.values()) { if (v.dentro) this.dizer(v.par, { t: 'parou' }); v.dentro = false; }
    this.jogando = this.dentro = false;
    this.refazer();
  }

  // ---- `RedeDaPartida` ----

  remoto(id: number): Remoto | null {
    if (this.espelho) return id === this.meu ? null : this.corpos[id]!;
    for (const v of this.visitas.values()) if (v.id === id) return v.remoto;
    return null;
  }

  conta(a: Acontecimento, so?: number, menos?: number): void {
    for (const v of this.visitas.values()) if (v.dentro && v.id !== menos && (so === undefined || v.id === so)) this.dizer(v.par, a);
  }

  pede(p: Pedido): void { if (this.dentro) this.pedir(p); }

  get hora(): number { return this.relogio.agora; }

  ondeEstava(id: number, hora: number): THREE.Vector3 | null {
    const h = this.historia[id]!;
    return h.em(Math.max(hora, agora() - VOLTA_ATE), this.fantasma) ? this.fantasma.pos : null;
  }

  viagem(id: number): number {
    for (const v of this.visitas.values()) if (v.id === id) return Math.min(0.3, v.par.ping / 2);
    return 0;
  }

  // ==================================================================
  // o que vai e volta
  // ==================================================================

  private dizer(par: Par, a: Acontecimento): void { this.rede.dizer(par, [Math.round(agora() * 1000) / 1000, a]); }
  private pedir(p: Pedido): void { this.rede.dizer(this.rede.dona, p); }

  recado(par: Par, m: unknown): void {
    try {
      if (this.espelho) {
        const [h, a] = m as [unknown, unknown];
        if (typeof h === 'number') this.ouvir(h, lerAcontecimento(a));
      } else this.atender(par, lerPedido(m));
    } catch (e) { console.warn('[online]', e); }
  }

  /** Em quem criou a sala: um pedido. */
  private atender(par: Par, m: Pedido): void {
    const v = this.visitas.get(par);
    if (!v) return;
    if (m.t === 'ola') {
      const nome = this.semRepetir(m.nome.replace(/[<>&]/g, '').replace(/\s+/g, ' ').trim() || 'Convidado', v);
      const chegou = v.id < 0;
      v.nome = nome;
      if (chegou) v.id = this.vaga();
      if (v.id < 0) return;
      if (chegou && !this.dentro) this.casa.aviso(`${nome} chegou`, '');
      else if (chegou) this.casa.aviso(`${nome} chegou`, 'Entra na proxima rodada.');
      this.refazer();
    } else if (m.t === 'lugar') {
      if (v.dentro || v.id < 0 || this.ocupado(m.id)) return;
      v.id = m.id;
      this.refazer();
    } else if (v.dentro) this.casa.comp.pediu(v.id, m);
  }

  /** Numa visita: algo aconteceu. */
  private ouvir(h: number, a: Acontecimento): void {
    const { comp } = this.casa;
    switch (a.t) {
      case 'sala':
        this.meu = this.dentro ? this.meu : a.voce;
        this.gente = a.gente;
        this.nivel = a.nivel;
        this.jogando = a.jogando;
        this.casa.mudou();
        return;
      case 'comecar': {
        this.meu = a.voce;
        this.jogando = this.dentro = true;
        this.rodada = -1;
        this.fila.length = 0;
        this.limparRastros();
        this.casa.comecar(a.assentos, a.voce, a.historico.map((r) => ({ vencedor: r.v, como: r.como, nossa: r.nossa })));
        return;
      }
      case 'parou':
        if (!this.dentro || this.fila.some((x) => x.a.t === 'acabou')) return;
        this.casa.parou(false);
        return;
    }
    if (!this.dentro) return;
    // Abate em que voce esta' no meio nao espera: seria atirar mais um pente em quem ja' caiu.
    if (NA_HORA.has(a.t) || (a.t === 'abate' && (a.v === this.meu || a.q === this.meu))) {
      if (a.t === 'rodada') { this.descarregar(Infinity); this.limparRastros(); this.rodada = a.n; }
      if (this.dentro) comp.aconteceu(a);
    } else this.fila.push({ h, a });
  }

  /** O que ja' chegou na hora da tela. */
  private descarregar(ate: number): void {
    while (this.dentro && this.fila.length > 0 && this.fila[0]!.h <= ate) this.casa.comp.aconteceu(this.fila.shift()!.a);
  }

  private limparRastros(): void { for (const r of this.rastros) r.limpar(); }

  private sairDaPartida(): void {
    this.dentro = false;
    this.fila.length = 0;
    this.limparRastros();
  }

  /** Uma foto chegou. */
  retrato(par: Par, b: DataView): void {
    if (b.byteLength < CABECA) return;
    const aqui = agora(), que = b.getUint8(0), t = b.getFloat64(1);
    // Hora que nao e' numero estragaria o relogio dela, e com ele o corpo dela aqui.
    if (!Number.isFinite(t)) return;
    if (this.espelho) {
      if (que !== FOTO || !this.dentro || b.byteLength < this.buf.length) return;
      this.relogio.chegou(t, aqui);
      // Foto da rodada passada, ou de uma que o recado ainda nao contou: os lugares sao outros.
      if (b.getUint8(CABECA) !== (this.rodada & 255)) return;
      if (t > this.rastros[this.meu === 0 ? 1 : 0]!.ultimo) {
        lerRelogios(b, CABECA, this.relogios);
        this.relogios.rodada = this.rodada;
        this.temFoto = true;
      }
      for (let id = 0, em = CABECA + TAM_RELOGIOS; id < ASSENTOS; id++) {
        em = lerPose(b, em, this.pose);
        if (id !== this.meu) this.rastros[id]!.por(t, this.pose);
      }
      return;
    }
    const v = this.visitas.get(par);
    if (que !== MINHA || !v?.dentro || b.byteLength < CABECA + 3 + TAM_POSE) return;
    v.relogio.chegou(t, aqui);
    if (b.getUint8(CABECA) !== (this.casa.comp.rodadaAgora & 255)) return;
    lerPose(b, CABECA + 1, this.pose);
    if (v.rastro.por(t, this.pose)) v.remoto.reserva = b.getUint16(CABECA + 1 + TAM_POSE);
  }

  // ==================================================================
  // por quadro
  // ==================================================================

  /** Sempre, com partida ou sem. */
  passo(): void {
    this.rede.passo();
    if (this.espelho) return;
    const t = agora();
    if (this.dentro) {
      if (t > this.proximaTabela) {
        this.proximaTabela = t + 1;
        const { comp } = this.casa;
        for (const v of this.visitas.values()) {
          if (!v.dentro) continue;
          comp.setPing(v.id, v.par.ping * 1000);
          this.dizer(v.par, comp.tabela(v.id));
        }
      }
    } else if (t > this.proximaSala) this.refazer();
  }

  /** Antes do passo da partida: poe cada corpo onde a tela deve mostrar. */
  antes(dt: number): void {
    const aqui = agora();
    if (this.espelho) {
      this.descarregar(this.relogio.andar(dt, aqui));
      if (!this.dentro) return;
      for (let id = 0; id < ASSENTOS; id++) if (id !== this.meu) this.rastros[id]!.em(this.relogio.agora, this.corpos[id]!);
      if (this.temFoto) { this.temFoto = false; this.casa.comp.acertarRelogios(this.relogios); }
      return;
    }
    for (const v of this.visitas.values()) if (v.dentro) v.rastro.em(v.relogio.andar(dt, aqui), v.remoto);
  }

  /** Depois dele: conta onde todo mundo ficou. */
  depois(): void {
    if (!this.dentro) return;
    const t = agora();
    if (this.espelho) this.mandarMinha(t); else this.mandarFotos(t);
  }

  private mandarMinha(t: number): void {
    if (t < this.proximaMinha || this.rodada < 0) return;
    const { rede } = this;
    this.proximaMinha = Math.max(this.proximaMinha + 1 / (rede.direto(rede.dona) ? REDE.meus : REDE.reserva), t - 0.05);
    const { comp } = this.casa;
    this.ver.setUint8(0, MINHA);
    this.ver.setFloat64(1, t);
    this.ver.setUint8(CABECA, this.rodada & 255);
    comp.pose(this.meu, this.pose);
    const em = escreverPose(this.ver, CABECA + 1, this.pose);
    this.ver.setUint16(em, comp.reservaNaMao);
    rede.mandar(rede.dona, this.buf.slice(0, em + 2));
  }

  private mandarFotos(t: number): void {
    if (t < this.proximaFoto) return;
    this.proximaFoto = Math.max(this.proximaFoto + 1 / REDE.retratos, t - 0.05);
    const { comp } = this.casa;
    this.ver.setUint8(0, FOTO);
    this.ver.setFloat64(1, t);
    for (let id = 0, em = CABECA + TAM_RELOGIOS; id < ASSENTOS; id++) {
      comp.pose(id, this.pose);
      this.historia[id]!.por(t, this.pose);
      em = escreverPose(this.ver, em, this.pose);
    }
    const reserva = t >= this.proximaReserva;
    if (reserva) this.proximaReserva = Math.max(this.proximaReserva + 1 / REDE.reserva, t - 0.05);
    // Uma foto por lado: cada time so' sabe do adversario que alguem dele esta' vendo (`vistos`).
    for (const time of ['atk', 'def'] as const) {
      const quem: Par[] = [];
      for (const v of this.visitas.values()) {
        if (v.dentro && comp.timeDe(v.id) === time && (reserva || this.rede.direto(v.par))) quem.push(v.par);
      }
      if (quem.length === 0) continue;
      comp.lerRelogios(this.relogios, time);
      escreverRelogios(this.ver, CABECA, this.relogios);
      this.rede.mandarVarias(quem, this.buf.slice());
    }
  }
}

/** O lado em que o assento `id` comeca a partida. */
export const ladoDoAssento = (id: number): Team => (id < COMP.teamSize ? 'atk' : otherTeam('atk'));
