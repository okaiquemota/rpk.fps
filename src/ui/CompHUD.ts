import { clamp } from '../core/math';
import { TEAM_NAME, type Team } from '../comp/types';
import { WEAPON_DEFS, type WeaponId } from '../weapons/WeaponDefs';
import { ECONOMY } from '../config';
import { weaponIcon } from './weaponIcons';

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
}

export interface ScoreRow {
  name: string;
  team: Team;
  isPlayer: boolean;
  alive: boolean;
  kills: number;
  deaths: number;
  assists: number;
  /** Dinheiro so' aparece pros aliados — `null` pros adversarios. */
  money: number | null;
  weapon: WeaponId | null;
  carrying: boolean;
}

type Tone = 'win' | 'loss' | 'neutral';

/** Colunas da loja. A ordem dentro de cada uma e' a ordem de preco. */
const LOJA: { title: string; items: BuyItem[] }[] = [
  { title: 'PISTOLAS', items: ['pistol', 'deagle'] },
  { title: 'PESADAS', items: ['shotgun', 'smg'] },
  { title: 'FUZIS', items: ['rifle', 'sniper'] },
  { title: 'EQUIPAMENTO', items: ['vest', 'vesthelm', 'kit'] },
  { title: 'GRANADAS', items: ['flash', 'smoke', 'he'] },
];

const NOME_ITEM: Record<'vest' | 'vesthelm' | 'kit', string> = {
  vest: 'COLETE',
  vesthelm: 'COLETE + CAPACETE',
  kit: 'KIT DE DESARME',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  parent?.appendChild(e);
  return e;
}

