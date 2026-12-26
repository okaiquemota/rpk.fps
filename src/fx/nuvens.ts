import * as THREE from 'three';

/**
 * Poeira, fumaca, fogo e clarao: figurinhas viradas pra camera, todas num desenho.
 *
 * A mistura e' a de cor JA' multiplicada pela opacidade, e e' ela que deixa fogo e
 * fumaca sairem juntos: quem soma luz manda opacidade zero, quem cobre manda a
 * dela. Dois materiais dariam dois desenhos e fogo sempre por cima da fumaca.
 *
 * A poeira recebe a luz de onde ela nasce (`luz`) e mais a dos claroes acesos agora:
 * nuvem que brilha igual na sombra e no sol denuncia na hora que e' efeito, e fumaca
 * que acende com o tiro que passa dentro dela e' metade da graca.
 */
const CLAROES = 4;
/** Lugar de cada clarao aceso e a luz que ele joga. Quem escreve e' o `Effects`. */
export const NA_FUMACA = {
  uClarao: { value: Array.from({ length: CLAROES }, () => new THREE.Vector3()) },
  uTom: { value: Array.from({ length: CLAROES }, () => new THREE.Color(0, 0, 0)) },
};

const VERTICE = /* glsl */`
  uniform vec3 uClarao[${CLAROES}];
  uniform vec3 uTom[${CLAROES}];
  attribute vec4 lugar;
  attribute vec3 luz;
  attribute vec4 cor;
  attribute vec4 forma;
  attribute vec4 eixo;
  varying vec2 vUv;
  varying vec4 vCor;
  varying vec4 vMais;
  void main() {
    vec4 mv = modelViewMatrix * vec4(lugar.xyz, 1.0);
    float dist = -mv.z;
    vec2 c = position.xy;
    vec2 q;
    float comp = length(eixo.xyz);
    if (comp > 0.0) {
      // Deitada numa direcao do mundo, com o pe' da figura no lugar dela. Vista de
      // ponta ela encurta, como um jato encurta de verdade.
      vec3 d = (modelViewMatrix * vec4(eixo.xyz / comp, 0.0)).xyz;
      float l = length(d.xy);
      vec2 u = l > 0.001 ? d.xy / l : vec2(0.0, 1.0);
      q = vec2(u.y, -u.x) * c.x * lugar.w + u * (c.y + 0.95) * 0.5 * comp * mix(0.42, 1.0, l);
    } else {
      float s = sin(forma.x), k = cos(forma.x);
      q = vec2(c.x * k - c.y * s, c.x * s + c.y * k) * lugar.w;
    }
    mv.xy += q;
    float celula = floor(forma.y + 0.5);
    vUv = (vec2(mod(celula, 4.0), floor(celula / 4.0)) + (c * 0.985 * 0.5 + 0.5)) * 0.25;
    vec3 acende = luz;
    if (forma.z == 0.0) for (int i = 0; i < ${CLAROES}; i++) {
      vec3 d2 = uClarao[i] - lugar.xyz;
      acende += uTom[i] / max(dot(d2, d2), 0.5);
    }
    vCor = vec4(cor.rgb * acende, cor.a);
    // Encostada no olho ela some: a fumaca do proprio cano taparia a mira.
    if (forma.z == 0.0) vCor.a *= smoothstep(0.25, 1.1, dist);
    // O quanto este canto esta' acima do chao: a borda de baixo some nele aos
    // poucos, em vez de ser cortada numa linha reta.
    float acima = (lugar.y + q.x * viewMatrix[1][0] + q.y * viewMatrix[1][1] - eixo.w) / clamp(lugar.w * 0.5, 0.02, 0.22);
    vMais = vec4(forma.z, forma.w, c.y, acima);
    gl_Position = projectionMatrix * mv;
    // A profundidade vem um pouco pra frente: a nuvem nasce NA parede, e no lugar
    // certo metade dela ficaria enterrada, com um corte reto no meio.
    vec4 perto = projectionMatrix * vec4(mv.xy, min(mv.z + min(lugar.w * 0.8, 0.25), -0.02), 1.0);
    gl_Position.z = perto.z / perto.w * gl_Position.w;
  }`;

