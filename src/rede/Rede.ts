import { REDE } from '../config';
import { Fio } from './Fio';

/**
 * A ligacao entre as pessoas de uma sala.
 *
 * E' uma ESTRELA: a dona (quem criou) fala com cada visita, e visita so' fala com a dona. Todo par
 * comeca pelo tubo do servidor (`servidor/`), que funciona em qualquer rede, e tenta ao mesmo
 * tempo um canal direto. Abriu, o jogo muda pra ele sem parar; calou, volta pro tubo. Quem usa
 * esta classe nao fica sabendo por onde foi.
 *
 * Dois jeitos de falar:
 * - `dizer`: recado que TEM que chegar, na ordem (compra, tiro, abate). Vai pelo `Fio`;
 * - `mandar`: retrato que so' vale agora (posicao). Perdeu, o proximo ja' vem ai'.
 */

export type Papel = 'dona' | 'visita';
export type Motivo = 'ocupada' | 'cheia' | 'naoExiste' | 'versao' | 'fechou' | 'excesso' | 'semServidor' | 'outraAba';

export interface EventosDaRede {
  /**
   * Chegou gente. `novo`: do lado de la' ninguem sabe de nada ainda. Numa visita o par e' a dona,
   * e isto so' acontece quando a ligacao caiu por tempo demais e a conversa recomeca do zero.
   */
  entrou(par: Par, novo: boolean): void;
  saiu(par: Par): void;
  recado(par: Par, recado: unknown): void;
  retrato(par: Par, b: DataView): void;
  /** O tubo com o servidor abriu pela primeira vez: a sala existe, ou deu pra entrar nela. */
  pronta(): void;
  /** Acabou, e nao vai tentar de novo. */
  acabou(motivo: Motivo): void;
}

/** Numeros que o servidor usa ao fechar (ver `servidor/src/index.js`). */
const MOTIVOS: Readonly<Record<number, Motivo>> = {
  4001: 'ocupada', 4003: 'cheia', 4004: 'naoExiste', 4005: 'versao', 4006: 'fechou', 4008: 'excesso', 4009: 'outraAba', 4010: 'versao',
};

/** Primeiro byte dos pacotes que sao da propria rede, e nao do jogo. */
const PING = 250, PONG = 251;
/** No lugar do numero da visita: o pacote vai pras que estiverem marcadas nos dois bytes seguintes. */
const VARIAS = 255;

export class Par {
  /** O numero dele no servidor. A dona e' sempre 0. */
  id: number;
  /** Ida e volta, em segundos. Zero ate' a primeira medida. */
  ping = 0;
  /** O servidor ainda o alcanca. */
  noTubo = true;
  /** Desde quando nao ha' caminho nenhum ate' ele, ou 0. */
  sumiu = 0;
  /** Ultima vez que veio algo pelo canal direto. */
  ouvidoDireto = -99;
  pc: RTCPeerConnection | null = null;
  certo: RTCDataChannel | null = null;
  rapido: RTCDataChannel | null = null;
  tentativa = 0;
  tentouEm = -99;
  gelo: RTCIceCandidateInit[] = [];
  mandouLote = -1;
  pingou = -99;
  /** O caminho do ultimo pacote: mudou, o `Fio` repete o que nao foi confirmado. */
  iaDireto = false;
  constructor(id: number, readonly chave: string, public vida: string, public fio: Fio) { this.id = id; }

  get aberto(): boolean { return this.certo?.readyState === 'open' && this.rapido?.readyState === 'open'; }
}

const agora = (): number => performance.now() / 1000;

/** Uma identidade qualquer, que nao diz nada de ninguem. */
export const chaveNova = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const codigoNovo = (): string => Array.from(crypto.getRandomValues(new Uint32Array(5)), (n) => LETRAS[n % LETRAS.length]).join('');

/** O que a pessoa digitou, colou (codigo ou link inteiro) ou ditou, virando codigo. Vazio se nao da'. */
export function lerCodigo(texto: string): string {
  const link = /sala=([a-z0-9]+)/i.exec(texto);
  const c = (link ? link[1]! : texto).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 5 && [...c].every((l) => LETRAS.includes(l)) ? c : '';
}

