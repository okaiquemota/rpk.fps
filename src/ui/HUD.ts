import { clamp } from '../core/math';
import type { Team } from '../comp/types';
import { WEAPON_DEFS, type WeaponId } from '../weapons/WeaponDefs';
import { weaponIcon } from './weaponIcons';
import { ICONE } from './icones';
import { MIRA_PADRAO, montarMira, vestirMira, type MiraConfig } from './mira';
import { el, escrever, frase, pt } from './texto';

export type ModoDoHud = 'waves' | 'range' | 'firefight' | 'comp';

/** Uma arma na lista do canto: a tecla dela e, se for granada, quantas. */
export interface Slot { id: WeaponId; tecla: string; qtd?: number }

export interface Abate {
  vitima: string;
  arma: WeaponId;
  cabeca: boolean;
  /** Quantos abates ja' sao nesta sequencia (rodada ou janela de combo). */
  sequencia: number;
}

export interface LinhaDoFeed {
  quem: string;
  time?: Team | null;
  arma: WeaponId;
  cabeca: boolean;
  vitima: string;
  timeVitima?: Team | null;
  /** O jogador esta' na linha: ela ganha destaque. */
  eu?: boolean;
}

/** Nome da sequencia: do segundo abate em diante ela merece um. */
const SEQUENCIA = ['', '', 'Dobradinha', 'Trinca', 'Quadra', 'Fez a limpa'];

/**
 * HUD em DOM, nao em canvas. Muito mais simples de estilizar, e o custo e' zero
 * enquanto os valores nao mudam — por isso todo setter aqui compara antes de
 * escrever: eles rodam todo quadro.
 *
 * A marcacao e' montada aqui, e nao no `index.html`: assim cada peca nasce junto
 * de quem a atualiza, e o texto passa pelo `pt()` (ver `texto.ts`).
 */
export class HUD {
  readonly root = document.getElementById('hud')!;

  private crosshair = el('div');
  private acerto = el('div', 'h-acerto');
  private luneta = el('div', 'h-luneta hidden');
  private direcoes: { el: HTMLElement; life: number }[] = [];
  private bordas: HTMLElement[] = [];
  private dano = el('div', 'h-dano');
  private fraco = el('div', 'h-fraco');

  /** Onde o radar e a bussola penduram o canvas deles. */
  readonly radarSlot = el('div', 'h-radar');
  readonly bussolaSlot = el('div');
  private regiao = el('div', 'h-regiao');

  private onda = el('b');
  private restam = el('span');
  private tempero = el('em');
  private placarVoce = el('div', 'lado');
  private placarEles = el('div', 'lado');
  private relogio = el('b', 'h-num');
  private pontos = el('b', 'h-num');
  private abates = el('span');
  private combo = el('em', 'h-num hidden');
  private feedEl = el('div', 'h-feed');

  private vida = el('div', 'h-vida');
  private calado = el('div', 'calado');
  private hp = el('div', 'hp h-num');
  private colete = el('div', 'h-colete');
  private coleteN = el('span', 'h-num');

  private arma = el('div', 'h-arma');
  private armaNome = el('div', 'nome');
  private pente = el('span', 'pente-n h-num');
  private reserva = el('span', 'reserva h-num');
  private balas = el('div', 'balas');
  private recarga = el('div', 'h-recarga hidden');
  private slots = el('div', 'h-slots');

  private abateEl = el('div', 'h-abate');
  private medalha = el('div', 'medalha');
  private seqEl = el('div', 'sequencia');
  private abateQuem = el('div', 'quem');

  private aviso = el('div', 'h-aviso hidden');
  private treino = el('div', 'h-treino');
  private treinoN: HTMLElement[] = [];

  private mira: MiraConfig = MIRA_PADRAO;
  private scopeOn = false;
  private danoT = 0;
  private abateT = 0;
  private last = {
    hp: -1, colete: '', mag: -1, magSize: -1, reserva: '', nome: '', arma: '', recarga: false,
    onda: -1, restam: -1, tempero: '', pontos: -1, abates: -1, combo: -1, slots: '', regiao: '',
    spread: -1, opacidade: -1, treino: '',
  };

