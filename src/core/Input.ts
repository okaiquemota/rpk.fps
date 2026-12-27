/**
 * Teclado + mouse + pointer lock.
 * O jogo so' le' estado daqui; nada de listeners espalhados pelo codigo.
 *
 * Capturar o mouse pode falhar por motivos PASSAGEIROS — o navegador bloqueia
 * novos pedidos por cerca de um segundo depois que voce sai de um lock com Esc,
 * e recusa quando a pagina ainda nao tem foco. Por isso `requestLock()` nunca
 * desiste: tenta de novo a cada clique, e o modo `fallback` e' um estado
 * corrente que se desfaz sozinho assim que a captura funciona.
 *
 * Enquanto ele durar, o mouse solto continua girando a camera e as setas viram
 * uma alternativa completa de mira.
 *
 * Sem lock o cursor para na borda da janela e o movimento relativo zera — a
 * camera trava e voce nao consegue dar meia-volta. Por isso rastreamos tambem a
 * POSICAO do ponteiro (`pointerNX`/`pointerNY`): quem cuida do giro continuo
 * perto da borda e' o Player, com base nesses valores.
 */
/** Intervalo minimo entre duas tentativas de capturar o mouse. */
const RETRY_INTERVAL_MS = 800;
/** Quantas recusas seguidas ate' assumir que a captura nao vai rolar. */
const FAILURES_BEFORE_FALLBACK = 2;
/**
 * De que tamanho (px) um evento da roda e' um clique inteiro dela; quanto os pedacos precisam
 * somar pra valer um; e em quanto tempo (ms) pedaco solto prescreve.
 */
const RODA_CLIQUE = 50;
const RODA_PICADA = 100;
const RODA_ESQUECE_MS = 200;

export class Input {
  private keys = new Set<string>();
  private pressedThisFrame = new Set<string>();
  private releasedThisFrame = new Set<string>();

  mouseDX = 0;
  mouseDY = 0;
  /** Cliques da roda neste quadro, com sinal. */
  wheelDelta = 0;
  private roda = 0;
  private rodaQuando = -Infinity;

  private buttons = new Set<number>();
  private buttonsPressed = new Set<number>();

  locked = false;
  /**
   * Ha' uma partida na tela? Fora dela Tab, espaco e setas pertencem a` pagina:
   * e' com elas que se anda pelo menu sem mouse.
   */
  emJogo = false;
  /**
   * O menu esta' aberto por cima de uma partida que nao para (ver `Game.porCima`): o que se
   * digita e clica e' dele. Sem isto o corpo saia andando enquanto voce mexia nos ajustes.
   */
  private _surdo = false;
  get surdo(): boolean { return this._surdo; }
  set surdo(v: boolean) {
    this._surdo = v;
    this.keys.clear();
    this.buttons.clear();
    this.endFrame();
  }
  /** Sem pointer lock AGORA: mira pelo movimento do mouse solto + setas. */
  fallback = false;
  private failedLockAttempts = 0;
  private lastLockAttempt = -Infinity;
  /**
   * Pedir o mouse CRU: o que a mao andou, sem a aceleracao do sistema por cima. Com ela (o
   * Windows liga de fabrica) o mesmo gesto gira angulos diferentes conforme a pressa, e
   * nao ha' como decorar uma mirada. Vale a partir da proxima captura.
   */
  mouseCru = true;
  /** O navegador ja' disse que nao sabe entregar o mouse cru. */
  private semCru = false;
  /** Ate' quando o evento de erro nao conta: no pedido do mouse cru quem responde e' o `catch`. */
  private calaErroAte = -Infinity;
  /** Posicao do ponteiro em [-1, 1] a partir do centro da janela. */
  pointerNX = 0;
  pointerNY = 0;
  /** O ponteiro esta' sobre a janela? (fora dela nao ha' giro de borda) */
  pointerInside = false;
  private lastPointerMove = -Infinity;

  /** Segundos desde o ultimo movimento real do mouse. */
  get secondsSincePointerMove(): number {
    return (performance.now() - this.lastPointerMove) / 1000;
  }

  /** Marca o mouse como parado agora — usado ao (re)entrar na partida. */
  resetPointerIdle(): void { this.lastPointerMove = -Infinity; }
  onLockChange: ((locked: boolean) => void) | null = null;
  onFallback: (() => void) | null = null;

  /** O jogo aceita entrada de mouse? */
  get active(): boolean { return !this._surdo && (this.locked || this.fallback); }

