import { CORES_DA_MIRA, montarMira, vestirMira, type MiraConfig } from './mira';
import { MARCA } from './icones';
import { el, pt } from './texto';
import type { Settings } from './Screens';

/** Teclas do jogo, agrupadas por quando se precisa delas. */
const CONTROLES: { titulo: string; linhas: [string[], string][] }[] = [
  {
    titulo: 'Andar',
    linhas: [
      [['W', 'A', 'S', 'D'], 'Mover'],
      [['Shift'], 'Correr. No competitivo, andar sem fazer barulho'],
      [['Ctrl'], 'Agachar'],
      [['Espaco'], 'Pular'],
    ],
  },
  {
    titulo: 'Atirar',
    linhas: [
      [['Botao 1'], 'Atirar. Com a faca, golpe rapido'],
      [['Botao 2'], 'Mirar. Com a faca, estocada. Com granada, rolar perto'],
      [['R'], 'Recarregar'],
      [['1', '2', '3', '4'], 'Trocar de arma (4 passa pelas granadas)'],
      [['Q'], 'Voltar pra arma anterior'],
    ],
  },
  {
    titulo: 'Competitivo',
    linhas: [
      [['B'], 'Abrir a loja, na base'],
      [['E'], 'Segurar pra armar ou desarmar a carga. Pegar arma do chao'],
      [['G'], 'Largar a carga ou a arma da mao'],
      [['Tab'], 'Ver o placar'],
      [['Enter'], 'Comecar a rodada, ou ir pra proxima, sem esperar'],
      [['Espaco'], 'Quando voce cai, acelerar o resto da rodada'],
    ],
  },
  {
    titulo: 'Jogo',
    linhas: [
      [['F'], 'Tela cheia'],
      [['F3'], 'Medidor de desempenho'],
      [['Esc'], 'Pausar'],
    ],
  },
];

/** De quanto a quanto o campo de visao vai. */
export const FOV: [number, number] = [80, 135];

type Aba = 'jogo' | 'mira' | 'imagem' | 'som';
const ABAS: [Aba, string][] = [['jogo', 'Jogo'], ['mira', 'Mira'], ['imagem', 'Imagem'], ['som', 'Som']];

/**
 * As folhas que abrem do lado: ajustes, controles e creditos. As mesmas servem
 * pro menu inicial e pra pausa.
 *
 * Cada mudanca vale na hora (`aoMudar`), sem botao de salvar: volume e
 * sensibilidade so' se acertam ouvindo e mexendo.
 */
export class Folhas {
  readonly root = el('section', 'folha hidden');
  aoMudar: (s: Settings) => void = () => {};
  aoFechar: () => void = () => {};
  private aba: Aba = 'jogo';
  private atual: 'ajustes' | 'controles' | 'creditos' | null = null;
  /** O botao que abriu: ao fechar, o foco volta pra ele. */
  private veioDe: HTMLElement | null = null;

  constructor(private ler: () => Settings) {}

  get aberta(): string | null { return this.atual; }

  abrir(qual: 'ajustes' | 'controles' | 'creditos'): void {
    if (!this.atual) this.veioDe = document.activeElement as HTMLElement | null;
    this.atual = qual;
    this.root.classList.remove('hidden');
    this.desenhar();
    this.root.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
  }

  fechar(): void {
    if (!this.atual) return;
    this.atual = null;
    this.root.classList.add('hidden');
    this.aoFechar();
    this.veioDe?.focus({ preventScroll: true });
    this.veioDe = null;
  }

  private desenhar(): void {
    const r = this.root;
    r.replaceChildren();
    const cab = el('header', '', r);
    el('h2', '', cab, this.atual === 'ajustes' ? 'Ajustes' : this.atual === 'controles' ? 'Controles' : 'Creditos');
    const x = el('button', 'fechar', cab, 'Fechar');
    x.type = 'button';
    x.addEventListener('click', () => this.fechar());
    const corpo = el('div', 'corpo');
    if (this.atual === 'ajustes') {
      const abas = el('nav', 'abas', r);
      for (const [id, nome] of ABAS) {
        const b = el('button', id === this.aba ? 'on' : '', abas, nome);
        b.type = 'button';
        b.addEventListener('click', () => {
          this.aba = id;
          this.desenhar();
          r.querySelector<HTMLElement>('.abas .on')?.focus({ preventScroll: true });
        });
      }
      r.append(corpo);
      this[this.aba](corpo);
    } else {
      r.append(corpo);
      if (this.atual === 'controles') this.controles(corpo); else this.creditos(corpo);
    }
  }

  // ------------------------------------------------------------------
  // pecas
  // ------------------------------------------------------------------

  private mudar(parte: Partial<Settings>): void { this.aoMudar({ ...this.ler(), ...parte }); }

