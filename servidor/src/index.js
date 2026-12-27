import { DurableObject } from 'cloudflare:workers';

/**
 * O servidor das salas: apresenta quem criou a sala a quem chegou com o codigo.
 *
 * Ele NAO roda o jogo. Quem manda na partida e' o navegador de quem criou a sala (a "dona"), e
 * os jogadores conversam direto entre si, por WebRTC. Aqui passam so' as apresentacoes, e o jogo
 * inteiro quando a ligacao direta nao fecha (rede de celular, roteador fechado): ai' este mesmo
 * tubo vira a reserva.
 *
 * Cada sala e' um Durable Object, achado pelo codigo dela. Com a ligacao direta de pe' ninguem
 * manda nada por aqui, o objeto dorme com os tubos abertos e nao custa nada.
 *
 * O que passa no tubo (ver `src/rede/Rede.ts`, do lado do jogo):
 * - texto de visita chega na dona como `id|texto`; da dona sai `id|texto`, ou `*|texto` pra todas;
 * - pacote binario leva o id no primeiro byte. Da dona: 0 e' pra todas, e 255 e' pra algumas, com
 *   um bit por visita nos dois bytes seguintes (a mesma foto da partida vai pra varias, e a cota
 *   so' conta o que chega aqui);
 * - recado do proprio servidor comeca com `!`.
 */

/** Sem I, L, O, 0 e 1: codigo ditado por voz nao pode ter letra que se confunde. */
const CODIGO = /^[A-HJKMNP-Z2-9]{5}$/;
/** O que o navegador recebe quando a porta fecha. O jogo traduz o numero em frase. */
const FIM = { ocupada: 4001, cheia: 4003, naoExiste: 4004, versao: 4005, fechou: 4006, excesso: 4008, trocada: 4009, pedido: 4010 };

/** Visitas ao mesmo tempo: dez lugares na partida, um e' da dona. */
const VISITAS = 9;
/** Quanto (ms) a sala espera a dona voltar de uma queda antes de fechar. */
const GRACA = 25_000;
const VARIAS = 255;
/**
 * Teto de mensagens por segundo em cada tubo. Pela reserva, uma visita manda umas 40; a dona, com as
 * nove pela reserva, 40 de fotos e ate' vinte de recados pra cada uma. Acima disto nao e' o jogo.
 */
const POR_SEGUNDO = { visita: 160, dona: 400 };
const TEXTO_MAX = 48_000;
const PACOTE_MAX = 4_096;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/') return new Response('Salas do RPK.FPS: de pe.\n');
    const sala = /^\/sala\/([^/]+)$/.exec(url.pathname);
    if (!sala) return new Response('Nao tem nada aqui.\n', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Aqui so entra WebSocket.\n', { status: 426 });
    if (!daCasa(req.headers.get('Origin'), env.ORIGENS)) return new Response('Origem de fora.\n', { status: 403 });
    const codigo = sala[1].toUpperCase();
    if (!CODIGO.test(codigo)) return recusa(FIM.naoExiste, 'codigo invalido');
    return env.SALA.get(env.SALA.idFromName(codigo)).fetch(req);
  },
};

/**
 * Site de fora nao gasta a cota de quem hospeda. `null` e' o jogo de um arquivo so', aberto do
 * disco. Isto barra outro SITE, nao outro programa: quem escreve o proprio cliente escreve
 * tambem o cabecalho.
 */
function daCasa(origem, lista) {
  if (!origem || origem === 'null') return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origem)) return true;
  return (lista ?? '').split(/[\s,]+/).includes(origem);
}

/** O navegador nao conta ao jogo por que um tubo foi negado: por isso abre, diz o motivo e fecha. */
function recusa(codigo, motivo) {
  const [cliente, servidor] = Object.values(new WebSocketPair());
  servidor.accept();
  fechar(servidor, codigo, motivo);
  return new Response(null, { status: 101, webSocket: cliente });
}

