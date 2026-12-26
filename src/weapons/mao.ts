import * as THREE from 'three';

/**
 * A mao enluvada da primeira pessoa, esculpida por formula.
 *
 * Cada pose e' um campo de distancia (capsulas dos dedos, da palma e do protetor
 * de nos, fundidas com raio), e a malha sai dele por redes de superficie. E' o que
 * da' mao inteirica, sem emenda entre dedo e palma, sem trazer mais um arquivo — e
 * a mesma formula devolve a normal e o escuro do vao entre os dedos.
 *
 * Espaco da mao DIREITA, em metros: origem no pulso, +Y pros dedos, +X pro lado do
 * polegar, +Z saindo da palma. A esquerda e' a mesma malha espelhada em X.
 */

/** Dobra de um dedo em graus: junta da mao, do meio, da ponta; e a abertura pro lado. */
type Dobra = readonly [number, number, number, number];
/** Direcao de um osso do polegar: graus a partir de +Y pro lado de fora, e pra palma. */
type Rumo = readonly [number, number];

interface Pose {
  /** Indicador, medio, anelar, minimo. */
  dedos: readonly [Dobra, Dobra, Dobra, Dobra];
  polegar: readonly [Rumo, Rumo, Rumo];
  /** O que a mao segura (capsula), so' pra escurecer a palma: [de, ate, raio]. */
  preso?: readonly [readonly [number, number, number], readonly [number, number, number], number];
}

export type NomeDaPose = 'punho' | 'telha' | 'apoio' | 'pente' | 'cabo' | 'granada' | 'pinca';

const POSES: Record<NomeDaPose, Pose> = {
  // Punho de pistola: tres dedos fecham, o indicador vai ao gatilho.
  punho: {
    dedos: [[24, 38, 22, 3], [66, 78, 46, 1], [70, 80, 48, -2], [74, 78, 46, -6]],
    polegar: [[42, 38], [12, 52], [-6, 44]],
    preso: [[-0.05, 0.078, 0.03], [0.05, 0.078, 0.03], 0.018],
  },
  // Berco: a telha deitada na palma, dedos subindo do outro lado.
  telha: {
    dedos: [[38, 46, 26, 7], [42, 48, 28, 2], [46, 48, 28, -3], [50, 46, 26, -9]],
    polegar: [[21, 47], [36, 27], [31, 14]],
    preso: [[-0.09, 0.07, 0.036], [0.09, 0.07, 0.036], 0.026],
  },
  // Mao de apoio da pistola: por cima dos dedos da outra, polegar pra frente.
  apoio: {
    dedos: [[50, 58, 32, 4], [54, 60, 34, 1], [56, 60, 34, -2], [58, 58, 32, -6]],
    polegar: [[30, 20], [8, 20], [2, 14]],
    preso: [[-0.06, 0.08, 0.036], [0.05, 0.08, 0.036], 0.027],
  },
  // Pente: polegar de um lado, dedos do outro.
  pente: {
    dedos: [[34, 52, 30, 4], [40, 56, 32, 1], [46, 56, 32, -2], [52, 54, 30, -6]],
    polegar: [[46, 46], [20, 58], [4, 50]],
    preso: [[-0.05, 0.085, 0.034], [0.06, 0.085, 0.034], 0.018],
  },
  // Cabo da faca: punho fechado de verdade.
  cabo: {
    dedos: [[64, 82, 50, 3], [70, 84, 52, 1], [74, 84, 52, -2], [78, 80, 50, -6]],
    polegar: [[40, 44], [2, 62], [-22, 48]],
    preso: [[-0.06, 0.076, 0.026], [0.07, 0.076, 0.026], 0.014],
  },
  granada: {
    dedos: [[36, 46, 28, 8], [40, 48, 30, 2], [44, 48, 30, -4], [50, 46, 28, -11]],
    polegar: [[52, 42], [26, 54], [8, 46]],
    preso: [[-0.012, 0.085, 0.042], [0.012, 0.085, 0.042], 0.034],
  },
  // Pinca: alca do ferrolho, topo do ferrolho da pistola.
  pinca: {
    dedos: [[48, 62, 30, 2], [58, 70, 38, 0], [68, 76, 44, -2], [74, 76, 44, -5]],
    polegar: [[40, 40], [14, 50], [-2, 38]],
    preso: [[0.02, 0.1, 0.034], [0.06, 0.1, 0.034], 0.006],
  },
};

