import * as THREE from 'three';
import { luzNaMao } from '../world/luz';

/**
 * O acabamento das armas de primeira pessoa.
 *
 * Os modelos do pacote sao poucas faces de cor chapada. De perto o que denuncia
 * isso e' a QUINA: a de verdade nunca e' viva, tem um chanfro que pega a luz e e'
 * onde o metal gasta primeiro. `vestir` mede, em cada triangulo, a distancia ate'
 * a quina viva e pra onde olha o chanfro dela; o shader desenha o chanfro, o
 * desgaste, a sujeira do canto e o grao do material sem um triangulo a mais.
 */
export type Tipo = 'metal' | 'plastico' | 'madeira' | 'tinta' | 'vidro';
const TIPOS: readonly Tipo[] = ['metal', 'plastico', 'madeira', 'tinta', 'vidro'];

export interface Acabado {
  /** Cor como se ve', em hexadecimal. */
  cor: number;
  metal: number;
  aspero: number;
  tipo: Tipo;
}

export interface Peca {
  geo: THREE.BufferGeometry;
  ac: Acabado;
  /** Leva a peca pro espaco da arma. */
  em?: THREE.Matrix4;
}

/** Quina mais aberta que isto e' superficie curva: a luz passa lisa por ela. */
const VINCO = Math.cos(40 * Math.PI / 180);
/** Lado da celula da grade do escuro de canto, em metros. */
const GRADE = 0.003;

/** Junta as pecas numa malha so', com tudo que o material de acabamento le'. */
export function vestir(pecas: readonly Peca[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], cor: number[] = [], acab: number[] = [];
  const aresta: number[] = [];
  const bis: number[][] = [[], [], []];
  const c = new THREE.Color();
  for (const { geo, ac, em } of pecas) {
    c.set(ac.cor);
    const { p, w, tris } = soldar(geo, em);
    const nf = tris.map(([a, b, d]) => normalDaFace(p, a!, b!, d!));
    const porVertice = new Map<number, number[]>();
    const porAresta = new Map<number, number[]>();
    const chave = (a: number, b: number): number => (a < b ? a * w + b : b * w + a);
    tris.forEach((t, i) => t.forEach((v, k) => {
      if (!porVertice.has(v)) porVertice.set(v, []);
      porVertice.get(v)!.push(i);
      const e = chave(t[(k + 1) % 3]!, t[(k + 2) % 3]!);
      if (!porAresta.has(e)) porAresta.set(e, []);
      porAresta.get(e)!.push(i);
    }));
    const n = new THREE.Vector3(), meio = new THREE.Vector3(), outro = new THREE.Vector3();
    tris.forEach((t, i) => {
      const area2 = nf[i]!.w;
      // Distancia ate' cada quina viva; a que nao e' quina vai pra longe.
      const alturas = [0, 1, 2].map((k) => {
        const a = p[t[(k + 1) % 3]!]!, b = p[t[(k + 2) % 3]!]!;
        return area2 / Math.max(a.distanceTo(b), 1e-6);
      });
      const quinas = [0, 1, 2].map((k) => {
        const vizinhos = porAresta.get(chave(t[(k + 1) % 3]!, t[(k + 2) % 3]!))!;
        if (vizinhos.length !== 2) return null;
        const j = vizinhos[0] === i ? vizinhos[1]! : vizinhos[0]!;
        const A = nf[i]!.n, B = nf[j]!.n;
        if (A.dot(B) > VINCO || A.dot(B) < -0.98) return null;
        const tj = tris[j]!;
        outro.copy(p[tj[0]!]!).add(p[tj[1]!]!).add(p[tj[2]!]!).divideScalar(3);
        meio.copy(p[t[0]!]!).add(p[t[1]!]!).add(p[t[2]!]!).divideScalar(3);
        const convexa = A.dot(outro.sub(meio)) < 0;
        return { n: A.clone().add(B).normalize(), convexa };
      });
      for (let k = 0; k < 3; k++) {
        const v = t[k]!, q = p[v]!;
        pos.push(q.x, q.y, q.z);
        n.set(0, 0, 0);
        for (const j of porVertice.get(v)!) if (nf[j]!.n.dot(nf[i]!.n) >= VINCO) n.addScaledVector(nf[j]!.n, nf[j]!.w);
        n.normalize();
        nor.push(n.x, n.y, n.z);
        cor.push(c.r, c.g, c.b);
        acab.push(ac.metal, ac.aspero, TIPOS.indexOf(ac.tipo) / 8, 1);
        for (let e = 0; e < 3; e++) {
          const qn = quinas[e];
          aresta.push((e === k ? alturas[e]! : 0) + (qn ? 0 : 1));
          bis[e]!.push(qn?.n.x ?? 0, qn?.n.y ?? 0, qn?.n.z ?? 0, qn ? (qn.convexa ? 1 : -1) : 0);
        }
      }
    });
  }
  escurecerCantos(pos, nor, acab);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3));
  g.setAttribute('acab', new THREE.BufferAttribute(Uint8Array.from(acab, (x) => Math.round(x * 255)), 4, true));
  g.setAttribute('aresta', new THREE.Float32BufferAttribute(aresta, 3));
  bis.forEach((b, i) => g.setAttribute(`bis${i}`, new THREE.BufferAttribute(Int8Array.from(b, (x) => Math.round(x * 127)), 4, true)));
  return g;
}

