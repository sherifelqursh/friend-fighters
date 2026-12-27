/**
 * Friend Fighters — Zero-Dependency Web Audio API Procedural SFX Synthesizer
 * Optimized for mobile and desktop: lazy AudioContext init, cached noise buffer,
 * per-sound cooldown throttling, and graceful handling of suspended contexts.
 */

let audioCtx = null;
let masterGain = null;
let noiseBuffer = null;
const lastPlayTime = new Map();

function getContext() {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;

  if (!audioCtx) {
    try {
      audioCtx = new AudioCtx();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.32;
      masterGain.connect(audioCtx.destination);
    } catch {
      return null;
    }
  }

  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }

  return audioCtx;
}

function getNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.6);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function playTone(ctx, {
  type = 'sine',
  freqStart = 440,
  freqEnd = 220,
  duration = 0.12,
  gain = 0.35,
  delay = 0,
  expFreq = true,
}) {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freqStart), now);
  if (expFreq && freqEnd > 0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
  } else {
    osc.frequency.linearRampToValueAtTime(Math.max(20, freqEnd), now + duration);
  }

  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.012, duration * 0.2));
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(amp);
  amp.connect(masterGain);
  osc.start(now);
  osc.stop(now + duration + 0.015);
}

function playNoise(ctx, {
  duration = 0.1,
  gain = 0.25,
  filterType = 'bandpass',
  freqStart = 1200,
  freqEnd = 400,
  q = 1.2,
  delay = 0,
}) {
  const now = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(Math.max(40, freqStart), now);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.01, duration * 0.15));
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  src.connect(filter);
  filter.connect(amp);
  amp.connect(masterGain);
  src.start(now);
  src.stop(now + duration + 0.015);
}

const MIN_INTERVAL_MS = {
  punch: 45,
  heavy: 80,
  kick: 60,
  shoot: 45,
  cash: 45,
  laser: 95,
  chatter: 85,
  dash: 90,
  jump: 60,
  slam: 110,
  pop: 60,
  stun: 100,
  dismiss: 120,
  hypnosis: 120,
  explosion: 100,
  ko: 300,
  select: 40,
  reload: 120,
};

