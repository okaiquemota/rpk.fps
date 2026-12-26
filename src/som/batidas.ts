import {
  acaba, chapa, filtra, graos, molda, rms, ruido, satura, silencio, soco, soma, sopro, toca, varre, vezes,
  TAXA, type Curva, type Onda, type Sorte,
} from './dsp';
import { estouro } from './tiros';
import type { Casca } from '../core/math';

/** Pancadas, passos e ferragens: tudo que e' uma coisa encostando em outra. */

/** Ruido numa faixa, moldado em dB: roupa, sopro de ar, atrito. */
function chiado(x: Onda, t: number, dura: number, hz: number, q: number, db: Curva, s: Sorte): void {
  const n = filtra(ruido(dura, s), 'faixa', hz, q);
  soma(x, molda(vezes(n, 1 / rms(n)), db), t);
}

/** Metal pequeno batendo em metal: retem, trinco, ferrolho. */
function trinco(x: Onda, t: number, hz: number, g: number, s: Sorte, tau = 0.009): void {
  toca(x, t, chapa(hz, 9, tau, s, 0.3), g * 0.34);
  sopro(x, t, Math.min(hz * 2.1, 7800), 0.8, 0.0014, g, s);
}
/** O baque do corpo da arma recebendo a peca. */
function baque(x: Onda, t: number, hz: number, g: number, s: Sorte): void {
  toca(x, t, chapa(hz, 5, 0.01, s, 0.9), g * 0.7);
  sopro(x, t, hz * 1.7, 0.9, 0.007, g * 0.7, s);
}
/** Uma peca correndo dentro da outra, de `f0` a `f1`. */
function raspa(x: Onda, t: number, dura: number, f0: number, f1: number, g: number, s: Sorte): void {
  const n = varre(ruido(dura, s), 'faixa', [[0, f0], [dura, f1]], 1.6);
  // O atrito gruda e solta: sem essa tremida, e' so' vento.
  let a = 1;
  for (let i = 0; i < n.length; i++) { if (i % 90 === 0) a = s.entre(0.35, 1.15); n[i]! *= a; }
  soma(x, molda(vezes(n, 1 / rms(n)), [[0, -14], [dura * 0.25, 0], [dura * 0.8, -2], [dura, -26]]), t, g * 0.3);
}

export type Piso = 'concreto' | 'metal' | 'madeira';
export const pisoDe = (c: Casca): Piso => (c === 'metal' || c === 'madeira' ? c : 'concreto');

function pisada(x: Onda, t: number, piso: Piso, g: number, s: Sorte): void {
  if (piso === 'metal') {
    // Teto de conteiner: a chapa inteira canta embaixo da bota.
    soco(x, t, 112, 74, 0.01, 0.035, 0.5 * g);
    toca(x, t, chapa(s.entre(150, 195), 11, 0.13, s, 0.75), 0.3 * g);
    sopro(x, t, s.entre(1300, 1900), 0.8, 0.004, 0.42 * g, s);
    graos(x, t, t + 0.05, 6, 2600, 6000, 0.1 * g, s);
  } else if (piso === 'madeira') {
    toca(x, t, chapa(s.entre(112, 150), 6, 0.036, s, 0.95, 0.5), 0.55 * g);
    sopro(x, t, s.entre(560, 820), 0.9, 0.0075, 0.5 * g, s);
    sopro(x, t, 2300, 0.9, 0.003, 0.2 * g, s);
    graos(x, t, t + 0.05, 5, 1800, 4200, 0.09 * g, s);
  } else {
    // Bota de sola dura em concreto com areia: baque curto e grao embaixo.
    soco(x, t, 135, 64, 0.008, 0.016, 0.75 * g);
    sopro(x, t, s.entre(230, 330), 0.8, 0.0095, 0.55 * g, s);
    sopro(x, t, s.entre(1200, 2000), 0.9, 0.0042, 0.42 * g, s);
    graos(x, t, t + 0.075, 18, 2400, 6600, 0.17 * g, s);
  }
}

