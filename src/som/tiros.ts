import {
  acaba, chapa, filtra, graos, molda, rms, ruido, satura, silencio, soco, soma, Sorte, sopro, toca, varre, vezes,
  type Curva, type Onda,
} from './dsp';

/** Um disparo. Tudo e' relativo ao fuzil, que e' a regua: 1 no tempo, 1 na altura, 0 dB. */
export interface Disparo {
  /** Altura de tudo: abaixo de 1, cano mais grosso. */
  altura: number;
  /** Quanto o corpo dura. */
  tempo: number;
  /** Do platô em diante, em dB: o quanto o lugar responde. */
  plato: number;
  sub: number;
  grave: number;
  agudo: number;
  /** Estalo de bala mais rapida que o som, em dB. */
  estalo: number;
  /** Soco no peito: de que nota a que nota, quanto dura e quanto pesa. */
  soco: readonly [de: number, ate: number, tau: number, ganho: number];
  /** O ferrolho: quando bate, com que nota e com que forca. */
  ferro: readonly (readonly [t: number, hz: number, g: number])[];
  /** Quanto espreme contra o teto. */
  aperto: number;
}

/**
 * Como um tiro de fuzil morre, faixa por faixa, em dB. Os numeros sairam da medida de uma
 * gravacao: o susto dura 30 ms, mas depois dele o som fica 150 ms PARADO uns 13 dB abaixo
 * (e' o eco do chao e das paredes) e so' entao despenca. Um tiro que so' decai soa como
 * rolha; e' esse degrau que o faz grande.
 */
const FAIXAS: readonly (readonly [hz: number, q: number, db: Curva])[] = [
  [70, 0.9, [[0.004, -24], [0.012, -11], [0.03, -13], [0.075, -19], [0.12, -32], [0.3, -52]]],
  [220, 0.8, [[0, -13], [0.01, -12], [0.03, -13], [0.045, -20], [0.09, -21], [0.17, -19], [0.23, -26], [0.32, -36], [0.5, -56]]],
  [800, 0.75, [[0, -5], [0.008, -7], [0.028, -11], [0.042, -19], [0.16, -22], [0.23, -28], [0.32, -38], [0.5, -56]]],
  [2700, 0.75, [[0, -4], [0.007, -7], [0.014, -14], [0.028, -14], [0.045, -21], [0.16, -23], [0.24, -32], [0.34, -40], [0.5, -58]]],
  [8200, 0.8, [[0, -10], [0.007, -13], [0.014, -21], [0.045, -25], [0.13, -29], [0.24, -44], [0.34, -56]]],
];
const PLATO = 0.036;

const RIFLE: Disparo = {
  altura: 1, tempo: 1, plato: 0, sub: 0, grave: 0, agudo: 0, estalo: 0,
  soco: [150, 56, 0.034, 0.8], ferro: [[0.03, 2300, 0.05], [0.074, 1750, 0.09]], aperto: 2.4,
};

export const DISPAROS = {
  rifle: RIFLE,
  pistol: {
    ...RIFLE, altura: 1.2, tempo: 0.74, plato: -3.5, sub: -5, agudo: 1.5, estalo: -5,
    soco: [190, 74, 0.03, 0.55], ferro: [[0.034, 2900, 0.075], [0.072, 2350, 0.11]], aperto: 2.2,
  },
  deagle: {
    ...RIFLE, altura: 0.8, tempo: 1.12, plato: 1, sub: 5, grave: 2.5, agudo: -1, estalo: -1,
    soco: [135, 44, 0.07, 1.1], ferro: [[0.045, 1900, 0.08], [0.1, 1500, 0.13]], aperto: 3,
  },
  smg: {
    ...RIFLE, altura: 1.26, tempo: 0.56, plato: -5, sub: -4, grave: -1, agudo: 0.5, estalo: -7,
    soco: [170, 70, 0.024, 0.6], ferro: [[0.022, 2600, 0.1], [0.05, 2050, 0.12]], aperto: 2.4,
  },
  shotgun: {
    ...RIFLE, altura: 0.64, tempo: 1.3, plato: 1, sub: 7, grave: 5, agudo: -3, estalo: -6,
    soco: [120, 40, 0.095, 1.35], ferro: [[0.05, 1300, 0.05]], aperto: 3.2,
  },
  sniper: {
    ...RIFLE, altura: 0.76, tempo: 1.55, plato: 3, sub: 6, grave: 3, agudo: 1, estalo: 3,
    soco: [130, 38, 0.11, 1.25], ferro: [[0.06, 1500, 0.05]], aperto: 3.4,
  },
} satisfies Record<string, Disparo>;

