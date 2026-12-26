import * as THREE from 'three';
import type { Forno } from '../world/forno';
import { NORMAL_DO_RELEVO, RUIDOS } from '../world/receitas';

/**
 * As duas folhas de figurinhas do combate, assadas pela placa na tela de
 * carregamento: 4 x 4 quadros cada, numa textura so' pra cada familia.
 *
 * Uma folha so' e' o que deixa toda a poeira do jogo sair num desenho, e todo
 * buraco de bala noutro. Os 90 buracos de antes eram 90 malhas, com 90 materiais.
 */
export interface Folhas {
  /** Vermelho: quanto ha' de po' ali. Verde: claro-escuro (ou calor, no fogo). */
  nuvens: THREE.Texture;
  marcas: { map: THREE.Texture; normalMap: THREE.Texture; orm: THREE.Texture };
}

/** Quadros da folha de nuvens. */
export const NUVEM = {
  po: [0, 1, 2, 3], leque: [4, 5], estrela: 6, lingua: 7, fogo: [8, 9], brilho: 10, gotas: 11, agua: [12, 13],
} as const;

/** Quadros da folha de marcas. */
export const MARCA = {
  concreto: [0, 1, 2], tijolo: [3], metal: [4, 5], madeira: [6, 7], reboco: [8, 9], risco: [10], queimado: [11],
  sangue: [12, 13, 14], vidro: [15],
} as const;

/** Lado de um quadro da folha de marcas, em metros: e' a escala do relevo. */
const METROS_DO_QUADRO = 0.2;

const QUADRO = /* glsl */`
  varying vec2 vUv;
  // Quadro (0 a 15, de baixo pra cima) e o ponto dentro dele, de -1 a 1.
  int quadro(out vec2 p) {
    vec2 g = vUv * 4.0, c = floor(g);
    p = (g - c) * 2.0 - 1.0;
    return int(c.y) * 4 + int(c.x);
  }
  // Ruido em volta de um centro, sem emenda onde o angulo da' a volta.
  float roda(float a, float n, float s) { return ruido(vec2(a / 6.2831853 * n, s * 7.3), vec2(n, 97.0)); }`;

