/**
 * Friend Fighters — 60fps Fixed-Timestep 2D Rayman-Style Fighting Game Engine
 * Logical canvas: 1280x720. Zero external dependencies.
 * Reads ALL character stats live from fighter.char.stats for instant Balance Lab tuning.
 */

import { drawMapBackground, drawMapPlatforms } from './maps.js';
import { getStageImage } from './rig_loader.js';
import { drawFighter, drawProjectiles, drawParticles, drawEffects } from './renderer.js';
import { sfx } from './audio.js';

const CANVAS_W = 1280;
const CANVAS_H = 720;
const LEFT_WALL = 40;
const RIGHT_WALL = 1240;
const GRAVITY = 1760;
const MAX_GLIDE_FALL = 155;
const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.05;
const MAX_PARTICLES = 180;
const HUD_EMIT_INTERVAL = 0.05; // ~20Hz
const NET_SYNC_INTERVAL = 1 / 30; // ~30Hz
const RESPAWN_Y = 140;
const RESPAWN_INVULN_DURATION = 1.5;
const RESPAWN_DELAY_DURATION = 0.72;
const KEYCAP_LABELS = ['W', 'A', 'S', 'D', 'ESC', 'ALT', 'CTRL', 'F4', 'DEL', 'TAB', '⏎'];

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function defaultInput() {
  return { left: false, right: false, up: false, down: false, attack: false, sig: false };
}

function normalizeMode(rawMode) {
  if (rawMode === 'pvp') return 'local';
  if (rawMode === 'sandbox') return 'training';
  if (rawMode === 'cpu' || rawMode === 'local' || rawMode === 'online' || rawMode === 'training') {
    return rawMode;
  }
  return 'cpu';
}

function normalizeDifficulty(rawDiff) {
  if (rawDiff === 'easy' || rawDiff === 'normal' || rawDiff === 'hard') return rawDiff;
  return 'normal';
}

function inputsEqual(a, b) {
  return (
    a.left === b.left &&
    a.right === b.right &&
    a.up === b.up &&
    a.down === b.down &&
    a.attack === b.attack &&
    a.sig === b.sig
  );
}

export class GameEngine {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.canvas.width = CANVAS_W;
    this.canvas.height = CANVAS_H;

    this.mode = normalizeMode(options.mode || 'cpu'); // 'cpu' | 'local' | 'online' | 'training'
    this.maxStocks = clamp(Math.round(Number(options.stocks) || 3), 1, 9);
    this.cpuDifficulty = normalizeDifficulty(options.cpuDifficulty || 'normal');
    this.netRole = options.netRole === 'host' || options.netRole === 'guest' ? options.netRole : null;
    this.netClient = options.netClient || null;

    this.map = options.map || {
      id: 'default',
      name: 'Arena',
      groundY: 610,
      platforms: [],
      spawnP1: { x: 280, y: 500 },
      spawnP2: { x: 1000, y: 500 },
    };
    this.onHudUpdate = typeof options.onHudUpdate === 'function' ? options.onHudUpdate : null;
    this.onMatchEnd = typeof options.onMatchEnd === 'function' ? options.onMatchEnd : null;

    this.p1Char = options.p1Char;
    this.p2Char = options.p2Char;

    this.running = false;
    this.paused = false;
    this.rafId = null;
    this.lastTimestamp = 0;
    this.accumulator = 0;
    this.elapsedTime = 0;
    this.hudEmitTimer = 0;

    this.hitStopTimer = 0;
    this.shakeIntensity = 0;
    this.shakeTimer = 0;

    this.roundOver = false;
    this.winnerIndex = -1;
    this.koSlowMoTimer = 0;
    this.matchEndEmitted = false;

    this.stats = {
      p1DamageDealt: 0,
      p2DamageDealt: 0,
      p1KOs: 0,
      p2KOs: 0,
      duration: 0,
    };

    this.inputs = [defaultInput(), defaultInput()];
    this.projectiles = [];
    this.particles = [];
    this.effects = [];
    this.fighters = [];

    // Online sync state
    this._remoteInput = defaultInput();
    this._lastSentGuestInput = defaultInput();
    this._netSyncTimer = 0;
    this._netSfxQueue = [];
    this._netBurstQueue = [];
    this._guestTargets = [null, null];
    this._unsubNet = null;

    // AI state for CPU mode
    this.ai = {
      thinkTimer: 0,
      desiredInput: defaultInput(),
      strafeDir: 0,
      jumpCooldown: 0,
      soccerHoldTimer: 0,
      beamHoldTimer: 0,
      pauseTimer: 0,
    };

    this._bindNetClient();
    this.resetRound();
    this._loop = this._loop.bind(this);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  start() {
    if (this.running) return;
    this._bindNetClient();
    this.running = true;
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame(this._loop);
  }

  stop() {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this._unbindNetClient();
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (!this.paused) {
      this.lastTimestamp = performance.now();
    }
    this._emitHud(true);
  }

  setDifficulty(difficulty) {
    this.cpuDifficulty = normalizeDifficulty(difficulty);
  }

  setLocalInput(inputState) {
    const idx = this.mode === 'online' && this.netRole === 'guest' ? 1 : 0;
    this.setInput(idx, inputState);
  }

  setInput(playerIndex, inputState) {
    if (playerIndex !== 0 && playerIndex !== 1) return;
    const dst = this.inputs[playerIndex];
    dst.left = Boolean(inputState.left);
    dst.right = Boolean(inputState.right);
    dst.up = Boolean(inputState.up);
    dst.down = Boolean(inputState.down);
    dst.attack = Boolean(inputState.attack);
    dst.sig = Boolean(inputState.sig);

    // Guest sends local P2 input immediately on change for minimal latency
    if (this.mode === 'online' && this.netRole === 'guest' && playerIndex === 1 && this.netClient) {
      if (!inputsEqual(dst, this._lastSentGuestInput)) {
        this._sendGuestInput(dst);
      }
    }
  }

  updateCharacters(p1Char, p2Char) {
    if (p1Char) this.p1Char = p1Char;
    if (p2Char) this.p2Char = p2Char;
    const chars = [this.p1Char, this.p2Char];
    for (let i = 0; i < 2; i++) {
      const f = this.fighters[i];
      const c = chars[i];
      if (!f || !c) continue;
      const oldMaxHp = f.maxHp || 100;
      const newMaxHp = c.stats.maxHp || 100;
      const hpRatio = oldMaxHp > 0 ? f.hp / oldMaxHp : 1;

      f.char = c;
      f.id = c.id;
      f.maxHp = newMaxHp;
      f.hp = clamp(hpRatio * newMaxHp, 0, newMaxHp);

      if (c.stats.basicAmmo) {
        f.maxAmmo = c.stats.basicAmmo;
        f.ammo = Math.min(f.ammo, f.maxAmmo);
      } else {
        f.maxAmmo = 0;
        f.ammo = 0;
      }
    }
    this._emitHud(true);
  }

  resetRound() {
    this.projectiles.length = 0;
    this.particles.length = 0;
    this.effects.length = 0;
    this.hitStopTimer = 0;
    this.shakeIntensity = 0;
    this.shakeTimer = 0;
    this.roundOver = false;
    this.winnerIndex = -1;
    this.koSlowMoTimer = 0;
    this.matchEndEmitted = false;
    this.elapsedTime = 0;
    this.hudEmitTimer = 0;
    this._netSyncTimer = 0;
    this._netSfxQueue.length = 0;
    this._netBurstQueue.length = 0;
    this._guestTargets = [null, null];

    this.stats = {
      p1DamageDealt: 0,
      p2DamageDealt: 0,
      p1KOs: 0,
      p2KOs: 0,
      duration: 0,
    };

    const groundY = this.map?.groundY ?? 610;
    const sp1 = this.map?.spawnP1 || { x: 280, y: groundY };
    const sp2 = this.map?.spawnP2 || { x: 1000, y: groundY };

    this.fighters = [
      this._createFighter(this.p1Char, 0, sp1.x, Math.min(sp1.y, groundY), 1),
      this._createFighter(this.p2Char, 1, sp2.x, Math.min(sp2.y, groundY), -1),
    ];

    this.ai.thinkTimer = 0;
    this.ai.desiredInput = defaultInput();
    this.ai.soccerHoldTimer = 0;
    this.ai.beamHoldTimer = 0;
    this.ai.pauseTimer = 0;

    if (this.mode === 'online' && this.netRole === 'host' && this.netClient) {
      this._sendHostSnapshot();
    }

    this._emitHud(true);
  }

  // ---------------------------------------------------------------------------
  // Fighter Factory
  // ---------------------------------------------------------------------------

  _createFighter(char, playerIndex, x, y, facing) {
    const stats = char?.stats || {};
    const maxHp = stats.maxHp || 100;
    const maxAmmo = stats.basicAmmo || 0;
    return {
      id: char?.id || 'sherif',
      char,
      playerIndex,
      x,
      y,
      vx: 0,
      vy: 0,
      facing,
      onGround: false,

      hp: maxHp,
      maxHp,
      stocks: this.maxStocks,
      maxStocks: this.maxStocks,

      state: 'idle',
      stateTimer: 0,
      attackTimer: 0,
      attackDuration: 0.2,
      sigTimer: 0,
      sigDuration: 0.3,
      chargeRatio: 0,
      isHoldingBasic: false,

      hitFlash: 0,
      stunTimer: 0,
      stunSource: null,
      slowTimer: 0,
      slowSource: null,
      slowFactor: 1,
      dismissTimer: 0,

      squashX: 1,
      squashY: 1,
      dashTrail: [],
      comboStep: 0,
      comboResetTimer: 0,

      // Internal physics & combat state
      jumpsLeft: 2,
      dropThroughTimer: 0,
      basicCooldownTimer: 0,
      sigCooldownTimer: 0,
      ammo: maxAmmo,
      maxAmmo,
      reloadTimer: 0,
      holdTimer: 0,
      holdOverheatTimer: 0,
      holdTickTimer: 0,

      isChargingSoccer: false,
      soccerChargeTime: 0,

      sigPhase: 'none',
      sigPhaseTimer: 0,
      sigHitDone: false,
      sigDir: facing,
      invulnTimer: 0,
      respawnInvulnTimer: 0,
      respawnDelayTimer: 0,
      hurtStunTimer: 0,
      dashTrailTick: 0,

      hypnosisTickTimer: 0,
      hypnosisDamage: 4,
      lastDamagedTime: 0,

      prevUp: false,
      prevDown: false,
      prevAttack: false,
      prevSig: false,
    };
  }

  // ---------------------------------------------------------------------------
  // Online Multiplayer Sync (Host Authoritative + Guest Interpolation)
  // ---------------------------------------------------------------------------

  _bindNetClient() {
    if (this._unsubNet || this.mode !== 'online' || !this.netClient || typeof this.netClient.on !== 'function') {
      return;
    }
    this._unsubNet = this.netClient.on('message', (msg) => this._onNetMessage(msg));
  }

  _unbindNetClient() {
    if (typeof this._unsubNet === 'function') {
      this._unsubNet();
      this._unsubNet = null;
    }
  }

  _onNetMessage(msg) {
    if (!msg || typeof msg.type !== 'string') return;
    if (this.mode !== 'online') return;

    if (this.netRole === 'host' && msg.type === 'input') {
      const p = msg.payload || {};
      this._remoteInput.left = Boolean(p.left);
      this._remoteInput.right = Boolean(p.right);
      this._remoteInput.up = Boolean(p.up);
      this._remoteInput.down = Boolean(p.down);
      this._remoteInput.attack = Boolean(p.attack);
      this._remoteInput.sig = Boolean(p.sig);
      return;
    }

    if (this.netRole === 'guest' && msg.type === 'state') {
      this.applyStateSnapshot(msg.payload);
    }
  }

  _sendGuestInput(inp) {
    if (!this.netClient || this.mode !== 'online' || this.netRole !== 'guest') return;
    const snap = {
      left: Boolean(inp.left),
      right: Boolean(inp.right),
      up: Boolean(inp.up),
      down: Boolean(inp.down),
      attack: Boolean(inp.attack),
      sig: Boolean(inp.sig),
    };
    this._lastSentGuestInput = snap;
    this.netClient.send('input', snap);
  }

  _sendHostSnapshot() {
    if (!this.netClient || this.mode !== 'online' || this.netRole !== 'host') return;
    this.netClient.send('state', this.serializeState());
  }

  _playSfx(name) {
    sfx.play(name);
    if (this.mode === 'online' && this.netRole === 'host' && this._netSfxQueue.length < 10) {
      this._netSfxQueue.push(name);
    }
  }

