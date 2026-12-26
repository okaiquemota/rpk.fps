import {
  acaba, chapa, filtra, graos, molda, rms, ruido, satura, serra, silencio, soco, soma, sopro, toca, varre, vezes,
  type Onda, type Sorte,
} from './dsp';

/**
 * Os instrumentos. A banda deste jogo e' o proprio estaleiro: casco batido no lugar do
 * bumbo de orquestra, rebite no lugar do prato, apito no lugar da trompa. Tudo afinado em
 * re', e quem toca (a `Musica`) muda a nota pela velocidade.
 */
export const RE2 = 73.42;

/** Marreta em couro de tambor: o pulso. */
export function bumbo(s: Sorte): Onda {
  const x = silencio(0.62);
  soco(x, 0.001, 150, 43, 0.026, 0.13, 1);
  sopro(x, 0.001, 1900, 0.8, 0.0024, 0.22, s);
  sopro(x, 0.001, 210, 0.8, 0.02, 0.24, s);
  return acaba(satura(x, 2.2), 1, 0.08);
}

/** O casco do navio levando uma marretada: um metal do tamanho de um predio. */
export function casco(s: Sorte): Onda {
  const x = silencio(4);
  toca(x, 0.001, chapa(RE2 * 0.9, 12, 1.15, s, 0.62, 0.85), 0.42);
  toca(x, 0.004, chapa(RE2 * 2.01, 9, 0.6, s, 0.7, 0.8), 0.16);
  soco(x, 0.001, 96, 36.7, 0.05, 0.34, 0.85);
  sopro(x, 0.001, 950, 0.7, 0.012, 0.34, s);
  return acaba(satura(x, 1.7), 1, 0.6);
}

export function rebite(s: Sorte): Onda {
  const x = silencio(0.3);
  toca(x, 0.001, chapa(s.entre(690, 760), 11, 0.042, s, 0.25), 0.4);
  sopro(x, 0.001, 5200, 0.8, 0.0016, 0.9, s);
  return acaba(x, 1, 0.06);
}

/** Corrente sacudida: o chiado do contratempo. */
export function corrente(s: Sorte): Onda {
  const x = silencio(0.2);
  graos(x, 0, 0.11, 46, 3200, 9800, 0.6, s, 0.0035);
  return acaba(x, 1, 0.05);
}

/** Valvula de vapor com chapa: a caixa. */
export function valvula(s: Sorte): Onda {
  const x = silencio(0.42);
  const n = varre(ruido(0.4, s), 'faixa', [[0, 2600], [0.4, 1300]], 0.7);
  soma(x, molda(vezes(n, 1 / rms(n)), [[0, -8], [0.03, -13], [0.14, -25], [0.4, -58]]), 0.001);
  toca(x, 0.001, chapa(205, 7, 0.05, s, 0.7), 0.5);
  return acaba(satura(x, 2), 1, 0.06);
}

/** Uma nota grave que range: o motor do navio marcando o tempo. */
export function baixo(s: Sorte): Onda {
  const x = silencio(0.56);
  serra(x, [[0, RE2]], 0.5, s.um());
  serra(x, [[0, RE2 * 1.006]], 0.36, s.um());
  serra(x, [[0, RE2 / 2]], 0.4, s.um());
  varre(x, 'baixa', [[0, 1150], [0.05, 520], [0.3, 190], [0.56, 130]], 1.1);
  return acaba(satura(acaba(molda(x, [[0, 0], [0.12, -3], [0.36, -14], [0.56, -46]]), 1), 1.9), 1, 0.06);
}

