/**
 * As receitas das superficies, em GLSL. Quem roda e' o `forno.ts`.
 *
 * Cada uma define `Superficie superficie(vec2 uv)` com uv de 0 a 1, e TEM que
 * emendar nas bordas: por isso todo ruido aqui e' periodico (`per` inteiro). A
 * altura e' em metros de verdade, e a cor e' o albedo linear — concreto velho
 * devolve uns 30% da luz, tijolo uns 15%. Com albedo escuro demais a sombra vira
 * noite, por mais luz ambiente que se ponha.
 *
 * As superficies pintadas (`PINTADAS`) nao trazem a cor da tinta: ela vem do
 * vertice, entao uma textura so' veste o galpao azul, o conteiner vermelho e o
 * guindaste amarelo.
 */
export type NomeDaSuperficie = 'piso' | 'concreto' | 'tijolo' | 'chapa' | 'reboco' | 'madeira' | 'aco' | 'casco';

export const RUIDOS = /* glsl */`
  // Superficie pintada guarda duas coisas separadas: em tinta, quanta tinta ha' ali
  // (vezes o claro-escuro dela); em cor, o que aparece por baixo (ferro, reboco,
  // sujeira). O material soma cor + tinta x cor da peca. Assim ferrugem nao e'
  // multiplicada por azul, e a conta e' linear: vale igual na textura encolhida ao
  // longe, onde guardar as duas misturadas dava um halo branco em cada mancha.
  struct Superficie { float altura; vec3 cor; float aspereza; float metal; float tinta; };
  Superficie pintada(Superficie s, float claro, vec3 baixo, float falta) {
    s.tinta = claro * (1.0 - falta);
    s.cor = baixo * falta;
    return s;
  }

  float sorteio(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1030) + 0.0137);
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x * 7.13);
  }
  vec2 sorteio2(vec2 p) { return vec2(sorteio(p + 3.7), sorteio(p + 91.3)); }

  // Ruido de valor com periodo: o vizinho da borda direita e' o da esquerda.
  float ruido(vec2 p, vec2 per) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    vec2 a = mod(i, per), b = mod(i + 1.0, per);
    return mix(mix(sorteio(a), sorteio(vec2(b.x, a.y)), f.x),
               mix(sorteio(vec2(a.x, b.y)), sorteio(b), f.x), f.y);
  }
  float nuvem(vec2 uv, float per, int oitavas) {
    float s = 0.0, a = 0.5, t = 0.0;
    for (int i = 0; i < oitavas; i++) {
      s += a * ruido(uv * per + float(i) * 17.0, vec2(per));
      t += a; a *= 0.5; per *= 2.0;
    }
    return s / t;
  }
  // Esticado: escorrido, veio de madeira, risco.
  float nuvemXY(vec2 uv, vec2 per, int oitavas) {
    float s = 0.0, a = 0.5, t = 0.0;
    for (int i = 0; i < oitavas; i++) {
      s += a * ruido(uv * per + float(i) * 17.0, per);
      t += a; a *= 0.5; per *= 2.0;
    }
    return s / t;
  }
  // Distancia pra borda entre celulas: rachadura, lasca de tinta.
  float trinca(vec2 uv, float per) {
    vec2 p = uv * per, i = floor(p), f = fract(p);
    float d1 = 9.0, d2 = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = sorteio2(mod(i + g, per));
      float d = length(g + o - f);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return d2 - d1;
  }
  // Bolinha por celula: furo, parafuso, brita. Devolve a distancia em celulas.
  float pingo(vec2 uv, float per, float chance, out float sorte) {
    vec2 p = uv * per, i = floor(p), f = fract(p);
    vec2 c = mod(i, per);
    sorte = sorteio(c + 51.0);
    if (sorte > chance) return 9.0;
    return length(f - 0.25 - 0.5 * sorteio2(c));
  }
  float faixa(float x, float c, float meia, float suave) {
    return 1.0 - smoothstep(meia - suave, meia + suave, abs(x - c));
  }
  // Distancia (0 a 0.5) pra linha mais proxima de uma grade de n divisoes.
  float grade(float x, float n) { float f = fract(x * n); return min(f, 1.0 - f) / n; }`;

