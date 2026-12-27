// maps.js — Hand-crafted Rayman-inspired 2D fighting arenas (1280x720 logical space)
// Zero-dependency, mobile-optimized Canvas 2D rendering (no per-frame shadowBlur, precomputed geometry)

// Deterministic PRNG for consistent hand-crafted layouts at module load
function createRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// PRECOMPUTED STATIC SCENE DATA (zero per-frame allocations)
// ============================================================================

// --- 1. Sunset Rooftop Court ---
const ROOFTOP_CLOUDS = (() => {
  const rng = createRng(101);
  const clouds = [];
  for (let i = 0; i < 7; i++) {
    clouds.push({
      x: i * 210 + rng() * 90,
      y: 72 + rng() * 145,
      w: 130 + rng() * 140,
      h: 26 + rng() * 24,
      speed: 5 + rng() * 8,
      alpha: 0.22 + rng() * 0.22,
    });
  }
  return clouds;
})();

const ROOFTOP_FAR_BUILDINGS = (() => {
  const rng = createRng(202);
  const list = [];
  let x = -20;
  while (x < 1310) {
    const w = 52 + Math.floor(rng() * 68);
    const h = 135 + Math.floor(rng() * 195);
    const spire = rng() > 0.72 ? 22 + Math.floor(rng() * 38) : 0;
    const roofSlope = rng() > 0.75;
    list.push({ x, w, h, spire, roofSlope });
    x += w - 4 + Math.floor(rng() * 10);
  }
  return list;
})();

const ROOFTOP_NEAR_BUILDINGS = (() => {
  const rng = createRng(303);
  const list = [];
  let x = -15;
  while (x < 1305) {
    const w = 68 + Math.floor(rng() * 88);
    const h = 95 + Math.floor(rng() * 145);
    const windows = [];
    const cols = Math.max(2, Math.floor((w - 18) / 16));
    const rows = Math.max(2, Math.floor((h - 24) / 20));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (rng() > 0.42) {
          windows.push({
            rx: 10 + c * 16,
            ry: 14 + r * 20,
            warm: rng() > 0.35,
          });
        }
      }
    }
    const hasWaterTower = rng() > 0.8 && w >= 86;
    list.push({ x, w, h, windows, hasWaterTower });
    x += w + 4 + Math.floor(rng() * 18);
  }
  return list;
})();

const ROOFTOP_BIRDS = (() => {
  const rng = createRng(404);
  const birds = [];
  for (let i = 0; i < 5; i++) {
    birds.push({
      x: rng() * 1280,
      y: 95 + rng() * 130,
      speed: 24 + rng() * 18,
      phase: rng() * Math.PI * 2,
      scale: 0.7 + rng() * 0.45,
    });
  }
  return birds;
})();

// --- 2. Rayman Dojo Glade ---
const DOJO_FLOATING_ISLES = [
  { x: 210, y: 175, w: 120, h: 36, bobSpeed: 0.8, phase: 0.4, hasTree: true },
  { x: 640, y: 132, w: 150, h: 42, bobSpeed: 0.65, phase: 2.1, hasTree: true },
  { x: 1030, y: 188, w: 110, h: 32, bobSpeed: 0.9, phase: 4.0, hasTree: false },
];

const DOJO_LEAVES = (() => {
  const rng = createRng(505);
  const leaves = [];
  const colors = ['#7be86b', '#a8f070', '#58c963', '#f6d860'];
  for (let i = 0; i < 22; i++) {
    leaves.push({
      x: rng() * 1280,
      y: rng() * 580,
      vx: 14 + rng() * 20,
      vy: 16 + rng() * 18,
      swayAmp: 12 + rng() * 22,
      swayFreq: 1.0 + rng() * 1.4,
      phase: rng() * Math.PI * 2,
      size: 4 + rng() * 4.5,
      color: colors[i % colors.length],
    });
  }
  return leaves;
})();

const DOJO_FIREFLIES = (() => {
  const rng = createRng(606);
  const flies = [];
  for (let i = 0; i < 24; i++) {
    flies.push({
      baseX: 60 + rng() * 1160,
      baseY: 160 + rng() * 410,
      rx: 18 + rng() * 34,
      ry: 12 + rng() * 24,
      speed: 0.55 + rng() * 0.95,
      phase: rng() * Math.PI * 2,
      size: 2.2 + rng() * 2.4,
    });
  }
  return flies;
})();

const DOJO_GRASS_TUFTS = (() => {
  const rng = createRng(707);
  const tufts = [];
  for (let x = 14; x < 1270; x += 22) {
    tufts.push({
      x: x + (rng() - 0.5) * 10,
      h: 8 + rng() * 11,
      lean: (rng() - 0.5) * 7,
      bright: rng() > 0.45,
    });
  }
  return tufts;
})();

// --- 3. Cairo Starlight Souk ---
const CAIRO_STARS = (() => {
  const rng = createRng(808);
  const stars = [];
  for (let i = 0; i < 65; i++) {
    stars.push({
      x: rng() * 1280,
      y: 16 + rng() * 320,
      r: 0.9 + rng() * 1.9,
      phase: rng() * Math.PI * 2,
      speed: 1.2 + rng() * 2.4,
      gold: rng() > 0.55,
    });
  }
  return stars;
})();

const CAIRO_LANTERN_STRINGS = [
  { x1: -10, y1: 118, x2: 430, y2: 148, sag: 46, count: 6 },
  { x1: 420, y1: 148, x2: 860, y2: 148, sag: 52, count: 6 },
  { x1: 850, y1: 148, x2: 1290, y2: 118, sag: 46, count: 6 },
];

const CAIRO_LANTERNS = (() => {
  const palette = ['#ffb74d', '#ff7043', '#4dd0e1', '#ffd54f', '#ff8a65'];
  const lanterns = [];
  let idx = 0;
  for (const s of CAIRO_LANTERN_STRINGS) {
    for (let i = 1; i <= s.count; i++) {
      const u = i / (s.count + 1);
      const x = s.x1 + (s.x2 - s.x1) * u;
      const y = s.y1 + (s.y2 - s.y1) * u + Math.sin(u * Math.PI) * s.sag;
      lanterns.push({
        x,
        y,
        cordLen: 14 + (idx % 3) * 7,
        color: palette[idx % palette.length],
        phase: idx * 0.85,
      });
      idx++;
    }
  }
  return lanterns;
})();