  constructor() {
    const r = this.root;
    r.replaceChildren();
    el('div', 'h-canto e', r);
    el('div', 'h-canto d', r);

    // ---- por cima da cena ----
    r.append(this.dano, this.fraco, this.luneta);
    for (let i = 0; i < 5; i++) el('i', '', this.luneta);
    const borda = el('div', 'h-borda', r);
    for (let i = 0; i < 4; i++) this.bordas.push(el('i', '', borda));
    for (let i = 0; i < 6; i++) {
      const d = el('div', 'h-direcao', r);
      // Um arco em volta da mira, com uma ponta dizendo o lado.
      d.innerHTML = '<svg viewBox="-100 -100 200 200"><path fill="currentColor" d="M-27-84A88 88 0 0 1 27-84L22-73A76 76 0 0 0 5-76L0-68-5-76A76 76 0 0 0-22-73Z"/></svg>';
      this.direcoes.push({ el: d, life: 0 });
    }

    // ---- mira ----
    this.crosshair.id = 'crosshair';
    montarMira(this.crosshair);
    vestirMira(this.crosshair, this.mira);
    for (let i = 0; i < 4; i++) el('i', '', this.acerto);
    r.append(this.crosshair, this.acerto);

    // ---- radar ----
    r.append(this.radarSlot);
    this.radarSlot.append(this.regiao);

    // ---- topo ----
    const topo = el('div', 'h-topo', r);
    el('div', 'h-onda', topo).append(this.onda, this.restam, this.tempero);
    const placar = el('div', 'placar', topo);
    this.placarVoce.style.cssText = '--time:var(--cal);--time-tinta:var(--casco)';
    this.placarEles.style.cssText = '--time:var(--zarcao);--time-tinta:#fff';
    const meio = el('div', 'meio');
    meio.append(this.relogio);
    placar.append(this.placarVoce, meio, this.placarEles);
    topo.append(this.bussolaSlot);

    const pts = el('div', 'h-pontos', r);
    pts.append(this.pontos, this.abates, el('br'), this.combo);
    r.append(this.feedEl);

    // ---- vida ----
    el('div', 'agua rastro', this.calado);
    el('div', 'agua', this.calado);
    const valores = el('div', 'valores');
    valores.append(this.colete, this.hp);
    this.vida.append(this.calado, valores);

    // ---- arma ----
    const conta = el('div', 'conta');
    conta.append(this.pente, this.reserva);
    this.arma.append(this.armaNome, this.balas, conta);
    this.recarga.innerHTML = `<kbd>R</kbd> ${pt('recarregar')}`;
    r.append(this.vida, this.slots, this.arma, this.recarga);

    // ---- abate e aviso ----
    this.medalha.innerHTML = desenhoDaMedalha();
    this.abateEl.append(this.medalha, this.seqEl, this.abateQuem);
    r.append(this.abateEl, this.aviso);

    // ---- campo de tiro ----
    for (const nome of ['Alvos', 'Na cabeca', 'Tiros', 'Agrupamento']) {
      const linha = el('div', '', this.treino);
      el('span', '', linha, nome);
      this.treinoN.push(el('b', 'h-num', linha, '0'));
    }
    el('p', '', this.treino).innerHTML = '<kbd>L</kbd> limpa a parede';
    r.append(this.treino);

    const perf = el('div', 'hidden', r);
    perf.id = 'perf';
  }

  show(): void { this.root.classList.remove('hidden'); }
  hide(): void { this.root.classList.add('hidden'); }

  /** Cada modo mostra um conjunto de pecas (o CSS escolhe por `data-modo`). */
  setModo(modo: ModoDoHud): void { this.root.dataset.modo = modo; }

  setMira(m: MiraConfig): void {
    this.mira = m;
    vestirMira(this.crosshair, m);
    this.last.spread = -1;
  }

  // ------------------------------------------------------------------
  // vida e colete
  // ------------------------------------------------------------------

  setHealth(health: number, armor: number, maxHealth: number, capacete = false, kit = false, carga = false): void {
    const h = Math.ceil(health);
    if (h !== this.last.hp) {
      this.last.hp = h;
      this.hp.textContent = String(h);
      this.calado.style.setProperty('--nivel', String(clamp(health / maxHealth, 0, 1)));
      const fraca = health <= maxHealth * 0.3;
      this.vida.classList.toggle('fraca', fraca);
      this.fraco.classList.toggle('on', fraca && health > 0);
    }
    const a = Math.ceil(armor);
    const chave = `${a}|${capacete}|${kit}|${carga}`;
    if (chave !== this.last.colete) {
      this.last.colete = chave;
      this.coleteN.textContent = String(a);
      this.colete.innerHTML = capacete && a > 0 ? ICONE.capacete : ICONE.colete;
      this.colete.append(this.coleteN);
      if (kit) el('span', 'item-kit', this.colete).innerHTML = ICONE.kit;
      if (carga) el('span', 'item-carga', this.colete).innerHTML = ICONE.carga;
      // Sem colete o zero fica apagado, mas so' ele: o kit e a carga importam.
      this.colete.classList.toggle('sem', a <= 0 && !kit && !carga);
      this.coleteN.style.opacity = a <= 0 ? '0.45' : '';
    }
  }

