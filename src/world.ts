import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ARCS, ArcId, StageId, getStageConfig } from './types';
import { RENDER_CONFIG } from './renderConfig';
import {
  PBRMapSet,
  generateBuildingFacadePBR,
  generateConcretePBR,
  generateCyberEnvMap,
  generateMetallicHullPBR,
  generateWetAsphaltPBR,
} from './pbrTextures';
import { CybercityInstancing } from './instancing';
import { PlanarReflection } from './planarReflection';
import { VolumetricLights } from './volumetric';
import { createColorGradingPass } from './colorGrading';

function makeBillboardTexture(title: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, '#050816');
  grad.addColorStop(1, '#101936');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle scanlines
  ctx.fillStyle = 'rgba(255,255,255,0.04)';
  for (let y = 0; y < 256; y += 6) ctx.fillRect(0, y, 512, 2);

  ctx.strokeStyle = accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);
  ctx.shadowColor = accent;
  ctx.shadowBlur = 18;
  ctx.fillStyle = accent;
  ctx.font = 'bold 54px Orbitron, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 256, 112);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 22px Rajdhani, sans-serif';
  ctx.fillText('NEO-VERIDIA // 2089', 256, 182);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeBuildingWindowTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#070b18';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 14; y < 500; y += 22) {
    for (let x = 12; x < 244; x += 26) {
      const r = Math.random();
      if (r < 0.28) {
        ctx.fillStyle = accentHex;
        ctx.fillRect(x, y, 16, 10);
      } else if (r < 0.42) {
        ctx.fillStyle = '#ffbe0b';
        ctx.fillRect(x, y, 16, 10);
      } else if (r < 0.56) {
        ctx.fillStyle = '#1d2d52';
        ctx.fillRect(x, y, 16, 10);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeRoadTexture(stageId: StageId): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = stageId === 3 ? '#18090e' : '#090e1c';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle wet asphalt streaks
  for (let i = 0; i < 60; i++) {
    ctx.fillStyle = `rgba(120, 220, 255, ${0.02 + Math.random() * 0.03})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 5, 40 + Math.random() * 90);
  }

  // Tech grid lines
  ctx.strokeStyle = stageId === 3 ? 'rgba(255,0,60,0.22)' : 'rgba(0,243,255,0.14)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 512; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Dashed center lane lines
  ctx.fillStyle = stageId === 3 ? '#ff003c' : '#ffbe0b';
  for (let y = 0; y < 512; y += 96) {
    ctx.fillRect(250, y, 12, 48);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export class WorldScene {
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public renderer: THREE.WebGLRenderer;
  public composer: EffectComposer;
  public bloomPass: UnrealBloomPass;
  public colorGradingPass: ShaderPass;

  public valkyrieGroup: THREE.Group;
  public gunLeft: THREE.Group;
  public gunRight: THREE.Group;
  public shieldDome: THREE.Mesh;
  public empWave: THREE.Mesh;
  public mysteryCore: THREE.Group;

  private gunLeftRecoil = 0;
  private gunRightRecoil = 0;
  private muzzleLightL: THREE.PointLight;
  private muzzleLightR: THREE.PointLight;

  private ambientLight: THREE.AmbientLight;
  private dirLight: THREE.DirectionalLight;
  private emergencyLight: THREE.PointLight;
  private envGroup: THREE.Group;
  private trackChunks: THREE.Group[] = [];
  private trafficStreaks: THREE.Mesh[] = [];
  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;
  private hiveTower: THREE.Group | null = null;

  private stageId: StageId = 1;
  private arcId: ArcId = 'cybercity';
  private scrollZ = 0;
  private shakeIntensity = 0;
  private nitroTimer = 0;
  private shockTimer = 0;
  private jumpOffsetY = 0;
  private jumpVelocity = 0;

  private windowTexCyan: THREE.CanvasTexture;
  private windowTexMagenta: THREE.CanvasTexture;
  private asphaltPBR: PBRMapSet;
  private asphaltEmergencyPBR: PBRMapSet;
  private concretePBR: PBRMapSet;
  private hullPBR: PBRMapSet;
  private facadeCyanPBR: PBRMapSet;
  private facadeMagentaPBR: PBRMapSet;
  private cyberEnvMap: THREE.Texture;
  private instancing: CybercityInstancing;
  private planarReflection: PlanarReflection;
  private volumetric: VolumetricLights;
  private roadMeshes: THREE.Object3D[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050814);
    this.scene.fog = new THREE.FogExp2(0x060918, 0.0095);

    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 340);
    this.camera.position.set(0, 2.3, 0);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    // Cap pixel ratio at 1.0 for rock-solid 60 FPS with zero frame drops
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
    // Tone-mapping handled cleanly inside Enhancement #6 Color Grading pass (prevents double ACES)
    this.renderer.toneMapping = THREE.NoToneMapping;

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Enhancement #4: Selective HDR threshold-based Bloom (half-res for 60 FPS)
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight / 2)),
      RENDER_CONFIG.bloom.cyberStrength,
      RENDER_CONFIG.bloom.cyberRadius,
      RENDER_CONFIG.bloom.cyberThreshold
    );
    this.composer.addPass(this.bloomPass);
    // Enhancement #6: Final ACES Filmic + Teal-and-Orange Color Grading LUT + Vignette
    this.colorGradingPass = createColorGradingPass();
    this.composer.addPass(this.colorGradingPass);

    this.ambientLight = new THREE.AmbientLight(0x263566, 1.65);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xa8f2ff, 1.9);
    this.dirLight.position.set(12, 28, 16);
    this.scene.add(this.dirLight);

    this.emergencyLight = new THREE.PointLight(0xff003c, 0, 80);
    this.emergencyLight.position.set(0, 6.5, -16);
    this.scene.add(this.emergencyLight);

    this.windowTexCyan = makeBuildingWindowTexture('#00f3ff');
    this.windowTexMagenta = makeBuildingWindowTexture('#ff00e5');

    // === Enhancements #1–#3: Full PBR Maps, PMREM EnvMap, GPU Instancing, 0.5x Planar Reflection ===
    this.asphaltPBR = generateWetAsphaltPBR(RENDER_CONFIG.pbr.textureSize, false);
    this.asphaltEmergencyPBR = generateWetAsphaltPBR(RENDER_CONFIG.pbr.textureSize, true);
    this.concretePBR = generateConcretePBR(256);
    this.hullPBR = generateMetallicHullPBR(256);
    this.facadeCyanPBR = generateBuildingFacadePBR('#00f3ff', 101);
    this.facadeMagentaPBR = generateBuildingFacadePBR('#ff00e5', 202);
    this.cyberEnvMap = generateCyberEnvMap(this.renderer);
    this.scene.environment = this.cyberEnvMap;

    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.instancing = new CybercityInstancing(this.concretePBR, this.hullPBR);
    this.scene.add(this.instancing.group);

    this.planarReflection = new PlanarReflection(this.asphaltPBR.roughnessMap);
    this.scene.add(this.planarReflection.mesh);

    // Enhancement #5: Volumetric Light Shafts (God Rays)
    this.volumetric = new VolumetricLights();
    this.scene.add(this.volumetric.group);

    // Flying traffic light streaks
    for (let i = 0; i < 16; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const color = i % 3 === 0 ? 0xff003c : i % 3 === 1 ? 0x00f3ff : 0xffbe0b;
      const streak = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 0.14, 4.5 + Math.random() * 4),
        new THREE.MeshBasicMaterial({ color })
      );
      streak.position.set(
        side * (10 + Math.random() * 14),
        9 + Math.random() * 16,
        -Math.random() * 220
      );
      this.scene.add(streak);
      this.trafficStreaks.push(streak);
    }

    // === Upgraded Valkyrie-X 3D Armored Cockpit & Hood ===
    this.valkyrieGroup = new THREE.Group();
    this.scene.add(this.valkyrieGroup);

    const armorMat = new THREE.MeshStandardMaterial({
      map: this.hullPBR.map,
      normalMap: this.hullPBR.normalMap,
      normalScale: new THREE.Vector2(RENDER_CONFIG.pbr.hullNormalScale, RENDER_CONFIG.pbr.hullNormalScale),
      roughnessMap: this.hullPBR.roughnessMap,
      metalnessMap: this.hullPBR.metalnessMap,
      aoMap: this.hullPBR.aoMap,
      metalness: RENDER_CONFIG.pbr.hullMetalness,
      roughness: RENDER_CONFIG.pbr.hullRoughness,
      envMapIntensity: RENDER_CONFIG.pbr.hullEnvIntensity,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      map: this.hullPBR.map,
      normalMap: this.hullPBR.normalMap,
      roughnessMap: this.hullPBR.roughnessMap,
      metalnessMap: this.hullPBR.metalnessMap,
      metalness: 0.92,
      roughness: 0.34,
      envMapIntensity: 1.25,
    });

    // Sculpted center hood + angled side fenders
    const hoodCenter = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.36, 3.6), armorMat);
    hoodCenter.position.set(0, 0.9, -2.3);
    this.valkyrieGroup.add(hoodCenter);

    for (const side of [-1, 1]) {
      const fender = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.42, 3.4), darkMetal);
      fender.position.set(side * 1.48, 0.98, -2.15);
      fender.rotation.z = side * -0.18;
      this.valkyrieGroup.add(fender);

      // Hood air intake vents
      const vent = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.08, 0.9),
        new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
      );
      vent.position.set(side * 0.72, 1.09, -2.6);
      this.valkyrieGroup.add(vent);
    }

    // Front glowing bumper trim
    const trimCyan = new THREE.Mesh(
      new THREE.BoxGeometry(3.6, 0.07, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x00f3ff })
    );
    trimCyan.position.set(0, 1.09, -4.08);
    this.valkyrieGroup.add(trimCyan);

    // Dashboard console
    const dash = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.34, 0.9), armorMat);
    dash.position.set(0, 1.18, -1.25);
    this.valkyrieGroup.add(dash);

    // Physical 3D glowing red Overdrive button on center console
    const odBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.28, 0.12, 16), darkMetal);
    odBase.position.set(0, 1.36, -1.25);
    this.valkyrieGroup.add(odBase);
    const odCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.19, 0.12, 16),
      new THREE.MeshBasicMaterial({ color: 0xff003c })
    );
    odCap.position.set(0, 1.44, -1.25);
    this.valkyrieGroup.add(odCap);

    // Windshield roll-cage pillars
    const pillarGeo = new THREE.BoxGeometry(0.15, 2.35, 0.16);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, armorMat);
      pillar.position.set(side * 2.38, 2.02, -1.65);
      pillar.rotation.z = side * 0.22;
      this.valkyrieGroup.add(pillar);

      const neonRail = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 2.2, 0.05),
        new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
      );
      neonRail.position.set(side * 2.28, 2.02, -1.58);
      neonRail.rotation.z = side * 0.22;
      this.valkyrieGroup.add(neonRail);
    }

    // Dual Upgraded Plasma Light-Gun Turrets
    this.gunLeft = this.createTurret(0x00f3ff);
    this.gunLeft.position.set(-1.35, 1.28, -1.72);
    this.valkyrieGroup.add(this.gunLeft);

    this.gunRight = this.createTurret(0xff00e5);
    this.gunRight.position.set(1.35, 1.28, -1.72);
    this.valkyrieGroup.add(this.gunRight);

    // Muzzle flash point lights
    this.muzzleLightL = new THREE.PointLight(0x00f3ff, 0, 14);
    this.muzzleLightL.position.set(-1.35, 1.35, -3.1);
    this.valkyrieGroup.add(this.muzzleLightL);

    this.muzzleLightR = new THREE.PointLight(0xff00e5, 0, 14);
    this.muzzleLightR.position.set(1.35, 1.35, -3.1);
    this.valkyrieGroup.add(this.muzzleLightR);

    // Shock Shield Dome
    this.shieldDome = new THREE.Mesh(
      new THREE.SphereGeometry(4.6, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffbe0b,
        wireframe: true,
        transparent: true,
        opacity: 0,
      })
    );
    this.shieldDome.position.set(0, 1.5, -1.6);
    this.valkyrieGroup.add(this.shieldDome);

    // Expanding 3D EMP Shockwave Sphere (for Victory Outro)
    this.empWave = new THREE.Mesh(
      new THREE.SphereGeometry(1.5, 28, 20),
      new THREE.MeshBasicMaterial({
        color: 0x00ffaa,
        wireframe: true,
        transparent: true,
        opacity: 0,
      })
    );
    this.empWave.position.set(0, 6, -18);
    this.scene.add(this.empWave);

    // Mysterious Awakening Core / Sky Rift (Cybercity Part 2 Cliffhanger)
    this.mysteryCore = new THREE.Group();
    const eyeCore = new THREE.Mesh(
      new THREE.SphereGeometry(5.5, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0x16021a })
    );
    this.mysteryCore.add(eyeCore);
    const iris = new THREE.Mesh(
      new THREE.SphereGeometry(3.1, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xff0044 })
    );
    iris.position.set(0, 0, 3.6);
    this.mysteryCore.add(iris);
    const riftRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(8.5, 0.42, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0xff0055 })
    );
    this.mysteryCore.add(riftRing1);
    const riftRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(11.5, 0.3, 10, 36),
      new THREE.MeshBasicMaterial({ color: 0xc026d3 })
    );
    riftRing2.rotation.x = Math.PI / 3;
    this.mysteryCore.add(riftRing2);
    this.mysteryCore.position.set(0, 14, -68);
    this.mysteryCore.scale.setScalar(0.01);
    this.mysteryCore.visible = false;
    this.scene.add(this.mysteryCore);

    // Rain particle system (optimized count for smooth 60 FPS)
    const rainCount = 450;
    this.rainPositions = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      this.rainPositions[i * 3] = (Math.random() - 0.5) * 52;
      this.rainPositions[i * 3 + 1] = Math.random() * 28;
      this.rainPositions[i * 3 + 2] = -Math.random() * 95;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0x7ae8ff,
      size: 0.24,
      transparent: true,
      opacity: 0.48,
    });
    this.rainPoints = new THREE.Points(rainGeo, rainMat);
    this.scene.add(this.rainPoints);

    window.addEventListener('resize', this.onResize);
    this.buildStage(1);
  }

  private createTurret(neonColor: number): THREE.Group {
    const g = new THREE.Group();
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x1a243a, metalness: 0.9, roughness: 0.2 });
    const glowMat = new THREE.MeshBasicMaterial({ color: neonColor });

    // Main receiver
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 1.35), housingMat);
    body.position.z = -0.45;
    g.add(body);

    // Dual cooling fins
    for (const sy of [-0.14, 0.14]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.65), glowMat);
      fin.position.set(0, sy, -0.55);
      g.add(fin);
    }

    // Twin plasma barrels
    for (const sx of [-0.09, 0.09]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.062, 1.15, 8), housingMat);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(sx, 0, -1.0);
      g.add(barrel);

      const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.16, 8), glowMat);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(sx, 0, -1.52);
      g.add(tip);
    }

    // Plasma energy core
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), glowMat);
    core.position.set(0, 0.14, -0.3);
    g.add(core);
    return g;
  }

  public triggerGunRecoil(playerId: 1 | 2): void {
    if (playerId === 1) {
      this.gunLeftRecoil = 0.22;
      this.muzzleLightL.intensity = 5.5;
    } else {
      this.gunRightRecoil = 0.22;
      this.muzzleLightR.intensity = 5.5;
    }
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass.setSize(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight / 2));
    this.planarReflection.resize(window.innerWidth, window.innerHeight);
  };

  public buildStage(stageId: StageId, arcId: ArcId = this.arcId): void {
    this.stageId = stageId;
    this.arcId = arcId;
    const cfg = getStageConfig(arcId, stageId);
    const arc = ARCS[arcId];
    this.scene.background = new THREE.Color(cfg.fogColor);
    this.scene.fog = new THREE.FogExp2(cfg.fogColor, arcId === 'desert' ? 0.012 : stageId === 3 ? 0.0125 : 0.0092);
    this.ambientLight.color.setHex(cfg.ambientColor);
    this.ambientLight.intensity = arcId === 'cybercity' ? 1.65 : 1.35;
    this.dirLight.color.setHex(
      arcId === 'desert' ? 0xfff0cc : arcId === 'glacier' ? 0xf2f8ff : arcId === 'jungle' ? 0xf0f7e6 : 0xa8f2ff
    );
    this.dirLight.intensity = arcId === 'cybercity' ? 1.9 : 1.65;
    // Keep neon bloom, PMREM env, GPU instancing, volumetric shafts & planar reflection strictly in Cybercity!
    const isCyber = arcId === 'cybercity';
    this.bloomPass.strength = isCyber ? RENDER_CONFIG.bloom.cyberStrength : RENDER_CONFIG.bloom.naturalStrength;
    this.bloomPass.threshold = isCyber ? RENDER_CONFIG.bloom.cyberThreshold : 0.92;
    this.colorGradingPass.uniforms.uStrength.value = isCyber
      ? RENDER_CONFIG.colorGrading.cyberStrength
      : RENDER_CONFIG.colorGrading.naturalStrength;
    this.scene.environment = isCyber ? this.cyberEnvMap : null;
    this.instancing.setVisible(isCyber && stageId !== 3);
    this.volumetric.setVisible(isCyber);
    this.volumetric.setEmergencyMode(stageId === 3);
    this.planarReflection.setVisible(isCyber);
    this.planarReflection.setFogColor(cfg.fogColor);
    const activeAsphalt = stageId === 3 ? this.asphaltEmergencyPBR : this.asphaltPBR;
    this.planarReflection.setRoughnessMap(activeAsphalt.roughnessMap);
    this.roadMeshes = [];
    this.emergencyLight.intensity = cfg.emergencyLight ? 4.5 : 0;
    (this.rainPoints.material as THREE.PointsMaterial).color.setHex(arc.weatherColor);

    for (const c of this.trackChunks) {
      this.envGroup.remove(c);
    }
    this.trackChunks = [];
    if (this.hiveTower) {
      this.envGroup.remove(this.hiveTower);
      this.hiveTower = null;
    }

    const chunkLength = 30;
    const numChunks = 9;
    const roadTex = makeRoadTexture(stageId);
    const billboards = [
      makeBillboardTexture('HIVE-9 ALERT', '#ff003c'),
      makeBillboardTexture('CYBER RAMEN', '#00f3ff'),
      makeBillboardTexture('VALKYRIE-X', '#ff00e5'),
      makeBillboardTexture('EMP SECTOR', '#ffbe0b'),
    ];

    const roadBaseColor =
      arcId === 'jungle'
        ? 0x574636
        : arcId === 'desert'
        ? 0x9c724b
        : arcId === 'glacier'
        ? 0x8fb5cf
        : 0xffffff;

    for (let i = 0; i < numChunks; i++) {
      const chunk = new THREE.Group();
      chunk.position.z = -i * chunkLength;

      const roadWidth = stageId === 4 ? 26 : 16;
      const road = new THREE.Mesh(
        new THREE.PlaneGeometry(roadWidth, chunkLength),
        arcId === 'cybercity'
          ? new THREE.MeshStandardMaterial({
              map: activeAsphalt.map,
              normalMap: activeAsphalt.normalMap,
              normalScale: new THREE.Vector2(RENDER_CONFIG.pbr.asphaltNormalScale, RENDER_CONFIG.pbr.asphaltNormalScale),
              roughnessMap: activeAsphalt.roughnessMap,
              metalnessMap: activeAsphalt.metalnessMap,
              aoMap: activeAsphalt.aoMap,
              metalness: 0.35,
              roughness: 1.0,
              envMapIntensity: RENDER_CONFIG.pbr.asphaltEnvIntensity,
            })
          : new THREE.MeshStandardMaterial({
              color: roadBaseColor,
              metalness: arcId === 'glacier' ? 0.35 : 0.08,
              roughness: arcId === 'glacier' ? 0.32 : arcId === 'desert' ? 0.88 : 0.82,
            })
      );
      road.rotation.x = -Math.PI / 2;
      chunk.add(road);
      if (arcId === 'cybercity') this.roadMeshes.push(road);

      // Glowing neon lane strips ONLY in Cybercity!
      if (arcId === 'cybercity') {
        const stripColor = stageId === 3 ? 0xff003c : stageId === 4 ? 0xb026ff : 0x00f3ff;
        const stripRightColor = stageId === 3 ? 0xff003c : 0xff00e5;

        const leftStrip = new THREE.Mesh(
          new THREE.PlaneGeometry(0.28, chunkLength),
          new THREE.MeshBasicMaterial({ color: stripColor })
        );
        leftStrip.rotation.x = -Math.PI / 2;
        leftStrip.position.set(-roadWidth * 0.42, 0.02, 0);
        chunk.add(leftStrip);

        const rightStrip = new THREE.Mesh(
          new THREE.PlaneGeometry(0.28, chunkLength),
          new THREE.MeshBasicMaterial({ color: stripRightColor })
        );
        rightStrip.rotation.x = -Math.PI / 2;
        rightStrip.position.set(roadWidth * 0.42, 0.02, 0);
        chunk.add(rightStrip);
      }

      if (arcId === 'jungle') {
        // === ARC 2: LEMBAH HUTAN BASAH (Natural Rainforest — NO Neon!) ===
        for (const side of [-1, 1]) {
          const trunk = new THREE.Mesh(
            new THREE.CylinderGeometry(0.95, 1.35, 18, 7),
            new THREE.MeshStandardMaterial({ color: 0x3b2c1e, roughness: 0.95 })
          );
          trunk.position.set(side * 11.2, 9, -4);
          chunk.add(trunk);

          const crown = new THREE.Mesh(
            new THREE.DodecahedronGeometry(5.2, 0),
            new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0x265c33 : 0x31703e, roughness: 0.9 })
          );
          crown.position.set(side * 10.2, 16.5, -4);
          chunk.add(crown);

          // Natural hanging brown/green forest vines
          const vine = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.14, 11, 5),
            new THREE.MeshStandardMaterial({ color: 0x2e542e, roughness: 0.95 })
          );
          vine.position.set(side * 8.4, 10.0, -1);
          vine.rotation.z = side * 0.15;
          chunk.add(vine);

          // Weathered wooden bridge guardrail
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(0.38, 1.05, chunkLength),
            new THREE.MeshStandardMaterial({ color: 0x453526, roughness: 0.95 })
          );
          rail.position.set(side * 8.1, 0.52, 0);
          chunk.add(rail);
        }
        if (i % 2 === 0) {
          const canopyArch = new THREE.Mesh(
            new THREE.BoxGeometry(17.5, 0.85, 1.6),
            new THREE.MeshStandardMaterial({ color: 0x2d4a2b, roughness: 0.95 })
          );
          canopyArch.position.set(0, 12.2, 0);
          chunk.add(canopyArch);
        }
      } else if (arcId === 'desert') {
        // === ARC 3: PADANG PASIR (Natural Sunlit Desert — NO Neon!) ===
        for (const side of [-1, 1]) {
          const h = 10 + ((i * 7 + (side > 0 ? 3 : 1)) % 14);
          const rock = new THREE.Mesh(
            new THREE.ConeGeometry(5.8, h, 5),
            new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xb56b3a : 0x9c572d, roughness: 0.96 })
          );
          rock.position.set(side * 15.5, h / 2 - 1, -3);
          chunk.add(rock);

          if (stageId === 1 || stageId === 4 || i % 2 === 0) {
            const panel = new THREE.Mesh(
              new THREE.BoxGeometry(4.2, 0.16, 2.8),
              new THREE.MeshStandardMaterial({ color: 0x2c4257, metalness: 0.45, roughness: 0.42 })
            );
            panel.position.set(side * 10.2, 2.2, -9);
            panel.rotation.z = side * -0.45;
            panel.rotation.x = 0.2;
            chunk.add(panel);
          }

          // Matte weathered desert concrete roadside bollards
          const marker = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 1.4, 0.45),
            new THREE.MeshStandardMaterial({ color: 0xc29e76, roughness: 0.95 })
          );
          marker.position.set(side * 8.4, 0.7, -5);
          chunk.add(marker);
        }
        if (stageId === 3) {
          const rib = new THREE.Mesh(
            new THREE.TorusGeometry(9.8, 0.65, 8, 16, Math.PI),
            new THREE.MeshStandardMaterial({ color: 0x8a4e2b, roughness: 0.95 })
          );
          rib.position.set(0, 0.5, 0);
          chunk.add(rib);
        }
      } else if (arcId === 'glacier') {
        // === ARC 4: GLETSER BEKU (Natural Arctic Daylight — NO Neon!) ===
        for (const side of [-1, 1]) {
          const spireH = 14 + ((i * 9 + (side > 0 ? 4 : 2)) % 18);
          const spire = new THREE.Mesh(
            new THREE.ConeGeometry(3.8, spireH, 4),
            new THREE.MeshStandardMaterial({
              color: i % 2 === 0 ? 0xd4e8f7 : 0x99bfd9,
              metalness: 0.12,
              roughness: 0.45,
            })
          );
          spire.position.set(side * 13.0, spireH / 2 - 1, -2);
          spire.rotation.z = side * 0.12;
          chunk.add(spire);

          // Snowbank roadside barrier
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(0.95, 1.15, chunkLength),
            new THREE.MeshStandardMaterial({ color: 0xe6f2fa, roughness: 0.85 })
          );
          rail.position.set(side * 8.4, 0.55, 0);
          chunk.add(rail);
        }

        // Natural icy arch overhead in Stage 2
        if (stageId === 2 && i % 2 === 0) {
          const iceArch = new THREE.Mesh(
            new THREE.TorusGeometry(13.0, 1.25, 6, 18, Math.PI),
            new THREE.MeshStandardMaterial({ color: 0xc2dced, roughness: 0.55 })
          );
          iceArch.position.set(0, 3.0, -5);
          chunk.add(iceArch);
        }
      } else if (stageId === 1) {
        for (const side of [-1, 1]) {
          const h = 22 + ((i * 7 + (side > 0 ? 5 : 2)) % 22);
          const facade = (i + (side > 0 ? 1 : 0)) % 2 === 0 ? this.facadeCyanPBR : this.facadeMagentaPBR;
          const bldg = new THREE.Mesh(
            new THREE.BoxGeometry(8.5, h, chunkLength - 1.5),
            new THREE.MeshStandardMaterial({
              map: facade.map,
              normalMap: facade.normalMap,
              normalScale: new THREE.Vector2(RENDER_CONFIG.pbr.facadeNormalScale, RENDER_CONFIG.pbr.facadeNormalScale),
              roughnessMap: facade.roughnessMap,
              metalnessMap: facade.metalnessMap,
              aoMap: facade.aoMap,
              emissiveMap: facade.emissiveMap,
              emissive: new THREE.Color(0xffffff),
              emissiveIntensity: RENDER_CONFIG.pbr.facadeEmissiveIntensity,
              roughness: 1.0,
              metalness: 0.7,
            })
          );
          bldg.position.set(side * 13.8, h / 2, 0);
          chunk.add(bldg);

          const crown = new THREE.Mesh(
            new THREE.BoxGeometry(8.7, 0.35, chunkLength - 1.2),
            new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
          );
          crown.position.set(side * 13.8, h + 0.15, 0);
          chunk.add(crown);

          const bbMat = new THREE.MeshBasicMaterial({
            map: billboards[(i + (side > 0 ? 1 : 0)) % billboards.length],
            side: THREE.DoubleSide,
          });
          const bb = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 3.5), bbMat);
          bb.position.set(side * 9.0, 6.8 + (i % 2) * 2.5, -5);
          bb.rotation.y = side * -Math.PI * 0.38;
          chunk.add(bb);
        }

        if (i % 2 === 0) {
          const arch = new THREE.Mesh(
            new THREE.BoxGeometry(17.5, 0.45, 0.55),
            new THREE.MeshBasicMaterial({ color: i % 4 === 0 ? 0x00f3ff : 0xff00e5 })
          );
          arch.position.set(0, 9.8, 0);
          chunk.add(arch);
        }
      } else if (stageId === 2) {
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 1.2, chunkLength),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.85, roughness: 0.25 })
          );
          rail.position.set(side * 8.2, 0.6, 0);
          chunk.add(rail);

          const pole = new THREE.Mesh(
            new THREE.BoxGeometry(0.28, 7.5, 0.28),
            new THREE.MeshStandardMaterial({ color: 0x26324d })
          );
          pole.position.set(side * 8.5, 3.75, -10);
          chunk.add(pole);

          const lamp = new THREE.Mesh(
            new THREE.BoxGeometry(1.8, 0.22, 0.55),
            new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
          );
          lamp.position.set(side * 7.7, 7.4, -10);
          chunk.add(lamp);

          const farH = 30 + ((i * 9) % 24);
          const farTower = new THREE.Mesh(
            new THREE.BoxGeometry(9, farH, 12),
            new THREE.MeshStandardMaterial({
              map: side < 0 ? this.windowTexCyan : this.windowTexMagenta,
              emissiveMap: side < 0 ? this.windowTexCyan : this.windowTexMagenta,
              emissive: new THREE.Color(0xffffff),
              emissiveIntensity: 0.4,
            })
          );
          farTower.position.set(side * 28, farH / 2 - 14, -4);
          chunk.add(farTower);
        }
      } else if (stageId === 3) {
        for (const side of [-1, 1]) {
          const arch = new THREE.Mesh(
            new THREE.BoxGeometry(1.3, 12.2, 2.6),
            new THREE.MeshStandardMaterial({ color: 0x210b13, metalness: 0.78, roughness: 0.35 })
          );
          arch.position.set(side * 9.0, 6.1, 0);
          chunk.add(arch);

          const conduit = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.28, chunkLength, 8),
            new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff003c : 0xff6b00 })
          );
          conduit.rotation.x = Math.PI / 2;
          conduit.position.set(side * 8.1, 3.2, 0);
          chunk.add(conduit);
        }

        const ceiling = new THREE.Mesh(
          new THREE.BoxGeometry(19.5, 1.3, chunkLength),
          new THREE.MeshStandardMaterial({ color: 0x12060a, metalness: 0.65, roughness: 0.45 })
        );
        ceiling.position.set(0, 12.1, 0);
        chunk.add(ceiling);

        const beacon = new THREE.Mesh(
          new THREE.BoxGeometry(1.0, 0.42, 2.8),
          new THREE.MeshBasicMaterial({ color: 0xff003c })
        );
        beacon.position.set(0, 11.2, 0);
        chunk.add(beacon);
      } else if (stageId === 4) {
        for (const side of [-1, 1]) {
          const parapet = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, 1.5, chunkLength),
            new THREE.MeshStandardMaterial({ color: 0x191230, metalness: 0.82 })
          );
          parapet.position.set(side * 13, 0.75, 0);
          chunk.add(parapet);

          const pylon = new THREE.Mesh(
            new THREE.BoxGeometry(0.65, 9.5, 0.65),
            new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xb026ff : 0x00f3ff })
          );
          pylon.position.set(side * 13, 4.75, -8);
          chunk.add(pylon);
        }
      }

      this.envGroup.add(chunk);
      this.trackChunks.push(chunk);
    }

    if (stageId === 4) {
      const towerColor =
        arcId === 'jungle'
          ? 0x525e52
          : arcId === 'desert'
          ? 0x8a6d52
          : arcId === 'glacier'
          ? 0x6b879e
          : 0x120a24;
      const towerEmissive = arcId === 'cybercity' ? 0x4c1d95 : 0x000000;
      const ringColor =
        arcId === 'jungle'
          ? 0x6e856d
          : arcId === 'desert'
          ? 0xb59572
          : arcId === 'glacier'
          ? 0xbfd6e8
          : 0xff003c;
      this.hiveTower = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(2.6, 4.8, 52, 8),
        new THREE.MeshStandardMaterial({ color: towerColor, emissive: towerEmissive, emissiveIntensity: arcId === 'cybercity' ? 1.0 : 0, roughness: 0.8 })
      );
      core.position.set(0, 22, -110);
      this.hiveTower.add(core);

      const ring1 = new THREE.Mesh(
        new THREE.TorusGeometry(7.2, 0.45, 12, 36),
        arcId === 'cybercity'
          ? new THREE.MeshBasicMaterial({ color: ringColor })
          : new THREE.MeshStandardMaterial({ color: ringColor, roughness: 0.75 })
      );
      ring1.position.set(0, 19, -110);
      ring1.rotation.x = Math.PI / 2.3;
      this.hiveTower.add(ring1);

      const ring2 = new THREE.Mesh(
        new THREE.TorusGeometry(10.5, 0.35, 12, 36),
        arcId === 'cybercity'
          ? new THREE.MeshBasicMaterial({ color: 0x00f3ff })
          : new THREE.MeshStandardMaterial({ color: 0x9aa8b8, roughness: 0.75 })
      );
      ring2.position.set(0, 19, -110);
      ring2.rotation.y = Math.PI / 3;
      this.hiveTower.add(ring2);

      this.envGroup.add(this.hiveTower);
    }
  }

  public triggerShake(amount: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, amount);
  }

  public triggerNitro(): void {
    this.nitroTimer = 2.6;
  }

  public triggerShockShield(): void {
    this.shockTimer = 3.0;
  }

  public triggerJump(): void {
    this.jumpVelocity = 15;
  }

  public aimTurrets(p1X: number, p1Y: number, p2X: number, p2Y: number): void {
    this.gunLeft.rotation.y = (0.5 - p1X) * 0.9;
    this.gunLeft.rotation.x = (0.5 - p1Y) * 0.65;
    this.gunRight.rotation.y = (0.5 - p2X) * 0.9;
    this.gunRight.rotation.x = (0.5 - p2Y) * 0.65;
  }

  public getMuzzleWorldPos(playerId: 1 | 2): THREE.Vector3 {
    const gun = playerId === 1 ? this.gunLeft : this.gunRight;
    const pos = new THREE.Vector3(0, 0, -1.55);
    gun.localToWorld(pos);
    return pos;
  }

  public update(dt: number, elapsed: number): void {
    const cfg = getStageConfig(this.arcId, this.stageId);
    const speedMult = this.nitroTimer > 0 ? 2.1 : 1.0;
    const speed = cfg.speed * speedMult;

    this.scrollZ += speed * dt;
    this.instancing.update(speed, dt);
    this.volumetric.update(speed, dt, elapsed);
    this.planarReflection.update(elapsed, this.scrollZ);
    const chunkLen = 30;
    const totalLen = this.trackChunks.length * chunkLen;

    for (const chunk of this.trackChunks) {
      chunk.position.z += speed * dt;
      if (chunk.position.z > chunkLen) {
        chunk.position.z -= totalLen;
      }
    }

    // Traffic streaks visible in cybercity outdoor stages
    const showTraffic = this.arcId === 'cybercity' && this.stageId !== 3;
    for (const st of this.trafficStreaks) {
      st.visible = showTraffic;
      if (showTraffic) {
        st.position.z += speed * 1.65 * dt;
        if (st.position.z > 12) st.position.z = -220;
      }
    }

    // Gun recoil & muzzle flash decay
    this.gunLeftRecoil = Math.max(0, this.gunLeftRecoil - dt * 1.6);
    this.gunRightRecoil = Math.max(0, this.gunRightRecoil - dt * 1.6);
    this.gunLeft.position.z = -1.72 + this.gunLeftRecoil;
    this.gunRight.position.z = -1.72 + this.gunRightRecoil;
    this.muzzleLightL.intensity = Math.max(0, this.muzzleLightL.intensity - dt * 55);
    this.muzzleLightR.intensity = Math.max(0, this.muzzleLightR.intensity - dt * 55);

    if (cfg.emergencyLight) {
      this.emergencyLight.intensity = 2.5 + Math.sin(elapsed * 8) * 2.8;
    }

    const rainOpacity = cfg.rainIntensity;
    (this.rainPoints.material as THREE.PointsMaterial).opacity = rainOpacity * 0.62;
    this.rainPoints.visible = rainOpacity > 0.05;
    if (this.rainPoints.visible) {
      const arr = this.rainPositions;
      const isSand = this.arcId === 'desert';
      const isSnow = this.arcId === 'glacier';
      for (let i = 0; i < arr.length; i += 3) {
        if (isSand) {
          arr[i] += 26 * dt;
          arr[i + 1] -= 4 * dt;
          if (arr[i] > 26) arr[i] = -26;
        } else if (isSnow) {
          arr[i] += Math.sin(elapsed * 1.6 + i) * 3.2 * dt;
          arr[i + 1] -= 9 * dt;
        } else {
          arr[i + 1] -= 34 * dt;
        }
        arr[i + 2] += speed * 0.85 * dt;
        if (arr[i + 1] < 0) arr[i + 1] = 28;
        if (arr[i + 2] > 5) arr[i + 2] = -95;
      }
      this.rainPoints.geometry.attributes.position.needsUpdate = true;
    }

    if (this.nitroTimer > 0) {
      this.nitroTimer = Math.max(0, this.nitroTimer - dt);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 82, dt * 8);
    } else {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 65, dt * 5);
    }
    this.camera.updateProjectionMatrix();

    if (this.shockTimer > 0) {
      this.shockTimer = Math.max(0, this.shockTimer - dt);
      (this.shieldDome.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.sin(elapsed * 20) * 0.12;
      this.shieldDome.rotation.y += dt * 2.5;
    } else {
      (this.shieldDome.material as THREE.MeshBasicMaterial).opacity = 0;
    }

    if (this.jumpOffsetY > 0 || this.jumpVelocity !== 0) {
      this.jumpOffsetY += this.jumpVelocity * dt;
      this.jumpVelocity -= 24 * dt;
      if (this.jumpOffsetY <= 0) {
        this.jumpOffsetY = 0;
        this.jumpVelocity = 0;
        this.triggerShake(0.35);
      }
    }

    const swayX = Math.sin(elapsed * 1.1) * 0.25;
    const bobY = Math.sin(elapsed * 9.5) * 0.035 + this.jumpOffsetY;
    let sx = 0;
    let sy = 0;
    if (this.shakeIntensity > 0.01) {
      sx = (Math.random() - 0.5) * this.shakeIntensity;
      sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.pow(0.03, dt);
    } else {
      this.shakeIntensity = 0;
    }

    // Always keep camera straight & level ahead (no residual tilt from cutscenes!)
    this.camera.position.set(swayX + sx, 2.3 + bobY + sy, 0);
    this.camera.rotation.set(0, 0, 0);
    this.valkyrieGroup.position.set(swayX, bobY, 0);
    this.valkyrieGroup.rotation.set(0, 0, 0);

    if (this.hiveTower) {
      this.hiveTower.children[1].rotation.z += dt * 1.4;
      this.hiveTower.children[2].rotation.x += dt * 1.1;
    }
  }

  public resetCamera(): void {
    this.camera.position.set(0, 2.3, 0);
    this.camera.rotation.set(0, 0, 0);
    this.camera.fov = 65;
    this.camera.updateProjectionMatrix();
    this.valkyrieGroup.position.set(0, 0, 0);
    this.valkyrieGroup.rotation.set(0, 0, 0);
    this.valkyrieGroup.visible = true;
  }

  public resetEmpWave(): void {
    this.empWave.scale.setScalar(1);
    (this.empWave.material as THREE.MeshBasicMaterial).opacity = 0;
    this.mysteryCore.visible = false;
    this.mysteryCore.scale.setScalar(0.01);
  }

  public updateCutscene(
    mode: 'intro' | 'boss-intro' | 'victory-outro' | 'trans-1-2' | 'trans-2-3' | 'trans-3-4',
    t: number,
    dt: number,
    elapsed: number
  ): void {
    const isTrans = mode.startsWith('trans-');
    // Keep speed surging high during seamless stage transitions
    this.update(dt * (mode === 'victory-outro' ? 0.25 : isTrans ? 2.1 : 0.75), elapsed);

    const ease = 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

    if (mode === 'intro') {
      // Sweeping aerial fly-down across chaotic Neo-Veridia into Valkyrie-X
      const camX = THREE.MathUtils.lerp(7.5 * Math.sin(t * Math.PI * 1.1), 0, Math.pow(t, 2));
      const camY = THREE.MathUtils.lerp(15.5, 2.3, ease);
      const camZ = THREE.MathUtils.lerp(10, 0, ease);
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(Math.sin(t * 2.5) * 3, THREE.MathUtils.lerp(6.5, 2.2, ease), -42);
      this.camera.rotation.z = Math.sin(t * Math.PI) * 0.11;
      this.camera.fov = THREE.MathUtils.lerp(76, 65, ease);
      this.camera.updateProjectionMatrix();
      this.valkyrieGroup.visible = t > 0.55;
      this.emergencyLight.intensity = 2.0 + Math.sin(elapsed * 14) * 2.0;
    } else if (mode === 'trans-1-2') {
      // Seamless Nitro Bridge Jump arc from Night Market -> Skyway
      const arc = Math.sin(t * Math.PI); // 0 -> 1 -> 0
      this.valkyrieGroup.visible = true;
      this.camera.position.set(Math.sin(t * Math.PI * 2) * 0.6, 2.3 + arc * 7.5, -arc * 1.4);
      this.camera.lookAt(0, 2.3 + arc * 5.2 - (t > 0.5 ? (t - 0.5) * 4.5 : 0), -40);
      this.camera.rotation.z = Math.sin(t * Math.PI * 2) * 0.055;
      this.camera.fov = 65 + arc * 20;
      this.camera.updateProjectionMatrix();
      this.valkyrieGroup.position.y = arc * 7.5;
      this.valkyrieGroup.rotation.x = Math.cos(t * Math.PI) * 0.12;
    } else if (mode === 'trans-2-3') {
      // Seamless high-speed dive from Skyway into Bio-Reactor Tunnel
      const pulse = Math.sin(t * Math.PI);
      this.valkyrieGroup.visible = true;
      this.camera.position.set(Math.sin(t * Math.PI * 3) * 0.45, THREE.MathUtils.lerp(2.3, 1.75, pulse), -pulse * 1.8);
      this.camera.lookAt(0, 2.0, -45);
      this.camera.fov = 65 + pulse * 18;
      this.camera.updateProjectionMatrix();
      this.emergencyLight.intensity = t > 0.35 ? (t - 0.35) * 9.0 : 0;
    } else if (mode === 'trans-3-4') {
      // Seamless upward Nitro ascent from Bio-Reactor -> HIVE-9 Rooftop
      const arc = Math.sin(t * Math.PI);
      this.valkyrieGroup.visible = true;
      this.camera.position.set(0, 2.3 + arc * 6.5, -arc * 1.2);
      this.camera.lookAt(0, 2.3 + arc * 10.0, -36);
      this.camera.fov = 65 + arc * 19;
      this.camera.updateProjectionMatrix();
      this.valkyrieGroup.position.y = arc * 6.5;
      this.valkyrieGroup.rotation.x = Math.cos(t * Math.PI) * 0.16;
    } else if (mode === 'boss-intro') {
      // Dramatic zoom down Bio-Reactor Tunnel facing Centipede Titan
      this.valkyrieGroup.visible = false;
      const push = Math.sin(t * Math.PI);
      this.camera.position.set(Math.sin(elapsed * 2.5) * 1.4, THREE.MathUtils.lerp(2.4, 1.8, push), THREE.MathUtils.lerp(-2, -10.5, push));
      this.camera.lookAt(0, 4.0, -24);
      this.camera.fov = THREE.MathUtils.lerp(65, 52, push);
      this.camera.updateProjectionMatrix();
      this.emergencyLight.intensity = 4.5 + Math.sin(elapsed * 18) * 3.5;
    } else if (mode === 'victory-outro') {
      // Extended 3-Act Ending:
      // Act 1 (0.00 - 0.38): EMP detonation & serene blue sky
      // Act 2 (0.38 - 0.68): Sudden anomaly — crimson-violet mystery core awakens!
      // Act 3 (0.68 - 1.00): Slow menacing push into the Omega-0 rift (Part 2 Coming Soon!)
      this.valkyrieGroup.visible = true;

      if (t < 0.38) {
        const a = t / 0.38;
        const aEase = 1 - Math.pow(1 - a, 3);
        this.mysteryCore.visible = false;
        this.camera.position.set(Math.sin(a * 1.4) * 7, THREE.MathUtils.lerp(3.0, 20, aEase), THREE.MathUtils.lerp(1, 18, aEase));
        this.camera.lookAt(0, 8, -32);
        this.camera.fov = THREE.MathUtils.lerp(65, 75, aEase);
        this.camera.updateProjectionMatrix();

        const waveScale = 1 + a * 60;
        this.empWave.scale.setScalar(waveScale);
        (this.empWave.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - a) * 0.78);
        this.empWave.rotation.y += dt * 1.5;

        this.scene.background = new THREE.Color(0x070414).lerp(new THREE.Color(0x0e3454), aEase);
      } else {
        const b = Math.min(1, (t - 0.38) / 0.62);
        const bEase = 1 - Math.pow(1 - b, 2);
        (this.empWave.material as THREE.MeshBasicMaterial).opacity = 0;

        // Awaken the giant mysterious Omega-0 Core in the sky!
        this.mysteryCore.visible = true;
        const coreScale = 0.25 + bEase * 1.9 + Math.sin(elapsed * 9) * 0.04;
        this.mysteryCore.scale.setScalar(coreScale);
        this.mysteryCore.children[2].rotation.z += dt * 2.2;
        this.mysteryCore.children[3].rotation.y -= dt * 1.8;

        // Camera slowly descends & pushes dramatically toward the awakening rift
        this.camera.position.set(
          Math.sin(elapsed * 1.5) * 2.2 * (1 - b * 0.5),
          THREE.MathUtils.lerp(20, 11.5, bEase),
          THREE.MathUtils.lerp(18, -10, bEase)
        );
        this.camera.lookAt(0, 14, -68);
        this.camera.fov = THREE.MathUtils.lerp(75, 56, bEase);
        this.camera.updateProjectionMatrix();

        // Darken sky into ominous crimson-violet
        this.scene.background = new THREE.Color(0x0e3454).lerp(new THREE.Color(0x1a0312), Math.min(1, b * 1.6));
        this.emergencyLight.intensity = 3.5 + Math.sin(elapsed * 14) * 3.0;
      }

      if (this.hiveTower) {
        this.hiveTower.children[1].rotation.z += dt * 4.5;
      }
    }
  }

  public render(): void {
    // Capture lightweight 0.35x planar reflection — skip instancing, volumetric shafts & rain for massive FPS gain!
    this.planarReflection.renderReflection(this.renderer, this.scene, this.camera, [
      ...this.roadMeshes,
      this.instancing.group,
      this.volumetric.group,
      this.rainPoints,
    ]);
    this.composer.render();
  }
}