const CAIRO_SKYLINE_DOMES = [
  { x: 110, w: 96, h: 115, domeR: 36, minaret: true },
  { x: 295, w: 120, h: 92, domeR: 42, minaret: false },
  { x: 520, w: 110, h: 105, domeR: 38, minaret: true },
  { x: 770, w: 130, h: 98, domeR: 46, minaret: false },
  { x: 1020, w: 115, h: 122, domeR: 40, minaret: true },
];

// --- 4. Neutron Star Observatory ---
const COSMIC_STARS = (() => {
  const rng = createRng(909);
  const colors = ['#ffffff', '#ffe49e', '#d6b4ff', '#8be9fd', '#ff9ce6'];
  const stars = [];
  for (let i = 0; i < 110; i++) {
    stars.push({
      x: rng() * 1280,
      y: rng() * 600,
      r: 0.8 + rng() * 2.1,
      phase: rng() * Math.PI * 2,
      speed: 1.0 + rng() * 2.8,
      color: colors[i % colors.length],
      cross: rng() > 0.84,
    });
  }
  return stars;
})();

const COSMIC_NEBULA_CLOUDS = [
  { x: 240, y: 195, rx: 280, ry: 125, rot: -0.22, color: 'rgba(186, 68, 255, 0.14)' },
  { x: 370, y: 245, rx: 210, ry: 95, rot: -0.15, color: 'rgba(255, 102, 196, 0.12)' },
  { x: 890, y: 185, rx: 300, ry: 130, rot: 0.18, color: 'rgba(92, 107, 255, 0.16)' },
  { x: 960, y: 265, rx: 220, ry: 92, rot: 0.25, color: 'rgba(255, 196, 86, 0.11)' },
  { x: 620, y: 310, rx: 340, ry: 115, rot: -0.05, color: 'rgba(138, 72, 232, 0.10)' },
];

const COSMIC_DUST = (() => {
  const rng = createRng(1010);
  const dust = [];
  for (let i = 0; i < 24; i++) {
    dust.push({
      x: rng() * 1280,
      y: 120 + rng() * 470,
      vx: 8 + rng() * 16,
      r: 1.2 + rng() * 2.0,
      phase: rng() * Math.PI * 2,
      gold: rng() > 0.5,
    });
  }
  return dust;
})();

// ============================================================================
// EXPORTED MAP DEFINITIONS
// ============================================================================

export const MAPS = [
  {
    id: 'rooftop_court',
    name: 'Sunset Rooftop Court',
    theme: 'Golden-Hour Urban Rooftop',
    description:
      'A sun-drenched city rooftop basketball court overlooking a twilight skyline with elevated steel catwalks.',
    accentColor: '#ff7b3b',
    groundY: 610,
    spawnP1: { x: 280, y: 500 },
    spawnP2: { x: 1000, y: 500 },
    platforms: [
      { x: 150, y: 475, w: 230, h: 20, oneWay: true, style: 'steel_catwalk' },
      { x: 900, y: 475, w: 230, h: 20, oneWay: true, style: 'steel_catwalk' },
      { x: 485, y: 345, w: 310, h: 22, oneWay: true, style: 'rooftop_deck' },
    ],
  },
  {
    id: 'dojo_glade',
    name: 'Rayman Dojo Glade',
    theme: 'Enchanted Floating Forest',
    description:
      'A sunlit enchanted glade of misty emerald peaks, drifting fireflies, and floating mossy dojo timber.',
    accentColor: '#4cd964',
    groundY: 610,
    spawnP1: { x: 280, y: 500 },
    spawnP2: { x: 1000, y: 500 },
    platforms: [
      { x: 140, y: 480, w: 220, h: 24, oneWay: true, style: 'mossy_dojo' },
      { x: 920, y: 480, w: 220, h: 24, oneWay: true, style: 'mossy_dojo' },
      { x: 495, y: 365, w: 290, h: 24, oneWay: true, style: 'mossy_dojo' },
      { x: 565, y: 275, w: 150, h: 20, oneWay: true, style: 'bamboo_perch' },
    ],
  },
  {
    id: 'cairo_bazaar',
    name: 'Cairo Starlight Souk',
    theme: 'Starlit Desert Night Market',
    description:
      'Warm sandstone rooftops above a lantern-lit Cairo night souk with patterned carpet awnings and crescent moon.',
    accentColor: '#f5b041',
    groundY: 610,
    spawnP1: { x: 280, y: 500 },
    spawnP2: { x: 1000, y: 500 },
    platforms: [
      { x: 130, y: 470, w: 250, h: 22, oneWay: true, style: 'carpet_awning' },
      { x: 475, y: 360, w: 330, h: 24, oneWay: true, style: 'sandstone_balcony' },
      { x: 900, y: 470, w: 250, h: 22, oneWay: true, style: 'carpet_awning' },
    ],
  },
  {
    id: 'cosmic_observatory',
    name: 'Neutron Star Observatory',
    theme: 'Deep Space Nebula Arena',
    description:
      'A crystalline astrolabe deck suspended in a gold-and-magenta nebula orbiting a ringed cosmic giant.',
    accentColor: '#c06cff',
    groundY: 610,
    spawnP1: { x: 280, y: 500 },
    spawnP2: { x: 1000, y: 500 },
    platforms: [
      { x: 155, y: 480, w: 215, h: 22, oneWay: true, style: 'crystal_prism' },
      { x: 910, y: 480, w: 215, h: 22, oneWay: true, style: 'crystal_prism' },
      { x: 380, y: 350, w: 200, h: 20, oneWay: true, style: 'crystal_prism' },
      { x: 700, y: 350, w: 200, h: 20, oneWay: true, style: 'crystal_prism' },
    ],
  },
];

export function getMapById(id) {
  return MAPS.find((m) => m.id === id) || MAPS[0];
}

// ============================================================================
// HELPER DRAWING UTILITIES
// ============================================================================

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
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

// ============================================================================
// 1. SUNSET ROOFTOP COURT — BACKGROUND & PLATFORMS
// ============================================================================

