/**
 * Friend Fighters — Rayman Cutout Puppet Rig Loader & Offscreen Tint Cache
 *
 * Loads all 10 hand-painted Rayman Legends cutout puppet manifests and PNG parts
 * (from assets/rigs/<id>/manifest.json or window.__EMBEDDED_RIGS__ for offline
 * standalone HTML bundles), plus stage backdrops (assets/stages/dojo_glade.jpg
 * or window.__EMBEDDED_STAGES__).
 *
 * Zero-dependency ES Module. Never crashes on missing manifests/parts.
 * Zero per-frame shadowBlur — all tinted silhouettes are cached on offscreen canvases.
 */

export const CHARACTER_IDS = [
  'sherif',
  'hasan',
  'ahmad',
  'yousof',
  'amr',
  'youssef_kadieb',
  'yousef_helal',
  'youssef_sharara',
  'ayah',
  'mariam',
];

const STANDARD_PART_KEYS = [
  'head_idle',
  'head_attack',
  'head_hit',
  'torso',
  'fist_back',
  'fist_front',
  'shoe_back',
  'shoe_front',
  'special',
];

const OPTIONAL_PART_KEYS = ['fist_punch', 'jett_wind'];

const FALLBACK_PART_META = {
  head_idle:   { w: 300, h: 300, pivotX: 0.52, pivotY: 0.88 },
  head_attack: { w: 300, h: 300, pivotX: 0.52, pivotY: 0.88 },
  head_hit:    { w: 300, h: 300, pivotX: 0.52, pivotY: 0.88 },
  torso:       { w: 280, h: 250, pivotX: 0.52, pivotY: 0.50 },
  fist_back:   { w: 128, h: 140, pivotX: 0.48, pivotY: 0.55 },
  fist_front:  { w: 120, h: 134, pivotX: 0.50, pivotY: 0.55 },
  fist_punch:  { w: 225, h: 152, pivotX: 0.28, pivotY: 0.52 },
  shoe_back:   { w: 156, h: 132, pivotX: 0.55, pivotY: 0.28 },
  shoe_front:  { w: 168, h: 129, pivotX: 0.44, pivotY: 0.28 },
  jett_wind:   { w: 269, h: 184, pivotX: 0.52, pivotY: 0.50 },
  special:     { w: 180, h: 180, pivotX: 0.50, pivotY: 0.50 },
};

const DEFAULT_LAYOUTS = {
  sherif:          { scale: 0.90, headScale: 1.00, torsoScale: 1.00, fistScale: 1.00, shoeScale: 1.00 },
  hasan:           { scale: 1.00, headScale: 1.00, torsoScale: 1.00, fistScale: 1.00, shoeScale: 1.00 },
  ahmad:           { scale: 1.14, headScale: 0.96, torsoScale: 1.12, fistScale: 1.22, shoeScale: 1.08 },
  yousof:          { scale: 1.00, headScale: 1.00, torsoScale: 1.00, fistScale: 1.00, shoeScale: 1.00 },
  amr:             { scale: 1.12, headScale: 0.98, torsoScale: 1.04, fistScale: 1.00, shoeScale: 1.04 },
  youssef_kadieb:  { scale: 1.18, headScale: 0.96, torsoScale: 1.02, fistScale: 0.98, shoeScale: 1.04 },
  yousef_helal:    { scale: 1.00, headScale: 1.00, torsoScale: 1.02, fistScale: 1.00, shoeScale: 1.00 },
  youssef_sharara: { scale: 1.12, headScale: 1.04, torsoScale: 1.10, fistScale: 1.08, shoeScale: 1.06 },
  ayah:            { scale: 1.00, headScale: 1.00, torsoScale: 1.00, fistScale: 0.96, shoeScale: 0.96 },
  mariam:          { scale: 1.00, headScale: 1.00, torsoScale: 1.00, fistScale: 0.96, shoeScale: 0.96 },
};

const STAGE_PATHS = {
  dojo_glade: 'assets/stages/dojo_glade.jpg',
};

const _rigs = new Map();
const _stages = new Map();
let _loadPromise = null;
let _allLoaded = false;

