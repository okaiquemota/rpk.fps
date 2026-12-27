export type WeaponId =
  | 'pistol' | 'deagle' | 'smg' | 'rifle' | 'shotgun' | 'sniper'
  | 'knife' | 'he' | 'flash' | 'smoke';

/**
 * O que a arma E', alem dos numeros: arma de fogo, corpo a corpo ou de
 * arremesso. Cada tipo dispara por um caminho diferente no `Game` — hitscan,
 * golpe curto ou granada com fisica — e o `Weapon` usa isto pra saber se ha'
 * municao pra gastar e recarga pra fazer.
 */
export type WeaponKind = 'gun' | 'melee' | 'grenade';

/**
 * Lugar no inventario do modo competitivo: 1 primaria, 2 secundaria, 3 faca,
 * 4 granadas. Nos modos classicos quem manda e' o `slot` numerico.
 */
export type CompSlot = 1 | 2 | 3 | 4;

export interface WeaponDef {
  id: WeaponId;
  name: string;
  /** Tecla nos modos classicos. 0 = sem tecla propria (granadas usam G). */
  slot: number;
  kind: WeaponKind;

  // ---- modo competitivo ----
  compSlot: CompSlot;
  /** Preco na loja. 0 = nao se compra (faca, pistola inicial ja' vem). */
  price: number;
  /**
   * Dano por bala no competitivo, contra 100 de vida. Separado do `damage` dos
   * modos classicos porque la' os inimigos tem outras vidas e outra escala: um
   * tiro de fuzil na cabeca aqui precisa MATAR, e la' nao.
   */
  compDamage: number;
  /**
   * Fracao do dano que passa pelo colete. 0.78 = o colete segura 22%.
   * O que ele segura sai do proprio colete, pela metade.
   */
  armorPen: number;
  /** Dinheiro por abate com esta arma. Arma barata paga mais. */
  killReward: number;
  /** Multiplicador de velocidade com ela na mao: sniper pesa, faca corre. */
  moveMult: number;

  damage: number;
  pellets: number;
  /** Tiros por minuto. */
  rpm: number;
  automatic: boolean;

  magSize: number;
  /** Reserva maxima. -1 = municao infinita (a pistola nunca deixa voce na mao). */
  reserveMax: number;
  startReserve: number;
  reloadTime: number;

  /** Dispersao em radianos. */
  spreadHip: number;
  spreadAds: number;
  spreadMoving: number;
  /**
   * Quanto cada tiro abre a mira pros SEGUINTES (o proprio sai com a de antes dele), e quao
   * rapido ela fecha: fracao por segundo, como as outras voltas do jogo. No fuzil, segurar
   * o gatilho estabiliza em 0.012; na Desert Eagle, 0.6 s de espera devolvem o tiro limpo.
   */
  spreadPerShot: number;
  spreadMax: number;
  spreadRecovery: number;

  /** Subida por tiro, em radianos, ja' com a rajada quente. */
  recoilPitch: number;
  /** Amplitude da serpentina lateral. */
  recoilYaw: number;
  /** Tiros ate' a subida saturar: quanto menor, mais violento o comeco. */
  recoilRamp: number;
  /** Avanco da fase lateral por tiro. Define o desenho do rastro. */
  recoilSway: number;
  /** Velocidade com que a mira volta ao lugar depois da rajada. */
  recoilRecovery: number;
  /** Tempo parado ate' a rajada reiniciar do primeiro tiro. */
  burstReset: number;
  kickback: number;

  range: number;
  falloffStart: number;
  falloffEnd: number;
  falloffMin: number;

  adsZoom: number;
  adsTime: number;
  /** Arma de luneta: ao mirar, a tela vira mira telescopica e a arma some. */
  scoped: boolean;
  /**
   * Onda em que ela aparece na arena. 0 = ja' comeca com voce; -1 = nunca
   * aparece nas ondas (granadas: so' existem no competitivo e no campo de tiro).
   */
  unlockWave: number;

