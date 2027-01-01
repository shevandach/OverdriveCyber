import * as THREE from 'three';
import { RENDER_CONFIG } from './renderConfig';

interface ShaftItem {
  mesh: THREE.Mesh;
  baseZ: number;
  phase: number;
}

/**
 * Lightweight Volumetric Light Shafts (God Rays) & Height Mist for Arc 1 (Cybercity).
 * Uses soft edge-attenuated additive GLSL cones/planes with zero depth-write overhead
 * so shafts blend seamlessly into fog and airborne rain without hurting 60 FPS.
 */
export class VolumetricLights {
  public group = new THREE.Group();
  private shafts: ShaftItem[] = [];
  private sharedMatCyan: THREE.ShaderMaterial;
  private sharedMatWarm: THREE.ShaderMaterial;
  private sharedMatRed: THREE.ShaderMaterial;
  private sharedMatDesertGold: THREE.ShaderMaterial;
  private scrollLength = RENDER_CONFIG.volumetric.scrollLength;

  constructor() {
    this.sharedMatCyan = this.createShaftMaterial(0x00d9ff, RENDER_CONFIG.volumetric.intensity);
    this.sharedMatWarm = this.createShaftMaterial(0xff9e3d, RENDER_CONFIG.volumetric.intensity * 0.72);
    this.sharedMatRed = this.createShaftMaterial(0xff1e45, RENDER_CONFIG.volumetric.intensity * 0.9);
    this.sharedMatDesertGold = this.createShaftMaterial(
      RENDER_CONFIG.desert.volumetric.colorHex,
      RENDER_CONFIG.desert.volumetric.intensity
    );

    if (!RENDER_CONFIG.volumetric.enabled) return;

    const count = RENDER_CONFIG.volumetric.shaftCount;
    const coneGeo = new THREE.ConeGeometry(4.6, RENDER_CONFIG.volumetric.mistHeight, 12, 1, true);
    coneGeo.translate(0, -RENDER_CONFIG.volumetric.mistHeight * 0.5, 0);

    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const mat = i % 3 === 0 ? this.sharedMatWarm : this.sharedMatCyan;
      const mesh = new THREE.Mesh(coneGeo, mat);
      const baseZ = -(i / count) * this.scrollLength;
      mesh.position.set(side * (6.2 + (i % 3) * 1.4), RENDER_CONFIG.volumetric.mistHeight - 1.5, baseZ);
      mesh.rotation.z = side * 0.34;
      mesh.rotation.x = 0.08;
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.shafts.push({ mesh, baseZ, phase: i * 1.17 });
    }
  }

  private createShaftMaterial(colorHex: number, intensity: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uIntensity: { value: intensity },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormalView = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uIntensity;
        uniform float uTime;

        varying vec2 vUv;
        varying vec3 vNormalView;
        varying vec3 vViewDir;

        void main() {
          // Vertical fade: strong near overhead light source, soft feather to wet road
          float verticalFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          // Grazing edge softness so cones never show hard silhouettes
          float edgeFade = pow(abs(dot(vNormalView, vViewDir)), 1.75);
          // Subtle airborne mist shimmer
          float shimmer = 0.85 + 0.15 * sin(vUv.y * 10.0 - uTime * 2.2);

          float alpha = verticalFade * edgeFade * shimmer * uIntensity;
          gl_FragColor = vec4(uColor * alpha, alpha);
        }
      `,
    });
  }

  public setEmergencyMode(emergency: boolean): void {
    for (let i = 0; i < this.shafts.length; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      this.shafts[i].mesh.rotation.z = side * 0.34;
      this.shafts[i].mesh.position.x = side * (6.2 + (i % 3) * 1.4);
      this.shafts[i].mesh.material = emergency
        ? this.sharedMatRed
        : i % 3 === 0
        ? this.sharedMatWarm
        : this.sharedMatCyan;
    }
  }

  /** Low-angle golden sunlight god rays piercing over dune crests onto the desert track */
  public setDesertMode(enabled: boolean): void {
    if (!enabled) {
      this.setEmergencyMode(false);
      return;
    }
    const tilt = RENDER_CONFIG.desert.volumetric.sunTilt;
    for (let i = 0; i < this.shafts.length; i++) {
      this.shafts[i].mesh.material = this.sharedMatDesertGold;
      this.shafts[i].mesh.rotation.z = tilt;
      this.shafts[i].mesh.position.x = 7.5 + (i % 3) * 2.2;
    }
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible && RENDER_CONFIG.volumetric.enabled;
  }

  public update(speed: number, dt: number, elapsed: number): void {
    if (!this.group.visible) return;
    this.sharedMatCyan.uniforms.uTime.value = elapsed;
    this.sharedMatWarm.uniforms.uTime.value = elapsed;
    this.sharedMatRed.uniforms.uTime.value = elapsed;
    this.sharedMatDesertGold.uniforms.uTime.value = elapsed;

    for (const s of this.shafts) {
      s.mesh.position.z += speed * dt;
      if (s.mesh.position.z > 20) {
        s.mesh.position.z -= this.scrollLength;
      }
    }
  }

  public dispose(): void {
    this.sharedMatCyan.dispose();
    this.sharedMatWarm.dispose();
    this.sharedMatRed.dispose();
    this.sharedMatDesertGold.dispose();
  }
}
