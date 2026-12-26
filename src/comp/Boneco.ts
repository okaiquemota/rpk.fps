import * as THREE from 'three';
import { TOMBO } from '../config';
import { clamp, randRange, type AABB } from '../core/math';
import { Pontos, quadro } from '../core/pontos';
import type { WeaponId } from '../weapons/WeaponDefs';

/**
 * O corpo caindo: dezessete pontos com peso, ligados por varas que nao esticam, e os
 * ossos do modelo seguindo os pontos.
 *
 * Ate' aqui a morte era o corpo inteiro girando noventa graus em volta dos pes, como
 * tabua. O que faz uma queda parecer queda e' cada parte cair no tempo dela: o joelho
 * cede antes do tronco, a cabeca chicoteia pro lado do tiro, o braco chega depois.
 */

const P = {
  coxaL: 0, coxaR: 1, cintura: 2, ombroL: 3, ombroR: 4, nuca: 5, cabeca: 6,
  cotoveloL: 7, cotoveloR: 8, maoL: 9, maoR: 10,
  joelhoL: 11, joelhoR: 12, peL: 13, peR: 14, pontaL: 15, pontaR: 16,
} as const;
const N = 17;

/** Raio de cada ponto contra o cenario, em metros: a meia espessura do corpo ali. */
const RAIO = [0.1, 0.1, 0.11, 0.085, 0.085, 0.07, 0.105, 0.045, 0.045, 0.042, 0.042, 0.058, 0.058, 0.03, 0.03, 0.026, 0.026];
/** Inverso da massa: tronco pesado, ponta de braco e de perna leve. */
const LEVE = [0.36, 0.36, 0.34, 0.42, 0.42, 0.55, 0.8, 1.5, 1.5, 2.4, 2.4, 0.95, 0.95, 1.6, 1.6, 3.5, 3.5];

/** O corpo tentando manter a pose em que levou o tiro: solta aos poucos. */
interface Memoria { a: number; b: number; d: number; k: number; perna: 'L' | 'R' | null }

/** O empurrao de um tiro ou de uma explosao num corpo que caiu. */
export interface Golpe {
  /** Pra onde empurra. Em explosao, `null`: empurra pra longe de `onde`. */
  dir: THREE.Vector3 | null;
  /** Metros por segundo que o ponto atingido ganha. */
  forca: number;
  /** Onde bateu, no mundo. */
  onde: THREE.Vector3;
}

const _golpe = { dir: null as THREE.Vector3 | null, forca: 0, onde: new THREE.Vector3() } satisfies Golpe;
const _rumo = new THREE.Vector3();

/** O golpe de um tiro. O objeto devolvido e' sempre o mesmo: use na hora. */
export function golpeDeTiro(arma: WeaponId, cabeca: boolean, dir: THREE.Vector3, onde: THREE.Vector3): Golpe {
  _golpe.dir = _rumo.copy(dir);
  _golpe.onde.copy(onde);
  _golpe.forca = TOMBO.forca[arma] * (cabeca ? TOMBO.naCabeca : 1);
  return _golpe;
}

export function golpeDeExplosao(onde: THREE.Vector3, forca: number): Golpe {
  _golpe.dir = null;
  _golpe.onde.copy(onde);
  _golpe.forca = forca;
  return _golpe;
}

