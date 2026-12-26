import * as THREE from 'three';
import { NORMAL_DO_RELEVO, RECEITAS, RUIDOS, type NomeDaSuperficie } from './receitas';

/**
 * O forno: as superficies do mundo, calculadas pela placa de video na tela de
 * carregamento. Nada de baixar imagem.
 *
 * Antes cada textura era um canvas de 128 a 256 pixels, e a dois metros do nariz
 * o muro virava borrao. Desenhar 1024 pixels com o mesmo cuidado em JavaScript
 * levaria segundos; num shader, cada superficie sai em milissegundos, com ruido
 * de verdade em todas as escalas.
 *
 * Cada receita descreve a FORMA (altura em metros), a cor, a aspereza e o quanto
 * e' metal, no mesmo lugar. O relevo sai da altura, com a inclinacao certa em
 * metros: uma junta de 1 cm sombreia como uma junta de 1 cm. A versao anterior
 * deduzia o relevo da cor, e mancha escura virava buraco.
 */
export interface Superficie {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** Oclusao no vermelho, aspereza no verde, metal no azul: um mapa so'. */
  orm: THREE.Texture;
  /** Quantos metros uma repeticao cobre: e' a unidade da UV. */
  metros: number;
}

const VERTICE = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Forno {
  private readonly cena = new THREE.Scene();
  private readonly olho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly geo = new THREE.BufferGeometry();
  private readonly quadro: THREE.Mesh;

  constructor(private readonly r: THREE.WebGLRenderer, private readonly lado: number) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.quadro = new THREE.Mesh(this.geo);
    this.quadro.frustumCulled = false;
    this.cena.add(this.quadro);
  }

  /** Roda um shader num alvo novo e devolve a textura dele. */
  pintar(
    fragmento: string, largura: number, altura: number,
    opcoes: THREE.RenderTargetOptions = {}, uniforms: Record<string, THREE.IUniform> = {},
  ): THREE.WebGLRenderTarget {
    const alvo = new THREE.WebGLRenderTarget(largura, altura, { depthBuffer: false, ...opcoes });
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERTICE, fragmentShader: fragmento, uniforms, depthTest: false, depthWrite: false,
    });
    this.quadro.material = mat;
    const antes = this.r.getRenderTarget();
    this.r.setRenderTarget(alvo);
    this.r.render(this.cena, this.olho);
    this.r.setRenderTarget(antes);
    mat.dispose();
    return alvo;
  }

  assar(nome: NomeDaSuperficie): Superficie {
    const { codigo, metros, dobro } = RECEITAS[nome];
    const n = this.lado * (dobro ? 2 : 1);
    const base = `#define METROS ${metros.toFixed(3)}\n#define LADO ${n.toFixed(1)}\n${RUIDOS}\n${codigo}\nvarying vec2 vUv;\n`;
    const repete = {
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: maxAnisotropy,
    } as const;

    const altura = this.pintar(`${base}
      void main() {
        Superficie s = superficie(vUv);
        gl_FragColor = vec4(s.altura, 0.0, 0.0, 1.0);
      }`, n, n, {
      type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    });
    // Quanto o ponto esta' no fundo em relacao a` vizinhanca: junta e canto
    // juntam sujeira e recebem menos ceu.
    const fundo = /* glsl */`
      uniform highp sampler2D tAltura;
      float cavidade(float raio) {
        float c = texture2D(tAltura, vUv).r, s = 0.0;
        for (int i = 0; i < 12; i++) {
          float a = float(i) * 2.399963, d = sqrt((float(i) + 0.5) / 12.0) * raio / METROS;
          s += texture2D(tAltura, vUv + vec2(cos(a), sin(a)) * d).r;
        }
        return s / 12.0 - c;
      }`;
    const comAltura = { tAltura: { value: altura.texture } };

    const map = this.pintar(`${base}${fundo}
      void main() {
        Superficie s = superficie(vUv);
        float c = cavidade(0.03);
        vec3 cor = s.cor * mix(1.0, 0.45, clamp(c * 90.0, 0.0, 1.0));
        // Quina gasta: onde sobressai, a cor clareia um pouco.
        cor *= 1.0 + clamp(-c * 40.0, 0.0, 0.3);
        gl_FragColor = vec4(max(cor, vec3(0.0)), 1.0);
      }`, n, n, { ...repete, colorSpace: THREE.SRGBColorSpace }, comAltura);
    const orm = this.pintar(`${base}${fundo}
      void main() {
        Superficie s = superficie(vUv);
        float o = 1.0 - clamp(cavidade(0.05) * 45.0, 0.0, 0.7);
        gl_FragColor = vec4(o, clamp(s.aspereza, 0.03, 1.0), clamp(s.metal, 0.0, 1.0), 1.0);
      }`, this.lado, this.lado, repete, comAltura);
    const normal = this.pintar(`#define METROS ${metros.toFixed(3)}\n#define LADO ${n.toFixed(1)}\n${NORMAL_DO_RELEVO}`, n, n, repete, comAltura);
    altura.dispose();
    return { map: map.texture, normalMap: normal.texture, orm: orm.texture, metros };
  }

  fechar(): void { this.geo.dispose(); }
}

/**
 * Anisotropia: sem ela o chao esticando ate' o muro vira borrao, que e' a
 * textura mais visivel do jogo. O maximo do hardware costuma ser 16; o valor
 * chega pelo renderer, porque `capabilities` so' existe depois que ele nasce.
 */
let maxAnisotropy = 8;
export function setMaxAnisotropy(v: number): void {
  maxAnisotropy = Math.max(1, v);
}
