import * as THREE from 'three';
import { COR, GRENADES, NEVOA, OCLUSAO, QUALIDADES, type Qualidade } from '../config';
import { NA_FUMACA } from '../fx/nuvens';
import { SUN_DIR } from '../world/luz';

/**
 * Pos-processamento: o quadro inteiro passa por aqui.
 *
 * O mundo e a arma sao desenhados num alvo HDR (a luz pode passar de 1) e so'
 * no fim viram a imagem da tela. E' isso que permite as quatro coisas que
 * separam "cena renderizada" de "imagem": o brilho vazar de onde e' forte
 * (sol, clarao, faisca), o canto escurecer onde duas pecas se encostam, a cor
 * ser ajustada no quadro inteiro e a borda sair suave.
 *
 * **Todos os niveis passam pelo mesmo caminho, inclusive o baixo.** O three
 * compila um programa diferente pra quem desenha direto na tela e pra quem
 * desenha num alvo; com dois caminhos, trocar de nivel no meio da partida
 * recompilaria tudo. O que muda entre os niveis e' so' o tamanho dos alvos e
 * quais passes rodam.
 *
 * Os passes foram escritos aqui, e nao montados com o EffectComposer do three,
 * por um motivo so': a arma e' desenhada DEPOIS da oclusao e no mesmo alvo do
 * mundo. Senao o canto escuro do cenario aparece por cima dela.
 */

const VERTICE = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** Profundidade do z-buffer pra metros, e daqui pro ponto no espaco da camera. */
const PROFUNDIDADE = /* glsl */`
  uniform highp sampler2D tProf;
  uniform vec2 uTam;
  uniform vec2 uPlanos;
  float metros(ivec2 q) {
    float d = texelFetch(tProf, clamp(q, ivec2(0), ivec2(uTam) - 1), 0).r;
    return uPlanos.x * uPlanos.y / (uPlanos.y - d * (uPlanos.y - uPlanos.x));
  }`;

/**
 * Oclusao de ambiente na metade da resolucao: pra cada ponto, quanto do
 * hemisferio em volta esta' tapado por geometria vizinha. As amostras saem em
 * espiral, girada por um padrao de 4x4 que o borrao seguinte, tambem de 4x4,
 * desfaz por inteiro — por isso nao fica granulado sem precisar de historico
 * entre quadros.
 *
 * Cada amostra vale no maximo 1 (o cosseno com a normal). O estimador classico
 * do SAO divide pela distancia, e a um metro do olho, onde as amostras caem a
 * centimetros do ponto, a conta explodia: mancha preta no pe' de tudo.
 */
const FRAG_OCLUSAO = /* glsl */`
  ${PROFUNDIDADE}
  uniform vec2 uPasso;
  uniform vec2 uTan;
  uniform float uPxMetro;
  uniform float uRaio;
  uniform float uForca;
  uniform vec4 uFumaca[5];
  const int GIROS[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
  vec3 ponto(ivec2 q) {
    float z = metros(q);
    return vec3(((vec2(q) + 0.5) / uTam * 2.0 - 1.0) * uTan * z, -z);
  }
  void main() {
    ivec2 q = ivec2(gl_FragCoord.xy * uPasso);
    vec3 P = ponto(q);
    float z = -P.z;
    float raio = min(uRaio * uPxMetro / z, 96.0);
    if (z > 70.0 || raio < 1.5) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
    // De perto o disco bate no teto de pixels e cobre menos metros: o alcance
    // encolhe junto, senao so' o miolo dele seria amostrado.
    float alcance = raio * z / uPxMetro;

    // A normal sai da propria profundidade. Dos dois vizinhos, usa o mais
    // proximo em Z: na quina de uma caixa o outro ja' e' o fundo.
    vec3 xr = ponto(q + ivec2(1, 0)) - P, xl = P - ponto(q - ivec2(1, 0));
    vec3 yr = ponto(q + ivec2(0, 1)) - P, yl = P - ponto(q - ivec2(0, 1));
    vec3 N = normalize(cross(abs(xr.z) < abs(xl.z) ? xr : xl, abs(yr.z) < abs(yl.z) ? yr : yl));

    ivec2 c = ivec2(gl_FragCoord.xy) & 3;
    float g = float(GIROS[c.y * 4 + c.x]) / 16.0;
    float soma = 0.0;
    for (int i = 0; i < AMOSTRAS; i++) {
      float a = (float(i) + 0.3 + g * 0.7) / float(AMOSTRAS);
      float t = (a * 7.0 + g) * 6.2831853;
      vec3 v = ponto(q + ivec2(vec2(cos(t), sin(t)) * a * raio)) - P;
      float vv = dot(v, v);
      float f = max(1.0 - vv / (alcance * alcance), 0.0);
      soma += f * max(dot(v, N) - 0.004 - 0.0014 * z, 0.0) / sqrt(vv + 0.0001);
    }
    float ao = max(0.0, 1.0 - soma * uForca / float(AMOSTRAS));
    ao = mix(ao, 1.0, smoothstep(35.0, 70.0, z));

    // Fumaca na frente apaga a oclusao de quem esta' atras. Sem isto o canto do
    // muro aparecia ATRAVES da nuvem, e enxergar por dentro dela e' vantagem.
    float L = length(P);
    vec3 D = P / L;
    for (int i = 0; i < 5; i++) {
      vec4 s = uFumaca[i];
      if (s.w <= 0.0) continue;
      float b = dot(s.xyz, D);
      float h = s.w * s.w - (dot(s.xyz, s.xyz) - b * b);
      if (h <= 0.0) continue;
      h = sqrt(h);
      ao = mix(1.0, ao, exp(-1.6 * max(min(b + h, L) - max(b - h, 0.0), 0.0)));
    }
    gl_FragColor = vec4(ao, z, 0.0, 1.0);
  }`;

