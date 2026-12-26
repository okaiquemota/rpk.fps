import * as THREE from 'three';
import { FX } from '../config';
import { clamp, pick, randRange, type AABB, type Casca } from '../core/math';
import type { WeaponId } from '../weapons/WeaponDefs';
import type { Level } from '../world/Level';
import { luzDoPo } from '../world/luz';
import { Capsulas } from './capsulas';
import { Detonacao } from './detonacao';
import { MARCA, NUVEM, type Folhas } from './folhas';
import { Lascas, type Lasca } from './lascas';
import { Marcas } from './marcas';
import { NA_FUMACA, Nuvens } from './nuvens';
import { Riscos } from './riscos';

const cor = (r: number, g: number, b: number): THREE.Color => new THREE.Color(r, g, b);

/**
 * O que cada superficie devolve quando leva um tiro. E' por aqui que se le' de
 * longe onde a bala foi: concreto solta po', chapa solta faisca, madeira lasca.
 */
interface Reacao {
  /** Cor do po' e do material arrancado (albedo linear). */
  po: THREE.Color;
  lasca: THREE.Color;
  forma: Lasca;
  lascas: number;
  faiscas: number;
  /** Comprimento do jato de po', em metros. Zero nao tem jato. */
  jato: number;
  nuvens: number;
  marca: readonly number[];
}
const REACOES: Record<Casca, Reacao> = {
  concreto: { po: cor(0.5, 0.47, 0.42), lasca: cor(0.42, 0.4, 0.37), forma: 'pedra', lascas: 5, faiscas: 3, jato: 0.62, nuvens: 3, marca: MARCA.concreto },
  reboco: { po: cor(0.66, 0.62, 0.55), lasca: cor(0.7, 0.66, 0.58), forma: 'pedra', lascas: 5, faiscas: 1, jato: 0.7, nuvens: 4, marca: MARCA.reboco },
  tijolo: { po: cor(0.47, 0.29, 0.21), lasca: cor(0.34, 0.13, 0.08), forma: 'pedra', lascas: 6, faiscas: 2, jato: 0.6, nuvens: 3, marca: MARCA.tijolo },
  metal: { po: cor(0.3, 0.29, 0.28), lasca: cor(0.3, 0.3, 0.29), forma: 'tinta', lascas: 3, faiscas: 15, jato: 0, nuvens: 1, marca: MARCA.metal },
  madeira: { po: cor(0.5, 0.38, 0.25), lasca: cor(0.55, 0.37, 0.19), forma: 'ripa', lascas: 7, faiscas: 0, jato: 0.42, nuvens: 2, marca: MARCA.madeira },
  vidro: { po: cor(0.7, 0.74, 0.76), lasca: cor(0.62, 0.72, 0.74), forma: 'tinta', lascas: 11, faiscas: 0, jato: 0.3, nuvens: 1, marca: MARCA.vidro },
};

const SANGUE = cor(0.3, 0.018, 0.012);
const ESPUMA = cor(0.86, 0.9, 0.92);
const FULIGEM = cor(0.075, 0.07, 0.066);
const TERRA = cor(0.4, 0.37, 0.32);
const FUMACA = cor(0.4, 0.39, 0.38);
/** Cores que passam de 1: quem acende e' o brilho do `Pos`. */
const CLARAO = cor(11, 7.2, 3.6);
const LINGUA = cor(8, 4.6, 1.8);
const FOGO = cor(3.4, 1.7, 0.75);
const BRANCO = cor(16, 17, 20);

const MAX_CLAROES = NA_FUMACA.uClarao.value.length;

const _reflete = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _pos = new THREE.Vector3();
const _eixo = new THREE.Vector3();
const _face = new THREE.Vector3();
const _cor = new THREE.Color();
const _onde = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _rumo = new THREE.Vector3();
const BAIXO = new THREE.Vector3(0, -1, 0);
const CIMA = new THREE.Vector3(0, 1, 0);

