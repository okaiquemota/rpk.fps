import * as THREE from 'three';
import type { WeaponId } from './WeaponDefs';
import type { WeaponModel } from './WeaponModels';
import { encadear, secao, vestir, type Acabado, type Peca } from './acabamento';

/**
 * As armas da mao do jogador, prontas pra se mexer.
 *
 * O `.glb` do pacote e' uma malha parada, mas cada peca dele e' uma ILHA: um grupo
 * de triangulos que nao encosta em mais nada. Separar as ilhas devolve o ferrolho, o
 * pente, a bomba e o gatilho sem abrir editor nenhum. O numero de cada ilha sai em
 * `scratchpad/ilhas.html`; se o arquivo mudar e a contagem nao bater, a arma aparece
 * inteira, so' que com as pecas paradas.
 */
export type NomeDaParte = 'ferrolho' | 'pente' | 'bomba' | 'cao' | 'gatilho' | 'cartucho';

export interface ArmaVestida {
  raiz: THREE.Group;
  partes: Partial<Record<NomeDaParte, THREE.Object3D>>;
}

const ACO: Acabado = { cor: 0x5a5d61, metal: 0.9, aspero: 0.42, tipo: 'metal' };
const ACO_PRETO: Acabado = { cor: 0x3e4043, metal: 0.88, aspero: 0.46, tipo: 'metal' };
const INOX: Acabado = { cor: 0x888a8b, metal: 0.95, aspero: 0.38, tipo: 'metal' };
const LATAO: Acabado = { cor: 0xd0a552, metal: 0.95, aspero: 0.3, tipo: 'metal' };
const COBRE: Acabado = { cor: 0xb8704a, metal: 0.95, aspero: 0.34, tipo: 'metal' };
const PLASTICO: Acabado = { cor: 0x26282a, metal: 0, aspero: 0.56, tipo: 'plastico' };
const BORRACHA: Acabado = { cor: 0x1b1c1d, metal: 0, aspero: 0.8, tipo: 'plastico' };
const NOGUEIRA: Acabado = { cor: 0x8a5632, metal: 0, aspero: 0.4, tipo: 'madeira' };
const NOGUEIRA_ESCURA: Acabado = { cor: 0x6d4226, metal: 0, aspero: 0.46, tipo: 'madeira' };
const VIDRO: Acabado = { cor: 0x0b1018, metal: 0, aspero: 0.05, tipo: 'vidro' };

interface Receita {
  /** Quantas ilhas o arquivo tem. Outra conta e' outro arquivo. */
  ilhas: number;
  /** Acabamento pelo comeco do nome do material. */
  por: Record<string, Acabado>;
  /** Ilhas que fogem da regra do material. */
  fora?: readonly (readonly [readonly number[], Acabado])[];
  partes: Partial<Record<NomeDaParte, readonly number[]>>;
  /** Em torno de que ponto a peca gira. */
  eixo?: Partial<Record<NomeDaParte, readonly [number, number, number]>>;
}

