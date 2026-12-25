import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { gltfLoader } from '../core/gltf';
import type { Team } from './types';

/**
 * Corpo de modelo pros bots do competitivo: os personagens do "Ultimate
 * Modular Men/Women Pack", de Quaternius (CC0), os mesmos do volei3d.
 *
 * E' uma PELE, como no volei: o `Bot` continua dizendo onde o corpo esta', pra
 * onde olha e onde estao as caixas de acerto. Nada de regra sabe que existe
 * modelo — e, sem os arquivos, o bot volta pro corpo de caixas.
 *
 * Os arquivos sao OPCIONAIS, achados por `import.meta.glob` (como os sons de
 * tiro): pasta vazia devolve `{}` e o build passa. Import estatico quebraria a
 * compilacao de quem nao tem o arquivo.
 *
 * O que o pack traz e o que falta:
 *
 * - traz Idle, Walk e Run nas quatro direcoes, e so' no arquivo BASE de cada
 *   familia (o volei3d tirou as outras 18 clipes pra caber). As quatro direcoes
 *   importam aqui como la': o bot anda de lado o tempo todo trocando tiro;
 * - NAO traz segurar arma, agachar nem cair. Os tres saem de conta: a arma e'
 *   segurada por IK de dois ossos (os bracos vao ate' o punho e a telha da
 *   arma), o agachar baixa o quadril e dobra as pernas pelo mesmo IK, e a
 *   queda e' o tombo de corpo inteiro que o bot de caixas ja' fazia.
 */

const ARQUIVOS = import.meta.glob('../../assets/corpos/*.glb', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>;

const urlDe = (nome: string): string | undefined => ARQUIVOS[`../../assets/corpos/${nome}.glb`];

type Familia = 'masculino' | 'feminino';

/** O arquivo de cada familia que leva as clipes (o resto vem so' com malha). */
const BASE: Record<Familia, string> = {
  masculino: 'masculino-worker',
  feminino: 'feminino-worker',
};

interface Figurino {
  arquivo: string;
  /**
   * Materiais que trocam pra cor do time. E' o que separa CORSARIO de GUARDA
   * de longe: silhueta de personagem do pack nao basta, cada time tem homem e
   * mulher de roupa variada.
   */
  tinta: readonly string[];
}

/** Quem veste cada time. A ordem e' a de entrada em campo. */
const ELENCO: Record<Team, readonly Figurino[]> = {
  atk: [
    { arquivo: 'masculino-punk', tinta: ['White'] },
    { arquivo: 'feminino-adventurer', tinta: ['Green'] },
    { arquivo: 'masculino-casual_hoodie', tinta: ['Purple'] },
    { arquivo: 'feminino-punk', tinta: ['Pink'] },
    { arquivo: 'masculino-adventurer', tinta: ['Green'] },
  ],
  def: [
    { arquivo: 'masculino-swat', tinta: ['Swat'] },
    { arquivo: 'feminino-soldier', tinta: ['Swat'] },
    { arquivo: 'masculino-suit', tinta: ['Suit'] },
    { arquivo: 'feminino-scifi', tinta: ['LightBlue'] },
    { arquivo: 'masculino-worker', tinta: ['Worker_Vest'] },
  ],
};

const COR_DO_TIME: Record<Team, THREE.Color> = {
  atk: new THREE.Color('#c8641e'),
  def: new THREE.Color('#2f5f9e'),
};

/** As clipes que o pack tem pra locomocao. */
const CLIPES = ['Idle', 'Walk', 'Run', 'Run_Back', 'Run_Left', 'Run_Right'] as const;
type Clipe = (typeof CLIPES)[number];
const CICLOS: readonly Clipe[] = ['Walk', 'Run', 'Run_Back', 'Run_Left', 'Run_Right'];

/**
 * A esfera de corte do corpo, em metros dos pes. Fixa, e nao calculada: o three
 * calcularia uma vez, na pose do primeiro quadro, e um braco esticado depois
 * sairia dela (o volei3d mediu: nada passa de 1,15 m do centro).
 */
const ESFERA = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.5);