/**
 * Retorno visual do combate. Cada familia e' uma malha so', com tudo alocado
 * antes: um tiro de escopeta sao nove impactos no mesmo quadro, e alocar ali e'
 * garantia de engasgo.
 *
 * | familia    | o que e'                               | arquivo       |
 * |------------|-----------------------------------------|---------------|
 * | riscos     | faisca, tracante, ricochete             | `riscos.ts`   |
 * | nuvens     | po', fumaca, fogo, clarao, respingo     | `nuvens.ts`   |
 * | lascas     | pedaco arrancado, com queda e quique    | `lascas.ts`   |
 * | marcas     | buraco, sangue e queimado na parede     | `marcas.ts`   |
 * | capsulas   | estojo ejetado                          | `capsulas.ts` |
 * | detonacao  | a carga explodindo, espalhada no tempo  | `detonacao.ts`|
 */
export class Effects {
  readonly group = new THREE.Group();
  readonly shakeOffset = new THREE.Vector3();

  private readonly riscos = new Riscos(FX.maxSparks, FX.maxTracers);
  private readonly nuvens: Nuvens;
  private readonly lascas = new Lascas(FX.maxChips);
  private readonly marcas: Marcas;
  private readonly capsulas: Capsulas;
  private readonly detonacao: Detonacao;
  private readonly claroes: { luz: THREE.PointLight; vida: number; total: number; forca: number }[] = [];
  private trauma = 0;
  private readonly olho = new THREE.Vector3();

  /** A bala bateu numa parede: `zuniu` quando ela saiu de raspao. */
  onImpact: ((onde: THREE.Vector3, casca: Casca, zuniu: boolean) => void) | null = null;
  /** Uma capsula ejetada bateu no chao. */
  onShellLand: ((onde: THREE.Vector3, plastico: boolean) => void) | null = null;

  constructor(private readonly level: Level, folhas: Folhas) {
    this.nuvens = new Nuvens(FX.maxPuffs, folhas.nuvens);
    this.marcas = new Marcas(FX.maxDecals, folhas.marcas, () => level.pele);
    this.capsulas = new Capsulas(FX.maxShells, (x, z, y) => level.groundHeightAt(x, z, y));
    this.capsulas.onQuica = (onde, plastico) => this.onShellLand?.(onde, plastico);
    this.group.add(this.marcas.malha, this.lascas.malha, this.capsulas.group, this.nuvens.malha, this.riscos.malha);

    this.detonacao = new Detonacao({
      nuvens: this.nuvens, riscos: this.riscos, lascas: this.lascas, marcas: this.marcas,
      acende: (...a) => this.acende(...a),
      treme: (...a) => this.treme(...a),
      livre: (de, rumo, max) => level.tocar(de, rumo, max),
      chaoEm: (x, z, y) => level.groundHeightAt(x, z, y),
    });

    // ATENCAO: estas luzes NUNCA sao escondidas nem removidas. No three, mudar a
    // QUANTIDADE de luzes da cena invalida os programas de shader de todos os
    // materiais, e a recompilacao trava o jogo por centenas de milissegundos —
    // era isso que engasgava a cada tiro e a cada inimigo morto. Luz apagada aqui
    // e' luz com intensidade zero.
    for (let i = 0; i < MAX_CLAROES; i++) {
      const luz = new THREE.PointLight(0xffb457, 0, 14, 2);
      this.group.add(luz);
      this.claroes.push({ luz, vida: 0, total: 1, forca: 0 });
    }
  }

  // ------------------------------------------------------------------
  // luz
  // ------------------------------------------------------------------

  /** `alcance` e' ate' onde ela ilumina: mudar isso em jogo nao recompila nada. */
  private acende(pos: THREE.Vector3, tom: number, forca: number, dura: number, alcance = 14): void {
    const f = this.claroes.find((x) => x.vida <= 0) ?? (alcance > 14 ? this.claroes[0] : undefined);
    if (!f) return;
    f.luz.position.copy(pos);
    f.luz.color.setHex(tom);
    f.luz.distance = alcance;
    f.vida = f.total = dura;
    f.forca = forca;
  }

  private readonly luzAqui = new THREE.Color();
  private readonly luzOnde = new THREE.Vector3(1e6, 0, 0);

