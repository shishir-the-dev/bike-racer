import * as THREE from 'three';
import { PHYSICS } from './config.js';
import { clamp, angleDiff } from './noise.js';

/**
 * Fixed-timestep downhill MTB arcade-sim physics controller.
 */
export function createPhysicsController(track, callbacks = {}) {
  const startSample = track.sampleTrackAtS(track.startS - 6);

  const state = {
    mode: 'start', // 'start' | 'racing' | 'crashed' | 'finished'

    pos: new THREE.Vector3(startSample.x, startSample.baseY + 0.02, startSample.z),
    vel: new THREE.Vector3(0, 0, 0),
    yaw: startSample.yaw, // 0 points along -Z
    pitch: startSample.slopePitch,
    pitchVel: 0,
    visualRoll: 0,

    // Track tracking
    trackIndex: startSample.i0,
    trackS: startSample.s,
    surfaceType: 'dirt',
    lastSlopePitch: startSample.slopePitch,
    targetLandingPitch: startSample.slopePitch,
    grounded: true,
    airTime: 0,
    coyoteTimer: 0,
    airbornePeakHeight: 0,

    // Controls
    throttle: 0,
    brake: 0,
    steerInput: 0,
    hopHeld: false,
    isPreloading: false,
    preloadAmount: 0,
    preloadTime: 0,
    wasHopHeld: false,

    // Derived motion & suspension
    speed: 0,
    wheelSpinSpeed: 0,
    tuckAmount: 0,
    forkCompression: 0,
    forkVel: 0,
    lateralSlip: 0,

    // Race progression & telemetry
    elapsedTime: 0,
    dropMeters: 0,
    topSpeedKmh: 0,
    cleanLandings: 0,
    crashes: 0,
    currentCheckpoint: -1,
    splits: [],
    lastCheckpointPos: new THREE.Vector3(startSample.x, startSample.baseY + 0.1, startSample.z),
    lastCheckpointYaw: startSample.yaw,
    lastCheckpointS: startSample.s,
    lastCheckpointIndex: startSample.i0,

    // Crash tumble ragdoll state
    crashTimer: 0,
    crashReason: '',
    crashSpin: new THREE.Vector3(),
  };

  function placeAtStart() {
    const sp = track.sampleTrackAtS(track.startS - 6);
    state.pos.set(sp.x, sp.baseY + 0.02, sp.z);
    state.vel.set(0, 0, 0);
    state.yaw = sp.yaw;
    state.pitch = sp.slopePitch;
    state.pitchVel = 0;
    state.visualRoll = 0;
    state.trackIndex = sp.i0;
    state.trackS = sp.s;
    state.surfaceType = 'dirt';
    state.grounded = true;
    state.airTime = 0;
    state.coyoteTimer = 0;
    state.speed = 0;
    state.wheelSpinSpeed = 0;
    state.tuckAmount = 0;
    state.forkCompression = 0;
    state.forkVel = 0;
    state.isPreloading = false;
    state.preloadAmount = 0;
    state.preloadTime = 0;
    state.elapsedTime = 0;
    state.dropMeters = 0;
    state.topSpeedKmh = 0;
    state.cleanLandings = 0;
    state.crashes = 0;
    state.currentCheckpoint = -1;
    state.splits = [];
    state.crashTimer = 0;
    state.crashReason = '';
    state.lastCheckpointPos.copy(state.pos);
    state.lastCheckpointYaw = sp.yaw;
    state.lastCheckpointS = sp.s;
    state.lastCheckpointIndex = sp.i0;
    state.lastSlopePitch = sp.slopePitch;
    state.targetLandingPitch = sp.slopePitch;
  }

  function respawnAtCheckpoint() {
    const sp = track.sampleTrackAtS(state.lastCheckpointS);
    state.pos.set(sp.x, (sp.isWoodRamp ? sp.woodY : sp.baseY) + 0.15, sp.z);
    state.vel.set(0, 0, 0);
    state.yaw = sp.yaw;
    state.pitch = sp.slopePitch;
    state.pitchVel = 0;
    state.visualRoll = 0;
    state.trackIndex = sp.i0;
    state.trackS = sp.s;
    state.grounded = true;
    state.airTime = 0;
    state.coyoteTimer = 0;
    state.speed = 0;
    state.wheelSpinSpeed = 0;
    state.forkCompression = 0.08;
    state.forkVel = 0;
    state.isPreloading = false;
    state.preloadAmount = 0;
    state.preloadTime = 0;
    state.crashTimer = 0;
    state.crashReason = '';
    if (state.mode === 'crashed') {
      state.mode = 'racing';
    }
    callbacks.onRespawn?.();
  }

  function triggerCrash(reason) {
    if (state.mode !== 'racing') return;
    state.mode = 'crashed';
    state.crashes += 1;
    state.crashTimer = PHYSICS.CRASH_AUTO_RESET_TIME;
    state.crashReason = reason;
    state.grounded = false;
    // Dramatic tumble impulse
    const forward = new THREE.Vector3(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    state.vel.addScaledVector(forward, Math.max(4, state.speed * 0.35));
    state.vel.y = Math.max(state.vel.y, reason === 'CLIFF EDGE' ? 1.5 : 6.2);
    state.crashSpin.set(
      (Math.random() > 0.5 ? 1 : -1) * (5.2 + Math.random() * 2.5),
      (Math.random() - 0.5) * 4.0,
      (Math.random() > 0.5 ? 1 : -1) * (4.0 + Math.random() * 2.2)
    );
    callbacks.onCrash?.(reason);
  }

  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();

  function step(input, dt) {
    // Update spring-damper suspension fork visuals in all active states
    const forkForce = -PHYSICS.FORK_STIFFNESS * state.forkCompression - PHYSICS.FORK_DAMPING * state.forkVel;
    state.forkVel += forkForce * dt;
    state.forkCompression = clamp(state.forkCompression + state.forkVel * dt, -0.02, PHYSICS.FORK_TRAVEL);

    if (state.mode === 'start') {
      state.wheelSpinSpeed = 0;
      return;
    }

    if (state.mode === 'finished') {
      // Gentle coast-down past finish line
      state.elapsedTime += 0;
      const sample = track.sampleTrackAtWorldXZ(state.pos.x, state.pos.z, state.trackIndex);
      state.trackIndex = sample.index;
      state.pos.y = sample.groundY + 0.01;
      state.vel.multiplyScalar(Math.pow(0.28, dt));
      state.pos.addScaledVector(state.vel, dt);
      state.speed = Math.hypot(state.vel.x, state.vel.z);
      state.wheelSpinSpeed = state.speed;
      state.steerInput *= 0.9;
      state.visualRoll *= 0.9;
      state.pitch += (sample.slopePitch - state.pitch) * Math.min(1, dt * 8);
      return;
    }

    if (state.mode === 'crashed') {
      state.elapsedTime += dt;
      state.crashTimer -= dt;
      state.vel.y -= PHYSICS.GRAVITY * dt;
      state.pos.addScaledVector(state.vel, dt);
      state.pitch += state.crashSpin.x * dt;
      state.yaw += state.crashSpin.y * dt;
      state.visualRoll += state.crashSpin.z * dt;
      state.wheelSpinSpeed *= 0.96;

      // Soft bounce off terrain during ragdoll tumble (unless fallen off cliff)
      const cSample = track.sampleTrackAtWorldXZ(state.pos.x, state.pos.z, state.trackIndex);
      if (state.crashReason !== 'CLIFF EDGE' && cSample.surfaceType !== 'gap' && state.pos.y < cSample.groundY + 0.25) {
        state.pos.y = cSample.groundY + 0.25;
        state.vel.y = Math.abs(state.vel.y) * 0.28;
        state.vel.x *= 0.65;
        state.vel.z *= 0.65;
        state.crashSpin.multiplyScalar(0.75);
      }

      if (state.crashTimer <= 0) {
        respawnAtCheckpoint();
      }
      return;
    }

    // --- Active Racing Step ---
    state.elapsedTime += dt;
    state.throttle = input.throttle;
    state.brake = input.brake;
    state.steerInput = input.steer;
    state.hopHeld = input.hop;

    const sample = track.sampleTrackAtWorldXZ(state.pos.x, state.pos.z, state.trackIndex);
    state.trackIndex = sample.index;
    state.trackS = sample.s;
    state.surfaceType = sample.surfaceType;
    state.lastSlopePitch = sample.slopePitch;

    // Track altitude drop metric
    const dropNow = Math.max(0, Math.round(startSample.baseY - state.pos.y));
    if (dropNow > state.dropMeters) state.dropMeters = dropNow;

    // Check forward lookahead slope pitch for airborne landing inclinometer
    const lookAheadS = state.trackS + clamp(state.speed * 0.32, 6, 18);
    const aheadSample = track.sampleTrackAtS(lookAheadS);
    state.targetLandingPitch = aheadSample.slopePitch;

    // Check off-cliff drop condition
    if (sample.isOffCliff && Math.abs(sample.lat) > sample.halfWidth + PHYSICS.CLIFF_DROP_OFFSET) {
      triggerCrash('CLIFF EDGE');
      return;
    }

    _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
    _right.set(Math.cos(state.yaw), 0, -Math.sin(state.yaw));

    // Decompose horizontal velocity into bike-forward and bike-lateral components
    let vFwd = state.vel.x * _fwd.x + state.vel.z * _fwd.z;
    let vLat = state.vel.x * _right.x + state.vel.z * _right.z;
    state.lateralSlip = Math.abs(vLat);

    // Pre-load / Bunny-Hop logic (works grounded or inside coyote grace window!)
    const canJump = state.grounded || state.coyoteTimer > 0;
    if (state.hopHeld && canJump) {
      state.isPreloading = true;
      state.preloadTime = Math.min(PHYSICS.HOP_PRELOAD_TIME, state.preloadTime + dt);
      state.preloadAmount = state.preloadTime / PHYSICS.HOP_PRELOAD_TIME;
      // Preload compresses suspension visually
      const targetComp = 0.04 + state.preloadAmount * 0.13;
      if (state.forkCompression < targetComp) {
        state.forkCompression += (targetComp - state.forkCompression) * Math.min(1, dt * 18);
      }
    } else if (!state.hopHeld && state.wasHopHeld && state.isPreloading && canJump) {
      // Release bunny-hop!
      const impulse = PHYSICS.HOP_IMPULSE + state.preloadAmount * PHYSICS.HOP_PRELOAD_BONUS;
      state.vel.y = Math.max(state.vel.y, 0) + impulse;
      state.grounded = false;
      state.coyoteTimer = 0;
      state.airTime = 0;
      state.isPreloading = false;
      state.forkVel = -2.2; // rapid fork rebound extension on pop!
      state.pitchVel += 0.95; // natural slight front-wheel pop
      callbacks.onJump?.(state.preloadAmount);
      state.preloadTime = 0;
      state.preloadAmount = 0;
    } else if (!canJump) {
      state.isPreloading = false;
      state.preloadTime = 0;
      state.preloadAmount = 0;
    }
    state.wasHopHeld = state.hopHeld;

    if (state.grounded) {
      state.coyoteTimer = PHYSICS.COYOTE_TIME;
      state.airTime = 0;

      // Steering rate tapers cleanly with speed for stable razor-sharp carving
      const speedRatio = clamp(Math.abs(vFwd) / PHYSICS.BASE_MAX_SPEED, 0, 1);
      const steerRate = PHYSICS.STEER_RATE_LOW + (PHYSICS.STEER_RATE_HIGH - PHYSICS.STEER_RATE_LOW) * speedRatio;
      // Allow steering left/right when moving (or gentle pivot when starting)
      const moveScale = clamp(Math.abs(vFwd) / 4.0, 0.25, 1.0);
      state.yaw += -state.steerInput * steerRate * moveScale * dt;

      // Banked berm natural guiding assist!
      if (Math.abs(sample.bankAngle) > 0.1) {
        const yawErr = angleDiff(sample.yaw, state.yaw);
        state.yaw += yawErr * PHYSICS.BERM_ASSIST_FACTOR * Math.abs(sample.bankAngle) * dt * 2.4;
      }

      // Clamp yaw relative to trail tangent so player doesn't accidentally ride backwards off the ridge
      const yawRel = angleDiff(state.yaw, sample.yaw);
      if (Math.abs(yawRel) > PHYSICS.MAX_HEADING_OFFSET) {
        state.yaw = sample.yaw + Math.sign(yawRel) * PHYSICS.MAX_HEADING_OFFSET;
      }

      // Recompute forward/right basis after steering
      _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      _right.set(Math.cos(state.yaw), 0, -Math.sin(state.yaw));

      // Gravity along the slope pulls the bike aggressively downhill!
      const slopePull = -Math.sin(sample.slopePitch) * PHYSICS.GRAVITY;
      vFwd += slopePull * dt;

      // Throttle / pedaling propulsion
      if (state.throttle > 0) {
        const pedalTaper = clamp(1 - Math.max(0, vFwd - 14) / (PHYSICS.PEDAL_TAPER_SPEED + 4), 0.18, 1.0);
        vFwd += state.throttle * PHYSICS.PEDAL_ACCEL * pedalTaper * dt;
      }

      // High-speed aerodynamic tuck
      const isTucking = vFwd > PHYSICS.TUCK_SPEED_THRESHOLD && state.brake < 0.1 && !state.isPreloading;
      state.tuckAmount += ((isTucking ? 1 : 0) - state.tuckAmount) * Math.min(1, dt * 6);

      // Braking
      if (state.brake > 0) {
        if (vFwd > 0.25) {
          vFwd = Math.max(0, vFwd - state.brake * PHYSICS.BRAKE_DECEL * dt);
        } else {
          // Gentle reverse/stop
          vFwd = Math.max(-2.5, vFwd - state.brake * 3.5 * dt);
        }
      }

      // Rolling resistance + aero drag
      const dragMult = 1 - state.tuckAmount * (1 - PHYSICS.TUCK_DRAG_MULT);
      const surfaceDrag = sample.surfaceType === 'scree' ? 1.55 : sample.surfaceType === 'wood' ? 0.85 : 1.0;
      const decel = (PHYSICS.ROLLING_RESIST * surfaceDrag + PHYSICS.AERO_DRAG * dragMult * Math.abs(vFwd)) * vFwd;
      vFwd -= decel * dt;
      vFwd = clamp(vFwd, -3, PHYSICS.BASE_MAX_SPEED);

      // Lateral grip (berms carve harder, scree slides slightly!)
      let grip = PHYSICS.LATERAL_GRIP_DIRT;
      if (sample.surfaceType === 'berm') grip = PHYSICS.LATERAL_GRIP_BERM;
      else if (sample.surfaceType === 'wood') grip = PHYSICS.LATERAL_GRIP_WOOD;
      else if (sample.surfaceType === 'scree') grip = PHYSICS.LATERAL_GRIP_SCREE;

      // Banked berm pushes rider back cleanly toward trail groove instead of washing out
      if (Math.abs(sample.bankAngle) > 0.08) {
        const bankForce = -Math.sin(sample.bankAngle) * PHYSICS.GRAVITY * 0.48;
        const projRight = sample.right.x * _right.x + sample.right.z * _right.z;
        vLat += bankForce * projRight * dt;
      }

      vLat *= Math.exp(-grip * dt);

      // Reconstruct world XZ velocity
      state.vel.x = _fwd.x * vFwd + _right.x * vLat;
      state.vel.z = _fwd.z * vFwd + _right.z * vLat;

      // Advance position
      state.pos.x += state.vel.x * dt;
      state.pos.z += state.vel.z * dt;

      // Re-sample ground under new XZ to follow terrain smoothly or detect crests/gaps!
      const nextSample = track.sampleTrackAtWorldXZ(state.pos.x, state.pos.z, state.trackIndex);
      const slopeVy = Math.tan(nextSample.slopePitch) * Math.max(0, vFwd);

      // Subtle micro-chatter bump into fork on rough scree / dirt rollers
      if (vFwd > 8 && nextSample.surfaceType !== 'wood' && nextSample.surfaceType !== 'gap') {
        const chatter = Math.sin(state.trackS * 3.1) * Math.cos(state.trackS * 1.47);
        const amp = nextSample.surfaceType === 'scree' ? 0.055 : 0.018;
        if (chatter > 0.72) {
          state.forkVel += amp * vFwd * 0.42;
        }
      }

      // Check if we crested a kicker lip, dropped into a chasm gap, or popped off a roller
      const dropDiff = state.pos.y - nextSample.groundY;
      if (nextSample.surfaceType === 'gap' || (dropDiff > 0.36 && vFwd > 9)) {
        // Launch into the air along the tangent slope!
        state.grounded = false;
        state.airTime = 0;
        // Ensure upward kicker momentum translates cleanly into vertical velocity!
        const launchVy = Math.tan(sample.slopePitch) * Math.max(0, vFwd);
        state.vel.y = Math.max(state.vel.y, launchVy);
        // Subtle boost off wooden kicker lip so gaps always feel clearable and rewarding
        if (sample.surfaceType === 'wood' && sample.slopePitch > 0.04) {
          state.vel.y += 1.65;
        }
      } else {
        // Snap smoothly onto rideable surface
        state.pos.y = nextSample.groundY;
        state.vel.y = slopeVy;
      }

      // Follow terrain pitch smoothly
      state.pitch += (nextSample.slopePitch - state.pitch) * Math.min(1, dt * 16);
      state.pitchVel = 0;

      // Dynamic lean roll into corners + bank tilt
      const targetLean = state.steerInput * clamp(vFwd / 18, 0.25, 1.0) * 0.42 + sample.bankAngle * 0.52;
      state.visualRoll += (targetLean - state.visualRoll) * Math.min(1, dt * 10);

      state.speed = Math.hypot(state.vel.x, state.vel.z);
      state.wheelSpinSpeed = state.speed;
    } else {
      // --- AIRBORNE PHYSICS ---
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
      state.airTime += dt;
      state.tuckAmount *= 0.94;

      // Mid-air pitch control (W/Up = pitch nose DOWN to match steep landing, S/Down = pitch nose UP)
      const pitchInput = state.brake - state.throttle; // +1 nose up, -1 nose down
      state.pitchVel += pitchInput * PHYSICS.AIR_PITCH_SPEED * 4.2 * dt;
      state.pitchVel *= Math.exp(-PHYSICS.AIR_PITCH_DAMPING * dt);
      state.pitch = clamp(state.pitch + state.pitchVel * dt, -1.25, 1.05);

      // Subtle mid-air steering / stylish whip lean
      state.yaw += -state.steerInput * PHYSICS.AIR_STEER_YAW * dt;
      state.visualRoll += (state.steerInput * 0.34 - state.visualRoll) * Math.min(1, dt * 6);

      // Light air drag + gravity
      state.vel.x *= Math.exp(-0.08 * dt);
      state.vel.z *= Math.exp(-0.08 * dt);
      state.vel.y -= PHYSICS.GRAVITY * dt;

      state.pos.addScaledVector(state.vel, dt);
      state.speed = Math.hypot(state.vel.x, state.vel.z);
      state.wheelSpinSpeed *= 0.996; // freehub coasts cleanly in the air!

      // Check landing against terrain below
      const airSample = track.sampleTrackAtWorldXZ(state.pos.x, state.pos.z, state.trackIndex);
      if (state.pos.y - airSample.groundY > state.airbornePeakHeight) {
        state.airbornePeakHeight = state.pos.y - airSample.groundY;
      }

      // Check deep fall into gap chasm or off cliff
      if (state.pos.y < airSample.groundY - PHYSICS.FALL_RESET_DROP || (airSample.isOffCliff && state.pos.y < airSample.groundY + 0.5 && Math.abs(airSample.lat) > airSample.halfWidth + 2.5)) {
        triggerCrash('CLIFF EDGE');
        return;
      }

      if (state.pos.y <= airSample.groundY && state.vel.y <= 1.2) {
        // TOUCHDOWN!
        state.pos.y = airSample.groundY;
        const impactVy = Math.abs(state.vel.y);
        const angleErrRad = Math.abs(angleDiff(state.pitch, airSample.slopePitch));
        const angleErrDeg = (angleErrRad * 180) / Math.PI;

        // If landing straight into a chasm bottom -> hard crash
        if (airSample.surfaceType === 'gap') {
          triggerCrash('SHORTED GAP');
          return;
        }

        // Only penalize landing angle harshly on real jumps (airTime > 0.28s)
        const significantAir = state.airTime > 0.28 && impactVy > 4.2;

        if (significantAir && angleErrDeg > PHYSICS.LANDING_CRASH_DEG) {
          triggerCrash(state.pitch < airSample.slopePitch ? 'NOSE DIVE' : 'LOOPED OUT');
          return;
        }

        state.grounded = true;
        state.forkVel += clamp(impactVy * 0.28, 0.8, 3.6);
        state.pitch = airSample.slopePitch;
        state.pitchVel = 0;
        state.vel.y = Math.tan(airSample.slopePitch) * state.speed;

        if (significantAir) {
          if (angleErrDeg <= PHYSICS.LANDING_CLEAN_DEG) {
            state.cleanLandings += 1;
            // Flow boost for matching the landing slope angle!
            _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
            state.vel.addScaledVector(_fwd, PHYSICS.CLEAN_LANDING_BOOST);
            callbacks.onLanding?.('clean', impactVy);
          } else if (angleErrDeg >= PHYSICS.LANDING_ROUGH_DEG) {
            state.vel.x *= 0.78;
            state.vel.z *= 0.78;
            callbacks.onLanding?.('rough', impactVy);
          } else {
            callbacks.onLanding?.('normal', impactVy);
          }
        } else if (impactVy > 3.2) {
          callbacks.onLanding?.('soft', impactVy);
        }

        state.airTime = 0;
        state.airbornePeakHeight = 0;
      }
    }

    // Track peak speed
    const kmh = state.speed * 3.6;
    if (kmh > state.topSpeedKmh) state.topSpeedKmh = kmh;

    // Checkpoints
    for (const cp of track.checkpoints) {
      if (!cp.passed && state.trackS >= cp.s) {
        track.markCheckpointPassed(cp.index);
        state.currentCheckpoint = cp.index;
        state.splits[cp.index] = state.elapsedTime;
        state.lastCheckpointS = cp.s;
        state.lastCheckpointIndex = cp.sampleIdx;
        state.lastCheckpointPos.set(cp.sample.x, cp.sample.baseY + 0.15, cp.sample.z);
        state.lastCheckpointYaw = cp.sample.yaw;
        callbacks.onCheckpoint?.(cp.index, state.elapsedTime);
      }
    }

    // Finish line
    if (state.trackS >= track.finishS) {
      state.mode = 'finished';
      callbacks.onFinish?.({
        time: state.elapsedTime,
        topSpeedKmh: Math.round(state.topSpeedKmh),
        cleanLandings: state.cleanLandings,
        crashes: state.crashes,
        splits: [...state.splits],
      });
    }
  }

  return {
    state,
    step,
    placeAtStart,
    respawnAtCheckpoint,
    startRace() {
      placeAtStart();
      track.resetCheckpoints();
      state.mode = 'racing';
      // Energetic little launch push into the drop-in
      const sp = track.sampleTrackAtS(state.trackS);
      state.vel.set(sp.tangent.x * 6.5, 0, sp.tangent.z * 6.5);
    },
  };
}
