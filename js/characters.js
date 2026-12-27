/**
 * Friend Fighters — Playable Roster, Tunable Stats Schema, and Persistence
 *
 * Each character has:
 * - Top-level metadata: id, name, shortName, tagline, role, basicType, basicName,
 *   basicDesc, sigType, sigName, sigDesc
 * - visual: colors, outfit, hair/facial features, body proportions, and portrait path
 * - stats: ALL tunable numeric parameters (iterated cleanly by Balance Lab via STAT_FIELDS)
 */

const STORAGE_KEY = 'friend_fighters_roster_v1';

export const STAT_FIELDS = [
  // Movement & Size
  { key: 'maxHp', label: 'Max HP', category: 'Movement & Size', min: 50, max: 250, step: 5, unit: 'HP' },
  { key: 'height', label: 'Height', category: 'Movement & Size', min: 60, max: 130, step: 2, unit: 'px' },
  { key: 'width', label: 'Width', category: 'Movement & Size', min: 34, max: 76, step: 2, unit: 'px' },
  { key: 'moveSpeed', label: 'Move Speed', category: 'Movement & Size', min: 180, max: 550, step: 5, unit: 'px/s' },
  { key: 'jumpVelocity', label: 'Jump Velocity', category: 'Movement & Size', min: 450, max: 900, step: 10, unit: 'px/s' },
  { key: 'weight', label: 'Weight', category: 'Movement & Size', min: 0.6, max: 2.0, step: 0.05, unit: 'x' },

  // Basic Attack
  { key: 'basicDamage', label: 'Basic Damage', category: 'Basic Attack', min: 0.5, max: 40, step: 0.5, unit: 'dmg' },
  { key: 'basicMinDamage', label: 'Basic Min Damage', category: 'Basic Attack', min: 0.5, max: 25, step: 0.5, unit: 'dmg' },
  { key: 'basicMaxDamage', label: 'Basic Max Damage', category: 'Basic Attack', min: 4, max: 50, step: 1, unit: 'dmg' },
  { key: 'basicCooldown', label: 'Basic Cooldown', category: 'Basic Attack', min: 0.05, max: 1.5, step: 0.01, unit: 's' },
  { key: 'basicRange', label: 'Basic Range', category: 'Basic Attack', min: 30, max: 1600, step: 5, unit: 'px' },
  { key: 'basicKnockback', label: 'Basic Knockback', category: 'Basic Attack', min: 0, max: 800, step: 10, unit: 'px/s' },
  { key: 'basicProjectileSpeed', label: 'Projectile Speed', category: 'Basic Attack', min: 200, max: 1400, step: 20, unit: 'px/s' },
  { key: 'basicMaxProjectileSpeed', label: 'Max Projectile Speed', category: 'Basic Attack', min: 400, max: 1600, step: 20, unit: 'px/s' },
  { key: 'basicChargeTime', label: 'Max Charge Time', category: 'Basic Attack', min: 0.2, max: 3.0, step: 0.1, unit: 's' },
  { key: 'basicAmmo', label: 'Magazine Size', category: 'Basic Attack', min: 3, max: 30, step: 1, unit: 'shots' },
  { key: 'basicReloadTime', label: 'Reload / Cooldown', category: 'Basic Attack', min: 0.2, max: 4.0, step: 0.1, unit: 's' },
  { key: 'basicHoldMaxTime', label: 'Max Hold Time', category: 'Basic Attack', min: 0.5, max: 8.0, step: 0.2, unit: 's' },

  // Signature Ability
  { key: 'sigCooldown', label: 'Signature Cooldown', category: 'Signature Ability', min: 1.5, max: 16.0, step: 0.5, unit: 's' },
  { key: 'sigDamage', label: 'Signature Damage', category: 'Signature Ability', min: 0, max: 55, step: 1, unit: 'dmg' },
  { key: 'sigSpeed', label: 'Signature Speed', category: 'Signature Ability', min: 250, max: 1500, step: 20, unit: 'px/s' },
  { key: 'sigDuration', label: 'Signature Duration', category: 'Signature Ability', min: 0.1, max: 6.0, step: 0.02, unit: 's' },
  { key: 'sigRadius', label: 'Signature Radius', category: 'Signature Ability', min: 50, max: 300, step: 5, unit: 'px' },
  { key: 'sigJumpVel', label: 'Signature Jump Vel', category: 'Signature Ability', min: 400, max: 1100, step: 10, unit: 'px/s' },
  { key: 'sigDelay', label: 'Signature Windup', category: 'Signature Ability', min: 0.1, max: 1.5, step: 0.05, unit: 's' },
  { key: 'sigKnockback', label: 'Signature Knockback', category: 'Signature Ability', min: 0, max: 1000, step: 20, unit: 'px/s' },
  { key: 'sigStunDuration', label: 'Stun Duration', category: 'Signature Ability', min: 0.2, max: 5.0, step: 0.1, unit: 's' },
  { key: 'sigSlowFactor', label: 'Slow Speed Factor', category: 'Signature Ability', min: 0.02, max: 0.8, step: 0.01, unit: 'x' },
  { key: 'sigRange', label: 'Signature Range', category: 'Signature Ability', min: 120, max: 800, step: 10, unit: 'px' },
  { key: 'sigSpeedBoost', label: 'Speed Boost Mult', category: 'Signature Ability', min: 1.0, max: 2.0, step: 0.05, unit: 'x' },
];