/** Borrao 4x4 que respeita a borda: vizinho em outra profundidade nao entra. */
const FRAG_BORRAO = /* glsl */`
  uniform highp sampler2D tAO;
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy), m = textureSize(tAO, 0) - 1;
    float z = texelFetch(tAO, p, 0).g;
    float s = 0.0, w = 0.0001;
    for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
      vec2 t = texelFetch(tAO, clamp(p + ivec2(x, y), ivec2(0), m), 0).rg;
      float k = max(0.0, 1.0 - abs(t.g - z) / (0.03 * z + 0.05));
      s += t.r * k; w += k;
    }
    gl_FragColor = vec4(s / w, z, 0.0, 1.0);
  }`;

/**
 * Aplica a oclusao na cena, multiplicando. Volta pra resolucao cheia pegando so'
 * os vizinhos da mesma profundidade (senao a borda de tudo ganha um halo) e pesa
 * menos onde bate sol: o canto escuro e' falta de luz AMBIENTE, e nao de sol.
 */
const FRAG_APLICA = /* glsl */`
  ${PROFUNDIDADE}
  uniform highp sampler2D tAO;
  uniform sampler2D tCena;
  uniform vec2 uPasso;
  void main() {
    ivec2 q = ivec2(gl_FragCoord.xy), m = textureSize(tAO, 0) - 1;
    float z = metros(q);
    vec2 f = gl_FragCoord.xy / uPasso - 0.5;
    ivec2 b = ivec2(floor(f));
    f -= floor(f);
    float s = 0.0, w = 0.0;
    for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
      vec2 t = texelFetch(tAO, clamp(b + ivec2(x, y), ivec2(0), m), 0).rg;
      float k = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) + 0.001;
      k /= 0.004 + abs(t.g - z) / z;
      s += t.r * k; w += k;
    }
    float luz = dot(texelFetch(tCena, q, 0).rgb, vec3(0.2126, 0.7152, 0.0722));
    float ao = mix(s / w, 1.0, smoothstep(0.3, 1.3, luz) * 0.6);
    // O canto nunca apaga de todo: a luz que bate no vizinho ainda chega nele.
    gl_FragColor = vec4(mix(vec3(0.16, 0.15, 0.15), vec3(1.0), ao), 1.0);
  }`;

/**
 * O ar DENTRO da fumaca, na quarta parte da resolucao: marcha do olho ate' o que a
 * cena mostra naquele ponto e soma a nuvem do caminho.
 *
 * Os tufos nao servem pra quem esta' no meio deles: somem perto do olho, senao tapavam
 * a mira, e por cima dos mais longe dava pra ver a rua inteira enquanto os bots estavam
 * cegos. Aqui quem esta' encostado aparece e a tres metros nao ha' mais nada: a mesma
 * regra deles (`GRENADES.smokeTouch`). E o tiro dado la' dentro acende a nuvem por dentro.
 */