const RECEITAS: Partial<Record<WeaponId, Receita>> = {
  pistol: {
    ilhas: 21, por: { Main: ACO_PRETO, Black: ACO, Grey: INOX },
    fora: [[[10, 11, 12], PLASTICO], [[16, 20], ACO_PRETO], [[18], INOX]],
    partes: { ferrolho: [17, 18, 19], gatilho: [16], cao: [20], pente: [12] },
    eixo: { gatilho: [-0.02, 0.046, -0.006], cao: [-0.02, 0.07, 0.078] },
  },
  deagle: {
    ilhas: 43, por: { Metal: ACO_PRETO, Black: ACO_PRETO, LightMetal: INOX },
    fora: [[[17, 19, 3], BORRACHA], [[0], INOX], [[7, 8, 9, 10, 11, 12, 13, 14], ACO_PRETO]],
    partes: { ferrolho: [4, 7, 8, 9, 10, 11, 12, 13, 14, 30, 40, 41], gatilho: [18], cao: [5], pente: [3, 19] },
    eixo: { gatilho: [-0.02, 0.032, 0.028], cao: [-0.02, 0.06, 0.098] },
  },
  smg: {
    ilhas: 27, por: { DarkMetal: ACO_PRETO, Metal: PLASTICO, Black: BORRACHA, Grey: ACO },
    fora: [[[9, 12], ACO_PRETO], [[14], PLASTICO]],
    partes: { pente: [4, 14], gatilho: [13] },
    eixo: { gatilho: [-0.03, 0.041, -0.1] },
  },
  shotgun: {
    ilhas: 13, por: { Black: BORRACHA, DarkMetal: ACO_PRETO, Metal: ACO, Wood: NOGUEIRA, DarkWood: NOGUEIRA_ESCURA },
    fora: [[[0, 2, 3], ACO_PRETO], [[10], BORRACHA]],
    partes: { bomba: [12], gatilho: [1], cao: [5] },
    eixo: { gatilho: [-0.04, 0.026, -0.034], cao: [-0.04, 0.056, -0.018] },
  },
  sniper: {
    ilhas: 26,
    por: { Black: PLASTICO, DarkMetal: ACO_PRETO, Glass: VIDRO, Green: { cor: 0x5f6647, metal: 0, aspero: 0.62, tipo: 'tinta' }, Grey: ACO },
    fora: [[[2], BORRACHA]],
    partes: { ferrolho: [20], gatilho: [25] },
    eixo: { ferrolho: [-0.0488, 0.05, -0.042], gatilho: [-0.048, 0.018, -0.04] },
  },
};

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Cilindro ao longo de Z, de `z0` a `z1`, com os raios das duas pontas. */
function cano(x: number, y: number, z0: number, z1: number, r0: number, r1 = r0, lados = 20): THREE.BufferGeometry {
  const roda = (r: number, z: number): THREE.Vector3[] => Array.from({ length: lados }, (_, i) => {
    const a = (i / lados) * Math.PI * 2;
    return V(x + Math.cos(a) * r, y + Math.sin(a) * r, z);
  });
  return encadear([roda(r0, z0), roda(r1, z1)]);
}

/** Um pente de pistola: caixa, topo com dois cartuchos e a base. */
function penteReto(base: THREE.Vector3, topo: THREE.Vector3, larg: number, prof: number): Peca[] {
  const eixo = topo.clone().sub(base), alto = eixo.length();
  const em = new THREE.Matrix4().lookAt(base, topo, V(0, 0, 1)).setPosition(base);
  const corpo = [secao(larg, prof, 0.002, 0), secao(larg, prof, 0.002, -alto)];
  const bala = (z: number, y: number): Peca[] => [
    { geo: girada(cano(0, 0, 0.009, -0.004, 0.0046, 0.0046, 12), 0, y, z), ac: LATAO, em },
    { geo: girada(cano(0, 0, -0.004, -0.0125, 0.0043, 0.0016, 12), 0, y, z), ac: COBRE, em },
  ];
  return [{ geo: encadear(corpo), ac: ACO_PRETO, em }, ...bala(-alto - 0.0035, 0.002)];
}

/** Deita um cilindro feito em Z pra que ele aponte pra frente dentro do pente. */
function girada(g: THREE.BufferGeometry, x: number, y: number, z: number): THREE.BufferGeometry {
  return g.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, y, z));
}

/** O que o arquivo nao traz e a recarga mostra. */
const EXTRAS: Partial<Record<WeaponId, () => Partial<Record<NomeDaParte | 'fixo', Peca[]>>>> = {
  pistol: () => ({ pente: penteReto(V(-0.02, -0.07, 0.0665), V(-0.02, 0.036, 0.0395), 0.017, 0.031) }),
  deagle: () => ({ pente: penteReto(V(-0.02, -0.048, 0.089), V(-0.02, 0.026, 0.0665), 0.019, 0.034) }),
  smg: () => ({ pente: penteReto(V(-0.03, 0.03, -0.1505), V(-0.03, 0.05, -0.1505), 0.013, 0.027) }),
  sniper: () => ({
    pente: [
      { geo: encadear([secao(0.0145, 0.052, 0.002, 0), secao(0.0145, 0.056, 0.002, -0.042)]), ac: ACO_PRETO, em: new THREE.Matrix4().lookAt(V(-0.0485, -0.029, -0.112), V(-0.0485, 0.013, -0.112), V(0, 0, 1)).setPosition(-0.0485, -0.029, -0.112) },
      { geo: encadear([secao(0.017, 0.057, 0.003, 0), secao(0.017, 0.057, 0.003, -0.005)]), ac: PLASTICO, em: new THREE.Matrix4().lookAt(V(-0.0485, -0.033, -0.112), V(-0.0485, 0.0, -0.112), V(0, 0, 1)).setPosition(-0.0485, -0.033, -0.112) },
    ],
    ferrolho: [
      { geo: cano(-0.0488, 0.05, 0.012, -0.12, 0.0062), ac: INOX },
      { geo: cano(-0.0488, 0.05, 0.022, 0.012, 0.0052, 0.0082), ac: ACO_PRETO },
      { geo: new THREE.SphereGeometry(0.0072, 14, 10), ac: PLASTICO, em: new THREE.Matrix4().makeTranslation(-0.0165, 0.0365, -0.042) },
    ],
  }),
  shotgun: () => ({
    cartucho: [
      { geo: cano(0, 0, 0.012, -0.022, 0.0072), ac: { cor: 0xa8261c, metal: 0, aspero: 0.45, tipo: 'plastico' } },
      { geo: cano(0, 0, 0.022, 0.012, 0.0079, 0.0076), ac: LATAO },
    ],
  }),
};

