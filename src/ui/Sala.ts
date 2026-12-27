import { COMP, type BotLevel } from '../config';
import { ladoDoAssento, type Online } from '../comp/Online';
import type { Team } from '../comp/types';
import { lerCodigo, type Motivo } from '../rede/Rede';
import { nomeValido, PERFIL_VAZIO } from './Perfil';
import { ICONE_DO_TIME } from './Placar';
import { el, pt } from './texto';

/** O que a sala pede, e quem atende e' o `Game`. */
export interface PedidosDaSala {
  /** O nome no perfil, que a sala tambem mostra e deixa trocar. */
  nome(): string;
  trocarNome(nome: string): void;
  criar(): void;
  entrar(codigo: string): void;
  /** Larga a sala (ou a tentativa) e volta pro menu. */
  sair(): void;
  comecar(): void;
  sentar(lugar: number): void;
  nivel(n: BotLevel): void;
}

const MOTIVO: Record<Motivo, string> = {
  ocupada: "Esse codigo ja' esta' em uso. Crie a sala de novo pra receber outro.",
  cheia: "A sala esta' cheia: cabem dez pessoas.",
  naoExiste: "Nao ha' sala com esse codigo. Confira com quem te chamou.",
  versao: "Voces estao com versoes diferentes do jogo. Recarreguem a pagina, os dois.",
  fechou: 'A sala fechou.',
  excesso: 'A ligacao foi cortada por excesso de mensagens. Entre de novo.',
  semServidor: "Nao deu pra falar com o servidor das salas. Confira a internet e tente de novo.",
  outraAba: "Voce abriu esta sala em outra aba, e vale so' uma.",
};

const NIVEIS: readonly [BotLevel, string][] = [['facil', 'Facil'], ['normal', 'Normal'], ['dificil', 'Dificil']];
const NOTA = "Pra ter menos atraso, os computadores se ligam direto uns nos outros. Quem esta' na sala consegue ver o endereco de internet dos outros: "
  + "chame so' quem voce conhece.";

/**
 * Jogar com amigos: criar uma sala ou entrar numa, e esperar todo mundo sentar.
 *
 * Cada time e' uma pilha de conteineres, um por lugar. O codigo vai pintado num conteiner tambem,
 * do tamanho de quem precisa ditar ele por telefone.
 */
export class Sala {
  readonly root = el('main', 'm-sala hidden');
  private readonly porta = el('form', 'porta', this.root);
  private readonly titulo = el('h2', '', this.porta);
  private readonly conta = el('p', '', this.porta);
  private readonly aviso = el('p', 'aviso hidden', this.porta);
  private readonly nome: HTMLInputElement;
  private readonly codigo: HTMLInputElement;
  private readonly principal: HTMLButtonElement;
  private readonly outra: HTMLElement;
  /** Veio por um link: o codigo ja' esta' dado, e so' falta entrar. */
  private chamado = '';

  private readonly dentro = el('section', 'dentro hidden', this.root);
  private readonly chapa: HTMLElement;
  private readonly deQuem: HTMLElement;
  private readonly copiar: HTMLButtonElement;
  private readonly lugares: { b: HTMLButtonElement; nome: HTMLElement; nota: HTMLElement }[] = [];
  private readonly recado: HTMLElement;
  private readonly niveis: { n: BotLevel; b: HTMLButtonElement }[];
  private readonly comecar: HTMLButtonElement;
  private readonly novidade: HTMLElement;
  private copiou = 0;
  private novidadeAte = 0;

