import * as THREE from 'three';
import { CHAVE_DA_SALA, COMP, PLAYER, FIREFIGHT, GATILHO, WAVES, TACTICAL, GRENADES, LENTA, MELEE, MORTE, QUALIDADES } from '../config';
import { AABB, clamp, damp, fovEmPe, randRange } from './math';
import { Input } from './Input';
import { AudioManager } from './Audio';
import { Level } from '../world/Level';
import { iluminarMao, luzDoLugar, SOL, SUN_DIR } from '../world/luz';
import { PICKUP_KINDS, PickupManager, type PickupKind } from '../world/Pickups';
import { Player } from '../player/Player';
import { CorpoDoJogador } from '../player/CorpoDoJogador';
import { CameraDaMorte, type Algoz } from '../player/CameraDaMorte';
import { UNIFORMES, ViewModel } from '../weapons/ViewModel';
import { descartarArmasDeFora, prepararArmasDeFora } from '../weapons/armasDeFora';
import { CombatSystem } from '../weapons/Combat';
import { GRENADE_ORDER, WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from '../weapons/WeaponDefs';
import type { WeaponModel } from '../weapons/WeaponModels';
import { EnemyManager } from '../enemies/EnemyManager';
import { Enemy, disposeEnemyGeometries } from '../enemies/Enemy';
import { corposNoAquecimento, descartarCorposDeInimigo, fogoDe, prepararCorposDeInimigo, temCorpos } from '../enemies/EnemyBodies';
import { ENEMY_DEFS, type EnemyKind } from '../enemies/EnemyTypes';
import { ProjectileSystem } from '../enemies/Projectile';
import { Effects } from '../fx/Effects';
import { assarFolhas } from '../fx/folhas';
import { Forno } from '../world/forno';
import { HUD } from '../ui/HUD';
import { warmupWeaponIcons } from '../ui/weaponIcons';
import { WorldMarkers } from '../ui/WorldMarkers';
import { PerfMeter } from '../ui/PerfMeter';
import { createRenderer, detectRenderer } from './gpu';
import { Pos } from './Pos';
import { Fluidez } from './Fluidez';
import { Ritmo } from './Ritmo';
import { Minimap } from '../ui/Minimap';
import { Compass } from '../ui/Compass';
import { Screens, type FimDePartida, type Settings } from '../ui/Screens';
import { XP, type GanhoDeXp } from '../ui/Perfil';
import type { Slot } from '../ui/HUD';
import { rollUpgrades, UPGRADES, type Upgrade } from '../player/Stats';
import { ShootingRange } from '../modes/ShootingRange';
import { GrenadeSystem } from '../comp/Grenades';
import { Competitive, type Assento } from '../comp/Competitive';
import { Online } from '../comp/Online';
import { Compasso } from '../rede/Compasso';
import { chaveNova, codigoNovo, enderecoDoServidor, lerCodigo, type Motivo } from '../rede/Rede';
import type { Golpe } from '../comp/Boneco';
import { angleDiff, type Bot } from '../comp/Bot';
import { disposeBotGeometries, LANCE_ARMADO } from '../comp/Figura';
import { disposeBotBodies } from '../comp/BotBodies';
import type { Team } from '../comp/types';
import { CompHUD } from '../ui/CompHUD';
import type { RodadaJogada } from '../ui/Placar';
import type { Weapon } from '../weapons/Weapon';
import { Vitrine } from './Vitrine';

type GameState = 'menu' | 'playing' | 'paused' | 'dead' | 'upgrading';

/** O que faz a partida de agora ser com gente de longe. */
interface Escalacao { assentos: readonly Assento[]; meu: number; historico: readonly RodadaJogada[] }

/** Sobrevivencia por ondas, ou campo de tiro pra testar armas. */
/**
 * `waves` e' a sobrevivencia contra horda; `range`, o campo de tiro;
 * `firefight`, o confronto contra soldados que atiram de volta; e `comp`, o
 * competitivo 5 contra 5 por rodadas (ver `src/comp/`).
 */
export type GameMode = 'waves' | 'range' | 'firefight' | 'comp';

const COMBO_WINDOW = 4;
const MAX_COMBO = 10;
const _playerBox = new AABB();
const _tmp = new THREE.Vector3();
const _rumo = new THREE.Vector3();
const _corpo = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _capsula = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _listenerFwd = new THREE.Vector3();
const _listenerUp = new THREE.Vector3();
const _bufSize = new THREE.Vector2();
const _sol = new THREE.Vector3();
const _giro = new THREE.Quaternion();
const _throwAt = new THREE.Vector3();
const _throwVel = new THREE.Vector3();
const _olhava = new THREE.Vector2();
/** Radianos que a mira girou na medida em que o `ViewModel` espera o arrasto da arma. */
const ARRASTO = 1 / 0.0022;
/** A que distancia do olho o clarao e o tracer nascem, em metros. */
const MUZZLE_WORLD_DISTANCE = 0.85;
/** Uma linha explicando cada tempero de onda, na hora que ele aparece. */
const MODIFIER_HINTS: Record<string, string> = {
  HORDA: 'Muitos, rapidos e fracos. Nao se deixe cercar.',
  ELITE: 'Poucos e duros, mas valem bem mais pontos.',
  CERCO: 'Atiradores por toda parte. Use as coberturas.',
};


/**
 * Teclas que, em tela cheia, o jogo pede ao navegador pra receber mesmo com Ctrl
 * (agachado): andar, usar, recarregar, largar, comprar, trocar de arma. Sem
 * isso Ctrl+W fecha a aba e Ctrl+T/N abre outra no meio da rodada.
 */
const TECLAS_PRESAS = [
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyG', 'KeyB', 'KeyC',
  'KeyF', 'KeyT', 'KeyN', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Space',
];

/** O que esta aba lembra da sala: quem voce e' nela, e se foi voce quem criou. */
function minhaSala(): { chave: string; dona: string } {
  try {
    const s = JSON.parse(sessionStorage.getItem(CHAVE_DA_SALA) ?? '') as { chave?: unknown; dona?: unknown };
    if (typeof s.chave === 'string' && s.chave) return { chave: s.chave, dona: typeof s.dona === 'string' ? s.dona : '' };
  } catch { /* primeira vez, ou sem armazenamento */ }
  return { chave: chaveNova(), dona: '' };
}
function guardarSala(s: { chave: string; dona: string }): void {
  try { sessionStorage.setItem(CHAVE_DA_SALA, JSON.stringify(s)); } catch { /* sem armazenamento: recarregar vira outra pessoa */ }
}

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  /** Cena separada so' pra arma: impede que ela atravesse paredes. */
  private viewScene = new THREE.Scene();
  private viewCamera: THREE.PerspectiveCamera;
  private envMap: THREE.Texture;
  /** Ver warmupShaders(): mantidos vivos so' pra segurar o cache de shaders. */
  private warmupKeepAlive: Enemy[] = [];

  private input: Input;
  private audio = new AudioManager();
  private level: Level;
  private player: Player;
  /** Vivo, so' a sombra dele; morto, o corpo que cai e a camera que mostra a queda. */
  private corpo: CorpoDoJogador;
  private camMorte = new CameraDaMorte();
  /** O corpo do ultimo aliado, ou a carga, que ela esta' mostrando no lugar do seu. */
  private filmando: Bot | THREE.Vector3 | null = null;
  /** Assistindo: a recarga do aliado, e pra onde ele olhava no quadro anterior. */
  private recarregava = false;
  private olhava = new THREE.Vector2();
  private ritmo = new Ritmo();
  private viewModel: ViewModel;
  private effects: Effects;
  private projectiles = new ProjectileSystem();
  private pickups = new PickupManager();
  private enemies: EnemyManager;
  private combat: CombatSystem;
  private hud = new HUD();
  private markers = new WorldMarkers();
  private minimap: Minimap;
  /**
   * A luz principal da cena da arma. Ela NAO fica parada: e' o sol do mundo
   * transportado pro espaco da camera a cada quadro.
   *
   * Com luz fixa, a arma tem sempre o mesmo lado aceso — de frente pro sol ou
   * de costas, o cano brilha igual. Nada nisso parece errado sozinho, e e'
   * justamente por isso que entrega o cenario: o mundo inteiro reage ao sol
   * menos a coisa que esta' na frente dos olhos o tempo todo.
   */
  private armaKey!: THREE.DirectionalLight;
  private compass = new Compass(this.hud.bussolaSlot);
  private perf = new PerfMeter(document.getElementById('perf')!);
  private screens = new Screens();
  private grenades: GrenadeSystem;
  private compHud = new CompHUD();
  private comp: Competitive;
  /** O cenario vivo atras do menu. */
  private vitrine: Vitrine;
  /** Loja do competitivo aberta: o mouse fica solto DE PROPOSITO, sem pausar. */
  private pointerFree = false;
  /** Granada no meio do gesto: sai da mao quando o timer zera. */
  private pendingThrow: { weapon: Weapon; lob: boolean; timer: number } | null = null;
  /** Depois de lancar: tempo ate' sacar a proxima arma. */
  private afterThrow = -1;

  private _state: GameState = 'menu';
  private get state(): GameState { return this._state; }
  private set state(s: GameState) {
    // A tecla que apertou "Jogar" ou "Continuar" e' do menu: o Enter dali pulava a compra.
    if (s === 'playing' && this._state !== s) this.input.endFrame();
    this._state = s;
    // Fora da partida o teclado e' da pagina: Tab anda pelos botoes, espaco
    // aperta. Jogando, as mesmas teclas sao placar e pulo.
    this.input.emJogo = (s === 'playing' || s === 'dead') && !this._porCima;
    // O cursor some so' enquanto se joga (o CSS le' esta classe).
    document.body.classList.toggle('playing', s === 'playing' && !this.pointerFree && !this._porCima);
  }

  /** A sala em que voce esta', com partida ou esperando uma. */
  private online: Online | null = null;
  /** Numa partida com mais gente nada para: o menu abre por cima, e o corpo fica la' de pe'. */
  private _porCima = false;
  private get porCima(): boolean { return this._porCima; }
  private set porCima(v: boolean) {
    this._porCima = v;
    this.input.surdo = v;
    this.state = this._state;   // reavalia o cursor e de quem e' o teclado
  }
  /** Segura o passo com a aba escondida: a partida dos outros passa por aqui. */
  private readonly compasso = new Compasso(() => this.quadro(performance.now(), false));
  private mode: GameMode = 'waves';
  private range: ShootingRange;
  private lastTime = 0;
  /** Frame REAL, sem o clamp do dt — o medidor precisa do numero cru. */
  private lastFrameDt = 0;
  private resolution = 1;
  /** O quadro inteiro passa por ele: HDR, brilho, oclusao e cor. */
  private pos: Pos;
  private fluidez = new Fluidez();
  private autoResolution = true;
  private arrasta = new THREE.Vector2();
  /** Quanto o clique guardado ainda vale (s). */
  private gatilho = 0;
  /** Mirando, quando o botao direito alterna em vez de segurar. */
  private mirando = false;
  private miraAlterna = false;

  private score = 0;
  private kills = 0;
  private combo = 1;
  private comboTimer = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private deathTimer = 0;
  /** Confronto vencido: quanto falta pra tela de fim, com o ultimo tombo em cena. */
  private fechaEm = 0;
  /** Confronto: segundos restantes, abates do time inimigo (suas mortes). */
  private roundTime = 0;
  private enemyScore = 0;
  /** Ondas: conta pra abrir a melhoria. Negativo = nada pendente. */
  private upgradeTimer = -1;
  private upgradeWave = 0;

  constructor(
    canvas: HTMLCanvasElement,
    models: Map<WeaponId, WeaponModel> = new Map(),
    renderer?: THREE.WebGLRenderer,
  ) {
    this.viewModel = new ViewModel(models);
    // Antes de nascer o primeiro boneco: ele ja' pega a arma pronta.
    prepararArmasDeFora(models);
    prepararCorposDeInimigo();
    // ---------- renderer ----------
    // Vem pronto do `main.ts` quando existe: ele precisa nascer antes dos
    // modelos, pra que o carregador saiba que texturas comprimidas esta GPU
    // aceita (ver `core/gltf`). O caminho sem argumento continua valendo pra
    // teste e pra quem instanciar o Game sozinho.
    this.renderer = renderer ?? createRenderer(canvas);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    // NAO troque por PCFSoftShadowMap: no three r185 ele esta' DEPRECADO e cai
    // em PCFShadowMap sozinho, avisando no console a cada atualizacao de sombra.
    // Ja' foi trocado uma vez achando que amaciava a borda — nao mudou um pixel.
    // Quem de fato amacia hoje e' VSMShadowMap, que traz vazamento de luz e faz
    // todo receptor virar projetor: e' alavanca conhecida, nao melhoria de graca.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.autoClear = false;

    // ---------- mundo ----------
    this.level = new Level(this.renderer, !detectRenderer().software);
    this.scene.fog = this.level.nevoa;

    // Sem environment map, todo material metalico renderiza praticamente preto.
    // O mapa sai do PROPRIO ceu do jogo, nao de um `RoomEnvironment`: aquele e'
    // uma sala fechada, e cada chapa do patio refletia um interior que nao
    // existe aqui. Refletindo o ceu certo, o metal passa a dizer que horas sao.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const cenaCeu = new THREE.Scene();
    const { ceu } = this.level;
    ceu.semDisco(true);
    cenaCeu.add(ceu.esfera);
    this.envMap = pmrem.fromScene(cenaCeu, 0, 1, 400).texture;
    pmrem.dispose();
    ceu.semDisco(false);
    ceu.group.add(ceu.esfera);   // devolve o ceu pra cena de verdade
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = 1;
    this.viewScene.environment = this.envMap;
    const lado = detectRenderer().software ? 512 : 1024;
    const forno = new Forno(this.renderer, lado, this.renderer.capabilities.getMaxAnisotropy());
    const folhas = assarFolhas(forno, lado, this.renderer.capabilities.getMaxAnisotropy());
    forno.fechar();
    this.effects = new Effects(this.level, folhas);
    this.effects.onShellLand = (onde, plastico) => this.audio.shellDrop(onde, plastico);
    this.effects.onImpact = (onde, casca, zuniu) => this.audio.impact(onde, casca, zuniu);

    this.scene.add(this.level.group);
    this.scene.add(this.effects.group);
    this.scene.add(this.projectiles.group);
    this.scene.add(this.pickups.group);

    this.player = new Player(this.level, {
      onFootstep: () => {
        this.audio.footstep(this.level.pisoEm(this.player.position));
        if (this.mode === 'comp') this.comp.playerStep();
      },
      onJump: () => this.audio.jump(),
      onLand: (force) => this.audio.land(force, this.level.pisoEm(this.player.position)),
      onHurt: (damage, fromDirection) => {
        this.audio.playerHurt();
        this.hud.flashDamage();
        this.effects.addShake(clamp(damage / 45, 0.12, 0.5));

        // Angulo no espaco do jogador: 0 e' de frente, +PI/2 pela direita.
        const yaw = this.player.yaw;
        const lateral = fromDirection.x * Math.cos(yaw) - fromDirection.z * Math.sin(yaw);
        const frontal = -fromDirection.x * Math.sin(yaw) - fromDirection.z * Math.cos(yaw);
        this.hud.showHitDirection(Math.atan2(lateral, frontal));
      },
      onDeath: (dano, de) => this.onPlayerDeath(dano, de),
      onWeaponSwitch: (id) => {
        this.audio.weaponSwitch(id);
        this.viewModel.setWeapon(id);
        // O clique e a mirada eram da outra arma.
        this.gatilho = 0;
        this.mirando = false;
      },
    });

    this.corpo = new CorpoDoJogador();
    this.scene.add(this.corpo.group);

    this.enemies = new EnemyManager(this.level, this.projectiles, {
      onMeleeAttack: (damage, from) => this.player.takeDamage(damage, from),
      onEnemyKilled: (enemy) => this.onEnemyKilled(enemy),
      onWaveStart: (index) => this.onWaveStart(index),
      onWaveClear: (index) => this.onWaveClear(index),
      onEnemySpawn: (enemy) => { if (!fogoDe(enemy.def.kind)) this.audio.enemyAlert(enemy.center()); },
      onEnemyStep: (enemy) => this.audio.enemyStep(enemy.position, this.level.pisoEm(enemy.position)),
      onEnemyShoot: (enemy) => {
        const boca = enemy.muzzlePosition();
        this.audio.shot(fogoDe(enemy.def.kind) ?? 'pistol', boca);
        this.effects.muzzleBlast(boca, _tmp.copy(this.player.eyePosition).sub(boca).normalize(), 0.5, true);
      },
    });
    this.scene.add(this.enemies.group);

    this.combat = new CombatSystem(this.level, this.enemies, this.effects);
    this.range = new ShootingRange();
    this.range.group.visible = false;
    this.scene.add(this.range.group);

    this.minimap = new Minimap(this.level, this.hud.radarSlot);

    // ---------- competitivo ----------
    // A granada vive fora do competitivo (o campo de tiro tambem lanca), entao
    // o sistema e' do Game; o competitivo so' recebe o que interessa a ele.
    this.grenades = new GrenadeSystem(this.level, folhas.nuvens, {
      onBounce: (pos, speed) => { if (speed > 1.2) this.audio.grenadeBounce(pos, speed); },
      onExplode: (pos, owner) => {
        this.effects.explosion(pos);
        this.audio.explosion(pos);
        this.comp.onGrenadeExplode(pos, owner);
      },
      onSplash: (pos) => { this.effects.splash(pos); this.audio.splash(pos); },
      onFlash: (pos, owner) => {
        this.effects.flashBurst(pos);
        this.audio.flashPop(pos);
        if (this.comp.active) this.comp.onGrenadeFlash(pos, owner);
      },
      onSmoke: (pos) => {
        this.effects.smokePuff(pos);
        this.audio.smokePop(pos);
      },
      onEstoura: (n, kind, pos, owner) => this.comp.granadaEstourou(n, kind, pos, owner),
    });
    this.scene.add(this.grenades.group);
    this.comp = new Competitive({
      level: this.level,
      player: this.player,
      effects: this.effects,
      audio: this.audio,
      grenades: this.grenades,
      ui: this.compHud,
      hud: this.hud,
      onMatchEnd: (won, us, them) => this.finishComp(won, us, them),
      setPointerFree: (free) => this.setPointerFree(free),
      corpo: this.corpo,
      jogadorCaiu: (golpe, algoz) => this.mostrarQueda(golpe, algoz, false),
      lenta: (motivo) => {
        // Com mais gente o tempo e' de todo mundo.
        if (this.comp.online) return;
        this.ritmo.frear(LENTA[motivo]);
        this.audio.lenta();
      },
      lance: () => this.lance,
      tiroNaTela: (weapon) => this.tiroNaTela(weapon, weapon.isMelee),
      lanceNaTela: () => this.viewModel.onThrow(),
      showDamage: (point, damage, head, killed) => this.markers.showDamage(point, damage, head, killed),
    });
    this.scene.add(this.comp.group);
    this.compHud.onBuy = (item) => {
      if (this.comp.buy(item)) this.compHud.refreshBuy(this.comp.buyState());
    };
    this.compHud.onBuyQuick = () => {
      if (this.comp.comprarSugestao()) this.compHud.refreshBuy(this.comp.buyState());
    };

    // ---------- camera da arma ----------
    this.viewCamera = new THREE.PerspectiveCamera(
      70, window.innerWidth / window.innerHeight, 0.01, 5,
    );
    this.viewScene.add(this.viewModel.group);
    // O MESMO sol do mundo, e mais nada: a luz do ceu e do rebatido vem da carta
    // (`iluminarMao`). Com luz propria a arma parecia colada por cima da foto.
    const sol = this.armaKey = new THREE.DirectionalLight(SOL.cor, SOL.forca);
    // Sempre com sombra, pra ligar e desligar nao recompilar: quem decide se ela
    // aparece e' o `castShadow` de cada peca (`ViewModel.setSombras`).
    sol.castShadow = true;
    sol.shadow.mapSize.set(1024, 1024);
    sol.shadow.radius = 1.6;
    sol.shadow.bias = -0.0004;
    sol.shadow.normalBias = 0.0016;
    Object.assign(sol.shadow.camera, { left: -0.42, right: 0.42, top: 0.42, bottom: -0.42, near: 0.1, far: 2.4 });
    sol.target.position.set(0.05, -0.16, -0.42);
    this.viewScene.add(sol, sol.target);
    this.pos = new Pos(this.renderer, this.viewScene);
    this.viewModel.onSom = (som) => this.audio.mao(som);
    this.viewModel.onCapsula = (arma, de, vai, propria) => {
      vai.applyQuaternion(this.player.camera.quaternion).multiplyScalar(randRange(0.8, 1.2)).add(this.player.velocity);
      this.effects.ejectShell(arma, this.noMundo(de, de.length(), _capsula), vai, propria);
    };

    // ---------- entrada e UI ----------
    this.input = new Input(canvas);
    this.input.onFallback = () => this.announceFallback();
    this.input.onLockChange = (locked) => this.onPointerLockChange(locked);

    // Clicar no jogo tenta recapturar o mouse. Vale mesmo estando em fallback:
    // a recusa pode ter sido passageira, e o Input sabe se conter entre pedidos.
    canvas.addEventListener('mousedown', () => {
      if (this.state === 'playing' && !this.porCima && !this.input.locked) this.input.requestLock();
    });

    // Entrar em tela cheia costuma destravar a captura do mouse; quando nao
    // destrava, ao menos a area pra girar passa a ser o monitor inteiro.
    document.addEventListener('fullscreenchange', () => {
      this.onResize();
      if (document.fullscreenElement && this.state === 'playing' && !this.porCima) {
        window.setTimeout(() => this.input.requestLock(true), 140);
      }
      // Agachar e' Ctrl, e Ctrl+W fecha a aba — o navegador entrega esse
      // atalho antes da pagina e nao deixa cancelar. Em tela cheia o Chromium
      // aceita o bloqueio de teclado, que manda essas teclas pro jogo. Esc
      // fica de fora: e' a saida da tela cheia e a pausa.
      const kb = (navigator as Navigator & { keyboard?: { lock?: (codes?: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
      if (document.fullscreenElement) kb?.lock?.(TECLAS_PRESAS).catch(() => { /* sem suporte */ });
      else kb?.unlock?.();
    });
    // Fora da tela cheia, Ctrl+W no meio da partida pergunta antes de fechar.
    window.addEventListener('beforeunload', (e) => {
      // Fechar a pagina de quem criou a sala derruba todo mundo.
      if (this.state !== 'playing' && !(this.online && !this.online.espelho && this.online.gente.length > 1)) return;
      e.preventDefault();
      e.returnValue = '';
    });

    this.vitrine = new Vitrine(this.level, this.range, this.comp);
    this.scene.add(this.vitrine.group);
    this.screens.onPlay = (modo) => this.startRun(modo);
    this.screens.onModeFocus = (modo) => { if (this.state === 'menu') this.vitrine.mostrar(modo); };
    this.screens.onQuit = () => {
      // Quem criou a sala larga a partida, e nao a sala.
      if (this.online?.dentro && !this.online.espelho) { this.encerrar(); this.online.partidaAcabou(); this.verSala(); } else this.sairDaSala();
    };
    this.screens.onClick = () => this.audio.clique();
    this.screens.onPassa = () => this.audio.passa();
    // O som so' pode nascer de um gesto da pessoa na pagina, e qualquer um serve.
    const acordar = (): void => { this.audio.init(); this.audio.resume(); };
    window.addEventListener('pointerdown', acordar, true);
    window.addEventListener('keydown', acordar, true);
    this.audio.parede = (p) => this.level.tapado(this.player.camera.position, p);
    this.screens.onResume = () => this.resume();
    this.screens.onRestart = () => { if (this.online) this.verSala(); else this.startRun(this.mode); };
    this.screens.onSettingsChange = (s) => this.applySettings(s);
    this.screens.onFullscreen = () => this.toggleFullscreen();
    this.screens.onUpgradePicked = (u) => this.applyUpgrade(u);
    this.applySettings(this.screens.save.settings);

    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
      if (document.hidden && !this.online) this.audio.suspend(); else this.audio.resume();
      this.acertarCompasso();
    });
    this.montarSala();

    this.warmupShaders();
    warmupWeaponIcons();
    // Som gravado, se houver: baixa agora, decodifica quando o contexto nascer.
    void this.audio.preloadShotSamples();

    this.onResize();
    this.screens.showStart();
    this.lerConvite();
    this.lastTime = performance.now();
    requestAnimationFrame(this.loop);
  }

  // ==================================================================
  // ciclo de vida
  // ==================================================================

  /**
   * Compila de uma vez todos os shaders que a partida vai precisar.
   *
   * O three compila o programa de um material na primeira vez que ele aparece na
   * tela, e isso trava o frame. Sem este passo, o engasgo caia no primeiro
   * inimigo, no primeiro tiro e no primeiro item — no meio do jogo. Aqui ele cai
   * na tela inicial, onde ninguem se importa.
   */
  private warmupShaders(): void {
    // Os figurantes precisam ficar DENTRO do campo de visao (e do volume de
    // sombra): fora dele nao entram no render e nada e' preparado por eles.
    // A tela de carregamento cobre isso tudo — ninguem ve' os bonecos.
    const start = this.level.playerStart;
    const dummies: Enemy[] = [];
    const kinds = Object.keys(ENEMY_DEFS) as EnemyKind[];
    kinds.forEach((kind, i) => {
      const spot = new THREE.Vector3(start.x - 3 + i * 2, 0, start.z - 7);
      const e = new Enemy(kind, spot, 1, 1);
      e.group.position.copy(spot);
      this.scene.add(e.group);
      dummies.push(e);
    });
    corposNoAquecimento(this.scene, new THREE.Vector3(start.x, 0, start.z - 8));
    PICKUP_KINDS.forEach((kind, i) => {
      this.pickups.spawn(kind, new THREE.Vector3(start.x - 3 + i * 0.5, 0, start.z - 4));
    });

    this.effects.setVisibleForWarmup(true);
    this.viewModel.setVisibleForWarmup(true);
    // O campo de tiro tem materiais proprios: sem ele visivel aqui, o custo
    // de compilar reapareceria ao escolher o modo.
    this.range.group.visible = true;
    // Competitivo: o mapa tatico, um bot de cada time, a carga, uma arma no
    // chao, uma granada de cada e uma fumaca aberta.
    this.level.setVisibleForWarmup(true);
    this.comp.warmup(start);
    this.corpo.aquecer(new THREE.Vector3(start.x + 1, 0, start.z - 6), true);
    this.grenades.setVisibleForWarmup(true, new THREE.Vector3(start.x, 1, start.z - 5));

    // Tudo que se mexe no mundo recebe a luz do lugar onde esta'. O que nasce no
    // meio do jogo pede isso no proprio construtor.
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m instanceof THREE.MeshStandardMaterial) luzDoLugar(m);
    });

    // `compile` resolve os programas dos materiais, mas nao os shaders de sombra
    // nem o envio das geometrias pra GPU. Um frame de verdade resolve os tres.
    //
    // No nivel mais alto, que roda todos os passes: trocar de nivel depois so'
    // muda tamanho de alvo. E num alvo de selo, porque programa e geometria nao
    // dependem da resolucao — em tela cheia isto levava segundos sem GPU.
    for (const c of this.level.cartas) this.renderer.initTexture(c.textura);
    const nivel = this.pos.qualidade;
    this.pos.configurar('alta');
    this.viewModel.setSombras(QUALIDADES.alta.sombraDaArma);
    this.pos.redimensionar(96, 54);
    this.renderer.setRenderTarget(this.pos.alvo);
    this.renderer.compile(this.scene, this.player.camera);
    this.renderer.compile(this.viewScene, this.viewCamera);
    const mundo = { cena: this.scene, camera: this.player.camera };
    const nuvem = { pos: start, chao: 0, raio: 9, dentro: 1, luz: new THREE.Color(1, 1, 1), idade: 1 };
    this.pos.desenhar(mundo, { cena: this.viewScene, camera: this.viewCamera }, [nuvem]);
    this.corpo.aquecer(new THREE.Vector3(start.x + 1, 0, start.z - 6));
    this.pos.desenhar(mundo, null);
    this.pos.configurar(nivel);
    this.viewModel.setSombras(QUALIDADES[nivel].sombraDaArma);

    this.effects.setVisibleForWarmup(false);
    this.viewModel.setVisibleForWarmup(false);
    this.range.group.visible = false;
    this.grenades.setVisibleForWarmup(false);
    this.comp.endWarmup();
    this.corpo.aquecer(null);
    this.level.useArenaLayout();
    this.pickups.clear();
    corposNoAquecimento(this.scene, null);
    for (const e of dummies) this.scene.remove(e.group);

    // Os figurantes saem da cena mas os materiais NAO sao descartados: o three
    // libera o programa compilado junto com o ultimo material que o usa, e ai' o
    // primeiro inimigo de verdade pagaria a compilacao de novo. Quatro materiais
    // vivos custam nada perto disso. Com corpo de modelo nao ha' material do
    // figurante a guardar: o corpo volta pra reserva, que ja' segura o dela.
    if (temCorpos()) for (const e of dummies) e.dispose();
    else this.warmupKeepAlive = dummies;
  }

  /** Pede tela cheia. Se o navegador recusar, o jogo segue igual. */
  private requestFullscreen(): void {
    if (document.fullscreenElement) return;
    try {
      const r = document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      if (r instanceof Promise) r.catch(() => { /* sem tela cheia, paciencia */ });
    } catch {
      /* idem */
    }
  }

  private toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else this.requestFullscreen();
  }

  /**
   * Explica o modo de mira solta.
   *
   * De proposito, nao afirma a causa: `featurePolicy.allowsFeature('pointer-lock')`
   * responde `false` ate' em pagina normal onde a captura funciona, entao usar
   * isso pra escolher a mensagem so' produz diagnostico errado. Dizemos o que
   * fazer, que serve nos dois casos.
   */
  private announceFallback(): void {
    this.hud.showToast('Mouse solto', 'Clique na tela pra prender, ou aperte F pra tela cheia.');
  }

  private applySettings(s: Settings): void {
    this.player.sensitivity = s.sensitivity;
    this.player.sensNaMira = s.sensMira;
    this.player.edgeTurnEnabled = s.edgeTurn;
    this.player.baseFov = this.player.camera.fov = fovEmPe(s.fov);
    this.player.camera.updateProjectionMatrix();
    this.input.mouseCru = s.mouseCru;
    this.miraAlterna = s.miraAlterna;
    this.audio.volume = s.volume;
    this.audio.volumeDaMusica = s.musica;
    this.audio.fone = s.fone;
    this.hud.setMira(s.mira);
    this.markers.numeros = s.damageNumbers;
    this.resolution = s.resolution;
    this.autoResolution = s.autoResolution;
    if (!s.autoResolution) this.fluidez.reiniciar();
    const q = QUALIDADES[s.quality];
    this.pos.configurar(s.quality);
    this.level.qualidadeDaSombra(q.sombra, q.borda);
    this.viewModel.setSombras(q.sombraDaArma);
    this.applyResolution();
  }

  /**
   * Desenha numa resolucao menor que a da tela.
   *
   * O custo do quadro cresce com a AREA: 70% de resolucao sao 49% dos pixels.
   * Como o gargalo aqui e' por pixel (a geometria e' de 4 mil triangulos, que
   * nao derruba nada), este e' o ajuste com mais efeito do jogo inteiro.
   *
   * No nivel baixo encolhe a propria tela e o navegador estica de graca. Nos
   * outros a tela fica nativa e quem encolhe e' so' a cena: esticada pelo passe
   * final, que devolve a nitidez, 75% mal se distingue de 100%.
   */
  private applyResolution(): void {
    const base = Math.min(window.devicePixelRatio, 2);
    const junto = QUALIDADES[this.pos.qualidade].encolheTela;
    this.renderer.setPixelRatio(junto ? base * this.resolution : base);
    const t = this.renderer.getDrawingBufferSize(_bufSize);
    const k = junto ? 1 : this.resolution;
    this.pos.redimensionar(t.x * k, t.y * k);
    this.pos.escala = this.autoResolution ? this.fluidez.escala : 1;
  }

  private startRun(mode: GameMode = 'waves', escalacao: Escalacao | null = null): void {
    this.mode = mode;
    this.porCima = false;
    this.audio.init();
    this.audio.resume();
    this.audio.comecar();
    this.vitrine.sair();

    if (this.comp.active) this.comp.stopMatch();
    this.grenades.clear();
    this.pendingThrow = null;
    this.afterThrow = -1;
    this.pointerFree = false;
    this.player.tactical = mode === 'comp';
    this.player.respawn();
    this.enemies.reset();
    this.projectiles.clear();
    this.pickups.clear();
    this.effects.clear();
    this.markers.clear();
    this.hud.reset();

    this.score = 0;
    this.kills = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.deathTimer = 0;
    this.roundTime = FIREFIGHT.roundSeconds;
    this.enemyScore = 0;
    this.upgradeTimer = -1;
    this.enemies.setSkirmish(mode === 'firefight' ? FIREFIGHT.aliveTarget : 0);

    this.range.reset();
    this.range.group.visible = mode === 'range';
    this.combat.setExtraTargets(mode === 'range' ? this.range.targets : []);
    this.combat.setAgents([], null);
    if (mode === 'range') this.level.useRangeLayout(this.range.colliders);
    else if (mode === 'comp') this.level.useTacticalLayout();
    else this.level.useArenaLayout();
    if (mode === 'comp') {
      const t = this.level.tactical;
      this.minimap.rebuild(
        (['A', 'B'] as const).map((n) => ({ x: t.sites[n].center.x, z: t.sites[n].center.z, area: n })),
        [t.sites.A, t.sites.B],
      );
    } else {
      this.minimap.rebuild();
    }
    this.hud.setModo(mode);
    // A cor do time tinge pecas do HUD; fora do competitivo nao ha' time.
    if (mode !== 'comp') delete this.hud.root.dataset.time;

    if (mode === 'range') {
      // No campo de tiro voce chega com tudo na mao: o proposito e' comparar
      // armas, nao desbloquear.
      this.player.position.copy(this.range.spawn);
      this.player.yaw = 0;
      for (const w of this.player.weapons.values()) {
        w.unlocked = true;
        w.reset();
        // Granada no campo de tiro: sempre uma na mao, pra treinar o lance.
        if (w.isGrenade) w.ammoInMag = w.magSize;
      }
    } else if (mode === 'firefight') {
      // Confronto e' duelo de armas, nao progressao: entrar de pistola contra
      // cinco fuzis nao e' desafio, e' pedagio.
      for (const w of this.player.weapons.values()) {
        w.unlocked = true;
        w.reset();
      }
    }

    if (mode === 'comp') {
      if (escalacao && this.online) {
        this.comp.skillLevel = this.online.nivel;
        this.comp.startOnline(this.online, escalacao.assentos, escalacao.meu, escalacao.historico);
      } else {
        this.comp.skillLevel = this.screens.save.settings.botLevel;
        this.comp.startMatch(this.screens.save.perfil.nome);
      }
    }

    this.camMorte.parar();
    this.ritmo.soltar();
    this.fechaEm = 0;
    this.corpo.entrar(this.meuTime, this.player);
    this.viewModel.setWeapon(this.player.currentWeaponId);
    this.state = 'playing';
    this.screens.hideAll();
    this.hud.show();
    this.input.resetPointerIdle();
    if (escalacao && navigator.userActivation?.isActive === false) this.abrirPorCima(true);
    else {
      // Os dois no mesmo gesto do clique: e' a ativacao do usuario que autoriza.
      this.requestFullscreen();
      this.input.requestLock(true);
    }
    if (mode === 'range') {
      // O nome do lugar ja' esta' na placa, bem atras do aviso.
      this.hud.showToast('Municao sem fim', 'Todas as armas e granadas estao com voce.');
    } else if (mode === 'firefight') {
      this.hud.showToast('Confronto', `Eles atiram de volta. Vence quem fizer ${FIREFIGHT.killTarget} abates.`);
    } else if (mode === 'comp') {
      // O competitivo anuncia a rodada com o banner proprio.
    } else {
      this.hud.showToast('Sobreviva', 'A primeira onda chega em instantes.');
    }
  }

  /** Encerra o que estiver em curso e devolve o menu, com o cenario do ultimo modo. */
  private voltarPraMenu(): void {
    this.encerrar();
    this.screens.showStart();
  }

  /** O que toda saida de partida precisa desfazer, seja pelo fim ou pela pausa. */
  private encerrar(): void {
    this.pointerFree = false;
    this.porCima = false;
    this.pendingThrow = null;
    this.state = 'menu';
    this.input.releaseLock();
    if (this.comp.active) this.comp.stopMatch();
    this.enemies.reset();
    this.projectiles.clear();
    this.pickups.clear();
    this.grenades.clear();
    this.effects.clear();
    this.markers.clear();
    this.corpo.sair();
    this.camMorte.parar();
    this.ritmo.soltar();
    this.compHud.hideDeath();
    this.hud.reset();
    this.hud.hide();
    this.audio.cena('menu');
    this.vitrine.mostrar(this.mode);
  }

  private pause(): void {
    if (this.state !== 'playing') return;
    if (this.comp.online) { this.abrirPorCima(false); return; }
    this.state = 'paused';
    this.input.releaseLock();
    this.audio.cena('pausa');
    this.screens.showPause();
  }

  private resume(): void {
    if (this.porCima) {
      this.porCima = false;
      this.screens.hideAll();
      this.input.resetPointerIdle();
      this.requestFullscreen();
      this.input.requestLock(true);
      return;
    }
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.screens.hideAll();
    this.audio.cena('partida');
    this.input.resetPointerIdle();
    this.input.requestLock(true);
  }

  // ------------------------------------------------------------------
  // com gente de longe
  // ------------------------------------------------------------------

  private abrirPorCima(comecou: boolean): void {
    if (this.porCima || !this.online) return;
    this.comp.closeBuy();
    this.porCima = true;
    this.input.releaseLock();
    this.screens.showPause({ dona: !this.online.espelho, comecou });
  }

  /** Sem servidor de salas nada disto aparece no menu. */
  private montarSala(): void {
    if (!enderecoDoServidor()) return;
    this.screens.oferecerSala({
      criar: () => this.entrarNaSala(codigoNovo(), true),
      entrar: (codigo) => this.entrarNaSala(codigo, false),
      sair: () => this.sairDaSala(),
      comecar: () => this.online?.comecar(),
      sentar: (id) => this.online?.sentar(id),
      nivel: (n) => {
        this.screens.save.settings = { ...this.screens.save.settings, botLevel: n };
        this.screens.persist();
        this.online?.mudarNivel(n);
      },
    });
    this.screens.onSala = () => { this.screens.showSala(); this.screens.sala!.abrirPorta(); };
    window.addEventListener('hashchange', () => this.lerConvite());
    // Fechou ou recarregou: um adeus na hora, em vez de um corpo parado ate' a rede dar por falta.
    window.addEventListener('pagehide', () => this.online?.fechar());
    window.addEventListener('pageshow', (e) => { if (e.persisted && this.online) this.salaAcabou(this.online.codigo, 'fechou'); });
  }

  /** Abriu por um link de sala (`#sala=CODIGO`): cai direto na porta dela. */
  private lerConvite(): void {
    const codigo = location.hash.includes('sala=') ? lerCodigo(location.hash) : '';
    const { sala } = this.screens;
    if (!codigo || !sala || this.state !== 'menu' || this.online) return;
    this.screens.showSala();
    // Recarregou a pagina de quem criou: a sala ainda e' dele, e quem esta' nela espera.
    if (minhaSala().dona === codigo) this.entrarNaSala(codigo, true); else sala.abrirPorta(codigo);
  }

  private entrarNaSala(codigo: string, criando: boolean): void {
    this.online?.fechar();
    const minha = minhaSala();
    const { chave } = minha;
    guardarSala({ chave, dona: criando ? codigo : '' });
    this.comp.skillLevel = this.screens.save.settings.botLevel;
    this.online = new Online(criando ? 'dona' : 'visita', codigo, chave, this.screens.save.perfil.nome, {
      comp: this.comp,
      comecar: (assentos, meu, historico) => this.startRun('comp', { assentos, meu, historico }),
      parou: (caiu) => {
        const quem = this.online!.dona;
        this.encerrar();
        this.online!.partidaAcabou();
        this.verSala();
        this.screens.sala!.contar(caiu ? 'Sua ligacao caiu por um tempo, e um bot assumiu.' : `${quem} encerrou a partida.`);
      },
      mudou: () => { if (this.screens.naSala && this.online?.aberta && this.online.meu >= 0) this.screens.sala!.mostrar(this.online); },
      aviso: (titulo, detalhe) => {
        if (this.state === 'menu') { this.screens.sala!.contar(titulo); this.audio.radio(); } else this.hud.showToast(titulo, detalhe);
      },
      acabou: (motivo) => this.salaAcabou(codigo, motivo),
    });
    history.replaceState(null, '', `#sala=${codigo}`);
    this.screens.sala!.abrirEspera(codigo, criando);
    this.acertarCompasso();
  }

  /** De volta a` sala, com quem estiver nela. */
  private verSala(): void {
    if (!this.online) return;
    this.screens.showSala();
    this.screens.sala!.mostrar(this.online);
  }

  private salaAcabou(codigo: string, motivo: Motivo): void {
    const dona = this.online?.espelho === false;
    if (this.state !== 'menu') this.encerrar();
    this.esquecerSala();
    this.screens.showSala();
    this.screens.sala!.abrirPorta('', motivo, dona ? '' : codigo);
  }

  private sairDaSala(): void {
    this.online?.fechar();
    this.esquecerSala();
    this.voltarPraMenu();
  }

  private esquecerSala(): void {
    this.online = null;
    guardarSala({ chave: minhaSala().chave, dona: '' });
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    this.acertarCompasso();
  }

  private acertarCompasso(): void {
    if (this.online && document.hidden) this.compasso.ligar(33); else this.compasso.desligar();
  }

  private onPointerLockChange(locked: boolean): void {
    if (locked) {
      return;
    }
    // Perder o lock durante o jogo = pausa. Sair pelo menu ja' esta' tratado.
    // No modo fallback nunca houve lock pra perder. A loja solta o mouse de
    // proposito: ali perder o lock e' o esperado, nao um pedido de pausa.
    if (this.state === 'playing' && !this.input.fallback && !this.pointerFree) this.pause();
  }

  /** A loja do competitivo solta o cursor pra clicar; fechada, captura de novo. */
  private setPointerFree(free: boolean): void {
    if (free === this.pointerFree) return;
    this.pointerFree = free;
    this.state = this._state;   // reavalia o cursor
    if (free) this.input.releaseLock();
    else if (this.state === 'playing') this.input.requestLock(true);
  }

  private onPlayerDeath(dano: number, de: THREE.Vector3): void {
    this.pendingThrow = null;
    this.audio.playerDeath();
    this.effects.addShake(0.8);
    if (!this.comp.online) this.ritmo.frear(LENTA.morte);
    // No competitivo morrer nao tira do jogo: voce assiste aos aliados ate' a
    // rodada acabar. Quem cuida disso (e sabe quem matou) e' o `Competitive`.
    if (this.mode === 'comp') return;
    this.state = 'dead';
    this.deathTimer = 0;
    this.input.releaseLock();
    const onde = _corpo.copy(this.player.position).setY(this.player.position.y + 1.15);
    const dir = _rumo.subVectors(onde, de).normalize();
    const algoz = this.quemFoi(de);
    this.mostrarQueda({ dir, onde, forca: clamp(dano / 9, 1.6, 5) }, algoz && { position: algoz.position, height: algoz.def.height }, true);
    if (algoz) this.compHud.showDeath({ quem: algoz.def.name, time: null, arma: fogoDe(algoz.def.kind), detalhe: algoz.def.dica });
  }

  /** A cor que o jogador veste: a do time, e a da Guarda fora do competitivo. */
  private get meuTime(): Team { return this.mode === 'comp' ? this.comp.playerTeam : 'def'; }

  private mostrarQueda(golpe: Golpe, algoz: Algoz | null, soltaArma: boolean): void {
    const { player } = this;
    this.corpo.tombar(player.velocity, golpe, soltaArma);
    this.camMorte.comecar(player.camera, player.position, golpe.dir ? null : golpe.onde, algoz, this.level);
  }

  /** O inimigo na direcao de onde veio o golpe: projetil nao diz quem atirou. */
  private quemFoi(de: THREE.Vector3): Enemy | null {
    const p = this.player.position;
    const ax = de.x - p.x, az = de.z - p.z, a = Math.hypot(ax, az) || 1;
    let melhor: Enemy | null = null;
    let nota = 0.75;
    for (const e of this.enemies.enemies) {
      if (!e.isAlive) continue;
      const dx = e.position.x - p.x, dz = e.position.z - p.z, d = Math.hypot(dx, dz) || 1;
      const n = (dx * ax + dz * az) / (a * d) - d * 0.004;
      if (n > nota) { nota = n; melhor = e; }
    }
    return melhor;
  }

  /**
   * Volta pro combate depois de cair, no ponto mais longe de quem esta' vivo.
   *
   * Nascer no meio do tiroteio e' pior que esperar: sem escolher o ponto, dava
   * pra morrer de novo antes de encostar no teclado.
   */
  private respawnIntoFight(): void {
    this.enemyScore++;
    this.deathTimer = 0;
    // Sem voltar o estado pra 'playing', o laco de morte reentra a cada quadro e
    // respawna sem parar — o placar do inimigo subia sozinho de 3 pra 13 em
    // segundos, e o relogio da rodada congelava.
    this.state = 'playing';
    this.compHud.hideDeath();
    this.player.revive();

    let melhor = this.level.playerStart;
    let maiorDistancia = -1;
    for (const ponto of this.level.spawnPoints) {
      let perto = Infinity;
      for (const inimigo of this.enemies.enemies) {
        if (inimigo.isAlive) perto = Math.min(perto, ponto.distanceToSquared(inimigo.position));
      }
      if (perto > maiorDistancia) { maiorDistancia = perto; melhor = ponto; }
    }
    this.player.position.set(melhor.x, 0.05, melhor.z);
    this.hud.showToast('De volta', '');
  }

  private finishComp(won: boolean, us: number, them: number): void {
    // Tudo que a tela final mostra sai daqui ANTES de desmontar a partida.
    const st = this.comp.playerStats;
    const placar = this.comp.placar();
    const time = this.comp.playerTeam;
    this.encerrar();
    this.online?.partidaAcabou();

    const p = this.screens.save.perfil;
    p.partidas++;
    if (won) p.vitorias++;
    p.abates += st.kills;
    p.mortes += st.deaths;
    p.cabecas += st.cabecas;
    p.destaques += st.mvps;

    const xp: GanhoDeXp[] = [];
    const conta = (n: number, cada: number, um: string, varios: string): void => {
      if (n > 0) xp.push({ de: n === 1 ? `1 ${um}` : `${n} ${varios}`, valor: Math.round(n * cada) });
    };
    conta(st.kills, XP.abate, 'abate', 'abates');
    conta(st.cabecas, XP.cabeca, 'tiro na cabeca', 'tiros na cabeca');
    conta(st.assists, XP.assistencia, 'assistencia', 'assistencias');
    conta(st.armou, XP.armar, 'carga armada', 'cargas armadas');
    conta(st.desarmou, XP.desarmar, 'carga desarmada', 'cargas desarmadas');
    conta(st.mvps, XP.destaque, 'vez destaque', 'vezes destaque');
    conta(us, XP.rodada, 'rodada vencida', 'rodadas vencidas');
    if (won) xp.push({ de: 'Vitoria', valor: XP.vitoria });

    this.screens.showEnd({
      titulo: won ? 'Vitoria' : 'Derrota',
      sub: won ? `${us} a ${them} pro seu time.` : `${them} a ${us} pro outro lado.`,
      vitoria: won, time, placar, xp, sala: this.online !== null,
    });
  }

  private finishRun(): void {
    const fim = this.mode === 'firefight' ? this.fimDoConfronto() : this.fimDaSobrevivencia();
    this.screens.save.perfil.abates += this.kills;
    this.encerrar();
    this.screens.showEnd(fim);
  }

  private get precisao(): string {
    return this.shotsFired > 0 ? `${Math.round((this.shotsHit / this.shotsFired) * 100)}%` : '0%';
  }

  private fimDaSobrevivencia(): FimDePartida {
    const onda = Math.max(1, this.enemies.waveIndex);
    const save = this.screens.save;
    const recorde = onda > save.bestWave || (onda === save.bestWave && this.score > save.bestScore);
    const antes = save.bestWave;
    if (recorde) { save.bestWave = onda; save.bestScore = this.score; }
    const melhorias = [...this.player.upgradesTaken.entries()]
      .map(([id, count]) => ({ name: UPGRADES.find((u) => u.id === id)?.name ?? id, count }))
      .sort((x, y) => y.count - x.count);
    return {
      titulo: `Voce caiu na onda ${onda}`,
      sub: recorde ? 'Novo recorde seu.' : `Seu recorde e' a onda ${antes}.`,
      vitoria: recorde,
      numeros: [
        ['pontos', this.score.toLocaleString('pt-BR')], ['abates', String(this.kills)],
        ['de precisao', this.precisao], [onda === 2 ? 'onda vencida' : 'ondas vencidas', String(onda - 1)],
      ],
      melhorias,
      xp: [{ de: 'Pontos da partida', valor: Math.round(this.score * XP.porPonto) }].filter((x) => x.valor > 0),
    };
  }

  /**
   * No confronto a partida acaba de tres jeitos, e so' um deles e' cair. Sem
   * separar, bater o alvo de abates anunciava derrota pra quem tinha vencido.
   */
  private fimDoConfronto(): FimDePartida {
    const alvo = this.kills >= FIREFIGHT.killTarget;
    const saldo = this.kills - this.enemyScore;
    const vitoria = alvo || saldo > 0;
    const xp: GanhoDeXp[] = [];
    if (this.kills > 0) xp.push({ de: this.kills === 1 ? '1 abate' : `${this.kills} abates`, valor: this.kills * XP.abateConfronto });
    if (vitoria) xp.push({ de: 'Vitoria', valor: XP.vitoriaConfronto });
    return {
      titulo: vitoria ? 'Vitoria' : saldo === 0 ? 'Empate' : 'Derrota',
      sub: alvo ? `Voce fez ${FIREFIGHT.killTarget} abates primeiro.`
        : saldo > 0 ? 'O tempo acabou com voce na frente.'
          : saldo === 0 ? 'O tempo acabou com tudo igual.' : 'O tempo acabou com eles na frente.',
      vitoria,
      numeros: [
        ['abates', String(this.kills)], [this.enemyScore === 1 ? 'queda' : 'quedas', String(this.enemyScore)],
        ['de precisao', this.precisao], ['pontos', this.score.toLocaleString('pt-BR')],
      ],
      xp,
    };
  }

  // ==================================================================
  // eventos de jogo
  // ==================================================================

  private onWaveStart(index: number): void {
    this.audio.waveStart();
    if (this.player.stats.armorPerWave > 0) this.player.addArmor(this.player.stats.armorPerWave);

    const mod = this.enemies.modifierLabel;
    this.hud.showToast(
      mod ? `Onda ${index}: ${mod.toLowerCase()}` : `Onda ${index}`,
      mod ? MODIFIER_HINTS[mod] ?? '' : this.waveSubtitle(index),
    );

    // Armas novas chegam como item no chao, perto do centro. Quem manda e' o
    // `unlockWave` de cada arma — nao ha lista repetida aqui.
    for (const id of WEAPON_ORDER) {
      const def = WEAPON_DEFS[id];
      if (def.unlockWave === index && !this.player.weapons.get(id)!.unlocked) {
        this.dropWeapon(`weapon-${id}`);
      }
    }
  }

  private waveSubtitle(index: number): string {
    const arma = WEAPON_ORDER.find((id) => WEAPON_DEFS[id].unlockWave === index);
    if (arma) return `${WEAPON_DEFS[arma].name} caiu perto do centro.`;
    if (index === 5) return 'Cuidado com os brutamontes.';
    if (index % 5 === 0) return 'Brutamontes a caminho.';
    return '';
  }

  private dropWeapon(kind: PickupKind): void {
    for (let i = 0; i < 20; i++) {
      const x = randRange(-10, 10);
      const z = randRange(-10, 10);
      if (this.level.isFreeSpot(x, z, 1)) {
        this.pickups.spawn(kind, new THREE.Vector3(x, this.level.groundHeightAt(x, z, 6), z));
        return;
      }
    }
    this.pickups.spawn(kind, this.level.playerStart.clone());
  }

  private onWaveClear(index: number): void {
    this.audio.waveClear();
    this.audio.lenta();
    this.ritmo.frear(LENTA.ultimo);
    const bonus = index * 100;
    this.score += bonus;
    this.hud.showToast('Onda limpa', `${bonus} pontos de bonus`);
    // Agenda em vez de abrir: ver WAVES.upgradeDelay.
    this.upgradeTimer = WAVES.upgradeDelay;
    this.upgradeWave = index;

    // Recompensa de sobrevivencia: um kit no centro entre ondas.
    const spot = this.level.playerStart.clone().lerp(new THREE.Vector3(0, 0, 0), 0.5);
    this.pickups.spawn('health', spot);
    if (index % 2 === 0) this.pickups.spawn('ammo', spot.clone().add(new THREE.Vector3(2, 0, 0)));
    if (index % 3 === 0) this.pickups.spawn('armor', spot.clone().add(new THREE.Vector3(-2, 0, 0)));
  }

  /**
   * Abre a escolha de melhorias. O jogo congela aqui — sem isso a onda seguinte
   * chegaria enquanto a pessoa le' as cartas.
   */
  private offerUpgrades(wave: number): void {
    const options = rollUpgrades(this.player.upgradesTaken, 3);
    if (options.length === 0) return; // tudo no maximo: segue o jogo

    this.state = 'upgrading';
    this.input.releaseLock();
    this.screens.showUpgrades(wave, options, this.player.upgradesTaken);
  }

  private applyUpgrade(upgrade: Upgrade): void {
    if (this.state !== 'upgrading') return;
    this.player.takeUpgrade(upgrade);
    this.hud.showToast(upgrade.name, upgrade.description);

    this.state = 'playing';
    this.screens.hideAll();
    this.input.resetPointerIdle();
    this.input.requestLock(true);
  }

  private onEnemyKilled(enemy: Enemy): void {
    this.kills++;
    this.comboTimer = COMBO_WINDOW;
    this.combo = Math.min(MAX_COMBO, this.combo + 1);
    this.score += Math.round(enemy.def.score * this.combo * 0.5 * this.enemies.modifierScoreMult);

    this.audio.enemyDeath(enemy.center());
    if (this.mode === 'firefight' && this.kills === FIREFIGHT.killTarget) {
      this.fechaEm = MORTE.pula;
      this.audio.lenta();
      this.ritmo.frear(LENTA.ultimo);
    }

    const stats = this.player.stats;
    if (stats.lifestealPerKill > 0) this.player.heal(stats.lifestealPerKill);
    if (stats.ammoOnKill > 0) this.player.weapon.refillFraction(stats.ammoOnKill);

    if (Math.random() < enemy.def.dropChance) {
      const roll = Math.random();
      const kind: PickupKind = roll < 0.45 ? 'health' : roll < 0.85 ? 'ammo' : 'armor';
      this.pickups.spawn(kind, enemy.randomDropOffset());
    }
  }

  private onPickup(kind: PickupKind): void {
    switch (kind) {
      case 'health': {
        const healed = this.player.heal(30);
        this.audio.pickup('health');
        if (healed > 0) this.hud.showToast('', `${Math.round(healed)} de vida`);
        break;
      }
      case 'armor':
        this.player.addArmor(50);
        this.audio.pickup('health');
        break;
      case 'ammo': {
        this.audio.pickup('ammo');
        for (const id of WEAPON_ORDER) {
          const w = this.player.weapons.get(id)!;
          if (w.unlocked) w.addAmmo(Math.round(w.def.reserveMax * 0.3));
        }
        break;
      }
      default: {
        // `weapon-<id>`: pegar a arma no chao desbloqueia e ja' troca pra ela.
        const id = kind.slice('weapon-'.length) as WeaponId;
        const w = this.player.weapons.get(id);
        if (!w) break;
        if (!w.unlocked) {
          w.unlocked = true;
          this.player.switchWeapon(id);
          this.hud.showToast(WEAPON_DEFS[id].name, 'Agora ela e\' sua.');
        } else {
          w.addAmmo(Math.round(w.def.reserveMax * 0.4));
        }
        this.audio.pickup('weapon');
        break;
      }
    }
  }

  // ==================================================================
  // entrada durante o jogo
  // ==================================================================

  private handleCombatInput(dt: number): void {
    const player = this.player;

    // --- trocar de arma ---
    // Com uma granada no meio do gesto a mao esta' ocupada.
    if (!this.pendingThrow) {
      if (this.mode === 'comp') {
        // Teclas por CATEGORIA, como em todo tatico: 1 primaria, 2 secundaria,
        // 3 faca, 4 passa pelas granadas que voce tem.
        for (const slot of [1, 2, 3] as const) {
          if (!this.input.wasPressed(`Digit${slot}`)) continue;
          const id = WEAPON_ORDER.find((w) => WEAPON_DEFS[w].compSlot === slot && player.weapons.get(w)!.available);
          if (id) player.switchWeapon(id);
        }
        if (this.input.wasPressed('Digit4')) this.cycleGrenade();
      } else {
        for (const id of WEAPON_ORDER) {
          const slot = WEAPON_DEFS[id].slot;
          if (slot > 0 && this.input.wasPressed(`Digit${slot}`)) player.switchWeapon(id);
        }
      }
      // G larga a carga/arma no competitivo; fora dele, passa pelas granadas.
      if (this.input.wasPressed('KeyG')) {
        if (this.mode === 'comp') this.comp.playerDrop();
        else this.cycleGrenade();
      }
      if (this.input.wasPressed('KeyQ')) player.switchToLast();
      if (this.input.wheelDelta !== 0) player.cycleWeapon(this.input.wheelDelta > 0 ? 1 : -1);
    }
    const weapon = player.weapon;

    // --- mirar ---
    if (this.miraAlterna && this.input.wasMousePressed(2)) this.mirando = !this.mirando;
    player.updateAds(dt, this.miraAlterna ? this.mirando : this.input.isMouseDown(2));

    // Congelado (tempo de compra, armando a carga): nada de atirar.
    if (player.frozen) return;

    // --- faca: esquerdo golpeia, direito estoca ---
    if (weapon.isMelee) {
      const heavy = this.input.isMouseDown(2);
      if ((heavy || this.input.isMouseDown(0)) && weapon.tryFire() === 'fired') {
        if (heavy) weapon.addCooldown(MELEE.heavyCooldown);
        this.meleeStrike(heavy);
      }
      return;
    }

    // --- granada: esquerdo lanca longe, direito rola curto ---
    if (weapon.isGrenade) {
      const lob = this.input.wasMousePressed(2);
      if ((lob || this.input.wasMousePressed(0)) && !this.pendingThrow && this.afterThrow < 0 && weapon.ammoInMag > 0) {
        // O braco vai pra tras antes: sem o atraso, a granada aparecia no ar antes do gesto.
        this.pendingThrow = { weapon, lob, timer: GRENADES.solta };
        this.viewModel.onThrow();
        this.audio.grenadeThrow();
      }
      return;
    }

    // --- recarregar: no R, no clique com o pente vazio, ou sozinha quando ele acaba ---
    const clicou = this.input.wasMousePressed(0);
    if (clicou && weapon.isMagEmpty && !weapon.reloading) this.audio.dryFire();
    if ((this.input.wasPressed('KeyR') || weapon.pedeRecarga || (clicou && weapon.isMagEmpty)) && weapon.startReload()) {
      this.viewModel.onReloadStart(weapon.reloadTime, weapon.isMagEmpty);
    }

    // --- atirar ---
    this.gatilho = clicou ? GATILHO.guarda : this.gatilho - dt;
    if ((this.gatilho > 0 || (weapon.def.automatic && this.input.isMouseDown(0))) && weapon.tryFire() === 'fired') {
      this.gatilho = 0;
      this.fireShot();
    }
  }

  /** Passa pra proxima granada que voce tem. Devolve se havia alguma. */
  private cycleGrenade(): boolean {
    const p = this.player;
    const tem = GRENADE_ORDER.filter((id) => p.weapons.get(id)!.available);
    if (tem.length === 0) return false;
    const i = tem.indexOf(p.currentWeaponId);
    p.switchWeapon(tem[(i + 1) % tem.length]!);
    return true;
  }

  /** O gesto de lancar: solta a granada no tempo certo e depois troca a mao. */
  private updateThrow(dt: number): void {
    const t = this.pendingThrow;
    if (t) {
      t.timer -= dt;
      if (t.timer <= 0) {
        this.pendingThrow = null;
        if (this.player.alive && this.player.weapon === t.weapon) this.releaseGrenade(t.weapon, t.lob);
        this.afterThrow = GRENADES.recover;
      }
    }
    if (this.afterThrow >= 0) {
      this.afterThrow -= dt;
      if (this.afterThrow < 0) {
        const w = this.player.weapon;
        if (w.isGrenade && w.ammoInMag <= 0) {
          if (!this.cycleGrenade()) this.player.switchToLast();
        } else {
          this.viewModel.redraw();
        }
      }
    }
  }

  /** Em que ponto do gesto de arremessar o braco esta' (ver `PoseDaFigura.lance`). */
  private get lance(): number {
    return this.pendingThrow ? 1 - (1 - LANCE_ARMADO) * (this.pendingThrow.timer / GRENADES.solta)
      : this.afterThrow > 0 ? 2 - this.afterThrow / GRENADES.recover : 0;
  }

  private releaseGrenade(w: Weapon, lob: boolean): void {
    const p = this.player;
    const fwd = p.forward(_throwVel);
    _camRight.set(1, 0, 0).applyQuaternion(p.camera.quaternion);
    _throwAt.copy(p.eyePosition).addScaledVector(fwd, 0.35).addScaledVector(_camRight, 0.12);
    // Colado na parede, o ponto de saida cairia do outro lado dela.
    if (!this.level.hasLineOfSight(p.eyePosition, _throwAt)) _throwAt.copy(p.eyePosition);
    fwd.multiplyScalar(lob ? GRENADES.lobSpeed : GRENADES.throwSpeed);
    fwd.y += lob ? GRENADES.lobLift : GRENADES.throwLift;
    fwd.addScaledVector(p.velocity, GRENADES.inherit);
    if (this.mode === 'comp') this.comp.playerThrow(w.def.id, _throwAt, fwd);
    else this.grenades.throw(w.def.id, _throwAt, fwd, { id: 0, team: null });
    // No campo de tiro a granada nao acaba: o proposito e' treinar o lance.
    if (this.mode !== 'range') w.ammoInMag--;
  }

  /** Golpe de faca: alcance curto, sem clarao nem capsula. */
  private meleeStrike(heavy: boolean): void {
    const player = this.player;
    const weapon = player.weapon;
    this.viewModel.onMelee(heavy);
    this.audio.knifeSwing(heavy);
    if (this.mode === 'comp') this.combat.setAgents(this.comp.agents, this.comp.playerTeam);
    const scale = heavy ? MELEE.heavyMult : 1;
    const report = this.combat.fire(player, weapon, player.eyePosition, scale);
    if (this.mode === 'comp') this.comp.playerShot(weapon, report.chumbos, heavy);
    let carne = false;
    let matou = report.kills.length > 0;
    for (const hit of report.agentHits) {
      const r = this.comp.playerHit(hit, weapon, scale);
      if (r.damage <= 0 && !r.killed) continue;
      this.markers.showDamage(hit.point, r.damage, false, r.killed);
      carne = true;
      matou ||= r.killed;
    }
    for (const hit of report.hits) {
      this.markers.showDamage(hit.point, hit.damage, hit.headshot, hit.killed);
      if (!hit.killed) this.markers.trackEnemy(hit.enemy);
      carne = true;
    }
    if (carne) {
      this.hud.showHitmarker(matou, false);
      this.audio.knifeHit(true, player.eyePosition);
      this.effects.addShake(heavy ? 0.14 : 0.07);
    } else if (report.surfaceHits > 0) {
      this.audio.knifeHit(false, report.surfacePoints[0]);
    }
    for (const enemy of report.kills) {
      this.enemies.killEnemy(enemy);
      this.anunciarAbate(enemy.def.name, weapon.def.id, false);
    }
  }

  /** Abate fora do competitivo: feed, medalha e som. A sequencia e' a do combo. */
  private anunciarAbate(vitima: string, arma: WeaponId, cabeca: boolean): void {
    this.hud.feed({ quem: this.screens.save.perfil.nome, arma, cabeca, vitima, eu: true });
    const sequencia = Math.max(1, this.combo - 1);
    this.hud.showKill({ vitima, arma, cabeca, sequencia });
    this.audio.abate(sequencia, cabeca);
  }

  /**
   * Onde um ponto da arma na tela cai NO MUNDO, a `longe` metros do olho.
   *
   * A arma e' desenhada noutra cena, com camera e FOV proprios, entao aplicar a
   * matriz da camera do mundo no ponto local erra o alvo: o clarao sai solto no ar,
   * longe do cano que voce ve'. O jeito certo e' passar pela TELA — projetar na
   * camera da arma e desprojetar na do mundo.
   */
  private noMundo(ponto: THREE.Vector3, longe: number, fora: THREE.Vector3): THREE.Vector3 {
    const { camera } = this.player;
    const ndc = ponto.project(this.viewCamera);
    return fora.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(longe).add(camera.position);
  }

  /** A arma na tela dispara: coice, e o clarao que ilumina o mundo. Devolve a boca do cano. */
  private tiroNaTela(weapon: Weapon, golpe = false): THREE.Vector3 {
    this.viewModel.group.updateMatrixWorld(true);
    const boca = this.noMundo(this.viewModel.muzzleWorldPosition, MUZZLE_WORLD_DISTANCE, _muzzle);
    if (golpe) { this.viewModel.onMelee(false); return boca; }
    this.effects.muzzleBlast(boca, this.player.camera.getWorldDirection(_rumo), weapon.def.muzzleScale);
    this.viewModel.onFire(weapon.def.kickback, 60 / weapon.def.rpm);
    return boca;
  }

  private fireShot(): void {
    const player = this.player;
    const weapon = player.weapon;

    const muzzleWorld = this.tiroNaTela(weapon);

    if (this.mode === 'comp') this.combat.setAgents(this.comp.agents, this.comp.playerTeam);
    const report = this.combat.fire(player, weapon, muzzleWorld);
    if (this.mode === 'comp') this.comp.playerShot(weapon, report.chumbos);

    if (this.mode === 'range') {
      this.range.noteShot(weapon.def.pellets);
      for (const p of report.surfacePoints) this.range.notePatternHit(p);
      // Reserva sempre cheia: trocar de arma pra testar nao pode esbarrar em
      // ficar sem bala.
      if (!weapon.hasInfiniteReserve) weapon.reserve = weapon.def.reserveMax;
    }

    this.shotsFired++;
    if (report.anyHit) this.shotsHit++;

    // A capsula sai na hora dela (`onCapsula`), e o som da bala na parede vem de la' (`onImpact`).
    this.audio.shot(weapon.def.id);
    // Mirar segura a arma: o mesmo padrao, com menos amplitude.
    const kick = weapon.recoilStep();
    const adsDamp = 1 - player.adsAmount * 0.35;
    player.addRecoil(kick.pitch * adsDamp, kick.yaw * adsDamp);
    this.viewModel.onRecoilSide(kick.yaw);
    this.effects.addShake(weapon.def.shakeAmount * 0.06);

    for (const hit of report.hits) {
      this.markers.showDamage(hit.point, hit.damage, hit.headshot, hit.killed);
      if (!hit.killed) this.markers.trackEnemy(hit.enemy);
    }

    // Agentes do competitivo: o dano e' decidido la' (regiao, colete,
    // capacete); aqui so' o retorno visual.
    let agentKill = false;
    for (const hit of report.agentHits) {
      const r = this.comp.playerHit(hit, weapon);
      if (r.damage <= 0 && !r.killed) continue;
      this.markers.showDamage(hit.point, r.damage, r.head, r.killed);
      agentKill ||= r.killed;
    }

    if (report.anyHit) {
      const killed = report.kills.length > 0 || agentKill;
      const head = report.headshots > 0;
      this.hud.showHitmarker(killed, head);
      this.audio.hitmarker(head);
      this.audio.hitFlesh(head, report.hits[0]?.point);
      if (head) this.score += 50;
    }

    for (const enemy of report.kills) {
      this.enemies.killEnemy(enemy);
      this.anunciarAbate(enemy.def.name, weapon.def.id, report.headshots > 0);
    }
  }

  // ==================================================================
  // loop
  // ==================================================================

  private loop = (now: number): void => {
    requestAnimationFrame(this.loop);
    this.quadro(now, true);
  };

  /** `desenha`: falso com a aba escondida, quando so' a partida dos outros importa. */
  private quadro(now: number, desenha: boolean): void {
    // Clamp de dt: voltar de uma aba em segundo plano nao pode teleportar todo mundo.
    // O medidor guarda o valor CRU: com o clamp, um frame de 200ms apareceria
    // como 50 e o F3 mentiria justamente quando importa.
    const cru = (now - this.lastTime) / 1000;
    this.lastFrameDt = cru;
    this.level.animar(now / 1000);
    let dt = Math.min(cru, 1 / 20);
    this.lastTime = now;

    this.online?.passo();
    if (this.online?.dentro) this.passoOnline(Math.min(Math.max(cru, 0), 0.5));
    else if (this.state === 'upgrading') {
      // As mesmas teclas de trocar de arma escolhem a carta — o dedo ja' esta' la'.
      for (let i = 0; i < 3; i++) {
        if (this.input.wasPressed(`Digit${i + 1}`)) { this.screens.pickUpgradeByIndex(i); break; }
      }
    } else if (this.state === 'playing' || this.state === 'dead') {
      dt *= this.ritmo.passo(cru);
      if (this.apressado) this.acelerar(dt); else this.update(dt);
    } else if (this.state === 'menu') {
      this.vitrine.update(dt);
    }
    this.soar(clamp(cru, 0, 0.25));
    if (desenha) this.render();
    this.input.endFrame();
  }

  /**
   * Com mais gente o tempo e' de verdade: quadro que atrasou se recupera em passos curtos, em vez
   * de encolher. Encolhendo, a rodada de quem tem a maquina mais fraca ficava pra tras da dos outros.
   */
  private passoOnline(dt: number): void {
    const { online } = this;
    if (!online || dt <= 0) return;
    online.antes(dt);
    const passos = Math.ceil(dt * 30);
    for (let i = 0; i < passos && online.dentro && this.state === 'playing'; i++) {
      this.update(dt / passos);
      if (i < passos - 1) this.input.endFrame();
    }
    online.depois();
  }

  private get apressado(): boolean { return this.mode === 'comp' && this.state === 'playing' && this.comp.apressado; }

  /**
   * Fora da rodada, com pressa: varios passos curtos no mesmo quadro, porque um comprido mudaria
   * a fisica e a pontaria dos bots. Numa maquina fraca ele acelera o que der.
   */
  private acelerar(dt: number): void {
    const passos = Math.ceil(dt * COMP.pressa * 60);
    const limite = performance.now() + 12;
    for (let i = 0; i < passos && (i === 0 || this.apressado) && performance.now() < limite; i++) {
      this.update(dt * COMP.pressa / passos);
      // As teclas deste quadro ja' foram lidas: sem isto, cada uma valeria varias vezes.
      this.input.endFrame();
    }
  }

  /** O que o som precisa a cada quadro: onde esta' o ouvido, que lugar e' esse, e como voce esta'. */
  private soar(dt: number): void {
    const { player, audio } = this;
    const menu = this.state === 'menu';
    const { position: p, quaternion: q } = menu ? this.vitrine.camera : player.camera;
    audio.setListener(p, _listenerFwd.set(0, 0, -1).applyQuaternion(q), _listenerUp.set(0, 1, 0).applyQuaternion(q));
    const de = this.mode === 'comp' ? this.comp.playerSpectating : null;
    const vida = de ? de.health / 100 : player.health / player.maxHealth;
    if (!menu && (this.mode === 'waves' || this.mode === 'firefight')) {
      // O cerco: quantos ainda faltam cair, quantos ja' chegaram perto, e quanto voce aguenta.
      let perto = 0;
      for (const e of this.enemies.enemies) if (e.isAlive && e.position.distanceToSquared(player.position) < 200) perto++;
      const vivos = this.enemies.aliveCount;
      audio.tensao(vivos === 0 ? 0.05 : 0.2 + Math.min(vivos, 10) * 0.035 + Math.min(perto, 5) * 0.09 + (1 - clamp(vida, 0, 1)) * 0.3);
    }
    audio.quadro(dt, {
      escala: this.ritmo.escala, pressa: this.apressado, fechado: this.level.fechado(p.x, p.z), vida: player.alive || de ? vida : 0, estaleiro: this.level.isTactical,
    });
  }

  private update(dt: number): void {
    const player = this.player;

    if (this.state === 'playing') {
      if (this.input.wasPressed('Escape')) {
        // Com a loja aberta, Esc fecha a loja — nao pausa o jogo por baixo dela.
        if (this.compHud.buyOpen) this.comp.closeBuy();
        else { this.pause(); return; }
      }
      if (this.input.wasPressed('KeyF')) this.toggleFullscreen();
      if (this.input.wasPressed('F3')) this.perf.toggle();

      _olhava.set(player.yaw, player.pitch);
      // No competitivo morto continua 'playing' (assistindo); a loja aberta
      // tambem segura a mira e o gatilho.
      if (player.alive && !this.compHud.buyOpen) {
        player.updateLook(this.input, dt);
        this.handleCombatInput(dt);
      } else {
        player.updateAds(dt, false);
        this.gatilho = 0;
        this.mirando = false;
      }
      // O arrasto da arma sai do ANGULO que a mira girou, e nao dos pontos do mouse: com
      // eles, baixar a sensibilidade deixava a arma mais mole no mesmo giro.
      this.arrasta.set(angleDiff(player.yaw, _olhava.x), _olhava.y - player.pitch).multiplyScalar(ARRASTO);
      player.updateMovement(this.input, dt);
      this.updateThrow(dt);

      for (const w of player.weapons.values()) if (w !== player.weapon) w.descansar(dt);
      player.weapon.update(dt);

      // combo esfria se voce parar de matar
      if (this.comboTimer > 0) {
        this.comboTimer -= dt;
        if (this.comboTimer <= 0) this.combo = 1;
      }

      if (this.mode === 'comp') {
        let digito = -1;
        for (let i = 0; i <= 9; i++) if (this.input.wasPressed(`Digit${i}`)) digito = i;
        this.comp.update(dt, {
          use: this.input.isDown('KeyE'),
          buy: this.input.wasPressed('KeyB'),
          score: this.input.isDown('Tab'),
          click: this.input.wasMousePressed(0),
          digito,
          rapida: this.input.wasPressed('KeyR'),
          pronto: this.input.wasPressed('Enter') || this.input.wasPressed('NumpadEnter'),
          acelera: this.input.wasPressed('Space'),
        });
        // A partida pode ter acabado dentro do update.
        if (this.state !== 'playing') return;
      }
    } else {
      // morto: o mundo continua rodando, a camera cai
      player.updateMovement(this.input, dt);
      this.deathTimer += dt;
      // No confronto morrer nao encerra nada: custa um ponto pro outro lado e
      // voce volta. Quem termina a partida e' o placar ou o relogio.
      if (this.mode === 'firefight') {
        if (this.deathTimer > FIREFIGHT.respawnDelay) {
          // Caiu junto com o ultimo abate: a partida ja' esta' ganha.
          if (this.kills >= FIREFIGHT.killTarget) { this.finishRun(); return; }
          this.respawnIntoFight();
        }
      } else if (this.deathTimer > MORTE.fim) {
        this.finishRun();
        return;
      }
    }

    // Melhoria agendada: so' anda com o jogador vivo e em jogo. Morrer no
    // intervalo cancela — abrir a escolha de melhoria por cima da tela de morte
    // seria as duas ao mesmo tempo.
    if (this.upgradeTimer >= 0) {
      if (this.state !== 'playing' || !player.alive) {
        this.upgradeTimer = -1;
      } else {
        this.upgradeTimer -= dt;
        if (this.upgradeTimer <= 0) {
          this.upgradeTimer = -1;
          this.offerUpgrades(this.upgradeWave);
        }
      }
    }

    if (this.mode === 'firefight' && this.state === 'playing') {
      this.roundTime = Math.max(0, this.roundTime - dt);
      this.fechaEm -= dt;
      if ((this.kills >= FIREFIGHT.killTarget && this.fechaEm <= 0) || this.roundTime <= 0) {
        this.finishRun();
        return;
      }
    }

    // ---- mundo ----
    if (this.mode === 'range') {
      this.range.update(dt);
      // L limpa os buracos da parede: da' pra repetir o teste de padrao limpo.
      if (this.input.wasPressed('KeyL')) {
        this.range.clearPattern();
        this.effects.clearDecals();
        this.hud.showToast('', 'Parede limpa');
      }
    } else if (this.mode !== 'comp') {
      this.enemies.update(dt, player.position, player.alive);
    }

    _playerBox.setFromFootprint(
      player.position.x, player.position.y, player.position.z,
      // Agachado atras do caixote, a bala que passa por cima dele passa por cima de voce.
      PLAYER.radius, player.alive ? player.bodyHeight : 0.5,
    );
    for (const hit of this.projectiles.update(dt, this.level.colliders, _playerBox)) {
      if (hit.hitPlayer) player.takeDamage(hit.damage, hit.position);
      else this.effects.impact(hit.position, hit.normal, hit.dir, hit.caixa);
    }

    for (const kind of this.pickups.update(dt, player.position)) this.onPickup(kind);

    this.effects.update(dt, player.camera);
    this.grenades.update(dt, player.camera);
    player.updateCamera(dt, this.effects.shakeOffset);
    this.corpo.update(dt, player, this.meuTime, this.lance, this.level.paraCorpo);
    // Morto, a camera recua pra mostrar a queda; no competitivo ela vai depois pro
    // olho do aliado que voce assiste.
    const assistido = this.mode === 'comp' ? this.comp.playerSpectating : null;
    if (!player.alive) {
      const baque = this.corpo.onde(_corpo);
      if (baque > 3) this.audio.corpoNoChao(_corpo, clamp(baque / 8, 0.35, 1));
    }
    this.filmarQueda(dt, assistido);
    this.compHud.prenderMorte(this.camMorte.algozNaTela(player.camera));
    this.markers.update(dt, player.camera);
    if (this.mode === 'comp') {
      this.minimap.update(this.comp.lugarNaTela, assistido ? assistido.yaw : player.yaw, [], [], this.comp.radarDots());
    } else {
      this.minimap.update(player.position, player.yaw, this.enemies.enemies, this.pickups.positions);
    }
    this.compass.update(assistido ? assistido.yaw : player.yaw);

    // A luneta so' entra depois de metade da mirada, pra transicao nao piscar.
    const scoped = player.weapon.def.scoped && player.adsAmount > 0.55;
    this.hud.setScope(scoped);

    this.moverArma(dt, assistido, scoped);
    this.iluminarArma(dt);

    this.updateHud(dt);
  }

  /**
   * Quem caiu: a camera recua pra mostrar a queda e, no competitivo, passa pro olho do aliado
   * assistido. Quando cai o ultimo, ela fica no corpo DELE e depois na carga armada: voltar
   * pro olho de quem ja' tinha morrido era uma cena parada, como se ele estivesse de pe'.
   */
  private filmarQueda(dt: number, assistido: Bot | null): void {
    const { player, camMorte } = this;
    const { camera } = player;
    if (player.alive || assistido) {
      this.filmando = null;
      if (camMorte.ativa) {
        camMorte.parar();
        camera.fov = player.baseFov;
        camera.updateProjectionMatrix();
      }
      assistido?.verPelosOlhos(camera);
      return;
    }
    const corpo = this.mode === 'comp' ? this.comp.corpoNaTela : null;
    const carga = this.mode === 'comp' ? this.comp.cargaNaTela : null;
    const alvo = corpo ?? carga;
    if (alvo && alvo !== this.filmando) {
      corpo?.verPelosOlhos(camera);
      camMorte.comecar(camera, corpo ? corpo.position : carga!, null, null, this.level, !corpo);
    }
    this.filmando = alvo;
    if (corpo) corpo.ondeCaiu(_corpo); else if (carga) _corpo.copy(carga);
    camMorte.update(dt, camera, _corpo, this.effects.shakeOffset, this.level);
  }

  /** A arma na tela: a sua, ou a do aliado que voce assiste, com os gestos dele. */
  private moverArma(dt: number, de: Bot | null, scoped: boolean): void {
    const { player, viewModel } = this;
    const { weapon: w, velocity: v } = de ?? player;
    viewModel.setWeapon(w.def.id);
    if (de && w.reloading && !this.recarregava) viewModel.onReloadStart(w.reloadTime, w.isMagEmpty);
    this.recarregava = w.reloading;
    let { x: dx, y: dy } = this.arrasta;
    if (de) {
      dx = clamp(angleDiff(de.yaw, this.olhava.x) * ARRASTO, -60, 60);
      dy = clamp((this.olhava.y - de.pitch) * ARRASTO, -60, 60);
      this.olhava.set(de.yaw, de.pitch);
    }
    viewModel.update(dt, {
      scopedOut: !de && scoped,
      moveSpeed01: clamp(Math.hypot(v.x, v.z) / PLAYER.speedSprint, 0, 1),
      grounded: de !== null || player.grounded,
      adsAmount: de ? 0 : player.adsAmount,
      lookDX: dx,
      lookDY: dy,
      reloadProgress: w.reloadProgress,
      reloading: w.reloading,
      vazia: w.isMagEmpty,
    });
  }

  /** A arma na mao recebe a luz de onde o jogador esta': sol tapado por parede, tapado nela. */
  private iluminarArma(dt: number): void {
    const camera = this.player.camera;
    iluminarMao(camera.position.x, camera.position.z, camera.quaternion);
    _sol.copy(SUN_DIR).multiplyScalar(90).add(camera.position);
    const alvo = this.level.hasLineOfSight(camera.position, _sol) ? SOL.forca : 0;
    this.armaKey.intensity = damp(this.armaKey.intensity, alvo, 14, dt);
    // A manga e' da cor do time; fora do competitivo, a da Guarda.
    this.viewModel.vestir(this.mode === 'comp' ? UNIFORMES[this.comp.playerTeam] : UNIFORMES.def);
  }

  private updateHud(dt: number): void {
    const player = this.player;
    const weapon = player.weapon;

    this.hud.update(dt);
    this.compHud.update(dt);
    // Assistindo um aliado, o painel mostra a vida e a arma DELE.
    const assistido = this.mode === 'comp' ? this.comp.playerSpectating : null;
    const eq = this.mode === 'comp' ? this.comp.equipamento : null;
    if (assistido) {
      const w = assistido.weapon;
      this.hud.setHealth(Math.max(0, assistido.health), assistido.armor, 100, eq?.helmet, eq?.kit, eq?.carga);
      this.hud.setAmmo(w.ammoInMag, w.reserve, w.hasInfiniteReserve, w.def.name, false, w.magSize, w.def.id);
    } else {
      this.hud.setHealth(player.health, player.armor, player.maxHealth, eq?.helmet, eq?.kit, eq?.carga);
      this.hud.setAmmo(
        weapon.ammoInMag, weapon.reserve, weapon.hasInfiniteReserve,
        weapon.def.name, weapon.canReload, weapon.magSize, weapon.def.id,
      );
    }
    // Vida no fim tinge a borda da tela; morto, o mundo perde a cor.
    const vida = assistido ? assistido.health / 100 : player.health / player.maxHealth;
    const vivo = player.alive || !!assistido;
    this.hud.root.classList.toggle('caido', !vivo);
    this.pos.perigo = damp(this.pos.perigo, vivo ? clamp(1 - vida / 0.35, 0, 1) : 0, 6, dt);
    // Vigiando a carga a cor volta: e' ela que ainda pode ganhar a rodada.
    const vigia = this.mode === 'comp' && !!this.comp.cargaNaTela;
    this.pos.apagado = damp(this.pos.apagado, vivo || vigia ? 0 : 1, 3, dt);

    // So' o topo da tela muda entre os modos (quem escolhe e' o CSS, por
    // `data-modo`). Mira, giro de borda e lista de armas valem em todos.
    if (this.mode === 'firefight') {
      const m = Math.floor(this.roundTime / 60);
      const seg = Math.floor(this.roundTime % 60);
      this.hud.setTeamScore(this.kills, this.enemyScore, `${m}:${String(seg).padStart(2, '0')}`);
    } else if (this.mode === 'range') {
      this.hud.setRangeStats(this.range.stats);
    } else if (this.mode === 'waves') {
      this.hud.setWave(
        Math.max(1, this.enemies.waveIndex), this.enemies.remainingInWave,
        this.enemies.modifierLabel,
      );
    }
    if (this.mode === 'waves' || this.mode === 'firefight') this.hud.setScore(this.score, this.kills, this.combo);

    this.hud.setEdgeTurn(player.edgeTurnX, player.edgeTurnY);
    const { weapon: naTela, spreadContext, weapons } = assistido ?? player;
    this.hud.setCrosshairSpread(naTela.currentSpread(spreadContext, TACTICAL.spread), assistido ? 0 : player.adsAmount, player.camera.fov);
    this.hud.setWeaponSlots(this.armasNaMao(weapons), naTela.def.id);
  }

  /**
   * O que a lista do canto mostra, com a tecla de cada um. As teclas mudam com o
   * modo: no competitivo sao por categoria (1 principal, 2 pistola, 3 faca, 4
   * granadas); nos outros, cada arma tem o numero dela e as granadas ficam no G.
   */
  private armasNaMao(weapons: ReadonlyMap<WeaponId, Weapon>): Slot[] {
    const comp = this.mode === 'comp';
    // `available`, nao `unlocked`: granada sem carga nao e' arma na mao.
    const tem = WEAPON_ORDER.filter((id) => weapons.get(id)!.available);
    const itens = tem.map((id): Slot => {
      const def = WEAPON_DEFS[id];
      if (def.kind === 'grenade') return { id, tecla: comp ? '4' : 'G', qtd: weapons.get(id)!.ammoInMag };
      return { id, tecla: String(comp ? def.compSlot : def.slot) };
    });
    return itens.sort((a, b) => Number(a.qtd !== undefined) - Number(b.qtd !== undefined) || a.tecla.localeCompare(b.tecla));
  }

  private render(): void {
    // Os numeros do quadro que passou, somando todos os passes (sombra, mundo,
    // arma e tela): o `Pos` desliga a limpeza automatica do `info`.
    const vista = this.pos.alvo.viewport;
    this.perf.sample(this.lastFrameDt, this.renderer.info, vista.z, vista.w);

    this.renderer.info.reset();
    if (this.autoResolution && this.state === 'playing' && this.fluidez.quadro(this.lastFrameDt)) {
      this.pos.escala = this.fluidez.escala;
    }

    if (this.state === 'menu') {
      this.pos.perigo = this.pos.apagado = 0;
      this.pos.desenhar({ cena: this.scene, camera: this.vitrine.camera }, null);
      return;
    }

    // O sol do mundo, levado pro espaco da camera: a cena da arma vive ali, com
    // a camera na origem olhando pra -Z. Vira a cabeca e a arma reage junto.
    _giro.copy(this.player.camera.quaternion).invert();
    _sol.copy(SUN_DIR).applyQuaternion(_giro);
    this.armaKey.position.copy(this.armaKey.target.position).addScaledVector(_sol, 1.2);
    // O reflexo tambem fica parado no mundo: girou a cabeca, o ceu corre no metal.
    this.viewScene.environmentRotation.setFromQuaternion(_giro);

    // A arma vai depois, com o depth buffer limpo: sempre por cima do mundo.
    // Morto no competitivo o estado segue 'playing' (assistindo): sem arma.
    const comArma = this.state === 'playing' && (this.player.alive || this.comp.playerSpectating !== null);
    this.pos.desenhar(
      { cena: this.scene, camera: this.player.camera },
      comArma ? { cena: this.viewScene, camera: this.viewCamera } : null,
      this.grenades.nuvens(),
    );
  }

  private onResize = (): void => {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    // `applyResolution`, e nao o `devicePixelRatio` cru: entrar em tela cheia
    // passa por aqui, e jogava fora a resolucao escolhida nos ajustes.
    this.applyResolution();
    this.player.onResize();
    this.vitrine.onResize();
    this.minimap.onResize();
    this.compass.onResize();
    this.viewCamera.aspect = window.innerWidth / window.innerHeight;
    this.viewCamera.updateProjectionMatrix();
  };

  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.input.dispose();
    this.level.dispose();
    this.effects.dispose();
    this.projectiles.dispose();
    this.pickups.dispose();
    this.viewModel.dispose();
    this.range.dispose();
    this.grenades.dispose();
    disposeBotGeometries();
    descartarCorposDeInimigo();
    descartarArmasDeFora();
    disposeBotBodies();
    for (const e of this.warmupKeepAlive) e.dispose();
    disposeEnemyGeometries();
    this.envMap.dispose();
    this.pos.dispose();
    this.renderer.dispose();
  }
}

