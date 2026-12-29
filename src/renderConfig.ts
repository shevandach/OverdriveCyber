/**
 * Centralized Rendering Pipeline Parameters
 * Tweak any value here to tune visual intensity vs. 60 FPS performance.
 */
export const RENDER_CONFIG = {
  instancing: {
    enabled: true,
    seed: 2089,
    antennasCount: 72,
    acUnitsCount: 96,
    streetLightsCount: 36,
    debrisCount: 110,
    scrollLength: 270, // Matches 9 chunks * 30 length
  },
  pbr: {
    textureSize: 512,
    asphaltNormalScale: 0.9,
    asphaltEnvIntensity: 1.15,
    concreteNormalScale: 0.8,
    concreteRoughness: 0.88,
    hullNormalScale: 0.65,
    hullMetalness: 0.9,
    hullRoughness: 0.28,
    hullEnvIntensity: 1.45,
    facadeNormalScale: 0.75,
    facadeEmissiveIntensity: 0.62,
  },
  planarReflection: {
    enabled: true,
    /** 0.35 = ultra-smooth 60 FPS buffer for laptops with integrated GPUs */
    resolutionScale: 0.35,
    reflectivity: 0.68,
    rippleSpeed: 1.8,
    rippleStrength: 0.0085,
    /** Higher = puddles reflect sharply, rough asphalt fades out faster */
    roughnessFadePower: 1.65,
    fadeDistance: 140,
    fresnelBias: 0.12,
    fresnelPower: 2.8,
  },
  bloom: {
    /** Selective HDR threshold so only emissive neon/cores glow smoothly */
    cyberThreshold: 0.68,
    cyberStrength: 0.64,
    cyberRadius: 0.52,
    naturalStrength: 0.04,
  },
  volumetric: {
    enabled: true,
    shaftCount: 10,
    intensity: 0.22,
    mistHeight: 16,
    scrollLength: 270,
  },
  colorGrading: {
    enabled: true,
    /** Moody Cyberpunk Teal-and-Orange mix (0 = off, 1 = full cinematic LUT) */
    cyberStrength: 0.78,
    naturalStrength: 0.18,
    exposure: 1.06,
    contrast: 1.12,
    saturation: 1.1,
    vignetteStrength: 0.34,
    vignetteRadius: 0.78,
  },
} as const;