const FRAG_NUVENS = /* glsl */`
  ${RUIDOS}
  ${QUADRO}
  // Ruido torcido por ele mesmo: some a grade do ruido de valor, ficam fiapos.
  float fiapo(vec2 q, float per, int o) {
    vec2 t = vec2(nuvem(q + 0.17, per * 0.5, 3), nuvem(q + 0.71, per * 0.5, 3)) - 0.5;
    return nuvem(q + t * 0.9 / sqrt(per), per, o);
  }
  // Bola de po': gomos somados, cada um claro em cima e escuro embaixo, com a borda
  // desfiada. O degrade' largo do vermelho e' de proposito — a nuvem morre se
  // DESFAZENDO (o corte sobe), e nao ficando transparente por igual.
  vec2 bola(vec2 p, float s) {
    float r = length(p), d = 0.0, luz = 0.0, peso = 0.001;
    vec2 q = p * 0.5 + 0.5;
    float n = fiapo(q * 0.9 + s * 0.37, 5.0, 5), m = fiapo(q + s * 0.71, 11.0, 4);
    vec2 pp = p + (vec2(n, m) - 0.5) * 0.34;
    for (int i = 0; i < 11; i++) {
      vec2 k = sorteio2(vec2(float(i) + 0.3, s * 3.0)) * 2.0 - 1.0;
      vec2 o = k * 0.46;
      float t = 0.26 + 0.24 * sorteio(vec2(s, float(i) + 7.0));
      float g = max(1.0 - dot(pp - o, pp - o) / (t * t), 0.0);
      d += g * 0.62;
      luz += g * g * (0.5 + 0.62 * (pp.y - o.y) / t);
      peso += g * g;
    }
    d = 1.0 - exp(-d * 1.25);
    d = d * (0.72 + 0.56 * n) - (1.0 - d) * 0.35 * (1.0 - n);
    return vec2(d * smoothstep(1.0, 0.7, r), mix(0.5, luz / peso, 0.75) + (m - 0.5) * 0.55);
  }
  // Jato que sai do pe' do quadro pra cima: um cone de po' com riscas de terra dentro.
  vec2 leque(vec2 p, float s, float abre, float grosso) {
    vec2 q = p - vec2(0.0, -0.93);
    float r = length(q) / 1.86, a = atan(q.x, q.y);
    float raio = ruido(vec2(a * grosso + 40.0 + s * 31.0, r * 1.2 + s), vec2(256.0));
    float fino = fiapo(p * 0.5 + 0.5 + s * 0.29, 9.0, 4);
    float vai = 0.42 + 0.58 * raio;
    float lado = smoothstep(abre * (0.7 + 0.6 * raio), abre * 0.15, abs(a));
    float d = lado * smoothstep(vai, vai * 0.1, r) * mix(1.0, 0.35 + 1.1 * raio, smoothstep(0.05, 0.5, r)) * (0.55 + 0.8 * fino);
    return vec2(d * smoothstep(0.0, 0.05, r), 0.3 + 0.7 * fino);
  }
  vec2 estrela(vec2 p, float s) {
    float r = length(p), a = atan(p.y, p.x) + 3.14159265;
    float e = roda(a, 11.0, s), g = roda(a, 23.0, s + 3.0);
    float ponta = 0.22 + 0.76 * max(pow(e, 2.6) * 1.5, pow(g, 6.0) * 1.2);
    float d = pow(clamp(1.0 - r / min(ponta, 0.98), 0.0, 1.0), 1.1) + exp(-r * r * 13.0);
    return vec2(d * smoothstep(1.0, 0.85, r), 1.2 - r * 1.3);
  }
  // Lingua de fogo saindo do cano, vista de lado.
  vec2 lingua(vec2 p, float s) {
    float y = (p.y + 0.95) / 1.9;
    float n = fiapo(vec2(p.x * 0.5 + 0.5, p.y * 0.3 + 0.5) + s, 5.0, 4);
    float larg = 0.34 * sin(clamp(pow(max(y, 0.0), 0.62), 0.0, 1.0) * 3.14159265) * (0.5 + 1.1 * n) + 0.05;
    float d = smoothstep(larg, larg * 0.1, abs(p.x + (n - 0.5) * 0.4 * y)) * smoothstep(0.0, 0.05, y) * smoothstep(1.0, 0.4, y + (n - 0.5) * 0.7);
    return vec2(d, 1.2 - y * 0.95 - abs(p.x) * 1.5);
  }
  vec2 fogo(vec2 p, float s) {
    vec2 b = bola(p, s);
    vec2 q = p * 0.5 + 0.5;
    float crista = 1.0 - abs(fiapo(q + s * 0.53, 5.0, 5) * 2.0 - 1.0);
    return vec2(b.x * 1.15, clamp(pow(crista, 4.0) * 0.8 + 0.42 * b.y + 0.12 - length(p) * 0.3, 0.0, 1.0));
  }
  vec2 gotas(vec2 p, float s) {
    float d = 0.0;
    for (int i = 0; i < 34; i++) {
      vec2 o = sorteio2(vec2(float(i) * 3.1 + s, s * 5.0)) * 2.0 - 1.0;
      o *= 0.86 * sqrt(sorteio(vec2(float(i), s + 9.0)));
      float t = mix(0.02, 0.11, pow(sorteio(vec2(s + 1.0, float(i))), 3.0));
      d = max(d, smoothstep(t, t * 0.45, length(p - o)));
    }
    return vec2(d, 0.6);
  }
  void main() {
    vec2 p;
    int c = quadro(p);
    float s = float(c) + 1.0;
    vec2 v = c < 4 ? bola(p, s) : c < 6 ? leque(p, s, 0.62, 9.0) : c == 6 ? estrela(p, s) : c == 7 ? lingua(p, s)
      : c < 10 ? fogo(p, s) : c == 10 ? vec2(exp(-dot(p, p) * 5.0) * smoothstep(1.0, 0.7, length(p)), 1.0)
      : c == 11 ? gotas(p, s) : c < 14 ? leque(p, s, 0.5, 16.0) : bola(p, s);
    gl_FragColor = vec4(clamp(v, 0.0, 1.0), 0.0, 1.0);
  }`;

