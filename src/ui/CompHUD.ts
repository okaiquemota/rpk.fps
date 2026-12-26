import { clamp } from '../core/math';
import type { Team } from '../comp/types';
import { WEAPON_DEFS, type WeaponId } from '../weapons/WeaponDefs';
import { COMP, ECONOMY, GRENADES } from '../config';
import { weaponIcon } from './weaponIcons';
import { ICONE } from './icones';
import { ICONE_DO_TIME, montarPlacar, type DadosDoPlacar } from './Placar';
import { dinheiro, el, escrever, pt } from './texto';

/** O que a loja vende: as armas pelo id, mais colete, colete+capacete e kit. */
export type BuyItem = WeaponId | 'vest' | 'vesthelm' | 'kit';

export interface BuyState {
  money: number;
  team: Team;
  owned: Set<BuyItem>;
  canBuy: boolean;
  /** Por que nao da' pra comprar agora (vazio quando da'). */
  reason: string;
  grenades: { he: number; flash: number; smoke: number };
  /** O que a compra rapida levaria com este dinheiro. */
  sugestao: BuyItem[];
}

/** Um retrato no topo: `vida` 0..1 (0 = fora), so' de verdade pros aliados. */
export interface Vivo { vida: number; eu?: boolean }

export interface Destaque { nome: string; motivo: string }

export interface FichaDaMorte {
  /** Vazio: ninguem em particular (a explosao da carga). */
  quem: string; time: Team | null; arma: WeaponId | null; detalhe: string;
}

/** Colunas da loja. A ordem dentro de cada uma e' a ordem de preco. */
const LOJA: { title: string; items: BuyItem[] }[] = [
  { title: 'Pistolas', items: ['pistol', 'deagle'] },
  { title: 'Curta distancia', items: ['shotgun', 'smg'] },
  { title: 'Fuzis', items: ['rifle', 'sniper'] },
  { title: 'Protecao', items: ['vest', 'vesthelm', 'kit'] },
  { title: 'Granadas', items: ['flash', 'smoke', 'he'] },
];

const EQUIPAMENTO = {
  vest: { nome: 'Colete', icone: ICONE.colete },
  vesthelm: { nome: 'Colete e capacete', icone: ICONE.capacete },
  kit: { nome: 'Kit de desarme', icone: ICONE.kit },
} as const;

/** O que cada coisa faz por voce, dito de um jeito que ajude a escolher. */
const PRA_QUE: Record<BuyItem, string> = {
  pistol: 'A que vem de graca. Certeira no primeiro tiro.',
  deagle: 'Na cabeca derruba com um tiro, mesmo de capacete.',
  shotgun: 'De perto resolve num disparo. De longe, quase nada.',
  smg: 'Boa de atirar andando, e paga o dobro por abate.',
  rifle: 'Na cabeca derruba com um tiro. O padrao da partida.',
  sniper: 'Um tiro no peito basta. Pesada e ruim de perto.',
  knife: 'Correr com ela na mao e\' mais rapido.',
  vest: 'Segura parte do dano no tronco.',
  vesthelm: 'Protege o tronco e a cabeca.',
  kit: `Desarma a carga em ${COMP.defuseTimeKit} segundos, em vez de ${COMP.defuseTime}.`,
  flash: 'Cega quem estiver olhando. Cabem duas.',
  smoke: `Fecha a visao por ${GRENADES.smokeLife} segundos.`,
  he: `Machuca quem estiver a ate ${GRENADES.heRadius} metros.`,
};

export const nomeDoItem = (item: BuyItem): string =>
  (item in EQUIPAMENTO ? EQUIPAMENTO[item as keyof typeof EQUIPAMENTO].nome : WEAPON_DEFS[item as WeaponId].name);

/** Cabeca e ombros, pro retrato de cada jogador no topo. */
const RETRATO = '<svg viewBox="0 0 24 26" aria-hidden="true"><path fill="currentColor" d="M12 3.500c3.300 0 5.300 2.300 5.300 5.400 0 1.300-.2 2.300-.7 3.300l.9.3-.3 1.900-2 .5c-.4.700-.9 1.300-1.400 1.700v1.300c4.500 1 7.700 3.200 7.700 6.600V26H2.500v-1.500c0-3.400 3.200-5.600 7.700-6.600v-1.300c-.5-.4-1-1-1.400-1.700l-2-.5-.3-1.900.9-.3c-.5-1-.7-2-.7-3.300 0-3.100 2-5.400 5.300-5.400Z"/></svg>';

