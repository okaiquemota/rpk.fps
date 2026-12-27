/**
 * Todos os numeros que valem a pena mexer ficam aqui.
 * Ajustar "feel" de FPS e' 90% tuning: mude aqui, nao no meio da logica.
 */

export const PLAYER = {
  radius: 0.34,
  heightStand: 1.75,
  /**
   * Era 1.05: o olho ia a 91 cm, atras da borda ate' do bloco mais baixo do estaleiro (90), e
   * agachar em qualquer cobertura era olhar pra ela. Os bots sempre agacharam nesta altura.
   */
  heightCrouch: 1.3,
  eyeOffset: 0.14, // quanto o olho fica abaixo do topo da capsula
  crouchLerp: 12, // velocidade da transicao de agachar

  speedWalk: 5.2,
  speedSprint: 8.4,
  speedCrouch: 2.6,
  // Movimento no estilo Quake/Source — ver `Player.updateMovement`. Aceleracao
  // e atrito sao FRACOES da velocidade alvo por segundo, entao arma pesada,
  // agachar e correr mudam a velocidade sem mudar o tempo de resposta.
  /** Arranque no chao. Precisa ser maior que o atrito, senao nao chega no maximo. */
  accelGround: 16,
  /**
   * Atrito no chao, aplicado SEMPRE — inclusive com tecla apertada. E' isso
   * que faz a tecla oposta frear mais rapido que soltar (contra-strafe): as
   * duas forcas somam.
   */
  frictionGround: 10,
  /** Abaixo disto (m/s) o atrito para de ser proporcional e freia em ritmo fixo. */
  stopSpeed: 1.5,
  /** Controle no ar: curva e freio, em fracao da velocidade alvo por segundo. */
  accelAir: 4,
  /**
   * Teto do que o ar acrescenta NA DIRECAO da tecla (m/s). Pequeno de
   * proposito: no ar da' pra frear e curvar, nao pra ganhar velocidade em
   * linha reta segurando W — o que antes nao tinha teto nenhum.
   */
  airWishSpeed: 0.8,

  jumpVelocity: 6.6,
  gravity: 22,
  maxFallSpeed: 45,
  coyoteTime: 0.12, // ainda da' pra pular logo apos sair da borda
  jumpBuffer: 0.14, // pulo bufferizado antes de tocar o chao

  maxHealth: 100,
  maxArmor: 100,
  armorAbsorb: 0.5, // fracao do dano absorvida pelo colete
  regenDelay: 6, // segundos sem tomar dano ate' comecar a regenerar
  regenRate: 8, // hp por segundo
  regenCap: 50, // regenera no maximo ate' esse valor

  stepHeight: 0.45, // altura de degrau que sobe sem pular
} as const;

export const CAMERA = {
  /**
   * Campo de visao DEITADO numa tela 16:9, que e' como os jogos de tiro mostram (`fovEmPe`
   * converte pro vertical do three). Era 85 em pe', ou 117 deitado: o alvo aparecia um
   * quinto menor do que em qualquer outro do genero, no mesmo monitor.
   */
  fov: 106,
  /**
   * Quantos graus a mira gira por ponto do mouse com sensibilidade 1. E' a conta que os jogos
   * de tiro tatico dividem, entao o numero que a pessoa usa la' serve aqui. A antiga valia
   * 5.73 desta: a volta inteira cabia em 9 cm de mesa.
   */
  grauPorPonto: 0.022,
  sensibilidade: 2.5,
  near: 0.05,
  far: 300,
  pitchLimit: Math.PI / 2 - 0.02,
  bobFrequency: 10,
  /**
   * Amplitude do balanco da CAMERA ao andar, em metros.
   *
   * Caiu de 0.045 pra 0.01 junto com o balanco da arma. O olho oscilando e' o
   * que mais atrapalha mirar em movimento: a arma sacode um pouco, mas a
   * camera sacode o ALVO junto. No que sobra o passo ainda se sente, e a mira
   * para de andar sozinha.
   */
  bobAmount: 0.01,
  /** Quanto o olho afunda ao aterrissar. Era 0.16 — um mergulho. */
  landingDip: 0.05,
} as const;

