import { acaba, em, filtra, molda, ruido, satura, silencio, TAXA, type Curva, type Onda, type Sorte } from './dsp';

/**
 * Voz sem palavra: o ar que sai de quem leva um tiro.
 *
 * E' a garganta em conta: pulsos das cordas vocais, sopro no meio deles e a boca filtrando
 * em cinco ressonancias. A graca esta' no SOPRO e na falha dos pulsos: voz de esforco e'
 * mais ar e rasgo do que nota, e e' so' a nota que soa a robo.
 */
interface Grito {
  dura: number;
  /** Altura das cordas, em Hz. */
  nota: Curva;
  /** As tres primeiras ressonancias da boca, no tempo: e' o que faz "a" ou "u". */
  boca: readonly (readonly [t: number, f1: number, f2: number, f3: number])[];
  volume: Curva;
  /** Quanto e' ar (0 a 1) e quanto a voz rasga. */
  sopro: number;
  rasgo: number;
}

export function voz(g: Grito, s: Sorte): Onda {
  const x = silencio(g.dura);
  let fase = 0, ciclo = 0, treme = 0, falha = 1, antes = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / TAXA;
    if ((i & 63) === 0) treme = treme * 0.9 + (s.um() * 2 - 1) * 0.1;
    fase += (em(g.nota, t) * (1 + treme * 0.07)) / TAXA;
    if (fase >= 1) {
      fase -= 1; ciclo++;
      // Corda rasgada nao fecha igual duas vezes: pulso sim, pulso nao, mais fraco.
      falha = 1 - g.rasgo * (ciclo % 2 ? s.entre(0.5, 1) : s.entre(0, 0.3));
    }
    const aberta = fase < 0.42 ? 0.5 * (1 - Math.cos(Math.PI * fase / 0.42)) : fase < 0.6 ? Math.cos(Math.PI / 2 * (fase - 0.42) / 0.18) : 0;
    const pulso = aberta * falha;
    x[i] = (pulso - antes) * 9 * (1 - g.sopro * 0.7) + (s.um() * 2 - 1) * g.sopro * (0.12 + 0.5 * aberta);
    antes = pulso;
  }
  filtra(x, 'baixa', 3800);
  const c = (k: 1 | 2 | 3): Curva => g.boca.map((b) => [b[0], b[k]] as const);
  ressoa(x, c(1), 95);
  ressoa(x, c(2), 120);
  ressoa(x, c(3), 190);
  ressoa(x, [[0, 3450]], 260);
  ressoa(x, [[0, 4300]], 320);
  molda(x, g.volume);
  filtra(x, 'alta', 90);
  return acaba(satura(acaba(x, 1), 1.7), 1, 0.04);
}

/** Uma ressonancia da boca, que anda no tempo. */
function ressoa(x: Onda, f: Curva, banda: number): void {
  const C = -Math.exp(-2 * Math.PI * banda / TAXA), r = Math.exp(-Math.PI * banda / TAXA);
  let y1 = 0, y2 = 0, B = 0, A = 0;
  for (let i = 0; i < x.length; i++) {
    if ((i & 31) === 0) { B = 2 * r * Math.cos(2 * Math.PI * em(f, i / TAXA) / TAXA); A = 1 - B - C; }
    const y = A * x[i]! + B * y1 + C * y2;
    y2 = y1; y1 = y;
    x[i] = y;
  }
}

const perto = (s: Sorte, v: number, k = 0.06): number => v * s.entre(1 - k, 1 + k);

/** Levou e ficou de pe': um "hã" preso na garganta. */
export function dor(s: Sorte): Onda {
  const f = perto(s, 158, 0.1), d = s.entre(0.17, 0.24);
  return voz({
    dura: d + 0.12, sopro: s.entre(0.4, 0.55), rasgo: s.entre(0.25, 0.5),
    nota: [[0, f * 0.86], [0.03, f * 1.12], [d, f * 0.74], [d + 0.12, f * 0.6]],
    boca: [[0, 480, 1150, 2450], [0.05, perto(s, 690), perto(s, 1230), 2520], [d + 0.1, 520, 1080, 2400]],
    volume: [[0, -26], [0.022, 0], [d * 0.55, -4], [d, -16], [d + 0.12, -48]],
  }, s);
}

/** O ultimo: comeca forte e acaba em ar. */
export function morte(s: Sorte): Onda {
  const f = perto(s, 150, 0.12), d = s.entre(0.36, 0.55);
  return voz({
    dura: d + 0.3, sopro: s.entre(0.45, 0.6), rasgo: s.entre(0.35, 0.65),
    nota: [[0, f * 0.9], [0.05, f * 1.25], [d * 0.5, f * 0.95], [d, f * 0.62], [d + 0.3, f * 0.5]],
    boca: [[0, 560, 1180, 2450], [0.07, perto(s, 740), perto(s, 1260), 2560], [d * 0.7, 600, 1060, 2420], [d + 0.3, 430, 920, 2300]],
    volume: [[0, -24], [0.03, 0], [d * 0.45, -5], [d, -17], [d + 0.3, -52]],
  }, s);
}

/** Rosnado da horda: grave, quase todo rasgo. */
export function rosnado(s: Sorte): Onda {
  const f = perto(s, 84, 0.12), d = s.entre(0.4, 0.62);
  return voz({
    dura: d + 0.2, sopro: 0.6, rasgo: 0.85,
    nota: [[0, f * 0.85], [d * 0.4, f * 1.35], [d, f * 0.9], [d + 0.2, f * 0.7]],
    boca: [[0, 420, 900, 2200], [d * 0.4, perto(s, 640), perto(s, 1090), 2350], [d + 0.2, 420, 860, 2150]],
    volume: [[0, -30], [d * 0.3, -3], [d * 0.55, 0], [d, -14], [d + 0.2, -48]],
  }, s);
}

/** Respiracao de quem esta' no fim: so' ar, entra e sai. */
export function ofego(s: Sorte): Onda {
  const x = ruido(1.5, s);
  filtra(x, 'faixa', 1100, 0.8);
  ressoa(x, [[0, 900], [0.7, 1050], [0.8, 700], [1.5, 620]], 420);
  return acaba(molda(x, [[0, -40], [0.28, -8], [0.5, -20], [0.62, -34], [0.86, 0], [1.1, -12], [1.5, -48]]), 1, 0.05);
}
