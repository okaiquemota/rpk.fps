import { CAMERA, COMP, FIREFIGHT, STORAGE_KEY, type BotLevel, type Qualidade } from '../config';
import { detectRenderer, qualidadeSugerida } from '../core/gpu';
import { clamp, fovDeitado } from '../core/math';
import type { GameMode } from '../core/Game';
import type { Team } from '../comp/types';
import type { Upgrade } from '../player/Stats';
import { Folhas, FOV } from './Ajustes';
import { MARCA } from './icones';
import { MIRA_PADRAO, type MiraConfig } from './mira';
import { nivelDe, nomeValido, PERFIL_VAZIO, type GanhoDeXp, type Perfil } from './Perfil';
import { ICONE_DO_TIME, montarPlacar, type DadosDoPlacar } from './Placar';
import { Sala, type PedidosDaSala } from './Sala';
import { el, pt } from './texto';

export interface Settings {
  /** Na unidade de `CAMERA.grauPorPonto`. */
  sensitivity: number;
  /** Por cima dela com a arma no olho (ver `Player.sensNaMira`). */
  sensMira: number;
  /** Mouse sem a aceleracao do sistema, onde o navegador sabe entregar. */
  mouseCru: boolean;
  /** Botao direito liga e desliga a mirada, em vez de segurar. */
  miraAlterna: boolean;
  /** Deitado, em 16:9. */
  fov: number;
  volume: number;
  /** A musica, por cima do volume geral. */
  musica: number;
  /** Som de fone: da' pra ouvir frente, costas e altura. */
  fone: boolean;
  /** Girar a camera ao levar o mouse ate' a borda (so' vale sem pointer lock). */
  edgeTurn: boolean;
  /**
   * Fracao da resolucao nativa em que o jogo e' desenhado (0.5 a 1).
   *
   * E' o ajuste de desempenho com mais efeito por clique: o custo do quadro
   * cresce com a AREA, entao 70% de resolucao e' metade dos pixels. Numa tela
   * de alta densidade, e' a diferenca entre 10 e 40 fps sem tocar no cenario.
   */
  resolution: number;
  /** Suavizacao, sombra, brilho e oclusao de uma vez (ver `QUALIDADES`). */
  quality: Qualidade;
  /** Baixar a resolucao sozinho quando o quadro atrasa. */
  autoResolution: boolean;
  /** Dificuldade dos bots do competitivo. */
  botLevel: BotLevel;
  mira: MiraConfig;
  damageNumbers: boolean;
}

/** Sobe quando o SENTIDO de um valor salvo muda (ver `atualizar`). */
const VERSAO = 2;

export interface SaveData {
  versao: number;
  settings: Settings;
  bestWave: number;
  bestScore: number;
  perfil: Perfil;
  ultimoModo: GameMode;
}

const DEFAULTS: SaveData = {
  versao: VERSAO,
  // Em renderizacao por software o custo e' todo por pixel: metade da resolucao
  // sao 25% dos pixels, e e' a diferenca entre injogavel e jogavel. Quem tem
  // GPU comeca em 100%; quem ja' escolheu um valor mantem o dele.
  settings: {
    sensitivity: CAMERA.sensibilidade, sensMira: 1, mouseCru: true, miraAlterna: false, fov: CAMERA.fov,
    volume: 0.7, musica: 0.6, fone: true, edgeTurn: true,
    resolution: detectRenderer().software ? 0.5 : 1,
    quality: qualidadeSugerida(), autoResolution: true,
    botLevel: 'normal', mira: MIRA_PADRAO, damageNumbers: true,
  },
  bestWave: 0,
  bestScore: 0,
  perfil: PERFIL_VAZIO,
  ultimoModo: 'comp',
};

/**
 * Os modos, na ordem da pilha. Cada um e' um conteiner pintado de uma cor de
 * verdade de patio de porto — e' por ela que a mao acha o modo sem ler.
 */