function normalizeLayout(id, rawLayout) {
  const def = DEFAULT_LAYOUTS[id] || { scale: 1, headScale: 1, torsoScale: 1, fistScale: 1, shoeScale: 1 };
  const l = rawLayout && typeof rawLayout === 'object' ? rawLayout : {};
  return {
    scale: Number.isFinite(l.scale) ? l.scale : def.scale,
    headScale: Number.isFinite(l.headScale) ? l.headScale : def.headScale,
    torsoScale: Number.isFinite(l.torsoScale) ? l.torsoScale : def.torsoScale,
    fistScale: Number.isFinite(l.fistScale) ? l.fistScale : def.fistScale,
    shoeScale: Number.isFinite(l.shoeScale) ? l.shoeScale : def.shoeScale,
    neckX: Number.isFinite(l.neckX) ? l.neckX : null,
    neckY: Number.isFinite(l.neckY) ? l.neckY : null,
  };
}

function createEmptyRig(id) {
  const parts = {};
  const images = {};
  for (const key of STANDARD_PART_KEYS) {
    parts[key] = { ...FALLBACK_PART_META[key], src: null };
    images[key] = null;
  }
  return {
    id,
    loaded: false,
    manifest: null,
    parts,
    images,
    layout: normalizeLayout(id, null),
    tintCache: new Map(),
  };
}

// Pre-seed all 10 character rig records so getRig() is always safe before loadAllRigs resolves
for (const id of CHARACTER_IDS) {
  _rigs.set(id, createEmptyRig(id));
}

function isImageReady(img) {
  return Boolean(img && ((img.naturalWidth && img.naturalWidth > 0) || (img.width && img.width > 0)));
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const img = new Image();
      img.decoding = 'async';
      let settled = false;
      const done = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(() => done(img)).catch(() => done(img));
        } else {
          done(img);
        }
      };
      img.onerror = () => done(null);
      img.src = src;
    } catch {
      resolve(null);
    }
  });
}