/** Cama de cordas, uma nota: entra devagar e fica. Um lado pra cada ouvido. */
export function cordas(s: Sorte): [Onda, Onda] {
  const dura = 6.4;
  const lado = (): Onda => {
    const x = silencio(dura);
    for (let i = 0; i < 5; i++) {
      const des = s.entre(0.993, 1.007), vib = s.entre(0.0012, 0.0028), f = s.entre(4.4, 5.6);
      const nota: [number, number][] = [];
      for (let t = 0; t <= dura; t += 0.04) nota.push([t, RE2 * 2 * des * (1 + vib * Math.sin(2 * Math.PI * f * t))]);
      serra(x, nota, 0.2, s.um());
    }
    varre(x, 'baixa', [[0, 380], [2.2, 980], [4.6, 700], [dura, 320]], 0.7);
    return acaba(molda(x, [[0, -34], [1.3, -3], [2.6, 0], [4.7, -2], [dura, -44]]), 0.9, 0.3);
  };
  return [lado(), lado()];
}

/** Metal soprado: o ataque abre a campana, e e' o abrir que soa a trompa. */
export function trompa(s: Sorte): Onda {
  const dura = 2.6, x = silencio(dura);
  for (const des of [0.997, 1, 1.0035]) serra(x, [[0, RE2 * 2 * des * 0.972], [0.05, RE2 * 2 * des]], 0.34, s.um());
  const n = filtra(ruido(dura, s), 'faixa', 900, 0.7);
  soma(x, vezes(n, 0.05 / rms(n)));
  varre(x, 'baixa', [[0, 260], [0.07, 1900], [0.22, 1350], [1.2, 1050], [dura, 300]], 1);
  filtra(x, 'sino', 520, 1.4, 4);
  return acaba(satura(acaba(molda(x, [[0, -26], [0.055, 0], [0.2, -3], [1.3, -7], [2, -20], [dura, -50]]), 1), 1.6), 1, 0.15);
}

/** Tensao subindo: ar que abre e uma nota que escala. Corta seco no fim. */
export function subida(s: Sorte): Onda {
  const dura = 2.6, x = varre(ruido(dura, s), 'faixa', [[0, 260], [dura, 5200]], 1.4);
  vezes(x, 0.35 / rms(x));
  serra(x, [[0, RE2], [dura, RE2 * 4]], 0.16);
  serra(x, [[0, RE2 * 1.01], [dura, RE2 * 4.08]], 0.16);
  return acaba(molda(x, [[0, -40], [dura * 0.6, -15], [dura - 0.02, 0], [dura, -30]]), 1, 0.012);
}

/** Dois baques: o coracao de quem esta' por um fio. */
export function coracao(s: Sorte): Onda {
  const x = silencio(0.5);
  soco(x, 0.001, 82, 40, 0.02, 0.045, 1);
  soco(x, 0.17, 70, 36, 0.02, 0.05, 0.72);
  sopro(x, 0.001, 150, 0.8, 0.016, 0.2, s);
  sopro(x, 0.17, 130, 0.8, 0.016, 0.14, s);
  return acaba(satura(x, 1.6), 1, 0.06);
}

/** O mundo afundando: a entrada da camera lenta e da morte. */
export function mergulhoGrave(s: Sorte): Onda {
  const x = silencio(1.9);
  soco(x, 0.004, 118, 27, 0.2, 0.42, 1);
  soma(x, molda(varre(vezes(ruido(1.6, s), 0.4), 'baixa', [[0, 2400], [0.25, 500], [1.6, 90]]), [[0, -6], [0.3, -16], [1.6, -56]]));
  return acaba(satura(x, 1.9), 1, 0.25);
}

/** Martelada no casco cheia de agudo, pra marcar: sino de bordo. */
export function sino(s: Sorte): Onda {
  const x = silencio(3.2);
  toca(x, 0.001, [[587.3, 0.7, 0.9], [590.1, 0.35, 0.8], [1175, 0.5, 0.55], [1409, 0.35, 0.5], [1762, 0.32, 0.36], [2349, 0.22, 0.24], [3110, 0.14, 0.14], [4210, 0.09, 0.08]], 0.5);
  sopro(x, 0.001, 3800, 0.8, 0.002, 0.3, s);
  return acaba(x, 1, 0.4);
}
