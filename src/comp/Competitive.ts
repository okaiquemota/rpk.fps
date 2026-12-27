import * as THREE from 'three';
import { BOTS, COMP, ECONOMY, GRENADES, MELEE, MORTE, PLAYER, TOMBO, type BotLevel, type LENTA } from '../config';
import { clamp, pick, randRange } from '../core/math';
import type { AudioManager } from '../core/Audio';
import type { Effects } from '../fx/Effects';
import { Solta } from '../fx/largadas';
import { Carga } from './Carga';
import { golpeDeExplosao, golpeDeTiro, type Golpe } from './Boneco';
import type { CorpoDoJogador } from '../player/CorpoDoJogador';
import type { Player } from '../player/Player';
import type { Level } from '../world/Level';
import type { SiteName, TacticalMap } from '../world/TacticalMap';
import type { Weapon } from '../weapons/Weapon';
import { GRENADE_ORDER, WEAPON_DEFS, WEAPON_ORDER, type WeaponDef, type WeaponId } from '../weapons/WeaponDefs';
import type { AgentHit, Chumbo } from '../weapons/Combat';
import { armaDeFora } from '../weapons/armasDeFora';
import { angleDiff, Bot, pontoDeAparicao, type BotSkill, type BotWorld } from './Bot';
import type { GrenadeKind, GrenadeOwner, GrenadeSystem } from './Grenades';
import { HOLDS, REGIAO_SITE, RETOMADA, ROTAS, ROTAS_DO_SITE, Terreno, UTIL_DEFESA, type Cell, type Lance } from './plano';
import { corpoSemOssos, Silhueta } from './silhueta';
import { otherTeam, tacticalDamage, type Agent, type HitGroup, type Team } from './types';
import { precoNaLoja, type BuyItem, type BuyState, type CompHUD, type Dica, type Vivo } from '../ui/CompHUD';
import type { HUD } from '../ui/HUD';
import type { RadarDot } from '../ui/Minimap';
import type { ComoAcabou, DadosDoPlacar, RodadaJogada, ScoreRow } from '../ui/Placar';
import { ICONE } from '../ui/icones';
import { frase } from '../ui/texto';
import { GRUPOS, noFio, v3, volta, type Acontecimento, type ChumboNoFio, type Pedido, type V3 } from '../rede/conversa';
import { MARCA, numeroDaArma, type Pose, type Relogios, type Remoto } from '../rede/retrato';

// ---------------------------------------------------------------------------
// Quem joga
// ---------------------------------------------------------------------------

interface Fighter {
  id: number;
  name: string;
  team: Team;
  /** O corpo dele em cena. So' voce nao tem: o seu e' o `Player`. */
  bot: Bot | null;
  /** Gente, aqui ou longe. Sem isto, quem joga por ele e' a cabeca dos bots. */
  humano: boolean;
  money: number;
  kills: number;
  deaths: number;
  assists: number;
  /** Dano causado na partida inteira, pra media por rodada do placar. */
  dano: number;
  cabecas: number;
  /** Rodadas em que foi o destaque. */
  mvps: number;
  armou: number;
  desarmou: number;
  /** So' desta rodada: quem decide o destaque sao estes dois. */
  abatesRodada: number;
  danoRodada: number;
  /** Dano levado nesta rodada, por atacante — vira assistencia. */
  dmgFrom: Map<number, number>;
  /** Morreu nesta rodada: na proxima comeca so' com a pistola. */
  diedThisRound: boolean;

  // ---- so' com gente de longe ----
  /** Ida e volta ate' ele, em milesimos. */
  ping: number;
  /** Numa visita: a arma principal dele, que so' quem criou a sala sabe. */
  arma: WeaponId | null;
  /** Conferencia dos tiros dele: quando foi o ultimo, quantos cabem agora, e com que arma ele caiu. */
  atirou: number;
  folego: number;
  caiu: { quando: number; arma: WeaponId };
}

/** O que alguem carrega: o jogador e o bot guardam do mesmo jeito. */
interface Bolsa { readonly weapons: ReadonlyMap<WeaponId, Weapon>; armor: number; helmet: boolean; kit: boolean }

/** Um dos dez lugares da partida. De 0 a 4 ficam no time que comeca atacando. */
export interface Assento { id: number; nome: string; time: Team; humano: boolean }

/** A partida com gente de longe (`Online`). Sem ela, o competitivo e' so' seu, contra bots. */
export interface RedeDaPartida {
  /** Esta pagina so' mostra: quem decide e' a de quem criou a sala. */
  readonly espelho: boolean;
  /** De onde vem o corpo do assento `id`. `null`: dos bots daqui. */
  remoto(id: number): Remoto | null;
  /** Aconteceu isto. Pra todo mundo, so' pra um, ou pra todos menos um. */
  conta(a: Acontecimento, so?: number, menos?: number): void;
  /** Numa visita: pede isto a quem criou a sala. */
  pede(p: Pedido): void;
  /** Vai comecar uma rodada: e' a hora de quem chegou sentar no lugar de um bot. */
  antesDaRodada(): void;
  /** Numa visita: a hora que a tela mostra, no relogio de quem criou a sala. */
  readonly hora: number;
  /** Em quem criou a sala: onde alguem estava quando a tela de uma visita mostrava `hora`. */
  ondeEstava(id: number, hora: number): THREE.Vector3 | null;
  /** E quanto tempo (s) um recado de `id` leva pra chegar. */
  viagem(id: number): number;
}

/** O jogador visto pelos bots. A cabeca dele fica no olho da camera: quem ve' e' visto. */
class PlayerAgent implements Agent {
  id = 0;
  readonly silhueta = new Silhueta((s) => corpoSemOssos(s, this.p.position, this.p.yaw, this.p.bodyHeight));
  team: Team = 'atk';
  inMatch = false;
  constructor(private p: Player, public name: string) {}
  get alive(): boolean { return this.inMatch && this.p.alive; }
  get position(): THREE.Vector3 { return this.p.position; }
  get velocity(): THREE.Vector3 { return this.p.velocity; }
  get height(): number { return this.p.bodyHeight; }
  eye(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.p.position.x, this.p.position.y + this.p.eyeHeight, this.p.position.z);
  }
  sync(): void { this.silhueta.mexeu(this.p.position, this.p.bodyHeight); }
}

type Phase = 'idle' | 'freeze' | 'live' | 'planted' | 'end' | 'over';

interface Dropped {
  active: boolean;
  id: WeaponId;
  mesh: THREE.Mesh;
  solta: Solta;
  pos: THREE.Vector3;
  mag: number;
  reserve: number;
}

const NOMES = [
  'Tatu', 'Bigode', 'Caju', 'Zeca', 'Pipoca', 'Coruja', 'Farol', 'Bagre', 'Marreta',
  'Sardinha', 'Cacique', 'Pitoco', 'Graxa', 'Boia', 'Ancora',
];