const SYNTH = {
  punch(ctx) {
    playTone(ctx, { type: 'triangle', freqStart: 220, freqEnd: 75, duration: 0.09, gain: 0.42 });
    playNoise(ctx, { duration: 0.055, gain: 0.28, filterType: 'bandpass', freqStart: 1400, freqEnd: 500 });
  },

  heavy(ctx) {
    playTone(ctx, { type: 'sawtooth', freqStart: 150, freqEnd: 42, duration: 0.2, gain: 0.48 });
    playTone(ctx, { type: 'sine', freqStart: 110, freqEnd: 35, duration: 0.22, gain: 0.5 });
    playNoise(ctx, { duration: 0.14, gain: 0.38, filterType: 'lowpass', freqStart: 1600, freqEnd: 240 });
  },

  kick(ctx) {
    playNoise(ctx, { duration: 0.08, gain: 0.25, filterType: 'bandpass', freqStart: 2200, freqEnd: 700, q: 1.8 });
    playTone(ctx, { type: 'triangle', freqStart: 290, freqEnd: 85, duration: 0.11, gain: 0.42, delay: 0.015 });
  },

  shoot(ctx) {
    // Camera flash snap + bright electronic click
    playNoise(ctx, { duration: 0.045, gain: 0.3, filterType: 'highpass', freqStart: 2600, freqEnd: 1200 });
    playTone(ctx, { type: 'sine', freqStart: 1250, freqEnd: 520, duration: 0.075, gain: 0.26 });
  },

  cash(ctx) {
    // Crisp paper bill snap + subtle coin/register shimmer
    playNoise(ctx, { duration: 0.055, gain: 0.26, filterType: 'bandpass', freqStart: 3200, freqEnd: 1400, q: 2.0 });
    playTone(ctx, { type: 'triangle', freqStart: 980, freqEnd: 1320, duration: 0.065, gain: 0.2 });
  },

  laser(ctx) {
    // Cosmic neutron star beam pulse
    playTone(ctx, { type: 'sawtooth', freqStart: 540, freqEnd: 680, duration: 0.1, gain: 0.16 });
    playTone(ctx, { type: 'sine', freqStart: 1080, freqEnd: 880, duration: 0.1, gain: 0.14 });
  },

  dash(ctx) {
    // Valorant Jett wind whoosh
    playNoise(ctx, { duration: 0.2, gain: 0.36, filterType: 'bandpass', freqStart: 700, freqEnd: 2800, q: 2.4 });
    playTone(ctx, { type: 'sine', freqStart: 320, freqEnd: 880, duration: 0.16, gain: 0.22 });
  },

  jump(ctx) {
    playTone(ctx, { type: 'sine', freqStart: 210, freqEnd: 520, duration: 0.11, gain: 0.26 });
  },

  slam(ctx) {
    // Heavy seismic thud / rim dunk
    playTone(ctx, { type: 'sine', freqStart: 135, freqEnd: 32, duration: 0.32, gain: 0.6 });
    playTone(ctx, { type: 'triangle', freqStart: 190, freqEnd: 48, duration: 0.24, gain: 0.4 });
    playNoise(ctx, { duration: 0.22, gain: 0.42, filterType: 'lowpass', freqStart: 1100, freqEnd: 160 });
  },

  pop(ctx) {
    // Soccer ball pop / splash burst
    playTone(ctx, { type: 'sine', freqStart: 420, freqEnd: 140, duration: 0.075, gain: 0.36 });
    playNoise(ctx, { duration: 0.06, gain: 0.28, filterType: 'bandpass', freqStart: 1800, freqEnd: 600 });
  },

  stun(ctx) {
    // Hourglass / chime freeze
    playTone(ctx, { type: 'sine', freqStart: 880, freqEnd: 660, duration: 0.18, gain: 0.28 });
    playTone(ctx, { type: 'triangle', freqStart: 1320, freqEnd: 990, duration: 0.22, gain: 0.22, delay: 0.05 });
    playTone(ctx, { type: 'sine', freqStart: 1760, freqEnd: 1320, duration: 0.26, gain: 0.16, delay: 0.1 });
  },

  dismiss(ctx) {
    // Reyna-style spectral phase shift + glasses glint
    playTone(ctx, { type: 'sine', freqStart: 1480, freqEnd: 2200, duration: 0.09, gain: 0.2 });
    playTone(ctx, { type: 'triangle', freqStart: 480, freqEnd: 240, duration: 0.28, gain: 0.28, delay: 0.04 });
    playNoise(ctx, { duration: 0.25, gain: 0.22, filterType: 'bandpass', freqStart: 2400, freqEnd: 600, q: 3.0, delay: 0.02 });
  },

  hypnosis(ctx) {
    // Swirling dual-detuned trance tones
    playTone(ctx, { type: 'sine', freqStart: 460, freqEnd: 620, duration: 0.28, gain: 0.22 });
    playTone(ctx, { type: 'sine', freqStart: 472, freqEnd: 340, duration: 0.32, gain: 0.22, delay: 0.04 });
    playTone(ctx, { type: 'triangle', freqStart: 690, freqEnd: 510, duration: 0.26, gain: 0.16, delay: 0.09 });
  },

  explosion(ctx) {
    // Big stardust / grenade nova
    playTone(ctx, { type: 'sawtooth', freqStart: 160, freqEnd: 28, duration: 0.36, gain: 0.45 });
    playTone(ctx, { type: 'sine', freqStart: 520, freqEnd: 140, duration: 0.24, gain: 0.25 });
    playNoise(ctx, { duration: 0.32, gain: 0.45, filterType: 'lowpass', freqStart: 2200, freqEnd: 180 });
  },

  ko(ctx) {
    // Dramatic arcade KO fanfare hit
    playTone(ctx, { type: 'sawtooth', freqStart: 220, freqEnd: 55, duration: 0.45, gain: 0.45 });
    playNoise(ctx, { duration: 0.3, gain: 0.38, filterType: 'lowpass', freqStart: 1800, freqEnd: 200 });
    playTone(ctx, { type: 'triangle', freqStart: 523.25, freqEnd: 523.25, duration: 0.14, gain: 0.24, delay: 0.12, expFreq: false });
    playTone(ctx, { type: 'triangle', freqStart: 659.25, freqEnd: 659.25, duration: 0.14, gain: 0.24, delay: 0.24, expFreq: false });
    playTone(ctx, { type: 'triangle', freqStart: 783.99, freqEnd: 783.99, duration: 0.3, gain: 0.28, delay: 0.36, expFreq: false });
  },

  select(ctx) {
    playTone(ctx, { type: 'triangle', freqStart: 520, freqEnd: 780, duration: 0.08, gain: 0.24 });
  },

  reload(ctx) {
    playTone(ctx, { type: 'square', freqStart: 360, freqEnd: 480, duration: 0.05, gain: 0.14 });
    playTone(ctx, { type: 'square', freqStart: 520, freqEnd: 720, duration: 0.06, gain: 0.16, delay: 0.07 });
  },

  chatter(ctx) {
    // Playful rapid vocal-like formant blips
    const base = 360 + Math.random() * 240;
    playTone(ctx, { type: 'triangle', freqStart: base, freqEnd: base * 1.32, duration: 0.055, gain: 0.2 });
    playTone(ctx, { type: 'sine', freqStart: base * 1.45, freqEnd: base * 0.95, duration: 0.05, gain: 0.16, delay: 0.04 });
  },
};

export const sfx = {
  enabled: true,

  setMuted(muted) {
    this.enabled = !muted;
    if (masterGain && audioCtx) {
      try {
        masterGain.gain.setValueAtTime(this.enabled ? 0.32 : 0, audioCtx.currentTime);
      } catch {
        // Ignore
      }
    }
  },

  play(name) {
    if (!this.enabled) return;
    const synthFn = SYNTH[name];
    if (!synthFn) return;

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const minInterval = MIN_INTERVAL_MS[name] ?? 40;
    const prev = lastPlayTime.get(name) || 0;
    if (nowMs - prev < minInterval) return;
    lastPlayTime.set(name, nowMs);

    const ctx = getContext();
    if (!ctx) return;
    try {
      synthFn(ctx);
    } catch {
      // Gracefully ignore audio errors
    }
  },
};