/** O pack olha pra +Z; o bot olha pra -Z. */
const VIRADA = Math.PI;

// ---------------------------------------------------------------------------
// montagem: as pecas de um arquivo viram UMA malha com UM esqueleto
// ---------------------------------------------------------------------------

/**
 * Junta as pecas do arquivo numa malha so', com a cor de cada material virando
 * cor de vertice.
 *
 * Cada peca vem com o proprio esqueleto, e a matriz inversa de cada osso
 * ajustada pra desfazer a quantizacao daquela peca — e' por isso que nao da'
 * pra so' concatenar os vertices. Cada vertice e' levado pra onde ele APARECE
 * em repouso (pele aplicada), e o esqueleto novo usa a inversa do repouso. Do
 * jeito que vem, um personagem sao ~12 malhas, cada uma desenhada duas vezes
 * por quadro (imagem e sombra); dez bots seriam 240 desenhos so' de gente.
 */
export function montar(cena: THREE.Object3D, cor: (material: string, base: THREE.Color) => THREE.Color): THREE.Object3D {
  const raiz = cloneSkinned(cena);
  raiz.position.set(0, 0, 0);
  raiz.rotation.set(0, 0, 0);
  raiz.scale.set(1, 1, 1);
  raiz.updateMatrixWorld(true);

  const peles: THREE.SkinnedMesh[] = [];
  raiz.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) peles.push(o as THREE.SkinnedMesh); });
  if (peles.length === 0) throw new Error('modelo sem malha com esqueleto');

  const ossos = peles[0]!.skeleton.bones;
  const indiceDe = new Map<string, number>();
  ossos.forEach((b, i) => indiceDe.set(b.name, i));

  let nv = 0;
  let ni = 0;
  for (const m of peles) {
    const g = m.geometry;
    nv += g.attributes.position!.count;
    ni += g.index ? g.index.count : g.attributes.position!.count;
  }
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const cores = new Float32Array(nv * 3);
  const si = new Uint16Array(nv * 4);
  const sw = new Float32Array(nv * 4);
  const idx = new Uint32Array(ni);

  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const accP = new THREE.Vector3();
  const accN = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const i4 = new THREE.Vector4();
  const w4 = new THREE.Vector4();
  const c = new THREE.Color();
  let ov = 0;
  let oi = 0;

  for (const m of peles) {
    const g = m.geometry;
    const P = g.attributes.position!;
    const N = g.attributes.normal;
    const SI = g.attributes.skinIndex!;
    const SW = g.attributes.skinWeight!;
    const C = g.attributes.color;
    const mat = m.material as THREE.MeshStandardMaterial;
    const base = cor(mat.name, mat.color);

    // Matriz de pele de cada osso, em repouso, ja' levando pro espaco da raiz.
    const K = m.skeleton.bones.map((b, j) => new THREE.Matrix4()
      .multiplyMatrices(m.matrixWorld, m.bindMatrixInverse)
      .multiply(b.matrixWorld)
      .multiply(m.skeleton.boneInverses[j]!)
      .multiply(m.bindMatrix));
    const KN = K.map((k) => new THREE.Matrix3().getNormalMatrix(k));
    const remapa = m.skeleton.bones.map((b) => indiceDe.get(b.name) ?? 0);

    for (let k = 0; k < P.count; k++) {
      v.fromBufferAttribute(P, k);
      if (N) n.fromBufferAttribute(N, k); else n.set(0, 1, 0);
      i4.fromBufferAttribute(SI as THREE.BufferAttribute, k);
      w4.fromBufferAttribute(SW as THREE.BufferAttribute, k);
      accP.set(0, 0, 0);
      accN.set(0, 0, 0);
      for (let e = 0; e < 4; e++) {
        const w = w4.getComponent(e);
        if (w <= 0) continue;
        const j = i4.getComponent(e);
        accP.addScaledVector(tmp.copy(v).applyMatrix4(K[j]!), w);
        accN.addScaledVector(tmp.copy(n).applyMatrix3(KN[j]!), w);
        si[(ov + k) * 4 + e] = remapa[j]!;
        sw[(ov + k) * 4 + e] = w;
      }
      accN.normalize();
      pos.set([accP.x, accP.y, accP.z], (ov + k) * 3);
      nor.set([accN.x, accN.y, accN.z], (ov + k) * 3);
      c.copy(base);
      if (C) { c.r *= C.getX(k); c.g *= C.getY(k); c.b *= C.getZ(k); }
      cores.set([c.r, c.g, c.b], (ov + k) * 3);
    }
    if (g.index) {
      for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.getX(k) + ov;
      oi += g.index.count;
    } else {
      for (let k = 0; k < P.count; k++) idx[oi + k] = k + ov;
      oi += P.count;
    }
    ov += P.count;
  }

  for (const m of peles) m.removeFromParent();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(cores, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.boundingSphere = ESFERA.clone();

  const malha = new THREE.SkinnedMesh(geo, material());
  malha.name = 'corpo';
  malha.castShadow = true;
  raiz.add(malha);
  raiz.updateMatrixWorld(true);
  const inversas = ossos.map((b) => b.matrixWorld.clone().invert());
  malha.bind(new THREE.Skeleton(ossos, inversas), new THREE.Matrix4());
  malha.boundingSphere = ESFERA.clone();
  return raiz;
}