export const WORLD = {
  arenaSize: 62, // lado da arena (metros)
  wallHeight: 9,
  // Ar limpo perto, bruma so' no fundo. Comecando em 38 m numa arena de 62, a
  // nevoa pegava o patio INTEIRO: o muro do fundo chegava lavado e o contraste
  // do meio da arena ia junto. Num patio de 60 m em dia claro nao ha' bruma
  // nenhuma pra ver — ela existe aqui so' pra amaciar o encontro do muro com o
  // ceu, e pra isso basta pegar o ultimo terco.
  fogNear: 58,
  fogFar: 210,
  gravityProjectile: 0,
} as const;

export type Qualidade = 'baixa' | 'media' | 'alta';

/**
 * O que cada nivel grafico liga. O custo aqui e' todo por PIXEL (ver
 * Desempenho no CLAUDE.md), entao e' isto que decide o fps de quem joga.
 *
 * `amostras` e' a suavizacao de borda; `sombra`, o lado do mapa em texels;
 * `borda`, o quanto a sombra amacia, tambem em texels. No nivel baixo a propria
 * tela encolhe junto com a resolucao (o navegador estica de graca); nos outros,
 * quem estica e' o passe final, que devolve a nitidez.
 */
export const QUALIDADES: Record<Qualidade, {
  amostras: number; oclusao: boolean; brilho: boolean; nitidez: number;
  sombra: number; borda: number; encolheTela: boolean;
  /** Sombra do sol da arma sobre a mao e vice-versa. */
  sombraDaArma: boolean;
}> = {
  baixa: { amostras: 0, oclusao: false, brilho: false, nitidez: 0, sombra: 1024, borda: 1, encolheTela: true, sombraDaArma: false },
  media: { amostras: 4, oclusao: false, brilho: true, nitidez: 0.1, sombra: 2048, borda: 1.4, encolheTela: false, sombraDaArma: true },
  alta: { amostras: 4, oclusao: true, brilho: true, nitidez: 0.12, sombra: 4096, borda: 2.2, encolheTela: false, sombraDaArma: true },
};

/** Oclusao de ambiente: alcance em metros e peso do canto escuro. */
export const OCLUSAO = { raio: 0.6, forca: 2.2 } as const;

/**
 * Dentro da fumaca: quanto ela tapa por metro, ate' onde vale somar, em quantos passos,
 * e quanto passa por cima da arma. Mexeu na `densa`, confira com `GRENADES.smokeTouch`:
 * o vulto tem que sumir na distancia em que os bots tambem param de ver.
 */
export const NEVOA = { densa: 1.7, alcance: 4.5, passos: 14, naArma: 0.16 } as const;

/** A cor do quadro inteiro (ver `FRAG_FINAL` em `core/Pos`). */
export const COR = {
  /** Brilho acima deste valor vaza pros vizinhos. */
  limiar: 1.15,
  brilho: 0.34,
  /** Quanto cada nivel mais largo do halo soma no de cima. */
  espalha: 0.8,
  contraste: 0.24,
  saturacao: 1.1,
  vinheta: 0.2,
  sombra: [0.93, 0.99, 1.08],
  luz: [1.03, 1.0, 0.95],
} as const;

/** A resolucao que se ajusta sozinha pra segurar os 60 quadros. */
export const FLUIDEZ = {
  /** Quadro mais lento que isto, em media, e' motivo pra encolher (s). */
  lento: 1 / 54,
  /** E mais rapido que isto, pra tentar crescer de volta. */
  folga: 1 / 57,
  minimo: 0.6,
} as const;

export const COMBAT = {
  headshotMultiplier: 2.4,
  headHeightFraction: 0.78, // acima disso do alvo de treino conta como cabeca
  maxRange: 220,
  hitmarkerTime: 0.26,
} as const;

