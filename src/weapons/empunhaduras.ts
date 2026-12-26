import type { WeaponId } from './WeaponDefs';
import type { Mao } from './bracos';
import type { NomeDaParte } from './vestidas';
import { PEGADAS, type Ponto } from './pegadas';

/**
 * Como o jogador segura cada arma: onde a arma fica na tela, por onde passa a linha
 * de mira, onde cada mao fecha e o que as duas fazem na recarga.
 *
 * Tudo em metros no espaco do rig (cano em -Z, +X pra direita, +Y pra cima).
 * `scratchpad/empunhadura.html` mostra cada arma do olho do jogador e de fora, com um
 * controle pra parar a recarga e o tiro em qualquer instante.
 */

/** [quando (0 a 1), x, y, z, giro X, giro Y, giro Z, ritmo]. */
export type Quadro = readonly [number, number, number, number, number, number, number, Ritmo?];
/** Como se chega no quadro: macio (padrao), acelerando, freando ou direto. */
export type Ritmo = 'cai' | 'freia' | 'reto';

/**
 * Um lugar onde a mao para. `com` = vai junto com aquela peca da arma; `leva` = o
 * contrario, a peca vai na mao enquanto ela anda ATE' aqui (o cartucho da escopeta).
 */
export interface Posto extends Mao {
  com?: NomeDaParte;
  leva?: NomeDaParte;
  /** Nao acompanha a arma: a mao que so' equilibra o golpe de faca. */
  livre?: boolean;
}

export type SomDaMao = 'solta' | 'encaixa' | 'puxa' | 'bate' | 'cartucho';

export interface Sequencia {
  /** Soma a` pose da arma. */
  arma?: readonly Quadro[];
  direita?: readonly (readonly [number, string])[];
  esquerda?: readonly (readonly [number, string])[];
  partes?: Partial<Record<NomeDaParte, readonly Quadro[]>>;
  /** Quando a peca nao aparece: [de, ate]. */
  some?: Partial<Record<NomeDaParte, readonly (readonly [number, number])[]>>;
  sons?: readonly (readonly [number, SomDaMao])[];
}

export interface Empunhadura {
  /** Tamanho da mao perto desta arma. As armas longas sao encolhidas pra caber perto do olho. */
  mao: number;
  /** Onde a arma descansa na tela, e pra onde aponta. Sem isto vale o padrao do `ViewModel`. */
  quadril?: { em: Ponto; giro: Ponto };
  /** Linha de mira: a alca, a massa e a que distancia do olho a alca fica. */
  mira?: { alca: Ponto; massa: Ponto; olho: number };
  direita: Posto;
  esquerda: Posto;
  /** Cotovelos no espaco da camera: direito e esquerdo. */
  cotovelos: readonly [Ponto, Ponto];
  postos?: Record<string, Posto>;
  recarga?: Sequencia;
  /** Depois de cada tiro: armar a bomba, puxar o ferrolho. Em segundos. */
  tiro?: Sequencia & { dura: number };
  /** O ferrolho que volta sozinho a cada tiro: quanto anda, e se fica aberto sem bala. */
  ferrolho?: { curso: number; tempo: number; trava?: number };
  /** Janela de ejecao: de onde a capsula sai, pra onde (m/s) e quantos segundos depois do tiro. */
  janela?: { em: Ponto; vai: Ponto; quando?: number };
}

/** Fora da tela, embaixo: onde a mao pega e larga o que nao se ve'. */
const FORA: Posto = { pose: 'pente', em: [-0.08, -0.34, 0.12], dedos: [0.3, 0.75, -0.6], palma: [0.9, 0, 0.4], livre: true };

/**
 * Mao direita no punho: palma do lado direito, dedos fechando pela frente. `abre`
 * positivo poe o pulso ATRAS do punho; negativo, a` direita dele (coronha reta).
 */
function noPunho(id: WeaponId, abre = 0.3, sobe = 0, inclina = PEGADAS[id]!.inclina): Posto {
  const p = PEGADAS[id]!;
  const s = Math.sin(inclina), c = Math.cos(inclina);
  return {
    pose: 'punho', em: [p.punho[0], p.punho[1] + sobe, p.punho[2]],
    dedos: [Math.sin(abre) * 0.8, -s, -c], palma: [-Math.cos(abre), 0, -Math.sin(abre)],
  };
}

