/**
 * Oficina de ondas: as contas que os sons do jogo usam, direto nas amostras.
 *
 * Nada aqui depende do navegador. O som nasce pronto num vetor, na carga, e na hora do
 * jogo so' se toca: da' pra gastar cem filtros num tiro sem custar nada na partida.
 */

/** Amostras por segundo de tudo que sai daqui. */
export const TAXA = 44100;
export type Onda = Float32Array<ArrayBuffer>;
/** Pontos de uma curva: tempo em segundos e valor. */
export type Curva = readonly (readonly [number, number])[];

/** Sorteio com semente: o mesmo som sai igual em toda carga, e da' pra medir. */
export class Sorte {
  constructor(private s: number) {}
  um(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  entre(a: number, b: number): number { return a + (b - a) * this.um(); }
}

export const silencio = (segundos: number): Onda => new Float32Array(Math.ceil(segundos * TAXA));

export function ruido(segundos: number, s: Sorte): Onda {
  const x = silencio(segundos);
  for (let i = 0; i < x.length; i++) x[i] = s.um() * 2 - 1;
  return x;
}

/** Ruido que cai 6 dB por oitava: trovao, motor longe, vento. */
export function ruidoMarrom(segundos: number, s: Sorte): Onda {
  const x = silencio(segundos);
  let y = 0;
  for (let i = 0; i < x.length; i++) { y = y * 0.997 + (s.um() * 2 - 1) * 0.06; x[i] = y; }
  return x;
}

export type Filtro = 'baixa' | 'alta' | 'faixa' | 'sino';

/** Filtro de dois polos, no lugar. `sino` levanta ou abaixa `db` em volta de `f`. */
export function filtra(x: Onda, tipo: Filtro, f: number, q = 0.707, db = 0): Onda {
  const w = 2 * Math.PI * Math.min(f, TAXA * 0.47) / TAXA;
  const c = Math.cos(w), al = Math.sin(w) / (2 * q), A = Math.pow(10, db / 40);
  let b0: number, b1: number, b2: number, a0 = 1 + al, a2 = 1 - al;
  const a1 = -2 * c;
  switch (tipo) {
    case 'baixa': b1 = 1 - c; b0 = b2 = b1 / 2; break;
    case 'alta': b1 = -(1 + c); b0 = b2 = -b1 / 2; break;
    case 'faixa': b0 = al; b1 = 0; b2 = -al; break;
    case 'sino': b0 = 1 + al * A; b1 = a1; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; break;
  }
  b0 /= a0; b1 /= a0; b2 /= a0;
  const d1 = a1 / a0, d2 = a2 / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!;
    const y = b0 * v + b1 * x1 + b2 * x2 - d1 * y1 - d2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y;
  }
  return x;
}

/** Valor da curva no tempo `t`, em linha reta entre os pontos. */
export function em(c: Curva, t: number): number {
  let i = 0;
  while (i < c.length && c[i]![0] <= t) i++;
  if (i === 0) return c[0]![1];
  if (i === c.length) return c[i - 1]![1];
  const [ta, a] = c[i - 1]!, [tb, b] = c[i]!;
  return a + (b - a) * ((t - ta) / (tb - ta));
}

/** Filtro cujo corte anda no tempo: gas escapando, coisa indo embora. */
export function varre(x: Onda, tipo: 'baixa' | 'alta' | 'faixa', corte: Curva, q = 0.707): Onda {
  const k = 1 / q;
  let s1 = 0, s2 = 0, a1 = 0, a2 = 0, a3 = 0;
  for (let i = 0; i < x.length; i++) {
    if ((i & 31) === 0) {
      const g = Math.tan(Math.PI * Math.min(em(corte, i / TAXA), TAXA * 0.45) / TAXA);
      a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2;
    }
    const v0 = x[i]!, v3 = v0 - s2;
    const v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1; s2 = 2 * v2 - s2;
    x[i] = tipo === 'baixa' ? v2 : tipo === 'faixa' ? v1 * k : v0 - k * v1 - v2;
  }
  return x;
}