function drawRooftopBackground(ctx, width, height, groundY, t) {
  // Golden-hour twilight sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, '#231942');
  skyGrad.addColorStop(0.32, '#6b2d5c');
  skyGrad.addColorStop(0.65, '#d9534f');
  skyGrad.addColorStop(0.88, '#ff9a44');
  skyGrad.addColorStop(1, '#ffd479');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Setting sun + soft layered halos (no shadowBlur)
  const sunX = width * 0.52;
  const sunY = groundY - 168;
  const pulse = Math.sin(t * 0.9) * 4;
  ctx.fillStyle = 'rgba(255, 214, 122, 0.14)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 155 + pulse, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 198, 92, 0.24)';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 108 + pulse * 0.6, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#fff1b8';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 68, 0, Math.PI * 2);
  ctx.fill();

  // Drifting warm twilight clouds
  for (let i = 0; i < ROOFTOP_CLOUDS.length; i++) {
    const c = ROOFTOP_CLOUDS[i];
    const cx = ((c.x + t * c.speed) % (width + 260)) - 130;
    ctx.fillStyle = `rgba(255, 206, 150, ${c.alpha})`;
    ctx.beginPath();
    ctx.ellipse(cx, c.y, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - c.w * 0.24, c.y + 4, c.w * 0.3, c.h * 0.42, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + c.w * 0.26, c.y + 5, c.w * 0.28, c.h * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Far city skyline parallax silhouette
  ctx.fillStyle = '#532752';
  for (let i = 0; i < ROOFTOP_FAR_BUILDINGS.length; i++) {
    const b = ROOFTOP_FAR_BUILDINGS[i];
    const topY = groundY - b.h;
    ctx.fillRect(b.x, topY, b.w, b.h);
    if (b.roofSlope) {
      ctx.beginPath();
      ctx.moveTo(b.x, topY);
      ctx.lineTo(b.x + b.w * 0.5, topY - 18);
      ctx.lineTo(b.x + b.w, topY);
      ctx.closePath();
      ctx.fill();
    }
    if (b.spire > 0) {
      ctx.fillRect(b.x + b.w * 0.5 - 1.5, topY - b.spire, 3, b.spire);
    }
  }

  // Warm atmospheric haze between skyline layers
  ctx.fillStyle = 'rgba(255, 145, 77, 0.18)';
  ctx.fillRect(0, groundY - 190, width, 190);

  // Near city skyline silhouette with lit windows
  for (let i = 0; i < ROOFTOP_NEAR_BUILDINGS.length; i++) {
    const b = ROOFTOP_NEAR_BUILDINGS[i];
    const topY = groundY - b.h;
    ctx.fillStyle = '#2d1b3d';
    ctx.fillRect(b.x, topY, b.w, b.h);
    // Subtle sunlit roof rim
    ctx.fillStyle = '#ff9a52';
    ctx.fillRect(b.x, topY, b.w, 2);

    // Water tower silhouette
    if (b.hasWaterTower) {
      const wx = b.x + b.w * 0.5;
      ctx.fillStyle = '#241432';
      ctx.fillRect(wx - 12, topY - 32, 24, 18);
      ctx.beginPath();
      ctx.moveTo(wx - 15, topY - 32);
      ctx.lineTo(wx, topY - 43);
      ctx.lineTo(wx + 15, topY - 32);
      ctx.closePath();
      ctx.fill();
      ctx.fillRect(wx - 9, topY - 14, 3, 14);
      ctx.fillRect(wx + 6, topY - 14, 3, 14);
    }

    // Lit windows
    for (let j = 0; j < b.windows.length; j++) {
      const w = b.windows[j];
      ctx.fillStyle = w.warm ? 'rgba(255, 219, 130, 0.72)' : 'rgba(255, 152, 92, 0.52)';
      ctx.fillRect(b.x + w.rx, topY + w.ry, 7, 10);
    }
  }

  // Drifting birds silhouette
  ctx.strokeStyle = '#331738';
  ctx.lineWidth = 2;
  for (let i = 0; i < ROOFTOP_BIRDS.length; i++) {
    const bird = ROOFTOP_BIRDS[i];
    const bx = ((bird.x + t * bird.speed) % (width + 120)) - 60;
    const flap = Math.sin(t * 6.5 + bird.phase) * 5 * bird.scale;
    const span = 10 * bird.scale;
    ctx.beginPath();
    ctx.moveTo(bx - span, bird.y - flap);
    ctx.quadraticCurveTo(bx - span * 0.4, bird.y - 4 * bird.scale, bx, bird.y);
    ctx.quadraticCurveTo(bx + span * 0.4, bird.y - 4 * bird.scale, bx + span, bird.y - flap);
    ctx.stroke();
  }

  // Rooftop chain-link fence along back edge (single batched path)
  const fenceTop = groundY - 76;
  ctx.fillStyle = 'rgba(28, 16, 40, 0.25)';
  ctx.fillRect(0, fenceTop, width, 76);

  ctx.strokeStyle = 'rgba(255, 200, 155, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = -80; x < width + 80; x += 18) {
    ctx.moveTo(x, groundY);
    ctx.lineTo(x + 76, fenceTop);
    ctx.moveTo(x + 76, groundY);
    ctx.lineTo(x, fenceTop);
  }
  ctx.stroke();

  // Fence top rail & vertical posts
  ctx.fillStyle = '#3c264a';
  ctx.fillRect(0, fenceTop - 3, width, 5);
  for (let x = 40; x < width; x += 160) {
    ctx.fillRect(x - 3, fenceTop - 5, 6, 81);
  }

  // Basketball hoop silhouette (left-side court anchor)
  const poleX = 112;
  ctx.fillStyle = '#241432';
  ctx.fillRect(poleX - 6, groundY - 220, 12, 220);
  // Angled support arm
  ctx.beginPath();
  ctx.moveTo(poleX + 4, groundY - 210);
  ctx.lineTo(poleX + 52, groundY - 190);
  ctx.lineTo(poleX + 52, groundY - 178);
  ctx.lineTo(poleX + 4, groundY - 196);
  ctx.closePath();
  ctx.fill();
  // Backboard
  ctx.fillStyle = '#f8f0e3';
  ctx.fillRect(poleX + 48, groundY - 238, 10, 66);
  ctx.fillStyle = '#ff6b35';
  ctx.fillRect(poleX + 55, groundY - 218, 3, 28);
  // Orange rim
  ctx.fillStyle = '#ff5722';
  ctx.fillRect(poleX + 58, groundY - 188, 36, 5);
  // Simple net mesh
  ctx.strokeStyle = 'rgba(255, 245, 230, 0.72)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(poleX + 61, groundY - 183);
  ctx.lineTo(poleX + 67, groundY - 156);
  ctx.moveTo(poleX + 75, groundY - 183);
  ctx.lineTo(poleX + 75, groundY - 156);
  ctx.moveTo(poleX + 91, groundY - 183);
  ctx.lineTo(poleX + 85, groundY - 156);
  ctx.moveTo(poleX + 63, groundY - 172);
  ctx.lineTo(poleX + 89, groundY - 172);
  ctx.moveTo(poleX + 66, groundY - 161);
  ctx.lineTo(poleX + 86, groundY - 161);
  ctx.stroke();

  // Rooftop AC vent unit on far right
  ctx.fillStyle = '#2b1838';
  ctx.fillRect(1135, groundY - 48, 86, 48);
  ctx.fillStyle = '#472a57';
  ctx.fillRect(1133, groundY - 52, 90, 6);
  ctx.fillStyle = '#1b0e24';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(1147, groundY - 38 + i * 8, 62, 4);
  }
}