let _material: THREE.MeshStandardMaterial | null = null;
/** Um material pra todo corpo: o pack usa o mesmo em tudo, so' a cor muda. */
function material(): THREE.MeshStandardMaterial {
  _material ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
  return _material;
}

// ---------------------------------------------------------------------------
// medidas das clipes
// ---------------------------------------------------------------------------

interface Passo {
  /** Metros por segundo que o pe' de apoio desliza pra tras, tocando a 1x. */
  velocidade: number;
  /** Fracao do ciclo em que o pe' esquerdo pisa: alinha as clipes na mistura. */
  pisada: number;
}

/**
 * Mede cada ciclo uma vez por familia: a que velocidade o pe' de apoio desliza
 * (e' a velocidade "natural" da clipe — tocar mais rapido que o chao anda faz
 * patinar) e em que fase o pe' esquerdo pisa. Sem alinhar pela pisada, misturar
 * Run com Run_Left trocaria o pe' de apoio no meio da mistura.
 */
function medirPassos(raiz: THREE.Object3D, clipes: Map<Clipe, THREE.AnimationClip>): Map<Clipe, Passo> {
  const out = new Map<Clipe, Passo>();
  const pe = raiz.getObjectByName('FootL');
  if (!pe) return out;
  const mixer = new THREE.AnimationMixer(raiz);
  const p = new THREE.Vector3();
  const N = 90;
  for (const nome of CICLOS) {
    const clipe = clipes.get(nome);
    if (!clipe) continue;
    const acao = mixer.clipAction(clipe).play();
    const ys: number[] = [];
    const hs: THREE.Vector2[] = [];
    for (let i = 0; i < N; i++) {
      mixer.setTime((clipe.duration * i) / N);
      raiz.updateMatrixWorld(true);
      pe.getWorldPosition(p);
      ys.push(p.y);
      hs.push(new THREE.Vector2(p.x, p.z));
    }
    const menor = Math.min(...ys);
    let pisada = 0;
    let soma = 0;
    let conta = 0;
    for (let i = 0; i < N; i++) {
      if (ys[i] === menor) pisada = i / N;
      // Velocidade do pe' enquanto ele esta' no chao (ate' 2 cm acima do minimo).
      if (ys[i]! < menor + 0.02 && ys[(i + 1) % N]! < menor + 0.02) {
        soma += hs[(i + 1) % N]!.distanceTo(hs[i]!) / (clipe.duration / N);
        conta++;
      }
    }
    out.set(nome, { velocidade: conta > 0 ? soma / conta : 3, pisada });
    acao.stop();
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(raiz);
  return out;
}

// ---------------------------------------------------------------------------
// o que sai do carregamento
// ---------------------------------------------------------------------------

interface Molde {
  familia: Familia;
  raiz: THREE.Object3D;
}

interface FamiliaPronta {
  clipes: Map<Clipe, THREE.AnimationClip>;
  passos: Map<Clipe, Passo>;
}

export interface BotBodies {
  moldes: Record<Team, Molde[]>;
  familias: Record<Familia, FamiliaPronta>;
}

let carregados: BotBodies | null = null;

/**
 * Carrega o elenco. Roda no `main.ts`, junto com as armas, ANTES do jogo
 * existir — o aquecimento de shaders precisa do material com pele.
 *
 * Qualquer falta (arquivo base ausente, modelo que nao abre) desliga os corpos
 * inteiros, e nao so' o personagem: metade do time de modelo e metade de caixa
 * leria como dois jogos.
 */
export async function loadBotBodies(): Promise<BotBodies | null> {
  if (carregados) return carregados;
  const nomes = new Set<string>([BASE.masculino, BASE.feminino]);
  for (const t of ['atk', 'def'] as Team[]) for (const f of ELENCO[t]) nomes.add(f.arquivo);
  for (const nome of nomes) if (!urlDe(nome)) return null;

  try {
    const loader = gltfLoader();
    const lidos = new Map<string, { scene: THREE.Object3D; animations: THREE.AnimationClip[] }>();
    await Promise.all([...nomes].map(async (nome) => {
      const g = await loader.loadAsync(urlDe(nome)!);
      lidos.set(nome, g);
    }));

    const familias = {} as Record<Familia, FamiliaPronta>;
    for (const fam of ['masculino', 'feminino'] as Familia[]) {
      const base = lidos.get(BASE[fam])!;
      const clipes = new Map<Clipe, THREE.AnimationClip>();
      for (const nome of CLIPES) {
        const c = base.animations.find((a) => a.name === nome);
        if (!c) throw new Error(`clipe ${nome} faltando em ${BASE[fam]}`);
        clipes.set(nome, c);
      }
      const molde = cloneSkinned(base.scene);
      familias[fam] = { clipes, passos: medirPassos(molde, clipes) };
    }

    const moldes = { atk: [], def: [] } as Record<Team, Molde[]>;
    for (const time of ['atk', 'def'] as Team[]) {
      for (const f of ELENCO[time]) {
        const lido = lidos.get(f.arquivo)!;
        const familia: Familia = f.arquivo.startsWith('feminino') ? 'feminino' : 'masculino';
        const raiz = montar(lido.scene, (nome, base) => (
          f.tinta.includes(nome) ? COR_DO_TIME[time].clone().lerp(base, 0.25) : base.clone()
        ));
        moldes[time].push({ familia, raiz });
      }
    }

    // As pecas originais nao sao mais usadas: so' as juntas.
    for (const g of lidos.values()) {
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
      });
    }

    carregados = { moldes, familias };
    return carregados;
  } catch (e) {
    console.warn('[corpos] modelos dos bots indisponiveis, usando corpo de caixas:', e);
    return null;
  }
}

