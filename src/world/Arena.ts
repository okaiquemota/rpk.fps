import * as THREE from 'three';
import { WORLD } from '../config';
import { AABB } from '../core/math';
import { PLANTA_DO_CAMPO, vestirCampo } from './Campo';
import { COR, Pedreiro } from './fachadas';
import { Cozinha, Tracador, type CartaDeLuz, type Corpo, type Lampada } from './luz';
import type { Materiais } from './Materiais';
import { Fachada, sorteador } from './Obra';
import * as P from './pecas';
import { TINTA } from './pecas';

interface Bloco { x: number; y: number; z: number; w: number; h: number; d: number; tipo: 'aco' | 'caixote' | 'conteiner' }

/** Desenho a mao: cobertura media no centro, bloco alto nas diagonais, plataforma nos lados. */
const BLOCOS: readonly Bloco[] = [
  // nucleo central elevado
  { x: 0, y: 0, z: 0, w: 10, h: 2.2, d: 10, tipo: 'aco' },
  { x: 0, y: 2.2, z: 0, w: 5, h: 1.4, d: 5, tipo: 'aco' },
  // degraus de acesso ao nucleo
  { x: 0, y: 0, z: 7.2, w: 4, h: 0.75, d: 2.4, tipo: 'aco' },
  { x: 0, y: 0, z: 5.6, w: 4, h: 1.5, d: 1.6, tipo: 'aco' },
  { x: 0, y: 0, z: -7.2, w: 4, h: 0.75, d: 2.4, tipo: 'aco' },
  { x: 0, y: 0, z: -5.6, w: 4, h: 1.5, d: 1.6, tipo: 'aco' },
  // coberturas de peito (altura de agachar atras)
  { x: -12, y: 0, z: 6, w: 5, h: 1.25, d: 1.4, tipo: 'caixote' },
  { x: 12, y: 0, z: -6, w: 5, h: 1.25, d: 1.4, tipo: 'caixote' },
  { x: 7, y: 0, z: 13, w: 1.4, h: 1.25, d: 5, tipo: 'caixote' },
  { x: -7, y: 0, z: -13, w: 1.4, h: 1.25, d: 5, tipo: 'caixote' },
  // pilhas de caixas
  { x: -17, y: 0, z: -17, w: 3, h: 3, d: 3, tipo: 'caixote' },
  { x: -17, y: 3, z: -17, w: 2, h: 2, d: 2, tipo: 'aco' },
  { x: 17, y: 0, z: 17, w: 3, h: 3, d: 3, tipo: 'caixote' },
  { x: 17, y: 3, z: 17, w: 2, h: 2, d: 2, tipo: 'aco' },
  { x: -17, y: 0, z: 17, w: 4, h: 2, d: 2.6, tipo: 'conteiner' },
  { x: 17, y: 0, z: -17, w: 2.6, h: 2, d: 4, tipo: 'conteiner' },
  // torres de canto (bloqueiam linha de tiro longa)
  { x: -24, y: 0, z: 0, w: 3, h: 5, d: 9, tipo: 'conteiner' },
  { x: 24, y: 0, z: 0, w: 3, h: 5, d: 9, tipo: 'conteiner' },
  { x: 0, y: 0, z: -24, w: 9, h: 5, d: 3, tipo: 'conteiner' },
  { x: 0, y: 0, z: 24, w: 9, h: 5, d: 3, tipo: 'conteiner' },
  // plataforma elevada com escada de caixas (lado leste)
  { x: 22, y: 0, z: 10, w: 8, h: 3.2, d: 6, tipo: 'aco' },
  { x: 22, y: 0, z: 5.2, w: 4, h: 1.1, d: 2.4, tipo: 'caixote' },
  { x: 22, y: 1.1, z: 6.4, w: 4, h: 1.1, d: 1.6, tipo: 'caixote' },
  // plataforma elevada (lado oeste)
  { x: -22, y: 0, z: -10, w: 8, h: 3.2, d: 6, tipo: 'aco' },
  { x: -22, y: 0, z: -5.2, w: 4, h: 1.1, d: 2.4, tipo: 'caixote' },
  { x: -22, y: 1.1, z: -6.4, w: 4, h: 1.1, d: 1.6, tipo: 'caixote' },
  // obstaculos espalhados
  { x: -9, y: 0, z: 20, w: 2.2, h: 2.2, d: 2.2, tipo: 'aco' },
  { x: 9, y: 0, z: -20, w: 2.2, h: 2.2, d: 2.2, tipo: 'aco' },
  { x: 14, y: 0, z: 21, w: 2, h: 1.4, d: 6, tipo: 'caixote' },
  { x: -14, y: 0, z: -21, w: 2, h: 1.4, d: 6, tipo: 'caixote' },
];