/** O ar e as paredes comem o agudo primeiro: onde o som se fecha, no tempo do fuzil. */
const ABERTURA: Curva = [[0, 13500], [0.006, 10500], [0.02, 5600], [0.05, 4600], [0.12, 4000], [0.2, 2700], [0.35, 1900], [0.6, 1500]];

/**
 * Espreme o estouro contra o teto SEM trazer o resto junto: a curva redonda levanta tudo
 * que e' baixo, e o platô subia 8 dB. Do fim do susto em diante, devolve.
 */
function aperta(x: Onda, k: number, de: number, ate: number): Onda {
  const volta = 3.5 - 20 * Math.log10(k / Math.tanh(k));
  return molda(satura(x, k), [[0, 0], [de, 0], [ate, volta], [x.length / 44100, volta]]);
}

const maisDb = (c: Curva, tempo: number, base: number, plato: number): Curva =>
  c.map(([t, db]) => [t * tempo, db + base + (t >= PLATO ? plato : 0)] as const);

export function tiro(d: Disparo, s: Sorte): Onda {
  const dura = 0.52 * d.tempo + 0.05;
  const x = silencio(dura);
  const v = s.entre(0.96, 1.04);
  const nivel = [d.sub, d.grave, 0, d.agudo, d.agudo];
  FAIXAS.forEach(([hz, q, db], i) => {
    const n = filtra(ruido(dura, s), 'faixa', hz * d.altura * v, q);
    vezes(n, 1 / rms(n));
    soma(x, molda(n, maisDb(db, d.tempo, nivel[i]! + s.entre(-1, 1), d.plato)));
  });
  estouro(x, 0.0004, 0.00042 / d.altura, 1.5);
  // A onda em N da bala supersonica: dois estalos colados, mais agudos que o cano.
  const estalo = Math.pow(10, d.estalo / 20) * 0.9;
  estouro(x, 0.0012, 0.00016, estalo);
  estouro(x, 0.0012 + 0.00034 / d.altura, 0.00016, -estalo * 0.8);
  const [f0, f1, tau, g] = d.soco;
  soco(x, 0.003, f0 * v, f1 * v, tau * 0.3, tau, g);

  // As primeiras paredes: o proprio estouro de volta, cada vez mais surdo.
  const eco = x.slice(0, Math.round(0.03 * 44100));
  for (let i = 0; i < 4; i++) {
    const volta = filtra(eco.slice() as Onda, 'baixa', 2600 / (1 + i * 0.5));
    molda(volta, [[0, 0], [0.018, -3], [0.03, -40]]);
    soma(x, volta, (0.034 + i * 0.031 + s.entre(-0.008, 0.01)) * d.tempo, Math.pow(10, (-13 - i * 2.6 + d.plato) / 20) * (i % 2 ? -1 : 1));
  }
  aperta(x, d.aperto, 0.022 * d.tempo, 0.05 * d.tempo);
  varre(x, 'baixa', ABERTURA.map(([t, hz]) => [t * d.tempo, hz * Math.sqrt(d.altura)] as const));
  // O ferrolho entra depois do aperto: por baixo dele, sumiria.
  for (const [t, hz, f] of d.ferro) {
    const quando = t + s.entre(-0.002, 0.002);
    toca(x, quando, chapa(hz * v, 9, 0.011, s, 0.35), f * 0.5);
    sopro(x, quando, hz * 1.6, 0.9, 0.004, f * 1.6, s);
  }
  return acaba(x, 1, 0.05);
}

