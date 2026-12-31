import * as THREE from 'three';
import { PALETTE } from './config.js';
import { createTireTexture } from './textures.js';

/**
 * Builds a detailed articulated 3D downhill mountain bike + stylized rider silhouette.
 * Local forward direction is -Z, up is +Y, right is +X.
 * Ground contact point sits at y = 0 directly between the wheels.
 */
export function createBikeAndRider() {
  const root = new THREE.Group(); // world position & yaw/pitch/roll from physics
  const leanPivot = new THREE.Group(); // visual lean / dynamic body english
  root.add(leanPivot);

  const frameMat = new THREE.MeshStandardMaterial({
    color: PALETTE.bikeFrame,
    roughness: 0.28,
    metalness: 0.58,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: PALETTE.bikeDark,
    roughness: 0.42,
    metalness: 0.72,
  });
  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xaab0b8,
    roughness: 0.24,
    metalness: 0.88,
  });
  const forkGoldMat = new THREE.MeshStandardMaterial({
    color: PALETTE.forkGold,
    roughness: 0.2,
    metalness: 0.92,
  });
  const tireTex = createTireTexture();
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x1e1e20,
    bumpMap: tireTex,
    bumpScale: 0.08,
    roughness: 0.92,
    metalness: 0.04,
  });
  const jerseyMat = new THREE.MeshStandardMaterial({
    color: PALETTE.riderJersey,
    roughness: 0.78,
    metalness: 0.04,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xe66a2e,
    roughness: 0.65,
    metalness: 0.08,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: PALETTE.riderPants,
    roughness: 0.85,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: PALETTE.helmetColor,
    roughness: 0.26,
    metalness: 0.45,
  });
  const goggleMat = new THREE.MeshStandardMaterial({
    color: 0xffa445,
    emissive: 0x702d0a,
    emissiveIntensity: 0.45,
    roughness: 0.12,
    metalness: 0.9,
  });

  // Helper to create a cylinder tube linking two 3D points
  const createTube = (pA, pB, rA, rB, mat, radialSegs = 10) => {
    const start = new THREE.Vector3(...pA);
    const end = new THREE.Vector3(...pB);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    const geo = new THREE.CylinderGeometry(rB, rA, len, radialSegs);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(start).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  };

  // --- Wheel factory (knobby tire, rim, hub, brake rotor, spokes) ---
  const wheelRadius = 0.37;
  const wheelBaseHalf = 0.62;

  const createWheel = () => {
    const wg = new THREE.Group();

    // Knobby tire torus (lies in YZ plane -> rotated around Y)
    const tire = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius - 0.045, 0.052, 12, 28), tireMat);
    tire.rotation.y = Math.PI / 2;
    tire.castShadow = true;
    tire.receiveShadow = true;
    wg.add(tire);

    // Rim hoop
    const rim = new THREE.Mesh(new THREE.TorusGeometry(wheelRadius - 0.095, 0.017, 8, 28), darkMetalMat);
    rim.rotation.y = Math.PI / 2;
    wg.add(rim);

    // Center hub
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.11, 10), darkMetalMat);
    hub.rotation.z = Math.PI / 2;
    wg.add(hub);

    // Stainless disc brake rotor (left side)
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.008, 16), alloyMat);
    rotor.rotation.z = Math.PI / 2;
    rotor.position.x = -0.058;
    wg.add(rotor);

    // Spokes
    const spokeGeo = new THREE.CylinderGeometry(0.0032, 0.0032, (wheelRadius - 0.105) * 2, 4);
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Mesh(spokeGeo, alloyMat);
      sp.rotation.x = (i / 10) * Math.PI;
      wg.add(sp);
    }

    return wg;
  };

  // --- Rear Assembly ---
  const rearWheel = createWheel();
  rearWheel.position.set(0, wheelRadius, wheelBaseHalf);
  leanPivot.add(rearWheel);

  // Chassis group (compresses downward slightly on suspension load)
  const chassisGroup = new THREE.Group();
  leanPivot.add(chassisGroup);

  // Hydroformed Downhill MTB Frame
  const bb = [0, 0.34, 0.12];          // Bottom bracket
  const headTop = [0, 0.96, -0.35];    // Head tube top
  const headBot = [0, 0.80, -0.42];    // Head tube bottom
  const seatTop = [0, 0.78, 0.24];     // Seat tube top
  const rearAxleL = [-0.075, wheelRadius, wheelBaseHalf];
  const rearAxleR = [0.075, wheelRadius, wheelBaseHalf];
  const bbL = [-0.055, bb[1], bb[2]];
  const bbR = [0.055, bb[1], bb[2]];

  chassisGroup.add(createTube(bb, headBot, 0.036, 0.042, frameMat));      // Down tube
  chassisGroup.add(createTube(seatTop, headTop, 0.026, 0.032, frameMat)); // Top tube
  chassisGroup.add(createTube(bb, seatTop, 0.026, 0.024, frameMat));      // Seat tube
  chassisGroup.add(createTube(headBot, headTop, 0.035, 0.035, darkMetalMat)); // Head tube

  // Rear triangle (chainstays & seatstays)
  chassisGroup.add(createTube(bbL, rearAxleL, 0.017, 0.015, frameMat));
  chassisGroup.add(createTube(bbR, rearAxleR, 0.017, 0.015, frameMat));
  chassisGroup.add(createTube([-0.045, 0.64, 0.2], rearAxleL, 0.015, 0.013, frameMat));
  chassisGroup.add(createTube([0.045, 0.64, 0.2], rearAxleR, 0.015, 0.013, frameMat));

  // Rear shock strut with amber coil
  chassisGroup.add(createTube([0, 0.62, 0.16], [0, 0.56, -0.06], 0.022, 0.022, forkGoldMat));
  chassisGroup.add(createTube([0, 0.62, 0.16], [0, 0.59, 0.04], 0.034, 0.034, darkMetalMat));

  // Saddle & dropper post
  chassisGroup.add(createTube(seatTop, [0, 0.90, 0.30], 0.016, 0.016, darkMetalMat));
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.045, 0.28), darkMetalMat);
  saddle.position.set(0, 0.92, 0.31);
  saddle.rotation.x = 0.08;
  saddle.castShadow = true;
  chassisGroup.add(saddle);

  // Crankset & spinning pedals
  const crankGroup = new THREE.Group();
  crankGroup.position.set(...bb);
  const chainring = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.016, 16), darkMetalMat);
  chainring.rotation.z = Math.PI / 2;
  chainring.position.x = 0.065;
  crankGroup.add(chainring);
  crankGroup.add(createTube([0.08, 0, 0], [0.08, 0, -0.17], 0.014, 0.012, darkMetalMat));
  crankGroup.add(createTube([-0.08, 0, 0], [-0.08, 0, 0.17], 0.014, 0.012, darkMetalMat));
  const pedalGeo = new THREE.BoxGeometry(0.09, 0.018, 0.095);
  const pedalR = new THREE.Mesh(pedalGeo, alloyMat);
  pedalR.position.set(0.125, 0, -0.17);
  const pedalL = new THREE.Mesh(pedalGeo, alloyMat);
  pedalL.position.set(-0.125, 0, 0.17);
  crankGroup.add(pedalR, pedalL);
  chassisGroup.add(crankGroup);

  // --- Steering Column + Telescopic Dual-Crown Suspension Fork ---
  const steerPivot = new THREE.Group();
  steerPivot.position.set(0, 0.92, -0.37);
  steerPivot.rotation.x = 0.42; // slack downhill head angle (~66 deg)!
  chassisGroup.add(steerPivot);

  // Stem & wide downhill riser handlebars
  steerPivot.add(createTube([0, 0.07, 0], [0, 0.11, -0.04], 0.024, 0.022, darkMetalMat));
  const barL = createTube([0, 0.11, -0.04], [-0.41, 0.15, 0.04], 0.016, 0.014, darkMetalMat);
  const barR = createTube([0, 0.11, -0.04], [0.41, 0.15, 0.04], 0.016, 0.014, darkMetalMat);
  steerPivot.add(barL, barR);

  // Rubber grips (accent amber end-caps)
  const gripGeo = new THREE.CylinderGeometry(0.019, 0.019, 0.14, 10);
  const gripL = new THREE.Mesh(gripGeo, accentMat);
  gripL.position.set(-0.36, 0.145, 0.03);
  gripL.rotation.z = Math.PI / 2 - 0.1;
  gripL.rotation.y = -0.18;
  const gripR = gripL.clone();
  gripR.position.x = 0.36;
  gripR.rotation.z = -Math.PI / 2 + 0.1;
  gripR.rotation.y = 0.18;
  steerPivot.add(gripL, gripR);

  // Upper crown & anodized gold Kashima fork stanchions (fixed to steerPivot)
  const crownTop = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.032, 0.068), darkMetalMat);
  crownTop.position.set(0, 0.03, 0);
  const crownBot = crownTop.clone();
  crownBot.position.set(0, -0.13, 0);
  steerPivot.add(crownTop, crownBot);

  for (const sSide of [-0.08, 0.08]) {
    steerPivot.add(createTube([sSide, 0.04, 0], [sSide, -0.42, 0], 0.019, 0.019, forkGoldMat));
  }

  // Fork lowers group (slides UP along stanchions when compressing!)
  const forkLowerGroup = new THREE.Group();
  steerPivot.add(forkLowerGroup);

  for (const sSide of [-0.08, 0.08]) {
    forkLowerGroup.add(createTube([sSide, -0.25, 0], [sSide, -0.64, 0], 0.025, 0.023, darkMetalMat));
  }
  const forkArch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.05), frameMat);
  forkArch.position.set(0, -0.25, -0.025);
  forkLowerGroup.add(forkArch);

  // Front mudguard / fender
  const fender = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.014, 0.28), darkMetalMat);
  fender.position.set(0, -0.22, -0.06);
  fender.rotation.x = 0.25;
  forkLowerGroup.add(fender);

  // Front wheel attached to fork lowers (so it visibly compresses too!)
  const frontWheel = createWheel();
  frontWheel.position.set(0, -0.635, 0);
  frontWheel.rotation.x = -0.42;
  forkLowerGroup.add(frontWheel);

  // --- Stylized Articulated Rider Silhouette ---
  const riderPivot = new THREE.Group(); // shifts back/low when tucking or preloading
  riderPivot.position.set(0, 0.96, 0.14);
  chassisGroup.add(riderPivot);

  // Pelvis / hips
  const hips = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.2), pantsMat);
  hips.position.set(0, 0.02, 0.08);
  hips.castShadow = true;
  riderPivot.add(hips);

  // Torso (leans forward in attack position)
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.08, 0.05);
  torsoPivot.rotation.x = 0.56;
  riderPivot.add(torsoPivot);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.165, 0.34, 6, 12), jerseyMat);
  torso.scale.set(1.12, 1.0, 0.72);
  torso.position.set(0, 0.28, 0);
  torso.castShadow = true;
  torsoPivot.add(torso);

  // Trail hydration pack on back
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.32, 0.12), darkMetalMat);
  pack.position.set(0, 0.29, 0.13);
  pack.castShadow = true;
  torsoPivot.add(pack);

  // Jersey accent stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.23), accentMat);
  stripe.position.set(0, 0.34, -0.01);
  torsoPivot.add(stripe);

  // Head & Full-Face Downhill Helmet + Visor + Amber Goggles
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.58, -0.04);
  headPivot.rotation.x = -0.46; // looks forward down the trail!
  torsoPivot.add(headPivot);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 14), helmetMat);
  helmet.scale.set(0.95, 1.02, 1.15);
  helmet.castShadow = true;
  headPivot.add(helmet);

  // Chin guard
  const chinGuard = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.09, 0.14), helmetMat);
  chinGuard.position.set(0, -0.07, -0.11);
  chinGuard.rotation.x = 0.22;
  headPivot.add(chinGuard);

  // Helmet visor
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.025, 0.16), accentMat);
  visor.position.set(0, 0.095, -0.14);
  visor.rotation.x = 0.22;
  headPivot.add(visor);

  // Mirror-amber goggles
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.068, 0.04), goggleMat);
  goggles.position.set(0, 0.02, -0.148);
  headPivot.add(goggles);

  // Arms reaching forward to grips (subtle elbow bend)
  const armMat = jerseyMat;
  const gloveMat = darkMetalMat;
  for (const sSide of [-1, 1]) {
    const sh = [sSide * 0.22, 0.44, 0.0];
    const el = [sSide * 0.30, 0.26, -0.26];
    const ha = [sSide * 0.36, 0.09, -0.44];
    torsoPivot.add(createTube(sh, el, 0.056, 0.048, armMat, 8));
    torsoPivot.add(createTube(el, ha, 0.046, 0.036, armMat, 8));
    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), gloveMat);
    glove.position.set(...ha);
    torsoPivot.add(glove);
  }

  // Legs (hips -> knees -> shoes hovering near crank pedals)
  const buildLeg = (sSide) => {
    const lg = new THREE.Group();
    const upper = createTube([sSide * 0.11, 0, 0.06], [sSide * 0.15, -0.28, -0.11], 0.072, 0.056, pantsMat, 8);
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.058, 8, 8), darkMetalMat);
    knee.position.set(sSide * 0.15, -0.28, -0.11);
    const lower = createTube([sSide * 0.15, -0.28, -0.11], [sSide * 0.14, -0.58, 0.06], 0.055, 0.042, pantsMat, 8);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.065, 0.18), darkMetalMat);
    shoe.position.set(sSide * 0.14, -0.6, 0.02);
    lg.add(upper, knee, lower, shoe);
    return lg;
  };
  const legL = buildLeg(-1);
  const legR = buildLeg(1);
  riderPivot.add(legL, legR);

  // Subtle rear axle anchor point in world coordinates for dust particle emission
  const rearTireContactLocal = new THREE.Vector3(0, 0.06, wheelBaseHalf + 0.18);

  return {
    root,
    leanPivot,
    chassisGroup,
    frontWheel,
    rearWheel,
    steerPivot,
    forkLowerGroup,
    crankGroup,
    riderPivot,
    torsoPivot,
    legL,
    legR,

    getRearWheelWorldPos(out = new THREE.Vector3()) {
      out.copy(rearTireContactLocal);
      return leanPivot.localToWorld(out);
    },

    /**
     * Drives all animated mechanical & rider articulation from live physics state.
     */
    updateVisuals(state, dt) {
      // Wheel spin based on linear velocity / wheel radius
      const spin = (state.wheelSpinSpeed / wheelRadius) * dt;
      rearWheel.rotation.x -= spin;
      frontWheel.rotation.x -= spin;

      // Pedaling crank rotation when pushing throttle on ground
      if (state.grounded && state.throttle > 0.1 && state.speed < 27) {
        crankGroup.rotation.x -= state.throttle * 7.8 * dt;
        const pCycle = crankGroup.rotation.x;
        legL.position.y = Math.sin(pCycle) * 0.06;
        legR.position.y = -Math.sin(pCycle) * 0.06;
      } else {
        // Attack stance pedals level
        legL.position.y *= 0.85;
        legR.position.y *= 0.85;
      }

      // Handlebars turn sharply into corners (smooth visual damping)
      const targetSteer = -state.steerInput * 0.36;
      steerPivot.rotation.y += (targetSteer - steerPivot.rotation.y) * Math.min(1, dt * 16);

      // Telescopic front fork compression (0..FORK_TRAVEL)
      forkLowerGroup.position.y = state.forkCompression;
      chassisGroup.position.y = -state.forkCompression * 0.42;

      // Rider dynamic tuck & crouch (preloading jump or screaming down steep chutes!)
      const targetCrouch = state.isPreloading
        ? state.preloadAmount * 0.18
        : state.tuckAmount * 0.14;
      riderPivot.position.y += ((0.96 - targetCrouch) - riderPivot.position.y) * Math.min(1, dt * 12);
      riderPivot.position.z += ((0.14 + targetCrouch * 0.55) - riderPivot.position.z) * Math.min(1, dt * 10);

      const targetTorsoPitch = 0.56 + state.tuckAmount * 0.36 + (state.isPreloading ? state.preloadAmount * 0.25 : 0);
      torsoPivot.rotation.x += (targetTorsoPitch - torsoPivot.rotation.x) * Math.min(1, dt * 10);

      // Dynamic lean into turns + mid-air whip roll
      const targetRoll = state.visualRoll;
      leanPivot.rotation.z += (targetRoll - leanPivot.rotation.z) * Math.min(1, dt * 12);
      torsoPivot.rotation.z += (targetRoll * 0.32 - torsoPivot.rotation.z) * Math.min(1, dt * 9);
    },
  };
}