  private regua(pai: HTMLElement, nome: string, nota: string, min: number, max: number, passo: number,
    valor: number, mostrar: (v: number) => string, mudar: (v: number) => void, digitavel = false): void {
    const l = el('label', 'ajuste', pai);
    const t = el('span', '', l);
    el('b', '', t, nome);
    if (nota) el('small', '', t, nota);
    const i = el('input', '', l);
    i.type = 'range';
    i.min = String(min); i.max = String(max); i.step = String(passo); i.value = String(valor);
    const pintar = (): void => i.style.setProperty('--v', String((Number(i.value) - min) / (max - min)));
    pintar();
    if (!digitavel) {
      const o = el('output', 'h-num', l, mostrar(valor));
      i.addEventListener('input', () => {
        pintar();
        o.textContent = mostrar(Number(i.value));
        mudar(Number(i.value));
      });
      return;
    }
    // O numero exato, pra quem traz o dele de outro jogo: a regua nao para em 1,27.
    const o = el('input', 'h-num', l);
    o.type = 'text';
    o.inputMode = 'decimal';
    o.value = mostrar(valor);
    o.setAttribute('aria-label', pt(nome));
    i.addEventListener('input', () => {
      pintar();
      o.value = mostrar(Number(i.value));
      mudar(Number(i.value));
    });
    o.addEventListener('focus', () => o.select());
    o.addEventListener('keydown', (e) => { if (e.key === 'Enter') o.blur(); });
    o.addEventListener('change', () => {
      const v = parseFloat(o.value.replace(',', '.'));
      if (Number.isFinite(v)) valor = Math.round(Math.min(max, Math.max(min, v)) * 1000) / 1000;
      o.value = mostrar(valor);
      i.value = String(valor);
      pintar();
      mudar(valor);
    });
  }

  private chave(pai: HTMLElement, nome: string, nota: string, ligada: boolean, mudar: (v: boolean) => void): void {
    const l = el('label', 'ajuste chave', pai);
    const t = el('span', '', l);
    el('b', '', t, nome);
    if (nota) el('small', '', t, nota);
    const i = el('input', '', l);
    i.type = 'checkbox';
    i.checked = ligada;
    i.addEventListener('change', () => mudar(i.checked));
  }

  private escolha<T extends string>(pai: HTMLElement, nome: string, opcoes: [T, string][], valor: T, mudar: (v: T) => void): void {
    const l = el('div', 'ajuste escolha', pai);
    el('b', '', el('span', '', l), nome);
    const fila = el('div', '', l);
    for (const [id, texto] of opcoes) {
      const b = el('button', id === valor ? 'on' : '', fila, texto);
      b.type = 'button';
      b.addEventListener('click', () => {
        fila.querySelectorAll('button').forEach((o) => o.classList.toggle('on', o === b));
        mudar(id);
      });
    }
  }

  // ------------------------------------------------------------------
  // abas
  // ------------------------------------------------------------------

  private jogo(p: HTMLElement): void {
    const s = this.ler();
    const virgula = (v: number): string => (Math.round(v * 100) === v * 100 ? v.toFixed(2) : String(v)).replace('.', ',');
    this.regua(p, 'Sensibilidade do mouse', 'Na mesma conta dos outros jogos de tiro tatico: digite o numero que voce usa la\'.',
      0.1, 8, 0.05, s.sensitivity, virgula, (v) => this.mudar({ sensitivity: v }), true);
    this.regua(p, 'Sensibilidade ao mirar', 'Em 1, a mira anda o mesmo tanto na tela com ou sem luneta.',
      0.3, 2, 0.05, s.sensMira, virgula, (v) => this.mudar({ sensMira: v }), true);
    this.escolha(p, 'Botao direito', [['segura', 'Segurar'], ['alterna', 'Alternar']], s.miraAlterna ? 'alterna' : 'segura', (v) => this.mudar({ miraAlterna: v === 'alterna' }));
    this.chave(p, 'Mouse sem aceleracao', 'O mesmo gesto gira sempre o mesmo tanto. Alguns navegadores nao deixam.', s.mouseCru, (v) => this.mudar({ mouseCru: v }));
    this.regua(p, 'Campo de visao', 'Maior mostra mais dos lados e deixa o alvo menor.', ...FOV, 1, s.fov, (v) => `${v}\u00b0`, (v) => this.mudar({ fov: v }));
    this.chave(p, 'Girar com o mouse na borda', 'So\' vale quando o navegador nao deixa capturar o mouse.', s.edgeTurn, (v) => this.mudar({ edgeTurn: v }));
  }