/** O que cada vao dos quatro lados mostra. */
const VAOS: Record<string, readonly string[]> = {
  'arena:s': ['liso', 'portao', 'venezi', 'porta', 'liso', 'placa', 'portao', 'liso', 'porta', 'venezi', 'portao', 'liso'],
  'arena:n': ['janela', 'portao', 'janela', 'porta', 'janela', 'janela', 'portao', 'janela', 'janela', 'porta', 'janela', 'portao', 'janela', 'janela'],
};

/**
 * O patio das ondas, do confronto e do campo de tiro. Geometria e colisao saem da
 * mesma lista. No campo de tiro os obstaculos somem, e com eles a sombra e o
 * rebatido que faziam: por isso o piso guarda duas luzes, e troca de uma pra outra.
 */
export class Arena {
  readonly group = new THREE.Group();
  /** Chao e paredes externas: valem em qualquer modo. */
  readonly casca: AABB[] = [];
  readonly blocos: AABB[] = [];
  /** O que tem corpo no campo de tiro. */
  readonly campo: AABB[];
  readonly carta: CartaDeLuz;
  readonly cartaVazia: CartaDeLuz;
  private readonly obstaculos = new THREE.Group();
  private readonly alvos = new THREE.Group();
  private readonly geometrias: THREE.BufferGeometry[] = [];

