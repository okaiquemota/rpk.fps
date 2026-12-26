import * as THREE from 'three';
import { AABB, distanceToBoxXZ, randRange, rayAABB, type Casca } from '../core/math';
import { WORLD } from '../config';
import { Arena } from './Arena';
import { BRUMA, Ceu } from './ceu';
import { Forno } from './forno';
import { pisoDe, type Piso } from '../som/batidas';
import { ceuVisto, SOL, SUN_DIR, usarCarta, type CartaDeLuz } from './luz';
import { Materiais } from './Materiais';
import { Pele } from './Pele';
import { TacticalMap } from './TacticalMap';

const _losDir = new THREE.Vector3();
const _face = new THREE.Vector3();
const _ouve = new THREE.Vector3();
const _soa = new THREE.Vector3();

/** Daqui pra cima e' teto, viga e passarela: nao ocupa o chao de ninguem. */
const TETO = 2.5;

/**
 * O mundo do jogo: ceu, sol, a arena e o estaleiro, e quem colide com o que. A
 * geometria visual e a fisica saem da MESMA lista de pecas — impossivel o mundo
 * desenhado divergir do mundo que colide.
 */
export class Level {
  readonly group = new THREE.Group();
  /** O que para bala, granada e gente, no layout de agora. */
  colliders: AABB[] = [];
  /** `colliders` mais o que so' segura gente (a beira do cais). */
  paraCorpo: AABB[] = [];
  readonly arena: Arena;
  /**
   * O mapa do competitivo. Nasce junto com o nivel (e no aquecimento) pra nao
   * pagar textura nem shader na hora de escolher o modo.
   */
  readonly tactical: TacticalMap;
  /** Meia largura/profundidade da area jogavel agora — muda com o layout. */
  halfX: number = WORLD.arenaSize / 2;
  halfZ: number = WORLD.arenaSize / 2;
  /** A superficie que se ve', do arranjo de agora: e' nela que a marca de tiro pousa. */
  pele: Pele;
  private readonly peleDaArena: Pele;
  private readonly peleDoEstaleiro: Pele;
  private sun!: THREE.DirectionalLight;
  readonly spawnPoints: THREE.Vector3[] = [];
  readonly playerStart = new THREE.Vector3(0, 0, 18);
  readonly size = WORLD.arenaSize;
  /** Do ceu sai tambem o environment map da cena: metal reflete o dia que faz. */
  readonly ceu: Ceu;
  private readonly materiais: Materiais;

  /** `caprichado`: sem placa de video, textura e nuvem saem em tamanho menor. */
  constructor(renderer: THREE.WebGLRenderer, caprichado: boolean) {
    const anisotropia = renderer.capabilities.getMaxAnisotropy();
    const forno = new Forno(renderer, caprichado ? 1024 : 512, anisotropia);
    this.ceu = new Ceu(forno, caprichado);
    this.materiais = new Materiais(forno, anisotropia);
    forno.fechar();
    this.arena = new Arena(this.materiais);
    this.tactical = new TacticalMap(this.materiais);
    this.group.add(this.ceu.group, this.arena.group, this.tactical.group);
    this.pele = this.peleDaArena = new Pele(this.arena.group, WORLD.arenaSize / 2 + 1, WORLD.arenaSize / 2 + 1);
    this.peleDoEstaleiro = new Pele(this.tactical.group, this.tactical.halfX + 1, this.tactical.halfZ + 1);
    this.buildLights();
    this.useArenaLayout();
    this.computeSpawnPoints();
  }

  /** A nevoa tem a cor do ar no horizonte; destoando, o fundo vira adesivo. */
  get nevoa(): THREE.Fog { return new THREE.Fog(BRUMA.getHex(), WORLD.fogNear, WORLD.fogFar); }

  /** O que se mexe sozinho no cenario: o mar. */
  animar(tempo: number): void { this.ceu.animar(tempo); }

  // ------------------------------------------------------------------

  private buildLights(): void {
    // So' o sol e' luz de verdade no cenario. A do ceu, a que rebate e a das
    // luminarias estao assadas no vertice e na carta (`luz.ts`). Esta aqui e' a
    // rede de seguranca de algum material que ainda nao use a carta.
    this.group.add(new THREE.HemisphereLight(0xc4d4e4, 0x7a6a58, 2));

    const sun = new THREE.DirectionalLight(SOL.cor, SOL.forca);
    sun.castShadow = true;
    // O tamanho, o enquadramento e a folga saem do `ajustarSombra`.
    sun.shadow.bias = -0.00004;
    this.sun = sun;
    this.group.add(sun, sun.target);
  }