/** Normal a partir da altura, com a inclinacao medida em metros. */
export const NORMAL_DO_RELEVO = /* glsl */`
  uniform highp sampler2D tAltura;
  varying vec2 vUv;
  float a(vec2 d) { return texture2D(tAltura, vUv + d / LADO).r; }
  void main() {
    float passo = METROS / LADO;
    float dx = (a(vec2(1.0, 0.0)) - a(vec2(-1.0, 0.0))) / (2.0 * passo);
    float dy = (a(vec2(0.0, 1.0)) - a(vec2(0.0, -1.0))) / (2.0 * passo);
    gl_FragColor = vec4(normalize(vec3(-dx, -dy, 1.0)) * 0.5 + 0.5, 1.0);
  }`;

/** As que levam tinta: nelas o alfa da textura e' a camada de tinta. */
export const PINTADAS: ReadonlySet<NomeDaSuperficie> = new Set(['chapa', 'reboco', 'aco', 'casco']);

export const RECEITAS: Record<NomeDaSuperficie, { metros: number; dobro?: boolean; codigo: string }> = {
  // Laje do patio: placas de 3 m com junta serrada, brita aparente onde o
  // concreto gastou, rachadura e mancha de oleo.
  piso: {
    metros: 6, dobro: true, codigo: /* glsl */`
    Superficie superficie(vec2 uv) {
      vec2 placa = floor(uv * 2.0);
      float tom = sorteio(placa + 7.0);
      float g = nuvem(uv, 6.0, 7);
      float fino = nuvem(uv, 96.0, 4);
      float gasto = smoothstep(0.52, 0.68, nuvem(uv + 0.31, 5.0, 5));
      float sorte;
      float brita = pingo(uv, 260.0, 0.75, sorte);
      float pedra = smoothstep(0.34, 0.2, brita) * gasto;
      float junta = min(grade(uv.x, 2.0), grade(uv.y, 2.0)) * METROS;
      float vao = 1.0 - smoothstep(0.004, 0.009, junta);
      float lasca = (1.0 - smoothstep(0.01, 0.045, junta + (fino - 0.5) * 0.05)) * smoothstep(0.45, 0.7, g);
      float zona = smoothstep(0.5, 0.62, nuvem(uv + 0.7, 3.0, 3));
      float rach = (1.0 - smoothstep(0.0, 0.016, trinca(uv + (vec2(g, fino) - 0.5) * 0.06, 4.0))) * zona;
      float oleo = smoothstep(0.66, 0.8, nuvem(uv + 0.13, 4.0, 5));

      Superficie s;
      s.altura = (g - 0.5) * 0.006 + (fino - 0.5) * 0.0016 + pedra * 0.0016 - gasto * 0.0015
        - vao * 0.012 - lasca * 0.007 - rach * 0.006;
      vec3 c = mix(vec3(0.27, 0.262, 0.245), vec3(0.36, 0.35, 0.325), g);
      c *= 0.9 + tom * 0.2;
      c *= 0.86 + fino * 0.28;
      c = mix(c, mix(vec3(0.2, 0.19, 0.175), vec3(0.42, 0.4, 0.37), sorte * 1.3), pedra * 0.55);
      c = mix(c, c * vec3(0.42, 0.4, 0.38), oleo * 0.75);
      c *= 1.0 - max(vao, rach) * 0.72;
      s.cor = c;
      s.aspereza = mix(0.86, 0.95, fino) - oleo * 0.38;
      s.metal = 0.0;
      s.tinta = 0.0;
      return s;
    }` },

  // Painel de concreto moldado: furo do tirante nos quatro cantos, junta a cada
  // 3 m, bolha de ar, escorrido e remendo.
  concreto: {
    metros: 6, codigo: /* glsl */`
    Superficie superficie(vec2 uv) {
      vec2 painel = floor(uv * 2.0), q = fract(uv * 2.0);
      float tom = sorteio(painel + 21.0);
      float g = nuvem(uv, 5.0, 6);
      float fino = nuvem(uv, 80.0, 4);
      float junta = min(grade(uv.x, 2.0), grade(uv.y, 2.0)) * METROS;
      float vao = 1.0 - smoothstep(0.006, 0.013, junta);
      // Tirante da forma.
      vec2 t = (abs(q - 0.5) - 0.29) * 3.0;
      float furo = length(t);
      float cone = 1.0 - smoothstep(0.018, 0.026, furo);
      float sorte;
      float bolha = smoothstep(0.24, 0.1, pingo(uv, 90.0, 0.16, sorte));
      float escorre = smoothstep(0.52, 0.85, nuvemXY(uv, vec2(36.0, 2.0), 4)) * smoothstep(0.35, 1.0, q.y);
      float remendo = smoothstep(0.7, 0.72, nuvem(uv + 0.4, 3.0, 3));
      float rach = (1.0 - smoothstep(0.0, 0.012, trinca(uv + (vec2(g, fino) - 0.5) * 0.08, 3.0)))
        * smoothstep(0.58, 0.7, nuvem(uv + 0.9, 3.0, 2));

      Superficie s;
      s.altura = (g - 0.5) * 0.005 + (fino - 0.5) * 0.0011 - vao * 0.014 - cone * 0.012 - bolha * 0.0035 - rach * 0.005 + remendo * 0.0012;
      vec3 c = mix(vec3(0.33, 0.32, 0.3), vec3(0.45, 0.435, 0.405), g);
      c *= 0.88 + tom * 0.2;
      c *= 0.92 + fino * 0.16;
      c = mix(c, c * vec3(1.1, 1.09, 1.06), remendo * 0.7);
      c = mix(c, c * vec3(0.5, 0.47, 0.43), escorre * 0.65);
      c *= 1.0 - max(max(vao, cone), max(bolha * 0.6, rach)) * 0.65;
      s.cor = c;
      s.aspereza = 0.82 + fino * 0.14;
      s.metal = 0.0;
      s.tinta = 0.0;
      return s;
    }` },

  // Tijolo a` vista, 24 x 7,2 cm com argamassa, cada um com o proprio forno.
  tijolo: {
    metros: 2.88, codigo: /* glsl */`
    Superficie superficie(vec2 uv) {
      vec2 p = uv * vec2(12.0, 40.0);
      float fiada = floor(p.y);
      p.x += 0.5 * mod(fiada, 2.0);
      vec2 id = vec2(mod(floor(p.x), 12.0), fiada);
      vec2 f = fract(p);
      float fino = nuvem(uv, 64.0, 5);
      float g = nuvem(uv, 4.0, 5);
      vec2 borda = min(f, 1.0 - f) * vec2(0.24, 0.072);
      float d = min(borda.x, borda.y) + (fino - 0.5) * 0.004;
      float corpo = smoothstep(0.0035, 0.0075, d);
      float tom = sorteio(id + 5.0), sorte = sorteio(id + 77.0);
      float salitre = smoothstep(0.55, 0.8, nuvem(uv + 0.2, 5.0, 5));

      Superficie s;
      s.altura = corpo * (0.007 + (tom - 0.5) * 0.0025) + (fino - 0.5) * 0.0022;
      vec3 barro = mix(vec3(0.24, 0.085, 0.05), vec3(0.4, 0.165, 0.095), tom);
      barro = mix(barro, vec3(0.13, 0.075, 0.06), step(0.88, sorte));
      barro = mix(barro, vec3(0.43, 0.24, 0.15), step(sorte, 0.08));
      barro *= 0.78 + fino * 0.44;
      vec3 massa = vec3(0.36, 0.335, 0.3) * (0.75 + fino * 0.4);
      vec3 c = mix(massa, barro, corpo);
      c = mix(c, vec3(0.5, 0.47, 0.43), salitre * 0.22);
      c *= 0.82 + g * 0.36;
      s.cor = c;
      s.aspereza = 0.86 + fino * 0.1;
      s.metal = 0.0;
      s.tinta = 0.0;
      return s;
    }` },

  // Chapa trapezoidal: galpao e conteiner. Nervura a cada 25 cm, parafuso com
  // arruela, emenda, e ferrugem comendo a tinta de baixo pra cima.
  chapa: {
    metros: 3, codigo: /* glsl */`
    float corroi(vec2 uv) {
      vec2 pf = vec2(fract(uv.x * 12.0) - 0.88, (fract(uv.y * 2.0 + 0.95) - 0.0) * 6.0) * 0.25;
      float par = 1.0 - smoothstep(0.0, 0.06, length(pf));
      float beira = 1.0 - smoothstep(0.0, 0.03, abs(uv.y - 0.5));
      float pe = 1.0 - smoothstep(0.0, 0.05, uv.y) + smoothstep(0.97, 1.0, uv.y) * 0.5;
      return nuvem(uv + 0.17, 13.0, 6) + 0.13 * par + 0.055 * beira + 0.07 * pe;
    }
    Superficie superficie(vec2 uv) {
      float x = fract(uv.x * 12.0);
      float perfil = smoothstep(0.08, 0.2, x) - smoothstep(0.58, 0.7, x);
      float fino = nuvem(uv, 64.0, 5);
      float g = nuvem(uv, 4.0, 5);
      float emenda = 1.0 - smoothstep(0.0015, 0.004, abs(uv.y - 0.5) * METROS);
      float aba = step(uv.y, 0.5);
      // Parafusos numa fileira por emenda, no fundo da onda.
      vec2 pf = vec2(fract(uv.x * 12.0) - 0.88, (uv.y - 0.525) * 12.0) * 0.25;
      float cabeca = 1.0 - smoothstep(0.009, 0.012, length(pf));
      float falha = corroi(uv);
      float onde = smoothstep(0.735, 0.76, falha + (fino - 0.5) * 0.06);
      float volta = smoothstep(0.69, 0.75, falha);
      // O que escorre: a ferrugem que esta' ACIMA daqui, sumindo com a descida.
      float pinga = 0.0;
      for (int i = 1; i <= 7; i++) {
        float d = float(i) / 7.0;
        pinga = max(pinga, smoothstep(0.72, 0.76, corroi(uv + vec2(0.0, d * 0.11))) * (1.0 - d));
      }
      pinga *= 0.35 + 0.65 * smoothstep(0.4, 0.65, nuvemXY(uv, vec2(90.0, 3.0), 3));
      float escorre = smoothstep(0.6, 0.9, nuvemXY(uv, vec2(48.0, 3.0), 4));
      float risco = smoothstep(0.8, 0.86, nuvemXY(uv + 0.3, vec2(6.0, 160.0), 3));

      Superficie s;
      s.altura = perfil * 0.03 + aba * 0.0015 + cabeca * 0.004 - onde * 0.0006 + (g - 0.5) * 0.004;
      float claro = 0.86 * (0.84 + fino * 0.14 + g * 0.14) * (1.0 - emenda * 0.5) * (1.0 - escorre * 0.3);
      vec3 ferrugem = mix(vec3(0.33, 0.135, 0.055), vec3(0.13, 0.055, 0.032), fino);
      float suja = max(volta * 0.5, pinga * 0.6);
      // Do mais fraco pro mais forte: risco no fundo cinza, mancha, ferro.
      vec3 baixo = mix(mix(vec3(0.5), vec3(0.34, 0.15, 0.065), step(0.02, suja)), ferrugem, onde);
      float falta = max(max(risco * 0.3, suja), onde);
      s.aspereza = mix(0.46 + fino * 0.16 + max(escorre * 0.15, suja * 0.3), 0.95, onde);
      s.metal = 0.12 * (1.0 - falta);
      return pintada(s, claro, baixo, falta);
    }` },

  // Reboco pintado: ondulado de desempenadeira, tinta descascando no concreto.
  reboco: {
    metros: 4, codigo: /* glsl */`
    Superficie superficie(vec2 uv) {
      float g = nuvem(uv, 5.0, 6);
      float fino = nuvem(uv, 72.0, 5);
      float casca = nuvem(uv + 0.23, 6.0, 6) + (fino - 0.5) * 0.12;
      float caiu = smoothstep(0.66, 0.675, casca);
      float beira = smoothstep(0.645, 0.665, casca) - caiu;
      float rach = (1.0 - smoothstep(0.0, 0.01, trinca(uv + (vec2(g, fino) - 0.5) * 0.07, 5.0))) * smoothstep(0.5, 0.66, g);
      float escorre = smoothstep(0.58, 0.9, nuvemXY(uv, vec2(40.0, 2.0), 4));

      Superficie s;
      s.altura = (g - 0.5) * 0.01 + (fino - 0.5) * 0.0016 - caiu * 0.0032 + beira * 0.0009 - rach * 0.003;
      float claro = 0.84 * (0.86 + g * 0.16 + fino * 0.06) * (1.0 - escorre * 0.3) * (1.0 - rach * 0.5);
      vec3 massa = vec3(0.42, 0.4, 0.37) * (0.75 + fino * 0.45);
      vec3 baixo = mix(vec3(0.2, 0.17, 0.13), massa, caiu);
      s.aspereza = mix(0.72, 0.93, caiu);
      s.metal = 0.0;
      return pintada(s, claro, baixo, max(caiu, escorre * 0.22));
    }` },

  // Tabua serrada, oito por volta: veio, no', prego e fresta.
  madeira: {
    metros: 1.6, codigo: /* glsl */`
    Superficie superficie(vec2 uv) {
      float n = floor(uv.y * 8.0), f = fract(uv.y * 8.0);
      float tom = sorteio(vec2(n, 3.0));
      float corte = fract(uv.x + tom);
      float fino = nuvem(uv, 60.0, 4);
      vec2 v = uv + vec2(tom * 0.37, 0.0);
      float torto = nuvem(vec2(v.x, uv.y), 5.0, 3);
      float veio = nuvemXY(vec2(v.x, uv.y + (torto - 0.5) * 0.06), vec2(5.0, 120.0), 4);
      float anel = 0.5 + 0.5 * sin((uv.y * 8.0 + torto * 3.0 + tom * 9.0) * 26.0);
      float fresta = 1.0 - smoothstep(0.003, 0.007, min(f, 1.0 - f) * 0.2);
      float topo = 1.0 - smoothstep(0.002, 0.005, min(corte, 1.0 - corte) * METROS);
      vec2 pr = vec2(min(corte, 1.0 - corte) * METROS - 0.035, (abs(f - 0.5) - 0.26) * 0.2);
      float prego = 1.0 - smoothstep(0.0045, 0.0065, length(pr));

      Superficie s;
      s.altura = -max(fresta, topo) * 0.011 + (veio - 0.5) * 0.0026 + (tom - 0.5) * 0.003 - prego * 0.001;
      vec3 c = mix(vec3(0.2, 0.135, 0.08), vec3(0.42, 0.31, 0.2), veio * 0.75 + anel * 0.12 + 0.08);
      c *= 0.8 + tom * 0.42;
      c = mix(c, vec3(dot(c, vec3(0.33))) * vec3(1.05, 1.0, 0.93), 0.3);
      c *= 0.88 + fino * 0.24;
      c = mix(c, vec3(0.16, 0.13, 0.12), prego);
      c *= 1.0 - max(fresta, topo) * 0.75;
      s.cor = c;
      s.aspereza = 0.78 + veio * 0.14 - prego * 0.3;
      s.metal = prego * 0.6;
      s.tinta = 0.0;
      return s;
    }` },

  // Aco pintado, de uso geral: maquina, porta, tubo, guindaste.
  aco: {
    metros: 2.4, codigo: /* glsl */`
    float descasca(vec2 uv) { return nuvem(uv + 0.11, 10.0, 7); }
    Superficie superficie(vec2 uv) {
      float g = nuvem(uv, 4.0, 5);
      float fino = nuvem(uv, 72.0, 5);
      float falha = descasca(uv);
      float caiu = smoothstep(0.705, 0.715, falha);
      float volta = smoothstep(0.655, 0.71, falha) * (1.0 - caiu);
      float pinga = 0.0;
      for (int i = 1; i <= 7; i++) {
        float d = float(i) / 7.0;
        pinga = max(pinga, smoothstep(0.7, 0.715, descasca(uv + vec2(0.0, d * 0.13))) * (1.0 - d));
      }
      pinga *= (1.0 - caiu) * (0.3 + 0.7 * smoothstep(0.4, 0.65, nuvemXY(uv, vec2(80.0, 3.0), 3)));
      float risco = smoothstep(0.83, 0.88, nuvemXY(uv + 0.6, vec2(5.0, 190.0), 3)) + smoothstep(0.86, 0.9, nuvemXY(uv + 0.2, vec2(170.0, 7.0), 3));
      float escorre = smoothstep(0.62, 0.92, nuvemXY(uv, vec2(44.0, 2.0), 4));
      Superficie s;
      s.altura = (g - 0.5) * 0.0022 + (fino - 0.5) * 0.0006 - caiu * 0.0009 - risco * 0.0003;
      float claro = 0.88 * (0.86 + g * 0.16) * (1.0 - escorre * 0.25);
      float suja = max(volta * 0.5, pinga * 0.55);
      vec3 ferro = mix(vec3(0.3, 0.125, 0.055), vec3(0.13, 0.06, 0.035), fino);
      vec3 baixo = mix(mix(vec3(0.5, 0.49, 0.47), vec3(0.36, 0.16, 0.07), step(0.02, suja)), ferro, caiu);
      float falta = max(max(clamp(risco, 0.0, 1.0) * 0.4, suja), caiu);
      s.aspereza = mix(0.42 + g * 0.2 + escorre * 0.1 + suja * 0.3, 0.92, caiu);
      s.metal = 0.1 * (1.0 - falta);
      return pintada(s, claro, baixo, falta);
    }` },

  // Costado de navio: chapas de 4 x 2 m com cordao de solda, amassado de leve
  // entre as cavernas, e ferrugem escorrendo.
  casco: {
    metros: 8, codigo: /* glsl */`
    Superficie superficie(vec2 uv) {
      float fiada = floor(uv.y * 4.0);
      float x = uv.x * 2.0 + 0.5 * mod(fiada, 2.0);
      vec2 id = vec2(mod(floor(x), 2.0), fiada);
      float tom = sorteio(id + 13.0);
      float g = nuvem(uv, 5.0, 6);
      float fino = nuvem(uv, 90.0, 4);
      float dv = min(fract(x), 1.0 - fract(x)) * 4.0;
      float dh = min(fract(uv.y * 4.0), 1.0 - fract(uv.y * 4.0)) * 2.0;
      float solda = 1.0 - smoothstep(0.012, 0.022, min(dv, dh) + (fino - 0.5) * 0.008);
      float caverna = 0.5 + 0.5 * cos(uv.x * 10.0 * 6.2831853);
      float falha = nuvem(uv + 0.37, 18.0, 6) + solda * 0.09;
      float caiu = smoothstep(0.725, 0.745, falha);
      float escorre = smoothstep(0.56, 0.86, nuvemXY(uv, vec2(60.0, 3.0), 5));
      float cal = smoothstep(0.6, 0.8, nuvem(uv + 0.8, 3.0, 5));
      Superficie s;
      s.altura = caverna * 0.006 * (0.5 + g) + solda * 0.005 + (fino - 0.5) * 0.0008 - caiu * 0.0012;
      float claro = 0.86 * (0.84 + g * 0.14 + tom * 0.09);
      float suja = max(escorre * 0.4, smoothstep(0.66, 0.73, falha) * 0.5);
      vec3 ferro = mix(vec3(0.31, 0.13, 0.06), vec3(0.14, 0.06, 0.035), fino);
      vec3 baixo = mix(mix(vec3(0.62, 0.6, 0.56), vec3(0.33, 0.145, 0.065), step(0.02, suja)), ferro, caiu);
      s.aspereza = mix(0.52 + g * 0.18, 0.93, max(caiu, escorre * 0.6));
      s.metal = 0.05;
      return pintada(s, claro, baixo, max(max(cal * 0.12, suja), caiu));
    }` },
};