  /**
   * A luz que o po' recebe neste ponto. Uma rajada bate quase sempre no mesmo
   * palmo de parede: a menos de meio metro do ultimo, a resposta e' a mesma.
   */
  private luzEm(p: THREE.Vector3): THREE.Color {
    if (this.luzOnde.distanceToSquared(p) > 0.25) {
      this.luzOnde.copy(p);
      luzDoPo(p.x, p.z, this.level.aoSol(p), this.luzAqui);
    }
    return this.luzAqui;
  }

  // ------------------------------------------------------------------
  // tiro
  // ------------------------------------------------------------------

  /**
   * Clarao do disparo NA CENA DO MUNDO: a luz na parede do lado e as fagulhas. O
   * fogo em si so' com `deFora` (tiro de bot): na arma do jogador ele vem preso ao
   * cano, na cena dela.
   */
  muzzleBlast(at: THREE.Vector3, dir: THREE.Vector3, forca: number, deFora = false): void {
    this.acende(at, 0xffb457, 9 * forca, 0.065);
    for (let i = 0; i < Math.round(4 * forca); i++) {
      const v = randRange(5, 14) * forca;
      this.riscos.faisca(at.x, at.y, at.z,
        dir.x * v + randRange(-1.8, 1.8), dir.y * v + randRange(-1.2, 1.8), dir.z * v + randRange(-1.8, 1.8),
        randRange(0.05, 0.14), 0.0016, 0.7, -99, 4, 5);
    }
    if (deFora) {
      this.nuvens.solta(_pos.copy(at).addScaledVector(dir, 0.04), null,
        { vida: 0.05, tam: 0.2 * forca + 0.06, cor: CLARAO, quadro: NUVEM.estrela, soma: 1, desfaz: 0.3 });
      this.nuvens.solta(at, null, {
        vida: 0.05, tam: 0.09 * forca + 0.03, cor: LINGUA, quadro: NUVEM.lingua, soma: 1, desfaz: 0.3,
        eixo: _eixo.copy(dir).multiplyScalar(0.55 * forca + 0.2),
      });
    }
    // Fumaca que abre e sobe. Nasce adiantada: colada no cano ela tomaria a tela.
    const luz = this.luzEm(at);
    for (let i = 0; i < Math.round(2 * forca); i++) {
      _pos.copy(at).addScaledVector(dir, 0.35 + i * 0.2);
      _vel.copy(dir).multiplyScalar(randRange(0.8, 2.2)).add(_eixo.set(randRange(-0.2, 0.2), randRange(0.2, 0.6), randRange(-0.2, 0.2)));
      this.nuvens.solta(_pos, _vel, {
        vida: randRange(0.4, 0.8), tam: randRange(0.05, 0.09) * forca, cresce: 3.2,
        cor: FUMACA, luz, alfa: 0.2, quadro: pick(NUVEM.po), peso: -0.6, arrasto: 2.4,
      });
    }
  }

  /** Bala riscando o ar, do cano ate' onde ela bateu. */
  tracer(de: THREE.Vector3, ate: THREE.Vector3): void { this.riscos.tracante(de, ate); }

  /** Capsula saindo da arma. No fuzil ela so' aparece fora da tela (ver `capsulas.ts`). */
  ejectShell(arma: WeaponId, de: THREE.Vector3, vel: THREE.Vector3, escondida: boolean): void {
    // A de um bot do outro lado do mapa nao tem um pixel pra mostrar.
    if (de.distanceToSquared(this.olho) > 256) return;
    this.capsulas.ejeta(arma, de, vel, escondida);
  }

