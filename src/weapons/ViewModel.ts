import * as THREE from 'three';
import { clamp, damp, lerp } from '../core/math';
import { muzzleFlashTexture } from '../fx/clarao';
import { luzNaMao } from '../world/luz';
import { materialDeArma } from './acabamento';
import { armaDeCaixas } from './armaDeCaixas';
import { Bracos, encaixe, misturarMaos, type Uniforme } from './bracos';
import { centroDaPegada, type NomeDaPose } from './mao';
import { DIAGONAL_DA_FACA, EMPUNHADURAS, postoFora, type Empunhadura, type Posto, type Sequencia, type SomDaMao } from './empunhaduras';
import { lerPostos, lerTrilha, type Trecho } from './gestos';
import { facaDeMao, granadaDeMao, vestirModelo, type NomeDaParte } from './vestidas';
import { WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from './WeaponDefs';
import { esconder, mostrar, type WeaponModel } from './WeaponModels';

/** Uma peca que se mexe: o objeto, e o que desfaz a pose de repouso dele. */
interface Junta { no: THREE.Object3D; volta: THREE.Matrix4 }

interface Rig {
  root: THREE.Group;
  muzzlePoint: THREE.Object3D;
  flash: THREE.Mesh;
  /** Pecas que as sequencias movem (armas vestidas). */
  partes: Partial<Record<NomeDaParte, THREE.Object3D>>;
  /** O que as maos acompanham: a arma inteira e as pecas dela. */
  juntas: Partial<Record<NomeDaParte | 'arma', Junta>>;
  /** Sem empunhadura nao ha' mao: e' a arma de caixas. */
  pega?: Empunhadura;
  /** Granada: da mao esquerda pra argola que ela segura. */
  naArgola?: THREE.Matrix4;
  /** Mira ja' resolvida: posicao e inclinacao que poem a linha de visada no centro. */
  mira: { pos: THREE.Vector3; giro: number };
}

/**
 * Onde a arma fica no quadril: baixa, no canto, e BEM perto da camera.
 *
 * Perto o bastante pra coronha sair pela borda — e' de proposito. Enquadrar a
 * arma inteira na tela e' o que a fazia parecer pequena e distante; deixar o
 * corte acontecer e' o que da' presenca, e e' o que os FPS de referencia fazem.
 */
const HIP_POS = new THREE.Vector3(0.25, -0.235, -0.28);
const ADS_POS = new THREE.Vector3(0, -0.1, -0.3);
/** Angulo de 3/4 no quadril (inclina, vira); some ao mirar, quando a arma alinha com a mira. */
const HIP_GIRO = [0.05, -0.16, 0] as const;
/**
 * Os modelos 3D sao mais longos que a arma de caixas, entao o mesmo angulo de 3/4
 * joga a ponta do cano pra fora da tela e a coronha na cara. Com modelo, a arma
 * fica mais alinhada com a mira.
 */
const MODEL_HIP_GIRO = [0.015, -0.07, 0] as const;

/**
 * Quanto a arma se mexe sozinha.
 *
 * Balanco e arrasto dao vida, mas em excesso viram enjoo e atrapalham mirar:
 * a arma nunca esta' onde estava um instante atras.
 *
 * Estes valores sao um QUARTO dos anteriores, que ja' eram metade dos
 * originais — tres cortes pela metade, um por pedido. A intencao e' arma DURA:
 * ela acompanha a camera em vez de nadar atras dela. Um passo alem disto e' a
 * arma soldada na tela, e ai' o passo e o disparo deixam de se ler.
 * Nao ha nada de fisica aqui — velocidade, aceleracao e pulo do jogador ficam
 * em `PLAYER` e nao foram tocados; o que mudou e' so' o quanto a imagem oscila.
 *
 * Todos juntos aqui de proposito: espalhados pelo `update`, mexer no "quanto a
 * arma balanca" virava caca a seis numeros em quatro linhas diferentes.
 */
const BOB_X = 0.002;        // vaivem lateral do passo
const BOB_Y = 0.0015;       // sobe-desce do passo
const SWAY_GAIN = 0.00018;  // quanto a arma fica pra tras ao girar o mouse
const SWAY_LIMIT = 0.007;   // teto do arrasto, em metros
const SWAY_TILT = 0.6;      // giro que o arrasto lateral provoca
const SWAY_ROLL = 0.45;     // inclinacao que o arrasto vertical provoca
/**
 * Rigidez do arrasto: quanto maior, mais rapido a arma reencontra o centro.
 *
 * Amplitude e rigidez sao alavancas DIFERENTES e as duas contam pra sensacao de
 * "duro". Baixando so' a amplitude, a arma continuaria voltando devagar — o
 * movimento seria menor, mas igualmente molenga.
 */
const SWAY_DAMP = 20;

/**
 * Quanto a arma pula ao disparar.
 *
 * Isto e' SO' aparencia — o recuo que move a mira vive no `Weapon`/`Player`, e
 * nao passa por aqui. Exagerar so' atrapalha: a arma tapa a tela justo no
 * instante em que se quer ver onde o tiro foi parar.
 *
 * Cuidado com a diferenca entre PASSO e TETO. Baixar so' o teto do recuo pra
 * tras nao mudou nada: numa rajada de fuzil o patamar fica em ~8.7 cm, abaixo
 * de qualquer teto que se tinha posto. Quem manda ali e' o passo por tiro.
 *
 * E o recuo pra tras pesa mais agora do que ja' pesou: com a arma a 28 cm da
 * camera, 6 cm de deslize sao um quinto da distancia.
 */
const KICK_BACK = 0.2;        // fracao do kickback que vira recuo visual
const KICK_BACK_MAX = 0.035;  // teto do recuo, em metros
const KICK_ROT = 0.45;        // giro por unidade de kickback
const KICK_ROT_MAX = 0.09;    // teto do giro, em radianos
const KICK_ROT_APPLIED = 0.35;// quanto do giro vira inclinacao na tela
/** Quanto dura sacar a arma, em segundos. O clipe e' ajustado pra caber. */
const DRAW_TIME = 0.5;

const KICK_ROLL = 1.5;        // rolagem por radiano do padrao lateral
const KICK_ROLL_MAX = 0.045;  // teto da rolagem

/** Quanto tempo a mao leva pra puxar o pino, e onde na linha do arremesso ela solta. */
const ARREMESSO = 0.42;
/** Perto assim a luz do cano estoura a luva facil: o clarao e' visto, nao medido. */
const LUZ_DO_CLARAO = 2.6;
/** A cena da arma tem FOV proprio; a escala compensa pra ela nao ficar gigante. */
const ESCALA = 0.78;
/** A manga de cada time. Fora do competitivo vale a da Guarda. */
export const UNIFORMES: Record<'atk' | 'def', Uniforme> = {
  atk: { manga: 0x8a4a26, faixa: 0xe8c46a },
  def: { manga: 0x2c405c, faixa: 0xd0d440 },
};
/** Arma de caixas nao tem mao pra mostrar, mas a recarga dela tambem se ouve. */
const SO_SONS: Sequencia = { sons: [[0.02, 'solta'], [0.86, 'encaixa'], [0.95, 'bate']] };

const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _a = new THREE.Matrix4(), _b = new THREE.Matrix4();
const _cot = new THREE.Vector3(), _base = new THREE.Vector3();
/** Onde a arma estaria sem golpe nem arremesso: a mao `livre` se guia por aqui. */
const _solta = new THREE.Vector3();
const _seis = new Float32Array(6), _peca = new Float32Array(6);
const _trecho: Trecho = { de: '', para: '', k: 0 };
/** Do eixo do cartucho (Z) pro lado do polegar, que e' por onde ele fica preso na pinca. */
const _deitado = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));

