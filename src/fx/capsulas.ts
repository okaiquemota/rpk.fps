import * as THREE from 'three';
import { randRange } from '../core/math';
import { luzDoLugar } from '../world/luz';
import type { WeaponId } from '../weapons/WeaponDefs';

/**
 * Capsulas ejetadas, com a medida de estojo de verdade: comprido e fino. A
 * primeira versao tinha 11 mm de raio por 34 mm, quase tao larga quanto alta, e a
 * 24 cm do olho lia como uma pepita dourada boiando.
 */
interface Estojo { raio: number; alto: number; cor: number; plastico?: boolean; peso?: number }
/** Latao de verdade reflete azul tambem: sem ele o estojo le' como plastico amarelo. */
const LATAO = 0xd6b878;
const ESTOJOS: Partial<Record<WeaponId, Estojo>> = {
  pistol: { raio: 0.0049, alto: 0.019, cor: LATAO },
  smg: { raio: 0.0049, alto: 0.019, cor: LATAO },
  deagle: { raio: 0.0068, alto: 0.033, cor: LATAO },
  rifle: { raio: 0.0056, alto: 0.039, cor: LATAO },
  sniper: { raio: 0.0072, alto: 0.06, cor: LATAO },
  // A cor dela esta' nos vertices: plastico vermelho com o copo de latao na base.
  shotgun: { raio: 0.0102, alto: 0.066, cor: 0xffffff, plastico: true },
};
const PADRAO = ESTOJOS.pistol!;

/**
 * Quando a capsula do FUZIL entra em cena: so' depois de sair da TELA.
 *
 * O modelo dele cospe o proprio cartucho pela janela de ejecao, preso ao
 * movimento do ferrolho, e naquele instante ele e' melhor que o nosso. Com os dois
 * na tela, o que se ve' e' municao em dobro, por menor que a nossa esteja: a 720
 * tiros por minuto sai um cartucho novo a cada 5 quadros. Regra por distancia so'
 * escolhe o tamanho da duplicata; o que resolve e' geometrico.
 *
 * `MARGEM` e' a folga em NDC (1 = borda da tela) pro raio da propria capsula.
 */
const MARGEM = 1.06;
/** Com campo de visao largo ela demora a cruzar a borda: a esta distancia entra de todo jeito. */
const LIBERA = 2.2;

interface Capsula {
  vida: number; quiques: number; escondida: boolean; tipo: Estojo;
  pos: THREE.Vector3; vel: THREE.Vector3; giro: THREE.Quaternion; eixo: THREE.Vector3; roda: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _ndc = new THREE.Vector3();
const _olho = new THREE.Vector3();
const _cor = new THREE.Color();
const DEITA = new THREE.Vector3(1, 0, 0);

export class Capsulas {
  readonly group = new THREE.Group();
  private readonly todas: Capsula[] = [];
  /** Latao e plastico: o mesmo desenho, com e sem brilho de metal. */
  private readonly malhas: THREE.InstancedMesh[];
  private readonly mats: THREE.MeshStandardMaterial[];

  /** Bateu no chao pela primeira vez. */
  onQuica: ((onde: THREE.Vector3, plastico: boolean) => void) | null = null;

