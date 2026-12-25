/**
 * A tipografia do jogo: Anybody (OFL, ver `assets/fonts/OFL.txt`).
 *
 * E' UMA familia variavel com eixo de largura, e a hierarquia da interface sai
 * dele: larga e pesada nos titulos (parece nome pintado em casco de navio, que
 * e' a cara do ESTALEIRO), estreita nos numeros, normal no texto corrido.
 *
 * Opcional como todo asset daqui: `import.meta.glob` sem o arquivo devolve `{}`
 * e o CSS cai nas fontes estreitas do sistema. Carregada pela API `FontFace`, e
 * nao por `@font-face` no CSS, pra dois ganhos: o build nao quebra sem o
 * arquivo, e da' pra ESPERAR por ela na tela de carregamento — o menu nunca
 * aparece com a fonte errada e troca no meio.
 */
const ARQUIVOS = import.meta.glob('../../assets/fonts/anybody-latin.woff2', {
  eager: true, query: '?url', import: 'default',
}) as Record<string, string>;

export async function carregarFonte(): Promise<void> {
  const url = Object.values(ARQUIVOS)[0];
  if (!url) return;
  try {
    const f = new FontFace('Anybody', `url(${url}) format('woff2')`, {
      weight: '100 900', stretch: '50% 150%', display: 'block',
    });
    document.fonts.add(await f.load());
  } catch {
    // Sem a fonte o jogo segue com a do sistema.
  }
}