const FRAGMENTO = /* glsl */`
  uniform sampler2D tFolha;
  varying vec2 vUv;
  varying vec4 vCor;
  varying vec4 vMais;
  void main() {
    vec2 t = texture2D(tFolha, vUv).rg;
    float a = smoothstep(vMais.y, vMais.y + 0.42, t.r) * vCor.a * clamp(vMais.w, 0.0, 1.0);
    if (a < 0.004) discard;
    // Fogo: o quente e' branco, o frio e' vermelho. Po': claro em cima, escuro embaixo.
    vec3 c = vCor.rgb * (vMais.x == 0.0 ? vec3(0.5 + 0.8 * t.g) * (0.9 + 0.12 * vMais.z) : pow(vec3(t.g), vec3(0.6, 1.5, 3.0)));
    gl_FragColor = vec4(c * a, a * (1.0 - vMais.x));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Numeros por figura no buffer: lugar (4), cor (4), forma (4), eixo e chao (4), luz (3). */
const PASSO = 19;
/** Sem chao por perto pra sumir nele. */
export const SEM_CHAO = -999;

/** O desenho: um punhado de figuras, cada uma onde quem usa mandar. */
export class Figuras {
  readonly malha: THREE.Mesh;
  private readonly dados: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;

  constructor(max: number, folha: THREE.Texture) {
    this.dados = new Float32Array(max * PASSO);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.dados, PASSO, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    ['lugar', 'cor', 'forma', 'eixo', 'luz'].forEach((nome, i) => {
      this.geo.setAttribute(nome, new THREE.InterleavedBufferAttribute(this.buffer, i < 4 ? 4 : 3, i * 4));
    });
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERTICE, fragmentShader: FRAGMENTO, uniforms: { tFolha: { value: folha }, ...NA_FUMACA },
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.malha = new THREE.Mesh(this.geo, this.mat);
    this.malha.frustumCulled = false;
    this.malha.renderOrder = 2;
  }

  por(
    i: number, pos: THREE.Vector3, tam: number, cor: THREE.Color, luz: THREE.Color, alfa: number,
    giro: number, quadro: number, soma: number, corte: number, chao = SEM_CHAO, ex = 0, ey = 0, ez = 0,
  ): void {
    const d = this.dados, j = i * PASSO;
    d[j] = pos.x; d[j + 1] = pos.y; d[j + 2] = pos.z; d[j + 3] = tam;
    d[j + 4] = cor.r; d[j + 5] = cor.g; d[j + 6] = cor.b; d[j + 7] = alfa;
    d[j + 8] = giro; d[j + 9] = quadro; d[j + 10] = soma; d[j + 11] = corte;
    d[j + 12] = ex; d[j + 13] = ey; d[j + 14] = ez; d[j + 15] = chao;
    d[j + 16] = luz.r; d[j + 17] = luz.g; d[j + 18] = luz.b;
  }

  /** Quantas aparecem, a contar da primeira. */
  mostrar(n: number): void {
    this.geo.instanceCount = n;
    this.malha.visible = n > 0;
    if (!n) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, n * PASSO);
    this.buffer.needsUpdate = true;
  }

  dispose(): void { this.geo.dispose(); this.mat.dispose(); }
}

export interface Nuvem {
  vida: number;
  /** Meio lado ao nascer, em metros, e quantas vezes ele cresce ate' morrer. */
  tam: number;
  cresce?: number;
  cor: THREE.Color;
  /** A luz do lugar. Sem ela a cor vale como esta': fogo e clarao brilham sozinhos. */
  luz?: THREE.Color;
  alfa?: number;
  quadro: number;
  /**
   * 0 e' po': recebe luz e cobre o que esta' atras. Acima disso e' fogo, que tem luz
   * propria: 1 so' soma, e no meio do caminho ele tambem tapa o que ha' atras — bola
   * de fogo so' somando estoura em branco na terceira camada.
   */
  soma?: number;
  /** Metros por segundo ao quadrado, pra baixo. Negativo sobe. */
  peso?: number;
  arrasto?: number;
  /** Quanto ela se desfaz antes de sumir. */
  desfaz?: number;
  /** Direcao no mundo, com o comprimento em metros: jato e lingua de fogo. */
  eixo?: THREE.Vector3;
  gira?: number;
  /** Chega a` opacidade cheia nesta fracao da vida (fumaca que nasce aos poucos). */
  abre?: number;
  /** Altura do chao onde a borda de baixo some. */
  chao?: number;
}

interface Viva {
  vida: number; total: number; tam: number; cresce: number; alfa: number; peso: number; arrasto: number;
  desfaz: number; abre: number; gira: number; giro: number; quadro: number; soma: number; chao: number;
  pos: THREE.Vector3; vel: THREE.Vector3; cor: THREE.Color; luz: THREE.Color; eixo: THREE.Vector3; fundo: number;
}
const PLENA = new THREE.Color(1, 1, 1);