/** O que a arma precisa saber do quadro. */
export interface QuadroDaArma {
  scopedOut?: boolean;
  moveSpeed01: number;
  grounded: boolean;
  adsAmount: number;
  lookDX: number;
  lookDY: number;
  reloadProgress: number;
  reloading: boolean;
  /** Pente sem bala: o ferrolho da pistola fica aberto. */
  vazia?: boolean;
}

/**
 * A arma que voce ve' na tela, e os bracos que a seguram. Fica pendurada na camera,
 * entao vive em espaco de camera: X pra direita, Y pra cima, Z negativo pra frente.
 *
 * Tudo aqui e' cosmetico. Nenhuma bala sai daqui — o tiro parte do centro da
 * tela, como em qualquer FPS decente.
 */
export class ViewModel {
  readonly group = new THREE.Group();
  /** Pente saindo, ferrolho batendo: quem toca o som e' o jogo. */
  onSom: ((som: SomDaMao) => void) | null = null;
  /**
   * A capsula deixou a arma: de onde e com que velocidade, no espaco da camera da
   * arma. `propria`: o modelo ja' cospe a dele, entao a nossa espera sair da tela.
   */
  onCapsula: ((arma: WeaponId, de: THREE.Vector3, vai: THREE.Vector3, propria: boolean) => void) | null = null;
  /** Atirou e a capsula ainda nao saiu (na escopeta e no sniper ela espera a mao). */
  private falta = false;
  private rigs = new Map<WeaponId, Rig>();
  private current: WeaponId = 'pistol';
  private readonly bracos = new Bracos();
  private readonly metal = materialDeArma();