  /**
   * Bala na parede. `vindo` e' a direcao do tiro: com ela o po' e a faisca saem pro
   * lado do rebate. O ponto e a normal chegam da caixa de colisao; aqui se desce ate'
   * a superficie que se ve', e e' ela que diz do que a peca e' feita.
   */
  impact(noPonto: THREE.Vector3, naFace: THREE.Vector3, vindo: THREE.Vector3 | null, caixa: AABB | null, comMarca = true, forca = 1): void {
    const ponto = _onde.copy(noPonto), normal = _normal.copy(naFace), { pele } = this.level;
    const casca = pele.pousar(ponto, vindo ?? _rumo.copy(naFace).negate(), normal) ? pele.casca : caixa?.casca ?? 'concreto';
    const r = REACOES[casca];
    // 0 e' bala de frente, 1 e' bala que so' raspou.
    const raso = vindo ? 1 + clamp(vindo.dot(normal), -1, 0) : 0;
    if (vindo) _reflete.copy(vindo).addScaledVector(normal, -2 * vindo.dot(normal)).normalize();
    else _reflete.copy(normal);
    const chao = this.level.groundHeightAt(ponto.x + normal.x * 0.3, ponto.z + normal.z * 0.3, ponto.y + 0.05);
    const luz = this.luzEm(_pos.copy(ponto).addScaledVector(normal, 0.06));

    // ---- po' ----
    if (r.jato > 0) {
      _eixo.copy(normal).addScaledVector(_reflete, 0.4 + raso * 0.7).normalize().multiplyScalar(r.jato * forca * randRange(0.75, 1.3));
      this.nuvens.solta(ponto, null, {
        vida: randRange(0.16, 0.26), tam: 0.17 * forca, cresce: 0.55, cor: r.po, luz, alfa: 0.85, quadro: pick(NUVEM.leque), eixo: _eixo, desfaz: 0.75,
      });
    }
    for (let i = 0; i < r.nuvens; i++) {
      const v = randRange(0.4, 2.6) * forca;
      _vel.copy(normal).addScaledVector(_reflete, 0.35).multiplyScalar(v).add(_eixo.set(randRange(-0.4, 0.4), randRange(-0.1, 0.5), randRange(-0.4, 0.4)));
      this.nuvens.solta(_pos.copy(ponto).addScaledVector(normal, 0.05), _vel, {
        vida: randRange(0.45, 1.1), tam: randRange(0.07, 0.14) * forca, cresce: randRange(1.8, 3), cor: r.po, luz,
        alfa: casca === 'metal' ? 0.35 : 0.55, quadro: pick(NUVEM.po), peso: 0.25, arrasto: 3.4, chao,
      });
    }

    // ---- faisca ----
    if (r.faiscas > 0) {
      const muito = casca === 'metal';
      for (let i = 0; i < r.faiscas; i++) {
        const v = randRange(2, muito ? 13 : 7) * (0.6 + 0.4 * forca);
        _vel.copy(_reflete).lerp(normal, Math.random() * 0.6).multiplyScalar(v)
          .add(_eixo.randomDirection().multiplyScalar(v * 0.42));
        this.riscos.faisca(ponto.x + normal.x * 0.02, ponto.y + normal.y * 0.02, ponto.z + normal.z * 0.02, _vel.x, _vel.y, _vel.z,
          randRange(0.12, muito ? 0.55 : 0.3), randRange(0.0014, 0.0026), muito ? 1 : 0.6, chao + 0.01);
      }
      if (muito) {
        this.nuvens.solta(_pos.copy(ponto).addScaledVector(normal, 0.03), null,
          { vida: 0.05, tam: randRange(0.1, 0.16), cor: CLARAO, alfa: 0.7, quadro: NUVEM.estrela, soma: 1 });
        this.acende(_pos, 0xffc47a, 5, 0.05);
      }
    }

    // ---- material arrancado ----
    for (let i = 0; i < Math.round(r.lascas * forca); i++) {
      _vel.copy(normal).addScaledVector(_reflete, 0.5).multiplyScalar(randRange(0.8, 3.4))
        .add(_eixo.set(randRange(-1.1, 1.1), randRange(-0.2, 1.8), randRange(-1.1, 1.1)));
      this.lascas.solta(_pos.copy(ponto).addScaledVector(normal, 0.03), _vel,
        randRange(0.006, r.forma === 'ripa' ? 0.026 : 0.019) * (0.7 + 0.3 * forca), r.forma, r.lasca, randRange(1.6, 4.5), chao);
    }

    // ---- marca e ricochete ----
    const duro = casca === 'metal' || casca === 'concreto';
    const zuniu = duro && raso > 0.45 && Math.random() < 0.55;
    if (zuniu) {
      _vel.copy(_reflete).add(_eixo.randomDirection().multiplyScalar(0.12)).normalize();
      this.riscos.tracante(ponto, _pos.copy(ponto).addScaledVector(_vel, randRange(5, 13)), 0.45, 1.6, 95);
    }
    if (comMarca) {
      const raspou = casca === 'metal' && raso > 0.72 && !!vindo;
      let giro = Math.random() * 6.283;
      if (casca === 'madeira') giro = (Math.random() - 0.5) * 0.12;
      else if (raspou) giro = this.giroDe(normal, _reflete);
      const lado = (casca === 'vidro' ? 0.38 : 0.2) * randRange(0.85, 1.2) * (0.55 + 0.45 * forca);
      this.marcas.por(ponto, normal, raspou ? MARCA.risco[0] : pick(r.marca), raspou ? lado * 0.8 : lado, giro, 1, raspou ? 1.7 : 1);
    }
    this.onImpact?.(ponto, casca, zuniu);
  }