/** Os ossos que o boneco move, na ordem em que um e' filho do outro. */
export interface OssosDoBoneco {
  body: THREE.Object3D; abdomen: THREE.Object3D; torso: THREE.Object3D; chest: THREE.Object3D;
  neck: THREE.Object3D; head: THREE.Object3D;
  bracoL: THREE.Object3D; anteL: THREE.Object3D; pulsoL: THREE.Object3D;
  bracoR: THREE.Object3D; anteR: THREE.Object3D; pulsoR: THREE.Object3D;
  coxaL: THREE.Object3D; canelaL: THREE.Object3D; peL: THREE.Object3D;
  coxaR: THREE.Object3D; canelaR: THREE.Object3D; peR: THREE.Object3D;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pelve = new THREE.Quaternion();
const _peito = new THREE.Quaternion();
const _meio = new THREE.Quaternion();
const _braco = new THREE.Quaternion();
const _ante = new THREE.Quaternion();
const _antes = new THREE.Quaternion();

/** Um osso e a pose dele no mundo quando a queda comecou. */
interface Osso { no: THREE.Object3D; q0: THREE.Quaternion; pai0: THREE.Quaternion }

export class Boneco {
  private readonly pts = new Pontos(N, LEVE, 2.6);
  private readonly inicio = new Float64Array(N * 3);
  private readonly memoria: Memoria[] = [];
  private readonly ossos: Record<keyof OssosDoBoneco, Osso>;
  private readonly raizInv = new THREE.Matrix4();
  private readonly pelve0 = new THREE.Quaternion();
  private readonly peito0 = new THREE.Quaternion();
  /** Do meio das coxas ate' o osso do quadril, no quadro da pelve. */
  private readonly doQuadril = new THREE.Vector3();
  private readonly punho0 = { L: new THREE.Quaternion(), R: new THREE.Quaternion() };
  private escala = 1;
  /** Uma perna cede antes da outra: sem isso todo mundo cai igual. */
  private cede = { L: 1, R: 1 };

  /**
   * `topo` e `ponta` sao direcoes no espaco do osso, em repouso: pra cima da cabeca, e
   * do calcanhar pra ponta do pe'. `solta` e' o giro local da mao aberta.
   */
  constructor(
    ossos: OssosDoBoneco,
    private readonly topo: THREE.Vector3,
    private readonly ponta: { L: THREE.Vector3; R: THREE.Vector3 },
    private readonly solta: { L: THREE.Quaternion; R: THREE.Quaternion },
  ) {
    const nomes: (keyof OssosDoBoneco)[] = ['body', 'abdomen', 'torso', 'chest', 'neck', 'head',
      'bracoL', 'anteL', 'pulsoL', 'bracoR', 'anteR', 'pulsoR', 'coxaL', 'canelaL', 'peL', 'coxaR', 'canelaR', 'peR'];
    this.pts.amortece = TOMBO.amortece;
    this.ossos = Object.fromEntries(nomes.map((k) =>
      [k, { no: ossos[k], q0: new THREE.Quaternion(), pai0: new THREE.Quaternion() }])) as Record<keyof OssosDoBoneco, Osso>;
  }

  get dormindo(): boolean { return this.pts.dormindo; }

  /** A pancada mais forte no chao desde a ultima pergunta, em m/s (por unidade de peso). */
  baque(): number { const b = this.pts.baque; this.pts.baque = 0; return b; }

  /** Meio do quadril, no mundo. */
  centro(out: THREE.Vector3): THREE.Vector3 {
    const { p } = this.pts;
    return out.set((p[0]! + p[3]!) / 2, (p[1]! + p[4]!) / 2, (p[2]! + p[5]!) / 2);
  }

  cabeca(out: THREE.Vector3): THREE.Vector3 { return this.pts.ler(P.cabeca, out); }