const MODOS: { id: GameMode; nome: string; resumo: string; tinta: string; texto: string }[] = [
  {
    id: 'comp', nome: 'Competitivo', resumo: 'Cinco contra cinco no estaleiro', tinta: '#c3432a',
    texto: `Corsarios armam a carga, a Guarda impede. Uma vida por rodada, loja entre elas, e quem fizer ${COMP.roundsToWin} primeiro leva a partida.`,
  },
  {
    id: 'waves', nome: 'Sobrevivencia', resumo: 'Ondas cada vez maiores', tinta: '#177a78',
    texto: 'A horda vem de todo lado e cresce a cada onda. Entre uma e outra, escolha uma melhoria e siga ate onde der.',
  },
  {
    id: 'firefight', nome: 'Confronto', resumo: 'Soldados que atiram de volta', tinta: '#2c5a90',
    texto: `Cinco soldados armados em campo o tempo todo. Caiu, voltou. Vence quem fizer ${FIREFIGHT.killTarget} abates, ou estiver na frente em ${FIREFIGHT.roundSeconds / 60} minutos.`,
  },
  {
    id: 'range', nome: 'Campo de tiro', resumo: 'Treino sem pressa', tinta: '#7d837c',
    texto: 'Todas as armas, municao sem fim e uma parede que mede o seu agrupamento. Bom pra aprender o recuo de cada uma.',
  },
];

const NIVEIS: [BotLevel, string][] = [['facil', 'Facil'], ['normal', 'Normal'], ['dificil', 'Dificil']];

/**
 * Ajustes salvos antes da versao 2: a sensibilidade tinha outra unidade e o campo de visao era
 * o vertical. Quem tinha escolhido um valor fica com o MESMO giro e a mesma vista; quem nunca
 * mexeu vai pro padrao novo.
 */
function atualizar(s: Partial<Settings>): void {
  if (s.sensitivity === 1) delete s.sensitivity;
  else if (s.sensitivity) s.sensitivity = Math.round(s.sensitivity * 0.0022 * (180 / Math.PI) / CAMERA.grauPorPonto * 100) / 100;
  if (s.fov === 85) delete s.fov;
  else if (s.fov) s.fov = clamp(Math.round(fovDeitado(s.fov)), ...FOV);
}

/** Tudo que a tela de fim precisa saber, em qualquer modo. */
export interface FimDePartida {
  titulo: string;
  sub: string;
  vitoria: boolean;
  time?: Team;
  numeros?: [string, string][];
  placar?: DadosDoPlacar;
  melhorias?: { name: string; count: number }[];
  xp: GanhoDeXp[];
  /** Era com gente de longe: dali se volta pra sala. */
  sala?: boolean;
}

/** O menu por cima de uma partida com mais gente, que nao para enquanto ele esta' aberto. */
export interface PausaOnline {
  /** Voce criou a sala: sair da partida encerra ela pra todo mundo. */
  dona: boolean;
  /** Ela comecou sem um clique seu, e o navegador so' entrega o mouse depois de um. */
  comecou: boolean;
}

type Tela = 'inicio' | 'pausa' | 'melhoria' | 'fim' | 'sala';

/**
 * Telas de menu + persistencia. localStorage pode falhar (modo privado,
 * storage bloqueado), entao toda leitura/escrita e' protegida.
 *
 * O menu nao tem fundo: atras dele esta' o jogo de verdade, desenhado pela
 * `Vitrine`. Por isso as pecas ficam nas bordas e o meio da tela sobra.
 */
export class Screens {
  private root = document.getElementById('menu')!;
  private telas: Record<Tela, HTMLElement> = {
    inicio: el('main', 'm-inicio hidden'),
    pausa: el('main', 'm-pausa hidden'),
    melhoria: el('main', 'm-melhoria hidden'),
    fim: el('main', 'm-fim hidden'),
    sala: el('main', 'hidden'),
  };
  /** Jogar com amigos. So' existe se o jogo tem um servidor de salas (ver `oferecerSala`). */
  sala: Sala | null = null;
  private pausaNomes!: { titulo: HTMLElement; conta: HTMLElement; volta: HTMLElement; recomeca: HTMLElement; sai: HTMLElement };
  private folhas: Folhas;
  private pilha: HTMLButtonElement[] = [];
  private modoTexto = el('p');
  private modoMarca = el('p', 'marca-pessoal');
  private modoOpcoes = el('div', 'opcoes');
  private comAmigos = el('button', 'com-amigos hidden', null, 'Jogar com amigos');
  private perfilEl = el('div', 'm-perfil');
  private cartas: HTMLButtonElement[] = [];
  private animXp = 0;

