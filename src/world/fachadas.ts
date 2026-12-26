import type { Lampada } from './luz';
import { tom, type Fachada, type Obra } from './Obra';
import * as P from './pecas';
import { TINTA } from './pecas';
import type { Sinais } from './sinais';

/** Um pedaco reto de parede a vestir. */
export interface Trecho {
  f: Fachada;
  /** De que altura a parede comeca a aparecer (o vizinho mais baixo tapa o resto). */
  base: number;
  /** `predio:lado:plano`: e' por ela que a tabela de vaos acha a parede. */
  chave: string;
}

export const COR = {
  tijolo: 0xffffff, petroleo: 0x2c8088, cal: 0xf0ece0, anil: 0x2a63a8, ocre: 0xe3ad4c, barra: 0x8c3f2c, zinco: 0xbfc6c6,
  conteineres: [0xb23a2c, 0x2c6496, 0xd87b2a, 0x3c7d55, 0xd9d2c0, 0x8c2f3c, 0x3a4d63, 0xe0b23a],
} as const;

/**
 * Quem reveste parede. Cada predio do mapa tem um jeito (tijolo, zinco, cal,
 * sobrado, concreto), e cada jeito reparte a parede em vaos e poe em cada um uma
 * janela, um portao, uma porta com lampada. Nada passa de 14 cm da linha da
 * parede: a bala e o corpo param nela, e o que se ve' tem que concordar.
 */
export class Pedreiro {
  constructor(
    readonly o: Obra, private readonly s: Sinais, private readonly lampadas: Lampada[], private readonly r: () => number,
    /** O que cada vao mostra, da esquerda pra direita de quem olha a parede. */
    private readonly feitio: Readonly<Record<string, readonly string[]>>,
  ) {}

  /** Reparte um trecho em vaos e chama `fazer` em cada um. */
  vaos(f: Fachada, ideal: number, fazer: (meio: number, largura: number, i: number, n: number) => void): number[] {
    const n = Math.max(1, Math.round(f.comp / ideal)), w = f.comp / n;
    for (let i = 0; i < n; i++) fazer((i + 0.5) * w, w, i, n);
    return Array.from({ length: n + 1 }, (_, i) => i * w);
  }

  /** Armazem: tijolo a` vista, pilastra, soco e cornija de concreto. */
  tijolo(t: Trecho): void {
    const { f, base, chave } = t, { r, s } = this, L = f.comp, H = f.alto;
    f.painel('tijolo', COR.tijolo, 0, L, base ? base : 0.5, H - 0.5);
    f.caixa('concreto', 0xe9e2d6, 0, L, H - 0.5, H, 0, 0.1);
    f.caixa('concreto', 0xd6cfc2, 0, L, H - 0.72, H - 0.62, 0, 0.05);
    if (base) return;
    f.caixa('concreto', 0xcfc8bc, 0, L, 0, 0.5, 0, 0.06);
    if (L < 5) { if (L > 3) f.painel('tijolo', 0xd8d0c8, L / 2 - 0.9, L / 2 + 0.9, 2.9, 5.4, 0.012); return; }

    const letreiro = chave === 'armazem:n:-2';
    const bordas = this.vaos(f, 4.5, (m, w, i) => {
      const tipo = this.escolha(chave, i, ['janela', 'porta', 'janela', 'portao', 'janela']);
      const meia = Math.min(1.35, w / 2 - 0.75);
      if (tipo === 'portao') {
        P.portaDeEnrolar(f, s, m - 1.55, m + 1.55, 3.3, i % 2 ? 0x4d6f77 : 0x8d9295);
        if (!letreiro) P.luminaria(f, this.lampadas, m, 4.35);
      } else if (tipo === 'porta') {
        P.portaDeFerro(f, m - 0.5, 0x3d5a63);
        P.luminaria(f, this.lampadas, m - 0.5, 2.75);
        f.sinal(0xffffff, m + 0.55, 1.35, 0.42, 0.57, s.de(i % 2 ? 'capacete' : 'regata'), 0.005);
        if (!letreiro) P.janelaDeFerro(f, m - meia, m + meia, 3.7, 5.5, r);
      } else if (tipo === 'cega') {
        f.painel('reboco', 0xddd3bf, m - w / 2 + 0.3, m + w / 2 - 0.3, 0.5, 2.3, 0.012);
        P.arCondicionado(f, m + 0.7, 3.4);
      } else if (!letreiro) P.janelaDeFerro(f, m - meia, m + meia, 2.7, 5.4, r);
    });
    bordas.forEach((b, i) => {
      const a = Math.max(0, b - 0.28), z = Math.min(L, b + 0.28);
      f.caixa('tijolo', 0xe6dcd2, a, z, 0.5, H - 0.72, 0, 0.1);
      if (i % 2 === 1 && i < bordas.length - 1) P.cano(f, [[b + 0.42, H - 0.3], [b + 0.42, 0.25]], 0.055, 0x5d6a6c);
    });
    if (letreiro) f.sinal(0xe9e2d2, L / 2 - 6.4, 3.55, 12.8, 3.1, s.de('estaleiro'), 0.102);
  }

