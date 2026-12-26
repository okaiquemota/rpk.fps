import * as THREE from 'three';
import { luzNaMao } from '../world/luz';
import { GLSL_DE_PERTO } from './acabamento';
import { centroDaPegada, maoNaPose, NOMES_DAS_POSES, type NomeDaPose } from './mao';
import type { Ponto } from './pegadas';

/**
 * Os dois bracos da primeira pessoa: luva, manga e a conta que poe cada um no lugar.
 *
 * Quem manda na mao e' a arma: `encaixar` recebe onde a palma fecha e pra onde os
 * dedos apontam, e o antebraco so' liga o pulso ate' um cotovelo fora da tela.
 */
export interface Mao {
  pose: NomeDaPose;
  /** Meio do que a mao segura. */
  em: Ponto;
  /** Do pulso pros nos dos dedos. */
  dedos: Ponto;
  /** Pra onde a palma olha. */
  palma: Ponto;
}

/** Cores do uniforme. A manga acompanha o time; a luva e' a mesma pros dois. */
export interface Uniforme { manga: number; faixa: number }

const LUVA = { tecido: 0x2c3338, couro: 0x9a6a3c, protetor: 0x17191b, tira: 0x23292d } as const;
/** Comprimento da manga, em metros, do pulso ate' passar da borda da tela. */
const MANGA = 0.36;

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _p = new THREE.Vector3();
const _base = new THREE.Matrix4(), _escala = new THREE.Matrix4(), _q = new THREE.Quaternion();

/** Onde o pulso fica pra que a palma feche em `m.em`. O lado esquerdo e' a mao espelhada. */
export function encaixe(m: Mao, tamanho: number, esquerda: boolean, fora: THREE.Matrix4): THREE.Matrix4 {
  _y.fromArray(m.dedos).normalize();
  _z.fromArray(m.palma).addScaledVector(_y, -_p.fromArray(m.palma).dot(_y)).normalize();
  _x.crossVectors(_y, _z);
  _base.makeBasis(_x, _y, _z);
  const c = centroDaPegada(m.pose);
  _p.set(esquerda ? -c.x : c.x, c.y, c.z).multiplyScalar(tamanho).applyMatrix4(_base);
  fora.copy(_base).setPosition(m.em[0] - _p.x, m.em[1] - _p.y, m.em[2] - _p.z);
  return fora.multiply(_escala.makeScale(esquerda ? -tamanho : tamanho, tamanho, tamanho));
}

class Braco {
  readonly mao = new THREE.Group();
  readonly manga: THREE.Mesh;
  private readonly poses = new Map<NomeDaPose, THREE.Mesh>();
  private atual: NomeDaPose | null = null;

  constructor(luva: THREE.Material, pano: THREE.Material, geoManga: THREE.BufferGeometry) {
    this.mao.matrixAutoUpdate = false;
    for (const nome of NOMES_DAS_POSES) {
      const m = new THREE.Mesh(maoNaPose(nome), luva);
      m.visible = false;
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      this.poses.set(nome, m);
      this.mao.add(m);
    }
    this.manga = new THREE.Mesh(geoManga, pano);
    this.manga.matrixAutoUpdate = false;
    this.manga.frustumCulled = false;
    this.manga.castShadow = this.manga.receiveShadow = true;
  }

  pose(nome: NomeDaPose): void {
    if (nome === this.atual) return;
    if (this.atual) this.poses.get(this.atual)!.visible = false;
    this.poses.get(nome)!.visible = true;
    this.atual = nome;
  }

  /** Poe a mao em `m` e estica a manga dali ate' o cotovelo. */
  por(m: THREE.Matrix4, cotovelo: THREE.Vector3): void {
    this.mao.matrix.copy(m);
    this.mao.matrixWorldNeedsUpdate = true;
    // O pulso e' a origem da mao; a manga comeca um dedo antes, debaixo da tira.
    _x.setFromMatrixColumn(m, 0);
    const tamanho = _x.length();
    _p.setFromMatrixPosition(m);
    _y.subVectors(_p, cotovelo).normalize();
    // A mao espelhada devolve o X trocado: a costura da manga fica sempre embaixo.
    if (m.determinant() < 0) _x.negate();
    _z.crossVectors(_x, _y).normalize();
    _x.crossVectors(_y, _z);
    this.manga.matrix.makeBasis(_x, _y, _z).setPosition(_p).multiply(_escala.makeScale(tamanho, tamanho, tamanho));
    this.manga.matrixWorldNeedsUpdate = true;
  }

  aquecer(on: boolean): void {
    for (const [nome, m] of this.poses) m.visible = on || nome === this.atual;
  }
}