/** Onda de estouro ao ar livre: a pressao salta de uma vez, cai e passa um pouco do zero. */
export function estouro(x: Onda, t: number, largura: number, g: number): Onda {
  const i0 = Math.round(t * 44100), n = Math.min(x.length - i0, Math.ceil(largura * 44100 * 9));
  for (let i = 0; i < n; i++) {
    const k = i / (largura * 44100);
    x[i0 + i]! += g * (1 - k) * Math.exp(-1.1 * k);
  }
  return x;
}

/** Granada (`grande` 0) ou a carga (1). */
export function explosao(grande: boolean, s: Sorte): Onda {
  const k = grande ? 1.7 : 1, dura = grande ? 4.6 : 1.9;
  const x = silencio(dura);
  const camada = (hz: number, q: number, db: Curva): void => {
    const n = filtra(ruido(dura, s), 'faixa', hz, q);
    soma(x, molda(vezes(n, 1 / rms(n)), db.map(([t, v]) => [t * k, v] as const)));
  };
  camada(55, 0.8, [[0.004, -10], [0.03, -5], [0.16, -9], [0.4, -20], [0.9, -36], [1.7, -58]]);
  camada(160, 0.7, [[0, -7], [0.02, -4], [0.1, -8], [0.25, -17], [0.6, -30], [1.5, -56]]);
  camada(560, 0.7, [[0, -3], [0.015, -4], [0.07, -12], [0.2, -22], [0.5, -34], [1.2, -58]]);
  camada(2100, 0.7, [[0, -3], [0.008, -5], [0.04, -16], [0.14, -27], [0.4, -40], [0.9, -60]]);
  camada(7000, 0.8, [[0, -7], [0.006, -10], [0.03, -23], [0.12, -34], [0.4, -52]]);
  estouro(x, 0.0004, 0.0011 * k, 2.2);
  soco(x, 0.004, 105, 31, 0.05 * k, 0.17 * k, 1.5);
  if (grande) {
    // Nao vai tudo de uma vez: as bananas de tras pegam um instante depois.
    const eco = x.slice(0, Math.round(0.16 * 44100)) as Onda;
    soma(x, filtra(eco.slice() as Onda, 'baixa', 1500), 0.085, 0.8);
    soma(x, filtra(eco, 'baixa', 700), 0.21, 0.75);
    soco(x, 0.2, 70, 24, 0.2, 0.5, 0.9);
  }
  aperta(x, 3.6, 0.09 * k, 0.3 * k);
  varre(x, 'baixa', [[0, 13000], [0.01, 9000], [0.05, 3600], [0.2, 1900], [0.6, 900], [1.6, 500], [4, 300]]);
  // O que subiu, desce: cascalho e, na carga, chapa caindo.
  graos(x, 0.16, dura * 0.8, grande ? 260 : 90, 1400, 6200, grande ? 0.16 : 0.12, s, 0.0016);
  if (grande) for (let i = 0; i < 7; i++) {
    const t = s.entre(0.7, 3.1);
    toca(x, t, chapa(s.entre(260, 900), 10, s.entre(0.05, 0.16), s), s.entre(0.015, 0.05));
  }
  return acaba(x, 1, 0.3);
}

/** A granada de luz: so' o estalo, sem o peso da explosiva. */
export function clarao(s: Sorte): Onda {
  const x = silencio(0.62);
  for (const [hz, q, db] of [
    [400, 0.7, [[0, -10], [0.02, -14], [0.08, -26], [0.3, -46], [0.6, -64]]],
    [2600, 0.6, [[0, -2], [0.012, -4], [0.04, -15], [0.15, -28], [0.35, -46], [0.6, -66]]],
    [8000, 0.7, [[0, -3], [0.01, -7], [0.04, -20], [0.15, -36], [0.4, -60]]],
  ] as const) {
    const n = filtra(ruido(0.62, s), 'faixa', hz, q);
    soma(x, molda(vezes(n, 1 / rms(n)), db));
  }
  estouro(x, 0.0003, 0.0003, 2);
  soco(x, 0.002, 210, 90, 0.01, 0.028, 0.7);
  return acaba(varre(aperta(x, 4, 0.02, 0.06), 'baixa', [[0, 16000], [0.02, 12000], [0.1, 6000], [0.3, 3200], [0.6, 2000]]), 1, 0.08);
}