/**
 * HUD do modo competitivo. Fica por cima do HUD normal (vida, municao, mira,
 * feed e radar continuam sendo dele) e soma o que so' existe em rodada: placar
 * de times, dinheiro, loja, carga, espectador.
 *
 * Tudo e' criado em codigo, dentro do `#hud`. Os setters comparam antes de
 * escrever, como no HUD: sao chamados todo quadro.
 */
export class CompHUD {
  /** Chamado ao escolher um item da loja. */
  onBuy: (item: BuyItem) => void = () => {};
  onBuyQuick: () => void = () => {};

  private hud = document.getElementById('hud')!;
  private root = el('div', 'hidden');

  // topo
  private vivosNos = el('div', 'c-vivos nosso');
  private vivosEles = el('div', 'c-vivos');
  private pontosNos = el('div', 'lado');
  private pontosEles = el('div', 'lado');
  private meio = el('div', 'meio');

  // esquerda
  private money = el('b', 'h-num');
  private extrato = el('div', 'c-extrato');
  private radioBox = el('div', 'c-radio');

  // centro
  private faixa = el('div', 'c-faixa hidden');
  private dica = el('div', 'c-dica hidden');
  private dicaLoja = el('div', 'c-dica-loja hidden');
  private progresso = el('div', 'c-progresso hidden');
  private progIcone = el('span');
  private progRotulo = el('span');
  private progSeg = el('span', 'h-num');
  private progBarra = el('i');
  private assistindo = el('div', 'c-assistindo hidden');
  private morte = el('div', 'c-morte hidden');

  // telas
  private clarao = el('div', 'c-clarao');
  private fumaca = el('div', 'c-fumaca');
  private geral = el('div', 'c-geral hidden');
  private loja = el('div', 'c-loja hidden');
  private lojaDinheiro = el('b', 'h-num');
  private lojaAviso = el('p');
  private lojaColunas: HTMLElement[] = [];
  private lojaFicha = el('div', 'ficha');
  private rapida = el('button', 'rapida');
  private botoes = new Map<BuyItem, { btn: HTMLButtonElement; preco: HTMLElement; tem: HTMLElement }>();
  private coluna = -1;
  private estado: BuyState | null = null;

  private faixaT = 0;
  private dicaT = 0;
  private morteT = 0;
  private open = false;
  private last = {
    topo: '', money: -1, dicaLoja: '', prog: '', clarao: -1, fumaca: -1, geral: '', assist: '', dica: '', loja: '', bipe: '',
  };

  constructor() {
    const r = this.root;
    this.hud.appendChild(r);
    // A fumaca fica por baixo dos numeros; o clarao cega de verdade, entao vai
    // por cima do HUD inteiro.
    r.append(this.fumaca);

    // ---- topo ----
    const topo = el('div', 'c-topo', r);
    const placar = el('div', 'placar');
    placar.append(this.pontosNos, this.meio, this.pontosEles);
    topo.append(this.vivosNos, placar, this.vivosEles);

    // ---- esquerda ----
    const carteira = el('div', 'c-carteira', r);
    carteira.append(this.extrato, this.money);
    r.append(this.radioBox);

    // ---- centro ----
    const rotulo = el('div', 'rotulo', this.progresso);
    rotulo.append(this.progIcone, this.progRotulo, this.progSeg);
    el('div', 'barra', this.progresso).append(this.progBarra);
    r.append(this.faixa, this.dica, this.dicaLoja, this.progresso, this.assistindo);
    // Esta vale em todo modo onde se morre, e o resto deste painel so' no competitivo.
    this.hud.append(this.morte);

    // ---- telas ----
    r.append(this.geral, this.clarao, this.loja);
    this.buildShop();
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
  }

  reset(): void {
    this.extrato.replaceChildren();
    this.radioBox.replaceChildren();
    this.hideBanner();
    this.hideScoreboard();
    this.closeBuy();
    this.setProgress(null, 0, 1);
    this.setSpectate(null, 'atk');
    this.hideDeath();
    this.setFlash(0);
    this.setSmoke(0);
    this.dica.classList.add('hidden');
    this.dicaT = 0;
    for (const k of Object.keys(this.last) as (keyof typeof this.last)[]) {
      const v = this.last[k];
      (this.last as Record<string, string | number>)[k] = typeof v === 'number' ? -1 : '?';
    }
  }

