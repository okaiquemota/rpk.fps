/**
 * Quem esta' desenhando: GPU de verdade ou rasterizador por software.
 *
 * Vale mais do que parece. A causa mais comum de "o jogo esta' travado" num
 * jogo WebGL nao esta' no jogo: e' o navegador caindo pra software — SwiftShader
 * no Chrome, llvmpipe no Linux, "Microsoft Basic Render Driver" (WARP) no
 * Windows quando falta driver de video ou a sessao e' remota. Nesse estado cada
 * pixel e' calculado na CPU, e nenhuma otimizacao de shader muda a ordem de
 * grandeza.
 *
 * Sabendo disso na inicializacao da' pra fazer duas coisas uteis: avisar (o F3
 * acende em vermelho) e ja' nascer com ajustes que tornam o jogo jogavel
 * assim — resolucao menor e sem suavizacao de serrilhado, que em software sao
 * os dois maiores custos.
 *
 * Detecta uma vez so': cada chamada criaria um contexto WebGL descartavel.
 */
import * as THREE from 'three';
import type { Qualidade } from '../config';

interface RendererInfo {
  /** Nome legivel do renderizador, pra mostrar no F3. */
  nome: string;
  /** Verdadeiro quando quem desenha e' a CPU. */
  software: boolean;
}

let cache: RendererInfo | null = null;

export function detectRenderer(): RendererInfo {
  if (cache) return cache;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) {
      cache = { nome: 'sem WebGL', software: true };
    } else {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const cru = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      cache = {
        nome: cru.replace(/^ANGLE \(|\)$/g, '').slice(0, 46),
        software: /swiftshader|llvmpipe|software|basic render|basic display|microsoft basic/i.test(cru),
      };
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    cache = { nome: 'desconhecida', software: false };
  }
  return cache;
}

/**
 * O nivel grafico pra comecar, pelo nome da placa. E' so' o ponto de partida:
 * quem segura o fps depois e' a resolucao que se ajusta sozinha, e a escolha
 * fica nos ajustes. Video integrado comeca no meio — ele divide a memoria com o
 * processador, e o que os passes extras gastam e' justamente memoria.
 */
export function qualidadeSugerida(): Qualidade {
  const { software, nome } = detectRenderer();
  if (software) return 'baixa';
  if (/intel(?!.*arc)|radeon\(tm\) graphics|radeon (vega|graphics)|mali|adreno|powervr|apple gpu/i.test(nome)) return 'media';
  return 'alta';
}

/**
 * Cria o renderer do jogo.
 *
 * Mora aqui, e nao no `Game`, porque precisa existir ANTES dele: os modelos sao
 * carregados antes do jogo (o aquecimento de shaders precisa dos materiais
 * deles), e textura comprimida so' pode ser decodificada depois que o
 * `KTX2Loader` souber o que esta GPU aceita — o que exige um renderer.
 *
 * Sem suavizacao na TELA de proposito: o que chega nela e' um retangulo ja'
 * pronto. Quem suaviza a cena e' o alvo do pos-processamento (`core/Pos`).
 */
export function createRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  return new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: 'high-performance',
  });
}