export class Bracos {
  readonly grupo = new THREE.Group();
  readonly direito: Braco;
  readonly esquerdo: Braco;
  private readonly luva: THREE.MeshStandardMaterial;
  private readonly pano: THREE.MeshStandardMaterial;
  private readonly geoManga = manga();
  private readonly cores = { uManga: { value: new THREE.Color() }, uFaixa: { value: new THREE.Color() } };

  constructor() {
    this.luva = materialDaLuva();
    this.pano = materialDaManga(this.cores);
    this.direito = new Braco(this.luva, this.pano, this.geoManga);
    this.esquerdo = new Braco(this.luva, this.pano, this.geoManga);
    this.direito.pose('punho');
    this.esquerdo.pose('telha');
    this.grupo.add(this.direito.mao, this.direito.manga, this.esquerdo.mao, this.esquerdo.manga);
  }

  vestir(u: Uniforme): void {
    this.cores.uManga.value.set(u.manga);
    this.cores.uFaixa.value.set(u.faixa);
  }

  aquecer(on: boolean): void {
    this.direito.aquecer(on);
    this.esquerdo.aquecer(on);
  }

  dispose(): void {
    this.luva.dispose();
    this.pano.dispose();
    this.geoManga.dispose();
  }
}

/** Mistura duas posicoes de mao, cada uma com o seu giro. */
export function misturarMaos(a: THREE.Matrix4, b: THREE.Matrix4, k: number, fora: THREE.Matrix4): THREE.Matrix4 {
  a.decompose(_p, _q, _x);
  b.decompose(_y, _q2, _z);
  // Espelhada, a decomposicao poe o sinal no X das duas: a conta segue valendo.
  return fora.compose(_p.lerp(_y, k), _q.slerp(_q2, k), _x.lerp(_z, k));
}
const _q2 = new THREE.Quaternion();

// ------------------------------------------------------------------
// materiais
// ------------------------------------------------------------------

const rgb = (hex: number): string => {
  const c = new THREE.Color(hex);
  return `vec3( ${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)} )`;
};

function materialDaLuva(): THREE.MeshStandardMaterial {
  return luzNaMao(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }), '-luva', (s) => {
    s.vertexShader = `attribute vec4 faixas;\nvarying vec4 vFaixas;\nvarying vec3 vMao;\n${s.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvFaixas = faixas; vMao = position;');
    s.fragmentShader = `
      varying vec4 vFaixas;
      varying vec3 vMao;
      ${GLSL_DE_PERTO}
      ${s.fragmentShader}`
      .replace('#include <color_fragment>', `
      float px = length( fwidth( vMao ) );
      vec3 w = max( fwidth( vFaixas.xyz ) * 0.8, vec3( 1e-5 ) );
      vec3 dentro = smoothstep( -w, w, vFaixas.xyz );
      float vao = vFaixas.w;
      float largo = ruido( vMao * 60.0 ), medio = ruido( vMao * 210.0 ), fino = ruido( vMao * 760.0 );
      // Malha do tecido: um giroide nao precisa de costura nem de coordenada.
      vec3 g = vMao * 2350.0;
      float trama = dot( sin( g ), cos( g.yzx ) ) * 0.33;
      float longe = smoothstep( 0.001, 0.0004, px );
      float couro = dentro.x, protetor = dentro.y * ( 1.0 - dentro.z ), tira = dentro.z;
      vec3 cor = ${rgb(LUVA.tecido)} * ( 0.78 + 0.3 * largo + 0.3 * trama * longe );
      vec3 corCouro = ${rgb(LUVA.couro)} * ( 0.62 + 0.42 * largo + 0.22 * medio );
      // A palma suja onde pega: graxa entra primeiro no meio.
      corCouro = mix( corCouro, corCouro * vec3( 0.3, 0.27, 0.25 ), smoothstep( 0.42, 0.75, largo * 0.55 + medio * 0.45 ) * 0.55 );
      cor = mix( cor, corCouro, couro );
      cor = mix( cor, ${rgb(LUVA.protetor)} * ( 0.8 + 0.5 * largo ), protetor );
      cor = mix( cor, ${rgb(LUVA.tira)} * ( 0.85 + 0.35 * step( 0.5, fract( vMao.x * 420.0 + vMao.z * 420.0 ) ) * longe ), tira );
      // Costura dupla dos dois lados do couro.
      float linha = min( abs( vFaixas.x - 0.0009 ), abs( vFaixas.x + 0.0009 ) );
      float ponto = step( 0.35, fract( ( vMao.x + vMao.y * 1.7 + vMao.z ) * 330.0 ) );
      // Longe da borda o campo achata e deixa de ser distancia: ali nao ha' costura.
      float inclina = length( vec2( dFdx( vFaixas.x ), dFdy( vFaixas.x ) ) ) / max( px, 1e-6 );
      float naBorda = smoothstep( 0.3, 0.55, inclina );
      float fio = ( 1.0 - smoothstep( 0.00018, 0.00042, linha ) ) * ponto * ( 1.0 - max( protetor, tira ) ) * longe * naBorda;
      cor = mix( cor, vec3( 0.42, 0.36, 0.26 ), fio * 0.65 );
      float vinco = ( 1.0 - smoothstep( 0.0, 0.0006, abs( vFaixas.x ) ) ) * naBorda;
      cor *= 1.0 - 0.5 * vinco;
      diffuseColor.rgb = cor;
      float altura = mix( trama * 0.00011, ( medio * 0.7 + fino * 0.3 ) * 0.00022, couro );
      altura = mix( altura, 0.00004 * fino, max( protetor, tira ) ) - vinco * 0.0003 + fio * 0.0002;
      altura += ( smoothstep( -0.0006, 0.0008, vFaixas.y ) + smoothstep( -0.0004, 0.0004, vFaixas.z ) ) * 0.0003;`)
      .replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = mix( 0.93, 0.58 + 0.24 * medio, couro );
      roughnessFactor = mix( roughnessFactor, 0.5 + 0.12 * largo, protetor );
      roughnessFactor = mix( roughnessFactor, 0.8, tira );`)
      .replace('#include <normal_fragment_maps>', 'normal = comRelevo( - vViewPosition, normal, altura * longe, faceDirection );')
      .replace('#include <aomap_fragment>', `
      reflectedLight.indirectDiffuse *= vao;
      reflectedLight.indirectSpecular *= vao;
      reflectedLight.directDiffuse *= mix( 0.55, 1.0, vao );
      reflectedLight.directSpecular *= vao;`);
  });
}