export const WAVES = {
  firstWaveDelay: 3,
  breakBetweenWaves: 6,
  baseEnemies: 4,
  enemiesPerWave: 1.7,
  maxAlive: 16,
  /** Teto de inimigos numa onda, tempero incluso. */
  maxPerWave: 32,
  spawnInterval: 0.85,
  healthPerWave: 0.09, // +9% de vida por onda
  speedPerWave: 0.022,
  /**
   * Espera entre matar o ultimo da onda e abrir a escolha de melhoria.
   *
   * Abrindo na hora, a tela cobre o proprio abate: o ultimo tiro, o tombo e o
   * "ONDA LIMPA" acontecem atras do menu. Um respiro deixa a onda terminar em
   * cena antes do jogo pausar.
   */
  upgradeDelay: 1.5,
} as const;

/** A queda dos corpos (`comp/Boneco.ts`). So' imagem: nenhuma regra le' daqui. */
export const TOMBO = {
  gravidade: 14,
  /** Fracao da velocidade que o ar tira por segundo. */
  ar: 0.35,
  atrito: 0.5,
  /** Movimento das partes entre si que morre por segundo: carne, e nao elastico. */
  amortece: 5,
  /** Segundos ate' o corpo soltar de vez; as pernas cedem antes do tronco. */
  tensao: 0.55,
  perna: 0.34,
  /** Ate' quando joelho, quadril e ombro respeitam o lado em que dobram. */
  junta: 1.1,
  /** Quanto do empurrao do tiro vai pro corpo inteiro, alem do ponto atingido. */
  arrasta: 0.3,
  /** Giro maximo no proprio eixo, em rad/s. */
  giro: 1.3,
  /** Depois disto ele para de ser calculado, mesmo tremendo. */
  dorme: 5.5,
  /** Nas ondas e no confronto: segundos no chao, e a quantos m/s ele afunda depois. */
  fica: 6,
  afunda: 0.22,
  /** Metros por segundo que o ponto atingido ganha com cada arma. */
  forca: { pistol: 1.6, deagle: 3, smg: 1.5, rifle: 2.3, shotgun: 0.7, sniper: 4, knife: 1.3, he: 6, flash: 1, smoke: 1 },
  /** A cabeca e' leve: o mesmo tiro joga ela mais longe. */
  naCabeca: 1.4,
  /** A carga explodindo; o empurrao cai com a distancia. */
  carga: 30,
} as const;

/** A camera quando voce morre: sai da cabeca e mostra a queda e quem atirou. */
export const MORTE = {
  /** Metros atras e acima do corpo. */
  recuo: 2.6,
  altura: 1.6,
  /** Com o time todo caido, a camera vai pra carga armada, estas vezes mais longe. */
  naCarga: 1.8,
  /** Segundos de JOGO ate' chegar la' (a camera lenta estica isto). */
  sai: 0.6,
  fov: 58,
  /** Quanto ela roda em volta do corpo, em rad/s. */
  volta: 0.07,
  /** Competitivo: ate' passar pros olhos de um aliado. Um clique pula, depois do minimo. */
  assiste: 2.1,
  pula: 0.5,
  /** Ondas: ate' a tela de fim. */
  fim: 2.6,
} as const;

/** Camera lenta: a que fracao o tempo cai, e por quantos segundos de relogio. */
export const LENTA = {
  morte: { fundo: 0.35, dura: 1.1 },
  /** O abate que fecha a rodada, a onda ou o confronto. */
  ultimo: { fundo: 0.28, dura: 1.15 },
  carga: { fundo: 0.3, dura: 1.3 },
} as const;

export const FX = {
  /** Quantos cabem de cada coisa ao mesmo tempo. Cheio, o mais velho da' lugar. */
  maxDecals: 180,
  maxSparks: 420,
  maxTracers: 40,
  maxPuffs: 420,
  maxChips: 170,
  maxShells: 36,
  /** Metros por segundo, e o comprimento do risco. */
  tracerSpeed: 260,
  tracerLength: 5.5,
  /** Quanto mais alto, mais rapido o tremor da tela assenta. Era 7. */
  screenShakeDecay: 12,
} as const;