  save: SaveData;
  modo: GameMode;

  onPlay: ((modo: GameMode) => void) | null = null;
  /** Passou pra outro modo na pilha: a camera do fundo vai pra la'. */
  onModeFocus: ((modo: GameMode) => void) | null = null;
  onResume: (() => void) | null = null;
  onRestart: (() => void) | null = null;
  onQuit: (() => void) | null = null;
  onSettingsChange: ((s: Settings) => void) | null = null;
  onFullscreen: (() => void) | null = null;
  /** Quer jogar com amigos. */
  onSala: (() => void) | null = null;
  onUpgradePicked: ((u: Upgrade) => void) | null = null;
  /** Clique em qualquer botao do menu: som. */
  onClick: (() => void) | null = null;
  /** O cursor entrou num botao. */
  onPassa: (() => void) | null = null;

  constructor() {
    this.save = this.load();
    this.modo = this.save.ultimoModo;
    this.folhas = new Folhas(() => this.save.settings);
    this.folhas.aoMudar = (s) => {
      this.save.settings = s;
      this.onSettingsChange?.(s);
      this.persist();
    };
    this.folhas.aoFechar = () => this.root.classList.remove('com-folha');
    this.root.append(...Object.values(this.telas), this.folhas.root);
    this.montarInicio();
    this.montarPausa();
    this.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button, a, input')) this.onClick?.();
    });
    this.root.addEventListener('pointerover', (e) => {
      const b = (e.target as HTMLElement).closest('button, a');
      if (b && !b.contains(e.relatedTarget as Node | null)) this.onPassa?.();
    });
    window.addEventListener('keydown', this.onKey);
  }

  // ------------------------------------------------------------------
  // persistencia
  // ------------------------------------------------------------------

  private load(): SaveData {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULTS);
      const p = JSON.parse(raw) as Partial<SaveData>;
      if ((p.versao ?? 1) < 2 && p.settings) atualizar(p.settings);
      return {
        versao: VERSAO,
        settings: { ...DEFAULTS.settings, ...p.settings, mira: { ...MIRA_PADRAO, ...p.settings?.mira } },
        bestWave: p.bestWave ?? 0,
        bestScore: p.bestScore ?? 0,
        perfil: { ...PERFIL_VAZIO, ...p.perfil },
        ultimoModo: MODOS.some((m) => m.id === p.ultimoModo) ? p.ultimoModo! : 'comp',
      };
    } catch {
      return structuredClone(DEFAULTS);
    }
  }

  persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.save));
    } catch {
      // Sem storage o jogo funciona igual; so' nao guarda recorde.
    }
  }

  // ------------------------------------------------------------------
  // inicio
  // ------------------------------------------------------------------

  private montarInicio(): void {
    const t = this.telas.inicio;
    const marca = el('h1', 'm-marca', t);
    marca.innerHTML = `${MARCA}<span>RPK.FPS</span>`;

    const pilha = el('nav', 'pilha', t);
    pilha.setAttribute('aria-label', 'Modos de jogo');
    MODOS.forEach((m, i) => {
      const b = el('button', 'conteiner', pilha);
      b.type = 'button';
      b.id = `modo-${m.id}`;
      b.style.setProperty('--tinta', m.tinta);
      b.style.setProperty('--n', String(i));
      const pintura = el('span', 'pintura', b);
      el('b', '', pintura, m.nome);
      el('small', '', pintura, m.resumo);
      el('span', 'portas', b);
      // Escolhido e clicado de novo, o conteiner entra em jogo: quem ja' sabe o
      // que quer nao precisa atravessar a tela ate' o botao.
      b.addEventListener('click', () => {
        if (this.modo === m.id) this.jogar(); else this.escolherModo(m.id);
      });
      b.addEventListener('focus', () => { if (b.matches(':focus-visible')) this.escolherModo(m.id); });
      this.pilha.push(b);
    });

    const lado = el('section', 'm-modo', t);
    const jogar = el('button', 'jogar', null, 'Jogar');
    jogar.type = 'button';
    jogar.id = 'btn-jogar';
    jogar.addEventListener('click', () => this.jogar());
    lado.append(this.modoTexto, this.modoMarca, this.modoOpcoes, jogar, this.comAmigos);
    this.comAmigos.type = 'button';
    this.comAmigos.addEventListener('click', () => this.onSala?.());

    t.append(this.perfilEl);

    const rodape = el('footer', 'm-rodape', t);
    this.botaoDeFolha(rodape, 'Ajustes', 'ajustes');
    this.botaoDeFolha(rodape, 'Controles', 'controles');
    this.botaoDeFolha(rodape, 'Creditos', 'creditos');
    const cheia = el('button', '', rodape, 'Tela cheia');
    cheia.type = 'button';
    cheia.addEventListener('click', () => this.onFullscreen?.());
    // Exigencia da licenca CC BY do fuzil: credito a` vista (ver `Ajustes.creditos`).
    el('p', '', rodape).innerHTML = 'Fuzil: <b>Ak47</b>, de <b>wburton</b>, '
      + '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, adaptado.';
  }

  private botaoDeFolha(pai: HTMLElement, nome: string, qual: 'ajustes' | 'controles' | 'creditos'): void {
    const b = el('button', '', pai, nome);
    b.type = 'button';
    b.addEventListener('click', () => {
      if (this.folhas.aberta === qual) { this.folhas.fechar(); return; }
      this.root.classList.add('com-folha');
      this.folhas.abrir(qual);
    });
  }

  private jogar(): void {
    this.folhas.fechar();
    this.save.ultimoModo = this.modo;
    this.persist();
    this.onPlay?.(this.modo);
  }

  private escolherModo(id: GameMode): void {
    if (this.modo !== id) {
      this.modo = id;
      this.onModeFocus?.(id);
    }
    this.desenharModo();
  }

  private desenharModo(): void {
    const m = MODOS.find((x) => x.id === this.modo)!;
    this.pilha.forEach((b, i) => {
      const on = MODOS[i]!.id === this.modo;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      // A pilha e' uma parada so' do Tab, e dentro dela andam as setas. Parando em cada conteiner,
      // o Tab trocava de modo no caminho e nunca chegava nas opcoes do modo escolhido.
      b.tabIndex = on ? 0 : -1;
    });
    this.modoTexto.textContent = pt(m.texto);

    const p = this.save.perfil;
    let marca = '';
    if (m.id === 'comp' && p.partidas > 0) {
      marca = `${p.vitorias} ${p.vitorias === 1 ? 'vitoria' : 'vitorias'} em ${p.partidas} ${p.partidas === 1 ? 'partida' : 'partidas'}`;
    } else if (m.id === 'waves' && this.save.bestWave > 0) {
      marca = `Seu recorde: onda ${this.save.bestWave}, ${this.save.bestScore.toLocaleString('pt-BR')} pontos`;
    }
    this.modoMarca.textContent = pt(marca);
    this.modoMarca.classList.toggle('hidden', !marca);

    this.comAmigos.classList.toggle('hidden', m.id !== 'comp' || !this.sala);
    this.modoOpcoes.replaceChildren();
    this.modoOpcoes.classList.toggle('hidden', m.id !== 'comp');
    if (m.id === 'comp') {
      el('span', '', this.modoOpcoes, 'Bots');
      for (const [nivel, nome] of NIVEIS) {
        const b = el('button', this.save.settings.botLevel === nivel ? 'on' : '', this.modoOpcoes, nome);
        b.type = 'button';
        b.addEventListener('click', () => {
          this.save.settings = { ...this.save.settings, botLevel: nivel };
          this.persist();
          this.desenharModo();
          // Os botoes nasceram de novo: sem isto o teclado perde o lugar.
          this.modoOpcoes.querySelector<HTMLElement>('.on')?.focus({ preventScroll: true });
        });
      }
    }
  }

  private desenharPerfil(): void {
    const p = this.save.perfil;
    const n = nivelDe(p.xp);
    const e = this.perfilEl;
    e.replaceChildren();
    el('div', 'nivel h-num', e, String(n.nivel));
    const d = el('div', 'dados', e);
    const nome = el('input', '', d);
    nome.value = p.nome;
    nome.maxLength = 14;
    nome.spellcheck = false;
    nome.setAttribute('aria-label', 'Seu nome no jogo');
    nome.title = 'Clique para mudar seu nome';
    nome.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter' || ev.key === 'Escape') nome.blur();
    });
    nome.addEventListener('change', () => {
      p.nome = nome.value = nomeValido(nome.value);
      this.persist();
    });
    el('span', '', d, n.patente);
    const barra = el('i', '', d);
    barra.style.setProperty('--v', String(n.dentro / n.precisa));
    barra.title = pt(`${n.dentro} de ${n.precisa} de experiencia`);
  }

  // ------------------------------------------------------------------
  // pausa
  // ------------------------------------------------------------------

  private montarPausa(): void {
    const t = this.telas.pausa;
    const titulo = el('h2', '', t, 'Pausado');
    const conta = el('p', '', t);
    const nav = el('nav', '', t);
    const item = (nome: string, faz: () => void, cls = ''): HTMLElement => {
      const b = el('button', cls, nav, nome);
      b.type = 'button';
      b.addEventListener('click', faz);
      return b;
    };
    const volta = item('Continuar', () => { this.folhas.fechar(); this.onResume?.(); }, 'principal');
    this.botaoDeFolha(nav, 'Ajustes', 'ajustes');
    this.botaoDeFolha(nav, 'Controles', 'controles');
    item('Tela cheia', () => this.onFullscreen?.());
    const recomeca = item('Recomecar', () => { this.folhas.fechar(); this.onRestart?.(); });
    const sai = item('Sair pro menu', () => { this.folhas.fechar(); this.onQuit?.(); });
    this.pausaNomes = { titulo, conta, volta, recomeca, sai };
  }

  // ------------------------------------------------------------------
  // sala
  // ------------------------------------------------------------------

  /** Ha' servidor de salas: o competitivo ganha o "Jogar com amigos". */
  oferecerSala(pedidos: Omit<PedidosDaSala, 'nome' | 'trocarNome'>): Sala {
    this.sala = new Sala({
      ...pedidos,
      nome: () => this.save.perfil.nome,
      trocarNome: (nome) => { this.save.perfil.nome = nome; this.persist(); },
    });
    this.telas.sala.replaceWith(this.sala.root);
    this.telas.sala = this.sala.root;
    return this.sala;
  }

  showSala(): void {
    this.modo = 'comp';
    this.mostrar('sala');
    this.onModeFocus?.('comp');
  }

  get naSala(): boolean { return this.visivel && this.root.dataset.tela === 'sala'; }

  // ------------------------------------------------------------------
  // melhorias
  // ------------------------------------------------------------------

  /**
   * Oferta de melhorias entre ondas. Devolve o foco pro teclado: as teclas
   * 1..3 escolhem sem tirar a mao do lugar.
   */
  showUpgrades(wave: number, options: Upgrade[], taken: Map<string, number>): void {
    const t = this.telas.melhoria;
    t.replaceChildren();
    el('h2', '', t, `Onda ${wave} vencida`);
    el('p', '', t, 'Escolha uma melhoria pra seguir.');
    const box = el('div', 'cartas', t);
    this.cartas = options.map((up, i) => {
      const c = el('button', 'carta', box);
      c.type = 'button';
      el('kbd', '', c, String(i + 1));
      el('b', '', c, up.name);
      el('p', '', c, up.description);
      // Um furo por vez que ela ainda pode ser escolhida.
      const furos = el('span', 'furos', c);
      const tem = taken.get(up.id) ?? 0;
      for (let k = 0; k < up.maxStacks; k++) el('i', k < tem ? 'on' : k === tem ? 'agora' : '', furos);
      furos.title = `${tem} de ${up.maxStacks}`;
      c.addEventListener('click', () => this.onUpgradePicked?.(up));
      return c;
    });
    this.mostrar('melhoria');
    this.cartas[0]?.focus({ preventScroll: true });
  }

  /** Escolha por teclado (1..3) enquanto a oferta esta' aberta. */
  pickUpgradeByIndex(index: number): boolean {
    const c = this.cartas[index];
    if (!c) return false;
    c.click();
    return true;
  }

  // ------------------------------------------------------------------
  // fim de partida
  // ------------------------------------------------------------------

  showEnd(f: FimDePartida): void {
    const antes = this.save.perfil.xp;
    const ganho = f.xp.reduce((s, x) => s + x.valor, 0);
    this.save.perfil.xp = antes + ganho;
    this.persist();

    const t = this.telas.fim;
    t.replaceChildren();
    t.classList.toggle('perdeu', !f.vitoria);
    const cab = el('header', '', t);
    if (f.time) {
      cab.dataset.time = f.time;
      el('div', 'selo', cab).innerHTML = ICONE_DO_TIME[f.time];
    }
    const dizer = el('div', '', cab);
    el('h2', '', dizer, f.titulo);
    el('p', '', dizer, f.sub);

    const corpo = el('div', 'corpo', t);
    if (f.placar) {
      montarPlacar(el('div', 'placar-final', corpo), f.placar);
    } else {
      const n = el('div', 'numeros', corpo);
      for (const [nome, valor] of f.numeros ?? []) {
        const d = el('div', '', n);
        el('b', 'h-num', d, valor);
        el('span', '', d, nome);
      }
    }

    const lado = el('aside', '', corpo);
    if (f.xp.length > 0) this.blocoDeXp(lado, f.xp, antes, antes + ganho);
    if (f.melhorias && f.melhorias.length > 0) {
      const m = el('div', 'levou', lado);
      el('h3', '', m, 'Suas melhorias');
      for (const u of f.melhorias) {
        const d = el('div', '', m);
        el('span', '', d, u.name);
        if (u.count > 1) el('b', '', d, `x${u.count}`);
      }
    }
    const acoes = el('div', 'acoes', lado);
    const de = el('button', 'jogar', acoes, f.sala ? 'Voltar pra sala' : 'Jogar de novo');
    de.type = 'button';
    de.id = 'btn-restart';
    de.addEventListener('click', () => this.onRestart?.());
    const sair = el('button', '', acoes, f.sala ? 'Sair da sala' : 'Voltar pro menu');
    sair.type = 'button';
    sair.addEventListener('click', () => this.onQuit?.());

    this.mostrar('fim');
    de.focus({ preventScroll: true });
  }

  /** O extrato da experiencia, e a barra enchendo do que tinha ate' o que tem. */
  private blocoDeXp(pai: HTMLElement, linhas: GanhoDeXp[], de: number, ate: number): void {
    const b = el('div', 'xp', pai);
    const topo = el('div', 'topo', b);
    const num = el('div', 'nivel h-num', topo);
    const pat = el('span', '', topo);
    const barra = el('i', '', b);
    const subiu = el('p', 'subiu hidden', b);
    const lista = el('dl', '', b);
    for (const l of linhas) {
      el('dt', '', lista, l.de);
      el('dd', 'h-num mais', lista, String(l.valor));
    }
    const nivelAntes = nivelDe(de).nivel;
    const pintar = (xp: number): void => {
      const n = nivelDe(xp);
      num.textContent = String(n.nivel);
      pat.textContent = n.patente;
      barra.style.setProperty('--v', String(n.dentro / n.precisa));
      if (n.nivel > nivelAntes && subiu.classList.contains('hidden')) {
        subiu.classList.remove('hidden');
        subiu.textContent = pt(nivelDe(de).patente === n.patente
          ? `Subiu pro nivel ${n.nivel}` : `Promovido a ${n.patente}`);
      }
    };
    pintar(de);
    const vez = ++this.animXp;
    const t0 = performance.now() + 500;
    const passo = (agora: number): void => {
      if (vez !== this.animXp) return;
      const k = Math.min(1, Math.max(0, (agora - t0) / 1500));
      pintar(de + (ate - de) * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  }

  // ------------------------------------------------------------------
  // qual tela
  // ------------------------------------------------------------------

  showStart(): void {
    const daSala = this.naSala;
    this.desenharModo();
    this.desenharPerfil();
    this.mostrar('inicio');
    this.onModeFocus?.(this.modo);
    if (daSala) this.comAmigos.focus({ preventScroll: true });
  }
  /** Com o foco no Continuar, Enter volta pro jogo sem procurar o mouse. */
  showPause(online: PausaOnline | null = null): void {
    const { titulo, conta, volta, recomeca, sai } = this.pausaNomes;
    titulo.textContent = pt(!online ? 'Pausado' : online.comecou ? 'A partida comecou' : 'Menu');
    conta.textContent = pt(!online ? '' : online.comecou ? 'Seu lugar ja\' esta\' em campo.' : 'A partida continua sem voce.');
    volta.textContent = pt(online?.comecou ? 'Entrar em campo' : 'Continuar');
    recomeca.classList.toggle('hidden', online !== null);
    sai.textContent = pt(!online ? 'Sair pro menu' : online.dona ? 'Encerrar a partida' : 'Sair da sala');
    this.mostrar('pausa');
    this.telas.pausa.querySelector<HTMLElement>('.principal')?.focus({ preventScroll: true });
  }

  hideAll(): void { this.mostrar(null); }

  get visivel(): boolean { return !this.root.classList.contains('hidden'); }

  private mostrar(qual: Tela | null): void {
    this.folhas.fechar();
    for (const [nome, e] of Object.entries(this.telas)) e.classList.toggle('hidden', nome !== qual);
    this.root.classList.toggle('hidden', qual === null);
    if (qual) this.root.dataset.tela = qual;
    if (qual !== 'fim') this.animXp++;
    if (qual === null) (document.activeElement as HTMLElement | null)?.blur?.();
  }

  /** Setas andam pela pilha, Enter joga, Esc fecha a folha (ou continua, na pausa). */
  private onKey = (e: KeyboardEvent): void => {
    if (!this.visivel || e.defaultPrevented) return;
    const tela = this.root.dataset.tela as Tela;
    if (e.key === 'Escape') {
      // Sem parar aqui, a mesma tecla chega no `Input` e o jogo pausa de novo no
      // quadro seguinte.
      e.stopImmediatePropagation();
      if (this.folhas.aberta) this.folhas.fechar();
      else if (tela === 'pausa') this.onResume?.();
      else if (tela === 'sala') this.sala!.voltar();
      return;
    }
    if (tela !== 'inicio' || this.folhas.aberta || e.target instanceof HTMLInputElement) return;
    const i = MODOS.findIndex((m) => m.id === this.modo);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const j = (i + (e.key === 'ArrowDown' ? 1 : MODOS.length - 1)) % MODOS.length;
      this.escolherModo(MODOS[j]!.id);
      this.pilha[j]!.focus({ preventScroll: true });
    } else if (e.key === 'Enter' && (e.target === document.body || this.pilha.includes(e.target as HTMLButtonElement))) {
      e.preventDefault();
      // Pelo mesmo motivo do Escape: dentro da partida o Enter pula a fase de compra.
      e.stopImmediatePropagation();
      this.jogar();
    }
  };
}

