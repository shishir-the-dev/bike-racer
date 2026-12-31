import * as THREE from 'three';
import { TRACK_CONFIG, PALETTE } from './config.js';
import { SeededRandom, fbm2D, ridgedFbm2D, clamp, smoothstep } from './noise.js';
import { createTrailTextures, createRockTextures, createWoodTextures, createSoftGlowTexture } from './textures.js';

/**
 * Generates a procedural alpine ridge downhill trail with banked berms,
 * narrow cliffside bottlenecks, wooden gap jump bridges, glowing flare checkpoints,
 * and a fast exact spatial surface sampler shared with the physics engine.
 */
export function buildTrack(scene) {
  const N = TRACK_CONFIG.TOTAL_SAMPLES;
  const ds = TRACK_CONFIG.STEP_LENGTH;
  const rng = new SeededRandom(TRACK_CONFIG.SEED);

  // Define 3 signature wooden gap-jump sections (start/end in meters along s)
  const totalLength = (N - 1) * ds;
  const gapSpecs = [
    { launchStart: 215, launchEnd: 234, gapEnd: 245.5, landEnd: 266, kickerRise: 2.35, width: 3.1, dropDepth: 11.5 },
    { launchStart: 565, launchEnd: 586, gapEnd: 600.0, landEnd: 622, kickerRise: 2.75, width: 3.0, dropDepth: 14.0 },
    { launchStart: 920, launchEnd: 941, gapEnd: 956.0, landEnd: 980, kickerRise: 2.95, width: 3.3, dropDepth: 16.5 },
  ];

  // Checkpoint indices (6 evenly spaced flares before the finish arch)
  const checkpointFractions = [0.14, 0.29, 0.44, 0.60, 0.74, 0.88];
  const checkpointIndices = checkpointFractions.map((f) => Math.floor(f * (N - 1)));

  // 1. Build centerline spline samples
  const samples = [];
  let x = 0;
  let z = 0;
  let y = TRACK_CONFIG.START_ELEVATION;
  let yaw = 0; // 0 = traveling along -Z

  for (let i = 0; i < N; i++) {
    const t = i / (N - 1);
    const s = i * ds;

    // Dramatic sweeping ridge yaw curve (stays generally aimed into the sunset -Z)
    const curveTarget =
      Math.sin(t * Math.PI * 5.2) * 0.42 +
      Math.sin(t * Math.PI * 11.0 + 0.7) * 0.16 +
      Math.cos(t * Math.PI * 2.1) * 0.18;

    // Keep wooden jump approaches and landings straighter for clean launches
    let straighten = 0;
    for (const g of gapSpecs) {
      if (s > g.launchStart - 16 && s < g.landEnd + 16) {
        straighten = Math.max(
          straighten,
          smoothstep(g.launchStart - 16, g.launchStart, s) *
            (1 - smoothstep(g.landEnd, g.landEnd + 16, s))
        );
      }
    }
    const desiredYaw = curveTarget * (1 - straighten * 0.75);
    const dyaw = (desiredYaw - yaw) * 0.085;
    yaw += dyaw;

    // Check if inside gap zone for elevation carve
    let activeGap = null;
    for (const g of gapSpecs) {
      if (s >= g.launchStart && s <= g.landEnd) {
        activeGap = g;
        break;
      }
    }

    // Steep downhill grade with natural alpine pitch undulations
    let grade =
      0.165 +
      0.065 * Math.sin(t * Math.PI * 7.5 + 0.4) +
      0.032 * smoothstep(0.05, 0.25, t) * (1 - smoothstep(0.88, 1.0, t));
    // Gentle launch deck flattening near start and finish braking flat
    if (t < 0.035) grade *= 0.55 + 0.45 * (t / 0.035);
    if (t > 0.94) grade *= 1 - 0.55 * smoothstep(0.94, 1.0, t);

    // Subtle trail rollers/pumps outside jump zones
    const roller = activeGap ? 0 : Math.sin(s * 0.13) * 0.018;
    const stepSlope = grade + roller;

    if (i > 0) {
      x -= Math.sin(yaw) * ds;
      z -= Math.cos(yaw) * ds;
      y -= stepSlope * ds;
    }

    // Dynamic narrow bottlenecks along the ridge crest
    let halfWidth = TRACK_CONFIG.RIDGE_TOP_HALF_WIDTH;
    // Two thrilling narrow cliffside bottlenecks
    const bn1 = Math.exp(-Math.pow((t - 0.36) / 0.048, 2));
    const bn2 = Math.exp(-Math.pow((t - 0.68) / 0.042, 2));
    halfWidth -= (bn1 * 1.9 + bn2 * 2.05);
    // Slight widening at start, checkpoints, and finish
    if (t < 0.04) halfWidth += 1.6 * (1 - t / 0.04);
    if (t > 0.93) halfWidth += 2.2 * smoothstep(0.93, 1.0, t);
    halfWidth += Math.sin(s * 0.035) * 0.45;
    halfWidth = clamp(halfWidth, 2.75, 7.2);

    // Base centerline sample (wood deck heights applied below)
    samples.push({
      i,
      s,
      t,
      x,
      y,
      z,
      baseY: y,
      yaw,
      halfWidth,
      curvature: 0,
      bankAngle: 0,
      tangent: new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)),
      right: new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)),
      isGapChasm: false,
      isWoodRamp: false,
      woodY: y,
      woodHalfWidth: 0,
      hasChasmBelow: false,
    });
  }

  // Compute curvature, banked berms, tangents, and wooden bridge profiles
  for (let i = 0; i < N; i++) {
    const prev = samples[Math.max(0, i - 2)];
    const next = samples[Math.min(N - 1, i + 2)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    samples[i].tangent.set(dx / len, dy / len, dz / len);
    const hLen = Math.hypot(dx, dz) || 1;
    samples[i].right.set(-dz / hLen, 0, dx / hLen);

    const prevYaw = samples[Math.max(0, i - 3)].yaw;
    const nextYaw = samples[Math.min(N - 1, i + 3)].yaw;
    let dYaw = nextYaw - prevYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    samples[i].curvature = dYaw / (6 * ds);
  }

  // Smooth bank angle for crisp sweeping berms (positive yaw change = turning left -> tilt left side down / right side up)
  for (let i = 0; i < N; i++) {
    let avgCurv = 0;
    let count = 0;
    for (let k = -5; k <= 5; k++) {
      const idx = clamp(i + k, 0, N - 1);
      avgCurv += samples[idx].curvature;
      count++;
    }
    avgCurv /= count;
    // Right-hand tilt angle: positive tilts +right UP (for left turn)
    let bank = clamp(avgCurv * 24.0, -0.4, 0.4);
    // Flatten bank over wooden bridges and near start/finish
    for (const g of gapSpecs) {
      if (samples[i].s > g.launchStart - 10 && samples[i].s < g.landEnd + 10) {
        bank *= 0.12;
      }
    }
    if (samples[i].t < 0.03 || samples[i].t > 0.94) bank *= 0.2;
    samples[i].bankAngle = bank;
  }

  // Carve chasms and compute wooden launch & landing ramp profiles
  for (const g of gapSpecs) {
    const startSample = samples.find((p) => p.s >= g.launchStart) || samples[0];
    const lipSample = samples.find((p) => p.s >= g.launchEnd) || startSample;
    const catchStartSample = samples.find((p) => p.s >= g.gapEnd) || lipSample;
    const landEndSample = samples.find((p) => p.s >= g.landEnd) || catchStartSample;

    const launchLipY = lipSample.baseY + g.kickerRise;
    // Catch landing slightly below launch lip for natural thrilling parabolic arc
    const catchLipY = catchStartSample.baseY + 0.55;

    for (const p of samples) {
      if (p.s >= g.launchStart && p.s <= g.launchEnd) {
        const u = (p.s - g.launchStart) / (g.launchEnd - g.launchStart);
        // Smooth upward curved wooden kicker lip
        const kick = Math.pow(u, 1.55) * g.kickerRise;
        p.isWoodRamp = true;
        p.woodY = p.baseY + kick;
        p.woodHalfWidth = g.width * 0.5;
        p.y = p.woodY;
        p.halfWidth = Math.max(p.halfWidth, g.width * 0.5 + 0.8);
      } else if (p.s > g.launchEnd && p.s < g.gapEnd) {
        const u = (p.s - g.launchEnd) / (g.gapEnd - g.launchEnd);
        const chasmDip = Math.sin(u * Math.PI) * g.dropDepth;
        p.isGapChasm = true;
        p.hasChasmBelow = true;
        p.y = p.baseY - chasmDip; // terrain drops far below!
        p.woodY = -999;
      } else if (p.s >= g.gapEnd && p.s <= g.landEnd) {
        const u = (p.s - g.gapEnd) / (g.landEnd - g.gapEnd);
        // Steep wooden down-ramp catcher smoothly meeting the dirt trail
        const extraY = (1 - smoothstep(0, 1, u)) * (catchLipY - catchStartSample.baseY) * 1.15;
        p.isWoodRamp = true;
        p.woodY = p.baseY + extraY;
        p.woodHalfWidth = g.width * 0.55;
        p.y = p.woodY;
        p.halfWidth = Math.max(p.halfWidth, g.width * 0.55 + 0.9);
      }
      // Re-use local variables to avoid lint unused
      void startSample;
      void landEndSample;
      void launchLipY;
    }
  }

  // Recompute true 3D tangents including kicker ramps
  for (let i = 0; i < N; i++) {
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(N - 1, i + 1)];
    const py = prev.isWoodRamp ? prev.woodY : prev.baseY;
    const ny = next.isWoodRamp ? next.woodY : next.baseY;
    const dx = next.x - prev.x;
    const dy = ny - py;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    samples[i].tangent.set(dx / len, dy / len, dz / len);
    samples[i].slopePitch = Math.atan2(dy, Math.hypot(dx, dz));
  }

  // Helper for trail cross-section height offset (concave berm bowl + bank tilt)
  function getCrossOffsetY(sample, lat) {
    const norm = clamp(lat / Math.max(1, sample.halfWidth), -1.15, 1.15);
    const dish = Math.min(norm * norm, 1.0) * 0.36; // slight raised outer rim / berm lip
    const bankLift = lat * Math.sin(sample.bankAngle);
    return bankLift + dish;
  }

  // 2. Build visual geometries
  const group = new THREE.Group();
  const trailTex = createTrailTextures();
  const rockTex = createRockTextures();
  const woodTex = createWoodTextures();

  // --- Trail deck ribbon (packed dirt) ---
  const deckCols = 9; // 8 quads across width
  const deckPositions = [];
  const deckUvs = [];
  const deckIndices = [];

  for (let i = 0; i < N; i++) {
    const p = samples[i];
    for (let c = 0; c < deckCols; c++) {
      const u = c / (deckCols - 1); // 0..1
      const lat = (u * 2 - 1) * p.halfWidth;
      const wx = p.x + p.right.x * lat;
      const wz = p.z + p.right.z * lat;
      const wy = p.baseY + getCrossOffsetY(p, lat) - (p.isGapChasm ? Math.sin(((p.s - (gapSpecs.find((g) => p.s > g.launchEnd && p.s < g.gapEnd)?.launchEnd || p.s)) / 12) * Math.PI) * 11 : 0);
      // Use carved baseY for dirt underneath gaps
      const dirtY = p.isGapChasm ? p.y : p.baseY + getCrossOffsetY(p, lat);
      void wy;
      deckPositions.push(wx, dirtY, wz);
      deckUvs.push(u, p.s * 0.14);
    }
  }

  for (let i = 0; i < N - 1; i++) {
    for (let c = 0; c < deckCols - 1; c++) {
      const a = i * deckCols + c;
      const b = a + 1;
      const d = (i + 1) * deckCols + c;
      const e = d + 1;
      deckIndices.push(a, d, b, b, d, e);
    }
  }

  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPositions, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
  deckGeo.setIndex(deckIndices);
  deckGeo.computeVertexNormals();

  const deckMat = new THREE.MeshStandardMaterial({
    map: trailTex.map,
    bumpMap: trailTex.bumpMap,
    bumpScale: 0.22,
    roughnessMap: trailTex.roughnessMap,
    roughness: 0.94,
    metalness: 0.03,
  });
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.receiveShadow = true;
  deckMesh.castShadow = false;
  group.add(deckMesh);

  // --- Knife-edge jagged alpine ridge flanks plunging into the valley clouds ---
  // Left and right flanking profiles extending out to ±145m and down to -180m
  const sideOffsets = [
    0.0, 2.2, 6.2, 13.5, 25.0, 44.0, 74.0, 118.0, 175.0,
  ];
  const cliffColors = {
    rim: new THREE.Color(0x6e5544),
    upper: new THREE.Color(0x4b403c),
    mid: new THREE.Color(0x373135),
    deep: new THREE.Color(0x4c2d2e),
  };

  for (const side of [-1, 1]) {
    const cCols = sideOffsets.length;
    const cPos = [];
    const cUvs = [];
    const cCol = [];
    const cIdx = [];

    for (let i = 0; i < N; i++) {
      const p = samples[i];
      const edgeLat = side * p.halfWidth;
      const edgeY = (p.isGapChasm ? p.y : p.baseY + getCrossOffsetY(p, edgeLat));

      for (let c = 0; c < cCols; c++) {
        const out = sideOffsets[c];
        const lat = edgeLat + side * out;
        const wx = p.x + p.right.x * lat;
        const wz = p.z + p.right.z * lat;

        // Sharp knife-edge dropoff profile + ridged rocky crags
        const steepDrop = c === 0 ? -0.02 : -Math.pow(out, 1.16) * 0.92;
        const crag = c === 0 ? 0 : ridgedFbm2D(wx * 0.028 + side * 7, wz * 0.028, 3) * (3.5 + out * 0.24);
        const micro = c === 0 ? 0 : fbm2D(wx * 0.08, wz * 0.08, 2) * (1.2 + out * 0.06);
        const shoulderBump = c === 1 ? 0.55 + Math.sin(p.s * 0.22 + side) * 0.35 : 0;

        const wy = edgeY + steepDrop + (c >= 2 ? crag - out * 0.08 : 0) + micro + shoulderBump;
        cPos.push(wx, wy, wz);
        cUvs.push(out * 0.045, p.s * 0.045);

        // Stratified vertex color blending
        const col = new THREE.Color();
        if (c === 0) col.copy(cliffColors.rim);
        else if (c <= 2) col.lerpColors(cliffColors.rim, cliffColors.upper, c / 2);
        else if (c <= 5) col.lerpColors(cliffColors.upper, cliffColors.mid, (c - 2) / 3);
        else col.lerpColors(cliffColors.mid, cliffColors.deep, (c - 5) / 3);

        // Warm tint on sun-facing rock facets
        const nVal = fbm2D(wx * 0.04, wz * 0.04, 2);
        col.offsetHSL(0, nVal * 0.04, nVal * 0.06);
        cCol.push(col.r, col.g, col.b);
      }
    }

    for (let i = 0; i < N - 1; i++) {
      for (let c = 0; c < cCols - 1; c++) {
        const a = i * cCols + c;
        const b = a + 1;
        const d = (i + 1) * cCols + c;
        const e = d + 1;
        if (side === 1) {
          cIdx.push(a, d, b, b, d, e);
        } else {
          cIdx.push(a, b, d, b, e, d);
        }
      }
    }

    const cliffGeo = new THREE.BufferGeometry();
    cliffGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3));
    cliffGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2));
    cliffGeo.setAttribute('color', new THREE.Float32BufferAttribute(cCol, 3));
    cliffGeo.setIndex(cIdx);
    cliffGeo.computeVertexNormals();

    const cliffMat = new THREE.MeshStandardMaterial({
      map: rockTex.map,
      bumpMap: rockTex.bumpMap,
      bumpScale: 0.65,
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    });
    const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
    cliffMesh.receiveShadow = true;
    cliffMesh.castShadow = true;
    group.add(cliffMesh);
  }

  // --- 3. Wooden Gap Jump Bridges & Support Trestles ---
  const woodDeckMat = new THREE.MeshStandardMaterial({
    map: woodTex.map,
    bumpMap: woodTex.bumpMap,
    bumpScale: 0.2,
    roughness: 0.86,
    metalness: 0.05,
  });
  const woodBeamMat = new THREE.MeshStandardMaterial({
    color: 0x4b3525,
    bumpMap: woodTex.bumpMap,
    bumpScale: 0.14,
    roughness: 0.9,
    metalness: 0.04,
  });
  const railAccentMat = new THREE.MeshStandardMaterial({
    color: 0xd96b2b,
    emissive: 0x4a1905,
    emissiveIntensity: 0.45,
    roughness: 0.65,
  });

  const buildRampMesh = (segmentSamples, isLanding = false) => {
    if (segmentSamples.length < 2) return;
    const pos = [];
    const uv = [];
    const idx = [];
    const thick = 0.28;

    for (let k = 0; k < segmentSamples.length; k++) {
      const p = segmentSamples[k];
      const hw = p.woodHalfWidth;
      const lx = p.x - p.right.x * hw;
      const lz = p.z - p.right.z * hw;
      const rx = p.x + p.right.x * hw;
      const rz = p.z + p.right.z * hw;
      const ty = p.woodY;

      // Top left, top right, bottom left, bottom right
      pos.push(lx, ty, lz, rx, ty, rz, lx, ty - thick, lz, rx, ty - thick, rz);
      const v = k * 0.42;
      uv.push(0, v, 1, v, 0, v, 1, v);
    }

    for (let k = 0; k < segmentSamples.length - 1; k++) {
      const o = k * 4;
      const n = o + 4;
      // Top surface
      idx.push(o, n, o + 1, o + 1, n, n + 1);
      // Bottom
      idx.push(o + 2, o + 3, n + 2, o + 3, n + 3, n + 2);
      // Sides
      idx.push(o, o + 2, n, n, o + 2, n + 2);
      idx.push(o + 1, n + 1, o + 3, o + 3, n + 1, n + 3);
    }

    const rampGeo = new THREE.BufferGeometry();
    rampGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    rampGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    rampGeo.setIndex(idx);
    rampGeo.computeVertexNormals();
    const rampMesh = new THREE.Mesh(rampGeo, woodDeckMat);
    rampMesh.castShadow = true;
    rampMesh.receiveShadow = true;
    group.add(rampMesh);

    // Timber support trestles & low painted curb rails so jump lip reads unmistakably!
    const postGeo = new THREE.BoxGeometry(0.24, 1, 0.24);
    const curbGeo = new THREE.BoxGeometry(0.18, 0.22, 1);

    for (let k = 0; k < segmentSamples.length; k += 2) {
      const p = segmentSamples[k];
      const hw = p.woodHalfWidth - 0.14;
      const supportH = Math.max(0.5, (p.woodY - p.baseY) + 1.4);

      for (const sSide of [-1, 1]) {
        const px = p.x + p.right.x * (sSide * hw);
        const pz = p.z + p.right.z * (sSide * hw);
        const post = new THREE.Mesh(postGeo, woodBeamMat);
        post.scale.set(1, supportH, 1);
        post.position.set(px, p.woodY - supportH * 0.5, pz);
        post.rotation.y = p.yaw;
        post.castShadow = true;
        post.receiveShadow = true;
        group.add(post);

        // Low side rail segments pointing toward the lip
        if (k < segmentSamples.length - 1) {
          const next = segmentSamples[k + 1];
          const nx = next.x + next.right.x * (sSide * hw);
          const nz = next.z + next.right.z * (sSide * hw);
          const segLen = Math.hypot(nx - px, next.woodY - p.woodY, nz - pz);
          const curb = new THREE.Mesh(curbGeo, isLanding ? woodBeamMat : railAccentMat);
          curb.scale.set(1, 1, segLen * 1.05);
          curb.position.set((px + nx) * 0.5, (p.woodY + next.woodY) * 0.5 + 0.14, (pz + nz) * 0.5);
          curb.lookAt(nx, next.woodY + 0.14, nz);
          curb.castShadow = true;
          group.add(curb);
        }
      }

      // Cross brace at the lip end
      if (k === segmentSamples.length - 1 || k === 0) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(p.woodHalfWidth * 2, 0.28, 0.3), railAccentMat);
        brace.position.set(p.x, p.woodY - 0.16, p.z);
        brace.rotation.y = p.yaw;
        group.add(brace);
      }
    }
  };

  for (const g of gapSpecs) {
    const launchSamples = samples.filter((p) => p.s >= g.launchStart && p.s <= g.launchEnd);
    const landSamples = samples.filter((p) => p.s >= g.gapEnd && p.s <= g.landEnd);
    buildRampMesh(launchSamples, false);
    buildRampMesh(landSamples, true);
  }

  // --- 4. Instanced Alpine Rocks, Scree, Pine Scrub, and Trail Stakes ---
  const dummy = new THREE.Object3D();

  // Sharp faceted boulders
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const rPos = rockGeo.attributes.position;
  for (let i = 0; i < rPos.count; i++) {
    const vx = rPos.getX(i);
    const vy = rPos.getY(i);
    const vz = rPos.getZ(i);
    const warp = 0.72 + Math.abs(fbm2D(vx * 2.1 + 3, vz * 2.1 + vy * 1.7, 2)) * 0.58;
    rPos.setXYZ(i, vx * warp * 1.18, vy * warp * 0.78, vz * warp);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    map: rockTex.map,
    bumpMap: rockTex.bumpMap,
    bumpScale: 0.35,
    roughness: 0.9,
    metalness: 0.05,
    color: 0x7e726b,
  });

  const rockTransforms = [];
  for (let i = 4; i < N - 2; i++) {
    const p = samples[i];
    if (p.isGapChasm) continue;
    // Place trailside rocks safely outside rideable path
    const count = rng.next() < 0.72 ? 2 : 1;
    for (let c = 0; c < count; c++) {
      const side = c === 0 ? (rng.next() > 0.5 ? 1 : -1) : -1;
      const dist = p.halfWidth + rng.range(1.1, 16.0);
      const wx = p.x + p.right.x * (side * dist);
      const wz = p.z + p.right.z * (side * dist);
      const slopeDrop = -Math.pow(Math.max(0, dist - p.halfWidth), 1.15) * 0.85;
      const wy = p.baseY + slopeDrop + rng.range(-0.3, 0.3);
      const scale = dist < p.halfWidth + 3.2 ? rng.range(0.45, 1.35) : rng.range(1.2, 4.8);
      rockTransforms.push({ x: wx, y: wy, z: wz, sx: scale * rng.range(0.8, 1.5), sy: scale * rng.range(0.55, 1.15), sz: scale * rng.range(0.8, 1.5), rx: rng.range(0, 3.14), ry: rng.range(0, 6.28), rz: rng.range(0, 3.14) });
    }
  }

  const rockMesh = new THREE.InstancedMesh(rockGeo, rockMat, rockTransforms.length);
  rockMesh.castShadow = true;
  rockMesh.receiveShadow = true;
  rockTransforms.forEach((tr, idx) => {
    dummy.position.set(tr.x, tr.y, tr.z);
    dummy.rotation.set(tr.rx, tr.ry, tr.rz);
    dummy.scale.set(tr.sx, tr.sy, tr.sz);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(idx, dummy.matrix);
  });
  rockMesh.instanceMatrix.needsUpdate = true;
  group.add(rockMesh);

  // Sparse windswept alpine pine scrub along flanks (denser near lower timberline finish!)
  const trunkGeo = new THREE.CylinderGeometry(0.11, 0.22, 1.8, 6);
  const crownGeo = new THREE.ConeGeometry(1.15, 3.4, 7);
  const crownMat = new THREE.MeshStandardMaterial({
    color: PALETTE.pineDark,
    roughness: 0.92,
    flatShading: true,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.95 });

  const treeTransforms = [];
  for (let i = 10; i < N; i += 2) {
    const p = samples[i];
    if (p.isGapChasm) continue;
    // Sparse high up, richer near timberline finish
    const densityProb = 0.22 + smoothstep(0.35, 0.96, p.t) * 0.65;
    if (rng.next() > densityProb) continue;

    const side = rng.next() > 0.5 ? 1 : -1;
    const out = rng.range(2.4, 15.0 + p.t * 14.0);
    const dist = p.halfWidth + out;
    const wx = p.x + p.right.x * (side * dist);
    const wz = p.z + p.right.z * (side * dist);
    const wy = p.baseY - Math.pow(out, 1.15) * 0.85 - 0.3;
    const sc = rng.range(0.65, 1.45) * (0.75 + p.t * 0.55);
    treeTransforms.push({ x: wx, y: wy, z: wz, sc, lean: rng.range(-0.18, 0.18), rotY: rng.range(0, Math.PI * 2) });
  }

  if (treeTransforms.length > 0) {
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeTransforms.length);
    const crownsA = new THREE.InstancedMesh(crownGeo, crownMat, treeTransforms.length);
    const crownsB = new THREE.InstancedMesh(crownGeo, crownMat, treeTransforms.length);
    trunks.castShadow = true;
    crownsA.castShadow = true;
    crownsA.receiveShadow = true;
    crownsB.castShadow = true;

    treeTransforms.forEach((tr, idx) => {
      dummy.position.set(tr.x, tr.y + 0.9 * tr.sc, tr.z);
      dummy.rotation.set(tr.lean, tr.rotY, tr.lean * 0.7);
      dummy.scale.setScalar(tr.sc);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tr.x, tr.y + 2.4 * tr.sc, tr.z);
      dummy.scale.set(tr.sc * 1.05, tr.sc * 0.92, tr.sc * 1.05);
      dummy.updateMatrix();
      crownsA.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tr.x, tr.y + 3.85 * tr.sc, tr.z);
      dummy.scale.set(tr.sc * 0.74, tr.sc * 0.85, tr.sc * 0.74);
      dummy.updateMatrix();
      crownsB.setMatrixAt(idx, dummy.matrix);
    });
    group.add(trunks, crownsA, crownsB);
  }

  // Trail-edge stakes with amber reflectors on outside corners & narrow bottlenecks (instant sightline readability!)
  const stakeGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.35, 6);
  const stakeMat = new THREE.MeshStandardMaterial({ color: 0x48382e, roughness: 0.9 });
  const reflectorGeo = new THREE.BoxGeometry(0.14, 0.24, 0.08);
  const reflectorMat = new THREE.MeshStandardMaterial({
    color: 0xff8c3a,
    emissive: 0xff6b1f,
    emissiveIntensity: 1.45,
    roughness: 0.3,
  });

  const stakeList = [];
  for (let i = 8; i < N - 6; i += 6) {
    const p = samples[i];
    if (p.isGapChasm || p.isWoodRamp) continue;
    const isTight = Math.abs(p.bankAngle) > 0.12 || p.halfWidth < 3.6;
    if (!isTight && i % 18 !== 0) continue;

    // Place marker on outer side of corners or both sides of bottlenecks
    const sides = p.halfWidth < 3.6 ? [-1, 1] : [p.bankAngle > 0 ? 1 : -1];
    for (const sSide of sides) {
      const lat = sSide * (p.halfWidth - 0.18);
      stakeList.push({
        x: p.x + p.right.x * lat,
        y: p.baseY + getCrossOffsetY(p, lat),
        z: p.z + p.right.z * lat,
        yaw: p.yaw,
      });
    }
  }

  const stakes = new THREE.InstancedMesh(stakeGeo, stakeMat, stakeList.length);
  const reflectors = new THREE.InstancedMesh(reflectorGeo, reflectorMat, stakeList.length);
  stakes.castShadow = true;
  stakeList.forEach((st, idx) => {
    dummy.position.set(st.x, st.y + 0.6, st.z);
    dummy.rotation.set(0, st.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stakes.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(st.x, st.y + 1.05, st.z);
    dummy.updateMatrix();
    reflectors.setMatrixAt(idx, dummy.matrix);
  });
  group.add(stakes, reflectors);

  // --- 5. Start Gate, Finish Arch, and Glowing Alpine Flare Checkpoints ---
  const glowTex = createSoftGlowTexture('rgba(255,140,65,1)', 'rgba(255,60,15,0)');
  const flareCoreGeo = new THREE.SphereGeometry(0.18, 8, 8);
  const flareCoreMat = new THREE.MeshBasicMaterial({ color: 0xffc684 });
  const flareStickGeo = new THREE.CylinderGeometry(0.05, 0.055, 0.42, 8);
  const flareStickMat = new THREE.MeshStandardMaterial({ color: 0x8f241c, roughness: 0.6 });

  const flares = []; // animated in Game.update()

  const addFlare = (wx, wy, wz, isActivated = false) => {
    const fg = new THREE.Group();
    fg.position.set(wx, wy, wz);

    const stick = new THREE.Mesh(flareStickGeo, flareStickMat);
    stick.position.y = 0.2;
    stick.rotation.z = 0.14;
    fg.add(stick);

    const core = new THREE.Mesh(flareCoreGeo, flareCoreMat.clone());
    core.position.y = 0.48;
    fg.add(core);

    const spriteMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: isActivated ? 0x6dffb0 : 0xff6224,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(spriteMat);
    halo.position.y = 0.55;
    halo.scale.set(3.2, 3.2, 1);
    fg.add(halo);

    group.add(fg);
    flares.push({ group: fg, core, halo, spriteMat, phase: rng.range(0, Math.PI * 2), activated: isActivated, pos: new THREE.Vector3(wx, wy + 0.55, wz) });
    return flares[flares.length - 1];
  };

  // Start timber gate at s = 14m framing the descent into the sunset
  const startP = samples[7];
  const buildArch = (p, labelColor, isFinish = false) => {
    const archGroup = new THREE.Group();
    archGroup.position.set(p.x, p.baseY, p.z);
    archGroup.rotation.y = p.yaw;

    const span = Math.min(p.halfWidth * 1.9, isFinish ? 10.6 : 8.2);
    const height = isFinish ? 5.6 : 4.8;
    const pillarGeo = new THREE.BoxGeometry(0.38, height, 0.38);

    const leftPillar = new THREE.Mesh(pillarGeo, woodBeamMat);
    leftPillar.position.set(-span * 0.5, height * 0.5 - 0.3, 0);
    leftPillar.castShadow = true;
    const rightPillar = new THREE.Mesh(pillarGeo, woodBeamMat);
    rightPillar.position.set(span * 0.5, height * 0.5 - 0.3, 0);
    rightPillar.castShadow = true;

    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.8, 0.65, 0.42), woodBeamMat);
    crossBeam.position.set(0, height - 0.25, 0);
    crossBeam.castShadow = true;

    // Painted header banner
    const bannerCanvas = document.createElement('canvas');
    bannerCanvas.width = 512;
    bannerCanvas.height = 96;
    const bctx = bannerCanvas.getContext('2d');
    bctx.fillStyle = isFinish ? '#1a181c' : '#261a14';
    bctx.fillRect(0, 0, 512, 96);
    bctx.strokeStyle = labelColor;
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 496, 80);
    bctx.fillStyle = '#f6efe6';
    bctx.font = 'bold 46px "Barlow Condensed", sans-serif';
    bctx.textAlign = 'center';
    bctx.textBaseline = 'middle';
    bctx.fillText(isFinish ? 'FINISH' : 'START GATE', 256, 50);

    const bannerTex = new THREE.CanvasTexture(bannerCanvas);
    bannerTex.colorSpace = THREE.SRGBColorSpace;
    const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTex, emissiveMap: bannerTex, emissive: new THREE.Color(labelColor), emissiveIntensity: 0.28, roughness: 0.5 });
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.72, 1.15), bannerMat);
    banner.position.set(0, height - 0.25, 0.23);

    const bannerBack = banner.clone();
    bannerBack.position.z = -0.23;
    bannerBack.rotation.y = Math.PI;

    archGroup.add(leftPillar, rightPillar, crossBeam, banner, bannerBack);
    group.add(archGroup);

    // Twin flares framing the gate
    addFlare(p.x - p.right.x * (span * 0.45), p.baseY + getCrossOffsetY(p, -span * 0.45), p.z - p.right.z * (span * 0.45));
    addFlare(p.x + p.right.x * (span * 0.45), p.baseY + getCrossOffsetY(p, span * 0.45), p.z + p.right.z * (span * 0.45));
  };

  buildArch(startP, '#f4a24d', false);

  const finishP = samples[N - 12];
  buildArch(finishP, '#63d39d', true);

  // Checkpoint objects
  const checkpoints = checkpointIndices.map((sampleIdx, idx) => {
    const p = samples[sampleIdx];
    const spread = Math.max(1.8, p.halfWidth - 0.65);
    const leftFlare = addFlare(
      p.x - p.right.x * spread,
      p.baseY + getCrossOffsetY(p, -spread),
      p.z - p.right.z * spread
    );
    const rightFlare = addFlare(
      p.x + p.right.x * spread,
      p.baseY + getCrossOffsetY(p, spread),
      p.z + p.right.z * spread
    );

    // Subtle tall trail flagpoles flanking each flare checkpoint for long-distance visibility
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 3.6, 6);
    const flagGeo = new THREE.PlaneGeometry(0.95, 0.55);
    const flagMat = new THREE.MeshStandardMaterial({
      color: 0xff6b2b,
      emissive: 0xd93c14,
      emissiveIntensity: 0.75,
      side: THREE.DoubleSide,
      roughness: 0.6,
    });

    for (const sSide of [-1, 1]) {
      const fx = p.x + p.right.x * (sSide * (spread + 0.35));
      const fz = p.z + p.right.z * (sSide * (spread + 0.35));
      const fy = p.baseY + getCrossOffsetY(p, sSide * spread);
      const pole = new THREE.Mesh(poleGeo, woodBeamMat);
      pole.position.set(fx, fy + 1.75, fz);
      pole.castShadow = true;
      const flag = new THREE.Mesh(flagGeo, flagMat);
      flag.position.set(fx + p.right.x * (sSide * 0.45), fy + 3.25, fz + p.right.z * (sSide * 0.45));
      flag.rotation.y = p.yaw;
      group.add(pole, flag);
    }

    return {
      index: idx,
      sampleIdx,
      s: p.s,
      sample: p,
      flares: [leftFlare, rightFlare],
      flagMat,
      passed: false,
    };
  });

  // Pooled dynamic warm point lights placed on the 2 nearest active flares so lighting feels magical without tanking FPS
  const flareLightA = new THREE.PointLight(0xff6b2b, 26, 26, 1.8);
  const flareLightB = new THREE.PointLight(0xff6b2b, 26, 26, 1.8);
  group.add(flareLightA, flareLightB);

  scene.add(group);

  // Center hint for sky/mountain rings
  const midSample = samples[Math.floor(N * 0.48)];
  const centerHint = new THREE.Vector3(midSample.x, 0, midSample.z);

  // --- Fast Exact Surface Sampling API ---
  const _tmpNormal = new THREE.Vector3();

  function interpolateAtFloatIndex(fi) {
    const f = clamp(fi, 0, N - 1.001);
    const i0 = Math.floor(f);
    const i1 = i0 + 1;
    const alpha = f - i0;
    const a = samples[i0];
    const b = samples[i1];

    const isWood = alpha < 0.5 ? a.isWoodRamp : b.isWoodRamp;
    const isGap = alpha < 0.5 ? a.isGapChasm : b.isGapChasm;
    const baseY = a.baseY + (b.baseY - a.baseY) * alpha;
    const woodY = (a.isWoodRamp && b.isWoodRamp)
      ? a.woodY + (b.woodY - a.woodY) * alpha
      : (isWood ? (a.isWoodRamp ? a.woodY : b.woodY) : -999);

    return {
      i0,
      alpha,
      s: a.s + (b.s - a.s) * alpha,
      t: a.t + (b.t - a.t) * alpha,
      x: a.x + (b.x - a.x) * alpha,
      z: a.z + (b.z - a.z) * alpha,
      baseY,
      woodY,
      isWoodRamp: isWood,
      isGapChasm: isGap,
      woodHalfWidth: a.woodHalfWidth + (b.woodHalfWidth - a.woodHalfWidth) * alpha,
      halfWidth: a.halfWidth + (b.halfWidth - a.halfWidth) * alpha,
      bankAngle: a.bankAngle + (b.bankAngle - a.bankAngle) * alpha,
      yaw: a.yaw + (b.yaw - a.yaw) * alpha,
      slopePitch: a.slopePitch + (b.slopePitch - a.slopePitch) * alpha,
      tangent: new THREE.Vector3().lerpVectors(a.tangent, b.tangent, alpha).normalize(),
      right: new THREE.Vector3().lerpVectors(a.right, b.right, alpha).normalize(),
    };
  }

  function sampleTrackAtS(s) {
    return interpolateAtFloatIndex(s / ds);
  }

  function sampleTrackAtWorldXZ(wx, wz, hintIndex = 0) {
    const windowSize = 36;
    const start = Math.max(0, hintIndex - windowSize);
    const end = Math.min(N - 1, hintIndex + windowSize);

    let bestIdx = clamp(hintIndex, 0, N - 1);
    let bestDistSq = Infinity;

    for (let i = start; i <= end; i++) {
      const dx = wx - samples[i].x;
      const dz = wz - samples[i].z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    // Fallback global scan if bike drifted far from hint
    if (bestDistSq > 1400) {
      for (let i = 0; i < N; i++) {
        const dx = wx - samples[i].x;
        const dz = wz - samples[i].z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    // Project onto local segment to get continuous float index
    const p = samples[bestIdx];
    const relX = wx - p.x;
    const relZ = wz - p.z;
    const fwdDot = relX * p.tangent.x + relZ * p.tangent.z;
    const fIdx = clamp(bestIdx + fwdDot / ds, 0, N - 1.001);
    const interp = interpolateAtFloatIndex(fIdx);

    const lat = (wx - interp.x) * interp.right.x + (wz - interp.z) * interp.right.z;
    const absLat = Math.abs(lat);

    // Determine exact rideable surface type and elevation
    let groundY;
    let surfaceType = 'dirt';
    let bankUsed = interp.bankAngle;

    if (interp.isWoodRamp && absLat <= interp.woodHalfWidth + 0.18) {
      groundY = interp.woodY;
      surfaceType = 'wood';
      bankUsed = 0;
    } else if (interp.isGapChasm) {
      // No bridge deck here — open chasm!
      const dipSample = samples[bestIdx];
      groundY = dipSample.y;
      surfaceType = 'gap';
      bankUsed = 0;
    } else {
      groundY = interp.baseY + getCrossOffsetY(interp, lat);
      if (absLat > interp.halfWidth - 0.85) {
        surfaceType = 'scree';
      } else if (Math.abs(interp.bankAngle) > 0.14 && Math.sign(lat) === Math.sign(interp.bankAngle)) {
        surfaceType = 'berm';
      }
    }

    // Calculate approximate 3D surface normal
    const eps = 0.25;
    const dyLat = surfaceType === 'wood' || surfaceType === 'gap'
      ? 0
      : (getCrossOffsetY(interp, lat + eps) - getCrossOffsetY(interp, lat - eps)) / (2 * eps);

    _tmpNormal.set(0, 1, 0);
    _tmpNormal.addScaledVector(interp.right, -dyLat);
    // Tilt normal along track pitch
    const pitchTilt = Math.tan(interp.slopePitch);
    _tmpNormal.addScaledVector(interp.tangent, -pitchTilt * 0.85);
    _tmpNormal.normalize();

    return {
      index: Math.round(fIdx),
      s: interp.s,
      t: interp.t,
      lat,
      groundY,
      surfaceType,
      halfWidth: interp.halfWidth,
      woodHalfWidth: interp.woodHalfWidth,
      bankAngle: bankUsed,
      slopePitch: interp.slopePitch,
      yaw: interp.yaw,
      tangent: interp.tangent,
      right: interp.right,
      normal: _tmpNormal.clone(),
      isOffCliff: absLat > interp.halfWidth + 0.65 && surfaceType !== 'wood',
    };
  }

  return {
    group,
    samples,
    totalLength,
    finishS: finishP.s,
    startS: startP.s,
    checkpoints,
    gapSpecs,
    flares,
    centerHint,
    sampleTrackAtWorldXZ,
    sampleTrackAtS,
    resetCheckpoints() {
      checkpoints.forEach((cp) => {
        cp.passed = false;
        cp.flares.forEach((f) => {
          f.activated = false;
          f.spriteMat.color.setHex(0xff6224);
        });
        cp.flagMat.color.setHex(0xff6b2b);
        cp.flagMat.emissive.setHex(0xd93c14);
      });
    },
    markCheckpointPassed(cpIndex) {
      const cp = checkpoints[cpIndex];
      if (!cp || cp.passed) return;
      cp.passed = true;
      cp.flares.forEach((f) => {
        f.activated = true;
        f.spriteMat.color.setHex(0x63f0aa);
      });
      cp.flagMat.color.setHex(0x63d39d);
      cp.flagMat.emissive.setHex(0x1f8054);
    },
    updateFlares(time, bikePos) {
      // Flicker flares & attach the 2 pooled warm lights to the closest flares
      let closestA = null;
      let distA = Infinity;
      let closestB = null;
      let distB = Infinity;

      for (const f of flares) {
        const flick = 0.86 + Math.sin(time * 16 + f.phase) * 0.1 + Math.sin(time * 29 + f.phase * 1.7) * 0.06;
        f.halo.scale.set(3.2 * flick, 3.2 * flick, 1);
        f.spriteMat.opacity = 0.72 + flick * 0.22;

        const d = bikePos.distanceToSquared(f.pos);
        if (d < distA) {
          distB = distA;
          closestB = closestA;
          distA = d;
          closestA = f;
        } else if (d < distB) {
          distB = d;
          closestB = f;
        }
      }

      if (closestA) {
        flareLightA.position.copy(closestA.pos);
        flareLightA.color.setHex(closestA.activated ? 0x63e8a4 : 0xff6b2b);
        flareLightA.intensity = 22 + Math.sin(time * 19 + closestA.phase) * 5;
      }
      if (closestB) {
        flareLightB.position.copy(closestB.pos);
        flareLightB.color.setHex(closestB.activated ? 0x63e8a4 : 0xff6b2b);
        flareLightB.intensity = 18 + Math.cos(time * 17 + closestB.phase) * 4;
      }
    },
  };
}