export const EMPUNHADURAS: Partial<Record<WeaponId, Empunhadura>> = {
  pistol: {
    mao: 1.12,
    quadril: { em: [0.16, -0.17, -0.4], giro: [0.02, 0.04, 0] },
    mira: { alca: [-0.02, 0.0935, 0.06], massa: [-0.02, 0.0985, -0.14], olho: 0.37 },
    direita: noPunho('pistol'),
    esquerda: { pose: 'apoio', em: [-0.022, -0.012, 0.042], dedos: [0.35, -0.2, -0.92], palma: [0.92, 0.05, 0.36] },
    cotovelos: [[0.32, -0.42, 0.16], [-0.17, -0.44, 0.12]],
    ferrolho: { curso: 0.03, tempo: 0.11, trava: 0.79 },
    janela: { em: [-0.008, 0.075, -0.03], vai: [1.5, 1.9, 0.5] },
    postos: {
      pente: { pose: 'pente', em: [-0.02, -0.075, 0.068], dedos: [0.35, 0.72, -0.6], palma: [0.75, 0.1, 0.62], com: 'pente' },
    },
    recarga: {
      arma: [[0, 0, 0, 0, 0, 0, 0], [0.14, -0.015, 0.058, 0.02, 0.34, 0.16, -0.3], [0.5, -0.02, 0.066, 0.02, 0.36, 0.18, -0.34],
        [0.6, -0.018, 0.082, 0.014, 0.41, 0.18, -0.31, 'freia'], [0.72, -0.012, 0.05, 0.012, 0.26, 0.12, -0.2], [0.8, -0.004, 0.012, -0.004, 0.02, 0.03, -0.04, 'cai'], [0.88, 0, 0.002, 0.006, 0.02, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
      esquerda: [[0, 'esquerda'], [0.05, 'esquerda'], [0.22, 'fora'], [0.27, 'pente'], [0.64, 'pente'], [0.86, 'esquerda']],
      partes: { pente: [[0.1, 0, 0, 0, 0, 0, 0], [0.26, -0.02, -0.5, 0.16, 0.2, 0, 0.2, 'cai'], [0.265, -0.1, -0.26, 0.17, 0.3, 0, 0.5, 'reto'], [0.47, -0.004, -0.07, 0.02, 0, 0, 0], [0.58, 0, 0, 0, 0, 0, 0, 'cai']] },
      sons: [[0.1, 'solta'], [0.57, 'encaixa'], [0.79, 'bate']],
    },
  },
  deagle: {
    mao: 1.08,
    quadril: { em: [0.16, -0.165, -0.42], giro: [0.02, 0.04, 0] },
    mira: { alca: [-0.02, 0.0805, 0.087], massa: [-0.02, 0.0815, -0.16], olho: 0.37 },
    direita: noPunho('deagle'),
    esquerda: { pose: 'apoio', em: [-0.022, -0.02, 0.06], dedos: [0.35, -0.2, -0.92], palma: [0.92, 0.05, 0.36] },
    cotovelos: [[0.32, -0.42, 0.16], [-0.17, -0.44, 0.12]],
    ferrolho: { curso: 0.032, tempo: 0.14, trava: 0.79 },
    janela: { em: [-0.006, 0.065, -0.02], vai: [1.7, 2.1, 0.6] },
    postos: {
      pente: { pose: 'pente', em: [-0.02, -0.066, 0.092], dedos: [0.35, 0.72, -0.6], palma: [0.75, 0.1, 0.62], com: 'pente' },
    },
    recarga: {
      arma: [[0, 0, 0, 0, 0, 0, 0], [0.14, -0.015, 0.058, 0.02, 0.34, 0.16, -0.3], [0.5, -0.02, 0.066, 0.02, 0.36, 0.18, -0.34],
        [0.6, -0.018, 0.082, 0.014, 0.41, 0.18, -0.31, 'freia'], [0.72, -0.012, 0.05, 0.012, 0.26, 0.12, -0.2], [0.8, -0.004, 0.012, -0.004, 0.02, 0.03, -0.04, 'cai'], [0.88, 0, 0.002, 0.006, 0.02, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
      esquerda: [[0, 'esquerda'], [0.05, 'esquerda'], [0.22, 'fora'], [0.27, 'pente'], [0.64, 'pente'], [0.86, 'esquerda']],
      partes: { pente: [[0.1, 0, 0, 0, 0, 0, 0], [0.26, -0.02, -0.5, 0.16, 0.2, 0, 0.2, 'cai'], [0.265, -0.1, -0.26, 0.17, 0.3, 0, 0.5, 'reto'], [0.47, -0.004, -0.07, 0.02, 0, 0, 0], [0.58, 0, 0, 0, 0, 0, 0, 'cai']] },
      sons: [[0.1, 'solta'], [0.57, 'encaixa'], [0.79, 'bate']],
    },
  },
  smg: {
    mao: 0.8,
    quadril: { em: [0.18, -0.2, -0.3], giro: [0.02, 0, 0] },
    mira: { alca: [-0.03, 0.115, -0.04], massa: [-0.03, 0.1165, -0.25], olho: 0.175 },
    direita: noPunho('smg'),
    esquerda: { pose: 'telha', em: [-0.031, 0.058, -0.215], dedos: [0.74, 0.12, -0.66], palma: [-0.3, 0.94, 0.05] },
    cotovelos: [[0.32, -0.36, 0.3], [-0.24, -0.5, -0.02]],
    janela: { em: [-0.012, 0.07, -0.1], vai: [2.3, 1.2, 0.4] },
    postos: {
      pente: { pose: 'pente', em: [-0.03, -0.045, -0.15], dedos: [0.55, 0.6, -0.58], palma: [0.62, 0.2, 0.75], com: 'pente' },
    },
    recarga: {
      arma: [[0, 0, 0, 0, 0, 0, 0], [0.12, -0.02, 0.04, 0.02, 0.2, 0.12, -0.28], [0.24, -0.02, 0.03, 0.02, 0.16, 0.12, -0.3], [0.5, -0.02, 0.05, 0.02, 0.22, 0.12, -0.3],
        [0.6, -0.02, 0.066, 0.015, 0.26, 0.12, -0.26, 'freia'], [0.78, -0.006, 0.012, 0.006, 0.05, 0.03, -0.06], [1, 0, 0, 0, 0, 0, 0]],
      esquerda: [[0, 'esquerda'], [0.1, 'pente'], [0.64, 'pente'], [0.86, 'esquerda']],
      partes: { pente: [[0.12, 0, 0, 0, 0, 0, 0], [0.26, -0.09, -0.32, 0.12, 0.4, 0, 0.3, 'cai'], [0.31, -0.09, -0.32, 0.12, 0.4, 0, 0.3], [0.49, 0, -0.06, 0.006, 0.05, 0, 0], [0.58, 0, 0, 0, 0, 0, 0, 'cai']] },
      sons: [[0.12, 'solta'], [0.57, 'encaixa'], [0.76, 'bate']],
    },
  },
  rifle: {
    mao: 0.76,
    direita: noPunho('rifle'),
    esquerda: { pose: 'telha', em: [-0.127, 0.15, -0.075], dedos: [0.74, 0.12, -0.66], palma: [-0.3, 0.94, 0.05] },
    cotovelos: [[0.32, -0.33, 0.34], [-0.18, -0.46, 0.08]],
    janela: { em: [-0.1, 0.16, 0.02], vai: [2.4, 2.1, -0.2] },
    postos: {
      // No comeco do clipe o pente vem deitado (o topo pra direita): sem um posto
      // proprio, o pulso dava a volta por cima da mao.
      deitado: { pose: 'pente', em: [-0.127, 0.055, 0.012], dedos: [-0.27, 0.51, -0.81], palma: [-0.94, -0.18, 0.24], com: 'pente' },
      pente: { pose: 'pente', em: [-0.127, 0.06, 0.012], dedos: [0.6, 0.62, -0.5], palma: [0.6, 0.1, 0.78], com: 'pente' },
      // A arma rola pra esquerda e a alavanca fica pra cima: a mao vem por cima da tampa.
      ferrolho: { pose: 'pinca', em: [-0.1, 0.172, 0.0], dedos: [0.5, -0.63, -0.57], palma: [-0.72, -0.67, 0.1], com: 'ferrolho' },
    },
    recarga: {
      esquerda: [[0, 'esquerda'], [0.04, 'fora'], [0.045, 'deitado'], [0.15, 'deitado'], [0.24, 'pente'], [0.6, 'pente'], [0.7, 'ferrolho'], [0.835, 'ferrolho'], [0.96, 'esquerda']],
      sons: [[0.17, 'solta'], [0.55, 'encaixa'], [0.72, 'puxa'], [0.84, 'bate']],
    },
  },
  shotgun: {
    mao: 0.74,
    quadril: { em: [0.18, -0.19, -0.3], giro: [0.02, 0, 0] },
    mira: { alca: [-0.04, 0.0835, -0.02], massa: [-0.04, 0.077, -0.43], olho: 0.15 },
    // O pescoco da coronha cruza a palma na diagonal: com a mao no angulo dele o
    // pulso subia acima do cano e a manga tapava a mira.
    direita: { ...noPunho('shotgun', 0.02, -0.012, 0.3), em: [-0.028, 0.022, 0.014] },
    esquerda: { pose: 'telha', em: [-0.04, 0.034, -0.205], dedos: [0.74, 0.12, -0.66], palma: [-0.3, 0.94, 0.05], com: 'bomba' },
    cotovelos: [[0.36, -0.36, 0.3], [-0.24, -0.5, -0.02]],
    janela: { em: [-0.02, 0.045, -0.09], vai: [1.7, 0.9, 0.3], quando: 0.27 },
    postos: {
      boca: { pose: 'pinca', em: [-0.04, 0.0, -0.075], dedos: [0.42, 0.72, -0.55], palma: [0.3, 0.55, 0.78], leva: 'cartucho' },
      bolso: { pose: 'pinca', em: [-0.1, -0.26, 0.04], dedos: [0.3, 0.75, -0.6], palma: [0.5, 0.3, 0.8] },
    },
    tiro: {
      dura: 0.6,
      arma: [[0.22, 0, 0, 0, 0, 0, 0], [0.45, 0, -0.008, 0.012, 0.05, 0, 0.03], [0.75, 0, -0.004, 0.004, 0.02, 0, 0.01], [1, 0, 0, 0, 0, 0, 0]],
      partes: { bomba: [[0.24, 0, 0, 0, 0, 0, 0], [0.46, 0, 0, 0.052, 0, 0, 0], [0.56, 0, 0, 0.052, 0, 0, 0], [0.78, 0, 0, 0, 0, 0, 0]] },
      sons: [[0.3, 'puxa'], [0.72, 'bate']],
    },
    recarga: {
      arma: [[0, 0, 0, 0, 0, 0, 0], [0.12, -0.01, 0.05, 0.02, 0.3, 0.14, -0.42], [0.76, -0.01, 0.05, 0.02, 0.3, 0.14, -0.42], [0.88, 0, 0, 0.006, 0.04, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
      esquerda: [[0, 'esquerda'], [0.12, 'bolso'], [0.21, 'boca'], [0.3, 'bolso'], [0.38, 'boca'], [0.47, 'bolso'], [0.55, 'boca'], [0.64, 'bolso'], [0.72, 'boca'], [0.84, 'esquerda']],
      partes: { bomba: [[0.86, 0, 0, 0, 0, 0, 0], [0.91, 0, 0, 0.052, 0, 0, 0], [0.97, 0, 0, 0, 0, 0, 0]] },
      sons: [[0.21, 'cartucho'], [0.38, 'cartucho'], [0.55, 'cartucho'], [0.72, 'cartucho'], [0.89, 'puxa'], [0.96, 'bate']],
    },
  },
  sniper: {
    mao: 0.72,
    quadril: { em: [0.18, -0.19, -0.3], giro: [0.02, 0, 0] },
    mira: { alca: [-0.049, 0.08, 0], massa: [-0.049, 0.08, -0.23], olho: 0.26 },
    direita: noPunho('sniper'),
    esquerda: { pose: 'telha', em: [-0.048, 0.024, -0.2], dedos: [0.74, 0.12, -0.66], palma: [-0.3, 0.94, 0.05] },
    cotovelos: [[0.36, -0.36, 0.3], [-0.24, -0.5, -0.02]],
    janela: { em: [-0.035, 0.045, -0.09], vai: [1.5, 1.3, 0.3], quando: 0.56 },
    postos: {
      ferrolho: { pose: 'pinca', em: [-0.0165, 0.0365, -0.042], dedos: [-0.35, 0.35, -0.87], palma: [-0.75, 0.45, 0.48], com: 'ferrolho' },
      pente: { pose: 'pente', em: [-0.0485, -0.03, -0.11], dedos: [0.55, 0.6, -0.58], palma: [0.62, 0.2, 0.75], com: 'pente' },
    },
    tiro: {
      dura: 1.15,
      arma: [[0.2, 0, 0, 0, 0, 0, 0], [0.42, -0.004, -0.006, 0.008, 0.03, 0, 0.12], [0.74, -0.004, -0.004, 0.006, 0.03, 0, 0.1], [0.96, 0, 0, 0, 0, 0, 0]],
      direita: [[0, 'direita'], [0.12, 'direita'], [0.28, 'ferrolho'], [0.8, 'ferrolho'], [0.97, 'direita']],
      partes: { ferrolho: [[0.28, 0, 0, 0, 0, 0, 0], [0.38, 0, 0, 0, 0, 0, 1.0], [0.5, 0, 0, 0.075, 0, 0, 1.0], [0.56, 0, 0, 0.075, 0, 0, 1.0], [0.7, 0, 0, 0, 0, 0, 1.0], [0.79, 0, 0, 0, 0, 0, 0]] },
      sons: [[0.33, 'puxa'], [0.68, 'bate']],
    },
    recarga: {
      arma: [[0, 0, 0, 0, 0, 0, 0], [0.12, -0.01, 0.04, 0.02, 0.16, 0.1, -0.24], [0.44, -0.01, 0.046, 0.02, 0.18, 0.1, -0.26], [0.52, -0.01, 0.06, 0.016, 0.2, 0.1, -0.23, 'freia'], [0.62, -0.01, 0.036, 0.02, 0.16, 0.08, -0.16], [0.84, 0, 0.006, 0.006, 0.05, 0, 0.08], [1, 0, 0, 0, 0, 0, 0]],
      esquerda: [[0, 'esquerda'], [0.12, 'pente'], [0.55, 'pente'], [0.7, 'esquerda']],
      direita: [[0, 'direita'], [0.62, 'direita'], [0.7, 'ferrolho'], [0.93, 'ferrolho'], [1, 'direita']],
      partes: {
        pente: [[0.14, 0, 0, 0, 0, 0, 0], [0.25, -0.09, -0.3, 0.12, 0.4, 0, 0.3, 'cai'], [0.29, -0.09, -0.3, 0.12, 0.4, 0, 0.3], [0.44, 0, -0.05, 0.006, 0.05, 0, 0], [0.51, 0, 0, 0, 0, 0, 0, 'cai']],
        ferrolho: [[0.7, 0, 0, 0, 0, 0, 0], [0.74, 0, 0, 0, 0, 0, 1.0], [0.79, 0, 0, 0.075, 0, 0, 1.0], [0.87, 0, 0, 0, 0, 0, 1.0], [0.92, 0, 0, 0, 0, 0, 0]],
      },
      sons: [[0.14, 'solta'], [0.5, 'encaixa'], [0.76, 'puxa'], [0.86, 'bate']],
    },
  },
  knife: {
    mao: 1,
    quadril: { em: [0.19, -0.2, -0.4], giro: [0, 0, 0] },
    direita: { pose: 'cabo', em: [0, 0, 0], dedos: [-0.4, -0.45, -0.8], palma: [-0.9, 0.06, 0.42] },
    esquerda: { pose: 'cabo', em: [-0.44, -0.06, -0.06], dedos: [0.4, 0.4, -0.8], palma: [0.75, 0.2, 0.45], livre: true },
    cotovelos: [[0.34, -0.4, 0.16], [-0.34, -0.5, 0.1]],
  },
};

/** Pronta pra lancar: a outra mao ja' esta' na argola, e sai com ela no clique. */
const GRANADA: Empunhadura = {
  mao: 1,
  quadril: { em: [0.15, -0.165, -0.42], giro: [0, 0, 0] },
  direita: { pose: 'granada', em: [0, 0, 0], dedos: [-0.15, 0.15, -1], palma: [-0.95, 0.1, 0.1] },
  esquerda: { pose: 'pinca', em: [0, 0, 0], dedos: [0.75, 0.25, -0.6], palma: [0.5, -0.55, 0.66], com: 'cartucho' },
  cotovelos: [[0.34, -0.4, 0.16], [-0.26, -0.44, 0.1]],
  postos: {
    puxada: { pose: 'pinca', em: [-0.3, -0.05, 0.08], dedos: [0.45, 0.5, -0.74], palma: [0.6, 0.1, 0.6], livre: true, leva: 'cartucho' },
    longe: { pose: 'pinca', em: [-0.42, -0.36, 0.14], dedos: [0.4, 0.6, -0.7], palma: [0.7, 0.1, 0.6], livre: true },
  },
  tiro: { dura: 0.42, esquerda: [[0, 'esquerda'], [0.24, 'puxada'], [0.6, 'longe']], sons: [[0.02, 'puxa']] },
};
for (const id of ['he', 'flash', 'smoke'] as const) EMPUNHADURAS[id] = GRANADA;

export const postoFora = FORA;

/** O cabo atravessa a palma na diagonal: e' o que poe a lamina pra frente sem quebrar o pulso. */
export const DIAGONAL_DA_FACA = 0.36;