export function botBodies(): BotBodies | null {
  return carregados;
}

export function disposeBotBodies(): void {
  if (!carregados) return;
  for (const t of ['atk', 'def'] as Team[]) {
    for (const m of carregados.moldes[t]) {
      m.raiz.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    }
  }
  _material?.dispose();
  _material = null;
  carregados = null;
}

// ---------------------------------------------------------------------------
// um corpo em campo
// ---------------------------------------------------------------------------

/** Como a mao segura o que esta' nela. */
export type Empunhadura = 'longa' | 'curta' | 'faca' | 'granada';

export interface PoseDoCorpo {
  /** Velocidade no plano, em m/s, no referencial do bot: x pra direita, y pra frente. */
  frente: number;
  lado: number;
  /** 0 em pe', 1 agachado. */
  agachado: number;
  /** Mira vertical, radianos (positivo olha pra cima). */
  pitch: number;
  empunhadura: Empunhadura;
  /** Arma baixa, cruzada na frente do corpo: o tronco nao gira pra encaixar a coronha. */
  descanso?: boolean;
  /** Giro extra da cabeca, em radianos, pra quem olha em volta. */
  cabeca?: number;
  /** A arma, ja' posicionada: os bracos vao ate' estes dois pontos dela. */
  arma: THREE.Object3D;
  /** Onde a mao direita e a esquerda pegam, no espaco da arma. */
  punho: THREE.Vector3;
  telha: THREE.Vector3;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();
const _f = new THREE.Vector3();
const _g = new THREE.Vector3();
const _h = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _eixoY = new THREE.Vector3(0, 1, 0);

const _frente = new THREE.Vector3();
const _direita = new THREE.Vector3();
const _alvo = new THREE.Vector3();
const _polo = new THREE.Vector3();

/** Quanto o quadril desce agachado, em metros. A caixa da cabeca desce 0,5. */
const AGACHA_QUADRIL = 0.4;
/** E quanto o tronco inclina pra frente, em radianos, pra fechar a diferenca. */
const AGACHA_TRONCO = 0.32;
/** Fracao da mira que o peito acompanha; o resto vai na cabeca. */
const MIRA_PEITO = 0.45;
const MIRA_CABECA = 0.4;
/**
 * Giro do tronco segurando arma longa: o ombro esquerdo vem pra frente, como
 * quem encaixa a coronha. Sem isso o braco esquerdo nao alcanca a telha — os
 * bracos do pack sao curtos (42 cm do ombro ao pulso).
 */
const GIRO_EMPUNHANDO = -0.45;

/** Direcao do eixo +Y de um osso, no mundo (o osso do pack aponta pro filho em +Y). */
function eixo(osso: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(_eixoY).applyQuaternion(osso.getWorldQuaternion(_q2));
}

/** Gira o osso no MUNDO pela menor rotacao que leva `de` em `para`. */
function girar(osso: THREE.Object3D, de: THREE.Vector3, para: THREE.Vector3): void {
  if (de.lengthSq() < 1e-10 || para.lengthSq() < 1e-10) return;
  _q.setFromUnitVectors(de.normalize(), para.normalize());
  girarNoMundo(osso, _q);
}

function girarNoMundo(osso: THREE.Object3D, q: THREE.Quaternion): void {
  const mundo = osso.getWorldQuaternion(_q3);
  mundo.premultiply(q);
  const pai = osso.parent!.getWorldQuaternion(_q2);
  osso.quaternion.copy(pai.invert().multiply(mundo));
  osso.updateMatrixWorld(true);
}

/**
 * IK de dois ossos: leva a ponta da cadeia `a -> b -> (ponta)` ate' `alvo`,
 * com o cotovelo (ou joelho) puxado pro lado de `polo`. `l2` e' o comprimento
 * de `b` ate' a ponta — passado porque a canela do pack nao tem osso filho (o
 * pe' fica pendurado na raiz).
 */
function ik(a: THREE.Object3D, b: THREE.Object3D, l2: number, alvo: THREE.Vector3, polo: THREE.Vector3): void {
  const A = a.getWorldPosition(_a);
  const B = b.getWorldPosition(_b);
  const l1 = A.distanceTo(B);
  const paraAlvo = _c.subVectors(alvo, A);
  const d = THREE.MathUtils.clamp(paraAlvo.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  paraAlvo.normalize();
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  // Direcao do polo, perpendicular a' reta ate' o alvo.
  const p = _d.subVectors(polo, A);
  p.addScaledVector(paraAlvo, -p.dot(paraAlvo));
  if (p.lengthSq() < 1e-8) p.set(0, -1, 0);
  p.normalize();
  const joelho = _e.copy(A).addScaledVector(paraAlvo, l1 * cosA).addScaledVector(p, l1 * sinA);
  const ponta = _f.copy(A).addScaledVector(paraAlvo, d);

  girar(a, eixo(a, _g), joelho.sub(A));
  const B2 = b.getWorldPosition(_h);
  girar(b, eixo(b, _g), ponta.sub(B2));
}

interface Ossos {
  body: THREE.Bone;
  abdomen: THREE.Bone;
  torso: THREE.Bone;
  chest: THREE.Bone;
  neck: THREE.Bone;
  head: THREE.Bone;
  bracoL: THREE.Bone; anteL: THREE.Bone; pulsoL: THREE.Bone;
  bracoR: THREE.Bone; anteR: THREE.Bone; pulsoR: THREE.Bone;
  coxaL: THREE.Bone; canelaL: THREE.Bone; peL: THREE.Bone;
  coxaR: THREE.Bone; canelaR: THREE.Bone; peR: THREE.Bone;
}

export class BotBody {
  /** Vai dentro do `group` do bot: herda posicao, giro e o tombo da morte. */
  readonly raiz = new THREE.Group();
  readonly malha: THREE.SkinnedMesh;
  private readonly modelo: THREE.Object3D;
  private readonly mixer: THREE.AnimationMixer;
  private readonly acoes = new Map<Clipe, THREE.AnimationAction>();
  private readonly passos: Map<Clipe, Passo>;
  private readonly ossos: Ossos;
  private readonly canela: { L: number; R: number };
  /** Pose local de repouso dos ossos que a conta mexe: volta antes de cada quadro. */
  private readonly repouso: { osso: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion }[] = [];
  private readonly antebraco: { L: number; R: number };
  private fase = 0;
  private pesos = new Map<Clipe, number>();

  constructor(molde: Molde, familia: FamiliaPronta) {
    this.modelo = cloneSkinned(molde.raiz);
    this.modelo.rotation.y = VIRADA;
    this.raiz.add(this.modelo);
    this.malha = this.modelo.getObjectByName('corpo') as THREE.SkinnedMesh;
    this.malha.boundingSphere = ESFERA.clone();
    this.malha.castShadow = true;

    const osso = (nome: string): THREE.Bone => {
      const o = this.modelo.getObjectByName(nome);
      if (!o) throw new Error(`osso ${nome} faltando`);
      return o as THREE.Bone;
    };
    this.ossos = {
      body: osso('Body'), abdomen: osso('Abdomen'), torso: osso('Torso'), chest: osso('Chest'),
      neck: osso('Neck'), head: osso('Head'),
      bracoL: osso('UpperArmL'), anteL: osso('LowerArmL'), pulsoL: osso('WristL'),
      bracoR: osso('UpperArmR'), anteR: osso('LowerArmR'), pulsoR: osso('WristR'),
      coxaL: osso('UpperLegL'), canelaL: osso('LowerLegL'), peL: osso('FootL'),
      coxaR: osso('UpperLegR'), canelaR: osso('LowerLegR'), peR: osso('FootR'),
    };
    // Sem isto, osso que a clipe nao anima acumularia o giro de quadro em quadro.
    for (const b of Object.values(this.ossos)) {
      this.repouso.push({ osso: b, p: b.position.clone(), q: b.quaternion.clone() });
    }

    this.mixer = new THREE.AnimationMixer(this.modelo);
    for (const nome of CLIPES) {
      const acao = this.mixer.clipAction(familia.clipes.get(nome)!);
      acao.play();
      acao.weight = nome === 'Idle' ? 1 : 0;
      if (nome !== 'Idle') acao.timeScale = 0;
      this.acoes.set(nome, acao);
      this.pesos.set(nome, nome === 'Idle' ? 1 : 0);
    }
    this.passos = familia.passos;

    // Comprimento da canela ate' o tornozelo, medido na pose de pe'.
    this.mixer.update(0);
    this.modelo.updateMatrixWorld(true);
    this.canela = {
      L: this.ossos.canelaL.getWorldPosition(_a).distanceTo(this.ossos.peL.getWorldPosition(_b)),
      R: this.ossos.canelaR.getWorldPosition(_a).distanceTo(this.ossos.peR.getWorldPosition(_b)),
    };
    this.antebraco = {
      L: this.ossos.anteL.getWorldPosition(_a).distanceTo(this.ossos.pulsoL.getWorldPosition(_b)),
      R: this.ossos.anteR.getWorldPosition(_a).distanceTo(this.ossos.pulsoR.getWorldPosition(_b)),
    };
  }

  /** Locomocao: pesos que somam 1, com os ciclos andando na mesma fase. */
  private locomover(dt: number, frente: number, lado: number): void {
    const v = Math.hypot(frente, lado);
    const anda = THREE.MathUtils.smoothstep(v, 0.15, 0.9);
    const cf = v > 0.01 ? Math.max(0, frente / v) : 0;
    const cb = v > 0.01 ? Math.max(0, -frente / v) : 0;
    const cr = v > 0.01 ? Math.max(0, lado / v) : 0;
    const cl = v > 0.01 ? Math.max(0, -lado / v) : 0;
    const soma = cf + cb + cr + cl || 1;
    const corre = THREE.MathUtils.smoothstep(v, 2.2, 4.2);
    const alvo: Record<Clipe, number> = {
      Idle: 1 - anda,
      Walk: anda * (cf / soma) * (1 - corre),
      Run: anda * (cf / soma) * corre,
      Run_Back: anda * (cb / soma),
      Run_Left: anda * (cl / soma),
      Run_Right: anda * (cr / soma),
    };
    // Os pesos andam ate' o alvo, sem saltar, e somam 1 (somando menos o three
    // completa com a pose de repouso, que e' torta).
    let total = 0;
    for (const nome of CLIPES) {
      const atual = this.pesos.get(nome)!;
      const novo = atual + (alvo[nome] - atual) * Math.min(1, dt * 10);
      this.pesos.set(nome, novo);
      total += novo;
    }
    // Comprimento de ciclo da mistura: quanto chao um ciclo inteiro cobre.
    let ciclo = 0;
    let pesoCiclos = 0;
    for (const nome of CICLOS) {
      const p = this.pesos.get(nome)!;
      const passo = this.passos.get(nome);
      const clipe = this.acoes.get(nome)!.getClip();
      if (!passo || p <= 0) continue;
      ciclo += p * passo.velocidade * clipe.duration;
      pesoCiclos += p;
    }
    if (pesoCiclos > 0.001 && v > 0.05) this.fase = (this.fase + (dt * v) / Math.max(0.2, ciclo / pesoCiclos)) % 1;

    for (const nome of CLIPES) {
      const acao = this.acoes.get(nome)!;
      acao.weight = this.pesos.get(nome)! / (total || 1);
      if (nome === 'Idle') continue;
      const passo = this.passos.get(nome);
      const f = (this.fase + (passo?.pisada ?? 0)) % 1;
      acao.time = f * acao.getClip().duration;
    }
  }

  /**
   * Primeira metade do quadro: clipe, agachar e tronco. Depois disto o peito
   * esta' no lugar, e o `Bot` posiciona a arma a partir dele (`peito`) antes de
   * chamar `bracos`.
   */
  animar(dt: number, pose: Omit<PoseDoCorpo, 'arma' | 'punho' | 'telha'>): void {
    for (const r of this.repouso) { r.osso.position.copy(r.p); r.osso.quaternion.copy(r.q); }
    this.locomover(dt, pose.frente, pose.lado);
    this.mixer.update(dt);
    const o = this.ossos;
    const raizDoBot = this.raiz.parent ?? this.raiz;
    raizDoBot.updateMatrixWorld(true);

    // Agachar: o quadril desce, o tronco inclina; as pernas fecham por IK com o
    // pe' parado onde a clipe o deixou (o pe' do pack e' filho da raiz).
    const ag = pose.agachado;
    if (ag > 0.001) {
      o.body.position.y -= AGACHA_QUADRIL * ag;
      o.body.updateMatrixWorld(true);
      const frenteMundo = _frente.set(0, 0, -1).applyQuaternion(raizDoBot.getWorldQuaternion(_q2));
      for (const lado of ['L', 'R'] as const) {
        const coxa = lado === 'L' ? o.coxaL : o.coxaR;
        const canela = lado === 'L' ? o.canelaL : o.canelaR;
        const pe = (lado === 'L' ? o.peL : o.peR).getWorldPosition(_alvo);
        const polo = coxa.getWorldPosition(_polo).addScaledVector(frenteMundo, 1);
        ik(coxa, canela, this.canela[lado], pe, polo);
      }
    }

    // Tronco: gira pra encaixar a arma e acompanha a mira em pitch.
    const direita = _direita.set(1, 0, 0).applyQuaternion(raizDoBot.getWorldQuaternion(_q2));
    const empunhando = pose.empunhadura === 'longa' || pose.empunhadura === 'curta';
    const giro = pose.empunhadura === 'longa' && !pose.descanso ? GIRO_EMPUNHANDO : 0;
    const inclina = AGACHA_TRONCO * ag;
    for (const [osso, f] of [[o.abdomen, 0.3], [o.torso, 0.35], [o.chest, 0.35]] as const) {
      if (giro !== 0) girarNoMundo(osso, _q.setFromAxisAngle(_eixoY, giro * f));
      const pitch = -inclina * f + (empunhando ? pose.pitch * MIRA_PEITO * f : 0);
      if (pitch !== 0) girarNoMundo(osso, _q.setFromAxisAngle(direita, pitch));
    }
    // Cabeca olha pra frente mesmo com o tronco girado, e segue o resto da mira.
    const pescoco = (pose.cabeca ?? 0) - giro * 0.7;
    if (pescoco !== 0) girarNoMundo(o.neck, _q.setFromAxisAngle(_eixoY, pescoco));
    girarNoMundo(o.head, _q.setFromAxisAngle(direita, pose.pitch * MIRA_CABECA + inclina * 0.5));
  }

  /** Segunda metade: as maos vao ate' a arma, ja' posicionada. */
  bracos(pose: PoseDoCorpo): void {
    if (pose.empunhadura === 'granada') return;
    const o = this.ossos;
    const direita = _direita.set(1, 0, 0).applyQuaternion((this.raiz.parent ?? this.raiz).getWorldQuaternion(_q2));
    pose.arma.updateMatrixWorld(true);
    // Mao direita no punho; a esquerda na telha (arma longa) ou junto da direita.
    const punho = pose.arma.localToWorld(_alvo.copy(pose.punho));
    const poloR = o.bracoR.getWorldPosition(_polo).addScaledVector(direita, 0.35);
    poloR.y -= 0.5;
    ik(o.bracoR, o.anteR, this.antebraco.R, punho, poloR);
    if (pose.empunhadura === 'faca') return;
    const telha = pose.arma.localToWorld(_alvo.copy(pose.telha));
    const poloL = o.bracoL.getWorldPosition(_polo).addScaledVector(direita, -0.35);
    poloL.y -= 0.5;
    ik(o.bracoL, o.anteL, this.antebraco.L, telha, poloL);
  }

  /** Ponto do peito no espaco do bot: e' dali que a arma sai. */
  peito(out: THREE.Vector3): THREE.Vector3 {
    this.ossos.chest.getWorldPosition(out);
    return (this.raiz.parent ?? this.raiz).worldToLocal(out);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.modelo);
  }
}

/** Corpo pro bot de indice `i` no time. `null` sem os modelos. */
export function makeBotBody(team: Team, i: number): BotBody | null {
  const c = carregados;
  if (!c) return null;
  const lista = c.moldes[team];
  const molde = lista[i % lista.length]!;
  return new BotBody(molde, c.familias[molde.familia]);
}