export class Rede {
  readonly pares = new Map<string, Par>();
  private ws: WebSocket | null = null;
  private tentativas = 0;
  private religaEm = 0;
  private jaAbriu = false;
  private morta = false;
  private wsPing = 0;
  private wsOuvido = 0;
  /** Depois de "a sala fechou", so' o canal direto segura a partida: tenta voltar devagar. */
  private orfa = false;

  constructor(
    readonly papel: Papel, readonly codigo: string, private readonly chave: string,
    private readonly eventos: EventosDaRede,
  ) {
    if (papel === 'visita') this.novoPar(0, 'dona', 'dona');
    this.ligarTubo();
  }

  /** So' na visita: a dona da sala. */
  get dona(): Par { return this.pares.get('dona')!; }

  // ------------------------------------------------------------------
  // o que o jogo usa
  // ------------------------------------------------------------------

  dizer(par: Par, recado: unknown): void { par.fio.dizer(recado); }
  dizerATodos(recado: unknown, menos: Par | null = null): void {
    for (const p of this.pares.values()) if (p !== menos) p.fio.dizer(recado);
  }

  /** `false` se nao foi: caminho entupido, ou nenhum. */
  mandar(par: Par, b: Uint8Array<ArrayBuffer>): boolean {
    if (this.direto(par)) {
      if (par.rapido!.bufferedAmount > 60_000) return false;
      try { par.rapido!.send(b); return true; } catch { return false; }
    }
    if (!par.noTubo || this.ws?.readyState !== WebSocket.OPEN || this.ws.bufferedAmount > 60_000) return false;
    if (this.papel === 'visita') { this.ws.send(b); return true; }
    const m = new Uint8Array(b.length + 1);
    m[0] = par.id;
    m.set(b, 1);
    this.ws.send(m);
    return true;
  }

  /**
   * O mesmo pacote pra varias visitas (so' a dona manda assim). Quem depende do servidor recebe de
   * uma mensagem so', que ele copia: a cota conta o que chega la', e nao o que sai.
   */
  mandarVarias(pares: readonly Par[], b: Uint8Array<ArrayBuffer>): void {
    let quais = 0;
    for (const par of pares) {
      if (this.direto(par)) this.mandar(par, b);
      else if (par.noTubo) quais |= 1 << par.id;
    }
    if (quais === 0 || this.ws?.readyState !== WebSocket.OPEN || this.ws.bufferedAmount > 60_000) return;
    const m = new Uint8Array(b.length + 3);
    m[0] = VARIAS;
    m[1] = quais >> 8;
    m[2] = quais & 255;
    m.set(b, 3);
    this.ws.send(m);
  }

  direto(par: Par): boolean { return par.aberto && agora() - par.ouvidoDireto < REDE.silencio; }

  /** Uma vez por quadro: despacha os recados, mede o ping e cuida de quem caiu. */
  passo(): void {
    if (this.morta) return;
    const t = agora();
    if (this.religaEm > 0 && t >= this.religaEm) this.ligarTubo();
    this.cuidarDoTubo(t);
    for (const par of [...this.pares.values()]) {
      const direto = this.direto(par);
      if (direto !== par.iaDireto) { par.iaDireto = direto; par.fio.repetir(); }
      if (t - par.pingou > 1) {
        par.pingou = t;
        const b = new Uint8Array(9);
        b[0] = PING;
        new DataView(b.buffer).setFloat64(1, t);
        // Pelo canal direto mesmo calado: e' o ping que descobre que ele voltou.
        if (par.aberto) try { par.rapido!.send(b); } catch { /* fechou agora */ }
        if (!direto) this.mandar(par, b);
      }
      this.despachar(par, t, direto);
      if (this.papel === 'dona') this.tentarDireto(par, t, direto);
      this.vigiar(par, t, direto);
      if (this.morta) return;
    }
  }

  /** Sair por querer: os outros ficam sabendo na hora. */
  fechar(): void {
    if (this.morta) return;
    this.morta = true;
    this.ws?.close(4000, 'saiu');
    // O canal direto demora a perceber sozinho: um adeus vai por ele.
    for (const par of this.pares.values()) {
      if (par.certo?.readyState === 'open') try { par.certo.send('T'); } catch { /* ja' foi */ }
      const { pc } = par;
      if (pc) setTimeout(() => pc.close(), 300);
    }
  }

  // ------------------------------------------------------------------
  // o tubo com o servidor
  // ------------------------------------------------------------------

