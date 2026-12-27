import * as THREE from 'three';
import { CAMERA, PLAYER, TACTICAL } from '../config';
import { clamp, damp, fovEmPe } from '../core/math';
import type { Input } from '../core/Input';
import type { Level } from '../world/Level';
import { canStandAt, moveCharacter } from '../world/Physics';
import { Weapon, type SpreadContext } from '../weapons/Weapon';
import { BASE_STATS, type Stats, type Upgrade } from './Stats';
import { WEAPON_DEFS, WEAPON_ORDER, type WeaponId } from '../weapons/WeaponDefs';

/**
 * O que levar tiro faz com quem leva, jogador ou bot: a mira pula (radianos) e a perna freia.
 * Uma conta so' pros dois. Por um bom tempo so' o jogador sentia, e acertar primeiro nao
 * valia nada contra um bot: ele seguia andando e mirando como se nada fosse.
 */
export function trancoDaMira(dano: number, comColete: boolean): number {
  return Math.min(dano * TACTICAL.aimPunch * (comColete ? TACTICAL.aimPunchColete : 1), TACTICAL.aimPunchMax);
}
/** O freio solta aos poucos: um degrau de volta aos 100% dava um tranco a cada bala. */
export function freioDoTiro(resta: number): number {
  return 1 - (1 - TACTICAL.tagSlow) * (resta / TACTICAL.tagTime);
}

export interface PlayerEvents {
  onFootstep(): void;
  onJump(): void;
  onLand(force: number): void;
  onHurt(damage: number, fromDirection: THREE.Vector3): void;
  /** `de`: de onde veio o golpe que matou. No competitivo quem conta a historia e' o modo. */
  onDeath(dano: number, de: THREE.Vector3): void;
  onWeaponSwitch(id: WeaponId): void;
}

export class Player {
  readonly camera: THREE.PerspectiveCamera;
  readonly position = new THREE.Vector3();   // base (pes)
  readonly velocity = new THREE.Vector3();

  yaw = 0;
  pitch = 0;
  /** Em graus por ponto do mouse, dividido por `CAMERA.grauPorPonto`. */
  sensitivity: number = CAMERA.sensibilidade;
  /** Por cima da de cima, com a arma no olho: 1 mantem o mesmo passo na tela em qualquer zoom. */
  sensNaMira = 1;
  /** Vertical, em graus. */
  baseFov = fovEmPe(CAMERA.fov);
  /** Quanto o campo de visao encolheu agora pela mirada, e quanto abriu pela corrida (graus). */
  private zoom = 1;
  private abreCorrendo = 0;

  health: number = PLAYER.maxHealth;
  armor = 0;

  /** Multiplicadores das melhorias. As armas guardam a mesma referencia. */
  readonly stats: Stats = { ...BASE_STATS };
  readonly upgradesTaken = new Map<string, number>();
  alive = true;

  grounded = false;
  crouching = false;
  sprinting = false;
  private currentHeight: number = PLAYER.heightStand;
  private timeSinceDamage = 99;
  private coyote = 0;
  private jumpBuffered = 0;
  private stepDistance = 0;
  private landDip = 0;
  private lastFallSpeed = 0;

  /** Recuo de camera aplicado por cima do look do jogador; volta sozinho. */
  private recoilPitch = 0;
  private recoilYaw = 0;
  private recoilPitchTarget = 0;
  private recoilYawTarget = 0;

  adsAmount = 0;
  wantsAds = false;

  readonly weapons = new Map<WeaponId, Weapon>();
  currentWeaponId: WeaponId = 'pistol';
  /** A arma de antes da atual: `Q` volta pra ela, e a granada volta sozinha. */
  lastWeaponId: WeaponId = 'pistol';