/** Volume ao longo do tempo, com os pontos em decibeis. Depois do ultimo, silencio. */
export function molda(x: Onda, db: Curva): Onda {
  let i = 0;
  let g = Math.pow(10, db[0]![1] / 20);
  const t0 = Math.round(db[0]![0] * TAXA);
  // Antes do primeiro ponto: entra em 0.3 ms, que e' o ataque de um estalo.
  for (; i < Math.min(t0, x.length); i++) x[i] = 0;
  const sobe = Math.min(13, x.length - i);
  for (let k = 0; k < sobe; k++) x[i + k]! *= k / sobe;
  for (let p = 1; p < db.length; p++) {
    const fim = Math.min(x.length, Math.round(db[p]![0] * TAXA));
    const alvo = Math.pow(10, db[p]![1] / 20);
    const r = fim > i ? Math.pow(alvo / g, 1 / (fim - i)) : 1;
    for (; i < fim; i++) { x[i]! *= g; g *= r; }
    g = alvo;
  }
  for (; i < x.length; i++) { x[i]! *= g; g *= 0.996; }
  return x;
}

export function soma(fora: Onda, x: Onda, t = 0, g = 1): Onda {
  const i0 = Math.round(t * TAXA), n = Math.min(x.length, fora.length - i0);
  for (let i = Math.max(0, -i0); i < n; i++) fora[i0 + i]! += x[i]! * g;
  return fora;
}

export const vezes = (x: Onda, g: number): Onda => { for (let i = 0; i < x.length; i++) x[i]! *= g; return x; };

/** Aperta o som contra um teto redondo: e' o que da' peso a um estouro. */
export function satura(x: Onda, k: number): Onda {
  const n = Math.tanh(k);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i]! * k) / n;
  return x;
}

export function rms(x: Onda, de = 0, ate = x.length): number {
  let s = 0;
  for (let i = de; i < ate; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / Math.max(1, ate - de));
}

/** Deixa o pico em `alvo`, sem corrente continua e com o fim em zero. */
export function acaba(x: Onda, alvo = 1, some = 0.02): Onda {
  filtra(x, 'alta', 24);
  const n = Math.min(x.length, Math.round(some * TAXA));
  for (let i = 0; i < n; i++) x[x.length - 1 - i]! *= i / n;
  return pico(x, alvo);
}

function pico(x: Onda, alvo: number): Onda {
  let p = 0;
  for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]!); if (a > p) p = a; }
  return p > 0 ? vezes(x, alvo / p) : x;
}

/** Frequencia, volume e quantos segundos leva pra cair a um terco. */
export type Modo = readonly [hz: number, ganho: number, tau: number];

/** Uma pancada em coisa dura: cada modo e' um jeito de ela vibrar. */
export function toca(fora: Onda, t: number, modos: readonly Modo[], g = 1): Onda {
  const i0 = Math.round(t * TAXA);
  for (const [f, a, tau] of modos) {
    if (f > TAXA * 0.45) continue;
    const w = 2 * Math.PI * f / TAXA, r = Math.exp(-1 / (tau * TAXA));
    const c = 2 * r * Math.cos(w), r2 = r * r;
    let y1 = a * g * Math.sin(w), y2 = 0;
    const n = Math.min(fora.length - i0, Math.ceil(tau * TAXA * 7));
    for (let i = 0; i < n; i++) {
      fora[i0 + i]! += y1;
      const y = c * y1 - r2 * y2;
      y2 = y1; y1 = y;
    }
  }
  return fora;
}

/**
 * Os modos de uma chapa: proporcoes que NAO sao multiplos inteiros. E' o que separa
 * metal batido de sino afinado; e quanto mais agudo, mais cedo se cala.
 */
