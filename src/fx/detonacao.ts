import * as THREE from 'three';
import { clamp, pick, randRange } from '../core/math';
import { MARCA, NUVEM } from './folhas';
import type { Lascas } from './lascas';
import type { Marcas } from './marcas';
import type { Nuvens } from './nuvens';
import type { Riscos } from './riscos';

/** O que a detonacao pede emprestado do `Effects`. */
export interface Oficina {
  nuvens: Nuvens;
  riscos: Riscos;
  lascas: Lascas;
  marcas: Marcas;
  acende(pos: THREE.Vector3, tom: number, forca: number, dura: number, alcance?: number): void;
  /** Balanca a tela, ja' descontada a distancia de quem olha. */
  treme(onde: THREE.Vector3, quanto: number, alcance: number): void;
  /** Quanto da' pra andar nesta direcao antes de bater em parede. */
  livre(de: THREE.Vector3, rumo: THREE.Vector3, max: number): number;
  chaoEm(x: number, z: number, deY: number): number;
}

const CLARAO = new THREE.Color(11, 7.2, 3.6);
const FOGO = new THREE.Color(3.4, 1.7, 0.75);
const FULIGEM = new THREE.Color(0.06, 0.056, 0.052);
const FUMACA = new THREE.Color(0.32, 0.31, 0.3);
const TERRA = new THREE.Color(0.4, 0.37, 0.32);
const PEDRA = new THREE.Color(0.36, 0.34, 0.31);
const CIMA = new THREE.Vector3(0, 1, 0);

/** Estouros atrasados: o que estava em volta indo junto. */
const DEPOIS = [0.13, 0.26, 0.4, 0.62, 0.9];
/** Ate' quando a cratera segue soltando fumaca. */
const FUMEGA = 5;
const TOCHAS = 9;
const RUMOS = 26;

interface Tocha { pos: THREE.Vector3; vel: THREE.Vector3; vida: number; falta: number; caiu: boolean }

const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _e = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * A carga explodindo. E' o maior acontecimento de uma rodada, e nao uma granada com
 * outro numero: clarao que alcanca a area inteira, bola de fogo de seis metros, onda
 * de poeira que corre o chao ate' a parede, estouros em volta, pedaco em chamas
 * voando com rastro e uma coluna de fumaca que fica ate' a rodada seguinte.
 *
 * Ela se espalha no TEMPO: tudo no mesmo quadro e' um clarao e acabou.
 */
