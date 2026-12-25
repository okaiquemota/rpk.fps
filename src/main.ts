import { Game } from './core/Game';
import { loadWeaponModels } from './weapons/WeaponModels';
import { loadBotBodies } from './comp/BotBodies';
import { createRenderer } from './core/gpu';
import { enableCompressedTextures } from './core/gltf';
import { carregarFonte } from './ui/fonte';
import { pt } from './ui/texto';

// O index.html espera por este sinal: sem ele, conclui que esta' sendo servido
// cru, sem build, e avisa.
(window as unknown as { __subiu: number }).__subiu = 1;

const canvas = document.getElementById('viewport') as HTMLCanvasElement | null;
if (!canvas) throw new Error('canvas #viewport nao encontrado');

const tela = document.getElementById('loading')!;
/** Enche a linha d'agua da tela de carregamento. */
const encher = (parte: number): void => tela.style.setProperty('--parte', String(parte));
/** Deixa o navegador pintar antes de um trecho que trava a pagina. */
const respirar = (): Promise<void> => new Promise((ok) => setTimeout(ok, 30));

function falhar(titulo: string, detalhe: string): void {
  tela.replaceChildren();
  const h = document.createElement('h1');
  h.textContent = pt(titulo);
  const p = document.createElement('p');
  p.textContent = pt(detalhe);
  tela.append(h, p);
}

// WebGL pode simplesmente nao existir (driver, GPU bloqueada, navegador antigo).
// Melhor uma mensagem clara do que uma tela preta silenciosa.
const supportsWebGL = (): boolean => {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
};

if (!supportsWebGL()) {
  falhar('Seu navegador nao abriu o 3D',
    'O jogo precisa de WebGL 2. Ligue a aceleracao de hardware nas opcoes do navegador e recarregue a pagina.');
} else {
  try {
    // A ordem aqui nao e' arbitraria, e as etapas dependem uma da outra:
    //
    // 1. O renderer nasce primeiro porque so' ele sabe quais formatos de textura
    //    comprimida esta GPU aceita;
    // 2. os modelos entram antes do jogo, pra que o aquecimento de shaders cubra
    //    os materiais deles e nada compile no meio da partida. A letra vem junto:
    //    o menu nao pode aparecer com a fonte errada e trocar no meio;
    // 3. o jogo recebe tudo pronto.
    const renderer = createRenderer(canvas);
    enableCompressedTextures(renderer);
    let prontos = 0;
    const contar = async <T,>(p: Promise<T>): Promise<T> => {
      const r = await p;
      encher(0.1 + ++prontos * 0.2);
      return r;
    };
    // Os corpos dos bots sao opcionais, e sem eles o bot e' de caixas.
    const [models] = await Promise.all([
      contar(loadWeaponModels()), contar(loadBotBodies()), contar(carregarFonte()),
    ]);
    encher(0.85);
    await respirar();
    const game = new Game(canvas, models, renderer);
    encher(1);

    // Gancho de depuracao: no console do navegador da' pra bisbilhotar
    // o estado do jogo (`__RPK.player`, `__RPK.enemies`, ...).
    (window as unknown as { __RPK: Game }).__RPK = game;

    await respirar();
    tela.classList.add('saindo');
    setTimeout(() => tela.classList.add('hidden'), 400);

    if (import.meta.hot) {
      import.meta.hot.dispose(() => game.dispose());
    }
  } catch (e) {
    console.error(e);
    falhar('O jogo nao conseguiu abrir', 'Recarregue a pagina. Se continuar assim, tente outro navegador.');
  }
}