  /** O angulo desta direcao no plano da parede, na base que `Marcas.por` usa. */
  private giroDe(normal: THREE.Vector3, dir: THREE.Vector3): number {
    const deitado = Math.abs(normal.y) > 0.9;
    _eixo.set(0, deitado ? 0 : 1, deitado ? -1 : 0);
    _face.crossVectors(_eixo, normal).normalize();
    const x = dir.dot(_face), y = dir.dot(_eixo.crossVectors(normal, _face));
    return Math.atan2(y, x);
  }

  /** Bala em gente: respingo na direcao do tiro, e o que passa mancha a parede de tras. */
  blood(ponto: THREE.Vector3, dir: THREE.Vector3, forte: boolean): void {
    const luz = this.luzEm(ponto);
    for (let i = 0; i < (forte ? 5 : 3); i++) {
      _vel.copy(dir).multiplyScalar(randRange(0.8, forte ? 5.5 : 3.6)).add(_eixo.set(randRange(-0.8, 0.8), randRange(-0.1, 1.5), randRange(-0.8, 0.8)));
      this.nuvens.solta(ponto, _vel, {
        vida: randRange(0.26, 0.45), tam: randRange(0.05, forte ? 0.13 : 0.09), cresce: 1.7, cor: SANGUE, luz, alfa: 0.95,
        quadro: NUVEM.gotas, peso: 8, arrasto: 2, desfaz: 0.4, gira: 0,
      });
    }
    for (let i = 0; i < (forte ? 3 : 2); i++) {
      _vel.copy(dir).multiplyScalar(randRange(0.4, 2.2)).add(_eixo.set(randRange(-0.4, 0.4), randRange(0, 0.6), randRange(-0.4, 0.4)));
      this.nuvens.solta(ponto, _vel, {
        vida: randRange(0.2, 0.42), tam: randRange(0.05, forte ? 0.11 : 0.08), cresce: 1.8, cor: SANGUE, luz, alfa: 0.6, quadro: pick(NUVEM.po), arrasto: 4,
      });
    }

    const longe = forte ? 3.4 : 2.2;
    if (forte || Math.random() < 0.55) {
      const t = this.mancha(ponto, dir, longe, randRange(0.28, 0.5) * (forte ? 1.35 : 1), randRange(-0.6, 0.6));
      if (t < longe && !forte) return;
    }
    // O que nao chegou na parede cai no chao, um pouco adiante.
    if (forte || Math.random() < 0.3) this.mancha(_pos.copy(ponto).addScaledVector(dir, randRange(0.15, 0.5)), BAIXO, 2.4, randRange(0.22, 0.46), Math.random() * 6.283);
  }

