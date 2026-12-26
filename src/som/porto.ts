import {
  acaba, chapa, em, filtra, laco, molda, rms, ruido, ruidoMarrom, satura, serra, silencio, soma, sopro, toca, varre, vezes,
  TAXA, type Curva, type Onda, type Sorte,
} from './dsp';

/** O lugar: mar, vento, navio, gaivota, e como tudo isso ecoa. */

const nivel = (x: Onda, db: number): Onda => vezes(x, Math.pow(10, db / 20) / Math.max(rms(x), 1e-6));

/** Curva que passeia entre dois valores, pra nada soar parado. */
function passeio(dura: number, vao: number, a: number, b: number, s: Sorte): Curva {
  const c: [number, number][] = [];
  for (let t = 0; t <= dura + vao; t += vao) c.push([t, s.entre(a, b)]);
  return c;
}

/** Agua batendo no cais: cada onda enche, quebra em espuma e escorre. */
export function mar(s: Sorte): Onda {
  const dura = 14;
  const x = nivel(filtra(ruidoMarrom(dura, s), 'baixa', 420), -27);
  let t = -2.4;
  while (t < dura) {
    const forte = s.entre(-7, 0);
    const corpo = varre(ruido(4, s), 'faixa', [[0, 260], [1.2, s.entre(620, 980)], [3.8, 300]], 0.65);
    soma(x, molda(nivel(corpo, 0), [[0, -46], [1.15, -14 + forte], [1.7, -18 + forte], [4, -54]]), t);
    const espuma = filtra(ruido(3.4, s), 'alta', 2300);
    soma(x, molda(nivel(espuma, 0), [[0, -60], [0.35, -25 + forte], [1, -31 + forte], [3.4, -66]]), t + 0.95);
    t += s.entre(1.7, 3.4);
  }
  return laco(x, 2);
}

export function vento(s: Sorte): Onda {
  const dura = 15;
  const x = varre(ruido(dura, s), 'faixa', passeio(dura, 1.1, 190, 520, s), 0.8);
  nivel(x, -12);
  // O fio do guindaste assobiando, bem longe.
  const fio = varre(ruido(dura, s), 'faixa', passeio(dura, 1.7, 760, 1250, s), 11);
  soma(x, molda(nivel(fio, -31), passeio(dura, 1.4, -14, 0, s)));
  molda(x, passeio(dura, 1.3, -9, 0, s));
  return laco(x, 2);
}

/** Gerador e casa de maquinas: a nota que um porto tem no fundo o dia inteiro. */
export function maquinas(s: Sorte): Onda {
  const dura = 9, x = silencio(dura);
  for (const [f, g] of [[50, 1], [100, 0.7], [150, 0.3], [200, 0.26], [300, 0.1]] as const) {
    const bate = s.entre(0.12, 0.4), fase = s.entre(0, 6);
    for (let i = 0; i < x.length; i++) {
      const t = i / TAXA;
      x[i]! += Math.sin(2 * Math.PI * f * t) * g * (0.75 + 0.25 * Math.sin(2 * Math.PI * bate * t + fase));
    }
  }
  nivel(x, -15);
  soma(x, nivel(filtra(ruidoMarrom(dura, s), 'baixa', 180), -13));
  return laco(x, 1.2);
}

/** Apito de navio: dois tubos graves que levam um instante pra firmar a nota. */
export function apito(s: Sorte): Onda {
  const dura = 4.2, x = silencio(dura);
  for (const f of [87, 110.5]) {
    const nota: Curva = [[0, f * 0.93], [0.22, f * 1.003], [3.1, f], [3.6, f * 0.965], [dura, f * 0.95]];
    serra(x, nota, 0.5, s.um());
    serra(x, nota.map(([t, v]) => [t, v * 1.004] as const), 0.35, s.um());
  }
  soma(x, nivel(filtra(ruido(dura, s), 'faixa', 420, 0.8), -19));
  varre(x, 'baixa', [[0, 260], [0.3, 1050], [3.1, 850], [3.9, 260], [dura, 200]], 0.9);
  filtra(x, 'sino', 330, 1.2, 6);
  return acaba(satura(acaba(molda(x, [[0, -30], [0.24, 0], [3.1, -1], [3.7, -22], [dura, -52]]), 1), 1.8), 1, 0.2);
}

/** Gaivota: o grito que sobe de uma vez, cai rouco, e repete cansando. */
export function gaivota(s: Sorte): Onda {
  const gritos = Math.round(s.entre(2, 5.4)), x = silencio(0.44 * gritos + 0.5);
  const base = s.entre(860, 1080);
  let t = 0.02;
  for (let g = 0; g < gritos; g++) {
    const d = s.entre(0.2, 0.32), f = base * (1 - g * 0.035);
    const nota: Curva = [[0, f * 0.9], [d * 0.22, f * 1.62], [d * 0.6, f * 1.4], [d, f * 0.95]];
    const n = Math.round(d * TAXA), i0 = Math.round(t * TAXA);
    let fase = 0, rouco = 0;
    for (let i = 0; i < n && i0 + i < x.length; i++) {
      const u = i / TAXA;
      if ((i & 31) === 0) rouco = rouco * 0.6 + (s.um() * 2 - 1) * 0.4;
      fase += (2 * Math.PI * em(nota, u) * (1 + rouco * 0.05)) / TAXA;
      const env = Math.min(1, u / 0.02) * Math.pow(1 - u / d, 0.7);
      x[i0 + i]! += (Math.sin(fase) + 0.62 * Math.sin(fase * 2) + 0.4 * Math.sin(fase * 3) + 0.18 * Math.sin(fase * 4)) * env * (1 - g * 0.1);
    }
    t += d + s.entre(0.06, 0.16);
  }
  return acaba(filtra(x, 'baixa', 4200), 1, 0.05);
}