/** Um nome que ninguem esta' usando (`usados`, em minusculas, passa a ter ele tambem). */
export function nomeDeBot(usados: Set<string>): string {
  const nome = pick(NOMES.filter((n) => !usados.has(n.toLowerCase())));
  usados.add(nome.toLowerCase());
  return nome;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _giro = new THREE.Vector3();
const _escala = new THREE.Vector3();
const _o = new THREE.Vector3();
const _r = new THREE.Vector3();

/** Ate' onde (m) vai a bala dos outros. */
const ALCANCE = 160;
const FASES: readonly Phase[] = ['idle', 'freeze', 'live', 'planted', 'end', 'over'];
const AVISO_DO_LANCE: Record<GrenadeKind, string> = { smoke: 'Fumaca saindo!', flash: 'Flash saindo!', he: 'Granada!' };

const chumboNoFio = (d: { x: number; y: number; z: number }, longe: number, alvo: number, grupo: HitGroup): ChumboNoFio => [
  Math.round(d.x * 1e5) / 1e5, Math.round(d.y * 1e5) / 1e5, Math.round(d.z * 1e5) / 1e5, Math.round(longe * 100) / 100, alvo, GRUPOS.indexOf(grupo),
];

/** O que o jogador esta' apertando neste quadro. */
export interface CompKeys {
  use: boolean;
  buy: boolean;
  score: boolean;
  click: boolean;
  /** Numero apertado neste quadro (0..9), ou -1. So' a loja usa. */
  digito: number;
  /** R com a loja aberta: leva a sugestao inteira. */
  rapida: boolean;
  /** Enter: chega de esperar a compra, ou o intervalo. */
  pronto: boolean;
  /** Espaco, fora da rodada: acelera ate' o fim dela. */
  acelera: boolean;
}

/** Tudo que o competitivo precisa do Game. */
export interface CompHost {
  level: Level;
  player: Player;
  effects: Effects;
  audio: AudioManager;
  grenades: GrenadeSystem;
  ui: CompHUD;
  /** O HUD comum: feed de abates, medalha e nome da regiao saem por ele. */
  hud: HUD;
  /** Fim de partida: o Game mostra a tela final. */
  onMatchEnd(won: boolean, us: number, them: number): void;
  /** Loja aberta solta o mouse; fechada, captura de novo. */
  setPointerFree(free: boolean): void;
  /** O corpo do jogador em cena: e' da mao dele que a arma cai. */
  corpo: CorpoDoJogador;
  /** Em que ponto do gesto de arremessar o jogador esta' (ver `PoseDaFigura.lance`). */
  lance(): number;
  /** O jogador morreu, com este golpe. `algoz` e' quem a camera vai mostrar. */
  jogadorCaiu(golpe: Golpe, algoz: Agent | null): void;
  lenta(motivo: keyof typeof LENTA): void;
  /** O aliado que voce assiste atirou ou golpeou: a arma na tela reage. Devolve a boca do cano. */
  tiroNaTela(weapon: Weapon): THREE.Vector3;
  lanceNaTela(): void;
  /** Tiro ou golpe do jogador acertou: marcador de dano na tela. */
  showDamage(point: THREE.Vector3, damage: number, head: boolean, killed: boolean): void;
}

export interface PlayerHitResult {
  damage: number;
  killed: boolean;
  head: boolean;
}

/**
 * O modo competitivo: rodadas, economia, a carga e a cabeca dos dois times.
 *
 * Cada bot sabe se virar sozinho num tiroteio (`Bot`). O que ele NAO sabe e'
 * pra onde ir: isso e' o plano do time, decidido aqui a cada rodada e
 * revisto algumas vezes por segundo — rota de ataque, quem segura qual area,
 * quando rotacionar, quem busca a carga caida, quem desarma.
 */
export class Competitive implements BotWorld {
  readonly group = new THREE.Group();
  readonly level: Level;
  readonly map: TacticalMap;
  private readonly terreno: Terreno;
  readonly playerAgent: PlayerAgent;
  readonly bots: Bot[] = [];
  private fighters: Fighter[] = [];
  private you!: Fighter;
  /** Os bots que pensam aqui. Corpo de quem joga de longe fica fora: ele ja' tem quem mande nele. */
  private mentes: Bot[] = [];
  private rede: RedeDaPartida | null = null;
  /** Online, a espera so' acaba antes da hora se todo mundo apertar Enter. */
  private readonly prontos = new Set<number>();

  skillLevel: BotLevel = 'normal';
  get skill(): BotSkill { return BOTS.levels[this.skillLevel]; }
  time = 0;

  phase: Phase = 'idle';
  private phaseTime = 0;
  private liveElapsed = 0;
  round = 0;
  us = 0;
  them = 0;
  private lossStreak: Record<Team, number> = { atk: 0, def: 0 };
  private historico: RodadaJogada[] = [];
  /** Quem armou e quem desarmou nesta rodada: sao os primeiros a merecer o destaque. */
  private armouRodada: Fighter | null = null;
  private desarmouRodada: Fighter | null = null;
  /** O relogio do topo congela no fim da rodada, em vez de pular pra 0:00. */
  private relogio = '';
  private brainTimer = 0;
  private plantedThisRound = false;

  // ---- a carga ----
  private bombState: 'carried' | 'dropped' | 'planted' | 'done' = 'carried';
  private carrier: Fighter | null = null;
  private bombPos = new THREE.Vector3();
  private bombSite: SiteName | null = null;
  private bombTimer = 0;
  private beepTimer = 0;
  private defuser: Fighter | null = null;
  private defuseProgress = 0;
  private plantProgress = 0;
  private planter: Fighter | null = null;
  private readonly carga = new Carga();
  private tickTimer = 0;
  /** Cadencia do barulho de armar/desarmar que o outro time ouve. */
  private bombNoiseTimer = 0;
  /** Onde os atacantes guardam a carga armada (ver `postosDeGuarda`). */
  private postos: THREE.Vector3[] = [];
  /** Pra onde cada posto olha (`olharDoPosto`), na mesma ordem de `postos`. */
  private postosOlhar: THREE.Vector3[] = [];

  // ---- plano do time ----
  private atkSite: SiteName = 'A';
  private atkStyle: 'rush' | 'default' | 'split' = 'default';
  private executeAt = 40;
  /** Chamou a entrada: as granadas saem. */
  private executed = false;
  private executouEm = 0;
  /** E o time saiu do esconderijo atras delas. */
  private entrou = false;
  private entrouEm = 0;
  /** Granadas da entrada que faltam sair, por quem vai jogar. */
  private lances = new Map<Bot, Lance[]>();
  /** Quem jogou estilhaco em cima de quem desarmava, e quando: ele espera estourar pra ir. */
  private heNaCarga = { quem: -1, quando: 0 };
  private rotated: Record<SiteName, boolean> = { A: false, B: false };
  /** Granadas ja' dadas nesta rodada, por jogada; e, com o id junto, quem tentou e nao tinha angulo. */
  private utilUsed = new Set<string>();
  /** Estilhaco da defesa em esconderijo conhecido, as cegas. */
  private palpites: { quando: number; onde: THREE.Vector3; chave: string }[] = [];
  /** Regiao -> onde e quando a defesa ouviu ou viu gente ali pela ultima vez. */
  private ouvido = new Map<string, { onde: THREE.Vector3; quando: number }>();
  private contactCount: Record<SiteName, number> = { A: 0, B: 0 };
  private radioTimer = new Map<string, number>();

  // ---- jogador ----
  private spectating: Bot | null = null;
  private deadTimer = 0;
  /** Time caido inteiro: o ultimo que voce assistia, ha' quanto tempo, e se a camera ja' foi pra carga. */
  private ultimo: Bot | null = null;
  private desdeUltimo = 0;
  private naCarga = false;
  private flashAmount = 0;
  private useHeld = 0;
  private buyTimeLeft = 0;

  private dropped: Dropped[] = [];

  constructor(private host: CompHost) {
    this.level = host.level;
    this.map = host.level.tactical;
    this.terreno = new Terreno(this.map, this.level);
    this.playerAgent = new PlayerAgent(host.player, 'Voce');

    for (let i = 1; i <= COMP.teamSize * 2 - 1; i++) {
      const bot = new Bot(i, NOMES[i - 1]!, i < COMP.teamSize ? 'atk' : 'def');
      this.bots.push(bot);
      this.group.add(bot.group);
    }

    this.group.add(this.carga.grupo);

    for (let i = 0; i < 16; i++) {
      const mesh = new THREE.Mesh(armaDeFora('rifle').geo, armaDeFora('rifle').mat);
      mesh.visible = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      this.dropped.push({ active: false, id: 'rifle', mesh, solta: new Solta(mesh), pos: new THREE.Vector3(), mag: 0, reserve: 0 });
    }
    this.group.visible = false;
  }

  // ==================================================================
  // partida
  // ==================================================================

  get active(): boolean { return this.phase !== 'idle'; }
  /** Os bonecos, pro menu posar com eles quando nao ha' partida. */
  get elenco(): readonly Bot[] { return this.bots; }
  get playerTeam(): Team { return this.you.team; }
  get rodadaAgora(): number { return this.round; }
  timeDe(id: number): Team | null { return this.quem(id)?.team ?? null; }
  /** As balas de reserva da arma na sua mao, do jeito que cabe na foto. */
  get reservaNaMao(): number { return noFio(this.host.player.weapon.reserve); }
  get playerSpectating(): Bot | null { return this.spectating; }
  /** Sem mais ninguem de pe' pra assistir, a tela fica no corpo do ultimo ou na carga armada. */
  get corpoNaTela(): Bot | null { return this.naCarga ? null : this.ultimo; }
  get cargaNaTela(): THREE.Vector3 | null { return this.naCarga ? this.bombPos : null; }
  /** Onde esta' o que a tela mostra: o centro do radar e o nome da regiao. */
  get lugarNaTela(): THREE.Vector3 {
    return this.spectating?.position ?? this.cargaNaTela ?? this.ultimo?.position ?? this.host.player.position;
  }
  get buyOpenAllowed(): boolean { return this.canBuyNow(this.you); }
  /** Numeros do jogador pra tela final e pra carreira. */
  get playerStats(): Omit<Fighter, 'bot' | 'dmgFrom'> { return this.you; }
  /** Com gente de longe: o tempo nao para nem corre so' pra voce. */
  get online(): boolean { return this.rede !== null; }
  private get espelho(): boolean { return this.rede?.espelho === true; }

  startMatch(nome = 'Voce'): void {
    const usados = new Set([nome.toLowerCase()]);
    const lado: Team = Math.random() < 0.5 ? 'atk' : 'def';
    // Bot com o seu nome no placar confundiria quem matou quem.
    const assentos = Array.from({ length: COMP.teamSize * 2 }, (_, id): Assento => ({
      id, nome: id === 0 ? nome : nomeDeBot(usados), time: id < COMP.teamSize ? lado : otherTeam(lado), humano: id === 0,
    }));
    this.sentar(assentos, 0, null);
    this.startRound();
  }

  /** Com gente de longe. Quem criou a sala ja' comeca a rodada; as visitas esperam ela contar. */
  startOnline(rede: RedeDaPartida, assentos: readonly Assento[], meu: number, historico: readonly RodadaJogada[] = []): void {
    this.sentar(assentos, meu, rede);
    this.historico = [...historico];
    if (rede.espelho) this.phase = 'freeze'; else this.startRound();
  }

  private sentar(assentos: readonly Assento[], meu: number, rede: RedeDaPartida | null): void {
    this.rede = rede;
    this.group.visible = true;
    this.fighters = assentos.map((a) => {
      const f = this.makeFighter(a.id, a.nome, a.time, a.humano);
      if (a.id === meu) { this.you = f; return f; }
      // O corpo de cada assento e' o mesmo em todas as maquinas; o que sobraria pro seu vai pro 0.
      const bot = f.bot = this.bots[(a.id === 0 ? meu : a.id) - 1]!;
      bot.id = a.id;
      bot.name = a.nome;
      bot.remoto = rede?.remoto(a.id) ?? null;
      bot.setTeam(a.time);
      bot.strip();
      return f;
    });
    this.playerAgent.id = meu;
    this.playerAgent.name = this.you.name;
    this.playerAgent.team = this.you.team;
    this.playerAgent.inMatch = true;
    this.refreshAgentCache();
    this.round = 0;
    this.us = 0;
    this.them = 0;
    this.time = 0;
    this.lossStreak = { atk: 0, def: 0 };
    this.historico = [];
    this.savedArmor = 0;
    this.savedHelmet = false;
    this.savedGrenades = {};
    this.prontos.clear();
    this.host.grenades.espera = rede?.espelho === true;
    this.stripPlayer();
    this.host.ui.reset();
    this.host.ui.show(true);
  }

  stopMatch(): void {
    this.phase = 'idle';
    this.group.visible = false;
    this.playerAgent.inMatch = false;
    for (const b of this.bots) { b.alive = false; b.group.visible = false; }
    this.host.ui.show(false);
    this.host.ui.closeBuy();
    this.host.player.frozen = false;
    this.largarPlateia();
    this.rede = null;
    this.host.grenades.espera = false;
    for (const b of this.bots) b.remoto = null;
    this.refreshAgentCache();
  }

  private makeFighter(id: number, name: string, team: Team, humano: boolean): Fighter {
    return {
      id, name, team, bot: null, humano, money: ECONOMY.start, kills: 0, deaths: 0, assists: 0,
      dano: 0, cabecas: 0, mvps: 0, armou: 0, desarmou: 0, abatesRodada: 0, danoRodada: 0,
      dmgFrom: new Map(), diedThisRound: false,
      ping: 0, arma: null, atirou: 0, folego: 4, caiu: { quando: -99, arma: 'knife' },
    };
  }

  private agentOf(f: Fighter): Agent { return f.bot ?? this.playerAgent; }
  private alive(f: Fighter): boolean { return this.agentOf(f).alive; }
  private fighterOf(a: Agent): Fighter | undefined { return this.quem(a.id); }
  private quem(id: number): Fighter | undefined { return this.fighters.find((f) => f.id === id); }
  private bolsa(f: Fighter): Bolsa { return f.bot ?? this.host.player; }
  private onde(f: Fighter): THREE.Vector3 { return this.agentOf(f).position; }
  /** Gente jogando de longe, vista daqui de quem criou a sala. */
  private deLonge(f: Fighter): boolean { return f.humano && f !== this.you && this.rede !== null && !this.espelho; }

  /** Inventario do jogador volta a pistola e faca (morreu ou trocou de lado). */
  private stripPlayer(): void {
    const p = this.host.player;
    for (const [id, w] of p.weapons) {
      w.unlocked = id === 'pistol' || id === 'knife';
      w.reset();
    }
    p.armor = 0;
    p.helmet = false;
    p.kit = false;
  }

  // ==================================================================
  // rodada
  // ==================================================================

  private startRound(): void {
    this.rede?.antesDaRodada();
    this.round++;
    this.zerarRodada();

    const atk = this.fighters.filter((f) => f.team === 'atk');
    const def = this.fighters.filter((f) => f.team === 'def');
    const spA = [...this.map.attackSpawns].sort(() => Math.random() - 0.5);
    const spD = [...this.map.defendSpawns].sort(() => Math.random() - 0.5);
    const lugares: { id: number; time: Team; x: number; z: number; yaw: number }[] = [];
    const place = (f: Fighter, at: THREE.Vector3, goal: THREE.Vector3): void => {
      // Olha pra onde o CAMINHO vai, nao em linha reta pro objetivo: em linha
      // reta, metade dos pontos de nascimento comecava de cara pra parede.
      const facing = this.lookAlongPath(at, goal, 8);
      const yaw = Math.atan2(-(facing.x - at.x), -(facing.z - at.z));
      this.nascer(f, at, yaw);
      lugares.push({ id: f.id, time: f.team, x: at.x, z: at.z, yaw });
    };
    atk.forEach((f, i) => place(f, spA[i % spA.length]!, this.map.sites.A.center.clone().lerp(this.map.sites.B.center, 0.5)));
    def.forEach((f, i) => place(f, spD[i % spD.length]!, this.map.attackBase));

    // A carga vai pra um atacante qualquer.
    this.carregar(pick(atk));
    this.rede?.conta({ t: 'rodada', n: this.round, pontos: this.pontos, carga: this.carrier!.id, lugares });
    for (const f of this.fighters) if (this.deLonge(f)) this.mandarBolsa(f, null, '', true);

    this.botsBuy();
    this.planRound();
    this.anunciarRodada();
  }

  /** O placar pelo lado de agora: ataque, defesa. */
  private get pontos(): number[] { return this.you.team === 'atk' ? [this.us, this.them] : [this.them, this.us]; }

  /** Tudo que era da rodada que passou. */
  private zerarRodada(): void {
    this.phase = 'freeze';
    this.phaseTime = COMP.freezeTime;
    this.liveElapsed = 0;
    this.buyTimeLeft = COMP.freezeTime + COMP.buyTime;
    this.plantedThisRound = false;
    this.executed = false;
    this.entrou = false;
    this.lances.clear();
    this.ouvido.clear();
    this.rotated = { A: false, B: false };
    this.contactCount = { A: 0, B: 0 };
    this.utilUsed.clear();
    this.heNaCarga.quem = -1;
    this.radioTimer.clear();
    this.host.grenades.clear();
    this.host.effects.clear();
    for (const d of this.dropped) { d.active = false; d.mesh.visible = false; }
    this.carga.sumir();
    this.defuser = null;
    this.defuseProgress = 0;
    this.plantProgress = 0;
    this.planter = null;
    this.largarPlateia();
    this.armouRodada = null;
    this.desarmouRodada = null;
    this.host.ui.setSpectate(null, this.you.team);
    this.host.ui.hideBanner();
    this.host.ui.hideDeath();
    this.flashAmount = 0;
    this.bombState = 'carried';
    this.bombDropper = null;
    this.carrier = null;
    this.prontos.clear();
  }

  /** Poe alguem no lugar dele, inteiro e com o que sobrou da rodada passada. */
  private nascer(f: Fighter, at: THREE.Vector3, yaw: number): void {
    f.dmgFrom.clear();
    f.abatesRodada = 0;
    f.danoRodada = 0;
    if (f.bot) {
      if (!f.bot.secondary) f.bot.give('pistol');
      f.bot.refill();
      f.bot.spawn(at, yaw);
      f.bot.frozen = true;
      f.bot.carrying = false;
    } else {
      const p = this.host.player;
      if (f.diedThisRound) this.stripPlayer();
      p.revive();
      p.position.set(at.x, 0.02, at.z);
      p.yaw = yaw;
      p.pitch = 0;
      // `revive` zera colete: quem sobreviveu leva o que tinha.
      p.armor = this.savedArmor;
      p.helmet = this.savedHelmet && this.savedArmor > 0;
      for (const w of p.weapons.values()) {
        if (w.unlocked && w.def.kind === 'gun') { w.ammoInMag = w.magSize; w.reserve = w.def.startReserve; }
      }
      p.weapons.get('knife')!.unlocked = true;
      if (!p.weapons.get('pistol')!.unlocked && !p.weapons.get('deagle')!.unlocked) {
        p.weapons.get('pistol')!.unlocked = true;
      }
      this.restoreGrenades();
      p.frozen = true;
      p.switchToBest();
    }
    f.diedThisRound = false;
  }

  private anunciarRodada(): void {
    this.host.audio.compraAberta(COMP.freezeTime);
    const half = this.round === COMP.halfRounds + 1;
    const ultima = this.us === COMP.roundsToWin - 1 || this.them === COMP.roundsToWin - 1;
    const objetivo = this.you.team === 'atk' ? 'Arme a carga na area A ou B.' : 'Nao deixe armarem a carga em A nem em B.';
    this.host.ui.banner(
      half ? 'Troca de lado' : ultima ? 'Pode ser a ultima' : `Rodada ${this.round}`,
      half ? `Agora voces ${this.you.team === 'atk' ? 'atacam' : 'defendem'}. ${objetivo}` : objetivo,
      this.you.team, 3.2,
    );
    if (this.carrier === this.you) this.host.ui.radio('', 'Voce est\u00e1 com a carga', this.you.team);
  }

  /** A carga esta' nas costas dele. */
  private carregar(f: Fighter): void {
    this.bombState = 'carried';
    this.carrier = f;
    if (f.bot) f.bot.carrying = true;
  }

  /** Ponto a `dist` metros ao longo do caminho de `from` ate' `to`. */
  private lookAlongPath(from: THREE.Vector3, to: THREE.Vector3, dist: number): THREE.Vector3 {
    const pts = this.map.nav.findPath(from, to);
    let resto = dist;
    let prev = from;
    for (const q of pts) {
      const d = Math.hypot(q.x - prev.x, q.z - prev.z);
      if (d >= resto && d > 0.01) return prev.clone().lerp(q, resto / d);
      resto -= d;
      prev = q;
    }
    return pts.length > 0 ? pts[pts.length - 1]! : to;
  }

  /** Granadas e colete do jogador sobrevivem a` rodada; o `revive` nao sabe disso. */
  private savedArmor = 0;
  private savedHelmet = false;
  private savedGrenades: Partial<Record<WeaponId, number>> = {};
  private saveSurvivor(): void {
    const p = this.host.player;
    this.savedArmor = p.alive ? p.armor : 0;
    this.savedHelmet = p.alive && p.helmet;
    this.savedGrenades = {};
    if (p.alive) for (const g of GRENADE_ORDER) this.savedGrenades[g] = p.weapons.get(g)!.ammoInMag;
  }
  private restoreGrenades(): void {
    const p = this.host.player;
    for (const g of GRENADE_ORDER) {
      const w = p.weapons.get(g)!;
      w.ammoInMag = this.savedGrenades[g] ?? 0;
      w.unlocked = w.ammoInMag > 0;
    }
  }

  private endRound(winner: Team, how: ComoAcabou): void {
    if (this.phase === 'end' || this.phase === 'over') return;
    const destaque = this.escolherDestaque(winner, how);
    this.fecharRodada(winner, how, destaque);
    this.rede?.conta({ t: 'fim', v: winner, como: how, q: destaque?.de.id ?? -1, motivo: destaque?.motivo ?? '' });

    // Dinheiro: vitoria por tipo, derrota com bonus que cresce na sequencia.
    const loser = otherTeam(winner);
    const premio = how === 'bomb' ? ECONOMY.winBomb : how === 'defuse' ? ECONOMY.winDefuse
      : how === 'time' ? ECONOMY.winTime : ECONOMY.winElimination;
    this.lossStreak[loser] = Math.min(this.lossStreak[loser] + 1, 5);
    this.lossStreak[winner] = Math.max(0, this.lossStreak[winner] - 1);
    const bonus = Math.min(ECONOMY.lossMax, ECONOMY.lossBase + ECONOMY.lossStep * (this.lossStreak[loser] - 1));
    for (const f of this.fighters) {
      if (f.team === winner) this.addMoney(f, premio, 'rodada vencida');
      else {
        // Ataque que segurou o relogio sem armar e sobreviveu nao recebe nada:
        // salvar a arma tem preco.
        if (how === 'time' && f.team === 'atk' && this.alive(f)) continue;
        let v = bonus;
        if (f.team === 'atk' && this.plantedThisRound) v += ECONOMY.plantedLossBonus;
        this.addMoney(f, v, 'ajuda pela derrota');
      }
    }
  }

  /** O fim da rodada como se ve': placar, faixa e som. */
  private fecharRodada(winner: Team, how: ComoAcabou, destaque: { de: Fighter; motivo: string } | null): void {
    this.phase = 'end';
    this.phaseTime = COMP.roundEndDelay;
    this.prontos.clear();
    // Pelo `closeBuy` daqui, que prende o mouse de volta: rodada que acabava com a loja aberta
    // deixava o cursor solto na seguinte.
    this.closeBuy();
    this.host.player.frozen = false;
    this.planter = null;
    this.defuser = null;
    this.host.ui.setProgress(null, 0, 1);

    const venceu = winner === this.you.team;
    if (venceu) this.us++; else this.them++;
    this.historico.push({ vencedor: winner, como: how, nossa: venceu });
    if (destaque) destaque.de.mvps++;

    const textos: Record<ComoAcabou, string> = {
      elimination: venceu ? 'Ninguem deles ficou de pe.' : 'Ninguem do seu time ficou de pe.',
      bomb: 'A carga explodiu.',
      defuse: 'A carga foi desarmada.',
      time: 'O tempo acabou sem a carga armada.',
    };
    this.host.ui.banner(venceu ? 'Rodada vencida' : 'Rodada perdida', textos[how], winner, COMP.roundEndDelay,
      destaque && { nome: destaque.de.name, motivo: destaque.motivo });
    this.host.audio.roundEnd(venceu);
  }

  /**
   * O destaque da rodada, sempre de quem venceu. Resolver a carga vale mais que
   * abate: quem desarma (ou arma a que explodiu) leva, tenha ou nao atirado.
   * Fora isso, quem mais abateu, e o dano desempata.
   */
  private escolherDestaque(winner: Team, how: ComoAcabou): { de: Fighter; motivo: string } | null {
    let f: Fighter | null = null;
    let motivo = '';
    if (how === 'defuse') { f = this.desarmouRodada; motivo = 'desarmou a carga'; }
    else if (how === 'bomb') { f = this.armouRodada; motivo = 'armou a carga'; }
    if (!f) {
      const time = this.fighters.filter((x) => x.team === winner && x.danoRodada > 0)
        .sort((a, b) => b.abatesRodada - a.abatesRodada || b.danoRodada - a.danoRodada);
      f = time[0] ?? null;
      if (!f) return null;
      motivo = f.abatesRodada === 0 ? `${Math.round(f.danoRodada)} de dano`
        : f.abatesRodada === 1 ? '1 abate na rodada' : `${f.abatesRodada} abates na rodada`;
    }
    return { de: f, motivo };
  }

  private nextRoundOrEnd(): void {
    if (this.us >= COMP.roundsToWin || this.them >= COMP.roundsToWin) {
      this.rede?.conta({ t: 'acabou' });
      this.encerrar();
      return;
    }
    this.saveSurvivor();
    if (this.round === COMP.halfRounds) {
      // Meio da partida: troca de lado, dinheiro e arsenal zerados.
      for (const f of this.fighters) {
        f.team = otherTeam(f.team);
        f.money = ECONOMY.start;
        f.diedThisRound = true;
        if (f.bot) { f.bot.setTeam(f.team); f.bot.strip(); }
      }
      this.playerAgent.team = this.you.team;
      this.refreshAgentCache();
      this.savedArmor = 0;
      this.savedHelmet = false;
      this.savedGrenades = {};
      this.lossStreak = { atk: 0, def: 0 };
    }
    this.startRound();
  }

  private encerrar(): void {
    this.phase = 'over';
    this.host.ui.closeBuy();
    this.host.onMatchEnd(this.us > this.them, this.us, this.them);
  }

  private addMoney(f: Fighter, v: number, motivo: string): void {
    const antes = f.money;
    f.money = clamp(f.money + v, 0, ECONOMY.max);
    if (f.money === antes) return;
    if (f === this.you) this.host.ui.moneyDelta(f.money - antes, motivo);
    else if (this.deLonge(f)) this.rede!.conta({ t: 'grana', v: f.money - antes, m: motivo, tem: f.money }, f.id);
  }

  // ==================================================================
  // quadro
  // ==================================================================

  update(dt: number, keys: CompKeys): void {
    if (this.phase === 'idle' || this.phase === 'over') return;
    this.time += dt;
    this.playerAgent.sync();

    // ---- fases ----
    this.phaseTime -= dt;
    this.buyTimeLeft -= dt;
    if (keys.pronto && this.podePular) this.ficarPronto(this.you);
    if (this.phase === 'live') this.liveElapsed += dt;
    if (this.phase === 'planted') this.updateBomb(dt);
    // Numa visita o relogio so' anda: quem vira a fase e' quem criou a sala.
    if (!this.espelho) {
      if (this.phase === 'freeze' && this.phaseTime <= 0) {
        this.valer();
        this.rede?.conta({ t: 'valendo' });
      } else if (this.phase === 'live' && this.phaseTime <= 0) this.endRound('def', 'time');
      else if (this.phase === 'end' && this.phaseTime <= 0) {
        this.nextRoundOrEnd();
        return;
      }
    }

    // ---- bots ----
    for (const b of this.bots) {
      // Assistindo pelos olhos dele: o corpo sairia na frente da camera.
      b.povHidden = b === this.spectating;
      b.update(dt, this);
      this.contarTiro();
    }
    if (!this.espelho) {
      this.brainTimer -= dt;
      if (this.brainTimer <= 0 && (this.phase === 'live' || this.phase === 'planted')) {
        this.brainTimer = 0.25;
        this.teamBrain();
      }
      this.updateBotTasks(dt);
      for (const f of this.fighters) if (this.deLonge(f)) this.mexerDeLonge(f, dt);
      this.updatePickups();
      if (this.rede) this.vigiar(dt);
    } else this.barulhoDaCarga(dt);
    this.updateSoltas(dt);

    // ---- jogador ----
    this.updatePlayerActions(dt, keys);
    this.updateSpectate(dt, keys.click, keys.acelera);

    // ---- carga caida/plantada: pisca ----
    if (this.bombState === 'planted') {
      this.carga.grupo.position.copy(this.bombPos);
      this.carga.armada(this.bombTimer, this.beepTimer < 0.08);
    } else if (this.bombState === 'dropped') this.carga.caida(this.time);
    else if (this.bombState === 'done' && this.desarmouRodada) this.carga.desarmada();
    else this.carga.sumir();

    // ---- veu de flash ----
    this.flashAmount = Math.max(0, this.flashAmount - dt);
    this.host.ui.setFlash(clamp(this.flashAmount / 1.4, 0, 1));

    this.updateHud();
  }

  /** Acabou a compra. */
  private valer(): void {
    this.phase = 'live';
    this.phaseTime = COMP.roundTime;
    this.buyTimeLeft = Math.min(this.buyTimeLeft, COMP.buyTime);
    this.prontos.clear();
    this.host.player.frozen = false;
    for (const b of this.bots) b.frozen = false;
    this.host.audio.roundStart();
  }

  /** Enter: chega de esperar. Com mais gente, so' quando todo mundo apertar. */
  private ficarPronto(f: Fighter): void {
    if (this.espelho) { if (!this.prontos.has(f.id)) this.rede!.pede({ t: 'pronto' }); return; }
    this.prontos.add(f.id);
    this.conferirProntos();
  }

  private conferirProntos(): void {
    if (this.prontos.size === 0 || !this.podePular) return;
    if (this.fighters.some((f) => f.humano && !this.prontos.has(f.id))) {
      this.rede?.conta({ t: 'prontos', q: [...this.prontos] });
      return;
    }
    this.phaseTime = 0;
    this.closeBuy();
  }

  // ==================================================================
  // comprar, armar, desarmar, pegar arma
  // ==================================================================

  private canBuyNow(f: Fighter): boolean {
    if (this.phase !== 'freeze' && this.phase !== 'live') return false;
    if (this.buyTimeLeft <= 0 || !this.alive(f)) return false;
    const base = f.team === 'atk' ? this.map.attackBase : this.map.defendBase;
    const p = this.onde(f);
    return Math.hypot(p.x - base.x, p.z - base.z) < COMP.buyRadius;
  }

  buyState(): BuyState {
    const p = this.host.player;
    const owned = new Set<BuyItem>();
    for (const [id, w] of p.weapons) if (w.unlocked && w.def.kind === 'gun') owned.add(id);
    if (p.armor >= 100 && p.helmet) owned.add('vesthelm');
    if (p.armor >= 100) owned.add('vest');
    if (p.kit) owned.add('kit');
    const pode = this.canBuyNow(this.you);
    return {
      money: this.you.money,
      team: this.you.team,
      owned,
      canBuy: pode,
      reason: pode ? '' : this.buyTimeLeft <= 0 ? 'O tempo de compra acabou.' : 'Volte pra base pra comprar.',
      sugestao: this.sugerirCompra(),
      grenades: {
        he: p.weapons.get('he')!.ammoInMag,
        flash: p.weapons.get('flash')!.ammoInMag,
        smoke: p.weapons.get('smoke')!.ammoInMag,
      },
    };
  }

  /**
   * O que a compra rapida leva: o melhor que cabe no bolso, sem raspar a conta
   * num fuzil sem colete. Devolve vazio quando o certo e' economizar.
   */
  private sugerirCompra(): BuyItem[] {
    const p = this.host.player;
    let resto = this.you.money;
    const lista: BuyItem[] = [];
    const leva = (item: BuyItem, sobra = 0): boolean => {
      const preco = precoNaLoja(item, p.armor, p.helmet);
      if (resto - sobra < preco) return false;
      resto -= preco;
      lista.push(item);
      return true;
    };
    const semColete = p.armor < 60;
    const temPrimaria = WEAPON_ORDER.some((id) => WEAPON_DEFS[id].compSlot === 1 && p.weapons.get(id)!.unlocked);
    if (!temPrimaria) {
      // Fuzil pede ao menos o colete simples junto; sem isso, desce um degrau.
      const comFuzil = leva('rifle', semColete ? ECONOMY.armor : 0);
      if (!comFuzil && !leva('smg', semColete ? ECONOMY.armor : 0) && !this.rodadaDePistola) return [];
    }
    if (semColete || (p.armor >= 100 && !p.helmet)) {
      if (!leva('vesthelm') && semColete) leva('vest');
    }
    if (this.you.team === 'def' && !p.kit) leva('kit');
    const cinto = GRENADE_ORDER.reduce((s, g) => s + p.weapons.get(g)!.ammoInMag, 0);
    let cabe = 4 - cinto;
    for (const g of ['smoke', 'flash', 'he'] as const) {
      if (cabe > 0 && p.weapons.get(g)!.ammoInMag === 0 && leva(g)) cabe--;
    }
    return lista;
  }

  private get rodadaDePistola(): boolean { return this.round === 1 || this.round === COMP.halfRounds + 1; }

  comprarSugestao(): boolean {
    const lista = this.sugerirCompra();
    let alguma = false;
    for (const item of lista) alguma = this.buy(item) || alguma;
    if (lista.length === 0) this.host.audio.deny();
    return alguma;
  }

  /** Compra do jogador (clique na loja). */
  buy(item: BuyItem): boolean {
    if (this.precoPra(this.you, item) === null) { this.host.audio.deny(); return false; }
    if (this.espelho) { this.rede!.pede({ t: 'compra', i: item }); return true; }
    this.comprar(this.you, item);
    this.host.audio.buy();
    return true;
  }

  /** Quanto custa pra ele agora, ou `null` se ele nao pode levar. */
  private precoPra(f: Fighter, item: BuyItem): number | null {
    if (!this.canBuyNow(f)) return null;
    const b = this.bolsa(f);
    const preco = precoNaLoja(item, b.armor, b.helmet);
    if (preco <= 0 || f.money < preco) return null;
    let cabe: boolean;
    if (item === 'vest' || item === 'vesthelm') cabe = b.armor < 100 || (item === 'vesthelm' && !b.helmet);
    else if (item === 'kit') cabe = f.team === 'def' && !b.kit;
    else {
      const w = b.weapons.get(item)!;
      if (w.isGrenade) {
        const cinto = GRENADE_ORDER.reduce((s, g) => s + b.weapons.get(g)!.ammoInMag, 0);
        cabe = w.ammoInMag < (item === 'flash' ? 2 : 1) && cinto < 4;
      } else cabe = !w.unlocked || w.ammoInMag < w.magSize;
    }
    return cabe ? preco : null;
  }

  private comprar(f: Fighter, item: BuyItem): boolean {
    const preco = this.precoPra(f, item);
    if (preco === null) return false;
    const b = this.bolsa(f);
    f.money -= preco;
    if (item === 'vest' || item === 'vesthelm') {
      b.armor = 100;
      if (item === 'vesthelm') b.helmet = true;
    } else if (item === 'kit') b.kit = true;
    else {
      const w = b.weapons.get(item)!;
      if (w.isGrenade) { w.ammoInMag++; w.unlocked = true; } else this.pegarNaMao(f, item, w.magSize, w.def.startReserve);
    }
    const saca = item === 'vest' || item === 'vesthelm' || item === 'kit' || WEAPON_DEFS[item].kind !== 'gun' ? null : item;
    if (this.deLonge(f)) this.mandarBolsa(f, saca, 'compra');
    return true;
  }

  /** Arma nova na mao dele. A que ocupava o mesmo lugar cai no chao, como sempre foi. */
  private pegarNaMao(f: Fighter, id: WeaponId, mag: number, reserva: number, doChao = false): void {
    const { weapons } = this.bolsa(f);
    for (const outra of WEAPON_ORDER) {
      const o = weapons.get(outra)!;
      if ((outra === id && !doChao) || !o.unlocked || o.def.kind !== 'gun' || o.def.compSlot !== WEAPON_DEFS[id].compSlot) continue;
      this.dropWeapon(outra, this.onde(f), o.ammoInMag, o.reserve);
      o.unlocked = false;
    }
    const w = weapons.get(id)!;
    w.unlocked = true;
    w.ammoInMag = mag;
    w.reserve = reserva;
    if (f === this.you) this.host.player.switchWeapon(id); else f.bot!.equip(id);
  }

  /** Conta pra quem joga de longe o que ele carrega agora. `usa`: e' pra sacar esta. */
  private mandarBolsa(f: Fighter, usa: WeaponId | null, som: '' | 'compra' | 'pega', cheia = false): void {
    const b = this.bolsa(f);
    const armas = [...b.weapons].filter(([, w]) => w.available).map(([a, w]) => ({ a, m: noFio(w.ammoInMag), s: noFio(w.reserve) }));
    this.rede?.conta({
      t: 'bolsa', armas, colete: Math.max(0, b.armor), capacete: b.helmet, kit: b.kit, grana: f.money, cheia, usa, som,
    }, f.id);
  }

  private updatePlayerActions(dt: number, keys: CompKeys): void {
    const ui = this.host.ui;
    const p = this.host.player;

    // ---- loja ----
    if (keys.buy) {
      if (ui.buyOpen) this.closeBuy();
      else if (this.canBuyNow(this.you)) {
        ui.openBuy(this.buyState());
        this.host.setPointerFree(true);
      } else {
        this.host.audio.deny();
        ui.setHint(this.buyTimeLeft <= 0 ? 'O tempo de compra acabou' : 'Volte pra base pra comprar', 1.6);
      }
    }
    if (ui.buyOpen) {
      if (keys.digito >= 0) ui.teclaDaLoja(keys.digito);
      if (keys.rapida && ui.podeCompraRapida) this.comprarSugestao();
      if (!this.canBuyNow(this.you)) this.closeBuy();
      else ui.refreshBuy(this.buyState());
    }

    // ---- placar ----
    if (keys.score) ui.showScoreboard(this.placar());
    else ui.hideScoreboard();

    if (!p.alive || this.phase === 'end' || this.phase === 'freeze') {
      this.cancelPlayerAction();
      return;
    }

    // ---- armar / desarmar (segurar E) ----
    const { temCarga, naArea, pertoDaCarga } = this.cargaAoAlcance(this.you);
    const arma = keys.use && temCarga && naArea !== null && p.grounded && this.phase === 'live';
    if (arma || (keys.use && pertoDaCarga)) {
      p.frozen = true;
      const tempo = arma ? COMP.plantTime : this.tempoDeDesarme(this.you);
      const feito = this.segurar(this.you, dt, naArea);
      this.tick(dt, !arma);
      if (feito) p.frozen = false;
      else ui.setProgress(arma ? 'Armando a carga' : 'Desarmando a carga', (arma ? this.plantProgress : this.defuseProgress) / tempo, tempo);
      return;
    }
    this.cancelPlayerAction();

    // ---- dicas ----
    const noChao = this.armaPerto();
    if (temCarga && naArea && this.phase === 'live') ui.setHint('[E] segure para armar a carga', 0.2);
    else if (pertoDaCarga) ui.setHint('[E] segure para desarmar', 0.2);
    else if (noChao) ui.setHint(`[E] pegar ${WEAPON_DEFS[noChao.id].name}`, 0.2);

    // ---- pegar arma no chao (tocar E) ----
    if (keys.use && this.useHeld === 0) this.tryPlayerPickup();
    this.useHeld = keys.use ? this.useHeld + dt : 0;
  }

  private cargaAoAlcance(f: Fighter): { temCarga: boolean; naArea: SiteName | null; pertoDaCarga: boolean } {
    const p = this.onde(f);
    return {
      naArea: this.map.siteAt(p.x, p.z),
      temCarga: this.bombState === 'carried' && this.carrier === f,
      pertoDaCarga: this.bombState === 'planted' && f.team === 'def' && p.distanceTo(this.bombPos) < COMP.defuseRange + 0.3,
    };
  }

  private tempoDeDesarme(f: Fighter): number { return this.bolsa(f).kit ? COMP.defuseTimeKit : COMP.defuseTime; }

  /** Mais `dt` com a mao na carga: armando, ou desarmando. Verdadeiro quando terminou. */
  private segurar(f: Fighter, dt: number, naArea: SiteName | null): boolean {
    const desarma = this.bombState === 'planted', onde = this.onde(f);
    if (desarma) {
      if (this.defuser !== f) { this.defuser = f; this.defuseProgress = 0; }
      this.defuseProgress += dt;
    } else {
      if (this.planter !== f) { this.planter = f; this.plantProgress = 0; }
      this.plantProgress += dt;
    }
    this.bombNoise(dt, f, onde, desarma);
    if (this.espelho) return false;
    if (desarma && this.defuseProgress >= this.tempoDeDesarme(f)) { this.defuse(f); return true; }
    if (!desarma && naArea && this.plantProgress >= COMP.plantTime) { this.plant(f, onde, naArea); return true; }
    return false;
  }

  /** Quem joga de longe segura E la'; o que isso faz e' decidido aqui. */
  private mexerDeLonge(f: Fighter, dt: number): void {
    const r = f.bot!.remoto;
    const usa = r?.tem(MARCA.usa) === true && f.bot!.alive && r.vel.lengthSq() < 1;
    const { temCarga, naArea, pertoDaCarga } = this.cargaAoAlcance(f);
    if (usa && ((temCarga && naArea && this.phase === 'live') || pertoDaCarga)) this.segurar(f, dt, naArea);
    else this.soltarCarga(f);
  }

  /** Tirou a mao dela antes da hora. */
  private soltarCarga(f: Fighter): void {
    if (this.planter === f) { this.planter = null; this.plantProgress = 0; }
    if (this.defuser === f) { this.defuser = null; this.defuseProgress = 0; }
  }

  private cancelPlayerAction(): void {
    const p = this.host.player;
    if (this.planter === this.you || this.defuser === this.you) { this.soltarCarga(this.you); this.host.ui.setProgress(null, 0, 1); }
    if (this.phase !== 'freeze') p.frozen = false;
  }

  closeBuy(): void {
    if (!this.host.ui.buyOpen) return;
    this.host.ui.closeBuy();
    this.host.setPointerFree(false);
  }

  /**
   * Armar e desarmar fazem barulho. O outro time ouve num raio de
   * `BOTS.hearBomb`, e o jogador ouve o tique de um bot fazendo isso. Sem
   * barulho, o atacante que guardava a carga so' descobria o desarme pelo
   * placar — foi relatado assim: o defensor desarmando e o atacante do lado,
   * parado, sem ver nem ouvir nada.
   */
  private bombNoise(dt: number, f: Fighter, pos: THREE.Vector3, defusing: boolean): void {
    this.bombNoiseTimer -= dt;
    if (this.bombNoiseTimer > 0) return;
    this.bombNoiseTimer = 0.4;
    this.noise(pos, f.team, BOTS.hearBomb);
    if (f.bot) this.host.audio.progressTickAt(defusing, pos);
  }

  /** Numa visita: o barulho de quem esta' com a mao na carga, que a foto dele conta. */
  private barulhoDaCarga(dt: number): void {
    for (const f of this.fighters) {
      if (f.bot?.alive && f.bot.remoto?.tem(MARCA.usa)) { this.bombNoise(dt, f, f.bot.position, this.bombState === 'planted'); return; }
    }
  }

  private tick(dt: number, defusing: boolean): void {
    this.tickTimer -= dt;
    if (this.tickTimer <= 0) { this.tickTimer = 0.25; this.host.audio.progressTick(defusing); }
  }

  /** A arma no chao que o E pegaria agora. */
  private armaPerto(): Dropped | null {
    const p = this.host.player.position;
    let best: Dropped | null = null;
    let bd = 1.8;
    const { weapons } = this.host.player;
    for (const d of this.dropped) {
      if (!d.active) continue;
      // Pistola de quem caiu e' cenario pra quem ja' tem uma na cinta.
      if (d.id === 'pistol' && (weapons.get('pistol')!.unlocked || weapons.get('deagle')!.unlocked)) continue;
      const dist = Math.hypot(d.pos.x - p.x, d.pos.z - p.z);
      if (dist < bd) { bd = dist; best = d; }
    }
    return best;
  }

  private tryPlayerPickup(): void {
    const d = this.armaPerto();
    if (!d) return;
    if (this.espelho) { this.rede!.pede({ t: 'pega', i: this.dropped.indexOf(d) }); return; }
    this.pegarDoChao(this.you, d);
    this.host.audio.pickup('weapon');
  }

  private pegarDoChao(f: Fighter, d: Dropped): void {
    this.sumirDoChao(d);
    this.pegarNaMao(f, d.id, d.mag, d.reserve, true);
    this.rede?.conta({ t: 'sumiu', i: this.dropped.indexOf(d) });
    if (this.deLonge(f)) this.mandarBolsa(f, d.id, 'pega');
  }

  private sumirDoChao(d: Dropped): void {
    d.active = false;
    d.mesh.visible = false;
  }

  // ==================================================================
  // a carga
  // ==================================================================

  private plant(f: Fighter, at: THREE.Vector3, site: SiteName): void {
    const onde = new THREE.Vector3(at.x, this.level.groundHeightAt(at.x, at.z, at.y + 0.5), at.z);
    const yaw = volta((f.bot ?? this.host.player).yaw);
    this.armou(f, onde, site, yaw);
    this.rede?.conta({ t: 'armou', q: f.id, p: v3(onde), s: site, y: yaw });
    this.addMoney(f, ECONOMY.plantReward, 'por armar a carga');
    this.planPostPlant();
  }

  private armou(f: Fighter, onde: THREE.Vector3, site: SiteName, yaw: number): void {
    this.bombState = 'planted';
    this.carga.grupo.rotation.set(0, yaw, 0);
    this.bombPos.copy(onde);
    this.bombSite = site;
    this.bombTimer = COMP.bombTime;
    this.beepTimer = 0;
    this.carrier = null;
    this.planter = null;
    this.plantProgress = 0;
    this.plantedThisRound = true;
    if (f.bot) f.bot.carrying = false;
    this.phase = 'planted';
    f.armou++;
    this.armouRodada = f;
    this.host.ui.setProgress(null, 0, 1);
    this.host.audio.bombPlanted();
    this.host.ui.banner(`Carga armada em ${site}`,
      this.you.team === 'atk' ? `Segurem a area por ${COMP.bombTime} segundos.` : `Voces tem ${COMP.bombTime} segundos pra desarmar.`,
      'atk', 2.6, null, ICONE.carga);
  }

  private defuse(f: Fighter): void {
    this.desarmou(f);
    this.rede?.conta({ t: 'desarmou', q: f.id });
    this.addMoney(f, ECONOMY.defuseReward, 'por desarmar a carga');
    if (f.bot) f.bot.task = 'none';
    this.endRound('def', 'defuse');
  }

  private desarmou(f: Fighter): void {
    this.bombState = 'done';
    this.defuser = null;
    this.defuseProgress = 0;
    f.desarmou++;
    this.desarmouRodada = f;
    this.host.ui.setProgress(null, 0, 1);
    this.host.audio.bombDefused();
  }

  private updateBomb(dt: number): void {
    this.bombTimer -= dt;
    // Bipe acelerando: de um por segundo ate' quase continuo no fim.
    const t = 1 - this.bombTimer / COMP.bombTime;
    const intervalo = 1.0 - 0.88 * Math.pow(clamp(t, 0, 1), 1.6);
    this.host.ui.setBipe(intervalo);
    this.beepTimer += dt;
    if (this.beepTimer >= intervalo) {
      this.beepTimer = 0;
      this.host.audio.bombBeep(this.bombPos, this.bombTimer);
    }
    if (this.bombTimer <= COMP.bombClimax && this.bombTimer + dt > COMP.bombClimax) this.host.audio.cargaNoFim(this.bombTimer);
    if (this.bombTimer <= 0 && !this.espelho) this.explodeBomb();
  }

  private explodeBomb(): void {
    this.bombState = 'done';
    // A rodada acaba ANTES do dano: quem morre na explosao nao pode virar
    // "ataque eliminado" e trocar o vencedor.
    this.endRound('atk', 'bomb');
    this.rede?.conta({ t: 'explodiu' });
    const at = this.explodiu();
    for (const f of this.fighters) {
      if (!this.alive(f)) continue;
      const ag = this.agentOf(f);
      const d = ag.position.distanceTo(this.bombPos);
      if (d > COMP.bombRadius) continue;
      const dano = COMP.bombDamage * Math.pow(1 - d / COMP.bombRadius, 1.4);
      this.applyRaw(null, f, dano, 0, 'he', false, at, golpeDeExplosao(at, TOMBO.carga));
    }
  }

  /** A carga estoura na tela. Devolve de onde. */
  private explodiu(): THREE.Vector3 {
    this.bombState = 'done';
    const at = this.bombPos.clone();
    at.y += 0.4;
    this.host.effects.explosion(at, true);
    this.host.audio.explosion(at, true);
    if (this.naTela(at)) this.host.lenta('carga');
    this.empurrarCaidos(at, TOMBO.carga, COMP.bombRadius);
    return at;
  }

  /** Explosao: quem ja' estava no chao voa junto. */
  private empurrarCaidos(onde: THREE.Vector3, forca: number, raio: number): void {
    for (const b of this.bots) {
      if (!b.alive && b.position.distanceTo(onde) < raio) b.empurrar(golpeDeExplosao(onde, forca));
    }
    const { player, corpo } = this.host;
    if (!player.alive && player.position.distanceTo(onde) < raio) corpo.empurrar(golpeDeExplosao(onde, forca));
  }

  /** G: larga a carga (se estiver com ela) ou a arma que esta' na mao. */
  playerDrop(): void {
    const w = this.host.player.weapon;
    if (!this.podeLargar(this.you, w)) return;
    if (this.espelho) this.rede!.pede({ t: 'larga', m: noFio(w.ammoInMag), s: noFio(w.reserve) });
    else this.largar(this.you);
  }

  private podeLargar(f: Fighter, w: Weapon): boolean {
    if (this.phase !== 'freeze' && this.phase !== 'live' && this.phase !== 'planted') return false;
    return this.alive(f) && (w.def.kind === 'gun' || (this.carrier === f && this.bombState === 'carried'));
  }

  private largar(f: Fighter): void {
    const corpo = f.bot ?? this.host.player, w = corpo.weapon, { position } = corpo;
    if (!this.podeLargar(f, w)) return;
    _a.copy(position).add(_d.set(-Math.sin(corpo.yaw), 0, -Math.cos(corpo.yaw)).multiplyScalar(1.2));
    // Colado na parede, o item cairia do outro lado dela.
    _b.copy(position).setY(position.y + 0.5);
    _n.copy(_a).setY(position.y + 0.5);
    if (!this.level.hasLineOfSight(_b, _n)) _a.copy(position);
    if (this.carrier === f && this.bombState === 'carried') {
      this.dropBomb(_a);
      this.bombDropper = f;
      this.bombDropTime = this.time;
      return;
    }
    this.dropWeapon(w.def.id, _a, w.ammoInMag, w.reserve);
    w.unlocked = false;
    if (f === this.you) this.host.player.switchToBest(); else f.bot!.equipBest();
    if (this.deLonge(f)) this.mandarBolsa(f, f.bot!.current, '');
  }
  /** Quem largou a carga de proposito nao pega de volta no mesmo instante. */
  private bombDropper: Fighter | null = null;
  private bombDropTime = -99;

  private dropBomb(at: THREE.Vector3): void {
    const onde = new THREE.Vector3(at.x, this.level.groundHeightAt(at.x, at.z, at.y + 1), at.z);
    // Cai das costas de quem carregava, ou da mao de quem largou.
    const de = this.onde(this.carrier ?? this.you).clone();
    de.y += 1.05;
    const yaw = volta(Math.random() * Math.PI * 2);
    // Quase sem rolar: de cabeca pra baixo, o LED que a denuncia fica escondido.
    this.sortearQueda(de, onde, 1);
    this.rede?.conta({ t: 'solta', p: v3(onde), de: v3(de), y: yaw, v: v3(_vel), g: v3(_giro) });
    this.cargaCaiu(onde, de, yaw, _vel, _giro);
    this.radioTeam('atk', '', 'A carga caiu!');
  }

  private cargaCaiu(onde: THREE.Vector3, de: THREE.Vector3, yaw: number, vel: THREE.Vector3, giro: THREE.Vector3): void {
    if (this.carrier?.bot) this.carrier.bot.carrying = false;
    this.bombState = 'dropped';
    this.bombPos.copy(onde);
    this.carrier = null;
    this.carga.grupo.position.copy(de);
    this.carga.grupo.rotation.set(0, yaw, 0);
    this.carga.solta.soltar(vel, giro);
  }

  // ==================================================================
  // dano e abates
  // ==================================================================

  /** Pellet do jogador num agente. O Game mostra o numero e o marcador. */
  playerHit(hit: AgentHit, weapon: Weapon, scale = 1): PlayerHitResult {
    const victim = this.fighterOf(hit.agent);
    if (!victim) return { damage: 0, killed: false, head: false };
    const mult = scale * this.pelasCostas(weapon.def, this.host.player.position, victim);
    const head = hit.group === 'head';
    if (this.espelho) {
      // O numero sai na hora, pela mesma conta. Quem diz se caiu e' quem criou a sala.
      const b = victim.bot!;
      const { health } = tacticalDamage(weapon.def, hit.group, falloffOf(weapon.def, hit.distance), b.armor, b.helmet, mult);
      return { damage: b.alive ? Math.min(health, Math.max(1, b.health)) : 0, killed: false, head };
    }
    const r = this.applyWeapon(this.you, victim, weapon.def, hit.group, hit.distance, mult, this.playerAgent.eye(_b), hit.point);
    return { damage: r.damage, killed: r.killed, head };
  }

  /** Faca pelas costas: o golpe que o jogo inteiro respeita. */
  private pelasCostas(def: WeaponDef, de: THREE.Vector3, victim: Fighter): number {
    if (def.kind !== 'melee') return 1;
    const { yaw, position } = victim.bot ?? this.host.player;
    const dx = de.x - position.x, dz = de.z - position.z;
    return (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / (Math.hypot(dx, dz) || 1) < -0.3 ? MELEE.backstabMult : 1;
  }

  private applyWeapon(
    attacker: Fighter | null, victim: Fighter, def: WeaponDef, group: HitGroup,
    distance: number, scale: number, from: THREE.Vector3, onde: THREE.Vector3,
  ): { damage: number; killed: boolean } {
    const ag = this.agentOf(victim);
    const golpe = golpeDeTiro(def.id, group === 'head', _vel.subVectors(onde, from).normalize(), onde);
    // O resto do chumbo de um tiro que ja' matou: so' empurra o corpo.
    if (!ag.alive) { (victim.bot ?? this.host.corpo).empurrar(golpe); return { damage: 0, killed: false }; }
    const { armor, helmet } = this.bolsa(victim);
    const dmg = tacticalDamage(def, group, falloffOf(def, distance), armor, helmet, scale);
    return this.applyRaw(attacker, victim, dmg.health, dmg.armorLost, def.id, group === 'head', from, golpe);
  }

  private applyRaw(
    attacker: Fighter | null, victim: Fighter, health: number, armorLost: number,
    weapon: WeaponId, head: boolean, from: THREE.Vector3, golpe: Golpe,
  ): { damage: number; killed: boolean } {
    let antes: number;
    let morreu: boolean;
    if (victim.bot) {
      const b = victim.bot;
      antes = b.health;
      b.health -= health;
      if (!b.remoto) b.onHurt(from, this.time, health, b.armor > 0);
      b.armor = Math.max(0, b.armor - armorLost);
      if (b.armor <= 0) b.helmet = false;
      morreu = b.health <= 0;
      if (this.deLonge(victim)) this.rede!.conta({ t: 'dano', v: health, c: armorLost, de: v3(from), vida: Math.max(0, b.health) }, victim.id);
    } else {
      const p = this.host.player;
      antes = p.health;
      p.takeTacticalHit(health, armorLost, from);
      morreu = !p.alive;
    }
    const aplicado = Math.min(antes, health);
    if (attacker && attacker !== victim) {
      victim.dmgFrom.set(attacker.id, (victim.dmgFrom.get(attacker.id) ?? 0) + aplicado);
      if (attacker.team !== victim.team) { attacker.dano += aplicado; attacker.danoRodada += aplicado; }
    }
    if (morreu) this.onKill(attacker, victim, weapon, head, golpe);
    return { damage: Math.round(aplicado), killed: morreu };
  }

  private onKill(killer: Fighter | null, victim: Fighter, weapon: WeaponId, head: boolean, golpe: Golpe): void {
    const ajudas = [...victim.dmgFrom].filter(([id, dano]) => dano >= 40 && id !== killer?.id).map(([id]) => id);
    const tirei = Math.round(killer?.dmgFrom.get(victim.id) ?? 0);
    this.rede?.conta({
      t: 'abate', q: killer?.id ?? -1, v: victim.id, a: weapon, c: head, dir: golpe.dir && v3(golpe.dir), onde: v3(golpe.onde),
      forca: golpe.forca, aj: ajudas, tirei,
    });
    if (killer && killer.team !== victim.team) this.addMoney(killer, WEAPON_DEFS[weapon].killReward, 'pelo abate');

    const pos = this.onde(victim).clone();
    // Cai a melhor arma, da mao dele, antes de o corpo cair junto.
    const b = victim.bot;
    if (b && !b.remoto) this.botDesistiu(b, b.jogada, false);
    const { weapons } = this.bolsa(victim);
    const melhor = ([1, 2] as const).map((slot) => WEAPON_ORDER.find((w) => WEAPON_DEFS[w].compSlot === slot && weapons.get(w)!.unlocked)).find((w) => w);
    if (melhor) {
      const w = weapons.get(melhor)!;
      const naMao = (b?.current ?? this.host.player.currentWeaponId) === melhor;
      this.dropWeapon(melhor, pos, w.ammoInMag, w.reserve, naMao ? b ? b.armaNaMao : this.host.corpo.arma : null);
    }
    this.caiu(killer, victim, weapon, head, golpe, ajudas, tirei);
    if (this.carrier === victim) this.dropBomb(pos);

    const rodada = this.historico.length;
    this.checkRoundEnd();
    // O abate que fechou a rodada, se foi seu ou aconteceu na sua frente.
    if (this.historico.length > rodada && (killer === this.you || this.naTela(pos.setY(pos.y + 1)))) this.host.lenta('ultimo');
  }

  /** O abate como se ve': placar, corpo no chao, aviso, som e o cartao de quem morreu. */
  private caiu(
    killer: Fighter | null, victim: Fighter, weapon: WeaponId, head: boolean, golpe: Golpe, ajudas: readonly number[], tirei: number,
  ): void {
    victim.deaths++;
    victim.diedThisRound = true;
    for (const id of ajudas) { const f = this.quem(id); if (f) f.assists++; }
    if (killer && killer.team !== victim.team) {
      killer.kills++;
      killer.abatesRodada++;
      if (head) killer.cabecas++;
      if (killer === this.you) {
        this.host.hud.showKill({ vitima: victim.name, arma: weapon, cabeca: head, sequencia: killer.abatesRodada });
        this.host.audio.abate(killer.abatesRodada, head);
      }
    }
    if (victim.bot) {
      victim.caiu = { quando: this.time, arma: victim.bot.current };
      victim.bot.die(golpe);
      victim.bot.strip();
      this.host.audio.enemyDeath(_a.copy(victim.bot.position).setY(victim.bot.position.y + 1));
    } else {
      this.host.jogadorCaiu(golpe, killer && killer !== this.you ? this.agentOf(killer) : null);
      this.deadTimer = 0;
      this.host.ui.closeBuy();
      this.host.setPointerFree(false);
      this.host.ui.showDeath({
        quem: killer === this.you ? '' : killer?.name ?? '',
        time: killer && killer !== this.you ? killer.team : null,
        arma: weapon,
        detalhe: `${WEAPON_DEFS[weapon].name}${head ? ', tiro na cabeca' : ''}. `
          + (tirei > 0 ? `Voce tinha tirado ${tirei} de vida.` : 'Voce nao acertou nenhum tiro.'),
      });
    }
    this.soltarCarga(victim);
    this.host.hud.feed({
      quem: killer?.name ?? 'Explosao', time: killer?.team ?? null, vitima: victim.name, timeVitima: victim.team,
      arma: weapon, cabeca: head, eu: killer === this.you || victim === this.you,
    });
  }

  /** A camera enxerga este ponto? A sua, ou a do aliado que voce assiste. */
  private naTela(p: THREE.Vector3): boolean {
    const { camera } = this.host.player;
    const { x, y, z } = _n.copy(p).project(camera);
    return z < 1 && Math.abs(x) < 0.95 && Math.abs(y) < 0.95 && this.canSee(camera.position, p);
  }

  private checkRoundEnd(): void {
    if (this.phase !== 'live' && this.phase !== 'planted') return;
    const vivos = (t: Team): number => this.fighters.filter((f) => f.team === t && this.alive(f)).length;
    const atk = vivos('atk');
    const def = vivos('def');
    // Defesa eliminada com a carga armada e' vitoria por eliminacao: a carga
    // nao explodiu, e o texto "a carga explodiu" mentiria.
    if (def === 0) this.endRound('atk', 'elimination');
    else if (atk === 0 && this.bombState !== 'planted') this.endRound('def', 'elimination');
  }

  // ==================================================================
  // armas no chao
  // ==================================================================

  /** Cai perto de `at`. Com `mao`, sai girando dela; sem, da altura da cintura. */
  private dropWeapon(id: WeaponId, at: THREE.Vector3, mag: number, reserve: number, mao: THREE.Object3D | null = null): void {
    if (WEAPON_DEFS[id].kind !== 'gun') return;
    const i = Math.max(0, this.dropped.findIndex((x) => !x.active));
    const { mesh } = this.dropped[i]!;
    if (mao) {
      mao.updateWorldMatrix(true, false);
      mao.matrixWorld.decompose(mesh.position, mesh.quaternion, _escala);
    } else {
      mesh.position.set(at.x, at.y + 1.05, at.z);
      mesh.rotation.set(0, Math.random() * Math.PI * 2, randRange(-0.6, 0.6));
    }
    this.sortearQueda(mesh.position, at);
    this.rede?.conta({
      t: 'cai', i, a: id, p: v3(mesh.position), r: mesh.quaternion.toArray(), v: v3(_vel), g: v3(_giro), m: noFio(mag), s: noFio(reserve),
    });
    this.cair(i, id, mag, reserve, _vel, _giro);
  }

  /** A arma da vaga `i` sai voando de onde a peca ja' esta'. */
  private cair(i: number, id: WeaponId, mag: number, reserve: number, vel: THREE.Vector3, giro: THREE.Vector3): void {
    const d = this.dropped[i]!, { mesh } = d;
    d.active = true;
    d.id = id;
    d.mag = mag;
    d.reserve = reserve;
    mesh.geometry = armaDeFora(id).geo;
    mesh.material = armaDeFora(id).mat;
    mesh.visible = true;
    d.solta.soltar(vel, giro);
    d.pos.copy(mesh.position);
  }

  /** Meio segundo de voo, de `de` ate' um ponto sorteado perto de `alvo`. Fica em `_vel` e `_giro`. */
  private sortearQueda(de: THREE.Vector3, alvo: THREE.Vector3, rola = 3): void {
    _vel.set((alvo.x + randRange(-0.45, 0.45) - de.x) * 2, randRange(0.3, 1.3), (alvo.z + randRange(-0.45, 0.45) - de.z) * 2);
    _giro.set(randRange(-rola, rola), randRange(-4, 4), randRange(-rola, rola));
  }

  /** O que esta' no ar cai, e onde a arma para e' onde se pega. */
  private updateSoltas(dt: number): void {
    const chao = this.level.paraCorpo, { audio } = this.host;
    for (const d of this.dropped) {
      if (!d.active || d.solta.parada) continue;
      d.solta.update(dt, chao);
      d.pos.copy(d.mesh.position);
      if (d.solta.baque() > 1.4) audio.armaNoChao(d.pos);
    }
    const { solta } = this.carga;
    if (this.bombState === 'dropped' && !solta.parada) {
      solta.update(dt, chao);
      if (solta.baque() > 1.4) audio.armaNoChao(this.bombPos);
    }
    for (const b of this.bots) {
      if (b.alive) continue;
      const q = b.caido(_a);
      if (q > 3) audio.corpoNoChao(_a, clamp(q / 8, 0.35, 1));
    }
  }

  private pegouCarga(f: Fighter): void {
    this.carregar(f);
    if (f === this.you) this.host.ui.radio('', 'Voce pegou a carga', f.team);
  }

  private updatePickups(): void {
    // Carga caida: qualquer atacante que passe por cima pega.
    if (this.bombState === 'dropped') {
      for (const f of this.fighters) {
        if (f.team !== 'atk' || !this.alive(f)) continue;
        if (f === this.bombDropper && this.time - this.bombDropTime < 2) continue;
        const ag = this.agentOf(f);
        if (Math.hypot(ag.position.x - this.bombPos.x, ag.position.z - this.bombPos.z) < 0.9) {
          this.pegouCarga(f);
          this.rede?.conta({ t: 'carga', q: f.id });
          if (f.bot && !f.bot.remoto) { f.bot.stop(); this.reassignCarrier(f.bot); }
          break;
        }
      }
    }
    // Bot sem arma principal passando perto de uma no chao: pega.
    for (const b of this.mentes) {
      if (!b.alive || b.primary) continue;
      const d = this.dropped.find((x) => x.active && WEAPON_DEFS[x.id].compSlot === 1
        && Math.hypot(b.position.x - x.pos.x, b.position.z - x.pos.z) < 1);
      if (d) this.pegarDoChao(this.fighterOf(b)!, d);
    }
  }

  // ==================================================================
  // com gente de longe
  // ==================================================================

  /** Quem cada time tem na mira ou na frente agora: e' o que acende no radar de todo mundo. */
  private readonly vistos: Record<Team, Set<number>> = { atk: new Set(), def: new Set() };
  private vigiaTimer = 0;

  /** Em quem criou a sala: o que cada time esta' vendo. */
  private vigiar(dt: number): void {
    this.vigiaTimer -= dt;
    if (this.vigiaTimer > 0) return;
    this.vigiaTimer = 0.2;
    this.vistos.atk.clear();
    this.vistos.def.clear();
    for (const f of this.fighters) {
      const ag = this.agentOf(f), b = f.bot;
      if (!ag.alive) continue;
      if (b && !b.remoto) { if (b.targetVisible && b.target) this.vistos[f.team].add(b.target.id); continue; }
      const yaw = (b ?? this.host.player).yaw;
      _r.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      for (const e of this.enemiesOf(f.team)) {
        if (!e.alive || this.vistos[f.team].has(e.id)) continue;
        _o.subVectors(e.position, ag.position).setY(0).normalize();
        if (_o.dot(_r) > 0.62 && this.canSee(ag.eye(_a), e.eye(_b))) this.vistos[f.team].add(e.id);
      }
    }
  }

  /** Os relogios da rodada e quem esta' com a mao na carga. `time`: de quem e' o radar. */
  lerRelogios(r: Relogios, time: Team): void {
    r.rodada = this.round;
    r.fase = FASES.indexOf(this.phase);
    r.tempo = this.phaseTime;
    r.compra = this.buyTimeLeft;
    r.carga = this.bombTimer;
    const f = this.planter ?? this.defuser;
    r.mao = f?.id ?? -1;
    r.feito = this.planter ? this.plantProgress : this.defuseProgress;
    r.vistos = 0;
    for (const id of this.vistos[time]) r.vistos |= 1 << id;
  }

  /** Numa visita: acerta os relogios pelos de quem criou a sala. */
  acertarRelogios(r: Relogios): void {
    if (r.rodada !== this.round || FASES[r.fase] !== this.phase) return;
    // Um tico de diferenca e' a rede tremendo, e nao vale um salto no relogio.
    if (Math.abs(this.phaseTime - r.tempo) > 0.2) this.phaseTime = r.tempo;
    if (Math.abs(this.buyTimeLeft - r.compra) > 0.2) this.buyTimeLeft = r.compra;
    if (Math.abs(this.bombTimer - r.carga) > 0.2) this.bombTimer = r.carga;
    // A sua mao na carga corre aqui mesmo.
    if (this.planter !== this.you && this.defuser !== this.you) {
      const f = r.mao === this.you.id ? null : this.quem(r.mao) ?? null;
      const armando = this.phase === 'live';
      this.planter = armando ? f : null;
      this.defuser = armando ? null : f;
      this.plantProgress = this.defuseProgress = r.feito;
    }
    const vistos = this.vistos[this.you.team];
    vistos.clear();
    for (const f of this.fighters) if (r.vistos & (1 << f.id)) vistos.add(f.id);
  }

  /** Como ele esta' agora, pra ir na foto. */
  pose(id: number, p: Pose): void {
    const f = this.quem(id)!, b = f.bot, corpo = b ?? this.host.player, w = corpo.weapon;
    ({ x: p.x, y: p.y, z: p.z } = corpo.position);
    if (b) ({ yaw: p.yaw, pitch: p.pitch } = b.mira);
    else {
      const d = this.host.player.forward(_d);
      p.yaw = Math.atan2(-d.x, -d.z);
      p.pitch = Math.asin(clamp(d.y, -1, 1));
    }
    p.agacha = b ? b.agachado : clamp((PLAYER.heightStand - this.host.player.bodyHeight) / (PLAYER.heightStand - PLAYER.heightCrouch), 0, 1);
    p.lance = b ? b.lance : this.host.lance();
    p.arma = numeroDaArma(w.def.id);
    p.pente = w.ammoInMag;
    p.vida = Math.max(0, corpo.health);
    p.colete = Math.max(0, corpo.armor);
    const r = b?.remoto;
    const mao = f === this.you && this.espelho ? this.useHeld > 0 || this.planter === f || this.defuser === f : this.planter === f || this.defuser === f;
    p.marcas = (corpo.alive ? MARCA.vivo : 0) | (w.reloading ? MARCA.recarrega : 0) | (corpo.helmet ? MARCA.capacete : 0) | (corpo.kit ? MARCA.kit : 0)
      | (mao ? MARCA.usa : 0)
      | (r ? r.marcas & (MARCA.silencio | MARCA.chao) : b ? MARCA.chao | (b.andando ? MARCA.silencio : 0)
        : (this.host.player.grounded ? MARCA.chao : 0) | (this.host.player.walking || this.host.player.crouching ? MARCA.silencio : 0));
  }

  /** Trocou quem joga num assento: alguem chegou, ou saiu e o bot assume dali. */
  assumir(id: number, nome: string, humano: boolean): void {
    const f = this.quem(id), b = f?.bot;
    if (!f || !b) return;
    f.name = b.name = nome;
    f.humano = humano;
    this.prontos.delete(id);
    if (this.espelho) return;
    const saiu = b.remoto !== null && !humano;
    b.remoto = this.rede?.remoto(id) ?? null;
    b.remoto?.nascer(b.position, b.yaw, b.current);
    this.refreshAgentCache();
    this.rede?.conta({ t: 'assento', id, nome, humano });
    if (saiu && b.alive) {
      this.soltarCarga(f);
      b.stop();
      b.equipBest();
      b.frozen = this.phase === 'freeze';
      if (this.phase === 'planted') { if (f.team === 'atk') this.guardarCarga(b); else { b.role = 'retake'; b.goTo([this.bombPos.clone()], false, this.bombPos, this.time); } }
      else if (f.team === 'atk') this.reassignCarrier(b);
      else { b.role = 'hold'; b.goTo([this.map.randomNear(this.map.sites[Math.random() < 0.5 ? 'A' : 'B'].center, 4)], false, null, this.time); }
    }
    this.conferirProntos();
  }

  /** O elenco e as rodadas passadas, pra quem chega no meio da partida. */
  fichas(): Assento[] { return this.fighters.map((f) => ({ id: f.id, nome: f.name, time: f.team, humano: f.humano })); }
  rodadas(id: number): { v: Team; como: ComoAcabou; nossa: boolean }[] {
    const comigo = this.quem(id)?.team === this.you.team;
    return this.historico.map((h) => ({ v: h.vencedor, como: h.como, nossa: h.nossa === comigo }));
  }

  /** O placar do jeito que `id` pode ver: dinheiro e arma, so' do time dele. */
  tabela(id: number): Extract<Acontecimento, { t: 'tabela' }> {
    const time = this.quem(id)?.team;
    return {
      t: 'tabela', linhas: this.fighters.map((f) => {
        const nosso = f.team === time, { weapons } = this.bolsa(f);
        const arma = WEAPON_ORDER.filter((a) => weapons.get(a)!.unlocked && WEAPON_DEFS[a].kind === 'gun')
          .sort((a, b) => WEAPON_DEFS[a].compSlot - WEAPON_DEFS[b].compSlot)[0] ?? null;
        return {
          id: f.id, k: f.kills, d: f.deaths, a: f.assists, dano: Math.round(f.dano), c: f.cabecas, m: f.mvps, p: f.armou, x: f.desarmou,
          grana: nosso ? f.money : null, arma: nosso ? arma : null, ping: f.humano ? Math.round(f.ping) : -1,
        };
      }),
    };
  }

  setPing(id: number, ms: number): void { const f = this.quem(id); if (f) f.ping = ms; }

  /** Em quem criou a sala: alguem de longe pediu isto. */
  pediu(id: number, m: Pedido): void {
    const f = this.quem(id);
    if (!f || !this.deLonge(f) || this.phase === 'over') return;
    const b = f.bot!;
    switch (m.t) {
      case 'pronto': if (this.podePular) this.ficarPronto(f); break;
      case 'tiro': this.tiroDeLonge(f, m); break;
      case 'granada': this.granadaDeLonge(f, m); break;
      case 'compra': this.comprar(f, m.i); break;
      case 'larga': {
        const w = b.weapon;
        if (w.def.kind === 'gun') { w.ammoInMag = Math.min(m.m, w.magSize); if (!w.hasInfiniteReserve) w.reserve = Math.min(m.s, w.def.reserveMax); }
        this.largar(f);
        break;
      }
      case 'pega': {
        const d = this.dropped[m.i]!;
        if (d.active && b.alive && this.phase !== 'freeze' && Math.hypot(d.pos.x - b.position.x, d.pos.z - b.position.z) < 3.2) this.pegarDoChao(f, d);
        break;
      }
    }
  }

  /** Numa visita: quem criou a sala contou que aconteceu isto. */
  aconteceu(a: Acontecimento): void {
    const { player: p, ui, grenades, hud } = this.host;
    const f = 'q' in a && typeof a.q === 'number' ? this.quem(a.q) : undefined;
    switch (a.t) {
      case 'rodada': this.receberRodada(a); break;
      case 'valendo': this.valer(); break;
      case 'prontos': this.prontos.clear(); for (const id of a.q) this.prontos.add(id); break;
      case 'fim': this.fecharRodada(a.v, a.como, f ? { de: f, motivo: a.motivo } : null); break;
      case 'acabou': this.encerrar(); break;
      case 'assento': this.assumir(a.id, a.nome, a.humano); break;
      case 'tabela': for (const l of a.linhas) this.receberLinha(l); break;
      case 'tiro': if (f) this.verTiro(f, a.a, a.o, a.p); break;
      case 'granada': grenades.throw(a.k, _o.set(...a.o), _r.set(...a.v), { id: a.q, team: f?.team ?? null }, a.n); break;
      case 'estoura': grenades.estourar(a.n, a.k, new THREE.Vector3(...a.p), { id: a.q, team: f?.team ?? null }); break;
      case 'abate': {
        const v = this.quem(a.v);
        if (!v || v.diedThisRound) break;
        const golpe: Golpe = { dir: a.dir && new THREE.Vector3(...a.dir), onde: new THREE.Vector3(...a.onde), forca: a.forca };
        if (v === this.you && p.alive) p.takeTacticalHit(p.health + 1, 0, golpe.onde);
        this.caiu(f ?? null, v, a.a, a.c, golpe, a.aj, a.tirei);
        if (f === this.you && v !== this.you) hud.showHitmarker(true, a.c);
        break;
      }
      case 'cai': {
        const { mesh } = this.dropped[a.i]!;
        mesh.position.set(...a.p);
        mesh.quaternion.fromArray(a.r.length === 4 ? a.r : [0, 0, 0, 1]).normalize();
        this.cair(a.i, a.a, a.m, a.s, _vel.set(...a.v), _giro.set(...a.g));
        break;
      }
      case 'sumiu': this.sumirDoChao(this.dropped[a.i]!); break;
      case 'carga': if (f) this.pegouCarga(f); break;
      case 'solta': this.cargaCaiu(_a.set(...a.p), _b.set(...a.de), a.y, _vel.set(...a.v), _giro.set(...a.g)); break;
      case 'armou': if (f) this.armou(f, _a.set(...a.p), a.s, a.y); break;
      case 'desarmou': if (f) this.desarmou(f); break;
      case 'explodiu': this.explodiu(); break;
      case 'dano':
        if (!p.alive) break;
        p.health = a.vida + a.v;
        p.takeTacticalHit(a.v, a.c, _o.set(...a.de).clone());
        break;
      case 'acerto': this.host.showDamage(new THREE.Vector3(...a.p), a.v, false, a.m); break;
      case 'grana': this.you.money = a.tem; ui.moneyDelta(a.v, a.m); break;
      case 'bolsa': this.receberBolsa(a); break;
      case 'radio': this.ouvir(a.q, a.m); break;
      // Estes sao com a sala, e nao com a partida (ver `Online`).
      case 'sala': case 'comecar': break;
    }
  }

  private receberRodada(a: Extract<Acontecimento, { t: 'rodada' }>): void {
    const [atk = 0, def = 0] = a.pontos;
    this.round = a.n;
    for (const l of a.lugares) {
      const f = this.quem(l.id);
      if (!f || f.team === l.time) continue;
      f.team = l.time;
      f.diedThisRound = true;
      if (f.bot) { f.bot.setTeam(l.time); f.bot.strip(); }
    }
    this.playerAgent.team = this.you.team;
    this.refreshAgentCache();
    [this.us, this.them] = this.you.team === 'atk' ? [atk, def] : [def, atk];
    this.zerarRodada();
    for (const l of a.lugares) { const f = this.quem(l.id); if (f) this.nascer(f, _a.set(l.x, 0, l.z), l.yaw); }
    const c = this.quem(a.carga);
    if (c) this.carregar(c);
    this.anunciarRodada();
  }

  private receberLinha(l: Extract<Acontecimento, { t: 'tabela' }>['linhas'][number]): void {
    const f = this.quem(l.id);
    if (!f) return;
    [f.kills, f.deaths, f.assists, f.dano, f.cabecas, f.mvps, f.armou, f.desarmou] = [l.k, l.d, l.a, l.dano, l.c, l.m, l.p, l.x];
    if (l.grana !== null && f !== this.you) f.money = l.grana;
    f.arma = l.arma;
    f.ping = Math.max(0, l.ping);
  }

  /** Tudo que voce carrega, por quem decide. A municao do que voce ja' tinha e' a sua conta que vale. */
  private receberBolsa(a: Extract<Acontecimento, { t: 'bolsa' }>): void {
    const { player: p, audio } = this.host;
    const tem = new Map(a.armas.map((x) => [x.a, x]));
    for (const [id, w] of p.weapons) {
      const x = tem.get(id), tinha = w.available;
      w.unlocked = x !== undefined;
      if (!x) { if (w.isGrenade) w.ammoInMag = 0; continue; }
      if (!a.cheia && tinha && !w.isGrenade && id !== a.usa) continue;
      w.ammoInMag = Math.min(x.m, w.magSize);
      if (!w.hasInfiniteReserve) w.reserve = x.s;
    }
    p.armor = a.colete;
    p.helmet = a.capacete;
    p.kit = a.kit;
    this.you.money = a.grana;
    if (a.usa && p.weapons.get(a.usa)!.available) p.switchWeapon(a.usa);
    else if (a.cheia || !p.weapon.available) p.switchToBest();
    if (a.som === 'compra') audio.buy(); else if (a.som === 'pega') audio.pickup('weapon');
  }

  // ==================================================================
  // compras dos bots
  // ==================================================================

  private botsBuy(): void {
    for (const team of ['atk', 'def'] as Team[]) {
      const time = this.fighters.filter((f) => f.team === team && f.bot && !f.humano);
      const media = time.reduce((s, f) => s + f.money, 0) / Math.max(1, time.length);
      const pistola = this.round === 1 || this.round === COMP.halfRounds + 1;
      const decisiva = this.us === COMP.roundsToWin - 1 || this.them === COMP.roundsToWin - 1;
      const eco = !pistola && !decisiva && media < 2900;
      let sniperNoTime = time.some((f) => f.bot!.primary === 'sniper');

      for (const f of time) {
        const b = f.bot!;
        const gasta = (v: number): boolean => { if (f.money >= v) { f.money -= v; return true; } return false; };
        if (pistola) {
          const r = Math.random();
          if (r < 0.45 && gasta(ECONOMY.armor)) { b.armor = 100; }
          else if (r < 0.75 && gasta(700)) b.give('deagle');
          else { if (gasta(200)) b.give('flash'); if (gasta(300)) b.give('he'); }
          continue;
        }
        if (eco) {
          if (f.money > 1500 && Math.random() < 0.35 && gasta(700)) b.give('deagle');
          continue;
        }
        if (!b.primary) {
          const reserva = 1000 + (team === 'def' ? 400 : 0);
          if (!sniperNoTime && f.money >= 4750 + reserva + 300 && Math.random() < 0.4) {
            gasta(4750); b.give('sniper'); sniperNoTime = true;
          } else if (f.money >= 2700 + 650) { gasta(2700); b.give('rifle'); }
          else if (f.money >= 1250 + 650) { gasta(1250); b.give('smg'); }
          else if (f.money >= 1050 + 400 && Math.random() < 0.4) { gasta(1050); b.give('shotgun'); }
          else if (f.money >= 700 && !b.weapons.get('deagle')!.unlocked) { gasta(700); b.give('deagle'); }
        }
        if (b.armor < 100 || !b.helmet) {
          if (f.money >= ECONOMY.armorHelmet && gasta(precoNaLoja('vesthelm', b.armor, b.helmet))) { b.armor = 100; b.helmet = true; }
          else if (b.armor < 100 && gasta(ECONOMY.armor)) b.armor = 100;
        }
        if (team === 'def' && !b.kit && f.money >= ECONOMY.kit + 300 && Math.random() < 0.6 && gasta(ECONOMY.kit)) b.kit = true;
        const nades: WeaponId[] = ['smoke', 'flash', 'he', 'flash'];
        for (const g of nades) {
          const max = g === 'flash' ? 2 : 1;
          if (b.grenades(g) < max && f.money >= WEAPON_DEFS[g].price + 200 && gasta(WEAPON_DEFS[g].price)) b.give(g);
        }
      }
    }
    for (const b of this.mentes) if (b.alive) b.equipBest();
  }

  // ==================================================================
  // cabeca dos times
  // ==================================================================

  private cellPt(c: Cell): THREE.Vector3 { return this.terreno.ponto(c); }

  private planRound(): void {
    // ---- ataque ----
    this.atkSite = Math.random() < 0.5 ? 'A' : 'B';
    const atkBots = this.mentes.filter((b) => b.team === 'atk' && b.alive);
    const r = Math.random();
    this.atkStyle = r < 0.22 ? 'rush' : r < 0.5 ? 'split' : 'default';
    this.executeAt = this.atkStyle === 'rush' ? 0 : randRange(20, 40);
    const duas = ROTAS_DO_SITE[this.atkSite], cara = Math.random() < 0.5 ? 0 : 1;
    const principal = duas[cara], secundaria = duas[1 - cara]!;
    const outroSite: SiteName = this.atkSite === 'A' ? 'B' : 'A';
    // O lobo solitario nunca e' o portador: a carga tem que ir com o time.
    const semCarga = atkBots.filter((b) => !b.carrying);
    const lobo = this.atkStyle === 'default' && atkBots.length >= 3 ? semCarga[semCarga.length - 1] : undefined;
    const rotas = atkBots.map((b, i) => {
      if (b === lobo) return pick(ROTAS_DO_SITE[outroSite]);
      return this.atkStyle === 'split' && i % 2 === 1 ? secundaria : principal;
    });
    const ocupados: THREE.Vector3[] = [];
    atkBots.forEach((b, i) => {
      const rota = rotas[i]!;
      // O lobo solitario: vai fazer barulho do outro lado.
      b.role = b === lobo ? 'lurk' : 'stage';
      const R = ROTAS[rota]!;
      const pts = R.pts.map((c) => this.cellPt(c));
      if (this.atkStyle === 'rush') {
        pts.push(this.cellPt(R.entry), this.map.randomNear(this.map.sites[this.atkSite].center, 2));
        b.role = 'exec';
      } else pts.push(this.lugarDeEspera(rota, ocupados));
      b.goTo(pts, false, this.cellPt(R.entry), this.time);
      b.plan = rota;
    });
    const por = ROTAS[principal]!.nome;
    this.radioTeam('atk', pick(atkBots)?.name ?? '', this.atkStyle === 'rush' ? `Correria no ${this.atkSite}, sem parar!`
      : this.atkStyle === 'split' ? `${this.atkSite} pelos dois lados: ${por} e ${ROTAS[secundaria]!.nome}` : `${this.atkSite} pelo ${por}. Espera a chamada!`);

    // ---- defesa ----
    const defBots = this.mentes.filter((b) => b.team === 'def' && b.alive);
    this.palpites = Object.keys(ROTAS).filter(() => Math.random() < 0.35)
      .map((rota) => ({ quando: randRange(12, 32), onde: pick(this.terreno.espera(rota).slice(0, 3)), chave: `palpite ${rota}` }));
    const esquemas: ('A' | 'B' | 'M')[][] = [
      ['A', 'B', 'M', 'A', 'B'], ['A', 'B', 'A', 'M', 'A'], ['B', 'A', 'B', 'M', 'B'], ['A', 'B', 'A', 'B', 'B'],
    ];
    const esquema = pick(esquemas);
    const usados: Record<'A' | 'B' | 'M', number> = { A: 0, B: 0, M: 0 };
    // Quem tem sniper segura o meio, que e' o corredor mais comprido.
    defBots.sort((a, b) => (b.primary === 'sniper' ? 1 : 0) - (a.primary === 'sniper' ? 1 : 0));
    defBots.forEach((b, i) => {
      let lugar = esquema[i % esquema.length]!;
      if (b.primary === 'sniper') lugar = Math.random() < 0.6 ? 'M' : lugar;
      const lista = HOLDS[lugar];
      const h = lista[usados[lugar]++ % lista.length]!;
      b.role = `hold${lugar}`;
      b.crouching = Math.random() < 0.3;
      b.goTo([this.cellPt(h.at)], false, this.cellPt(h.look), this.time);
    });
    // O time diz onde vai estar: e' assim que da' pra saber qual lado ficou fraco.
    const quem = (l: string): string => defBots.filter((b) => b.role === `hold${l}`).map((b) => b.name).join(' e ');
    this.radioTeam('def', defBots[0]?.name ?? '', (['A', 'B', 'M'] as const)
      .filter((l) => quem(l)).map((l) => `${quem(l)} no ${l === 'M' ? 'meio' : l}`).join(', '));
  }

  /** O melhor esconderijo da rota que ainda esta' livre. */
  private lugarDeEspera(rota: string, ocupados: THREE.Vector3[]): THREE.Vector3 {
    const lista = this.terreno.espera(rota);
    const p = lista.find((q) => ocupados.every((o) => o.distanceTo(q) > 1.5)) ?? pick(lista);
    ocupados.push(p);
    return p;
  }

  /** O portador mudou (pegou do chao): ele vai pra area do plano. */
  private reassignCarrier(b: Bot): void {
    if (this.executed || this.phase !== 'live') {
      b.role = 'plant-go';
      b.goTo([this.map.randomNear(this.map.sites[this.atkSite].center, 2)], false, null, this.time);
    } else {
      const R = ROTAS[ROTAS_DO_SITE[this.atkSite][0]!]!;
      b.role = 'stage';
      b.plan = ROTAS_DO_SITE[this.atkSite][0]!;
      const aliados = this.bots.filter((o) => o !== b && o.alive && o.team === 'atk').map((o) => o.position);
      b.goTo([this.lugarDeEspera(b.plan, aliados)], false, this.cellPt(R.entry), this.time);
    }
  }

  private teamBrain(): void {
    if (this.phase === 'live') {
      this.attackBrain();
      this.defenseBrain();
    } else if (this.phase === 'planted') {
      this.postPlantBrain();
    }
  }

  private attackBrain(): void {
    const atkBots = this.mentes.filter((b) => b.team === 'atk' && b.alive);
    const site = this.map.sites[this.atkSite];
    const restante = this.phaseTime;

    // Carga caida: o atacante mais perto vai buscar (se houver gente perto, que va').
    if (this.bombState === 'dropped') {
      // Quem largou de proposito (G) quer que um bot leve.
      const gentePerto = this.fighters.some((f) => f.humano && f.team === 'atk' && f !== this.bombDropper
        && this.alive(f) && this.onde(f).distanceTo(this.bombPos) < 10);
      if (!gentePerto) {
        let melhor: Bot | null = null;
        let md = Infinity;
        for (const b of atkBots) {
          const d = b.position.distanceTo(this.bombPos);
          if (d < md) { md = d; melhor = b; }
        }
        if (melhor && melhor.role !== 'fetch') {
          melhor.role = 'fetch';
          melhor.goTo([this.bombPos.clone()], false, null, this.time);
        }
      }
    }

    // Hora de entrar: no tempo marcado, cedo se o relogio apertar, ou assim que sobrar gente.
    const vivos = (t: Team): number => this.fighters.filter((f) => f.team === t && this.alive(f)).length;
    if (!this.executed && (this.liveElapsed >= this.executeAt || restante < 38
      || (this.liveElapsed > 8 && vivos('atk') >= vivos('def') + 2))) {
      this.executed = true;
      this.executouEm = this.liveElapsed;
      this.distribuirLances(atkBots);
      this.radioTeam('atk', pick(atkBots)?.name ?? '', `Vamos pro ${this.atkSite}!`);
    }
    if (this.executed) this.jogarLances();
    // Quem corre junto com a granada chega antes dela: o time sai quando a fumaca esta' no ar.
    if (this.executed && !this.entrou && (this.atkStyle === 'rush' || this.liveElapsed - this.executouEm > 5
      || ![...this.lances].some(([b, fila]) => b.throwing || fila.some((l) => l.tipo === 'smoke' && !l.depois)))) {
      this.entrou = true;
      this.entrouEm = this.liveElapsed;
      for (const b of atkBots) if (b.role === 'stage') this.entrar(b);
    }

    for (const b of atkBots) {
      // Portador: entra quando o time entra, e arma assim que chegar.
      if (this.carrier?.bot === b && this.bombState === 'carried' && b.task === 'none') {
        const naArea = this.map.siteAt(b.position.x, b.position.z);
        if (!this.entrou) {
          // segue o grupo
        } else if (naArea) {
          const local = this.map.sites[naArea];
          if (b.role !== 'plant') {
            b.role = 'plant';
            const spot = local.plantSpots[Math.floor(Math.random() * Math.min(4, local.plantSpots.length))]!;
            b.goTo([spot], true, null, this.time);
          } else if (b.idle && !b.targetVisible) {
            b.task = 'plant';
          }
        } else if (b.idle || b.role !== 'plant-go') {
          b.role = 'plant-go';
          b.goTo([this.map.randomNear(site.center, 2)], false, null, this.time);
        }
      }
      // Lobo: barulho do outro lado um pouco antes da entrada de verdade, e depois volta pro time.
      if (b.role === 'lurk' && !this.executed && this.liveElapsed > this.executeAt - 4) {
        const { entry } = ROTAS[b.plan]!;
        if (!this.jogar(b, 'he', this.cellPt(entry), 'isca')) this.jogar(b, 'flash', this.terreno.noAlto(entry), 'isca');
      }
      if (b.role === 'lurk' && this.executed && this.liveElapsed > this.executeAt + 10) {
        b.role = 'exec';
        b.goTo([this.map.randomNear(site.center, 3)], false, this.cellPt(RETOMADA[this.atkSite]), this.time);
      }
      // Chegou e nao ha' nada: anda pela area em vez de virar estatua.
      if (b.role === 'exec' && b.idle && !b.targetVisible && Math.random() < 0.08) {
        b.goTo([this.map.randomNear(site.center, 3)], true, this.cellPt(RETOMADA[this.atkSite]), this.time);
      }
      // Granada de oportunidade: inimigo lembrado e escondido, perto.
      this.maybeNadeLastKnown(b);
    }
  }

  /** A chamada: cada granada da rota vai pra quem tem uma e esta' mais perto do ponto de onde ela sai. */
  private distribuirLances(atkBots: Bot[]): void {
    this.lances.clear();
    for (const rota of new Set(atkBots.map((b) => b.plan))) {
      const R = ROTAS[rota];
      if (!R || R.site !== this.atkSite) continue;
      for (const l of R.lances) {
        const de = this.cellPt(l.de);
        let dono: Bot | null = null, menor = Infinity;
        for (const b of atkBots) {
          // A carga entra com o time.
          if (b.plan !== rota || b.carrying || (b.role !== 'stage' && b.role !== 'exec' && b.role !== 'lance')) continue;
          const fila = this.lances.get(b) ?? [];
          if (b.grenades(l.tipo) <= fila.filter((f) => f.tipo === l.tipo).length) continue;
          // Quem ja' tem uma so' pega outra se for do mesmo lugar, ou se nao houver mais ninguem.
          const d = b.position.distanceTo(de) + (fila.some((f) => f.de.join() !== l.de.join()) ? 30 : 0);
          if (d < menor) { menor = d; dono = b; }
        }
        if (!dono) continue;
        this.lances.set(dono, [...this.lances.get(dono) ?? [], l]);
        if (dono.role === 'lance') continue;
        dono.role = 'lance';
        dono.goTo([...(this.atkStyle === 'rush' ? R.pts.map((c) => this.cellPt(c)) : []), de], false, this.cellPt(l.em), this.time);
      }
    }
  }

  private jogarLances(): void {
    const faz = this.liveElapsed - this.executouEm, pressa = this.atkStyle === 'rush';
    for (const [b, fila] of this.lances) {
      const l = fila[0];
      if (!b.alive || b.role !== 'lance' || !l || faz > (pressa ? 20 : 12)) {
        if (b.throwing) continue;
        this.lances.delete(b);
        if (b.role === 'lance') this.entrar(b);
        continue;
      }
      if (b.throwing || b.targetVisible || !b.idle) continue;
      const de = this.cellPt(l.de);
      if (Math.hypot(b.position.x - de.x, b.position.z - de.z) > 1.2) {
        b.goTo([de], false, this.cellPt(l.em), this.time);
        continue;
      }
      // O clarao estoura com o time chegando na porta; antes disso so' avisa que ele vem.
      if (l.tipo === 'flash' && !pressa && !(this.entrou && this.liveElapsed - this.entrouEm > 1.2)) continue;
      b.throwGrenade(l.tipo, this.terreno.alvo(l), 'lance');
      fila.shift();
    }
  }

  private entrar(b: Bot): void {
    const sua = ROTAS[b.plan], rota = sua?.site === this.atkSite ? sua : ROTAS[ROTAS_DO_SITE[this.atkSite][0]]!;
    // Dentro da area, de olho em quem vem retomar — e nao no centro dela, que no B e' um
    // contentor a um metro do nariz.
    b.goTo([this.cellPt(rota.entry), this.map.randomNear(this.map.sites[this.atkSite].center, 3)], false, this.cellPt(RETOMADA[this.atkSite]), this.time);
    b.role = 'exec';
  }

  /** Granada com nome: cada jogada sai uma vez por rodada, seja de quem for. */
  private jogar(b: Bot, kind: GrenadeKind, alvo: THREE.Vector3, chave: string): boolean {
    if (b.throwing || b.targetVisible || b.grenades(kind) <= 0) return false;
    if (this.utilUsed.has(chave) || this.utilUsed.has(`${chave}/${b.id}`)) return false;
    const d = Math.hypot(b.position.x - alvo.x, b.position.z - alvo.z);
    if (d < (kind === 'he' ? 7 : 5) || d > 27 || !b.throwGrenade(kind, alvo, chave)) return false;
    this.utilUsed.add(chave);
    return true;
  }

  botDesistiu(bot: Bot, jogada: string, semAngulo: boolean): void {
    if (!jogada) return;
    this.utilUsed.delete(jogada);
    if (semAngulo) this.utilUsed.add(`${jogada}/${bot.id}`);
    if (this.heNaCarga.quem === bot.id) this.heNaCarga.quem = -1;
  }

  private defenseBrain(): void {
    const defBots = this.mentes.filter((b) => b.team === 'def' && b.alive);
    // Rotacao: duas confirmacoes numa area chamam ajuda da outra.
    for (const site of ['A', 'B'] as SiteName[]) {
      if (this.rotated[site] || this.contactCount[site] < 2) continue;
      this.rotated[site] = true;
      const outro: SiteName = site === 'A' ? 'B' : 'A';
      const candidatos = defBots.filter((b) => b.role === `hold${outro}` || b.role === 'holdM');
      // Fica um segurando a outra area: rotacionar todo mundo e' o que o
      // ataque falso quer.
      candidatos.sort(() => Math.random() - 0.5);
      const vao = candidatos.slice(0, Math.max(1, candidatos.length - 1));
      for (const b of vao) {
        b.role = `hold${site}`;
        const h = pick(HOLDS[site]);
        b.goTo([this.cellPt(RETOMADA[site]), this.cellPt(h.at)], false, this.cellPt(h.look), this.time);
      }
      if (vao.length) this.radioTeam('def', vao[0]!.name, `Indo ajudar no ${site}`);
    }
    for (const p of this.palpites) {
      const faz = this.liveElapsed - p.quando;
      if (faz > 0 && faz < 4) defBots.some((b) => b.idle && this.jogar(b, 'he', p.onde, p.chave));
    }
    // Gente chegando: estilhaco e clarao em quem vem, fumaca na passagem.
    for (const [reg, { onde, quando }] of this.ouvido) {
      const u = UTIL_DEFESA[reg];
      // No comeco da regiao ele ainda nao esta' chegando: a granada estouraria no vazio.
      if (!u || this.time - quando > 1 || onde.distanceTo(this.cellPt(u.pega)) > 15) continue;
      for (const b of defBots) {
        if (this.jogar(b, 'he', this.cellPt(u.pega), `he ${reg}`)) continue;
        if (this.jogar(b, 'flash', this.terreno.noAlto(u.pega), `flash ${reg}`)) continue;
        this.jogar(b, 'smoke', this.cellPt(u.fecha), `smoke ${reg}`);
      }
    }
    for (const b of defBots) {
      this.maybeNadeLastKnown(b);
      // Sem nada a fazer depois de muito tempo, quem esta' no meio vai pra
      // area menos defendida.
      if (b.role === 'holdM' && this.liveElapsed > 60 && b.idle && Math.random() < 0.02) {
        const s: SiteName = Math.random() < 0.5 ? 'A' : 'B';
        const h = pick(HOLDS[s]);
        b.role = `hold${s}`;
        b.goTo([this.cellPt(h.at)], true, this.cellPt(h.look), this.time);
      }
    }
  }

  /**
   * Onde guardar a carga armada: celulas com visada pra ELA, entre 5 e 18 m,
   * de preferencia encostadas em cobertura e afastadas umas das outras.
   *
   * Antes cada atacante ia pra um ponto fixo olhando pra uma entrada. Quem
   * chegasse pela outra — ou por tras — desarmava fora do campo de visao.
   * Olhando pra carga, quem for desarmar tem que entrar no quadro.
   */
  private postosDeGuarda(n: number): THREE.Vector3[] {
    const nav = this.map.nav;
    const alvo = _a.set(this.bombPos.x, this.bombPos.y + 0.5, this.bombPos.z);
    const { c: bc, r: br } = nav.cellOf(this.bombPos.x, this.bombPos.z);
    const cand: { p: THREE.Vector3; nota: number }[] = [];
    const olho = new THREE.Vector3();
    const lado = new THREE.Vector3();
    for (let r = br - 9; r <= br + 9; r++) {
      for (let c = bc - 9; c <= bc + 9; c++) {
        if (!nav.walkable(c, r)) continue;
        const p = nav.center(c, r);
        const d = Math.hypot(p.x - this.bombPos.x, p.z - this.bombPos.z);
        if (d < 5 || d > 18) continue;
        olho.set(p.x, 1.6, p.z);
        if (!this.level.hasLineOfSight(olho, alvo)) continue;
        // Visada raspando a quina nao serve: com o balanco do olhar, o bot
        // passava metade do tempo encarando a aresta da parede. Exige folga
        // dos dois lados.
        const px = -(alvo.z - p.z) / d * 0.4, pz = (alvo.x - p.x) / d * 0.4;
        if (!this.level.hasLineOfSight(lado.set(p.x + px, 1.6, p.z + pz), alvo)) continue;
        if (!this.level.hasLineOfSight(lado.set(p.x - px, 1.6, p.z - pz), alvo)) continue;
        let cobertura = 0;
        if (!nav.walkable(c + 1, r)) cobertura++;
        if (!nav.walkable(c - 1, r)) cobertura++;
        if (!nav.walkable(c, r + 1)) cobertura++;
        if (!nav.walkable(c, r - 1)) cobertura++;
        const nota = Math.min(cobertura, 2) - Math.abs(d - 10) * 0.08 + Math.random() * 0.6;
        cand.push({ p, nota });
      }
    }
    cand.sort((a, b) => b.nota - a.nota);
    const out: THREE.Vector3[] = [];
    for (const k of cand) {
      if (out.length >= n) break;
      if (out.some((o) => o.distanceTo(k.p) < 5)) continue;
      out.push(k.p);
    }
    return out;
  }

  /** Manda o atacante pro posto livre mais perto, olhando pra carga. */
  private guardarCarga(b: Bot): void {
    let melhor = -1;
    let md = Infinity;
    this.postos.forEach((p, i) => {
      const d = p.distanceTo(b.position);
      if (d < md) { md = d; melhor = i; }
    });
    b.role = 'post';
    b.task = 'none';
    if (melhor < 0) b.goTo([this.map.randomNear(this.bombPos, 4)], false, this.bombPos, this.time);
    else b.goTo([this.postos[melhor]!], false, this.postosOlhar[melhor]!, this.time);
  }

  /**
   * Pra onde um posto pos-plant olha. Olhando so' a carga, a retomada entrava
   * pelo lado, fora do campo de visao: num 3 contra 2 medido, o defensor via
   * primeiro 75 vezes contra 30. A direcao escolhida e' a que poe mais coisa a
   * menos de 55 graus do centro do olhar — a carga e o ponto onde cada entrada
   * da area aparece pra quem esta' no posto. Ouvir o desarme continua virando
   * o bot pra carga (`postPlantBrain`).
   */
  private olharDoPosto(p: THREE.Vector3, site: SiteName): THREE.Vector3 {
    const olho = new THREE.Vector3(p.x, 1.66, p.z);
    const alvos: { x: number; z: number; peso: number }[] = [{ x: this.bombPos.x, z: this.bombPos.z, peso: 1.5 }];
    const entradas: [Cell, number][] = [[RETOMADA[site], 2]];
    for (const R of Object.values(ROTAS)) if (R.site === site) entradas.push([R.entry, 1]);
    const ap = new THREE.Vector3();
    for (const [cel, peso] of entradas) {
      if (pontoDeAparicao(this, this.cellPt(cel), olho, ap)) alvos.push({ x: ap.x, z: ap.z, peso });
    }
    const meia = 55 * Math.PI / 180;
    const paraCarga = Math.atan2(this.bombPos.x - p.x, this.bombPos.z - p.z);
    let melhor = paraCarga, nota = -Infinity;
    for (let i = 0; i < 36; i++) {
      const a = i * Math.PI / 18;
      let n = 0;
      for (const t of alvos) if (Math.abs(angleDiff(a, Math.atan2(t.x - p.x, t.z - p.z))) <= meia) n += t.peso;
      n -= Math.abs(angleDiff(a, paraCarga)) * 0.01; // desempate: o mais perto da carga
      if (n > nota) { nota = n; melhor = a; }
    }
    // Um ponto nessa direcao que se enxergue, pro olhar ter onde pousar.
    for (const d of [10, 7, 5, 3]) {
      const q = new THREE.Vector3(p.x + Math.sin(melhor) * d, 0, p.z + Math.cos(melhor) * d);
      if (this.level.hasLineOfSight(olho, _b.set(q.x, 1.5, q.z))) return q;
    }
    return this.bombPos.clone();
  }

  private planPostPlant(): void {
    if (!this.bombSite) return;
    const site = this.bombSite;
    const atk = this.mentes.filter((b) => b.team === 'atk' && b.alive);
    this.postos = this.postosDeGuarda(Math.max(atk.length, 3));
    this.postosOlhar = this.postos.map((p) => this.olharDoPosto(p, site));
    atk.forEach((b, i) => {
      // Faltando posto (area apertada), um lugar livre perto da carga.
      const at = this.postos[i] ?? this.map.randomNear(this.bombPos, 3);
      b.role = 'post';
      b.task = 'none';
      b.goTo([at], false, this.postosOlhar[i] ?? this.bombPos, this.time);
    });
    const def = this.mentes.filter((b) => b.team === 'def' && b.alive);
    def.forEach((b) => {
      b.role = 'retake';
      const dist = b.position.distanceTo(this.bombPos);
      const pts = dist > 18 ? [this.cellPt(RETOMADA[site]), this.bombPos.clone()] : [this.bombPos.clone()];
      b.goTo(pts, false, this.bombPos, this.time);
    });
    this.radioTeam('def', def[0]?.name ?? '', `Carga no ${site}! Retomada!`);
  }

  private postPlantBrain(): void {
    // ---- ataque: estao desarmando? Corre pra carga, mirando nela ----
    // Quem ouve o desarme vai la' na hora. Antes so' virava a cabeca, e o
    // olhar voltava pro ponto fixo 2.5 s depois.
    const desarmando = this.defuser !== null && this.defuser.team === 'def';
    for (const b of this.mentes) {
      if (b.team !== 'atk' || !b.alive) continue;
      const d = b.position.distanceTo(this.bombPos);
      // Granada em cima de quem desarma; e quem jogou espera ela estourar antes de correr pra la'.
      if (desarmando && d < BOTS.hearBomb && this.jogar(b, 'he', this.bombPos, 'heNaCarga')) this.heNaCarga = { quem: b.id, quando: this.time };
      if (this.heNaCarga.quem === b.id && this.time - this.heNaCarga.quando < BOTS.windup + GRENADES.heFuse + 0.1) continue;
      if (desarmando && d < BOTS.hearBomb && !b.targetVisible && b.role !== 'impedir') {
        b.role = 'impedir';
        b.goTo([this.bombPos.clone()], false, this.bombPos, this.time, true);
        this.radio(b, 'Estao desarmando! Indo na carga!', 'impedir');
      } else if (b.role === 'impedir' && !desarmando && (b.idle || d < 3)) {
        // O desarme parou: volta pra um posto, em vez de ficar em cima da carga.
        this.guardarCarga(b);
      }
      this.maybeNadeLastKnown(b);
    }

    const def = this.mentes.filter((b) => b.team === 'def' && b.alive);
    const atkVivos = this.fighters.filter((f) => f.team === 'atk' && this.alive(f));
    // Desarmar: o defensor mais perto, quando ninguem dele ve' inimigo — ou
    // de qualquer jeito, se o tempo nao der pra esperar.
    const tempoCurto = this.bombTimer < COMP.defuseTimeKit + 2;
    let candidato: Bot | null = null;
    let md = Infinity;
    for (const b of def) {
      const d = b.position.distanceTo(this.bombPos);
      if (d < md) { md = d; candidato = b; }
    }
    const alguemVendo = def.some((b) => b.targetVisible);
    for (const b of def) {
      // Retomada: clarao na area antes de entrar, e fumaca na carga pra desarmar dentro dela.
      if (atkVivos.length > 0 && this.bombTimer > COMP.defuseTimeKit + 4) {
        const d = b.position.distanceTo(this.bombPos);
        if (d < 20 && this.jogar(b, 'flash', _b.copy(this.bombPos).setY(2), 'claraoNaRetomada')) continue;
        if (d < 16 && this.jogar(b, 'smoke', this.bombPos, 'fumacaNaCarga')) continue;
      }
      if (b === candidato && (!alguemVendo || tempoCurto || atkVivos.length === 0)) {
        if (b.position.distanceTo(this.bombPos) <= COMP.defuseRange) {
          if (b.task !== 'defuse') { b.task = 'defuse'; b.stop(); this.radioTeam('def', b.name, 'Desarmando!'); }
        } else if (b.idle || b.role !== 'defuse') {
          b.role = 'defuse';
          b.goTo([this.bombPos.clone()], false, this.bombPos, this.time);
        }
      } else if (b.task === 'defuse') {
        b.task = 'none';
      } else if (b.idle && !b.targetVisible) {
        // Varre a area em volta da carga.
        b.goTo([this.map.randomNear(this.bombPos, 3)], true, this.bombPos, this.time);
      }
      this.maybeNadeLastKnown(b);
    }
  }

  /** Granada no ultimo lugar onde o inimigo foi visto, se fizer sentido. */
  private maybeNadeLastKnown(b: Bot): void {
    if (b.targetVisible || !b.lastKnown || b.throwing) return;
    const idade = this.time - b.lastKnownTime;
    if (idade < 0.8 || idade > 4) return;
    const d = b.position.distanceTo(b.lastKnown);
    if (d < 7 || d > 22 || Math.random() > 0.05) return;
    if (b.grenades('he') > 0) b.throwGrenade('he', b.lastKnown);
    else if (b.grenades('flash') > 0 && d > 10) b.throwGrenade('flash', _a.copy(b.lastKnown).setY(1.8));
  }

  /** Tarefas longas dos bots: armar e desarmar levam tempo parado. */
  private updateBotTasks(dt: number): void {
    for (const b of this.mentes) {
      if (!b.alive) continue;
      const f = this.fighterOf(b)!;
      if (b.task === 'plant') {
        const site = this.map.siteAt(b.position.x, b.position.z);
        if (!site || this.carrier !== f || this.phase !== 'live' || b.targetVisible) {
          b.task = 'none';
          if (this.planter === f) { this.planter = null; this.plantProgress = 0; }
          continue;
        }
        if (this.planter !== f) { this.planter = f; this.plantProgress = 0; }
        this.plantProgress += dt;
        this.bombNoise(dt, f, b.position, false);
        if (this.plantProgress >= COMP.plantTime) { b.task = 'none'; this.plant(f, b.position, site); }
      } else if (b.task === 'defuse') {
        if (this.bombState !== 'planted' || b.position.distanceTo(this.bombPos) > COMP.defuseRange + 0.4) {
          b.task = 'none';
          continue;
        }
        if (this.defuser !== f) { this.defuser = f; this.defuseProgress = 0; }
        this.defuseProgress += dt;
        this.bombNoise(dt, f, b.position, true);
        if (this.defuseProgress >= (b.kit ? COMP.defuseTimeKit : COMP.defuseTime)) this.defuse(f);
      } else if (this.defuser === f) {
        this.defuser = null;
        this.defuseProgress = 0;
      }
    }
  }

  // ==================================================================
  // BotWorld
  // ==================================================================

  private allAgents: Agent[] = [];
  private teamCache: Record<Team, Agent[]> = { atk: [], def: [] };
  private enemyCache: Record<Team, Agent[]> = { atk: [], def: [] };

  private refreshAgentCache(): void {
    this.allAgents = [this.playerAgent, ...this.bots];
    this.mentes = this.bots.filter((b) => !b.remoto);
    this.teamCache.atk = this.allAgents.filter((a) => a.team === 'atk');
    this.teamCache.def = this.allAgents.filter((a) => a.team === 'def');
    this.enemyCache.atk = this.teamCache.def;
    this.enemyCache.def = this.teamCache.atk;
  }

  get agents(): readonly Agent[] {
    if (this.allAgents.length === 0 || this.teamCache.atk.some((a) => a.team !== 'atk')) this.refreshAgentCache();
    return this.allAgents;
  }

  enemiesOf(team: Team): readonly Agent[] {
    void this.agents;
    return this.enemyCache[team];
  }

  alliesOf(team: Team): readonly Agent[] {
    void this.agents;
    return this.teamCache[team];
  }

  canSee(from: THREE.Vector3, to: THREE.Vector3): boolean {
    return this.level.hasLineOfSight(from, to)
      && (from.distanceToSquared(to) < GRENADES.smokeTouch ** 2 || !this.host.grenades.blocksSight(from, to));
  }

  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    return this.map.nav.findPath(from, to);
  }

  /** De onde sai o tracer: vale pros `botShoot` que vem logo depois do `botFired`. */
  private bocaDoTiro = new THREE.Vector3();

  botFired(bot: Bot, weapon: Weapon): void {
    // Pelos olhos dele, a arma que aparece e' a da tela: o clarao e a capsula saem dela.
    const naTela = bot === this.spectating;
    const at = this.bocaDoTiro;
    if (naTela) at.copy(this.host.tiroNaTela(weapon)); else bot.muzzle(at);
    if (weapon.isMelee) { this.host.audio.knifeSwing(false, at); return; }
    this.host.audio.shot(weapon.def.id, naTela ? undefined : at);
    if (!naTela) this.host.effects.muzzleBlast(at, _d.set(-Math.sin(bot.yaw), 0, -Math.cos(bot.yaw)), 0.55 * weapon.def.muzzleScale, true);
    if (!naTela && weapon.def.id !== 'shotgun' && weapon.def.id !== 'sniper') {
      _d.set(Math.cos(bot.yaw), 0.9, -Math.sin(bot.yaw)).multiplyScalar(randRange(1.5, 2.4));
      this.host.effects.ejectShell(weapon.def.id, _b.copy(at).lerp(bot.eye(_n), 0.4), _d, false);
    }
    this.noise(at, bot.team, BOTS.hearShot);
    this.abrirTiro(bot, weapon);
  }

  botShoot(bot: Bot, origin: THREE.Vector3, dir: THREE.Vector3, weapon: Weapon): void {
    const { def } = weapon;
    const max = Math.min(def.range, ALCANCE);
    let closest = this.level.tocar(origin, dir, max, _n);
    let hit: Agent | null = null;
    let group: HitGroup = 'chest';
    for (const a of this.enemiesOf(bot.team)) {
      if (!a.alive) continue;
      const t = a.silhueta.toca(origin, dir, closest, weapon.isMelee ? MELEE.folga : 0);
      if (t >= 0) { closest = t; hit = a; group = a.silhueta.grupo; }
    }
    const victim = hit && this.fighterOf(hit)!;
    if (this.disparo) {
      this.disparo.o = v3(origin);
      this.disparo.p.push(chumboNoFio(dir, closest, victim?.id ?? -1, group));
    }
    const ponto = this.verChumbo(bot, origin, dir, def, closest, max, victim, group);
    if (victim) this.applyWeapon(this.fighterOf(bot)!, victim, def, group, closest, 1, bot.eye(_d), ponto);
  }

  /** O que um chumbo dos outros faz na tela: sangue ou marca, risco no ar, zunido. Devolve onde bateu. */
  private verChumbo(
    bot: Bot, origin: THREE.Vector3, dir: THREE.Vector3, def: WeaponDef, longe: number, max: number, victim: Fighter | null, group: HitGroup,
  ): THREE.Vector3 {
    const { effects, audio } = this.host;
    const parede = this.level.tocada, melee = def.kind === 'melee';
    const ponto = _b.copy(origin).addScaledVector(dir, longe);
    if (victim) {
      effects.blood(ponto, dir, group === 'head');
      if (victim === this.you) audio.hitFlesh(group === 'head');
      if (melee) audio.knifeHit(true, ponto);
    } else if (longe < max) {
      if (melee) audio.knifeHit(false, ponto); else effects.impact(ponto, _n, dir, parede);
    }
    if (melee) return ponto;
    if (Math.random() < 0.7) effects.tracer(this.bocaDoTiro, ponto);
    // Passou rente a` sua cabeca e nao pegou: da' pra ouvir, e saber de que lado veio.
    if (!victim && this.playerAgent.alive && bot.team !== this.you.team) {
      const olho = this.host.player.eyePosition;
      const t = _a.subVectors(olho, origin).dot(dir);
      if (t > 3 && t < longe + 1 && _a.copy(origin).addScaledVector(dir, t).distanceToSquared(olho) < 1.5) audio.zunido(_a);
    }
    return ponto;
  }

  /** O tiro do bot de agora, juntando os chumbos pra ir num recado so'. */
  private disparo: Extract<Acontecimento, { t: 'tiro' }> | null = null;

  private abrirTiro(bot: Bot, weapon: Weapon): void {
    if (this.rede && !this.espelho && !bot.remoto) this.disparo = { t: 'tiro', q: bot.id, a: weapon.def.id, o: [0, 0, 0], p: [], forte: false };
  }

  private contarTiro(): void {
    if (this.disparo) this.rede?.conta(this.disparo);
    this.disparo = null;
  }

  /** O tiro de quem joga noutra maquina, com os chumbos que ela contou. */
  private verTiro(f: Fighter, id: WeaponId, o: V3, p: readonly ChumboNoFio[]): void {
    const { bot } = f;
    if (!bot?.alive) return;
    const weapon = bot.weapons.get(id)!, max = Math.min(weapon.def.range, ALCANCE);
    this.botFired(bot, weapon);
    for (const [x, y, z, longe, alvo, grupo] of p) {
      const parede = this.level.tocar(_o.set(...o), _r.set(x, y, z), max, _n);
      const victim = this.quem(alvo) ?? null;
      this.verChumbo(bot, _o, _r, weapon.def, victim ? longe : parede, max, victim, GRUPOS[grupo] ?? 'chest');
    }
  }

  /**
   * Alguem atirou na pagina dele, que ja' disse em quem pegou: cada um acerta os corpos que VE'.
   * Aqui se confere se era possivel (vivo, com a arma, na cadencia, sem parede no meio, com a
   * vitima ali na hora em que ele a via) e so' entao vale.
   */
  private tiroDeLonge(f: Fighter, m: Extract<Pedido, { t: 'tiro' }>): void {
    const b = f.bot!, def = WEAPON_DEFS[m.a];
    // Morreu um instante antes de o tiro dele chegar: o tiro ja' tinha saido.
    const vivo = b.alive ? b.weapons.get(m.a)!.available : f.caiu.arma === m.a && this.time - f.caiu.quando < 0.25;
    if (!vivo || def.kind === 'grenade' || this.phase === 'freeze' || m.p.length > def.pellets) return;
    f.folego = Math.min(4, f.folego + (this.time - f.atirou) * def.rpm / 60 * 1.1);
    f.atirou = this.time;
    if (f.folego < 1) return;
    f.folego--;
    const de = new THREE.Vector3(...m.o);
    if (de.distanceTo(b.eye(_a)) > 3) return;

    const valem = m.p.map((c): ChumboNoFio => (this.valeOChumbo(f, def, de, c, m.h) ? c : [c[0], c[1], c[2], c[3], -1, 1]));
    this.verTiro(f, m.a, m.o, valem);
    this.rede!.conta({ t: 'tiro', q: f.id, a: m.a, o: m.o, p: valem, forte: m.forte }, undefined, f.id);
    for (const [x, y, z, longe, alvo, grupo] of valem) {
      const victim = this.quem(alvo);
      if (!victim) continue;
      const mult = (m.forte ? MELEE.heavyMult : 1) * this.pelasCostas(def, de, victim);
      this.applyWeapon(f, victim, def, GRUPOS[grupo]!, longe, mult, de, _r.set(x, y, z).multiplyScalar(longe).add(de).clone());
    }
  }

  private valeOChumbo(f: Fighter, def: WeaponDef, de: THREE.Vector3, c: ChumboNoFio, h: number): boolean {
    const [x, y, z, longe, alvo, grupo] = c;
    const victim = this.quem(alvo);
    if (!victim || victim.team === f.team || longe > Math.min(def.range, ALCANCE) + 0.5 || !GRUPOS[grupo]) return false;
    _r.set(x, y, z);
    if (Math.abs(_r.length() - 1) > 0.02) return false;
    if (this.level.tocar(de, _r, longe, _n) < longe - 0.4) return false;
    const p = _o.copy(de).addScaledVector(_r, longe);
    const estava = this.rede!.ondeEstava(victim.id, h) ?? this.onde(victim);
    if (Math.hypot(p.x - estava.x, p.z - estava.z) > 1.1 || p.y < estava.y - 0.3 || p.y > estava.y + 2.4) return false;
    return GRUPOS[grupo] !== 'head' || p.y > estava.y + 0.75;
  }

  botArremessa(bot: Bot): void { if (bot === this.spectating) this.host.lanceNaTela(); }

  botThrow(bot: Bot, kind: WeaponId, origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.soltarGranada(this.fighterOf(bot)!, kind as GrenadeKind, origin, velocity);
    this.falar(bot.team, bot.name, AVISO_DO_LANCE[kind as GrenadeKind]);
  }

  /** A granada saiu da mao do jogador. */
  playerThrow(kind: WeaponId, origin: THREE.Vector3, velocity: THREE.Vector3): void {
    this.soltarGranada(this.you, kind as GrenadeKind, origin, velocity);
  }

  private granadas = 0;

  /** `ja`: ha' quanto tempo ela saiu da mao, quando quem jogou esta' longe. */
  private soltarGranada(f: Fighter, k: GrenadeKind, de: THREE.Vector3, vel: THREE.Vector3, n = f.id * 1e5 + (++this.granadas % 1e5), ja = 0): void {
    this.host.grenades.throw(k, de, vel, { id: f.id, team: f.team }, n, ja);
    if (!this.rede) return;
    if (this.espelho) { this.rede.pede({ t: 'granada', n, k, o: v3(de), v: v3(vel) }); return; }
    // Quem jogou ja' viu a sua sair.
    this.rede.conta({ t: 'granada', n, k, q: f.id, o: v3(de), v: v3(vel) }, undefined, f.id);
    if (f.humano) this.falar(f.team, f.name, AVISO_DO_LANCE[k], f);
  }

  private granadaDeLonge(f: Fighter, m: Extract<Pedido, { t: 'granada' }>): void {
    const b = f.bot!, w = b.weapons.get(m.k)!;
    if (!b.alive || !w.available || this.phase === 'freeze' || Math.floor(m.n / 1e5) !== f.id) return;
    const de = new THREE.Vector3(...m.o), vel = new THREE.Vector3(...m.v);
    if (de.distanceTo(b.eye(_a)) > 3) return;
    vel.clampLength(0, GRENADES.throwSpeed + GRENADES.throwLift + GRENADES.inherit * PLAYER.speedSprint);
    w.ammoInMag--;
    w.unlocked = w.ammoInMag > 0;
    this.soltarGranada(f, m.k, de, vel, m.n, this.rede!.viagem(f.id));
  }

  /** Estourou aqui, em quem criou a sala: nas outras maquinas ela espera este aviso. */
  granadaEstourou(n: number, k: GrenadeKind, pos: THREE.Vector3, owner: GrenadeOwner): void {
    if (this.active) this.rede?.conta({ t: 'estoura', n, k, q: owner.id, p: v3(pos) });
  }

  botStep(bot: Bot): void {
    this.host.audio.enemyStep(bot.position, this.level.pisoEm(bot.position), bot.team === this.you.team);
    this.noise(bot.position, bot.team, BOTS.hearStep);
  }

  botReload(bot: Bot): void {
    if (bot !== this.spectating) this.host.audio.recargaDe(bot.eye(_a), bot.weapon.reloadTime);
  }

  botSpotted(bot: Bot, enemy: Agent): void {
    const reg = this.map.regionAt(enemy.position.x, enemy.position.z);
    const site = REGIAO_SITE[reg];
    if (bot.team === 'def' && site) this.contactCount[site]++;
    if (bot.team === 'def') this.anotar(enemy.position);
    if (reg) this.radio(bot, `Inimigo no ${frase(reg)}`, `ini${reg}`);
    // O time inteiro fica sabendo, de leve: quem nao esta' ocupado olha pra la'.
    for (const a of this.alliesOf(bot.team)) {
      if (a instanceof Bot && a !== bot && a.alive && !a.targetVisible
        && a.position.distanceTo(enemy.position) < 30) a.hear(enemy.position, this.time);
    }
  }

  /** Barulho que o outro time ouve (tiro, passo de corrida). */
  noise(pos: THREE.Vector3, team: Team, range: number): void {
    for (const b of this.mentes) {
      if (!b.alive || b.team === team) continue;
      if (b.position.distanceTo(pos) >= range) continue;
      b.hear(pos, this.time);
      // Passo diz POR ONDE vem gente; tiro longe, nao.
      if (team === 'atk' && range === BOTS.hearStep) this.anotar(pos);
    }
  }

  private anotar(pos: THREE.Vector3): void {
    const reg = this.map.regionAt(pos.x, pos.z), o = this.ouvido.get(reg);
    if (o) { o.onde.copy(pos); o.quando = this.time; } else this.ouvido.set(reg, { onde: pos.clone(), quando: this.time });
  }

  /** Passo de corrida do jogador: chamado pelo Game. */
  playerStep(): void {
    if (!this.active) return;
    this.noise(this.host.player.position, this.you.team, BOTS.hearStep);
  }

  /** Tiro ou golpe do jogador: o outro time ouve e olha pra la', e quem joga de longe ve'. */
  playerShot(weapon: Weapon, chumbos: readonly Chumbo[], forte = false): void {
    if (!this.active) return;
    if (!weapon.isMelee) this.noise(this.host.player.position, this.you.team, BOTS.hearShot);
    if (!this.rede) return;
    const tiro = {
      a: weapon.def.id, o: v3(this.host.player.eyePosition), forte,
      p: chumbos.map((k) => chumboNoFio(k, k.longe, k.alvo?.id ?? -1, k.grupo)),
    };
    if (this.espelho) this.rede.pede({ t: 'tiro', h: this.rede.hora, ...tiro });
    else this.rede.conta({ t: 'tiro', q: this.you.id, ...tiro });
  }

  /** `chave`: o mesmo aviso nao se repete antes de 6 s. */
  private radio(bot: Bot, text: string, chave?: string): void {
    if (chave) {
      const dele = bot.team + chave;
      if (this.time - (this.radioTimer.get(dele) ?? -99) < 6) return;
      this.radioTimer.set(dele, this.time);
    }
    this.falar(bot.team, bot.name, text);
  }

  private radioTeam(team: Team, name: string, text: string): void { this.falar(team, name, text); }

  /** No radio do time. Numa visita, quem fala e' so' quem criou a sala. */
  private falar(team: Team, quem: string, texto: string, menos: Fighter | null = null): void {
    if (this.espelho) return;
    if (team === this.you.team && menos !== this.you) this.ouvir(quem, texto);
    for (const f of this.fighters) if (f.team === team && f !== menos && this.deLonge(f)) this.rede!.conta({ t: 'radio', q: quem, m: texto }, f.id);
  }

  private ouvir(quem: string, texto: string): void {
    this.host.audio.radio();
    this.host.ui.radio(quem, texto, this.you.team);
  }

  // ==================================================================
  // granadas (eventos vindos do GrenadeSystem)
  // ==================================================================

  onGrenadeExplode(pos: THREE.Vector3, owner: GrenadeOwner): void {
    if (!this.active) return;
    const atacante = this.fighters.find((f) => f.id === owner.id) ?? null;
    this.empurrarCaidos(pos, TOMBO.forca.he, GRENADES.heRadius * 0.7);
    if (this.espelho) return;
    for (const f of this.fighters) {
      if (!this.alive(f)) continue;
      if (atacante && f.team === atacante.team && f !== atacante) continue;
      const ag = this.agentOf(f);
      _d.set(ag.position.x, ag.position.y + ag.height * 0.6, ag.position.z);
      const d = _d.distanceTo(pos);
      if (d > GRENADES.heRadius) continue;
      if (!this.level.hasLineOfSight(_a.copy(pos).setY(pos.y + 0.3), _d)) continue;
      const falloff = Math.pow(1 - d / GRENADES.heRadius, 1.3);
      const dmg = tacticalDamage(WEAPON_DEFS.he, 'chest', falloff, this.bolsa(f).armor, false);
      // Granada propria machuca menos: e' aviso, nao suicidio.
      const self = atacante === f ? 0.5 : 1;
      const r = this.applyRaw(atacante, f, Math.round(dmg.health * self), dmg.armorLost, 'he', false, pos, golpeDeExplosao(pos, TOMBO.forca.he));
      if (!atacante || f === atacante || r.damage <= 0) continue;
      const em = this.agentOf(f).eye(_d);
      if (atacante === this.you) this.host.showDamage(em.clone(), r.damage, false, r.killed);
      else if (this.deLonge(atacante)) this.rede!.conta({ t: 'acerto', p: v3(em), v: r.damage, m: r.killed }, atacante.id);
    }
    this.noise(pos, owner.team ?? 'atk', BOTS.hearShot);
  }

  /** Cegueira proporcional a quanto se olhava pra flash, e a` distancia. */
  onGrenadeFlash(pos: THREE.Vector3, owner: GrenadeOwner): void {
    for (const f of this.fighters) {
      // Quem joga de longe ve' o clarao na tela dele.
      if (!this.alive(f) || f.bot?.remoto) continue;
      const ag = this.agentOf(f);
      ag.eye(_a);
      const d = _a.distanceTo(pos);
      if (d > GRENADES.flashRange) continue;
      if (!this.canSee(_a, pos)) continue;
      _d.subVectors(pos, _a).normalize();
      let fwd: THREE.Vector3;
      if (f.bot) {
        fwd = _n.set(-Math.sin(f.bot.yaw) * Math.cos(f.bot.pitch), Math.sin(f.bot.pitch), -Math.cos(f.bot.yaw) * Math.cos(f.bot.pitch));
      } else {
        fwd = this.host.player.forward(_n);
      }
      const olhando = fwd.dot(_d);
      const angulo = olhando > 0.5 ? 1 : olhando > -0.2 ? 0.35 + 0.65 * (olhando + 0.2) / 0.7 : 0.12;
      const perto = Math.pow(1 - d / GRENADES.flashRange, 0.6);
      const avisado = owner.team !== f.team || (owner.id === f.id && !f.bot)
        // O do inimigo tambem se ouve quicar: quem e' bom vira o rosto.
        ? f.bot && Math.random() < this.skill.desvia ? BOTS.flashDesviado : 1
        : f.bot ? GRENADES.flashAviso : GRENADES.flashAvisoJogador;
      const segundos = GRENADES.flashMax * angulo * perto * avisado;
      if (segundos < 0.15) continue;
      if (f.bot) f.bot.flash(segundos);
      else {
        this.flashAmount = Math.max(this.flashAmount, segundos);
        this.host.audio.flashRing(segundos / GRENADES.flashMax);
      }
    }
  }

  // ==================================================================
  // espectador
  // ==================================================================

  /** Espaco liga e desliga, e o que ficou vale pras proximas mortes da partida. */
  private acelera = false;
  /** O resto da rodada esta' correndo acelerado agora? Quem multiplica o tempo e' o `Game`. */
  get apressado(): boolean {
    return this.acelera && !this.rede && this.valendo && !this.host.player.alive && this.deadTimer >= MORTE.assiste;
  }
  private get valendo(): boolean { return this.phase === 'live' || this.phase === 'planted'; }
  /** Enter corta a espera: a da compra na hora, a do intervalo depois de dar pra ler quem venceu. */
  private get podePular(): boolean {
    return this.phase === 'freeze' || (this.phase === 'end' && this.phaseTime < COMP.roundEndDelay - 0.8);
  }
  private get dicaDoEnter(): Dica[] {
    if (!this.podePular) return [];
    const gente = this.fighters.reduce((n, f) => n + (f.humano ? 1 : 0), 0);
    if (gente > 1) {
      const n = this.prontos.size;
      return [['Enter', `${this.prontos.has(this.you.id) ? 'Pronto, esperando os outros' : 'Estou pronto'}${n > 0 ? ` (${n} de ${gente})` : ''}`]];
    }
    const acabou = this.us >= COMP.roundsToWin || this.them >= COMP.roundsToWin;
    return [['Enter', this.phase === 'freeze' ? 'Comecar agora' : acabou ? 'Ver o resultado' : 'Proxima rodada']];
  }

  private largarPlateia(): void {
    this.spectating = null;
    this.ultimo = null;
    this.naCarga = false;
  }

  private updateSpectate(dt: number, click: boolean, acelera: boolean): void {
    const { player: p, ui } = this.host;
    if (p.alive || this.phase === 'freeze') {
      if (this.spectating) ui.setSpectate(null, this.you.team);
      this.largarPlateia();
      return;
    }
    this.deadTimer += dt;
    if (acelera && this.valendo && !this.rede) {
      // Antes da hora, a pressa tambem pula a camera da morte.
      this.acelera = this.deadTimer < MORTE.assiste || !this.acelera;
      this.deadTimer = Math.max(this.deadTimer, MORTE.assiste);
    }
    if (this.deadTimer < (click ? MORTE.pula : MORTE.assiste) && !this.spectating) return;
    const vivos = this.bots.filter((b) => b.alive && b.team === this.you.team);
    if (vivos.length === 0) {
      if (this.spectating) { this.ultimo = this.spectating; this.desdeUltimo = 0; }
      this.spectating = null;
      this.desdeUltimo += dt;
      if (this.phase === 'planted' && (!this.ultimo || this.desdeUltimo > MORTE.assiste)) this.naCarga = true;
    } else if (!this.spectating || !this.spectating.alive || click) {
      const i = this.spectating ? vivos.indexOf(this.spectating) : -1;
      this.spectating = vivos[(i + 1) % vivos.length]!;
      ui.hideDeath();
    }
    const dicas: Dica[] = [];
    if (vivos.length > 1) dicas.push(['Clique', 'troca']);
    if (this.valendo && !this.rede) dicas.push(['Espaco', this.acelera ? `volta ao normal (${COMP.pressa}x)` : 'acelera']);
    ui.setSpectate(this.spectating?.name ?? 'Seu time caiu', this.you.team, [...dicas, ...this.dicaDoEnter]);
  }

  // ==================================================================
  // HUD
  // ==================================================================

  private updateHud(): void {
    const ui = this.host.ui;
    const p = this.host.player;
    const visto = this.lugarNaTela;
    if (this.phase !== 'planted') {
      const t = Math.max(0, Math.ceil(this.phaseTime));
      this.relogio = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
    }
    // A vida dos aliados desce no retrato deles; a dos inimigos e' so' vivo ou
    // fora, porque quanto falta pra derrubar cada um e' informacao que ninguem tem.
    const vivos = (t: Team): Vivo[] => this.fighters.filter((f) => f.team === t).map((f) => ({
      vida: !this.alive(f) ? 0 : t !== this.you.team ? 1
        : f.bot ? Math.max(0.05, f.bot.health / 100) : Math.max(0.05, p.health / p.maxHealth),
      eu: f === this.you,
    }));
    ui.setTopBar(this.us, this.them, this.you.team, this.relogio, this.phase === 'planted',
      this.phase === 'freeze' ? 'Compra' : this.phase === 'end' ? 'Intervalo' : '',
      vivos(this.you.team), vivos(otherTeam(this.you.team)));
    ui.setMoney(this.you.money);
    this.host.hud.setRegiao(this.map.regionAt(visto.x, visto.z));
    ui.setDicas(!p.alive ? [] : this.buyTimeLeft > 0 && !ui.buyOpen && this.canBuyNow(this.you)
      ? [['B', `Abrir a loja <span class="h-num">${Math.ceil(this.buyTimeLeft)} s</span>`], ...this.dicaDoEnter] : this.dicaDoEnter);
    // Progresso de quem esta' armando/desarmando, visivel pro jogador so' se
    // for ele, o bot que ele assiste, ou a carga que ele vigia sem mais ninguem de pe'.
    const meu = this.planter === this.you || this.defuser === this.you;
    const assistido = this.naCarga
      || (this.spectating && (this.planter?.bot === this.spectating || this.defuser?.bot === this.spectating));
    if (!meu && assistido) {
      if (this.planter) ui.setProgress('Armando a carga', this.plantProgress / COMP.plantTime, COMP.plantTime);
      else if (this.defuser) {
        const tempo = this.defuser.bot?.kit ? COMP.defuseTimeKit : COMP.defuseTime;
        ui.setProgress('Desarmando a carga', this.defuseProgress / tempo, tempo);
      }
    } else if (!meu) ui.setProgress(null, 0, 1);
  }

  /** Colete, capacete, kit e carga de quem esta' na tela: voce, ou quem voce assiste. */
  get equipamento(): { helmet: boolean; kit: boolean; carga: boolean } {
    const f = this.spectating ? this.fighterOf(this.spectating) : this.you;
    return {
      helmet: this.spectating ? this.spectating.helmet : this.host.player.helmet,
      kit: this.spectating ? this.spectating.kit : this.host.player.kit,
      carga: this.bombState === 'carried' && this.carrier === f,
    };
  }

  /** O placar inteiro, pro Tab e pra tela de fim. */
  placar(): DadosDoPlacar {
    return {
      rows: this.scoreRows(), us: this.us, them: this.them,
      playerTeam: this.you.team, historico: this.historico,
    };
  }

  private scoreRows(): ScoreRow[] {
    return this.fighters.map((f) => {
      const ag = this.agentOf(f);
      let arma: WeaponId | null = null;
      if (f.bot) arma = this.espelho ? f.arma : f.bot.primary ?? f.bot.secondary;
      else {
        const p = this.host.player;
        arma = WEAPON_ORDER.find((id) => WEAPON_DEFS[id].compSlot === 1 && p.weapons.get(id)!.unlocked)
          ?? WEAPON_ORDER.find((id) => WEAPON_DEFS[id].compSlot === 2 && p.weapons.get(id)!.unlocked) ?? null;
      }
      const nosso = f.team === this.you.team;
      return {
        name: f.name, team: f.team, isPlayer: f === this.you, alive: ag.alive,
        kills: f.kills, deaths: f.deaths, assists: f.assists,
        damage: f.dano / Math.max(this.round, 1), mvps: f.mvps,
        money: nosso ? f.money : null,
        // A arma do adversario nao aparece: seria informacao de graca.
        weapon: ag.alive && nosso ? arma : null,
        carrying: this.carrier === f && this.bombState === 'carried' && nosso,
        ping: this.rede && f.humano ? Math.round(f.ping) : null,
      };
    });
  }

  /** Pontos pro radar: aliados sempre; inimigos so' quando algum aliado ve'. */
  radarDots(): RadarDot[] {
    const out: RadarDot[] = [];
    const meu = this.you.team;
    const corAliado = meu === 'atk' ? '#f2903f' : '#61b3f4';
    const vistos = new Set<Agent>();
    for (const b of this.bots) {
      if (!b.alive || b.team !== meu) continue;
      if (b !== this.spectating) out.push({ x: b.position.x, z: b.position.z, cor: corAliado, tipo: 'aliado', yaw: b.yaw });
      if (!this.rede && b.targetVisible && b.target) vistos.add(b.target);
    }
    if (this.rede) for (const id of this.vistos[meu]) { const f = this.quem(id); if (f) vistos.add(this.agentOf(f)); }
    for (const a of vistos) if (a.alive) out.push({ x: a.position.x, z: a.position.z, cor: '#ff4a2e', tipo: 'inimigo' });
    if (this.bombState === 'planted' || (this.bombState === 'dropped' && meu === 'atk')) {
      out.push({ x: this.bombPos.x, z: this.bombPos.z, cor: this.bombState === 'planted' ? '#ea4b2c' : '#f7bd17', tipo: 'carga' });
    }
    return out;
  }

  /** Durante o aquecimento: um bot visivel de cada time. */
  warmup(at: THREE.Vector3): void {
    this.group.visible = true;
    // Todos em campo, com os dois figurinos: cada corpo de modelo tem esqueleto
    // proprio, e o primeiro desenho de cada um sobe a textura de ossos dele.
    this.bots.forEach((b, i) => {
      b.spawn(at.clone().add(new THREE.Vector3((i - 4) * 0.9, 0, -6)), 0);
      b.showBothBodies(true);
    });
    this.carga.caida(0);
    this.carga.grupo.position.copy(at).add(new THREE.Vector3(0, 0, -4));
    // Uma de cada arma: a malha de cada uma sobe pra GPU no primeiro desenho.
    WEAPON_ORDER.forEach((id, i) => {
      const { mesh } = this.dropped[i]!;
      mesh.geometry = armaDeFora(id).geo;
      mesh.material = armaDeFora(id).mat;
      mesh.visible = true;
      mesh.position.copy(at).add(new THREE.Vector3((i - 5) * 0.4, 0.05, -4));
    });
  }

  endWarmup(): void {
    for (const b of this.bots) { b.alive = false; b.group.visible = false; b.showBothBodies(false); }
    this.carga.sumir();
    for (const d of this.dropped) d.mesh.visible = false;
    this.group.visible = false;
  }
}

// ---------------------------------------------------------------------------

/** O mesmo calculo do `Weapon.damageAt`, sem precisar de uma instancia. */
function falloffOf(def: WeaponDef, distance: number): number {
  if (distance <= def.falloffStart) return 1;
  if (distance >= def.falloffEnd) return def.falloffMin;
  const t = (distance - def.falloffStart) / (def.falloffEnd - def.falloffStart);
  return 1 + (def.falloffMin - 1) * t;
}