  /** Comeca na pose em que os ossos estao agora (matrizes do mundo em dia). */
  comecar(vel: THREE.Vector3, escala: number): void {
    this.escala = escala;
    const o = this.ossos, { pts } = this, { p } = pts;
    for (const b of Object.values(o)) {
      b.no.getWorldQuaternion(b.q0);
      b.no.parent!.getWorldQuaternion(b.pai0);
    }
    this.raizInv.copy(o.body.no.parent!.matrixWorld).invert();
    this.punho0.L.copy(o.pulsoL.no.quaternion);
    this.punho0.R.copy(o.pulsoR.no.quaternion);

    const de = (i: number, b: Osso): void => { b.no.getWorldPosition(_a).toArray(p, i * 3); };
    de(P.coxaL, o.coxaL); de(P.coxaR, o.coxaR); de(P.cintura, o.torso);
    de(P.ombroL, o.bracoL); de(P.ombroR, o.bracoR); de(P.nuca, o.neck);
    de(P.cotoveloL, o.anteL); de(P.cotoveloR, o.anteR);
    de(P.joelhoL, o.canelaL); de(P.joelhoR, o.canelaR); de(P.peL, o.peL); de(P.peR, o.peR);
    o.head.no.getWorldPosition(_a).addScaledVector(_b.copy(this.topo).applyQuaternion(o.head.q0), 0.12 * escala).toArray(p, P.cabeca * 3);
    for (const [mao, pulso, ante] of [[P.maoL, o.pulsoL, o.anteL], [P.maoR, o.pulsoR, o.anteR]] as const) {
      // O ponto da mao e' o meio da palma, na linha do antebraco.
      pulso.no.getWorldPosition(_a);
      _b.copy(_a).sub(ante.no.getWorldPosition(_c)).normalize();
      _a.addScaledVector(_b, 0.07 * escala).toArray(p, mao * 3);
    }
    for (const [ponta, pe, k] of [[P.pontaL, o.peL, 'L'], [P.pontaR, o.peR, 'R']] as const) {
      pe.no.getWorldPosition(_a).addScaledVector(_b.copy(this.ponta[k]).applyQuaternion(pe.q0), 0.15 * escala).toArray(p, ponta * 3);
    }
    this.inicio.set(p);
    for (let i = 0; i < N; i++) pts.raio[i] = RAIO[i]! * escala;
    pts.largar(vel);

    this.quadros(this.pelve0, this.peito0);
    this.doQuadril.copy(o.body.no.getWorldPosition(_a)).sub(this.centro(_b)).applyQuaternion(_q.copy(this.pelve0).invert());
    this.ligar();
    this.cede.L = randRange(0.25, 1);
    this.cede.R = randRange(0.25, 1);
  }

  /** Empurrao de tiro (perto de `onde`) ou de explosao (pra longe dela). Acorda quem dormia. */
  empurrar(g: Golpe): void {
    const { pts } = this;
    pts.acordar();
    // Corpo antigo levantado por uma explosao: as juntas voltam a valer.
    pts.t = Math.min(pts.t, TOMBO.tensao);
    const alcance = 0.3 * this.escala;
    for (let i = 0; i < N; i++) {
      pts.ler(i, _a).sub(g.onde);
      const d = _a.length();
      let quanto: number;
      if (g.dir) {
        // O tiro pega um ponto e o resto do corpo vai atras dele.
        _b.copy(g.dir);
        quanto = g.forca * (TOMBO.arrasta + Math.exp(-((d / alcance) ** 2)));
      } else {
        _b.copy(_a).divideScalar(d || 1);
        _b.y += 0.55;
        quanto = g.forca / (1 + d * 0.35) * randRange(0.8, 1.2);
      }
      pts.chutar(i, _b.x * quanto, _b.y * quanto, _b.z * quanto);
    }
    // Ninguem cai reto: um pouco de giro no proprio eixo.
    const giro = randRange(-1, 1) * TOMBO.giro;
    this.centro(_c);
    for (let i = 0; i < N; i++) {
      pts.ler(i, _a);
      pts.chutar(i, (_a.z - _c.z) * giro, 0, -(_a.x - _c.x) * giro);
    }
  }

  update(dt: number, colisores: readonly AABB[]): void {
    if (this.dormindo || dt <= 0) return;
    this.pts.update(dt, colisores, this.junta);
    this.escrever();
  }

  // ------------------------------------------------------------------
  // juntas
  // ------------------------------------------------------------------

  private readonly junta = (): void => {
    const { pts, cede } = this;
    // Tensao do corpo: some em meio segundo, e as pernas soltam primeiro.
    const tenso = Math.max(0, 1 - pts.t / TOMBO.tensao);
    const perna = Math.max(0, 1 - pts.t / TOMBO.perna);
    if (tenso > 0) {
      for (const m of this.memoria) {
        const s = m.perna ? perna * cede[m.perna] : tenso;
        if (s > 0) pts.puxa(m.a, m.b, m.d, m.d, m.k * s * s);
      }
    }
    const firme = 1 - clamp((pts.t - TOMBO.junta) / 0.8, 0, 1);
    if (firme > 0) this.juntas(firme);
  };