/** Separa as pecas soltas de cada malha, na ordem do arquivo e da maior pra menor. */
export function ilhasDe(objeto: THREE.Object3D): { material: string; geo: THREE.BufferGeometry }[] {
  objeto.updateWorldMatrix(true, true);
  const volta = objeto.parent ? objeto.parent.matrixWorld.clone().invert() : new THREE.Matrix4();
  const fora: { material: string; geo: THREE.BufferGeometry }[] = [];
  objeto.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const at = o.geometry.getAttribute('position'), idx = o.geometry.getIndex();
    const pai = Int32Array.from({ length: at.count }, (_, i) => i);
    const acha = (i: number): number => { while (pai[i] !== i) { pai[i] = pai[pai[i]!]!; i = pai[i]!; } return i; };
    const lugar = new Map<string, number>(), v = new THREE.Vector3(), p: THREE.Vector3[] = [];
    const m = volta.clone().multiply(o.matrixWorld);
    for (let i = 0; i < at.count; i++) {
      v.fromBufferAttribute(at, i);
      const k = `${v.x.toFixed(4)},${v.y.toFixed(4)},${v.z.toFixed(4)}`;
      const j = lugar.get(k);
      if (j === undefined) lugar.set(k, i); else pai[acha(i)] = acha(j);
      p.push(v.clone().applyMatrix4(m));
    }
    const ix = (i: number): number => (idx ? idx.getX(i) : i), t = (idx ? idx.count : at.count) / 3;
    for (let i = 0; i < t; i++) {
      const a = acha(ix(i * 3));
      pai[acha(ix(i * 3 + 1))] = a;
      pai[acha(ix(i * 3 + 2))] = a;
    }
    const grupos = new Map<number, number[]>();
    for (let i = 0; i < t; i++) {
      const a = acha(ix(i * 3));
      if (!grupos.has(a)) grupos.set(a, []);
      grupos.get(a)!.push(ix(i * 3), ix(i * 3 + 1), ix(i * 3 + 2));
    }
    const nome = (o.material as THREE.Material).name;
    for (const tris of [...grupos.values()].sort((a, b) => b.length - a.length)) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(tris.flatMap((i) => p[i]!.toArray()), 3));
      fora.push({ material: nome, geo });
    }
  });
  return fora;
}