/**
 * Modo confronto: partida contra soldados armados, sem ondas.
 *
 * A diferenca de ritmo pra sobrevivencia esta' toda aqui: um efetivo pequeno e
 * constante em vez de horda, e voce VOLTA quando morre — quem termina a partida
 * e' o placar ou o relogio, nao a sua vida.
 */
export const FIREFIGHT = {
  /** Soldados em campo ao mesmo tempo. */
  aliveTarget: 5,
  /** Abates que encerram a partida. */
  killTarget: 25,
  /** Duracao da rodada, em segundos. */
  roundSeconds: 300,
  /** Tempo caido antes de voltar em campo. */
  respawnDelay: 2.4,
} as const;

export const STORAGE_KEY = 'rpk.fps.save.v1';
/** Nesta aba so' (`sessionStorage`): recarregar a pagina devolve o seu lugar na sala. */
export const CHAVE_DA_SALA = 'rpk-fps-sala';

// ===========================================================================
// Modo competitivo (5 contra 5, com bots)
// ===========================================================================

/**
 * Regras de movimento e precisao do competitivo.
 *
 * O que muda em relacao aos modos classicos e' de carater: nao existe correr
 * (Shift anda devagar e em silencio), cada arma pesa na velocidade, e atirar
 * andando castiga de verdade. A recompensa e' o primeiro tiro parado ir onde a
 * mira esta' — e' isso que faz parar antes de atirar valer a pena.
 */
export const TACTICAL = {
  /** Velocidade com a faca na mao; as armas multiplicam por `moveMult`. */
  speedRun: 6.0,
  /** Fracao da velocidade andando com Shift (passo silencioso). */
  walkMult: 0.52,
  /** Fracao da velocidade agachado. */
  crouchMult: 0.34,
  /**
   * Abaixo disto (m/s) a arma conta como parada. Contra-strafe e' justamente
   * cair abaixo deste numero rapido.
   */
  accurateSpeed: 1.35,
  /** Multiplicadores da dispersao — ver `Weapon.currentSpread`. */
  spread: { stand: 0.32, move: 3.4, crouch: 0.72, air: 3.2 },
  /** Freio por tomar tiro: fracao da velocidade no impacto, que volta a 100% ao longo de `tagTime`. */
  tagSlow: 0.6,
  tagTime: 0.4,
  /**
   * Quanto a mira pula por ponto de dano levado (radianos), o que o colete deixa passar
   * disso, e o teto. Era 2,5 graus por tiro de fuzil, com ou sem colete: quem levava o
   * primeiro nao respondia mais, e o colete nao comprava firmeza nenhuma.
   */
  aimPunch: 0.0014,
  aimPunchColete: 0.45,
  aimPunchMax: 0.035,
} as const;

/** O dedo no gatilho, em qualquer modo e com qualquer arma. */
export const GATILHO = {
  /**
   * Clique dado um tico antes de a arma poder atirar fica guardado por isto (s) e sai na
   * hora. Sem ele, clicando no ritmo da mao, a pistola engolia metade dos tiros.
   */
  guarda: 0.16,
  /** Pente vazio: quanto depois do ultimo tiro a recarga comeca sozinha. */
  recarga: 0.22,
} as const;

/** Golpes de faca. */
export const MELEE = {
  /** A estocada (botao direito) bate mais forte e demora mais. */
  heavyMult: 1.65,
  heavyCooldown: 1.0,
  /** Pelas costas: dano multiplicado. */
  backstabMult: 3,
  /** O golpe varre: quanto (m) ele pega em volta da linha da mira. */
  folga: 0.14,
} as const;

