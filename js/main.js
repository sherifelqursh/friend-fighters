/**
 * Friend Fighters — Main UI Controller, Live Rayman Showcases, Online 1v1 Lobby,
 * Input/Multi-Touch Manager, Arena HUD & Balance Lab
 */

import {
  loadRoster,
  saveRoster,
  resetRoster,
  cloneDefaultRoster,
  STAT_FIELDS,
  getCharacterById,
} from './characters.js';
import { MAPS, getMapById, drawMapBackground, drawMapPlatforms } from './maps.js';
import { loadAllRigs, getStageImage } from './rig_loader.js';
import { drawShowcasePuppet } from './renderer.js';
import { GameEngine } from './engine.js';
import { NetClient } from './net.js';
import { sfx } from './audio.js';

// ============================================================================
// CONSTANTS & POP-COLOR ROSTER PALETTE (matching image.png)
// ============================================================================

const DEFAULT_ROSTER = cloneDefaultRoster();

const TILE_COLORS = {
  sherif: '#22b8cf',
  hasan: '#ef4444',
  ahmad: '#f59e0b',
  yousof: '#3b82f6',
  amr: '#eab308',
  youssef_kadieb: '#d946a8',
  yousef_helal: '#22c55e',
  youssef_sharara: '#8b5cf6',
  ayah: '#ec4899',
  mariam: '#6366f1',
};

const CPU_DIFFICULTIES = ['easy', 'normal', 'hard'];

const HOME_STAGE_LINEUP = [
  // Back elevated row (3 friends)
  { id: 'amr', rx: 0.24, ry: 0.65, scale: 0.72, facing: 1, phase: 0.4 },
  { id: 'youssef_kadieb', rx: 0.51, ry: 0.63, scale: 0.72, facing: -1, phase: 1.9 },
  { id: 'mariam', rx: 0.79, ry: 0.65, scale: 0.72, facing: -1, phase: 3.1 },
  // Front stone courtyard row (5 friends)
  { id: 'ahmad', rx: 0.14, ry: 0.875, scale: 0.90, facing: 1, phase: 0.8 },
  { id: 'sherif', rx: 0.34, ry: 0.885, scale: 0.96, facing: 1, phase: 2.2 },
  { id: 'hasan', rx: 0.54, ry: 0.885, scale: 0.93, facing: -1, phase: 3.7 },
  { id: 'yousof', rx: 0.73, ry: 0.88, scale: 0.92, facing: -1, phase: 4.8 },
  { id: 'ayah', rx: 0.89, ry: 0.875, scale: 0.90, facing: -1, phase: 5.6 },
];

// ============================================================================
// APP STATE
// ============================================================================

let roster = loadRoster();
let activeScreen = 'home'; // 'home' | 'select' | 'arena'
let selectedMode = 'cpu'; // 'cpu' | 'local' | 'online' | 'training'
let selectedStocks = 3;
let cpuDifficulty = 'normal'; // 'easy' | 'normal' | 'hard'
let selectedMapIndex = 0;

let p1Id = roster[0]?.id || 'sherif';
let p2Id = roster[1]?.id || 'hasan';
let activePickSlot = 0; // 0 = picking P1, 1 = picking P2/CPU

let engine = null;
let isPaused = false;
let isMatchOver = false;
let isMuted = false;
let victoryWinnerId = null;

// Showcase puppet brief attack-pose reaction timers
const showcaseAnim = [
  { mode: 'idle', until: 0 },
  { mode: 'idle', until: 0 },
];

// Animation loop handle for Home stage / Select cards / Victory puppet
let uiRafId = null;
let rigsReady = false;

// Online multiplayer state
let netClient = null;
let netRole = null; // 'host' | 'guest' | null
let netMode = null; // 'ws' | 'p2p' | null
let netRoomCode = '';
let netPingMs = null;
let serverAvailable = false;
let onlineTab = 'ws';
let onlineReady = [false, false]; // [hostP1Ready, guestP2Ready]

// Touch detection
const isTouchDevice =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    (navigator.maxTouchPoints || 0) > 0);
let touchPadVisible = isTouchDevice;

// Balance Lab state
let balanceCharId = p1Id;
let wasPausedBeforeBalance = false;

// Inputs
const makeEmptyInput = () => ({
  left: false,
  right: false,
  up: false,
  down: false,
  attack: false,
  sig: false,
});
const kbInput = [makeEmptyInput(), makeEmptyInput()];
const touchInput = makeEmptyInput();
const heldCodes = new Set();
const activePointers = new Map();

let toastTimer = null;

// ============================================================================
// DOM REFERENCES
// ============================================================================

const $ = (id) => document.getElementById(id);

const els = {
  // Screens
  homeScreen: $('home-screen'),
  selectScreen: $('select-screen'),
  arenaScreen: $('arena-screen'),

  // Home screen
  homeStageCanvas: $('home-stage-canvas'),
  btnMuteHome: $('btn-mute-home'),
  btnHomeOnline: $('btn-home-online'),
  btnHomeCpu: $('btn-home-cpu'),
  btnHomeLocal: $('btn-home-local'),
  btnHomeTraining: $('btn-home-training'),
  btnOpenBalanceHome: $('btn-open-balance-home'),
  btnOpenControls: $('btn-open-controls'),

  // Select screen topbar
  btnSelectBack: $('btn-select-back'),
  selectModePill: $('select-mode-pill'),
  stocksControl: $('stocks-control'),
  btnStocksDec: $('btn-stocks-dec'),
  stocksValue: $('stocks-value'),
  btnStocksInc: $('btn-stocks-inc'),
  stageControl: $('stage-control'),
  btnStagePrev: $('btn-stage-prev'),
  stageDot: $('stage-dot'),
  stageName: $('stage-name'),
  btnStageNext: $('btn-stage-next'),
  cpuDiffWrap: $('cpu-diff-wrap'),
  btnCpuDiff: $('btn-cpu-diff'),
  cpuDiffValue: $('cpu-diff-value'),
  onlineStatusBadge: $('online-status-badge'),
  onlineStatusText: $('online-status-text'),
  btnOnlineLeave: $('btn-online-leave'),
  btnOpenBalanceSelect: $('btn-open-balance-select'),

  // Select roster & showcases
  rosterGrid: $('roster-grid'),
  btnRandomTile: $('btn-random-tile'),
  showcaseP1: $('showcase-p1'),
  showcaseP1Sig: $('showcase-p1-sig'),
  showcaseP1Ready: $('showcase-p1-ready'),
  showcaseP1Slot: $('showcase-p1-slot'),
  showcaseCanvasP1: $('showcase-canvas-p1'),
  showcaseP1Name: $('showcase-p1-name'),
  showcaseP1Moves: $('showcase-p1-moves'),
  showcaseP2: $('showcase-p2'),
  showcaseP2Sig: $('showcase-p2-sig'),
  showcaseP2Ready: $('showcase-p2-ready'),
  showcaseP2Slot: $('showcase-p2-slot'),
  showcaseCanvasP2: $('showcase-canvas-p2'),
  showcaseP2Name: $('showcase-p2-name'),
  showcaseP2Moves: $('showcase-p2-moves'),
  pickIndicator: $('pick-indicator'),
  btnFight: $('btn-fight'),
  btnFightLabel: $('btn-fight-label'),
  btnSwapFighters: $('btn-swap-fighters'),

  // Arena HUD & Canvas
  canvas: $('game-canvas'),
  hudModeBadge: $('hud-mode-badge'),
  hudP1Portrait: $('hud-p1-portrait'),
  hudP1Tag: $('hud-p1-tag'),
  hudP1Name: $('hud-p1-name'),
  hudP1Stocks: $('hud-p1-stocks'),
  hudP1Status: $('hud-p1-status'),
  hudP1HpText: $('hud-p1-hp-text'),
  hudP1HpFill: $('hud-p1-hp-fill'),
  hudP1HpTrail: $('hud-p1-hp-trail'),
  hudP1SigMeter: $('hud-p1-sig-meter'),
  hudP1SigFill: $('hud-p1-sig-fill'),
  hudP1SigLabel: $('hud-p1-sig-label'),
  hudP1ResMeter: $('hud-p1-res-meter'),
  hudP1ResFill: $('hud-p1-res-fill'),
  hudP1ResLabel: $('hud-p1-res-label'),

  hudP2Portrait: $('hud-p2-portrait'),
  hudP2Tag: $('hud-p2-tag'),
  hudP2Name: $('hud-p2-name'),
  hudP2Stocks: $('hud-p2-stocks'),
  hudP2Status: $('hud-p2-status'),
  hudP2HpText: $('hud-p2-hp-text'),
  hudP2HpFill: $('hud-p2-hp-fill'),
  hudP2HpTrail: $('hud-p2-hp-trail'),
  hudP2SigMeter: $('hud-p2-sig-meter'),
  hudP2SigFill: $('hud-p2-sig-fill'),
  hudP2SigLabel: $('hud-p2-sig-label'),
  hudP2ResMeter: $('hud-p2-res-meter'),
  hudP2ResFill: $('hud-p2-res-fill'),
  hudP2ResLabel: $('hud-p2-res-label'),

  btnPause: $('btn-pause'),
  btnBalanceArena: $('btn-balance-arena'),
  btnToggleTouch: $('btn-toggle-touch'),
  btnMuteArena: $('btn-mute-arena'),
  btnBackRoster: $('btn-back-roster'),

  // Touch overlay
  touchOverlay: $('touch-overlay'),
  touchBtnSig: $('touch-btn-sig'),
  touchSigFill: $('touch-sig-fill'),
  touchSigLabel: $('touch-sig-label'),

  // Pause & Victory overlays
  pauseOverlay: $('pause-overlay'),
  btnResume: $('btn-resume'),
  btnPauseRestart: $('btn-pause-restart'),
  btnPauseBalance: $('btn-pause-balance'),
  btnPauseRoster: $('btn-pause-roster'),
  btnPauseHome: $('btn-pause-home'),

  victoryOverlay: $('victory-overlay'),
  victoryCard: $('victory-card'),
  victoryPuppetCanvas: $('victory-puppet-canvas'),
  victoryPortrait: $('victory-portrait'),
  victoryTitle: $('victory-title'),
  victorySub: $('victory-sub'),
  victoryStocksSummary: $('victory-stocks-summary'),
  btnRematch: $('btn-rematch'),
  btnVictoryRoster: $('btn-victory-roster'),
  btnVictoryHome: $('btn-victory-home'),

  // Online modal
  onlineModal: $('online-modal'),
  onlineDetectPill: $('online-detect-pill'),
  btnCloseOnline: $('btn-close-online'),
  tabOnlineWs: $('tab-online-ws'),
  tabOnlineP2p: $('tab-online-p2p'),
  onlinePanelWs: $('online-panel-ws'),
  onlinePanelP2p: $('online-panel-p2p'),
  wsOfflineNote: $('ws-offline-note'),
  btnWsCreate: $('btn-ws-create'),
  wsRoomCreated: $('ws-room-created'),
  wsRoomCodeDisplay: $('ws-room-code-display'),
  btnWsCopyCode: $('btn-ws-copy-code'),
  btnWsCopyLink: $('btn-ws-copy-link'),
  wsHostWaiting: $('ws-host-waiting'),
  wsRoomInput: $('ws-room-input'),
  btnWsJoin: $('btn-ws-join'),
  btnP2pHost: $('btn-p2p-host'),
  p2pHostOfferWrap: $('p2p-host-offer-wrap'),
  p2pOfferOut: $('p2p-offer-out'),
  btnP2pCopyOffer: $('btn-p2p-copy-offer'),
  p2pAnswerIn: $('p2p-answer-in'),
  btnP2pComplete: $('btn-p2p-complete'),
  p2pOfferIn: $('p2p-offer-in'),
  btnP2pJoin: $('btn-p2p-join'),
  p2pGuestAnswerWrap: $('p2p-guest-answer-wrap'),
  p2pAnswerOut: $('p2p-answer-out'),
  btnP2pCopyAnswer: $('btn-p2p-copy-answer'),
  onlineModalStatus: $('online-modal-status'),

  // Balance Lab modal
  balanceModal: $('balance-modal'),
  balanceTabs: $('balance-tabs'),
  balanceCharBanner: $('balance-char-banner'),
  balanceGroups: $('balance-groups'),
  btnCloseBalance: $('btn-close-balance'),
  btnDoneBalance: $('btn-done-balance'),
  btnResetChar: $('btn-reset-char'),
  btnResetAll: $('btn-reset-all'),
  btnExportJson: $('btn-export-json'),
  btnImportJson: $('btn-import-json'),
  importJsonInput: $('import-json-input'),

  // Controls modal
  controlsModal: $('controls-modal'),
  btnCloseControls: $('btn-close-controls'),
  btnDoneControls: $('btn-done-controls'),

  toast: $('toast'),
};