/** Vertices no mesmo lugar viram um so': e' o que permite saber quem e' vizinho de quem. */
function soldar(geo: THREE.BufferGeometry, em?: THREE.Matrix4): { p: THREE.Vector3[]; w: number; tris: number[][] } {
  const at = geo.getAttribute('position'), idx = geo.getIndex();
  const p: THREE.Vector3[] = [], onde = new Map<string, number>(), novo: number[] = [];
  for (let i = 0; i < at.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(at, i);
    if (em) v.applyMatrix4(em);
    const k = `${Math.round(v.x * 2e4)},${Math.round(v.y * 2e4)},${Math.round(v.z * 2e4)}`;
    let j = onde.get(k);
    if (j === undefined) { j = p.length; onde.set(k, j); p.push(v); }
    novo.push(j);
  }
  const tris: number[][] = [];
  const total = (idx ? idx.count : at.count) / 3;
  // Espelhada, a peca vira do avesso: a ordem dos vertices volta aqui.
  const vira = em ? em.determinant() < 0 : false;
  for (let i = 0; i < total; i++) {
    const [a, b, c] = [0, 1, 2].map((k) => novo[idx ? idx.getX(i * 3 + k) : i * 3 + k]!) as [number, number, number];
    if (a === b || b === c || a === c) continue;
    tris.push(vira ? [a, c, b] : [a, b, c]);
  }
  return { p, w: p.length, tris };
}

const _u = new THREE.Vector3(), _v = new THREE.Vector3();
function normalDaFace(p: readonly THREE.Vector3[], a: number, b: number, c: number): { n: THREE.Vector3; w: number } {
  const n = new THREE.Vector3().crossVectors(_u.subVectors(p[b]!, p[a]!), _v.subVectors(p[c]!, p[a]!));
  const w = n.length();
  return { n: n.divideScalar(w || 1), w };
}

/** Vinte direcoes bem espalhadas numa esfera. */
const RAIOS = Array.from({ length: 28 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 28, r = Math.sqrt(1 - y * y), a = i * 2.399963;
  return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
});

/**
 * Escuro de canto por vertice. A arma vira uma grade de celulas ocupadas, e de
 * cada vertice saem raios curtos: quanto mais batem, menos luz do ceu chega ali.
 */
function escurecerCantos(pos: readonly number[], nor: readonly number[], acab: number[]): void {
  const lo = new THREE.Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate(), a = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 3) { a.fromArray(pos, i); lo.min(a); hi.max(a); }
  lo.addScalar(-GRADE * 2);
  const nx = Math.ceil((hi.x - lo.x) / GRADE) + 3, ny = Math.ceil((hi.y - lo.y) / GRADE) + 3, nz = Math.ceil((hi.z - lo.z) / GRADE) + 3;
  const cheio = new Uint8Array(nx * ny * nz);
  const em = (x: number, y: number, z: number): number => {
    const i = Math.floor((x - lo.x) / GRADE), j = Math.floor((y - lo.y) / GRADE), k = Math.floor((z - lo.z) / GRADE);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + nx * (j + ny * k);
  };
  const b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < pos.length; i += 9) {
    a.fromArray(pos, i); b.fromArray(pos, i + 3); c.fromArray(pos, i + 6);
    const passos = Math.min(120, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (GRADE * 0.7)));
    for (let s = 0; s <= passos; s++) for (let t = 0; t <= passos - s; t++) {
      q.copy(a).multiplyScalar(1 - (s + t) / passos).addScaledVector(b, s / passos).addScaledVector(c, t / passos);
      const k = em(q.x, q.y, q.z);
      if (k >= 0) cheio[k] = 1;
    }
  }
  const n = new THREE.Vector3(), feito = new Map<string, number>();
  for (let i = 0; i < pos.length; i += 3) {
    a.fromArray(pos, i); n.fromArray(nor, i);
    const chave = `${Math.round(a.x * 1e4)},${Math.round(a.y * 1e4)},${Math.round(a.z * 1e4)},${Math.round(n.x * 9)},${Math.round(n.y * 9)},${Math.round(n.z * 9)}`;
    let livre = feito.get(chave);
    if (livre === undefined) {
      let soma = 0, peso = 0;
      for (const r of RAIOS) {
        const cos = r.dot(n);
        if (cos <= 0.08) continue;
        peso += cos;
        // Sai um pouco da propria superficie antes de comecar a contar.
        let luz = 1;
        for (let d = 2.4; d < 13; d++) {
          const k = em(a.x + n.x * GRADE * 0.9 + r.x * d * GRADE, a.y + n.y * GRADE * 0.9 + r.y * d * GRADE, a.z + n.z * GRADE * 0.9 + r.z * d * GRADE);
          if (k < 0) break;
          if (cheio[k]) { luz = (d - 2.4) / 14; break; }
        }
        soma += cos * luz;
      }
      livre = peso ? 0.25 + 0.75 * (soma / peso) : 1;
      feito.set(chave, livre);
    }
    acab[(i / 3) * 4 + 3] = livre;
  }
}