function materialDaManga(cores: Record<string, THREE.IUniform>): THREE.MeshStandardMaterial {
  return luzNaMao(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide }), '-manga', (s) => {
    Object.assign(s.uniforms, cores);
    s.vertexShader = `attribute vec3 pano;\nvarying vec3 vPano;\nvarying vec3 vMao;\n${s.vertexShader}`
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvPano = pano; vMao = position;');
    s.fragmentShader = `
      uniform vec3 uManga, uFaixa;
      varying vec3 vPano, vMao;
      ${GLSL_DE_PERTO}
      ${s.fragmentShader}`
      .replace('#include <color_fragment>', `
      // vPano: volta em metros, comprimento em metros, e o quanto o ponto esta' aberto.
      float px = length( fwidth( vPano.xy ) );
      float longe = smoothstep( 0.0009, 0.0004, px );
      float largo = ruido( vMao * 26.0 ), medio = ruido( vMao * 120.0 );
      vec2 t = vPano.xy;
      float sarja = sin( ( t.x + t.y ) * 2500.0 );
      float punho = smoothstep( 0.0215, 0.0205, t.y );
      float canelado = sin( t.x * 2050.0 );
      float refl = smoothstep( 0.0004, 0.0, abs( t.y - 0.115 ) - 0.0125 );
      float borda = smoothstep( 0.0004, 0.0, abs( t.y - 0.115 ) - 0.0215 ) * ( 1.0 - refl );
      vec3 cor = uManga * ( 0.74 + 0.38 * largo + 0.1 * medio + 0.1 * sarja * longe );
      cor = mix( cor, uManga * 0.5 * ( 0.8 + 0.35 * canelado ), punho );
      cor = mix( cor, uFaixa * ( 0.9 + 0.14 * medio ), borda );
      cor = mix( cor, vec3( 0.5, 0.52, 0.53 ) * ( 0.88 + 0.12 * sin( t.x * 2600.0 ) * sin( t.y * 2600.0 ) * longe ), refl );
      // Costura que corre o braco por baixo, e a barra do punho.
      float costura = 1.0 - smoothstep( 0.0002, 0.0007, min( abs( t.x ), abs( t.y - 0.022 ) ) );
      cor *= 1.0 - 0.45 * costura;
      // Poeira clara no alto das dobras.
      cor = mix( cor, vec3( 0.34, 0.31, 0.27 ), 0.12 * smoothstep( 0.45, 0.85, largo ) * ( 1.0 - refl ) );
      diffuseColor.rgb = cor;
      float altura = ( sarja * 0.00006 * ( 1.0 - max( refl, borda ) ) * ( 1.0 - punho ) + canelado * 0.0004 * punho + medio * 0.0004 ) - costura * 0.0005 + ( refl + borda ) * 0.0003;
      float vao = vPano.z;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.94, 0.42, refl );')
      .replace('#include <normal_fragment_maps>', 'normal = comRelevo( - vViewPosition, normal, altura * longe, faceDirection );')
      .replace('#include <aomap_fragment>', `
      reflectedLight.indirectDiffuse *= vao;
      reflectedLight.indirectSpecular *= vao;
      reflectedLight.directDiffuse *= mix( 0.6, 1.0, vao );`);
  });
}

// ------------------------------------------------------------------
// manga
// ------------------------------------------------------------------

/** Ruido suave que fecha na volta do braco: `n` celulas em torno, `v` corre no comprimento. */
function ruidoNaVolta(volta: number, v: number, n: number, semente: number): number {
  const sorte = (i: number, j: number): number => {
    const x = Math.sin((((i % n) + n) % n) * 127.1 + j * 311.7 + semente * 74.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const u = volta * n, i = Math.floor(u), j = Math.floor(v);
  const s = (t: number): number => t * t * (3 - 2 * t), fu = s(u - i), fv = s(v - j);
  const a = sorte(i, j) + (sorte(i + 1, j) - sorte(i, j)) * fu, b = sorte(i, j + 1) + (sorte(i + 1, j + 1) - sorte(i, j + 1)) * fu;
  return a + (b - a) * fv;
}

/** Tubo de pano do pulso (y = 0.004) pro cotovelo (y negativo), com as dobras em relevo. */
function manga(): THREE.BufferGeometry {
  const voltas = 64, passos = 112;
  const raio = (a: number, t: number): number => {
    const y = t * MANGA, volta = a / (Math.PI * 2) + 0.5;
    const base = 0.0345 + 0.021 * Math.min(1, t * 1.5) + 0.006 * t;
    if (y < 0.021) return base + 0.0012;
    // Pano sobrando dobra em volta do braco: crista larga e redonda, fundo estreito.
    // As dobras se juntam no punho, espalham no meio e nunca dao a volta inteira.
    const torto = y + 0.03 * ruidoNaVolta(volta, y * 9, 2, 1) + 0.012 * Math.sin(a + 0.6);
    const dobra = (v: number): number => Math.min(1, Math.abs(2 * v - 1) * 1.9) ** 0.62;
    const junto = Math.exp(-(((y - 0.04) / 0.036) ** 2)), corrido = Math.min(1, Math.max(0, (y - 0.03) / 0.07));
    const larga = dobra(ruidoNaVolta(volta, torto * 27, 2, 2));
    const fina = dobra(ruidoNaVolta(volta, torto * 66, 3, 3));
    return base + junto * (0.0036 * fina + 0.0024 * larga) + corrido * (0.0068 * larga + 0.0022 * fina) - 0.002 * corrido;
  };
  const pos: number[] = [], pano: number[] = [], idx: number[] = [];
  const v = (a: number, t: number): THREE.Vector3 => {
    const r = raio(a, t);
    // Um pouco achatada, como o antebraco; a costura (a = 0) fica embaixo.
    return new THREE.Vector3(Math.sin(a) * r * 1.04, 0.006 - t * MANGA, -Math.cos(a) * r * 0.9);
  };
  for (let j = 0; j <= passos; j++) for (let i = 0; i <= voltas; i++) {
    const a = (i / voltas) * Math.PI * 2 - Math.PI, t = (j / passos) ** 1.25;
    pos.push(...v(a, t).toArray());
    // Fundo de dobra escuro: compara com a media em volta.
    let media = 0;
    for (const [da, dt] of [[0.2, 0], [-0.2, 0], [0, 0.022], [0, -0.022]] as const) media += raio(a + da, Math.max(0, t + dt)) / 4;
    const fundo = Math.min(1, Math.max(0, (media - raio(a, t)) / 0.0026));
    pano.push(a * 0.04, t * MANGA, (1 - 0.6 * fundo) * (t < 0.01 ? 0.7 : 1));
  }
  const l = voltas + 1;
  for (let j = 0; j < passos; j++) for (let i = 0; i < voltas; i++) {
    const a = j * l + i;
    idx.push(a, a + l, a + 1, a + 1, a + l, a + l + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('pano', new THREE.Float32BufferAttribute(pano, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // A volta fecha: a primeira e a ultima coluna sao o mesmo ponto.
  const n = g.getAttribute('normal');
  for (let j = 0; j <= passos; j++) {
    const a = new THREE.Vector3().fromBufferAttribute(n, j * l).add(new THREE.Vector3().fromBufferAttribute(n, j * l + voltas)).normalize();
    n.setXYZ(j * l, a.x, a.y, a.z);
    n.setXYZ(j * l + voltas, a.x, a.y, a.z);
  }
  return g;
}