export function passo(piso: Piso, s: Sorte): Onda {
  const x = silencio(piso === 'metal' ? 0.52 : 0.27);
  pisada(x, 0.001, piso, 1, s);
  pisada(x, s.entre(0.062, 0.088), piso, 0.4, s);
  // A sola que arrasta e a roupa.
  chiado(x, 0.012, 0.2, 3000, 0.6, [[0, -44], [0.045, -29], [0.09, -33], [0.2, -58]], s);
  return acaba(x, 1, 0.04);
}

/** Aterrissar: os dois pes, quase juntos, e o equipamento sacudindo. */
export function tombo(piso: Piso, s: Sorte): Onda {
  const x = silencio(piso === 'metal' ? 0.75 : 0.45);
  soco(x, 0.001, 105, 46, 0.018, 0.045, 1);
  pisada(x, 0.001, piso, 1, s);
  pisada(x, s.entre(0.016, 0.03), piso, 0.8, s);
  chiado(x, 0.01, 0.3, 1500, 0.6, [[0, -30], [0.05, -20], [0.14, -30], [0.3, -54]], s);
  for (let i = 0; i < 4; i++) trinco(x, s.entre(0.02, 0.16), s.entre(1700, 3400), 0.07, s);
  return acaba(x, 1, 0.05);
}

export function pulo(s: Sorte): Onda {
  const x = silencio(0.3);
  pisada(x, 0.001, 'concreto', 0.5, s);
  chiado(x, 0, 0.28, 1300, 0.6, [[0, -30], [0.04, -13], [0.11, -20], [0.28, -48]], s);
  trinco(x, 0.05, 2400, 0.08, s);
  return acaba(x, 1, 0.05);
}

// ---------------------------------------------------------------------------
// bala
// ---------------------------------------------------------------------------

export function impacto(casca: Casca, s: Sorte): Onda {
  const x = silencio(casca === 'metal' || casca === 'vidro' ? 0.75 : 0.5);
  switch (casca) {
    case 'metal':
      sopro(x, 0, 4300, 0.7, 0.0022, 1, s);
      sopro(x, 0, 1250, 0.8, 0.007, 0.6, s);
      toca(x, 0, chapa(s.entre(230, 420), 12, s.entre(0.08, 0.17), s, 0.4), 0.42);
      toca(x, 0, chapa(s.entre(1500, 2700), 5, 0.055, s, 0.5), 0.2);
      break;
    case 'madeira':
      sopro(x, 0, 1450, 0.8, 0.004, 1, s);
      sopro(x, 0, 480, 0.9, 0.013, 0.8, s);
      toca(x, 0, chapa(s.entre(220, 320), 6, 0.024, s, 0.9, 0.5), 0.5);
      graos(x, 0.008, 0.16, 14, 1700, 4600, 0.18, s, 0.0014);
      break;
    case 'vidro':
      sopro(x, 0, 6200, 0.7, 0.0035, 1, s);
      sopro(x, 0, 2200, 0.7, 0.008, 0.5, s);
      // Cada caco e' uma nota, e eles nao caem juntos.
      for (let i = 0; i < 34; i++) {
        const k = s.um();
        toca(x, 0.004 + k * k * 0.5, [[s.entre(2400, 9600), 1, s.entre(0.006, 0.036)]], s.entre(0.03, 0.19) * (1 - 0.7 * k));
      }
      break;
    default: {
      // Concreto estala; tijolo e reboco sao mais surdos e largam mais po'.
      const surdo = casca === 'concreto' ? 1 : casca === 'tijolo' ? 0.76 : 0.58;
      sopro(x, 0, 3500 * surdo, 0.7, 0.003, 1, s);
      sopro(x, 0, 1150 * surdo, 0.8, 0.01, 0.75, s);
      sopro(x, 0, 380 * surdo, 0.8, 0.013, 0.45, s);
      graos(x, 0.012, 0.44, 30, 1700 * surdo, 6400 * surdo, 0.3, s, 0.0012);
      chiado(x, 0.01, 0.3, 2600 * surdo, 0.5, [[0, -36], [0.03, -28], [0.3, -62]], s);
    }
  }
  return acaba(satura(x, 1.6), 1, 0.05);
}

