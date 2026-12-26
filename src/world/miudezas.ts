import * as THREE from 'three';
import { bloco, chanfrada, juntar, pintar, tubo } from '../core/formas';

/**
 * Os objetos pequenos que se pega no chao, desenhados aqui: maleta de socorro, colete,
 * caixa de municao e a carga do competitivo. Todos com a origem no meio da peca.
 */

/** Cruz BRANCA em fundo VERDE: a de primeiros socorros. A vermelha e' emblema protegido. */
export function maleta(): THREE.BufferGeometry {
  const branco = 0xe4e1d6, verde = 0x14703c, ferro = 0x8b9196;
  const p = [
    chanfrada(0.38, 0.27, 0.16, 0.022, 0, 0, 0, branco),
    bloco(0.386, 0.012, 0.166, 0, 0.055, 0, 0x6d7173),
    // Alca.
    bloco(0.022, 0.05, 0.026, -0.065, 0.155, 0, 0x26292b), bloco(0.022, 0.05, 0.026, 0.065, 0.155, 0, 0x26292b),
    chanfrada(0.16, 0.026, 0.034, 0.008, 0, 0.185, 0, 0x26292b),
    bloco(0.034, 0.042, 0.01, -0.115, 0.058, 0.084, ferro), bloco(0.034, 0.042, 0.01, 0.115, 0.058, 0.084, ferro),
  ];
  for (const z of [1, -1]) p.push(
    bloco(0.17, 0.17, 0.006, 0, -0.03, z * 0.081, verde),
    bloco(0.12, 0.038, 0.006, 0, -0.03, z * 0.0845, 0xf6f4ec), bloco(0.038, 0.12, 0.006, 0, -0.03, z * 0.0845, 0xf6f4ec),
  );
  return juntar(p);
}

/** Frente e costas num molde so': gola em V, cava do braco e a barra reta. */
function moldeDoColete(): THREE.Shape {
  const m = new THREE.Shape();
  m.moveTo(-0.17, -0.21);
  m.lineTo(0.17, -0.21);
  m.lineTo(0.18, 0.04);
  m.quadraticCurveTo(0.115, 0.07, 0.125, 0.22);
  m.lineTo(0.062, 0.235);
  m.lineTo(0.03, 0.15);
  m.lineTo(-0.03, 0.15);
  m.lineTo(-0.062, 0.235);
  m.lineTo(-0.125, 0.22);
  m.quadraticCurveTo(-0.115, 0.07, -0.18, 0.04);
  m.closePath();
  return m;
}

export function colete(): THREE.BufferGeometry {
  const pano = 0x2b4468, escuro = 0x1a283e, faixa = 0xe2dc35, prata = 0xdfe2df;
  const p: THREE.BufferGeometry[] = [];
  for (const z of [1, -1]) {
    const placa = new THREE.ExtrudeGeometry(moldeDoColete(), {
      depth: 0.028, bevelEnabled: true, bevelThickness: 0.014, bevelSize: 0.012, bevelSegments: 2, curveSegments: 5,
    }).translate(0, 0, -0.014);
    p.push(
      pintar(placa.translate(0, 0, z * 0.078), pano),
      bloco(0.372, 0.042, 0.062, 0, 0.0, z * 0.078, faixa), bloco(0.374, 0.016, 0.065, 0, 0.0, z * 0.078, prata),
    );
  }
  for (const s of [-1, 1]) p.push(
    // As ombreiras fecham em cima; as cintas, dos lados.
    chanfrada(0.066, 0.03, 0.19, 0.01, s * 0.094, 0.236, 0, escuro),
    chanfrada(0.026, 0.12, 0.15, 0.008, s * 0.172, -0.1, 0, escuro),
  );
  for (const x of [-0.105, 0, 0.105]) p.push(
    chanfrada(0.092, 0.115, 0.046, 0.012, x, -0.115, 0.13, escuro),
    chanfrada(0.096, 0.04, 0.052, 0.008, x, -0.072, 0.131, 0x35537f),
  );
  p.push(chanfrada(0.075, 0.05, 0.03, 0.008, 0.085, 0.085, 0.12, escuro), bloco(0.05, 0.012, 0.032, 0.085, 0.09, 0.121, prata));
  return juntar(p);
}

/** Aberta e cheia: o brilho do latao e' o que se reconhece de longe. */
export function caixaDeMunicao(): THREE.BufferGeometry {
  const oliva = 0x48532f, escuro = 0x363f24;
  const p = [
    chanfrada(0.34, 0.2, 0.19, 0.014, 0, -0.04, 0, oliva),
    bloco(0.3, 0.02, 0.15, 0, 0.056, 0, 0x14170f),
    bloco(0.346, 0.034, 0.196, 0, -0.07, 0, 0xcf9d1e),
    bloco(0.35, 0.016, 0.02, 0, 0.056, 0.092, escuro), bloco(0.35, 0.016, 0.02, 0, 0.056, -0.092, escuro),
    // Tampa aberta pra tras, com a alca pendurada.
    chanfrada(0.35, 0.03, 0.2, 0.01, 0, 0, 0, oliva).rotateX(-1.95).translate(0, 0.145, -0.135),
    bloco(0.12, 0.018, 0.02, 0, 0.16, -0.17, 0x23261d),
    bloco(0.04, 0.06, 0.012, 0, 0.02, 0.1, 0x7d8377),
  ];
  for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) {
    const x = (i - 3) * 0.041, z = (j - 1) * 0.046;
    p.push(
      pintar(new THREE.CylinderGeometry(0.0155, 0.0165, 0.07, 7).translate(x, 0.075, z), 0xc99a3f),
      pintar(new THREE.ConeGeometry(0.0125, 0.04, 7).translate(x, 0.13, z), 0xa9623c),
    );
  }
  return juntar(p);
}