function drawRooftopGroundAndPlatforms(ctx, map) {
  const w = 1280;
  const gY = map.groundY;

  // Main rooftop court ground floor
  const floorGrad = ctx.createLinearGradient(0, gY, 0, 720);
  floorGrad.addColorStop(0, '#c85a3a');
  floorGrad.addColorStop(0.24, '#9e3e33');
  floorGrad.addColorStop(0.28, '#3f2847');
  floorGrad.addColorStop(1, '#22142b');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, gY, w, 720 - gY);

  // Court surface top highlight + painted cream markings
  ctx.fillStyle = '#ffbc7d';
  ctx.fillRect(0, gY, w, 4);
  ctx.fillStyle = 'rgba(255, 244, 214, 0.85)';
  ctx.fillRect(130, gY + 10, w - 260, 4);
  ctx.fillRect(w * 0.5 - 3, gY + 4, 6, 22);
  // Free-throw ticks
  ctx.fillRect(360, gY + 4, 4, 18);
  ctx.fillRect(w - 364, gY + 4, 4, 18);

  // Lower concrete parapet blocks
  ctx.fillStyle = 'rgba(255, 190, 140, 0.12)';
  ctx.fillRect(0, gY + 30, w, 3);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
  for (let x = 64; x < w; x += 128) {
    ctx.fillRect(x, gY + 32, 3, 78);
  }

  // Floating platforms
  for (let i = 0; i < map.platforms.length; i++) {
    const p = map.platforms[i];
    // Underside shadow lip
    ctx.fillStyle = 'rgba(24, 10, 32, 0.55)';
    drawRoundedRectPath(ctx, p.x + 3, p.y + 6, p.w, p.h, 6);
    ctx.fill();

    // Steel body
    ctx.fillStyle = p.style === 'rooftop_deck' ? '#4a3154' : '#3d294a';
    drawRoundedRectPath(ctx, p.x, p.y, p.w, p.h, 6);
    ctx.fill();

    // Diagonal truss bracing inside catwalk
    ctx.strokeStyle = 'rgba(255, 174, 112, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = p.x + 14; x < p.x + p.w - 18; x += 26) {
      ctx.moveTo(x, p.y + p.h - 3);
      ctx.lineTo(x + 13, p.y + 5);
      ctx.lineTo(x + 26, p.y + p.h - 3);
    }
    ctx.stroke();

    // Sunlit orange-gold top deck
    ctx.fillStyle = p.style === 'rooftop_deck' ? '#ff9f43' : '#ff7b3b';
    drawRoundedRectPath(ctx, p.x - 2, p.y, p.w + 4, 7, 4);
    ctx.fill();
    ctx.fillStyle = '#ffe3a3';
    ctx.fillRect(p.x + 6, p.y + 1, p.w - 12, 2);

    // Hazard/rivet accents
    ctx.fillStyle = '#241432';
    ctx.fillRect(p.x + 10, p.y + 10, 5, 5);
    ctx.fillRect(p.x + p.w - 15, p.y + 10, 5, 5);
  }
}

// ============================================================================
// 2. RAYMAN DOJO GLADE — BACKGROUND & PLATFORMS
// ============================================================================