  /**
   * O que distancia sozinha nao sabe: PRA QUE LADO cada junta dobra. Joelho dobrado ao
   * contrario e coxa saindo pelas costas sao o que faz um boneco parecer quebrado.
   *
   * So' enquanto ele cai (`k` vai a zero): no chao quem segura a pose e' o atrito, e
   * limite puxando pra sempre faz o corpo rastejar.
   */
  private juntas(k: number): void {
    const { pts } = this;
    this.quadros(_pelve, _peito);
    for (const s of [-1, 1]) {
      const e = s < 0;
      const coxa = e ? P.coxaL : P.coxaR, joelho = e ? P.joelhoL : P.joelhoR, pe = e ? P.peL : P.peR;
      const ombro = e ? P.ombroL : P.ombroR, cotovelo = e ? P.cotoveloL : P.cotoveloR;
      // Pelve: X e' a direita do corpo, e a frente e' -Z.
      const lado = _a.set(1, 0, 0).applyQuaternion(_pelve), frente = _b.set(0, 0, -1).applyQuaternion(_pelve);
      pts.dif(joelho, coxa, _c);
      const l = _c.length() || 1;
      const atras = -0.3 * l - _c.dot(frente);
      if (atras > 0) pts.afasta(joelho, coxa, frente, atras * 0.6 * k);
      const fora = _c.dot(lado) * s;
      if (fora < -0.5 * l) pts.afasta(joelho, coxa, _y.copy(lado).multiplyScalar(s), (-0.5 * l - fora) * 0.6 * k);
      else if (fora > 0.68 * l) pts.afasta(joelho, coxa, _y.copy(lado).multiplyScalar(-s), (fora - 0.68 * l) * 0.6 * k);
      // Joelho: fica na frente da reta coxa-calcanhar.
      pts.dif(pe, coxa, _x);
      const reta = _x.length();
      if (reta > 1e-4) {
        _x.divideScalar(reta);
        pts.dif(joelho, coxa, _c);
        _c.addScaledVector(_x, -_c.dot(_x));
        _y.crossVectors(lado, _x).normalize();
        const falta = 0.012 * this.escala - _c.dot(_y);
        if (falta > 0) {
          pts.afasta(joelho, coxa, _y, falta * 0.55 * k);
          pts.afasta(joelho, pe, _y, falta * 0.55 * k);
        }
        const torto = _c.dot(lado);
        if (Math.abs(torto) > 0.07 * this.escala) pts.afasta(joelho, pe, lado, -(torto - Math.sign(torto) * 0.07 * this.escala) * 0.4 * k);
      }
      // Braco: nao entra no peito nem sai pelas costas.
      const doPeito = _a.set(s, 0, 0).applyQuaternion(_peito), aFrente = _b.set(0, 0, -1).applyQuaternion(_peito);
      pts.dif(cotovelo, ombro, _c);
      const b = _c.length() || 1;
      const dentro = -0.32 * b - _c.dot(doPeito);
      if (dentro > 0) pts.afasta(cotovelo, ombro, doPeito, dentro * 0.5 * k);
      const costas = -0.7 * b - _c.dot(aFrente);
      if (costas > 0) pts.afasta(cotovelo, ombro, aFrente, costas * 0.5 * k);
    }
  }

  // ------------------------------------------------------------------
  // montagem
  // ------------------------------------------------------------------

  /** Pra onde a pelve e o peito estao virados agora. */
  private quadros(pelve: THREE.Quaternion, peito: THREE.Quaternion): void {
    const lado = _a, cima = _b, { pts } = this;
    pts.dif(P.coxaR, P.coxaL, lado);
    pts.ler(P.cintura, cima).sub(this.centro(_c));
    quadro(lado, cima, pelve);
    pts.dif(P.ombroR, P.ombroL, lado);
    pts.ler(P.ombroL, cima).add(pts.ler(P.ombroR, _c)).multiplyScalar(0.5).sub(pts.ler(P.cintura, _c));
    quadro(lado, cima, peito);
  }