/** A bala que nao parou: assobio de coisa torta girando, que cai enquanto vai embora. */
export function ricochete(s: Sorte): Onda {
  const dura = s.entre(0.42, 0.62), f = s.entre(2300, 3700);
  const x = varre(ruido(dura, s), 'faixa', [[0, f], [dura * 0.3, f * 0.78], [dura, f * 0.34]], 16);
  vezes(x, 1 / rms(x));
  const giro = s.entre(34, 70);
  for (let i = 0; i < x.length; i++) x[i]! *= 0.62 + 0.38 * Math.sin((i / TAXA) * Math.PI * 2 * giro * (1 - 0.4 * i / x.length));
  return acaba(molda(x, [[0, -20], [0.012, 0], [dura * 0.4, -5], [dura, -40]]), 1, 0.06);
}

/** Bala passando rente: o estalo dela no ar e o rasgo atras. */
export function zunido(s: Sorte): Onda {
  const x = silencio(0.17);
  estouro(x, 0.0005, 0.00015, 1);
  estouro(x, 0.0009, 0.00015, -0.8);
  sopro(x, 0.0006, 4200, 0.8, 0.004, 0.4, s);
  const n = varre(ruido(0.15, s), 'faixa', [[0, 3600], [0.05, 1700], [0.15, 750]], 1.8);
  soma(x, molda(vezes(n, 1 / rms(n)), [[0, -13], [0.02, -8], [0.07, -17], [0.15, -44]]), 0.002);
  return acaba(x, 1, 0.03);
}

/** Capsula de latao, pra quem nao tem a gravacao. */
export function capsula(s: Sorte): Onda {
  const x = silencio(0.5);
  let t = 0.001, g = 1, vao = s.entre(0.1, 0.14);
  for (let i = 0; i < 6; i++) {
    toca(x, t, [[3150, 0.6, 0.02], [5300, 1, 0.034], [7900, 0.7, 0.026], [10400, 0.45, 0.018]].map(([f, a, tau]) => [f! * s.entre(0.94, 1.06), a!, tau!] as const), g * 0.4);
    sopro(x, t, 6500, 0.8, 0.0012, g * 0.5, s);
    t += vao; vao *= 0.62; g *= 0.55;
  }
  return acaba(x, 1, 0.05);
}

export function capsulaDePlastico(s: Sorte): Onda {
  const x = silencio(0.35);
  let t = 0.001, g = 1;
  for (let i = 0; i < 4; i++) {
    sopro(x, t, s.entre(1200, 1700), 1.4, 0.006, g, s);
    toca(x, t, [[640, 0.7, 0.012], [1480, 0.5, 0.008]], g * 0.7);
    t += 0.1 * Math.pow(0.6, i); g *= 0.5;
  }
  return acaba(x, 1, 0.05);
}

// ---------------------------------------------------------------------------
// maos na arma
// ---------------------------------------------------------------------------