const FRAG_NEVOA = /* glsl */`
  ${PROFUNDIDADE}
  uniform vec2 uPasso;
  uniform vec2 uTan;
  uniform mat4 uCamera;
  uniform vec4 uNuvem[NUVENS];
  uniform vec4 uLuzDela[NUVENS];
  uniform float uTempo;
  uniform vec3 uSol;
  uniform vec3 uClarao[CLAROES];
  uniform vec3 uTom[CLAROES];
  float semente(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float ruido(vec3 p) {
    vec3 i = floor(p), f = p - i;
    f *= f * (3.0 - 2.0 * f);
    vec2 e = vec2(0.0, 1.0);
    return mix(
      mix(mix(semente(i), semente(i + e.yxx), f.x), mix(semente(i + e.xyx), semente(i + e.yyx), f.x), f.y),
      mix(mix(semente(i + e.xxy), semente(i + e.yxy), f.x), mix(semente(i + e.xyy), semente(i + e.yyy), f.x), f.y), f.z);
  }
  // Rolo de fumaca, e nao garoa: o contraste do ruido e' que deixa ver a forma dele.
  float rolo(vec3 p) {
    vec3 w = p * 1.15 + uTempo * vec3(0.12, -0.22, 0.07);
    w += (ruido(w * 0.7 + 3.0) - 0.5) * 1.3;
    return smoothstep(0.26, 0.72, ruido(w) * 0.62 + ruido(w * 2.7 + 7.0) * 0.38);
  }
  void main() {
    ivec2 q = ivec2(gl_FragCoord.xy * uPasso);
    vec3 v = vec3(((vec2(q) + 0.5) / uTam * 2.0 - 1.0) * uTan, -1.0);
    float torto = length(v);
    vec3 d = mat3(uCamera) * (v / torto), o = uCamera[3].xyz;
    float fim = min(metros(q) * torto, ALCANCE);
    vec3 cor = vec3(0.0);
    float passa = 1.0;
    for (int i = 0; i < PASSOS; i++) {
      // Passo curto perto do olho, que e' onde a diferenca aparece.
      float s = (float(i) + 0.5) / float(PASSOS), t = fim * s * s;
      vec3 p = o + d * t;
      float n = rolo(p), quanto = 0.0;
      vec3 luz = vec3(0.0);
      for (int k = 0; k < NUVENS; k++) {
        vec3 r = p - uNuvem[k].xyz;
        float ai = uLuzDela[k].w * (1.0 - smoothstep(0.7, 1.08, length(r.xz) / max(uNuvem[k].w, 0.01) - (n - 0.5) * 0.3))
          * (1.0 - smoothstep(0.7, 1.12, r.y / ALTURA - (n - 0.5) * 0.3));
        quanto += ai;
        luz += uLuzDela[k].rgb * ai * (0.5 + 0.55 * clamp(r.y / ALTURA, 0.0, 1.0));
      }
      if (quanto <= 0.0) continue;
      // O lado do sol clareia: onde a nuvem rareia na direcao dele, a luz entra.
      luz *= (0.95 + 0.75 * clamp(n - rolo(p + uSol * 0.45), -0.75, 1.0)) / quanto;
      for (int k = 0; k < CLAROES; k++) {
        // O clarao da propria arma nasce a meio metro do olho: na forca cheia, cada tiro
        // seria um quadro branco, e uma rajada, um estroboscopio.
        vec3 l = uClarao[k] - p;
        luz += uTom[k] * mix(0.05, 0.6, smoothstep(1.0, 2.6, distance(uClarao[k], o))) / max(dot(l, l), 0.3);
      }
      float cobre = 1.0 - exp(-DENSA * min(quanto, 1.0) * (0.3 + 1.4 * n) * fim * 2.0 * s / float(PASSOS));
      cor += luz * cobre * passa;
      passa *= 1.0 - cobre;
    }
    gl_FragColor = vec4(cor, 1.0 - passa);
  }`;

const FRAG_COBRE = /* glsl */`
  uniform sampler2D tImg;
  uniform float uPeso;
  varying vec2 vUv;
  void main() { gl_FragColor = texture2D(tImg, vUv) * uPeso; }`;

/**
 * Brilho: desce a imagem pela metade cinco vezes e sobe somando (o metodo de
 * Jimenez, SIGGRAPH 2014). Da' halo largo e redondo com poucas amostras, sem o
 * quadriculado de um borrao so'.
 */