  private ligar(): void {
    const d = (a: number, b: number): number => this.pts.distancia(a, b);
    const L = this.pts.ligas, M = this.memoria, k = this.escala;
    L.length = M.length = 0;
    const vara = (a: number, b: number): void => { const x = d(a, b); L.push({ a, b, min: x, max: x }); };
    // A pose em que ele morreu sempre cabe: agachado, a perna ja' comeca mais dobrada
    // que o limite, e abri-la de uma vez jogava o corpo pra cima.
    const entre = (a: number, b: number, min: number, max: number): void => {
      const x = d(a, b);
      L.push({ a, b, min: Math.min(min, x), max: Math.max(max, x) });
    };
    const lembra = (a: number, b: number, forca: number, perna: 'L' | 'R' | null = null): void => { M.push({ a, b, d: d(a, b), k: forca, perna }); };

    // Pelve e peito sao dois triangulos rigidos que se encontram na cintura.
    vara(P.coxaL, P.coxaR); vara(P.coxaL, P.cintura); vara(P.coxaR, P.cintura);
    vara(P.ombroL, P.ombroR); vara(P.ombroL, P.cintura); vara(P.ombroR, P.cintura);
    vara(P.nuca, P.ombroL); vara(P.nuca, P.ombroR); vara(P.nuca, P.cintura); vara(P.cabeca, P.nuca);
    for (const [c, o] of [[P.coxaL, P.ombroL], [P.coxaR, P.ombroR], [P.coxaL, P.ombroR], [P.coxaR, P.ombroL]] as const) {
      const reto = d(c, P.cintura) + d(P.cintura, o);
      entre(c, o, reto * 0.88, reto * 0.992);
    }
    const alto = d(P.cabeca, P.nuca) + d(P.nuca, P.cintura);
    entre(P.cabeca, P.cintura, alto * 0.86, alto * 0.997);
    for (const o of [P.ombroL, P.ombroR]) entre(P.cabeca, o, d(P.cabeca, P.nuca) * 0.98, 9);

    for (const e of [true, false]) {
      const ombro = e ? P.ombroL : P.ombroR, cotovelo = e ? P.cotoveloL : P.cotoveloR, mao = e ? P.maoL : P.maoR;
      const coxa = e ? P.coxaL : P.coxaR, joelho = e ? P.joelhoL : P.joelhoR, pe = e ? P.peL : P.peR, ponta = e ? P.pontaL : P.pontaR;
      vara(ombro, cotovelo); vara(cotovelo, mao);
      const braco = d(ombro, cotovelo) + d(cotovelo, mao);
      entre(ombro, mao, braco * 0.34, braco * 0.985);
      entre(cotovelo, P.cintura, 0.17 * k, 9);
      entre(mao, P.cintura, 0.17 * k, 9);
      vara(coxa, joelho); vara(joelho, pe); vara(pe, ponta);
      const perna = d(coxa, joelho) + d(joelho, pe);
      entre(coxa, pe, perna * 0.42, perna * 0.99);
      entre(joelho, ombro, 0.36 * k, 9);
      // O pe' vai de dobrado pra cima ate' esticado de ponta.
      const canela = d(joelho, pe), pezinho = d(pe, ponta);
      entre(joelho, ponta, Math.hypot(canela, pezinho) * 0.94, (canela + pezinho) * 0.97);

      lembra(joelho, ombro, 0.16, e ? 'L' : 'R');
      lembra(coxa, pe, 0.5, e ? 'L' : 'R');
      lembra(cotovelo, P.cintura, 0.1);
      lembra(mao, ombro, 0.12);
      lembra(mao, P.nuca, 0.08);
    }
    entre(P.joelhoL, P.joelhoR, 0.12 * k, 9);
    entre(P.peL, P.peR, 0.1 * k, 9);
    entre(P.maoL, P.maoR, 0.07 * k, 9);
    lembra(P.cabeca, P.cintura, 0.2);
    lembra(P.cabeca, P.ombroL, 0.12);
    lembra(P.cabeca, P.ombroR, 0.12);
    lembra(P.coxaL, P.ombroL, 0.25);
    lembra(P.coxaR, P.ombroR, 0.25);
    lembra(P.coxaL, P.ombroR, 0.25);
    lembra(P.coxaR, P.ombroL, 0.25);
  }