function dinheiro(v: number): string {
  return '$' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * HUD do modo competitivo. Fica por cima do HUD normal (vida, municao e mira
 * continuam sendo dele) e esconde o que nao serve aqui: placar de onda,
 * pontuacao, killfeed de horda.
 *
 * Tudo e' criado em codigo, dentro do `#hud`, pra nao inchar o `index.html` com
 * um modo que so' existe quando escolhido. Os setters comparam antes de
 * escrever, como no HUD: sao chamados todo quadro.
 */
export class CompHUD {
  /** Chamado ao clicar num item da loja. */
  onBuy: (item: BuyItem) => void = () => {};

  private hud = document.getElementById('hud')!;
  private root = el('div', 'c-root hidden');

  // topo
  private top = el('div', 'c-top');
  private pipsUs = el('div', 'c-pips us');
  private scoreUs = el('div', 'c-score us');
  private clock = el('div', 'c-clock');
  private clockTime = el('div', 'c-time');
  private clockSub = el('div', 'c-clock-sub');
  private scoreThem = el('div', 'c-score them');
  private pipsThem = el('div', 'c-pips them');

  // esquerda
  private money = el('div', 'c-money');
  private moneyFx = el('div', 'c-money-fx');
  private equip = el('div', 'c-equip');
  private region = el('div', 'c-region');
  private radioBox = el('div', 'c-radio');

  // direita
  private feed = el('div', 'c-feed');

  // centro
  private bannerEl = el('div', 'c-banner hidden');
  private bannerTitle = el('div', 'c-banner-title');
  private bannerSub = el('div', 'c-banner-sub');
  private hint = el('div', 'c-hint hidden');
  private buyHint = el('div', 'c-buyhint hidden');
  private progress = el('div', 'c-progress hidden');
  private progressLabel = el('div', 'c-progress-label');
  private progressFill = el('div', 'c-progress-fill');
  private spectate = el('div', 'c-spectate hidden');

  // telas
  private flash = el('div', 'c-flash');
  private smoke = el('div', 'c-smoke');
  private board = el('div', 'c-board hidden');
  private shop = el('div', 'c-shop hidden');
  private shopMoney = el('div', 'c-shop-money');
  private shopReason = el('div', 'c-shop-reason');
  private shopButtons = new Map<BuyItem, { btn: HTMLButtonElement; price: HTMLElement; tag: HTMLElement }>();

  private bannerTimer = 0;
  private hintTimer = 0;
  private open = false;
  private last = {
    top: '', money: -1, equip: '', region: '', buyHint: '', progress: '', flash: -1, smoke: -1,
    board: '', spect: '',
  };

  constructor() {
    this.hud.appendChild(this.root);
    // Telas de cegueira por baixo de tudo, pra mira e numeros continuarem por cima? Nao:
    // flash cega de verdade, entao fica POR CIMA do HUD inteiro.
    this.root.append(this.smoke);

    // ---- topo ----
    this.clock.append(this.clockTime, this.clockSub);
    this.top.append(this.pipsUs, this.scoreUs, this.clock, this.scoreThem, this.pipsThem);
    this.root.appendChild(this.top);

    // ---- esquerda ----
    const left = el('div', 'c-left', this.root);
    left.append(this.region, this.radioBox);
    const wallet = el('div', 'c-wallet', this.root);
    wallet.append(this.moneyFx, this.money, this.equip);

    // ---- direita ----
    this.root.appendChild(this.feed);

    // ---- centro ----
    this.bannerEl.append(this.bannerTitle, this.bannerSub);
    const bar = el('div', 'c-progress-bar');
    bar.appendChild(this.progressFill);
    this.progress.append(this.progressLabel, bar);
    this.root.append(this.bannerEl, this.hint, this.buyHint, this.progress, this.spectate);

    // ---- telas ----
    this.root.append(this.board, this.shop, this.flash);
    this.buildShop();
  }

  show(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
    this.hud.classList.toggle('comp', on);
  }

  reset(): void {
    this.feed.replaceChildren();
    this.radioBox.replaceChildren();
    this.hideBanner();
    this.hideScoreboard();
    this.closeBuy();
    this.setProgress(null, 0);
    this.setSpectate(null);
    this.setFlash(0);
    this.setSmoke(0);
    this.hint.classList.add('hidden');
    this.hintTimer = 0;
    for (const k of Object.keys(this.last) as (keyof typeof this.last)[]) {
      const v = this.last[k];
      (this.last as Record<string, string | number>)[k] = typeof v === 'number' ? -1 : '';
    }
  }

  /** Relogio dos avisos temporarios. Chamado uma vez por quadro. */
  update(dt: number): void {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerEl.classList.add('hidden');
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hint.classList.add('hidden');
    }
  }

  // ------------------------------------------------------------------
  // topo
  // ------------------------------------------------------------------

  setTopBar(us: number, them: number, team: Team, timer: string, planted: boolean, freeze: boolean,
    aliveUs: boolean[], aliveThem: boolean[]): void {
    const chave = `${us}|${them}|${team}|${timer}|${planted}|${freeze}|${aliveUs.join()}|${aliveThem.join()}`;
    if (chave === this.last.top) return;
    this.last.top = chave;
    const outro: Team = team === 'atk' ? 'def' : 'atk';
    this.scoreUs.textContent = String(us);
    this.scoreThem.textContent = String(them);
    this.scoreUs.dataset.team = team;
    this.scoreThem.dataset.team = outro;
    this.pipsUs.dataset.team = team;
    this.pipsThem.dataset.team = outro;
    this.pips(this.pipsUs, aliveUs);
    this.pips(this.pipsThem, aliveThem);
    this.clock.classList.toggle('planted', planted);
    this.clock.classList.toggle('freeze', freeze);
    this.clockTime.textContent = planted ? 'CARGA' : timer;
    this.clockSub.textContent = planted ? 'ARMADA' : freeze ? 'COMPRA' : `${TEAM_NAME[team]}`;
  }

  private pips(root: HTMLElement, vivos: boolean[]): void {
    while (root.childElementCount < vivos.length) el('i', '', root);
    while (root.childElementCount > vivos.length) root.lastElementChild!.remove();
    vivos.forEach((v, i) => root.children[i]!.classList.toggle('dead', !v));
  }

  // ------------------------------------------------------------------
  // dinheiro, equipamento, regiao
  // ------------------------------------------------------------------

  setMoney(n: number): void {
    if (n === this.last.money) return;
    this.last.money = n;
    this.money.textContent = dinheiro(n);
  }

  moneyDelta(delta: number, reason: string): void {
    const linha = el('div', delta >= 0 ? 'c-delta up' : 'c-delta down', this.moneyFx);
    linha.textContent = `${delta >= 0 ? '+' : '-'}${dinheiro(Math.abs(delta))}${reason ? ' ' + reason : ''}`;
    setTimeout(() => linha.remove(), 3200);
    while (this.moneyFx.childElementCount > 4) this.moneyFx.firstElementChild?.remove();
  }

  setEquipment(armor: number, helmet: boolean, kit: boolean, bomb: boolean): void {
    const chave = `${armor > 0}|${helmet}|${kit}|${bomb}`;
    if (chave === this.last.equip) return;
    this.last.equip = chave;
    this.equip.replaceChildren();
    if (armor > 0) el('span', 'c-tag', this.equip, helmet ? 'COLETE+CAPACETE' : 'COLETE');
    if (kit) el('span', 'c-tag kit', this.equip, 'KIT');
    if (bomb) el('span', 'c-tag bomb', this.equip, 'CARGA');
  }

  setRegion(text: string): void {
    if (text === this.last.region) return;
    this.last.region = text;
    this.region.textContent = text;
  }

  setBuyHint(text: string): void {
    if (text === this.last.buyHint) return;
    this.last.buyHint = text;
    this.buyHint.textContent = text;
    this.buyHint.classList.toggle('hidden', !text);
  }

  // ------------------------------------------------------------------
  // avisos
  // ------------------------------------------------------------------

  banner(title: string, sub: string, tone: Tone, seconds: number): void {
    this.bannerTitle.textContent = title;
    this.bannerSub.textContent = sub;
    this.bannerEl.className = `c-banner ${tone}`;
    void this.bannerEl.offsetWidth; // reinicia a animacao de entrada
    this.bannerEl.classList.add('on');
    this.bannerTimer = seconds;
  }

  hideBanner(): void {
    this.bannerEl.classList.add('hidden');
    this.bannerTimer = 0;
  }

  setHint(text: string, seconds: number): void {
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.classList.remove('hidden');
    this.hintTimer = seconds;
  }

  radio(name: string, text: string, team: Team): void {
    const linha = el('div', 'c-radio-line', this.radioBox);
    linha.dataset.team = team;
    if (name) el('b', '', linha, name);
    el('span', '', linha, text);
    setTimeout(() => linha.remove(), 5200);
    while (this.radioBox.childElementCount > 5) this.radioBox.firstElementChild?.remove();
  }

  killfeed(killer: string, killerTeam: Team | null, victim: string, victimTeam: Team, weapon: WeaponId,
    head: boolean, involvesPlayer: boolean, playerTeam: Team): void {
    const linha = el('div', 'c-kf', this.feed);
    if (involvesPlayer) linha.classList.add('me');
    const k = el('span', 'who', linha, killer);
    k.dataset.team = killerTeam ?? '';
    const img = el('img', '', linha);
    img.src = weaponIcon(weapon);
    img.alt = '';
    if (head) el('span', 'hs', linha, 'HS');
    const v = el('span', 'who', linha, victim);
    v.dataset.team = victimTeam;
    void playerTeam;
    setTimeout(() => linha.remove(), 6500);
    while (this.feed.childElementCount > 6) this.feed.firstElementChild?.remove();
  }

  setProgress(label: string | null, frac: number): void {
    const chave = label === null ? '' : `${label}|${Math.round(frac * 200)}`;
    if (chave === this.last.progress) return;
    this.last.progress = chave;
    this.progress.classList.toggle('hidden', label === null);
    if (label === null) return;
    this.progressLabel.textContent = label;
    this.progressFill.style.width = `${clamp(frac, 0, 1) * 100}%`;
  }

  setSpectate(name: string | null): void {
    const chave = name ?? '';
    if (chave === this.last.spect) return;
    this.last.spect = chave;
    this.spectate.classList.toggle('hidden', name === null);
    if (name !== null) {
      this.spectate.replaceChildren();
      el('span', '', this.spectate, 'ASSISTINDO ');
      el('b', '', this.spectate, name);
      el('small', '', this.spectate, 'clique para trocar');
    }
  }

  setFlash(alpha: number): void {
    const a = Math.round(clamp(alpha, 0, 1) * 100) / 100;
    if (a === this.last.flash) return;
    this.last.flash = a;
    this.flash.style.opacity = String(a);
  }

  setSmoke(alpha: number): void {
    const a = Math.round(clamp(alpha, 0, 1) * 100) / 100;
    if (a === this.last.smoke) return;
    this.last.smoke = a;
    this.smoke.style.opacity = String(a * 0.92);
  }

  // ------------------------------------------------------------------
  // placar (Tab)
  // ------------------------------------------------------------------

  showScoreboard(rows: ScoreRow[], us: number, them: number, round: number, playerTeam: Team): void {
    this.board.classList.remove('hidden');
    const chave = `${us}|${them}|${round}|` + rows.map((r) =>
      `${r.name},${r.team},${r.alive},${r.kills},${r.deaths},${r.assists},${r.money},${r.weapon},${r.carrying}`).join(';');
    if (chave === this.last.board) return;
    this.last.board = chave;

    this.board.replaceChildren();
    const head = el('div', 'c-board-head', this.board);
    el('span', '', head, `RODADA ${round}`);
    el('span', '', head, 'ESTALEIRO · PRIMEIRO A 7');

    const outro: Team = playerTeam === 'atk' ? 'def' : 'atk';
    for (const [team, placar] of [[playerTeam, us], [outro, them]] as const) {
      const sec = el('div', 'c-board-team', this.board);
      sec.dataset.team = team;
      const titulo = el('div', 'c-board-title', sec);
      el('b', '', titulo, String(placar));
      el('span', '', titulo, `${TEAM_NAME[team]} · ${team === 'atk' ? 'ATAQUE' : 'DEFESA'}`);
      const tabela = el('div', 'c-board-rows', sec);
      const cab = el('div', 'c-board-row cab', tabela);
      for (const t of ['NOME', '', 'DINHEIRO', 'A', 'AS', 'M']) el('span', '', cab, t);
      const daquele = rows.filter((r) => r.team === team).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
      for (const r of daquele) {
        const linha = el('div', 'c-board-row', tabela);
        if (!r.alive) linha.classList.add('dead');
        if (r.isPlayer) linha.classList.add('me');
        const nome = el('span', 'nome', linha, r.name);
        if (r.carrying) el('i', 'c-bomb-dot', nome);
        const arma = el('span', 'arma', linha);
        if (r.weapon) {
          const img = el('img', '', arma);
          img.src = weaponIcon(r.weapon);
          img.alt = '';
        }
        el('span', '', linha, r.money === null ? '' : dinheiro(r.money));
        el('span', '', linha, String(r.kills));
        el('span', '', linha, String(r.assists));
        el('span', '', linha, String(r.deaths));
      }
    }
  }

  hideScoreboard(): void {
    if (this.board.classList.contains('hidden')) return;
    this.board.classList.add('hidden');
  }

  // ------------------------------------------------------------------
  // loja (B)
  // ------------------------------------------------------------------

  get buyOpen(): boolean {
    return this.open;
  }

  openBuy(state: BuyState): void {
    this.open = true;
    this.shop.classList.remove('hidden');
    this.refreshBuy(state);
  }

  closeBuy(): void {
    if (!this.open) return;
    this.open = false;
    this.shop.classList.add('hidden');
  }

  refreshBuy(state: BuyState): void {
    if (!this.open) return;
    this.shopMoney.textContent = dinheiro(state.money);
    this.shopReason.textContent = state.reason;
    for (const [item, ui] of this.shopButtons) {
      const preco = precoNaLoja(item, state);
      const owned = state.owned.has(item) || (item === 'vest' && state.owned.has('vesthelm'));
      let cheio = false;
      if (item === 'he' || item === 'flash' || item === 'smoke') {
        const max = item === 'flash' ? 2 : 1;
        const total = state.grenades.he + state.grenades.flash + state.grenades.smoke;
        cheio = state.grenades[item] >= max || total >= 4;
        ui.tag.textContent = state.grenades[item] > 0 ? `x${state.grenades[item]}` : '';
      } else {
        ui.tag.textContent = owned ? 'EQUIPADO' : '';
      }
      const soDefesa = item === 'kit' && state.team !== 'def';
      ui.btn.classList.toggle('hidden', soDefesa);
      const pode = state.canBuy && !owned && !cheio && state.money >= preco;
      ui.btn.disabled = !pode;
      ui.btn.classList.toggle('owned', owned || cheio);
      ui.btn.classList.toggle('poor', !owned && !cheio && state.money < preco);
      const txt = dinheiro(preco);
      if (ui.price.textContent !== txt) ui.price.textContent = txt;
    }
  }

  private buildShop(): void {
    const painel = el('div', 'c-shop-panel', this.shop);
    const cab = el('div', 'c-shop-head', painel);
    el('span', 'c-shop-title', cab, 'LOJA');
    cab.append(this.shopReason, this.shopMoney);
    const colunas = el('div', 'c-shop-cols', painel);
    for (const col of LOJA) {
      const c = el('div', 'c-shop-col', colunas);
      el('div', 'c-shop-coltitle', c, col.title);
      for (const item of col.items) {
        const btn = el('button', 'c-item', c);
        btn.type = 'button';
        const icone = el('div', 'c-item-icon', btn);
        if (item === 'vest' || item === 'vesthelm' || item === 'kit') {
          icone.classList.add('txt');
          icone.textContent = item === 'kit' ? '[+]' : item === 'vest' ? '[#]' : '[#^]';
        } else {
          const img = el('img', '', icone);
          img.src = weaponIcon(item);
          img.alt = '';
        }
        const nome = item === 'vest' || item === 'vesthelm' || item === 'kit' ? NOME_ITEM[item] : WEAPON_DEFS[item].name;
        el('div', 'c-item-name', btn, nome);
        const price = el('div', 'c-item-price', btn);
        const tag = el('div', 'c-item-tag', btn);
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.onBuy(item);
        });
        this.shopButtons.set(item, { btn, price, tag });
      }
    }
    el('div', 'c-shop-foot', painel, 'Clique pra comprar · B ou Esc fecha · a arma velha do mesmo tipo cai no chao');
  }
}

function precoNaLoja(item: BuyItem, s: BuyState): number {
  if (item === 'vest') return ECONOMY.armor;
  if (item === 'vesthelm') return s.owned.has('vest') ? ECONOMY.armorHelmet - ECONOMY.armor : ECONOMY.armorHelmet;
  if (item === 'kit') return ECONOMY.kit;
  return WEAPON_DEFS[item].price;
}
