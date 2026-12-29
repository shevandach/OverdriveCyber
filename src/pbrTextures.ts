import * as THREE from 'three';
import { RENDER_CONFIG } from './renderConfig';

export interface PBRMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  metalnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

/** Deterministic PRNG (Mulberry32) */
export function createSeededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;

  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);

  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, y: number, basePeriod: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * valueNoise2D(x * freq, y * freq, basePeriod * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return value / norm;
}

function configureTexture(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Converts a normalized grayscale height buffer [0..1] into a tangent-space Normal map canvas */
function heightToNormalCanvas(heights: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return heights[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel derivative
      const tl = sample(x - 1, y - 1);
      const l = sample(x - 1, y);
      const bl = sample(x - 1, y + 1);
      const t = sample(x, y - 1);
      const b = sample(x, y + 1);
      const tr = sample(x + 1, y - 1);
      const r = sample(x + 1, y);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * 1. Wet Asphalt PBR (Albedo, Normal, Roughness, Metallic, AO)
 * Puddles have very low roughness (~0.06) so both PMREM & Planar Reflection shine naturally.
 */
export function generateWetAsphaltPBR(size = RENDER_CONFIG.pbr.textureSize, isEmergency = false): PBRMapSet {
  const heights = new Float32Array(size * size);

  const albedoC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const metalC = document.createElement('canvas');
  const aoC = document.createElement('canvas');
  albedoC.width = roughC.width = metalC.width = aoC.width = size;
  albedoC.height = roughC.height = metalC.height = aoC.height = size;

  const aCtx = albedoC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;
  const mCtx = metalC.getContext('2d')!;
  const oCtx = aoC.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;

      const grit = fbm2D(u * 24, v * 24, 24, 11, 3);
      const puddleField = fbm2D(u * 4, v * 4, 4, 43, 4);
      const streak = fbm2D(u * 12, v * 3, 12, 71, 2);

      // Smooth mask where puddles collect (0 = dry asphalt, 1 = deep smooth puddle)
      const puddle = Math.max(0, Math.min(1, (puddleField - 0.44) * 4.5));
      const h = grit * (1 - puddle * 0.85) + 0.15 * puddle;
      heights[y * size + x] = h;

      // Dark wet asphalt tones
      const baseR = isEmergency ? 24 : 13;
      const baseG = isEmergency ? 10 : 18;
      const baseB = isEmergency ? 14 : 32;
      const shade = 0.7 + grit * 0.45 - puddle * 0.25 + streak * 0.12;

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.round(baseR * shade));
      aImg.data[idx + 1] = Math.min(255, Math.round(baseG * shade));
      aImg.data[idx + 2] = Math.min(255, Math.round(baseB * shade));
      aImg.data[idx + 3] = 255;

      // Roughness: puddles ~0.07 (very glossy), dry grit ~0.78
      const roughVal = Math.round((0.78 * (1 - puddle) + 0.07 * puddle) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;

      // Metallic: subtle sheen on wet streaks & puddles
      const metalVal = Math.round((0.08 + puddle * 0.26) * 255);
      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = metalVal;
      mImg.data[idx + 3] = 255;

      // Ambient Occlusion: darker in micro-crevices
      const aoVal = Math.round((0.68 + h * 0.32) * 255);
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = aoVal;
      oImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  // Subtle dashed road lane paint & expansion joints
  aCtx.fillStyle = isEmergency ? '#ff2a4d' : '#f5b82e';
  for (let y = 0; y < size; y += Math.floor(size / 4)) {
    aCtx.fillRect(size * 0.488, y + 14, size * 0.024, size * 0.13);
  }
  aCtx.strokeStyle = isEmergency ? 'rgba(255,30,60,0.2)' : 'rgba(0,220,255,0.14)';
  aCtx.lineWidth = 2;
  for (let y = 0; y < size; y += Math.floor(size / 4)) {
    aCtx.beginPath();
    aCtx.moveTo(0, y);
    aCtx.lineTo(size, y);
    aCtx.stroke();
  }

  const normalC = heightToNormalCanvas(heights, size, 2.2);

  return {
    map: configureTexture(albedoC, true),
    normalMap: configureTexture(normalC, false),
    roughnessMap: configureTexture(roughC, false),
    metalnessMap: configureTexture(metalC, false),
    aoMap: configureTexture(aoC, false),
  };
}

/**
 * 2. Weathered Brutalist Concrete PBR (Barriers, pillars, curbs, tunnel walls)
 */
export function generateConcretePBR(size = 256): PBRMapSet {
  const heights = new Float32Array(size * size);
  const albedoC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const metalC = document.createElement('canvas');
  const aoC = document.createElement('canvas');
  albedoC.width = roughC.width = metalC.width = aoC.width = size;
  albedoC.height = roughC.height = metalC.height = aoC.height = size;

  const aCtx = albedoC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;
  const mCtx = metalC.getContext('2d')!;
  const oCtx = aoC.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const n = fbm2D(u * 10, v * 10, 10, 131, 4);
      const grime = fbm2D(u * 4, v * 2, 4, 211, 3);
      const seamX = x % 64 < 2 ? 0.25 : 1.0;
      const seamY = y % 64 < 2 ? 0.25 : 1.0;
      const seam = Math.min(seamX, seamY);

      const h = n * seam;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const shade = (0.28 + n * 0.16) * (0.78 + grime * 0.22) * (0.65 + seam * 0.35);
      aImg.data[idx] = Math.round(shade * 165);
      aImg.data[idx + 1] = Math.round(shade * 175);
      aImg.data[idx + 2] = Math.round(shade * 195);
      aImg.data[idx + 3] = 255;

      const rough = Math.round((0.76 + (1 - grime) * 0.2) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = 16;
      mImg.data[idx + 3] = 255;

      const ao = Math.round((0.55 + h * 0.45) * 255);
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = ao;
      oImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  return {
    map: configureTexture(albedoC, true),
    normalMap: configureTexture(heightToNormalCanvas(heights, size, 1.8), false),
    roughnessMap: configureTexture(roughC, false),
    metalnessMap: configureTexture(metalC, false),
    aoMap: configureTexture(aoC, false),
  };
}

/**
 * 3. Brushed Metallic Hull PBR (Valkyrie-X armor hood, fenders, pillars, turret receivers)
 */
export function generateMetallicHullPBR(size = 256): PBRMapSet {
  const heights = new Float32Array(size * size);
  const albedoC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const metalC = document.createElement('canvas');
  const aoC = document.createElement('canvas');
  albedoC.width = roughC.width = metalC.width = aoC.width = size;
  albedoC.height = roughC.height = metalC.height = aoC.height = size;

  const aCtx = albedoC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;
  const mCtx = metalC.getContext('2d')!;
  const oCtx = aoC.getContext('2d')!;

  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const brush = fbm2D(u * 2, v * 48, 48, 307, 2);
      const panelEdge = x % 64 < 2 || y % 128 < 2 ? 0.35 : 1.0;

      const h = (0.45 + brush * 0.25) * panelEdge;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const val = (26 + brush * 18) * (0.65 + panelEdge * 0.35);
      aImg.data[idx] = Math.round(val * 0.85);
      aImg.data[idx + 1] = Math.round(val * 1.05);
      aImg.data[idx + 2] = Math.round(val * 1.45);
      aImg.data[idx + 3] = 255;

      const rough = Math.round((0.19 + brush * 0.18 + (1 - panelEdge) * 0.35) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      const metal = Math.round((0.86 + brush * 0.1) * 255);
      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = metal;
      mImg.data[idx + 3] = 255;

      const ao = Math.round((0.6 + panelEdge * 0.4) * 255);
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = ao;
      oImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  return {
    map: configureTexture(albedoC, true),
    normalMap: configureTexture(heightToNormalCanvas(heights, size, 1.6), false),
    roughnessMap: configureTexture(roughC, false),
    metalnessMap: configureTexture(metalC, false),
    aoMap: configureTexture(aoC, false),
  };
}

/**
 * 4. Skyscraper Facade PBR (Recessed glass windows vs matte concrete mullions + emissive mask)
 */
export function generateBuildingFacadePBR(accentHex: string, seed: number, width = 256, height = 512): PBRMapSet {
  const rand = createSeededRandom(seed);
  const heights = new Float32Array(width * height);

  const albedoC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  const metalC = document.createElement('canvas');
  const aoC = document.createElement('canvas');
  const emisC = document.createElement('canvas');
  albedoC.width = roughC.width = metalC.width = aoC.width = emisC.width = width;
  albedoC.height = roughC.height = metalC.height = aoC.height = emisC.height = height;

  const aCtx = albedoC.getContext('2d')!;
  const rCtx = roughC.getContext('2d')!;
  const mCtx = metalC.getContext('2d')!;
  const oCtx = aoC.getContext('2d')!;
  const eCtx = emisC.getContext('2d')!;

  // Base concrete mullions (raised = height 0.85, matte rough = 0.85)
  aCtx.fillStyle = '#0c1222';
  aCtx.fillRect(0, 0, width, height);
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, width, height);
  mCtx.fillStyle = '#262626';
  mCtx.fillRect(0, 0, width, height);
  oCtx.fillStyle = '#e0e0e0';
  oCtx.fillRect(0, 0, width, height);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, width, height);

  heights.fill(0.85);

  for (let y = 14; y < height - 16; y += 22) {
    for (let x = 12; x < width - 18; x += 26) {
      const r = rand();
      const winW = 16;
      const winH = 11;

      // Recessed glossy glass window (height 0.25, rough 0.12, metallic 0.72)
      rCtx.fillStyle = '#202020';
      rCtx.fillRect(x, y, winW, winH);
      mCtx.fillStyle = '#b8b8b8';
      mCtx.fillRect(x, y, winW, winH);
      oCtx.fillStyle = '#999999';
      oCtx.fillRect(x, y, winW, winH);

      for (let wy = y; wy < y + winH; wy++) {
        for (let wx = x; wx < x + winW; wx++) {
          heights[wy * width + wx] = 0.22;
        }
      }

      if (r < 0.26) {
        aCtx.fillStyle = accentHex;
        aCtx.fillRect(x, y, winW, winH);
        eCtx.fillStyle = accentHex;
        eCtx.fillRect(x, y, winW, winH);
      } else if (r < 0.4) {
        aCtx.fillStyle = '#ffbe0b';
        aCtx.fillRect(x, y, winW, winH);
        eCtx.fillStyle = '#ffbe0b';
        eCtx.fillRect(x, y, winW, winH);
      } else if (r < 0.62) {
        aCtx.fillStyle = '#1d2d52';
        aCtx.fillRect(x, y, winW, winH);
      }
    }
  }

  // Generate normal map using rectangular square height crop helper
  const normalC = document.createElement('canvas');
  normalC.width = width;
  normalC.height = height;
  const nCtx = normalC.getContext('2d')!;
  const nImg = nCtx.createImageData(width, height);
  const sample = (x: number, y: number): number => {
    const wx = Math.max(0, Math.min(width - 1, x));
    const wy = Math.max(0, Math.min(height - 1, y));
    return heights[wy * width + wx];
  };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * 2.2;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * 2.2;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const idx = (y * width + x) * 4;
      nImg.data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);

  return {
    map: configureTexture(albedoC, true),
    normalMap: configureTexture(normalC, false),
    roughnessMap: configureTexture(roughC, false),
    metalnessMap: configureTexture(metalC, false),
    aoMap: configureTexture(aoC, false),
    emissiveMap: configureTexture(emisC, true),
  };
}

/**
 * Generates a lightweight procedural cyberpunk gradient PMREM environment map
 * so metallic hulls and wet asphalt reflect realistic cyan/magenta/sky highlights.
 */
export function generateCyberEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const skyGeo = new THREE.SphereGeometry(20, 16, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {},
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec3 top = vec3(0.05, 0.08, 0.22);
        vec3 horizonCyan = vec3(0.0, 0.65, 0.9);
        vec3 horizonMag = vec3(0.85, 0.05, 0.72);
        float h = pow(1.0 - abs(d.y), 2.8);
        vec3 sideCol = mix(horizonCyan, horizonMag, smoothstep(-0.6, 0.6, d.x));
        vec3 col = mix(top, sideCol, h * 0.82);
        // Subtle overhead light band
        float overhead = pow(max(d.y, 0.0), 8.0) * 0.45;
        col += vec3(0.4, 0.75, 1.0) * overhead;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  const target = pmrem.fromScene(envScene, 0.04);
  skyGeo.dispose();
  skyMat.dispose();
  pmrem.dispose();
  return target.texture;
}