  /** Galpao: chapa ondulada sobre mureta, com faixa de vidro embaixo da calha. */
  zinco(t: Trecho, cor: number): void {
    const { f, base, chave } = t, { s } = this, L = f.comp, H = f.alto;
    const dentro = t.chave.startsWith('hangar'), ferro = dentro ? TINTA.zarcao : tom(cor, 0.55);
    f.painel('chapa', cor, 0, L, base ? base : 1, H - 1.75);
    f.painel('vidro', 0x3b4c54, 0, L, H - 1.75, H - 0.85, 0.01);
    f.painel('chapa', cor, 0, L, H - 0.85, H);
    f.caixa('aco', ferro, 0, L, H - 0.16, H, 0, 0.14);
    for (const y of [H - 1.8, H - 0.88]) f.caixa('aco', ferro, 0, L, y, y + 0.08, 0, 0.06);
    const antes = this.o.miudo;
    this.o.miudo = true;
    for (let a = 0.55; a < L; a += 1.1) f.caixa('aco', ferro, a - 0.025, a + 0.025, H - 1.75, H - 0.85, 0, 0.045);
    this.o.miudo = antes;
    if (base) return;
    f.caixa('concreto', 0xcfc8bc, 0, L, 0, 1, 0, 0.07);
    f.caixa('aco', ferro, 0, L, 3.7, 3.84, 0, 0.05);

    const bordas = this.vaos(f, 5, (m, w, i, n) => {
      if (w < 3.4) return;
      const tipo = this.escolha(chave, i, ['liso', 'porta', 'venezi', 'portao', 'liso', 'placa']);
      if (tipo === 'portao') {
        // Portao de correr: folha com travessa em X, no trilho.
        const a = m - 1.9, b = m + 1.9;
        f.painel('chapa', tom(cor, 1.12), a, b, 0.05, 4.1, 0.075);
        for (const [p0, p1, q0, q1] of [[a, b, 0.05, 0.25], [a, b, 3.95, 4.12], [a, a + 0.14, 0.05, 4.1], [b - 0.14, b, 0.05, 4.1]] as const) f.caixa('aco', ferro, p0, p1, q0, q1, 0.07, 0.11);
        this.o.viga('aco', ferro, f.ponto(a + 0.1, 0.25, 0.09), f.ponto(b - 0.1, 3.95, 0.09), 0.03, 0.12);
        f.caixa('aco', TINTA.acoEscuro, a - 0.3, b + 1.2, 4.16, 4.3, 0, 0.14);
        if (n > 1) P.luminaria(f, this.lampadas, m, 4.75);
      } else if (tipo === 'porta') {
        P.portaDeFerro(f, m, TINTA.amarelo);
        P.luminaria(f, this.lampadas, m, 2.8);
        f.sinal(0xffffff, m + 0.85, 1.4, 0.44, 0.4, s.de('perigo'), 0.075);
      } else if (tipo === 'venezi') {
        this.o.miudo = true;
        f.caixa('aco', ferro, m - 0.8, m + 0.8, 2, 3.3, 0, 0.09);
        for (let y = 2.1; y < 3.2; y += 0.13) f.caixa('aco', tom(cor, 0.8), m - 0.72, m + 0.72, y, y + 0.05, 0.09, 0.12);
        this.o.miudo = antes;
      } else if (tipo === 'placa') {
        f.sinal(0xf0eadc, m - 1.1, 2, 2.2, 2.9, s.de(dentro ? 'tres' : 'dois'), 0.01);
      }
    });
    for (const b of bordas) f.caixa('aco', ferro, Math.max(0, b - 0.13), Math.min(L, b + 0.13), 0.9, H - 0.16, 0, 0.11);
  }

