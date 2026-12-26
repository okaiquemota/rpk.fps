/**
 * Atributos do jogador que as melhorias mexem.
 *
 * Tudo aqui e' multiplicador ou bonus somado ao valor base — as armas e o
 * jogador continuam definidos em WEAPON_DEFS e PLAYER, e este objeto so'
 * tempera aqueles numeros. Assim uma melhoria nova nao precisa tocar em
 * balanceamento, e o balanceamento nao precisa saber das melhorias.
 */
export interface Stats {
  damageMult: number;
  fireRateMult: number;
  reloadMult: number;
  magSizeMult: number;
  spreadMult: number;
  moveSpeedMult: number;
  maxHealthBonus: number;
  /** Vida recuperada a cada abate. */
  lifestealPerKill: number;
  /** Colete ganho no comeco de cada onda. */
  armorPerWave: number;
  /** Multiplicador extra de dano em acerto na cabeca. */
  headshotMult: number;
  /** Fracao da municao do carregador devolvida a cada abate. */
  ammoOnKill: number;
}

export const BASE_STATS: Stats = {
  damageMult: 1,
  fireRateMult: 1,
  reloadMult: 1,
  magSizeMult: 1,
  spreadMult: 1,
  moveSpeedMult: 1,
  maxHealthBonus: 0,
  lifestealPerKill: 0,
  armorPerWave: 0,
  headshotMult: 1,
  ammoOnKill: 0,
};

export interface Upgrade {
  id: string;
  name: string;
  description: string;
  /** Quantas vezes pode ser escolhida. */
  maxStacks: number;
  apply(stats: Stats): void;
}

export const UPGRADES: Upgrade[] = [
  {
    id: 'damage', name: 'Municao pesada', maxStacks: 5,
    description: '18% mais dano com todas as armas',
    apply: (s) => { s.damageMult *= 1.18; },
  },
  {
    id: 'firerate', name: 'Gatilho leve', maxStacks: 4,
    description: 'Atira 15% mais rapido',
    apply: (s) => { s.fireRateMult *= 1.15; },
  },
  {
    id: 'reload', name: 'Maos rapidas', maxStacks: 3,
    description: 'Recarrega 25% mais rapido',
    apply: (s) => { s.reloadMult *= 0.75; },
  },
  {
    id: 'mag', name: 'Pente estendido', maxStacks: 3,
    description: 'Pente com 40% mais balas',
    apply: (s) => { s.magSizeMult *= 1.4; },
  },
  {
    id: 'accuracy', name: 'Cano raiado', maxStacks: 3,
    description: '25% menos dispersao',
    apply: (s) => { s.spreadMult *= 0.75; },
  },
  {
    id: 'speed', name: 'Botas leves', maxStacks: 3,
    description: 'Anda e corre 12% mais rapido',
    apply: (s) => { s.moveSpeedMult *= 1.12; },
  },
  {
    id: 'health', name: 'Colete reforcado', maxStacks: 4,
    description: 'Vida maxima 30 pontos maior, e cura na hora',
    apply: (s) => { s.maxHealthBonus += 30; },
  },
  {
    id: 'lifesteal', name: 'Adrenalina', maxStacks: 4,
    description: 'Cada abate devolve 6 de vida',
    apply: (s) => { s.lifestealPerKill += 6; },
  },
  {
    id: 'armor', name: 'Placas balisticas', maxStacks: 3,
    description: 'Ganha 35 de colete no comeco de cada onda',
    apply: (s) => { s.armorPerWave += 35; },
  },
  {
    id: 'headshot', name: 'Mira cirurgica', maxStacks: 3,
    description: '35% mais dano em acerto na cabeca',
    apply: (s) => { s.headshotMult *= 1.35; },
  },
  {
    id: 'scavenger', name: 'Catador', maxStacks: 3,
    description: 'Cada abate devolve 15% do carregador',
    apply: (s) => { s.ammoOnKill += 0.15; },
  },
];

/** Sorteia `count` melhorias ainda disponiveis, sem repetir na mesma oferta. */
export function rollUpgrades(taken: Map<string, number>, count: number): Upgrade[] {
  const pool = UPGRADES.filter((u) => (taken.get(u.id) ?? 0) < u.maxStacks);
  const picked: Upgrade[] = [];
  while (picked.length < count && pool.length > 0) {
    const i = Math.floor(Math.random() * pool.length);
    picked.push(pool[i]!);
    pool.splice(i, 1);
  }
  return picked;
}