/**
 * Do que e' feito cada pedaco, como DISTANCIA em metros ate' a borda dele (positivo
 * = dentro). Quem corta e' o shader, pixel a pixel: guardando so' "e' couro" no
 * vertice, a costura saia serrilhada no tamanho do triangulo.
 */
export interface Faixas { couro: number; protetor: number; tira: number }

const RAD = Math.PI / 180;
/** Junta da mao (x, y, z), comprimento dos tres ossos e raio na base e na ponta. */
const DEDO = [
  { em: [0.0285, 0.093, -0.002], ossos: [0.043, 0.026, 0.02], r: [0.0102, 0.0084] },
  { em: [0.0092, 0.0965, -0.0045], ossos: [0.047, 0.03, 0.0215], r: [0.0105, 0.0086] },
  { em: [-0.0102, 0.0925, -0.004], ossos: [0.044, 0.0275, 0.021], r: [0.0101, 0.0083] },
  { em: [-0.028, 0.0835, -0.001], ossos: [0.035, 0.021, 0.018], r: [0.0092, 0.0074] },
] as const;
/** A tira que fecha a luva no pulso: altura do meio e meia largura. */
const TIRA = { em: 0.0065, meia: 0.0098 } as const;
const POLEGAR = { em: [0.0225, 0.022, 0.004], ossos: [0.046, 0.034, 0.0265], r: [0.0135, 0.0118, 0.0104, 0.0092] } as const;

interface Osso {
  ax: number; ay: number; az: number; bx: number; by: number; bz: number; r1: number; r2: number;
  /** Esfera em volta, pra pular conta de osso longe. */
  mx: number; my: number; mz: number; alcance: number;
  /** Pra que lado fica a barriga deste osso: e' onde vai o couro. */
  px: number; py: number; pz: number;
}

/** Longe o bastante pra nao entrar em nenhuma uniao: devolve so' um piso da distancia. */
const LONGE = 0.02;

function medir(o: Osso, x: number, y: number, z: number, perto: number): number {
  const dx = x - o.mx, dy = y - o.my, dz = z - o.mz;
  const piso = Math.sqrt(dx * dx + dy * dy + dz * dz) - o.alcance;
  return piso > perto + LONGE ? piso : cone(o, x, y, z);
}

/** Distancia ate' um cone de pontas redondas (dois raios). */
function cone(o: Osso, x: number, y: number, z: number): number {
  const bax = o.bx - o.ax, bay = o.by - o.ay, baz = o.bz - o.az;
  const pax = x - o.ax, pay = y - o.ay, paz = z - o.az;
  const l2 = bax * bax + bay * bay + baz * baz, rr = o.r1 - o.r2, a2 = l2 - rr * rr;
  const t = pax * bax + pay * bay + paz * baz, s = t - l2;
  const cx = pax * l2 - bax * t, cy = pay * l2 - bay * t, cz = paz * l2 - baz * t;
  const x2 = cx * cx + cy * cy + cz * cz, y2 = t * t * l2, z2 = s * s * l2;
  const k = Math.sign(rr) * rr * rr * x2;
  if (Math.sign(s) * a2 * z2 > k) return Math.sqrt(x2 + z2) / l2 - o.r2;
  if (Math.sign(t) * a2 * y2 < k) return Math.sqrt(x2 + y2) / l2 - o.r1;
  return (Math.sqrt((x2 * a2) / l2) + t * rr) / l2 - o.r1;
}