  /** Relogio dos avisos temporarios. Chamado uma vez por quadro. */
  update(dt: number): void {
    if (this.faixaT > 0 && (this.faixaT -= dt) <= 0) this.faixa.classList.add('hidden');
    if (this.dicaT > 0 && (this.dicaT -= dt) <= 0) this.dica.classList.add('hidden');
    if (this.morteT > 0 && (this.morteT -= dt) <= 0) this.morte.classList.add('hidden');
  }

  // ------------------------------------------------------------------
  // topo
  // ------------------------------------------------------------------

  setTopBar(us: number, them: number, team: Team, timer: string, planted: boolean, rotulo: '' | 'Compra' | 'Intervalo',
    nos: Vivo[], eles: Vivo[]): void {
    const v = (l: Vivo[]): string => l.map((x) => `${Math.round(x.vida * 20)}${x.eu ? 'e' : ''}`).join();
    const chave = `${us}|${them}|${team}|${timer}|${planted}|${rotulo}|${v(nos)}|${v(eles)}`;
    if (chave === this.last.topo) return;
    this.last.topo = chave;
    const outro: Team = team === 'atk' ? 'def' : 'atk';
    this.hud.dataset.time = team;
    for (const [e, t] of [[this.pontosNos, team], [this.vivosNos, team], [this.pontosEles, outro], [this.vivosEles, outro]] as const) {
      e.dataset.time = t;
    }
    escrever(this.pontosNos, String(us));
    escrever(this.pontosEles, String(them));
    this.retratos(this.vivosNos, nos);
    this.retratos(this.vivosEles, eles);

    this.meio.classList.toggle('carga', planted);
    this.meio.classList.toggle('compra', rotulo === 'Compra');
    this.meio.replaceChildren();
    if (planted) this.meio.innerHTML = ICONE.carga;
    else {
      el('b', 'h-num', this.meio, timer);
      if (rotulo) el('small', '', this.meio, rotulo);
    }
  }

  /** A carga no topo pisca no ritmo do bipe: e' o relogio que o jogador nao ve'. */
  setBipe(intervalo: number): void {
    const s = `${intervalo.toFixed(1)}s`;
    if (s === this.last.bipe) return;
    this.last.bipe = s;
    this.meio.style.setProperty('--bipe', s);
  }

  private retratos(root: HTMLElement, l: Vivo[]): void {
    while (root.childElementCount < l.length) el('div', 'c-vivo', root).innerHTML = RETRATO;
    while (root.childElementCount > l.length) root.lastElementChild!.remove();
    l.forEach((x, i) => {
      const e = root.children[i] as HTMLElement;
      e.classList.toggle('morto', x.vida <= 0);
      e.classList.toggle('eu', x.eu === true);
      e.style.setProperty('--vida', String(clamp(x.vida, 0, 1)));
    });
  }

  // ------------------------------------------------------------------
  // dinheiro e radio
  // ------------------------------------------------------------------

  setMoney(n: number): void {
    if (n === this.last.money) return;
    this.last.money = n;
    this.money.textContent = dinheiro(n);
  }

  moneyDelta(delta: number, reason: string): void {
    const linha = el('div', delta >= 0 ? 'mais' : 'menos', this.extrato,
      `${delta >= 0 ? '' : '\u2212'}${dinheiro(Math.abs(delta))}${reason ? ' ' + reason : ''}`);
    setTimeout(() => linha.remove(), 3200);
    while (this.extrato.childElementCount > 4) this.extrato.firstElementChild?.remove();
  }

  setBuyHint(segundos: number | null): void {
    const chave = segundos === null ? '' : String(segundos);
    if (chave === this.last.dicaLoja) return;
    this.last.dicaLoja = chave;
    this.dicaLoja.classList.toggle('hidden', segundos === null);
    if (segundos !== null) this.dicaLoja.innerHTML = `<kbd>B</kbd> Abrir a loja <span class="h-num">${segundos} s</span>`;
  }

  radio(name: string, text: string, team: Team): void {
    const linha = el('div', '', this.radioBox);
    linha.dataset.time = team;
    if (name) el('b', '', linha, name);
    linha.append(pt(text));
    setTimeout(() => linha.remove(), 5200);
    while (this.radioBox.childElementCount > 5) this.radioBox.firstElementChild?.remove();
  }