const FRAG_DESCE = /* glsl */`
  uniform sampler2D tImg;
  uniform vec2 uPixel;
  uniform vec2 uUso;
  uniform float uLimiar;
  varying vec2 vUv;
  vec3 pega(vec2 d) { return min(texture2D(tImg, min(vUv * uUso + d * uPixel, uUso - 0.5 * uPixel)).rgb, vec3(24.0)); }
  float peso(vec3 c) { return 1.0 / (1.0 + max(c.r, max(c.g, c.b))); }
  void main() {
    vec3 a = pega(vec2(-2.0, 2.0)), b = pega(vec2(0.0, 2.0)), c = pega(vec2(2.0, 2.0));
    vec3 d = pega(vec2(-2.0, 0.0)), e = pega(vec2(0.0)), f = pega(vec2(2.0, 0.0));
    vec3 g = pega(vec2(-2.0, -2.0)), h = pega(vec2(0.0, -2.0)), i = pega(vec2(2.0, -2.0));
    vec3 j = pega(vec2(-1.0, 1.0)), k = pega(vec2(1.0, 1.0)), l = pega(vec2(-1.0, -1.0)), m = pega(vec2(1.0, -1.0));
    vec3 s;
    if (uLimiar > 0.0) {
      // Primeira descida: cada bloco pesa o inverso do proprio brilho (Karis).
      // Sem isto um unico pixel de reflexo vira uma bola de luz piscando.
      vec3 q0 = (j + k + l + m) * 0.25, q1 = (a + b + d + e) * 0.25, q2 = (b + c + e + f) * 0.25;
      vec3 q3 = (d + e + g + h) * 0.25, q4 = (e + f + h + i) * 0.25;
      float w0 = peso(q0) * 0.5, w1 = peso(q1) * 0.125, w2 = peso(q2) * 0.125, w3 = peso(q3) * 0.125, w4 = peso(q4) * 0.125;
      s = (q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4);
      // So' o que passa do limiar, com a entrada suave.
      float v = max(s.r, max(s.g, s.b));
      float x = clamp(v - uLimiar + 0.5, 0.0, 1.0);
      s *= max(v - uLimiar, x * x * 0.5) / max(v, 0.0001);
    } else {
      s = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
    }
    gl_FragColor = vec4(s, 1.0);
  }`;

const FRAG_SOBE = /* glsl */`
  uniform sampler2D tImg;
  uniform vec2 uPixel;
  uniform float uPeso;
  varying vec2 vUv;
  void main() {
    vec3 s = texture2D(tImg, vUv).rgb * 4.0;
    s += (texture2D(tImg, vUv + vec2(uPixel.x, 0.0)).rgb + texture2D(tImg, vUv - vec2(uPixel.x, 0.0)).rgb
      + texture2D(tImg, vUv + vec2(0.0, uPixel.y)).rgb + texture2D(tImg, vUv - vec2(0.0, uPixel.y)).rgb) * 2.0;
    s += texture2D(tImg, vUv + uPixel).rgb + texture2D(tImg, vUv - uPixel).rgb
      + texture2D(tImg, vUv + vec2(uPixel.x, -uPixel.y)).rgb + texture2D(tImg, vUv + vec2(-uPixel.x, uPixel.y)).rgb;
    gl_FragColor = vec4(s / 16.0 * uPeso, 1.0);
  }`;

/**
 * O quadro final: nitidez, brilho, tom, cor e vinheta — nesta ordem.
 *
 * O tom (ACES, com a exposicao do renderer) vem do proprio three. A cor e'
 * ajustada DEPOIS, ja' na escala da tela: sombra puxa pro azul do mar, luz pro
 * amarelo do sol, e o contraste e' uma curva em S em volta do cinza medio.
 */