  // ------------------------------------------------------------------
  // arma
  // ------------------------------------------------------------------

  setAmmo(
    mag: number, reserve: number, infinite: boolean,
    weaponName: string, canReload: boolean, magSize: number, weaponId: WeaponId,
  ): void {
    const L = this.last;
    const def = WEAPON_DEFS[weaponId];
    if (weaponId !== L.arma) {
      L.arma = weaponId;
      this.arma.classList.toggle('sem-municao', def.kind !== 'gun');
    }
    if (weaponName !== L.nome) {
      L.nome = weaponName;
      escrever(this.armaNome, weaponName);
    }
    if (mag !== L.mag || magSize !== L.magSize) {
      this.desenharBalas(mag, magSize);
      L.mag = mag;
      L.magSize = magSize;
      this.pente.textContent = String(mag);
      this.arma.classList.toggle('acabando', def.kind === 'gun' && mag <= Math.max(1, Math.floor(magSize * 0.25)));
    }
    const r = infinite ? '\u221e' : String(reserve);
    if (r !== L.reserva) {
      L.reserva = r;
      this.reserva.textContent = r;
    }
    const dica = canReload && mag <= Math.max(1, Math.floor(magSize * 0.2));
    if (dica !== L.recarga) {
      L.recarga = dica;
      this.recarga.classList.toggle('hidden', !dica);
    }
  }

  /** So' mexe nas balas que mudaram: numa automatica isto roda doze vezes por segundo. */
  private desenharBalas(mag: number, magSize: number): void {
    const b = this.balas;
    if (magSize !== this.last.magSize) {
      while (b.childElementCount < magSize) el('i', '', b);
      while (b.childElementCount > magSize) b.lastElementChild!.remove();
      b.classList.toggle('poucas', magSize <= 10);
      this.last.mag = -1;
    }
    const antes = this.last.mag;
    const de = antes < 0 ? 0 : Math.min(antes, mag);
    const ate = antes < 0 ? magSize : Math.max(antes, mag);
    // A bala gasta e' a da esquerda: o que resta fica junto do numero.
    for (let i = de; i < ate && i < magSize; i++) b.children[magSize - 1 - i]!.classList.toggle('gasta', i >= mag);
  }

  setWeaponSlots(itens: Slot[], ativa: WeaponId): void {
    const chave = itens.map((s) => `${s.id}${s.tecla}${s.qtd ?? ''}`).join() + ativa;
    if (chave === this.last.slots) return;
    this.last.slots = chave;
    this.slots.replaceChildren();
    // Granadas moram na mesma tecla: uma linha so', lado a lado.
    const granadas = itens.filter((s) => s.qtd !== undefined);
    for (const s of itens) {
      if (s.qtd !== undefined) continue;
      this.linhaDeSlot([s], ativa);
    }
    if (granadas.length > 0) this.linhaDeSlot(granadas, ativa);
  }

  private linhaDeSlot(itens: Slot[], ativa: WeaponId): void {
    const linha = el('div', 'h-slot', this.slots);
    const naMao = itens.some((s) => s.id === ativa);
    if (naMao) linha.classList.add('ativa');
    if (itens.length > 1 || itens[0]!.qtd !== undefined) linha.classList.add('grupo');
    for (const s of itens) {
      const img = el('img', '', linha);
      img.src = weaponIcon(s.id);
      img.alt = '';
      if (naMao && s.id !== ativa) img.style.opacity = '0.6';
      if ((s.qtd ?? 0) > 1) el('b', '', linha, String(s.qtd));
    }
    el('span', '', linha, itens[0]!.tecla);
  }

  // ------------------------------------------------------------------
  // topo dos modos sem rodada
  // ------------------------------------------------------------------

  setWave(wave: number, enemiesLeft: number, modifier: string): void {
    const L = this.last;
    if (wave !== L.onda) { L.onda = wave; this.onda.textContent = `Onda ${wave}`; }
    if (enemiesLeft !== L.restam) {
      L.restam = enemiesLeft;
      escrever(this.restam, enemiesLeft === 0 ? 'Proxima a caminho'
        : enemiesLeft === 1 ? '1 inimigo' : `${enemiesLeft} inimigos`);
    }
    if (modifier !== L.tempero) {
      L.tempero = modifier;
      this.tempero.textContent = frase(modifier || ' ').trim();
      this.tempero.classList.toggle('hidden', !modifier);
    }
  }

