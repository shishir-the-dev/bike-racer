import * as THREE from 'three';
import { PALETTE } from './config.js';
import { SeededRandom, ridgedFbm2D, fbm2D } from './noise.js';

/**
 * Builds the golden-hour atmospheric shader dome, illuminated high clouds,
 * drifting valley cloud sea far below the ridge, and layered distant alpine silhouettes.
 */
export function buildSkyAndAtmosphere(scene, renderer, centerHint = new THREE.Vector3(0, 120, -480)) {
  const sunDir = new THREE.Vector3(
    PALETTE.sunDirection.x,
    PALETTE.sunDirection.y,
    PALETTE.sunDirection.z
  ).normalize();

  // Custom atmospheric scattering sunset sky dome
  const skyGeo = new THREE.SphereGeometry(4200, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone() },
      uZenithColor: { value: new THREE.Color(PALETTE.skyZenith) },
      uMidColor: { value: new THREE.Color(PALETTE.skyMid) },
      uHorizonColor: { value: new THREE.Color(PALETTE.skyHorizon) },
      uGlowColor: { value: new THREE.Color(PALETTE.skyGlow) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform vec3 uZenithColor;
      uniform vec3 uMidColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uGlowColor;
      uniform float uTime;
      varying vec3 vWorldDir;

      // Simple smooth value noise for high altitude cirrus wisps
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * vnoise(p);
          p *= 2.08;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.35, 1.0);

        // Sky gradient: below horizon glows warm burnt amber -> horizon gold -> dusky rose -> twilight violet zenith
        float tHorizon = smoothstep(-0.18, 0.16, h);
        float tMid = smoothstep(0.05, 0.52, h);
        float tZenith = smoothstep(0.28, 0.92, h);

        vec3 belowCol = vec3(0.32, 0.14, 0.11);
        vec3 col = mix(belowCol, uHorizonColor, tHorizon);
        col = mix(col, uMidColor, tMid * 0.85);
        col = mix(col, uZenithColor, tZenith);

        // Solar Mie glow & golden horizon band
        float sunAmt = max(dot(dir, uSunDir), 0.0);
        float horizonBand = exp(-abs(h - 0.025) * 9.5);
        col += uGlowColor * horizonBand * (0.28 + 0.55 * pow(sunAmt, 3.0));
        col += vec3(1.0, 0.62, 0.25) * pow(sunAmt, 7.0) * 0.52;
        col += vec3(1.0, 0.84, 0.55) * pow(sunAmt, 52.0) * 0.95;

        // Crisp blazing sun disc (feeds subtle UnrealBloomPass)
        float sunDisc = smoothstep(0.9985, 0.99945, sunAmt);
        col += vec3(4.2, 2.55, 1.35) * sunDisc;

        // High altitude alpenglow cirrus wisps
        if (dir.y > 0.02) {
          vec2 cloudUv = dir.xz / (dir.y + 0.16) * 1.45 + vec2(uTime * 0.004, -uTime * 0.002);
          float c = fbm(cloudUv * vec2(1.4, 2.2));
          float wisps = smoothstep(0.49, 0.79, c) * smoothstep(0.02, 0.18, dir.y) * smoothstep(0.85, 0.22, dir.y);
          vec3 cloudLit = mix(vec3(0.42, 0.24, 0.30), vec3(1.25, 0.68, 0.34), pow(sunAmt, 1.8) * 0.82 + 0.18);
          col = mix(col, cloudLit, wisps * 0.58);
        }

        // Subtle stars high in the twilight zenith
        if (dir.y > 0.32) {
          vec2 sp = floor(dir.xz / (dir.y + 0.2) * 165.0);
          float st = hash(sp);
          if (st > 0.9972) {
            float fade = smoothstep(0.32, 0.78, dir.y) * (1.0 - pow(sunAmt, 0.8));
            col += vec3(0.85, 0.86, 1.0) * fade * (st - 0.9972) * 260.0;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  scene.add(skyMesh);

  // Bake environment map from the sunset sky dome so metallic bike parts & rocks reflect golden hour light
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(skyGeo.clone(), skyMat);
  envScene.add(envSky);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.72;
  pmrem.dispose();
  envSky.geometry.dispose();

  // Layered distant alpine mountain silhouette rings (feels thousands of feet up!)
  const mountainsGroup = new THREE.Group();
  mountainsGroup.position.set(centerHint.x, 0, centerHint.z);

  const ringSpecs = [
    { radius: 980, width: 320, baseHeight: -210, peakHeight: 360, color: 0x3b2a33, emissive: 0x261210, freq: 0.0042, seed: 12 },
    { radius: 1580, width: 480, baseHeight: -240, peakHeight: 510, color: 0x4c2d34, emissive: 0x381912, freq: 0.0031, seed: 47 },
    { radius: 2350, width: 640, baseHeight: -260, peakHeight: 680, color: 0x6b3a36, emissive: 0x4e2114, freq: 0.0022, seed: 89 },
  ];

  for (const spec of ringSpecs) {
    const segs = 180;
    const radialSegs = 2;
    const geo = new THREE.PlaneGeometry(Math.PI * 2, spec.width, segs, radialSegs);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i); // angle -PI..PI
      const v = pos.getY(i); // -width/2 .. +width/2
      const rowNorm = (v + spec.width * 0.5) / spec.width; // 0 = inner valley, 1 = outer base
      const ridgeProfile = 1.0 - Math.abs(rowNorm - 0.5) * 2.0; // sharp spine at middle

      const wx = Math.cos(u) * spec.radius;
      const wz = Math.sin(u) * spec.radius;

      // Extra dramatic peaks framing the valley ahead (-Z) and flanks
      const ridgeNoise = ridgedFbm2D((wx + spec.seed * 73) * spec.freq, (wz - spec.seed * 51) * spec.freq, 4);
      const broadNoise = fbm2D(wx * spec.freq * 0.45, wz * spec.freq * 0.45, 3) * 0.5 + 0.5;
      const height = spec.baseHeight + Math.pow(ridgeProfile, 0.85) * (spec.peakHeight * (0.38 + ridgeNoise * 0.72) * (0.75 + broadNoise * 0.4));

      const r = spec.radius + v;
      pos.setXYZ(i, Math.cos(u) * r, height, Math.sin(u) * r);
    }

    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: spec.color,
      emissive: spec.emissive,
      emissiveIntensity: 0.65,
      roughness: 0.96,
      metalness: 0.02,
      flatShading: true,
    });
    const ringMesh = new THREE.Mesh(geo, mat);
    ringMesh.receiveShadow = false;
    ringMesh.castShadow = false;
    mountainsGroup.add(ringMesh);
  }
  scene.add(mountainsGroup);

  // Rolling golden-amber cloud sea far below the ridge so players feel high altitude exposure
  const cloudSeaGeo = new THREE.PlaneGeometry(5800, 5800, 80, 80);
  cloudSeaGeo.rotateX(-Math.PI / 2);
  const cloudSeaMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone() },
      uColorLit: { value: new THREE.Color(0xf7a25a) },
      uColorShade: { value: new THREE.Color(0x523143) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vDist;
      varying float vHeight;
      void main() {
        vUv = uv;
        vec3 p = position;
        float w = sin(p.x * 0.008 + uTime * 0.08) * cos(p.z * 0.007 - uTime * 0.06) * 18.0;
        p.y += w;
        vHeight = w;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColorLit;
      uniform vec3 uColorShade;
      varying vec2 vUv;
      varying float vDist;
      varying float vHeight;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float sum = 0.0;
        float a = 0.52;
        for (int i = 0; i < 4; i++) {
          sum += a * noise(p);
          p *= 2.15;
          a *= 0.48;
        }
        return sum;
      }

      void main() {
        vec2 uv = vUv * 12.0 + vec2(uTime * 0.008, -uTime * 0.004);
        float c = fbm(uv);
        float density = smoothstep(0.32, 0.78, c);
        vec3 col = mix(uColorShade, uColorLit, smoothstep(0.28, 0.85, c + vHeight * 0.01));
        // Fade cleanly near far sky edge
        float radial = length(vUv - 0.5) * 2.0;
        float alpha = (0.62 + density * 0.34) * smoothstep(1.02, 0.48, radial);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const cloudSea = new THREE.Mesh(cloudSeaGeo, cloudSeaMat);
  cloudSea.position.set(centerHint.x, -45, centerHint.z);
  scene.add(cloudSea);

  // Subtle floating sunset mist wisps closer below the ridge for parallax depth
  const mistGroup = new THREE.Group();
  const rng = new SeededRandom(515);
  const mistCanvas = document.createElement('canvas');
  mistCanvas.width = 256;
  mistCanvas.height = 128;
  const mctx = mistCanvas.getContext('2d');
  const mg = mctx.createRadialGradient(128, 64, 8, 128, 64, 118);
  mg.addColorStop(0, 'rgba(255,180,115,0.28)');
  mg.addColorStop(0.55, 'rgba(220,118,74,0.14)');
  mg.addColorStop(1, 'rgba(180,82,60,0)');
  mctx.fillStyle = mg;
  mctx.fillRect(0, 0, 256, 128);
  const mistTex = new THREE.CanvasTexture(mistCanvas);

  const mistMat = new THREE.MeshBasicMaterial({
    map: mistTex,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < 28; i++) {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(rng.range(180, 340), rng.range(80, 140)), mistMat);
    const side = i % 2 === 0 ? 1 : -1;
    plane.position.set(
      centerHint.x + side * rng.range(95, 360),
      rng.range(-25, 165),
      centerHint.z + rng.range(-560, 560)
    );
    plane.rotation.x = -Math.PI * 0.44;
    plane.rotation.z = rng.range(-0.3, 0.3);
    mistGroup.add(plane);
  }
  scene.add(mistGroup);

  return {
    sunDir,
    update(time, cameraPos) {
      skyMat.uniforms.uTime.value = time;
      cloudSeaMat.uniforms.uTime.value = time;
      skyMesh.position.copy(cameraPos);
      skyMesh.position.y = cameraPos.y * 0.08; // subtle parallax anchor
    },
  };
}