  // ---- competitivo ----
  /**
   * Regras do competitivo: sem correr, Shift anda em silencio, velocidade por
   * arma e precisao que depende de estar parado. Quem liga e' o modo.
   */
  tactical = false;
  /** Andando com Shift (so' no competitivo): devagar e sem barulho de passo. */
  walking = false;
  /** Capacete: so' com ele o colete protege a cabeca. */
  helmet = false;
  /** Kit de desarme. So' no competitivo. */
  kit = false;
  /** Tempo restante do freio por tomar tiro. */
  private tagTimer = 0;
  /** Congelado (comeco de rodada, plantando, desarmando): mira mas nao anda. */
  frozen = false;

  constructor(private level: Level, private events: PlayerEvents) {
    this.camera = new THREE.PerspectiveCamera(
      this.baseFov, window.innerWidth / window.innerHeight, CAMERA.near, CAMERA.far,
    );
    for (const id of WEAPON_ORDER) {
      this.weapons.set(id, new Weapon(WEAPON_DEFS[id], id === 'pistol', this.stats));
    }
    this.respawn();
  }

  get weapon(): Weapon { return this.weapons.get(this.currentWeaponId)!; }
  get eyeHeight(): number { return this.currentHeight - PLAYER.eyeOffset; }
  get eyePosition(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + this.eyeHeight, this.position.z);
  }
  get horizontalSpeed(): number { return Math.hypot(this.velocity.x, this.velocity.z); }
  get maxHealth(): number { return PLAYER.maxHealth + this.stats.maxHealthBonus; }
  get maxSpeedNow(): number {
    if (this.tactical) {
      const scoped = this.weapon.def.scoped && this.adsAmount > 0.5 ? 0.55 : 1;
      const gait = this.crouching ? TACTICAL.crouchMult : this.walking ? TACTICAL.walkMult : 1;
      return TACTICAL.speedRun * this.weapon.def.moveMult * gait * scoped * freioDoTiro(this.tagTimer);
    }
    const base = this.crouching ? PLAYER.speedCrouch
      : this.sprinting ? PLAYER.speedSprint
      : PLAYER.speedWalk;
    return base * this.stats.moveSpeedMult;
  }

  /**
   * Quanto o movimento atrapalha a mira, de 0 a 1.
   *
   * Nos modos classicos e' quase um liga-desliga, como sempre foi. No
   * competitivo e' continuo e comeca a contar acima de `accurateSpeed`: parar
   * rapido (soltar a tecla ou apertar a oposta) devolve a precisao na hora.
   */
  get moveInaccuracy(): number {
    const speed = this.horizontalSpeed;
    if (!this.tactical) return speed > 1.2 ? 1 : 0;
    const full = TACTICAL.speedRun * this.weapon.def.moveMult * 0.8;
    return clamp((speed - TACTICAL.accurateSpeed) / Math.max(0.2, full - TACTICAL.accurateSpeed), 0, 1);
  }

  get spreadContext(): SpreadContext {
    return {
      ads: this.adsAmount,
      move: this.moveInaccuracy,
      airborne: !this.grounded,
      crouch: this.crouching,
      tactical: this.tactical,
    };
  }

  /** Esta' fazendo barulho de passo? Bots usam isso pra ouvir. */
  get noisy(): boolean {
    return this.grounded && this.horizontalSpeed > 2.2 && !this.walking && !this.crouching;
  }

  forward(out = new THREE.Vector3()): THREE.Vector3 {
    const p = this.pitch + this.recoilPitch;
    const y = this.yaw + this.recoilYaw;
    return out.set(-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)).normalize();
  }

  /**
   * Volta a viver sem zerar a partida.
   *
   * `respawn()` abaixo e' reinicio de PARTIDA: apaga melhorias, tranca as armas
   * de novo e devolve a pistola. No confronto morrer e' rotina, e perder o
   * arsenal a cada tombo nao seria punicao, seria outro jogo.
   */
  revive(): void {
    this.velocity.set(0, 0, 0);
    this.pitch = 0;
    this.health = this.maxHealth;
    this.armor = 0;
    this.alive = true;
    this.crouching = false;
    this.currentHeight = PLAYER.heightStand;
    this.timeSinceDamage = 99;
    this.recoilPitch = this.recoilYaw = this.recoilPitchTarget = this.recoilYawTarget = 0;
    this.adsAmount = 0;
    this.tagTimer = 0;
    this.frozen = false;
    for (const w of this.weapons.values()) w.reset();
  }

  respawn(): void {
    this.position.copy(this.level.playerStart);
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    Object.assign(this.stats, BASE_STATS);
    this.upgradesTaken.clear();
    this.health = this.maxHealth;
    this.armor = 0;
    this.alive = true;
    this.crouching = false;
    this.currentHeight = PLAYER.heightStand;
    this.timeSinceDamage = 99;
    this.recoilPitch = this.recoilYaw = this.recoilPitchTarget = this.recoilYawTarget = 0;
    this.adsAmount = 0;
    this.currentWeaponId = 'pistol';
    this.lastWeaponId = 'pistol';
    this.tagTimer = 0;
    this.frozen = false;
    this.helmet = false;
    this.walking = false;
    for (const w of this.weapons.values()) {
      w.reset();
      // Pistola e faca: o que se tem desde o primeiro segundo.
      w.unlocked = w.def.unlockWave === 0;
    }
  }

  // ------------------------------------------------------------------

  /** Quanto do giro de borda esta' ativo neste eixo, em [-1, 1]. */
  edgeTurnX = 0;
  edgeTurnY = 0;
  edgeTurnEnabled = true;

  /** Quanto a mira gira por ponto do mouse agora, sobre o que gira sem zoom. */
  private get passoDaMira(): number {
    const meio = Math.PI / 360;
    // O mesmo tanto de mouse anda o mesmo tanto de TELA. Era um 0.65 fixo: serve pro ferro do
    // fuzil, mas na luneta (4x) cada ponto do mouse pulava 7 cm num alvo a 50 m.
    const daLente = Math.tan(this.baseFov * this.zoom * meio) / Math.tan(this.baseFov * meio);
    return daLente * (1 + (this.sensNaMira - 1) * this.adsAmount);
  }

  updateLook(input: Input, dt: number): void {
    const passo = this.passoDaMira;
    const scale = CAMERA.grauPorPonto * (Math.PI / 180) * this.sensitivity * passo;
    this.yaw -= input.mouseDX * scale;
    this.pitch -= input.mouseDY * scale;

    // Setas viram mira completa quando o mouse nao pode ser capturado.
    const semMouse = clamp(this.sensitivity / CAMERA.sensibilidade, 0.4, 2.5) * passo;
    const arrow = 2.1 * semMouse * dt;
    if (input.isDown('ArrowLeft')) this.yaw += arrow;
    if (input.isDown('ArrowRight')) this.yaw -= arrow;
    if (input.isDown('ArrowUp')) this.pitch += arrow;
    if (input.isDown('ArrowDown')) this.pitch -= arrow;

    // Giro de borda: sem pointer lock o cursor encosta na moldura da janela e o
    // movimento relativo morre ali. Levar o mouse para a beirada passa a girar
    // sozinho, entao da' pra dar a volta completa.
    this.edgeTurnX = 0;
    this.edgeTurnY = 0;
    // Girar exige mouse EM MOVIMENTO. Sem isso, largar o cursor perto da borda
    // deixava a tela girando sozinha — que e' exatamente o que nao se espera de
    // um jogo parado.
    const pointerActive = input.secondsSincePointerMove < EDGE_IDLE_TIMEOUT;
    if (this.edgeTurnEnabled && input.fallback && input.pointerInside && pointerActive) {
      this.edgeTurnX = edgeRamp(input.pointerNX);
      this.edgeTurnY = edgeRamp(input.pointerNY);
      const speed = EDGE_TURN_SPEED * semMouse * dt;
      this.yaw -= this.edgeTurnX * speed;
      this.pitch -= this.edgeTurnY * speed * 0.65;
    }

    this.pitch = clamp(this.pitch, -CAMERA.pitchLimit, CAMERA.pitchLimit);

    // O recuo sobe rapido e assenta devagar. A volta usa o ritmo da arma: uma
    // sniper leva um tempao pra reassentar, uma submetralhadora quase nao sai.
    const recovery = this.weapon.def.recoilRecovery;
    this.recoilPitch = damp(this.recoilPitch, this.recoilPitchTarget, 24, dt);
    this.recoilYaw = damp(this.recoilYaw, this.recoilYawTarget, 24, dt);
    this.recoilPitchTarget = damp(this.recoilPitchTarget, 0, recovery, dt);
    this.recoilYawTarget = damp(this.recoilYawTarget, 0, recovery, dt);
  }

  /** `yaw` ja' vem com sinal: quem decide o lado e' o padrao da arma. */
  addRecoil(pitch: number, yaw: number): void {
    this.recoilPitchTarget += pitch;
    this.recoilYawTarget += yaw;
  }

  updateMovement(input: Input, dt: number): void {
    if (!this.alive) {
      this.velocity.x = damp(this.velocity.x, 0, 6, dt);
      this.velocity.z = damp(this.velocity.z, 0, 6, dt);
      this.velocity.y -= PLAYER.gravity * dt;
      moveCharacter(this.position, this.velocity, PLAYER.radius, 0.6, this.level.paraCorpo, dt, 0);
      return;
    }

    // ---- entrada de direcao ----
    let ix = 0, iz = 0;
    // iz positivo = para frente. A camera olha para -Z com yaw 0, e a conversao
    // logo abaixo ja' cuida disso — inverter aqui trocava W com S.
    if (input.isDown('KeyW')) iz += 1;
    if (input.isDown('KeyS')) iz -= 1;
    if (input.isDown('KeyA')) ix -= 1;
    if (input.isDown('KeyD')) ix += 1;
    let inputLen = Math.hypot(ix, iz);
    if (inputLen > 0) { ix /= inputLen; iz /= inputLen; }

    // ---- agachar ----
    const wantCrouch = input.isDown('ControlLeft') || input.isDown('ControlRight') || input.isDown('KeyC');
    if (wantCrouch) {
      this.crouching = true;
    } else if (this.crouching) {
      // So' levanta se tiver teto livre.
      const probe = this.position.clone();
      if (canStandAt(probe, PLAYER.radius, PLAYER.heightStand, this.level.paraCorpo)) this.crouching = false;
    }
    const targetHeight = this.crouching ? PLAYER.heightCrouch : PLAYER.heightStand;
    this.currentHeight = damp(this.currentHeight, targetHeight, PLAYER.crouchLerp, dt);

    // ---- correr ----
    // So' corre pra frente, sem agachar e sem mirar. No competitivo nao ha'
    // corrida: o Shift vira o passo lento e silencioso.
    const shift = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
    this.walking = this.tactical && shift;
    this.sprinting = !this.tactical && shift && iz > 0.5 && !this.crouching && !this.wantsAds;
    this.tagTimer = Math.max(0, this.tagTimer - dt);
    if (this.frozen) { ix = 0; iz = 0; inputLen = 0; }

    // ---- aceleracao ----
    const sinYaw = Math.sin(this.yaw), cosYaw = Math.cos(this.yaw);
    // frente = (-sin, -cos); direita = (cos, -sin)
    const wishX = ix * cosYaw - iz * sinYaw;
    const wishZ = -ix * sinYaw - iz * cosYaw;
    // Confira com yaw = 0: W (iz = 1) da' wish = (0, -1), que e' exatamente
    // a direcao para onde a camera aponta.

    const maxSpeed = this.maxSpeedNow;

    // Modelo Quake/Source, e nao "soma e corta no teto". As diferencas que o
    // jogador sente:
    // - o atrito age SEMPRE no chao, com ou sem tecla. Apertar a tecla oposta
    //   soma atrito e aceleracao e para em ~50 ms; soltar so' tem o atrito.
    //   Antes os dois davam quase o mesmo tempo, e o contra-strafe nao existia;
    // - nao ha' teto cortando o vetor. Quem limita e' a aceleracao, que so'
    //   empurra ate' a velocidade alvo NA DIRECAO da tecla. Cair de um pulo
    //   acima do maximo, ou tomar o freio de um tiro, desacelera pelo atrito
    //   em vez de dar um tranco num quadro;
    // - no ar o alvo e' pequeno (`airWishSpeed`): da' pra frear e curvar, nao
    //   pra acelerar em linha reta. O teto antigo era medido DEPOIS de somar a
    //   aceleracao, entao no ar nao havia teto nenhum.
    if (this.grounded) {
      const speed = this.horizontalSpeed;
      if (speed > 0) {
        const control = Math.max(speed, PLAYER.stopSpeed);
        const k = Math.max(0, speed - control * PLAYER.frictionGround * dt) / speed;
        this.velocity.x *= k;
        this.velocity.z *= k;
      }
    }
    if (inputLen > 0) {
      const alvo = this.grounded ? maxSpeed : Math.min(maxSpeed, PLAYER.airWishSpeed);
      const accel = (this.grounded ? PLAYER.accelGround : PLAYER.accelAir) * maxSpeed;
      const falta = alvo - (this.velocity.x * wishX + this.velocity.z * wishZ);
      if (falta > 0) {
        const ganho = Math.min(accel * dt, falta);
        this.velocity.x += wishX * ganho;
        this.velocity.z += wishZ * ganho;
      }
    }

    // ---- pulo (com coyote time e buffer) ----
    if (input.wasPressed('Space') && !this.frozen) this.jumpBuffered = PLAYER.jumpBuffer;
    this.jumpBuffered = Math.max(0, this.jumpBuffered - dt);
    this.coyote = this.grounded ? PLAYER.coyoteTime : Math.max(0, this.coyote - dt);

    if (this.jumpBuffered > 0 && this.coyote > 0) {
      this.velocity.y = PLAYER.jumpVelocity;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffered = 0;
      this.events.onJump();
    }

    // ---- gravidade + colisao ----
    // Metade do puxao antes de andar e metade depois: a altura do pulo e' a mesma em qualquer
    // taxa de quadros (inteiro antes, ia de 88 cm a 30 fps ate' 98 a 240).
    const puxao = PLAYER.gravity * dt * 0.5;
    this.velocity.y = Math.max(this.velocity.y - puxao, -PLAYER.maxFallSpeed);
    this.lastFallSpeed = this.velocity.y;

    const wasGrounded = this.grounded;
    const result = moveCharacter(
      this.position, this.velocity, PLAYER.radius, this.currentHeight,
      this.level.paraCorpo, dt, PLAYER.stepHeight,
    );
    this.grounded = result.grounded;
    if (!this.grounded) this.velocity.y -= puxao;

    if (!wasGrounded && this.grounded) {
      const force = Math.abs(this.lastFallSpeed);
      if (force > 6) {
        this.landDip = clamp(force / PLAYER.maxFallSpeed, 0, 1) * CAMERA.landingDip;
        this.events.onLand(force);
        // Queda alta machuca — ensina o jogador a nao se jogar das plataformas.
        if (force > 20) this.takeDamage((force - 20) * 2.4, this.position.clone().add(new THREE.Vector3(0, 1, 0)));
      }
    }

    // ---- passos ----
    if (this.grounded && this.horizontalSpeed > 0.6) {
      this.stepDistance += this.horizontalSpeed * dt;
      const stride = this.sprinting ? 2.4 : this.crouching ? 2.6 : 1.9;
      if (this.stepDistance >= stride) {
        this.stepDistance = 0;
        // Andar com Shift ou agachado no competitivo nao faz barulho: e' a
        // razao de existir do passo lento.
        if (!this.tactical || this.noisy) this.events.onFootstep();
      }
    } else {
      this.stepDistance = 1.2; // proximo passo sai logo ao voltar a andar
    }

    // ---- regeneracao ----
    // No competitivo vida nao volta: cada tiro levado e' o que sobra pra rodada.
    this.timeSinceDamage += dt;
    if (!this.tactical && this.timeSinceDamage > PLAYER.regenDelay && this.health < PLAYER.regenCap) {
      this.health = Math.min(PLAYER.regenCap, this.health + PLAYER.regenRate * dt);
    }
  }

  updateCamera(dt: number, shake: THREE.Vector3): void {
    const eye = this.position.y + this.eyeHeight;
    this.landDip = damp(this.landDip, 0, 17, dt);

    // Head bob acompanha a velocidade real, nao a tecla apertada.
    const speed01 = clamp(this.horizontalSpeed / PLAYER.speedSprint, 0, 1);
    const bobT = performance.now() / 1000;
    const bobAmp = CAMERA.bobAmount * speed01 * (this.grounded ? 1 : 0) * (1 - this.adsAmount * 0.8);
    const bobY = Math.abs(Math.sin(bobT * CAMERA.bobFrequency)) * bobAmp;
    const bobX = Math.sin(bobT * CAMERA.bobFrequency * 0.5) * bobAmp * 0.7;

    this.camera.position.set(
      this.position.x + bobX + shake.x,
      eye + bobY - this.landDip + shake.y,
      this.position.z + shake.z,
    );

    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + this.recoilYaw;
    this.camera.rotation.x = this.pitch + this.recoilPitch;
    // Leve inclinacao lateral ao andar de lado — barato e vende movimento.
    // Discreta de proposito: a linha do horizonte tortinha e' o tipo de coisa
    // que ninguem nota de propria conta e todo mundo sente quando e' demais.
    const strafe = this.velocity.x * -Math.sin(this.yaw + Math.PI / 2) + this.velocity.z * -Math.cos(this.yaw + Math.PI / 2);
    this.camera.rotation.z = damp(this.camera.rotation.z, clamp(strafe * 0.001, -0.008, 0.008), 15, dt);

    // FOV: mirar fecha, correr abre um pouco. O zoom nasce e termina com a mirada; o amortecedor
    // e' curto, so' pra trocar de arma com a mira feita nao piscar. Com o antigo, por cima do
    // `adsAmount`, a imagem ainda fechava 0,15 s depois de a arma chegar no olho.
    const a = this.adsAmount;
    this.zoom = damp(this.zoom, 1 + (this.weapon.def.adsZoom - 1) * a * a * (3 - 2 * a), 45, dt);
    this.abreCorrendo = damp(this.abreCorrendo, this.sprinting ? 4 : 0, 12, dt);
    const fov = this.baseFov * this.zoom + this.abreCorrendo;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  updateAds(dt: number, wants: boolean): void {
    // Faca e granada usam o botao direito pra outra coisa (estocada, lancar curto).
    this.wantsAds = wants && !this.sprinting && !this.weapon.reloading && this.weapon.def.kind === 'gun';
    const rate = 1 / Math.max(this.weapon.def.adsTime, 0.01);
    this.adsAmount = clamp(
      this.adsAmount + (this.wantsAds ? rate : -rate) * dt, 0, 1,
    );
  }

  switchWeapon(id: WeaponId): boolean {
    if (id === this.currentWeaponId) return false;
    const w = this.weapons.get(id);
    if (!w || !w.available) return false;
    this.weapon.cancelReload();
    // Granada nao vira "arma anterior": voltar pra ela com Q depois de jogar a
    // ultima seria voltar pra uma mao vazia.
    if (!this.weapon.isGrenade) this.lastWeaponId = this.currentWeaponId;
    this.currentWeaponId = id;
    this.adsAmount = 0;
    this.events.onWeaponSwitch(id);
    return true;
  }

  /** Volta pra arma de antes (tecla Q). */
  switchToLast(): void {
    if (!this.switchWeapon(this.lastWeaponId)) this.switchToBest();
  }

  /** A melhor arma disponivel: primaria, senao secundaria, senao faca. */
  switchToBest(): void {
    for (const slot of [1, 2, 3] as const) {
      const id = WEAPON_ORDER.find((w) => WEAPON_DEFS[w].compSlot === slot && this.weapons.get(w)!.available);
      if (id) { if (id !== this.currentWeaponId) this.switchWeapon(id); return; }
    }
  }

  cycleWeapon(dir: number): void {
    const unlocked = WEAPON_ORDER.filter((id) => this.weapons.get(id)!.available);
    if (unlocked.length < 2) return;
    const i = unlocked.indexOf(this.currentWeaponId);
    const next = unlocked[(i + dir + unlocked.length * 2) % unlocked.length]!;
    this.switchWeapon(next);
  }

  takeDamage(amount: number, fromPosition: THREE.Vector3): void {
    if (!this.alive) return;

    let remaining = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, remaining * PLAYER.armorAbsorb);
      this.armor -= absorbed;
      remaining -= absorbed;
    }
    this.health -= remaining;
    this.timeSinceDamage = 0;

    const dir = fromPosition.clone().sub(this.eyePosition).normalize();
    this.events.onHurt(amount, dir);

    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.events.onDeath(amount, fromPosition);
    }
  }

  /**
   * Dano no competitivo: ja' vem calculado (regiao do corpo, colete, capacete)
   * por quem atirou. Aqui so' entram as consequencias — o freio de tomar tiro e
   * o pulo da mira, que e' o que faz trocar tiro levando bala ser desvantagem.
   */
  takeTacticalHit(health: number, armorLost: number, from: THREE.Vector3): void {
    if (!this.alive) return;
    const comColete = this.armor > 0;
    this.armor = Math.max(0, this.armor - armorLost);
    if (this.armor <= 0) this.helmet = false;
    this.health -= health;
    this.timeSinceDamage = 0;
    this.tagTimer = TACTICAL.tagTime;
    const punch = trancoDaMira(health, comColete);
    this.recoilPitchTarget += punch;
    this.recoilYawTarget += (Math.random() - 0.5) * punch;

    const dir = from.clone().sub(this.eyePosition).normalize();
    this.events.onHurt(health, dir);
    if (this.health <= 0) {
      this.health = 0;
      this.alive = false;
      this.events.onDeath(health, from);
    }
  }

  /** Altura do corpo agora (agachado e' mais baixo — a hitbox acompanha). */
  get bodyHeight(): number { return this.currentHeight; }

  heal(amount: number): number {
    const before = this.health;
    this.health = Math.min(this.maxHealth, this.health + amount);
    return this.health - before;
  }

  addArmor(amount: number): number {
    const before = this.armor;
    this.armor = Math.min(PLAYER.maxArmor, this.armor + amount);
    return this.armor - before;
  }

  /** Aplica uma melhoria e conta o acumulo dela. */
  takeUpgrade(upgrade: Upgrade): void {
    upgrade.apply(this.stats);
    this.upgradesTaken.set(upgrade.id, (this.upgradesTaken.get(upgrade.id) ?? 0) + 1);
    // Vida maxima maior nao serve de nada se a barra nao acompanhar na hora.
    if (upgrade.id === 'health') this.heal(30);
  }

  onResize(): void {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }
}

/** Radianos por segundo no extremo da tela. */
const EDGE_TURN_SPEED = 3.4;
/** Fracao central da tela onde o giro de borda nao age. */
const EDGE_DEADZONE = 0.72;
/** Sem mexer o mouse por esse tempo, o giro de borda para. */
const EDGE_IDLE_TIMEOUT = 0.9;

/**
 * Converte a posicao do ponteiro num eixo ([-1, 1]) na intensidade do giro.
 * Zero no miolo, subindo em curva quadratica ate' 1 na beirada — assim o
 * comeco do giro e' suave e o canto da tela vira de vez.
 */
function edgeRamp(n: number): number {
  const a = Math.abs(n);
  if (a <= EDGE_DEADZONE) return 0;
  const t = Math.min((a - EDGE_DEADZONE) / (1 - EDGE_DEADZONE), 1);
  return Math.sign(n) * t * t;
}