  constructor(max: number, private readonly chaoEm: (x: number, z: number, deY: number) => number) {
    // Perfil do estojo de 1 m de raio e 1 m de altura: aro, canal, corpo e a boca aberta.
    // O anel repetido em 0.24 e' onde o copo de latao da escopeta acaba e o plastico
    // comeca: com um anel so', a cor do vertice faria um degrade entre os dois.
    const p = (r: number, y: number): THREE.Vector2 => new THREE.Vector2(r, y - 0.5);
    const geo = new THREE.LatheGeometry([
      p(0.001, 0), p(1.06, 0), p(1.06, 0.045), p(0.86, 0.06), p(0.86, 0.1), p(1, 0.13), p(1.03, 0.24), p(1, 0.2401), p(1, 0.78), p(0.86, 0.86), p(0.86, 1), p(0.72, 1), p(0.72, 0.5), p(0.001, 0.45),
    ], 9);
    const comCor = (plastico: boolean): THREE.BufferGeometry => {
      const g = geo.clone(), lugar = g.getAttribute('position'), cores = new Float32Array(lugar.count * 3);
      for (let i = 0; i < lugar.count; i++) {
        const y = lugar.getY(i), dentro = Math.hypot(lugar.getX(i), lugar.getZ(i)) < 0.8 && y > -0.45;
        _cor.setHex(!plastico ? 0xffffff : y < -0.25995 ? 0xb89a5a : 0xa81c14).multiplyScalar(dentro ? 0.12 : 1).toArray(cores, i * 3);
      }
      return g.setAttribute('color', new THREE.BufferAttribute(cores, 3));
    };
    this.mats = [
      new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 1, vertexColors: true }),
      new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0, vertexColors: true }),
    ];
    this.malhas = this.mats.map((mat, k) => {
      const m = new THREE.InstancedMesh(comCor(k === 1), luzDoLugar(mat), max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, _cor.setRGB(1, 1, 1));
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.count = 0;
      this.group.add(m);
      return m;
    });
    for (let i = 0; i < max; i++) {
      this.todas.push({
        vida: 0, quiques: 0, escondida: false, tipo: PADRAO, roda: 0,
        pos: new THREE.Vector3(), vel: new THREE.Vector3(), giro: new THREE.Quaternion(), eixo: new THREE.Vector3(),
      });
    }
  }

  /** Sai da janela de ejecao com esta velocidade. `escondida`: ver `MARGEM`. */
  ejeta(arma: WeaponId, de: THREE.Vector3, vel: THREE.Vector3, escondida: boolean): void {
    // Com todas no chao, a mais velha some: numa rajada o que importa e' a que sai.
    let c = this.todas[0]!;
    for (const x of this.todas) { if (x.vida <= 0) { c = x; break; } if (x.vida < c.vida) c = x; }
    c.tipo = ESTOJOS[arma] ?? PADRAO;
    c.vida = 6;
    c.quiques = 0;
    c.escondida = escondida;
    c.pos.copy(de);
    c.vel.copy(vel);
    c.eixo.randomDirection();
    c.roda = randRange(14, 30);
    c.giro.random();
  }

  update(dt: number, camera?: THREE.Camera): void {
    const n = [0, 0];
    for (const c of this.todas) {
      if (c.vida <= 0) continue;
      c.vida -= dt;
      if (c.vida <= 0) continue;
      if (c.vel.lengthSq() > 0 || c.quiques < 3) {
        c.vel.y -= 16 * dt;
        c.pos.addScaledVector(c.vel, dt);
        c.giro.premultiply(_q.setFromAxisAngle(c.eixo, c.roda * dt));
        const chao = this.chaoEm(c.pos.x, c.pos.z, c.pos.y + 0.5) + c.tipo.raio;
        if (c.pos.y <= chao && c.vel.y < 0) {
          c.pos.y = chao;
          if (c.quiques === 0) this.onQuica?.(c.pos, !!c.tipo.plastico);
          c.quiques++;
          if (c.quiques < 3) {
            c.vel.set(c.vel.x * 0.5 + randRange(-0.2, 0.2), -c.vel.y * 0.34, c.vel.z * 0.5 + randRange(-0.2, 0.2));
            c.roda *= 0.6;
          } else {
            // Deitada, que e' como estojo para.
            c.vel.set(0, 0, 0);
            c.giro.setFromAxisAngle(_s.set(0, 1, 0), c.roda * 7).multiply(_q.setFromAxisAngle(DEITA, Math.PI / 2));
          }
        }
      }
      // Trinco de uma vez so': sem ele a capsula sumiria ao reentrar em quadro, e
      // uma parada no chao piscaria toda vez que o jogador olhasse pra ela.
      if (c.escondida) {
        if (camera && !foraDaTela(c.pos, camera)) continue;
        c.escondida = false;
      }
      const k = c.tipo.plastico ? 1 : 0;
      const m = this.malhas[k]!;
      const some = Math.min(1, c.vida / 0.4);
      m.setMatrixAt(n[k]!, _m.compose(c.pos, c.giro, _s.set(c.tipo.raio * some, c.tipo.alto * some, c.tipo.raio * some)));
      m.setColorAt(n[k]!, _cor.setHex(c.tipo.cor));
      n[k]!++;
    }
    this.malhas.forEach((m, k) => {
      m.count = n[k]!;
      m.visible = m.count > 0;
      if (!m.visible) return;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    });
  }

  clear(): void {
    for (const c of this.todas) c.vida = 0;
    for (const m of this.malhas) { m.count = 0; m.visible = false; }
  }

  aquecer(on: boolean): void { for (const m of this.malhas) { m.visible = on; m.count = on ? 1 : 0; } }

  dispose(): void {
    for (const m of this.malhas) { m.geometry.dispose(); m.dispose(); }
    for (const m of this.mats) m.dispose();
  }
}

/**
 * O ponto esta' fora do enquadramento? O Z tambem conta: atras da camera ele passa
 * de 1, e sem essa checagem o ponto nas costas do jogador volta espelhado pro meio
 * da tela.
 */
function foraDaTela(ponto: THREE.Vector3, camera: THREE.Camera): boolean {
  _ndc.copy(ponto).project(camera);
  if (Math.abs(_ndc.x) > MARGEM || Math.abs(_ndc.y) > MARGEM || _ndc.z < -1 || _ndc.z > 1) return true;
  const m = camera.matrixWorld.elements;
  return ponto.distanceToSquared(_olho.set(m[12]!, m[13]!, m[14]!)) > LIBERA * LIBERA;
}