  setTeamScore(voce: number, eles: number, timer: string): void {
    escrever(this.placarVoce, String(voce));
    escrever(this.placarEles, String(eles));
    escrever(this.relogio, timer);
  }

  setScore(score: number, kills: number, combo: number): void {
    const L = this.last;
    if (score !== L.pontos) { L.pontos = score; this.pontos.textContent = score.toLocaleString('pt-BR'); }
    if (kills !== L.abates) { L.abates = kills; this.abates.textContent = kills === 1 ? '1 abate' : `${kills} abates`; }
    if (combo !== L.combo) {
      L.combo = combo;
      this.combo.textContent = `x${combo}`;
      this.combo.classList.toggle('hidden', combo < 2);
    }
  }

  setRegiao(nome: string): void {
    if (nome === this.last.regiao) return;
    this.last.regiao = nome;
    this.regiao.textContent = nome ? frase(nome) : '';
  }

  /** O agrupamento so' aparece com amostra suficiente pra significar algo. */
  setRangeStats(s: {
    acertos: number; headshots: number; tiros: number; agrupamentoCm: number; amostras: number;
  }): void {
    const v = [s.acertos, s.headshots, s.tiros, s.amostras >= 3 ? `${s.agrupamentoCm} cm` : '\u2013'];
    const chave = v.join();
    if (chave === this.last.treino) return;
    this.last.treino = chave;
    v.forEach((x, i) => { this.treinoN[i]!.textContent = String(x); });
  }

  // ------------------------------------------------------------------
  // mira
  // ------------------------------------------------------------------

  /** Liga a mira telescopica e esconde a mira comum. */
  setScope(on: boolean): void {
    if (on === this.scopeOn) return;
    this.scopeOn = on;
    this.luneta.classList.toggle('hidden', !on);
    this.crosshair.style.display = on ? 'none' : '';
  }

  /**
   * Abre a mira ate' onde os tiros vao, de verdade: `spread` em radianos, medido na tela pelo
   * campo de visao (vertical, graus) de agora. Cinco em cada seis balas caem dentro dela; o
   * resto passa um pouco, porque o limite exato deixaria a mira enorme por causa de poucas.
   */
  setCrosshairSpread(spread: number, ads: number, fov: number): void {
    const tela = window.innerHeight;
    const abre = Math.tan(spread * 0.6) / Math.tan(fov * Math.PI / 360) * tela * 0.5;
    const px = this.mira.dinamica ? Math.round(clamp(abre, 0, tela * 0.05) * 2) / 2 : 0;
    if (px !== this.last.spread) {
      this.last.spread = px;
      this.crosshair.style.setProperty('--spread', `${px}px`);
    }
    // Mirando, quem aponta e' o ferro da arma.
    const op = Math.round((1 - ads) * 20) / 20;
    if (op !== this.last.opacidade) {
      this.last.opacidade = op;
      this.crosshair.style.opacity = String(op);
    }
  }

  showHitmarker(kill: boolean, headshot: boolean): void {
    this.acerto.className = 'h-acerto';
    void this.acerto.offsetWidth; // reinicia a animacao CSS
    this.acerto.className = `h-acerto on${kill ? ' abate' : headshot ? ' cabeca' : ''}`;
  }

  /** Acende a borda para a qual a camera esta' girando sozinha. */
  setEdgeTurn(x: number, y: number): void {
    const v = [x < 0 ? -x : 0, x > 0 ? x : 0, y < 0 ? -y : 0, y > 0 ? y : 0];
    v.forEach((o, i) => {
      const s = String(Math.round(o * 20) / 20);
      const b = this.bordas[i]!;
      if (b.style.opacity !== s) b.style.opacity = s;
    });
  }

  // ------------------------------------------------------------------
  // dano levado
  // ------------------------------------------------------------------

  /**
   * Aponta de onde veio o dano.
   * `angle` em radianos no espaco do jogador: 0 e' de frente, +PI/2 pela direita.
   */
  showHitDirection(angle: number): void {
    // Reaproveita a seta mais gasta quando todas estao em uso.
    const slot = this.direcoes.find((d) => d.life <= 0)
      ?? this.direcoes.reduce((a, b) => (a.life <= b.life ? a : b));
    slot.life = 1.5;
    slot.el.style.transform = `rotate(${angle}rad)`;
    slot.el.style.opacity = '1';
  }

