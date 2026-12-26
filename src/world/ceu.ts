import * as THREE from 'three';
import type { Forno } from './forno';
import { SUN_DIR } from './luz';
import { sorteador } from './Obra';
import { RUIDOS } from './receitas';

/**
 * O fundo do jogo: ceu com nuvem, mar e morro.
 *
 * O ceu inteiro e' pintado UMA vez, numa panoramica, na tela de carregamento. As
 * nuvens tem volume de verdade (o raio atravessa a camada e mede quanto sol chega
 * em cada ponto), o que por quadro seria caro demais; pintadas, custam a leitura
 * de uma textura. O mar reflete essa mesma panoramica, e a nevoa tem a cor do
 * horizonte dela: por isso a linha do mar some no ceu em vez de cortar.
 */

/** Altura da agua. */
export const MAR = -1.7;

/** Cor do ar ao longe, linear. A nevoa da cena usa a mesma. */
export const BRUMA = new THREE.Color(0.62, 0.7, 0.73);

const ESFERA = /* glsl */`
  vec2 panoramica(vec3 d) {
    return vec2(atan(d.z, d.x) * 0.1591549 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.3183099 + 0.5);
  }`;

const pintura = (passos: number, sol: number, oitavas: number): string => /* glsl */`
  ${RUIDOS}
  varying vec2 vUv;
  uniform vec3 uSol, uBruma;
  const vec2 P = vec2(1024.0);
  const float BASE = 1.0, GROSSO = 0.62;

  float forma(vec2 p) {
    p += (vec2(ruido(p * 0.8 + 31.0, P), ruido(p * 0.8 + 77.0, P)) - 0.5) * 0.9;
    float s = 0.0, a = 0.5;
    for (int i = 0; i < ${oitavas}; i++) { s += a * ruido(p, P); p = p * 2.03 + 19.7; a *= 0.5; }
    return s;
  }
  // q.y vai de 0 (base chata) a 1 (topo do mais alto).
  float densidade(vec3 q) {
    float coluna = smoothstep(0.5, 0.78, forma(q.xz * 0.95 + 87.0));
    float d = coluna * 1.15 - q.y;
    d -= (ruido(q.xz * 8.0 + q.y * 6.0, P) - 0.35) * 0.34 * (0.35 + q.y);
    d -= (ruido(q.xz * 19.0 - q.y * 11.0, P) - 0.4) * 0.16;
    return clamp(d * 5.0, 0.0, 1.0) * smoothstep(0.0, 0.1, q.y) * step(0.001, coluna);
  }
  void main() {
    float f = (vUv.x - 0.5) * 6.2831853, t = (vUv.y - 0.5) * 3.14159265;
    vec3 d = vec3(cos(t) * cos(f), sin(t), cos(t) * sin(f));
    float h = max(d.y, 0.0), s = max(dot(d, uSol), 0.0);

    vec3 c = mix(uBruma, vec3(0.3, 0.5, 0.74), 1.0 - exp(-7.0 * h));
    c = mix(c, vec3(0.085, 0.22, 0.5), 1.0 - exp(-1.7 * h));
    // Perto do sol o ar clareia e esquenta.
    c += vec3(0.5, 0.4, 0.26) * (pow(s, 6.0) * 0.35 + pow(s, 48.0) * 0.6);
    c = mix(c, vec3(0.24, 0.25, 0.24), smoothstep(0.0, 0.3, -d.y));

    // Cirro la' no alto: um risco fino, sem volume.
    if (d.y > 0.02) {
      vec2 p = d.xz / (d.y + 0.12);
      float ci = ruido(p * vec2(1.1, 3.4) + ruido(p * 2.0 + 5.0, P) * 1.4 + 200.0, P) * ruido(p * vec2(5.0, 16.0) + 300.0, P);
      c = mix(c, vec3(0.86, 0.9, 0.94), smoothstep(0.2, 0.75, ci) * 0.42 * smoothstep(0.02, 0.3, d.y));
    }

    float livre = 1.0;
    if (d.y > 0.035) {
      vec3 luz = vec3(0.0);
      float t0 = BASE / d.y, passo = GROSSO / d.y / float(${passos});
      float k = min(passo, 0.35) * 13.0;
      t0 += passo * sorteio(floor(vUv * 4096.0));
      for (int i = 0; i < ${passos}; i++) {
        vec3 p = d * (t0 + passo * float(i));
        vec3 q = vec3(p.x, (p.y - BASE) / GROSSO, p.z);
        float a = densidade(q);
        if (a < 0.004) continue;
        float tapa = 0.0;
        for (int j = 1; j <= ${sol}; j++) {
          vec3 e = p + uSol * 0.085 * float(j) * float(j) * 0.7;
          float y = (e.y - BASE) / GROSSO;
          if (y > 1.0) break;
          tapa += densidade(vec3(e.x, y, e.z)) * float(j);
        }
        float direto = exp(-tapa * 1.15) * 0.8 + exp(-tapa * 0.3) * 0.2;
        vec3 l = vec3(1.42, 1.32, 1.16) * direto * (0.72 + 1.1 * pow(s, 5.0))
               + mix(vec3(0.27, 0.33, 0.41), vec3(0.5, 0.58, 0.68), q.y);
        float some = 1.0 - exp(-a * k);
        luz += l * some * livre;
        livre *= 1.0 - some;
        if (livre < 0.02) break;
      }
      // Ao longe a nuvem some no ar, como o resto.
      float ar = exp(-(t0 - BASE) * 0.085);
      c = mix(c, luz + c * livre, ar);
      livre = mix(1.0, livre, ar);
    }
    gl_FragColor = vec4(c, livre);
  }`;