export class Sala extends DurableObject {
  /** Quantas mensagens cada tubo mandou no segundo corrente. Some quando a sala dorme, e tudo bem. */
  conta = new Map();

  constructor(ctx, env) {
    super(ctx, env);
    // Batida de coracao respondida sem acordar a sala.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  dona() { return this.ctx.getWebSockets('dona').find((ws) => vivo(ws)) ?? null; }
  visitas() { return this.ctx.getWebSockets('visita').filter((ws) => vivo(ws)); }

  async fetch(req) {
    const p = new URL(req.url).searchParams;
    // `chave` e' a pessoa (volta com ela depois de uma queda); `vida`, a pagina aberta agora.
    const chave = (p.get('chave') ?? '').slice(0, 64), vida = (p.get('vida') ?? '').slice(0, 64);
    const versao = p.get('v') ?? '';
    if (chave.length < 8 || vida.length < 8) return recusa(FIM.pedido, 'faltou a chave');
    return p.get('papel') === 'dona' ? this.abrir(chave, versao) : this.receber(chave, vida, versao);
  }

  async abrir(chave, versao) {
    const sala = await this.ctx.storage.get('sala');
    if (sala && sala.chave !== chave && (this.dona() || Date.now() - sala.saiu < GRACA)) {
      return recusa(FIM.ocupada, 'codigo em uso');
    }
    if (sala && sala.chave !== chave) this.dispensar();
    for (const ws of this.ctx.getWebSockets('dona')) fechar(ws, FIM.trocada, 'outra ligacao');
    await this.ctx.storage.put('sala', { chave, versao, saiu: 0 });
    await this.ctx.storage.deleteAlarm();

    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor, ['dona']);
    servidor.serializeAttachment({ papel: 'dona' });
    const quem = this.visitas().map((ws) => ws.deserializeAttachment()).map(({ id, chave, vida }) => ({ id, chave, vida }));
    dizer(servidor, { t: 'oi', quem });
    for (const ws of this.visitas()) dizer(ws, { t: 'dona', aqui: true });
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async receber(chave, vida, versao) {
    const sala = await this.ctx.storage.get('sala');
    if (!sala) return recusa(FIM.naoExiste, 'sala nao existe');
    if (sala.versao !== versao) return recusa(FIM.versao, 'versoes diferentes');
    let id = 0;
    const usados = new Set();
    for (const ws of this.visitas()) {
      const a = ws.deserializeAttachment();
      if (a.chave === chave) {
        // A mesma pessoa voltando: fica com o mesmo numero, e o tubo velho sai.
        id = a.id;
        ws.serializeAttachment({ ...a, trocada: true });
        fechar(ws, FIM.trocada, 'outra ligacao');
      } else usados.add(a.id);
    }
    if (usados.size >= VISITAS) return recusa(FIM.cheia, 'sala cheia');
    for (let n = 1; !id; n++) if (!usados.has(n)) id = n;

    const [cliente, servidor] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(servidor, ['visita', `v${id}`]);
    servidor.serializeAttachment({ papel: 'visita', id, chave, vida });
    const dona = this.dona();
    dizer(servidor, { t: 'oi', id, dona: dona !== null });
    if (dona) dizer(dona, { t: 'entrou', id, chave, vida });
    return new Response(null, { status: 101, webSocket: cliente });
  }

  async webSocketMessage(ws, m) {
    const eu = ws.deserializeAttachment();
    if (!eu || eu.trocada) return;
    const tam = typeof m === 'string' ? m.length : m.byteLength;
    if (tam > (typeof m === 'string' ? TEXTO_MAX : PACOTE_MAX) || this.passou(ws, eu.papel)) {
      fechar(ws, FIM.excesso, 'mensagem demais');
      return;
    }
    if (eu.papel === 'visita') {
      const dona = this.dona();
      if (!dona) return;
      if (typeof m === 'string') { mandar(dona, `${eu.id}|${m}`); return; }
      const b = new Uint8Array(m.byteLength + 1);
      b[0] = eu.id;
      b.set(new Uint8Array(m), 1);
      mandar(dona, b);
      return;
    }
    if (typeof m === 'string') {
      const corte = m.indexOf('|');
      if (corte < 1) return;
      const pra = m.slice(0, corte), resto = m.slice(corte + 1);
      for (const v of pra === '*' ? this.visitas() : this.ctx.getWebSockets(`v${Number(pra)}`)) mandar(v, resto);
      return;
    }
    const b = new Uint8Array(m);
    if (b.length < 2) return;
    if (b[0] === VARIAS) {
      const quais = (b[1] << 8) | b[2], resto = b.subarray(3);
      for (const v of this.visitas()) if ((quais >> v.deserializeAttachment().id) & 1) mandar(v, resto);
      return;
    }
    for (const v of b[0] === 0 ? this.visitas() : this.ctx.getWebSockets(`v${b[0]}`)) mandar(v, b.subarray(1));
  }

  async webSocketClose(ws, codigo) { await this.saiu(ws, codigo); }
  async webSocketError(ws) { await this.saiu(ws, 1011); }

  async saiu(ws, codigo) {
    this.conta.delete(ws);
    fechar(ws, 1000, 'tchau');
    const eu = ws.deserializeAttachment();
    if (!eu || eu.trocada || eu.fora) return;
    ws.serializeAttachment({ ...eu, fora: true });
    if (eu.papel === 'visita') {
      const dona = this.dona();
      // `foi`: saiu por querer. Senao a rede dele piscou, e a dona segura o lugar um pouco.
      if (dona) dizer(dona, { t: 'saiu', id: eu.id, foi: codigo === 4000 });
      return;
    }
    if (this.dona()) return; // ja' voltou por outro tubo
    // Fechou por querer: a sala acaba agora. Caiu: espera um pouco ela voltar.
    if (codigo === 4000) { await this.acabar(); return; }
    const sala = await this.ctx.storage.get('sala');
    if (!sala) return;
    await this.ctx.storage.put('sala', { ...sala, saiu: Date.now() });
    await this.ctx.storage.setAlarm(Date.now() + GRACA);
    for (const v of this.visitas()) dizer(v, { t: 'dona', aqui: false });
  }

  async alarm() { if (!this.dona()) await this.acabar(); }

  async acabar() {
    this.dispensar();
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  dispensar() { for (const ws of this.visitas()) fechar(ws, FIM.fechou, 'a sala fechou'); }

  passou(ws, papel) {
    const agora = Math.floor(Date.now() / 1000);
    const c = this.conta.get(ws);
    if (!c || c[0] !== agora) { this.conta.set(ws, [agora, 1]); return false; }
    return ++c[1] > POR_SEGUNDO[papel];
  }
}

/** Aberto, e sem ter sido trocado por uma ligacao mais nova da mesma pessoa. */
function vivo(ws) {
  if (ws.readyState !== WebSocket.READY_STATE_OPEN && ws.readyState !== WebSocket.OPEN) return false;
  const a = ws.deserializeAttachment();
  return !!a && !a.trocada && !a.fora;
}
function dizer(ws, o) { mandar(ws, `!${JSON.stringify(o)}`); }
function mandar(ws, m) { try { ws.send(m); } catch { /* fechou no meio: o aviso de saida vem */ } }
/**
 * O motivo vai numa mensagem e so' depois o tubo fecha: o navegador entrega o codigo do fechamento
 * quando a conexao acaba de cair, e isso ja' levou segundos.
 */
function fechar(ws, codigo, motivo) {
  if (codigo >= 4000) dizer(ws, { t: 'fim', codigo });
  try { ws.close(codigo, motivo); } catch { /* ja' estava fechado */ }
}