  flashDamage(): void {
    this.dano.classList.add('on');
    this.danoT = 0.09;
  }

  // ------------------------------------------------------------------
  // abates e avisos
  // ------------------------------------------------------------------

  feed(l: LinhaDoFeed): void {
    const linha = el('div', l.eu ? 'feed-linha eu' : 'feed-linha', this.feedEl);
    const a = el('span', 'quem', linha, l.quem);
    if (l.time) a.dataset.time = l.time;
    const img = el('img', '', linha);
    img.src = weaponIcon(l.arma);
    img.alt = WEAPON_DEFS[l.arma].name;
    if (l.cabeca) linha.insertAdjacentHTML('beforeend', ICONE.cabeca);
    const v = el('span', 'quem', linha, l.vitima);
    if (l.timeVitima) v.dataset.time = l.timeVitima;
    // O CSS ja' faz o fade; so' limpamos o no' depois.
    setTimeout(() => linha.remove(), 6500);
    while (this.feedEl.childElementCount > 6) this.feedEl.firstElementChild?.remove();
  }

  /** Voce abateu alguem: a medalha acende mais um setor e diz o nome. */
  showKill(a: Abate): void {
    const n = Math.max(1, a.sequencia);
    this.medalha.classList.toggle('cabeca', a.cabeca);
    this.medalha.querySelectorAll('.setor').forEach((s, i) => s.classList.toggle('on', i < n));
    this.medalha.querySelector('.icone')!.innerHTML = a.cabeca ? ICONE.cabeca : ICONE.caveira;
    this.seqEl.textContent = n < 2 ? '' : SEQUENCIA[n] ?? `${n} seguidos`;
    this.seqEl.classList.toggle('hidden', n < 2);
    this.abateQuem.replaceChildren(pt('Voce eliminou '), el('b', '', null, a.vitima));
    this.abateEl.classList.remove('on');
    void this.abateEl.offsetWidth; // reinicia a animacao
    this.abateEl.classList.add('on');
    this.abateT = 2.3;
  }

  showToast(main: string, sub = ''): void {
    this.aviso.replaceChildren();
    if (main) el('b', '', this.aviso, main);
    if (sub) el('span', '', this.aviso, sub);
    this.aviso.classList.add('hidden');
    void this.aviso.offsetWidth;
    this.aviso.classList.remove('hidden');
  }

  // ------------------------------------------------------------------

  update(dt: number): void {
    for (const d of this.direcoes) {
      if (d.life <= 0) continue;
      d.life -= dt;
      // Fica cheia um instante e some devagar: da' tempo de ler a direcao.
      d.el.style.opacity = String(clamp(d.life / 0.9, 0, 1));
    }
    if (this.danoT > 0) {
      this.danoT -= dt;
      if (this.danoT <= 0) this.dano.classList.remove('on');
    }
    if (this.abateT > 0) {
      this.abateT -= dt;
      if (this.abateT <= 0) this.abateEl.classList.remove('on');
    }
  }

  reset(): void {
    const L = this.last;
    L.hp = L.mag = L.magSize = L.onda = L.restam = L.pontos = L.abates = L.combo = -1;
    L.colete = L.reserva = L.nome = L.arma = L.slots = L.regiao = L.treino = '';
    L.tempero = '?';
    L.recarga = false;
    this.recarga.classList.add('hidden');
    this.regiao.textContent = '';
    for (const d of this.direcoes) { d.life = 0; d.el.style.opacity = '0'; }
    this.setScope(false);
    this.feedEl.replaceChildren();
    this.abateEl.classList.remove('on');
    this.aviso.classList.add('hidden');
    this.dano.classList.remove('on');
    this.fraco.classList.remove('on');
  }
}

/** Cinco setores em volta do disco, um por abate, cortados pela linha d'agua. */
function desenhoDaMedalha(): string {
  let setores = '';
  for (let i = 0; i < 5; i++) {
    const a0 = ((-90 + i * 72 + 5) * Math.PI) / 180;
    const a1 = ((-90 + (i + 1) * 72 - 5) * Math.PI) / 180;
    const p = (a: number): string => `${(50 + Math.cos(a) * 43).toFixed(1)} ${(50 + Math.sin(a) * 43).toFixed(1)}`;
    setores += `<path class="setor" d="M${p(a0)}A43 43 0 0 1 ${p(a1)}"/>`;
  }
  return `<svg viewBox="0 0 100 100"><circle class="miolo" cx="50" cy="50" r="33"/>${setores}</svg><div class="icone"></div>`;
}