const MARCAS = /* glsl */`
  struct Marca { float altura; vec3 cor; float aspereza; float metal; float alfa; };

  // Rachadura saindo da beirada da lasca pra fora, cada uma num angulo.
  float rachas(vec2 p, float s, float borda) {
    float d = 0.0, r = length(p), a = atan(p.y, p.x);
    for (int i = 0; i < 6; i++) {
      float ai = (float(i) + sorteio(vec2(float(i), s))) * 1.0472;
      float vai = borda + 0.1 + 0.38 * sorteio(vec2(s, float(i) + 3.0));
      float da = a - ai + (ruido(vec2(r * 9.0 + float(i) * 5.0, s), vec2(97.0)) - 0.5) * 0.5;
      da = abs(mod(da + 3.14159265, 6.2831853) - 3.14159265) * r;
      d = max(d, smoothstep(0.022, 0.006, da + max(r - vai + 0.12, 0.0) * 0.1) * step(r, vai) * step(borda * 0.7, r));
    }
    return d;
  }

  // Lasca arrancada em volta do furo: material novo, claro, com po' espalhado em volta.
  Marca cratera(vec2 p, float s, vec3 dentro, vec3 po, float fundo, float furo, float tamanho, float racha) {
    float r = length(p), a = atan(p.y, p.x) + 3.14159265;
    float n = nuvem(p * 0.5 + s * 0.61, 14.0, 4), g = nuvem(p * 0.5 + s * 0.23, 40.0, 3);
    float borda = tamanho * (0.6 + 0.5 * roda(a, 6.0, s) + 0.25 * roda(a, 17.0, s + 4.0));
    float k = 1.0 - smoothstep(borda * 0.86, borda, r + (n - 0.5) * 0.12);
    float f = 1.0 - smoothstep(furo * 0.65, furo, r + (n - 0.5) * 0.07);
    float t = racha * rachas(p, s, borda) * (1.0 - k);
    Marca m;
    m.altura = -k * fundo * (0.3 + 0.7 * (1.0 - r / max(borda, 0.01))) * (0.55 + 0.9 * n) - f * 0.014 - t * 0.003;
    m.cor = mix(po, dentro * (0.62 + 0.4 * n + 0.36 * g), k);
    m.cor = mix(m.cor, vec3(0.012), max(f * 0.95, t * 0.8));
    m.aspereza = 0.95;
    m.metal = 0.0;
    float halo = exp(-max(r - borda, 0.0) * 6.5) * smoothstep(1.0, 0.6, r) * (0.45 + 0.9 * (n - 0.3));
    m.alfa = max(max(k, t * 0.75), clamp(halo * 0.5, 0.0, 1.0));
    return m;
  }

  // Chapa furada: aco a' mostra em volta de um furo preto, com a beirada virada pra fora.
  Marca furo(vec2 p, float s) {
    float r = length(p), a = atan(p.y, p.x) + 3.14159265;
    float n = nuvem(p * 0.5 + s * 0.41, 18.0, 4);
    float boca = 0.17 * (0.8 + 0.4 * roda(a, 5.0, s));
    float nu = 0.42 * (0.62 + 0.75 * roda(a, 9.0, s + 1.0));
    float k = 1.0 - smoothstep(nu * 0.9, nu, r + (n - 0.5) * 0.06);
    float f = 1.0 - smoothstep(boca * 0.85, boca, r);
    Marca m;
    float gola = exp(-pow((r - boca * 1.25) / 0.05, 2.0));
    m.altura = gola * 0.0035 - k * 0.0012 - f * 0.02;
    m.cor = mix(vec3(0.03, 0.027, 0.025), vec3(0.5, 0.49, 0.47) * (0.75 + 0.5 * n), k);
    m.cor = mix(m.cor, vec3(0.006), f);
    m.aspereza = mix(0.7, 0.32 + 0.25 * n, k);
    m.metal = k * (1.0 - f) * 0.92;
    float fuligem = exp(-max(r - nu, 0.0) * 5.0) * smoothstep(1.0, 0.55, r) * (0.3 + 0.7 * n);
    m.alfa = max(k, clamp(fuligem * 0.62, 0.0, 1.0));
    return m;
  }

  // Madeira lasca ao longo do veio: o rasgo claro e' bem mais alto que largo.
  Marca lasca(vec2 p, float s) {
    float veio = ruido(vec2(p.x * 16.0 + 50.0 + s * 9.0, s), vec2(256.0));
    float fio = ruido(vec2(p.x * 46.0 + 90.0 + s * 5.0, p.y * 3.0 + 9.0), vec2(512.0));
    float vai = 0.24 + 0.62 * veio * smoothstep(0.42, 0.0, abs(p.x));
    float k = smoothstep(vai, vai * 0.82, abs(p.y + (sorteio(vec2(s, 2.0)) - 0.5) * 0.2)) * smoothstep(0.4, 0.24, abs(p.x) + (fio - 0.5) * 0.12);
    float r = length(p * vec2(1.0, 0.82));
    float f = 1.0 - smoothstep(0.1, 0.16, r + (fio - 0.5) * 0.08);
    Marca m;
    m.altura = -k * 0.005 * (0.3 + fio) - f * 0.016;
    m.cor = mix(vec3(0.52, 0.34, 0.17), vec3(0.36, 0.21, 0.1), fio) * (0.8 + 0.4 * veio);
    m.cor = mix(m.cor, vec3(0.015, 0.01, 0.006), max(f, smoothstep(0.3, 0.1, r) * 0.45));
    m.aspereza = 0.9;
    m.metal = 0.0;
    m.alfa = max(k, f);
    return m;
  }

  // Bala que so' raspou na chapa: risco comprido, limpo.
  Marca raspao(vec2 p, float s) {
    float n = ruido(vec2(p.y * 22.0 + 40.0, p.x * 3.0 + 9.0), vec2(256.0));
    float larg = 0.085 * sqrt(max(1.0 - p.x * p.x * 1.2, 0.0)) * (0.7 + 0.6 * n);
    float k = smoothstep(larg, larg * 0.7, abs(p.y + sin(p.x * 3.0) * 0.02)) * smoothstep(0.92, 0.7, abs(p.x));
    Marca m;
    m.altura = -k * 0.0016;
    m.cor = vec3(0.56, 0.55, 0.53) * (0.7 + 0.5 * n);
    m.aspereza = 0.3 + 0.2 * n;
    m.metal = 0.92;
    m.alfa = max(k, smoothstep(larg * 3.0, larg, abs(p.y)) * smoothstep(0.95, 0.5, abs(p.x)) * 0.0);
    return m;
  }

  Marca queimado(vec2 p, float s) {
    float r = length(p), a = atan(p.y, p.x) + 3.14159265;
    float n = nuvem(p * 0.5 + s * 0.3, 8.0, 5);
    float raio = roda(a, 21.0, s) * 0.5 + roda(a, 47.0, s) * 0.5;
    float d = 1.0 - smoothstep(0.1, 0.62 + 0.36 * raio, r + (n - 0.5) * 0.35);
    Marca m;
    m.altura = 0.0;
    m.cor = mix(vec3(0.03, 0.027, 0.024), vec3(0.1, 0.092, 0.082), smoothstep(0.35, 0.0, r) * n);
    m.aspereza = 1.0;
    m.metal = 0.0;
    m.alfa = clamp(d * 1.05, 0.0, 0.9) * smoothstep(1.0, 0.86, r);
    return m;
  }

  // Vidro: furinho, po' branco em volta e a teia de trincas.
  Marca vidro(vec2 p, float s) {
    float r = length(p), a = atan(p.y, p.x) + 3.14159265;
    float d = 0.0, passo = 6.2831853 / 13.0;
    for (int i = 0; i < 13; i++) {
      float ai = (float(i) + 0.75 * sorteio(vec2(float(i), s))) * passo, vai = 0.35 + 0.6 * sorteio(vec2(s, float(i) + 1.0));
      float da = abs(mod(a - ai + (ruido(vec2(r * 6.0 + float(i) * 3.0, s), vec2(97.0)) - 0.5) * 0.22 + 3.14159265, 6.2831853) - 3.14159265) * r;
      d = max(d, smoothstep(0.013, 0.003, da) * step(r, vai) * (1.0 - 0.5 * r / vai));
    }
    // Os aneis ligam uma trinca na outra em linha reta, e nem todos fecham.
    float gomo = floor(a / passo), reta = cos((fract(a / passo) - 0.5) * passo) / cos(passo * 0.5);
    for (int i = 0; i < 3; i++) {
      float ri = 0.2 + 0.2 * float(i) + 0.09 * sorteio(vec2(gomo, float(i) + s));
      d = max(d, smoothstep(0.011, 0.003, abs(r * reta - ri)) * step(0.45, sorteio(vec2(gomo + 0.5, float(i) * 3.0 + s))) * 0.8);
    }
    float moido = exp(-r * 11.0) * (0.6 + 0.8 * nuvem(p * 0.5 + s, 40.0, 3)), f = 1.0 - smoothstep(0.035, 0.05, r);
    Marca m;
    m.altura = -d * 0.0012 - f * 0.01;
    m.cor = mix(vec3(0.72, 0.77, 0.79), vec3(0.02), f);
    m.aspereza = 0.42;
    m.metal = 0.0;
    m.alfa = clamp(max(d * 0.8, max(moido, f)), 0.0, 1.0);
    return m;
  }

  // Sangue na parede: um borrao, riscas saindo dele e gotas soltas em volta.
  Marca sangue(vec2 p, float s) {
    float r = length(p), a = atan(p.y, p.x) + 3.14159265;
    float n = nuvem(p * 0.5 + s * 0.47, 9.0, 4);
    float raio = 0.2 + 0.2 * roda(a, 7.0, s) + 0.5 * pow(roda(a, 23.0, s + 6.0), 5.0);
    float d = smoothstep(raio, raio * 0.86, r + (n - 0.5) * 0.12);
    for (int i = 0; i < 26; i++) {
      float ai = 6.2831853 * sorteio(vec2(float(i) + 0.5, s)), ri = 0.3 + 0.62 * sorteio(vec2(s, float(i) + 0.5));
      vec2 q = p - vec2(cos(ai), sin(ai)) * ri;
      // Gota que voou longe bate de lado: sai comprida, apontando pro centro.
      vec2 e = vec2(dot(q, vec2(cos(ai), sin(ai))) * 0.55, dot(q, vec2(-sin(ai), cos(ai))));
      float t = mix(0.012, 0.055, pow(sorteio(vec2(float(i), s + 2.0)), 2.0));
      d = max(d, smoothstep(t, t * 0.7, length(e)));
    }
    Marca m;
    m.altura = d * 0.0008;
    m.cor = mix(vec3(0.13, 0.008, 0.006), vec3(0.05, 0.003, 0.003), n);
    m.aspereza = 0.3 + 0.3 * n;
    m.metal = 0.0;
    m.alfa = d * smoothstep(1.0, 0.93, r) * 0.94;
    return m;
  }

  Marca marca() {
    vec2 p;
    int c = quadro(p);
    float s = float(c) + 1.0;
    if (c < 3) return cratera(p, s, vec3(0.47, 0.45, 0.415), vec3(0.42, 0.4, 0.37), 0.011, 0.13, 0.44, 1.0);
    if (c == 3) return cratera(p, s, vec3(0.42, 0.17, 0.1), vec3(0.4, 0.24, 0.17), 0.013, 0.14, 0.5, 0.6);
    if (c < 6) return furo(p, s);
    if (c < 8) return lasca(p, s);
    if (c < 10) return cratera(p, s, vec3(0.5, 0.47, 0.42), vec3(0.58, 0.55, 0.5), 0.006, 0.11, 0.56, 0.35);
    if (c == 10) return raspao(p, s);
    if (c == 11) return queimado(p, s);
    if (c == 15) return vidro(p, s);
    return sangue(p, s);
  }`;