  /** Arena completa: obstaculos visiveis e colidindo. */
  useArenaLayout(): void {
    this.mostrar(true);
    this.arena.mostrarObstaculos(true);
    this.colliders = this.paraCorpo = [...this.arena.casca, ...this.arena.blocos];
    this.pele.conferir();
    usarCarta(this.arena.carta);
  }

  /**
   * Espaco limpo, com os colisores que o modo passar. Com os blocos da arena no
   * caminho, metade dos tiros morria num caixote antes de chegar na parede de
   * padrao (foi exatamente o que aconteceu na primeira versao).
   */
  useRangeLayout(extra: readonly AABB[]): void {
    this.mostrar(true);
    this.arena.mostrarObstaculos(false);
    this.colliders = this.paraCorpo = [...this.arena.casca, ...this.arena.campo, ...extra];
    this.pele.conferir();
    usarCarta(this.arena.cartaVazia);
  }

  /** O estaleiro do competitivo no lugar da arena. */
  useTacticalLayout(): void {
    this.mostrar(false);
    this.colliders = [...this.tactical.colliders];
    this.paraCorpo = [...this.tactical.colliders, ...this.tactical.barreiras];
    usarCarta(this.tactical.carta);
  }

  get isTactical(): boolean { return this.tactical.group.visible; }

  private mostrar(arena: boolean): void {
    this.arena.group.visible = arena;
    this.tactical.group.visible = !arena;
    // Muro de 9 m em volta esconde mar e morro: nao ha' por que desenhar.
    this.ceu.longe.visible = !arena;
    this.pele = arena ? this.peleDaArena : this.peleDoEstaleiro;
    this.halfX = arena ? this.size / 2 : this.tactical.halfX;
    this.halfZ = arena ? this.size / 2 : this.tactical.halfZ;
    this.ajustarSombra();
  }

  /** Lado do mapa de sombra em texels, e o quanto a borda dela amacia. */
  qualidadeDaSombra(lado: number, borda: number): void {
    const s = this.sun.shadow;
    if (s.mapSize.x !== lado) {
      s.mapSize.set(lado, lado);
      s.map?.dispose();
      s.map = null;
    }
    s.radius = borda;
    this.ajustarSombra();
  }

  /**
   * Enquadra a camera de sombra no mapa de agora: a caixa e' a projecao dos
   * cantos do mapa no plano do sol, justa. Um circulo em volta do mapa gastava
   * 40% dos texels no vazio. Mudar esta caixa nao recompila nada — so' a
   * contagem de luzes faria.
   *
   * A folga contra a superficie se sombrear sozinha sai do tamanho do texel, e
   * vai toda no deslocamento pela NORMAL. O `bias` fixo que havia aqui valia 11
   * cm nesta camera: a sombra comecava longe do pe' e todo mundo flutuava.
   */
  private ajustarSombra(): void {
    const s = this.sun.shadow;
    const cam = s.camera;
    this.sun.position.copy(SUN_DIR).multiplyScalar(110);
    const mundo = new THREE.Matrix4().lookAt(this.sun.position, this.sun.target.position, cam.up)
      .setPosition(this.sun.position).invert();
    const caixa = new THREE.Box3();
    const p = new THREE.Vector3();
    for (const x of [-this.halfX - 2, this.halfX + 2]) {
      for (const z of [-this.halfZ - 2, this.halfZ + 2]) {
        for (const y of [0, WORLD.wallHeight]) caixa.expandByPoint(p.set(x, y, z).applyMatrix4(mundo));
      }
    }
    cam.left = caixa.min.x; cam.right = caixa.max.x;
    cam.bottom = caixa.min.y; cam.top = caixa.max.y;
    // Pra tras cabe o que faz sombra de muito acima: guindaste, ponte do navio.
    cam.near = Math.max(1, -caixa.max.z - 45); cam.far = -caixa.min.z + 1;
    cam.updateProjectionMatrix();
    const texel = Math.max(cam.right - cam.left, cam.top - cam.bottom) / s.mapSize.x;
    s.normalBias = (s.radius + 0.6) * texel * 0.95;
  }

  /** So' pro aquecimento: arena, campo de tiro e estaleiro ao mesmo tempo na tela. */
  setVisibleForWarmup(on: boolean): void {
    if (!on) return;
    this.arena.group.visible = this.tactical.group.visible = this.ceu.longe.visible = true;
    this.arena.mostrarTudo();
  }

  /** As tres cartas de luz. So' uma esta' em uso, e as outras tem que subir no aquecimento. */
  get cartas(): readonly CartaDeLuz[] { return [this.arena.carta, this.arena.cartaVazia, this.tactical.carta]; }