// ============================================================================
// UTILITIES
// ============================================================================

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function playSfx(name) {
  try {
    if (sfx && typeof sfx.play === 'function') {
      sfx.play(name);
    }
  } catch {
    // Ignore audio errors
  }
}

function showToast(message) {
  if (!els.toast) return;
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 2400);
}

async function copyText(text, successMsg) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(successMsg || 'Copied!');
  } catch {
    showToast('Select & copy the code manually');
  }
}

function getDefaultChar(id) {
  return DEFAULT_ROSTER.find((c) => c.id === id) || DEFAULT_ROSTER[0];
}

function isCharModified(char) {
  const def = getDefaultChar(char.id);
  if (!def) return false;
  for (const key of Object.keys(def.stats)) {
    if (Math.abs((char.stats[key] ?? 0) - (def.stats[key] ?? 0)) > 1e-6) {
      return true;
    }
  }
  return false;
}

function getSelectedMap() {
  return MAPS[selectedMapIndex] || MAPS[0];
}

function getModeDisplayLabel() {
  if (selectedMode === 'local') return '1V1 LOCAL';
  if (selectedMode === 'online') return '1V1 ONLINE';
  if (selectedMode === 'training') return 'TRAINING';
  return '1V1 VS CPU';
}

function getP1SlotLabel() {
  if (selectedMode === 'online') return netRole === 'host' ? 'YOU' : 'HOST';
  return 'P1';
}

function getP2SlotLabel() {
  if (selectedMode === 'local') return 'P2';
  if (selectedMode === 'training') return 'DUMMY';
  if (selectedMode === 'online') return netRole === 'guest' ? 'YOU' : 'ONLINE';
  return 'CPU';
}

function getP2ShortBadge() {
  if (selectedMode === 'local') return 'P2';
  if (selectedMode === 'training') return 'BOT';
  if (selectedMode === 'online') return netRole === 'guest' ? 'YOU' : 'P2';
  return 'CPU';
}

function getP1ShortBadge() {
  if (selectedMode === 'online') return netRole === 'host' ? 'YOU' : 'P1';
  return 'P1';
}

function syncMuteUI() {
  if (sfx && typeof sfx.setMuted === 'function') {
    sfx.setMuted(isMuted);
  }
  const icon = isMuted ? '🔇' : '🔊';
  if (els.btnMuteHome) {
    els.btnMuteHome.setAttribute('aria-pressed', String(isMuted));
    const sp = els.btnMuteHome.querySelector('[data-mute-icon]');
    if (sp) sp.textContent = icon;
  }
  if (els.btnMuteArena) {
    els.btnMuteArena.setAttribute('aria-pressed', String(isMuted));
    els.btnMuteArena.textContent = icon;
  }
}

function toggleMute() {
  isMuted = !isMuted;
  syncMuteUI();
  if (!isMuted) playSfx('select');
}

function syncTouchOverlayUI() {
  if (els.touchOverlay) {
    els.touchOverlay.hidden = !touchPadVisible || activeScreen !== 'arena';
  }
  if (els.btnToggleTouch) {
    els.btnToggleTouch.setAttribute('aria-pressed', String(touchPadVisible));
  }
}

// ============================================================================
// SCREEN NAVIGATION
// ============================================================================

function showScreen(screenName) {
  activeScreen = screenName;
  els.homeScreen.hidden = screenName !== 'home';
  els.selectScreen.hidden = screenName !== 'select';
  els.arenaScreen.hidden = screenName !== 'arena';

  if (screenName !== 'arena') {
    if (engine) {
      engine.stop();
      engine = null;
    }
    isPaused = false;
    isMatchOver = false;
    els.pauseOverlay.hidden = true;
    els.victoryOverlay.hidden = true;
    clearAllInputs();
  }

  syncTouchOverlayUI();

  if (screenName === 'select') {
    renderSelectScreen();
  }

  ensureUiAnimLoop();
}

function enterModeSelect(mode) {
  playSfx('select');
  selectedMode = mode;
  activePickSlot = mode === 'online' ? (netRole === 'guest' ? 1 : 0) : 0;
  onlineReady = [false, false];
  showScreen('select');
}

// ============================================================================
// LIVE ANIMATED SHOWCASE LOOPS (Home Stage, Select Cards, Victory Puppet)
// ============================================================================

function ensureUiAnimLoop() {
  const needsLoop =
    activeScreen === 'home' ||
    activeScreen === 'select' ||
    (activeScreen === 'arena' && !els.victoryOverlay.hidden);

  if (needsLoop && uiRafId === null) {
    uiRafId = requestAnimationFrame(uiAnimTick);
  } else if (!needsLoop && uiRafId !== null) {
    cancelAnimationFrame(uiRafId);
    uiRafId = null;
  }
}

function uiAnimTick(nowMs) {
  const t = nowMs * 0.001;

  if (activeScreen === 'home') {
    drawHomeStageCanvas(t);
  } else if (activeScreen === 'select') {
    drawSelectShowcaseCard(els.showcaseCanvasP1, p1Id, 1, t, 0);
    drawSelectShowcaseCard(els.showcaseCanvasP2, p2Id, -1, t, 1);
  } else if (activeScreen === 'arena' && !els.victoryOverlay.hidden && victoryWinnerId) {
    drawVictoryPuppetCanvas(victoryWinnerId, t);
  } else {
    uiRafId = null;
    return;
  }

  uiRafId = requestAnimationFrame(uiAnimTick);
}