  // ------------------------------------------------------------------
  // avisos
  // ------------------------------------------------------------------

  /** Faixa atravessando a tela. `time` e' de quem e' a noticia: da' cor e brasao. */
  banner(title: string, sub: string, time: Team, seconds: number, destaque?: Destaque | null, icone?: string): void {
    const f = this.faixa;
    f.replaceChildren();
    f.dataset.time = time;
    el('div', 'selo', f).innerHTML = icone ?? ICONE_DO_TIME[time];
    const d = el('div', 'dizer', f);
    el('b', '', d, title);
    el('span', '', d, sub);
    if (destaque) {
      const m = el('div', 'destaque', f);
      const n = el('b', '', m);
      n.innerHTML = ICONE.estrela;
      n.append(destaque.nome);
      el('span', '', m, destaque.motivo);
    }
    f.classList.remove('hidden', 'on');
    void f.offsetWidth; // reinicia a animacao de entrada
    f.classList.add('on');
    this.faixaT = seconds;
  }

  hideBanner(): void {
    this.faixa.classList.add('hidden');
    this.faixaT = 0;
  }

  /** `texto` pode trazer uma tecla entre colchetes: '[E] segure pra armar'. */
  setHint(text: string, seconds: number): void {
    if (text !== this.last.dica) {
      this.last.dica = text;
      this.dica.innerHTML = pt(text).replace(/\[(\w+)\]/g, '<kbd>$1</kbd>');
    }
    this.dica.classList.remove('hidden');
    this.dicaT = seconds;
  }

  setProgress(label: string | null, frac: number, total: number): void {
    const chave = label === null ? '' : `${label}|${Math.round(frac * 200)}`;
    if (chave === this.last.prog) return;
    this.last.prog = chave;
    this.progresso.classList.toggle('hidden', label === null);
    if (label === null) return;
    const icone = label.startsWith('Desarmando') ? ICONE.kit : ICONE.carga;
    if (this.progIcone.innerHTML !== icone) this.progIcone.innerHTML = icone;
    escrever(this.progRotulo, label);
    this.progSeg.textContent = Math.max(0, total * (1 - frac)).toFixed(1).replace('.', ',');
    this.progBarra.style.transform = `scaleX(${clamp(frac, 0, 1)})`;
  }

  setSpectate(name: string | null, team: Team): void {
    const chave = name === null ? '' : `${name}|${team}`;
    if (chave === this.last.assist) return;
    this.last.assist = chave;
    this.assistindo.classList.toggle('hidden', name === null);
    if (name === null) return;
    this.assistindo.dataset.time = team;
    this.assistindo.innerHTML = ICONE.olho;
    el('b', '', this.assistindo, name);
    el('span', '', this.assistindo, 'clique para trocar');
  }

  showDeath(f: FichaDaMorte): void {
    this.hideBanner();
    const m = this.morte;
    m.replaceChildren();
    if (f.time) m.dataset.time = f.time; else delete m.dataset.time;
    const t = el('div', 'texto', m);
    if (!f.quem) {
      el('b', '', t, 'Voce foi pego na explosao');
    } else {
      el('b', '', t, `${f.quem} te eliminou`);
      el('span', '', t, f.detalhe);
    }
    if (f.quem && f.arma) {
      const img = el('img', '', m);
      img.src = weaponIcon(f.arma);
      img.alt = '';
    }
    m.classList.remove('hidden');
    this.morteT = 5;
    this.prenderMorte(null);
  }

  /** Prende a etiqueta em cima de quem atirou (NDC). Sem ninguem a mostrar, ela fica no alto. */
  prenderMorte(p: { x: number; y: number } | null): void {
    const s = this.morte.style;
    this.morte.classList.toggle('presa', p !== null);
    if (!p) { s.left = s.top = ''; return; }
    s.left = `${(clamp(p.x, -0.72, 0.72) * 50 + 50).toFixed(2)}%`;
    // Com a faixa da rodada na tela, a etiqueta fica por baixo dela.
    s.top = `${(50 - clamp(p.y, -0.2, this.faixaT > 0 ? 0.3 : 0.62) * 50).toFixed(2)}%`;
  }

  hideDeath(): void {
    this.morte.classList.add('hidden');
    this.morteT = 0;
  }

  setFlash(alpha: number): void {
    const a = Math.round(clamp(alpha, 0, 1) * 100) / 100;
    if (a === this.last.clarao) return;
    this.last.clarao = a;
    this.clarao.style.opacity = String(a);
  }