/** Ondas de varias direcoes que emendam na borda; guarda a inclinacao. */
const ONDAS = /* glsl */`
  ${RUIDOS}
  varying vec2 vUv;
  float mar(vec2 uv) {
    float s = 0.0;
    vec2 torto = vec2(nuvem(uv, 5.0, 3), nuvem(uv + 0.37, 5.0, 3)) - 0.5;
    for (int i = 0; i < 26; i++) {
      float a = 0.7 + (sorteio(vec2(float(i), 3.0)) - 0.5) * 2.5, n = 3.0 + float(i) * 1.25;
      vec2 k = floor(vec2(cos(a), sin(a)) * n + 0.5);
      float f = 6.2831853 * (dot(k, uv + torto * 0.11) + sorteio(vec2(float(i), 9.0)));
      s += (1.0 - abs(sin(f * 0.5 + 1.0))) * 1.7 / (length(k) + 2.0);
    }
    return s;
  }
  void main() {
    const float e = 1.0 / 512.0;
    float c = mar(vUv);
    vec2 g = vec2(mar(vUv + vec2(e, 0.0)) - c, mar(vUv + vec2(0.0, e)) - c) / e;
    gl_FragColor = vec4(clamp(g * 0.035 + 0.5, 0.0, 1.0), c * 0.25, 1.0);
  }`;

export class Ceu {
  readonly group = new THREE.Group();
  /** So' a esfera: e' dela que sai o environment map. */
  readonly esfera: THREE.Mesh;
  /** Mar e morros, que o mapa fechado nao precisa desenhar. */
  readonly longe = new THREE.Group();
  private readonly tempo = { value: 0 };
  private readonly disco = { value: 1 };
  private readonly lixo: { dispose(): void }[] = [];