function drawHomeStageCanvas(t) {
  const canvas = els.homeStageCanvas;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  const w = rect.width;
  const h = rect.height;

  // 1. Background stage art: painted Rayman courtyard (dojo_glade) with cover framing
  const stageImg = typeof getStageImage === 'function' ? getStageImage('dojo_glade') : null;
  if (stageImg && stageImg.naturalWidth > 0) {
    const imgRatio = stageImg.naturalWidth / stageImg.naturalHeight;
    const viewRatio = w / h;
    let drawW = w;
    let drawH = h;
    let offsetX = 0;
    let offsetY = 0;
    if (viewRatio > imgRatio) {
      drawW = w;
      drawH = w / imgRatio;
      offsetY = (h - drawH) * 0.65;
    } else {
      drawH = h;
      drawW = h * imgRatio;
      offsetX = (w - drawW) * 0.62;
    }
    ctx.drawImage(stageImg, offsetX, offsetY, drawW, drawH);
  } else {
    // Crisp fallback to maps.js Dojo Glade
    ctx.save();
    ctx.scale(w / 1280, h / 720);
    const dojoMap = getMapById('dojo_glade');
    drawMapBackground(ctx, dojoMap, 1280, 720, t);
    drawMapPlatforms(ctx, dojoMap, t);
    ctx.restore();
  }

  // 2. Determine visible stage region (right ~62% on desktop, full width on stacked mobile)
  const isStacked = window.innerWidth <= 900;
  const areaX = isStacked ? 0 : w * 0.37;
  const areaW = w - areaX;
  const baseScale = isStacked
    ? clamp(h / 245, 0.42, 0.85)
    : clamp(Math.min(areaW / 760, h / 560), 0.58, 1.16);

  // Subtle floating stone perches for the 3 back-row friends
  for (let i = 0; i < 3; i++) {
    const item = HOME_STAGE_LINEUP[i];
    const px = areaX + areaW * item.rx;
    const py = h * item.ry + Math.sin(t * 1.4 + item.phase) * 4;
    const ledgeW = 108 * baseScale;
    const ledgeH = 14 * baseScale;
    ctx.fillStyle = 'rgba(22, 18, 30, 0.45)';
    ctx.beginPath();
    ctx.ellipse(px, py + 7 * baseScale, ledgeW * 0.52, ledgeH * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6c7a6b';
    ctx.fillRect(px - ledgeW * 0.48, py - 2 * baseScale, ledgeW * 0.96, ledgeH * 0.72);
    ctx.fillStyle = '#53b85d';
    ctx.fillRect(px - ledgeW * 0.5, py - 4 * baseScale, ledgeW, 5 * baseScale);
  }

  // 3. Draw live animated Rayman-rigged friends idling & bouncing on stage!
  for (let i = 0; i < HOME_STAGE_LINEUP.length; i++) {
    const item = HOME_STAGE_LINEUP[i];
    // On narrow stacked mobile, show the 5 front-row friends cleanly
    if (isStacked && i < 3) continue;
    const px = areaX + areaW * item.rx;
    const bobOffset = i < 3 ? Math.sin(t * 1.4 + item.phase) * 4 : 0;
    const py = h * (isStacked ? 0.90 : item.ry) + bobOffset;
    const sc = item.scale * baseScale * (isStacked ? 1.05 : 1.0);
    if (typeof drawShowcasePuppet === 'function') {
      drawShowcasePuppet(ctx, item.id, px, py, sc, t, {
        facing: item.facing,
        pedestal: false,
        anim: 'idle',
        phaseOffset: item.phase,
      });
    }
  }

  // 4. Drifting golden Rayman sunlit motes
  for (let i = 0; i < 16; i++) {
    const mx = areaX + (((i * 117.3 + t * (14 + (i % 4) * 5)) % Math.max(100, areaW)));
    const my = ((i * 73.1 + Math.sin(t * 1.1 + i) * 28) % Math.max(80, h * 0.85));
    const alpha = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.3));
    ctx.fillStyle = `rgba(255, 244, 175, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(mx, my, 2 + (i % 3) * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawSelectShowcaseCard(canvas, charId, facing, t, slotIdx) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const animInfo = showcaseAnim[slotIdx];
  const animName = animInfo && t < animInfo.until ? animInfo.mode : 'idle';

  if (typeof drawShowcasePuppet === 'function') {
    drawShowcasePuppet(ctx, charId, w * 0.5, h * 0.855, 1.02, t, {
      facing,
      pedestal: true,
      anim: animName,
      phaseOffset: slotIdx * 1.85,
    });
  }
}

function drawVictoryPuppetCanvas(charId, t) {
  const canvas = els.victoryPuppetCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (typeof drawShowcasePuppet === 'function') {
    drawShowcasePuppet(ctx, charId, w * 0.5, h * 0.86, 0.92, t, {
      facing: 1,
      pedestal: true,
      anim: 'idle',
      phaseOffset: 0.4,
    });
  }
}

function triggerShowcasePose(slotIdx) {
  const nowSec = performance.now() * 0.001;
  showcaseAnim[slotIdx] = { mode: 'attack', until: nowSec + 0.45 };
}

// ============================================================================
// CHARACTER SELECT SCREEN RENDERING
// ============================================================================

function renderSelectTopbar() {
  // Mode pill
  els.selectModePill.innerHTML = `<span>${escapeHtml(getModeDisplayLabel())}</span>`;

  // Stocks selector
  const isOnlineGuest = selectedMode === 'online' && netRole === 'guest';
  els.stocksValue.textContent = String(selectedStocks);
  els.btnStocksDec.disabled = isOnlineGuest || selectedStocks <= 1;
  els.btnStocksInc.disabled = isOnlineGuest || selectedStocks >= 5;
  els.stocksControl.hidden = selectedMode === 'training';

  // Stage selector
  const map = getSelectedMap();
  els.stageDot.style.background = map.accentColor || '#ff7b3b';
  els.stageName.textContent = map.name.toUpperCase();
  els.btnStagePrev.disabled = isOnlineGuest;
  els.btnStageNext.disabled = isOnlineGuest;

  // CPU Difficulty toggle (CPU mode only)
  els.cpuDiffWrap.hidden = selectedMode !== 'cpu';
  els.cpuDiffValue.textContent = cpuDifficulty.toUpperCase();
  els.btnCpuDiff.dataset.diff = cpuDifficulty;

  // Online Room Badge (Online mode only)
  els.onlineStatusBadge.hidden = selectedMode !== 'online';
  if (selectedMode === 'online') {
    const label = netMode === 'ws' && netRoomCode ? `ROOM ${netRoomCode}` : 'DIRECT P2P';
    const pingText = typeof netPingMs === 'number' ? ` • ${Math.round(netPingMs)}ms` : ' • LIVE';
    els.onlineStatusText.textContent = `${label}${pingText}`;
  }
}

function renderRosterGrid() {
  const p1Badge = getP1ShortBadge();
  const p2Badge = getP2ShortBadge();

  els.rosterGrid.innerHTML = roster
    .map((char) => {
      const isP1 = char.id === p1Id;
      const isP2 = char.id === p2Id;
      const classes = ['roster-tile'];
      if (isP1) classes.push('is-p1');
      if (isP2) classes.push('is-p2');
      const tileBg = TILE_COLORS[char.id] || char.visual?.accentColor || '#d946a8';

      return `
        <button
          class="${classes.join(' ')}"
          style="--tile-bg: ${escapeHtml(tileBg)}"
          data-char-id="${escapeHtml(char.id)}"
          type="button"
          aria-label="Select ${escapeHtml(char.name)}"
        >
          <div class="tile-badges">
            ${isP1 ? `<span class="tile-badge tile-badge--p1">${escapeHtml(p1Badge)}</span>` : ''}
            ${isP2 ? `<span class="tile-badge tile-badge--p2">${escapeHtml(p2Badge)}</span>` : ''}
          </div>
          <div class="roster-tile__art">
            <img class="roster-tile__img" src="${escapeHtml(char.visual.portrait)}" alt="${escapeHtml(char.name)}" />
          </div>
          <div class="roster-tile__name">${escapeHtml((char.shortName || char.name).toUpperCase())}</div>
        </button>
      `;
    })
    .join('');
}

function renderShowcaseCards() {
  const p1Char = getCharacterById(roster, p1Id);
  const p2Char = getCharacterById(roster, p2Id);
  const isOnline = selectedMode === 'online';

  if (p1Char) {
    els.showcaseP1Sig.textContent = (p1Char.sigName || 'SPECIAL').toUpperCase();
    els.showcaseP1Slot.textContent = getP1SlotLabel();
    els.showcaseP1Name.textContent = p1Char.name.toUpperCase();
    els.showcaseP1Moves.textContent = `${p1Char.basicName}  •  ${p1Char.sigName}`;
  }
  if (p2Char) {
    els.showcaseP2Sig.textContent = (p2Char.sigName || 'SPECIAL').toUpperCase();
    els.showcaseP2Slot.textContent = getP2SlotLabel();
    els.showcaseP2Name.textContent = p2Char.name.toUpperCase();
    els.showcaseP2Moves.textContent = `${p2Char.basicName}  •  ${p2Char.sigName}`;
  }

  // Active picking highlight
  if (isOnline) {
    els.showcaseP1.classList.toggle('is-picking', netRole === 'host' && !onlineReady[0]);
    els.showcaseP2.classList.toggle('is-picking', netRole === 'guest' && !onlineReady[1]);
    els.showcaseP1Ready.hidden = !onlineReady[0];
    els.showcaseP2Ready.hidden = !onlineReady[1];
  } else {
    els.showcaseP1.classList.toggle('is-picking', activePickSlot === 0);
    els.showcaseP2.classList.toggle('is-picking', activePickSlot === 1);
    els.showcaseP1Ready.hidden = true;
    els.showcaseP2Ready.hidden = true;
  }

  // Center CTA & Swap
  els.btnSwapFighters.hidden = isOnline;
  if (isOnline) {
    const myIdx = netRole === 'guest' ? 1 : 0;
    const myReady = onlineReady[myIdx];
    const oppReady = onlineReady[1 - myIdx];
    els.btnFight.classList.toggle('is-ready-locked', myReady);
    els.btnFightLabel.textContent = myReady ? (oppReady ? 'STARTING...' : 'READY ✓') : 'READY!';
    els.pickIndicator.className = 'pick-pill pick-pill--online';
    els.pickIndicator.innerHTML = `<span>${myReady ? 'WAITING FOR OPPONENT' : 'PICK & CLICK READY'}</span>`;
  } else {
    els.btnFight.classList.remove('is-ready-locked');
    els.btnFightLabel.textContent = 'FIGHT!';
    els.pickIndicator.className = `pick-pill ${activePickSlot === 0 ? 'pick-pill--p1' : 'pick-pill--p2'}`;
    els.pickIndicator.innerHTML = `<span>PICKING ${activePickSlot === 0 ? 'P1' : getP2SlotLabel()}</span>`;
  }
}

function renderSelectScreen() {
  renderSelectTopbar();
  renderRosterGrid();
  renderShowcaseCards();
}

// ============================================================================
// ONLINE 1V1 MULTIPLAYER CONTROLLER (WebSocket Room + Direct WebRTC P2P)
// ============================================================================

function setOnlineModalStatus(msg, tone = '') {
  if (!els.onlineModalStatus) return;
  els.onlineModalStatus.textContent = msg;
  els.onlineModalStatus.className = `online-status-line${tone ? ` is-${tone}` : ''}`;
}

function switchOnlineTab(tab) {
  onlineTab = tab;
  const isWs = tab === 'ws';
  els.tabOnlineWs.classList.toggle('is-active', isWs);
  els.tabOnlineWs.setAttribute('aria-selected', String(isWs));
  els.tabOnlineP2p.classList.toggle('is-active', !isWs);
  els.tabOnlineP2p.setAttribute('aria-selected', String(!isWs));
  els.onlinePanelWs.hidden = !isWs;
  els.onlinePanelP2p.hidden = isWs;
}

function teardownNetClient(silent = false) {
  if (netClient) {
    try {
      netClient.close();
    } catch {
      // Ignore close error
    }
    netClient = null;
  }
  netRole = null;
  netMode = null;
  netRoomCode = '';
  netPingMs = null;
  onlineReady = [false, false];

  // Reset online modal sub-states
  if (els.wsRoomCreated) els.wsRoomCreated.hidden = true;
  if (els.p2pHostOfferWrap) els.p2pHostOfferWrap.hidden = true;
  if (els.p2pGuestAnswerWrap) els.p2pGuestAnswerWrap.hidden = true;

  if (!silent) {
    showToast('Disconnected from online session');
  }
}

function createBoundNetClient() {
  teardownNetClient(true);
  netClient = new NetClient();

  netClient.on('peer_joined', () => {
    const st = netClient.getStatus();
    netMode = st.mode || netMode;
    netRole = st.role || netRole;
    netRoomCode = st.roomCode || netRoomCode;
    enterOnlineCharacterSelect();
  });

  netClient.on('connected', () => {
    const st = netClient.getStatus();
    if (st.peerConnected) {
      netMode = st.mode || netMode;
      netRole = st.role || netRole;
      netRoomCode = st.roomCode || netRoomCode;
      enterOnlineCharacterSelect();
    }
  });

  netClient.on('latency', (ms) => {
    netPingMs = ms;
    if (activeScreen === 'select' && selectedMode === 'online') {
      renderSelectTopbar();
    } else if (activeScreen === 'arena' && selectedMode === 'online') {
      els.hudModeBadge.innerHTML = `<span>ONLINE • ${Math.round(ms)}ms</span>`;
    }
  });

  netClient.on('message', (msg) => {
    if (!msg || typeof msg !== 'object') return;
    handleOnlineMessage(msg.type, msg.payload || {});
  });

  netClient.on('peer_left', () => {
    showToast('Opponent disconnected');
    teardownNetClient(true);
    if (selectedMode === 'online' && activeScreen !== 'home') {
      showScreen('home');
    } else {
      setOnlineModalStatus('Opponent left the room.', 'error');
    }
  });

  netClient.on('error', (err) => {
    const message = err?.message || 'Connection error';
    setOnlineModalStatus(message, 'error');
    showToast(message);
  });

  return netClient;
}

function enterOnlineCharacterSelect() {
  if (!els.onlineModal.hidden) {
    els.onlineModal.hidden = true;
  }
  if (activeScreen === 'select' && selectedMode === 'online') {
    return;
  }
  playSfx('select');
  selectedMode = 'online';
  onlineReady = [false, false];
  activePickSlot = netRole === 'guest' ? 1 : 0;
  showScreen('select');
  showToast(netRole === 'host' ? 'Opponent connected! Pick your fighter' : 'Joined match! Pick your fighter');

  if (netRole === 'host') {
    broadcastHostLobbyState();
  }
}

function broadcastHostLobbyState() {
  if (!netClient || netRole !== 'host') return;
  netClient.send('lobby_state', {
    p1Id,
    p2Id,
    stocks: selectedStocks,
    mapId: getSelectedMap().id,
    p1Ready: onlineReady[0],
    p2Ready: onlineReady[1],
  });
}

function maybeLaunchOnlineMatchFromHost() {
  if (selectedMode !== 'online' || netRole !== 'host') return;
  if (onlineReady[0] && onlineReady[1]) {
    const payload = {
      p1Id,
      p2Id,
      stocks: selectedStocks,
      mapId: getSelectedMap().id,
    };
    netClient?.send('start_match', payload);
    startMatch();
  }
}

function handleOnlineMessage(type, payload) {
  switch (type) {
    case 'lobby_state': {
      if (netRole === 'guest') {
        if (payload.p1Id) p1Id = payload.p1Id;
        if (payload.p2Id) p2Id = payload.p2Id;
        if (typeof payload.stocks === 'number') selectedStocks = clamp(payload.stocks, 1, 5);
        if (payload.mapId) {
          const idx = MAPS.findIndex((m) => m.id === payload.mapId);
          if (idx >= 0) selectedMapIndex = idx;
        }
        if (typeof payload.p1Ready === 'boolean') onlineReady[0] = payload.p1Ready;
        if (typeof payload.p2Ready === 'boolean') onlineReady[1] = payload.p2Ready;
        if (activeScreen === 'select') renderSelectScreen();
      }
      break;
    }
    case 'pick_char': {
      if (netRole === 'host' && payload.charId) {
        p2Id = payload.charId;
        onlineReady[1] = false;
        triggerShowcasePose(1);
        broadcastHostLobbyState();
        if (activeScreen === 'select') renderSelectScreen();
      } else if (netRole === 'guest' && payload.charId) {
        p1Id = payload.charId;
        triggerShowcasePose(0);
        if (activeScreen === 'select') renderSelectScreen();
      }
      break;
    }
    case 'ready': {
      const isReady = Boolean(payload.ready);
      if (netRole === 'host') {
        onlineReady[1] = isReady;
        broadcastHostLobbyState();
        if (activeScreen === 'select') renderSelectScreen();
        maybeLaunchOnlineMatchFromHost();
      } else if (netRole === 'guest') {
        onlineReady[0] = isReady;
        if (activeScreen === 'select') renderSelectScreen();
      }
      break;
    }
    case 'start_match': {
      if (payload.p1Id) p1Id = payload.p1Id;
      if (payload.p2Id) p2Id = payload.p2Id;
      if (typeof payload.stocks === 'number') selectedStocks = clamp(payload.stocks, 1, 5);
      if (payload.mapId) {
        const idx = MAPS.findIndex((m) => m.id === payload.mapId);
        if (idx >= 0) selectedMapIndex = idx;
      }
      startMatch();
      break;
    }
    case 'rematch': {
      if (activeScreen === 'arena') {
        if (payload.toSelect) {
          onlineReady = [false, false];
          showScreen('select');
          if (netRole === 'host') broadcastHostLobbyState();
        } else {
          restartRound(false);
        }
      }
      break;
    }
    default:
      break;
  }
}

async function openOnlineModal(prefillRoom = '') {
  playSfx('select');
  els.onlineModal.hidden = false;
  els.onlineDetectPill.textContent = 'CHECKING...';
  els.onlineDetectPill.classList.remove('is-online');
  setOnlineModalStatus('Checking for Room Code server...');

  const probe = new NetClient();
  serverAvailable = false;
  try {
    serverAvailable = await probe.detectServer();
  } catch {
    serverAvailable = false;
  }

  els.wsOfflineNote.hidden = serverAvailable;
  if (serverAvailable) {
    els.onlineDetectPill.textContent = 'SERVER ROOMS READY';
    els.onlineDetectPill.classList.add('is-online');
    switchOnlineTab('ws');
    setOnlineModalStatus('Create a 4-letter Room Code or join your friend\'s room!', 'ok');
  } else {
    els.onlineDetectPill.textContent = 'DIRECT P2P INTERNET';
    els.onlineDetectPill.classList.add('is-online');
    switchOnlineTab(prefillRoom ? 'ws' : 'p2p');
    setOnlineModalStatus('No backend needed — exchange an Offer/Answer code to fight peer-to-peer over the internet!');
  }

  if (prefillRoom) {
    els.wsRoomInput.value = prefillRoom.toUpperCase();
    if (serverAvailable) {
      handleWsJoinRoom();
    }
  }
}

function closeOnlineModal() {
  playSfx('select');
  els.onlineModal.hidden = true;
  if (selectedMode !== 'online' || activeScreen === 'home') {
    teardownNetClient(true);
  }
}

async function handleWsCreateRoom() {
  playSfx('select');
  try {
    const client = createBoundNetClient();
    setOnlineModalStatus('Creating room...');
    const res = await client.createRoom();
    netMode = res.mode || 'ws';
    netRole = res.role || 'host';
    netRoomCode = res.roomCode || '';
    els.wsRoomCodeDisplay.textContent = netRoomCode;
    els.wsRoomCreated.hidden = false;
    setOnlineModalStatus(`Room ${netRoomCode} ready! Share the code or invite link.`, 'ok');
  } catch (err) {
    setOnlineModalStatus(err?.message || 'Could not create room (server unavailable). Use Direct P2P tab!', 'error');
  }
}

async function handleWsJoinRoom() {
  const code = (els.wsRoomInput.value || '').trim().toUpperCase();
  if (code.length < 3) {
    setOnlineModalStatus('Enter a valid 4-letter room code first.', 'error');
    return;
  }
  playSfx('select');
  try {
    const client = createBoundNetClient();
    setOnlineModalStatus(`Joining room ${code}...`);
    const res = await client.joinRoom(code);
    netMode = res.mode || 'ws';
    netRole = res.role || 'guest';
    netRoomCode = res.roomCode || code;
    enterOnlineCharacterSelect();
  } catch (err) {
    setOnlineModalStatus(err?.message || `Failed to join room ${code}.`, 'error');
  }
}

async function handleP2pHostOffer() {
  playSfx('select');
  try {
    const client = createBoundNetClient();
    netMode = 'p2p';
    netRole = 'host';
    setOnlineModalStatus('Gathering ICE candidates (~2s)...');
    els.btnP2pHost.disabled = true;
    const offerCode = await client.createP2POffer();
    els.p2pOfferOut.value = offerCode;
    els.p2pHostOfferWrap.hidden = false;
    setOnlineModalStatus('Offer Code generated! Copy and send it to your friend, then paste their Answer Code.', 'ok');
  } catch (err) {
    setOnlineModalStatus(err?.message || 'Failed to generate WebRTC offer.', 'error');
  } finally {
    els.btnP2pHost.disabled = false;
  }
}

async function handleP2pCompleteAnswer() {
  const answer = (els.p2pAnswerIn.value || '').trim();
  if (!answer) {
    setOnlineModalStatus('Paste your friend\'s Answer Code (FF2:...) first.', 'error');
    return;
  }
  playSfx('select');
  try {
    setOnlineModalStatus('Connecting peer-to-peer...');
    await netClient.completeP2PAnswer(answer);
    netMode = 'p2p';
    netRole = 'host';
    enterOnlineCharacterSelect();
  } catch (err) {
    setOnlineModalStatus(err?.message || 'Invalid Answer Code or connection timed out.', 'error');
  }
}

async function handleP2pJoinOffer() {
  const offer = (els.p2pOfferIn.value || '').trim();
  if (!offer) {
    setOnlineModalStatus('Paste the Host\'s Offer Code (FF1:...) first.', 'error');
    return;
  }
  playSfx('select');
  try {
    const client = createBoundNetClient();
    netMode = 'p2p';
    netRole = 'guest';
    setOnlineModalStatus('Generating P2P Answer Code (~2s)...');
    els.btnP2pJoin.disabled = true;
    const answerCode = await client.acceptP2POffer(offer);
    els.p2pAnswerOut.value = answerCode;
    els.p2pGuestAnswerWrap.hidden = false;
    setOnlineModalStatus('Copy & send your Answer Code back to Host — you will connect automatically!', 'ok');
  } catch (err) {
    setOnlineModalStatus(err?.message || 'Invalid Offer Code.', 'error');
  } finally {
    els.btnP2pJoin.disabled = false;
  }
}

// ============================================================================
// ARENA HUD, STOCKS & MATCH LIFECYCLE
// ============================================================================

function renderStockHearts(el, current, max, isP2) {
  if (!el) return;
  if (selectedMode === 'training' || max <= 0) {
    el.innerHTML = '';
    return;
  }
  const count = clamp(max, 1, 5);
  const alive = clamp(Math.round(current), 0, count);
  let html = '';
  for (let i = 0; i < count; i++) {
    const lost = i >= alive;
    html += `<span class="hud-stock-heart ${isP2 ? 'hud-stock-heart--p2' : ''} ${lost ? 'is-lost' : ''}">♥</span>`;
  }
  el.innerHTML = html;
}

function initArenaHudStatic() {
  const p1Char = getCharacterById(roster, p1Id);
  const p2Char = getCharacterById(roster, p2Id);

  els.hudP1Portrait.src = p1Char.visual.portrait;
  els.hudP1Name.textContent = (p1Char.shortName || p1Char.name).toUpperCase();
  els.hudP1Tag.textContent = getP1SlotLabel();

  els.hudP2Portrait.src = p2Char.visual.portrait;
  els.hudP2Name.textContent = (p2Char.shortName || p2Char.name).toUpperCase();
  els.hudP2Tag.textContent = getP2SlotLabel();

  let badgeText = getModeDisplayLabel();
  if (selectedMode === 'cpu') {
    badgeText = `1V1 VS CPU • ${cpuDifficulty.toUpperCase()}`;
  } else if (selectedMode === 'online') {
    badgeText = typeof netPingMs === 'number' ? `ONLINE • ${Math.round(netPingMs)}ms` : '1V1 ONLINE';
  }
  els.hudModeBadge.innerHTML = `<span>${escapeHtml(badgeText)}</span>`;

  // Disable mid-match Balance Lab & Pause button in online mode to keep both peers in sync
  const isOnline = selectedMode === 'online';
  els.btnBalanceArena.hidden = isOnline;
  els.btnPause.hidden = isOnline;

  renderStockHearts(els.hudP1Stocks, selectedStocks, selectedStocks, false);
  renderStockHearts(els.hudP2Stocks, selectedStocks, selectedStocks, true);

  els.hudP1HpFill.style.width = '100%';
  els.hudP1HpTrail.style.width = '100%';
  els.hudP2HpFill.style.width = '100%';
  els.hudP2HpTrail.style.width = '100%';
  els.hudP1HpText.textContent = `${Math.round(p1Char.stats.maxHp)}`;
  els.hudP2HpText.textContent = `${Math.round(p2Char.stats.maxHp)}`;
  els.hudP1Status.innerHTML = '';
  els.hudP2Status.innerHTML = '';
}

function extractFighterHud(snapshot, idx) {
  if (!snapshot) return null;
  if (Array.isArray(snapshot.fighters)) return snapshot.fighters[idx] || null;
  if (Array.isArray(snapshot.players)) return snapshot.players[idx] || null;
  if (idx === 0) return snapshot.p1 || snapshot[0] || null;
  return snapshot.p2 || snapshot[1] || null;
}

function updateFighterHud(idx, data, char) {
  if (!data || !char) return;

  const isP1 = idx === 0;
  const hpText = isP1 ? els.hudP1HpText : els.hudP2HpText;
  const hpFill = isP1 ? els.hudP1HpFill : els.hudP2HpFill;
  const hpTrail = isP1 ? els.hudP1HpTrail : els.hudP2HpTrail;
  const stocksEl = isP1 ? els.hudP1Stocks : els.hudP2Stocks;
  const sigMeter = isP1 ? els.hudP1SigMeter : els.hudP2SigMeter;
  const sigFill = isP1 ? els.hudP1SigFill : els.hudP2SigFill;
  const sigLabel = isP1 ? els.hudP1SigLabel : els.hudP2SigLabel;
  const resMeter = isP1 ? els.hudP1ResMeter : els.hudP2ResMeter;
  const resFill = isP1 ? els.hudP1ResFill : els.hudP2ResFill;
  const resLabel = isP1 ? els.hudP1ResLabel : els.hudP2ResLabel;
  const statusEl = isP1 ? els.hudP1Status : els.hudP2Status;

  // Stocks
  const maxStocks = Number(data.maxStocks ?? selectedStocks);
  const curStocks = Number(data.stocks ?? maxStocks);
  renderStockHearts(stocksEl, curStocks, maxStocks, !isP1);

  // HP
  const maxHp = Math.max(1, Number(data.maxHp ?? char.stats.maxHp ?? 100));
  const hp = clamp(Number(data.hp ?? maxHp), 0, maxHp);
  const hpPct = (hp / maxHp) * 100;
  hpText.textContent = `${Math.ceil(hp)}`;
  hpFill.style.width = `${hpPct.toFixed(1)}%`;
  hpTrail.style.width = `${hpPct.toFixed(1)}%`;
  hpFill.classList.toggle('is-low', hpPct < 28);

  // Signature cooldown
  const sigMax = Math.max(0.1, Number(data.sigCooldownMax ?? data.sigMaxCooldown ?? char.stats.sigCooldown ?? 5));
  const sigCd = Math.max(0, Number(data.sigCooldown ?? data.sigCooldownTimer ?? 0));
  const sigReady = sigCd <= 0.04;
  const sigPct = sigReady ? 100 : clamp(((sigMax - sigCd) / sigMax) * 100, 0, 100);

  sigMeter.classList.toggle('is-ready', sigReady);
  sigFill.style.width = `${sigPct.toFixed(1)}%`;
  sigLabel.textContent = sigReady ? `${(char.sigName || 'SPECIAL').toUpperCase()} READY!` : `${sigCd.toFixed(1)}s`;

  // Sync mobile Touch SPECIAL button to the local player's cooldown
  const localPlayerIdx = selectedMode === 'online' && netRole === 'guest' ? 1 : 0;
  if (idx === localPlayerIdx && els.touchBtnSig) {
    els.touchBtnSig.classList.toggle('is-ready', sigReady);
    els.touchSigFill.style.height = `${sigPct.toFixed(1)}%`;
    els.touchSigLabel.textContent = sigReady ? 'READY!' : `${sigCd.toFixed(1)}s`;
  }

  // Secondary resource bar (Ammo / Hold Energy / Soccer Charge)
  const maxAmmo = data.maxAmmo ?? char.stats.basicAmmo;
  const holdMax = data.holdMax ?? char.stats.basicHoldMaxTime;
  const chargeRatio = Number(data.chargeRatio ?? 0);

  if (typeof maxAmmo === 'number' && maxAmmo > 0) {
    const ammo = clamp(Number(data.ammo ?? maxAmmo), 0, maxAmmo);
    const reloadTimer = Number(data.reloadTimer ?? 0);
    const reloading = Boolean(data.reloading) || reloadTimer > 0.02;
    resMeter.classList.remove('is-hidden');
    resMeter.classList.toggle('is-warning', reloading || ammo <= 2);
    if (reloading) {
      const reloadMax = Math.max(0.1, Number(data.reloadMax ?? char.stats.basicReloadTime ?? 0.5));
      const pct = clamp(((reloadMax - reloadTimer) / reloadMax) * 100, 0, 100);
      resFill.style.width = `${pct.toFixed(1)}%`;
      resLabel.textContent = 'RELOAD...';
    } else {
      resFill.style.width = `${((ammo / maxAmmo) * 100).toFixed(1)}%`;
      resLabel.textContent = `AMMO ${Math.round(ammo)}/${Math.round(maxAmmo)}`;
    }
  } else if (typeof holdMax === 'number' && holdMax > 0) {
    const holdUsed = clamp(Number(data.holdMeter ?? data.holdTimer ?? 0), 0, holdMax);
    const overheatTimer = Number(data.holdOverheatTimer ?? data.reloadTimer ?? 0);
    const overheated = Boolean(data.overheated || data.reloading) || overheatTimer > 0.02;
    resMeter.classList.remove('is-hidden');
    resMeter.classList.toggle('is-warning', overheated || holdUsed / holdMax > 0.72);
    if (overheated) {
      const coolMax = Math.max(0.1, Number(data.reloadMax ?? char.stats.basicReloadTime ?? 1.0));
      const pct = clamp((overheatTimer / coolMax) * 100, 0, 100);
      resFill.style.width = `${pct.toFixed(1)}%`;
      resLabel.textContent = `COOLING ${overheatTimer.toFixed(1)}s`;
    } else {
      const remainingPct = clamp(((holdMax - holdUsed) / holdMax) * 100, 0, 100);
      resFill.style.width = `${remainingPct.toFixed(1)}%`;
      resLabel.textContent = `ENERGY ${Math.round(remainingPct)}%`;
    }
  } else if (char.basicType === 'soccer_charge' || chargeRatio > 0.01) {
    resMeter.classList.remove('is-hidden');
    resMeter.classList.toggle('is-warning', chargeRatio >= 0.85);
    resFill.style.width = `${(clamp(chargeRatio, 0, 1) * 100).toFixed(1)}%`;
    resLabel.textContent = chargeRatio > 0.02 ? `POWER ${Math.round(chargeRatio * 100)}%` : 'HOLD TO CHARGE';
  } else {
    resMeter.classList.add('is-hidden');
  }

  // Status chips
  const chips = [];
  if (Number(data.stunTimer ?? 0) > 0.05) {
    chips.push(`<span class="status-chip status-chip--stun">STUN ${Number(data.stunTimer).toFixed(1)}s</span>`);
  }
  if (Number(data.slowTimer ?? 0) > 0.05) {
    chips.push(`<span class="status-chip status-chip--slow">SLOW ${Number(data.slowTimer).toFixed(1)}s</span>`);
  }
  if (Number(data.dismissTimer ?? 0) > 0.05) {
    chips.push(`<span class="status-chip status-chip--dismiss">GHOST ${Number(data.dismissTimer).toFixed(1)}s</span>`);
  }
  statusEl.innerHTML = chips.join('');
}

function handleHudUpdate(snapshot) {
  if (activeScreen !== 'arena') return;
  const p1Char = getCharacterById(roster, p1Id);
  const p2Char = getCharacterById(roster, p2Id);
  updateFighterHud(0, extractFighterHud(snapshot, 0), p1Char);
  updateFighterHud(1, extractFighterHud(snapshot, 1), p2Char);
}

function handleMatchEnd(result) {
  if (activeScreen !== 'arena' || isMatchOver) return;
  isMatchOver = true;
  clearAllInputs();

  let winnerIndex = 0;
  if (typeof result === 'number') {
    winnerIndex = result;
  } else if (result && typeof result === 'object') {
    if (typeof result.winnerIndex === 'number') winnerIndex = result.winnerIndex;
    else if (typeof result.winner === 'number') winnerIndex = result.winner;
    else if (result.winner && typeof result.winner.playerIndex === 'number') winnerIndex = result.winner.playerIndex;
  }

  const winnerChar =
    result?.winnerChar ||
    getCharacterById(roster, winnerIndex === 0 ? p1Id : p2Id);

  victoryWinnerId = winnerChar.id;

  // Show live animated cutout puppet (with portrait fallback if needed)
  els.victoryPortrait.src = winnerChar.visual.portrait;
  els.victoryPortrait.alt = winnerChar.name;
  els.victoryPortrait.hidden = rigsReady;
  els.victoryPuppetCanvas.hidden = !rigsReady;

  els.victoryCard.classList.toggle('is-p1-win', winnerIndex === 0);
  els.victoryCard.classList.toggle('is-p2-win', winnerIndex === 1);

  els.victoryTitle.textContent = `${winnerChar.name.toUpperCase()} WINS!`;
  if (selectedMode === 'online') {
    const iWon = (winnerIndex === 0 && netRole === 'host') || (winnerIndex === 1 && netRole === 'guest');
    els.victorySub.textContent = iWon ? 'YOU CLAIMED THE ONLINE VICTORY!' : 'OPPONENT TAKES THIS MATCH!';
  } else if (winnerIndex === 0) {
    els.victorySub.textContent = 'PLAYER 1 TAKES THE MATCH!';
  } else if (selectedMode === 'local') {
    els.victorySub.textContent = 'PLAYER 2 TAKES THE MATCH!';
  } else {
    els.victorySub.textContent = `CPU (${cpuDifficulty.toUpperCase()}) TAKES THE MATCH!`;
  }

  // Stock summary
  const p1Stocks = typeof result?.p1Stocks === 'number' ? result.p1Stocks : winnerIndex === 0 ? 1 : 0;
  const p2Stocks = typeof result?.p2Stocks === 'number' ? result.p2Stocks : winnerIndex === 1 ? 1 : 0;
  els.victoryStocksSummary.innerHTML = `
    <span>${escapeHtml(getP1SlotLabel())}: ${'♥'.repeat(Math.max(0, p1Stocks)) || '0'}</span>
    <span>•</span>
    <span>${escapeHtml(getP2SlotLabel())}: ${'♥'.repeat(Math.max(0, p2Stocks)) || '0'}</span>
  `;

  els.pauseOverlay.hidden = true;
  els.victoryOverlay.hidden = false;
  ensureUiAnimLoop();
}

function startMatch() {
  playSfx('select');
  if (engine) {
    engine.stop();
    engine = null;
  }

  const p1Char = getCharacterById(roster, p1Id);
  const p2Char = getCharacterById(roster, p2Id);
  const map = getSelectedMap();

  isPaused = false;
  isMatchOver = false;
  victoryWinnerId = null;
  clearAllInputs();

  showScreen('arena');
  els.pauseOverlay.hidden = true;
  els.victoryOverlay.hidden = true;

  initArenaHudStatic();

  engine = new GameEngine(els.canvas, {
    p1Char,
    p2Char,
    map,
    mode: selectedMode,
    stocks: selectedMode === 'training' ? 99 : selectedStocks,
    cpuDifficulty,
    netRole: selectedMode === 'online' ? netRole : null,
    netClient: selectedMode === 'online' ? netClient : null,
    onHudUpdate: handleHudUpdate,
    onMatchEnd: handleMatchEnd,
  });
  engine.start();
}

function setArenaPaused(paused) {
  if (activeScreen !== 'arena' || isMatchOver || selectedMode === 'online') return;
  isPaused = paused;
  if (paused) clearAllInputs();
  if (engine && typeof engine.setPaused === 'function') {
    engine.setPaused(paused);
  }
  els.pauseOverlay.hidden = !paused;
}

function restartRound(notifyOnline = true) {
  playSfx('select');
  clearAllInputs();
  isPaused = false;
  isMatchOver = false;
  victoryWinnerId = null;
  els.pauseOverlay.hidden = true;
  els.victoryOverlay.hidden = true;
  ensureUiAnimLoop();

  if (selectedMode === 'online' && notifyOnline) {
    netClient?.send('rematch', { toSelect: false });
  }

  if (engine && typeof engine.resetRound === 'function') {
    const p1Char = getCharacterById(roster, p1Id);
    const p2Char = getCharacterById(roster, p2Id);
    engine.updateCharacters?.(p1Char, p2Char);
    engine.setPaused?.(false);
    engine.resetRound();
    initArenaHudStatic();
  } else {
    startMatch();
  }
}

function returnToSelectFromArena() {
  playSfx('select');
  if (selectedMode === 'online') {
    onlineReady = [false, false];
    netClient?.send('rematch', { toSelect: true });
  }
  showScreen('select');
  if (selectedMode === 'online' && netRole === 'host') {
    broadcastHostLobbyState();
  }
}

function returnToHome() {
  playSfx('select');
  if (selectedMode === 'online' || netClient) {
    teardownNetClient(true);
  }
  showScreen('home');
}

// ============================================================================
// KEYBOARD & MULTI-TOUCH INPUT HANDLING
// ============================================================================

function pushInputsToEngine() {
  if (!engine || activeScreen !== 'arena') return;

  const p1Merged = {
    left: kbInput[0].left || touchInput.left,
    right: kbInput[0].right || touchInput.right,
    up: kbInput[0].up || touchInput.up,
    down: kbInput[0].down || touchInput.down,
    attack: kbInput[0].attack || touchInput.attack,
    sig: kbInput[0].sig || touchInput.sig,
  };

  if (selectedMode === 'online') {
    if (typeof engine.setLocalInput === 'function') {
      engine.setLocalInput(p1Merged);
    } else if (typeof engine.setInput === 'function') {
      engine.setInput(netRole === 'guest' ? 1 : 0, p1Merged);
    }
    return;
  }

  if (typeof engine.setInput === 'function') {
    engine.setInput(0, p1Merged);
    if (selectedMode === 'local') {
      engine.setInput(1, { ...kbInput[1] });
    }
  }
}

function recomputeKeyboardInputs() {
  const allow1PAlt = selectedMode !== 'local';

  kbInput[0].left = heldCodes.has('KeyA') || (allow1PAlt && heldCodes.has('ArrowLeft'));
  kbInput[0].right = heldCodes.has('KeyD') || (allow1PAlt && heldCodes.has('ArrowRight'));
  kbInput[0].up = heldCodes.has('KeyW') || (allow1PAlt && heldCodes.has('ArrowUp'));
  kbInput[0].down = heldCodes.has('KeyS') || (allow1PAlt && heldCodes.has('ArrowDown'));
  kbInput[0].attack = heldCodes.has('KeyF') || (allow1PAlt && heldCodes.has('KeyJ'));
  kbInput[0].sig = heldCodes.has('KeyG') || (allow1PAlt && heldCodes.has('KeyK'));

  kbInput[1].left = heldCodes.has('ArrowLeft');
  kbInput[1].right = heldCodes.has('ArrowRight');
  kbInput[1].up = heldCodes.has('ArrowUp');
  kbInput[1].down = heldCodes.has('ArrowDown');
  kbInput[1].attack =
    heldCodes.has('Comma') ||
    heldCodes.has('KeyN') ||
    heldCodes.has('Digit1') ||
    heldCodes.has('Numpad1');
  kbInput[1].sig =
    heldCodes.has('Period') ||
    heldCodes.has('KeyM') ||
    heldCodes.has('Digit2') ||
    heldCodes.has('Numpad2');

  pushInputsToEngine();
}

function recomputeTouchInputs() {
  touchInput.left = false;
  touchInput.right = false;
  touchInput.up = false;
  touchInput.down = false;
  touchInput.attack = false;
  touchInput.sig = false;

  for (const action of activePointers.values()) {
    if (action in touchInput) {
      touchInput[action] = true;
    }
  }

  document.querySelectorAll('[data-touch-action]').forEach((btn) => {
    const action = btn.dataset.touchAction;
    btn.classList.toggle('is-pressed', Boolean(touchInput[action]));
  });

  pushInputsToEngine();
}

function clearAllInputs() {
  heldCodes.clear();
  activePointers.clear();
  kbInput[0] = makeEmptyInput();
  kbInput[1] = makeEmptyInput();
  touchInput.left = false;
  touchInput.right = false;
  touchInput.up = false;
  touchInput.down = false;
  touchInput.attack = false;
  touchInput.sig = false;
  document.querySelectorAll('[data-touch-action]').forEach((btn) => {
    btn.classList.remove('is-pressed');
  });
  pushInputsToEngine();
}

function isTypingInField(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

const PREVENT_SCROLL_CODES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') {
    if (!els.balanceModal.hidden) {
      closeBalanceLab();
      return;
    }
    if (!els.controlsModal.hidden) {
      closeControlsModal();
      return;
    }
    if (!els.onlineModal.hidden) {
      closeOnlineModal();
      return;
    }
    if (activeScreen === 'arena' && !isMatchOver && selectedMode !== 'online') {
      setArenaPaused(!isPaused);
      return;
    }
  }

  if (
    activeScreen !== 'arena' ||
    isPaused ||
    isMatchOver ||
    !els.balanceModal.hidden ||
    !els.controlsModal.hidden ||
    !els.onlineModal.hidden
  ) {
    return;
  }
  if (isTypingInField(e.target)) return;

  if (PREVENT_SCROLL_CODES.has(e.code)) {
    e.preventDefault();
  }

  if (!heldCodes.has(e.code)) {
    heldCodes.add(e.code);
    recomputeKeyboardInputs();
  }
});

window.addEventListener('keyup', (e) => {
  if (heldCodes.delete(e.code)) {
    recomputeKeyboardInputs();
  }
});

window.addEventListener('blur', () => {
  clearAllInputs();
});

function bindTouchControls() {
  const buttons = document.querySelectorAll('[data-touch-action]');
  buttons.forEach((btn) => {
    btn.addEventListener('contextmenu', (e) => e.preventDefault());

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const action = btn.dataset.touchAction;
      if (!action) return;
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if capture unsupported
      }
      activePointers.set(e.pointerId, action);
      recomputeTouchInputs();
    });

    btn.addEventListener('pointermove', (e) => {
      if (!activePointers.has(e.pointerId)) return;
      const currentAction = activePointers.get(e.pointerId);
      if (currentAction !== 'left' && currentAction !== 'right' && currentAction !== 'down') {
        return;
      }
      const elUnder = document.elementFromPoint(e.clientX, e.clientY);
      const targetBtn = elUnder?.closest?.('[data-touch-action]');
      const nextAction = targetBtn?.dataset?.touchAction;
      if (
        (nextAction === 'left' || nextAction === 'right' || nextAction === 'down') &&
        nextAction !== currentAction
      ) {
        activePointers.set(e.pointerId, nextAction);
        recomputeTouchInputs();
      }
    });

    const releasePointer = (e) => {
      if (activePointers.delete(e.pointerId)) {
        recomputeTouchInputs();
      }
    };

    btn.addEventListener('pointerup', releasePointer);
    btn.addEventListener('pointercancel', releasePointer);
    btn.addEventListener('lostpointercapture', releasePointer);
  });
}

// ============================================================================
// BALANCE LAB (LIVE CHARACTER TUNING EDITOR)
// ============================================================================

function syncEngineAfterBalanceEdit() {
  saveRoster(roster);
  if (activeScreen === 'arena' && engine && typeof engine.updateCharacters === 'function') {
    const p1Char = getCharacterById(roster, p1Id);
    const p2Char = getCharacterById(roster, p2Id);
    engine.updateCharacters(p1Char, p2Char);
  }
  if (activeScreen === 'select') {
    renderShowcaseCards();
  }
}

function renderBalanceTabs() {
  els.balanceTabs.innerHTML = roster
    .map((char) => {
      const active = char.id === balanceCharId;
      const modified = isCharModified(char);
      return `
        <button
          class="balance-tab ${active ? 'is-active' : ''}"
          data-balance-id="${escapeHtml(char.id)}"
          role="tab"
          aria-selected="${active}"
          type="button"
        >
          <img class="balance-tab__img" src="${escapeHtml(char.visual.portrait)}" alt="" />
          <span>${escapeHtml(char.shortName || char.name)}</span>
          ${modified ? '<span class="balance-tab__dot" title="Modified from default"></span>' : ''}
        </button>
      `;
    })
    .join('');
}

function renderBalanceEditor() {
  const char = getCharacterById(roster, balanceCharId);
  const defChar = getDefaultChar(char.id);
  if (!char) return;

  els.balanceCharBanner.innerHTML = `
    <img class="balance-char-banner__img" src="${escapeHtml(char.visual.portrait)}" alt="${escapeHtml(char.name)}" />
    <div>
      <h3 class="balance-char-banner__name">${escapeHtml(char.name)} <small>(${escapeHtml(char.role)})</small></h3>
      <p class="balance-char-banner__meta">
        <strong>Basic:</strong> ${escapeHtml(char.basicName)} &nbsp;·&nbsp;
        <strong>Special:</strong> ${escapeHtml(char.sigName)}
      </p>
    </div>
  `;

  const grouped = new Map();
  for (const field of STAT_FIELDS) {
    if (typeof char.stats[field.key] !== 'number') continue;
    if (!grouped.has(field.category)) grouped.set(field.category, []);
    grouped.get(field.category).push(field);
  }

  els.balanceGroups.innerHTML = Array.from(grouped.entries())
    .map(([category, fields]) => {
      const rowsHtml = fields
        .map((field) => {
          const val = char.stats[field.key];
          const defVal = defChar?.stats?.[field.key];
          const isMod = typeof defVal === 'number' && Math.abs(val - defVal) > 1e-6;
          return `
            <div class="stat-editor-row" data-stat-key="${escapeHtml(field.key)}">
              <label class="stat-editor-label" for="stat-num-${escapeHtml(field.key)}">
                <span>${escapeHtml(field.label)}</span>
                ${isMod ? `<span class="stat-mod-badge" title="Default: ${defVal}">MOD</span>` : ''}
              </label>
              <div class="stat-editor-controls">
                <input
                  class="stat-slider"
                  type="range"
                  data-stat-slider="${escapeHtml(field.key)}"
                  min="${field.min}"
                  max="${field.max}"
                  step="${field.step}"
                  value="${val}"
                />
                <input
                  id="stat-num-${escapeHtml(field.key)}"
                  class="stat-number"
                  type="number"
                  data-stat-number="${escapeHtml(field.key)}"
                  min="${field.min}"
                  max="${field.max}"
                  step="${field.step}"
                  value="${val}"
                />
                <span class="stat-unit">${escapeHtml(field.unit || '')}</span>
              </div>
            </div>
          `;
        })
        .join('');

      return `
        <section class="balance-group-card">
          <h4 class="balance-group-title">${escapeHtml(category)}</h4>
          ${rowsHtml}
        </section>
      `;
    })
    .join('');
}

function openBalanceLab(preferredCharId) {
  playSfx('select');
  balanceCharId = preferredCharId || p1Id;

  if (activeScreen === 'arena' && !isMatchOver && selectedMode !== 'online') {
    wasPausedBeforeBalance = isPaused;
    if (!isPaused) {
      isPaused = true;
      clearAllInputs();
      engine?.setPaused?.(true);
    }
  }

  renderBalanceTabs();
  renderBalanceEditor();
  els.balanceModal.hidden = false;
}

function closeBalanceLab() {
  playSfx('select');
  els.balanceModal.hidden = true;

  if (activeScreen === 'arena' && !isMatchOver && selectedMode !== 'online' && !wasPausedBeforeBalance) {
    isPaused = false;
    els.pauseOverlay.hidden = true;
    engine?.setPaused?.(false);
  }
}

function handleStatChange(key, rawValue, sourceType) {
  const field = STAT_FIELDS.find((f) => f.key === key);
  const char = getCharacterById(roster, balanceCharId);
  if (!field || !char) return;

  const parsed = Number(rawValue);
  if (!Number.isFinite(parsed)) return;

  const clamped = clamp(parsed, field.min, field.max);
  const decimals = String(field.step).includes('.') ? String(field.step).split('.')[1].length : 0;
  const cleanVal = Number(clamped.toFixed(decimals));
  char.stats[key] = cleanVal;

  const row = els.balanceGroups.querySelector(`[data-stat-key="${CSS.escape(key)}"]`);
  if (row) {
    if (sourceType !== 'slider') {
      const slider = row.querySelector('[data-stat-slider]');
      if (slider) slider.value = String(cleanVal);
    }
    if (sourceType !== 'number') {
      const num = row.querySelector('[data-stat-number]');
      if (num) num.value = String(cleanVal);
    }
    const defVal = getDefaultChar(char.id)?.stats?.[key];
    const isMod = typeof defVal === 'number' && Math.abs(cleanVal - defVal) > 1e-6;
    const label = row.querySelector('.stat-editor-label');
    if (label) {
      const existingBadge = label.querySelector('.stat-mod-badge');
      if (isMod && !existingBadge) {
        const badge = document.createElement('span');
        badge.className = 'stat-mod-badge';
        badge.title = `Default: ${defVal}`;
        badge.textContent = 'MOD';
        label.appendChild(badge);
      } else if (!isMod && existingBadge) {
        existingBadge.remove();
      }
    }
  }

  renderBalanceTabs();
  syncEngineAfterBalanceEdit();
}

function resetCurrentCharacter() {
  playSfx('select');
  const char = getCharacterById(roster, balanceCharId);
  const def = getDefaultChar(balanceCharId);
  if (!char || !def) return;
  char.stats = { ...def.stats };
  syncEngineAfterBalanceEdit();
  renderBalanceTabs();
  renderBalanceEditor();
  showToast(`Reset ${char.name} to default stats`);
}

function resetAllCharacters() {
  playSfx('select');
  roster = resetRoster();
  syncEngineAfterBalanceEdit();
  renderBalanceTabs();
  renderBalanceEditor();
  showToast('All 10 fighters reset to default stats!');
}

function exportBalanceJson() {
  playSfx('select');
  const payload = {};
  for (const char of roster) {
    payload[char.id] = { ...char.stats };
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'friend-fighters-balance.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Exported friend-fighters-balance.json');
}

function importBalanceJsonFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result || ''));
      if (!parsed || typeof parsed !== 'object') throw new Error('Invalid JSON');

      const overridesById = Array.isArray(parsed)
        ? Object.fromEntries(parsed.filter((c) => c && c.id && c.stats).map((c) => [c.id, c.stats]))
        : parsed;

      let appliedCount = 0;
      for (const char of roster) {
        const incoming = overridesById[char.id];
        if (!incoming || typeof incoming !== 'object') continue;
        for (const key of Object.keys(char.stats)) {
          const val = Number(incoming[key]);
          if (Number.isFinite(val)) {
            const field = STAT_FIELDS.find((f) => f.key === key);
            char.stats[key] = field ? clamp(val, field.min, field.max) : val;
            appliedCount++;
          }
        }
      }

      if (appliedCount === 0) {
        showToast('No matching fighter stats found in JSON');
        return;
      }

      syncEngineAfterBalanceEdit();
      renderBalanceTabs();
      renderBalanceEditor();
      showToast(`Imported ${appliedCount} stat values!`);
    } catch {
      showToast('Invalid JSON file format');
    }
  };
  reader.readAsText(file);
}

// ============================================================================
// CONTROLS GUIDE MODAL
// ============================================================================

function openControlsModal() {
  playSfx('select');
  els.controlsModal.hidden = false;
}

function closeControlsModal() {
  playSfx('select');
  els.controlsModal.hidden = true;
}

// ============================================================================
// EVENT WIRING
// ============================================================================

function handlePickFighter(id) {
  playSfx('select');

  if (selectedMode === 'online') {
    if (netRole === 'guest') {
      p2Id = id;
      onlineReady[1] = false;
      triggerShowcasePose(1);
      netClient?.send('pick_char', { charId: id });
    } else {
      p1Id = id;
      onlineReady[0] = false;
      triggerShowcasePose(0);
      netClient?.send('pick_char', { charId: id });
      broadcastHostLobbyState();
    }
    renderSelectScreen();
    return;
  }

  if (activePickSlot === 0) {
    p1Id = id;
    triggerShowcasePose(0);
    activePickSlot = 1;
  } else {
    p2Id = id;
    triggerShowcasePose(1);
    activePickSlot = 0;
  }
  renderSelectScreen();
}

function wireEvents() {
  // Home screen buttons
  els.btnMuteHome.addEventListener('click', toggleMute);
  els.btnHomeOnline.addEventListener('click', () => openOnlineModal());
  els.btnHomeCpu.addEventListener('click', () => enterModeSelect('cpu'));
  els.btnHomeLocal.addEventListener('click', () => enterModeSelect('local'));
  els.btnHomeTraining.addEventListener('click', () => enterModeSelect('training'));
  els.btnOpenBalanceHome.addEventListener('click', () => openBalanceLab(p1Id));
  els.btnOpenControls.addEventListener('click', openControlsModal);

  // Select screen topbar
  els.btnSelectBack.addEventListener('click', returnToHome);
  els.btnOnlineLeave.addEventListener('click', returnToHome);
  els.btnOpenBalanceSelect.addEventListener('click', () => openBalanceLab(p1Id));

  els.btnStocksDec.addEventListener('click', () => {
    if (selectedStocks <= 1) return;
    playSfx('select');
    selectedStocks--;
    renderSelectTopbar();
    if (selectedMode === 'online' && netRole === 'host') broadcastHostLobbyState();
  });

  els.btnStocksInc.addEventListener('click', () => {
    if (selectedStocks >= 5) return;
    playSfx('select');
    selectedStocks++;
    renderSelectTopbar();
    if (selectedMode === 'online' && netRole === 'host') broadcastHostLobbyState();
  });

  els.btnStagePrev.addEventListener('click', () => {
    playSfx('select');
    selectedMapIndex = (selectedMapIndex - 1 + MAPS.length) % MAPS.length;
    renderSelectTopbar();
    if (selectedMode === 'online' && netRole === 'host') broadcastHostLobbyState();
  });

  els.btnStageNext.addEventListener('click', () => {
    playSfx('select');
    selectedMapIndex = (selectedMapIndex + 1) % MAPS.length;
    renderSelectTopbar();
    if (selectedMode === 'online' && netRole === 'host') broadcastHostLobbyState();
  });

  els.btnCpuDiff.addEventListener('click', () => {
    playSfx('select');
    const idx = CPU_DIFFICULTIES.indexOf(cpuDifficulty);
    cpuDifficulty = CPU_DIFFICULTIES[(idx + 1) % CPU_DIFFICULTIES.length];
    renderSelectTopbar();
  });

  // Roster grid & Random tile
  els.rosterGrid.addEventListener('click', (e) => {
    const tile = e.target.closest('[data-char-id]');
    if (!tile) return;
    handlePickFighter(tile.dataset.charId);
  });

  els.btnRandomTile.addEventListener('click', () => {
    if (roster.length === 0) return;
    const rand = roster[Math.floor(Math.random() * roster.length)];
    handlePickFighter(rand.id);
  });

  // Showcase card slot switching
  els.showcaseP1.addEventListener('click', () => {
    if (selectedMode === 'online') return;
    activePickSlot = 0;
    renderShowcaseCards();
  });

  els.showcaseP2.addEventListener('click', () => {
    if (selectedMode === 'online') return;
    activePickSlot = 1;
    renderShowcaseCards();
  });

  // Swap & Fight / Ready CTA
  els.btnSwapFighters.addEventListener('click', () => {
    if (selectedMode === 'online') return;
    playSfx('select');
    [p1Id, p2Id] = [p2Id, p1Id];
    triggerShowcasePose(0);
    triggerShowcasePose(1);
    renderSelectScreen();
  });

  els.btnFight.addEventListener('click', () => {
    if (selectedMode === 'online') {
      playSfx('select');
      const myIdx = netRole === 'guest' ? 1 : 0;
      onlineReady[myIdx] = !onlineReady[myIdx];
      netClient?.send('ready', { ready: onlineReady[myIdx] });
      if (netRole === 'host') {
        broadcastHostLobbyState();
        renderSelectScreen();
        maybeLaunchOnlineMatchFromHost();
      } else {
        renderSelectScreen();
      }
      return;
    }
    startMatch();
  });

  // Online modal events
  els.btnCloseOnline.addEventListener('click', closeOnlineModal);
  els.onlineModal.addEventListener('click', (e) => {
    if (e.target === els.onlineModal) closeOnlineModal();
  });
  els.tabOnlineWs.addEventListener('click', () => switchOnlineTab('ws'));
  els.tabOnlineP2p.addEventListener('click', () => switchOnlineTab('p2p'));

  els.btnWsCreate.addEventListener('click', handleWsCreateRoom);
  els.btnWsJoin.addEventListener('click', handleWsJoinRoom);
  els.wsRoomInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleWsJoinRoom();
  });
  els.btnWsCopyCode.addEventListener('click', () => {
    if (netRoomCode) copyText(netRoomCode, `Copied Room Code ${netRoomCode}!`);
  });
  els.btnWsCopyLink.addEventListener('click', () => {
    if (!netRoomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(netRoomCode)}`;
    copyText(url, 'Copied invite link!');
  });

  els.btnP2pHost.addEventListener('click', handleP2pHostOffer);
  els.btnP2pCopyOffer.addEventListener('click', () => {
    if (els.p2pOfferOut.value) copyText(els.p2pOfferOut.value, 'Copied Offer Code!');
  });
  els.btnP2pComplete.addEventListener('click', handleP2pCompleteAnswer);
  els.btnP2pJoin.addEventListener('click', handleP2pJoinOffer);
  els.btnP2pCopyAnswer.addEventListener('click', () => {
    if (els.p2pAnswerOut.value) copyText(els.p2pAnswerOut.value, 'Copied Answer Code!');
  });

  // Arena HUD controls
  els.btnPause.addEventListener('click', () => setArenaPaused(!isPaused));
  els.btnBalanceArena.addEventListener('click', () => openBalanceLab(p1Id));
  els.btnToggleTouch.addEventListener('click', () => {
    playSfx('select');
    touchPadVisible = !touchPadVisible;
    syncTouchOverlayUI();
  });
  els.btnMuteArena.addEventListener('click', toggleMute);
  els.btnBackRoster.addEventListener('click', returnToSelectFromArena);

  // Pause overlay buttons
  els.btnResume.addEventListener('click', () => setArenaPaused(false));
  els.btnPauseRestart.addEventListener('click', () => restartRound(true));
  els.btnPauseBalance.addEventListener('click', () => openBalanceLab(p1Id));
  els.btnPauseRoster.addEventListener('click', returnToSelectFromArena);
  els.btnPauseHome.addEventListener('click', returnToHome);

  // Victory overlay buttons
  els.btnRematch.addEventListener('click', () => restartRound(true));
  els.btnVictoryRoster.addEventListener('click', returnToSelectFromArena);
  els.btnVictoryHome.addEventListener('click', returnToHome);

  // Balance Lab modal
  els.balanceTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-balance-id]');
    if (!tab) return;
    playSfx('select');
    balanceCharId = tab.dataset.balanceId;
    renderBalanceTabs();
    renderBalanceEditor();
  });

  els.balanceGroups.addEventListener('input', (e) => {
    const sliderKey = e.target.dataset?.statSlider;
    if (sliderKey) {
      handleStatChange(sliderKey, e.target.value, 'slider');
      return;
    }
    const numKey = e.target.dataset?.statNumber;
    if (numKey) {
      handleStatChange(numKey, e.target.value, 'number');
    }
  });

  els.btnCloseBalance.addEventListener('click', closeBalanceLab);
  els.btnDoneBalance.addEventListener('click', closeBalanceLab);
  els.btnResetChar.addEventListener('click', resetCurrentCharacter);
  els.btnResetAll.addEventListener('click', resetAllCharacters);
  els.btnExportJson.addEventListener('click', exportBalanceJson);
  els.btnImportJson.addEventListener('click', () => {
    els.importJsonInput.value = '';
    els.importJsonInput.click();
  });
  els.importJsonInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) importBalanceJsonFile(file);
  });
  els.balanceModal.addEventListener('click', (e) => {
    if (e.target === els.balanceModal) closeBalanceLab();
  });

  // Controls modal
  els.btnCloseControls.addEventListener('click', closeControlsModal);
  els.btnDoneControls.addEventListener('click', closeControlsModal);
  els.controlsModal.addEventListener('click', (e) => {
    if (e.target === els.controlsModal) closeControlsModal();
  });

  bindTouchControls();
}