/** Monta a arma do jogador a partir do modelo. `null` pra quem ja' vem vestido do arquivo. */
export function vestirModelo(id: WeaponId, modelo: WeaponModel, mat: THREE.Material): ArmaVestida | null {
  const r = RECEITAS[id];
  if (!r) return null;
  const ilhas = ilhasDe(modelo.object);
  const confere = ilhas.length === r.ilhas;
  const grupos = new Map<NomeDaParte | 'fixo', Peca[]>();
  const por = (nome: NomeDaParte | 'fixo', p: Peca): void => { grupos.set(nome, [...(grupos.get(nome) ?? []), p]); };
  ilhas.forEach(({ material, geo }, i) => {
    const chave = Object.keys(r.por).filter((k) => material.startsWith(k)).sort((a, b) => b.length - a.length)[0];
    const especial = confere ? r.fora?.find(([l]) => l.includes(i))?.[1] : undefined;
    const parte = confere ? (Object.keys(r.partes) as NomeDaParte[]).find((k) => r.partes[k]!.includes(i)) : undefined;
    por(parte ?? 'fixo', { geo, ac: especial ?? (chave ? r.por[chave]! : ACO_PRETO) });
  });
  for (const [nome, pecas] of Object.entries(EXTRAS[id]?.() ?? {})) for (const p of pecas) por(nome as NomeDaParte | 'fixo', p);

  const raiz = new THREE.Group();
  const partes: ArmaVestida['partes'] = {};
  for (const [nome, pecas] of grupos) {
    const [x, y, z] = nome !== 'fixo' ? r.eixo?.[nome] ?? [0, 0, 0] : [0, 0, 0];
    const tira = new THREE.Matrix4().makeTranslation(-x, -y, -z);
    const m = new THREE.Mesh(vestir(pecas.map((p) => ({ ...p, em: p.em ? tira.clone().multiply(p.em) : tira }))), mat);
    m.position.set(x, y, z);
    m.userData.repouso = m.position.clone();
    m.frustumCulled = false;
    m.castShadow = m.receiveShadow = true;
    raiz.add(m);
    if (nome !== 'fixo') partes[nome] = m;
  }
  return { raiz, partes };
}

// ------------------------------------------------------------------
// faca e granadas
// ------------------------------------------------------------------

function malha(pecas: readonly Peca[], mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(vestir(pecas), mat);
  m.frustumCulled = false;
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Faca de convés: lamina em -Z com o fio pra baixo, cabo com sulcos pros dedos. */
export function facaDeMao(mat: THREE.Material): THREE.Mesh {
  // z, costas, linha do fio, fio, meia espessura.
  const perfil = [
    [-0.012, 0.0125, -0.003, -0.0135, 0.0022], [-0.1, 0.0125, -0.003, -0.0145, 0.0022], [-0.13, 0.0108, -0.0028, -0.0132, 0.0021],
    [-0.152, 0.0052, -0.003, -0.0092, 0.0016], [-0.17, -0.0028, -0.0036, -0.0046, 0.0004],
  ] as const;
  const corpo = perfil.map(([z, c, l, , t]) => [V(t, c, z), V(-t, c, z), V(-t, l, z), V(t, l, z)]);
  const fio = perfil.map(([z, , l, f, t]) => [V(t, l, z), V(-t, l, z), V(-0.00015, f, z), V(0.00015, f, z)]);
  const cabo = ([
    [0.112, 0.021, 0.03, -0.001], [0.106, 0.0235, 0.034, -0.0015], [0.092, 0.0215, 0.028, 0.0005], [0.076, 0.0235, 0.031, -0.0008],
    [0.06, 0.0225, 0.0275, 0.0008], [0.043, 0.0238, 0.031, -0.0008], [0.026, 0.0222, 0.027, 0.0008], [0.01, 0.0232, 0.032, -0.001], [0.002, 0.021, 0.03, 0],
  ] as const).map(([z, l, a, y]) => secao(l, a, 0.0095, z, 0, y, 4));
  return malha([
    { geo: encadear(corpo), ac: { cor: 0x8d9092, metal: 0.95, aspero: 0.36, tipo: 'metal' } },
    { geo: encadear(fio), ac: { cor: 0xe2e2df, metal: 1, aspero: 0.16, tipo: 'metal' } },
    { geo: encadear(cabo), ac: { cor: 0xd8662a, metal: 0, aspero: 0.62, tipo: 'plastico' } },
    { geo: encadear([secao(0.019, 0.05, 0.004, 0.003, 0, -0.003), secao(0.017, 0.048, 0.004, -0.009, 0, -0.003)]), ac: ACO_PRETO },
    { geo: encadear([secao(0.02, 0.029, 0.007, 0.121), secao(0.022, 0.032, 0.008, 0.11)]), ac: ACO_PRETO },
  ], mat);
}

function torno(perfil: readonly (readonly [number, number])[], lados = 26): THREE.BufferGeometry {
  return new THREE.LatheGeometry(perfil.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-5), y)), lados);
}