  // ------------------------------------------------------------------
  // dos pontos pros ossos
  // ------------------------------------------------------------------

  /**
   * Cada osso guarda a pose do mundo de quando a queda comecou; o que muda e' o GIRO
   * somado a ela. Filho e pai com o mesmo giro ficam como estavam entre si, entao dedo,
   * ombro e o resto vem de graca, sem tocar em matriz nenhuma.
   */
  private escrever(): void {
    const o = this.ossos, { pts } = this;
    this.quadros(_pelve, _peito);
    _pelve.multiply(_q.copy(this.pelve0).invert());
    _peito.multiply(_q.copy(this.peito0).invert());

    this.centro(_a).add(_b.copy(this.doQuadril).applyQuaternion(_q.copy(this.pelve0).premultiply(_pelve)));
    o.body.no.position.copy(_a.applyMatrix4(this.raizInv));
    this.gira(o.body, null, _pelve);
    // A coluna divide a diferenca entre a pelve e o peito.
    this.gira(o.abdomen, _pelve, _meio.slerpQuaternions(_pelve, _peito, 0.35));
    _antes.copy(_meio);
    this.gira(o.torso, _antes, _meio.slerpQuaternions(_pelve, _peito, 0.72));
    this.gira(o.chest, _meio, _peito);

    this.segue(P.nuca, P.cabeca, _peito, _braco);
    _meio.slerpQuaternions(_peito, _braco, 0.5);
    this.gira(o.neck, _peito, _meio);
    this.gira(o.head, _meio, _braco);

    // A mao larga a arma e abre devagar.
    const abre = clamp(pts.t * 2.5, 0, 1);
    for (const e of ['L', 'R'] as const) {
      const c = e === 'L';
      this.segue(c ? P.ombroL : P.ombroR, c ? P.cotoveloL : P.cotoveloR, _peito, _braco);
      this.gira(c ? o.bracoL : o.bracoR, _peito, _braco);
      this.segue(c ? P.cotoveloL : P.cotoveloR, c ? P.maoL : P.maoR, _braco, _ante);
      this.gira(c ? o.anteL : o.anteR, _braco, _ante);
      (c ? o.pulsoL : o.pulsoR).no.quaternion.slerpQuaternions(this.punho0[e], this.solta[e], abre);

      this.segue(c ? P.coxaL : P.coxaR, c ? P.joelhoL : P.joelhoR, _pelve, _braco);
      this.gira(c ? o.coxaL : o.coxaR, _pelve, _braco);
      this.segue(c ? P.joelhoL : P.joelhoR, c ? P.peL : P.peR, _braco, _ante);
      this.gira(c ? o.canelaL : o.canelaR, _braco, _ante);
      // O pe' do pack e' filho da raiz: lugar e giro saem direto do ponto dele.
      const pe = c ? o.peL : o.peR;
      this.segue(c ? P.peL : P.peR, c ? P.pontaL : P.pontaR, _ante, _meio);
      this.gira(pe, null, _meio);
      pe.no.position.copy(pts.ler(c ? P.peL : P.peR, _a).applyMatrix4(this.raizInv));
    }
  }

  /** Giro do segmento `a`-`b`: o do pai, mais o minimo pra ele apontar pra onde os pontos dizem. */
  private segue(a: number, b: number, pai: THREE.Quaternion, out: THREE.Quaternion): void {
    const i = this.inicio;
    _a.set(i[b * 3]! - i[a * 3]!, i[b * 3 + 1]! - i[a * 3 + 1]!, i[b * 3 + 2]! - i[a * 3 + 2]!).applyQuaternion(pai).normalize();
    this.pts.dif(b, a, _b).normalize();
    out.setFromUnitVectors(_a, _b).multiply(pai);
  }

  /** Poe no osso o giro `d` sobre a pose inicial, com o pai girado de `doPai`. */
  private gira(b: Osso, doPai: THREE.Quaternion | null, d: THREE.Quaternion): void {
    _q.copy(b.pai0);
    if (doPai) _q.premultiply(doPai);
    b.no.quaternion.copy(_q.invert()).multiply(d).multiply(b.q0);
  }
}