  private mira(p: HTMLElement): void {
    const quadro = el('div', 'previa', p);
    const m = el('div', '', quadro);
    m.id = 'crosshair';
    montarMira(m);
    const muda = (parte: Partial<MiraConfig>): void => {
      const mira = { ...this.ler().mira, ...parte };
      vestirMira(m, mira);
      this.mudar({ mira });
    };
    const c = this.ler().mira;
    vestirMira(m, c);

    const cores = el('div', 'ajuste cores', p);
    el('b', '', el('span', '', cores), 'Cor');
    const fila = el('div', '', cores);
    for (const { nome, cor } of CORES_DA_MIRA) {
      const b = el('button', cor === c.cor ? 'on' : '', fila);
      b.type = 'button';
      b.style.setProperty('--cor', cor);
      b.setAttribute('aria-label', nome);
      b.addEventListener('click', () => {
        fila.querySelectorAll('button').forEach((o) => o.classList.toggle('on', o === b));
        muda({ cor });
      });
    }
    const px = (v: number): string => `${v} px`;
    this.regua(p, 'Tamanho', '', 2, 18, 1, c.tamanho, px, (v) => muda({ tamanho: v }));
    this.regua(p, 'Espessura', '', 1, 5, 1, c.espessura, px, (v) => muda({ espessura: v }));
    this.regua(p, 'Espaco no meio', '', 0, 14, 1, c.vao, px, (v) => muda({ vao: v }));
    this.chave(p, 'Ponto no centro', '', c.ponto, (v) => muda({ ponto: v }));
    this.chave(p, 'Tracos', 'Sem eles, sobra so\' o ponto.', c.tracos, (v) => muda({ tracos: v }));
    this.chave(p, 'Abrir conforme a arma', 'A mira cresce quando o tiro vai sair torto: andando, pulando, em rajada.', c.dinamica, (v) => muda({ dinamica: v }));
  }

  private imagem(p: HTMLElement): void {
    const s = this.ler();
    this.escolha(p, 'Qualidade', [['baixa', 'Baixa'], ['media', 'Media'], ['alta', 'Alta']], s.quality, (v) => this.mudar({ quality: v }));
    this.chave(p, 'Segurar os 60 quadros', 'Baixa a resolucao sozinho quando o jogo pesa, e devolve depois.', s.autoResolution, (v) => this.mudar({ autoResolution: v }));
    this.regua(p, 'Resolucao', 'Se o jogo estiver lento, este e\' o ajuste que mais ajuda.', 50, 100, 5, Math.round(s.resolution * 100), (v) => `${v}%`, (v) => this.mudar({ resolution: v / 100 }));
    this.chave(p, 'Numeros de dano', 'O dano salta do alvo a cada acerto.', s.damageNumbers, (v) => this.mudar({ damageNumbers: v }));
  }

  private som(p: HTMLElement): void {
    const s = this.ler();
    this.regua(p, 'Volume geral', '', 0, 100, 1, Math.round(s.volume * 100), (v) => String(v), (v) => this.mudar({ volume: v / 100 }));
    this.regua(p, 'Musica', 'Toca no menu, na compra, nas ondas e no fim da carga. Com a rodada valendo, silencio.', 0, 100, 1, Math.round(s.musica * 100), (v) => String(v), (v) => this.mudar({ musica: v / 100 }));
    this.chave(p, 'Som pra fone de ouvido', 'Da\' pra saber se o passo veio de frente, das costas ou de cima. Com caixa de som, desligue.', s.fone, (v) => this.mudar({ fone: v }));
  }

  // ------------------------------------------------------------------

  private controles(p: HTMLElement): void {
    for (const g of CONTROLES) {
      const b = el('div', 'grupo', p);
      el('h3', '', b, g.titulo);
      for (const [teclas, faz] of g.linhas) {
        const l = el('div', 'tecla-linha', b);
        const t = el('span', '', l);
        for (const k of teclas) el('kbd', '', t, k);
        el('p', '', l, faz);
      }
    }
  }

  /**
   * O fuzil e' CC BY, que EXIGE credito a` vista de quem joga; o resto e' CC0 ou
   * OFL e entra por educacao. Fica aqui, e nao so' no CREDITS.md, porque o
   * build de arquivo unico circula sozinho.
   */
  private creditos(p: HTMLElement): void {
    p.innerHTML = MARCA + pt(
      '<h3>Fuzil</h3><p>Modelo <b>Ak47</b>, de <b>wburton</b>, sob licenca '
      + '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Adaptado pro jogo.</p>'
      + '<h3>Personagens e demais armas</h3><p>Quaternius, em dominio publico (CC0).</p>'
      + '<h3>Letra</h3><p>Anybody, da Etcetera Type Company, sob licenca SIL Open Font 1.1.</p>'
      + '<h3>Todo o resto</h3><p>Mapas, texturas, efeitos e a maior parte dos sons saem do codigo do jogo.</p>',
    );
  }
}