  /** Oficina: parede caiada com barra azul de porto. */
  cal(t: Trecho): void {
    const { f, base, chave } = t, { r, s } = this, L = f.comp, H = f.alto;
    f.painel('reboco', COR.cal, 0, L, base ? base : 1.35, H - 0.3);
    f.caixa('concreto', 0xe9e2d6, 0, L, H - 0.3, H, 0, 0.1);
    if (base) return;
    f.painel('reboco', COR.anil, 0, L, 0.25, 1.35);
    f.caixa('concreto', 0xc9c2b6, 0, L, 0, 0.25, 0, 0.05);
    f.caixa('reboco', tom(COR.anil, 0.7), 0, L, 1.33, 1.41, 0, 0.02);
    if (L < 3.4) return;
    this.vaos(f, 4.2, (m, w, i) => {
      const tipo = this.escolha(chave, i, ['janela', 'portao', 'janela', 'porta', 'cega']);
      const meia = Math.min(1.45, w / 2 - 0.45);
      if (tipo === 'portao') {
        P.portaDeEnrolar(f, s, m - 1.5, m + 1.5, 3.1, 0xc5502c);
        P.luminaria(f, this.lampadas, m, 4.1);
      } else if (tipo === 'porta') {
        P.portaDeFerro(f, m, 0x2a4f7d);
        P.luminaria(f, this.lampadas, m, 2.8);
        P.janelaDeFerro(f, m - meia, m + meia, 3.9, 5.2, r, 0x2a4f7d);
      } else if (tipo === 'cega') {
        P.cano(f, [[m - 0.9, H - 0.6], [m - 0.9, 2.2], [m + 1, 2.2], [m + 1, 0.3]], 0.05, 0xc5502c);
        f.sinal(0xffffff, m - 0.3, 2.7, 0.5, 0.7, s.de(i % 2 ? 'forro' : 'capacete'), 0.005);
      } else P.janelaDeFerro(f, m - meia, m + meia, 2.3, 4.7, r, 0x2a4f7d);
    });
    if (L > 11) {
      const m = L - 1.1;
      P.escada(f, m, 0.3, H, TINTA.amarelo);
    }
  }

