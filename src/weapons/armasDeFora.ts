import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from './WeaponDefs';
import type { WeaponModel } from './WeaponModels';
import { PEGADAS } from './pegadas';

/**
 * A arma vista de FORA: na mao dos bonecos, caida no chao, no item da arena.
 *
 * Sai do mesmo `.glb` que o jogador tem na mao, fundido numa malha so' por
 * arma. Sem o arquivo, a arma vira uma caixa com o comprimento certo — que e' o
 * que ela sempre foi aqui: a silhueta dizendo "fuzil" ou "pistola" de longe.
 *
 * O espaco dela tem a origem no PUNHO e o cano em -Z: quem segura poe a origem
 * na palma, e a mao de apoio vai ate' `telha`.
 */
export interface ArmaDeFora {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
  /** Mao de apoio e boca do cano, no espaco da arma. */
  telha: THREE.Vector3;
  boca: THREE.Vector3;
  /** Quanto o punho deita pra tras, em radianos. */
  inclinaPunho: number;
}

/**
 * Comprimento da arma no mundo, em metros. O modelo do jogador e' encolhido pra
 * caber perto do olho; no boneco ela volta ao tamanho de uma arma.
 */
const COMPRIMENTO: Partial<Record<WeaponId, number>> = {
  rifle: 0.84, smg: 0.6, shotgun: 0.9, sniper: 1.08, pistol: 0.23, deagle: 0.28, knife: 0.3,
};

/** O que os inimigos corpo a corpo carregam: nao e' arma do jogador, so' aparencia. */
export type Aderecos = 'cano' | 'facao' | 'marreta';

let prontas: Map<WeaponId | Aderecos, ArmaDeFora> | null = null;
let matCor: THREE.MeshStandardMaterial | null = null;
let matFuzil: THREE.MeshStandardMaterial | null = null;

/** Chamar antes de nascer o primeiro boneco (o `Game` faz isso). */
export function prepararArmasDeFora(modelos: ReadonlyMap<WeaponId, WeaponModel>): void {
  descartarArmasDeFora();
  // Cor por vertice: as cinco armas sem textura dividem um material so'.
  matCor = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.45 });
  prontas = new Map();
  for (const id of WEAPON_ORDER) {
    const modelo = modelos.get(id);
    prontas.set(id, (modelo && doModelo(id, modelo)) ?? deCaixas(id));
  }
  for (const id of ['cano', 'facao', 'marreta'] as const) prontas.set(id, adereco(id));
}

export function armaDeFora(id: WeaponId | Aderecos): ArmaDeFora {
  if (!prontas) prepararArmasDeFora(new Map());
  return prontas!.get(id)!;
}

export function descartarArmasDeFora(): void {
  for (const a of prontas?.values() ?? []) a.geo.dispose();
  matCor?.dispose();
  matFuzil?.dispose();
  prontas = null;
  matCor = null;
  matFuzil = null;
}

// ---------------------------------------------------------------------------
// do .glb
// ---------------------------------------------------------------------------

function doModelo(id: WeaponId, modelo: WeaponModel): ArmaDeFora | null {
  const pega = PEGADAS[id];
  const alvo = COMPRIMENTO[id];
  if (!pega || !alvo) return null;

  // A pose do arquivo com esqueleto e' a da animacao parada, ja' sem o pente
  // avulso (o `prepare` do WeaponModels deixou assim).
  const raiz = modelo.object;
  raiz.updateMatrixWorld(true);
  const pecas: THREE.BufferGeometry[] = [];
  let textura: THREE.MeshStandardMaterial | null = null;
  raiz.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.map) textura = mat;
    pecas.push(assar(m, mat));
  });
  if (pecas.length === 0) return null;
  const junta = mergeGeometries(pecas, false);
  for (const p of pecas) p.dispose();
  if (!junta) return null;

  junta.computeBoundingBox();
  const caixa = junta.boundingBox!;
  const k = alvo / (caixa.max.z - caixa.min.z);
  junta.translate(-pega.punho[0], -pega.punho[1], -pega.punho[2]);
  junta.scale(k, k, k);
  junta.computeBoundingSphere();

  let mat: THREE.Material = matCor!;
  if (textura) {
    // Copia, e nao o mesmo objeto: o do jogador e' desenhado COM esqueleto, e um
    // material nos dois jeitos troca de programa a cada quadro.
    const t = textura as THREE.MeshStandardMaterial;
    matFuzil = new THREE.MeshStandardMaterial({
      map: t.map, roughnessMap: t.roughnessMap, metalnessMap: t.metalnessMap,
      roughness: t.roughness, metalness: t.metalness,
    });
    mat = matFuzil;
  }
  const levar = (p: readonly [number, number, number] | THREE.Vector3): THREE.Vector3 => {
    const v = p instanceof THREE.Vector3 ? p.clone() : new THREE.Vector3(...p);
    return v.sub(new THREE.Vector3(...pega.punho)).multiplyScalar(k);
  };
  return { geo: junta, mat, telha: levar(pega.telha), boca: levar(modelo.muzzle), inclinaPunho: pega.inclina };
}