/** Granada em pe', eixo em Y. A argola sai numa peca so' dela: a outra mao puxa. */
export function granadaDeMao(id: WeaponId, mat: THREE.Material): { corpo: THREE.Mesh; argola: THREE.Mesh } {
  const oliva: Acabado = { cor: 0x5b6440, metal: 0.1, aspero: 0.6, tipo: 'tinta' };
  const zinco: Acabado = { cor: 0x8f9490, metal: 0.8, aspero: 0.42, tipo: 'metal' };
  const pecas: Peca[] = [];
  let topo = 0.037, raio = 0.034;
  if (id === 'he') {
    const p: [number, number][] = [];
    for (let i = 0; i <= 16; i++) {
      const a = -Math.PI / 2 + (i / 16) * Math.PI;
      p.push([Math.cos(a) * 0.034, Math.sin(a) * 0.037]);
    }
    pecas.push({ geo: torno(p), ac: oliva });
    pecas.push({ geo: torno([[0.0338, 0.009], [0.0346, 0.0095], [0.0344, 0.0135], [0.0333, 0.014]]), ac: { cor: 0xe0b32c, metal: 0, aspero: 0.55, tipo: 'tinta' } });
    pecas.push({ geo: torno([[0.0341, -0.0015], [0.035, -0.001], [0.035, 0.001], [0.0341, 0.0015]]), ac: zinco });
  } else {
    raio = id === 'flash' ? 0.0205 : 0.0265;
    const h = id === 'flash' ? 0.047 : 0.05;
    topo = h;
    const casco: Acabado = id === 'flash' ? { cor: 0x6d7377, metal: 0.75, aspero: 0.44, tipo: 'metal' } : { cor: 0x7d8a86, metal: 0.1, aspero: 0.62, tipo: 'tinta' };
    pecas.push({ geo: torno([[0, -h], [raio - 0.003, -h], [raio, -h + 0.003], [raio, h - 0.004], [raio - 0.004, h], [0.008, h]]), ac: casco });
    for (const y of [-h + 0.011, h - 0.012]) pecas.push({ geo: torno([[raio, y - 0.003], [raio + 0.0011, y - 0.002], [raio + 0.0011, y + 0.002], [raio, y + 0.003]]), ac: ACO_PRETO });
    const faixa = id === 'flash' ? 0x2f7fc4 : 0xe6e4da;
    pecas.push({ geo: torno([[raio, -0.007], [raio + 0.0007, -0.006], [raio + 0.0007, 0.009], [raio, 0.01]]), ac: { cor: faixa, metal: 0, aspero: 0.55, tipo: 'tinta' } });
    if (id === 'flash') for (let i = 0; i < 6; i++) for (const y of [-0.021, 0.021]) {
      const a = (i / 6) * Math.PI * 2;
      const em = new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(0, y, raio + 0.0004));
      pecas.push({ geo: cano(0, 0, 0.0004, -0.002, 0.0042, 0.0042, 12), ac: BORRACHA, em });
    }
  }
  // Cabeca: gargalo, corpo da espoleta e a alavanca descendo rente ao casco.
  pecas.push({ geo: torno([[0.0115, topo - 0.003], [0.0115, topo + 0.004], [0.0088, topo + 0.0055], [0.0088, topo + 0.017], [0.007, topo + 0.0185], [0, topo + 0.0185]], 18), ac: zinco });
  const alav = ([[0.002, topo + 0.0205], [0.013, topo + 0.0195], [raio * 0.62 + 0.007, topo + 0.011], [raio + 0.0055, topo - 0.012], [raio + 0.0062, topo - 0.04], [raio + 0.0045, topo - 0.052]] as const);
  pecas.push({
    geo: encadear(alav.map(([z, y], i) => {
      const d = i === 0 ? 0 : 1, n = i === 0 ? [0, 1] : [0.85, 0.5], w = 0.0068 - d * 0.0006;
      return [V(w, y, z), V(-w, y, z), V(-w, y - n[1]! * 0.0016, z - n[0]! * 0.0016), V(w, y - n[1]! * 0.0016, z - n[0]! * 0.0016)];
    })), ac: zinco,
  });
  const argola = malha([
    { geo: new THREE.TorusGeometry(0.0105, 0.0011, 8, 26), ac: INOX, em: new THREE.Matrix4().makeTranslation(0.0215, topo + 0.0065, 0) },
    { geo: cano(0, 0, 0.012, -0.012, 0.0011, 0.0011, 8), ac: INOX, em: new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(0, topo + 0.0115, 0) },
  ], mat);
  return { corpo: malha(pecas, mat), argola };
}