// ============================================================================
// BOOT
// ============================================================================

function init() {
  syncMuteUI();
  wireEvents();
  showScreen('home');

  // Preload all 10 Rayman cutout puppet rigs & painted stage backdrops asynchronously
  if (typeof loadAllRigs === 'function') {
    loadAllRigs()
      .then(() => {
        rigsReady = true;
        if (activeScreen === 'arena' && !els.victoryOverlay.hidden) {
          els.victoryPortrait.hidden = true;
          els.victoryPuppetCanvas.hidden = false;
        }
      })
      .catch(() => {
        // Fallback rendering handles unloaded rigs gracefully
      });
  }

  const fsBtn = document.getElementById('btn-fullscreen-arena');
  const isFullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  const syncFsBtn = () => {
    if (!fsBtn) return;
    const active = isFullscreen();
    fsBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    fsBtn.textContent = active ? '🗗' : '⛶';
  };
  const toggleFullscreen = async () => {
    try {
      if (isFullscreen()) {
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } else {
        const el = document.documentElement;
        if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
        else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
        if (screen.orientation && screen.orientation.lock) {
          screen.orientation.lock('landscape').catch(() => {});
        }
      }
    } catch {
      // iOS Safari uses Add-to-Home-Screen for fullscreen
    }
    syncFsBtn();
  };
  if (fsBtn) {
    fsBtn.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', syncFsBtn);
    document.addEventListener('webkitfullscreenchange', syncFsBtn);
  }

  // Prevent iOS/mobile pinch-zoom, double-tap zoom, and long-press context menu
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd <= 300) {
      e.preventDefault();
    }
    lastTouchEnd = now;
  }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('contextmenu', (e) => {
    if (e.target && e.target.closest && e.target.closest('#touch-controls, #arena-canvas')) {
      e.preventDefault();
    }
  });

  // Auto-open Online 1v1 Room Code join if ?room=XXXX is in the invite URL
  try {
    const params = new URLSearchParams(window.location.search);
    const roomParam = (params.get('room') || '').trim().toUpperCase();
    if (roomParam) {
      openOnlineModal(roomParam);
    }
  } catch {
    // Ignore URL param parsing issues on file://
  }
}

init();