  constructor(private readonly pede: PedidosDaSala) {
    // ---- a porta: criar ou entrar ----
    const campo = (rotulo: string, pai: HTMLElement): HTMLInputElement => {
      const l = el('label', '', pai);
      el('span', '', l, rotulo);
      const i = el('input', '', l);
      i.type = 'text';
      i.spellcheck = false;
      i.autocomplete = 'off';
      return i;
    };
    this.nome = campo('Seu nome', this.porta);
    this.nome.maxLength = 14;
    this.nome.addEventListener('change', () => this.guardarNome());
    this.principal = el('button', 'jogar', this.porta);
    this.principal.type = 'submit';

    this.outra = el('div', 'outra', this.porta);
    this.codigo = campo("Codigo de uma sala que ja' existe", this.outra);
    this.codigo.classList.add('codigo');
    // Cabe tambem o link inteiro, pra quem colou ele aqui em vez de abrir.
    this.codigo.maxLength = 200;
    this.codigo.addEventListener('input', () => {
      const c = lerCodigo(this.codigo.value);
      if (this.codigo.value.length > 5 && c) this.codigo.value = c;
      entrar.disabled = !c;
    });
    const entrar = el('button', '', this.outra, 'Entrar');
    entrar.type = 'button';
    entrar.disabled = true;
    const entrarNela = (): void => {
      const c = lerCodigo(this.codigo.value);
      if (c && this.guardarNome()) this.pede.entrar(c);
    };
    entrar.addEventListener('click', entrarNela);
    this.codigo.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); entrarNela(); } });
    el('p', 'nota', this.porta, NOTA);
    const volta = el('button', 'volta', this.porta, 'Voltar pro menu');
    volta.type = 'button';
    volta.addEventListener('click', () => this.pede.sair());
    this.porta.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!this.guardarNome()) return;
      if (this.chamado) this.pede.entrar(this.chamado); else this.pede.criar();
    });

    // ---- a sala ----
    const cab = el('header', '', this.dentro);
    const placa = el('div', 'conteiner placa', cab);
    const pintura = el('span', 'pintura', placa);
    this.chapa = el('b', '', pintura);
    this.deQuem = el('small', '', pintura);
    el('span', 'portas', placa);
    this.copiar = el('button', '', cab, 'Copiar link da sala');
    this.copiar.type = 'button';
    this.copiar.addEventListener('click', () => void this.copiarLink());

    const lados = el('div', 'lados', this.dentro);
    for (const time of ['atk', 'def'] as const) lados.append(this.pilha(time));

    const mesa = el('section', 'm-modo', this.dentro);
    this.recado = el('p', '', mesa);
    const opcoes = el('div', 'opcoes', mesa);
    el('span', '', opcoes, 'Bots');
    this.niveis = NIVEIS.map(([n, texto]) => {
      const b = el('button', '', opcoes, texto);
      b.type = 'button';
      b.addEventListener('click', () => this.pede.nivel(n));
      return { n, b };
    });
    this.comecar = el('button', 'jogar', mesa, 'Comecar');
    this.comecar.type = 'button';
    this.comecar.addEventListener('click', () => this.pede.comecar());

    this.novidade = el('p', 'novidade', this.dentro);
    this.novidade.setAttribute('role', 'status');
    const rodape = el('footer', 'm-rodape', this.dentro);
    const sair = el('button', '', rodape, 'Sair da sala');
    sair.type = 'button';
    sair.addEventListener('click', () => this.pede.sair());
  }

  private pilha(time: Team): HTMLElement {
    const lado = el('section', 'lado');
    lado.dataset.time = time;
    const cab = el('h3', '', lado);
    cab.innerHTML = ICONE_DO_TIME[time];
    el('span', '', cab, time === 'atk' ? 'Corsarios' : 'Guarda');
    el('small', '', cab, time === 'atk' ? 'comecam no ataque' : 'comeca na defesa');
    for (let id = 0; id < COMP.teamSize * 2; id++) {
      if (ladoDoAssento(id) !== time) continue;
      const b = el('button', 'conteiner lugar', lado);
      b.type = 'button';
      const pintura = el('span', 'pintura', b);
      const nome = el('b', '', pintura), nota = el('small', '', b);
      b.addEventListener('click', () => this.pede.sentar(id));
      this.lugares[id] = { b, nome, nota };
    }
    return lado;
  }

  // ------------------------------------------------------------------
  // a porta
  // ------------------------------------------------------------------

  /** `codigo`: veio por um link de convite. `por`: a sala de antes nao deu, ou acabou; `tinha`: o codigo dela. */
  abrirPorta(codigo = '', por: Motivo | null = null, tinha = ''): void {
    this.chamado = codigo;
    this.dentro.classList.add('hidden');
    this.porta.classList.remove('hidden', 'ligando');
    this.escreverPorta(
      codigo ? `Sala ${codigo}` : 'Jogar com amigos',
      codigo ? "Te chamaram pra uma partida. Escolha seu nome e entre." : "Ate' dez pessoas na mesma partida de cinco contra cinco. Onde faltar gente, entra bot.",
    );
    const nome = this.pede.nome();
    this.nome.value = nome === PERFIL_VAZIO.nome ? '' : nome;
    this.nome.placeholder = pt('Como voce aparece no placar');
    // Quem criou recarregou a pagina, ou a internet piscou: tentar de novo e' so' um clique.
    this.codigo.value = tinha;
    this.codigo.dispatchEvent(new Event('input'));
    this.principal.textContent = pt(codigo ? 'Entrar na sala' : 'Criar sala');
    this.outra.classList.toggle('hidden', codigo !== '');
    this.aviso.classList.toggle('hidden', !por);
    if (por) this.aviso.textContent = pt(MOTIVO[por]);
    (this.nome.value ? this.principal : this.nome).focus({ preventScroll: true });
  }

  /** Esc: da porta volta pro menu. Dentro da sala nao faz nada, que sair dela por engano e' ruim. */
  voltar(): void { if (this.dentro.classList.contains('hidden')) this.pede.sair(); }

  /** Falando com o servidor. */
  abrirEspera(codigo: string, criando: boolean): void {
    this.dentro.classList.add('hidden');
    this.porta.classList.remove('hidden');
    this.porta.classList.add('ligando');
    this.escreverPorta(criando ? 'Abrindo a sala' : `Procurando a sala ${codigo}`, 'So\' um instante.');
    this.aviso.classList.add('hidden');
  }

  private escreverPorta(titulo: string, conta: string): void {
    this.titulo.textContent = pt(titulo);
    this.conta.textContent = pt(conta);
  }

  /** Sem nome ninguem sabe quem matou quem. */
  private guardarNome(): boolean {
    const n = this.nome.value.trim() ? nomeValido(this.nome.value) : '';
    if (!n) { this.nome.focus(); return false; }
    this.nome.value = n;
    if (n !== this.pede.nome()) this.pede.trocarNome(n);
    return true;
  }

  // ------------------------------------------------------------------
  // a sala
  // ------------------------------------------------------------------

  mostrar(o: Online): void {
    const estreia = this.dentro.classList.contains('hidden');
    this.porta.classList.add('hidden');
    this.dentro.classList.remove('hidden');
    this.chapa.textContent = o.codigo;
    this.deQuem.textContent = o.espelho ? `Sala de ${o.dona}` : pt("Passe este codigo, ou mande o link");

    this.lugares.forEach(({ b, nome, nota }, id) => {
      const g = o.gente.find((x) => x.id === id), eu = id === o.meu;
      b.classList.toggle('vago', !g);
      b.classList.toggle('eu', eu);
      b.disabled = g !== undefined;
      nome.textContent = g?.nome ?? 'Bot';
      nota.textContent = pt(!g ? 'Sentar aqui' : eu ? 'voce' : g.dona ? 'criou a sala' : g.ping > 0 ? `${g.ping} ms` : '');
      b.setAttribute('aria-label', g ? `${g.nome}${eu ? pt(', voce') : ''}` : pt(`Lugar vago, ${ladoDoAssento(id) === 'atk' ? 'corsarios' : 'guarda'}. Sentar aqui`));
    });

    const amigos = o.gente.length - 1;
    this.recado.textContent = pt(o.jogando ? "A partida esta' rolando. Voce entra na proxima rodada, no lugar de um bot."
      : o.espelho ? `Esperando ${o.dona} comecar. Enquanto isso, escolha seu lugar.`
        : amigos === 0 ? "Mande o link pros seus amigos. Quem chegar depois do comeco tambem entra, na rodada seguinte."
          : `${amigos === 1 ? '1 amigo na sala' : `${amigos} amigos na sala`}. Os lugares vagos ficam com os bots.`);
    // Quem criou a sala escolhe; os outros so' ficam sabendo.
    for (const { n, b } of this.niveis) {
      b.classList.toggle('on', o.nivel === n);
      b.classList.toggle('hidden', o.espelho && o.nivel !== n);
      b.disabled = o.espelho;
    }
    this.comecar.classList.toggle('hidden', o.espelho);
    if (this.novidadeAte < performance.now()) this.novidade.textContent = '';
    if (estreia) (o.espelho ? this.copiar : this.comecar).focus({ preventScroll: true });
    if (estreia) this.link = o.codigo;
  }

  private link = '';

  /** Alguem chegou, saiu... */
  contar(texto: string): void {
    this.novidade.textContent = pt(texto);
    this.novidadeAte = performance.now() + 6000;
  }

  private async copiarLink(): Promise<void> {
    // O jogo aberto do disco nao tem endereco pra mandar: vai so' o codigo.
    const url = location.protocol === 'file:' ? this.link : `${location.origin}${location.pathname}${location.search}#sala=${this.link}`;
    let foi = true;
    try { await navigator.clipboard.writeText(url); } catch { foi = false; }
    // Sem permissao pra copiar, o link fica na tela, ja' selecionado.
    if (!foi) window.prompt(pt('Copie daqui:'), url);
    window.clearTimeout(this.copiou);
    if (foi) this.copiar.textContent = pt('Copiado');
    this.copiou = window.setTimeout(() => { this.copiar.textContent = pt('Copiar link da sala'); }, 2200);
  }
}