  /** Aparencia do viewmodel (procedural). */
  bodyColor: number;
  bodySize: [number, number, number];
  barrelLength: number;
  barrelRadius: number;
  muzzleScale: number;
  shakeAmount: number;
}

export const WEAPON_DEFS = {
  pistol: {
    id: 'pistol', name: 'Pistola', slot: 1,
    kind: 'gun', compSlot: 2, price: 200, compDamage: 30, armorPen: 0.5, killReward: 300, moveMult: 0.96,
    damage: 26, pellets: 1, rpm: 380, automatic: false,
    magSize: 14, reserveMax: -1, startReserve: -1, reloadTime: 1.15,
    spreadHip: 0.014, spreadAds: 0.003, spreadMoving: 0.02,
    spreadPerShot: 0.018, spreadMax: 0.095, spreadRecovery: 7,
    recoilPitch: 0.037, recoilYaw: 0.034, recoilRamp: 1.6, recoilSway: 0.9, recoilRecovery: 6.5, burstReset: 0.35,
    kickback: 0.08,
    range: 90, falloffStart: 28, falloffEnd: 70, falloffMin: 0.5,
    adsZoom: 0.8, adsTime: 0.13, scoped: false, unlockWave: 0,
    bodyColor: 0x23272e, bodySize: [0.07, 0.135, 0.24], barrelLength: 0.13, barrelRadius: 0.02,
    muzzleScale: 1, shakeAmount: 0.5,
  },
  rifle: {
    id: 'rifle', name: 'Fuzil', slot: 4,
    kind: 'gun', compSlot: 1, price: 2700, compDamage: 36, armorPen: 0.78, killReward: 300, moveMult: 0.86,
    damage: 21, pellets: 1, rpm: 720, automatic: true,
    magSize: 30, reserveMax: 240, startReserve: 120, reloadTime: 1.75,
    spreadHip: 0.022, spreadAds: 0.004, spreadMoving: 0.03,
    spreadPerShot: 0.0075, spreadMax: 0.14, spreadRecovery: 6,
    recoilPitch: 0.0365, recoilYaw: 0.041, recoilRamp: 4.0, recoilSway: 0.44, recoilRecovery: 4.6, burstReset: 0.3,
    kickback: 0.06,
    range: 140, falloffStart: 45, falloffEnd: 110, falloffMin: 0.6,
    adsZoom: 0.62, adsTime: 0.16, scoped: false, unlockWave: 2,
    bodyColor: 0x2e3329, bodySize: [0.075, 0.125, 0.44], barrelLength: 0.32, barrelRadius: 0.018,
    muzzleScale: 0.85, shakeAmount: 0.35,
  },
  deagle: {
    id: 'deagle', name: 'Desert Eagle', slot: 2,
    kind: 'gun', compSlot: 2, price: 700, compDamage: 54, armorPen: 0.93, killReward: 300, moveMult: 0.92,
    damage: 58, pellets: 1, rpm: 190, automatic: false,
    magSize: 7, reserveMax: 56, startReserve: 28, reloadTime: 1.5,
    spreadHip: 0.02, spreadAds: 0.004, spreadMoving: 0.035,
    spreadPerShot: 0.062, spreadMax: 0.13, spreadRecovery: 5,
    recoilPitch: 0.078, recoilYaw: 0.051, recoilRamp: 1.2, recoilSway: 1.3, recoilRecovery: 5.4, burstReset: 0.4,
    kickback: 0.16,
    range: 100, falloffStart: 30, falloffEnd: 75, falloffMin: 0.6,
    adsZoom: 0.78, adsTime: 0.16, scoped: false, unlockWave: 6,
    bodyColor: 0x8a8f96, bodySize: [0.085, 0.16, 0.3], barrelLength: 0.16, barrelRadius: 0.026,
    muzzleScale: 1.35, shakeAmount: 0.95,
  },
  smg: {
    id: 'smg', name: 'Submetralhadora', slot: 3,
    kind: 'gun', compSlot: 1, price: 1250, compDamage: 26, armorPen: 0.6, killReward: 600, moveMult: 0.96,
    damage: 15, pellets: 1, rpm: 950, automatic: true,
    magSize: 35, reserveMax: 280, startReserve: 140, reloadTime: 1.5,
    spreadHip: 0.026, spreadAds: 0.011, spreadMoving: 0.022,
    spreadPerShot: 0.0055, spreadMax: 0.15, spreadRecovery: 7,
    recoilPitch: 0.022, recoilYaw: 0.037, recoilRamp: 5.5, recoilSway: 0.62, recoilRecovery: 5.0, burstReset: 0.3,
    kickback: 0.045,
    range: 70, falloffStart: 18, falloffEnd: 55, falloffMin: 0.45,
    adsZoom: 0.75, adsTime: 0.12, scoped: false, unlockWave: 3,
    bodyColor: 0x2a2d33, bodySize: [0.07, 0.12, 0.3], barrelLength: 0.14, barrelRadius: 0.016,
    muzzleScale: 0.7, shakeAmount: 0.22,
  },
  sniper: {
    id: 'sniper', name: 'Sniper', slot: 6,
    kind: 'gun', compSlot: 1, price: 4750, compDamage: 115, armorPen: 0.97, killReward: 100, moveMult: 0.8,
    damage: 135, pellets: 1, rpm: 42, automatic: false,
    magSize: 5, reserveMax: 40, startReserve: 20, reloadTime: 2.8,
    // Sem mirar ela e' quase inutil de proposito: e' a troca por um tiro que
    // mata qualquer coisa de qualquer distancia.
    spreadHip: 0.15, spreadAds: 0.0005, spreadMoving: 0.13,
    spreadPerShot: 0.06, spreadMax: 0.22, spreadRecovery: 4,
    recoilPitch: 0.099, recoilYaw: 0.034, recoilRamp: 1.0, recoilSway: 2.1, recoilRecovery: 3.2, burstReset: 0.8,
    kickback: 0.26,
    range: 220, falloffStart: 200, falloffEnd: 220, falloffMin: 0.95,
    adsZoom: 0.3, adsTime: 0.3, scoped: true, unlockWave: 8,
    bodyColor: 0x3b4238, bodySize: [0.08, 0.13, 0.62], barrelLength: 0.46, barrelRadius: 0.019,
    muzzleScale: 1.5, shakeAmount: 1.3,
  },
  shotgun: {
    id: 'shotgun', name: 'Escopeta', slot: 5,
    kind: 'gun', compSlot: 1, price: 1050, compDamage: 26, armorPen: 0.5, killReward: 900, moveMult: 0.88,
    damage: 14, pellets: 9, rpm: 78, automatic: false,
    magSize: 6, reserveMax: 60, startReserve: 24, reloadTime: 2.2,
    spreadHip: 0.088, spreadAds: 0.051, spreadMoving: 0.09,
    spreadPerShot: 0.02, spreadMax: 0.12, spreadRecovery: 5,
    recoilPitch: 0.063, recoilYaw: 0.051, recoilRamp: 1.0, recoilSway: 1.6, recoilRecovery: 4.0, burstReset: 0.5,
    kickback: 0.21,
    range: 45, falloffStart: 8, falloffEnd: 26, falloffMin: 0.22,
    adsZoom: 0.86, adsTime: 0.2, scoped: false, unlockWave: 4,
    bodyColor: 0x3a2a1c, bodySize: [0.085, 0.14, 0.48], barrelLength: 0.44, barrelRadius: 0.029,
    muzzleScale: 1.6, shakeAmount: 1.2,
  },
} as Record<WeaponId, WeaponDef>;