  constructor(forno: Forno, caprichado: boolean) {
    const largo = caprichado ? 2048 : 1024;
    const ceu = forno.pintar(pintura(caprichado ? 30 : 12, caprichado ? 5 : 3, caprichado ? 7 : 5), largo, largo / 2, {
      type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping,
    }, { uSol: { value: SUN_DIR }, uBruma: { value: BRUMA } });
    const ondas = forno.pintar(ONDAS, 512, 512, {
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8,
    });
    this.lixo.push(ceu, ondas);

    const geo = new THREE.SphereGeometry(10, 48, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { tCeu: { value: ceu.texture }, uSol: { value: SUN_DIR }, uDisco: this.disco },
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main() {
          vDir = position;
          // Sempre no fundo do fundo, sem depender do alcance da camera.
          gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
          gl_Position.z = gl_Position.w * 0.999999;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tCeu;
        uniform vec3 uSol;
        uniform float uDisco;
        varying vec3 vDir;
        ${ESFERA}
        void main() {
          vec3 d = normalize(vDir);
          vec4 c = texture2D(tCeu, panoramica(d));
          float s = dot(d, uSol);
          c.rgb += vec3(1.0, 0.9, 0.72) * uDisco * c.a * (smoothstep(0.99955, 0.99985, s) * 26.0 + pow(max(s, 0.0), 700.0) * 1.6);
          gl_FragColor = vec4(c.rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.esfera = new THREE.Mesh(geo, mat);
    this.esfera.frustumCulled = false;
    // Por ultimo entre os opacos: so' pinta onde sobrou ceu.
    this.esfera.renderOrder = 10;
    this.group.add(this.esfera);
    this.lixo.push(geo, mat);

    this.fazerMar(ceu.texture, ondas.texture);
    this.fazerMorros();
    this.group.add(this.longe);
  }

  private fazerMar(tCeu: THREE.Texture, tOndas: THREE.Texture): void {
    const geo = new THREE.CircleGeometry(380, 64);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      fog: false,
      uniforms: { tCeu: { value: tCeu }, tOndas: { value: tOndas }, uSol: { value: SUN_DIR }, uTempo: this.tempo },
      vertexShader: /* glsl */`
        varying vec3 vMundo;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vMundo = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tCeu, tOndas;
        uniform vec3 uSol;
        uniform float uTempo;
        varying vec3 vMundo;
        ${ESFERA}
        void main() {
          vec3 v = cameraPosition - vMundo;
          float longe = length(v);
          v /= longe;
          vec2 p = vMundo.xz;
          vec3 a = texture2D(tOndas, p * 0.021 + uTempo * vec2(0.006, 0.0045)).xyz;
          vec3 b = texture2D(tOndas, p.yx * 0.057 - uTempo * vec2(0.011, -0.007)).xyz;
          vec3 c = texture2D(tOndas, p * 0.19 + uTempo * vec2(-0.017, 0.021)).xyz;
          vec2 g = (a.xy - 0.5) * 0.75 + (b.xy - 0.5) * 0.8 + (c.xy - 0.5) * 0.5;
          float calmo = 1.0 / (1.0 + longe * 0.011);
          vec3 n = normalize(vec3(-g.x * 0.62 * calmo, 1.0, -g.y * 0.62 * calmo));
          float cosseno = max(dot(n, v), 0.0);
          float f = 0.02 + 0.98 * pow(1.0 - cosseno, 5.0);
          // De longe a onda vira o rosto pra quem olha, e o espelho enfraquece.
          f *= mix(1.0, 0.62, smoothstep(10.0, 90.0, longe));
          vec3 r = reflect(-v, n);
          r.y = abs(r.y) + 0.02;
          vec3 espelho = texture2D(tCeu, panoramica(normalize(r))).rgb;
          // Crista deixa a luz passar: e' o verde da agua rasa.
          float crista = a.z * 0.5 + b.z * 0.5;
          vec3 agua = mix(vec3(0.008, 0.07, 0.09), vec3(0.03, 0.2, 0.2), smoothstep(0.25, 0.75, crista));
          vec3 cor = mix(agua, espelho, f);
          float brilho = max(dot(r / length(r), uSol), 0.0);
          cor += vec3(1.0, 0.86, 0.62) * (pow(brilho, 420.0) * 9.0 + pow(brilho, 40.0) * 0.1);
          vec3 ar = texture2D(tCeu, panoramica(normalize(vec3(-v.x, 0.012, -v.z)))).rgb;
          cor = mix(cor, ar, 1.0 - exp(-longe * longe * 0.0000165));
          gl_FragColor = vec4(cor, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const mar = new THREE.Mesh(geo, mat);
    mar.position.y = MAR;
    mar.frustumCulled = false;
    mar.renderOrder = 9;
    this.longe.add(mar);
    this.lixo.push(geo, mat);
  }

  /** Morros redondos de costa, em tres planos: quanto mais longe, mais ar na frente. */
  private fazerMorros(): void {
    const pos: number[] = [], cor: number[] = [], idx: number[] = [];
    const r = sorteador(41);
    const c = new THREE.Color();
    // [raio, altura, verde, quanto ar]
    const planos: [number, number, THREE.Color, number][] = [
      [352, 62, new THREE.Color(0.07, 0.15, 0.09), 0.8],
      [330, 44, new THREE.Color(0.06, 0.14, 0.07), 0.62],
      [308, 25, new THREE.Color(0.05, 0.13, 0.05), 0.42],
    ];
    for (const [raio, alto, verde, ar] of planos) {
      const calombos = Array.from({ length: 26 }, () => {
        const a = r() * Math.PI * 2;
        // O mar aberto fica ao sul: ali so' ilha baixa e distante.
        const sul = Math.max(0, Math.cos(a - Math.PI / 2 - 0.25));
        return { a, l: 0.07 + r() * 0.17, h: alto * (0.35 + r() * 0.65) * (1 - Math.min(1, sul * 1.9)) };
      });
      const base = pos.length / 3, n = 360;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        let h = 0;
        for (const k of calombos) {
          const d = Math.abs(((a - k.a + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / k.l;
          if (d < 1) h = Math.max(h, k.h * Math.sqrt(1 - d * d) * (0.82 + 0.18 * Math.cos(d * 9)));
        }
        h += h > 1 ? (Math.sin(a * 211) + Math.sin(a * 127 + 1)) * 0.35 : 0;
        const x = Math.cos(a) * raio, z = Math.sin(a) * raio;
        // Encosta de frente pro sol clareia.
        const sol = 0.75 + 0.5 * Math.max(0, -(Math.cos(a) * SUN_DIR.x + Math.sin(a) * SUN_DIR.z));
        for (const [y, k] of [[-3, Math.min(1, ar + 0.2)], [h - 3, ar]] as const) {
          pos.push(x, y, z);
          c.copy(verde).multiplyScalar(sol).lerp(BRUMA, k);
          cor.push(c.r, c.g, c.b);
        }
        if (i < n) { const b = base + i * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cor, 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    this.longe.add(mesh);
    this.lixo.push(geo, mat);
  }

  animar(t: number): void { this.tempo.value = t; }

  /**
   * O environment map nao leva o disco do sol: a luz direcional ja' faz esse
   * brilho, e os dois somados estouravam todo metal polido.
   */
  semDisco(sem: boolean): void { this.disco.value = sem ? 0 : 1; }

  dispose(): void { for (const l of this.lixo) l.dispose(); }
}