function drawDojoBackground(ctx, width, height, groundY, t) {
  // Enchanted sunlit forest sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, '#1e829c');
  skyGrad.addColorStop(0.42, '#4cc4b8');
  skyGrad.addColorStop(0.78, '#b8efba');
  skyGrad.addColorStop(1, '#fff3b8');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Diagonal sunlit god-rays
  ctx.save();
  ctx.fillStyle = 'rgba(255, 250, 200, 0.14)';
  const rayShift = Math.sin(t * 0.4) * 18;
  for (let i = 0; i < 4; i++) {
    const rx = 140 + i * 290 + rayShift;
    ctx.beginPath();
    ctx.moveTo(rx, 0);
    ctx.lineTo(rx + 95, 0);
    ctx.lineTo(rx - 75, groundY);
    ctx.lineTo(rx - 190, groundY);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Distant misty mountain range
  ctx.fillStyle = '#48a49c';
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(0, 340);
  ctx.lineTo(185, 225);
  ctx.lineTo(355, 315);
  ctx.lineTo(540, 195);
  ctx.lineTo(740, 300);
  ctx.lineTo(945, 205);
  ctx.lineTo(1140, 290);
  ctx.lineTo(width, 235);
  ctx.lineTo(width, groundY);
  ctx.closePath();
  ctx.fill();

  // Soft valley mist band
  ctx.fillStyle = 'rgba(220, 255, 226, 0.32)';
  ctx.fillRect(0, 330, width, 160);

  // Floating Rayman-style background islands
  for (let i = 0; i < DOJO_FLOATING_ISLES.length; i++) {
    const isle = DOJO_FLOATING_ISLES[i];
    const iy = isle.y + Math.sin(t * isle.bobSpeed + isle.phase) * 7;
    // Hanging rock base
    ctx.fillStyle = '#4d7f74';
    ctx.beginPath();
    ctx.moveTo(isle.x - isle.w * 0.48, iy);
    ctx.lineTo(isle.x + isle.w * 0.48, iy);
    ctx.lineTo(isle.x + isle.w * 0.22, iy + isle.h);
    ctx.lineTo(isle.x - isle.w * 0.08, iy + isle.h * 1.25);
    ctx.lineTo(isle.x - isle.w * 0.32, iy + isle.h * 0.85);
    ctx.closePath();
    ctx.fill();

    // Moss cap
    ctx.fillStyle = '#6ad46e';
    drawRoundedRectPath(ctx, isle.x - isle.w * 0.52, iy - 9, isle.w * 1.04, 15, 7);
    ctx.fill();

    // Tiny stylized tree on island
    if (isle.hasTree) {
      ctx.fillStyle = '#5a4337';
      ctx.fillRect(isle.x - 4, iy - 34, 8, 26);
      ctx.fillStyle = '#4eb862';
      ctx.beginPath();
      ctx.arc(isle.x, iy - 42, 20, 0, Math.PI * 2);
      ctx.arc(isle.x - 14, iy - 34, 13, 0, Math.PI * 2);
      ctx.arc(isle.x + 14, iy - 34, 13, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Midground lush emerald hills
  ctx.fillStyle = '#2d8a67';
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.quadraticCurveTo(210, 415, 450, 480);
  ctx.quadraticCurveTo(680, 535, 920, 450);
  ctx.quadraticCurveTo(1120, 395, width, 470);
  ctx.lineTo(width, groundY);
  ctx.closePath();
  ctx.fill();

  // Distant sacred dojo torii gate silhouette in center glade
  const tx = width * 0.5;
  const ty = groundY - 125;
  ctx.fillStyle = '#246652';
  ctx.fillRect(tx - 54, ty, 12, 125);
  ctx.fillRect(tx + 42, ty, 12, 125);
  ctx.fillRect(tx - 74, ty + 18, 148, 10);
  ctx.beginPath();
  ctx.moveTo(tx - 86, ty + 2);
  ctx.quadraticCurveTo(tx, ty + 14, tx + 86, ty + 2);
  ctx.lineTo(tx + 82, ty - 12);
  ctx.quadraticCurveTo(tx, ty + 1, tx - 82, ty - 12);
  ctx.closePath();
  ctx.fill();

  // Framing giant ancient trees on left & right edges
  ctx.fillStyle = '#3b2b27';
  // Left trunk
  ctx.beginPath();
  ctx.moveTo(0, groundY);
  ctx.lineTo(74, groundY);
  ctx.quadraticCurveTo(54, 380, 62, 0);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fill();
  // Right trunk
  ctx.beginPath();
  ctx.moveTo(width, groundY);
  ctx.lineTo(width - 74, groundY);
  ctx.quadraticCurveTo(width - 54, 380, width - 62, 0);
  ctx.lineTo(width, 0);
  ctx.closePath();
  ctx.fill();

  // Upper leafy canopy clusters
  ctx.fillStyle = '#247a4d';
  ctx.beginPath();
  ctx.arc(40, 20, 105, 0, Math.PI * 2);
  ctx.arc(155, 8, 72, 0, Math.PI * 2);
  ctx.arc(width - 40, 20, 105, 0, Math.PI * 2);
  ctx.arc(width - 155, 8, 72, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#47b863';
  ctx.beginPath();
  ctx.arc(72, 32, 62, 0, Math.PI * 2);
  ctx.arc(width - 72, 32, 62, 0, Math.PI * 2);
  ctx.fill();

  // Drifting leaves
  for (let i = 0; i < DOJO_LEAVES.length; i++) {
    const lf = DOJO_LEAVES[i];
    const lx = (lf.x + t * lf.vx + Math.sin(t * lf.swayFreq + lf.phase) * lf.swayAmp) % (width + 40);
    const ly = (lf.y + t * lf.vy) % (groundY + 20);
    const rot = Math.sin(t * 2.2 + lf.phase) * 0.9;
    ctx.save();
    ctx.translate(lx - 20, ly - 10);
    ctx.rotate(rot);
    ctx.fillStyle = lf.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, lf.size, lf.size * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Glowing golden-lime fireflies (layered circles, no shadowBlur)
  for (let i = 0; i < DOJO_FIREFLIES.length; i++) {
    const f = DOJO_FIREFLIES[i];
    const fx = f.baseX + Math.sin(t * f.speed + f.phase) * f.rx;
    const fy = f.baseY + Math.cos(t * f.speed * 1.3 + f.phase) * f.ry;
    const glow = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 3.1 + f.phase * 2));
    ctx.fillStyle = `rgba(218, 255, 112, ${glow * 0.25})`;
    ctx.beginPath();
    ctx.arc(fx, fy, f.size * 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 255, 190, ${glow})`;
    ctx.beginPath();
    ctx.arc(fx, fy, f.size, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawDojoGroundAndPlatforms(ctx, map) {
  const w = 1280;
  const gY = map.groundY;

  // Forest soil & stone dojo floor
  const floorGrad = ctx.createLinearGradient(0, gY, 0, 720);
  floorGrad.addColorStop(0, '#5a3d2b');
  floorGrad.addColorStop(0.35, '#422a1e');
  floorGrad.addColorStop(1, '#261710');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, gY, w, 720 - gY);

  // Carved ancient dojo stone slabs along center
  ctx.fillStyle = '#6c756c';
  for (let x = 140; x < w - 160; x += 112) {
    drawRoundedRectPath(ctx, x, gY + 6, 102, 22, 5);
    ctx.fill();
    ctx.fillStyle = '#8b9987';
    ctx.fillRect(x + 6, gY + 8, 90, 4);
    ctx.fillStyle = '#6c756c';
  }

  // Lush moss & grass carpet lip
  ctx.fillStyle = '#38a852';
  ctx.fillRect(0, gY - 2, w, 14);
  ctx.fillStyle = '#7be86b';
  ctx.fillRect(0, gY - 2, w, 5);

  // Precomputed grass tufts along the top edge
  for (let i = 0; i < DOJO_GRASS_TUFTS.length; i++) {
    const gt = DOJO_GRASS_TUFTS[i];
    ctx.fillStyle = gt.bright ? '#8cf072' : '#43b859';
    ctx.beginPath();
    ctx.moveTo(gt.x - 4, gY + 1);
    ctx.lineTo(gt.x + gt.lean, gY - gt.h);
    ctx.lineTo(gt.x + 4, gY + 1);
    ctx.closePath();
    ctx.fill();
  }

  // Floating mossy wooden dojo platforms
  for (let i = 0; i < map.platforms.length; i++) {
    const p = map.platforms[i];
    const isBamboo = p.style === 'bamboo_perch';

    // Soft underside shadow
    ctx.fillStyle = 'rgba(18, 42, 28, 0.38)';
    drawRoundedRectPath(ctx, p.x + 4, p.y + 7, p.w, p.h, 8);
    ctx.fill();

    // Wooden beam body
    ctx.fillStyle = isBamboo ? '#7b9c43' : '#73472c';
    drawRoundedRectPath(ctx, p.x, p.y, p.w, p.h, 8);
    ctx.fill();

    // Wood grain / bamboo segment lines
    ctx.fillStyle = isBamboo ? '#5a782b' : '#52301c';
    for (let x = p.x + 32; x < p.x + p.w - 20; x += 36) {
      ctx.fillRect(x, p.y + 4, 3, p.h - 6);
    }

    // Vibrant mossy top overhang
    ctx.fillStyle = '#4cd964';
    drawRoundedRectPath(ctx, p.x - 3, p.y - 2, p.w + 6, 9, 5);
    ctx.fill();
    ctx.fillStyle = '#a8f582';
    ctx.fillRect(p.x + 8, p.y, p.w - 16, 3);

    // Decorative hanging moss drips
    ctx.fillStyle = '#4cd964';
    for (let x = p.x + 18; x < p.x + p.w - 18; x += 48) {
      ctx.beginPath();
      ctx.arc(x, p.y + 8, 5, 0, Math.PI);
      ctx.fill();
    }
  }
}

// ============================================================================
// 3. CAIRO STARLIGHT SOUK — BACKGROUND & PLATFORMS
// ============================================================================

function drawCairoBackground(ctx, width, height, groundY, t) {
  // Warm desert night sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, groundY);
  skyGrad.addColorStop(0, '#0c1330');
  skyGrad.addColorStop(0.45, '#1d2452');
  skyGrad.addColorStop(0.78, '#53355c');
  skyGrad.addColorStop(1, '#c97444');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Twinkling desert starfield
  for (let i = 0; i < CAIRO_STARS.length; i++) {
    const s = CAIRO_STARS[i];
    const alpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
    ctx.fillStyle = s.gold
      ? `rgba(255, 232, 165, ${alpha})`
      : `rgba(235, 242, 255, ${alpha})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Glowing crescent moon (top right)
  const moonX = 1045;
  const moonY = 108;
  ctx.fillStyle = 'rgba(255, 224, 140, 0.12)';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 82, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 224, 140, 0.22)';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 54, 0, Math.PI * 2);
  ctx.fill();

  // Crescent shape via overlapping sky-colored circle
  ctx.fillStyle = '#fff0b3';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#151c43';
  ctx.beginPath();
  ctx.arc(moonX - 13, moonY - 7, 30, 0, Math.PI * 2);
  ctx.fill();

  // Distant Giza pyramids silhouette on the desert horizon
  ctx.fillStyle = '#382546';
  ctx.beginPath();
  ctx.moveTo(180, groundY);
  ctx.lineTo(355, groundY - 190);
  ctx.lineTo(530, groundY);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#472d4e';
  ctx.beginPath();
  ctx.moveTo(450, groundY);
  ctx.lineTo(585, groundY - 145);
  ctx.lineTo(720, groundY);
  ctx.closePath();
  ctx.fill();

  // Cairo skyline domes & minarets
  for (let i = 0; i < CAIRO_SKYLINE_DOMES.length; i++) {
    const d = CAIRO_SKYLINE_DOMES[i];
    const baseTop = groundY - d.h;
    ctx.fillStyle = '#2c1e3b';
    ctx.fillRect(d.x, baseTop, d.w, d.h);
    // Dome
    ctx.beginPath();
    ctx.arc(d.x + d.w * 0.5, baseTop, d.domeR, Math.PI, 0);
    ctx.fill();
    // Finial tip
    ctx.fillRect(d.x + d.w * 0.5 - 1.5, baseTop - d.domeR - 14, 3, 14);
    // Minaret tower
    if (d.minaret) {
      const mx = d.x + d.w - 14;
      ctx.fillRect(mx, baseTop - 72, 16, 72);
      ctx.beginPath();
      ctx.arc(mx + 8, baseTop - 72, 8, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(mx + 6.5, baseTop - 92, 3, 14);
    }
    // Warm glowing arched windows
    ctx.fillStyle = 'rgba(255, 198, 92, 0.72)';
    const wx1 = d.x + d.w * 0.3;
    const wx2 = d.x + d.w * 0.65;
    ctx.fillRect(wx1 - 5, baseTop + 26, 10, 18);
    ctx.beginPath();
    ctx.arc(wx1, baseTop + 26, 5, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(wx2 - 5, baseTop + 26, 10, 18);
    ctx.beginPath();
    ctx.arc(wx2, baseTop + 26, 5, Math.PI, 0);
    ctx.fill();
  }

  // Draped lantern cables
  ctx.strokeStyle = 'rgba(255, 206, 130, 0.35)';
  ctx.lineWidth = 2;
  for (let i = 0; i < CAIRO_LANTERN_STRINGS.length; i++) {
    const s = CAIRO_LANTERN_STRINGS[i];
    ctx.beginPath();
    ctx.moveTo(s.x1, s.y1);
    ctx.quadraticCurveTo((s.x1 + s.x2) * 0.5, (s.y1 + s.y2) * 0.5 + s.sag * 1.4, s.x2, s.y2);
    ctx.stroke();
  }

  // Glowing hanging brass fanous lanterns
  for (let i = 0; i < CAIRO_LANTERNS.length; i++) {
    const l = CAIRO_LANTERNS[i];
    const sway = Math.sin(t * 1.5 + l.phase) * 4;
    const lx = l.x + sway;
    const ly = l.y + l.cordLen;
    const flicker = 0.82 + 0.18 * Math.sin(t * 4.2 + l.phase);

    // Cord
    ctx.strokeStyle = 'rgba(255, 210, 140, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(l.x, l.y);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    // Soft layered warm halo (no shadowBlur)
    ctx.fillStyle = `rgba(255, 196, 86, ${0.14 * flicker})`;
    ctx.beginPath();
    ctx.arc(lx, ly + 10, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 218, 130, ${0.24 * flicker})`;
    ctx.beginPath();
    ctx.arc(lx, ly + 10, 16, 0, Math.PI * 2);
    ctx.fill();

    // Lantern brass cap & colored glass body
    ctx.fillStyle = '#3b2420';
    ctx.beginPath();
    ctx.moveTo(lx - 7, ly + 4);
    ctx.lineTo(lx, ly - 2);
    ctx.lineTo(lx + 7, ly + 4);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = l.color;
    ctx.beginPath();
    ctx.moveTo(lx - 6, ly + 4);
    ctx.lineTo(lx + 6, ly + 4);
    ctx.lineTo(lx + 4, ly + 18);
    ctx.lineTo(lx - 4, ly + 18);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff9d6';
    ctx.fillRect(lx - 2, ly + 7, 4, 8);
  }
}

function drawCairoGroundAndPlatforms(ctx, map) {
  const w = 1280;
  const gY = map.groundY;

  // Warm sandstone rooftop floor
  const floorGrad = ctx.createLinearGradient(0, gY, 0, 720);
  floorGrad.addColorStop(0, '#d99b5e');
  floorGrad.addColorStop(0.22, '#b87440');
  floorGrad.addColorStop(0.28, '#6e3c2c');
  floorGrad.addColorStop(1, '#361b18');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, gY, w, 720 - gY);

  // Sandstone top highlight & mosaic trim
  ctx.fillStyle = '#ffe0a3';
  ctx.fillRect(0, gY, w, 4);
  ctx.fillStyle = '#1b8a8f';
  ctx.fillRect(0, gY + 24, w, 10);
  ctx.fillStyle = '#f5b041';
  for (let x = 16; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, gY + 25);
    ctx.lineTo(x + 6, gY + 29);
    ctx.lineTo(x, gY + 33);
    ctx.lineTo(x - 6, gY + 29);
    ctx.closePath();
    ctx.fill();
  }

  // Platforms: patterned carpet awnings & sandstone balcony
  for (let i = 0; i < map.platforms.length; i++) {
    const p = map.platforms[i];

    // Shadow
    ctx.fillStyle = 'rgba(20, 8, 22, 0.45)';
    drawRoundedRectPath(ctx, p.x + 4, p.y + 6, p.w, p.h, 6);
    ctx.fill();

    if (p.style === 'carpet_awning') {
      // Crimson & gold woven awning
      ctx.fillStyle = '#a82635';
      drawRoundedRectPath(ctx, p.x, p.y, p.w, p.h, 6);
      ctx.fill();

      // Woven geometric stripes
      ctx.fillStyle = '#f5b041';
      for (let x = p.x + 14; x < p.x + p.w - 14; x += 28) {
        ctx.fillRect(x, p.y + 2, 10, p.h - 4);
      }
      ctx.fillStyle = '#20999e';
      for (let x = p.x + 26; x < p.x + p.w - 14; x += 28) {
        ctx.fillRect(x, p.y + 5, 6, p.h - 10);
      }

      // Top gold trim
      ctx.fillStyle = '#ffe099';
      ctx.fillRect(p.x + 4, p.y, p.w - 8, 3);

      // Dangling gold tassels underneath
      ctx.fillStyle = '#f5b041';
      for (let x = p.x + 12; x < p.x + p.w - 8; x += 20) {
        ctx.fillRect(x, p.y + p.h, 3, 7);
      }
    } else {
      // Carved sandstone balcony
      ctx.fillStyle = '#c9884c';
      drawRoundedRectPath(ctx, p.x, p.y, p.w, p.h, 6);
      ctx.fill();
      ctx.fillStyle = '#ffd996';
      drawRoundedRectPath(ctx, p.x - 2, p.y, p.w + 4, 6, 4);
      ctx.fill();
      // Turquoise inlay strip
      ctx.fillStyle = '#1b8a8f';
      ctx.fillRect(p.x + 12, p.y + 10, p.w - 24, 6);
      ctx.fillStyle = '#f5b041';
      for (let x = p.x + 24; x < p.x + p.w - 20; x += 28) {
        ctx.fillRect(x, p.y + 11, 8, 4);
      }
    }
  }
}

// ============================================================================
// 4. NEUTRON STAR OBSERVATORY — BACKGROUND & PLATFORMS
// ============================================================================

function drawCosmicBackground(ctx, width, height, groundY, t) {
  // Deep space indigo-violet sky
  const skyGrad = ctx.createLinearGradient(0, 0, 0, height);
  skyGrad.addColorStop(0, '#07081c');
  skyGrad.addColorStop(0.45, '#131138');
  skyGrad.addColorStop(0.82, '#27154a');
  skyGrad.addColorStop(1, '#120a24');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // Rich nebula clouds (precomputed soft ellipses)
  for (let i = 0; i < COSMIC_NEBULA_CLOUDS.length; i++) {
    const n = COSMIC_NEBULA_CLOUDS[i];
    ctx.save();
    ctx.translate(n.x, n.y);
    ctx.rotate(n.rot);
    ctx.fillStyle = n.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, n.rx, n.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Twinkling multi-color starfield
  for (let i = 0; i < COSMIC_STARS.length; i++) {
    const s = COSMIC_STARS[i];
    const alpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = s.color;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
    if (s.cross) {
      const len = s.r * 3.4;
      ctx.fillRect(s.x - len, s.y - 0.6, len * 2, 1.2);
      ctx.fillRect(s.x - 0.6, s.y - len, 1.2, len * 2);
    }
  }
  ctx.globalAlpha = 1;

  // Rotating golden astrolabe rings behind center arena
  const astroX = width * 0.5;
  const astroY = 305;
  ctx.save();
  ctx.translate(astroX, astroY);
  ctx.strokeStyle = 'rgba(255, 208, 112, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 215, 0, Math.PI * 2);
  ctx.stroke();

  ctx.rotate(t * 0.12);
  ctx.strokeStyle = 'rgba(192, 108, 255, 0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 250, 88, 0.35, 0, Math.PI * 2);
  ctx.stroke();
  ctx.rotate(-t * 0.2);
  ctx.strokeStyle = 'rgba(255, 208, 112, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 175, 62, -0.45, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Orbiting ringed planet (upper right-center)
  const px = 920 + Math.sin(t * 0.25) * 14;
  const py = 185 + Math.cos(t * 0.35) * 8;
  const pr = 64;

  // Back half of planet rings
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-0.28);
  ctx.strokeStyle = 'rgba(255, 204, 112, 0.55)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(0, 0, 128, 30, 0, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(218, 122, 255, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 146, 35, 0, Math.PI, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Planet atmosphere halo
  ctx.fillStyle = 'rgba(192, 108, 255, 0.16)';
  ctx.beginPath();
  ctx.arc(px, py, pr + 18, 0, Math.PI * 2);
  ctx.fill();

  // Planet body
  ctx.fillStyle = '#4e277a';
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.fill();

  // Lit crescent side + atmospheric bands clipped to planet sphere
  ctx.save();
  ctx.beginPath();
  ctx.arc(px, py, pr, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#8b44b8';
  ctx.beginPath();
  ctx.arc(px - 18, py - 14, pr * 0.96, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 198, 112, 0.28)';
  ctx.fillRect(px - pr, py - 24, pr * 2, 11);
  ctx.fillStyle = 'rgba(255, 112, 204, 0.24)';
  ctx.fillRect(px - pr, py + 4, pr * 2, 14);
  ctx.restore();

  // Front half of planet rings
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-0.28);
  ctx.strokeStyle = 'rgba(255, 214, 130, 0.82)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.ellipse(0, 0, 128, 30, 0, 0, Math.PI);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(225, 145, 255, 0.65)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.ellipse(0, 0, 146, 35, 0, 0, Math.PI);
  ctx.stroke();
  ctx.restore();

  // Small orbiting moon
  const moonAngle = t * 0.7;
  const mx = px + Math.cos(moonAngle) * 165;
  const my = py + Math.sin(moonAngle) * 44;
  ctx.fillStyle = '#ffe6a3';
  ctx.beginPath();
  ctx.arc(mx, my, 7, 0, Math.PI * 2);
  ctx.fill();

  // Drifting golden/cyan cosmic stardust
  for (let i = 0; i < COSMIC_DUST.length; i++) {
    const d = COSMIC_DUST[i];
    const dx = (d.x + t * d.vx) % width;
    const dy = d.y + Math.sin(t * 1.4 + d.phase) * 8;
    ctx.fillStyle = d.gold ? 'rgba(255, 214, 112, 0.5)' : 'rgba(138, 232, 255, 0.45)';
    ctx.beginPath();
    ctx.arc(dx, dy, d.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCosmicGroundAndPlatforms(ctx, map, t) {
  const w = 1280;
  const gY = map.groundY;
  const pulse = 0.75 + 0.25 * Math.sin(t * 2.4);

  // Obsidian-indigo observatory deck
  const floorGrad = ctx.createLinearGradient(0, gY, 0, 720);
  floorGrad.addColorStop(0, '#2c1e54');
  floorGrad.addColorStop(0.28, '#191236');
  floorGrad.addColorStop(1, '#0b081c');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, gY, w, 720 - gY);

  // Luminous crystalline top edge
  ctx.fillStyle = `rgba(192, 108, 255, ${0.3 * pulse})`;
  ctx.fillRect(0, gY - 3, w, 8);
  ctx.fillStyle = '#e6b8ff';
  ctx.fillRect(0, gY, w, 4);

  // Inlaid golden astrolabe floor markings
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(0, gY + 20, w, 2);
  for (let x = 80; x < w; x += 160) {
    ctx.beginPath();
    ctx.moveTo(x, gY + 12);
    ctx.lineTo(x + 8, gY + 21);
    ctx.lineTo(x, gY + 30);
    ctx.lineTo(x - 8, gY + 21);
    ctx.closePath();
    ctx.fill();
  }

  // Glowing crystalline platforms
  for (let i = 0; i < map.platforms.length; i++) {
    const p = map.platforms[i];
    const glowAlpha = 0.22 + 0.12 * Math.sin(t * 2.8 + i * 1.4);

    // Outer crystalline aura (cheap expanded rounded rect, no shadowBlur)
    ctx.fillStyle = `rgba(192, 108, 255, ${glowAlpha})`;
    drawRoundedRectPath(ctx, p.x - 5, p.y - 4, p.w + 10, p.h + 10, 10);
    ctx.fill();

    // Faceted crystal underside
    ctx.fillStyle = '#3a226b';
    ctx.beginPath();
    ctx.moveTo(p.x + 8, p.y + p.h);
    ctx.lineTo(p.x + p.w - 8, p.y + p.h);
    ctx.lineTo(p.x + p.w - 22, p.y + p.h + 8);
    ctx.lineTo(p.x + 22, p.y + p.h + 8);
    ctx.closePath();
    ctx.fill();

    // Main crystal slab
    ctx.fillStyle = '#5c33a8';
    drawRoundedRectPath(ctx, p.x, p.y, p.w, p.h, 7);
    ctx.fill();

    // Facet highlights
    ctx.fillStyle = 'rgba(255, 148, 232, 0.35)';
    ctx.beginPath();
    ctx.moveTo(p.x + 12, p.y + 4);
    ctx.lineTo(p.x + p.w * 0.42, p.y + 4);
    ctx.lineTo(p.x + p.w * 0.32, p.y + p.h - 3);
    ctx.lineTo(p.x + 12, p.y + p.h - 3);
    ctx.closePath();
    ctx.fill();

    // Bright cyan-gold top crystal rim
    ctx.fillStyle = '#8ef6ff';
    drawRoundedRectPath(ctx, p.x + 2, p.y, p.w - 4, 5, 3);
    ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(p.x + p.w * 0.5 - 18, p.y + 8, 36, 4);
  }
}

// ============================================================================
// EXPORTED RENDERING ENTRY POINTS
// ============================================================================

export function drawMapBackground(ctx, map, width = 1280, height = 720, time = 0) {
  const activeMap = map || MAPS[0];
  const t = Number.isFinite(time) ? time : 0;
  const gY = activeMap.groundY ?? 610;

  switch (activeMap.id) {
    case 'dojo_glade':
      drawDojoBackground(ctx, width, height, gY, t);
      break;
    case 'cairo_bazaar':
      drawCairoBackground(ctx, width, height, gY, t);
      break;
    case 'cosmic_observatory':
      drawCosmicBackground(ctx, width, height, gY, t);
      break;
    case 'rooftop_court':
    default:
      drawRooftopBackground(ctx, width, height, gY, t);
      break;
  }
}

export function drawMapPlatforms(ctx, map, time = 0) {
  const activeMap = map || MAPS[0];
  const t = Number.isFinite(time) ? time : 0;

  switch (activeMap.id) {
    case 'dojo_glade':
      drawDojoGroundAndPlatforms(ctx, activeMap, t);
      break;
    case 'cairo_bazaar':
      drawCairoGroundAndPlatforms(ctx, activeMap, t);
      break;
    case 'cosmic_observatory':
      drawCosmicGroundAndPlatforms(ctx, activeMap, t);
      break;
    case 'rooftop_court':
    default:
      drawRooftopGroundAndPlatforms(ctx, activeMap, t);
      break;
  }
}
