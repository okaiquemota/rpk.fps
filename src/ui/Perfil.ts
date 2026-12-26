/**
 * O que fica de uma partida pra outra: nome, experiencia e numeros da carreira.
 * Mora no mesmo `localStorage` dos ajustes (quem grava e' o `Screens`).
 */
export interface Perfil {
  nome: string;
  xp: number;
  partidas: number;
  vitorias: number;
  abates: number;
  mortes: number;
  cabecas: number;
  destaques: number;
}

export const PERFIL_VAZIO: Perfil = {
  nome: 'Voc\u00ea', xp: 0, partidas: 0, vitorias: 0, abates: 0, mortes: 0, cabecas: 0, destaques: 0,
};

/** Quanto cada coisa rende. Objetivo vale mais que abate avulso. */
export const XP = {
  abate: 20, cabeca: 8, assistencia: 8, armar: 25, desarmar: 40, destaque: 20,
  rodada: 15, vitoria: 150,
  /** Sobrevivencia e confronto: experiencia por ponto e por abate. */
  porPonto: 1 / 30, abateConfronto: 10, vitoriaConfronto: 100,
} as const;

/** A carreira de bordo: o nivel em que cada patente comeca. */
const PATENTES: [number, string][] = [
  [1, 'Grumete'], [4, 'Marinheiro'], [8, 'Cabo'], [13, 'Contramestre'], [19, 'Piloto'],
  [26, 'Imediato'], [34, 'Capit\u00e3o'], [44, 'Comodoro'], [60, 'Almirante'],
];

/** Experiencia pra sair do nivel `n`: cresce devagar, sem virar paredao. */
const custo = (n: number): number => 400 + (n - 1) * 90;

export interface Nivel { nivel: number; patente: string; dentro: number; precisa: number }

export function nivelDe(xp: number): Nivel {
  let nivel = 1;
  let resto = Math.max(0, Math.floor(xp));
  while (resto >= custo(nivel)) { resto -= custo(nivel); nivel++; }
  const patente = [...PATENTES].reverse().find(([de]) => nivel >= de)![1];
  return { nivel, patente, dentro: resto, precisa: custo(nivel) };
}

/** Uma linha do extrato de experiencia do fim da partida. */
export interface GanhoDeXp { de: string; valor: number }

/** Limpa o que a pessoa digitou: cabe no placar e nao vira espaco em branco. */
export function nomeValido(s: string): string {
  const n = s.replace(/[<>&]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return n || PERFIL_VAZIO.nome;
}