  private recoilOffset = 0;
  private recoilRot = 0;
  private bobPhase = 0;
  private bobOffset = new THREE.Vector3();
  private swayX = 0;
  private swayY = 0;
  private reloadAmount = 0;
  private switchAmount = 0;
  private flashTimer = 0;
  private recoilRoll = 0;
  /** Segundos desde o ultimo tiro: move ferrolho, cao, gatilho e bomba. */
  private desdeOTiro = 99;
  /** Ate' onde a sequencia em curso ja' tocou os sons dela. */
  private somAte = 0;
  /** A recarga comecou sem bala nenhuma: o ferrolho so' fecha no fim. */
  private recarregouVazia = false;
  /** Golpe de faca em andamento: tempo restante, duracao e qual dos dois. */
  private slashTimer = 0;
  private slashTime = 1;
  private slashHeavy = false;
  /** Alterna o lado do golpe: direita-esquerda, esquerda-direita. */
  private slashSide = 1;
  /** Arremesso de granada em andamento. */
  private throwTimer = 0;
  /** A granada ja' saiu: a mao fica vazia ate' sacar a proxima. */
  private lancada = false;

  private disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

  /**
   * Uma unica luz de clarao para todas as armas. Uma por rig significaria a
   * quantidade de luzes da cena mudando a cada troca de arma — e cada mudanca
   * dessas recompila os shaders (o mesmo problema documentado em Effects).
   */
  private flashLight = new THREE.PointLight(0xffb457, 0, 9, 2);

  /** Uma textura de clarao para todos os rigs. */
  private flashTex = muzzleFlashTexture();

  /**
   * `models` traz as armas em .glb. O que faltar vira arma de caixas — da' pra
   * trocar uma arma de cada vez, e quem clonar sem os arquivos joga do mesmo jeito.
   */
  constructor(private models: Map<WeaponId, WeaponModel> = new Map()) {
    this.group.renderOrder = 10;
    this.group.scale.setScalar(ESCALA);
    this.group.add(this.flashLight, this.bracos.grupo);
    this.disposables.push(this.metal);
    this.vestir(UNIFORMES.def);
    for (const id of WEAPON_ORDER) {
      const rig = this.buildRig(id);
      rig.root.visible = id === this.current;
      this.group.add(rig.root);
      this.rigs.set(id, rig);
    }
  }

  /** A manga na cor do time. */
  vestir(u: Uniforme): void { this.bracos.vestir(u); }

  private track<T extends THREE.BufferGeometry | THREE.Material>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  // ------------------------------------------------------------------
  // montagem
  // ------------------------------------------------------------------

  private buildRig(id: WeaponId): Rig {
    const def = WEAPON_DEFS[id];
    const root = new THREE.Group();
    const boca = new THREE.Vector3(0, 0.04, -0.12);
    const rig: Rig = {
      root, muzzlePoint: new THREE.Object3D(), flash: this.novoClarao(def.kind === 'gun' ? def.muzzleScale : 0.01),
      partes: {}, juntas: {}, pega: EMPUNHADURAS[id], mira: { pos: ADS_POS.clone(), giro: 0 },
    };

    const model = this.models.get(id);
    if (def.kind === 'melee') {
      const faca = facaDeMao(this.metal);
      this.track(faca.geometry);
      // A lamina sai pelo lado do polegar, com o fio virado pra frente dos dedos.
      root.add(faca);
      rig.partes.ferrolho = faca;
    } else if (def.kind === 'grenade') {
      const { corpo, argola } = granadaDeMao(id, this.metal);
      this.track(corpo.geometry);
      this.track(argola.geometry);
      root.add(corpo);
      corpo.add(argola);
      rig.partes = { ferrolho: corpo, cartucho: argola };
    } else if (model) {
      boca.copy(model.muzzle);
      const vestida = vestirModelo(id, model, this.metal);
      if (vestida) {
        root.add(vestida.raiz);
        rig.partes = vestida.partes;
        vestida.raiz.traverse((o) => { if (o instanceof THREE.Mesh) this.track(o.geometry as THREE.BufferGeometry); });
      } else {
        root.add(model.object);
        this.iluminar(model.object);
      }
    } else {
      boca.copy(armaDeCaixas(def, root, (x) => this.track(x)));
      this.iluminar(root);
      rig.pega = undefined;
    }

    rig.muzzlePoint.position.copy(boca);
    rig.flash.position.copy(boca);
    root.add(rig.muzzlePoint, rig.flash);
    this.juntar(rig, model);
    this.resolverMira(rig, model);
    if (rig.pega && (def.kind === 'melee' || def.kind === 'grenade')) {
      this.porNaPalma(rig, def.kind === 'melee');
      if (def.kind === 'grenade') this.prenderArgola(rig);
      this.juntar(rig, model);
    }
    return rig;
  }