  /** Escritorio e anexo: sobrado ocre de porto antigo, moldura branca, tres pisos. */
  sobrado(t: Trecho): void {
    const { f, base, chave } = t, { r } = this, L = f.comp, H = f.alto;
    f.painel('reboco', COR.ocre, 0, L, base ? base : 1.1, H - 0.7);
    f.painel('reboco', 0xece4d2, 0, L, H - 0.7, H);
    f.caixa('concreto', 0xf4ecdc, 0, L, H - 0.78, H - 0.6, 0, 0.13);
    f.caixa('concreto', 0xf4ecdc, 0, L, H - 0.1, H, 0, 0.09);
    if (base) return;
    f.painel('reboco', COR.barra, 0, L, 0.2, 1.1);
    f.caixa('concreto', 0xc9c2b6, 0, L, 0, 0.2, 0, 0.05);
    f.caixa('concreto', 0xf4ecdc, 0, L, 1.06, 1.16, 0, 0.03);
    // Friso entre pisos.
    const pisos = H > 9 ? [1.55, 4.55, 7.2] : [1.55, 5];
    for (const y of pisos.slice(1)) f.caixa('concreto', 0xf4ecdc, 0, L, y - 0.72, y - 0.58, 0, 0.05);
    for (const a of [0, L - 0.32]) f.caixa('concreto', 0xf4ecdc, a, a + 0.32, 1.16, H - 0.78, 0, 0.05);
    if (L < 3.4) return;
    this.vaos(f, 2.7, (m, _w, i, n) => {
      const tipo = this.escolha(chave, i, ['casa']);
      if (tipo === 'entrada') {
        P.portaDeFerro(f, m - 0.62, 0x215a46, 1.1, 2.5);
        P.portaDeFerro(f, m + 0.62, 0x215a46, 1.1, 2.5);
        P.toldo(f, m - 1.7, m + 1.7, 2.75, 0x2b7a5c);
        P.luminaria(f, this.lampadas, m - 1.9, 2.5, 7);
      } else if (tipo === 'porta') {
        P.portaDeFerro(f, m, 0x215a46);
        P.toldo(f, m - 0.9, m + 0.9, 2.5, 0xb8432f);
      } else if (n > 2 || i % 2 === 0) P.janelaDeCasa(f, m, pisos[0]!, 1.15, 1.55, r);
      for (const y of pisos.slice(1)) {
        P.janelaDeCasa(f, m, y, 1.15, 1.6, r);
        if (r() < 0.32) P.arCondicionado(f, m + 0.1, y - 0.66);
      }
    });
  }

  /** Muro de concreto, casa de bombas e bloco da prancha. */
  muro(t: Trecho): void {
    const { f, base, chave } = t, { s } = this, L = f.comp, H = f.alto;
    f.painel('concreto', TINTA.concreto, 0, L, base, H);
    f.caixa('concreto', 0xf2ece0, 0, L, H - 0.22, H, 0, 0.12);
    if (base) return;
    f.caixa('concreto', 0xcfc8bc, 0, L, 0, 0.32, 0, 0.05);
    if (chave.startsWith('doca')) {
      f.sinal(TINTA.amarelo, 0, 0.4, L, 0.4, s.de('zebra', L / 4), 0.005);
      return;
    }
    const bordas = this.vaos(f, 4, () => { /* so' os postes */ });
    if (chave.startsWith('norte')) {
      for (const b of bordas) f.caixa('concreto', 0xe6dfd2, Math.max(0, b - 0.2), Math.min(L, b + 0.2), 0, H - 0.22, 0, 0.1);
      for (const [y, raio, cor] of [[3.55, 0.13, 0xc9c6bb], [3.2, 0.09, 0x2f7d55], [2.95, 0.06, TINTA.amarelo]] as const) P.cano(f, [[0, y], [L, y]], raio, cor, 0.2);
      for (let i = 0; i < 3; i++) f.sinal(0xffffff, 3 + i * 8, 1.6, 0.5, 0.46, s.de(i === 1 ? 'perigo' : 'capacete', 1), 0.005);
      return;
    }
    // Casa de bombas: registro, cano grosso e porta.
    if (L >= 6) {
      const m = chave.startsWith('bomba:o') ? L * 0.3 : L * 0.55;
      P.portaDeFerro(f, m, 0xc5502c);
      P.luminaria(f, this.lampadas, m, 2.75);
      P.cano(f, [[m + 1.4, 0.1], [m + 1.4, 2.4], [L - 0.5, 2.4], [L - 0.5, H - 0.3]], 0.085, 0x2f7d55, 0.05);
      f.sinal(0xffffff, m - 1.2, 1.5, 0.46, 0.42, s.de('perigo'), 0.005);
    }
  }

  /** O que vai em cada vao: tabela a` mao onde importa, rodizio no resto. */
  private escolha(chave: string, i: number, rodizio: readonly string[]): string {
    return this.feitio[chave]?.[i] ?? rodizio[(i + chave.length) % rodizio.length]!;
  }
}
