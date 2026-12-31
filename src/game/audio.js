import { clamp } from './noise.js';

/**
 * Pure Web Audio API procedural soundscape:
 * - Ambient high-altitude mountain wind bed
 * - Velocity-scaled wind rush
 * - Tire-on-gravel / scree / wooden-bridge rolling noise
 * - Subtle freehub buzz while coasting fast
 * - Suspension landing thuds, hop pop, checkpoint chime, crash impact
 */
export function createAudioEngine(initialMuted = false) {
  let ctx = null;
  let masterGain = null;
  let gravelGain = null;
  let gravelFilter = null;
  let windGain = null;
  let windFilter = null;
  let ambientGain = null;
  let hubTimer = 0;
  let muted = initialMuted;
  let initialized = false;

  function createNoiseBuffer(audioCtx, seconds = 2.5) {
    const sampleRate = audioCtx.sampleRate;
    const len = Math.floor(sampleRate * seconds);
    const buffer = audioCtx.createBuffer(1, len, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Slightly warm pink-ish blend
      last = (last + 0.06 * white) / 1.06;
      data[i] = last * 2.6 + white * 0.25;
    }
    return buffer;
  }

  function init() {
    if (initialized) {
      if (ctx && ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = muted ? 0 : 0.72;
    masterGain.connect(ctx.destination);

    const noiseBuf = createNoiseBuffer(ctx, 3.0);

    // 1. Ambient summit wind bed
    const ambSrc = ctx.createBufferSource();
    ambSrc.buffer = noiseBuf;
    ambSrc.loop = true;
    const ambFilter = ctx.createBiquadFilter();
    ambFilter.type = 'bandpass';
    ambFilter.frequency.value = 260;
    ambFilter.Q.value = 0.85;
    ambientGain = ctx.createGain();
    ambientGain.gain.value = 0.08;
    ambSrc.connect(ambFilter).connect(ambientGain).connect(masterGain);
    ambSrc.start();

    // 2. Speed-scaled wind rush past helmet
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 420;
    windFilter.Q.value = 0.65;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(windGain).connect(masterGain);
    windSrc.start();

    // 3. Tire-on-gravel / wood rolling texture
    const gravelSrc = ctx.createBufferSource();
    gravelSrc.buffer = noiseBuf;
    gravelSrc.loop = true;
    gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'bandpass';
    gravelFilter.frequency.value = 850;
    gravelFilter.Q.value = 1.1;
    gravelGain = ctx.createGain();
    gravelGain.gain.value = 0;
    gravelSrc.connect(gravelFilter).connect(gravelGain).connect(masterGain);
    gravelSrc.start();

    initialized = true;
  }

  function playHubClick(speedNorm) {
    if (!ctx || muted || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1650 + speedNorm * 650, now);
    osc.frequency.exponentialRampToValueAtTime(540, now + 0.012);
    g.gain.setValueAtTime(0.018 * clamp(speedNorm, 0.2, 1), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.014);
    osc.connect(g).connect(masterGain);
    osc.start(now);
    osc.stop(now + 0.016);
  }

  return {
    unlock() {
      init();
    },

    setMuted(nextMuted) {
      muted = nextMuted;
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.04);
      }
      return muted;
    },

    isMuted() {
      return muted;
    },

    update(state, time, dt) {
      if (!initialized || !ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const speedNorm = clamp(state.speed / 36.0, 0, 1);

      // Gentle ambient ridge wind modulation (louder up high at summit!)
      const altFactor = clamp(1 - state.dropMeters / 260, 0.35, 1.0);
      const ambTarget = (0.055 + 0.045 * Math.sin(time * 0.42)) * (0.65 + altFactor * 0.45);
      ambientGain.gain.setTargetAtTime(ambTarget, now, 0.15);

      // Helmet wind rush scales dynamically with velocity
      const windTarget = state.mode === 'racing' ? Math.pow(speedNorm, 1.45) * 0.34 : 0.0;
      windGain.gain.setTargetAtTime(windTarget, now, 0.08);
      windFilter.frequency.setTargetAtTime(340 + speedNorm * 1450, now, 0.08);

      // Tire rolling gravel vs hollow wooden bridge rumble vs silent in air!
      if (state.mode === 'racing' && state.grounded && state.speed > 1.2) {
        const isWood = state.surfaceType === 'wood';
        const isScree = state.surfaceType === 'scree';
        const gainVal = clamp(speedNorm, 0, 1) * (isWood ? 0.24 : isScree ? 0.32 : 0.2 + state.lateralSlip * 0.02);
        gravelGain.gain.setTargetAtTime(gainVal, now, 0.05);
        gravelFilter.frequency.setTargetAtTime(
          isWood ? 210 + speedNorm * 180 : isScree ? 1200 + speedNorm * 950 : 720 + speedNorm * 820,
          now,
          0.06
        );
        gravelFilter.Q.value = isWood ? 2.1 : 1.05;
      } else {
        gravelGain.gain.setTargetAtTime(0, now, 0.05);
      }

      // Freehub ratchet clicks when coasting or airborne
      if (state.mode === 'racing' && state.speed > 9 && (state.throttle < 0.1 || !state.grounded)) {
        hubTimer -= dt;
        if (hubTimer <= 0) {
          playHubClick(speedNorm);
          hubTimer = clamp(0.095 - speedNorm * 0.055, 0.028, 0.09);
        }
      }
    },

    playJump(preload = 0) {
      if (!initialized || !ctx || muted) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110, now);
      osc.frequency.exponentialRampToValueAtTime(220 + preload * 80, now + 0.09);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      osc.connect(g).connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.12);
    },

    playLanding(quality = 'normal', impactVy = 6) {
      if (!initialized || !ctx || muted) return;
      const now = ctx.currentTime;
      const strength = clamp(impactVy / 14, 0.25, 1.0);

      // Deep suspension fork thud
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(quality === 'rough' ? 140 : 98, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
      g.gain.setValueAtTime((quality === 'rough' ? 0.36 : 0.24) * strength, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(g).connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.2);

      // Subtle crisp reward tone for stomping a clean slope-matched landing
      if (quality === 'clean') {
        const chime = ctx.createOscillator();
        const cg = ctx.createGain();
        chime.type = 'triangle';
        chime.frequency.setValueAtTime(587.33, now + 0.03);
        chime.frequency.exponentialRampToValueAtTime(880, now + 0.14);
        cg.gain.setValueAtTime(0.07, now + 0.03);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        chime.connect(cg).connect(masterGain);
        chime.start(now + 0.03);
        chime.stop(now + 0.25);
      }
    },

    playCheckpoint() {
      if (!initialized || !ctx || muted) return;
      const now = ctx.currentTime;
      const notes = [440, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        const t = now + idx * 0.075;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.11, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
        osc.connect(g).connect(masterGain);
        osc.start(t);
        osc.stop(t + 0.34);
      });
    },

    playCrash() {
      if (!initialized || !ctx || muted) return;
      const now = ctx.currentTime;
      // Low heavy slam
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.32);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
      osc.connect(lp).connect(g).connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    },

    playFinish() {
      if (!initialized || !ctx || muted) return;
      const now = ctx.currentTime;
      [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        const t = now + i * 0.095;
        osc.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0.13, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
        osc.connect(g).connect(masterGain);
        osc.start(t);
        osc.stop(t + 0.68);
      });
    },
  };
}