/** As que nascem, andam, crescem e se desfazem sozinhas. */
export class Nuvens {
  private readonly figuras: Figuras;
  private n = 0;
  private readonly vivas: Viva[] = [];

  constructor(private readonly max: number, folha: THREE.Texture) {
    this.figuras = new Figuras(max, folha);
    for (let i = 0; i < max; i++) {
      this.vivas.push({
        vida: 0, total: 1, tam: 1, cresce: 0, alfa: 1, peso: 0, arrasto: 2, desfaz: 0.5, abre: 0, gira: 0, giro: 0, quadro: 0,
        soma: 0, chao: SEM_CHAO, pos: new THREE.Vector3(), vel: new THREE.Vector3(), cor: new THREE.Color(), luz: new THREE.Color(), eixo: new THREE.Vector3(), fundo: 0,
      });
    }
  }

  get malha(): THREE.Mesh { return this.figuras.malha; }

  solta(pos: THREE.Vector3, vel: THREE.Vector3 | null, o: Nuvem): void {
    // Lotada, a mais nova toma o lugar de quem esta' mais perto de sumir: numa
    // rajada na parede o que importa e' o ultimo impacto, e nao o resto do primeiro.
    let i = this.n;
    if (i >= this.max) {
      i = 0;
      for (let k = 1; k < this.max; k++) if (this.vivas[k]!.vida < this.vivas[i]!.vida) i = k;
    } else this.n++;
    const p = this.vivas[i]!;
    p.vida = p.total = o.vida;
    p.tam = o.tam;
    p.cresce = o.cresce ?? 0;
    p.alfa = o.alfa ?? 1;
    p.peso = o.peso ?? 0;
    p.arrasto = o.arrasto ?? 2;
    p.desfaz = o.desfaz ?? 0.55;
    p.abre = o.abre ?? 0;
    p.quadro = o.quadro;
    p.soma = o.soma ?? 0;
    p.chao = o.chao ?? SEM_CHAO;
    // Po' fica quase em pe' (ele tem um lado de cima); fogo e clarao, de qualquer jeito.
    p.giro = p.soma ? Math.random() * 6.283 : (Math.random() - 0.5) * 0.9;
    p.gira = o.gira ?? (Math.random() - 0.5) * 0.7;
    p.pos.copy(pos);
    if (vel) p.vel.copy(vel); else p.vel.set(0, 0, 0);
    p.cor.copy(o.cor);
    p.luz.copy(o.luz ?? PLENA);
    if (o.eixo) p.eixo.copy(o.eixo); else p.eixo.set(0, 0, 0);
  }

  /** `olho`: de onde se olha. As mais longe vao antes, senao a de tras cobre a da frente. */
  update(dt: number, olho: THREE.Vector3): void {
    const v = this.vivas;
    let i = 0;
    while (i < this.n) {
      const p = v[i]!;
      p.vida -= dt;
      if (p.vida <= 0) {
        const u = --this.n;
        v[i] = v[u]!;
        v[u] = p;
        continue;
      }
      p.vel.y -= p.peso * dt;
      p.vel.multiplyScalar(Math.max(0, 1 - p.arrasto * dt));
      p.pos.addScaledVector(p.vel, dt);
      p.giro += p.gira * dt;
      p.fundo = p.pos.distanceToSquared(olho);
      i++;
    }
    // Quase em ordem de um quadro pro outro: a insercao custa uma passada.
    for (let a = 1; a < this.n; a++) {
      const p = v[a]!;
      let b = a - 1;
      while (b >= 0 && v[b]!.fundo < p.fundo) { v[b + 1] = v[b]!; b--; }
      v[b + 1] = p;
    }
    for (let k = 0; k < this.n; k++) {
      const p = v[k]!;
      const t = 1 - p.vida / p.total;
      // Cresce rapido e assenta: e' o ar freando a nuvem.
      const e = 1 + p.cresce * (1 - (1 - t) * (1 - t));
      this.figuras.por(k, p.pos, p.tam * e, p.cor, p.luz,
        p.alfa * Math.min(1, (1 - t) * 2.2) * (p.abre > 0 ? Math.min(1, t / p.abre) : 1),
        p.giro, p.quadro, p.soma, p.desfaz * t, p.chao, p.eixo.x * e, p.eixo.y * e, p.eixo.z * e);
    }
    this.figuras.mostrar(this.n);
  }

  clear(): void { this.n = 0; this.figuras.mostrar(0); }

  aquecer(on: boolean): void { this.figuras.mostrar(on ? 1 : 0); }

  dispose(): void { this.figuras.dispose(); }
}