const FRAG_FINAL = /* glsl */`
  uniform sampler2D tCena;
  uniform sampler2D tBrilho;
  uniform vec2 uUso;
  uniform vec2 uPixel;
  uniform float uBrilho;
  uniform float uNitidez;
  uniform float uContraste;
  uniform float uSaturacao;
  uniform float uVinheta;
  uniform float uPerigo;
  uniform float uApaga;
  uniform vec3 uSombra;
  uniform vec3 uLuz;
  varying vec2 vUv;
  vec3 cena(vec2 d) { return texture2D(tCena, clamp(vUv * uUso + d * uPixel, 0.5 * uPixel, uUso - 0.5 * uPixel)).rgb; }
  // Comprime antes de comparar vizinhos: no HDR um reflexo vale dez vezes o
  // resto, e a nitidez viraria um contorno preto em volta dele.
  vec3 aperta(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
  vec3 solta(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.004); }
  void main() {
    vec3 c = cena(vec2(0.0));
    if (uNitidez > 0.0) {
      vec3 m = aperta(c);
      vec3 n = aperta(cena(vec2(0.0, 1.0))), s = aperta(cena(vec2(0.0, -1.0)));
      vec3 l = aperta(cena(vec2(1.0, 0.0))), o = aperta(cena(vec2(-1.0, 0.0)));
      vec3 mn = min(m, min(min(n, s), min(l, o))), mx = max(m, max(max(n, s), max(l, o)));
      c = solta(clamp(m + (m * 4.0 - n - s - l - o) * uNitidez, mn, mx));
    }
    c += texture2D(tBrilho, vUv).rgb * uBrilho;
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    vec3 t = gl_FragColor.rgb;
    float y = dot(t, vec3(0.2126, 0.7152, 0.0722));
    t *= mix(uSombra, uLuz, smoothstep(0.08, 0.78, y));
    t = mix(t, t * t * (3.0 - 2.0 * t), uContraste);
    y = dot(t, vec3(0.2126, 0.7152, 0.0722));
    t = mix(vec3(y), t, uSaturacao * (1.0 - 0.75 * max(uPerigo, uApaga)));

    vec2 r = vUv - 0.5;
    float borda = smoothstep(0.32, 0.86, length(r * vec2(1.0, 0.86)) * 1.25);
    t *= 1.0 - borda * (uVinheta + uPerigo * 0.35);
    t = mix(t, vec3(0.42, 0.03, 0.02), borda * uPerigo * 0.5);
    t *= 1.0 - uApaga * 0.35;

    // Meio degrau de ruido: ceu e' degrade' longo, e em 8 bits ele sai em faixas.
    float g = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    gl_FragColor = vec4(t + (g - 0.5) / 255.0, 1.0);
  }`;

const NIVEIS = 5;
const AMOSTRAS = 11;
const _v = new THREE.Vector3();
const _tam = new THREE.Vector2();

/** Uma nuvem de fumaca aberta: a oclusao some atras dela, e a nevoa e' o lado de dentro. */
export interface NuvemNaTela {
  /** O meio dela, e a altura do chao de onde saiu. */
  pos: THREE.Vector3;
  chao: number;
  raio: number;
  /** Quanto o olho esta' dentro (0 a 1), a luz que ela devolve e ha' quanto tempo abriu. */
  dentro: number;
  luz: THREE.Color;
  idade: number;
}
/** Quantas se misturam na nevoa: a mais funda e a vizinha dela. */
const NUVENS = 2;

interface Vista { cena: THREE.Scene; camera: THREE.PerspectiveCamera }

export class Pos {
  private q: Qualidade = 'baixa';
  private cena!: THREE.WebGLRenderTarget;
  private ao: THREE.WebGLRenderTarget[] = [];
  private brilho: THREE.WebGLRenderTarget[] = [];
  private largura = 0;
  private altura = 0;
  /** Fracao do alvo em uso (resolucao que se ajusta sozinha). */
  private uso = 1;

  /** 0 a 1: vida no fim. Tinge a borda e tira cor. */
  perigo = 0;
  /** 0 a 1: morto. Tira a cor do mundo. */
  apagado = 0;

  private readonly tipo: THREE.TextureDataType;
  private readonly geo = new THREE.BufferGeometry();
  private readonly quadro: THREE.Mesh;
  private readonly palco = new THREE.Scene();
  private readonly olho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** O quadro que aplica a oclusao. Vive na cena da arma: sai no mesmo passe. */
  private readonly naArma: THREE.Mesh;
  private readonly sozinho: THREE.Mesh;
  private readonly cenaSozinha = new THREE.Scene();
  /** A nevoa da fumaca: atras da arma, um fio por cima dela, e quando nao ha' arma. */
  private readonly nevoas: THREE.Mesh[];
  private veu!: THREE.WebGLRenderTarget;

  private readonly matOclusao: THREE.ShaderMaterial;
  private readonly matBorrao: THREE.ShaderMaterial;
  private readonly matAplica: THREE.ShaderMaterial;
  private readonly matNevoa: THREE.ShaderMaterial;
  private readonly matCobre: THREE.ShaderMaterial;
  private readonly matNaFrente: THREE.ShaderMaterial;
  private readonly matDesce: THREE.ShaderMaterial;
  private readonly matSobe: THREE.ShaderMaterial;
  private readonly matFinal: THREE.ShaderMaterial;

