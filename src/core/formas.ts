import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Formas simples com a cor no vertice, pra fundir varias numa malha so'.
 *
 * Tudo sai sem indice: e' o que deixa juntar caixa, cilindro e chanfro na mesma malha.
 */
export function pintar(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  const c = new THREE.Color(hex);
  const n = out.getAttribute('position').count;
  const cor = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) cor.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(cor, 3));
  return out;
}

export function bloco(w: number, h: number, d: number, x: number, y: number, z: number, hex: number): THREE.BufferGeometry {
  return pintar(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
}

/** Tubo ao longo de Z, de `z0` ate' `z1`. */
export function tubo(r: number, z0: number, z1: number, hex: number, lados = 8): THREE.BufferGeometry {
  return pintar(new THREE.CylinderGeometry(r, r, Math.abs(z1 - z0), lados)
    .rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2), hex);
}

/**
 * Caixa de quinas chanfradas em `c`. O que faz uma caixa pequena parecer objeto e nao
 * bloco e' a quina pegar a luz sozinha, e pra isso ela precisa ter uma face.
 */
export function chanfrada(w: number, h: number, d: number, c: number, x: number, y: number, z: number, hex: number): THREE.BufferGeometry {
  const X = w / 2, Y = h / 2, Z = d / 2;
  const pos: number[] = [], nor: number[] = [];
  const n = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  const face = (...p: THREE.Vector3[]): void => {
    n.crossVectors(u.subVectors(p[1]!, p[0]!), v.subVectors(p[2]!, p[0]!)).normalize();
    // A caixa e' convexa e centrada na origem: normal pra dentro e' ordem trocada.
    if (n.dot(p[0]!) < 0) { p.reverse(); n.negate(); }
    for (let i = 1; i + 1 < p.length; i++) for (const q of [p[0]!, p[i]!, p[i + 1]!]) {
      pos.push(q.x, q.y, q.z);
      nor.push(n.x, n.y, n.z);
    }
  };
  const s = [-1, 1] as const;
  const px = (a: number, b: number, e: number): THREE.Vector3 => new THREE.Vector3(a * X, b * (Y - c), e * (Z - c));
  const py = (a: number, b: number, e: number): THREE.Vector3 => new THREE.Vector3(a * (X - c), b * Y, e * (Z - c));
  const pz = (a: number, b: number, e: number): THREE.Vector3 => new THREE.Vector3(a * (X - c), b * (Y - c), e * Z);
  for (const a of s) {
    face(px(a, -1, -1), px(a, 1, -1), px(a, 1, 1), px(a, -1, 1));
    face(py(-1, a, -1), py(1, a, -1), py(1, a, 1), py(-1, a, 1));
    face(pz(-1, -1, a), pz(1, -1, a), pz(1, 1, a), pz(-1, 1, a));
    for (const b of s) {
      face(px(a, b, -1), px(a, b, 1), py(a, b, 1), py(a, b, -1));
      face(py(-1, a, b), py(1, a, b), pz(1, a, b), pz(-1, a, b));
      face(px(a, -1, b), px(a, 1, b), pz(a, 1, b), pz(a, -1, b));
      for (const e of s) face(px(a, b, e), py(a, b, e), pz(a, b, e));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  return pintar(g.translate(x, y, z), hex);
}

/** Funde e descarta as partes. */
export function juntar(partes: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const geo = mergeGeometries(partes as THREE.BufferGeometry[], false)!;
  for (const p of partes) p.dispose();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