// ---------------------------------------------------------------------------
// Faca e granadas
//
// Os campos de dispersao, recuo e aparencia continuam existindo pra elas porque
// o resto do jogo le' QUALQUER arma do mesmo jeito; aqui eles ficam neutros.
// Quem decide o comportamento e' o `kind`.
// ---------------------------------------------------------------------------

/** Base comum: tudo que nao faz sentido pra faca nem pra granada, zerado. */
const NEUTRO = {
  pellets: 1, spreadHip: 0, spreadAds: 0, spreadMoving: 0,
  spreadPerShot: 0, spreadMax: 0, spreadRecovery: 1,
  recoilPitch: 0, recoilYaw: 0, recoilRamp: 1, recoilSway: 0, recoilRecovery: 8, burstReset: 0.3,
  kickback: 0, falloffStart: 100, falloffEnd: 200, falloffMin: 1,
  adsZoom: 1, adsTime: 0.1, scoped: false,
  barrelLength: 0, barrelRadius: 0, muzzleScale: 0, shakeAmount: 0,
} as const;

WEAPON_DEFS.knife = {
  ...NEUTRO,
  id: 'knife', name: 'Faca', slot: 7,
  kind: 'melee', compSlot: 3, price: 0, compDamage: 40, armorPen: 0.85, killReward: 1500, moveMult: 1,
  // Golpe rapido no botao esquerdo; o direito e' a estocada (MELEE.heavyMult).
  damage: 45, rpm: 150, automatic: true,
  magSize: 1, reserveMax: -1, startReserve: -1, reloadTime: 0,
  range: 1.9, unlockWave: 0,
  bodyColor: 0x2a2c30, bodySize: [0.03, 0.03, 0.28],
};