  serializeState() {
    const r1 = (n) => Math.round(n * 10) / 10;
    const r2 = (n) => Math.round(n * 100) / 100;

    const fighters = this.fighters.map((f) => ({
      x: r1(f.x),
      y: r1(f.y),
      vx: r1(f.vx),
      vy: r1(f.vy),
      facing: f.facing,
      onGround: f.onGround,
      hp: r1(f.hp),
      maxHp: f.maxHp,
      stocks: f.stocks,
      maxStocks: f.maxStocks,
      state: f.state,
      stateTimer: r2(f.stateTimer),
      attackTimer: r2(f.attackTimer),
      attackDuration: r2(f.attackDuration),
      sigTimer: r2(f.sigTimer),
      sigDuration: r2(f.sigDuration),
      sigPhase: f.sigPhase,
      sigPhaseTimer: r2(f.sigPhaseTimer),
      sigDir: f.sigDir,
      chargeRatio: r2(f.chargeRatio),
      isHoldingBasic: f.isHoldingBasic,
      isChargingSoccer: f.isChargingSoccer,
      hitFlash: r2(f.hitFlash),
      stunTimer: r2(f.stunTimer),
      stunSource: f.stunSource,
      slowTimer: r2(f.slowTimer),
      slowSource: f.slowSource,
      slowFactor: r2(f.slowFactor),
      dismissTimer: r2(f.dismissTimer),
      invulnTimer: r2(f.invulnTimer),
      respawnInvulnTimer: r2(f.respawnInvulnTimer),
      respawnDelayTimer: r2(f.respawnDelayTimer),
      squashX: r2(f.squashX),
      squashY: r2(f.squashY),
      comboStep: f.comboStep,
      basicCooldownTimer: r2(f.basicCooldownTimer),
      sigCooldownTimer: r2(f.sigCooldownTimer),
      ammo: f.ammo,
      maxAmmo: f.maxAmmo,
      reloadTimer: r2(f.reloadTimer),
      holdTimer: r2(f.holdTimer),
      holdOverheatTimer: r2(f.holdOverheatTimer),
      dashTrail: f.dashTrail.map((d) => ({
        x: r1(d.x),
        y: r1(d.y),
        alpha: r2(d.alpha),
        facing: d.facing,
        state: d.state,
        vx: r1(d.vx || 0),
        vy: r1(d.vy || 0),
      })),
    }));

    const projectiles = this.projectiles.map((p) => ({
      type: p.type,
      x: r1(p.x),
      y: r1(p.y),
      vx: r1(p.vx),
      vy: r1(p.vy),
      radius: p.radius,
      ownerIndex: p.ownerIndex,
      facing: p.facing,
      rotation: r2(p.rotation || 0),
      chargeRatio: p.chargeRatio ? r2(p.chargeRatio) : 0,
      color: p.color,
      life: r2(p.life),
      maxLife: r2(p.maxLife),
    }));

    const effects = this.effects.map((e) => ({
      type: e.type,
      x: r1(e.x),
      y: r1(e.y),
      endX: e.endX !== undefined ? r1(e.endX) : undefined,
      endY: e.endY !== undefined ? r1(e.endY) : undefined,
      targetX: e.targetX !== undefined ? r1(e.targetX) : undefined,
      targetY: e.targetY !== undefined ? r1(e.targetY) : undefined,
      facing: e.facing,
      range: e.range,
      radius: e.radius,
      maxRadius: e.maxRadius,
      width: e.width,
      rotation: e.rotation !== undefined ? r2(e.rotation) : undefined,
      label: e.label,
      duration: r2(e.duration || 0.3),
      life: r2(e.life),
      age: r2(e.age),
      progress: r2(e.progress),
      ownerIndex: e.ownerIndex,
      color: e.color,
      secondaryColor: e.secondaryColor,
    }));

    const fx = this._netSfxQueue.splice(0, this._netSfxQueue.length);
    const bp = this._netBurstQueue.splice(0, this._netBurstQueue.length);

    return {
      t: Math.round(this.elapsedTime * 1000) / 1000,
      hs: r2(this.hitStopTimer),
      si: r1(this.shakeIntensity),
      st: r2(this.shakeTimer),
      ro: this.roundOver,
      wi: this.winnerIndex,
      ks: r2(this.koSlowMoTimer),
      me: this.matchEndEmitted,
      stz: {
        p1DamageDealt: Math.round(this.stats.p1DamageDealt),
        p2DamageDealt: Math.round(this.stats.p2DamageDealt),
        p1KOs: this.stats.p1KOs,
        p2KOs: this.stats.p2KOs,
      },
      f: fighters,
      p: projectiles,
      e: effects,
      fx,
      bp,
    };
  }

  applyStateSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;

    if (typeof snap.t === 'number') this.elapsedTime = snap.t;
    if (typeof snap.hs === 'number') this.hitStopTimer = snap.hs;
    if (typeof snap.si === 'number') this.shakeIntensity = snap.si;
    if (typeof snap.st === 'number') this.shakeTimer = snap.st;
    if (typeof snap.ro === 'boolean') this.roundOver = snap.ro;
    if (typeof snap.wi === 'number') this.winnerIndex = snap.wi;
    if (typeof snap.ks === 'number') this.koSlowMoTimer = snap.ks;

    if (snap.stz) {
      this.stats.p1DamageDealt = snap.stz.p1DamageDealt || 0;
      this.stats.p2DamageDealt = snap.stz.p2DamageDealt || 0;
      this.stats.p1KOs = snap.stz.p1KOs || 0;
      this.stats.p2KOs = snap.stz.p2KOs || 0;
      this.stats.duration = this.elapsedTime;
    }

    if (Array.isArray(snap.f)) {
      for (let i = 0; i < Math.min(2, snap.f.length); i++) {
        const sf = snap.f[i];
        const f = this.fighters[i];
        if (!sf || !f) continue;

        // Smooth interpolation target (snap immediately on large jumps like respawn)
        const dist = Math.hypot(sf.x - f.x, sf.y - f.y);
        if (dist > 170 || !this._guestTargets[i]) {
          f.x = sf.x;
          f.y = sf.y;
        }
        this._guestTargets[i] = { x: sf.x, y: sf.y, vx: sf.vx, vy: sf.vy };

        f.vx = sf.vx;
        f.vy = sf.vy;
        f.facing = sf.facing;
        f.onGround = sf.onGround;
        f.hp = sf.hp;
        f.maxHp = sf.maxHp;
        f.stocks = sf.stocks;
        f.maxStocks = sf.maxStocks;
        f.state = sf.state;
        f.stateTimer = sf.stateTimer;
        f.attackTimer = sf.attackTimer;
        f.attackDuration = sf.attackDuration;
        f.sigTimer = sf.sigTimer;
        f.sigDuration = sf.sigDuration;
        f.sigPhase = sf.sigPhase;
        f.sigPhaseTimer = sf.sigPhaseTimer;
        f.sigDir = sf.sigDir;
        f.chargeRatio = sf.chargeRatio;
        f.isHoldingBasic = sf.isHoldingBasic;
        f.isChargingSoccer = sf.isChargingSoccer;
        f.hitFlash = sf.hitFlash;
        f.stunTimer = sf.stunTimer;
        f.stunSource = sf.stunSource;
        f.slowTimer = sf.slowTimer;
        f.slowSource = sf.slowSource;
        f.slowFactor = sf.slowFactor;
        f.dismissTimer = sf.dismissTimer;
        f.invulnTimer = sf.invulnTimer;
        f.respawnInvulnTimer = sf.respawnInvulnTimer;
        f.respawnDelayTimer = sf.respawnDelayTimer;
        f.squashX = sf.squashX;
        f.squashY = sf.squashY;
        f.comboStep = sf.comboStep || 0;
        f.basicCooldownTimer = sf.basicCooldownTimer;
        f.sigCooldownTimer = sf.sigCooldownTimer;
        f.ammo = sf.ammo;
        f.maxAmmo = sf.maxAmmo;
        f.reloadTimer = sf.reloadTimer;
        f.holdTimer = sf.holdTimer;
        f.holdOverheatTimer = sf.holdOverheatTimer;
        if (Array.isArray(sf.dashTrail)) {
          f.dashTrail = sf.dashTrail.map((d) => ({ ...d }));
        }
      }
    }

    if (Array.isArray(snap.p)) {
      this.projectiles = snap.p.map((p) => ({ ...p, trail: [] }));
    }

    if (Array.isArray(snap.e)) {
      this.effects = snap.e.map((e) => ({ ...e, maxLife: e.duration || 0.3 }));
    }

    if (Array.isArray(snap.fx)) {
      for (let i = 0; i < snap.fx.length; i++) {
        sfx.play(snap.fx[i]);
      }
    }

    if (Array.isArray(snap.bp)) {
      for (let i = 0; i < snap.bp.length; i++) {
        const b = snap.bp[i];
        if (Array.isArray(b) && b.length >= 7) {
          this._spawnParticlesLocal(b[0], b[1], b[2], b[3], b[4], b[5], b[6]);
        }
      }
    }

    if (snap.me && this.roundOver && !this.matchEndEmitted) {
      this._emitMatchEnd();
    }