/** Uniao com raio: `k` e' a largura do filete entre as duas formas. */
function funde(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** O campo de uma pose: distancia ate' a luva em qualquer ponto. */
class Campo {
  private readonly palma: Osso[] = [];
  private readonly proximais: Osso[] = [];
  private readonly resto: Osso[][] = [];
  private readonly guarda: Osso[] = [];
  private readonly punho: Osso;
  private readonly preso: Osso | null;
  readonly min = new THREE.Vector3(Infinity, Infinity, Infinity);
  readonly max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);

  constructor(pose: Pose) {
    const osso = (a: readonly number[], b: readonly number[], r1: number, r2: number, barriga: readonly number[] = [0, 0, 1]): Osso => {
      const [ax, ay, az, bx, by, bz] = [a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!];
      return {
        ax, ay, az, bx, by, bz, r1, r2,
        mx: (ax + bx) / 2, my: (ay + by) / 2, mz: (az + bz) / 2, alcance: Math.hypot(bx - ax, by - ay, bz - az) / 2 + Math.max(r1, r2),
        px: barriga[0]!, py: barriga[1]!, pz: barriga[2]!,
      };
    };

    DEDO.forEach((d, i) => {
      const [m, p, t, lado] = pose.dedos[i]!;
      const s = Math.sin(lado * RAD), c = Math.cos(lado * RAD);
      const rumo = (g: number): [number, number, number] => [s * Math.cos(g * RAD), c * Math.cos(g * RAD), Math.sin(g * RAD)];
      // Metacarpo: do pulso ate' a junta. Juntos, os quatro sao a palma.
      this.palma.push(osso([d.em[0] * 0.5, 0.014, 0.001], d.em, 0.0155, 0.0125));
      let de: [number, number, number] = [...d.em];
      const juntas: [number, number, number][] = [de];
      [m, m + p, m + p + t].forEach((g, k) => {
        const u = rumo(g), l = d.ossos[k]!;
        de = [de[0] + u[0] * l, de[1] + u[1] * l, de[2] + u[2] * l];
        juntas.push(de);
      });
      const r = (k: number): number => d.r[0] + (d.r[1] - d.r[0]) * (k / 3);
      this.proximais.push(osso(juntas[0]!, juntas[1]!, r(0), r(1), rumo(m + 90)));
      this.resto.push([osso(juntas[1]!, juntas[2]!, r(1), r(2), rumo(m + p + 90)), osso(juntas[2]!, juntas[3]!, r(2), r(3), rumo(m + p + t + 90))]);
      // Protetor: um casco por no e uma tira no dorso do primeiro osso.
      const costas = (g: number): [number, number, number] => { const u = rumo(g + 90); return [-u[0], -u[1], -u[2]]; };
      const n = costas(m * 0.45), q = costas(m), a = juntas[0]!, b = juntas[1]!;
      this.guarda.push(osso(
        [a[0] + n[0] * 0.0062, a[1] + n[1] * 0.0062 - 0.004, a[2] + n[2] * 0.0062],
        [a[0] + n[0] * 0.0062, a[1] + n[1] * 0.0062 + 0.005, a[2] + n[2] * 0.0062], 0.0088, 0.0082));
      const em = (k: number): [number, number, number] => [a[0] + (b[0] - a[0]) * k + q[0] * 0.0072, a[1] + (b[1] - a[1]) * k + q[1] * 0.0072, a[2] + (b[2] - a[2]) * k + q[2] * 0.0072];
      this.guarda.push(osso(em(0.44), em(0.78), 0.0046, 0.0042));
    });

    // Carne da base do polegar e do lado do minimo.
    this.palma.push(osso([0.013, 0.026, 0.007], [0.026, 0.056, 0.007], 0.0165, 0.013));
    this.palma.push(osso([-0.02, 0.022, 0.006], [-0.024, 0.06, 0.004], 0.0145, 0.0125));

    let de: [number, number, number] = [...POLEGAR.em];
    const juntas: [number, number, number][] = [de];
    pose.polegar.forEach(([fora, palma], k) => {
      const cp = Math.cos(palma * RAD), l = POLEGAR.ossos[k]!;
      de = [de[0] + Math.sin(fora * RAD) * cp * l, de[1] + Math.cos(fora * RAD) * cp * l, de[2] + Math.sin(palma * RAD) * l];
      juntas.push(de);
    });
    // A barriga do polegar olha pros dedos, atravessada na palma.
    const barriga = (a: readonly number[], b: readonly number[]): number[] => {
      const u = new THREE.Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!).normalize();
      return new THREE.Vector3(-1, 0.15, -0.1).addScaledVector(u, -u.dot(new THREE.Vector3(-1, 0.15, -0.1))).normalize().toArray();
    };
    const doPolegar = (k: number): Osso => osso(juntas[k]!, juntas[k + 1]!, POLEGAR.r[k]!, POLEGAR.r[k + 1]!, barriga(juntas[k]!, juntas[k + 1]!));
    this.proximais.push(doPolegar(0));
    this.resto.push([doPolegar(1), doPolegar(2)]);

    // Punho da luva: abre um pouco pra tras, por cima da manga.
    this.punho = osso([0, -0.004, 0.001], [0, 0.016, 0.001], 0.0246, 0.0222);
    this.preso = pose.preso ? osso(pose.preso[0], pose.preso[1], pose.preso[2], pose.preso[2]) : null;

    for (const o of [...this.palma, ...this.proximais, ...this.resto.flat(), ...this.guarda]) {
      for (const [x, y, z, r] of [[o.ax, o.ay, o.az, o.r1], [o.bx, o.by, o.bz, o.r2]] as const) {
        this.min.min(new THREE.Vector3(x - r, y - r, z - r));
        this.max.max(new THREE.Vector3(x + r, y + r, z + r));
      }
    }
    this.min.min(new THREE.Vector3(-0.036, -0.032, -0.028));
    this.max.max(new THREE.Vector3(0.036, 0, 0.03));
    this.min.addScalar(-0.004);
    this.max.addScalar(0.004);
  }

  /** O punho da luva e' achatado: um tubo eliptico com a boca reta. */
  private boca(x: number, y: number, z: number): number {
    const d = cone(this.punho, x * 0.86, y, z * 1.16) * 0.88;
    return d;
  }

  distancia(x: number, y: number, z: number): number {
    let palma = 1;
    for (const o of this.palma) palma = funde(palma, medir(o, x, y, z, palma), 0.013);
    if (y < 0.06) {
      palma = funde(palma, this.boca(x, y, z), 0.012);
      // Tira do pulso: um anel mais alto que o tecido, com a quina amaciada.
      const s = Math.min(1, Math.max(0, (TIRA.meia + 0.0012 - Math.abs(y - TIRA.em)) / 0.0024));
      palma -= 0.0017 * s * s * (3 - 2 * s);
    }
    let d = palma;
    for (let i = 0; i < 5; i++) {
      const prox = medir(this.proximais[i]!, x, y, z, d);
      const [a, b] = this.resto[i]!;
      const m = medir(a!, x, y, z, d), t = medir(b!, x, y, z, d);
      // So' o primeiro osso se funde com a palma; ponta encostada nela faz vinco.
      const dedo = funde(funde(palma, prox, i === 4 ? 0.016 : 0.0095), funde(m, t, 0.004), 0.0035);
      d = funde(d, dedo, 0.0022);
    }
    for (const o of this.guarda) d = funde(d, medir(o, x, y, z, d), 0.0016);
    return d;
  }

  /** De que e' feita a luva num ponto da superficie. */
  faixas(p: THREE.Vector3, n: THREE.Vector3): Faixas {
    let px = 0, py = 0, pz = 0, soma = 0;
    const pesar = (o: Osso): void => {
      const w = 1 / (Math.max(0, cone(o, p.x, p.y, p.z)) + 0.0012) ** 3;
      px += o.px * w; py += o.py * w; pz += o.pz * w; soma += w;
    };
    for (const o of this.palma) pesar(o);
    for (const o of this.proximais) pesar(o);
    for (const [a, b] of this.resto) { pesar(a!); pesar(b!); }
    const barriga = (px * n.x + py * n.y + pz * n.z) / soma;
    let g = 1;
    for (const o of this.guarda) g = Math.min(g, cone(o, p.x, p.y, p.z));
    return {
      // Seno vezes o raio do dedo da' a distancia andada na superficie.
      couro: Math.min((barriga - 0.1) * 0.01, p.y - 0.0195),
      protetor: 0.0007 - g,
      tira: TIRA.meia + 0.0004 - Math.abs(p.y - TIRA.em),
    };
  }

  gradiente(p: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 {
    // Quatro medidas nas pontas de um tetraedro, em vez de seis nos eixos.
    const e = 0.0007;
    const a = this.distancia(p.x + e, p.y - e, p.z - e), b = this.distancia(p.x - e, p.y - e, p.z + e);
    const c = this.distancia(p.x - e, p.y + e, p.z - e), d = this.distancia(p.x + e, p.y + e, p.z + e);
    return n.set(a - b - c + d, c + d - a - b, b + d - a - c).normalize();
  }

  /** 1 = aberto, 0 = enterrado num vao. Conta a propria mao e o que ela segura. */
  aberto(p: THREE.Vector3, n: THREE.Vector3): number {
    let fechado = 0;
    for (const [s, w] of [[0.004, 0.34], [0.009, 0.3], [0.018, 0.22], [0.034, 0.14]] as const) {
      const x = p.x + n.x * s, y = p.y + n.y * s, z = p.z + n.z * s;
      let d = this.distancia(x, y, z);
      if (this.preso) d = Math.min(d, cone(this.preso, x, y, z));
      fechado += w * Math.min(1, Math.max(0, 1 - d / s));
    }
    return Math.max(0, 1 - fechado * 1.15);
  }
}