/** Alguem trabalhando do outro lado do patio: chapa que bate, corrente que corre. */
export function ferroLonge(s: Sorte): Onda {
  const x = silencio(2.6);
  const f = s.entre(120, 260), vezesQue = Math.round(s.entre(1, 3.4));
  let t = 0.01;
  for (let i = 0; i < vezesQue; i++) {
    const g = s.entre(0.5, 1);
    toca(x, t, chapa(f * s.entre(0.98, 1.02), 12, s.entre(0.28, 0.5), s, 0.5), g * 0.5);
    sopro(x, t, 1500, 0.7, 0.006, g * 0.5, s);
    t += s.entre(0.28, 0.6);
  }
  return acaba(filtra(x, 'baixa', 2600), 1, 0.4);
}

/** Casco encostado no cais, gemendo: o atrito gruda e solta dezenas de vezes por segundo. */
export function rangido(s: Sorte): Onda {
  const dura = s.entre(1.3, 2.1), x = silencio(dura), f = s.entre(38, 70);
  const nota: Curva = [[0, f], [dura * 0.4, f * 1.6], [dura * 0.7, f * 1.25], [dura, f * 1.7]];
  let t = 0.03;
  while (t < dura - 0.05) {
    toca(x, t, [[s.entre(300, 330), 1, 0.011], [s.entre(540, 580), 0.7, 0.008], [s.entre(910, 980), 0.4, 0.006]], s.entre(0.4, 1));
    t += 1 / (em(nota, t) * s.entre(0.94, 1.06));
  }
  return acaba(molda(x, [[0, -30], [dura * 0.3, 0], [dura * 0.7, -4], [dura, -36]]), 1, 0.05);
}

// ---------------------------------------------------------------------------
// eco
// ---------------------------------------------------------------------------

/**
 * Como o lugar responde a uma palma, pros dois ouvidos.
 *
 * O patio e' aberto: poucas paredes longe, entao vem tapa solto e depois quase nada. O
 * galpao e' telha e chapa: chega tudo junto, denso, e demora pra morrer.
 */
export function resposta(lugar: 'patio' | 'galpao', s: Sorte): [Onda, Onda] {
  const patio = lugar === 'patio';
  const dura = patio ? 1.9 : 1.7;
  const tapas: [number, number, number][] = patio
    ? [[0.013, -8, 5200], [0.024, -11, 4300], [0.041, -9, 3600], [0.063, -12, 3000], [0.092, -12, 2500], [0.137, -14, 2000], [0.186, -17, 1700], [0.262, -20, 1300]]
    : Array.from({ length: 26 }, (_, i) => [0.004 + Math.pow(i / 26, 1.5) * 0.085, -7 - i * 0.34, 5600 - i * 130] as [number, number, number]);
  const lado = (): Onda => {
    const x = silencio(dura);
    for (const [t, db, hz] of tapas) {
      const p = silencio(0.006);
      p[0] = s.um() > 0.5 ? 1 : -1;
      // Parede nao devolve um ponto: devolve um borrao curto, sem o agudo.
      for (let i = 1; i < 60; i++) p[i] = (s.um() * 2 - 1) * 0.32 * (1 - i / 60);
      soma(x, filtra(p, 'baixa', hz), t * s.entre(0.965, 1.035), Math.pow(10, (db + s.entre(-2, 2)) / 20) * 3);
    }
    for (const [hz, q, db] of (patio
      ? [[300, 0.6, [[0, -60], [0.05, -31], [0.4, -40], [1.9, -82]]], [1000, 0.6, [[0, -60], [0.05, -32], [0.4, -44], [1.6, -86]]], [3400, 0.7, [[0, -60], [0.05, -38], [0.3, -56], [0.9, -92]]]]
      : [[260, 0.6, [[0, -48], [0.03, -22], [0.5, -36], [1.7, -76]]], [950, 0.6, [[0, -46], [0.03, -22], [0.5, -39], [1.5, -80]]], [3300, 0.7, [[0, -46], [0.03, -28], [0.4, -50], [1, -88]]]]
    ) as readonly (readonly [number, number, Curva])[]) {
      const n = filtra(ruido(dura, s), 'faixa', hz, q);
      soma(x, molda(vezes(n, 1 / rms(n)), db));
    }
    // Grave no eco embola com o tiro seguinte.
    return acaba(filtra(x, 'alta', patio ? 170 : 130), 0.9, 0.1);
  };
  return [lado(), lado()];
}
