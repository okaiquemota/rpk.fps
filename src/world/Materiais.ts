import * as THREE from 'three';
import type { Forno } from './forno';
import { luzNoVertice, type Cozinha } from './luz';
import { Obra, type Materia } from './Obra';
import { PINTADAS, RECEITAS, type NomeDaSuperficie } from './receitas';
import { Sinais } from './sinais';

/**
 * As tintas do mundo: um material por superficie, repartido entre o estaleiro, a
 * arena e o campo de tiro. A cor de cada peca vem do vertice, entao galpao azul,
 * conteiner vermelho e guindaste amarelo sao o mesmo material e o mesmo programa.
 */
export class Materiais {
  readonly sinais: Sinais;
  private readonly mats = new Map<Materia, THREE.Material>();
  private readonly texturas: THREE.Texture[] = [];

  constructor(forno: Forno, anisotropia: number) {
    for (const nome of Object.keys(RECEITAS) as NomeDaSuperficie[]) {
      const s = forno.assar(nome);
      this.texturas.push(s.map, s.normalMap, s.orm);
      const mat = new THREE.MeshStandardMaterial({
        map: s.map, normalMap: s.normalMap, roughnessMap: s.orm, metalnessMap: s.orm, aoMap: s.orm,
        metalness: 1, roughness: 1, vertexColors: true,
      });
      if (PINTADAS.has(nome)) mat.defines = { ...mat.defines, PINTADO: '' };
      this.mats.set(nome, luzNoVertice(mat));
    }
    this.sinais = new Sinais(anisotropia);
    // Tinta no chao e na parede: tudo da mesma folha, desenhado por cima.
    this.mats.set('sinal', luzNoVertice(new THREE.MeshStandardMaterial({
      map: this.sinais.textura, vertexColors: true, roughness: 0.78, metalness: 0, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })));
    this.mats.set('vidro', luzNoVertice(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.09, metalness: 0.92 })));
    // Acima de 1 de proposito: e' o brilho do pos que faz lampada parecer acesa.
    const lampada = new THREE.MeshBasicMaterial({ vertexColors: true });
    lampada.color.setScalar(5.5);
    this.mats.set('lampada', lampada);
  }

  obra(): Obra {
    return new Obra((m) => (m in RECEITAS ? RECEITAS[m as NomeDaSuperficie].metros : 1));
  }

  /**
   * Fecha uma obra em malhas dentro de `grupo` e devolve as geometrias. Com
   * `outra`, cada uma guarda tambem a luz de um segundo arranjo (`luz2`): o chao
   * do campo de tiro e' o da arena sem os obstaculos em cima.
   */
  montar(obra: Obra, cozinha: Cozinha, grupo: THREE.Group, outra?: Cozinha): THREE.BufferGeometry[] {
    return obra.entregar(cozinha, outra).map(({ materia, geo, miudo }) => {
      const mesh = new THREE.Mesh(geo, this.mats.get(materia)!);
      const solido = materia !== 'sinal' && materia !== 'lampada';
      mesh.castShadow = solido && !miudo;
      mesh.receiveShadow = materia !== 'lampada';
      mesh.matrixAutoUpdate = false;
      mesh.name = `${materia}${miudo ? ' miudo' : ''}`;
      grupo.add(mesh);
      return geo;
    });
  }

  dispose(): void {
    for (const m of this.mats.values()) m.dispose();
    for (const t of this.texturas) t.dispose();
    this.sinais.dispose();
  }
}
