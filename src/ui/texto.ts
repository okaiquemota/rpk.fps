/**
 * Texto da interface.
 *
 * O codigo do projeto e' escrito sem acento (ver CLAUDE.md), e ate' aqui a tela
 * tambem era: "MUNICAO", "VOCE MORREU". A regra existia por causa da fonte
 * monoespacada do HUD, que desalinhava com acento em alguns sistemas. Com a
 * fonte embutida (`fonte.ts`) esse motivo acabou, e portugues sem acento na
 * tela le' como jogo inacabado.
 *
 * A solucao fica num lugar so': o codigo continua sem acento e `pt()` acentua
 * na hora de escrever na tela, palavra por palavra, por esta tabela. So' entram
 * palavras que nao mudam de sentido com o acento. Pras outras vale o jeito que
 * os comentarios deste projeto ja' usam: apostrofo depois da vogal final. "e'"
 * sai como "\u00e9", "la'" como "l\u00e1", "so'" como "s\u00f3".
 */
const ACENTOS: Record<string, string> = {
  voce: 'voc\u00ea', voces: 'voc\u00eas', nao: 'n\u00e3o', ate: 'at\u00e9', ja: 'j\u00e1', tres: 'tr\u00eas',
  sao: 's\u00e3o', estao: 'est\u00e3o', entao: 'ent\u00e3o', apos: 'ap\u00f3s', atras: 'atr\u00e1s', alem: 'al\u00e9m',
  tambem: 'tamb\u00e9m', alguem: 'algu\u00e9m', ninguem: 'ningu\u00e9m', proximo: 'pr\u00f3ximo', proxima: 'pr\u00f3xima',
  ultimo: '\u00faltimo', ultima: '\u00faltima', unico: '\u00fanico', unica: '\u00fanica', propria: 'pr\u00f3pria',
  proprio: 'pr\u00f3prio', maximo: 'm\u00e1ximo', maxima: 'm\u00e1xima', minimo: 'm\u00ednimo', media: 'm\u00e9dia',
  medio: 'm\u00e9dio', dificil: 'dif\u00edcil', facil: 'f\u00e1cil', rapido: 'r\u00e1pido', rapida: 'r\u00e1pida',
  rapidos: 'r\u00e1pidos', rapidas: 'r\u00e1pidas', inicio: 'in\u00edcio', silencio: 'sil\u00eancio',

  municao: 'muni\u00e7\u00e3o', area: '\u00e1rea', areas: '\u00e1reas', vitoria: 'vit\u00f3ria', vitorias: 'vit\u00f3rias',
  precisao: 'precis\u00e3o', dispersao: 'dispers\u00e3o', cadencia: 'cad\u00eancia', explosao: 'explos\u00e3o',
  fumaca: 'fuma\u00e7a', cabeca: 'cabe\u00e7a', cabecas: 'cabe\u00e7as', chao: 'ch\u00e3o', mao: 'm\u00e3o', maos: 'm\u00e3os',
  bonus: 'b\u00f4nus', forca: 'for\u00e7a', reforcado: 'refor\u00e7ado', balisticas: 'bal\u00edsticas', cirurgica: 'cir\u00fargica',
  eliminacao: 'elimina\u00e7\u00e3o', eliminacoes: 'elimina\u00e7\u00f5es', situacao: 'situa\u00e7\u00e3o',
  sobrevivencia: 'sobreviv\u00eancia', experiencia: 'experi\u00eancia', nivel: 'n\u00edvel', historico: 'hist\u00f3rico',
  corsario: 'cors\u00e1rio', corsarios: 'cors\u00e1rios', secundaria: 'secund\u00e1ria', primaria: 'prim\u00e1ria',
  adversario: 'advers\u00e1rio', adversaria: 'advers\u00e1ria', missao: 'miss\u00e3o', posicao: 'posi\u00e7\u00e3o',

  patio: 'p\u00e1tio', escritorio: 'escrit\u00f3rio', deposito: 'dep\u00f3sito', galpao: 'galp\u00e3o', galpoes: 'galp\u00f5es',

  visao: 'vis\u00e3o', resolucao: 'resolu\u00e7\u00e3o', camera: 'c\u00e2mera', video: 'v\u00eddeo', audio: '\u00e1udio',
  musica: 'm\u00fasica', grafico: 'gr\u00e1fico', graficos: 'gr\u00e1ficos', botao: 'bot\u00e3o', botoes: 'bot\u00f5es',
  opcao: 'op\u00e7\u00e3o', opcoes: 'op\u00e7\u00f5es', numero: 'n\u00famero', numeros: 'n\u00fameros', padrao: 'padr\u00e3o', espaco: 'espa\u00e7o',
  creditos: 'cr\u00e9ditos', pagina: 'p\u00e1gina', tracos: 'tra\u00e7os', triangulos: 'tri\u00e2ngulos',
  ancora: '\u00e2ncora', distancia: 'dist\u00e2ncia', protecao: 'prote\u00e7\u00e3o', perfuracao: 'perfura\u00e7\u00e3o',
  comeco: 'come\u00e7o', comeca: 'come\u00e7a', comecar: 'come\u00e7ar', recomecar: 'recome\u00e7ar', tatico: 't\u00e1tico', pe: 'p\u00e9', agua: '\u00e1gua',
  aceleracao: 'acelera\u00e7\u00e3o', automatico: 'autom\u00e1tico', automatica: 'autom\u00e1tica',
  conclusao: 'conclus\u00e3o', duracao: 'dura\u00e7\u00e3o', usara: 'usar\u00e1', codigo: 'c\u00f3digo',
  ligacao: 'liga\u00e7\u00e3o', endereco: 'endere\u00e7o', comecou: 'come\u00e7ou', comecam: 'come\u00e7am', versoes: 'vers\u00f5es',
};

const AGUDO: Record<string, string> = { a: '\u00e1', e: '\u00e9', i: '\u00ed', o: '\u00f3', u: '\u00fa' };

const maiuscula = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Acentua as palavras conhecidas (e as com apostrofo), mantendo a caixa em que vieram. */
export function pt(texto: string): string {
  return texto.replace(/([A-Za-z]+)(')?/g, (tudo, p: string, apostrofo?: string) => {
    const certo = ACENTOS[p.toLowerCase()];
    if (!certo) {
      const vogal = apostrofo ? AGUDO[p.slice(-1).toLowerCase()] : undefined;
      if (!vogal) return tudo;
      return p.slice(0, -1) + (p === p.toUpperCase() ? vogal.toUpperCase() : vogal);
    }
    if (p.length > 1 && p === p.toUpperCase()) return certo.toUpperCase();
    return p[0] === p[0]!.toUpperCase() ? maiuscula(certo) : certo;
  });
}

/** 'CURTO A' -> 'Curto A': nome que o codigo guarda em caixa-alta, escrito como gente. */
export function frase(texto: string): string {
  return pt(texto.toLowerCase().split(' ').map((p, i) => {
    if (p.length === 1 && 'ab'.includes(p) && i > 0) return p.toUpperCase();
    return i === 0 ? maiuscula(p) : p;
  }).join(' '));
}

export function dinheiro(v: number): string {
  return '$' + Math.round(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** `document.createElement` com classe, pai e texto ja' acentuado. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls = '', pai?: HTMLElement | null, texto?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texto !== undefined) e.textContent = pt(texto);
  pai?.appendChild(e);
  return e;
}

/** Escreve so' quando muda: os setters do HUD rodam todo quadro. */
export function escrever(e: HTMLElement, texto: string): void {
  const t = pt(texto);
  if (e.textContent !== t) e.textContent = t;
}
