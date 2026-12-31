import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { PHYSICS, PALETTE, STORAGE_KEYS } from './config.js';
import { clamp, angleDiff } from './noise.js';
import { buildSkyAndAtmosphere } from './skyAndAtmosphere.js';
import { buildTrack } from './track.js';
import { createBikeAndRider } from './bikeModel.js';
import { createPhysicsController } from './physics.js';
import { createCameraController } from './cameraController.js';
import { createParticleSystem } from './particles.js';
import { createAudioEngine } from './audio.js';

function formatTime(sec) {
  if (sec == null || !Number.isFinite(sec)) return '--:--.--';
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const whole = Math.floor(rem);
  const hundredths = Math.floor((rem - whole) * 100);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class Game {
  constructor(canvas, ui) {
    this.canvas = canvas;
    this.ui = ui;

    // Load persisted records
    this.bestTime = this._loadNumber(STORAGE_KEYS.BEST_TIME);
    this.bestSplits = this._loadJson(STORAGE_KEYS.BEST_SPLITS) || [];
    const savedMuted = localStorage.getItem(STORAGE_KEYS.MUTED) === '1';

    // Renderer with photorealistic ACES Filmic tone mapping & soft shadows
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Scene & exponential golden-amber atmospheric fog
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(PALETTE.fogColor, PALETTE.fogDensity);

    // Camera
    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.25, 5200);

    // Post-processing (EffectComposer + subtle UnrealBloomPass + OutputPass)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.34, // subtle warm golden bloom strength
      0.58, // spread radius
      0.88  // threshold (sun disc, flares & bright rims glow cleanly)
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Build Track first so sky/clouds center accurately over the alpine ridge
    this.track = buildTrack(this.scene);

    // Sunset atmospheric shader dome + distant peaks + valley cloud sea
    this.sky = buildSkyAndAtmosphere(this.scene, this.renderer, this.track.centerHint);

    // Dramatic low-angle golden directional sunlight casting long shadows across the ridge
    this.sunLight = new THREE.DirectionalLight(PALETTE.sunColor, 3.15);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 260;
    const d = 58;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Twilight violet sky / warm ochre ground bounce hemisphere fill
    this.hemiLight = new THREE.HemisphereLight(0x8e6b92, 0x5c3c28, 0.92);
    this.scene.add(this.hemiLight);

    // Subtle cool twilight rim bounce opposite the low sun for crisp rocky & bike edge readability
    this.rimLight = new THREE.DirectionalLight(0x8990c2, 0.48);
    this.rimLight.position.set(1, 0.55, 1);
    this.scene.add(this.rimLight);

    // Bike & Rider articulated rig
    this.bike = createBikeAndRider();
    this.scene.add(this.bike.root);

    // Audio, particles, camera controller
    this.audio = createAudioEngine(savedMuted);
    this.particles = createParticleSystem(this.scene, 340);
    this.camCtrl = createCameraController(this.camera);

    // Physics controller with synchronized game callbacks
    this.physics = createPhysicsController(this.track, {
      onJump: (preload) => {
        this.audio.playJump(preload);
        this.camCtrl.addShake(0.14);
      },
      onLanding: (quality, impactVy) => {
        this.audio.playLanding(quality, impactVy);
        this.particles.emitLandingBurst(this.physics.state.pos, quality === 'rough' ? 1.45 : 0.95);
        if (quality === 'clean') {
          this.camCtrl.addShake(0.16);
          this._showToast('CLEAN LANDING', 'good', 1.0);
        } else if (quality === 'rough') {
          this.camCtrl.addShake(0.55);
          this._showToast('HARD LANDING', 'warn', 1.05);
        } else {
          this.camCtrl.addShake(clamp(impactVy * 0.025, 0.08, 0.28));
        }
      },
      onCrash: (reason) => {
        this.audio.playCrash();
        this.camCtrl.addShake(0.95);
        this.particles.emitLandingBurst(this.physics.state.pos, 1.8);
        this._flashCrash();
        this._showToast(reason, 'danger', 1.5);
      },
      onRespawn: () => {
        this.camCtrl.snapBehindBike(this.physics.state);
      },
      onCheckpoint: (idx, time) => {
        this.audio.playCheckpoint();
        this._showToast(`SECTOR ${idx + 1}`, 'good', 1.05);
        this._showSplitDelta(idx, time);
      },
      onFinish: (summary) => {
        this.audio.playFinish();
        this._handleFinish(summary);
      },
    });

    // Sync initial visual pose
    this._syncBikeTransform();
    this._updateShadowAnchor();
    this.camCtrl.update(this.physics.state, 0, 0.016);

    // Input state
    this.keys = new Set();
    this._bindEvents();

    // Update UI with persisted state
    this._updateMuteIcons();
    if (this.bestTime != null) {
      this.ui.startBestRow.classList.remove('hidden');
      this.ui.startBestTime.textContent = formatTime(this.bestTime);
    }

    // Loop bookkeeping
    this.running = true;
    this.elapsedRealTime = 0;
    this.accumulator = 0;
    this.lastFrameTs = performance.now();
    this.toastTimeout = null;
    this.splitTimeout = null;
    this._rearWorldPos = new THREE.Vector3();

    this._raf = requestAnimationFrame((ts) => this._loop(ts));
  }

  _loadNumber(key) {
    try {
      const v = localStorage.getItem(key);
      if (v == null) return null;
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : null;
    } catch {
      return null;
    }
  }

  _loadJson(key) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : null;
    } catch {
      return null;
    }
  }

  _bindEvents() {
    this._onKeyDown = (e) => {
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      this.keys.add(code);

      if (code === 'KeyM') {
        this.toggleMute();
      } else if (code === 'KeyR' && this.physics.state.mode === 'racing') {
        this.resetToCheckpoint();
      } else if ((code === 'Enter' || code === 'Space') && this.physics.state.mode === 'start') {
        this.start();
      } else if (code === 'Enter' && this.physics.state.mode === 'finished') {
        this.start();
      }
    };
    this._onKeyUp = (e) => {
      this.keys.delete(e.code);
    };
    this._onResize = () => this.resize();
    this._onBlur = () => this.keys.clear();

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('resize', this._onResize);
    window.addEventListener('blur', this._onBlur);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
    this.particles.resize();
  }

  start() {
    this.audio.unlock();
    this.physics.startRace();
    this.camCtrl.snapBehindBike(this.physics.state);
    this.ui.startOverlay.classList.add('hidden');
    this.ui.finishOverlay.classList.add('hidden');
    this.ui.hud.classList.remove('hidden');
    this.ui.hudHints.classList.remove('dimmed');
    this.ui.hudSplitDelta.classList.add('hidden');
    this.ui.inclinometer.classList.add('hidden');
    this._showToast('DROP IN', 'warn', 0.9);
    // Gently dim control hints after a few seconds of riding
    clearTimeout(this._hintTimer);
    this._hintTimer = setTimeout(() => {
      this.ui.hudHints.classList.add('dimmed');
    }, 5500);
  }

  resetToCheckpoint() {
    this.audio.unlock();
    this.physics.respawnAtCheckpoint();
    this._showToast('RESET', 'warn', 0.65);
  }

  toggleMute() {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    try {
      localStorage.setItem(STORAGE_KEYS.MUTED, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    this._updateMuteIcons();
  }

  _updateMuteIcons() {
    const muted = this.audio.isMuted();
    this.ui.iconAudioOn.classList.toggle('hidden', muted);
    this.ui.iconAudioOff.classList.toggle('hidden', !muted);
  }

  _showToast(text, tone = 'warn', durationSec = 1.0) {
    clearTimeout(this.toastTimeout);
    this.ui.hudToast.textContent = text;
    this.ui.hudToast.className = `hud-toast toast-${tone}`;
    this.toastTimeout = setTimeout(() => {
      this.ui.hudToast.classList.add('hidden');
    }, durationSec * 1000);
  }

  _showSplitDelta(idx, currentSplit) {
    clearTimeout(this.splitTimeout);
    const prevBest = this.bestSplits[idx];
    if (prevBest != null && Number.isFinite(prevBest)) {
      const diff = currentSplit - prevBest;
      const sign = diff <= 0 ? '-' : '+';
      this.ui.hudSplitDelta.textContent = `${sign}${Math.abs(diff).toFixed(2)}s`;
      this.ui.hudSplitDelta.className = `hud-split-delta ${diff <= 0 ? 'delta-good' : 'delta-slow'}`;
      this.splitTimeout = setTimeout(() => {
        this.ui.hudSplitDelta.classList.add('hidden');
      }, 2800);
    }
  }

  _flashCrash() {
    this.ui.crashFlash.style.opacity = '0.9';
    setTimeout(() => {
      this.ui.crashFlash.style.opacity = '0';
    }, 280);
  }

  _handleFinish(summary) {
    const isNewBest = this.bestTime == null || summary.time < this.bestTime;
    if (isNewBest) {
      this.bestTime = summary.time;
      this.bestSplits = summary.splits;
      try {
        localStorage.setItem(STORAGE_KEYS.BEST_TIME, String(this.bestTime));
        localStorage.setItem(STORAGE_KEYS.BEST_SPLITS, JSON.stringify(this.bestSplits));
      } catch {
        // ignore storage failures
      }
      this.ui.startBestRow.classList.remove('hidden');
      this.ui.startBestTime.textContent = formatTime(this.bestTime);
    }

    this.ui.hud.classList.add('hidden');
    this.ui.finishOverlay.classList.remove('hidden');
    this.ui.finishTime.textContent = formatTime(summary.time);
    this.ui.finishBest.textContent = formatTime(this.bestTime);
    this.ui.finishNewBest.classList.toggle('hidden', !isNewBest);
    this.ui.finishTopSpeed.textContent = `${summary.topSpeedKmh} KM/H`;
    this.ui.finishClean.textContent = String(summary.cleanLandings);
    this.ui.finishCrashes.textContent = String(summary.crashes);

    this.ui.finishSplits.innerHTML = summary.splits
      .map((sp, i) => `<div class="split-cell"><span>S${i + 1}</span><strong>${formatTime(sp)}</strong></div>`)
      .join('');
  }

  _readInput() {
    const up = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const down = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const hop = this.keys.has('Space');

    return {
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      steer: (right ? 1 : 0) - (left ? 1 : 0),
      hop,
    };
  }

  _syncBikeTransform() {
    const s = this.physics.state;
    this.bike.root.position.copy(s.pos);
    this.bike.root.rotation.order = 'YXZ';
    this.bike.root.rotation.y = s.yaw;
    this.bike.root.rotation.x = s.pitch;
    this.bike.root.rotation.z = 0;
  }

  _updateShadowAnchor() {
    const p = this.physics.state.pos;
    this.sunLight.target.position.copy(p);
    this.sunLight.position.set(
      p.x + this.sky.sunDir.x * 130,
      p.y + Math.max(0.28, this.sky.sunDir.y) * 130,
      p.z + this.sky.sunDir.z * 130
    );
  }

  _updateHud() {
    const s = this.physics.state;
    if (s.mode !== 'racing' && s.mode !== 'crashed') return;

    const kmh = Math.round(s.speed * 3.6);
    this.ui.hudSpeed.textContent = String(kmh);
    this.ui.hudDrop.textContent = String(s.dropMeters);
    this.ui.hudTimer.textContent = formatTime(s.elapsedTime);

    const cpPassed = Math.max(0, s.currentCheckpoint + 1);
    this.ui.hudCheckpoint.textContent = `${cpPassed} / ${this.track.checkpoints.length}`;
    const progressPct = clamp((s.trackS / this.track.finishS) * 100, 0, 100);
    this.ui.hudProgressFill.style.width = `${progressPct.toFixed(1)}%`;

    // Speed vignette intensifies subtly past 75 km/h
    const vigOpacity = 0.22 + clamp((kmh - 40) / 85, 0, 1) * 0.42;
    this.ui.speedVignette.style.opacity = vigOpacity.toFixed(2);

    // Pre-load hop meter
    if (s.isPreloading && s.preloadAmount > 0.04) {
      this.ui.hopMeterWrap.classList.remove('hidden');
      this.ui.hopMeterFill.style.width = `${(s.preloadAmount * 100).toFixed(0)}%`;
    } else {
      this.ui.hopMeterWrap.classList.add('hidden');
    }

    // Airborne pitch inclinometer comparing live bike pitch vs target landing slope
    if (!s.grounded && s.airTime > 0.14 && s.mode === 'racing') {
      this.ui.inclinometer.classList.remove('hidden');
      const bikeDeg = (-s.pitch * 180) / Math.PI;
      const targetDeg = (-s.targetLandingPitch * 180) / Math.PI;
      const errDeg = Math.abs((angleDiff(s.pitch, s.targetLandingPitch) * 180) / Math.PI);

      this.ui.inclinometerTarget.setAttribute('transform', `translate(100 60) rotate(${targetDeg.toFixed(1)})`);
      this.ui.inclinometerBike.setAttribute('transform', `translate(100 60) rotate(${bikeDeg.toFixed(1)})`);
      const stroke = errDeg <= PHYSICS.LANDING_CLEAN_DEG
        ? '#63d39d'
        : errDeg >= PHYSICS.LANDING_CRASH_DEG
          ? '#e45d38'
          : '#ffbe70';
      this.ui.inclinometerBike.querySelectorAll('line, circle').forEach((el) => {
        if (el.getAttribute('stroke')) el.setAttribute('stroke', stroke);
      });
      this.ui.inclinometerLabel.textContent = errDeg <= PHYSICS.LANDING_CLEAN_DEG ? 'ALIGNED' : s.pitch < s.targetLandingPitch ? 'PULL UP (S)' : 'NOSE DOWN (W)';
      this.ui.inclinometerDeg.textContent = `${Math.round(errDeg)}°`;
    } else {
      this.ui.inclinometer.classList.add('hidden');
    }
  }

  _loop(ts) {
    if (!this.running) return;
    this._raf = requestAnimationFrame((t) => this._loop(t));

    const frameDt = Math.min((ts - this.lastFrameTs) / 1000, PHYSICS.MAX_FRAME_DT);
    this.lastFrameTs = ts;
    this.elapsedRealTime += frameDt;

    const input = this._readInput();
    this.accumulator += frameDt;
    while (this.accumulator >= PHYSICS.FIXED_DT) {
      this.physics.step(input, PHYSICS.FIXED_DT);
      this.accumulator -= PHYSICS.FIXED_DT;
    }

    this._syncBikeTransform();
    this.bike.updateVisuals(this.physics.state, frameDt);
    this._updateShadowAnchor();
    this.camCtrl.update(this.physics.state, this.elapsedRealTime, frameDt);
    this.sky.update(this.elapsedRealTime, this.camera.position);
    this.track.updateFlares(this.elapsedRealTime, this.physics.state.pos);

    this.bike.getRearWheelWorldPos(this._rearWorldPos);
    this.particles.update(frameDt, this.physics.state, this._rearWorldPos, this.track.flares);
    this.audio.update(this.physics.state, this.elapsedRealTime, frameDt);
    this._updateHud();

    this.composer.render();
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this._raf);
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('blur', this._onBlur);
    this.renderer.dispose();
  }
}
