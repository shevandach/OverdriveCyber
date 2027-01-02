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
    hullEnvIntensity: 1.25,
    facadeNormalScale: 0.75,
    facadeEmissiveIntensity: 0.42,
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
    cyberThreshold: 0.88,
    cyberStrength: 0.28,
    cyberRadius: 0.35,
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
  desert: {
    instancing: {
      enabled: true,
      seed: 3089,
      bouldersCount: 120,
      cactiCount: 54,
      scrubTuftsCount: 140,
      debrisCount: 140,
      scrollLength: 270,
    },
    pbr: {
      textureSize: 512,
      sandNormalScale: 0.95,
      trackNormalScale: 1.05,
      boulderNormalScale: 1.1,
      cactusNormalScale: 0.85,
      envIntensity: 1.1,
    },
    mirageReflection: {
      enabled: true,
      reflectivity: 0.24,
      rippleSpeed: 2.6,
      rippleStrength: 0.014,
      roughnessFadePower: 1.25,
      fadeDistance: 155,
      fresnelBias: 0.08,
      fresnelPower: 3.4,
    },
    bloom: {
      /** Tight selective threshold so sky/sand stay matte while yellow eyes & plasma glow */
      threshold: 0.98,
      strength: 0.18,
      radius: 0.28,
    },
    volumetric: {
      enabled: true,
      intensity: 0.17,
      sunTilt: 0.68,
      colorHex: 0xffd58f,
    },
    colorGrading: {
      strength: 0.85,
      exposure: 1.0,
      contrast: 1.15,
      saturation: 0.96,
      vignetteStrength: 0.36,
      vignetteRadius: 0.78,
      /** Preserves glowing yellow eyes, cyan/magenta reticle & muzzle flashes against dusty sand */
      accentBoost: 0.22,
    },
    eagle: {
      instancedFeathersPerWing: 22,
      featherFlutterAmp: 0.085,
      featherFlutterSpeed: 7.5,
      dustTrailCount: 16,
      featherRoughness: 0.89,
      featherEnvIntensity: 0.45,
      beakRoughness: 0.34,
      beakEnvIntensity: 1.35,
      eyeClearcoat: 1.0,
      eyeEnvIntensity: 2.2,
      sssIntensity: 0.42,
      sssPower: 3.2,
      sssColorHex: 0xf4b668,
    },
    stage2Flyover: {
      enabled: true,
      triggerSec: 12.0,
      durationSec: 8.5,
      hoverAltitude: 15.5,
      flyoverSpeed: 11.5,
      ascentVelocity: 46.0,
      dustBurstIntensity: 1.0,
      shakeStrength: 0.55,
      camTiltOffsetY: 5.2,
    },
  },
} as const;