/** A malha no espaco do rig, com a pose do esqueleto aplicada e a cor nos vertices. */
function assar(malha: THREE.Mesh, mat: THREE.MeshStandardMaterial): THREE.BufferGeometry {
  const g = malha.geometry;
  const P = g.getAttribute('position');
  const N = g.getAttribute('normal');
  const U = g.getAttribute('uv');
  const n = P.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const cor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const pele = malha instanceof THREE.SkinnedMesh ? malha : null;
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i);
    // A normal vai como um segundo ponto, colado no primeiro: assim ela passa
    // pelas mesmas matrizes de osso sem precisar da conta delas aqui.
    w.fromBufferAttribute(N, i).multiplyScalar(1e-3).add(v);
    if (pele) { pele.applyBoneTransform(i, v); pele.applyBoneTransform(i, w); }
    v.applyMatrix4(malha.matrixWorld);
    w.applyMatrix4(malha.matrixWorld).sub(v).normalize();
    pos.set([v.x, v.y, v.z], i * 3);
    nor.set([w.x, w.y, w.z], i * 3);
    cor.set([mat.color.r, mat.color.g, mat.color.b], i * 3);
    if (U) uv.set([U.getX(i), U.getY(i)], i * 2);
  }
  // Triangulo colapsado e' peca escondida (o pente avulso): fica de fora.
  const fonte = g.index;
  const total = fonte ? fonte.count : n;
  const idx: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < total; i += 3) {
    const t = [0, 1, 2].map((e) => (fonte ? fonte.getX(i + e) : i + e)) as [number, number, number];
    a.fromArray(pos, t[0] * 3); b.fromArray(pos, t[1] * 3); c.fromArray(pos, t[2] * 3);
    if (b.sub(a).cross(c.sub(a)).lengthSq() > 1e-16) idx.push(...t);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(cor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}

// ---------------------------------------------------------------------------
// desenhadas aqui
// ---------------------------------------------------------------------------

function pintar(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

const bloco = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number): THREE.BufferGeometry =>
  pintar(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);

const CORPO_DA_GRANADA: Partial<Record<WeaponId, [number, number]>> = {
  he: [0x4c5a36, 0xc9a227], flash: [0x8d959c, 0x2f6fb4], smoke: [0x555d58, 0xd9dcd6],
};

function deCaixas(id: WeaponId): ArmaDeFora {
  const partes: THREE.BufferGeometry[] = [];
  const def = WEAPON_DEFS[id];
  const len = COMPRIMENTO[id] ?? 0.1;
  let inclinaPunho = 0.2;
  const boca = new THREE.Vector3(0, 0.06, 0.13 - len);
  const telha = new THREE.Vector3(0, 0.01, 0.13 - len * 0.42);
  if (def.kind === 'grenade') {
    const [corpo, faixa] = CORPO_DA_GRANADA[id] ?? [0x555555, 0x999999];
    partes.push(
      pintar(new THREE.CylinderGeometry(0.034, 0.034, 0.1, 10), corpo),
      pintar(new THREE.CylinderGeometry(0.0355, 0.0355, 0.018, 10).translate(0, 0.022, 0), faixa),
      pintar(new THREE.CylinderGeometry(0.014, 0.02, 0.026, 8).translate(0, 0.063, 0), 0x2a2c2e),
      bloco(0.012, 0.075, 0.01, 0.032, 0.035, 0, 0x9a9d9f),
    );
    boca.set(0, 0, -0.05);
  } else if (def.kind === 'melee') {
    partes.push(
      bloco(0.026, 0.034, 0.12, 0, 0, 0.01, 0x24211d),
      bloco(0.03, 0.062, 0.012, 0, 0, -0.056, 0x5c6266),
      bloco(0.007, 0.036, 0.16, 0, 0.004, -0.14, 0xb9c0c5),
      bloco(0.006, 0.02, 0.04, 0, 0.01, -0.235, 0xb9c0c5),
    );
    boca.set(0, 0, -0.25);
    // Faca em punho de martelo: o cabo corre pelo punho fechado.
    inclinaPunho = Math.PI / 2;
  } else {
    partes.push(
      bloco(0.05, 0.075, len * 0.62, 0, 0.06, 0.13 - len * 0.36, 0x25282b),
      bloco(0.026, 0.026, len * 0.4, 0, 0.066, 0.13 - len * 0.8, 0x1a1c1e),
      bloco(0.034, 0.1, 0.045, 0, 0, 0.01, 0x1a1c1e),
    );
    if (len > 0.4) partes.push(bloco(0.034, 0.15, 0.06, 0, -0.03, -0.14, 0x1a1c1e));
  }
  return { geo: juntar(partes), mat: matCor!, telha, boca, inclinaPunho };
}

function juntar(partes: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geo = mergeGeometries(partes, false)!;
  for (const p of partes) p.dispose();
  geo.computeBoundingSphere();
  return geo;
}

/** Tubo ao longo de Z, de `z0` ate' `z1`. */
const tubo = (r: number, z0: number, z1: number, hex: number, lados = 8): THREE.BufferGeometry =>
  pintar(new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), lados)
    .rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2), hex);