  setSmoke(alpha: number): void {
    const a = Math.round(clamp(alpha, 0, 1) * 100) / 100;
    if (a === this.last.fumaca) return;
    this.last.fumaca = a;
    this.fumaca.style.opacity = String(a * 0.92);
  }

  // ------------------------------------------------------------------
  // placar (Tab)
  // ------------------------------------------------------------------

  showScoreboard(d: DadosDoPlacar): void {
    this.geral.classList.remove('hidden');
    this.hud.classList.add('com-placar');
    const chave = `${d.us}|${d.them}|${d.historico.length}|` + d.rows.map((r) =>
      `${r.name},${r.team},${r.alive},${r.kills},${r.deaths},${r.assists},${r.mvps},${Math.round(r.damage)},${r.money},${r.weapon},${r.carrying}`).join(';');
    if (chave === this.last.geral) return;
    this.last.geral = chave;
    montarPlacar(this.geral, d);
  }

  hideScoreboard(): void {
    if (this.geral.classList.contains('hidden')) return;
    this.geral.classList.add('hidden');
    this.hud.classList.remove('com-placar');
  }

  // ------------------------------------------------------------------
  // loja (B)
  // ------------------------------------------------------------------

  get buyOpen(): boolean {
    return this.open;
  }

  openBuy(state: BuyState): void {
    this.open = true;
    this.loja.classList.remove('hidden');
    this.hud.classList.add('com-loja');
    this.last.loja = '';
    this.escolherColuna(-1);
    this.refreshBuy(state);
    this.mostrarFicha(state.sugestao[0] ?? 'rifle');
  }

  closeBuy(): void {
    if (!this.open) return;
    this.open = false;
    this.loja.classList.add('hidden');
    this.hud.classList.remove('com-loja');
  }

  /**
   * Comprar sem tirar a mao do teclado: um numero escolhe a coluna, o seguinte
   * o item. Zero volta.
   */
  teclaDaLoja(n: number): void {
    if (!this.open) return;
    if (this.coluna < 0) {
      if (n >= 1 && n <= LOJA.length) this.escolherColuna(n - 1);
      return;
    }
    const item = n > 0 ? LOJA[this.coluna]!.items[n - 1] : undefined;
    if (item) { this.mostrarFicha(item); this.onBuy(item); }
    this.escolherColuna(-1);
  }

  private escolherColuna(i: number): void {
    this.coluna = i;
    this.lojaColunas.forEach((c, k) => c.classList.toggle('escolhida', k === i));
  }

  refreshBuy(state: BuyState): void {
    if (!this.open) return;
    this.estado = state;
    const chave = `${state.money}|${[...state.owned].join()}|${state.canBuy}|${state.reason}|${Object.values(state.grenades).join()}|${state.sugestao.join()}`;
    if (chave === this.last.loja) return;
    this.last.loja = chave;
    this.lojaDinheiro.textContent = dinheiro(state.money);
    escrever(this.lojaAviso, state.reason || 'A arma antiga do mesmo tipo cai no chao.');
    for (const [item, ui] of this.botoes) {
      const preco = precoNaLoja(item, state.owned.has('vest') ? 100 : 0, state.owned.has('vesthelm'));
      const owned = state.owned.has(item) || (item === 'vest' && state.owned.has('vesthelm'));
      let cheio = false;
      let tem = owned ? 'na mao' : '';
      if (item in EQUIPAMENTO && owned) tem = 'vestido';
      if (item === 'he' || item === 'flash' || item === 'smoke') {
        const n = state.grenades[item];
        const total = state.grenades.he + state.grenades.flash + state.grenades.smoke;
        cheio = n >= (item === 'flash' ? 2 : 1) || total >= 4;
        tem = n > 0 ? `${n} no cinto` : '';
      }
      escrever(ui.tem, tem);
      ui.btn.classList.toggle('hidden', item === 'kit' && state.team !== 'def');
      ui.btn.disabled = !(state.canBuy && !owned && !cheio && state.money >= preco);
      ui.btn.classList.toggle('tenho', owned || cheio);
      ui.btn.classList.toggle('caro', !owned && !cheio && state.money < preco);
      escrever(ui.preco, dinheiro(preco));
    }

    const s = state.sugestao;
    this.rapida.disabled = s.length === 0 || !state.canBuy;
    this.rapida.replaceChildren();
    el('b', '', this.rapida).innerHTML = s.length > 0 ? `${pt('Compra rapida')} <kbd>R</kbd>` : pt('Guarde o dinheiro');
    el('span', '', this.rapida, s.length > 0
      ? listar(s.map(nomeDoItem))
      : 'Junte pra comprar um fuzil na proxima rodada.');
  }