  /** Respingo na primeira superficie deste rumo; devolve a que distancia ela esta'. */
  private mancha(de: THREE.Vector3, dir: THREE.Vector3, longe: number, lado: number, giro: number): number {
    const t = this.level.tocar(de, dir, longe, _normal);
    if (t >= longe) return t;
    _onde.copy(de).addScaledVector(dir, t);
    this.level.pele.pousar(_onde, dir, _normal);
    this.marcas.por(_onde, _normal, pick(MARCA.sangue), lado * (0.7 + t * 0.16), giro, randRange(0.75, 0.95));
    return t;
  }

  // ------------------------------------------------------------------
  // granadas
  // ------------------------------------------------------------------

  /**
   * Explosao: granada ou a carga. Nesta ordem, que e' a que o olho le': clarao,
   * bola de fogo, terra jogada pra cima, onda de po' no chao e a coluna de fumaca
   * que fica dizendo "foi ali".
   */
  explosion(onde: THREE.Vector3, grande = false): void {
    const chao = this.level.groundHeightAt(onde.x, onde.z, onde.y + 0.3);
    if (grande) { this.detonacao.comeca(onde, chao, this.luzEm(_pos.set(onde.x, chao + 1, onde.z))); return; }
    const p = new THREE.Vector3(onde.x, Math.max(onde.y, chao + 0.25), onde.z);
    this.acende(p, 0xffa64a, 62, 0.28);
    const luz = this.luzEm(p).clone();

    this.nuvens.solta(p, null, { vida: 0.075, tam: 1.3, cresce: 0.5, cor: CLARAO, alfa: 0.8, quadro: NUVEM.brilho, soma: 1 });
    for (let i = 0; i < 13; i++) {
      _vel.randomDirection().multiplyScalar(randRange(2.5, 11));
      _vel.y = Math.abs(_vel.y) * 0.85 + 0.6;
      this.nuvens.solta(_pos.copy(p).addScaledVector(_vel, 0.03), _vel, {
        vida: randRange(0.24, 0.58), tam: randRange(0.4, 0.78), cresce: 1, cor: FOGO,
        quadro: pick(NUVEM.fogo), soma: 0.35, arrasto: 6, peso: -2.5, desfaz: 0.9, gira: randRange(-1.5, 1.5), chao,
      });
    }

    // Terra jogada pra cima, em jatos.
    for (let i = 0; i < 9; i++) {
      _eixo.randomDirection();
      _eixo.y = Math.abs(_eixo.y) + 0.45;
      _eixo.normalize().multiplyScalar(randRange(1.6, 3.4));
      this.nuvens.solta(_pos.set(p.x, chao + 0.02, p.z), null, {
        vida: randRange(0.35, 0.6), tam: randRange(0.4, 0.7), cresce: 0.45, cor: TERRA, luz, alfa: 0.9, quadro: pick(NUVEM.leque), eixo: _eixo, desfaz: 0.8,
      });
    }
    // Onda rente ao chao.
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283 + Math.random() * 0.4;
      _vel.set(Math.cos(a), 0.05, Math.sin(a)).multiplyScalar(randRange(6, 9));
      this.nuvens.solta(_pos.set(p.x, chao + 0.22, p.z), _vel, {
        vida: randRange(0.7, 1.4), tam: randRange(0.35, 0.6), cresce: 1.7, cor: TERRA, luz, alfa: 0.62, quadro: pick(NUVEM.po), arrasto: 4.6, peso: -0.15, chao,
      });
    }
    // Coluna de fumaca: nasce escura dentro do fogo e clareia conforme abre.
    for (let i = 0; i < 12; i++) {
      const alto = Math.random();
      _vel.set(randRange(-2.6, 2.6), 0.8 + alto * 3.4, randRange(-2.6, 2.6));
      _cor.copy(FULIGEM).lerp(FUMACA, 0.15 + Math.random() * 0.5);
      this.nuvens.solta(_pos.set(p.x + randRange(-0.5, 0.5), p.y + alto * 0.6, p.z + randRange(-0.5, 0.5)), _vel, {
        vida: randRange(1.6, 3.4), tam: randRange(0.5, 0.95), cresce: 1.5, cor: _cor, luz, alfa: 0.82,
        quadro: pick(NUVEM.po), arrasto: 1.7, peso: -0.7, abre: 0.07, chao,
      });
    }

