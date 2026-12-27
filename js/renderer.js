/**
 * Friend Fighters — Rayman Legends (UbiArt) Cutout Puppet & VFX Renderer
 *
 * Renders all 10 friends using their real hand-painted transparent PNG cutout parts
 * from rig_loader.js (with hierarchical torso->neck->head anchoring, spring momentum,
 * volume-preserving squash-and-stretch, telescopic punch smears, offscreen tinted
 * afterimages, Reyna Dismiss cyan-violet ghost outlines, and all 10 signature props).
 *
 * Mobile-optimized 60fps Canvas 2D ES Module — ZERO per-frame shadowBlur.
 *
 * Exports:
 *   - drawFighter(ctx, fighter, time)
 *   - drawShowcasePuppet(ctx, charId, x, y, scale, time, opts)
 *   - drawProjectiles(ctx, projectiles, time)
 *   - drawParticles(ctx, particles)
 *   - drawEffects(ctx, effects, time)
 */

import { getRig, getTintedPart, CHARACTER_IDS } from './rig_loader.js';

const OUTLINE = '#18181b';
const CANONICAL_RIG_HEIGHT = 365;
const KEYCAP_LABELS = ['ESC', 'W', 'A', 'S', 'D', 'F', 'G', 'CTRL', 'ALT', 'SHIFT', 'E', 'Q', 'TAB', 'ENT'];

// Canonical showcase-scale part sizing (matching verified sherif-viewer proportions)
const CANONICAL_PART_SPEC = {
  head_idle:   { targetH: 176, maxW: 255, layoutKey: 'headScale' },
  head_attack: { targetH: 176, maxW: 255, layoutKey: 'headScale' },
  head_hit:    { targetH: 178, maxW: 255, layoutKey: 'headScale' },
  torso:       { targetH: 142, maxW: 225, layoutKey: 'torsoScale' },
  fist_back:   { targetH: 80,  maxW: 128, layoutKey: 'fistScale' },
  fist_front:  { targetH: 76,  maxW: 124, layoutKey: 'fistScale' },
  fist_punch:  { targetW: 132, maxH: 112, layoutKey: 'fistScale' },
  shoe_back:   { targetH: 72,  maxW: 132, layoutKey: 'shoeScale' },
  shoe_front:  { targetH: 71,  maxW: 132, layoutKey: 'shoeScale' },
  jett_wind:   { targetW: 264, maxH: 200, layoutKey: null },
};

// Character-specific sizing for each friend's `special` painted prop sprite
const SPECIAL_PROP_SPEC = {
  sherif:          { targetW: 264, maxH: 200 },
  hasan:           { targetMax: 94 },
  ahmad:           { targetMax: 158 },
  yousof:          { targetMax: 94 },
  amr:             { targetMax: 102 },
  youssef_kadieb:  { targetW: 116, maxH: 96 },
  yousef_helal:    { targetW: 110, maxH: 92 },
  youssef_sharara: { targetW: 162, maxH: 105 },
  ayah:            { targetMax: 116 },
  mariam:          { targetMax: 108 },
};

// Fallback silhouette colors if an individual PNG hasn't decoded yet
const FALLBACK_COLORS = {
  sherif:          { main: '#94a3b8', accent: '#38bdf8', skin: '#d9a47c' },
  hasan:           { main: '#dc2626', accent: '#ffffff', skin: '#d89f78' },
  ahmad:           { main: '#b45309', accent: '#d97706', skin: '#c58b60' },
  yousof:          { main: '#f8fafc', accent: '#0ea5e9', skin: '#cfa074' },
  amr:             { main: '#18181b', accent: '#eab308', skin: '#f0cdb2' },
  youssef_kadieb:  { main: '#374151', accent: '#f59e0b', skin: '#c99368' },
  yousef_helal:    { main: '#f8fafc', accent: '#10b981', skin: '#a97149' },
  youssef_sharara: { main: '#5c3a21', accent: '#a855f7', skin: '#e8bfa0' },
  ayah:            { main: '#ec4899', accent: '#f8fafc', skin: '#deb08e' },
  mariam:          { main: '#f5efe6', accent: '#818cf8', skin: '#cb956d' },
};

// Non-mutating per-fighter inertial spring tracker (keeps engine state untouched for netcode)
const _springState = new WeakMap();

// ---------------------------------------------------------------------------
// Math & Easing Helpers
// ---------------------------------------------------------------------------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeOutCubic(t) {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function easeInOutSine(t) {
  return 0.5 - 0.5 * Math.cos(clamp(t, 0, 1) * Math.PI);
}

function squashStretch(amount) {
  const sx = clamp(1 + amount, 0.62, 1.48);
  return { sx, sy: 1 / sx };
}

function hashIdPhase(id) {
  const idx = CHARACTER_IDS.indexOf(id);
  return idx >= 0 ? idx * 1.13 : 0.4;
}

