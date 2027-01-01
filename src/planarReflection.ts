import * as THREE from 'three';
import { RENDER_CONFIG } from './renderConfig';

/**
 * Real-Time Half-Resolution (0.5x) Planar Reflection for Wet Cybercity Asphalt.
 * Uses a mirrored virtual camera, oblique puddle roughness masking, subtle rain ripples,
 * Fresnel grazing-angle fade, and fog distance attenuation.
 */
export class PlanarReflection {
  public mesh: THREE.Mesh;
  private renderTarget: THREE.WebGLRenderTarget;
  private mirrorCamera: THREE.PerspectiveCamera;
  private material: THREE.ShaderMaterial;
  private scrollOffset = 0;

  constructor(roughnessMap: THREE.Texture) {
    const scale = RENDER_CONFIG.planarReflection.resolutionScale;
    const w = Math.max(128, Math.floor(window.innerWidth * scale));
    const h = Math.max(128, Math.floor(window.innerHeight * scale));

    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
    });

    this.mirrorCamera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 340);

    const geo = new THREE.PlaneGeometry(16, 270);
    geo.rotateX(-Math.PI / 2);

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        tReflection: { value: this.renderTarget.texture },
        tRoughness: { value: roughnessMap },
        uTime: { value: 0 },
        uScrollV: { value: 0 },
        uReflectivity: { value: RENDER_CONFIG.planarReflection.reflectivity },
        uRippleSpeed: { value: RENDER_CONFIG.planarReflection.rippleSpeed },
        uRippleStrength: { value: RENDER_CONFIG.planarReflection.rippleStrength },
        uRoughFadePow: { value: RENDER_CONFIG.planarReflection.roughnessFadePower },
        uFadeDist: { value: RENDER_CONFIG.planarReflection.fadeDistance },
        uFresnelBias: { value: RENDER_CONFIG.planarReflection.fresnelBias },
        uFresnelPow: { value: RENDER_CONFIG.planarReflection.fresnelPower },
        uFogColor: { value: new THREE.Color(0x060918) },
      },
      vertexShader: /* glsl */ `
        varying vec4 vClipPos;
        varying vec3 vWorldPos;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPos = worldPosition.xyz;
          vClipPos = projectionMatrix * viewMatrix * worldPosition;
          gl_Position = vClipPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tReflection;
        uniform sampler2D tRoughness;
        uniform float uTime;
        uniform float uScrollV;
        uniform float uReflectivity;
        uniform float uRippleSpeed;
        uniform float uRippleStrength;
        uniform float uRoughFadePow;
        uniform float uFadeDist;
        uniform float uFresnelBias;
        uniform float uFresnelPow;
        uniform vec3 uFogColor;

        varying vec4 vClipPos;
        varying vec3 vWorldPos;
        varying vec2 vUv;

        void main() {
          // Sample scrolling wet asphalt roughness map (low roughness = glossy puddle)
          vec2 roadUv = vec2(vUv.x, fract(vUv.y * 9.0 + uScrollV));
          float rough = texture2D(tRoughness, roadUv).r;
          float puddleMask = clamp(1.0 - rough, 0.0, 1.0);
          puddleMask = pow(puddleMask, uRoughFadePow);

          // Subtle multi-directional rain-ripple distortion
          float r1 = sin(vWorldPos.x * 3.4 + uTime * uRippleSpeed * 2.1 + vWorldPos.z * 1.1);
          float r2 = cos(vWorldPos.z * 2.9 - uTime * uRippleSpeed * 1.7 + vWorldPos.x * 0.8);
          vec2 ripple = vec2(r1, r2) * uRippleStrength * (0.35 + puddleMask * 0.85);

          // Projected screen UV for mirrored render target (flip X/Y cleanly for planar mirror)
          vec2 ndc = (vClipPos.xy / max(vClipPos.w, 0.0001)) * 0.5 + 0.5;
          vec2 reflUv = clamp(vec2(ndc.x, 1.0 - ndc.y) + ripple, 0.002, 0.998);
          vec3 reflColor = texture2D(tReflection, reflUv).rgb;

          // Grazing-angle Fresnel response
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float ndv = max(dot(vec3(0.0, 1.0, 0.0), viewDir), 0.0);
          float fresnel = clamp(uFresnelBias + (1.0 - uFresnelBias) * pow(1.0 - ndv, uFresnelPow), 0.0, 1.0);

          // Distance attenuation into fog
          float dist = length(cameraPosition.xz - vWorldPos.xz);
          float distFade = clamp(1.0 - dist / uFadeDist, 0.0, 1.0);
          distFade = distFade * distFade;

          float alpha = uReflectivity * puddleMask * fresnel * distFade;
          vec3 finalCol = mix(uFogColor, reflColor, distFade);

          gl_FragColor = vec4(finalCol, alpha);
        }
      `,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.set(0, 0.018, -120);
    this.mesh.renderOrder = 1;
  }

  public setRoughnessMap(roughnessMap: THREE.Texture): void {
    this.material.uniforms.tRoughness.value = roughnessMap;
  }

  public setFogColor(hex: number): void {
    (this.material.uniforms.uFogColor.value as THREE.Color).setHex(hex);
  }

  public setParams(params: {
    reflectivity: number;
    rippleSpeed: number;
    rippleStrength: number;
    roughnessFadePower: number;
    fadeDistance: number;
    fresnelBias: number;
    fresnelPower: number;
  }): void {
    this.material.uniforms.uReflectivity.value = params.reflectivity;
    this.material.uniforms.uRippleSpeed.value = params.rippleSpeed;
    this.material.uniforms.uRippleStrength.value = params.rippleStrength;
    this.material.uniforms.uRoughFadePow.value = params.roughnessFadePower;
    this.material.uniforms.uFadeDist.value = params.fadeDistance;
    this.material.uniforms.uFresnelBias.value = params.fresnelBias;
    this.material.uniforms.uFresnelPow.value = params.fresnelPower;
  }

  public setVisible(visible: boolean): void {
    this.mesh.visible = visible && RENDER_CONFIG.planarReflection.enabled;
  }

  public resize(width: number, height: number): void {
    const scale = RENDER_CONFIG.planarReflection.resolutionScale;
    const w = Math.max(128, Math.floor(width * scale));
    const h = Math.max(128, Math.floor(height * scale));
    this.renderTarget.setSize(w, h);
    this.mirrorCamera.aspect = width / height;
    this.mirrorCamera.updateProjectionMatrix();
  }

  public update(elapsed: number, scrollZ: number): void {
    this.material.uniforms.uTime.value = elapsed;
    this.scrollOffset = scrollZ / 30; // Match 30-unit chunk repeat
    this.material.uniforms.uScrollV.value = this.scrollOffset;
  }

  /**
   * Renders the mirrored reflection buffer before the main composer pass.
   */
  public renderReflection(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
    hideDuringPass: THREE.Object3D[]
  ): void {
    if (!this.mesh.visible) return;

    this.mirrorCamera.fov = mainCamera.fov;
    this.mirrorCamera.aspect = mainCamera.aspect;
    this.mirrorCamera.updateProjectionMatrix();

    // Mirror camera position & pitch across ground plane y = 0
    this.mirrorCamera.position.set(mainCamera.position.x, -mainCamera.position.y, mainCamera.position.z);
    this.mirrorCamera.rotation.set(-mainCamera.rotation.x, mainCamera.rotation.y, -mainCamera.rotation.z);

    // Hide reflection overlay & road surface during mirror capture to prevent self-feedback
    const prevStates: boolean[] = [];
    this.mesh.visible = false;
    for (const obj of hideDuringPass) {
      prevStates.push(obj.visible);
      obj.visible = false;
    }

    const prevTarget = renderer.getRenderTarget();
    renderer.setRenderTarget(this.renderTarget);
    renderer.clear();
    renderer.render(scene, this.mirrorCamera);
    renderer.setRenderTarget(prevTarget);

    // Restore visibility
    for (let i = 0; i < hideDuringPass.length; i++) {
      hideDuringPass[i].visible = prevStates[i];
    }
    this.mesh.visible = true;
  }

  public dispose(): void {
    this.renderTarget.dispose();
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