  constructor(mats: Materiais) {
    const lado = WORLD.arenaSize, m = lado / 2, h = WORLD.wallHeight, t = 1.5;
    const s = mats.sinais, r = sorteador(311);
    const lampadas: Lampada[] = [];
    const paredes: Corpo[] = [], soltos: Corpo[] = [];
    const corpo = (lista: Corpo[], b: AABB, cor: number, k = 0.55): void => {
      const c = new THREE.Color(cor).multiplyScalar(k);
      lista.push({ min: b.min, max: b.max, cor: c });
    };

    // ---- casca ----
    const casca = mats.obra(), mestre = new Pedreiro(casca, s, lampadas, r, VAOS);
    casca.painel('piso', 0xeee9e0, [-m, 0, m], [1, 0, 0], [0, 0, -1], lado, lado, 1);
    mestre.zinco({ f: new Fachada(casca, -m, -m, 0, 1, lado, h), base: 0, chave: 'arena:s' }, COR.petroleo);
    mestre.tijolo({ f: new Fachada(casca, m, m, 0, -1, lado, h), base: 0, chave: 'arena:n' });
    mestre.cal({ f: new Fachada(casca, -m, m, 1, 0, lado, h), base: 0, chave: 'arena:l' });
    for (let i = 0; i < 10; i++) for (let k = 0; k < 3; k++) {
      const z = -m + 0.05 + i * 6.2, cor = COR.conteineres[Math.floor(r() * COR.conteineres.length)]!, y = k * 3;
      if (k === 0) P.conteiner(casca, s, m, y, z, m + 2.6, y + 2.96, z + 6.12, cor, r);
      else casca.caixa('chapa', cor, m + (r() - 0.3) * 0.12, y, z, m + 2.6, y + 2.96, z + 6.12, 'lb', 2);
    }
    for (const [x, y, z, w, d, cor, casca] of [
      [0, h / 2, -m - t / 2, lado + t * 2, t, COR.petroleo, 'metal'], [0, h / 2, m + t / 2, lado + t * 2, t, 0x8a5a48, 'tijolo'],
      [-m - t / 2, h / 2, 0, t, lado + t * 2, COR.cal, 'reboco'], [m + t / 2, h / 2, 0, t, lado + t * 2, 0x8c5a4a, 'metal'],
    ] as const) {
      const b = AABB.fromCenterSize(x, y, z, w, h, d);
      b.casca = casca;
      this.casca.push(b);
      corpo(paredes, b, cor);
    }
    // Laje grossa abaixo do zero: ninguem cai pra fora do mundo.
    this.casca.push(new AABB(new THREE.Vector3(-m, -4, -m), new THREE.Vector3(m, 0, m)));

    // Guindaste do porto, por cima das pilhas: da' tamanho ao que ha' la' fora.
    for (const [x, z] of [[46, -22], [-46, 14]] as const) {
      P.trelica(casca, [x, 0, z], [x, 27, z], 1.8, TINTA.amarelo, 2);
      P.trelica(casca, [x + (x > 0 ? 9 : -9), 26, z], [x - (x > 0 ? 24 : -24), 27.5, z + 4], 1.3, TINTA.amarelo, 1.6);
      casca.caixa('aco', TINTA.acoEscuro, x + (x > 0 ? 7 : -10), 23.6, z - 1.2, x + (x > 0 ? 10 : -7), 26, z + 1.2);
      casca.viga('aco', TINTA.acoEscuro, [x, 32, z], [x - (x > 0 ? 18 : -18), 28, z + 3], 0.07, 0.07, 9);
      casca.viga('aco', TINTA.amarelo, [x, 27, z], [x, 32, z], 0.5, 0.5, 9);
    }

    // ---- obstaculos ----
    const obra = mats.obra();
    const tintas = [0xb23a2c, 0x2c6496, 0xd87b2a, 0x3c7d55];
    BLOCOS.forEach((b, i) => {
      const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2, y1 = b.y + b.h;
      const caixa = new AABB(new THREE.Vector3(x0, b.y, z0), new THREE.Vector3(x1, y1, z1), b.tipo === 'caixote' ? 'madeira' : 'metal');
      this.blocos.push(caixa);
      if (b.tipo === 'caixote') {
        P.engradado(obra, x0, b.y, z0, x1, y1, z1, TINTA.madeira);
        corpo(soltos, caixa, 0x9c7a52);
      } else if (b.tipo === 'aco') {
        const cor = b.w >= 8 ? 0x55707a : b.y > 0 || b.w < 3 ? 0xd29a26 : 0x7c8a8e;
        P.caixaDeAco(obra, x0, b.y, z0, x1, y1, z1, cor);
        corpo(soltos, caixa, cor);
      } else {
        const n = b.h > 4 ? 2 : 1;
        for (let k = 0; k < n; k++) P.conteiner(obra, s, x0, b.y + (k * b.h) / n, z0, x1, b.y + ((k + 1) * b.h) / n, z1, tintas[(i + k * 2) % 4]!, r);
        corpo(soltos, caixa, tintas[i % 4]!);
      }
    });
    // Piso pintado: a faixa em volta do nucleo e a marca do estaleiro.
    const pintar = (cor: number, x: number, z: number, w: number, d: number, nome: string, deitado = false): void => {
      if (deitado) casca.sinal(cor, [x + d / 2, 0, z - w / 2], [0, 0, 1], [-1, 0, 0], w, d, s.de(nome), 2);
      else casca.sinal(cor, [x - w / 2, 0, z + d / 2], [1, 0, 0], [0, 0, -1], w, d, s.de(nome), 2);
    };
    for (const l of [-1, 1]) {
      for (let k = -1; k <= 1; k++) {
        pintar(TINTA.amarelo, k * 5.4, l * 9.3, 5.2, 0.5, 'zebra');
        pintar(TINTA.amarelo, l * 9.3, k * 5.4, 5.2, 0.5, 'zebra', true);
      }
      pintar(0xe6e0d2, l * 17, 0, 5, 5, 'disco');
      pintar(0xe6e0d2, 0, l * 16.5, 1.7, 1.7, 'seta');
    }

    // ---- campo de tiro ----
    const tiro = mats.obra();
    this.campo = vestirCampo(tiro, s, (cor, x, z, w, d, nome) => {
      tiro.sinal(cor, [x - w / 2, 0.004, z + d / 2], [1, 0, 0], [0, 0, -1], w, d, s.de(nome), 2);
    }, r);
    const { z: zp, larg, alto } = PLANTA_DO_CAMPO.parede;
    const doCampo: Corpo[] = [];
    corpo(doCampo, new AABB(new THREE.Vector3(-larg / 2, 0, zp - 0.4), new THREE.Vector3(larg / 2, alto, zp)), 0xf3eee2);
    for (const b of this.campo) if (b.max.y < 1.2) corpo(doCampo, b, 0xb8a88e);

    for (let i = 0; i < 46; i++) pintar(0xffffff, (r() - 0.5) * 56, (r() - 0.5) * 56, 1 + r() * 2.4, 1 + r() * 2, i % 3 ? 'umido' : 'oleo');

    // ---- luz ----
    const chao = new THREE.Color(0.3, 0.285, 0.26);
    const cheia = new Cozinha(new Tracador([...paredes, ...soltos], m + 2, m + 2), lampadas, chao);
    const vazia = new Cozinha(new Tracador([...paredes, ...doCampo], m + 2, m + 2), lampadas, chao);
    this.geometrias.push(...mats.montar(casca, cheia, this.group, vazia), ...mats.montar(obra, cheia, this.obstaculos),
      ...mats.montar(tiro, vazia, this.alvos));
    this.group.add(this.obstaculos, this.alvos);
    this.carta = cheia.carta();
    this.cartaVazia = vazia.carta();
    for (const g of this.geometrias) if (g.userData.luz2) g.userData.luz1 = g.getAttribute('luz');
  }

  /** Com os obstaculos das ondas ou, no lugar deles, o campo de tiro. */
  mostrarObstaculos(sim: boolean): void {
    this.obstaculos.visible = sim;
    this.alvos.visible = !sim;
    for (const g of this.geometrias) {
      const luz = g.userData[sim ? 'luz1' : 'luz2'] as THREE.BufferAttribute | undefined;
      if (luz) g.setAttribute('luz', luz);
    }
  }

  /** So' pro aquecimento: obstaculos e campo de tiro ao mesmo tempo. */
  mostrarTudo(): void { this.obstaculos.visible = this.alvos.visible = true; }

  dispose(): void {
    for (const g of this.geometrias) g.dispose();
    this.carta.dispose();
    this.cartaVazia.dispose();
  }
}
