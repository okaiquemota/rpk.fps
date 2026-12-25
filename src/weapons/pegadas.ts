import type { WeaponId } from './WeaponDefs';

/** Um ponto no espaco do rig do `ViewModel`, em metros (cano em -Z). */
export type Ponto = readonly [number, number, number];

/**
 * Onde as maos pegam em cada modelo de `assets/models/`, medido na grade de
 * `scratchpad/pegadas.html` (rode `npm run dev` e abra a pagina: a coordenada
 * lida ali e' o numero que vai aqui).
 *
 * Serve pras duas pontas do jogo: a mao que o jogador ve' na tela e a mao do
 * boneco que segura a mesma arma do outro lado do mapa.
 */
export interface Pegada {
  /** Centro do punho, na altura da palma. */
  punho: Ponto;
  /** Onde a mao de apoio fecha: a telha, ou por cima da outra mao nas pistolas. */
  telha: Ponto;
}

export const PEGADAS: Partial<Record<WeaponId, Pegada>> = {
  pistol: { punho: [-0.019, 0.0, 0.06], telha: [-0.019, -0.012, 0.045] },
  deagle: { punho: [-0.019, -0.008, 0.078], telha: [-0.019, -0.02, 0.062] },
  smg: { punho: [-0.031, 0.012, -0.053], telha: [-0.031, 0.056, -0.205] },
  rifle: { punho: [-0.127, 0.108, 0.142], telha: [-0.127, 0.148, -0.045] },
  shotgun: { punho: [-0.039, 0.034, 0.012], telha: [-0.039, 0.03, -0.19] },
  sniper: { punho: [-0.048, -0.004, 0.004], telha: [-0.048, 0.02, -0.19] },
};