    this._emitHud(true);
  }

  _stepGuest(dt) {
    this.elapsedTime += dt;

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) this.shakeIntensity = 0;
    }

    // 30Hz input heartbeat to Host so inputs stay strictly synchronized
    this._netSyncTimer += dt;
    if (this._netSyncTimer >= NET_SYNC_INTERVAL) {
      this._netSyncTimer = 0;
      this._sendGuestInput(this.inputs[1]);
    }

    // Smooth visual interpolation between 30Hz authoritative snapshots
    const alpha = Math.min(1, dt * 24);
    for (let i = 0; i < this.fighters.length; i++) {
      const f = this.fighters[i];
      const tgt = this._guestTargets[i];
      if (tgt) {
        tgt.x += tgt.vx * dt * 0.35;
        tgt.y += tgt.vy * dt * 0.35;
        f.x = lerp(f.x, tgt.x, alpha);
        f.y = lerp(f.y, tgt.y, alpha);
      }
      f.stateTimer += dt;
      f.hitFlash = Math.max(0, f.hitFlash - dt * 5.5);
      f.squashX = lerp(f.squashX, 1, Math.min(1, dt * 14));
      f.squashY = lerp(f.squashY, 1, Math.min(1, dt * 14));
      for (let j = f.dashTrail.length - 1; j >= 0; j--) {
        f.dashTrail[j].alpha -= dt * 4.2;
        if (f.dashTrail[j].alpha <= 0) f.dashTrail.splice(j, 1);
      }
    }

    // Smoothly advance projectile visuals & local particles between snapshots
    for (let i = 0; i < this.projectiles.length; i++) {
      const p = this.projectiles[i];
      p.x += (p.vx || 0) * dt;
      p.y += (p.vy || 0) * dt;
    }
    this._updateParticles(dt);

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= HUD_EMIT_INTERVAL) {
      this.hudEmitTimer = 0;
      this._emitHud(false);
    }
  }

  _emitMatchEnd() {
    if (this.matchEndEmitted) return;
    this.matchEndEmitted = true;
    this.stats.duration = Math.round(this.elapsedTime * 10) / 10;

    if (this.mode === 'online' && this.netRole === 'host' && this.netClient) {
      this._sendHostSnapshot();
    }

    if (this.onMatchEnd) {
      const winner = this.fighters[this.winnerIndex];
      const loser = this.fighters[1 - this.winnerIndex];
      this.onMatchEnd({
        winnerIndex: this.winnerIndex,
        p1Stocks: this.fighters[0]?.stocks ?? 0,
        p2Stocks: this.fighters[1]?.stocks ?? 0,
        stats: {
          p1DamageDealt: Math.round(this.stats.p1DamageDealt),
          p2DamageDealt: Math.round(this.stats.p2DamageDealt),
          p1KOs: this.stats.p1KOs,
          p2KOs: this.stats.p2KOs,
          duration: this.stats.duration,
        },
        winnerId: winner?.id,
        winnerChar: winner?.char,
        winner: winner?.char,
        loser: loser?.char,
        mode: this.mode,
        duration: this.elapsedTime,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Main Loop (Fixed Timestep)
  // ---------------------------------------------------------------------------

  _loop(timestamp) {
    if (!this.running) return;
    const rawDt = Math.min((timestamp - this.lastTimestamp) / 1000, MAX_FRAME_DT);
    this.lastTimestamp = timestamp;

    if (!this.paused) {
      const timeScale = this.koSlowMoTimer > 0 ? 0.35 : 1.0;
      this.accumulator += rawDt * timeScale;
      while (this.accumulator >= FIXED_DT) {
        this._step(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
    }

    this._render();
    this.rafId = requestAnimationFrame(this._loop);
  }

  _step(dt) {
    // Online Guest delegates simulation authority to Host
    if (this.mode === 'online' && this.netRole === 'guest') {
      this._stepGuest(dt);
      return;
    }

    this.elapsedTime += dt;

    if (this.koSlowMoTimer > 0) {
      this.koSlowMoTimer = Math.max(0, this.koSlowMoTimer - dt);
      if (this.koSlowMoTimer === 0 && this.roundOver && !this.matchEndEmitted) {
        this._emitMatchEnd();
      }
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) this.shakeIntensity = 0;
    }

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      this._updateParticles(dt * 0.25);
      this._updateEffects(dt * 0.25);
      if (this.mode === 'online' && this.netRole === 'host') {
        this._netSyncTimer += dt;
        if (this._netSyncTimer >= NET_SYNC_INTERVAL) {
          this._netSyncTimer = 0;
          this._sendHostSnapshot();
        }
      }
      return;
    }

    // Update P2 input source: CPU AI, Training dummy, or Online Remote Guest
    if (this.mode === 'cpu') {
      this._updateCpuAI(dt);
    } else if (this.mode === 'training') {
      this._updateSandboxDummy(dt);
    } else if (this.mode === 'online' && this.netRole === 'host') {
      this.inputs[1].left = this._remoteInput.left;
      this.inputs[1].right = this._remoteInput.right;
      this.inputs[1].up = this._remoteInput.up;
      this.inputs[1].down = this._remoteInput.down;
      this.inputs[1].attack = this._remoteInput.attack;
      this.inputs[1].sig = this._remoteInput.sig;
    }

    // Update both fighters
    for (let i = 0; i < 2; i++) {
      this._updateFighter(this.fighters[i], this.fighters[1 - i], this.inputs[i], dt);
    }

    // Soft fighter-vs-fighter push separation (skip if either is dismissed/KO)
    this._separateFighters(dt);

    // Update projectiles, effects, particles
    this._updateProjectiles(dt);
    this._updateEffects(dt);
    this._updateParticles(dt);

    // Broadcast authoritative snapshot at ~30Hz in online host mode
    if (this.mode === 'online' && this.netRole === 'host' && this.netClient) {
      this._netSyncTimer += dt;
      if (this._netSyncTimer >= NET_SYNC_INTERVAL) {
        this._netSyncTimer = 0;
        this._sendHostSnapshot();
      }
    }

    // Emit HUD snapshot ~20x/sec
    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= HUD_EMIT_INTERVAL) {
      this.hudEmitTimer = 0;
      this._emitHud(false);
    }
  }

  // ---------------------------------------------------------------------------
  // Fighter Update & Physics
  // ---------------------------------------------------------------------------

  _updateFighter(f, opp, input, dt) {
    const stats = f.char.stats;
    const groundY = this.map?.groundY ?? 610;
    const width = stats.width || 46;
    const height = stats.height || 88;
    const halfW = width * 0.5;

    // Live sync maxHp in case Balance Lab modified stats in place
    if (stats.maxHp && stats.maxHp !== f.maxHp) {
      const ratio = f.maxHp > 0 ? f.hp / f.maxHp : 1;
      f.maxHp = stats.maxHp;
      f.hp = clamp(ratio * f.maxHp, 0, f.maxHp);
    }
    if (stats.basicAmmo && stats.basicAmmo !== f.maxAmmo) {
      f.maxAmmo = stats.basicAmmo;
      f.ammo = Math.min(f.ammo, f.maxAmmo);
    }

    // Decay timers
    f.stateTimer += dt;
    f.hitFlash = Math.max(0, f.hitFlash - dt * 5.5);
    f.squashX = lerp(f.squashX, 1, Math.min(1, dt * 14));
    f.squashY = lerp(f.squashY, 1, Math.min(1, dt * 14));
    if (f.dropThroughTimer > 0) f.dropThroughTimer = Math.max(0, f.dropThroughTimer - dt);
    if (f.basicCooldownTimer > 0) f.basicCooldownTimer = Math.max(0, f.basicCooldownTimer - dt);
    if (f.sigCooldownTimer > 0) f.sigCooldownTimer = Math.max(0, f.sigCooldownTimer - dt);
    if (f.invulnTimer > 0) f.invulnTimer = Math.max(0, f.invulnTimer - dt);
    if (f.respawnInvulnTimer > 0) f.respawnInvulnTimer = Math.max(0, f.respawnInvulnTimer - dt);
    if (f.hurtStunTimer > 0) f.hurtStunTimer = Math.max(0, f.hurtStunTimer - dt);
    if (f.attackTimer > 0) f.attackTimer = Math.max(0, f.attackTimer - dt);
    if (f.sigTimer > 0) f.sigTimer = Math.max(0, f.sigTimer - dt);
    if (f.dismissTimer > 0) f.dismissTimer = Math.max(0, f.dismissTimer - dt);
    if (f.comboResetTimer > 0) {
      f.comboResetTimer = Math.max(0, f.comboResetTimer - dt);
      if (f.comboResetTimer === 0) f.comboStep = 0;
    }

    // Fade dash trail
    for (let i = f.dashTrail.length - 1; i >= 0; i--) {
      f.dashTrail[i].alpha -= dt * 4.2;
      if (f.dashTrail[i].alpha <= 0) {
        f.dashTrail.splice(i, 1);
      }
    }

    // Reload timer (Kadieb & Helal)
    if (f.reloadTimer > 0) {
      f.reloadTimer = Math.max(0, f.reloadTimer - dt);
      if (f.reloadTimer === 0 && f.maxAmmo > 0) {
        f.ammo = f.maxAmmo;
      }
    }

    // Overheat timer (Ayah & Mariam)
    if (f.holdOverheatTimer > 0) {
      f.holdOverheatTimer = Math.max(0, f.holdOverheatTimer - dt);
      if (f.holdOverheatTimer === 0) {
        f.holdTimer = 0;
      }
    }

    // Stun timer
    if (f.stunTimer > 0) {
      f.stunTimer = Math.max(0, f.stunTimer - dt);
      if (f.stunTimer === 0) {
        f.stunSource = null;
      }
    }

    // Slow timer & Hypnosis DoT
    if (f.slowTimer > 0) {
      f.slowTimer = Math.max(0, f.slowTimer - dt);
      if (f.slowSource === 'hypnosis' && f.hp > 0 && !this.roundOver) {
        f.hypnosisTickTimer -= dt;
        if (f.hypnosisTickTimer <= 0) {
          f.hypnosisTickTimer = 0.45;
          this._applyDamage(opp, f, f.hypnosisDamage, 0, 0, { chip: true, noHitStop: true });
        }
      }
      if (f.slowTimer === 0) {
        f.slowSource = null;
        f.slowFactor = 1;
      }
    }

    // KO state physics (and stock respawn countdown if stocks remain)
    if (f.state === 'ko') {
      f.vy += GRAVITY * dt;
      f.vx *= Math.pow(0.08, dt);
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.y >= groundY) {
        f.y = groundY;
        f.vy = 0;
        f.onGround = true;
      }
      f.x = clamp(f.x, LEFT_WALL + halfW, RIGHT_WALL - halfW);
      f.isHoldingBasic = false;
      f.chargeRatio = 0;

      if (!this.roundOver && f.stocks > 0 && f.respawnDelayTimer > 0) {
        f.respawnDelayTimer = Math.max(0, f.respawnDelayTimer - dt);
        if (f.respawnDelayTimer === 0) {
          this._respawnFighter(f, opp);
        }
      }
      return;
    }

    // Edge detection
    const upPressed = input.up && !f.prevUp;
    const downPressed = input.down && !f.prevDown;
    const attackPressed = input.attack && !f.prevAttack;
    const attackReleased = !input.attack && f.prevAttack;
    const sigPressed = input.sig && !f.prevSig;

    f.prevUp = input.up;
    f.prevDown = input.down;
    f.prevAttack = input.attack;
    f.prevSig = input.sig;

    const canAct = !this.roundOver && f.stunTimer <= 0 && f.hurtStunTimer <= 0;

    // Handle active multi-phase signature states first
    const sigLocked = this._updateActiveSignature(f, opp, input, dt);

    if (canAct && !sigLocked) {
      // Trigger Signature Ability
      if (sigPressed && f.sigCooldownTimer <= 0) {
        this._startSignature(f, opp, input);
      }

      // Basic Attack (handle holdable, chargeable, and tap attacks)
      this._handleBasicAttack(f, opp, input, attackPressed, attackReleased, dt);
    } else {
      // Cancel hold/charge if stunned or locked
      if (!canAct) {
        f.isHoldingBasic = false;
        f.isChargingSoccer = false;
        f.soccerChargeTime = 0;
        f.chargeRatio = 0;
      }
    }

    // Horizontal Movement (skip during dash/slide/air_hover)
    const inDashOrSlide = f.sigPhase === 'dash' || f.sigPhase === 'slide' || f.sigPhase === 'air_hover';
    if (!inDashOrSlide) {
      let moveDir = 0;
      if (canAct) {
        if (input.left) moveDir -= 1;
        if (input.right) moveDir += 1;
      }

      if (moveDir !== 0 && f.sigPhase !== 'dunk_down' && f.sigPhase !== 'slam_down') {
        f.facing = moveDir;
      }

      let targetSpeed = stats.moveSpeed || 330;
      if (f.slowTimer > 0) {
        targetSpeed *= f.slowFactor;
      }
      if (f.dismissTimer > 0) {
        targetSpeed *= stats.sigSpeedBoost || 1.15;
      }
      if (f.isHoldingBasic) {
        targetSpeed *= 0.65;
      }
      if (f.isChargingSoccer) {
        targetSpeed *= 0.72;
      }

      const accel = f.onGround ? 2600 : 1650;
      const decel = f.onGround ? 2400 : 620;

      if (moveDir !== 0 && f.hurtStunTimer <= 0 && f.stunTimer <= 0) {
        const desiredVx = moveDir * targetSpeed;
        const delta = desiredVx - f.vx;
        const step = Math.sign(delta) * Math.min(Math.abs(delta), accel * dt);
        f.vx += step;
      } else {
        const damp = Math.min(Math.abs(f.vx), decel * dt);
        f.vx -= Math.sign(f.vx) * damp;
      }
    }

    // Jump, Double-Jump, Drop-Through, Rayman Hover/Glide
    if (canAct && !inDashOrSlide && f.sigPhase === 'none') {
      // Drop through one-way platform
      if (downPressed && f.onGround && f.y < groundY - 4) {
        f.dropThroughTimer = 0.24;
        f.onGround = false;
        f.y += 4;
        f.vy = Math.max(f.vy, 90);
      } else if (upPressed) {
        const jumpVel = (stats.jumpVelocity || 650) * (f.slowTimer > 0 ? Math.max(0.35, f.slowFactor + 0.3) : 1);
        if (f.onGround) {
          f.vy = -jumpVel;
          f.onGround = false;
          f.jumpsLeft = 1;
          f.squashX = 0.82;
          f.squashY = 1.22;
          this._playSfx('jump');
          this._spawnParticles(f.x, f.y, 6, '#e2e8f0', 110, 0.28, 4);
        } else if (f.jumpsLeft > 0) {
          f.vy = -jumpVel * 0.9;
          f.jumpsLeft = 0;
          f.squashX = 0.84;
          f.squashY = 1.18;
          this._playSfx('jump');
          this._spawnParticles(f.x, f.y, 8, f.char.visual?.accentColor || '#38bdf8', 140, 0.3, 4);
        }
      }
    }

    // Gravity + Rayman hover/glide when holding Up while falling
    if (f.sigPhase !== 'dash' && f.sigPhase !== 'air_hover') {
      const isGliding = !f.onGround && f.vy > 0 && input.up && canAct && f.sigPhase === 'none';
      if (isGliding) {
        f.vy += GRAVITY * 0.24 * dt;
        if (f.vy > MAX_GLIDE_FALL) {
          f.vy = lerp(f.vy, MAX_GLIDE_FALL, Math.min(1, dt * 12));
        }
      } else {
        f.vy += GRAVITY * dt;
      }
    }

    // Integrate Position
    const prevY = f.y;
    f.x += f.vx * dt;
    f.y += f.vy * dt;

    // Side Wall Clamping
    if (f.x < LEFT_WALL + halfW) {
      f.x = LEFT_WALL + halfW;
      if (f.vx < 0) f.vx = 0;
    } else if (f.x > RIGHT_WALL - halfW) {
      f.x = RIGHT_WALL - halfW;
      if (f.vx > 0) f.vx = 0;
    }

    // Ceiling soft clamp
    if (f.y - height < 16) {
      f.y = 16 + height;
      if (f.vy < 0) f.vy = 0;
    }

    // Platform & Ground Collision
    const wasOnGround = f.onGround;
    f.onGround = false;

    const platforms = this.map?.platforms || [];
    const allowPlatformLand = f.dropThroughTimer <= 0 && !input.down;
    if (f.vy >= 0 && allowPlatformLand) {
      for (let i = 0; i < platforms.length; i++) {
        const p = platforms[i];
        const withinX = f.x + halfW * 0.65 > p.x && f.x - halfW * 0.65 < p.x + p.w;
        if (withinX && prevY <= p.y + 10 && f.y >= p.y) {
          f.y = p.y;
          f.vy = 0;
          f.onGround = true;
          f.jumpsLeft = 2;
          break;
        }
      }
    }

    // Solid Ground Collision
    if (f.y >= groundY) {
      f.y = groundY;
      f.vy = 0;
      f.onGround = true;
      f.jumpsLeft = 2;
    }

    // Landing Squash & Slam Impact
    if (f.onGround && !wasOnGround) {
      f.squashX = 1.18;
      f.squashY = 0.84;
      if (f.sigPhase === 'slam_down') {
        this._finishGroundPound(f, opp);
      } else if (f.sigPhase === 'dunk_down') {
        this._finishBasketballDunk(f, opp);
      } else {
        this._spawnParticles(f.x, f.y, 4, '#cbd5e1', 80, 0.22, 3);
      }
    }

    // Determine Visual Animation State
    this._updateFighterState(f);
  }

  _updateFighterState(f) {
    if (f.state === 'ko') return;
    let nextState = 'idle';
    if (f.hurtStunTimer > 0 || f.stunTimer > 0) {
      nextState = 'hit';
    } else if (f.sigPhase !== 'none' || f.sigTimer > 0) {
      nextState = 'sig';
    } else if (f.attackTimer > 0 || f.isHoldingBasic || f.isChargingSoccer) {
      nextState = 'attack';
    } else if (!f.onGround) {
      nextState = f.vy < 0 ? 'jump' : 'fall';
    } else if (Math.abs(f.vx) > 25) {
      nextState = 'run';
    }

    if (nextState !== f.state) {
      f.state = nextState;
      f.stateTimer = 0;
    }
  }

  _separateFighters(dt) {
    const f1 = this.fighters[0];
    const f2 = this.fighters[1];
    if (!f1 || !f2) return;
    if (f1.state === 'ko' || f2.state === 'ko') return;
    if (f1.dismissTimer > 0 || f2.dismissTimer > 0) return; // Reyna Dismiss is intangible!
    if (f1.sigPhase === 'dash' || f2.sigPhase === 'dash') return;

    const h1 = f1.char.stats.height || 88;
    const h2 = f2.char.stats.height || 88;
    const yOverlap = f1.y > f2.y - h2 && f2.y > f1.y - h1;
    if (!yOverlap) return;

    const minDist = ((f1.char.stats.width || 46) + (f2.char.stats.width || 46)) * 0.45;
    const dx = f2.x - f1.x;
    const absDx = Math.abs(dx);
    if (absDx < minDist) {
      const pushDir = dx === 0 ? (f1.playerIndex === 0 ? 1 : -1) : Math.sign(dx);
      const overlap = (minDist - absDx) * 0.5;
      const push = Math.min(overlap, 240 * dt);
      f1.x = clamp(f1.x - pushDir * push, LEFT_WALL + 24, RIGHT_WALL - 24);
      f2.x = clamp(f2.x + pushDir * push, LEFT_WALL + 24, RIGHT_WALL - 24);
    }
  }

  // ---------------------------------------------------------------------------
  // Basic Attacks (All 10 Characters)
  // ---------------------------------------------------------------------------

  _handleBasicAttack(f, opp, input, attackPressed, attackReleased, dt) {
    const basicType = f.char.basicType;
    const stats = f.char.stats;

    // 1. Hasan: Chargeable Soccer Kick
    if (basicType === 'soccer_charge') {
      const maxCharge = stats.basicChargeTime || 1.0;
      if (input.attack && f.basicCooldownTimer <= 0) {
        f.isChargingSoccer = true;
        f.soccerChargeTime = Math.min(maxCharge, f.soccerChargeTime + dt);
        f.chargeRatio = clamp(f.soccerChargeTime / maxCharge, 0, 1);
      } else if (f.isChargingSoccer && (attackReleased || !input.attack)) {
        this._fireSoccerBall(f, f.chargeRatio);
        f.isChargingSoccer = false;
        f.soccerChargeTime = 0;
        f.chargeRatio = 0;
        f.basicCooldownTimer = stats.basicCooldown || 0.24;
        f.attackDuration = 0.18;
        f.attackTimer = 0.18;
      }
      return;
    }

    // 2. Ayah: Holdable & Spammable Close-Range Non-Stop Chatter
    if (basicType === 'chatter_hold') {
      const maxHold = stats.basicHoldMaxTime || 3.0;
      const reloadTime = stats.basicReloadTime || 1.0;
      const tickCd = stats.basicCooldown || 0.16;

      if (f.holdOverheatTimer > 0) {
        f.isHoldingBasic = false;
        return;
      }

      if (input.attack) {
        f.isHoldingBasic = true;
        f.holdTimer += dt;
        f.holdTickTimer -= dt;

        if (attackPressed || f.holdTickTimer <= 0) {
          this._doChatterTick(f, opp, attackPressed);
          f.holdTickTimer = tickCd;
        }

        if (f.holdTimer >= maxHold) {
          f.holdTimer = maxHold;
          f.holdOverheatTimer = reloadTime;
          f.isHoldingBasic = false;
          this._playSfx('reload');
        }
      } else {
        f.isHoldingBasic = false;
        f.holdTickTimer = 0;
        f.holdTimer = Math.max(0, f.holdTimer - dt * 1.4);
      }
      return;
    }

    // 3. Mariam: Holdable Infinite-Range Neutron Star Eye Laser
    if (basicType === 'eye_laser') {
      const maxHold = stats.basicHoldMaxTime || 5.0;
      const reloadTime = stats.basicReloadTime || 1.6;
      const tickCd = stats.basicCooldown || 0.12;

      if (f.holdOverheatTimer > 0) {
        f.isHoldingBasic = false;
        return;
      }

      if (input.attack) {
        f.isHoldingBasic = true;
        f.holdTimer += dt;
        f.holdTickTimer -= dt;

        this._updateEyeLaserEffect(f);

        if (attackPressed || f.holdTickTimer <= 0) {
          this._doEyeLaserTick(f, opp);
          f.holdTickTimer = tickCd;
        }

        if (f.holdTimer >= maxHold) {
          f.holdTimer = maxHold;
          f.holdOverheatTimer = reloadTime;
          f.isHoldingBasic = false;
          this._playSfx('reload');
        }
      } else {
        f.isHoldingBasic = false;
        f.holdTickTimer = 0;
        f.holdTimer = Math.max(0, f.holdTimer - dt * 1.25);
      }
      return;
    }

    // 4. Magazine Blasters (Kadieb Camera Flash & Helal Cash Blaster)
    if (basicType === 'gun_mag' || basicType === 'money_mag') {
      if (input.attack && f.basicCooldownTimer <= 0 && f.reloadTimer <= 0) {
        if (f.ammo <= 0) {
          f.reloadTimer = stats.basicReloadTime || 0.5;
          this._playSfx('reload');
          return;
        }
        this._fireBlasterShot(f, basicType);
        f.ammo -= 1;
        f.basicCooldownTimer = stats.basicCooldown || 0.13;
        f.attackDuration = Math.min(0.14, f.basicCooldownTimer);
        f.attackTimer = f.attackDuration;

        if (f.ammo <= 0) {
          f.reloadTimer = stats.basicReloadTime || 0.5;
          this._playSfx('reload');
        }
      }
      return;
    }

    // 5. Melee Attacks (Sherif, Amr, Ahmad, Yousof, Youssef Sharara)
    if (input.attack && f.basicCooldownTimer <= 0) {
      this._doMeleeAttack(f, opp, basicType);
    }
  }

  _doMeleeAttack(f, opp, basicType) {
    const stats = f.char.stats;
    const damage = stats.basicDamage || 8;
    const range = stats.basicRange || 60;
    const knockback = stats.basicKnockback || 200;
    const cooldown = stats.basicCooldown || 0.25;
    const height = stats.height || 88;
    const width = stats.width || 46;

    f.basicCooldownTimer = cooldown;
    f.attackDuration = clamp(cooldown * 0.75, 0.11, 0.34);
    f.attackTimer = f.attackDuration;
    f.comboStep = f.comboStep === 0 ? 1 : 0;
    f.comboResetTimer = 0.65;

    // Slight forward lunge
    f.vx += f.facing * (basicType === 'melee_heavy' || basicType === 'melee_keyboard' ? 120 : 65);
    f.squashX = 1.14;
    f.squashY = 0.9;

    // Sound & Swing VFX
    if (basicType === 'melee_heavy') {
      this._playSfx('heavy');
    } else if (basicType === 'melee_keyboard') {
      this._playSfx('heavy');
      this._spawnKeycaps(f.x + f.facing * (width * 0.6), f.y - height * 0.55, f.facing, 4);
    } else if (basicType === 'melee_kick') {
      this._playSfx('kick');
    } else {
      this._playSfx('punch');
    }

    // Hitbox check
    const hitCenterX = f.x + f.facing * (width * 0.35 + range * 0.55);
    const hitCenterY = f.y - height * 0.52;
    const hitHalfW = range * 0.6;
    const hitHalfH = height * 0.45;

    if (this._checkFighterOverlap(opp, hitCenterX, hitCenterY, hitHalfW, hitHalfH)) {
      const isHeavy = basicType === 'melee_heavy' || basicType === 'melee_keyboard';
      const kbY = isHeavy ? -260 : basicType === 'melee_kick' ? -170 : -95;
      this._applyDamage(f, opp, damage, f.facing * knockback, kbY, {
        heavy: isHeavy,
      });
      if (basicType === 'melee_keyboard') {
        this._spawnKeycaps(opp.x, opp.y - (opp.char.stats.height || 88) * 0.55, f.facing, 5);
      }
    }
  }

  _fireSoccerBall(f, chargeRatio) {
    const stats = f.char.stats;
    const minDmg = stats.basicDamage || 4;
    const maxDmg = stats.basicMaxDamage || 20;
    const minSpd = stats.basicProjectileSpeed || 460;
    const maxSpd = stats.basicMaxProjectileSpeed || 980;

    const dmg = lerp(minDmg, maxDmg, chargeRatio);
    const spd = lerp(minSpd, maxSpd, chargeRatio);
    const kb = lerp(120, 420, chargeRatio);

    this.projectiles.push({
      type: 'soccer',
      x: f.x + f.facing * ((stats.width || 46) * 0.65),
      y: f.y - 26,
      vx: f.facing * spd,
      vy: -(165 + chargeRatio * 145),
      radius: 14 + chargeRatio * 5,
      ownerIndex: f.playerIndex,
      facing: f.facing,
      damage: dmg,
      knockback: kb,
      gravity: 780,
      life: 2.2,
      maxLife: 2.2,
      rotation: 0,
      spin: f.facing * (9 + chargeRatio * 12),
      chargeRatio,
      color: '#ffffff',
      trail: [],
    });

    f.squashX = 1.15;
    f.squashY = 0.88;
    this._playSfx('kick');
  }

  _fireBlasterShot(f, basicType) {
    const stats = f.char.stats;
    const speed = stats.basicProjectileSpeed || 900;
    const damage = stats.basicDamage || 3.5;
    const height = stats.height || 88;
    const width = stats.width || 46;
    const isCamera = basicType === 'gun_mag';

    this.projectiles.push({
      type: isCamera ? 'flash_shot' : 'dollar_bill',
      x: f.x + f.facing * (width * 0.72),
      y: f.y - height * 0.56 + (Math.random() - 0.5) * 6,
      vx: f.facing * speed,
      vy: isCamera ? 0 : (Math.random() - 0.5) * 35,
      radius: isCamera ? 9 : 11,
      ownerIndex: f.playerIndex,
      facing: f.facing,
      damage,
      knockback: 75,
      gravity: 0,
      life: 1.5,
      maxLife: 1.5,
      rotation: 0,
      spin: isCamera ? 0 : f.facing * 8,
      color: isCamera ? '#38bdf8' : '#22c55e',
      trail: [],
    });

    this._spawnParticles(
      f.x + f.facing * (width * 0.75),
      f.y - height * 0.56,
      4,
      isCamera ? '#fef08a' : '#4ade80',
      140,
      0.16,
      3
    );
    this._playSfx(isCamera ? 'shoot' : 'cash');
  }

  _doChatterTick(f, opp, isTap) {
    const stats = f.char.stats;
    const range = stats.basicRange || 115;
    const maxDmg = stats.basicDamage || 14;
    const minDmg = stats.basicMinDamage || 4;
    const height = stats.height || 88;
    const mouthX = f.x + f.facing * 18;
    const mouthY = f.y - height * 0.74;

    this._addEffect({
      type: 'chatter_cone',
      x: mouthX,
      y: mouthY,
      facing: f.facing,
      range,
      duration: 0.22,
      ownerIndex: f.playerIndex,
      color: f.char.visual?.accentColor || '#ec4899',
    });
    this._playSfx('chatter');

    const oppH = opp.char.stats.height || 88;
    const dx = (opp.x - f.x) * f.facing;
    const dy = Math.abs((opp.y - oppH * 0.5) - (f.y - height * 0.5));
    const oppHalfW = (opp.char.stats.width || 46) * 0.5;

    if (dx >= -24 && dx <= range + oppHalfW && dy <= Math.max(height, oppH) * 0.65) {
      const distRatio = clamp(Math.max(0, dx) / range, 0, 1);
      const rawDmg = lerp(maxDmg, minDmg, distRatio);
      const tickMult = isTap ? 0.5 : 0.36;
      this._applyDamage(f, opp, rawDmg * tickMult, f.facing * 55, -20, {
        chip: true,
        noHitStop: true,
      });
    }
  }

  _updateEyeLaserEffect(f) {
    const stats = f.char.stats;
    const range = stats.basicRange || 1400;
    const height = stats.height || 88;
    const startX = f.x + f.facing * 16;
    const startY = f.y - height * 0.78;
    const endX = clamp(startX + f.facing * range, 0, CANVAS_W);

    // Refresh existing active beam effect for this player so we don't spam objects
    let beam = this.effects.find((e) => e.type === 'laser_beam' && e.ownerIndex === f.playerIndex);
    if (!beam) {
      beam = this._addEffect({
        type: 'laser_beam',
        x: startX,
        y: startY,
        endX,
        endY: startY,
        facing: f.facing,
        width: 18,
        duration: 0.14,
        ownerIndex: f.playerIndex,
        color: '#a855f7',
      });
    } else {
      beam.x = startX;
      beam.y = startY;
      beam.endX = endX;
      beam.endY = startY;
      beam.facing = f.facing;
      beam.life = 0.14;
      beam.age = 0;
      beam.progress = 0;
    }
  }

  _doEyeLaserTick(f, opp) {
    const stats = f.char.stats;
    const range = stats.basicRange || 1400;
    const damage = stats.basicDamage || 2.2;
    const height = stats.height || 88;
    const beamY = f.y - height * 0.78;
    const oppH = opp.char.stats.height || 88;
    const oppHalfW = (opp.char.stats.width || 46) * 0.5;

    this._playSfx('laser');

    const dx = (opp.x - f.x) * f.facing;
    const inFront = dx >= -10 && dx <= range + oppHalfW;
    const inBeamY = beamY >= opp.y - oppH - 22 && beamY <= opp.y + 12;

    if (inFront && inBeamY) {
      this._applyDamage(f, opp, damage, f.facing * 35, 0, {
        chip: true,
        noHitStop: true,
      });
      this._spawnParticles(opp.x, beamY, 4, '#c084fc', 160, 0.2, 4);
    }
  }

  // ---------------------------------------------------------------------------
  // Signature Abilities (All 10 Characters)
  // ---------------------------------------------------------------------------

  _startSignature(f, opp, input) {
    const sigType = f.char.sigType;
    const stats = f.char.stats;

    f.sigCooldownTimer = stats.sigCooldown || 6.0;
    f.isHoldingBasic = false;
    f.isChargingSoccer = false;
    f.soccerChargeTime = 0;
    f.chargeRatio = 0;
    f.sigHitDone = false;

    const dir = input.left ? -1 : input.right ? 1 : f.facing;
    f.facing = dir;
    f.sigDir = dir;

    switch (sigType) {
      case 'jett_dash': {
        const dur = stats.sigDuration || 0.22;
        const spd = stats.sigSpeed || 1050;
        f.sigPhase = 'dash';
        f.sigPhaseTimer = dur;
        f.sigDuration = dur;
        f.sigTimer = dur;
        f.vx = dir * spd;
        f.vy = 0;
        f.invulnTimer = dur + 0.06;
        f.dashTrailTick = 0;
        f.squashX = 1.32;
        f.squashY = 0.76;
        this._addEffect({
          type: 'jett_wind',
          x: f.x,
          y: f.y - (stats.height || 76) * 0.5,
          facing: dir,
          duration: 0.32,
          ownerIndex: f.playerIndex,
          color: '#38bdf8',
        });
        this._spawnParticles(f.x, f.y - 36, 12, '#7dd3fc', 240, 0.3, 4);
        this._playSfx('dash');
        break;
      }

      case 'slide_kick': {
        const dur = stats.sigDuration || 0.34;
        const spd = stats.sigSpeed || 760;
        f.sigPhase = 'slide';
        f.sigPhaseTimer = dur;
        f.sigDuration = dur;
        f.sigTimer = dur;
        f.vx = dir * spd;
        f.squashX = 1.28;
        f.squashY = 0.72;
        this._spawnParticles(f.x, f.y, 10, '#fca5a5', 180, 0.32, 4);
        this._playSfx('kick');
        break;
      }

      case 'ground_pound': {
        const jumpVel = stats.sigJumpVel || 760;
        f.sigPhase = 'jump_rise';
        f.sigPhaseTimer = 0.35;
        f.sigDuration = 0.9;
        f.sigTimer = 0.9;
        f.vy = -jumpVel;
        f.onGround = false;
        f.squashX = 0.8;
        f.squashY = 1.26;
        this._playSfx('jump');
        break;
      }

      case 'water_polo': {
        const jumpVel = stats.sigJumpVel || 820;
        f.sigPhase = 'jump_rise';
        f.sigPhaseTimer = 0.32;
        f.sigDuration = 1.0;
        f.sigTimer = 1.0;
        f.vy = -jumpVel;
        f.vx = f.facing * 90;
        f.onGround = false;
        f.squashX = 0.82;
        f.squashY = 1.24;
        this._playSfx('jump');
        break;
      }

      case 'basketball_dunk': {
        const jumpVel = stats.sigJumpVel || 830;
        f.sigPhase = 'jump_rise';
        f.sigPhaseTimer = 0.34;
        f.sigDuration = 0.95;
        f.sigTimer = 0.95;
        f.vy = -jumpVel;
        f.onGround = false;
        f.squashX = 0.8;
        f.squashY = 1.26;
        this._playSfx('jump');
        break;
      }

      case 'syrup_grenade': {
        const spd = stats.sigSpeed || 540;
        const height = stats.height || 110;
        f.sigDuration = 0.25;
        f.sigTimer = 0.25;
        this.projectiles.push({
          type: 'syrup_grenade',
          x: f.x + f.facing * 24,
          y: f.y - height * 0.65,
          vx: f.facing * spd,
          vy: -340,
          radius: 14,
          ownerIndex: f.playerIndex,
          facing: f.facing,
          damage: stats.sigDamage || 8,
          knockback: 120,
          gravity: 1120,
          life: 2.5,
          maxLife: 2.5,
          rotation: 0,
          spin: f.facing * 10,
          blastRadius: stats.sigRadius || 135,
          slowDuration: stats.sigDuration || 2.0,
          slowFactor: stats.sigSlowFactor || 0.05,
          color: '#d97706',
          trail: [],
        });
        this._playSfx('shoot');
        break;
      }

      case 'hourglass_stun': {
        const range = stats.sigRange || 480;
        const stunDur = stats.sigStunDuration || 2.5;
        const dmg = stats.sigDamage || 5;
        const height = stats.height || 88;
        f.sigDuration = 0.35;
        f.sigTimer = 0.35;

        const targetX = clamp(f.x + f.facing * range, LEFT_WALL, RIGHT_WALL);
        const castY = f.y - height * 0.55;

        this._addEffect({
          type: 'hourglass_cast',
          x: f.x + f.facing * 22,
          y: castY,
          targetX: opp.x,
          targetY: opp.y - (opp.char.stats.height || 88) * 0.55,
          facing: f.facing,
          range,
          duration: 0.45,
          ownerIndex: f.playerIndex,
          color: '#fbbf24',
        });

        const dx = (opp.x - f.x) * f.facing;
        const dist = Math.hypot(opp.x - f.x, opp.y - f.y);
        if (dx >= -45 && dist <= range + 35) {
          const hit = this._applyDamage(f, opp, dmg, 0, 0, { noHitStop: true });
          if (hit) {
            opp.stunTimer = Math.max(opp.stunTimer, stunDur);
            opp.stunSource = 'hourglass';
            opp.vx = 0;
            this._spawnParticles(opp.x, opp.y - 50, 14, '#fde047', 170, 0.45, 5);
          }
        }
        this._playSfx('stun');
        break;
      }

      case 'reyna_dismiss': {
        const dur = stats.sigDuration || 3.0;
        f.dismissTimer = dur;
        f.sigDuration = 0.3;
        f.sigTimer = 0.3;
        f.stunTimer = 0;
        f.stunSource = null;
        f.slowTimer = 0;
        f.slowSource = null;
        f.slowFactor = 1;
        this._spawnParticles(f.x, f.y - (stats.height || 102) * 0.55, 16, '#c084fc', 200, 0.4, 5);
        this._playSfx('dismiss');
        break;
      }

      case 'hypnosis': {
        const range = stats.sigRange || 380;
        const dur = stats.sigDuration || 3.0;
        const slowFactor = stats.sigSlowFactor || 0.05;
        const dmg = stats.sigDamage || 4;
        const height = stats.height || 88;
        f.sigDuration = 0.38;
        f.sigTimer = 0.38;

        this._addEffect({
          type: 'hypnosis_wave',
          x: f.x + f.facing * 20,
          y: f.y - height * 0.6,
          targetX: opp.x,
          targetY: opp.y - (opp.char.stats.height || 88) * 0.6,
          facing: f.facing,
          range,
          duration: 0.48,
          ownerIndex: f.playerIndex,
          color: '#ec4899',
        });

        const dx = (opp.x - f.x) * f.facing;
        const dist = Math.hypot(opp.x - f.x, opp.y - f.y);
        if (dx >= -40 && dist <= range + 30) {
          const hit = this._applyDamage(f, opp, dmg, 0, 0, { chip: true, noHitStop: true });
          if (hit) {
            opp.slowTimer = Math.max(opp.slowTimer, dur);
            opp.slowSource = 'hypnosis';
            opp.slowFactor = slowFactor;
            opp.hypnosisDamage = dmg;
            opp.hypnosisTickTimer = 0.45;
            this._spawnParticles(opp.x, opp.y - 50, 14, '#f472b6', 160, 0.45, 5);
          }
        }
        this._playSfx('hypnosis');
        break;
      }

      case 'star_grenade': {
        const spd = stats.sigSpeed || 560;
        const height = stats.height || 88;
        f.sigDuration = 0.28;
        f.sigTimer = 0.28;
        this.projectiles.push({
          type: 'star_grenade',
          x: f.x + f.facing * 24,
          y: f.y - height * 0.62,
          vx: f.facing * spd,
          vy: -360,
          radius: 16,
          ownerIndex: f.playerIndex,
          facing: f.facing,
          damage: stats.sigDamage || 20,
          knockback: stats.sigKnockback || 420,
          gravity: 1050,
          life: 2.5,
          maxLife: 2.5,
          rotation: 0,
          spin: f.facing * 9,
          blastRadius: stats.sigRadius || 185,
          stunDuration: stats.sigStunDuration || 1.4,
          color: '#818cf8',
          trail: [],
        });
        this._playSfx('shoot');
        break;
      }

      default:
        break;
    }
  }

  _updateActiveSignature(f, opp, input, dt) {
    if (f.sigPhase === 'none') return false;
    const sigType = f.char.sigType;
    const stats = f.char.stats;

    // Sherif Jett Dash
    if (f.sigPhase === 'dash') {
      f.sigPhaseTimer -= dt;
      f.vy = 0;
      f.dashTrailTick -= dt;
      if (f.dashTrailTick <= 0) {
        f.dashTrailTick = 0.025;
        f.dashTrail.push({
          x: f.x,
          y: f.y,
          alpha: 0.85,
          facing: f.facing,
          state: f.state || 'sig',
          vx: f.vx,
          vy: f.vy,
        });
        if (f.dashTrail.length > 9) f.dashTrail.shift();
      }
      if (f.sigPhaseTimer <= 0) {
        f.sigPhase = 'none';
        f.vx *= 0.35;
      }
      return true;
    }

    // Hasan Slide Kick
    if (f.sigPhase === 'slide') {
      f.sigPhaseTimer -= dt;
      f.dashTrailTick -= dt;
      if (f.dashTrailTick <= 0) {
        f.dashTrailTick = 0.04;
        f.dashTrail.push({
          x: f.x,
          y: f.y,
          alpha: 0.55,
          facing: f.facing,
          state: f.state || 'sig',
          vx: f.vx,
          vy: f.vy,
        });
        if (f.dashTrail.length > 7) f.dashTrail.shift();
        this._spawnParticles(f.x - f.sigDir * 14, f.y - 4, 2, '#f87171', 90, 0.22, 3);
      }

      if (!f.sigHitDone) {
        const hitX = f.x + f.sigDir * 24;
        const hitY = f.y - 24;
        if (this._checkFighterOverlap(opp, hitX, hitY, 34, 28)) {
          f.sigHitDone = true;
          const dmg = stats.sigDamage || 16;
          const kb = stats.sigKnockback || 540;
          this._applyDamage(f, opp, dmg, f.sigDir * kb, -340, { heavy: true });
        }
      }

      if (f.sigPhaseTimer <= 0) {
        f.sigPhase = 'none';
        f.vx *= 0.35;
      }
      return true;
    }

    // Rising phase for Ground Pound, Water Polo, Basketball Dunk
    if (f.sigPhase === 'jump_rise') {
      f.sigPhaseTimer -= dt;
      if (sigType === 'ground_pound' || sigType === 'basketball_dunk') {
        if (input.left) f.vx = lerp(f.vx, -240, dt * 6);
        if (input.right) f.vx = lerp(f.vx, 240, dt * 6);
      }

      if (f.vy >= -40 || f.sigPhaseTimer <= 0) {
        if (sigType === 'ground_pound') {
          f.sigPhase = 'slam_down';
          f.vy = 1380;
          f.vx *= 0.3;
        } else if (sigType === 'basketball_dunk') {
          f.sigPhase = 'dunk_down';
          f.vy = 1480;
          f.vx *= 0.2;
        } else if (sigType === 'water_polo') {
          f.sigPhase = 'air_hover';
          f.sigPhaseTimer = stats.sigDelay || 0.45;
          f.vy = 0;
          f.vx *= 0.15;
        }
      }
      return true;
    }

    // Yousof Water Polo mid-air windup hover
    if (f.sigPhase === 'air_hover') {
      f.sigPhaseTimer -= dt;
      f.vy = 0;
      f.vx *= Math.pow(0.05, dt);

      if (f.sigPhaseTimer <= 0) {
        this._fireWaterPoloBall(f);
        f.sigPhase = 'none';
        f.sigTimer = 0.16;
      }
      return true;
    }

    // Ahmad Ground Pound descent
    if (f.sigPhase === 'slam_down') {
      f.vy = Math.max(f.vy, 1380);
      return true;
    }

    // Amr Basketball Slam Dunk descent (hits anyone directly underneath!)
    if (f.sigPhase === 'dunk_down') {
      f.vy = Math.max(f.vy, 1480);
      if (!f.sigHitDone) {
        const hitX = f.x + f.facing * 12;
        const hitY = f.y - 10;
        if (this._checkFighterOverlap(opp, hitX, hitY, 44, 42)) {
          f.sigHitDone = true;
          const dmg = stats.sigDamage || 26;
          const kb = stats.sigKnockback || 560;
          const pushDir = opp.x >= f.x ? 1 : -1;
          this._applyDamage(f, opp, dmg, pushDir * kb * 0.75, 220, { heavy: true });
        }
      }
      return true;
    }

    return false;
  }

  _fireWaterPoloBall(f) {
    const stats = f.char.stats;
    const spd = stats.sigSpeed || 960;
    const angle = 0.62; // ~35.5° downward-forward
    const height = stats.height || 88;

    this.projectiles.push({
      type: 'water_polo',
      x: f.x + f.facing * 26,
      y: f.y - height * 0.55,
      vx: f.facing * Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      radius: 17,
      ownerIndex: f.playerIndex,
      facing: f.facing,
      damage: stats.sigDamage || 22,
      knockback: 320,
      gravity: 180,
      life: 1.6,
      maxLife: 1.6,
      rotation: 0,
      spin: f.facing * 14,
      stunDuration: stats.sigStunDuration || 1.0,
      color: '#facc15',
      trail: [],
    });

    f.vx = -f.facing * 140;
    f.vy = -120;
    this._spawnParticles(f.x + f.facing * 24, f.y - height * 0.55, 10, '#38bdf8', 220, 0.3, 4);
    this._playSfx('heavy');
  }

  _finishGroundPound(f, opp) {
    const stats = f.char.stats;
    const radius = stats.sigRadius || 155;
    const damage = stats.sigDamage || 28;
    const kb = stats.sigKnockback || 620;

    f.sigPhase = 'none';
    f.sigTimer = 0.22;
    f.squashX = 1.35;
    f.squashY = 0.7;

    this._addEffect({
      type: 'shockwave',
      x: f.x,
      y: f.y,
      radius,
      maxRadius: radius,
      duration: 0.4,
      ownerIndex: f.playerIndex,
      color: '#f59e0b',
      secondaryColor: '#fef3c7',
    });
    this._spawnParticles(f.x, f.y - 6, 20, '#fbbf24', 320, 0.45, 6);
    this._triggerShake(13, 0.28);
    this._playSfx('slam');

    const dist = Math.hypot(opp.x - f.x, (opp.y - 30) - (f.y - 20));
    if (dist <= radius + (opp.char.stats.width || 46) * 0.45) {
      const pushDir = opp.x >= f.x ? 1 : -1;
      this._applyDamage(f, opp, damage, pushDir * kb, -380, { heavy: true });
    }
  }

  _finishBasketballDunk(f, opp) {
    const stats = f.char.stats;
    const radius = stats.sigRadius || 105;
    const damage = stats.sigDamage || 26;
    const kb = stats.sigKnockback || 560;

    f.sigPhase = 'none';
    f.sigTimer = 0.24;
    f.squashX = 1.32;
    f.squashY = 0.72;

    this._addEffect({
      type: 'shockwave',
      x: f.x,
      y: f.y,
      radius,
      maxRadius: radius,
      duration: 0.36,
      ownerIndex: f.playerIndex,
      color: '#eab308',
      secondaryColor: '#fb923c',
    });
    this._spawnParticles(f.x, f.y - 8, 18, '#fb923c', 300, 0.4, 5);
    this._triggerShake(11, 0.24);
    this._playSfx('slam');

    if (!f.sigHitDone) {
      const dist = Math.hypot(opp.x - f.x, (opp.y - 30) - (f.y - 20));
      if (dist <= radius + (opp.char.stats.width || 46) * 0.45) {
        const pushDir = opp.x >= f.x ? 1 : -1;
        this._applyDamage(f, opp, damage, pushDir * kb, -360, { heavy: true });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Projectiles Update & Collisions
  // ---------------------------------------------------------------------------

  _updateProjectiles(dt) {
    const groundY = this.map?.groundY ?? 610;
    const platforms = this.map?.platforms || [];

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const prevY = p.y;
      p.vy += (p.gravity || 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += (p.spin || 0) * dt;

      // Short trail for fast projectiles
      if (p.trail) {
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > 6) p.trail.shift();
      }

      const owner = this.fighters[p.ownerIndex];
      const opp = this.fighters[1 - p.ownerIndex];

      // Check opponent hit
      if (opp && opp.state !== 'ko' && opp.dismissTimer <= 0 && opp.invulnTimer <= 0 && opp.respawnInvulnTimer <= 0) {
        const oppH = opp.char.stats.height || 88;
        const oppHalfW = (opp.char.stats.width || 46) * 0.5;
        const hitX = Math.abs(p.x - opp.x) <= oppHalfW + p.radius;
        const hitY = p.y >= opp.y - oppH - p.radius && p.y <= opp.y + p.radius * 0.5;

        if (hitX && hitY) {
          this._onProjectileHitFighter(p, owner, opp);
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      // Check ground / platform / wall collision
      let hitSurface = false;
      if (p.y + p.radius >= groundY) {
        p.y = groundY;
        hitSurface = true;
      } else if ((p.type === 'syrup_grenade' || p.type === 'star_grenade') && p.vy > 0) {
        for (let j = 0; j < platforms.length; j++) {
          const plat = platforms[j];
          if (p.x >= plat.x && p.x <= plat.x + plat.w && prevY <= plat.y && p.y + p.radius >= plat.y) {
            p.y = plat.y;
            hitSurface = true;
            break;
          }
        }
      }

      if (p.x < LEFT_WALL - 30 || p.x > RIGHT_WALL + 30) {
        if (p.type === 'star_grenade' || p.type === 'syrup_grenade' || p.type === 'soccer') {
          p.x = clamp(p.x, LEFT_WALL, RIGHT_WALL);
          hitSurface = true;
        } else {
          this.projectiles.splice(i, 1);
          continue;
        }
      }

      if (hitSurface) {
        this._onProjectileHitSurface(p, owner, opp);
        this.projectiles.splice(i, 1);
      }
    }
  }

  _onProjectileHitFighter(p, owner, opp) {
    if (p.type === 'soccer') {
      this._addEffect({
        type: 'pop',
        x: p.x,
        y: p.y,
        radius: 36 + (p.chargeRatio || 0) * 26,
        duration: 0.28,
        ownerIndex: p.ownerIndex,
        color: '#ffffff',
      });
      this._spawnParticles(p.x, p.y, 12, '#f8fafc', 220, 0.32, 4);
      this._playSfx('pop');
      this._applyDamage(owner, opp, p.damage, p.facing * p.knockback, -180, {
        heavy: (p.chargeRatio || 0) > 0.65,
      });
      return;
    }

    if (p.type === 'water_polo') {
      this._spawnParticles(p.x, p.y, 16, '#38bdf8', 260, 0.4, 5);
      this._playSfx('stun');
      const hit = this._applyDamage(owner, opp, p.damage, p.facing * p.knockback, -210, {
        heavy: true,
      });
      if (hit) {
        opp.stunTimer = Math.max(opp.stunTimer, p.stunDuration || 1.0);
        opp.stunSource = 'water_polo';
      }
      return;
    }

    if (p.type === 'syrup_grenade') {
      this._detonateSyrupGrenade(p, owner, opp);
      return;
    }

    if (p.type === 'star_grenade') {
      this._detonateStarGrenade(p, owner, opp);
      return;
    }

    // flash_shot / dollar_bill
    this._spawnParticles(p.x, p.y, 5, p.color, 140, 0.2, 3);
    this._applyDamage(owner, opp, p.damage, p.facing * p.knockback, -30, {
      chip: true,
      noHitStop: true,
    });
  }

  _onProjectileHitSurface(p, owner, opp) {
    if (p.type === 'soccer') {
      this._addEffect({
        type: 'pop',
        x: p.x,
        y: p.y - 6,
        radius: 32 + (p.chargeRatio || 0) * 24,
        duration: 0.25,
        ownerIndex: p.ownerIndex,
        color: '#ffffff',
      });
      this._spawnParticles(p.x, p.y - 6, 10, '#e2e8f0', 180, 0.28, 4);
      this._playSfx('pop');
      // Small pop splash if opponent is standing right where the ball pops
      if (opp && Math.hypot(opp.x - p.x, opp.y - p.y) <= 44 + (p.chargeRatio || 0) * 20) {
        this._applyDamage(owner, opp, p.damage * 0.7, p.facing * p.knockback * 0.6, -140, {
          chip: true,
        });
      }
      return;
    }

    if (p.type === 'syrup_grenade') {
      this._detonateSyrupGrenade(p, owner, opp);
      return;
    }

    if (p.type === 'star_grenade') {
      this._detonateStarGrenade(p, owner, opp);
      return;
    }

    if (p.type === 'water_polo') {
      this._addEffect({
        type: 'pop',
        x: p.x,
        y: p.y - 6,
        radius: 42,
        duration: 0.28,
        ownerIndex: p.ownerIndex,
        color: '#38bdf8',
      });
      this._spawnParticles(p.x, p.y - 6, 12, '#38bdf8', 220, 0.32, 4);
      this._playSfx('pop');
    }
  }

  _detonateSyrupGrenade(p, owner, opp) {
    const radius = p.blastRadius || 135;
    const duration = p.slowDuration || 2.0;
    const slowFactor = p.slowFactor || 0.05;

    this._addEffect({
      type: 'syrup_puddle',
      x: p.x,
      y: p.y,
      radius,
      duration,
      ownerIndex: p.ownerIndex,
      slowFactor,
      color: '#d97706',
    });
    this._spawnParticles(p.x, p.y - 8, 16, '#f59e0b', 220, 0.4, 5);
    this._playSfx('pop');

    if (opp && Math.hypot(opp.x - p.x, opp.y - p.y) <= radius + 24) {
      const hit = this._applyDamage(owner, opp, p.damage, 0, -60, { noHitStop: true });
      if (hit) {
        opp.slowTimer = Math.max(opp.slowTimer, duration);
        opp.slowSource = 'syrup';
        opp.slowFactor = slowFactor;
      }
    }
  }

  _detonateStarGrenade(p, owner, opp) {
    const radius = p.blastRadius || 185;
    const stunDur = p.stunDuration || 1.4;

    this._addEffect({
      type: 'shockwave',
      x: p.x,
      y: p.y - 10,
      radius,
      maxRadius: radius,
      duration: 0.46,
      ownerIndex: p.ownerIndex,
      color: '#a855f7',
      secondaryColor: '#fde047',
    });
    this._spawnParticles(p.x, p.y - 10, 26, '#c084fc', 360, 0.55, 6);
    this._spawnParticles(p.x, p.y - 10, 14, '#fde047', 260, 0.45, 4);
    this._triggerShake(13, 0.28);
    this._playSfx('explosion');

    if (opp) {
      const oppH = opp.char.stats.height || 88;
      const dist = Math.hypot(opp.x - p.x, (opp.y - oppH * 0.45) - p.y);
      if (dist <= radius + 28) {
        const pushDir = opp.x >= p.x ? 1 : -1;
        const hit = this._applyDamage(owner, opp, p.damage, pushDir * p.knockback, -340, {
          heavy: true,
        });
        if (hit) {
          opp.stunTimer = Math.max(opp.stunTimer, stunDur);
          opp.stunSource = 'star';
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Damage, Hit-Stop, Knockback & KO
  // ---------------------------------------------------------------------------

  _applyDamage(attacker, defender, amount, kbX, kbY, opts = {}) {
    if (!defender || defender.state === 'ko' || this.roundOver) return false;
    if (defender.dismissTimer > 0 || defender.invulnTimer > 0 || defender.respawnInvulnTimer > 0) return false;

    const dmg = Math.max(0, amount);
    defender.hp = Math.max(0, defender.hp - dmg);
    defender.hitFlash = 1.0;
    defender.lastDamagedTime = this.elapsedTime;

    if (attacker && attacker.playerIndex === 0) {
      this.stats.p1DamageDealt += dmg;
    } else if (attacker && attacker.playerIndex === 1) {
      this.stats.p2DamageDealt += dmg;
    }

    const weight = defender.char.stats.weight || 1.0;
    if (kbX !== 0 || kbY !== 0) {
      defender.vx = kbX / weight;
      if (kbY !== 0) {
        defender.vy = kbY / weight;
        if (kbY < 0) defender.onGround = false;
      }
    }

    if (!opts.chip) {
      defender.hurtStunTimer = Math.max(defender.hurtStunTimer, opts.heavy ? 0.22 : 0.11);
      defender.squashX = 0.82;
      defender.squashY = 1.2;
      // Interrupt opponent's active charge/hold if hit by non-chip attack
      defender.isChargingSoccer = false;
      defender.soccerChargeTime = 0;
      defender.chargeRatio = 0;
    }

    const oppH = defender.char.stats.height || 88;
    this._spawnParticles(
      defender.x,
      defender.y - oppH * 0.55,
      opts.heavy ? 14 : 6,
      opts.heavy ? '#fde047' : '#ffffff',
      opts.heavy ? 280 : 160,
      opts.heavy ? 0.36 : 0.22,
      opts.heavy ? 5 : 3
    );

    if (!opts.noHitStop && (opts.heavy || dmg >= 14)) {
      this.hitStopTimer = Math.max(this.hitStopTimer, 0.055);
      this._triggerShake(opts.heavy ? 9 : 5, 0.18);
    }

    // Check Stock KO
    if (defender.hp <= 0) {
      if (this.mode === 'training' && defender.playerIndex === 1) {
        // In training mode, dummy auto-revives instantly so player can keep practicing
        defender.hp = defender.maxHp;
        this._spawnParticles(defender.x, defender.y - oppH * 0.5, 16, '#4ade80', 220, 0.4, 5);
      } else {
        this._handleStockKO(attacker ? attacker.playerIndex : 1 - defender.playerIndex, defender);
      }
    }

    return true;
  }

  _handleStockKO(winnerIndex, loser) {
    if (this.roundOver) return;

    loser.stocks = Math.max(0, (loser.stocks ?? 1) - 1);
    if (winnerIndex === 0) this.stats.p1KOs += 1;
    else if (winnerIndex === 1) this.stats.p2KOs += 1;

    // Dramatic KO burst + hit-stop
    this.hitStopTimer = Math.max(this.hitStopTimer, 0.085);
    this._triggerShake(16, 0.35);

    loser.state = 'ko';
    loser.stateTimer = 0;
    loser.hp = 0;
    const winner = this.fighters[winnerIndex];
    loser.vx = (winner && loser.x >= winner.x ? 1 : -1) * 420;
    loser.vy = -480;
    loser.onGround = false;
    loser.isHoldingBasic = false;
    loser.isChargingSoccer = false;
    loser.soccerChargeTime = 0;
    loser.chargeRatio = 0;
    loser.sigPhase = 'none';
    loser.sigPhaseTimer = 0;
    loser.stunTimer = 0;
    loser.stunSource = null;
    loser.slowTimer = 0;
    loser.slowSource = null;
    loser.slowFactor = 1;
    loser.dismissTimer = 0;

    this._addEffect({
      type: 'shockwave',
      x: loser.x,
      y: loser.y - 42,
      radius: 135,
      maxRadius: 135,
      duration: 0.38,
      ownerIndex: winnerIndex,
      color: '#facc15',
      secondaryColor: '#ffffff',
    });
    this._spawnParticles(loser.x, loser.y - 45, 28, '#facc15', 380, 0.65, 6);
    this._playSfx('ko');

    if (loser.stocks > 0) {
      loser.respawnDelayTimer = RESPAWN_DELAY_DURATION;
      this._emitHud(true);
      if (this.mode === 'online' && this.netRole === 'host' && this.netClient) {
        this._sendHostSnapshot();
      }
    } else {
      this._triggerKO(winnerIndex, loser);
    }
  }

  _respawnFighter(f, opp) {
    f.x = CANVAS_W * 0.5;
    f.y = RESPAWN_Y;
    f.vx = 0;
    f.vy = 0;
    f.onGround = false;
    f.hp = f.maxHp;
    f.ammo = f.maxAmmo;
    f.reloadTimer = 0;
    f.holdTimer = 0;
    f.holdOverheatTimer = 0;
    f.holdTickTimer = 0;
    f.stunTimer = 0;
    f.stunSource = null;
    f.slowTimer = 0;
    f.slowSource = null;
    f.slowFactor = 1;
    f.dismissTimer = 0;
    f.hurtStunTimer = 0;
    f.sigPhase = 'none';
    f.sigPhaseTimer = 0;
    f.sigTimer = 0;
    f.attackTimer = 0;
    f.isHoldingBasic = false;
    f.isChargingSoccer = false;
    f.soccerChargeTime = 0;
    f.chargeRatio = 0;
    f.jumpsLeft = 2;
    f.facing = opp && opp.x < f.x ? -1 : 1;
    f.respawnInvulnTimer = RESPAWN_INVULN_DURATION;
    f.invulnTimer = Math.max(f.invulnTimer, RESPAWN_INVULN_DURATION);
    f.respawnDelayTimer = 0;
    f.state = 'fall';
    f.stateTimer = 0;
    f.squashX = 0.88;
    f.squashY = 1.14;

    this._addEffect({
      type: 'pop',
      x: f.x,
      y: f.y - 35,
      radius: 54,
      duration: 0.3,
      ownerIndex: f.playerIndex,
      color: '#ffffff',
    });
    this._spawnParticles(f.x, f.y - 35, 14, f.char.visual?.accentColor || '#38bdf8', 220, 0.35, 4);
    this._playSfx('jump');
    this._emitHud(true);

    if (this.mode === 'online' && this.netRole === 'host' && this.netClient) {
      this._sendHostSnapshot();
    }
  }

  _triggerKO(winnerIndex, loser) {
    if (this.roundOver) return;
    this.roundOver = true;
    this.winnerIndex = winnerIndex;
    this.koSlowMoTimer = 1.2;
    this.hitStopTimer = Math.max(this.hitStopTimer, 0.085);
    this._triggerShake(16, 0.35);

    loser.state = 'ko';
    loser.hp = 0;
    loser.stocks = 0;
    loser.respawnDelayTimer = 0;
    loser.isHoldingBasic = false;
    loser.chargeRatio = 0;

    this._emitHud(true);
    if (this.mode === 'online' && this.netRole === 'host' && this.netClient) {
      this._sendHostSnapshot();
    }
  }

  _triggerShake(intensity, duration) {
    if (intensity >= this.shakeIntensity) {
      this.shakeIntensity = intensity;
      this.shakeTimer = Math.max(this.shakeTimer, duration);
    }
  }

  _checkFighterOverlap(target, cx, cy, halfW, halfH) {
    if (
      !target ||
      target.state === 'ko' ||
      target.dismissTimer > 0 ||
      target.invulnTimer > 0 ||
      target.respawnInvulnTimer > 0
    ) {
      return false;
    }
    const tH = target.char.stats.height || 88;
    const tHalfW = (target.char.stats.width || 46) * 0.5;
    const tCy = target.y - tH * 0.5;
    return Math.abs(target.x - cx) <= tHalfW + halfW && Math.abs(tCy - cy) <= tH * 0.5 + halfH;
  }

  // ---------------------------------------------------------------------------
  // Effects & Particles
  // ---------------------------------------------------------------------------

  _addEffect(eff) {
    const duration = eff.duration || 0.35;
    const obj = {
      ...eff,
      duration,
      maxLife: duration,
      life: duration,
      age: 0,
      progress: 0,
    };
    this.effects.push(obj);
    return obj;
  }

  _spawnKeycaps(x, y, facing, count) {
    for (let i = 0; i < count; i++) {
      this._addEffect({
        type: 'keycap',
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 20,
        vx: facing * (140 + Math.random() * 240) + (Math.random() - 0.5) * 140,
        vy: -(180 + Math.random() * 260),
        rotation: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 16,
        label: KEYCAP_LABELS[Math.floor(Math.random() * KEYCAP_LABELS.length)],
        duration: 0.75 + Math.random() * 0.3,
        color: '#e2e8f0',
      });
    }
  }

  _updateEffects(dt) {
    const groundY = this.map?.groundY ?? 610;

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.life -= dt;
      e.age += dt;
      e.progress = clamp(e.age / (e.duration || 0.3), 0, 1);

      if (e.type === 'keycap') {
        e.vy += 980 * dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.rotation += e.vRot * dt;
        if (e.y > groundY - 6) {
          e.y = groundY - 6;
          e.vy = -Math.abs(e.vy) * 0.42;
          e.vx *= 0.72;
        }
      } else if (e.type === 'syrup_puddle') {
        // Apply sticky slow to opponent standing in puddle
        const opp = this.fighters[1 - e.ownerIndex];
        if (opp && opp.state !== 'ko' && opp.dismissTimer <= 0 && opp.invulnTimer <= 0 && opp.respawnInvulnTimer <= 0) {
          const inX = Math.abs(opp.x - e.x) <= e.radius;
          const inY = Math.abs(opp.y - e.y) <= 26;
          if (inX && inY) {
            opp.slowTimer = Math.max(opp.slowTimer, 0.35);
            opp.slowSource = 'syrup';
            opp.slowFactor = e.slowFactor || 0.05;
          }
        }
      }

      if (e.life <= 0) {
        this.effects.splice(i, 1);
      }
    }
  }

  _spawnParticlesLocal(x, y, count, color, speed, life, size) {
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this.particles.shift();
      }
      const angle = Math.random() * Math.PI * 2;
      const spd = speed * (0.35 + Math.random() * 0.75);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - 40,
        size: size * (0.65 + Math.random() * 0.6),
        color,
        alpha: 1,
        life: life * (0.7 + Math.random() * 0.45),
        maxLife: life,
        gravity: 480,
      });
    }
  }

  _spawnParticles(x, y, count, color, speed, life, size) {
    this._spawnParticlesLocal(x, y, count, color, speed, life, size);
    if (this.mode === 'online' && this.netRole === 'host' && this._netBurstQueue.length < 6) {
      this._netBurstQueue.push([
        Math.round(x),
        Math.round(y),
        Math.min(count, 18),
        color,
        Math.round(speed),
        Math.round(life * 100) / 100,
        Math.round(size),
      ]);
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.alpha = clamp(p.life / p.maxLife, 0, 1);
    }
  }

  // ---------------------------------------------------------------------------
  // Smart CPU AI & Sandbox Dummy
  // ---------------------------------------------------------------------------

  _updateSandboxDummy(dt) {
    const dummy = this.fighters[1];
    this.inputs[1] = defaultInput();
    if (!dummy) return;
    // Auto-regenerate HP after 4s of not being hit
    if (dummy.hp < dummy.maxHp && this.elapsedTime - dummy.lastDamagedTime >= 4.0) {
      dummy.hp = Math.min(dummy.maxHp, dummy.hp + dummy.maxHp * 0.35 * dt);
    }
  }

  _updateCpuAI(dt) {
    const cpu = this.fighters[1];
    const p1 = this.fighters[0];
    if (!cpu || !p1 || this.roundOver || cpu.state === 'ko') {
      this.inputs[1] = defaultInput();
      return;
    }

    const diff = this.cpuDifficulty || 'normal';
    const isEasy = diff === 'easy';
    const isHard = diff === 'hard';

    const cfg = isEasy
      ? {
          thinkMin: 0.22,
          thinkRange: 0.18,
          pauseChance: 0.22,
          sigChance: 0.12,
          attackChance: 0.56,
          dodgeYousofChance: 0.0,
          dodgeProjChance: 0.0,
          platformChance: 0.5,
          jumpCd: 0.85,
        }
      : isHard
        ? {
            thinkMin: 0.035,
            thinkRange: 0.04,
            pauseChance: 0.0,
            sigChance: 0.58,
            attackChance: 1.0,
            dodgeYousofChance: 1.0,
            dodgeProjChance: 0.72,
            platformChance: 1.0,
            jumpCd: 0.34,
          }
        : {
            thinkMin: 0.09,
            thinkRange: 0.09,
            pauseChance: 0.04,
            sigChance: 0.32,
            attackChance: 0.86,
            dodgeYousofChance: 0.58,
            dodgeProjChance: 0.25,
            platformChance: 0.85,
            jumpCd: 0.55,
          };

    const ai = this.ai;
    ai.thinkTimer -= dt;
    ai.jumpCooldown = Math.max(0, ai.jumpCooldown - dt);

    // Easy/Normal occasional pause
    if (ai.pauseTimer > 0) {
      ai.pauseTimer = Math.max(0, ai.pauseTimer - dt);
      this.inputs[1] = defaultInput();
      return;
    }

    const dx = p1.x - cpu.x;
    const absDx = Math.abs(dx);
    const dy = p1.y - cpu.y;
    const toward = dx >= 0 ? 1 : -1;
    const basicType = cpu.char.basicType;
    const sigType = cpu.char.sigType;

    // Reactive counter: dodge Yousof's Water Polo jump-shot by running underneath & punishing!
    const yousofJumping =
      p1.char.sigType === 'water_polo' &&
      (p1.sigPhase === 'air_hover' || (isHard && p1.sigPhase === 'jump_rise'));
    if (yousofJumping && (isHard || Math.random() < cfg.dodgeYousofChance)) {
      const inp = defaultInput();
      // Target a spot slightly behind Yousof's facing side so his downward-forward shot misses completely
      const underTargetX = p1.x - p1.facing * 55;
      const toUnder = underTargetX - cpu.x;
      if (Math.abs(toUnder) > 18) {
        inp.left = toUnder < 0;
        inp.right = toUnder > 0;
      } else {
        // Face Yousof and prepare to punish as he lands
        inp.left = dx < 0;
        inp.right = dx > 0;
        if (isHard && cpu.sigCooldownTimer <= 0 && (sigType === 'jett_dash' || sigType === 'reyna_dismiss')) {
          inp.sig = true;
        }
      }
      this.inputs[1] = inp;
      return;
    }

    // Handle ongoing soccer charge
    if (ai.soccerHoldTimer > 0) {
      ai.soccerHoldTimer -= dt;
      ai.desiredInput.attack = ai.soccerHoldTimer > 0;
      this.inputs[1] = { ...ai.desiredInput };
      return;
    }

    // Handle ongoing laser/chatter hold
    if (ai.beamHoldTimer > 0) {
      ai.beamHoldTimer -= dt;
      ai.desiredInput.attack = ai.beamHoldTimer > 0 && cpu.holdOverheatTimer <= 0;
      if (basicType === 'chatter_hold') {
        ai.desiredInput.left = dx < -32;
        ai.desiredInput.right = dx > 32;
      } else {
        ai.desiredInput.left = false;
        ai.desiredInput.right = false;
      }
      this.inputs[1] = { ...ai.desiredInput };
      return;
    }

    if (ai.thinkTimer > 0) {
      this.inputs[1] = { ...ai.desiredInput };
      return;
    }

    ai.thinkTimer = cfg.thinkMin + Math.random() * cfg.thinkRange;

    // Occasional brief hesitation on Easy / rare on Normal
    if (cfg.pauseChance > 0 && Math.random() < cfg.pauseChance) {
      ai.pauseTimer = isEasy ? 0.28 + Math.random() * 0.35 : 0.14;
      ai.desiredInput = defaultInput();
      this.inputs[1] = defaultInput();
      return;
    }

    const inp = defaultInput();
    const oppVulnerable = p1.stunTimer > 0 || p1.slowTimer > 0 || p1.hurtStunTimer > 0;

    // Hard/Normal projectile jump/dash evasion
    let dodgingProjectile = false;
    if (cfg.dodgeProjChance > 0 && this.projectiles.length > 0 && ai.jumpCooldown <= 0) {
      for (let i = 0; i < this.projectiles.length; i++) {
        const proj = this.projectiles[i];
        if (proj.ownerIndex === 1) continue;
        const pDx = cpu.x - proj.x;
        const headingToward = pDx * proj.vx > 0;
        const distX = Math.abs(pDx);
        const distY = Math.abs(proj.y - (cpu.y - (cpu.char.stats.height || 88) * 0.5));
        if (headingToward && distX < (isHard ? 210 : 150) && distY < 70) {
          if (Math.random() < cfg.dodgeProjChance) {
            if (isHard && cpu.sigCooldownTimer <= 0 && (sigType === 'jett_dash' || sigType === 'reyna_dismiss')) {
              inp.sig = true;
              inp.left = toward < 0;
              inp.right = toward > 0;
            } else if (cpu.onGround || cpu.jumpsLeft > 0) {
              inp.up = true;
              ai.jumpCooldown = cfg.jumpCd;
            }
            dodgingProjectile = true;
            break;
          }
        }
      }
    }

    // Determine preferred combat range by archetype
    let preferredMin = 42;
    let preferredMax = (cpu.char.stats.basicRange || 64) + (isHard ? 6 : 14);
    if (basicType === 'gun_mag' || basicType === 'money_mag') {
      preferredMin = isHard ? 270 : 230;
      preferredMax = isHard ? 500 : 460;
    } else if (basicType === 'eye_laser') {
      preferredMin = isHard ? 340 : 290;
      preferredMax = isHard ? 740 : 660;
    } else if (basicType === 'soccer_charge') {
      preferredMin = isHard ? 185 : 165;
      preferredMax = isHard ? 420 : 380;
    } else if (basicType === 'chatter_hold') {
      preferredMin = 26;
      preferredMax = (cpu.char.stats.basicRange || 115) * 0.82;
    }

    // If opponent is stunned/slowed on Hard, press advantage tightly!
    if (isHard && oppVulnerable && basicType !== 'eye_laser') {
      preferredMax = Math.min(preferredMax, (cpu.char.stats.basicRange || 70) + 12);
    }

    // Movement toward optimal spacing
    if (!dodgingProjectile) {
      if (absDx > preferredMax) {
        inp.left = toward < 0;
        inp.right = toward > 0;
      } else if (
        absDx < preferredMin &&
        !oppVulnerable &&
        (basicType === 'gun_mag' || basicType === 'money_mag' || basicType === 'eye_laser')
      ) {
        if ((toward > 0 && cpu.x > 160) || (toward < 0 && cpu.x < CANVAS_W - 160)) {
          inp.left = toward > 0;
          inp.right = toward < 0;
        }
      } else if (isHard || Math.random() < (isEasy ? 0.14 : 0.28)) {
        inp.left = toward < 0;
        inp.right = toward > 0;
      }
    }

    // Platform navigation (sharper vertical chasing & drop-throughs on Hard)
    const groundY = this.map?.groundY ?? 610;
    if (!dodgingProjectile && Math.random() < cfg.platformChance) {
      if (dy < -65 && ai.jumpCooldown <= 0 && (cpu.onGround || (isHard && cpu.jumpsLeft > 0 && cpu.vy > 0))) {
        inp.up = true;
        ai.jumpCooldown = cfg.jumpCd;
      } else if (dy > 75 && cpu.onGround && cpu.y < groundY - 10) {
        inp.down = true;
      } else if (Math.random() < (isEasy ? 0.03 : isHard ? 0.1 : 0.06) && cpu.onGround && ai.jumpCooldown <= 0) {
        inp.up = true;
        ai.jumpCooldown = cfg.jumpCd + 0.2;
      }
    }

    // Face opponent cleanly before attacking
    if (absDx > 14 && Math.sign(dx) !== cpu.facing && !inp.left && !inp.right) {
      inp.left = dx < 0;
      inp.right = dx > 0;
    }

    // Signature Ability usage (Hard chains combos & punishes openings)
    const effectiveSigChance = isHard && oppVulnerable ? 0.8 : cfg.sigChance;
    if (!inp.sig && cpu.sigCooldownTimer <= 0 && Math.random() < effectiveSigChance) {
      const canUseSig =
        (sigType === 'jett_dash' && (absDx > 165 || (isHard && absDx < 85 && p1.attackTimer > 0))) ||
        (sigType === 'slide_kick' && absDx > 85 && absDx < 320 && Math.abs(dy) < 60) ||
        (sigType === 'ground_pound' && absDx < (isHard ? 210 : 185)) ||
        (sigType === 'water_polo' && absDx > 125 && absDx < 440) ||
        (sigType === 'basketball_dunk' && absDx < (isHard ? 165 : 140)) ||
        (sigType === 'syrup_grenade' && absDx > 135 && absDx < 500) ||
        (sigType === 'hourglass_stun' && absDx < (cpu.char.stats.sigRange || 480) * 0.92 && p1.stunTimer <= 0.1) ||
        (sigType === 'reyna_dismiss' && (absDx < 175 || (isHard && cpu.hp < cpu.maxHp * 0.45))) ||
        (sigType === 'hypnosis' && absDx < (cpu.char.stats.sigRange || 380) * 0.92 && p1.slowTimer <= 0.1) ||
        (sigType === 'star_grenade' && absDx > 135 && absDx < 540);

      if (canUseSig) {
        inp.sig = true;
      }
    }

    // Basic Attack usage
    if (!inp.sig && Math.sign(dx) === cpu.facing && Math.random() < cfg.attackChance) {
      if (basicType === 'soccer_charge' && absDx < 620 && cpu.basicCooldownTimer <= 0) {
        // Hard charges full volleys at mid-long range and snaps quick passes up close
        ai.soccerHoldTimer = isHard
          ? absDx > 260
            ? 0.65 + Math.random() * 0.32
            : 0.14 + Math.random() * 0.2
          : isEasy
            ? 0.1 + Math.random() * 0.35
            : 0.18 + Math.random() * 0.6;
        inp.attack = true;
      } else if (basicType === 'eye_laser' && Math.abs(dy) < 68 && cpu.holdOverheatTimer <= 0) {
        ai.beamHoldTimer = isHard ? 0.8 + Math.random() * 0.9 : isEasy ? 0.3 + Math.random() * 0.45 : 0.5 + Math.random() * 0.85;
        inp.attack = true;
      } else if (
        basicType === 'chatter_hold' &&
        absDx < (cpu.char.stats.basicRange || 115) + 16 &&
        Math.abs(dy) < 68 &&
        cpu.holdOverheatTimer <= 0
      ) {
        ai.beamHoldTimer = isHard ? 0.65 + Math.random() * 0.75 : isEasy ? 0.25 + Math.random() * 0.4 : 0.4 + Math.random() * 0.7;
        inp.attack = true;
      } else if ((basicType === 'gun_mag' || basicType === 'money_mag') && Math.abs(dy) < 74 && absDx < 740) {
        inp.attack = true;
      } else if (absDx <= (cpu.char.stats.basicRange || 64) + (isHard ? 32 : 24) && Math.abs(dy) < 76) {
        inp.attack = true;
      }
    }

    ai.desiredInput = inp;
    this.inputs[1] = { ...inp };
  }

  // ---------------------------------------------------------------------------
  // HUD Snapshot Emission
  // ---------------------------------------------------------------------------

  _buildPlayerHud(f) {
    const stats = f.char.stats;
    const activeReload = Math.max(0, f.reloadTimer, f.holdOverheatTimer);
    return {
      id: f.id,
      name: f.char.name,
      hp: Math.max(0, Math.round(f.hp * 10) / 10),
      maxHp: f.maxHp,
      stocks: f.stocks ?? this.maxStocks,
      maxStocks: f.maxStocks ?? this.maxStocks,
      respawnInvulnTimer: Math.max(0, f.respawnInvulnTimer || 0),
      sigCooldown: Math.max(0, f.sigCooldownTimer),
      sigMaxCooldown: stats.sigCooldown || 5,
      ammo: f.ammo,
      maxAmmo: f.maxAmmo,
      reloadTimer: activeReload,
      reloadMax: stats.basicReloadTime || 0,
      reloading: f.reloadTimer > 0,
      holdMeter: f.holdTimer,
      holdTimer: f.holdTimer,
      holdMax: stats.basicHoldMaxTime || 0,
      holdOverheatTimer: Math.max(0, f.holdOverheatTimer),
      overheatTimer: Math.max(0, f.holdOverheatTimer),
      overheated: f.holdOverheatTimer > 0,
      stunTimer: Math.max(0, f.stunTimer),
      stunSource: f.stunSource,
      slowTimer: Math.max(0, f.slowTimer),
      slowSource: f.slowSource,
      dismissTimer: Math.max(0, f.dismissTimer),
      chargeRatio: f.chargeRatio,
    };
  }

  _emitHud(force) {
    if (!this.onHudUpdate) return;
    if (!force && this.fighters.length < 2) return;
    const p1 = this._buildPlayerHud(this.fighters[0]);
    const p2 = this._buildPlayerHud(this.fighters[1]);
    this.onHudUpdate({
      time: this.elapsedTime,
      mode: this.mode,
      cpuDifficulty: this.cpuDifficulty,
      paused: this.paused,
      roundOver: this.roundOver,
      winnerIndex: this.winnerIndex,
      players: [p1, p2],
      p1,
      p2,
    });
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  _drawCoverImage(ctx, img, targetW, targetH) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const scale = Math.max(targetW / iw, targetH / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const dx = (targetW - dw) * 0.5;
    const dy = (targetH - dh) * 0.5;
    ctx.drawImage(img, dx, dy, dw, dh);
  }

  _render() {
    const ctx = this.ctx;
    ctx.save();

    // Screen shake offset
    if (this.shakeIntensity > 0 && this.shakeTimer > 0) {
      const mag = this.shakeIntensity * clamp(this.shakeTimer / 0.25, 0.2, 1);
      const ox = (Math.random() - 0.5) * 2 * mag;
      const oy = (Math.random() - 0.5) * 2 * mag;
      ctx.translate(ox, oy);
    }

    // 1. Map background (painted stage image when loaded, otherwise maps.js procedural background) & platforms
    const stageImg = typeof getStageImage === 'function' ? getStageImage(this.map?.id) : null;
    if (stageImg && stageImg.complete && stageImg.naturalWidth > 0) {
      this._drawCoverImage(ctx, stageImg, CANVAS_W, CANVAS_H);
    } else {
      drawMapBackground(ctx, this.map, CANVAS_W, CANVAS_H, this.elapsedTime);
    }
    drawMapPlatforms(ctx, this.map, this.elapsedTime);

    // 2. Ground-level effects (e.g. syrup puddles)
    const groundEffects = [];
    const fgEffects = [];
    for (let i = 0; i < this.effects.length; i++) {
      if (this.effects[i].type === 'syrup_puddle') {
        groundEffects.push(this.effects[i]);
      } else {
        fgEffects.push(this.effects[i]);
      }
    }
    if (groundEffects.length > 0) {
      drawEffects(ctx, groundEffects, this.elapsedTime);
    }

    // 3. Fighters
    for (let i = 0; i < this.fighters.length; i++) {
      drawFighter(ctx, this.fighters[i], this.elapsedTime);
    }

    // 4. Projectiles, Foreground Effects, Particles
    if (this.projectiles.length > 0) {
      drawProjectiles(ctx, this.projectiles, this.elapsedTime);
    }
    if (fgEffects.length > 0) {
      drawEffects(ctx, fgEffects, this.elapsedTime);
    }
    if (this.particles.length > 0) {
      drawParticles(ctx, this.particles);
    }

    ctx.restore();
  }
}