function isImgReady(img) {
  return Boolean(img && ((img.naturalWidth && img.naturalWidth > 0) || (img.width && img.width > 0)));
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) * 0.5, Math.abs(h) * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function draw4PointStar(ctx, x, y, outerR, innerR, rot = 0) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = rot + (i * Math.PI) / 4;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function draw5PointStar(ctx, x, y, outerR, innerR, rot = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawComicStarburst(ctx, x, y, outerR, innerR, spikes = 9, rot = 0) {
  ctx.beginPath();
  const total = spikes * 2;
  for (let i = 0; i < total; i++) {
    const a = rot + (i * Math.PI) / spikes;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawSpiral(ctx, cx, cy, maxR, turns, startAngle) {
  const steps = 28;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const angle = startAngle + t * turns * Math.PI * 2;
    const r = t * maxR;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

function strokeTaperedArc(ctx, radius, startA, endA, maxWidth, color) {
  const steps = 10;
  const outerX = [];
  const outerY = [];
  const innerX = [];
  const innerY = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = lerp(startA, endA, t);
    const w = Math.sin(t * Math.PI) * maxWidth * 0.5;
    const c = Math.cos(a);
    const s = Math.sin(a);
    outerX.push(c * (radius + w));
    outerY.push(s * (radius + w));
    innerX.push(c * (radius - w));
    innerY.push(s * (radius - w));
  }

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(outerX[0], outerY[0]);
  for (let i = 1; i <= steps; i++) ctx.lineTo(outerX[i], outerY[i]);
  for (let i = steps; i >= 0; i--) ctx.lineTo(innerX[i], innerY[i]);
  ctx.closePath();
  ctx.fill();
}

function drawSmearRibbon(ctx, x1, y1, cx, cy, x2, y2, width, color, coreColor = '#ffffff') {
  const steps = 8;
  const leftPts = [];
  const rightPts = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const px = mt * mt * x1 + 2 * mt * t * cx + t * t * x2;
    const py = mt * mt * y1 + 2 * mt * t * cy + t * t * y2;

    const tx = 2 * mt * (cx - x1) + 2 * t * (x2 - cx);
    const ty = 2 * mt * (cy - y1) + 2 * t * (y2 - cy);
    const len = Math.hypot(tx, ty) || 1;
    const nx = -ty / len;
    const ny = tx / len;

    const taper = Math.sin(t * Math.PI) * (0.35 + 0.65 * t) * width * 0.5;
    leftPts.push([px + nx * taper, py + ny * taper]);
    rightPts.push([px - nx * taper, py - ny * taper]);
  }

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(leftPts[0][0], leftPts[0][1]);
  for (let i = 1; i <= steps; i++) ctx.lineTo(leftPts[i][0], leftPts[i][1]);
  for (let i = steps; i >= 0; i--) ctx.lineTo(rightPts[i][0], rightPts[i][1]);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = coreColor;
  ctx.lineWidth = Math.max(2, width * 0.22);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.quadraticCurveTo(cx, cy, x2, y2);
  ctx.stroke();
}

function getEffectProgress(e) {
  if (typeof e.progress === 'number') return clamp(e.progress, 0, 1);
  if (typeof e.age === 'number' && typeof e.duration === 'number' && e.duration > 0) {
    return clamp(e.age / e.duration, 0, 1);
  }
  if (typeof e.life === 'number' && typeof e.maxLife === 'number' && e.maxLife > 0) {
    return clamp(1 - e.life / e.maxLife, 0, 1);
  }
  if (typeof e.timer === 'number' && typeof e.duration === 'number' && e.duration > 0) {
    return clamp(1 - e.timer / e.duration, 0, 1);
  }
  if (typeof e.timer === 'number' && typeof e.maxTimer === 'number' && e.maxTimer > 0) {
    return clamp(1 - e.timer / e.maxTimer, 0, 1);
  }
  return 0.5;
}

// ---------------------------------------------------------------------------
// Rig Geometry & Part Sizing (Canonical 365px-tall Rayman Rig Space)
// ---------------------------------------------------------------------------

function resolvePartMetrics(rig, partKey) {
  const meta = rig.parts?.[partKey] || rig.parts?.head_idle || { w: 180, h: 180, pivotX: 0.5, pivotY: 0.5 };
  const img = rig.images?.[partKey] || null;
  const nw = Math.max(1, (isImgReady(img) ? (img.naturalWidth || img.width) : meta.w) || 180);
  const nh = Math.max(1, (isImgReady(img) ? (img.naturalHeight || img.height) : meta.h) || 180);
  const layout = rig.layout || { scale: 1, headScale: 1, torsoScale: 1, fistScale: 1, shoeScale: 1 };

  const pivotX = Number.isFinite(meta.pivotX) ? meta.pivotX : 0.5;
  const pivotY = Number.isFinite(meta.pivotY) ? meta.pivotY : 0.5;

  let s = 1;
  if (partKey === 'special') {
    const spec = SPECIAL_PROP_SPEC[rig.id] || { targetMax: 112 };
    if (spec.targetW) {
      s = spec.targetW / nw;
      if (spec.maxH && nh * s > spec.maxH) s = spec.maxH / nh;
    } else if (spec.targetMax) {
      s = spec.targetMax / Math.max(nw, nh);
    } else {
      s = 112 / Math.max(nw, nh);
    }
  } else if (partKey === 'head_idle' || partKey === 'head_attack' || partKey === 'head_hit') {
    const spec = CANONICAL_PART_SPEC[partKey];
    const mult = layout.headScale || 1;
    // Normalize by above-chin height (canonical 155px above chin, matching Sherif 176 * 0.887)
    // so long cascading hair below the chin (e.g. Mariam pivotY=0.67) keeps identical face size!
    const effPivotY = clamp(pivotY, 0.55, 0.96);
    const targetAboveChin = (spec.targetH * 0.885) * mult;
    s = targetAboveChin / (nh * effPivotY);
    if (spec.maxW && nw * s > spec.maxW * mult) s = (spec.maxW * mult) / nw;
  } else {
    const spec = CANONICAL_PART_SPEC[partKey] || { targetH: 120, maxW: 180, layoutKey: null };
    const mult = spec.layoutKey ? (layout[spec.layoutKey] || 1) : 1;
    if (spec.targetW) {
      s = (spec.targetW * mult) / nw;
      if (spec.maxH && nh * s > spec.maxH * mult) s = (spec.maxH * mult) / nh;
    } else {
      s = (spec.targetH * mult) / nh;
      if (spec.maxW && nw * s > spec.maxW * mult) s = (spec.maxW * mult) / nw;
    }
  }

  return {
    key: partKey,
    img: isImgReady(img) ? img : null,
    w: nw * s,
    h: nh * s,
    pivotX,
    pivotY,
  };
}

/**
 * Exact resting pivot Y so a shoe's sole rests cleanly at `soleY` (0 = ground).
 */
function shoePivotYForSole(partMetrics, soleY = 0) {
  if (!partMetrics) return soleY - 52;
  return soleY - (1 - partMetrics.pivotY) * partMetrics.h;
}

function getFighterSpring(fighter, time) {
  let sp = _springState.get(fighter);
  if (!sp) {
    sp = {
      lagX: 0,
      lagY: 0,
      headLagX: 0,
      runCycle: 0,
      lastTime: time,
    };
    _springState.set(fighter, sp);
  }
  const dt = clamp(time - sp.lastTime, 0, 0.05);
  sp.lastTime = time;

  if (dt > 0) {
    const facing = fighter.facing === -1 ? -1 : 1;
    const vx = fighter.vx || 0;
    const vy = fighter.vy || 0;
    const targetLagX = clamp(-vx * 0.055 * facing, -30, 30);
    const targetLagY = clamp(-vy * 0.032, -26, 26);
    const k = clamp(12 * dt, 0, 1);
    sp.lagX = lerp(sp.lagX, targetLagX, k);
    sp.lagY = lerp(sp.lagY, targetLagY, k);
    sp.headLagX = lerp(sp.headLagX, targetLagX * 0.35, k);

    if (fighter.onGround && Math.abs(vx) > 30) {
      const rate = clamp(Math.abs(vx) / 360, 0.4, 1.45) / 0.54;
      sp.runCycle = (sp.runCycle + dt * rate) % 1;
    }
  }

  return sp;
}

/**
 * Evaluates a single telescopic Rayman punch curve (phase p in [0, 1]).
 */
function evalPunchChannel(p, maxExt = 178, heightVariant = 0) {
  let ext = 0;
  let arcY = 0;
  let sx = 1;
  let sy = 1;
  let rot = 0;
  let usePunchSprite = false;

  if (p < 0.16) {
    const u = easeInOutSine(p / 0.16);
    ext = -34 * u;
    arcY = 10 * u;
    sx = lerp(1, 0.88, u);
    sy = lerp(1, 1.12, u);
    rot = -0.30 * u;
  } else if (p < 0.38) {
    const u = easeOutCubic((p - 0.16) / 0.22);
    ext = lerp(-34, maxExt, u);
    arcY = heightVariant * u - Math.sin(u * Math.PI) * 14;
    sx = lerp(1.36, 1.22, u);
    sy = lerp(0.78, 0.90, u);
    rot = lerp(-0.14, 0.04, u);
    usePunchSprite = u > 0.18;
  } else if (p < 0.58) {
    const u = (p - 0.38) / 0.20;
    const vibe = Math.sin(u * Math.PI * 4) * (1 - u) * 5;
    ext = maxExt + vibe;
    arcY = heightVariant + Math.cos(u * Math.PI * 3) * (1 - u) * 3;
    const pop = 1 + (1 - u) * 0.15;
    sx = 1.16 * pop;
    sy = 0.95 * pop;
    rot = 0.05 * (1 - u);
    usePunchSprite = true;
  } else {
    const u = easeInOutSine((p - 0.58) / 0.42);
    ext = lerp(maxExt, 0, u);
    arcY = lerp(heightVariant, 0, u);
    sx = lerp(1.12, 1.0, u);
    sy = lerp(0.92, 1.0, u);
    rot = lerp(0.06, 0, u);
    usePunchSprite = u < 0.34;
  }

  return { ext, arcY, sx, sy, rot, usePunchSprite };
}

// ---------------------------------------------------------------------------
// Full Rayman Pose Evaluation (All States + All 10 Custom Signature Kits)
// ---------------------------------------------------------------------------

function createBasePose(rig, time, phaseOffset = 0) {
  const shoeBackM = resolvePartMetrics(rig, 'shoe_back');
  const shoeFrontM = resolvePartMetrics(rig, 'shoe_front');
  const shoeBackRestY = shoePivotYForSole(shoeBackM, -4);
  const shoeFrontRestY = shoePivotYForSole(shoeFrontM, 2);

  const a = ((time + phaseOffset) / 1.6) * Math.PI * 2;
  const beat = a * 2;
  const bob = Math.sin(beat) * 7.5 + Math.sin(beat * 2 - 0.6) * 1.4;
  const headLagBob = Math.sin(beat - 0.65) * 8.5;
  const breath = Math.sin(beat - 0.25) * 0.036;
  const sq = squashStretch(breath);

  const fistSpread = rig.id === 'ahmad' ? 0.68 : 1.0;

  return {
    headKey: 'head_idle',
    fistBackKey: 'fist_back',
    fistFrontKey: 'fist_front',
    fistBackInFront: false,
    hideFistFront: false,
    hideFistBack: false,
    wispIntensity: rig.id === 'sherif' ? 0.9 : 0,

    torso: { x: 0, y: -168 + bob, rot: Math.sin(a) * 0.042, sx: sq.sx, sy: sq.sy },
    head: { dx: 0, dy: (headLagBob - bob) * 0.65, rot: Math.sin(a - 0.5) * 0.07 + Math.sin(beat - 0.9) * 0.025, sx: 1, sy: 1 },
    fistBack: { x: (-112 + Math.cos(a) * 10) * fistSpread, y: -194 + Math.sin(a * 2) * 8 + bob * 0.55, rot: -0.08 + Math.sin(a) * 0.12, sx: 1, sy: 1 },
    fistFront: { x: (112 - Math.cos(a + 0.5) * 11) * fistSpread, y: -146 + Math.sin(a * 2 + Math.PI) * 8.5 + bob * 0.5, rot: 0.06 - Math.sin(a + 0.4) * 0.11, sx: 1, sy: 1 },
    shoeBack: { x: -58, y: shoeBackRestY, rot: Math.sin(a) * 0.025, sx: 1, sy: 1, flipX: false },
    shoeFront: { x: 56, y: shoeFrontRestY, rot: -Math.sin(a) * 0.025, sx: 1, sy: 1, flipX: false },

    shoeBackRestY,
    shoeFrontRestY,

    // Optional special painted prop attachment (rendered in local rig space!)
    prop: null, // { key, x, y, rot, sx, sy, alpha, layer: 'behind'|'mid'|'front', flipX }

    // Character-specific local VFX overlays
    vfx: {
      punchSmear: null,      // { x1, y1, cx, cy, x2, y2, width, color, impactX, impactY, impactPop }
      kickArc: 0,            // Yousof Taekwondo crescent
      soccerCharge: 0,       // Hasan charge ratio
      slideKick: false,      // Hasan turf spray
      gorillaGlow: 0,        // Ahmad heavy fist glow
      groundPoundSlam: false,// Ahmad descending shock
      waterPoloAura: 0,      // Yousof water polo hover aura
      dunkAura: 0,           // Amr slam dunk glow
      cameraFlash: 0,        // Kadieb DSLR flash pop
      cashBurst: 0,          // Helal cash blast sparkle
      hourglassAura: 0,      // Helal golden cast aura
      glassesGlint: 0,       // Sharara glasses tap glint
      chatterPulse: 0,       // Ayah non-stop chatter rings
      hypnosisAura: 0,       // Ayah hypnosis spiral aura
      eyeLaser: false,       // Mariam glowing cosmic eyes
      starGrenadeAura: 0,    // Mariam stardust orb aura
      jettWindAlpha: 0,      // Sherif jett_wind sprite overlay
    },
  };
}

function evaluateFighterPose(rig, fighter, time) {
  const id = fighter.id || rig.id;
  const state = fighter.state || 'idle';
  const phaseOffset = (fighter.playerIndex || 0) * 1.45 + hashIdPhase(id) * 0.2;
  const pose = createBasePose(rig, time, phaseOffset);
  const sp = getFighterSpring(fighter, time);

  const attackDur = Math.max(0.08, fighter.attackDuration || 0.22);
  const attackProg = fighter.attackTimer > 0 ? clamp(1 - fighter.attackTimer / attackDur, 0, 1) : 0;
  const sigDur = Math.max(0.12, fighter.sigDuration || 0.45);
  const sigProg = fighter.sigTimer > 0 ? clamp(1 - fighter.sigTimer / sigDur, 0, 1) : 0;
  const sigPhase = fighter.sigPhase || 'none';

  // -------------------------------------------------------------------------
  // 1. Base Locomotion States (run, jump, fall, hit, ko)
  // -------------------------------------------------------------------------
  if (state === 'ko') {
    pose.headKey = 'head_hit';
    pose.wispIntensity = 0;
    const tumble = Math.sin(time * 7) * 0.08;
    pose.torso = { x: -24, y: -74, rot: -1.38 + tumble, sx: 1.06, sy: 0.94 };
    pose.head = { dx: -16, dy: -8, rot: -0.25, sx: 1, sy: 1 };
    pose.fistBack = { x: -135, y: -115, rot: -1.4, sx: 1, sy: 1 };
    pose.fistFront = { x: 75, y: -42, rot: 1.15, sx: 1, sy: 1 };
    pose.shoeBack = { x: 92, y: pose.shoeBackRestY - 12, rot: 1.05, sx: 1, sy: 1, flipX: false };
    pose.shoeFront = { x: 138, y: pose.shoeFrontRestY - 4, rot: 1.25, sx: 1, sy: 1, flipX: false };
    return pose;
  }

  if (state === 'hit' || (fighter.stunTimer || 0) > 0 || (fighter.hurtStunTimer || 0) > 0) {
    pose.headKey = 'head_hit';
    pose.wispIntensity = id === 'sherif' ? 0.25 : 0;
    const wobble = Math.sin(time * 24) * ((fighter.stunTimer || 0) > 0 ? 0.14 : 0.08);
    const scatter = (fighter.hurtStunTimer || 0) > 0 ? 1.0 : 0.42;
    const sq = squashStretch(-0.14 * scatter);

    pose.torso.x = -18 * scatter;
    pose.torso.y = -168 + 8 * Math.sin(time * 16);
    pose.torso.rot = -0.36 * scatter + wobble;
    pose.torso.sx = sq.sx;
    pose.torso.sy = sq.sy;

    pose.head.dx = -12 * scatter;
    pose.head.dy = -8 * scatter;
    pose.head.rot = -0.30 * scatter - wobble * 1.4;

    pose.fistBack.x = -112 - 52 * scatter;
    pose.fistBack.y = -194 - 46 * scatter;
    pose.fistBack.rot = -0.95 * scatter;

    pose.fistFront.x = 112 + 48 * scatter;
    pose.fistFront.y = -146 - 56 * scatter;
    pose.fistFront.rot = 1.05 * scatter;

    pose.shoeBack.x = -58 - 28 * scatter;
    pose.shoeBack.y = pose.shoeBackRestY + 10 * scatter;
    pose.shoeBack.rot = -0.58 * scatter;

    pose.shoeFront.x = 56 + 26 * scatter;
    pose.shoeFront.y = pose.shoeFrontRestY - 10 * scatter;
    pose.shoeFront.rot = -0.68 * scatter;
    return pose;
  }

  if (state === 'run') {
    const a = sp.runCycle * Math.PI * 2;
    const bounce = -Math.abs(Math.sin(a)) * 16;
    const headBounceLag = -Math.abs(Math.sin(a - 0.35)) * 17;
    const sq = squashStretch(Math.cos(a * 2) * 0.07);

    pose.wispIntensity = id === 'sherif' ? 0.72 : 0;
    pose.torso.x = 10;
    pose.torso.y = -164 + bounce;
    pose.torso.rot = 0.26 + Math.sin(a * 2) * 0.055;
    pose.torso.sx = sq.sx;
    pose.torso.sy = sq.sy;

    pose.head.dx = 4;
    pose.head.dy = (headBounceLag - bounce) * 0.65;
    pose.head.rot = -0.13 + Math.sin(a * 2 - 0.5) * 0.045;

    const strideX = 82;
    const strideLift = 52;
    const evalShoe = (phase, restY, flipInSprint) => {
      const s = Math.sin(phase);
      const c = Math.cos(phase);
      const lift = s < 0 ? s * strideLift : 0;
      const rot = s < 0
        ? (c > 0 ? -0.34 * Math.abs(c) : 0.44 * Math.abs(c))
        : lerp(0.18, -0.04, (c + 1) * 0.5);
      const spd = Math.abs(s);
      return {
        x: c * strideX,
        y: restY + lift,
        rot,
        sx: 1 + spd * 0.11,
        sy: 1 - spd * 0.08,
        flipX: flipInSprint,
      };
    };

    pose.shoeBack = evalShoe(a + Math.PI, pose.shoeBackRestY + 2, id === 'sherif');
    pose.shoeFront = evalShoe(a, pose.shoeFrontRestY, false);

    pose.fistFront.x = 60 - Math.cos(a) * 68;
    pose.fistFront.y = -142 - Math.sin(a) * 32 + bounce * 0.45;
    pose.fistFront.rot = 0.26 - Math.cos(a) * 0.42;

    pose.fistBack.x = -24 + Math.cos(a) * 68;
    pose.fistBack.y = -164 + Math.sin(a) * 32 + bounce * 0.45;
    pose.fistBack.rot = -0.15 + Math.cos(a) * 0.40;
  } else if (state === 'jump' || state === 'fall' || !fighter.onGround) {
    const vy = fighter.vy || 0;
    const rising = vy < 0;
    const isGliding = !fighter.onGround && vy > 20 && vy <= 195 && sigPhase === 'none';
    const speedTilt = clamp(((fighter.vx || 0) * (fighter.facing === -1 ? -1 : 1)) / 420, -1, 1) * 0.20;

    const ahmadSpread = id === 'ahmad' ? 0.68 : 1.0;

    if (isGliding) {
      const wave = Math.sin(time * 15);
      pose.torso.y = -168 + wave * 6;
      pose.torso.rot = 0.08 + speedTilt * 0.6;
      pose.fistBack.x = (-142 + Math.cos(time * 12) * 10) * ahmadSpread;
      pose.fistBack.y = -236 + wave * 12;
      pose.fistBack.rot = -0.48;
      pose.fistFront.x = (142 - Math.cos(time * 12) * 10) * ahmadSpread;
      pose.fistFront.y = -216 - wave * 12;
      pose.fistFront.rot = 0.48;
      pose.shoeBack.x = -62;
      pose.shoeBack.y = pose.shoeBackRestY + 20 + wave * 6;
      pose.shoeBack.rot = 0.35 + wave * 0.2;
      pose.shoeFront.x = 58;
      pose.shoeFront.y = pose.shoeFrontRestY + 20 - wave * 6;
      pose.shoeFront.rot = 0.35 - wave * 0.2;
      pose.wispIntensity = id === 'sherif' ? 1.45 : 0;
    } else {
      const stretchAmt = rising ? -0.16 * clamp(-vy / 720, 0, 1) : -0.10 * clamp(vy / 820, 0, 1);
      const sq = squashStretch(stretchAmt);
      pose.torso.rot = (rising ? -0.08 : 0.12) + speedTilt;
      pose.torso.sx = sq.sx;
      pose.torso.sy = sq.sy;
      pose.fistBack.x = -124 * ahmadSpread;
      pose.fistBack.y = rising ? -246 : -230;
      pose.fistBack.rot = -0.35;
      pose.fistFront.x = 124 * ahmadSpread;
      pose.fistFront.y = rising ? -216 : -196;
      pose.fistFront.rot = 0.32;
      pose.shoeBack.y = pose.shoeBackRestY + (rising ? 22 : 12);
      pose.shoeFront.y = pose.shoeFrontRestY + (rising ? 24 : 10);
      pose.shoeBack.rot = rising ? 0.36 : 0.18;
      pose.shoeFront.rot = rising ? 0.42 : 0.14;
      pose.wispIntensity = id === 'sherif' ? 1.05 : 0;
    }
  }

  // Apply inertial spring momentum to floating limbs during standard movement
  if (sigPhase !== 'dash' && sigPhase !== 'slide') {
    pose.fistBack.x += sp.lagX;
    pose.fistBack.y += sp.lagY;
    pose.fistFront.x += sp.lagX;
    pose.fistFront.y += sp.lagY;
    pose.head.dx += sp.headLagX;
  }

  // -------------------------------------------------------------------------
  // 2. Holding / Charging Basic Attacks (Hasan, Ayah, Mariam)
  // -------------------------------------------------------------------------
  if (fighter.isChargingSoccer || (id === 'hasan' && (fighter.chargeRatio || 0) > 0.02)) {
    const c = clamp(fighter.chargeRatio || 0, 0, 1);
    pose.headKey = 'head_attack';
    pose.torso.rot = -0.22 * c;
    pose.torso.x = -14 * c;
    const sq = squashStretch(0.14 * c);
    pose.torso.sx *= sq.sx;
    pose.torso.sy *= sq.sy;

    // Wind up front cleat back & spin glowing soccer ball right beside cleat!
    pose.shoeFront.x = lerp(56, -54, c);
    pose.shoeFront.y = pose.shoeFrontRestY - 22 * c;
    pose.shoeFront.rot = 0.55 * c;
    pose.fistFront.x = 118 + 20 * c;
    pose.fistFront.y = -175;
    pose.fistBack.x = -126 - 18 * c;
    pose.fistBack.y = -205;

    pose.prop = {
      key: 'special',
      x: 108,
      y: -48 - Math.sin(time * 14) * (4 + c * 6),
      rot: time * (8 + c * 18),
      sx: 0.92 + c * 0.24,
      sy: 0.92 + c * 0.24,
      alpha: 1,
      layer: 'front',
    };
    pose.vfx.soccerCharge = Math.max(0.15, c);
  } else if (fighter.isHoldingBasic && id === 'ayah') {
    pose.headKey = 'head_attack';
    const chatterBeat = Math.sin(time * 28);
    pose.torso.x = 18;
    pose.torso.rot = 0.16 + chatterBeat * 0.05;
    pose.head.dx = 14 + Math.abs(chatterBeat) * 8;
    pose.head.rot = -0.06 + chatterBeat * 0.09;
    pose.fistFront.x = 136 + Math.sin(time * 26) * 20;
    pose.fistFront.y = -168 + Math.cos(time * 26) * 22;
    pose.fistFront.rot = 0.25 + chatterBeat * 0.35;
    pose.fistBack.x = 72 + Math.cos(time * 24) * 18;
    pose.fistBack.y = -132 - Math.sin(time * 24) * 18;
    pose.fistBackInFront = true;
    pose.vfx.chatterPulse = 1;
  } else if (fighter.isHoldingBasic && id === 'mariam') {
    pose.headKey = 'head_attack';
    // Dip stance slightly so Mariam's painted eyes align dead-on with engine laser_beam!
    pose.torso.x = 12;
    pose.torso.y = -148 + Math.sin(time * 22) * 2;
    pose.torso.rot = 0.10;
    pose.head.dx = 14;
    pose.head.dy = 12;
    pose.head.rot = -0.04;
    pose.fistFront.x = 96;
    pose.fistFront.y = -176 + Math.sin(time * 18) * 5;
    pose.fistFront.rot = 0.22;
    pose.fistBack.x = -118;
    pose.fistBack.y = -182 - Math.sin(time * 18) * 5;
    pose.fistBack.rot = -0.28;
    pose.vfx.eyeLaser = true;
  }

  // -------------------------------------------------------------------------
  // 3. Active Basic Attacks (All 10 Characters!)
  // -------------------------------------------------------------------------
  if (state === 'attack' && !fighter.isChargingSoccer) {
    pose.headKey = 'head_attack';
    const strike = Math.sin(attackProg * Math.PI);

    if (id === 'sherif' || id === 'amr') {
      const isSherif = id === 'sherif';
      const reach = isSherif ? 186 : 235;
      const alt = typeof fighter.comboStep === 'number'
        ? (fighter.comboStep % 2 === 0)
        : (Math.floor(time * 14) % 2 === 0);
      const ch = evalPunchChannel(attackProg, reach, alt ? -8 : -32);
      const drive = clamp(ch.ext / reach, 0, 1);
      const sq = squashStretch(drive * 0.12);

      pose.wispIntensity = isSherif ? 1.35 : 0;
      pose.torso.x += 12 + drive * 22;
      pose.torso.rot = 0.16 + (alt ? 0.14 : -0.10) * drive;
      pose.torso.sx *= sq.sx;
      pose.torso.sy *= sq.sy;
      pose.head.dx += 8 + drive * 8;
      pose.head.rot = -0.06 + (alt ? 0.06 : -0.06) * drive;

      const punchSpriteKey = (isSherif && rig.images?.fist_punch) ? 'fist_punch' : null;

      if (alt) {
        pose.fistFrontKey = (ch.usePunchSprite && punchSpriteKey) ? 'fist_punch' : 'fist_front';
        pose.fistFront.x = (ch.usePunchSprite && punchSpriteKey ? 82 : 106) + ch.ext;
        pose.fistFront.y = -152 + ch.arcY;
        pose.fistFront.sx = ch.sx;
        pose.fistFront.sy = ch.sy;
        pose.fistFront.rot = ch.rot;

        pose.fistBack.x = -86;
        pose.fistBack.y = -188;
      } else {
        pose.fistBackKey = (ch.usePunchSprite && punchSpriteKey) ? 'fist_punch' : 'fist_back';
        pose.fistBackInFront = ch.ext > 45;
        pose.fistBack.x = (ch.usePunchSprite && punchSpriteKey ? 72 : 42) + ch.ext;
        pose.fistBack.y = -184 + ch.arcY;
        pose.fistBack.sx = ch.sx;
        pose.fistBack.sy = ch.sy;
        pose.fistBack.rot = ch.rot;

        pose.fistFront.x = 52;
        pose.fistFront.y = -134;
      }

      if (attackProg > 0.14 && attackProg < 0.68) {
        const tipX = (alt ? pose.fistFront.x : pose.fistBack.x) + 34;
        const tipY = alt ? pose.fistFront.y : pose.fistBack.y;
        pose.vfx.punchSmear = {
          x1: 24,
          y1: tipY + (alt ? 10 : -8),
          cx: tipX * 0.55,
          cy: tipY + (alt ? -24 : 24),
          x2: tipX,
          y2: tipY,
          width: isSherif ? 32 : 28,
          color: isSherif ? 'rgba(76, 239, 255, 0.78)' : 'rgba(250, 204, 21, 0.72)',
          impactX: tipX + 14,
          impactY: tipY,
          impactPop: (attackProg > 0.28 && attackProg < 0.56) ? (1 - Math.abs(attackProg - 0.42) / 0.14) : 0,
        };
      }
    } else if (id === 'hasan') {
      // Snappy Soccer Volley Kick follow-through
      pose.torso.rot = -0.24 * strike;
      pose.torso.x = -10 * strike;
      pose.shoeFront.x = 56 + 158 * strike;
      pose.shoeFront.y = pose.shoeFrontRestY - 94 * strike;
      pose.shoeFront.rot = -0.58 * strike;
      pose.shoeFront.sx = 1 + 0.18 * strike;
      pose.fistFront.x = 128;
      pose.fistFront.y = -170;
      pose.fistBack.x = -126;
      pose.fistBack.y = -205;
    } else if (id === 'ahmad') {
      // GORILLA PUNCH: heavy windup coil -> explosive giant `special` fist smash!
      if (attackProg < 0.34) {
        const wu = easeInOutSine(attackProg / 0.34);
        pose.torso.rot = -0.34 * wu;
        pose.torso.x = -24 * wu;
        const sq = squashStretch(0.18 * wu);
        pose.torso.sx *= sq.sx;
        pose.torso.sy *= sq.sy;

        pose.hideFistFront = true;
        pose.fistBack.x = -132;
        pose.fistBack.y = -212;
        pose.prop = {
          key: 'special',
          x: lerp(98, -118, wu),
          y: lerp(-152, -206, wu),
          rot: -0.45 * wu,
          sx: 1.0 + 0.26 * wu,
          sy: 1.0 + 0.26 * wu,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.gorillaGlow = wu * 0.7;
      } else {
        const sw = clamp((attackProg - 0.34) / 0.66, 0, 1);
        const ext = Math.sin(Math.min(1, sw * 1.25) * Math.PI);
        pose.torso.rot = 0.36 * ext;
        pose.torso.x = 34 * ext;
        pose.head.dx = 14 * ext;
        pose.hideFistFront = true;
        pose.fistBack.x = -134;
        pose.fistBack.y = -170;

        const fistX = 76 + 195 * ext;
        const fistY = -162 - Math.sin(sw * Math.PI) * 18;
        pose.prop = {
          key: 'special',
          x: fistX,
          y: fistY,
          rot: 0.12 * ext,
          sx: 1.15 + 0.42 * ext,
          sy: 1.15 + 0.34 * ext,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.gorillaGlow = ext;
        if (ext > 0.25) {
          pose.vfx.punchSmear = {
            x1: -20,
            y1: -180,
            cx: fistX * 0.5,
            cy: -225,
            x2: fistX + 35,
            y2: fistY,
            width: 52,
            color: 'rgba(245, 158, 11, 0.72)',
            impactX: fistX + 54,
            impactY: fistY,
            impactPop: sw < 0.45 ? ext : 0,
          };
        }
      }
    } else if (id === 'yousof') {
      // High-reach snapping Taekwondo Roundhouse Kick!
      const ext = easeOutCubic(Math.min(1, attackProg * 1.8)) * (attackProg < 0.68 ? 1 : clamp((1 - attackProg) / 0.32, 0, 1));
      pose.torso.rot = -0.28 * ext;
      pose.torso.x = -18 * ext;
      pose.head.rot = 0.16 * ext;
      pose.shoeFront.x = 56 + 215 * ext;
      pose.shoeFront.y = lerp(pose.shoeFrontRestY, -172, ext);
      pose.shoeFront.rot = -0.45 * ext;
      pose.shoeFront.sx = 1 + 0.24 * ext;
      pose.shoeFront.sy = 1 - 0.10 * ext;
      pose.fistFront.x = 74;
      pose.fistFront.y = -212;
      pose.fistBack.x = -132;
      pose.fistBack.y = -182;
      pose.vfx.kickArc = ext;
    } else if (id === 'youssef_kadieb') {
      // DSLR Camera Blaster held in floating hands with bright flash recoil!
      const recoil = Math.sin(Math.min(1, attackProg * 2.2) * Math.PI) * 26;
      pose.torso.rot = 0.06 - recoil * 0.003;
      pose.fistFront.x = 132 - recoil;
      pose.fistFront.y = -158;
      pose.fistBack.x = 76 - recoil;
      pose.fistBack.y = -168;
      pose.fistBackInFront = true;
      pose.prop = {
        key: 'special',
        x: 118 - recoil,
        y: -172,
        rot: -0.05 - recoil * 0.004,
        sx: 1.05,
        sy: 1.05,
        alpha: 1,
        layer: 'front',
      };
      pose.vfx.cameraFlash = attackProg < 0.52 ? (1 - attackProg / 0.52) : 0;
    } else if (id === 'yousef_helal') {
      // Thick green cash stack in floating hands spraying crisp dollar bills!
      const recoil = Math.sin(Math.min(1, attackProg * 2.2) * Math.PI) * 22;
      pose.torso.rot = 0.06;
      pose.fistFront.x = 128 - recoil;
      pose.fistFront.y = -152;
      pose.fistBack.x = 74 - recoil;
      pose.fistBack.y = -166;
      pose.fistBackInFront = true;
      pose.prop = {
        key: 'special',
        x: 118 - recoil,
        y: -162,
        rot: -0.10 + Math.sin(time * 24) * 0.08,
        sx: 1.08,
        sy: 1.08,
        alpha: 1,
        layer: 'front',
      };
      pose.vfx.cashBurst = attackProg < 0.55 ? (1 - attackProg / 0.55) : 0;
    } else if (id === 'youssef_sharara') {
      // Mechanical Keyboard overhead-to-forward SMASH!
      if (attackProg < 0.36) {
        const wu = easeInOutSine(attackProg / 0.36);
        pose.torso.rot = -0.26 * wu;
        pose.fistFront.x = lerp(112, 34, wu);
        pose.fistFront.y = lerp(-146, -305, wu);
        pose.fistBack.x = lerp(-112, -32, wu);
        pose.fistBack.y = lerp(-194, -300, wu);
        pose.fistBackInFront = true;
        pose.prop = {
          key: 'special',
          x: lerp(50, 2, wu),
          y: lerp(-215, -330, wu),
          rot: lerp(-0.2, -0.55, wu),
          sx: 1.08,
          sy: 1.08,
          alpha: 1,
          layer: 'front',
        };
      } else {
        const sl = easeOutCubic(clamp((attackProg - 0.36) / 0.42, 0, 1));
        pose.torso.rot = lerp(-0.26, 0.38, sl);
        pose.torso.x = 26 * sl;
        pose.fistFront.x = lerp(34, 186, sl);
        pose.fistFront.y = lerp(-305, -108, sl);
        pose.fistBack.x = lerp(-32, 134, sl);
        pose.fistBack.y = lerp(-300, -118, sl);
        pose.fistBackInFront = true;
        pose.prop = {
          key: 'special',
          x: lerp(2, 184, sl),
          y: lerp(-330, -106, sl),
          rot: lerp(-0.55, 0.62, sl),
          sx: 1.16,
          sy: 1.16,
          alpha: 1,
          layer: 'front',
        };
        if (sl > 0.15 && sl < 0.92) {
          pose.vfx.punchSmear = {
            x1: 20,
            y1: -320,
            cx: 175,
            cy: -255,
            x2: 205,
            y2: -96,
            width: 44,
            color: 'rgba(168, 85, 247, 0.66)',
            impactX: 205,
            impactY: -96,
            impactPop: sl > 0.65 ? (1 - sl) * 3 : 0,
          };
        }
      }
    } else if (id === 'ayah') {
      pose.torso.x = 16;
      pose.torso.rot = 0.16;
      pose.head.dx = 12;
      pose.fistFront.x = 136 + Math.sin(time * 28) * 18;
      pose.fistFront.y = -168;
      pose.vfx.chatterPulse = 1;
    } else if (id === 'mariam') {
      pose.torso.x = 12;
      pose.torso.y = -148;
      pose.head.dx = 14;
      pose.head.dy = 12;
      pose.vfx.eyeLaser = true;
    }
  }

  // -------------------------------------------------------------------------
  // 4. Active Signature Abilities (All 10 Characters!)
  // -------------------------------------------------------------------------
  if (state === 'sig' || sigPhase !== 'none') {
    pose.headKey = 'head_attack';

    if (id === 'sherif') {
      // Valorant Jett Wind Dash: aerodynamic horizontal stretch + jett_wind sprite!
      pose.wispIntensity = 1.45;
      pose.torso.x = 22;
      pose.torso.y = -162;
      pose.torso.rot = 0.50;
      pose.torso.sx = 1.26;
      pose.torso.sy = 0.80;

      pose.head.dx = 16;
      pose.head.dy = -4;
      pose.head.rot = -0.24;
      pose.head.sx = 1.12;
      pose.head.sy = 0.92;

      pose.fistFront.x = 142;
      pose.fistFront.y = -164;
      pose.fistFront.rot = 0.34;
      pose.fistFront.sx = 1.18;
      pose.fistFront.sy = 0.88;

      pose.fistBack.x = -128;
      pose.fistBack.y = -182;
      pose.fistBack.rot = -0.46;
      pose.fistBack.sx = 1.16;
      pose.fistBack.sy = 0.88;

      pose.shoeBack.x = -116;
      pose.shoeBack.y = pose.shoeBackRestY - 22;
      pose.shoeBack.rot = 0.78;
      pose.shoeBack.flipX = true;

      pose.shoeFront.x = -44;
      pose.shoeFront.y = pose.shoeFrontRestY - 12;
      pose.shoeFront.rot = 0.62;

      pose.vfx.jettWindAlpha = clamp(1 - sigProg * 0.45, 0.4, 0.95);
    } else if (id === 'hasan') {
      // Low-profile Slide Kick with turf spray!
      pose.torso.x = -26;
      pose.torso.y = -98;
      pose.torso.rot = -0.82;
      pose.torso.sx = 1.16;
      pose.torso.sy = 0.88;
      pose.head.dx = -14;
      pose.head.dy = 10;
      pose.head.rot = 0.42;

      pose.shoeFront.x = 152;
      pose.shoeFront.y = pose.shoeFrontRestY - 16;
      pose.shoeFront.rot = -0.42;
      pose.shoeFront.sx = 1.24;
      pose.shoeFront.sy = 0.90;

      pose.shoeBack.x = 42;
      pose.shoeBack.y = pose.shoeBackRestY + 4;
      pose.shoeBack.rot = 0.45;

      pose.fistFront.x = -112;
      pose.fistFront.y = -68;
      pose.fistBack.x = 46;
      pose.fistBack.y = -152;
      pose.vfx.slideKick = true;
    } else if (id === 'ahmad') {
      // Ground Pound: leap high raising giant fists overhead -> seismic slam!
      const descending = sigPhase === 'slam_down' || (fighter.vy || 0) > 60;
      if (!descending) {
        pose.torso.rot = -0.14;
        pose.fistBack.x = -76;
        pose.fistBack.y = -325;
        pose.fistBack.sx = 1.35;
        pose.fistBack.sy = 1.35;
        pose.fistBack.rot = -0.25;

        pose.hideFistFront = true;
        pose.prop = {
          key: 'special',
          x: 68,
          y: -332,
          rot: -1.15,
          sx: 1.12,
          sy: 1.12,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.gorillaGlow = 0.9;
      } else {
        pose.torso.rot = 0.24;
        pose.fistBack.x = -62;
        pose.fistBack.y = -88;
        pose.fistBack.sx = 1.4;
        pose.fistBack.sy = 1.4;

        pose.hideFistFront = true;
        pose.prop = {
          key: 'special',
          x: 68,
          y: -74,
          rot: 1.42,
          sx: 1.32,
          sy: 1.32,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.gorillaGlow = 1.0;
        pose.vfx.groundPoundSlam = true;
      }
    } else if (id === 'yousof') {
      // Water Polo Shot: leaps up holding yellow water polo ball aloft during windup, then whips downward-forward!
      const holdingBall = sigPhase === 'jump_rise' || sigPhase === 'air_hover' || (sigPhase === 'none' && sigProg < 0.65);
      if (holdingBall) {
        const hoverBob = Math.sin(time * 16) * 8;
        pose.torso.rot = -0.26;
        pose.torso.y = -172 + hoverBob;
        pose.head.rot = 0.14;
        pose.fistFront.x = -78;
        pose.fistFront.y = -304 + hoverBob;
        pose.fistFront.rot = -0.45;
        pose.fistBack.x = 124;
        pose.fistBack.y = -182 + hoverBob;
        pose.shoeBack.y = pose.shoeBackRestY + 24;
        pose.shoeFront.y = pose.shoeFrontRestY + 14;
        pose.shoeBack.rot = 0.42;
        pose.shoeFront.rot = -0.22;

        pose.prop = {
          key: 'special',
          x: -74,
          y: -342 + hoverBob,
          rot: time * 10,
          sx: 1.08,
          sy: 1.08,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.waterPoloAura = 1.0;
      } else {
        // Whip follow-through downward-forward
        pose.torso.rot = 0.42;
        pose.fistFront.x = 188;
        pose.fistFront.y = -112;
        pose.fistFront.rot = 0.55;
        pose.fistBack.x = -124;
        pose.fistBack.y = -205;
      }
    } else if (id === 'amr') {
      // Slam Dunk: leaps palming basketball high overhead -> slams straight down!
      const descending = sigPhase === 'dunk_down' || (fighter.vy || 0) > 40;
      if (!descending) {
        pose.torso.rot = -0.18;
        pose.fistFront.x = 46;
        pose.fistFront.y = -325;
        pose.fistBack.x = -26;
        pose.fistBack.y = -318;
        pose.fistBackInFront = true;
        pose.prop = {
          key: 'special',
          x: 16,
          y: -358,
          rot: time * 9,
          sx: 1.12,
          sy: 1.12,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.dunkAura = 0.85;
      } else {
        pose.torso.rot = 0.32;
        pose.fistFront.x = 112;
        pose.fistFront.y = -98;
        pose.fistBack.x = 48;
        pose.fistBack.y = -112;
        pose.fistBackInFront = true;
        pose.prop = {
          key: 'special',
          x: 94,
          y: -78,
          rot: time * 16,
          sx: 1.24,
          sy: 1.24,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.dunkAura = 1.0;
      }
    } else if (id === 'youssef_kadieb') {
      // Tosses Maple Syrup Grenade
      const t = Math.sin(sigProg * Math.PI);
      pose.torso.rot = 0.24 * t;
      pose.fistFront.x = lerp(-76, 175, clamp(sigProg * 1.6, 0, 1));
      pose.fistFront.y = -215 - t * 38;
      pose.fistFront.rot = lerp(-0.5, 0.45, sigProg);
      pose.fistBack.x = -118;
      pose.fistBack.y = -175;
    } else if (id === 'yousef_helal') {
      // Hourglass Stun Cast: raises both floating hands with golden temporal aura!
      pose.torso.rot = -0.06;
      pose.fistFront.x = 126;
      pose.fistFront.y = -255 + Math.sin(time * 18) * 6;
      pose.fistFront.rot = -0.35;
      pose.fistBack.x = -116;
      pose.fistBack.y = -255 - Math.sin(time * 18) * 6;
      pose.fistBack.rot = 0.35;
      pose.vfx.hourglassAura = clamp(1 - sigProg * 0.5, 0.35, 1);
    } else if (id === 'youssef_sharara') {
      // Glasses Tap (Reyna Dismiss trigger)
      pose.fistFront.x = 58;
      pose.fistFront.y = -286;
      pose.fistFront.rot = -0.42;
      pose.vfx.glassesGlint = 1.0;
    } else if (id === 'ayah') {
      // Hypnosis: waves both floating hands forward holding glowing spinning hypnosis spiral!
      pose.torso.rot = 0.10;
      pose.fistFront.x = 148 + Math.sin(time * 22) * 16;
      pose.fistFront.y = -212 + Math.cos(time * 18) * 18;
      pose.fistFront.rot = 0.25 + Math.sin(time * 22) * 0.3;
      pose.fistBack.x = 84 + Math.cos(time * 20) * 16;
      pose.fistBack.y = -168 - Math.sin(time * 18) * 16;
      pose.fistBackInFront = true;
      pose.prop = {
        key: 'special',
        x: 162,
        y: -195,
        rot: time * 11,
        sx: 1.05 + Math.sin(time * 16) * 0.12,
        sy: 1.05 + Math.sin(time * 16) * 0.12,
        alpha: 0.95,
        layer: 'front',
      };
      pose.vfx.hypnosisAura = 1.0;
    } else if (id === 'mariam') {
      // Stardust Grenade: holds & hurls glowing cosmic star orb!
      const t = Math.sin(sigProg * Math.PI);
      pose.torso.rot = 0.24 * t;
      pose.fistFront.x = lerp(-68, 178, clamp(sigProg * 1.6, 0, 1));
      pose.fistFront.y = -224 - t * 44;
      pose.fistBack.x = -120;
      pose.fistBack.y = -172;
      if (sigProg < 0.52) {
        pose.prop = {
          key: 'special',
          x: pose.fistFront.x + 14,
          y: pose.fistFront.y - 24,
          rot: time * 10,
          sx: 1.0 + 0.15 * t,
          sy: 1.0 + 0.15 * t,
          alpha: 1,
          layer: 'front',
        };
        pose.vfx.starGrenadeAura = 1.0;
      }
    }
  }

  // Keep Sharara's glasses tap gesture briefly at start of dismissTimer
  if (id === 'youssef_sharara' && (fighter.dismissTimer || 0) > ((fighter.char?.stats?.sigDuration || 3.0) - 0.5)) {
    pose.fistFront.x = 58;
    pose.fistFront.y = -286;
    pose.fistFront.rot = -0.42;
    pose.vfx.glassesGlint = 1.0;
  }

  return pose;
}

// ---------------------------------------------------------------------------
// Hierarchical Part Assembly & Puppet Rendering
// ---------------------------------------------------------------------------

function buildPartDrawList(rig, pose) {
  const torsoM = resolvePartMetrics(rig, 'torso');
  const headM = resolvePartMetrics(rig, pose.headKey);
  const fistBackM = resolvePartMetrics(rig, pose.fistBackKey);
  const fistFrontM = resolvePartMetrics(rig, pose.fistFrontKey);
  const shoeBackM = resolvePartMetrics(rig, 'shoe_back');
  const shoeFrontM = resolvePartMetrics(rig, 'shoe_front');

  // Resolve torso -> neck socket -> head world transform smoothly!
  const layout = rig.layout || {};
  const neckBaseX = layout.neckX !== null && layout.neckX !== undefined
    ? layout.neckX
    : (rig.id === 'sherif' ? 11 : 4);
  const neckBaseY = layout.neckY !== null && layout.neckY !== undefined
    ? layout.neckY
    : -(torsoM.pivotY * torsoM.h * 0.78);

  const neckLocalX = neckBaseX * (pose.torso.sx ?? 1);
  const neckLocalY = neckBaseY * (pose.torso.sy ?? 1);
  const cosT = Math.cos(pose.torso.rot || 0);
  const sinT = Math.sin(pose.torso.rot || 0);
  const headX = pose.torso.x + neckLocalX * cosT - neckLocalY * sinT + (pose.head.dx || 0);
  const headY = pose.torso.y + neckLocalX * sinT + neckLocalY * cosT + (pose.head.dy || 0);
  const headRot = (pose.torso.rot || 0) * 0.72 + (pose.head.rot || 0);

  const makeItem = (partKey, metrics, tr) => ({
    partKey,
    img: metrics.img,
    x: tr.x,
    y: tr.y,
    rot: tr.rot || 0,
    sx: tr.sx ?? 1,
    sy: tr.sy ?? 1,
    w: metrics.w,
    h: metrics.h,
    pivotX: metrics.pivotX,
    pivotY: metrics.pivotY,
    flipX: Boolean(tr.flipX),
    alpha: tr.alpha ?? 1,
  });

  const propItem = pose.prop
    ? makeItem(pose.prop.key, resolvePartMetrics(rig, pose.prop.key), pose.prop)
    : null;

  const items = [];
  if (propItem && pose.prop.layer === 'behind') items.push(propItem);
  items.push(makeItem('shoe_back', shoeBackM, pose.shoeBack));
  if (!pose.hideFistBack && !pose.fistBackInFront) {
    items.push(makeItem(pose.fistBackKey, fistBackM, pose.fistBack));
  }
  items.push(makeItem('torso', torsoM, pose.torso));
  items.push(
    makeItem(pose.headKey, headM, {
      x: headX,
      y: headY,
      rot: headRot,
      sx: pose.head.sx ?? 1,
      sy: pose.head.sy ?? 1,
    })
  );
  if (propItem && pose.prop.layer === 'mid') items.push(propItem);
  items.push(makeItem('shoe_front', shoeFrontM, pose.shoeFront));
  if (!pose.hideFistBack && pose.fistBackInFront) {
    items.push(makeItem(pose.fistBackKey, fistBackM, pose.fistBack));
  }
  if (!pose.hideFistFront) {
    items.push(makeItem(pose.fistFrontKey, fistFrontM, pose.fistFront));
  }
  if (propItem && (!pose.prop.layer || pose.prop.layer === 'front')) {
    items.push(propItem);
  }

  return {
    items,
    headPos: { x: headX, y: headY, h: headM.h, pivotY: headM.pivotY },
  };
}

function drawPartFallback(ctx, item, charId, tintColor) {
  const pal = FALLBACK_COLORS[charId] || FALLBACK_COLORS.sherif;
  const ox = -item.w * item.pivotX;
  const oy = -item.h * item.pivotY;
  const cx = ox + item.w * 0.5;
  const cy = oy + item.h * 0.5;

  let fill = pal.main;
  if (tintColor) {
    fill = tintColor === 'cyan' ? '#38bdf8' : tintColor === 'dismiss' || tintColor === 'dismiss_rim' ? '#a855f7' : '#ffffff';
  } else if (item.partKey.startsWith('head') || item.partKey.startsWith('fist')) {
    fill = pal.skin;
  } else if (item.partKey.startsWith('shoe') || item.partKey === 'special') {
    fill = pal.accent;
  }

  ctx.fillStyle = fill;
  ctx.strokeStyle = tintColor ? 'rgba(255,255,255,0.4)' : OUTLINE;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(cx, cy, item.w * 0.42, item.h * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function drawPartItem(ctx, rig, item, tintColor = null, scaleBoost = 1) {
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(item.rot);
  const fx = item.flipX ? -1 : 1;
  ctx.scale(item.sx * fx * scaleBoost, item.sy * scaleBoost);
  if (item.alpha < 0.999) ctx.globalAlpha *= item.alpha;

  const ox = -item.w * item.pivotX;
  const oy = -item.h * item.pivotY;

  let drawable = item.img;
  if (tintColor && drawable) {
    drawable = getTintedPart(rig, item.partKey, tintColor) || drawable;
  }

  if (isImgReady(drawable)) {
    ctx.drawImage(drawable, ox, oy, item.w, item.h);
  } else {
    drawPartFallback(ctx, item, rig.id, tintColor);
  }

  ctx.restore();
}

/**
 * Ambient concept-art cyan wind wisps lazily orbiting Sherif's floating fists.
 */
function drawSherifFistWisps(ctx, fistPos, time, intensity, phase, dir) {
  if (!fistPos || intensity <= 0.04) return;
  const r = 42 * (0.95 + 0.08 * Math.sin(time * 3.1 + phase));
  const baseAngle = time * 2.0 * dir + phase;
  const alpha = clamp(0.45 * intensity, 0, 0.82);

  ctx.save();
  ctx.translate(fistPos.x, fistPos.y);
  ctx.rotate(baseAngle);
  strokeTaperedArc(ctx, r * 1.04, -1.15, 0.95, 9 * intensity, `rgba(74, 236, 255, ${alpha})`);
  strokeTaperedArc(ctx, r * 1.02, -0.82, 0.68, 3.6 * intensity, `rgba(232, 253, 255, ${alpha * 1.1})`);
  strokeTaperedArc(ctx, r * 0.90, Math.PI - 0.75, Math.PI + 0.65, 5 * intensity, `rgba(116, 245, 255, ${alpha * 0.7})`);
  ctx.restore();
}

/**
 * Renders local character-specific VFX overlays inside canonical rig space.
 */
function drawLocalFighterVfx(ctx, rig, pose, headPos, time) {
  const v = pose.vfx;
  if (!v) return;

  // 1. Telescopic punch smear arc & impact comic starburst (Sherif, Amr, Ahmad, Sharara)
  if (v.punchSmear) {
    const sm = v.punchSmear;
    ctx.save();
    drawSmearRibbon(ctx, sm.x1, sm.y1, sm.cx, sm.cy, sm.x2, sm.y2, sm.width, sm.color, '#ffffff');
    if (sm.impactPop > 0.05) {
      ctx.globalAlpha = clamp(sm.impactPop, 0, 1);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#12283a';
      ctx.lineWidth = 3;
      drawComicStarburst(ctx, sm.impactX, sm.impactY, 44 * sm.impactPop, 16 * sm.impactPop, 9, time * 8);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Sherif painted Jett Wind vortex overlay sprite
  if (v.jettWindAlpha > 0.02) {
    const windKey = rig.images?.jett_wind ? 'jett_wind' : 'special';
    const windM = resolvePartMetrics(rig, windKey);
    ctx.save();
    ctx.globalAlpha = clamp(v.jettWindAlpha, 0, 1);
    ctx.translate(48, -172);
    ctx.scale(1.15, 1.02);
    if (windM.img) {
      ctx.drawImage(windM.img, -windM.w * windM.pivotX, -windM.h * windM.pivotY, windM.w, windM.h);
    } else {
      ctx.fillStyle = 'rgba(72, 238, 255, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0, 0, 120, 62, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Hasan charging soccer ball fiery rings
  if (v.soccerCharge > 0.05 && pose.prop) {
    const c = v.soccerCharge;
    ctx.save();
    ctx.translate(pose.prop.x, pose.prop.y);
    ctx.strokeStyle = c > 0.72 ? `rgba(239, 68, 68, ${0.5 + c * 0.45})` : `rgba(250, 204, 21, ${0.45 + c * 0.4})`;
    ctx.lineWidth = 6 + c * 6;
    ctx.beginPath();
    ctx.arc(0, 0, 52 + c * 18 + Math.sin(time * 24) * 5, 0, Math.PI * 2);
    ctx.stroke();
    strokeTaperedArc(ctx, 64 + c * 14, time * 10, time * 10 + 2.4, 12 * c + 4, '#fef08a');
    ctx.restore();
  }

  // 4. Hasan Slide Kick turf spray & speed streaks
  if (v.slideKick) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-40, -18);
    ctx.lineTo(-165, -18);
    ctx.moveTo(-10, -56);
    ctx.lineTo(-138, -56);
    ctx.stroke();

    // Turf grass & dirt flecks
    for (let i = 0; i < 4; i++) {
      const k = (time * 9 + i * 0.25) % 1;
      ctx.fillStyle = i % 2 === 0 ? '#4ade80' : '#fca5a5';
      ctx.beginPath();
      ctx.arc(125 - k * 150, -10 - Math.sin(k * Math.PI) * 52, 7 * (1 - k * 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Ahmad Gorilla Punch kinetic glow & Ground Pound slam streaks
  if (v.gorillaGlow > 0.05 && pose.prop) {
    ctx.save();
    ctx.translate(pose.prop.x, pose.prop.y);
    ctx.strokeStyle = `rgba(251, 191, 36, ${0.8 * v.gorillaGlow})`;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, 82 + Math.sin(time * 26) * 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (v.groundPoundSlam) {
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s++) {
      ctx.beginPath();
      ctx.moveTo(s * 68, -280);
      ctx.lineTo(s * 68, -420);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 6. Yousof Taekwondo Kick crescent arc trail & Water Polo aqua aura
  if (v.kickArc > 0.15) {
    ctx.save();
    ctx.globalAlpha = clamp(v.kickArc * 0.9, 0, 1);
    strokeTaperedArc(ctx, 210, -0.78, 0.42, 34 * v.kickArc, 'rgba(56, 189, 248, 0.72)');
    strokeTaperedArc(ctx, 214, -0.62, 0.32, 12 * v.kickArc, '#ffffff');
    ctx.restore();
  }
  if (v.waterPoloAura > 0.1 && pose.prop) {
    ctx.save();
    ctx.translate(pose.prop.x, pose.prop.y);
    strokeTaperedArc(ctx, 64, time * 8, time * 8 + 2.6, 14, 'rgba(56, 189, 248, 0.85)');
    strokeTaperedArc(ctx, 64, time * 8 + Math.PI, time * 8 + Math.PI + 2.2, 10, '#e0f2fe');
    ctx.restore();
  }

  // 7. Amr Slam Dunk golden rim aura
  if (v.dunkAura > 0.1 && pose.prop) {
    ctx.save();
    ctx.translate(pose.prop.x, pose.prop.y);
    ctx.strokeStyle = `rgba(251, 146, 60, ${0.85 * v.dunkAura})`;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, 62 + Math.sin(time * 24) * 6, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 8. Youssef Kadieb bright DSLR camera muzzle flash
  if (v.cameraFlash > 0.05 && pose.prop) {
    const f = v.cameraFlash;
    ctx.save();
    ctx.translate(pose.prop.x + 62, pose.prop.y - 4);
    ctx.fillStyle = `rgba(254, 240, 138, ${0.88 * f})`;
    draw4PointStar(ctx, 0, 0, 68 * f, 20 * f, time * 14);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 22 * f, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 9. Yousef Helal cash-blast sparkle & golden hourglass cast aura
  if (v.cashBurst > 0.05 && pose.prop) {
    const b = v.cashBurst;
    ctx.save();
    ctx.translate(pose.prop.x + 56, pose.prop.y);
    ctx.fillStyle = `rgba(74, 222, 128, ${0.85 * b})`;
    draw4PointStar(ctx, 0, 0, 46 * b, 14 * b, time * 12);
    ctx.fill();
    ctx.restore();
  }
  if (v.hourglassAura > 0.05) {
    ctx.save();
    ctx.strokeStyle = `rgba(250, 204, 21, ${0.82 * v.hourglassAura})`;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, -210, 118 + Math.sin(time * 18) * 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fef08a';
    draw4PointStar(ctx, 0, -335, 34 * v.hourglassAura, 10 * v.hourglassAura, time * 6);
    ctx.fill();
    ctx.restore();
  }

  const headAboveChin = headPos.h * (headPos.pivotY || 0.88);

  // 10. Youssef Sharara anime glasses-tap lens glint!
  if (v.glassesGlint > 0.05) {
    ctx.save();
    const gx = headPos.x + 28;
    const gy = headPos.y - headAboveChin * 0.48;
    ctx.fillStyle = '#ffffff';
    draw4PointStar(ctx, gx, gy, 44, 10, time * 10);
    ctx.fill();
    ctx.fillStyle = 'rgba(103, 232, 249, 0.85)';
    draw4PointStar(ctx, gx, gy, 30, 7, time * 10 + Math.PI / 4);
    ctx.fill();
    ctx.restore();
  }

  // 11. Ayah Non-Stop Chatter concentric talking sound-waves & Hypnosis aura
  if (v.chatterPulse > 0.1) {
    ctx.save();
    const mx = headPos.x + 48;
    const my = headPos.y - headAboveChin * 0.28;
    for (let wIdx = 0; wIdx < 3; wIdx++) {
      const wt = (time * 4.2 + wIdx * 0.33) % 1;
      const rad = 24 + wt * 110;
      ctx.strokeStyle = `rgba(236, 72, 153, ${(1 - wt) * 0.9})`;
      ctx.lineWidth = 9 * (1 - wt) + 3;
      ctx.beginPath();
      ctx.arc(mx, my, rad, -0.68, 0.68);
      ctx.stroke();
    }
    ctx.restore();
  }
  if (v.hypnosisAura > 0.1 && pose.prop) {
    ctx.save();
    ctx.translate(pose.prop.x, pose.prop.y);
    ctx.strokeStyle = 'rgba(236, 72, 153, 0.85)';
    ctx.lineWidth = 6;
    drawSpiral(ctx, 0, 0, 82 + Math.sin(time * 16) * 10, 2.2, time * 12);
    ctx.restore();
  }

  // 12. Mariam blazing cosmic purple-magenta glowing eyes & Stardust Grenade sparkles
  if (v.eyeLaser) {
    ctx.save();
    const eyeY = headPos.y - headAboveChin * 0.46;
    const eye1X = headPos.x + 14;
    const eye2X = headPos.x + 40;
    const pulse = 1 + 0.2 * Math.sin(time * 40);

    for (const ex of [eye1X, eye2X]) {
      ctx.fillStyle = 'rgba(168, 85, 247, 0.55)';
      ctx.beginPath();
      ctx.arc(ex, eyeY, 24 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e879f9';
      draw4PointStar(ctx, ex, eyeY, 32 * pulse, 9 * pulse, time * 14);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(ex, eyeY, 9 * pulse, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  if (v.starGrenadeAura > 0.1 && pose.prop) {
    ctx.save();
    ctx.translate(pose.prop.x, pose.prop.y);
    ctx.fillStyle = 'rgba(168, 85, 247, 0.34)';
    ctx.beginPath();
    ctx.arc(0, 0, 68 + Math.sin(time * 22) * 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fde047';
    draw4PointStar(ctx, 0, 0, 52, 14, -time * 12);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * Draws grounded Rayman contact shadows beneath shoes + ambient torso shadow.
 */
function drawContactShadows(ctx, x, y, facing, rigScale, pose, grounded = true) {
  const baseOpacity = grounded ? 0.34 : 0.16;
  ctx.save();
  ctx.fillStyle = `rgba(14, 20, 28, ${baseOpacity * 0.55})`;
  ctx.beginPath();
  ctx.ellipse(
    x + pose.torso.x * facing * rigScale,
    y + 3 * rigScale,
    94 * rigScale * (grounded ? 1 : 0.72),
    15 * rigScale * (grounded ? 1 : 0.72),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  if (grounded) {
    const shoes = [
      { tr: pose.shoeBack, dy: -2 },
      { tr: pose.shoeFront, dy: 2 },
    ];
    ctx.fillStyle = `rgba(12, 18, 24, ${baseOpacity * 0.9})`;
    for (let i = 0; i < shoes.length; i++) {
      const s = shoes[i];
      ctx.beginPath();
      ctx.ellipse(
        x + s.tr.x * facing * rigScale,
        y + s.dy * rigScale,
        42 * rigScale,
        9 * rigScale,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Draws the golden arcade showcase pedestal beneath a Character Select puppet.
 */
function drawGoldenPedestal(ctx, x, y, scale, time) {
  const rx = 56 * scale;
  const ry = 14 * scale;
  const depth = 13 * scale;
  const pulse = 0.75 + 0.25 * Math.sin(time * 3.4);

  ctx.save();
  ctx.translate(x, y + 4 * scale);

  // Drop shadow on card floor
  ctx.fillStyle = 'rgba(10, 8, 16, 0.42)';
  ctx.beginPath();
  ctx.ellipse(0, depth + 4 * scale, rx * 1.12, ry * 1.15, 0, 0, Math.PI * 2);
  ctx.fill();

  // Metallic bronze-gold pedestal side rim
  const sideGrad = ctx.createLinearGradient(-rx, 0, rx, 0);
  sideGrad.addColorStop(0, '#78350f');
  sideGrad.addColorStop(0.28, '#d97706');
  sideGrad.addColorStop(0.55, '#fbbf24');
  sideGrad.addColorStop(0.82, '#b45309');
  sideGrad.addColorStop(1, '#451a03');
  ctx.fillStyle = sideGrad;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = Math.max(1.8, 2.4 * scale);
  ctx.beginPath();
  ctx.ellipse(0, depth, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(-rx, 0);
  ctx.ellipse(0, 0, rx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Top luminous golden disk face
  const topGrad = ctx.createRadialGradient(-rx * 0.2, -ry * 0.2, rx * 0.1, 0, 0, rx);
  topGrad.addColorStop(0, '#fef08a');
  topGrad.addColorStop(0.55, '#f59e0b');
  topGrad.addColorStop(1, '#b45309');
  ctx.fillStyle = topGrad;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner engraved gold ring highlight
  ctx.strokeStyle = `rgba(255, 251, 235, ${0.65 * pulse})`;
  ctx.lineWidth = Math.max(1.2, 1.8 * scale);
  ctx.beginPath();
  ctx.ellipse(0, 0, rx * 0.78, ry * 0.72, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Status Overlays (Hourglass Stun, Maple Syrup, Hypnosis, Water Polo / Star)
// ---------------------------------------------------------------------------

function drawHourglassOverlay(ctx, x, topY, stunTimer, time) {
  const hgY = topY - 34 + Math.sin(time * 5.5) * 3;
  const secText = `${Math.max(0, stunTimer).toFixed(1)}s`;

  ctx.save();
  ctx.translate(x, hgY);

  // Soft golden halo behind hourglass (zero shadowBlur)
  ctx.fillStyle = 'rgba(250, 204, 21, 0.28)';
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.fill();

  // Glass bulbs
  ctx.fillStyle = 'rgba(254, 249, 195, 0.55)';
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(-11, -15);
  ctx.lineTo(11, -15);
  ctx.lineTo(2, 0);
  ctx.lineTo(11, 15);
  ctx.lineTo(-11, 15);
  ctx.lineTo(-2, 0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Animated draining sand levels
  const sandFrac = clamp(stunTimer / 2.5, 0, 1);
  ctx.fillStyle = '#f59e0b';
  if (sandFrac > 0.04) {
    const th = 11 * sandFrac;
    const tw = 9 * sandFrac;
    ctx.beginPath();
    ctx.moveTo(-tw, -2 - th);
    ctx.lineTo(tw, -2 - th);
    ctx.lineTo(1.2, -1);
    ctx.lineTo(-1.2, -1);
    ctx.closePath();
    ctx.fill();
  }
  const botFrac = 1 - sandFrac;
  const bh = 3 + 10 * botFrac;
  ctx.beginPath();
  ctx.moveTo(-9.5, 14);
  ctx.lineTo(9.5, 14);
  ctx.lineTo(0, 14 - bh);
  ctx.closePath();
  ctx.fill();

  // Falling sand stream
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, -1);
  ctx.lineTo(0, 13 - bh * 0.5);
  ctx.stroke();

  // Ornate gold top & bottom caps
  ctx.fillStyle = '#eab308';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 1.8;
  drawRoundedRect(ctx, -14, -18, 28, 4.5, 2);
  ctx.fill();
  ctx.stroke();
  drawRoundedRect(ctx, -14, 13.5, 28, 4.5, 2);
  ctx.fill();
  ctx.stroke();

  // Live countdown seconds pill directly above hourglass!
  ctx.fillStyle = 'rgba(20, 20, 24, 0.90)';
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 1.8;
  drawRoundedRect(ctx, -23, -42, 46, 18, 9);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fef08a';
  ctx.font = '800 12px "Barlow Condensed", "Nunito", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(secText, 0, -33);

  ctx.restore();
}

function drawStatusOverlays(ctx, fighter, time, visualH, w) {
  const x = fighter.x;
  const y = fighter.y;
  const topY = y - visualH - 10;

  // 1) Maple Syrup sticky dripping amber overlay + puddle at feet
  if (fighter.slowSource === 'syrup' && (fighter.slowTimer || 0) > 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(180, 83, 9, 0.70)';
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(0, 1, w * 0.85, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(217, 119, 6, 0.58)';
    for (let i = -2; i <= 2; i++) {
      const dx = i * (w * 0.25);
      const dripLen = 16 + ((time * 32 + i * 19) % 28);
      drawRoundedRect(ctx, dx - 3.5, -visualH * 0.58, 7, dripLen, 3.5);
      ctx.fill();
    }
    ctx.restore();
  }

  // 2) Hypnosis swirling purple hypnotic spiral rings over head
  if (fighter.slowSource === 'hypnosis' && (fighter.slowTimer || 0) > 0) {
    ctx.save();
    ctx.translate(x, y - visualH * 0.52);
    ctx.fillStyle = 'rgba(168, 85, 247, 0.16)';
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.92, visualH * 0.54, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(x, topY - 14);
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.92)';
    ctx.lineWidth = 2.4;
    drawSpiral(ctx, 0, 0, 20, 2.3, time * 8);
    ctx.strokeStyle = 'rgba(236, 72, 153, 0.78)';
    ctx.lineWidth = 1.6;
    drawSpiral(ctx, 0, 0, 15, 2.0, -time * 6);
    ctx.restore();
  }

  // 3) Hourglass Stun OR Water Polo / Star Stun
  if ((fighter.stunTimer || 0) > 0) {
    if (fighter.stunSource === 'hourglass') {
      ctx.save();
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.ellipse(x, y - visualH * 0.5, w * 0.88, visualH * 0.56, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      drawHourglassOverlay(ctx, x, topY, fighter.stunTimer, time);
    } else {
      const isStar = fighter.stunSource === 'star';
      const isWater = fighter.stunSource === 'water_polo';
      const starColor = isStar ? '#c084fc' : isWater ? '#38bdf8' : '#facc15';
      const orbitY = topY - 10;

      ctx.save();
      for (let i = 0; i < 3; i++) {
        const a = time * 5.4 + (i * Math.PI * 2) / 3;
        const sx = x + Math.cos(a) * 24;
        const sy = orbitY + Math.sin(a) * 7;
        ctx.fillStyle = starColor;
        ctx.strokeStyle = OUTLINE;
        ctx.lineWidth = 1.5;
        if (isStar) {
          draw4PointStar(ctx, sx, sy, 8, 2.8, a);
        } else if (isWater) {
          // Aqua droplet splash + comic star
          ctx.beginPath();
          ctx.arc(sx, sy, 5.5, 0, Math.PI * 2);
        } else {
          draw5PointStar(ctx, sx, sy, 7.5, 3.2, a);
        }
        ctx.fill();
        ctx.stroke();
      }

      // Countdown badge
      ctx.fillStyle = 'rgba(20, 20, 24, 0.88)';
      ctx.strokeStyle = starColor;
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, x - 21, orbitY - 27, 42, 17, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = isStar ? '#e9d5ff' : isWater ? '#bae6fd' : '#fef08a';
      ctx.font = '800 11px "Barlow Condensed", "Nunito", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${Math.max(0, fighter.stunTimer).toFixed(1)}s`, x, orbitY - 18.5);
      ctx.restore();
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Export: drawFighter(ctx, fighter, time)
// ---------------------------------------------------------------------------

export function drawFighter(ctx, fighter, time = 0) {
  if (!ctx || !fighter) return;

  const id = fighter.id || fighter.char?.id || 'sherif';
  const rig = getRig(id);
  const stats = fighter.char?.stats || {};
  const h = stats.height || 88;
  const w = stats.width || 46;
  const facing = fighter.facing === -1 ? -1 : 1;
  const sqX = fighter.squashX ?? 1;
  const sqY = fighter.squashY ?? 1;

  // Scale canonical 365px rig cleanly to match fighter.char.stats.height (live Balance Lab compatible!)
  const visualH = h * 1.24;
  const rigScale = visualH / CANONICAL_RIG_HEIGHT;

  const isDismissed = id === 'youssef_sharara' && (fighter.dismissTimer || 0) > 0;
  const isRespawnBlink = (fighter.respawnInvulnTimer || 0) > 0 && Math.floor(time * 16) % 2 === 0;

  const pose = evaluateFighterPose(rig, fighter, time);
  const { items, headPos } = buildPartDrawList(rig, pose);

  // A) Sherif's Valorant Jett Dash cyan-tinted FULL-PUPPET afterimages!
  if (Array.isArray(fighter.dashTrail) && fighter.dashTrail.length > 0) {
    const ghostPose = evaluateFighterPose(rig, { ...fighter, state: 'sig', sigPhase: 'dash', sigTimer: 0.12 }, time);
    const { items: ghostItems } = buildPartDrawList(rig, ghostPose);

    for (let i = 0; i < fighter.dashTrail.length; i++) {
      const tr = fighter.dashTrail[i];
      const alpha = clamp(tr.alpha ?? 0.35, 0, 0.85);
      if (alpha <= 0.02) continue;

      const tFacing = tr.facing === -1 ? -1 : 1;
      ctx.save();
      ctx.translate(tr.x, tr.y);
      ctx.scale(tFacing * rigScale, rigScale);
      ctx.globalAlpha = alpha * 0.56;

      for (let j = 0; j < ghostItems.length; j++) {
        drawPartItem(ctx, rig, ghostItems[j], 'cyan');
      }

      // Crisp aerodynamic cyan speed lines trailing each afterimage
      ctx.strokeStyle = 'rgba(186, 246, 255, 0.85)';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-65, -225);
      ctx.lineTo(-215, -225);
      ctx.moveTo(-45, -130);
      ctx.lineTo(-185, -130);
      ctx.stroke();

      ctx.restore();
    }
  }

  // B) Grounded contact shadow beneath shoes & torso
  if (fighter.state !== 'ko') {
    drawContactShadows(ctx, fighter.x, fighter.y, facing, rigScale, pose, fighter.onGround !== false);
  }

  // C) Main Rayman Cutout Puppet Render
  ctx.save();
  ctx.translate(fighter.x, fighter.y);
  ctx.scale(facing * rigScale * sqX, rigScale * sqY);

  if (isRespawnBlink) {
    ctx.globalAlpha *= 0.52;
  }

  // Sherif's signature ambient cyan wind wisps behind back fist
  if (id === 'sherif' && pose.wispIntensity > 0.05 && !isDismissed) {
    drawSherifFistWisps(ctx, pose.fistBack, time, pose.wispIntensity * 0.85, 0.4, -1);
  }

  if (isDismissed) {
    // Youssef Sharara — Reyna Dismiss semi-invisible glowing cyan-violet ghost silhouette!
    ctx.save();
    // Ethereal violet-cyan aura field & orbiting spectral wisps (ZERO shadowBlur)
    ctx.fillStyle = 'rgba(139, 92, 246, 0.14)';
    ctx.strokeStyle = 'rgba(103, 232, 249, 0.65)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.ellipse(0, -175, 138, 188, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < 4; i++) {
      const a = time * 5.8 + i * (Math.PI * 0.5);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(103, 232, 249, 0.85)' : 'rgba(216, 180, 254, 0.85)';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 128, -175 + Math.sin(a) * 145, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Pass 1: Crisp glowing cyan-violet ghost outline of REAL painted parts
    ctx.save();
    ctx.globalAlpha *= 0.30 + 0.08 * Math.sin(time * 14);
    for (let i = 0; i < items.length; i++) {
      drawPartItem(ctx, rig, items[i], 'dismiss_rim', 1.07);
    }
    ctx.restore();

    // Pass 2: Semi-invisible cyan-violet spectral wash of REAL painted parts
    ctx.save();
    ctx.globalAlpha *= 0.42 + 0.10 * Math.sin(time * 16);
    for (let i = 0; i < items.length; i++) {
      drawPartItem(ctx, rig, items[i], 'dismiss', 1.0);
    }
    ctx.restore();
  } else {
    // Standard hand-painted Rayman cutout parts!
    for (let i = 0; i < items.length; i++) {
      drawPartItem(ctx, rig, items[i], null);
    }

    // Sprite-accurate white hit-flash overlay (cached offscreen canvas, zero shadowBlur)
    if ((fighter.hitFlash || 0) > 0.04) {
      ctx.save();
      ctx.globalAlpha *= clamp(fighter.hitFlash * 0.82, 0, 0.82);
      for (let i = 0; i < items.length; i++) {
        drawPartItem(ctx, rig, items[i], 'white');
      }
      ctx.restore();
    }

    // Subtle golden tint flash when frozen in Yousef Helal's Hourglass Stun
    if (fighter.stunSource === 'hourglass' && (fighter.stunTimer || 0) > 0) {
      ctx.save();
      ctx.globalAlpha *= 0.24 + 0.08 * Math.sin(time * 10);
      for (let i = 0; i < items.length; i++) {
        drawPartItem(ctx, rig, items[i], 'gold');
      }
      ctx.restore();
    }
  }

  // Sherif's ambient cyan wind wisps around front fist
  if (id === 'sherif' && pose.wispIntensity > 0.05 && !isDismissed) {
    drawSherifFistWisps(ctx, pose.fistFront, time, pose.wispIntensity, 2.7, 1);
  }

  // Local character move VFX (smear arcs, eye laser glow, glasses glint, camera flash, etc.)
  drawLocalFighterVfx(ctx, rig, pose, headPos, time);

  ctx.restore();

  // D) World-space unflipped status overlays (Hourglass + seconds, Syrup, Hypnosis, Dizzy Stars)
  drawStatusOverlays(ctx, fighter, time, visualH, w);

  // E) Crisp slanted P1 / P2 indicator tag matching Brawl UI colors (Red P1, Blue P2)
  if (fighter.state !== 'ko' && typeof fighter.playerIndex === 'number') {
    const hasStun = (fighter.stunTimer || 0) > 0;
    const hasHypnosis = fighter.slowSource === 'hypnosis' && (fighter.slowTimer || 0) > 0;
    const extraOffset = hasStun
      ? (fighter.stunSource === 'hourglass' ? 88 : 54)
      : hasHypnosis
        ? 44
        : 20;
    const tagY = fighter.y - visualH - extraOffset;
    const isP1 = fighter.playerIndex === 0;

    ctx.save();
    ctx.translate(fighter.x, tagY);
    ctx.transform(1, 0, -0.18, 1, 0, 0); // sleek comic parallelogram slant
    ctx.fillStyle = isP1 ? '#e51d2e' : '#1565d8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    drawRoundedRect(ctx, -15, -9, 30, 17, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 11px "Barlow Condensed", "Nunito", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isP1 ? 'P1' : 'P2', 0, 0);
    ctx.restore();
  }
}

// ---------------------------------------------------------------------------
// 2. Export: drawShowcasePuppet(ctx, charId, x, y, scale, time, opts)
// ---------------------------------------------------------------------------

/**
 * Renders ANY of the 10 friends' live animated Rayman cutout puppets idling/breathing
 * (used on the Home Screen live courtyard lineup AND Character Select P1/P2 pedestals).
 *
 * (x, y) = ground shoe-sole center.
 * scale = 1.0 renders a ~165px-tall puppet (scaled by character height layout.scale).
 * opts = { facing: 1 | -1, pedestal: true | false, anim: 'idle' | 'run' | 'attack' | 'sig', phaseOffset: number }
 */
export function drawShowcasePuppet(ctx, charId, x, y, scale = 1, time = 0, opts = {}) {
  if (!ctx) return;

  const id = charId || 'sherif';
  const rig = getRig(id);
  const facing = opts?.facing === -1 ? -1 : 1;
  const pedestal = Boolean(opts?.pedestal);
  const anim = opts?.anim || 'idle';
  const phaseOffset = Number.isFinite(opts?.phaseOffset) ? opts.phaseOffset : hashIdPhase(id);

  const layoutScale = rig.layout?.scale || 1.0;
  const rigScale = (Number.isFinite(scale) ? scale : 1) * 0.45 * layoutScale;

  // Build synthetic lightweight fighter state for showcase animation
  const syntheticFighter = {
    id,
    facing,
    onGround: true,
    vx: anim === 'run' ? facing * 340 : 0,
    vy: 0,
    state: anim === 'idle' ? 'idle' : anim,
    attackDuration: 0.55,
    attackTimer: anim === 'attack' ? (0.55 - ((time * 1.1 + phaseOffset) % 0.55)) : 0,
    sigDuration: 0.9,
    sigTimer: anim === 'sig' ? (0.9 - ((time + phaseOffset) % 0.9)) : 0,
    sigPhase: 'none',
    isHoldingBasic: anim === 'attack' && (id === 'ayah' || id === 'mariam'),
    isChargingSoccer: anim === 'attack' && id === 'hasan',
    chargeRatio: anim === 'attack' && id === 'hasan' ? (0.5 + 0.5 * Math.sin(time * 3)) : 0,
    playerIndex: 0,
  };

  let pose;
  if (anim === 'idle') {
    pose = createBasePose(rig, time, phaseOffset);
  } else {
    pose = evaluateFighterPose(rig, syntheticFighter, time);
  }

  const { items, headPos } = buildPartDrawList(rig, pose);

  // 1. Optional golden arcade pedestal OR natural stage contact shadow
  if (pedestal) {
    drawGoldenPedestal(ctx, x, y, (Number.isFinite(scale) ? scale : 1), time);
  }
  drawContactShadows(ctx, x, y, facing, rigScale, pose, true);

  // 2. Render full hand-painted cutout puppet
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(facing * rigScale, rigScale);

  if (id === 'sherif' && pose.wispIntensity > 0.05) {
    drawSherifFistWisps(ctx, pose.fistBack, time, pose.wispIntensity * 0.85, 0.4, -1);
  }

  for (let i = 0; i < items.length; i++) {
    drawPartItem(ctx, rig, items[i], null);
  }

  if (id === 'sherif' && pose.wispIntensity > 0.05) {
    drawSherifFistWisps(ctx, pose.fistFront, time, pose.wispIntensity, 2.7, 1);
  }

  if (anim !== 'idle') {
    drawLocalFighterVfx(ctx, rig, pose, headPos, time);
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// 3. Export: drawProjectiles(ctx, projectiles, time)
// ---------------------------------------------------------------------------

function drawSoccerBallFallback(ctx, x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    const px = Math.cos(a) * r * 0.42;
    const py = Math.sin(a) * r * 0.42;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + Math.PI / 5;
    ctx.beginPath();
    ctx.arc(Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawWaterPoloBallFallback(ctx, x, y, r, rot) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(-r * 0.9, 0);
  ctx.quadraticCurveTo(0, -r * 0.35, r * 0.9, 0);
  ctx.moveTo(0, -r * 0.9);
  ctx.quadraticCurveTo(r * 0.35, 0, 0, r * 0.9);
  ctx.stroke();
  ctx.restore();
}

function drawPaintedSpecialProjectile(ctx, charId, x, y, diameter, rot) {
  const rig = getRig(charId);
  const img = rig?.images?.special;
  if (!isImgReady(img)) return false;

  const nw = img.naturalWidth || img.width;
  const nh = img.naturalHeight || img.height;
  const s = diameter / Math.max(nw, nh);
  const dw = nw * s;
  const dh = nh * s;

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
  ctx.restore();
  return true;
}

export function drawProjectiles(ctx, projectiles, time = 0) {
  if (!ctx || !Array.isArray(projectiles) || projectiles.length === 0) return;

  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p) continue;
    const type = p.type || p.kind || 'orb';
    const r = p.radius || p.r || 12;
    const vx = p.vx || 0;
    const vy = p.vy || 0;
    const angle = Math.atan2(vy, vx);
    const spin = p.rotation ?? time * 12;

    if (type === 'soccer') {
      const charge = clamp(p.chargeRatio ?? p.power ?? (Math.hypot(vx, vy) > 650 ? 0.8 : 0.2), 0, 1);
      // Fiery comic speed comet trail when charged
      if (charge > 0.22) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        ctx.fillStyle = `rgba(239, 68, 68, ${0.36 + charge * 0.38})`;
        ctx.beginPath();
        ctx.moveTo(r * 0.4, -r * 1.0);
        ctx.lineTo(-r * (2.2 + charge * 2.6), 0);
        ctx.lineTo(r * 0.4, r * 1.0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = `rgba(250, 204, 21, ${0.48 + charge * 0.36})`;
        ctx.beginPath();
        ctx.moveTo(r * 0.2, -r * 0.56);
        ctx.lineTo(-r * (1.4 + charge * 1.6), 0);
        ctx.lineTo(r * 0.2, r * 0.56);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      if (!drawPaintedSpecialProjectile(ctx, 'hasan', p.x, p.y, r * 2.45, spin)) {
        drawSoccerBallFallback(ctx, p.x, p.y, r, spin);
      }
    } else if (type === 'water_polo') {
      // Aqua splash comet tail
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(14, 165, 233, 0.44)';
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.0);
      ctx.lineTo(-r * 3.4, 0);
      ctx.lineTo(0, r * 1.0);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(186, 230, 253, 0.72)';
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.5);
      ctx.lineTo(-r * 2.1, 0);
      ctx.lineTo(0, r * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      if (!drawPaintedSpecialProjectile(ctx, 'yousof', p.x, p.y, r * 2.45, spin)) {
        drawWaterPoloBallFallback(ctx, p.x, p.y, r, spin);
      }
    } else if (type === 'star_grenade') {
      // Cosmic nebula outer halo + spinning painted stardust grenade!
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(129, 140, 248, 0.34)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.85 + Math.sin(time * 22) * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (!drawPaintedSpecialProjectile(ctx, 'mariam', p.x, p.y, r * 2.75, spin)) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = '#6366f1';
        ctx.strokeStyle = '#e0e7ff';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        draw4PointStar(ctx, 0, 0, r * 0.88, r * 0.28, time * 10);
        ctx.fill();
        ctx.restore();
      }
    } else if (type === 'flash_shot') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      // Amber-gold optical streak
      ctx.fillStyle = 'rgba(245, 158, 11, 0.48)';
      ctx.beginPath();
      ctx.moveTo(r * 1.4, 0);
      ctx.lineTo(-r * 3.1, -r * 0.62);
      ctx.lineTo(-r * 3.1, r * 0.62);
      ctx.closePath();
      ctx.fill();

      // Crisp inked starburst flash core
      ctx.fillStyle = '#fef08a';
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 1.6;
      draw4PointStar(ctx, 0, 0, r * 1.45, r * 0.44, time * 18);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (type === 'dollar_bill') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle + Math.sin(time * 22 + i) * 0.22);
      const bw = Math.max(22, r * 2.2);
      const bh = Math.max(12, r * 1.2);

      // Emerald motion blur trail
      ctx.fillStyle = 'rgba(74, 222, 128, 0.34)';
      ctx.fillRect(-bw * 1.35, -bh * 0.38, bw * 0.9, bh * 0.76);

      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, -bw * 0.5, -bh * 0.5, bw, bh, 2.5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#dcfce7';
      ctx.fillRect(-bw * 0.34, -bh * 0.28, bw * 0.68, bh * 0.56);

      ctx.fillStyle = '#14532d';
      ctx.font = '900 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('$', 0, 0.5);
      ctx.restore();
    } else if (type === 'syrup_grenade') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(spin * 0.75);
      // Warm amber aura
      ctx.fillStyle = 'rgba(217, 119, 6, 0.30)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.5, 0, Math.PI * 2);
      ctx.fill();
      // Inked maple syrup bottle
      ctx.fillStyle = '#d97706';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2.2;
      drawRoundedRect(ctx, -r * 0.74, -r * 0.62, r * 1.48, r * 1.42, 5);
      ctx.fill();
      ctx.stroke();
      // Bottle neck & cream cap
      ctx.fillStyle = '#fef3c7';
      ctx.fillRect(-r * 0.32, -r * 1.06, r * 0.64, r * 0.46);
      ctx.strokeRect(-r * 0.32, -r * 1.06, r * 0.64, r * 0.46);
      // Glossy maple specular highlight
      ctx.fillStyle = '#fde68a';
      ctx.beginPath();
      ctx.ellipse(-r * 0.26, 0, r * 0.20, r * 0.44, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      ctx.save();
      ctx.fillStyle = p.color || '#38bdf8';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }
}

// ---------------------------------------------------------------------------
// 4. Export: drawParticles(ctx, particles)
// ---------------------------------------------------------------------------

export function drawParticles(ctx, particles) {
  if (!ctx || !Array.isArray(particles) || particles.length === 0) return;

  ctx.save();
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    if (!p) continue;
    const alpha =
      typeof p.alpha === 'number'
        ? clamp(p.alpha, 0, 1)
        : p.maxLife > 0
          ? clamp((p.life ?? 0) / p.maxLife, 0, 1)
          : 1;
    if (alpha <= 0.01) continue;

    const size = p.size ?? p.r ?? p.radius ?? 4;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = p.color || '#ffffff';

    const shape = p.shape || 'circle';
    if (shape === 'star') {
      draw4PointStar(ctx, p.x, p.y, size * 1.45, size * 0.45, p.rotation || 0);
      ctx.fill();
    } else if (shape === 'square' || shape === 'rect') {
      ctx.save();
      ctx.translate(p.x, p.y);
      if (p.rotation) ctx.rotate(p.rotation);
      ctx.fillRect(-size * 0.5, -size * 0.5, size, size);
      ctx.restore();
    } else if (shape === 'ring') {
      ctx.strokeStyle = p.color || '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
      ctx.stroke();
    } else if (shape === 'line' || shape === 'streak') {
      ctx.strokeStyle = p.color || '#ffffff';
      ctx.lineWidth = Math.max(1.5, size * 0.42);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - (p.vx || 0) * 0.035, p.y - (p.vy || 0) * 0.035);
      ctx.stroke();
    } else if (shape === 'dust') {
      ctx.beginPath();
      ctx.arc(p.x - size * 0.35, p.y + size * 0.1, size * 0.72, 0, Math.PI * 2);
      ctx.arc(p.x + size * 0.35, p.y + size * 0.08, size * 0.65, 0, Math.PI * 2);
      ctx.arc(p.x, p.y - size * 0.14, size * 0.85, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// 5. Export: drawEffects(ctx, effects, time)
// ---------------------------------------------------------------------------

export function drawEffects(ctx, effects, time = 0) {
  if (!ctx || !Array.isArray(effects) || effects.length === 0) return;

  for (let i = 0; i < effects.length; i++) {
    const e = effects[i];
    if (!e) continue;

    const type = e.type || e.kind;
    const prog = getEffectProgress(e);
    const inv = 1 - prog;

    if (type === 'shockwave') {
      const maxR = e.radius || e.maxRadius || 140;
      const curR = lerp(maxR * 0.20, maxR, Math.pow(prog, 0.52));
      const color = e.color || '#f59e0b';
      const secColor = e.secondaryColor || '#fef3c7';

      ctx.save();
      ctx.translate(e.x, e.y);

      // Seismic dome fill
      ctx.globalAlpha = inv * 0.30;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, curR, Math.PI, 0);
      ctx.closePath();
      ctx.fill();

      // Crisp inked outer shockwave ring
      ctx.globalAlpha = inv * 0.94;
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 7 * inv + 3.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, curR, curR * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 5 * inv + 1.8;
      ctx.beginPath();
      ctx.ellipse(0, 0, curR, curR * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Bright inner kinetic ring
      ctx.strokeStyle = secColor;
      ctx.lineWidth = 2.8 * inv + 1;
      ctx.beginPath();
      ctx.ellipse(0, -2, curR * 0.72, curR * 0.20, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (type === 'syrup_puddle') {
      const rad = e.radius || 110;
      const fade = prog > 0.82 ? clamp((1 - prog) / 0.18, 0, 1) : 1;

      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.globalAlpha = 0.90 * fade;

      ctx.fillStyle = '#b45309';
      ctx.strokeStyle = '#451a03';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 0, rad, 11.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#d97706';
      ctx.beginPath();
      ctx.ellipse(0, -1.5, rad * 0.84, 7.8, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(254, 243, 199, 0.60)';
      ctx.beginPath();
      ctx.ellipse(-rad * 0.35, -3, rad * 0.22, 2.5, 0, 0, Math.PI * 2);
      ctx.ellipse(rad * 0.28, -2, rad * 0.16, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.2;
      for (let b = 0; b < 4; b++) {
        const bx = Math.sin(b * 2.4 + 1) * rad * 0.65;
        const bt = (time * 1.4 + b * 0.27) % 1;
        const br = 2.5 + Math.sin(bt * Math.PI) * 3.5;
        ctx.beginPath();
        ctx.arc(bx, -3 - bt * 8, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else if (type === 'laser_beam') {
      const dir = e.facing === -1 || e.dir === -1 ? -1 : 1;
      const x1 = e.x;
      const y1 = e.y;
      const x2 = typeof e.endX === 'number' ? e.endX : x1 + dir * (e.length || e.range || 1400);
      const y2 = typeof e.endY === 'number' ? e.endY : y1;
      const beamW = e.width || 18;
      const pulse = 1 + 0.16 * Math.sin(time * 42);

      ctx.save();
      ctx.lineCap = 'round';

      // Outer cosmic indigo-violet sheath
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.38)';
      ctx.lineWidth = beamW * 2.0 * pulse;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Mid radiant purple-magenta plasma
      ctx.strokeStyle = 'rgba(192, 38, 211, 0.82)';
      ctx.lineWidth = beamW * 1.08 * pulse;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Blazing white-lavender neutron core
      ctx.strokeStyle = '#faf5ff';
      ctx.lineWidth = beamW * 0.44;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Twinkling stardust motes streaming along the beam
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dist = Math.hypot(dx, dy);
      const count = Math.min(10, Math.max(3, Math.floor(dist / 135)));
      ctx.fillStyle = '#e0e7ff';
      for (let s = 0; s < count; s++) {
        const t = (s / count + time * 1.9) % 1;
        const sx = x1 + dx * t;
        const sy = y1 + dy * t + Math.sin(time * 24 + s * 2) * (beamW * 0.55);
        draw4PointStar(ctx, sx, sy, 6.5, 2.0, time * 10 + s);
        ctx.fill();
      }

      // Origin & impact starburst flares
      ctx.fillStyle = '#ffffff';
      draw4PointStar(ctx, x1, y1, beamW * 1.25, beamW * 0.36, time * 16);
      ctx.fill();
      ctx.fillStyle = 'rgba(216, 180, 254, 0.80)';
      draw4PointStar(ctx, x2, y2, beamW * 1.55, beamW * 0.45, -time * 16);
      ctx.fill();
      ctx.restore();
    } else if (type === 'chatter_cone') {
      const dir = e.facing === -1 || e.dir === -1 ? -1 : 1;
      const range = e.range || e.radius || 115;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.scale(dir, 1);

      for (let wIdx = 0; wIdx < 3; wIdx++) {
        const wt = (prog + wIdx * 0.26) % 1;
        const wr = 14 + wt * range;
        ctx.strokeStyle = `rgba(236, 72, 153, ${(1 - wt) * 0.88})`;
        ctx.lineWidth = 4.4 * (1 - wt) + 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, wr, -0.64, 0.64);
        ctx.stroke();
      }

      ctx.globalAlpha = inv;
      ctx.fillStyle = '#fdf2f8';
      ctx.strokeStyle = '#9d174d';
      ctx.lineWidth = 2.4;
      ctx.font = 'italic 900 14px "Barlow Condensed", "Nunito", sans-serif';
      const marks = ['!', '?!', 'BLA!', '...'];
      const mark = marks[i % marks.length];
      const mx = 26 + prog * range * 0.58;
      const my = -14 + Math.sin(time * 18 + i) * 9;
      ctx.strokeText(mark, mx, my);
      ctx.fillText(mark, mx, my);
      ctx.restore();
    } else if (type === 'keycap') {
      const label = e.label || KEYCAP_LABELS[Math.abs(Math.floor((e.seed ?? i) * 7)) % KEYCAP_LABELS.length];
      const rot = e.rotation ?? (time * 9 + i * 1.3);
      const kw = label.length > 2 ? 25 : 17;
      const kh = 16;

      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(rot);
      ctx.globalAlpha = clamp(inv * 1.4, 0, 1);

      ctx.fillStyle = '#27272a';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, -kw * 0.5, -kh * 0.5, kw, kh, 3);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = i % 3 === 0 ? '#a855f7' : '#f4f4f5';
      drawRoundedRect(ctx, -kw * 0.4, -kh * 0.42, kw * 0.8, kh * 0.72, 2);
      ctx.fill();

      ctx.fillStyle = i % 3 === 0 ? '#ffffff' : '#18181b';
      ctx.font = '800 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 0, -0.5);
      ctx.restore();
    } else if (type === 'hypnosis_wave') {
      const dir = e.facing === -1 || e.dir === -1 ? -1 : 1;
      const maxR = e.range || e.radius || 220;
      const dist = lerp(24, maxR, prog);

      ctx.save();
      ctx.translate(e.x + dir * dist * 0.55, e.y);
      ctx.globalAlpha = inv * 0.92;

      // Subtle painted hypnosis orb echo if loaded
      const ayahRig = getRig('ayah');
      if (isImgReady(ayahRig?.images?.special)) {
        const s = 44 + prog * 48;
        ctx.save();
        ctx.globalAlpha = inv * 0.55;
        ctx.rotate(time * 10);
        ctx.drawImage(ayahRig.images.special, -s * 0.5, -s * 0.5, s, s);
        ctx.restore();
      }

      for (let k = 0; k < 2; k++) {
        const sr = 20 + prog * 48 + k * 14;
        ctx.strokeStyle = k === 0 ? '#a855f7' : '#ec4899';
        ctx.lineWidth = 3.2 - k * 0.8;
        drawSpiral(ctx, k * dir * 16, 0, sr, 2.2, time * 10 + k);
      }
      ctx.restore();
    } else if (type === 'hourglass_cast') {
      const maxR = e.radius || e.range || 180;
      const curR = lerp(24, maxR, prog);

      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.globalAlpha = inv * 0.90;

      // Golden temporal wave ring with dark ink rim
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 7 * inv + 3;
      ctx.beginPath();
      ctx.arc(0, 0, curR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4.8 * inv + 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, curR, 0, Math.PI * 2);
      ctx.stroke();

      // Inner stylized golden hourglass flash
      const s = 1 + prog * 0.7;
      ctx.scale(s, s);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(-16, -22);
      ctx.lineTo(16, -22);
      ctx.lineTo(-16, 22);
      ctx.lineTo(16, 22);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    } else if (type === 'pop') {
      const maxR = e.radius || 46;
      const curR = lerp(10, maxR, prog);
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.globalAlpha = inv;

      // Crisp Rayman comic starburst pop
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.strokeStyle = OUTLINE;
      ctx.lineWidth = 2;
      drawComicStarburst(ctx, 0, 0, curR * 0.9, curR * 0.42, 8, prog * 0.8);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = e.color || '#fef08a';
      ctx.lineWidth = 3.8 * inv + 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, curR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.2;
      for (let s = 0; s < 8; s++) {
        const a = (s * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * curR * 0.65, Math.sin(a) * curR * 0.65);
        ctx.lineTo(Math.cos(a) * curR * 1.28, Math.sin(a) * curR * 1.28);
        ctx.stroke();
      }
      ctx.restore();
    } else if (type === 'jett_wind') {
      const dir = e.facing === -1 || e.dir === -1 ? -1 : 1;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.scale(dir, 1);
      ctx.globalAlpha = inv * 0.92;

      // Overlay painted jett_wind sprite if loaded
      const sherifRig = getRig('sherif');
      const windImg = sherifRig?.images?.jett_wind || sherifRig?.images?.special;
      if (isImgReady(windImg)) {
        const s = 0.36 + prog * 0.16;
        const nw = windImg.naturalWidth || windImg.width;
        const nh = windImg.naturalHeight || windImg.height;
        ctx.save();
        ctx.globalAlpha = inv * 0.78;
        ctx.drawImage(windImg, -nw * s * 0.65 - prog * 28, -nh * s * 0.5, nw * s, nh * s);
        ctx.restore();
      }

      // Aerodynamic cyan-white wind-slash ribbons
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4.5 * inv + 1.6;
      ctx.lineCap = 'round';
      for (let wIdx = -1; wIdx <= 1; wIdx++) {
        const wy = wIdx * 17;
        const wx = -prog * 62;
        ctx.beginPath();
        ctx.moveTo(wx + 28, wy);
        ctx.quadraticCurveTo(wx - 12, wy - 10 * wIdx, wx - 64, wy + 5 * wIdx);
        ctx.stroke();
      }

      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(-prog * 24, 0, 24 + prog * 20, -0.9, 0.9);
      ctx.stroke();
      ctx.restore();
    }
  }
}