export const DEFAULT_CHARACTERS = [
  {
    id: 'sherif',
    name: 'Sherif',
    shortName: 'Sherif',
    tagline: 'Blink-fast rushdown menace with a crooked smirk.',
    role: 'Speedster',
    basicType: 'melee_rapid',
    basicName: 'Rapid Punches',
    basicDesc: 'Blistering flurry of quick floating-fist jabs with ultra-low recovery.',
    sigType: 'jett_dash',
    sigName: 'Jett Dash',
    sigDesc: 'Instant wind-burst dash in your movement direction to dodge or close distance.',
    visual: {
      skinTone: '#d9a47c',
      hairColor: '#1e1918',
      accentColor: '#38bdf8',
      secondaryColor: '#94a3b8',
      outfit: 'white_tee_grey_hoodie',
      outfitLabel: 'White tee with draped grey hoodie',
      hairStyle: 'fluffy_dark_curly',
      facialHair: 'none',
      accessories: ['draped_hoodie'],
      bodyType: 'compact',
      faceShape: 'smirk',
      portrait: 'assets/portraits/sherif.jpg',
      lookSummary: 'Fluffy dark curly hair, silly crooked smirk, no facial hair, white tee + draped grey hoodie.',
    },
    stats: {
      maxHp: 95,
      height: 76,
      width: 42,
      moveSpeed: 410,
      jumpVelocity: 690,
      weight: 0.85,
      basicDamage: 5,
      basicCooldown: 0.16,
      basicRange: 54,
      basicKnockback: 110,
      sigCooldown: 4.5,
      sigSpeed: 1050,
      sigDuration: 0.22,
      sigDamage: 0,
    },
  },
  {
    id: 'hasan',
    name: 'Hasan',
    shortName: 'Hasan',
    tagline: 'North London striker with thunderous volleys and slide tackles.',
    role: 'All-Rounder',
    basicType: 'soccer_charge',
    basicName: 'Soccer Kick',
    basicDesc: 'Tap for a quick pass or hold to charge a blazing top-bins soccer ball.',
    sigType: 'slide_kick',
    sigName: 'Slide Kick',
    sigDesc: 'Low-profile lunging slide tackle that sweeps opponents off their feet.',
    visual: {
      skinTone: '#d89f78',
      hairColor: '#7c2d12',
      accentColor: '#ef4444',
      secondaryColor: '#ffffff',
      outfit: 'arsenal_jersey',
      outfitLabel: 'Red Arsenal jersey',
      hairStyle: 'long_auburn_curly',
      facialHair: 'mustache_goatee',
      accessories: [],
      bodyType: 'balanced',
      faceShape: 'balanced',
      portrait: 'assets/portraits/hasan.jpg',
      lookSummary: 'Very long high-volume auburn curly hair to bottom of neck, mustache & goatee, red Arsenal jersey.',
    },
    stats: {
      maxHp: 105,
      height: 88,
      width: 46,
      moveSpeed: 330,
      jumpVelocity: 650,
      weight: 1.0,
      basicDamage: 4,
      basicMaxDamage: 20,
      basicCooldown: 0.24,
      basicProjectileSpeed: 460,
      basicMaxProjectileSpeed: 980,
      basicChargeTime: 1.0,
      sigCooldown: 5.5,
      sigDamage: 16,
      sigSpeed: 760,
      sigDuration: 0.34,
      sigKnockback: 540,
    },
  },
  {
    id: 'ahmad',
    name: 'Ahmad',
    shortName: 'Ahmad',
    tagline: 'Unstoppable heavyweight powerhouse who shakes the arena.',
    role: 'Heavy Bruiser',
    basicType: 'melee_heavy',
    basicName: 'Gorilla Punch',
    basicDesc: 'Massive windup haymaker that deals heavy damage and sends foes flying.',
    sigType: 'ground_pound',
    sigName: 'Ground Pound',
    sigDesc: 'Leaps skyward and slams the ground for a huge seismic shockwave.',
    visual: {
      skinTone: '#c58b60',
      hairColor: '#1b1716',
      accentColor: '#d97706',
      secondaryColor: '#1f2937',
      outfit: 'plaid_over_dark_tee',
      outfitLabel: 'Open plaid shirt over dark tee',
      hairStyle: 'short_buzz',
      facialHair: 'none',
      accessories: ['open_plaid'],
      bodyType: 'muscular',
      faceShape: 'sharp_jaw',
      portrait: 'assets/portraits/ahmad.jpg',
      lookSummary: 'Short dark buzz cut, sharp jawline, warm tanned skin, open plaid shirt over dark tee.',
    },
    stats: {
      maxHp: 130,
      height: 102,
      width: 58,
      moveSpeed: 265,
      jumpVelocity: 600,
      weight: 1.35,
      basicDamage: 16,
      basicCooldown: 0.58,
      basicRange: 64,
      basicKnockback: 460,
      sigCooldown: 7.0,
      sigDamage: 28,
      sigRadius: 155,
      sigJumpVel: 760,
      sigKnockback: 620,
    },
  },
  {
    id: 'yousof',
    name: 'Yousof',
    shortName: 'Yousof',
    tagline: 'Black-belt striker with crisp kicks and aquatic cannonballs.',
    role: 'Martial Artist',
    basicType: 'melee_kick',
    basicName: 'Taekwondo Kick',
    basicDesc: 'Extended high-reach snapping roundhouse kick with crisp knockback.',
    sigType: 'water_polo',
    sigName: 'Water Polo Shot',
    sigDesc: 'Vaults into the air, hovers briefly, and hurls a stunning high-speed water polo ball.',
    visual: {
      skinTone: '#cfa074',
      hairColor: '#4b2e1e',
      accentColor: '#0ea5e9',
      secondaryColor: '#111827',
      outfit: 'taekwondo_dobok',
      outfitLabel: 'White Taekwondo dobok with black belt',
      hairStyle: 'straight_fringed_brown',
      facialHair: 'none',
      accessories: ['black_belt'],
      bodyType: 'balanced',
      faceShape: 'sharp_smile',
      portrait: 'assets/portraits/yousof.jpg',
      lookSummary: 'Straight fringed brown hair, no facial hair, sharp features & nose, big smile, tan skin, white Taekwondo dobok with black belt.',
    },
    stats: {
      maxHp: 105,
      height: 88,
      width: 46,
      moveSpeed: 330,
      jumpVelocity: 650,
      weight: 1.0,
      basicDamage: 10,
      basicCooldown: 0.28,
      basicRange: 82,
      basicKnockback: 280,
      sigCooldown: 6.5,
      sigDamage: 22,
      sigJumpVel: 820,
      sigDelay: 0.45,
      sigSpeed: 960,
      sigStunDuration: 1.0,
    },
  },
  {
    id: 'amr',
    name: 'Amr',
    shortName: 'Amr',
    tagline: 'High-flying rim wrecker with long reach and smooth footwork.',
    role: 'Aerial Striker',
    basicType: 'melee_rapid',
    basicName: 'Long Quick Punches',
    basicDesc: 'Long-armed quick boxing combinations that control mid-range space.',
    sigType: 'basketball_dunk',
    sigName: 'Slam Dunk',
    sigDesc: 'Soars into a thunderous rim-rattling dunk that detonates on landing.',
    visual: {
      skinTone: '#f0cdb2',
      hairColor: '#8d5b3c',
      accentColor: '#eab308',
      secondaryColor: '#111827',
      outfit: 'egypt_jersey',
      outfitLabel: 'Black-and-gold Egypt jersey',
      hairStyle: 'medium_light_brown_curly',
      facialHair: 'mustache_goatee',
      accessories: [],
      bodyType: 'tall_lean',
      faceShape: 'elongated',
      portrait: 'assets/portraits/amr.jpg',
      lookSummary: 'Slightly longer face, very light skin tone, medium-length light brown curly hair, light brown mustache & goatee, black-and-gold Egypt jersey.',
    },
    stats: {
      maxHp: 112,
      height: 102,
      width: 48,
      moveSpeed: 368,
      jumpVelocity: 700,
      weight: 1.08,
      basicDamage: 7,
      basicCooldown: 0.21,
      basicRange: 66,
      basicKnockback: 180,
      sigCooldown: 6.5,
      sigDamage: 26,
      sigJumpVel: 830,
      sigRadius: 105,
      sigKnockback: 560,
    },
  },
  {
    id: 'youssef_kadieb',
    name: 'Youssef Kadieb',
    shortName: 'Kadieb',
    tagline: 'Towering sharpshooter armed with camera flashes and sticky traps.',
    role: 'Zoner',
    basicType: 'gun_mag',
    basicName: 'Camera Flash Shot',
    basicDesc: 'Rapid-fire 10-shot camera flash bursts with a snappy reload.',
    sigType: 'syrup_grenade',
    sigName: 'Maple Syrup Grenade',
    sigDesc: 'Lobs a sticky maple syrup grenade that leaves a super-slowing puddle.',
    visual: {
      skinTone: '#c99368',
      hairColor: '#161618',
      accentColor: '#f59e0b',
      secondaryColor: '#374151',
      outfit: 'dark_grey_tee',
      outfitLabel: 'Dark grey tee',
      hairStyle: 'medium_short_curly_black',
      facialHair: 'thin_beard_mustache',
      accessories: ['mole_left'],
      bodyType: 'tall_slender',
      faceShape: 'elongated',
      portrait: 'assets/portraits/youssef_kadieb.jpg',
      lookSummary: 'Medium-short curly black hair, thin beard & mustache, slightly elongated face, tanned skin, mole on left cheek, dark grey tee.',
    },
    stats: {
      maxHp: 105,
      height: 110,
      width: 46,
      moveSpeed: 330,
      jumpVelocity: 640,
      weight: 1.0,
      basicDamage: 3.5,
      basicCooldown: 0.13,
      basicProjectileSpeed: 920,
      basicAmmo: 10,
      basicReloadTime: 0.5,
      sigCooldown: 7.0,
      sigDamage: 8,
      sigRadius: 135,
      sigDuration: 2.0,
      sigSlowFactor: 0.05,
      sigSpeed: 540,
    },
  },
  {
    id: 'yousef_helal',
    name: 'Yousef Helal',
    shortName: 'Helal',
    tagline: 'Time-bending tycoon raining bills and freezing rivals in place.',
    role: 'Controller',
    basicType: 'money_mag',
    basicName: 'Cash Blaster',
    basicDesc: 'Sprays crisp high-velocity dollar bills from a 10-round cash mag.',
    sigType: 'hourglass_stun',
    sigName: 'Hourglass Stun',
    sigDesc: 'Conjures a golden hourglass wave that freezes opponents in time.',
    visual: {
      skinTone: '#a97149',
      hairColor: '#141416',
      accentColor: '#10b981',
      secondaryColor: '#f8fafc',
      outfit: 'white_thobe_turban',
      outfitLabel: 'White Arab thobe & Yemeni turban',
      hairStyle: 'curly_under_turban',
      facialHair: 'full_beard_mustache',
      accessories: ['yemeni_turban'],
      bodyType: 'balanced',
      faceShape: 'balanced',
      portrait: 'assets/portraits/yousef_helal.jpg',
      lookSummary: 'Long full beard & mustache, darker tanned skin, medium black curly hair under Yemeni turban, white Arab thobe.',
    },
    stats: {
      maxHp: 105,
      height: 88,
      width: 46,
      moveSpeed: 330,
      jumpVelocity: 650,
      weight: 1.0,
      basicDamage: 3.5,
      basicCooldown: 0.13,
      basicProjectileSpeed: 900,
      basicAmmo: 10,
      basicReloadTime: 0.5,
      sigCooldown: 8.5,
      sigDamage: 5,
      sigStunDuration: 2.5,
      sigRange: 480,
    },
  },
  {
    id: 'youssef_sharara',
    name: 'Youssef Sharara',
    shortName: 'Sharara',
    tagline: 'Crushing keyboard brawler who vanishes with a tap of his glasses.',
    role: 'Heavy Trickster',
    basicType: 'melee_keyboard',
    basicName: 'Keyboard Smash',
    basicDesc: 'Devastating mechanical-keyboard slam with keycaps flying everywhere.',
    sigType: 'reyna_dismiss',
    sigName: 'Glasses Tap (Dismiss)',
    sigDesc: 'Taps his glasses to turn intangible and swift for 3 seconds.',
    visual: {
      skinTone: '#e8bfa0',
      hairColor: '#231d1a',
      accentColor: '#a855f7',
      secondaryColor: '#5c3a21',
      outfit: 'brown_jacket_white_tee',
      outfitLabel: 'Dark brown jacket over white tee',
      hairStyle: 'medium_dark_curly',
      facialHair: 'none',
      accessories: ['glasses', 'mole_right'],
      bodyType: 'rounder',
      faceShape: 'round',
      portrait: 'assets/portraits/youssef_sharara.jpg',
      lookSummary: 'Medium-length curly dark hair, lighter skin, rounder face & body, no facial hair, glasses, mole on right side of face, dark brown jacket over white tee.',
    },
    stats: {
      maxHp: 125,
      height: 102,
      width: 56,
      moveSpeed: 265,
      jumpVelocity: 600,
      weight: 1.3,
      basicDamage: 18,
      basicCooldown: 0.58,
      basicRange: 64,
      basicKnockback: 470,
      sigCooldown: 8.0,
      sigDuration: 3.0,
      sigSpeedBoost: 1.15,
    },
  },
  {
    id: 'ayah',
    name: 'Ayah',
    shortName: 'Ayah',
    tagline: 'Relentless fast-talker who overwhelms and hypnotizes her foes.',
    role: 'Disruptor',
    basicType: 'chatter_hold',
    basicName: 'Non-Stop Chatter',
    basicDesc: 'Hold to unleash sonic chatter waves — strongest up close, tapering with range.',
    sigType: 'hypnosis',
    sigName: 'Hypnosis',
    sigDesc: 'Projects hypnotic spiral rings that lock enemies into a snail-pace trance.',
    visual: {
      skinTone: '#deb08e',
      hairColor: '#1f1b1a',
      accentColor: '#ec4899',
      secondaryColor: '#f8fafc',
      outfit: 'white_hijab_dusty_pink',
      outfitLabel: 'White hijab, dusty-pink top under dark jacket',
      hairStyle: 'hijab_white',
      facialHair: 'none',
      accessories: ['white_hijab', 'thick_eyebrows'],
      bodyType: 'slim',
      faceShape: 'sharp',
      portrait: 'assets/portraits/ayah.jpg',
      lookSummary: 'White hijab, sharp face shape, thick eyebrows, dusty-pink top under dark jacket.',
    },
    stats: {
      maxHp: 100,
      height: 88,
      width: 44,
      moveSpeed: 375,
      jumpVelocity: 665,
      weight: 0.92,
      basicDamage: 14,
      basicMinDamage: 4,
      basicCooldown: 0.16,
      basicRange: 115,
      basicHoldMaxTime: 3.0,
      basicReloadTime: 1.0,
      sigCooldown: 8.0,
      sigDamage: 4,
      sigDuration: 3.0,
      sigSlowFactor: 0.05,
      sigRange: 380,
    },
  },
  {
    id: 'mariam',
    name: 'Mariam',
    shortName: 'Mariam',
    tagline: 'Cosmic beam sniper wielding neutron jets and stardust blasts.',
    role: 'Cosmic Zoner',
    basicType: 'eye_laser',
    basicName: 'Neutron Star Jet',
    basicDesc: 'Hold to fire a continuous full-arena twin cosmic beam until overheating.',
    sigType: 'star_grenade',
    sigName: 'Stardust Grenade',
    sigDesc: 'Tosses a glowing nebula bomb that explodes in a huge stunning nova.',
    visual: {
      skinTone: '#cb956d',
      hairColor: '#1d1614',
      accentColor: '#818cf8',
      secondaryColor: '#f5efe6',
      outfit: 'cream_knit_sweater',
      outfitLabel: 'Cream knit sweater',
      hairStyle: 'long_dark_curls',
      facialHair: 'none',
      accessories: [],
      bodyType: 'slim',
      faceShape: 'round',
      portrait: 'assets/portraits/mariam.jpg',
      lookSummary: 'Long dark curls, tanned skin tone, round face, cream knit sweater.',
    },
    stats: {
      maxHp: 100,
      height: 88,
      width: 44,
      moveSpeed: 330,
      jumpVelocity: 650,
      weight: 0.94,
      basicDamage: 2.2,
      basicCooldown: 0.12,
      basicRange: 1400,
      basicHoldMaxTime: 5.0,
      basicReloadTime: 1.6,
      sigCooldown: 8.0,
      sigDamage: 20,
      sigRadius: 185,
      sigStunDuration: 1.4,
      sigSpeed: 560,
      sigKnockback: 420,
    },
  },
];