export class Detonacao {
  private t = Infinity;
  private feitos = 0;
  private falta = 0;
  private chao = 0;
  private readonly p = new THREE.Vector3();
  private readonly luz = new THREE.Color();
  private readonly tochas: Tocha[] = Array.from({ length: TOCHAS }, () => ({
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), vida: 0, falta: 0, caiu: false,
  }));

  constructor(private readonly o: Oficina) {}

  comeca(onde: THREE.Vector3, chao: number, luz: THREE.Color): void {
    const { nuvens, riscos, lascas } = this.o;
    const p = this.p.set(onde.x, Math.max(onde.y, chao + 0.5), onde.z);
    this.chao = chao;
    this.luz.copy(luz);
    this.t = 0;
    this.feitos = 0;
    this.falta = 0.3;

    this.o.acende(p, 0xffb15e, 820, 0.95, 80);
    nuvens.solta(p, null, { vida: 0.17, tam: 7, cresce: 0.6, cor: CLARAO, alfa: 0.85, quadro: NUVEM.brilho, soma: 1 });
    // A bola: o miolo cresce no lugar e a casca sai voando.
    for (let i = 0; i < 44; i++) {
      const casca = i > 16;
      _v.randomDirection();
      _v.y = Math.abs(_v.y) * 0.95 + 0.12;
      _v.multiplyScalar(casca ? randRange(14, 30) : randRange(3, 12));
      nuvens.solta(_p.copy(p).addScaledVector(_v, 0.02), _v, {
        vida: randRange(0.5, casca ? 0.95 : 1.25), tam: randRange(1.3, casca ? 2.4 : 3.2), cresce: 0.9, cor: FOGO,
        quadro: pick(NUVEM.fogo), soma: 0.35, arrasto: 5.2, peso: -4, desfaz: 0.9, gira: randRange(-1.2, 1.2), chao,
      });
    }
    // Terra em jatos, com o comprimento que o lugar deixa.
    for (let i = 0; i < 16; i++) {
      _e.randomDirection();
      _e.y = Math.abs(_e.y) * 0.8 + 0.4;
      _e.normalize();
      _e.multiplyScalar(this.o.livre(p, _e, randRange(4, 8.5)));
      nuvens.solta(_p.set(p.x, chao + 0.03, p.z), null, {
        vida: randRange(0.6, 1.05), tam: randRange(1.3, 2.3), cresce: 0.45, cor: TERRA, luz, alfa: 0.92, quadro: pick(NUVEM.leque), eixo: _e, desfaz: 0.75,
      });
    }
    // A onda corre o chao e para na parede: com arrasto `a`, quem sai a `v` anda v/a.
    const arrasto = 2.7;
    for (let i = 0; i < RUMOS; i++) {
      const a = ((i + Math.random() * 0.7) / RUMOS) * Math.PI * 2;
      _e.set(Math.cos(a), 0, Math.sin(a));
      _p.set(p.x, chao + 0.7, p.z);
      const cabe = this.o.livre(_p, _e, 11.5) - 0.7;
      if (cabe < 0.6) continue;
      _v.copy(_e).multiplyScalar(cabe * arrasto * randRange(0.82, 1));
      _v.y = randRange(0.1, 0.9);
      nuvens.solta(_p.addScaledVector(_e, 0.4), _v, {
        vida: randRange(1.7, 3.1), tam: randRange(0.9, 1.5), cresce: 1.7, cor: TERRA, luz, alfa: 0.72, quadro: pick(NUVEM.po), arrasto, peso: -0.12, chao,
      });
    }
    for (let i = 0; i < 26; i++) this.coluna(Math.random());

    for (let i = 0; i < 110; i++) {
      _v.randomDirection();
      _v.y = Math.abs(_v.y) + 0.15;
      _v.multiplyScalar(randRange(9, 34));
      riscos.faisca(p.x, p.y, p.z, _v.x, _v.y, _v.z, randRange(0.4, 1.5), randRange(0.004, 0.011), 1.3, chao + 0.01, 13, 1.1);
    }
    for (let i = 0; i < 56; i++) {
      _v.randomDirection();
      _v.set(_v.x * 11, Math.abs(_v.y) * 11 + 3, _v.z * 11).multiplyScalar(randRange(0.4, 1.15));
      lascas.solta(p, _v, randRange(0.02, 0.095), i % 3 ? 'pedra' : 'ripa', PEDRA, randRange(4, 9), chao);
    }
    this.tochas.forEach((t, i) => {
      const a = ((i + Math.random()) / TOCHAS) * Math.PI * 2, longe = randRange(3.5, 10);
      t.pos.copy(p);
      t.vel.set(Math.cos(a) * longe, randRange(7, 13), Math.sin(a) * longe);
      t.vida = randRange(2.2, 4.4);
      t.falta = 0;
      t.caiu = false;
    });
    this.o.marcas.por(_p.set(p.x, chao, p.z), CIMA, MARCA.queimado[0], 7, Math.random() * 6.283, 1);
    this.o.treme(p, 1, 60);
  }

  update(dt: number): void {
    if (this.t === Infinity) return;
    this.t += dt;
    const p = this.p;
    // O chao continua roncando depois do estalo.
    if (this.t < 1) this.o.treme(p, dt * 2.1 * (1 - this.t), 45);

    while (this.feitos < DEPOIS.length && this.t >= DEPOIS[this.feitos]!) {
      this.feitos++;
      this.estouro();
    }
    if (this.t < FUMEGA) {
      this.falta -= dt;
      while (this.falta <= 0) {
        this.falta += 0.09;
        this.coluna(0);
        if (Math.random() < 0.6) {
          this.o.riscos.faisca(p.x + randRange(-1.6, 1.6), this.chao + 0.2, p.z + randRange(-1.6, 1.6),
            randRange(-0.7, 0.7), randRange(1.2, 3.6), randRange(-0.7, 0.7), randRange(0.9, 2.2), 0.005, 0.9, -99, -0.8, 0.5);
        }
      }
    }
    let acesas = 0;
    for (const t of this.tochas) if (t.vida > 0) { this.voa(t, dt); acesas++; }
    if (this.t > FUMEGA && !acesas) this.t = Infinity;
  }

  clear(): void {
    this.t = Infinity;
    for (const t of this.tochas) t.vida = 0;
  }

  /** Um tufo da coluna: nasce fuligem e clareia com a altura. `alto` 0..1 dentro dela. */
  private coluna(alto: number): void {
    const p = this.p, novo = clamp(1 - this.t / FUMEGA, 0.25, 1);
    _v.set(randRange(-1.7, 1.7), 1.8 + alto * 6.5 + Math.random() * 1.6, randRange(-1.7, 1.7)).multiplyScalar(0.5 + novo * 0.5);
    _c.copy(FULIGEM).lerp(FUMACA, 0.1 + Math.random() * 0.55);
    this.o.nuvens.solta(_p.set(p.x + randRange(-1, 1), this.chao + 0.4 + alto * 1.6, p.z + randRange(-1, 1)), _v, {
      vida: randRange(2.6, 4.6), tam: randRange(0.9, 1.7) * (0.6 + novo * 0.4), cresce: 1.5, cor: _c, luz: this.luz, alfa: 0.55 + novo * 0.32,
      quadro: pick(NUVEM.po), arrasto: 0.75, peso: -0.35, abre: 0.06, chao: this.chao,
    });
  }

  /** Um dos estouros de depois, em algum lugar em volta. */
  private estouro(): void {
    const { nuvens, riscos } = this.o;
    _e.randomDirection();
    _e.y = Math.abs(_e.y) * 0.7 + 0.15;
    _e.normalize();
    const onde = this.p.clone().addScaledVector(_e, this.o.livre(this.p, _e, randRange(1.8, 5)) * 0.85);
    this.o.acende(onde, 0xff9a40, 170, 0.32, 40);
    nuvens.solta(onde, null, { vida: 0.08, tam: 2, cresce: 0.5, cor: CLARAO, alfa: 0.7, quadro: NUVEM.brilho, soma: 1 });
    for (let i = 0; i < 9; i++) {
      _v.randomDirection().multiplyScalar(randRange(2, 10));
      nuvens.solta(_p.copy(onde).addScaledVector(_v, 0.02), _v, {
        vida: randRange(0.3, 0.7), tam: randRange(0.7, 1.4), cresce: 1, cor: FOGO, quadro: pick(NUVEM.fogo), soma: 0.35, arrasto: 5, peso: -3, desfaz: 0.9, chao: this.chao,
      });
    }
    _c.copy(FULIGEM).lerp(FUMACA, 0.4);
    for (let i = 0; i < 5; i++) {
      _v.randomDirection().multiplyScalar(randRange(0.8, 2.6));
      nuvens.solta(onde, _v, {
        vida: randRange(1.2, 2.4), tam: randRange(0.7, 1.2), cresce: 1.4, cor: _c, luz: this.luz, alfa: 0.75, quadro: pick(NUVEM.po), arrasto: 1.4, peso: -0.8, chao: this.chao,
      });
    }
    for (let i = 0; i < 20; i++) {
      _v.randomDirection().multiplyScalar(randRange(5, 18));
      riscos.faisca(onde.x, onde.y, onde.z, _v.x, _v.y, _v.z, randRange(0.25, 0.8), 0.005, 1.2, this.chao + 0.01, 13, 1.4);
    }
    this.o.treme(onde, 0.4, 40);
  }

  /** Pedaco em chamas: voa com rastro, cai e fica queimando no chao. */
  private voa(t: Tocha, dt: number): void {
    t.vida -= dt;
    if (!t.caiu) {
      t.vel.y -= 13 * dt;
      const anda = t.vel.length() * dt;
      if (anda > 1e-4) {
        _e.copy(t.vel).normalize();
        if (this.o.livre(t.pos, _e, anda + 0.15) < anda + 0.15 && Math.abs(_e.y) < 0.95) { t.vel.x *= -0.25; t.vel.z *= -0.25; } else t.pos.addScaledVector(t.vel, dt);
      }
      const chao = this.o.chaoEm(t.pos.x, t.pos.z, t.pos.y + 0.6);
      if (t.pos.y <= chao + 0.05 && t.vel.y < 0) {
        t.pos.y = chao + 0.05;
        if (t.vel.y < -4) { t.vel.y *= -0.28; t.vel.x *= 0.45; t.vel.z *= 0.45; } else { t.caiu = true; t.vida = Math.min(t.vida, 2.6); }
      }
    }
    t.falta -= dt;
    if (t.falta > 0) return;
    t.falta = t.caiu ? 0.1 : 0.055;
    const fim = clamp(t.vida / 1.2, 0.25, 1);
    const { nuvens } = this.o;
    _v.set(randRange(-0.3, 0.3), t.caiu ? 0.9 : 0.2, randRange(-0.3, 0.3));
    nuvens.solta(t.pos, _v, {
      vida: randRange(0.18, 0.36), tam: randRange(0.2, 0.36) * fim, cresce: 0.3, cor: FOGO, quadro: pick(NUVEM.fogo), soma: 0.6, arrasto: 1, peso: -2, desfaz: 0.9,
    });
    _c.copy(FULIGEM).lerp(FUMACA, 0.45);
    nuvens.solta(t.pos, _v, {
      vida: randRange(0.7, 1.3), tam: randRange(0.14, 0.24) * fim, cresce: 2.2, cor: _c, luz: this.luz, alfa: 0.5 * fim, quadro: pick(NUVEM.po), arrasto: 1.2, peso: -0.9,
    });
  }
}