/** Onde o visor e o LED da carga encaixam, no espaco dela. */
export const CARGA = { visor: [0.092, 0.0925, -0.028], led: [0.128, 0.093, 0.062], altura: 0.055 } as const;

/** Tres bananas de demolicao amarradas numa base de aco, com o painel do lado. */
export function carga(): THREE.BufferGeometry {
  const aco = 0x2c3134, preto = 0x17191a, zarcao = 0xbf3d22, amarelo = 0xd99a16;
  const p = [
    chanfrada(0.38, 0.05, 0.27, 0.012, 0, 0.025, 0, aco),
    chanfrada(0.15, 0.05, 0.22, 0.01, 0.095, 0.066, 0, amarelo),
    bloco(0.122, 0.006, 0.064, 0.092, 0.0905, -0.028, preto),
    // Chave de armar.
    pintar(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 10).translate(0.065, 0.096, 0.062), 0x8d9499),
    bloco(0.03, 0.02, 0.006, 0.065, 0.11, 0.062, 0xc9ccd0),
  ];
  for (const z of [-0.076, 0, 0.076]) {
    p.push(
      tubo(0.035, -0.09, 0.09, zarcao, 12).rotateY(Math.PI / 2).translate(-0.082, 0.084, z),
      tubo(0.0355, -0.09, -0.08, 0xe7c9a8, 12).rotateY(Math.PI / 2).translate(-0.082, 0.084, z),
    );
  }
  for (const x of [-0.13, -0.035]) p.push(bloco(0.024, 0.05, 0.236, x, 0.072, 0, preto), bloco(0.024, 0.008, 0.18, x, 0.121, 0, preto));
  // Os fios do detonador, de cada banana ao painel.
  ([[-0.076, 0xc62f2f], [0, 0xe0b52a], [0.076, 0x2f62c6]] as const).forEach(([z, cor], i) => {
    const curva = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.004, 0.084, z), new THREE.Vector3(0.03, 0.13 + i * 0.006, z * 0.9),
      new THREE.Vector3(0.05, 0.128, z * 0.5 + 0.03), new THREE.Vector3(0.04 + i * 0.012, 0.09, 0.03),
    ]);
    p.push(pintar(new THREE.TubeGeometry(curva, 9, 0.0045, 5), cor));
  });
  return juntar(p);
}

// ---------------------------------------------------------------------------
// visor de sete segmentos
// ---------------------------------------------------------------------------

/** Segmentos acesos, na ordem: topo, topo-direita, base-direita, base, base-esquerda, topo-esquerda, meio. */
const SETE: Record<string, string> = {
  0: '1111110', 1: '0110000', 2: '1101101', 3: '1111001', 4: '0110011', 5: '1011011', 6: '1011111',
  7: '1110000', 8: '1111111', 9: '1111011', '-': '0000001', O: '1111110', F: '1000111', ' ': '0000000',
};

/** O visor da carga: redesenha so' quando o texto muda. */
export class Visor {
  readonly malha: THREE.Mesh;
  private readonly tela = document.createElement('canvas');
  private readonly textura: THREE.CanvasTexture;
  private texto = '';

  constructor(largura: number, alto: number) {
    this.tela.width = 160;
    this.tela.height = 72;
    this.textura = new THREE.CanvasTexture(this.tela);
    this.textura.colorSpace = THREE.SRGBColorSpace;
    this.textura.anisotropy = 4;
    // Acima de 1: aceso de verdade, vaza brilho no pos.
    const mat = new THREE.MeshBasicMaterial({ map: this.textura });
    mat.color.setScalar(2.4);
    this.malha = new THREE.Mesh(new THREE.PlaneGeometry(largura, alto).rotateX(-Math.PI / 2), mat);
    this.mostrar('--:--');
  }

  /** Digitos, '-', 'O', 'F', espaco; ':' e '.' entram entre dois digitos sem ocupar casa. */
  mostrar(texto: string): void {
    if (texto === this.texto) return;
    this.texto = texto;
    const c = this.tela.getContext('2d')!;
    const { width: W, height: H } = this.tela;
    c.fillStyle = '#0b0403';
    c.fillRect(0, 0, W, H);
    const w = 26, h = 48, g = 5.5, y = (H - h) / 2;
    const casas = [...texto].filter((k) => k !== ':' && k !== '.').length;
    let x = (W - casas * w - (casas - 1) * 9) / 2;
    const aceso = '#ff3b1f', apagado = '#2a0b06';
    for (const k of texto) {
      if (k === ':' || k === '.') {
        c.fillStyle = aceso;
        for (const p of k === ':' ? [0.3, 0.7] : [0.96]) c.fillRect(x - 7, y + h * p - 2.5, 5, 5);
        continue;
      }
      const s = SETE[k] ?? SETE['-']!;
      const barras: [number, number, number, number][] = [
        [g, 0, w - 2 * g, g], [w - g, g * 0.8, g, h / 2 - g * 1.3], [w - g, h / 2 + g * 0.5, g, h / 2 - g * 1.3], [g, h - g, w - 2 * g, g],
        [0, h / 2 + g * 0.5, g, h / 2 - g * 1.3], [0, g * 0.8, g, h / 2 - g * 1.3], [g, h / 2 - g / 2, w - 2 * g, g],
      ];
      barras.forEach(([bx, by, bw, bh], i) => {
        c.fillStyle = s[i] === '1' ? aceso : apagado;
        c.fillRect(x + bx, y + by, bw, bh);
      });
      x += w + 9;
    }
    this.textura.needsUpdate = true;
  }

  dispose(): void {
    this.malha.geometry.dispose();
    (this.malha.material as THREE.Material).dispose();
    this.textura.dispose();
  }
}
