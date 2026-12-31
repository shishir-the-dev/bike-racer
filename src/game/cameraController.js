import * as THREE from 'three';
import { CAMERA } from './config.js';
import { clamp } from './noise.js';

/**
 * Spring-damped cinematic action camera with:
 * - Orbiting golden-hour start screen camera
 * - Dynamic FOV chase camera with terrain chatter & impact shake
 * - Dramatic crash tumble observer
 * - Scenic finish celebration orbit
 */
export function createCameraController(camera) {
  const currentPos = new THREE.Vector3();
  const currentLook = new THREE.Vector3();
  const desiredPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _right = new THREE.Vector3();

  let initialized = false;
  let shakeAmount = 0;
  let orbitAngle = 0.55;
  let bankRoll = 0;

  return {
    addShake(amount) {
      shakeAmount = Math.min(1.2, shakeAmount + amount);
    },

    snapBehindBike(state) {
      _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      currentPos.copy(state.pos).addScaledVector(_fwd, -CAMERA.CHASE_DIST);
      currentPos.y += CAMERA.CHASE_HEIGHT + 0.5;
      currentLook.copy(state.pos).addScaledVector(_fwd, CAMERA.LOOK_AHEAD);
      currentLook.y += 1.0;
      camera.position.copy(currentPos);
      camera.lookAt(currentLook);
      initialized = true;
    },

    update(state, time, dt) {
      if (state.mode === 'start') {
        // Dramatic sweeping orbit around the perched rider facing into the amber sunset
        orbitAngle += CAMERA.ORBIT_SPEED * dt;
        const r = CAMERA.ORBIT_RADIUS;
        // Favor side-rear hero framing so the blazing sunset and plunging ridge sit behind the bike
        const a = Math.sin(orbitAngle * 0.85) * 1.15 + 2.58;
        desiredPos.set(
          state.pos.x + Math.sin(a) * r,
          state.pos.y + CAMERA.ORBIT_HEIGHT + Math.sin(time * 0.45) * 0.25,
          state.pos.z + Math.cos(a) * r
        );
        desiredLook.set(state.pos.x, state.pos.y + 1.05, state.pos.z - 2.2);

        if (!initialized) {
          currentPos.copy(desiredPos);
          currentLook.copy(desiredLook);
          initialized = true;
        } else {
          currentPos.lerp(desiredPos, Math.min(1, dt * 4.5));
          currentLook.lerp(desiredLook, Math.min(1, dt * 5.0));
        }

        camera.position.copy(currentPos);
        camera.lookAt(currentLook);
        camera.fov += (54 - camera.fov) * Math.min(1, dt * 4);
        camera.updateProjectionMatrix();
        return;
      }

      if (state.mode === 'finished') {
        orbitAngle += 0.34 * dt;
        desiredPos.set(
          state.pos.x + Math.sin(orbitAngle) * 8.2,
          state.pos.y + 3.1,
          state.pos.z + Math.cos(orbitAngle) * 8.2
        );
        desiredLook.set(state.pos.x, state.pos.y + 1.1, state.pos.z);
        currentPos.lerp(desiredPos, Math.min(1, dt * 3.5));
        currentLook.lerp(desiredLook, Math.min(1, dt * 4.2));
        camera.position.copy(currentPos);
        camera.lookAt(currentLook);
        camera.fov += (58 - camera.fov) * Math.min(1, dt * 4);
        camera.updateProjectionMatrix();
        return;
      }

      if (state.mode === 'crashed') {
        // Hold back slightly and watch the tumble
        desiredLook.copy(state.pos);
        currentLook.lerp(desiredLook, Math.min(1, dt * 7.5));
        camera.position.copy(currentPos);
        camera.lookAt(currentLook);
        shakeAmount = Math.max(0, shakeAmount - dt * 2.2);
        const sx = (Math.random() - 0.5) * shakeAmount * 0.6;
        const sy = (Math.random() - 0.5) * shakeAmount * 0.6;
        camera.position.x += sx;
        camera.position.y += sy;
        return;
      }

      // --- Racing Chase Camera ---
      _fwd.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      _right.set(Math.cos(state.yaw), 0, -Math.sin(state.yaw));

      const speedNorm = clamp(state.speed / 36.0, 0, 1);
      const dynamicDist = CAMERA.CHASE_DIST + speedNorm * 0.95 + (state.grounded ? 0 : 0.75);
      const dynamicHeight = CAMERA.CHASE_HEIGHT - speedNorm * 0.22 + (state.grounded ? 0 : 0.4);

      desiredPos.copy(state.pos);
      desiredPos.addScaledVector(_fwd, -dynamicDist);
      desiredPos.addScaledVector(_right, state.steerInput * 0.45); // subtle apex framing
      desiredPos.y += dynamicHeight + Math.max(0, -state.lastSlopePitch) * 1.4;

      desiredLook.copy(state.pos);
      desiredLook.addScaledVector(_fwd, CAMERA.LOOK_AHEAD + speedNorm * 4.5);
      desiredLook.y += 0.95 + state.lastSlopePitch * 4.8;

      const posBlend = 1 - Math.exp(-CAMERA.POS_STIFFNESS * dt);
      const lookBlend = 1 - Math.exp(-CAMERA.LOOK_STIFFNESS * dt);
      currentPos.lerp(desiredPos, posBlend);
      currentLook.lerp(desiredLook, lookBlend);

      // High-speed terrain chatter + impact shake
      shakeAmount = Math.max(0, shakeAmount - dt * 2.8);
      const roughGain = state.grounded
        ? (state.surfaceType === 'scree' ? 1.85 : state.surfaceType === 'wood' ? 0.55 : 0.85) * speedNorm * CAMERA.SHAKE_SPEED_GAIN
        : 0;
      const totalShake = roughGain + shakeAmount * 0.34;
      const jx = (Math.sin(time * 47.0) * 0.6 + (Math.random() - 0.5) * 0.4) * totalShake;
      const jy = (Math.cos(time * 53.0) * 0.6 + (Math.random() - 0.5) * 0.4) * totalShake;

      camera.position.set(currentPos.x + jx, currentPos.y + jy, currentPos.z);
      camera.lookAt(currentLook);

      // Subtle horizon banking roll during aggressive berm carves
      const targetBank = -state.steerInput * speedNorm * 0.045;
      bankRoll += (targetBank - bankRoll) * Math.min(1, dt * 6);
      camera.rotation.z += bankRoll;

      // Speed-scaled dynamic FOV
      const targetFov = CAMERA.FOV_BASE + (CAMERA.FOV_MAX - CAMERA.FOV_BASE) * Math.pow(speedNorm, 1.15);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6.5);
      camera.updateProjectionMatrix();
    },
  };
}