/** Rodadas, tempos e placar. */
export const COMP = {
  teamSize: 5,
  roundsToWin: 7,
  /** Troca de lado depois desta rodada. */
  halfRounds: 6,
  /** Congelamento pra comprar no comeco da rodada. */
  freezeTime: 9,
  /** Quanto tempo depois do congelamento a loja ainda abre. */
  buyTime: 20,
  /** Raio da area de compra em volta do spawn. */
  buyRadius: 16,
  roundTime: 115,
  bombTime: 40,
  /** Faltando isto, a musica entra e o bipe sobe. */
  bombClimax: 10,
  plantTime: 3.2,
  defuseTime: 10,
  defuseTimeKit: 5,
  /** Distancia maxima da bomba pra desarmar. */
  defuseRange: 1.6,
  /** Pausa mostrando quem venceu, antes da proxima rodada. */
  roundEndDelay: 5,
  /** Fora da rodada, Espaco acelera o jogo isto aqui. Medido: quem morria esperava 20 s em media, e ate' 43. */
  pressa: 4,
  /** Raio da explosao da bomba; dentro dele a morte e' certa no centro. */
  bombRadius: 22,
  bombDamage: 500,
} as const;

/** Dinheiro. */
export const ECONOMY = {
  start: 800,
  max: 16000,
  winElimination: 3250,
  winBomb: 3500,
  winDefuse: 3500,
  winTime: 3250,
  lossBase: 1400,
  lossStep: 500,
  lossMax: 3400,
  /** Atacantes que perdem a rodada depois de plantar levam este extra. */
  plantedLossBonus: 800,
  plantReward: 300,
  defuseReward: 300,
  armor: 650,
  armorHelmet: 1000,
  kit: 400,
} as const;

/** Granadas. */
export const GRENADES = {
  throwSpeed: 20,
  /** Botao direito: arremesso curto, por baixo. */
  lobSpeed: 9,
  /** Empurrao pra cima no lance (m/s): sem ele a granada sai reta e bate no chao a meio caminho. */
  throwLift: 2.2,
  lobLift: 1.2,
  /** Fracao da velocidade do jogador que a granada herda — correr e lancar vai mais longe. */
  inherit: 0.6,
  /** Do comeco do gesto ate' a granada sair da mao. Casa com o arremesso do `ViewModel`. */
  solta: 0.16,
  /** Depois de lancar: tempo ate' a mao sacar a proxima coisa. */
  recover: 0.3,
  gravity: 16,
  bounce: 0.42,
  friction: 0.55,
  heFuse: 1.6,
  flashFuse: 1.5,
  /** A fumaca so' estoura depois de quase parar, ou passado este tempo. */
  smokeFuse: 2.6,
  heRadius: 8,
  /** Dano maximo no centro (antes do colete). */
  heDamage: 98,
  flashRange: 28,
  /** Segundos de cegueira olhando direto pra flash de perto. */
  flashMax: 4.2,
  smokeRadius: 3.6,
  smokeHeight: 3.2,
  smokeLife: 17,
  /** Clarao do proprio time: quem ouviu o aviso no radio vira o rosto. O jogador, menos. */
  flashAviso: 0.22,
  flashAvisoJogador: 0.35,
  /** Dentro da fumaca, ate' esta distancia (m) da' pra ver quem esta' encostado. */
  smokeTouch: 1.8,
  /** Quanto tempo a nuvem leva pra crescer inteira. */
  smokeGrow: 0.9,
} as const;

/**
 * Regiao do corpo no competitivo. A cabeca e' o que decide trocas de tiro: um
 * fuzil mata com um tiro nela mesmo com capacete, e e' isso que faz mirar na
 * altura certa valer mais que atirar primeiro.
 */
export const HITGROUPS = {
  head: 4,
  chest: 1,
  stomach: 1.25,
  legs: 0.75,
} as const;

/**
 * Bots do competitivo.
 *
 * Mira de bot nao e' "acerta ou erra": e' um ERRO que comeca grande quando o
 * alvo aparece e encolhe com o tempo (`settle`), mais um tempo de reacao antes
 * do primeiro tiro e uma velocidade maxima pra girar. E' a combinacao que faz o
 * bot perder pra quem aparece de surpresa e ganhar de quem fica parado na mira.
 */