export const FERRAGENS = {
  /** Botao do retem, e o pente raspando no poco pra fora. */
  solta: (x: Onda, s: Sorte) => { trinco(x, 0.001, 2500, 0.8, s); raspa(x, 0.016, 0.085, 1500, 2600, 0.7, s); baque(x, 0.03, 620, 0.35, s); },
  encaixa: (x: Onda, s: Sorte) => {
    raspa(x, 0, 0.055, 2300, 1300, 0.6, s);
    baque(x, 0.05, 390, 1, s);
    trinco(x, 0.0525, 2100, 0.85, s);
    trinco(x, 0.066, 3300, 0.35, s);
  },
  puxa: (x: Onda, s: Sorte) => { trinco(x, 0.001, 2700, 0.3, s); raspa(x, 0.004, 0.075, 1700, 3400, 0.9, s); baque(x, 0.074, 700, 0.7, s); trinco(x, 0.075, 1900, 0.7, s); },
  bate: (x: Onda, s: Sorte) => {
    raspa(x, 0, 0.018, 2800, 1900, 0.5, s);
    baque(x, 0.016, 470, 0.9, s);
    trinco(x, 0.0165, 1650, 1, s, 0.014);
    trinco(x, 0.034, 2900, 0.28, s);
  },
  cartucho: (x: Onda, s: Sorte) => { trinco(x, 0.001, 3300, 0.4, s, 0.014); raspa(x, 0.008, 0.04, 1900, 2700, 0.4, s); baque(x, 0.047, 560, 0.7, s); trinco(x, 0.048, 2500, 0.55, s); },
  /** Tirar a arma: pano, a mao batendo no punho e uma folga de metal. */
  saca: (x: Onda, s: Sorte) => {
    chiado(x, 0, 0.16, 1500, 0.6, [[0, -30], [0.04, -13], [0.09, -20], [0.16, -48]], s);
    baque(x, 0.075, 420, 0.7, s);
    trinco(x, 0.08, 2300, 0.35, s);
    trinco(x, 0.128, 3000, 0.16, s);
  },
  /** Gatilho sem bala. */
  seco: (x: Onda, s: Sorte) => { trinco(x, 0.001, 2900, 0.9, s, 0.006); baque(x, 0.001, 880, 0.4, s); },
  /** O pino da granada saindo e a alavanca voando. */
  pino: (x: Onda, s: Sorte) => { raspa(x, 0, 0.03, 4200, 5200, 0.6, s); toca(x, 0.03, chapa(3900, 4, 0.03, s, 0.4), 0.4); trinco(x, 0.105, 3400, 0.5, s, 0.02); },
  quica: (x: Onda, s: Sorte) => { baque(x, 0.001, 720, 0.8, s); toca(x, 0.001, chapa(s.entre(1250, 1500), 6, 0.028, s, 0.6), 0.5); sopro(x, 0.001, 2600, 0.9, 0.003, 0.7, s); },
  /** Trinco de conteiner, pequeno: o toque dos botoes. */
  clique: (x: Onda, s: Sorte) => { trinco(x, 0.001, 1900, 0.6, s, 0.007); baque(x, 0.002, 520, 0.5, s); },
  passa: (x: Onda, s: Sorte) => { sopro(x, 0.001, 3300, 1.6, 0.0022, 1, s); toca(x, 0.001, [[1750, 0.5, 0.005]], 0.6); },
  /** Compra: a gaveta, o metal e a arma no balcao. */
  compra: (x: Onda, s: Sorte) => { baque(x, 0.001, 360, 0.8, s); trinco(x, 0.004, 2200, 0.6, s); toca(x, 0.05, [[2093, 0.5, 0.07], [3136, 0.4, 0.09], [5590, 0.2, 0.04]], 0.5); },
  nega: (x: Onda, s: Sorte) => { for (const t of [0.001, 0.085]) { baque(x, t, 190, 0.9, s); toca(x, t, [[156, 0.8, 0.03], [312, 0.4, 0.02]], 0.6); } },
  /** Confirmacao de acerto: um estalo seco que atravessa o tiroteio. */
  acerto: (x: Onda, s: Sorte) => { sopro(x, 0.001, 2900, 1.1, 0.0028, 0.9, s); toca(x, 0.001, [[1320, 0.7, 0.011], [2640, 0.35, 0.007]], 0.8); },
  acertoCabeca: (x: Onda, s: Sorte) => { sopro(x, 0.001, 3600, 1, 0.003, 0.9, s); toca(x, 0.001, chapa(1980, 5, 0.055, s, 0.45), 0.75); },
  /** Martelo de rebite no casco: a nota do abate, que sobe na sequencia. */
  bigorna: (x: Onda, s: Sorte) => {
    soco(x, 0.001, 175, 62, 0.016, 0.042, 0.8);
    sopro(x, 0.001, 2600, 0.8, 0.0035, 0.55, s);
    toca(x, 0.001, [[523, 0.9, 0.2], [1443, 0.6, 0.13], [2824, 0.42, 0.075], [4671, 0.26, 0.04], [6980, 0.14, 0.02]], 0.62);
  },
  /** Tecla da carga. */
  tecla: (x: Onda, s: Sorte) => { toca(x, 0.001, [[1568, 0.8, 0.012], [3136, 0.35, 0.009]], 0.8); sopro(x, 0.001, 2700, 1, 0.0018, 0.6, s); },
  /** Mala de socorro: dois fechos e o pano la' dentro. */
  mala: (x: Onda, s: Sorte) => {
    trinco(x, 0.001, 2500, 0.8, s, 0.012);
    trinco(x, 0.052, 2700, 0.7, s, 0.012);
    baque(x, 0.06, 300, 0.6, s);
    chiado(x, 0.07, 0.24, 1900, 0.6, [[0, -30], [0.05, -15], [0.12, -20], [0.24, -48]], s);
  },
  /** Alicate no fio: o tique de quem desarma. */
  alicate: (x: Onda, s: Sorte) => { trinco(x, 0.001, 2300, 0.6, s, 0.005); raspa(x, 0.012, 0.03, 2600, 3300, 0.4, s); },
  /** O aperto do radio, antes e depois da fala. */
  radio: (x: Onda, s: Sorte) => {
    trinco(x, 0.001, 2000, 0.4, s, 0.004);
    chiado(x, 0.008, 0.11, 1700, 0.8, [[0, -14], [0.01, -9], [0.07, -11], [0.11, -40]], s);
    toca(x, 0.012, [[1240, 0.5, 0.02]], 0.35);
  },
} satisfies Record<string, (x: Onda, s: Sorte) => void>;
export type Ferragem = keyof typeof FERRAGENS;