/** `lado`: das duas folhas, em pixels. */
export function assarFolhas(forno: Forno, lado: number, anisotropia: number): Folhas {
  const macia = {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: anisotropia,
  } as const;
  const nuvens = forno.pintar(FRAG_NUVENS, lado, lado, { ...macia, anisotropy: 1 });

  const base = `#define METROS ${(METROS_DO_QUADRO * 4).toFixed(3)}\n#define LADO ${lado.toFixed(1)}\n${RUIDOS}\n${QUADRO}\n${MARCAS}\n`;
  const altura = forno.pintar(`${base}
    void main() { gl_FragColor = vec4(marca().altura, 0.0, 0.0, 1.0); }`, lado, lado, {
    type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
  });
  const map = forno.pintar(`${base}
    void main() { Marca m = marca(); gl_FragColor = vec4(m.cor, m.alfa); }`, lado, lado, { ...macia, colorSpace: THREE.SRGBColorSpace });
  const orm = forno.pintar(`${base}
    void main() { Marca m = marca(); gl_FragColor = vec4(1.0, m.aspereza, m.metal, 1.0); }`, lado, lado, macia);
  const normal = forno.pintar(`#define METROS ${(METROS_DO_QUADRO * 4).toFixed(3)}\n#define LADO ${lado.toFixed(1)}\n${NORMAL_DO_RELEVO}`,
    lado, lado, macia, { tAltura: { value: altura.texture } });
  altura.dispose();
  return { nuvens: nuvens.texture, marcas: { map: map.texture, normalMap: normal.texture, orm: orm.texture } };
}