  constructor(private readonly r: THREE.WebGLRenderer, cenaDaArma: THREE.Scene) {
    // Quem nao desenha em meia precisao fica com 8 bits: perde o brilho acima
    // de 1, mas abre.
    const hdr = r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float');
    this.tipo = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;

    // Um triangulo so', maior que a tela: dois triangulos tem uma diagonal onde
    // os pixels sao calculados duas vezes.
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));

    const passe = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, mais: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ vertexShader: VERTICE, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...mais });
    const u = <T>(value: T) => ({ value });
    const soma = {
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    };
    this.matOclusao = passe(FRAG_OCLUSAO, {
      tProf: u(null), uTam: u(new THREE.Vector2()), uPlanos: u(new THREE.Vector2()), uPasso: u(new THREE.Vector2()),
      uTan: u(new THREE.Vector2()), uPxMetro: u(1), uRaio: u(OCLUSAO.raio), uForca: u(OCLUSAO.forca),
      uFumaca: u(Array.from({ length: 5 }, () => new THREE.Vector4())),
    }, { defines: { AMOSTRAS } });
    this.matBorrao = passe(FRAG_BORRAO, { tAO: u(null) });
    this.matAplica = passe(FRAG_APLICA, {
      tProf: u(null), uTam: u(new THREE.Vector2()), uPlanos: u(new THREE.Vector2()), uPasso: u(new THREE.Vector2()),
      tAO: u(null), tCena: u(null),
    }, {
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    });
    const vazias = () => u(Array.from({ length: NUVENS }, () => new THREE.Vector4()));
    this.matNevoa = passe(FRAG_NEVOA, {
      tProf: u(null), uTam: u(new THREE.Vector2()), uPlanos: u(new THREE.Vector2()), uPasso: u(new THREE.Vector2()),
      uTan: u(new THREE.Vector2()), uCamera: u(new THREE.Matrix4()), uNuvem: vazias(), uLuzDela: vazias(), uTempo: u(0), uSol: u(SUN_DIR), ...NA_FUMACA,
    }, {
      defines: {
        NUVENS, CLAROES: NA_FUMACA.uTom.value.length, PASSOS: NEVOA.passos,
        ALCANCE: NEVOA.alcance.toFixed(2), DENSA: NEVOA.densa.toFixed(2), ALTURA: (GRENADES.smokeHeight + 0.4).toFixed(2),
      },
    });
    const cobre = {
      transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    };
    this.matCobre = passe(FRAG_COBRE, { tImg: u(null), uPeso: u(1) }, { ...cobre, transparent: false });
    this.matNaFrente = passe(FRAG_COBRE, { tImg: u(null), uPeso: u(NEVOA.naArma) }, cobre);
    this.matDesce = passe(FRAG_DESCE, { tImg: u(null), uPixel: u(new THREE.Vector2()), uUso: u(new THREE.Vector2(1, 1)), uLimiar: u(0) });
    this.matSobe = passe(FRAG_SOBE, { tImg: u(null), uPixel: u(new THREE.Vector2()), uPeso: u(1) }, soma);
    this.matFinal = passe(FRAG_FINAL, {
      tCena: u(null), tBrilho: u(null), uUso: u(new THREE.Vector2(1, 1)), uPixel: u(new THREE.Vector2()),
      uBrilho: u(0), uNitidez: u(0), uContraste: u(COR.contraste), uSaturacao: u(COR.saturacao), uVinheta: u(COR.vinheta),
      uPerigo: u(0), uApaga: u(0),
      uSombra: u(new THREE.Vector3(...COR.sombra)), uLuz: u(new THREE.Vector3(...COR.luz)),
    });

    this.quadro = this.tela(this.matFinal);
    this.palco.add(this.quadro);
    this.naArma = this.tela(this.matAplica);
    this.naArma.renderOrder = -1000;
    this.naArma.visible = false;
    cenaDaArma.add(this.naArma);
    this.sozinho = this.tela(this.matAplica);
    this.sozinho.renderOrder = -1000;
    this.cenaSozinha.add(this.sozinho);
    this.nevoas = [this.matCobre, this.matCobre, this.matNaFrente].map((m) => this.tela(m));
    this.nevoas.forEach((m, i) => {
      m.renderOrder = i < 2 ? -999 : 1000;
      m.visible = false;
      (i === 0 ? this.cenaSozinha : cenaDaArma).add(m);
    });

    // Os numeros do F3 somam o quadro inteiro, e nao so' o ultimo passe.
    r.info.autoReset = false;
    this.montar();
  }

  private tela(mat: THREE.Material): THREE.Mesh {
    const m = new THREE.Mesh(this.geo, mat);
    m.frustumCulled = false;
    return m;
  }

  get qualidade(): Qualidade { return this.q; }

  configurar(q: Qualidade): void {
    if (q === this.q) return;
    this.q = q;
    this.montar();
  }

  /** Tamanho do alvo da cena, em pixels. */
  redimensionar(largura: number, altura: number): void {
    const w = Math.max(8, Math.round(largura)), h = Math.max(8, Math.round(altura));
    if (w === this.largura && h === this.altura) return;
    this.largura = w;
    this.altura = h;
    this.montar();
  }

  /**
   * Encolhe so' a area usada do alvo, sem realocar nada: e' o que deixa a
   * resolucao mudar no meio da partida sem engasgo.
   */
  set escala(v: number) {
    this.uso = v;
    const w = Math.round(this.largura * v), h = Math.round(this.altura * v);
    this.cena.viewport.set(0, 0, w, h);
    this.cena.scissor.set(0, 0, w, h);
  }

  get escala(): number { return this.uso; }

  private montar(): void {
    if (!this.largura) { this.r.getDrawingBufferSize(_tam); this.largura = _tam.x; this.altura = _tam.y; }
    this.soltarAlvos();
    const nivel = QUALIDADES[this.q];
    const w = this.largura, h = this.altura;
    const alvo = (lw: number, lh: number, mais: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(
      Math.max(1, Math.round(lw)), Math.max(1, Math.round(lh)),
      { type: this.tipo, depthBuffer: false, generateMipmaps: false, ...mais });

    // A profundidade fica sempre a` mao, mas so' e' copiada no quadro que precisa dela.
    this.cena = alvo(w, h, { depthBuffer: true, samples: nivel.amostras, resolveDepthBuffer: false });
    this.cena.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.veu = alvo(w / 4, h / 4);
    if (nivel.oclusao) {
      const rg = { format: THREE.RGFormat, type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const;
      this.ao = [alvo(w / 2, h / 2, rg), alvo(w / 2, h / 2, rg)];
    }
    if (nivel.brilho) {
      for (let i = 1; i <= NIVEIS; i++) this.brilho.push(alvo(w / 2 ** i, h / 2 ** i));
    }
    this.escala = this.uso;
  }

  private soltarAlvos(): void {
    this.cena?.depthTexture?.dispose();
    this.cena?.dispose();
    this.veu?.dispose();
    for (const a of [...this.ao, ...this.brilho]) a.dispose();
    this.ao = [];
    this.brilho = [];
  }

  /** O alvo em que o mundo e' desenhado: `compile` precisa dele amarrado. */
  get alvo(): THREE.WebGLRenderTarget { return this.cena; }

  /**
   * Um quadro. `arma` e' nulo quando nao ha' arma na mao (menu, morto).
   */
  desenhar(mundo: Vista, arma: Vista | null, fumacas: readonly NuvemNaTela[] = []): void {
    const r = this.r;
    const nivel = QUALIDADES[this.q];

    const comOclusao = nivel.oclusao, comNevoa = fumacas.some((f) => f.dentro > 0);
    this.cena.resolveDepthBuffer = comOclusao || comNevoa;
    r.setRenderTarget(this.cena);
    r.clear();
    r.render(mundo.cena, mundo.camera);

    if (comOclusao) this.ocluir(mundo.camera, fumacas);
    if (comNevoa) this.enevoar(mundo.camera, fumacas);
    this.cena.resolveDepthBuffer = false;
    r.setRenderTarget(this.cena);
    this.naArma.visible = this.sozinho.visible = comOclusao;
    for (const n of this.nevoas) n.visible = comNevoa;
    if (arma) {
      r.clearDepth();
      r.render(arma.cena, arma.camera);
    } else if (comOclusao || comNevoa) {
      r.render(this.cenaSozinha, this.olho);
    }
    this.naArma.visible = false;
    for (const n of this.nevoas) n.visible = false;

    if (nivel.brilho) this.acender();
    this.revelar(nivel.nitidez, nivel.brilho);
  }

  private passe(mat: THREE.ShaderMaterial, alvo: THREE.WebGLRenderTarget | null): void {
    this.quadro.material = mat;
    this.r.setRenderTarget(alvo);
    this.r.render(this.palco, this.olho);
  }

  /** Quem le' a profundidade da cena precisa disto. Devolve a meia altura do quadro a um metro do olho. */
  private medir(mat: THREE.ShaderMaterial, camera: THREE.PerspectiveCamera, alvo: THREE.WebGLRenderTarget): number {
    const w = this.cena.viewport.z, h = this.cena.viewport.w, u = mat.uniforms;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
    u.tProf!.value = this.cena.depthTexture;
    u.uTam!.value.set(w, h);
    u.uPlanos!.value.set(camera.near, camera.far);
    u.uPasso!.value.set(w / alvo.width, h / alvo.height);
    u.uTan?.value.set(tan * camera.aspect, tan);
    return tan;
  }

  private enevoar(camera: THREE.PerspectiveCamera, fumacas: readonly NuvemNaTela[]): void {
    const u = this.matNevoa.uniforms;
    this.medir(this.matNevoa, camera, this.veu);
    u.uCamera!.value.copy(camera.matrixWorld);
    const perto = [...fumacas].sort((a, b) => b.dentro - a.dentro);
    u.uTempo!.value = perto[0]!.idade;
    for (let i = 0; i < NUVENS; i++) {
      const f = perto[i], onde = u.uNuvem!.value[i] as THREE.Vector4, luz = u.uLuzDela!.value[i] as THREE.Vector4;
      if (!f) { luz.set(0, 0, 0, 0); continue; }
      onde.set(f.pos.x, f.chao, f.pos.z, f.raio);
      luz.set(f.luz.r, f.luz.g, f.luz.b, f.dentro);
    }
    this.passe(this.matNevoa, this.veu);
    this.matCobre.uniforms.tImg!.value = this.matNaFrente.uniforms.tImg!.value = this.veu.texture;
  }

  private ocluir(camera: THREE.PerspectiveCamera, fumacas: readonly NuvemNaTela[]): void {
    const [bruto, limpo] = this.ao as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
    const u = this.matOclusao.uniforms;
    this.medir(this.matAplica, camera, bruto);
    u.uPxMetro!.value = this.cena.viewport.w / (2 * this.medir(this.matOclusao, camera, bruto));
    const nuvens = u.uFumaca!.value as THREE.Vector4[];
    for (let i = 0; i < nuvens.length; i++) {
      const f = fumacas[i];
      if (!f) { nuvens[i]!.w = 0; continue; }
      _v.copy(f.pos).applyMatrix4(camera.matrixWorldInverse);
      nuvens[i]!.set(_v.x, _v.y, _v.z, f.raio);
    }
    this.passe(this.matOclusao, bruto);
    this.matBorrao.uniforms.tAO!.value = bruto.texture;
    this.passe(this.matBorrao, limpo);
    this.matAplica.uniforms.tAO!.value = limpo.texture;
    this.matAplica.uniforms.tCena!.value = this.cena.texture;
  }

  private acender(): void {
    const d = this.matDesce.uniforms, s = this.matSobe.uniforms;
    let fonte = this.cena;
    this.brilho.forEach((alvo, i) => {
      d.tImg!.value = fonte.texture;
      d.uPixel!.value.set(1 / fonte.width, 1 / fonte.height);
      if (i === 0) d.uUso!.value.set(fonte.viewport.z / fonte.width, fonte.viewport.w / fonte.height);
      else d.uUso!.value.set(1, 1);
      d.uLimiar!.value = i === 0 ? COR.limiar : 0;
      this.passe(this.matDesce, alvo);
      fonte = alvo;
    });
    for (let i = this.brilho.length - 1; i > 0; i--) {
      const de = this.brilho[i]!;
      s.tImg!.value = de.texture;
      s.uPixel!.value.set(1 / de.width, 1 / de.height);
      s.uPeso!.value = COR.espalha;
      this.passe(this.matSobe, this.brilho[i - 1]!);
    }
  }

  private revelar(nitidez: number, comBrilho: boolean): void {
    const u = this.matFinal.uniforms;
    u.tCena!.value = this.cena.texture;
    u.tBrilho!.value = comBrilho ? this.brilho[0]!.texture : null;
    u.uBrilho!.value = comBrilho ? COR.brilho : 0;
    u.uUso!.value.set(this.cena.viewport.z / this.cena.width, this.cena.viewport.w / this.cena.height);
    u.uPixel!.value.set(1 / this.cena.width, 1 / this.cena.height);
    // Imagem esticada pede mais nitidez: e' ela que devolve a quina.
    u.uNitidez!.value = nitidez * (1 + (1 - this.uso) * 1.5);
    u.uPerigo!.value = this.perigo;
    u.uApaga!.value = this.apagado;
    this.passe(this.matFinal, null);
  }

  dispose(): void {
    this.soltarAlvos();
    this.geo.dispose();
    for (const m of [this.naArma, ...this.nevoas]) m.removeFromParent();
    for (const m of [
      this.matOclusao, this.matBorrao, this.matAplica, this.matNevoa, this.matCobre, this.matNaFrente,
      this.matDesce, this.matSobe, this.matFinal,
    ]) m.dispose();
  }
}