/** Lado da celula, em metros. Menor que isto a mao nao ganha nada na tela. */
const CELULA = 0.003;

/**
 * Redes de superficie: um vertice por celula que o campo atravessa, um quadrado
 * por aresta cortada. Os blocos longe da superficie nem sao medidos.
 */
function malha(campo: Campo): THREE.BufferGeometry {
  const { min, max } = campo, h = CELULA, B = 4;
  const nx = Math.ceil((max.x - min.x) / h / B) * B, ny = Math.ceil((max.y - min.y) / h / B) * B, nz = Math.ceil((max.z - min.z) / h / B) * B;
  const px = nx + 1, py = ny + 1, id = (i: number, j: number, k: number): number => i + px * (j + py * k);
  const grade = new Float32Array(px * py * (nz + 1)).fill(1);
  const folga = h * B * 0.87 + h;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = campo.distancia(min.x + (i + B / 2) * h, min.y + (j + B / 2) * h, min.z + (k + B / 2) * h);
    if (Math.abs(c) > folga) {
      if (c < 0) for (let c2 = k; c2 <= k + B; c2++) for (let b2 = j; b2 <= j + B; b2++) for (let a2 = i; a2 <= i + B; a2++) if (grade[id(a2, b2, c2)] === 1) grade[id(a2, b2, c2)] = -1;
      continue;
    }
    for (let c2 = k; c2 <= k + B; c2++) for (let b2 = j; b2 <= j + B; b2++) for (let a2 = i; a2 <= i + B; a2++) {
      const q = id(a2, b2, c2);
      if (grade[q] === 1 || grade[q] === -1) grade[q] = campo.distancia(min.x + a2 * h, min.y + b2 * h, min.z + c2 * h);
    }
  }

  const dono = new Int32Array(grade.length).fill(-1);
  const pos: number[] = [], idx: number[] = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let dentro = 0;
    for (let c = 0; c < 8; c++) if (grade[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]! < 0) dentro++;
    if (dentro === 0 || dentro === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let c = 0; c < 8; c++) for (const eixo of [1, 2, 4]) {
      if (c & eixo) continue;
      const o = c | eixo;
      const a = grade[id(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]!, b = grade[id(i + (o & 1), j + ((o >> 1) & 1), k + (o >> 2))]!;
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (c & 1) + (eixo === 1 ? t : 0); sy += ((c >> 1) & 1) + (eixo === 2 ? t : 0); sz += (c >> 2) + (eixo === 4 ? t : 0);
      n++;
    }
    dono[id(i, j, k)] = pos.length / 3;
    pos.push(min.x + (i + sx / n) * h, min.y + (j + sy / n) * h, min.z + (k + sz / n) * h);
  }
  const quad = (a: number, b: number, c: number, d: number, vira: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (vira) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz; k++) for (let j = 1; j < ny; j++) for (let i = 1; i < nx; i++) {
    const a = grade[id(i, j, k)]! < 0;
    if (a !== grade[id(i + 1, j, k)]! < 0) quad(dono[id(i, j - 1, k - 1)]!, dono[id(i, j, k - 1)]!, dono[id(i, j, k)]!, dono[id(i, j - 1, k)]!, !a);
    if (a !== grade[id(i, j + 1, k)]! < 0) quad(dono[id(i - 1, j, k - 1)]!, dono[id(i - 1, j, k)]!, dono[id(i, j, k)]!, dono[id(i, j, k - 1)]!, !a);
    if (a !== grade[id(i, j, k + 1)]! < 0) quad(dono[id(i - 1, j - 1, k)]!, dono[id(i, j - 1, k)]!, dono[id(i, j, k)]!, dono[id(i - 1, j, k)]!, !a);
  }

  const total = pos.length / 3;
  const nor = new Float32Array(pos.length), faixas = new Float32Array(total * 4);
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < total; i++) {
    p.fromArray(pos, i * 3);
    // Encosta o vertice na superficie de verdade: sem isto sobra o degrau da grade.
    campo.gradiente(p, n);
    p.addScaledVector(n, -campo.distancia(p.x, p.y, p.z));
    campo.gradiente(p, n);
    p.toArray(pos, i * 3);
    n.toArray(nor, i * 3);
    const f = campo.faixas(p, n);
    faixas.set([f.couro, f.protetor, f.tira, campo.aberto(p, n)], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(idx);
  // Couro, protetor e tira (metros ate' a borda) e o quanto o ponto esta' aberto.
  geo.setAttribute('faixas', new THREE.BufferAttribute(faixas, 4));
  return geo;
}

const prontas = new Map<NomeDaPose, THREE.BufferGeometry>();

/** A malha de uma pose. Sai pronta uma vez e serve pros dois lados. */
export function maoNaPose(nome: NomeDaPose): THREE.BufferGeometry {
  let g = prontas.get(nome);
  if (!g) prontas.set(nome, g = malha(new Campo(POSES[nome])));
  return g;
}

/** Meio do que a mao segura, no espaco dela: e' o ponto que encaixa na arma. */
export function centroDaPegada(nome: NomeDaPose): THREE.Vector3 {
  const p = POSES[nome].preso;
  return p ? new THREE.Vector3((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2, (p[0][2] + p[1][2]) / 2) : new THREE.Vector3(0, 0.08, 0.03);
}

export const NOMES_DAS_POSES = Object.keys(POSES) as NomeDaPose[];

export function descartarMaos(): void {
  for (const g of prontas.values()) g.dispose();
  prontas.clear();
}