  private computeSpawnPoints(): void {
    // Anel externo: inimigos entram pelas bordas, longe do centro.
    const half = this.size / 2 - 4;
    const candidates: THREE.Vector3[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = randRange(half - 8, half);
      candidates.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
    }
    for (const c of candidates) {
      if (this.isFreeSpot(c.x, c.z, 0.8)) this.spawnPoints.push(c);
    }
  }

  // ------------------------------------------------------------------

  /** True se um cilindro de raio `radius` cabe em (x, z) sem entrar em bloco. */
  isFreeSpot(x: number, z: number, radius: number): boolean {
    for (const box of this.colliders) {
      if (box.max.y <= 0.05 || box.min.y > TETO) continue; // chao e teto nao contam
      if (distanceToBoxXZ(x, z, box) < radius) return false;
    }
    return Math.abs(x) < this.halfX - radius - 0.5 && Math.abs(z) < this.halfZ - radius - 0.5;
  }

  /** Existe parede entre estes dois pontos? */
  hasLineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    _losDir.subVectors(to, from);
    const dist = _losDir.length();
    if (dist < 0.001) return true;
    _losDir.divideScalar(dist);
    for (const box of this.colliders) {
      const t = rayAABB(from, _losDir, box, dist);
      if (t >= 0 && t < dist) return false;
    }
    return true;
  }

  /** Do ultimo `tocar`: a caixa que o raio encontrou, ou nula. */
  tocada: AABB | null = null;

  /** Ate' onde o raio vai sem bater em nada, no maximo `max`. A face batida sai em `normal`. */
  tocar(origem: THREE.Vector3, dir: THREE.Vector3, max: number, normal?: THREE.Vector3): number {
    let perto = max;
    this.tocada = null;
    for (const box of this.colliders) {
      const t = rayAABB(origem, dir, box, perto, _face);
      if (t < 0 || t >= perto) continue;
      perto = t;
      this.tocada = box;
      normal?.copy(_face);
    }
    return perto;
  }

  /** O sol chega neste ponto? */
  aoSol(p: THREE.Vector3): boolean {
    for (const box of this.colliders) if (rayAABB(p, SUN_DIR, box, 90) >= 0) return false;
    return true;
  }

  // ------------------------------------------------------------------
  // pro som
  // ------------------------------------------------------------------

  /** Existe parede entre os dois, sem contar os ultimos centimetros? Bala na parede e' som NA parede. */
  private separa(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _losDir.subVectors(b, a);
    const d = _losDir.length() - 0.35;
    if (d <= 0) return false;
    _losDir.normalize();
    for (const box of this.colliders) if (rayAABB(a, _losDir, box, d) >= 0) return true;
    return false;
  }

  /**
   * Quanto de parede ha' entre o ouvido e um som: 0 livre, 1 tapado. No meio fica a quina e o
   * engradado, que tapam em linha reta mas deixam o som passar por cima.
   */
  tapado(ouvido: THREE.Vector3, som: { x: number; y: number; z: number }): number {
    _soa.set(som.x, som.y + 0.25, som.z);
    if (!this.separa(ouvido, _soa)) return 0;
    _soa.y += 1.7;
    return this.separa(_ouve.copy(ouvido).setY(ouvido.y + 1.7), _soa) ? 1 : 0.45;
  }

  /** De que e' feito o chao que se pisa em `p`. */
  pisoEm(p: THREE.Vector3): Piso {
    let topo = 0.02, casca: Casca = 'concreto';
    for (const box of this.paraCorpo) {
      if (box.max.y > p.y + 0.2 || box.max.y < topo) continue;
      if (p.x + 0.2 < box.min.x || p.x - 0.2 > box.max.x || p.z + 0.2 < box.min.z || p.z - 0.2 > box.max.z) continue;
      topo = box.max.y;
      casca = box.casca;
    }
    return pisoDe(casca);
  }

  /** 0 a ceu aberto, 1 debaixo de telha. */
  fechado(x: number, z: number): number { return 1 - THREE.MathUtils.smoothstep(ceuVisto(x, z), 0.12, 0.62); }

  /** Altura do chao em (x, z): topo do bloco mais alto abaixo de `fromY`. */
  groundHeightAt(x: number, z: number, fromY: number, radius = 0.1): number {
    let best = 0;
    for (const box of this.colliders) {
      if (box.max.y > fromY + 0.01) continue;
      if (x + radius < box.min.x || x - radius > box.max.x) continue;
      if (z + radius < box.min.z || z - radius > box.max.z) continue;
      if (box.max.y > best) best = box.max.y;
    }
    return best;
  }

  dispose(): void {
    this.arena.dispose();
    this.tactical.dispose();
    this.materiais.dispose();
    this.ceu.dispose();
  }
}