const RUIDO = `
  float sorte( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
  float ruido( vec3 p ) {
    vec3 i = floor( p ), f = fract( p );
    f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( mix( sorte( i ), sorte( i + vec3( 1, 0, 0 ) ), f.x ), mix( sorte( i + vec3( 0, 1, 0 ) ), sorte( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
      mix( mix( sorte( i + vec3( 0, 0, 1 ) ), sorte( i + vec3( 1, 0, 1 ) ), f.x ), mix( sorte( i + vec3( 0, 1, 1 ) ), sorte( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
  }`;

/** Inclina a normal pela variacao de uma altura na tela. A altura vem em metros. */
const RELEVO = `
  vec3 comRelevo( vec3 pos, vec3 n, float h, float lado ) {
    vec3 sx = normalize( dFdx( pos ) ), sy = normalize( dFdy( pos ) );
    float px = max( length( dFdx( pos ) ), 1e-6 ), py = max( length( dFdy( pos ) ), 1e-6 );
    vec3 r1 = cross( sy, n ), r2 = cross( n, sx );
    float det = dot( sx, r1 ) * lado;
    vec3 g = sign( det ) * ( dFdx( h ) / px * r1 + dFdy( h ) / py * r2 );
    return normalize( abs( det ) * n - g );
  }`;

export const GLSL_DE_PERTO = RUIDO + RELEVO;

