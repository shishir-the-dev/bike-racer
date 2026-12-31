import * as THREE from 'three';
import { createSoftGlowTexture } from './textures.js';

/**
 * Pooled GPU-efficient particle system for:
 * - Rear tire golden-lit dust & scree trails
 * - Hard landing dust bursts
 * - Glowing rising embers/smoke around flare checkpoints
 */
export function createParticleSystem(scene, maxParticles = 320) {
  const positions = new Float32Array(maxParticles * 3);
  const colors = new Float32Array(maxParticles * 3);
  const sizes = new Float32Array(maxParticles);

  const vel = new Float32Array(maxParticles * 3);
  const life = new Float32Array(maxParticles);
  const maxLife = new Float32Array(maxParticles);
  const baseSize = new Float32Array(maxParticles);

  for (let i = 0; i < maxParticles; i++) {
    positions[i * 3 + 1] = -9999;
    life[i] = 0;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

  const dustTex = createSoftGlowTexture('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)');

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    uniforms: {
      uMap: { value: dustTex },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      varying vec3 vColor;
      varying float vSize;
      uniform float uPixelRatio;
      void main() {
        vColor = color;
        vSize = aSize;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (260.0 / max(-mvPosition.z, 1.0));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vSize;
      void main() {
        if (vSize <= 0.01) discard;
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a < 0.04) discard;
        gl_FragColor = vec4(vColor, tex.a * 0.56);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;
  const _col = new THREE.Color();

  function spawn(x, y, z, vx, vy, vz, size, duration, hexColor) {
    const i = cursor;
    cursor = (cursor + 1) % maxParticles;

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;

    life[i] = duration;
    maxLife[i] = duration;
    baseSize[i] = size;
    sizes[i] = size;

    _col.setHex(hexColor);
    colors[i * 3] = _col.r;
    colors[i * 3 + 1] = _col.g;
    colors[i * 3 + 2] = _col.b;
  }

  let emitAccum = 0;
  let flareAccum = 0;

  return {
    emitLandingBurst(pos, intensity = 1) {
      const count = Math.min(28, Math.floor(12 + intensity * 12));
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = 1.4 + Math.random() * (3.2 * intensity);
        spawn(
          pos.x + (Math.random() - 0.5) * 0.5,
          pos.y + 0.14,
          pos.z + (Math.random() - 0.5) * 0.5,
          Math.cos(ang) * spd,
          0.9 + Math.random() * 2.2,
          Math.sin(ang) * spd,
          0.65 + Math.random() * 0.65,
          0.5 + Math.random() * 0.45,
          0xc99268
        );
      }
    },

    update(dt, state, rearPos, flares) {
      // Rear tire rooster-tail dust
      if (state.mode === 'racing' && state.grounded && state.speed > 5.5) {
        const rate = state.surfaceType === 'scree' ? 52 : state.surfaceType === 'wood' ? 10 : 34 + state.lateralSlip * 4.5;
        emitAccum += rate * dt;
        while (emitAccum >= 1) {
          emitAccum -= 1;
          const color = state.surfaceType === 'wood' ? 0x9c724d : state.surfaceType === 'scree' ? 0xa38775 : 0xcf966a;
          const spread = 0.28 + state.lateralSlip * 0.08;
          spawn(
            rearPos.x + (Math.random() - 0.5) * spread,
            rearPos.y + 0.05,
            rearPos.z + (Math.random() - 0.5) * spread,
            (Math.random() - 0.5) * 1.6 - state.vel.x * 0.12,
            0.55 + Math.random() * 1.15,
            (Math.random() - 0.5) * 1.6 - state.vel.z * 0.12,
            0.38 + Math.random() * 0.48 + (state.speed / 40) * 0.35,
            0.42 + Math.random() * 0.35,
            color
          );
        }
      }

      // Flare embers & subtle sunlit smoke wisps near player
      flareAccum += dt;
      if (flareAccum > 0.08 && flares) {
        flareAccum = 0;
        for (const f of flares) {
          if (f.pos.distanceToSquared(state.pos) < 5200) {
            spawn(
              f.pos.x + (Math.random() - 0.5) * 0.18,
              f.pos.y + 0.1,
              f.pos.z + (Math.random() - 0.5) * 0.18,
              (Math.random() - 0.5) * 0.9 - 0.6, // slight alpine crosswind
              1.6 + Math.random() * 1.8,
              (Math.random() - 0.5) * 0.9,
              0.24 + Math.random() * 0.36,
              0.65 + Math.random() * 0.55,
              f.activated ? 0x6dffb5 : 0xff7b38
            );
          }
        }
      }

      // Integrate active particles
      for (let i = 0; i < maxParticles; i++) {
        if (life[i] <= 0) {
          sizes[i] = 0;
          continue;
        }
        life[i] -= dt;
        if (life[i] <= 0) {
          sizes[i] = 0;
          positions[i * 3 + 1] = -9999;
          continue;
        }

        const tNorm = 1 - life[i] / maxLife[i];
        positions[i * 3] += vel[i * 3] * dt;
        positions[i * 3 + 1] += vel[i * 3 + 1] * dt;
        positions[i * 3 + 2] += vel[i * 3 + 2] * dt;

        // Slight drag + gentle rising thermal on dust
        vel[i * 3] *= Math.exp(-1.5 * dt);
        vel[i * 3 + 2] *= Math.exp(-1.5 * dt);
        vel[i * 3 + 1] -= 0.4 * dt;

        // Expand slightly then fade out smoothly
        sizes[i] = baseSize[i] * (0.7 + tNorm * 1.45) * Math.sin((1 - tNorm) * Math.PI * 0.5);
      }

      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
    },

    resize() {
      mat.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, 2);
    },
  };
}
