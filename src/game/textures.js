import * as THREE from 'three';
import { SeededRandom } from './noise.js';

function configureTexture(tex, repeatX = 1, repeatY = 1, isColor = true) {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Alpine packed dirt trail texture with subtle gravel, scree pebbles, and faint tire line.
 */
export function createTrailTextures() {
  const size = 512;
  const rng = new SeededRandom(101);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d');

  // Base earthy slate-ochre dirt gradient across trail width (center packed, edges rocky)
  const grad = cctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0.0, '#443c3a');
  grad.addColorStop(0.16, '#58483c');
  grad.addColorStop(0.38, '#6e5643');
  grad.addColorStop(0.5, '#765c47');
  grad.addColorStop(0.62, '#6d5542');
  grad.addColorStop(0.84, '#56463a');
  grad.addColorStop(1.0, '#423a38');
  cctx.fillStyle = grad;
  cctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#dcdcdc';
  rctx.fillRect(0, 0, size, size);

  // Subtle longitudinal tire ruts near center
  for (let i = 0; i < 48; i++) {
    const x = size * (0.28 + rng.next() * 0.44);
    const w = 4 + rng.next() * 14;
    const alpha = 0.04 + rng.next() * 0.06;
    cctx.fillStyle = rng.next() > 0.5 ? `rgba(42,30,22,${alpha})` : `rgba(145,112,84,${alpha})`;
    cctx.fillRect(x, 0, w, size);

    bctx.fillStyle = `rgba(96,96,96,${alpha * 2.2})`;
    bctx.fillRect(x, 0, w, size);
  }

  // Fine mineral grain & alpine scree pebbles (heavier toward edges)
  for (let i = 0; i < 5500; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const edgeFactor = Math.abs(x / size - 0.5) * 2;
    const radius = 0.6 + rng.next() * (1.2 + edgeFactor * 2.8);

    const shade = 48 + Math.floor(rng.next() * 78);
    const warm = Math.floor(rng.next() * 26);
    cctx.fillStyle = `rgba(${shade + warm},${shade + Math.floor(warm * 0.45)},${shade},${0.25 + rng.next() * 0.35})`;
    cctx.beginPath();
    cctx.arc(x, y, radius, 0, Math.PI * 2);
    cctx.fill();

    const bv = 100 + Math.floor(rng.next() * 120);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.42)`;
    bctx.beginPath();
    bctx.arc(x, y, radius, 0, Math.PI * 2);
    bctx.fill();

    const rv = 175 + Math.floor(rng.next() * 70);
    rctx.fillStyle = `rgba(${rv},${rv},${rv},0.3)`;
    rctx.fillRect(x, y, radius * 1.4, radius * 1.4);
  }

  // Larger rocky scree chunks along outer trail borders
  for (let i = 0; i < 240; i++) {
    const side = rng.next() > 0.5 ? 1 : -1;
    const x = side < 0 ? rng.range(0, size * 0.24) : rng.range(size * 0.76, size);
    const y = rng.next() * size;
    const rx = rng.range(3, 9);
    const ry = rng.range(2.5, 7);
    const lum = Math.floor(rng.range(58, 108));
    cctx.fillStyle = `rgb(${lum + 8},${lum + 2},${lum})`;
    cctx.beginPath();
    cctx.ellipse(x, y, rx, ry, rng.next() * Math.PI, 0, Math.PI * 2);
    cctx.fill();

    bctx.fillStyle = `rgba(225,225,225,0.65)`;
    bctx.beginPath();
    bctx.ellipse(x, y, rx, ry, rng.next() * Math.PI, 0, Math.PI * 2);
    bctx.fill();
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(colorCanvas), 1, 1, true),
    bumpMap: configureTexture(new THREE.CanvasTexture(bumpCanvas), 1, 1, false),
    roughnessMap: configureTexture(new THREE.CanvasTexture(roughCanvas), 1, 1, false),
  };
}

/**
 * Stratified jagged granite/slate alpine cliff texture.
 */
export function createRockTextures() {
  const size = 512;
  const rng = new SeededRandom(202);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  cctx.fillStyle = '#47403e';
  cctx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#7a7a7a';
  bctx.fillRect(0, 0, size, size);

  // Diagonal geological strata bands
  for (let i = 0; i < 90; i++) {
    const y = rng.next() * size;
    const h = 4 + rng.next() * 20;
    const v = 50 + Math.floor(rng.next() * 52);
    const r = v + Math.floor(rng.range(2, 16));
    const g = v + Math.floor(rng.range(-2, 8));
    const b = v + Math.floor(rng.range(-4, 6));
    cctx.fillStyle = `rgba(${r},${g},${b},0.34)`;
    cctx.fillRect(0, y, size, h);

    const bv = 60 + Math.floor(rng.next() * 140);
    bctx.fillStyle = `rgba(${bv},${bv},${bv},0.36)`;
    bctx.fillRect(0, y, size, h);
  }

  // Sharp fractures and angular lichen/rust flecks
  for (let i = 0; i < 240; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const len = 18 + rng.next() * 90;
    const ang = rng.range(-0.6, 0.6);
    cctx.strokeStyle = rng.next() > 0.3 ? 'rgba(22,19,20,0.48)' : 'rgba(130,96,74,0.22)';
    cctx.lineWidth = 1 + rng.next() * 2.5;
    cctx.beginPath();
    cctx.moveTo(x, y);
    cctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    cctx.stroke();

    bctx.strokeStyle = 'rgba(28,28,28,0.55)';
    bctx.lineWidth = 1.5 + rng.next() * 2.5;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    bctx.stroke();
  }

  // Fine stone grit
  for (let i = 0; i < 3500; i++) {
    const x = rng.next() * size;
    const y = rng.next() * size;
    const s = 1 + rng.next() * 3;
    const lum = 45 + Math.floor(rng.next() * 95);
    cctx.fillStyle = `rgba(${lum + 6},${lum + 2},${lum},0.18)`;
    cctx.fillRect(x, y, s, s);
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(colorCanvas), 1, 1, true),
    bumpMap: configureTexture(new THREE.CanvasTexture(bumpCanvas), 1, 1, false),
  };
}

/**
 * Weathered wooden bridge planks with slats, wood grain, seams, and bolts.
 */
export function createWoodTextures() {
  const size = 512;
  const rng = new SeededRandom(303);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  cctx.fillStyle = '#241812';
  cctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#181818';
  bctx.fillRect(0, 0, size, size);

  const planks = 10;
  const plankH = size / planks;

  for (let p = 0; p < planks; p++) {
    const y = p * plankH;
    const gap = 3;
    const r = Math.floor(rng.range(108, 138));
    const g = Math.floor(rng.range(78, 102));
    const b = Math.floor(rng.range(52, 70));
    cctx.fillStyle = `rgb(${r},${g},${b})`;
    cctx.fillRect(0, y + gap, size, plankH - gap * 1.6);

    bctx.fillStyle = '#a8a8a8';
    bctx.fillRect(0, y + gap, size, plankH - gap * 1.6);

    // Wood grain lines
    for (let gLine = 0; gLine < 28; gLine++) {
      const ly = y + gap + rng.next() * (plankH - gap * 2);
      cctx.fillStyle = rng.next() > 0.5 ? 'rgba(55,34,22,0.2)' : 'rgba(182,140,104,0.16)';
      cctx.fillRect(0, ly, size, 1 + rng.next() * 2);
      bctx.fillStyle = 'rgba(140,140,140,0.25)';
      bctx.fillRect(0, ly, size, 1.5);
    }

    // Nails / bolts near edges
    for (const nx of [36, size - 36]) {
      for (const dy of [14, plankH - 16]) {
        cctx.fillStyle = '#2d2825';
        cctx.beginPath();
        cctx.arc(nx, y + dy, 3.2, 0, Math.PI * 2);
        cctx.fill();
      }
    }
  }

  return {
    map: configureTexture(new THREE.CanvasTexture(colorCanvas), 1, 3, true),
    bumpMap: configureTexture(new THREE.CanvasTexture(bumpCanvas), 1, 3, false),
  };
}

/**
 * Knobby downhill MTB tire tread bump/albedo.
 */
export function createTireTexture() {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#18181a';
  ctx.fillRect(0, 0, size, size);

  const rows = 16;
  const rowH = size / rows;
  ctx.fillStyle = '#3c3c42';
  for (let i = 0; i < rows; i++) {
    const y = i * rowH;
    // Center alternating knobs
    const offset = (i % 2) * 14;
    ctx.fillRect(92 + offset, y + 3, 24, rowH - 6);
    ctx.fillRect(140 - offset, y + 3, 24, rowH - 6);
    // Aggressive shoulder knobs
    ctx.fillRect(18, y + 2, 26, rowH - 4);
    ctx.fillRect(size - 44, y + 2, 26, rowH - 4);
  }

  const tex = configureTexture(new THREE.CanvasTexture(canvas), 1, 4, false);
  return tex;
}

/**
 * Soft radial sprite texture for dust, flare glow, and embers.
 */
export function createSoftGlowTexture(innerRgba = 'rgba(255,255,255,1)', outerRgba = 'rgba(255,255,255,0)') {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0.0, innerRgba);
  g.addColorStop(0.32, innerRgba.replace(/,[\d.]+\)$/, ',0.55)'));
  g.addColorStop(0.68, innerRgba.replace(/,[\d.]+\)$/, ',0.16)'));
  g.addColorStop(1.0, outerRgba);

  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