/** O material de todas as armas vestidas: um programa so'. */
export function materialDeArma(): THREE.MeshStandardMaterial {
  return luzNaMao(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 }), '-arma', (s) => {
    s.vertexShader = `
      attribute vec4 acab, bis0, bis1, bis2;
      attribute vec3 aresta;
      varying vec4 vAcab, vB0, vB1, vB2;
      varying vec3 vAresta, vPeca;
      ${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      vAcab = acab; vAresta = aresta; vPeca = position;
      vB0 = vec4( normalMatrix * bis0.xyz, bis0.w );
      vB1 = vec4( normalMatrix * bis1.xyz, bis1.w );
      vB2 = vec4( normalMatrix * bis2.xyz, bis2.w );`);
    s.fragmentShader = `
      varying vec4 vAcab, vB0, vB1, vB2;
      varying vec3 vAresta, vPeca;
      ${GLSL_DE_PERTO}
      ${s.fragmentShader}`
      .replace('#include <color_fragment>', `#include <color_fragment>
      float px = length( fwidth( vPeca ) );
      float tipo = floor( vAcab.z * 8.0 + 0.5 );
      float fino = ruido( vPeca * 620.0 ), medio = ruido( vPeca * vec3( 190.0, 190.0, 120.0 ) ), largo = ruido( vPeca * 46.0 );
      vec3 lado = vec3( vB0.w, vB1.w, vB2.w );
      // Chanfro de um milimetro, nunca mais fino que um pixel e pouco.
      vec3 chanfro = abs( lado ) * ( 1.0 - smoothstep( vec3( 0.0 ), vec3( max( 0.0011, px * 1.4 ) ), vAresta ) );
      vec3 canto = max( -lado, 0.0 ) * ( 1.0 - smoothstep( vec3( 0.0 ), vec3( 0.0055 ), vAresta ) );
      float vao = vAcab.w * ( 1.0 - 0.5 * max( canto.x, max( canto.y, canto.z ) ) );
      float borda = min( vAresta.x + step( lado.x, 0.0 ), min( vAresta.y + step( lado.y, 0.0 ), vAresta.z + step( lado.z, 0.0 ) ) );
      float gasto = ( 1.0 - smoothstep( 0.0001, 0.0002 + 0.0024 * largo * medio + px * 0.35, borda ) ) * smoothstep( 0.42, 0.78, largo * 0.8 + 0.4 * medio );
      float aspero = vAcab.y, metal = vAcab.x;
      float altura = 0.0;
      if ( tipo < 0.5 ) {
        float risco = ruido( vPeca * vec3( 950.0, 950.0, 42.0 ) );
        aspero += ( medio - 0.5 ) * 0.16 + ( risco - 0.5 ) * 0.1;
        diffuseColor.rgb *= 0.86 + 0.28 * largo;
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.35, 0.33 ), gasto * 0.6 );
        aspero = mix( aspero, 0.34, gasto );
      } else if ( tipo < 1.5 ) {
        altura = fino * 0.00009;
        aspero += ( medio - 0.5 ) * 0.14;
        diffuseColor.rgb *= 0.88 + 0.24 * largo;
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 2.1 + 0.012, gasto * 0.55 );
      } else if ( tipo < 2.5 ) {
        float onda = ruido( vPeca * vec3( 38.0, 38.0, 9.0 ) );
        float veio = ruido( vec3( vPeca.xy * 210.0 + onda * 5.0, vPeca.z * 11.0 ) );
        float poro = ruido( vec3( vPeca.xy * 1100.0, vPeca.z * 48.0 ) );
        diffuseColor.rgb *= mix( 0.42, 1.3, smoothstep( 0.2, 0.85, veio ) ) * ( 0.82 + 0.3 * poro );
        altura = poro * 0.00007;
        aspero += ( 0.5 - veio ) * 0.16;
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * 1.7 + 0.02, gasto * 0.6 );
      } else if ( tipo < 3.5 ) {
        altura = fino * 0.00006;
        diffuseColor.rgb *= 0.84 + 0.32 * largo;
        aspero += ( medio - 0.5 ) * 0.12;
        float falha = max( gasto, smoothstep( 0.8, 0.86, largo * 0.72 + fino * 0.36 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.2, 0.2, 0.19 ), falha * 0.7 );
        metal = mix( metal, 0.8, falha * 0.7 );
        aspero = mix( aspero, 0.42, falha );
      }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( aspero, 0.04, 1.0 );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_maps>', `
      normal = normalize( normal + chanfro.x * ( vB0.xyz - normal ) + chanfro.y * ( vB1.xyz - normal ) + chanfro.z * ( vB2.xyz - normal ) );
      normal = comRelevo( - vViewPosition, normal, altura * smoothstep( 0.0016, 0.0005, px ), faceDirection );`)
      .replace('#include <aomap_fragment>', `
      reflectedLight.indirectDiffuse *= vao;
      reflectedLight.indirectSpecular *= mix( vao, 1.0, 0.25 );
      reflectedLight.directSpecular *= mix( 0.35, 1.0, vao );`);
  });
}

// ------------------------------------------------------------------
// formas feitas a mao
// ------------------------------------------------------------------

/** Liga uma secao na outra e fecha as pontas. Toda secao tem a mesma contagem de pontos. */
export function encadear(secoes: readonly (readonly THREE.Vector3[])[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => { pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); };
  const n = secoes[0]!.length;
  for (let s = 0; s + 1 < secoes.length; s++) for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, A = secoes[s]!, B = secoes[s + 1]!;
    tri(A[i]!, B[i]!, B[j]!);
    tri(A[i]!, B[j]!, A[j]!);
  }
  const tampa = (S: readonly THREE.Vector3[], fim: boolean): void => {
    for (let i = 1; i + 1 < n; i++) if (fim) tri(S[0]!, S[i + 1]!, S[i]!); else tri(S[0]!, S[i]!, S[i + 1]!);
  };
  tampa(secoes[0]!, false);
  tampa(secoes[secoes.length - 1]!, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}

/** Retangulo de cantos redondos, no plano XY, na profundidade `z`. */
export function secao(larg: number, alto: number, raio: number, z: number, x = 0, y = 0, passos = 3): THREE.Vector3[] {
  const r = Math.min(raio, larg / 2, alto / 2), fora: THREE.Vector3[] = [];
  for (const [sx, sy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]] as const) for (let k = 0; k <= passos; k++) {
    const a = (a0 + k / passos) * Math.PI / 2;
    fora.push(new THREE.Vector3(x + sx * (larg / 2 - r) + Math.cos(a) * r, y + sy * (alto / 2 - r) + Math.sin(a) * r, z));
  }
  return fora;
}
