import * as THREE from 'three';
import { PBRMapSet } from './pbrTextures';
import { RENDER_CONFIG } from './renderConfig';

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
    value += amp * valueNoise2D(x * freq, y * freq, basePeriod * freq, seed + i * 101);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return value / norm;
}

function configureTex(canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function heightToNormal(heights: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const s = (x: number, y: number) => heights[(((y % size) + size) % size) * size + (((x % size) + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (s(x + 1, y - 1) + 2 * s(x + 1, y) + s(x + 1, y + 1) - (s(x - 1, y - 1) + 2 * s(x - 1, y) + s(x - 1, y + 1))) * strength;
      const dy = (s(x - 1, y + 1) + 2 * s(x, y + 1) + s(x + 1, y + 1) - (s(x - 1, y - 1) + 2 * s(x, y - 1) + s(x + 1, y - 1))) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** 1. Natural Wind-Rippled Desert Sand PBR (soft ochre dunes + subtle micro-grain sheen, NO harsh stripes!) */
export function generateDesertSandPBR(size = RENDER_CONFIG.desert.pbr.textureSize): PBRMapSet {
  const heights = new Float32Array(size * size);
  const aC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const mC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  aC.width = rC.width = mC.width = oC.width = size;
  aC.height = rC.height = mC.height = oC.height = size;
  const aCtx = aC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const mCtx = mC.getContext('2d')!;
  const oCtx = oC.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const macro = fbm2D(u * 4, v * 4, 4, 17, 4);
      const warp = macro * 0.65;
      // Very gentle soft wind ripples (low contrast so they look like real Sahara sand!)
      const ripple = Math.sin((v * 7 + warp) * Math.PI * 2) * 0.5 + 0.5;
      const grain = hash2D(x, y, 503);
      const sparkle = grain > 0.992 ? 1 : 0;

      const h = ripple * 0.32 + macro * 0.52 + grain * 0.16;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const shade = 0.90 + (macro - 0.5) * 0.14 + (ripple - 0.5) * 0.08 + (grain - 0.5) * 0.04 + sparkle * 0.10;
      // Muted natural golden-ochre sand (never glowing orange!)
      aImg.data[idx] = Math.min(255, Math.round(198 * shade));
      aImg.data[idx + 1] = Math.min(255, Math.round(160 * shade));
      aImg.data[idx + 2] = Math.min(255, Math.round(114 * shade));
      aImg.data[idx + 3] = 255;

      // High roughness (0.86-0.96) with delicate micro-sparkle specular highlights
      const rough = Math.round((sparkle ? 0.30 : 0.87 + (1 - ripple) * 0.08) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;

      const met = Math.round((sparkle ? 0.25 : 0.01) * 255);
      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = met;
      mImg.data[idx + 3] = 255;

      const ao = Math.round((0.88 + ripple * 0.10 + (macro - 0.5) * 0.04) * 255);
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = Math.min(255, ao);
      oImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  return {
    map: configureTex(aC, true),
    normalMap: configureTex(heightToNormal(heights, size, 1.05), false),
    roughnessMap: configureTex(rC, false),
    metalnessMap: configureTex(mC, false),
    aoMap: configureTex(oC, false),
  };
}

/** 2. Dusty Packed-Sand Track PBR (central wheel ruts + pebbles + mirage roughness mask) */
export function generateDesertTrackPBR(size = RENDER_CONFIG.desert.pbr.textureSize): PBRMapSet {
  const heights = new Float32Array(size * size);
  const aC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const mC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  aC.width = rC.width = mC.width = oC.width = size;
  aC.height = rC.height = mC.height = oC.height = size;
  const aCtx = aC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const mCtx = mC.getContext('2d')!;
  const oCtx = oC.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const grit = fbm2D(u * 20, v * 20, 20, 79, 3);
      const patch = fbm2D(u * 5, v * 5, 5, 97, 3);

      // Dual worn tire ruts along u ~ 0.30 and u ~ 0.70
      const rutL = Math.exp(-Math.pow((u - 0.3) * 14, 2));
      const rutR = Math.exp(-Math.pow((u - 0.7) * 14, 2));
      const rut = Math.min(1, rutL + rutR);
      const pebble = hash2D(x >> 1, y >> 1, 271) > 0.96 ? 1 : 0;

      const h = grit * (1 - rut * 0.65) + pebble * 0.35 - rut * 0.25;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const dark = 1.0 - rut * 0.22 + (patch - 0.5) * 0.14 + pebble * 0.08;
      aImg.data[idx] = Math.min(255, Math.round(156 * dark));
      aImg.data[idx + 1] = Math.min(255, Math.round(108 * dark));
      aImg.data[idx + 2] = Math.min(255, Math.round(68 * dark));
      aImg.data[idx + 3] = 255;

      // Packed ruts are smoother (reflects subtle mirage sheen!)
      const rough = Math.round((0.88 - rut * 0.42 - (patch > 0.62 ? 0.18 : 0)) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = Math.max(40, rough);
      rImg.data[idx + 3] = 255;

      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = Math.round(rut * 24);
      mImg.data[idx + 3] = 255;

      const ao = Math.round((0.72 + h * 0.28) * 255);
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = ao;
      oImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  return {
    map: configureTex(aC, true),
    normalMap: configureTex(heightToNormal(heights, size, 2.4), false),
    roughnessMap: configureTex(rC, false),
    metalnessMap: configureTex(mC, false),
    aoMap: configureTex(oC, false),
  };
}

/** 3. Stratified Sedimentary Sandstone PBR (muted earthy terracotta + dusty crevices, NO candy stripes!) */
export function generateSandstonePBR(size = 256): PBRMapSet {
  const heights = new Float32Array(size * size);
  const aC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const mC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  aC.width = rC.width = mC.width = oC.width = size;
  aC.height = rC.height = mC.height = oC.height = size;
  const aCtx = aC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const mCtx = mC.getContext('2d')!;
  const oCtx = oC.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = fbm2D(u * 4, v * 4, 4, 41, 4) * 0.38;
      // Soft irregular sedimentary bands (subtle earthy shifts, never high-contrast zebra lines!)
      const band1 = Math.sin((v * 4.0 + warp) * Math.PI * 2) * 0.5 + 0.5;
      const band2 = fbm2D(u * 2, v * 10, 10, 67, 3);
      const crack = fbm2D(u * 12, v * 12, 12, 83, 4);
      const dust = Math.max(0, 1.0 - crack * 1.45);
      const h = band1 * 0.28 + band2 * 0.34 + crack * 0.38;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const tone = 0.80 + (band1 - 0.5) * 0.14 + (band2 - 0.5) * 0.18 + (crack - 0.5) * 0.12;
      // Blend earthy terracotta rock with subtle dusty tan settled in crevices
      const rCol = 166 * tone + dust * 22;
      const gCol = 114 * tone + dust * 18;
      const bCol = 78 * tone + dust * 14;
      aImg.data[idx] = Math.min(255, Math.round(rCol));
      aImg.data[idx + 1] = Math.min(255, Math.round(gCol));
      aImg.data[idx + 2] = Math.min(255, Math.round(bCol));
      aImg.data[idx + 3] = 255;

      // High matte stone roughness (0.85–0.95)
      const rough = Math.round((0.86 + (1 - band2) * 0.09) * 255);
      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = rough;
      rImg.data[idx + 3] = 255;
      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = 4;
      mImg.data[idx + 3] = 255;
      const ao = Math.round((0.76 + h * 0.24) * 255);
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = ao;
      oImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  return {
    map: configureTex(aC, true),
    normalMap: configureTex(heightToNormal(heights, size, 1.5), false),
    roughnessMap: configureTex(rC, false),
    metalnessMap: configureTex(mC, false),
    aoMap: configureTex(oC, false),
  };
}

/** 4. Fibrous Cactus Bark PBR (vertical ribbed ridges) */
export function generateCactusBarkPBR(size = 256): PBRMapSet {
  const heights = new Float32Array(size * size);
  const aC = document.createElement('canvas');
  const rC = document.createElement('canvas');
  const mC = document.createElement('canvas');
  const oC = document.createElement('canvas');
  aC.width = rC.width = mC.width = oC.width = size;
  aC.height = rC.height = mC.height = oC.height = size;
  const aCtx = aC.getContext('2d')!;
  const rCtx = rC.getContext('2d')!;
  const mCtx = mC.getContext('2d')!;
  const oCtx = oC.getContext('2d')!;
  const aImg = aCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);
  const mImg = mCtx.createImageData(size, size);
  const oImg = oCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const rib = Math.sin(u * 12 * Math.PI * 2) * 0.5 + 0.5;
      const fiber = fbm2D(u * 8, v * 16, 16, 193, 2);
      const h = rib * 0.72 + fiber * 0.28;
      heights[y * size + x] = h;

      const idx = (y * size + x) * 4;
      const s = 0.75 + rib * 0.28 + (fiber - 0.5) * 0.12;
      aImg.data[idx] = Math.round(62 * s);
      aImg.data[idx + 1] = Math.round(112 * s);
      aImg.data[idx + 2] = Math.round(58 * s);
      aImg.data[idx + 3] = 255;

      rImg.data[idx] = rImg.data[idx + 1] = rImg.data[idx + 2] = Math.round((0.8 + (1 - rib) * 0.12) * 255);
      rImg.data[idx + 3] = 255;
      mImg.data[idx] = mImg.data[idx + 1] = mImg.data[idx + 2] = 0;
      mImg.data[idx + 3] = 255;
      oImg.data[idx] = oImg.data[idx + 1] = oImg.data[idx + 2] = Math.round((0.68 + rib * 0.32) * 255);
      oImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);
  oCtx.putImageData(oImg, 0, 0);

  return {
    map: configureTex(aC, true),
    normalMap: configureTex(heightToNormal(heights, size, 2.2), false),
    roughnessMap: configureTex(rC, false),
    metalnessMap: configureTex(mC, false),
    aoMap: configureTex(oC, false),
  };
}

/** Lightweight procedural Golden Desert Sky PMREM Environment Map */
export function generateDesertEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const skyGeo = new THREE.SphereGeometry(20, 16, 12);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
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
        vec3 zenith = vec3(0.58, 0.38, 0.24);
        vec3 horizon = vec3(0.95, 0.72, 0.44);
        vec3 ground = vec3(0.45, 0.24, 0.12);
        vec3 col = d.y >= 0.0
          ? mix(horizon, zenith, pow(d.y, 0.65))
          : mix(horizon, ground, pow(-d.y, 0.7));
        float sun = pow(max(dot(d, normalize(vec3(0.35, 0.32, -0.88))), 0.0), 18.0);
        col += vec3(1.1, 0.85, 0.45) * sun * 0.9;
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