async function fetchManifest(id) {
  // 1. Offline embedded bundle takes priority
  if (typeof window !== 'undefined' && window.__EMBEDDED_RIGS__ && window.__EMBEDDED_RIGS__[id]) {
    return window.__EMBEDDED_RIGS__[id];
  }

  // 2. Network / static file fetch
  if (typeof fetch !== 'function') {
    return null;
  }
  try {
    const res = await fetch(`assets/rigs/${id}/manifest.json`);
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

async function loadSingleRig(id, tickProgress) {
  const rig = _rigs.get(id) || createEmptyRig(id);
  _rigs.set(id, rig);

  const manifest = await fetchManifest(id);
  if (!manifest) {
    tickProgress();
    return rig;
  }

  rig.manifest = manifest;
  rig.layout = normalizeLayout(id, manifest.layout);

  const rawParts = manifest.parts && typeof manifest.parts === 'object' ? manifest.parts : {};
  const partKeySet = new Set(STANDARD_PART_KEYS);
  for (const key of OPTIONAL_PART_KEYS) {
    if (rawParts[key]) partKeySet.add(key);
  }
  for (const key of Object.keys(rawParts)) {
    partKeySet.add(key);
  }

  // Deduplicate identical image sources within the same rig (e.g. sherif special === jett_wind)
  const srcPromiseCache = new Map();
  const loadDeduped = (src) => {
    if (!src) return Promise.resolve(null);
    if (!srcPromiseCache.has(src)) {
      srcPromiseCache.set(src, loadImage(src));
    }
    return srcPromiseCache.get(src);
  };

  const keys = Array.from(partKeySet);
  const promises = keys.map(async (key) => {
    const def = rawParts[key];
    const fb = FALLBACK_PART_META[key] || FALLBACK_PART_META.special;
    const src = typeof def === 'string' ? def : def?.src || null;

    rig.parts[key] = {
      src,
      w: Number(def?.w) > 0 ? Number(def.w) : fb.w,
      h: Number(def?.h) > 0 ? Number(def.h) : fb.h,
      pivotX: Number.isFinite(def?.pivotX) ? def.pivotX : fb.pivotX,
      pivotY: Number.isFinite(def?.pivotY) ? def.pivotY : fb.pivotY,
    };

    const img = await loadDeduped(src);
    rig.images[key] = isImageReady(img) ? img : null;
    if (rig.images[key]) {
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      if (nw > 0 && nh > 0) {
        rig.parts[key].w = nw;
        rig.parts[key].h = nh;
      }
    }
  });

  await Promise.all(promises);

  // Clean fallbacks inside images map if secondary head/fist expressions failed to decode
  if (!rig.images.head_attack && rig.images.head_idle) {
    rig.images.head_attack = rig.images.head_idle;
    rig.parts.head_attack = { ...rig.parts.head_idle };
  }
  if (!rig.images.head_hit && rig.images.head_idle) {
    rig.images.head_hit = rig.images.head_idle;
    rig.parts.head_hit = { ...rig.parts.head_idle };
  }

  rig.loaded = Boolean(rig.images.torso || rig.images.head_idle);
  rig.tintCache.clear();
  tickProgress();
  return rig;
}

async function loadStages(tickProgress) {
  const stageMap = new Map(Object.entries(STAGE_PATHS));

  // Merge offline embedded stages if bundled
  if (typeof window !== 'undefined' && window.__EMBEDDED_STAGES__ && typeof window.__EMBEDDED_STAGES__ === 'object') {
    for (const [mapId, val] of Object.entries(window.__EMBEDDED_STAGES__)) {
      const src = typeof val === 'string' ? val : val?.src || null;
      if (src) stageMap.set(mapId, src);
    }
  }

  const entries = Array.from(stageMap.entries());
  await Promise.all(
    entries.map(async ([mapId, src]) => {
      const img = await loadImage(src);
      _stages.set(mapId, isImageReady(img) ? img : null);
    })
  );
  tickProgress();
}

/**
 * Loads all 10 character rigs and painted stage backdrops in parallel.
 * Safe to call multiple times; deduplicates concurrent invocations.
 */
export async function loadAllRigs(onProgress) {
  const totalSteps = CHARACTER_IDS.length + 1;

  if (_allLoaded) {
    if (typeof onProgress === 'function') {
      try {
        onProgress(totalSteps, totalSteps);
      } catch {
        // Ignore progress callback errors
      }
    }
    return _rigs;
  }

  if (_loadPromise) {
    const res = await _loadPromise;
    if (typeof onProgress === 'function') {
      try {
        onProgress(totalSteps, totalSteps);
      } catch {
        // Ignore
      }
    }
    return res;
  }

  let completed = 0;
  const tickProgress = () => {
    completed += 1;
    if (typeof onProgress === 'function') {
      try {
        onProgress(Math.min(completed, totalSteps), totalSteps);
      } catch {
        // Ignore progress callback errors
      }
    }
  };

  _loadPromise = (async () => {
    await Promise.all([
      ...CHARACTER_IDS.map((id) => loadSingleRig(id, tickProgress)),
      loadStages(tickProgress),
    ]);
    _allLoaded = true;
    return _rigs;
  })();

  try {
    return await _loadPromise;
  } finally {
    if (!_allLoaded) {
      _loadPromise = null;
    }
  }
}

/**
 * Returns the rig record for a character ID.
 * Always returns a valid object `{ id, loaded, manifest, parts, images, layout, tintCache }`.
 */
export function getRig(id) {
  if (!id) {
    return _rigs.get(CHARACTER_IDS[0]);
  }
  let rig = _rigs.get(id);
  if (!rig) {
    rig = createEmptyRig(id);
    _rigs.set(id, rig);
  }
  return rig;
}

/**
 * Returns the loaded HTMLImageElement for a painted stage backdrop (e.g. 'dojo_glade'), or null.
 */
export function getStageImage(mapId = 'dojo_glade') {
  const key = mapId || 'dojo_glade';
  const img = _stages.get(key) || null;
  return isImageReady(img) ? img : null;
}

/**
 * Builds and caches an offscreen tinted canvas for a rig's sprite part.
 * ZERO per-frame shadowBlur — designed for locked 60fps desktop + mobile rendering.
 *
 * Supported preset colors:
 *   - 'white' / '#ffffff' / 'hit'          -> crisp luminous white hit-flash
 *   - 'cyan' / 'jett' / '#38bdf8'          -> luminous Valorant Jett Dash cyan afterimage
 *   - 'dismiss' / 'ghost' / 'reyna'        -> Youssef Sharara Reyna Dismiss cyan-violet ghost
 *   - 'dismiss_rim'                        -> crisp luminous cyan-violet ghost rim stamp
 *   - any CSS color string                 -> clean source-atop tint wash
 */
export function getTintedPart(rig, partKey, color = 'white') {
  if (!rig || !rig.images) return null;
  const img = rig.images[partKey];
  if (!isImageReady(img)) return null;

  const normColor = String(color || 'white').toLowerCase();
  const cacheKey = `${partKey}::${normColor}`;
  if (rig.tintCache && rig.tintCache.has(cacheKey)) {
    return rig.tintCache.get(cacheKey);
  }

  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return img;
  }

  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (w <= 0 || h <= 0) return img;

  try {
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (!octx) return img;

    octx.drawImage(img, 0, 0, w, h);
    octx.globalCompositeOperation = 'source-atop';

    if (normColor === 'white' || normColor === '#ffffff' || normColor === '#fff' || normColor === 'hit') {
      octx.fillStyle = 'rgba(255, 255, 255, 0.90)';
      octx.fillRect(0, 0, w, h);
    } else if (normColor === 'cyan' || normColor === 'jett' || normColor === '#38bdf8' || normColor === '#2eeaff') {
      // Exact Valorant Jett aerodynamic cyan silhouette wash from sherif-viewer
      octx.fillStyle = 'rgba(46, 234, 255, 0.78)';
      octx.fillRect(0, 0, w, h);

      const grad = octx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(220, 253, 255, 0.40)');
      grad.addColorStop(0.55, 'rgba(64, 224, 255, 0.16)');
      grad.addColorStop(1, 'rgba(14, 152, 200, 0.28)');
      octx.fillStyle = grad;
      octx.fillRect(0, 0, w, h);
    } else if (normColor === 'dismiss' || normColor === 'ghost' || normColor === 'reyna') {
      // Youssef Sharara Reyna Dismiss semi-invisible cyan-violet spectral wash
      const grad = octx.createLinearGradient(0, 0, w * 0.25, h);
      grad.addColorStop(0, 'rgba(103, 232, 249, 0.78)');
      grad.addColorStop(0.45, 'rgba(168, 85, 247, 0.80)');
      grad.addColorStop(1, 'rgba(91, 33, 182, 0.86)');
      octx.fillStyle = grad;
      octx.fillRect(0, 0, w, h);

      const sheen = octx.createLinearGradient(0, 0, 0, h);
      sheen.addColorStop(0, 'rgba(236, 254, 255, 0.34)');
      sheen.addColorStop(0.5, 'rgba(192, 132, 252, 0.12)');
      sheen.addColorStop(1, 'rgba(56, 189, 248, 0.22)');
      octx.fillStyle = sheen;
      octx.fillRect(0, 0, w, h);
    } else if (normColor === 'dismiss_rim') {
      // Bright solid cyan-lavender silhouette for fast 2-pass spectral rim glow (no shadowBlur)
      const rimGrad = octx.createLinearGradient(0, 0, 0, h);
      rimGrad.addColorStop(0, '#67e8f9');
      rimGrad.addColorStop(0.5, '#c084fc');
      rimGrad.addColorStop(1, '#38bdf8');
      octx.fillStyle = rimGrad;
      octx.fillRect(0, 0, w, h);
    } else if (normColor === 'gold' || normColor === 'hourglass') {
      octx.fillStyle = 'rgba(250, 204, 21, 0.62)';
      octx.fillRect(0, 0, w, h);
    } else {
      octx.globalAlpha = 0.78;
      octx.fillStyle = color;
      octx.fillRect(0, 0, w, h);
      octx.globalAlpha = 1;
    }

    octx.globalCompositeOperation = 'source-over';
    if (rig.tintCache) {
      rig.tintCache.set(cacheKey, off);
    }
    return off;
  } catch {
    return img;
  }
}