  private ligarTubo(): void {
    this.religaEm = 0;
    const velho = this.ws;
    if (velho) { velho.onopen = velho.onmessage = velho.onclose = null; velho.close(); }
    const q = new URLSearchParams({ papel: this.papel, chave: this.chave, vida: VIDA, v: String(REDE.versao) });
    let ws: WebSocket;
    try { ws = new WebSocket(`${enderecoDoServidor()}/sala/${this.codigo}?${q}`); } catch { this.acabar('semServidor'); return; }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    this.wsOuvido = this.wsPing = agora();
    ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      this.wsOuvido = agora();
      try { this.doTubo(e.data); } catch (erro) { console.warn('[rede] recado torto', erro); }
    };
    ws.onclose = () => this.caiuTubo();
  }

  private caiuTubo(): void {
    if (this.morta) return;
    this.tentativas++;
    // Nunca abriu: endereco errado, servidor fora do ar ou rede que bloqueia.
    if (!this.jaAbriu && this.tentativas >= 3) { this.acabar('semServidor'); return; }
    this.religaEm = agora() + (this.orfa ? 6 : Math.min(4, 0.4 * 2 ** (this.tentativas - 1)));
  }

  private cuidarDoTubo(t: number): void {
    const { ws } = this;
    if (!ws || this.religaEm > 0) return;
    if (t - this.wsPing > 20) {
      this.wsPing = t;
      if (ws.readyState === WebSocket.OPEN) ws.send('ping');
    }
    // Conexao morta sem aviso (Wi-Fi que trocou): o navegador leva minutos pra notar.
    if (t - this.wsOuvido > (ws.readyState === WebSocket.CONNECTING ? 8 : 32)) {
      ws.onmessage = ws.onclose = null;
      ws.close();
      this.caiuTubo();
    }
  }

  private doTubo(m: string | ArrayBuffer): void {
    if (typeof m !== 'string') {
      const b = new Uint8Array(m);
      const par = this.papel === 'visita' ? this.dona : this.parDe(b[0]!);
      if (par) this.rapidoDe(par, this.papel === 'visita' ? new DataView(m) : new DataView(m, 1), false);
      return;
    }
    if (m === 'pong') return;
    if (m.startsWith('!')) { this.doServidor(JSON.parse(m.slice(1)) as RecadoDoServidor); return; }
    let par: Par | null = this.papel === 'visita' ? this.dona : null, resto = m;
    if (this.papel === 'dona') {
      const corte = m.indexOf('|');
      par = this.parDe(Number(m.slice(0, corte)));
      resto = m.slice(corte + 1);
    }
    if (!par) return;
    if (resto.startsWith('S')) void this.sinal(par, JSON.parse(resto.slice(1)) as Sinal);
    else if (resto.startsWith('C')) par.fio.receber(resto.slice(1));
  }

  private doServidor(m: RecadoDoServidor): void {
    switch (m.t) {
      case 'oi': {
        this.tentativas = 0;
        this.orfa = false;
        const primeira = !this.jaAbriu;
        this.jaAbriu = true;
        if (this.papel === 'dona') {
          const aqui = new Set(m.quem?.map((q) => q.chave));
          for (const p of this.pares.values()) if (!aqui.has(p.chave)) p.noTubo = false;
          for (const q of m.quem ?? []) this.chegou(q.id, q.chave, q.vida);
        } else {
          this.dona.noTubo = m.dona === true;
          if (this.dona.noTubo) this.dona.fio.repetir();
        }
        if (primeira) this.eventos.pronta();
        break;
      }
      case 'entrou': this.chegou(m.id, m.chave, m.vida); break;
      case 'saiu': {
        const par = this.parDe(m.id);
        if (!par) break;
        par.noTubo = false;
        if (m.foi) this.tirar(par);
        break;
      }
      case 'dona':
        this.dona.noTubo = m.aqui;
        if (m.aqui) this.dona.fio.repetir();
        break;
      case 'fim': {
        const motivo = MOTIVOS[m.codigo] ?? 'fechou';
        // O servidor desistiu da dona, mas ela esta' aqui do lado, pelo canal direto.
        if (this.papel === 'visita' && this.direto(this.dona) && (motivo === 'fechou' || motivo === 'naoExiste')) {
          this.orfa = true;
          this.dona.noTubo = false;
          break;
        }
        this.acabar(motivo);
        break;
      }
    }
  }

  // ------------------------------------------------------------------
  // gente
  // ------------------------------------------------------------------

  private parDe(id: number): Par | null {
    for (const p of this.pares.values()) if (p.id === id) return p;
    return null;
  }

  private novoPar(id: number, chave: string, vida: string): Par {
    const par: Par = new Par(id, chave, vida, null!);
    par.fio = this.fioPara(par);
    this.pares.set(chave, par);
    return par;
  }

  private fioPara(par: Par): Fio {
    return new Fio((m) => this.eventos.recado(par, m), (pacote) => {
      // La' comecaram do zero: aqui tambem, a partir deste mesmo pacote.
      par.fio = this.fioPara(par);
      this.eventos.entrou(par, true);
      par.fio.receber(pacote);
    });
  }

  private chegou(id: number, chave: string, vida: string): void {
    let par = this.pares.get(chave);
    const novo = !par || par.vida !== vida;
    if (par && novo) {
      // Recarregou a pagina: e' a mesma pessoa, mas quem esta' la' nao lembra de nada.
      this.desligarDireto(par);
      par.vida = vida;
      par.fio = this.fioPara(par);
    }
    par ??= this.novoPar(id, chave, vida);
    par.id = id;
    par.noTubo = true;
    par.sumiu = 0;
    if (novo) { par.tentativa = 0; par.tentouEm = -99; } else par.fio.repetir();
    this.eventos.entrou(par, novo);
  }

  private tirar(par: Par): void {
    if (!this.pares.delete(par.chave)) return;
    this.desligarDireto(par);
    this.eventos.saiu(par);
  }

  /** Ninguem consegue falar com ele: espera um pouco, e ai' ele saiu. */
  private vigiar(par: Par, t: number, direto: boolean): void {
    if (direto || (par.noTubo && this.ws?.readyState === WebSocket.OPEN)) { par.sumiu = 0; return; }
    if (par.sumiu === 0) { par.sumiu = t; return; }
    if (t - par.sumiu < REDE.graca) return;
    if (this.papel === 'dona') this.tirar(par);
    // Ate' abrir pela primeira vez quem conta as tentativas e' o tubo.
    else if (this.jaAbriu && t - par.sumiu > REDE.graca * 2) this.acabar('fechou');
  }

  private acabar(motivo: Motivo): void {
    if (this.morta) return;
    this.fechar();
    this.eventos.acabou(motivo);
  }

  private despachar(par: Par, t: number, direto: boolean): void {
    // Pelo servidor cada mensagem conta na cota de quem hospeda: os recados vao em lotes.
    if (!direto && t - par.mandouLote < 1 / REDE.reserva) return;
    if (!direto && (!par.noTubo || this.ws?.readyState !== WebSocket.OPEN)) return;
    const pacote = par.fio.pacote(t);
    if (pacote === null) return;
    par.mandouLote = t;
    if (direto) try { par.certo!.send(`C${pacote}`); } catch { par.ouvidoDireto = -99; }
    else this.ws!.send(this.papel === 'visita' ? `C${pacote}` : `${par.id}|C${pacote}`);
  }

  private rapidoDe(par: Par, b: DataView, direto: boolean): void {
    if (b.byteLength < 1) return;
    const tipo = b.getUint8(0);
    if ((tipo === PING || tipo === PONG) && b.byteLength >= 9) {
      if (tipo === PONG) {
        const rtt = agora() - b.getFloat64(1);
        if (rtt >= 0 && rtt < 5) par.ping = par.ping === 0 ? rtt : par.ping + (rtt - par.ping) * 0.3;
        return;
      }
      const r = new Uint8Array(9);
      r.set(new Uint8Array(b.buffer, b.byteOffset, 9));
      r[0] = PONG;
      if (direto && par.aberto) try { par.rapido!.send(r); } catch { /* fechou agora */ }
      else this.mandar(par, r);
      return;
    }
    this.eventos.retrato(par, b);
  }

  // ------------------------------------------------------------------
  // o canal direto
  // ------------------------------------------------------------------

  private tentarDireto(par: Par, t: number, direto: boolean): void {
    if (direto || !par.noTubo || par.tentativa >= 4 || REDE.soReserva()) return;
    // A primeira vai na hora; as outras, depois de a anterior ter tido tempo de dar errado.
    if (t - par.tentouEm < (par.tentativa === 0 ? 0 : 14)) return;
    par.tentouEm = t;
    par.tentativa++;
    void this.oferecer(par);
  }

  private conexao(par: Par): RTCPeerConnection {
    this.desligarDireto(par);
    const pc = new RTCPeerConnection({ iceServers: [{ urls: REDE.stun }] });
    par.pc = pc;
    par.gelo = [];
    const n = par.tentativa;
    pc.onicecandidate = (e) => { if (e.candidate) this.sinalizar(par, { n, gelo: e.candidate.toJSON() }); };
    return pc;
  }

  private async oferecer(par: Par): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      const pc = this.conexao(par);
      this.canal(par, pc.createDataChannel('certo'));
      this.canal(par, pc.createDataChannel('rapido', { ordered: false, maxRetransmits: 0 }));
      await pc.setLocalDescription();
      this.sinalizar(par, { n: par.tentativa, desc: pc.localDescription! });
    } catch (e) { console.warn('[rede] sem canal direto', e); }
  }

  private async sinal(par: Par, s: Sinal): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      if (s.desc?.type === 'offer' && this.papel === 'visita') {
        par.tentativa = s.n;
        const pc = this.conexao(par);
        pc.ondatachannel = (e) => this.canal(par, e.channel);
        await pc.setRemoteDescription(s.desc);
        await this.derreter(par, pc);
        await pc.setLocalDescription();
        this.sinalizar(par, { n: s.n, desc: pc.localDescription! });
        return;
      }
      const { pc } = par;
      if (!pc || s.n !== par.tentativa) return;
      if (s.desc?.type === 'answer') { await pc.setRemoteDescription(s.desc); await this.derreter(par, pc); }
      else if (s.gelo) {
        if (pc.remoteDescription) await pc.addIceCandidate(s.gelo); else par.gelo.push(s.gelo);
      }
    } catch (e) { console.warn('[rede] sinal recusado', e); }
  }

  /** Os caminhos que chegaram antes da resposta. */
  private async derreter(par: Par, pc: RTCPeerConnection): Promise<void> {
    const gelo = par.gelo;
    par.gelo = [];
    for (const c of gelo) await pc.addIceCandidate(c);
  }

  private sinalizar(par: Par, s: Sinal): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const m = `S${JSON.stringify(s)}`;
    this.ws.send(this.papel === 'visita' ? m : `${par.id}|${m}`);
  }

  private canal(par: Par, c: RTCDataChannel): void {
    c.binaryType = 'arraybuffer';
    if (c.label === 'certo') par.certo = c; else par.rapido = c;
    const daVez = (): boolean => par.certo === c || par.rapido === c;
    const abriu = (): void => { if (daVez() && par.aberto) par.ouvidoDireto = agora(); };
    c.onopen = abriu;
    if (c.readyState === 'open') abriu();
    c.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
      if (!daVez()) return;
      par.ouvidoDireto = agora();
      try {
        if (typeof e.data !== 'string') { this.rapidoDe(par, new DataView(e.data), true); return; }
        if (e.data === 'T') { if (this.papel === 'dona') this.tirar(par); else this.acabar('fechou'); return; }
        if (e.data.startsWith('C')) par.fio.receber(e.data.slice(1));
      } catch (erro) { console.warn('[rede] recado torto', erro); }
    };
  }

  private desligarDireto(par: Par): void {
    par.pc?.close();
    par.pc = par.certo = par.rapido = null;
    par.ouvidoDireto = -99;
  }
}

interface Sinal { n: number; desc?: RTCSessionDescriptionInit; gelo?: RTCIceCandidateInit }
type RecadoDoServidor =
  | { t: 'oi'; id?: number; dona?: boolean; quem?: { id: number; chave: string; vida: string }[] }
  | { t: 'entrou'; id: number; chave: string; vida: string }
  | { t: 'saiu'; id: number; foi: boolean }
  | { t: 'dona'; aqui: boolean }
  | { t: 'fim'; codigo: number };

/** Esta pagina aberta. Recarregou, e' outra. */
const VIDA = chaveNova();

/** `?servidor=ws://localhost:8787` troca o endereco nesta aba: e' como se testa sem publicar nada. */
export function enderecoDoServidor(): string {
  const daAba = new URLSearchParams(location.search).get('servidor');
  return daAba && /^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(daAba) ? daAba : REDE.servidor;
}