    for (let i = 0; i < 38; i++) {
      _vel.randomDirection();
      _vel.y = Math.abs(_vel.y) + 0.1;
      const v = randRange(6, 21);
      this.riscos.faisca(p.x, p.y, p.z, _vel.x * v, _vel.y * v, _vel.z * v, randRange(0.25, 0.95), randRange(0.003, 0.007), 1.2, chao + 0.01, 13, 1.5);
    }
    for (let i = 0; i < 22; i++) {
      _vel.randomDirection();
      _vel.set(_vel.x * 5, Math.abs(_vel.y) * 6 + 2, _vel.z * 5).multiplyScalar(randRange(0.5, 1.2));
      this.lascas.solta(p, _vel, randRange(0.012, 0.042), 'pedra', REACOES.concreto.lasca, randRange(2.5, 6), chao);
    }
    this.marcas.por(_onde.set(p.x, chao, p.z), CIMA, MARCA.queimado[0], 2.5, Math.random() * 6.283, 1);

    this.treme(p, 0.62, 20);
  }

  /** Estouro da flash: luz branca fortissima por um instante. */
  flashBurst(p: THREE.Vector3): void {
    this.acende(p, 0xf2f4ff, 150, 0.16);
    this.nuvens.solta(p, null, { vida: 0.14, tam: 1.1, cresce: 0.6, cor: BRANCO, quadro: NUVEM.brilho, soma: 1 });
    this.nuvens.solta(p, null, { vida: 0.12, tam: 1.5, cor: BRANCO, quadro: NUVEM.estrela, soma: 1 });
    for (let i = 0; i < 18; i++) {
      _vel.randomDirection().multiplyScalar(randRange(4, 12));
      this.riscos.faisca(p.x, p.y, p.z, _vel.x, _vel.y, _vel.z, randRange(0.1, 0.32), 0.003, 1.6);
    }
    const luz = this.luzEm(p);
    _cor.copy(FUMACA).multiplyScalar(1.6);
    for (let i = 0; i < 5; i++) {
      _vel.randomDirection().multiplyScalar(randRange(0.5, 1.4));
      this.nuvens.solta(p, _vel, { vida: randRange(0.8, 1.5), tam: 0.18, cresce: 2.4, cor: _cor, luz, alfa: 0.4, quadro: pick(NUVEM.po), peso: -0.5, arrasto: 2 });
    }
  }

  /** Algo caiu na agua: coluna de espuma e respingo em volta. */
  splash(p: THREE.Vector3, forca = 1): void {
    const luz = this.luzEm(p);
    for (let i = 0; i < 6; i++) {
      _eixo.set(randRange(-0.4, 0.4), 1, randRange(-0.4, 0.4)).normalize().multiplyScalar(randRange(1.4, 3.1) * forca);
      this.nuvens.solta(p, null, {
        vida: randRange(0.4, 0.75), tam: randRange(0.4, 0.75) * forca, cresce: 0.5, cor: ESPUMA, luz, alfa: 0.9, quadro: pick(NUVEM.agua), eixo: _eixo, desfaz: 0.8,
      });
    }
    for (let i = 0; i < Math.round(9 * forca); i++) {
      _vel.set(randRange(-1.6, 1.6), randRange(2, 5) * forca, randRange(-1.6, 1.6));
      this.nuvens.solta(p, _vel, { vida: randRange(0.6, 1.1), tam: randRange(0.16, 0.36) * forca, cresce: 1.2, cor: ESPUMA, luz, alfa: 0.9, quadro: NUVEM.gotas, peso: 11, arrasto: 0.7, desfaz: 0.3 });
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 6.283;
      _vel.set(Math.cos(a) * 1.7, 0, Math.sin(a) * 1.7).multiplyScalar(forca);
      this.nuvens.solta(p, _vel, { vida: randRange(0.6, 1.1), tam: 0.32 * forca, cresce: 1.9, cor: ESPUMA, luz, alfa: 0.6, quadro: pick(NUVEM.po), arrasto: 2 });
    }
  }

  /** Granada de fumaca abrindo: um sopro rente ao chao. */
  smokePuff(p: THREE.Vector3): void {
    const luz = this.luzEm(_pos.set(p.x, p.y + 0.4, p.z));
    _cor.copy(FUMACA).multiplyScalar(1.7);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 6.283 + Math.random() * 0.5;
      _vel.set(Math.cos(a) * 4.2, randRange(0.1, 0.7), Math.sin(a) * 4.2);
      this.nuvens.solta(_pos.set(p.x, p.y + 0.2, p.z), _vel, { vida: randRange(0.6, 1.1), tam: 0.25, cresce: 2, cor: _cor, luz, alfa: 0.7, quadro: pick(NUVEM.po), arrasto: 4, chao: p.y });
    }
  }

  // ------------------------------------------------------------------

  /**
   * Tudo visivel por um instante, pro `renderer.compile` alcancar os materiais.
   * Compilar shader e' caro; melhor pagar na tela inicial do que no primeiro tiro.
   */
  setVisibleForWarmup(on: boolean): void {
    this.riscos.aquecer(on);
    this.nuvens.aquecer(on);
    this.lascas.aquecer(on);
    this.marcas.aquecer(on);
    this.capsulas.aquecer(on);
  }

  /** Apaga so' as marcas de bala, sem mexer no resto. */
  clearDecals(): void { this.marcas.clear(); }

  addShake(quanto: number): void { this.trauma = clamp(this.trauma + quanto, 0, 1); }

  /** Tremor de algo que aconteceu num lugar: longe so' se ouve, perto balanca a tela. */
  private treme(onde: THREE.Vector3, quanto: number, alcance: number): void {
    this.addShake(quanto * clamp(1.15 - this.olho.distanceTo(onde) / alcance, 0, 1));
  }

  /**
   * As matrizes da camera usadas aqui sao as do quadro ANTERIOR (ela ainda vai ser
   * posicionada depois desta chamada). Pra ordenar fumaca e saber o que esta' fora
   * da tela, um quadro de atraso nao muda nada.
   */
  update(dt: number, camera: THREE.Camera): void {
    const m = camera.matrixWorld.elements;
    this.olho.set(m[12]!, m[13]!, m[14]!);
    this.detonacao.update(dt);
    this.riscos.update(dt);
    this.nuvens.update(dt, this.olho);
    this.lascas.update(dt);
    this.capsulas.update(dt, camera);

    this.claroes.forEach((f, i) => {
      if (f.vida > 0) {
        f.vida -= dt;
        f.luz.intensity = f.vida > 0 ? f.forca * (f.vida / f.total) : 0;
      }
      NA_FUMACA.uClarao.value[i]!.copy(f.luz.position);
      NA_FUMACA.uTom.value[i]!.copy(f.luz.color).multiplyScalar(f.luz.intensity * 0.2);
    });

    // Tremor: trauma ao quadrado e' mais natural que linear. A amplitude e' curta de
    // proposito — numa rajada o trauma se empilha, e o que era um soco por tiro
    // virava a tela inteira tremendo justo quando se precisa ver onde a bala foi.
    this.trauma = Math.max(0, this.trauma - FX.screenShakeDecay * dt * 0.14);
    const s = this.trauma * this.trauma;
    const t = performance.now() / 1000;
    this.shakeOffset.set(Math.sin(t * 47) * s * 0.06, Math.sin(t * 61 + 1.7) * s * 0.06, Math.sin(t * 53 + 3.1) * s * 0.028);
  }

  clear(): void {
    this.detonacao.clear();
    this.riscos.clear();
    this.nuvens.clear();
    this.lascas.clear();
    this.marcas.clear();
    this.capsulas.clear();
    for (const f of this.claroes) { f.vida = 0; f.luz.intensity = 0; }
    this.trauma = 0;
    this.shakeOffset.set(0, 0, 0);
  }

  dispose(): void {
    this.riscos.dispose();
    this.nuvens.dispose();
    this.lascas.dispose();
    this.marcas.dispose();
    this.capsulas.dispose();
  }
}