export const BOTS = {
  viewRange: 80,
  /** Campo de visao total, em graus. */
  fovDeg: 140,
  /** Ate' onde ouvem tiro e passo de corrida. */
  hearShot: 50,
  hearStep: 17,
  /**
   * Ate' onde ouvem alguem armando ou desarmando a carga. Desarmar e' o
   * barulho mais importante da rodada: sem ele o atacante que guarda a carga
   * so' descobre pelo placar.
   */
  hearBomb: 24,
  /**
   * Por quanto tempo seguram a atencao num barulho (s): `alertNear` colado,
   * caindo ate' `alertFar` a 20 m. Era 2.5 s pra tudo — passo a 3 m das costas
   * e tiro do outro lado do mapa valiam o mesmo olhar de relance.
   */
  alertNear: 6,
  alertFar: 2.5,
  /** Quem segura um angulo parado reage antes de quem entra correndo nele. */
  reactHolding: 0.85,
  reactRunning: 1.2,
  /** Intervalo entre "pensadas" (visao, alvo, caminho). */
  think: 0.1,
  /** Quanto levam armando o braco antes de soltar a granada (s). */
  windup: 0.55,
  /** Quanto tempo seguram a mira onde viram o inimigo sumir. */
  memory: 3.2,
  /** Quanto sobra da cegueira pra quem virou o rosto a tempo (`desvia` e' a chance, por nivel). */
  flashDesviado: 0.3,
  /**
   * `reaction` (s) ate' o primeiro tiro; `aimError` de quanto a mira comeca torta (rad), e
   * encolhe a `settle` por segundo ate' `aimFloor`; `turn` rad/s; `head`, `desvia` e `esquiva`
   * sao chances: de mirar na cabeca, de virar do clarao e de andar de lado entre as rajadas;
   * `spray` e' quanto do recuo a mao segura. Medido a 10 m com o fuzil, do instante em que
   * te ve ate' o 1o acerto e ate' matar: facil 0.9 e 1.5 s, normal 0.6 e 1.0, dificil 0.4 e 0.7.
   */
  levels: {
    facil: { reaction: 0.74, aimError: 0.15, aimFloor: 0.027, settle: 2.0, turn: 4.5, head: 0.12, spray: 0.3, desvia: 0.15, esquiva: 0.2 },
    normal: { reaction: 0.44, aimError: 0.095, aimFloor: 0.015, settle: 3.0, turn: 7.5, head: 0.32, spray: 0.55, desvia: 0.4, esquiva: 0.6 },
    dificil: { reaction: 0.26, aimError: 0.06, aimFloor: 0.007, settle: 4.3, turn: 11, head: 0.55, spray: 0.8, desvia: 0.65, esquiva: 0.9 },
  },
} as const;

export type BotLevel = keyof typeof BOTS.levels;

// ===========================================================================
// Online
// ===========================================================================

/** Jogar com amigos (ver `src/rede/` e `servidor/`). */
export const REDE = {
  /** Endereco do servidor de salas. Vazio: o jogo nao oferece o online. */
  servidor: '',
  /** Sobe quando dois jogos de versoes diferentes nao se entendem mais. */
  versao: 1,
  /** Quem diz a cada um qual e' o endereco dele na internet, pra tentar a ligacao direta. */
  stun: 'stun:stun.cloudflare.com:3478',
  /** Canal direto calado por isto (s): volta pelo servidor ate' ele falar de novo. */
  silencio: 2.5,
  /** Sem caminho nenhum por isto (s), a pessoa saiu. */
  graca: 8,
  /** Vezes por segundo que se fala com quem esta' ligado pelo servidor. */
  reserva: 20,
  /** Retratos por segundo no canal direto: da dona pras visitas, e de cada visita pra dona. */
  retratos: 30,
  meus: 40,
  /** `?reserva` na barra: nem tenta o canal direto. So' pra conferir a reserva. */
  soReserva: (): boolean => new URLSearchParams(location.search).has('reserva'),
} as const;
