/**
 * Icones da interface, em SVG dentro do codigo (nenhum arquivo pra baixar).
 *
 * Todos usam `currentColor`, entao herdam a cor do texto em volta — a do time,
 * a do alerta. As excecoes sao as bandeiras: a cor delas E' o significado.
 */
const svg = (corpo: string, caixa = '0 0 24 24'): string =>
  `<svg viewBox="${caixa}" aria-hidden="true" focusable="false">${corpo}</svg>`;

const cheio = (d: string): string => `<path fill="currentColor" fill-rule="evenodd" d="${d}"/>`;
const traco = (d: string, w = 2.2): string =>
  `<path fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;

export const ICONE = {
  colete: svg(cheio('M7 2.5 9.2 5h5.6L17 2.5l3.2 1.3-.6 4.4c-.2 1.3.2 2.4 1.1 3.3V21H3.3v-9.5c.9-.9 1.3-2 1.1-3.3l-.6-4.4L7 2.5Zm-.9 11.2v4.6h4.7v-4.6H6.1Zm7.1 0v4.6h4.7v-4.6h-4.7Z')),
  capacete: svg(cheio('M12 4c5.2 0 9.2 3.8 9.2 9v4.6h-4.4L15 14.4H2.8V13c0-5.2 4-9 9.2-9ZM2.8 16h11.3l1.2 2.2c-1 .8-2.4 1.2-4 1.2-3.4 0-6.6-1.2-8.5-3.4Z')),
  kit: svg(traco('M8 3c-1 3 .5 5.400 4 7.500C15.500 8.400 17 6 16 3', 2.400) + traco('M12 10.500 6.500 21M12 10.500 17.500 21', 2.800) + `<circle cx="12" cy="10.500" r="1.900" fill="currentColor"/>`),
  carga: svg(cheio('M6.500 2.500h2V6h7V2.500h2V6H20c.8 0 1.500.7 1.500 1.500v12c0 .8-.7 1.500-1.500 1.500H4c-.8 0-1.500-.7-1.500-1.500v-12C2.500 6.700 3.200 6 4 6h2.500V2.500ZM5.500 9v4.500h8V9h-8Zm11.500.2a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600ZM5.500 16v2h13v-2h-13Z')),
  caveira: svg(cheio('M12 2.500c-5 0-8.800 3.300-8.800 8 0 2.900 1.400 5 3.500 6.300V21h2.600v-2h1.500v2h2.400v-2h1.500v2h2.600v-4.200c2.100-1.300 3.500-3.400 3.500-6.300 0-4.700-3.800-8-8.800-8ZM8.400 9.300a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400Zm7.200 0a2.200 2.200 0 1 1 0 4.400 2.200 2.200 0 0 1 0-4.400ZM12 13.200l1.300 2.600h-2.600l1.300-2.600Z')),
  // Tiro na cabeca: a cabeca de perfil com a linha do tiro atravessada.
  cabeca: svg(cheio('M12.500 2.800c4.400 0 7.500 3 7.500 7.300 0 2.700-1.100 4.700-2.900 6V21H9.300v-2.600H7.200c-1 0-1.700-.7-1.700-1.700v-2.500H3.700l2-3.700c.1-4.500 2.700-7.700 6.800-7.700Zm-.200 4.400-1 2.600-2.700.200 2.100 1.700-.700 2.700 2.300-1.500 2.300 1.500-.700-2.700 2.100-1.700-2.700-.200-1-2.600Z')),
  relogio: svg(traco('M12 7v5.200l3.400 2') + `<circle cx="12" cy="12" r="8.800" fill="none" stroke="currentColor" stroke-width="2.200"/>`),
  estrela: svg(cheio('m12 2.600 2.900 6 6.600.9-4.800 4.600 1.200 6.500L12 17.500l-5.900 3.100 1.200-6.500L2.500 9.500l6.600-.9 2.900-6Z')),
  olho: svg(cheio('M12 5c5 0 8.700 3.700 10.300 7-1.600 3.300-5.300 7-10.300 7S3.300 15.300 1.700 12C3.300 8.700 7 5 12 5Zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 2.200a1.800 1.800 0 1 1 0 3.600 1.800 1.800 0 0 1 0-3.600Z')),
  moeda: svg(cheio('M12 2.500a9.500 9.500 0 1 0 0 19 9.500 9.500 0 0 0 0-19Zm-1 3.300h2v1.300c1.500.3 2.600 1.300 2.800 2.800h-2.200c-.2-.6-.8-1-1.600-1-1 0-1.600.4-1.600 1.100 0 .7.600 1 2 1.300 2.200.4 3.500 1.200 3.500 3 0 1.500-1.100 2.600-2.900 2.900v1.200h-2v-1.200c-1.800-.3-3-1.400-3.100-3.100h2.200c.2.900.9 1.300 2 1.300s1.700-.4 1.700-1.100c0-.7-.5-1-2.100-1.300-2.200-.4-3.400-1.200-3.400-3 0-1.500 1-2.600 2.700-2.900V5.800Z')),

  // ---- times ----
  /** Corsarios: gancho de cais. */
  corsarios: svg(traco('M12 6.800V13a4.700 4.700 0 1 1-6.600-4.300', 3) + `<circle cx="12" cy="4.300" r="2.300" fill="none" stroke="currentColor" stroke-width="2.200"/>` + cheio('m5.400 5.200 3.300 4.100-5.200.900z')),
  /** Guarda: ancora. */
  guarda: svg(traco('M12 7.200v13M7.200 10.600h9.600', 2.800) + traco('M4 13.500c.4 4 3.700 7 8 7s7.600-3 8-7', 2.800) + `<circle cx="12" cy="4.700" r="2.400" fill="none" stroke="currentColor" stroke-width="2.200"/>`),
} as const;

/**
 * As areas usam as bandeiras do Codigo Internacional de Sinais: ALFA (branca e
 * azul) e BRAVO (vermelha), as duas com o recorte de andorinha. E' como um porto
 * de verdade escreve A e B, e no meio da rodada a cor chega antes da letra.
 */
export const BANDEIRA: Record<'A' | 'B', string> = {
  A: svg('<path fill="#f3efe4" d="M1 3h11v18H1z"/><path fill="#1f5fb4" d="M12 3h11l-5 9 5 9H12z"/>'),
  B: svg('<path fill="#e23b2e" d="M1 3h22l-5 9 5 9H1z"/>'),
};

/**
 * A marca: o disco de Plimsoll, a linha de carga pintada no casco de todo navio
 * — um circulo cortado por uma linha. Lido por quem joga, e' uma mira.
 */
export const MARCA = '<svg class="marca" viewBox="0 0 40 24" aria-hidden="true">'
  + '<circle cx="20" cy="12" r="8.700" fill="none" stroke="currentColor" stroke-width="3.600"/>'
  + '<path stroke="currentColor" stroke-width="3.600" d="M2 12h36"/></svg>';