const CHAPA = [1, 1.58, 2.24, 2.92, 3.51, 4.16, 5.43, 6.79, 8.21, 9.63, 11.4, 13.1];
export function chapa(f: number, n: number, tau: number, s: Sorte, brilho = 0.7, cala = 0.75): Modo[] {
  return CHAPA.slice(0, n).map((r) => {
    const k = r * s.entre(0.96, 1.04);
    return [f * k, Math.pow(r, -brilho) * s.entre(0.6, 1), tau * Math.pow(r, -cala)] as const;
  });
}

/** Tom que desliza de `f0` a `f1`, chegando la' em `tauF`, e some em `tau`. */
export function soco(fora: Onda, t: number, f0: number, f1: number, tauF: number, tau: number, g: number): Onda {
  const i0 = Math.round(t * TAXA), n = Math.min(fora.length - i0, Math.ceil(tau * TAXA * 7));
  let fase = 0, a = g, df = f0 - f1;
  const ra = Math.exp(-1 / (tau * TAXA)), rf = Math.exp(-1 / (tauF * TAXA));
  for (let i = 0; i < n; i++) {
    fora[i0 + i]! += Math.sin(fase) * a;
    fase += 2 * Math.PI * (f1 + df) / TAXA;
    a *= ra; df *= rf;
  }
  return fora;
}

/** Sopro curto numa faixa: sobe em 0.3 ms e cai em `tau`. */
export function sopro(fora: Onda, t: number, f: number, q: number, tau: number, g: number, s: Sorte): Onda {
  const x = filtra(ruido(tau * 7 + 0.002, s), 'faixa', f, q);
  // Filtro estreito engole quase todo o ruido: o ganho vale pelo que SAI dele.
  vezes(x, 0.35 / Math.max(rms(x), 1e-6));
  return soma(fora, molda(x, [[0, 0], [tau * 7, -61]]), t, g);
}

/** Areia, caco, cascalho: muitos estalinhos de um milesimo, cada vez mais raros e fracos. */
export function graos(fora: Onda, t0: number, t1: number, n: number, f0: number, f1: number, g: number, s: Sorte, tau = 0.0009): Onda {
  for (let i = 0; i < n; i++) {
    const k = Math.pow(s.um(), 1.7);
    toca(fora, t0 + (t1 - t0) * k, [[s.entre(f0, f1), 1, tau * s.entre(0.5, 2)]], g * s.entre(0.25, 1) * (1 - 0.75 * k));
  }
  return fora;
}

/**
 * Emenda o fim no comeco, pra tocar em laco sem estalo. Come `emenda` segundos.
 *
 * O filtro vem ANTES da emenda: depois dela ele comecaria frio, e o fundo do porto estalava
 * uma vez por volta, a cada oito segundos.
 */
export function laco(x: Onda, emenda: number): Onda {
  filtra(x, 'alta', 24);
  const n = Math.round(emenda * TAXA), fora = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const k = i / n;
    // Potencia constante: ruido com ruido somado em linha reta afunda no meio.
    fora[i] = fora[i]! * Math.sqrt(k) + x[x.length - n + i]! * Math.sqrt(1 - k);
  }
  return pico(fora, 1);
}

/** Dente de serra sem serrilhado, na altura da curva: a materia-prima de metal soprado e corda. */
export function serra(fora: Onda, nota: Curva, g: number, fase = 0): Onda {
  let f = fase, d = 0;
  for (let i = 0; i < fora.length; i++) {
    if ((i & 31) === 0) d = em(nota, i / TAXA) / TAXA;
    f += d;
    if (f >= 1) f -= 1;
    let v = 2 * f - 1;
    // Arredonda a quina do dente: sem isto o agudo volta dobrado pra baixo.
    if (f < d) { const k = f / d; v -= k + k - k * k - 1; } else if (f > 1 - d) { const k = (f - 1) / d; v -= k * k + k + k + 1; }
    fora[i]! += v * g;
  }
  return fora;
}