/**
 * Returns a fresh deep clone of DEFAULT_CHARACTERS.
 */
export function cloneDefaultRoster() {
  if (typeof structuredClone === 'function') {
    return structuredClone(DEFAULT_CHARACTERS);
  }
  return JSON.parse(JSON.stringify(DEFAULT_CHARACTERS));
}

/**
 * Loads the roster from localStorage, merging saved numeric stat overrides
 * onto fresh defaults so schema and visual updates remain intact.
 */
export function loadRoster() {
  const roster = cloneDefaultRoster();
  try {
    if (typeof localStorage === 'undefined') {
      return roster;
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return roster;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return roster;
    }

    // Support both map format ({ [id]: stats }) and legacy array format ([{ id, stats }])
    const overridesById = Array.isArray(parsed)
      ? Object.fromEntries(parsed.filter((c) => c && c.id && c.stats).map((c) => [c.id, c.stats]))
      : parsed;

    for (const char of roster) {
      const savedStats = overridesById[char.id];
      if (!savedStats || typeof savedStats !== 'object') continue;
      for (const key of Object.keys(char.stats)) {
        const val = savedStats[key];
        if (typeof val === 'number' && Number.isFinite(val)) {
          char.stats[key] = val;
        }
      }
    }
  } catch {
    // Ignore storage read/parse errors and fall back to defaults
  }
  return roster;
}

/**
 * Persists the roster's tunable stats to localStorage.
 */
export function saveRoster(roster) {
  try {
    if (typeof localStorage === 'undefined' || !Array.isArray(roster)) {
      return false;
    }
    const payload = {};
    for (const char of roster) {
      if (char && char.id && char.stats && typeof char.stats === 'object') {
        payload[char.id] = { ...char.stats };
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears saved stat overrides and returns a fresh default roster.
 */
export function resetRoster() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage removal errors
  }
  return cloneDefaultRoster();
}

/**
 * Finds a character in the given roster by id, falling back to the first entry if not found.
 */
export function getCharacterById(roster, id) {
  if (!Array.isArray(roster) || roster.length === 0) {
    return null;
  }
  return roster.find((char) => char.id === id) || roster[0];
}