  constructor(private canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('mouseleave', this.onMouseLeave);
    document.addEventListener('mouseenter', this.onMouseEnter);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    document.addEventListener('pointerlockerror', this.onPointerLockError);
    // Sem menu de contexto: botao direito e' mirar.
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) {
      // Enter segurado no fim da partida apertaria o botao da tela que acabou de abrir.
      if (e.code.endsWith('Enter')) e.preventDefault();
      return;
    }
    if (e.metaKey) return;
    // Ctrl e' AGACHAR. Com o jogo segurando o mouse, Ctrl+A/D/W/S e' andar
    // agachado, nao atalho: descartar a tecla aqui deixava o jogador sem
    // strafe nenhum enquanto agachava. Fora da partida (menu, pausa) os
    // atalhos do navegador seguem valendo — Ctrl+R, Ctrl+T e companhia.
    if (e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight') {
      if (!this.active || !this.emJogo) return;
      // Ctrl+S (salvar), Ctrl+D (favorito), Ctrl+A (selecionar tudo)...
      // Ctrl+W o navegador nao deixa cancelar: quem segura esse e' o aviso de
      // saida (`beforeunload`) e o bloqueio de teclado da tela cheia, no Game.
      e.preventDefault();
    }
    // Enter tambem: com um botao da loja em foco, ele compraria de novo.
    if (this.emJogo && (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab' || e.code.endsWith('Enter'))) e.preventDefault();
    if (this._surdo) return;
    this.keys.add(e.code);
    this.pressedThisFrame.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    this.releasedThisFrame.add(e.code);
  };

  private onMouseMove = (e: MouseEvent): void => {
    // A posicao vale mesmo sem o jogo ativo: e' o que alimenta o giro de borda
    // assim que a partida comeca.
    const w = window.innerWidth, h = window.innerHeight;
    this.pointerNX = w > 0 ? (e.clientX / w) * 2 - 1 : 0;
    this.pointerNY = h > 0 ? (e.clientY / h) * 2 - 1 : 0;
    this.pointerInside = true;
    this.lastPointerMove = performance.now();

    if (!this.active) return;
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  };

  private onMouseDown = (e: MouseEvent): void => {
    if (!this.active) return;
    this.buttons.add(e.button);
    this.buttonsPressed.add(e.button);
  };

  private onMouseUp = (e: MouseEvent): void => {
    this.buttons.delete(e.button);
  };

  /**
   * Junta o que a roda andou ate' dar um clique. Roda de alta resolucao e touchpad mandam o
   * mesmo clique picado em varios quadros, e cada pedaco trocava de arma de novo.
   */
  private onWheel = (e: WheelEvent): void => {
    if (!this.active) return;
    const agora = performance.now();
    // Alguns navegadores contam em linhas, e nao em pixels.
    const andou = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
    if (agora - this.rodaQuando > RODA_ESQUECE_MS || andou * this.roda < 0) this.roda = 0;
    this.rodaQuando = agora;
    this.roda += andou;
    if (Math.abs(andou) < RODA_CLIQUE && Math.abs(this.roda) < RODA_PICADA) return;
    this.wheelDelta += Math.sign(this.roda);
    this.roda = 0;
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.buttons.clear();
    this.pointerInside = false;
  };

  private onMouseLeave = (): void => { this.pointerInside = false; };
  private onMouseEnter = (): void => { this.pointerInside = true; };

  private onPointerLockChange = (): void => {
    this.locked = document.pointerLockElement === this.canvas;
    if (this.locked) {
      // Deu certo: o fallback nao e' permanente, sai de cena.
      this.failedLockAttempts = 0;
      this.fallback = false;
    } else {
      this.keys.clear();
      this.buttons.clear();
    }
    this.onLockChange?.(this.locked);
  };

  private onPointerLockError = (): void => {
    if (performance.now() > this.calaErroAte) this.enterFallback();
  };

  private enterFallback(): void {
    if (this.fallback) return;
    this.fallback = true;
    this.onFallback?.();
  }

  /**
   * Pede a captura do mouse. Pode ser chamado a vontade: ignora pedidos em
   * rajada e continua tentando mesmo depois de falhar — e' assim que o jogo se
   * recupera de uma recusa passageira do navegador.
   */
  requestLock(force = false): void {
    if (this.locked) return;

    const now = performance.now();
    if (!force && now - this.lastLockAttempt < RETRY_INTERVAL_MS) return;
    this.lastLockAttempt = now;

    const onFailure = (): void => {
      this.failedLockAttempts++;
      // Uma recusa isolada nao condena a sessao; algumas seguidas, sim.
      if (this.failedLockAttempts >= FAILURES_BEFORE_FALLBACK) this.enterFallback();
    };

    this.pedir(this.mouseCru && !this.semCru, onFailure);
  }

  private pedir(cru: boolean, onFailure: () => void): void {
    // requestPointerLock devolve Promise nos navegadores atuais e undefined nos
    // antigos; os dois caminhos precisam tratar a falha.
    let result: unknown;
    // O evento chega DEPOIS do `catch`, com o segundo pedido ja' feito: por isso um prazo.
    if (cru) this.calaErroAte = performance.now() + 1000;
    try {
      result = cru ? this.canvas.requestPointerLock({ unadjustedMovement: true }) : this.canvas.requestPointerLock();
    } catch {
      onFailure();
      return;
    }
    if (result instanceof Promise) {
      result.catch((e: unknown) => {
        // Nao sabe entregar o mouse cru: serve o comum, ainda dentro do mesmo clique.
        if (cru && (e as DOMException)?.name === 'NotSupportedError') {
          this.semCru = true;
          this.pedir(false, onFailure);
        } else onFailure();
      });
    } else {
      // Sem Promise nao ha' erro pra capturar: damos um tempo e checamos.
      window.setTimeout(() => { if (!this.locked) onFailure(); }, 400);
    }
  }

  releaseLock(): void {
    if (this.locked) document.exitPointerLock();
  }

  isDown(code: string): boolean { return this.keys.has(code); }
  wasPressed(code: string): boolean { return this.pressedThisFrame.has(code); }
  isMouseDown(button: number): boolean { return this.buttons.has(button); }
  wasMousePressed(button: number): boolean { return this.buttonsPressed.has(button); }

  /** Chamar no fim de cada frame: zera os deltas e os eventos de "aconteceu agora". */
  endFrame(): void {
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheelDelta = 0;
    this.pressedThisFrame.clear();
    this.releasedThisFrame.clear();
    this.buttonsPressed.clear();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('mouseleave', this.onMouseLeave);
    document.removeEventListener('mouseenter', this.onMouseEnter);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    document.removeEventListener('pointerlockerror', this.onPointerLockError);
  }
}
