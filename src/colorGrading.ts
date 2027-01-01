import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { RENDER_CONFIG } from './renderConfig';

/**
 * Enhancement #6: Cinematic Color Grading Post-Processing Pass
 * - Analytic ACES Filmic tone-mapping curve
 * - Moody Cyberpunk Teal-and-Orange LUT split-toning
 * - Shadow crush, highlight roll-off, contrast & saturation tuning
 * - Subtle edge Vignette
 */
export function createColorGradingPass(): ShaderPass {
  const shader = {
    uniforms: {
      tDiffuse: { value: null },
      uStrength: { value: RENDER_CONFIG.colorGrading.cyberStrength },
      uExposure: { value: RENDER_CONFIG.colorGrading.exposure },
      uContrast: { value: RENDER_CONFIG.colorGrading.contrast },
      uSaturation: { value: RENDER_CONFIG.colorGrading.saturation },
      uVignetteStrength: { value: RENDER_CONFIG.colorGrading.vignetteStrength },
      uVignetteRadius: { value: RENDER_CONFIG.colorGrading.vignetteRadius },
      uDofStrength: { value: 0.0022 },
      uShadowTint: { value: new THREE.Vector3(0.02, 0.09, 0.13) },
      uHighlightTint: { value: new THREE.Vector3(1.06, 0.96, 0.88) },
      uAccentBoost: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      uniform float uStrength;
      uniform float uExposure;
      uniform float uContrast;
      uniform float uSaturation;
      uniform float uVignetteStrength;
      uniform float uVignetteRadius;
      uniform float uDofStrength;
      uniform vec3 uShadowTint;
      uniform vec3 uHighlightTint;
      uniform float uAccentBoost;

      varying vec2 vUv;

      // Narkowicz ACES Filmic Tone-Mapping Curve
      vec3 acesFilm(vec3 x) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
      }

      void main() {
        // Lightweight single-pass Depth of Field (keeps center combat zone crisp, softens far/edge bokeh)
        vec2 centered = vUv - 0.5;
        float dist = length(centered) * 1.4142;
        float dofMask = smoothstep(0.38, 1.15, dist) * uDofStrength;
        vec4 texel = texture2D(tDiffuse, vUv);
        if (dofMask > 0.0001) {
          vec3 blur = texel.rgb * 0.4;
          blur += texture2D(tDiffuse, vUv + vec2(dofMask, dofMask * 0.7)).rgb * 0.15;
          blur += texture2D(tDiffuse, vUv + vec2(-dofMask, dofMask * 0.7)).rgb * 0.15;
          blur += texture2D(tDiffuse, vUv + vec2(dofMask, -dofMask * 0.7)).rgb * 0.15;
          blur += texture2D(tDiffuse, vUv + vec2(-dofMask, -dofMask * 0.7)).rgb * 0.15;
          texel.rgb = blur;
        }
        vec3 col = max(texel.rgb * uExposure, vec3(0.0));

        // Tone-map through ACES Filmic for smooth highlight roll-off
        vec3 graded = acesFilm(col);

        // Compute perceptual luminance for split-toning
        float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));

        // Split-tone LUT (Cyberpunk teal-and-orange OR Desert terracotta-and-golden-amber)
        vec3 splitTone = graded;
        splitTone = mix(splitTone + uShadowTint * (1.0 - smoothstep(0.0, 0.52, luma)), splitTone, 0.45);
        splitTone = mix(splitTone, splitTone * uHighlightTint, smoothstep(0.45, 1.0, luma) * 0.55);

        // Gentle shadow crush & contrast curve
        splitTone = (splitTone - 0.5) * uContrast + 0.5;
        splitTone = max(splitTone, vec3(0.0));

        // Saturation control with selective punch on neon cyan/magenta/red plasma accents
        float maxC = max(splitTone.r, max(splitTone.g, splitTone.b));
        float minC = min(splitTone.r, min(splitTone.g, splitTone.b));
        float chroma = maxC - minC;
        float plasmaMask = smoothstep(0.28, 0.72, chroma);
        float sLuma = dot(splitTone, vec3(0.2126, 0.7152, 0.0722));
        splitTone = mix(vec3(sLuma), splitTone, uSaturation + plasmaMask * uAccentBoost);

        // Blend based on active arc strength
        vec3 outCol = mix(graded, splitTone, uStrength);

        // Subtle cinematic vignette
        float vig = 1.0 - smoothstep(uVignetteRadius * 0.65, uVignetteRadius + 0.45, dist) * uVignetteStrength;
        outCol *= clamp(vig, 0.25, 1.0);

        gl_FragColor = vec4(outCol, texel.a);
      }
    `,
  };

  return new ShaderPass(shader);
}