const CAUDA: Partial<Record<Ferragem, number>> = { bigorna: 0.9, acertoCabeca: 0.35, compra: 0.4, quica: 0.25, mala: 0.34 };
export function ferragem(qual: Ferragem, s: Sorte): Onda {
  const x = silencio(CAUDA[qual] ?? 0.2);
  FERRAGENS[qual](x, s);
  return acaba(satura(x, 1.4), 1, 0.03);
}

// ---------------------------------------------------------------------------
// corpo, faca, agua
// ---------------------------------------------------------------------------

/** Bala no corpo: tapa curto e molhado. Na cabeca, o capacete canta junto. */
export function carne(cabeca: boolean, s: Sorte): Onda {
  const x = silencio(0.3);
  soco(x, 0.001, 175, 72, 0.01, 0.02, 0.8);
  sopro(x, 0.001, 330, 0.8, 0.014, 0.9, s);
  sopro(x, 0.001, 1100, 0.8, 0.0055, 0.8, s);
  sopro(x, 0.005, 2700, 1.2, 0.013, 0.24, s);
  if (cabeca) { toca(x, 0.001, chapa(s.entre(1650, 2100), 6, 0.05, s, 0.5), 0.55); sopro(x, 0.001, 4200, 0.8, 0.002, 0.7, s); }
  return acaba(satura(x, 1.8), 1, 0.05);
}

/** Corpo desabando: tronco, equipamento, e o braco que chega depois. */
export function corpoNoChao(s: Sorte): Onda {
  const x = silencio(0.6);
  soco(x, 0.001, 92, 43, 0.025, 0.055, 1);
  sopro(x, 0.001, 230, 0.7, 0.026, 0.9, s);
  sopro(x, 0.002, 900, 0.7, 0.01, 0.35, s);
  const t = s.entre(0.09, 0.15);
  soco(x, t, 120, 60, 0.012, 0.02, 0.4);
  sopro(x, t, 420, 0.8, 0.013, 0.35, s);
  chiado(x, 0, 0.45, 1300, 0.5, [[0, -28], [0.06, -19], [0.2, -28], [0.45, -56]], s);
  for (let i = 0; i < 6; i++) trinco(x, s.entre(0.005, 0.26), s.entre(1500, 3600), s.entre(0.05, 0.14), s, 0.013);
  return acaba(satura(x, 1.5), 1, 0.08);
}

export function armaNoChao(s: Sorte): Onda {
  const x = silencio(0.65);
  let t = 0.001, g = 1;
  for (let i = 0; i < 4; i++) {
    baque(x, t, s.entre(330, 480), g * 0.8, s);
    toca(x, t, chapa(s.entre(560, 900), 10, 0.04, s, 0.5), g * 0.5);
    trinco(x, t + 0.004, s.entre(1900, 2900), g * 0.5, s);
    t += s.entre(0.09, 0.14) * Math.pow(0.7, i); g *= 0.5;
  }
  return acaba(x, 1, 0.08);
}