WEAPON_DEFS.he = {
  ...NEUTRO,
  id: 'he', name: 'Granada', slot: 0,
  kind: 'grenade', compSlot: 4, price: 300, compDamage: 98, armorPen: 0.5, killReward: 300, moveMult: 0.98,
  damage: 120, rpm: 60, automatic: false,
  // Carregador = quantas se carrega. Sem reserva e sem recarga.
  magSize: 1, reserveMax: 0, startReserve: 0, reloadTime: 0,
  range: 0, unlockWave: -1,
  bodyColor: 0x3d4a2c, bodySize: [0.07, 0.07, 0.07],
};

WEAPON_DEFS.flash = {
  ...NEUTRO,
  id: 'flash', name: 'Flash', slot: 0,
  kind: 'grenade', compSlot: 4, price: 200, compDamage: 0, armorPen: 1, killReward: 300, moveMult: 0.98,
  damage: 0, rpm: 60, automatic: false,
  magSize: 2, reserveMax: 0, startReserve: 0, reloadTime: 0,
  range: 0, unlockWave: -1,
  bodyColor: 0x8d939b, bodySize: [0.045, 0.09, 0.045],
};

WEAPON_DEFS.smoke = {
  ...NEUTRO,
  id: 'smoke', name: 'Fumaca', slot: 0,
  kind: 'grenade', compSlot: 4, price: 300, compDamage: 0, armorPen: 1, killReward: 300, moveMult: 0.98,
  damage: 0, rpm: 60, automatic: false,
  magSize: 1, reserveMax: 0, startReserve: 0, reloadTime: 0,
  range: 0, unlockWave: -1,
  bodyColor: 0x55604f, bodySize: [0.05, 0.1, 0.05],
};

export const WEAPON_ORDER: WeaponId[] = [
  'pistol', 'deagle', 'smg', 'rifle', 'shotgun', 'sniper', 'knife', 'he', 'flash', 'smoke',
];

/** As armas de fogo, na ordem dos modos classicos. */
export const GUN_ORDER: WeaponId[] = WEAPON_ORDER.filter((id) => WEAPON_DEFS[id].kind === 'gun');
/** As granadas, na ordem em que a tecla G passa por elas. */
export const GRENADE_ORDER: WeaponId[] = ['he', 'flash', 'smoke'];
