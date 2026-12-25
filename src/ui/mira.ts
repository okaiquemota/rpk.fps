/**
 * Aparencia da mira, escolhida nos ajustes. O mesmo desenho serve pro HUD e pra
 * previa da tela de ajustes: os dois sao cinco `<i>` (quatro tracos e o ponto)
 * comandados por variaveis de CSS, entao a previa nunca mente.
 */
export interface MiraConfig {
  cor: string;
  /** Comprimento de cada traco, em pixels. */
  tamanho: number;
  espessura: number;
  /** Buraco no meio, em pixels, antes de a dispersao abrir a mira. */
  vao: number;
  ponto: boolean;
  tracos: boolean;
  /** Abre com a dispersao da arma. Desligada, a mira fica parada. */
  dinamica: boolean;
}

/** Cores que aparecem sobre o concreto claro e sobre a sombra. */
export const CORES_DA_MIRA: { nome: string; cor: string }[] = [
  { nome: 'Verde', cor: '#46f3a2' },
  { nome: 'Ciano', cor: '#3fe3ff' },
  { nome: 'Amarela', cor: '#ffe14a' },
  { nome: 'Rosa', cor: '#ff6fd0' },
  { nome: 'Vermelha', cor: '#ff4a36' },
  { nome: 'Branca', cor: '#ffffff' },
];

export const MIRA_PADRAO: MiraConfig = {
  cor: '#46f3a2', tamanho: 7, espessura: 2, vao: 3, ponto: false, tracos: true, dinamica: true,
};

export function montarMira(alvo: HTMLElement): void {
  alvo.replaceChildren(...Array.from({ length: 5 }, () => document.createElement('i')));
}

export function vestirMira(alvo: HTMLElement, m: MiraConfig): void {
  const s = alvo.style;
  s.setProperty('--cor', m.cor);
  s.setProperty('--tam', `${m.tamanho}px`);
  s.setProperty('--esp', `${m.espessura}px`);
  s.setProperty('--vao', `${m.vao}px`);
  alvo.classList.toggle('ponto', m.ponto || !m.tracos);
  alvo.classList.toggle('sem-traco', !m.tracos);
}