export function facaNoAr(forte: boolean, s: Sorte): Onda {
  const dura = forte ? 0.3 : 0.22;
  const x = varre(ruido(dura, s), 'faixa', forte ? [[0, 500], [0.09, 1500], [dura, 420]] : [[0, 900], [0.06, 2700], [dura, 700]], 1.3);
  vezes(x, 1 / rms(x));
  return acaba(molda(x, [[0, -34], [dura * 0.32, 0], [dura * 0.55, -7], [dura, -44]]), 1, 0.03);
}

export function facada(s: Sorte): Onda {
  const x = silencio(0.32);
  soma(x, carne(false, s), 0, 0.9);
  raspa(x, 0.004, 0.09, 1500, 600, 0.9, s);
  return acaba(x, 1, 0.05);
}

export function facaNaParede(s: Sorte): Onda {
  const x = silencio(0.45);
  sopro(x, 0.001, 3800, 0.8, 0.003, 0.9, s);
  toca(x, 0.001, chapa(s.entre(1500, 2000), 9, 0.085, s, 0.35), 0.5);
  raspa(x, 0.004, 0.07, 3000, 4400, 0.7, s);
  graos(x, 0.02, 0.3, 14, 2200, 5200, 0.14, s);
  return acaba(x, 1, 0.05);
}

/** Braco arremessando: o ar e a manga. */
export function arremesso(s: Sorte): Onda {
  const x = varre(ruido(0.3, s), 'faixa', [[0, 380], [0.12, 1250], [0.3, 420]], 1);
  vezes(x, 1 / rms(x));
  return acaba(molda(x, [[0, -32], [0.1, 0], [0.16, -8], [0.3, -44]]), 1, 0.03);
}

/** Granada de fumaca: o estampido curto e o gas saindo. */
export function gas(s: Sorte): Onda {
  const x = silencio(3.4);
  sopro(x, 0.001, 900, 0.7, 0.02, 1, s);
  soco(x, 0.001, 190, 80, 0.012, 0.03, 0.8);
  const n = varre(ruido(3.3, s), 'faixa', [[0, 5200], [0.4, 3900], [1.6, 3000], [3.3, 1800]], 0.7);
  soma(x, molda(vezes(n, 1 / rms(n)), [[0, -14], [0.12, -9], [0.7, -14], [1.8, -24], [3.3, -56]]), 0.03);
  return acaba(x, 1, 0.3);
}

/** Coisa pesada na agua: o tapa, o buraco que fecha e a espuma. */
export function mergulho(s: Sorte): Onda {
  const x = silencio(1.5);
  sopro(x, 0.001, 420, 0.7, 0.03, 1, s);
  soco(x, 0.09, 130, 330, 0.09, 0.05, 0.7);
  chiado(x, 0.02, 1.4, 2300, 0.5, [[0, -24], [0.12, -13], [0.4, -22], [1.4, -56]], s);
  for (let i = 0; i < 34; i++) { const f = s.entre(350, 1300); soco(x, s.entre(0.15, 0.95), f, f * 1.35, 0.03, 0.012, s.entre(0.03, 0.12)); }
  return acaba(x, 1, 0.15);
}

/** O bipe da carga: buzzer pequeno, com o estalo dele ligando. */
export function bipe(hz: number, s: Sorte): Onda {
  const x = silencio(0.13);
  for (let i = 0; i < x.length; i++) {
    const f = (i / TAXA) * Math.PI * 2 * hz;
    x[i] = Math.sin(f) + 0.33 * Math.sin(f * 3) + 0.12 * Math.sin(f * 5);
  }
  molda(x, [[0, 0], [0.075, -2], [0.085, -30], [0.13, -60]]);
  sopro(x, 0.0005, 3000, 0.9, 0.001, 0.5, s);
  return acaba(x, 1, 0.02);
}

/** O ouvido depois do clarao: duas notas quase iguais, que batem uma na outra e somem. */
export function zumbido(): Onda {
  const x = silencio(3.6);
  for (let i = 0; i < x.length; i++) { const t = (i / TAXA) * Math.PI * 2; x[i] = Math.sin(t * 3170) + 0.8 * Math.sin(t * 3178.5) + 0.3 * Math.sin(t * 4730); }
  return acaba(molda(x, [[0, -34], [0.12, 0], [1, -5], [3.6, -58]]), 1, 0.2);
}