  /** Material que ja' veio pronto (o fuzil tem textura propria): so' a luz e' nossa. */
  private iluminar(raiz: THREE.Object3D): void {
    raiz.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = o.receiveShadow = true;
      if (o.material instanceof THREE.MeshStandardMaterial) luzNaMao(o.material, '-pronta');
    });
  }

  /** Guarda a pose de repouso de cada peca: a mao anda o que a peca andou. */
  private juntar(rig: Rig, model: WeaponModel | undefined): void {
    const junta = (no: THREE.Object3D, repouso: THREE.Matrix4): Junta => ({ no, volta: repouso.clone().invert() });
    rig.root.updateMatrixWorld(true);
    for (const [nome, no] of Object.entries(rig.partes)) rig.juntas[nome as NomeDaParte] = junta(no, no.matrixWorld);
    const ossos = model?.animator && model.ossos;
    if (!ossos) return;
    for (const [nome, { no, repouso }] of Object.entries(ossos)) rig.juntas[nome as NomeDaParte] = junta(no, repouso);
  }

  /** Deita a linha alca-massa no eixo da camera. O fuzil ja' tem a dele calibrada em `SPECS`. */
  private resolverMira(rig: Rig, model: WeaponModel | undefined): void {
    const l = rig.pega?.mira;
    if (!l) {
      if (model) rig.mira.pos.add(model.adsFix);
      return;
    }
    const giro = -Math.atan2(l.massa[1] - l.alca[1], l.alca[2] - l.massa[2]);
    const alca = new THREE.Vector3(...l.alca).applyAxisAngle(new THREE.Vector3(1, 0, 0), giro);
    rig.mira = { pos: new THREE.Vector3(-alca.x, -alca.y, -l.olho / ESCALA - alca.z), giro };
  }

  /** Faca e granada nascem na palma: quem decide a pose delas e' a mao. */
  private porNaPalma(rig: Rig, faca: boolean): void {
    const d = rig.pega!.direita, peca = rig.partes.ferrolho!;
    const y = new THREE.Vector3(...d.dedos).normalize();
    const z = new THREE.Vector3(...d.palma).addScaledVector(y, -new THREE.Vector3(...d.palma).dot(y)).normalize();
    const x = new THREE.Vector3().crossVectors(y, z);
    // Faca: lamina (-Z) pro lado do polegar, fio (-Y) pra frente. Granada: em pe'.
    if (faca) {
      const lamina = x.multiplyScalar(Math.cos(DIAGONAL_DA_FACA)).addScaledVector(y, Math.sin(DIAGONAL_DA_FACA));
      const fio = new THREE.Vector3().crossVectors(z, lamina).normalize();
      _m.makeBasis(new THREE.Vector3().crossVectors(lamina, fio), fio.clone().negate(), lamina.clone().negate());
    } else _m.makeBasis(z.clone(), x.clone(), y.clone());
    peca.quaternion.setFromRotationMatrix(_m);
    peca.position.set(...d.em);
    rig.muzzlePoint.position.copy(peca.position).addScaledVector(x, faca ? 0.17 : 0.05);
  }

  /** A mao esquerda fecha na argola da granada, onde quer que a palma direita a tenha posto. */
  private prenderArgola(rig: Rig): void {
    const argola = rig.partes.cartucho!;
    rig.root.updateMatrixWorld(true);
    argola.matrixAutoUpdate = false;
    (argola as THREE.Mesh).geometry.computeBoundingSphere();
    const meio = (argola as THREE.Mesh).geometry.boundingSphere!.center.clone().applyMatrix4(argola.matrixWorld);
    const pega = rig.pega!;
    rig.pega = { ...pega, esquerda: { ...pega.esquerda, em: [meio.x, meio.y, meio.z] } };
    rig.naArgola = encaixe(rig.pega.esquerda, pega.mao, true, new THREE.Matrix4()).invert().multiply(argola.matrixWorld);
  }

  /** Tudo que a primeira pessoa mostra, de uma vez, so' para o aquecimento de shaders. */
  setVisibleForWarmup(on: boolean): void {
    for (const [id, rig] of this.rigs) {
      rig.root.visible = on || id === this.current;
      rig.flash.visible = on;
    }
    this.bracos.grupo.visible = true;
    this.bracos.aquecer(on);
  }

  /** Sombra de verdade da arma sobre a mao e dela mesma. Desligar nao recompila nada. */
  setSombras(on: boolean): void {
    this.group.traverse((o) => { if (o instanceof THREE.Mesh && o.receiveShadow) o.castShadow = on; });
  }

  /**
   * O plano do clarao.
   *
   * O lado caiu de 0.3 pra 0.14 m E ganhou textura. Os dois juntos: com 0.3 de
   * cor chapada, o clarao cobria ate' 72% da altura da tela (0.3 vezes a escala
   * aleatoria de 1.5, a 37 cm do olho) e, numa automatica a 720 tiros por
   * minuto, ficava aceso dois tercos do tempo — um vidro amarelo permanente na
   * frente do jogador. Encolher sozinho ainda deixaria um retangulo; a textura
   * e' que faz a borda sumir.
   */
  private novoClarao(escala: number): THREE.Mesh {
    const lado = 0.14 * escala;
    const malha = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(lado, lado)),
      this.track(new THREE.MeshBasicMaterial({
        map: this.flashTex, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })),
    );
    malha.visible = false;
    return malha;
  }

  // ------------------------------------------------------------------
  // eventos
  // ------------------------------------------------------------------

  setWeapon(id: WeaponId): void {
    if (id === this.current) return;
    for (const [key, rig] of this.rigs) rig.root.visible = key === id;
    this.current = id;
    this.largarGesto();
    const animator = this.models.get(id)?.animator;
    animator?.draw(DRAW_TIME);
    // Quem tem clipe de sacar nao precisa do movimento procedural por cima: o
    // clipe ja' traz a arma pra posicao.
    this.switchAmount = animator?.has('draw') ? 0 : 1;
  }

  get muzzleWorldPosition(): THREE.Vector3 {
    const rig = this.rigs.get(this.current)!;
    return rig.muzzlePoint.getWorldPosition(new THREE.Vector3());
  }

  onFire(kickback: number, intervalo: number): void {
    this.recoilOffset = Math.min(this.recoilOffset + kickback * KICK_BACK, KICK_BACK_MAX);
    this.recoilRot = Math.min(this.recoilRot + kickback * KICK_ROT, KICK_ROT_MAX);
    this.flashTimer = 0.055;
    this.desdeOTiro = 0;
    this.somAte = 0;
    this.falta = true;
    // O clipe de tiro e' aditivo: soma o ferrolho por cima do idle ou do passo,
    // em vez de substituir. Por isso ele NAO dispensa o recuo procedural acima
    // — os dois falam de coisas diferentes.
    this.models.get(this.current)?.animator?.shoot(intervalo);
  }

  /** Golpe de faca: `heavy` e' a estocada do botao direito. */
  onMelee(heavy: boolean): void {
    this.slashHeavy = heavy;
    this.slashTime = heavy ? 0.55 : 0.3;
    this.slashTimer = this.slashTime;
    if (!heavy) this.slashSide = -this.slashSide;
  }

  /** A granada sai da mao: a outra puxa a argola, o braco vai pra tras e arremessa. */
  onThrow(): void {
    this.throwTimer = ARREMESSO;
    this.desdeOTiro = 0;
    this.somAte = 0;
  }

  /** Saca de novo a arma atual (depois de arremessar, por exemplo). */
  redraw(): void {
    this.switchAmount = 1;
    this.largarGesto();
  }

  /** Golpe, arremesso e sequencia do tiro sao da arma que saiu: a proxima nasce parada. */
  private largarGesto(): void {
    this.lancada = this.falta = false;
    this.throwTimer = this.slashTimer = 0;
    this.desdeOTiro = 99;
    this.somAte = 0;
  }

  /** Inclina a arma pro lado pra onde o padrao esta' puxando. */
  onRecoilSide(yaw: number): void {
    this.recoilRoll = clamp(this.recoilRoll + yaw * KICK_ROLL, -KICK_ROLL_MAX, KICK_ROLL_MAX);
  }

  /** `duracao` ja' com as melhorias: o clipe do modelo tem que acabar junto com a recarga. */
  onReloadStart(duracao: number, vazia: boolean): void {
    this.somAte = 0;
    this.recarregouVazia = vazia;
    this.desdeOTiro = 99;
    this.models.get(this.current)?.animator?.reload(duracao);
  }

  // ------------------------------------------------------------------
  // quadro
  // ------------------------------------------------------------------

  update(dt: number, opts: QuadroDaArma): void {
    const rig = this.rigs.get(this.current)!;
    const pega = rig.pega;
    // Com a luneta na tela a arma so' atrapalha a vista.
    rig.root.visible = !opts.scopedOut;
    const kind = WEAPON_DEFS[this.current].kind;

    // Recuo volta pra posicao. Bem mais rapido que os 14/12/9 originais: o pulo
    // da arma continua legivel, mas ela reassenta antes do proximo tiro em vez
    // de ficar oscilando por cima do anterior numa rajada.
    this.recoilOffset = damp(this.recoilOffset, 0, 24, dt);
    this.recoilRot = damp(this.recoilRot, 0, 22, dt);
    this.recoilRoll = damp(this.recoilRoll, 0, 17, dt);

    // balanco de caminhada (some ao mirar)
    if (opts.grounded && opts.moveSpeed01 > 0.05) {
      this.bobPhase += dt * (6 + opts.moveSpeed01 * 7);
    }
    const bobStrength = opts.moveSpeed01 * (1 - opts.adsAmount * 0.85) * (opts.grounded ? 1 : 0.25);
    this.bobOffset.set(
      Math.sin(this.bobPhase) * BOB_X * bobStrength,
      Math.abs(Math.cos(this.bobPhase)) * -BOB_Y * bobStrength,
      0,
    );

    // sway: a arma "fica pra tras" quando voce vira o mouse
    const swayScale = 1 - opts.adsAmount * 0.7;
    this.swayX = damp(this.swayX, -opts.lookDX * SWAY_GAIN * swayScale, SWAY_DAMP, dt);
    this.swayY = damp(this.swayY, opts.lookDY * SWAY_GAIN * swayScale, SWAY_DAMP, dt);
    this.swayX = THREE.MathUtils.clamp(this.swayX, -SWAY_LIMIT, SWAY_LIMIT);
    this.swayY = THREE.MathUtils.clamp(this.swayY, -SWAY_LIMIT, SWAY_LIMIT);

    // Recarga da arma de caixas: ela desce e gira pra fora. Com maos, quem conta a
    // historia e' a sequencia; com clipe no modelo, e' o clipe.
    this.reloadAmount = pega?.recarga ? 0
      : opts.reloading ? Math.sin(opts.reloadProgress * Math.PI)
      : damp(this.reloadAmount, 0, 10, dt);

    // Modelo com esqueleto precisa da animacao avancando, senao congela na pose
    // de repouso — que no AK e' a arma com um pente solto flutuando do lado.
    // So' a arma na mao: as outras estao invisiveis e nao pagam nada.
    const modelo = this.models.get(this.current);
    if (modelo?.animator) {
      modelo.animator.update(dt, opts.moveSpeed01, opts.grounded, opts.adsAmount);
      // A animacao acabou de reescrever a pose de todos os ossos que ela toca,
      // inclusive os que devem ficar escondidos — entao esconder vem DEPOIS
      // dela. A excecao e' a recarga: e' justamente o pente escondido que o
      // clipe encaixa na arma, entao durante ela ele precisa aparecer.
      if (modelo.hidden) esconder(modelo.hidden);
      if (modelo.hiddenReload) {
        // O pente avulso e' o UNICO que reaparece, e so' na recarga. Juntar os
        // dois grupos fazia a recarga revelar os cartuchos do modelo tambem.
        if (modelo.animator.recarregando) mostrar(modelo.hiddenReload);
        else esconder(modelo.hiddenReload);
      }
    }

    // Que sequencia esta' valendo: recarga, ou o que se faz depois do tiro.
    this.desdeOTiro += dt;
    const doTiro = pega?.tiro && (this.desdeOTiro < pega.tiro.dura || this.lancada) ? pega.tiro : undefined;
    const seq: Sequencia | undefined = opts.reloading ? pega?.recarga ?? SO_SONS : doTiro;
    const t = opts.reloading ? opts.reloadProgress : doTiro ? Math.min(1, this.desdeOTiro / doTiro.dura) : 0;
    if (seq?.arma) lerTrilha(seq.arma, t, _seis); else _seis.fill(0);
    this.moverPecas(rig, seq, t, opts);
    if (seq?.sons) for (const [quando, som] of seq.sons) if (quando > this.somAte && quando <= t) this.onSom?.(som);
    this.somAte = seq ? Math.max(this.somAte, t) : 0;

    // troca de arma: sobe da parte de baixo da tela
    this.switchAmount = damp(this.switchAmount, 0, 11, dt);

    const quadril = pega?.quadril;
    const base = _base.fromArray(quadril?.em ?? HIP_POS.toArray()).lerp(rig.mira.pos, opts.adsAmount);
    const firme = 1 - opts.adsAmount * 0.35;
    rig.root.position.set(
      base.x + this.bobOffset.x + this.swayX + this.reloadAmount * 0.05 + _seis[0]! * firme,
      base.y + this.bobOffset.y + this.swayY - this.reloadAmount * 0.14 - this.switchAmount * 0.3 + _seis[1]! * firme,
      base.z + this.recoilOffset + _seis[2]! * firme,
    );
    const hip = 1 - opts.adsAmount;
    const giro = quadril?.giro ?? (modelo ? MODEL_HIP_GIRO : HIP_GIRO);
    rig.root.rotation.set(
      giro[0] * hip + rig.mira.giro * opts.adsAmount + this.recoilRot * KICK_ROT_APPLIED + this.reloadAmount * 0.75 + this.switchAmount * 0.4 + _seis[3]!,
      giro[1] * hip - this.swayX * SWAY_TILT + this.reloadAmount * 0.3 + _seis[4]!,
      giro[2] * hip + this.swayY * SWAY_ROLL - this.reloadAmount * 0.35 + this.recoilRoll + _seis[5]!,
    );

    this.slashTimer = Math.max(0, this.slashTimer - dt);
    if (kind === 'melee' && this.slashTimer > 0) this.golpear(rig.root);
    this.throwTimer = Math.max(0, this.throwTimer - dt);
    if (kind === 'grenade') this.arremessar(rig);
    _solta.set(
      (quadril?.em[0] ?? 0) + this.bobOffset.x + this.swayX,
      (quadril?.em[1] ?? 0) + this.bobOffset.y + this.swayY - this.switchAmount * 0.3,
      quadril?.em[2] ?? 0,
    );

    this.porBracos(rig, opts, seq, t);
    this.cuspir(rig, !!modelo?.animator);
    this.acenderCano(rig, dt);
  }

  /** A capsula sai na hora do gesto: com o ferrolho sozinho, no tiro; com a bomba, na puxada. */
  private cuspir(rig: Rig, propria: boolean): void {
    const j = rig.pega?.janela;
    if (!this.falta || !j || this.desdeOTiro < (j.quando ?? 0)) return;
    this.falta = false;
    rig.root.updateWorldMatrix(true, false);
    this.onCapsula?.(this.current, _base.fromArray(j.em).applyMatrix4(rig.root.matrixWorld),
      _cot.fromArray(j.vai).applyQuaternion(rig.root.quaternion), propria);
  }

  /** Ferrolho, pente, bomba, cao e gatilho: sequencia por cima do que o tiro faz sozinho. */
  private moverPecas(rig: Rig, seq: Sequencia | undefined, t: number, opts: QuadroDaArma): void {
    const f = rig.pega?.ferrolho;
    for (const [nome, no] of Object.entries(rig.partes) as [NomeDaParte, THREE.Object3D][]) {
      const repouso = no.userData.repouso as THREE.Vector3 | undefined;
      if (!repouso) continue;
      const trilha = seq?.partes?.[nome];
      if (trilha) lerTrilha(trilha, t, _peca); else _peca.fill(0);
      if (nome === 'ferrolho' && f) {
        // Aberto sem bala, e na recarga so' fecha quando a mao bate nele.
        const aberto = !!f.trava && (opts.reloading ? this.recarregouVazia && t < f.trava : !!opts.vazia && this.desdeOTiro > f.tempo * 0.4);
        const k = this.desdeOTiro / f.tempo;
        _peca[2]! += f.curso * (aberto ? 1 : k < 1 ? Math.min(1, k * 4) * (k < 0.25 ? 1 : 1 - (k - 0.25) / 0.75) : 0);
      }
      // O cao bate e fica armado; o gatilho volta com o dedo.
      if (nome === 'cao') _peca[3]! -= 0.7 * Math.max(0, 1 - this.desdeOTiro / 0.05);
      if (nome === 'gatilho') _peca[3]! += 0.28 * Math.max(0, 1 - this.desdeOTiro / 0.12);
      no.position.set(repouso.x + _peca[0]!, repouso.y + _peca[1]!, repouso.z + _peca[2]!);
      no.rotation.set(_peca[3]!, _peca[4]!, _peca[5]!);
      const some = seq?.some?.[nome];
      no.visible = !some?.some(([de, ate]) => t >= de && t < ate);
    }
  }

  /**
   * Golpe de faca: o leve e' um arco de um lado pro outro (alternando), a estocada
   * recua e enfia pra frente. Sem isto a faca so' "piscaria" o dano.
   */
  private golpear(root: THREE.Group): void {
    const t = 1 - this.slashTimer / this.slashTime;
    const s = Math.sin(t * Math.PI);
    if (this.slashHeavy) {
      const recuo = t < 0.35 ? Math.sin((t / 0.35) * Math.PI * 0.5) : 1 - (t - 0.35) / 0.65;
      const golpe = t < 0.35 ? 0 : Math.sin(((t - 0.35) / 0.65) * Math.PI);
      root.position.z += recuo * 0.05 - golpe * 0.2;
      root.position.x -= golpe * 0.1;
      root.position.y += golpe * 0.04;
      root.rotation.y += golpe * 0.5;
      root.rotation.x -= recuo * 0.25;
    } else {
      const lado = this.slashSide;
      const p = t * 2 - 1; // -1 .. 1, atravessa a tela
      root.position.x -= (0.05 + p * 0.14 * lado) * s;
      root.position.y += 0.03 * s - p * 0.03 * lado * s;
      root.position.z -= 0.08 * s;
      root.rotation.y += 0.9 * s * lado;
      root.rotation.z -= 1.1 * s * lado;
    }
  }

  private arremessar(rig: Rig): void {
    const t = this.throwTimer > 0 ? 1 - this.throwTimer / ARREMESSO : this.lancada ? 1 : 0;
    // Saiu da mao: a granada ja' e' a do mundo.
    if (t > 0.38) this.lancada = true;
    rig.partes.ferrolho!.visible = !this.lancada;
    if (t <= 0) return;
    const atras = Math.sin(Math.min(t / 0.35, 1) * Math.PI * 0.5);
    const frente = t > 0.35 ? (t - 0.35) / 0.65 : 0;
    rig.root.position.y += atras * 0.07 - frente * 0.25;
    rig.root.position.z += atras * 0.06 - frente * 0.25;
    rig.root.rotation.x -= atras * 0.6 - frente * 1.2;
  }

  /** As duas maos no lugar delas, seguindo a arma, a peca que seguram ou o caminho entre dois postos. */
  private porBracos(rig: Rig, opts: QuadroDaArma, seq: Sequencia | undefined, t: number): void {
    const pega = rig.pega;
    this.bracos.grupo.visible = rig.root.visible && !!pega;
    if (!pega || !rig.root.visible) return;
    rig.root.updateMatrix();
    rig.root.updateMatrixWorld(true);
    _inv.copy(rig.root.matrixWorld).invert();

    for (const esquerda of [false, true]) {
      const braco = esquerda ? this.bracos.esquerdo : this.bracos.direito;
      const casa = esquerda ? 'esquerda' : 'direita';
      const trilha = seq?.[casa];
      if (trilha) lerPostos(trilha, t, _trecho); else { _trecho.de = _trecho.para = casa; _trecho.k = 0; }
      const { de, para, k } = _trecho;
      this.posto(rig, pega, de, esquerda, _a);
      if (k > 0) misturarMaos(_a, this.posto(rig, pega, para, esquerda, _b), k, _a);
      const chega = this.achar(pega, para);
      braco.pose((k < 0.5 ? this.achar(pega, de) : chega).pose);
      if (esquerda) this.carregar(rig, k > 0 ? chega.leva : undefined, chega.pose, pega.mao);
      // O cotovelo acompanha a arma pela metade: o braco dobra em vez de deslizar.
      const c = pega.cotovelos[esquerda ? 1 : 0];
      const ancora = pega.quadril?.em ?? HIP_POS.toArray();
      const onde = chega.livre ? _solta : rig.root.position;
      _cot.set(
        c[0] + (onde.x - ancora[0]) * 0.45 + (esquerda ? -0.05 : 0.08) * opts.adsAmount,
        c[1] + (onde.y - ancora[1]) * 0.5 - (esquerda ? 0 : 0.1) * opts.adsAmount,
        c[2] + (onde.z - ancora[2]) * 0.3,
      );
      braco.por(_a, _cot);
    }
  }

  /** Poe na mao esquerda (`_a`) a peca que ela esta' trazendo: o cartucho da escopeta. */
  private carregar(rig: Rig, nome: NomeDaParte | undefined, pose: NomeDaPose, tamanho: number): void {
    const peca = rig.partes.cartucho;
    if (!peca) return;
    _m.copy(rig.root.matrix).invert().multiply(_a);
    if (rig.naArgola) {
      peca.matrix.copy(rig.partes.ferrolho!.matrix).invert().multiply(_m).multiply(rig.naArgola);
      peca.matrixWorldNeedsUpdate = true;
      return;
    }
    peca.visible = nome === 'cartucho';
    if (!peca.visible) return;
    // Deitado entre os dedos, a ponta pra frente. A mao esquerda e' espelhada: x troca.
    peca.position.copy(centroDaPegada(pose)).applyMatrix4(_m);
    _m.decompose(_cot, peca.quaternion, _base);
    peca.quaternion.multiply(_deitado);
    peca.scale.setScalar(tamanho / 0.74);
  }

  private achar(pega: Empunhadura, nome: string): Posto {
    return nome === 'direita' ? pega.direita : nome === 'esquerda' ? pega.esquerda : pega.postos?.[nome] ?? postoFora;
  }

  /** A mao num posto, no espaco da camera e ja' com o que a arma (ou a peca dela) andou. */
  private posto(rig: Rig, pega: Empunhadura, nome: string, esquerda: boolean, fora: THREE.Matrix4): THREE.Matrix4 {
    const p = this.achar(pega, nome);
    encaixe(p, pega.mao, esquerda, fora);
    if (p.livre) return fora.premultiply(_m.makeTranslation(_solta));
    const j = (p.com && rig.juntas[p.com]) || rig.juntas.arma;
    if (j) fora.premultiply(_m.multiplyMatrices(_inv, j.no.matrixWorld).multiply(j.volta));
    return fora.premultiply(rig.root.matrix);
  }

  private acenderCano(rig: Rig, dt: number): void {
    this.flashTimer = Math.max(0, this.flashTimer - dt);
    const on = this.flashTimer > 0;
    rig.flash.visible = on;
    if (!on) { this.flashLight.intensity = 0; return; }
    // O timer nasce em 0.055 e o divisor e' 0.045, entao `t` comeca em 1.22:
    // sem o teto, o pico da luz e 22% mais forte do que o numero abaixo diz.
    const t = Math.min(this.flashTimer / 0.045, 1);
    (rig.flash.material as THREE.MeshBasicMaterial).opacity = t;
    rig.flash.rotation.z = Math.random() * Math.PI;
    rig.flash.scale.setScalar(lerp(0.75, 1.5, Math.random()));
    this.flashLight.position.copy(rig.root.position).add(rig.muzzlePoint.position);
    this.flashLight.intensity = t * LUZ_DO_CLARAO;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.bracos.dispose();
    // O mixer guarda referencia pros ossos; sem soltar, o recarregamento a
    // quente do dev empilha uma animacao por cima da outra.
    for (const m of this.models.values()) m.animator?.dispose();
  }
}