  /** Compara antes de comprar: numeros da arma sob o cursor (ou sob a tecla). */
  private mostrarFicha(item: BuyItem): void {
    const f = this.lojaFicha;
    f.replaceChildren();
    const r = el('div', 'resumo', f);
    el('b', '', r, nomeDoItem(item));
    el('p', '', r, PRA_QUE[item]);
    if (item in EQUIPAMENTO) return;
    const d = WEAPON_DEFS[item as WeaponId];
    if (d.kind !== 'gun') return;
    const medidas: [string, number][] = [
      ['Dano', (d.compDamage * d.pellets) / 120],
      ['Cadencia', d.rpm / 950],
      ['Precisao', 1 - Math.sqrt(d.spreadAds / 0.05)],
      ['Perfuracao', d.armorPen],
      ['Mobilidade', (d.moveMult - 0.7) / 0.3],
      ['Por abate', d.killReward / 900],
    ];
    for (const [nome, v] of medidas) {
      const m = el('div', 'medida', f);
      el('span', '', m, nome);
      el('i', '', m).style.setProperty('--v', String(clamp(v, 0.04, 1)));
    }
  }

  private buildShop(): void {
    const painel = el('div', 'loja', this.loja);
    const cab = el('header', '', painel);
    const titulo = el('div', '', cab);
    el('h2', '', titulo, 'Loja');
    titulo.append(this.lojaAviso);
    cab.append(this.lojaDinheiro);

    const colunas = el('div', 'colunas', painel);
    LOJA.forEach((col, ci) => {
      const c = el('div', 'coluna', colunas);
      this.lojaColunas.push(c);
      el('h3', '', c).innerHTML = `<kbd>${ci + 1}</kbd> ${pt(col.title)}`;
      col.items.forEach((item, i) => {
        const btn = el('button', 'item', c);
        btn.type = 'button';
        el('span', 'tecla', btn, String(i + 1));
        if (item in EQUIPAMENTO) {
          el('div', 'desenho', btn).innerHTML = EQUIPAMENTO[item as keyof typeof EQUIPAMENTO].icone;
        } else {
          const img = el('img', '', btn);
          img.src = weaponIcon(item as WeaponId);
          img.alt = '';
        }
        el('span', 'nome', btn, nomeDoItem(item));
        const preco = el('span', 'preco h-num', btn);
        const tem = el('span', 'tem', btn);
        btn.addEventListener('click', (ev) => { ev.stopPropagation(); this.onBuy(item); });
        btn.addEventListener('pointerenter', () => this.mostrarFicha(item));
        btn.addEventListener('focus', () => this.mostrarFicha(item));
        this.botoes.set(item, { btn, preco, tem });
      });
    });

    const rodape = el('div', 'rodape', painel);
    this.rapida.type = 'button';
    this.rapida.addEventListener('click', (ev) => { ev.stopPropagation(); this.onBuyQuick(); });
    rodape.append(this.lojaFicha, this.rapida);
  }

  /** Ainda ha' algo pra sugerir? (a tecla R so' age com a loja aberta) */
  get podeCompraRapida(): boolean {
    return this.open && !!this.estado && this.estado.sugestao.length > 0;
  }
}

/** 'Fuzil, colete e flash'. */
function listar(nomes: string[]): string {
  const n = nomes.map((x, i) => (i === 0 ? x : x.charAt(0).toLowerCase() + x.slice(1)));
  return n.length < 2 ? n[0] ?? '' : `${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}`;
}

/** Preco na hora: quem ja' tem o colete inteiro so' paga a diferenca do capacete. */
export function precoNaLoja(item: BuyItem, armor: number, helmet: boolean): number {
  if (item === 'vest') return ECONOMY.armor;
  if (item === 'vesthelm') return armor >= 100 && !helmet ? ECONOMY.armorHelmet - ECONOMY.armor : ECONOMY.armorHelmet;
  if (item === 'kit') return ECONOMY.kit;
  return WEAPON_DEFS[item].price;
}