function adereco(id: Aderecos): ArmaDeFora {
  const partes: THREE.BufferGeometry[] = [];
  let ponta = -0.5;
  if (id === 'cano') {
    // Cano de vapor arrancado, com o flange na ponta.
    ponta = -0.62;
    partes.push(
      tubo(0.019, 0.12, -0.56, 0x7d8587), tubo(0.024, 0.13, 0.02, 0x3a2a22),
      tubo(0.034, -0.52, -0.62, 0x6e4a35, 6), tubo(0.052, -0.585, -0.605, 0x565d60, 6),
    );
  } else if (id === 'facao') {
    ponta = -0.52;
    partes.push(
      bloco(0.028, 0.036, 0.13, 0, 0, 0.01, 0x2b211a), bloco(0.03, 0.05, 0.012, 0, 0, -0.06, 0x4a4f52),
      bloco(0.006, 0.052, 0.36, 0, -0.004, -0.245, 0x9aa3a7), bloco(0.005, 0.036, 0.09, 0, 0.004, -0.465, 0x9aa3a7),
      bloco(0.0075, 0.008, 0.44, 0, 0.024, -0.285, 0x3f4649),
    );
  } else {
    // Marreta de estaleiro: cabo longo de madeira, cabeca de aco com a faixa gasta.
    ponta = -0.86;
    partes.push(
      tubo(0.021, 0.16, -0.8, 0x7a5a36), tubo(0.025, 0.17, 0.02, 0x2a2521),
      bloco(0.13, 0.3, 0.13, 0, 0, -0.8, 0x4b5256), bloco(0.136, 0.05, 0.136, 0, 0.1, -0.8, 0xc9a227),
      bloco(0.136, 0.05, 0.136, 0, -0.1, -0.8, 0xc9a227),
    );
  }
  return {
    geo: juntar(partes), mat: matCor!, inclinaPunho: Math.PI / 2,
    telha: new THREE.Vector3(0, 0, -0.3), boca: new THREE.Vector3(0, 0, ponta),
  };
}
