import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { sound } from './audio';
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
import { DesertInstancing } from './desertInstancing';
import {
  generateCactusBarkPBR,
  generateDesertEnvMap,
  generateDesertSandPBR,
  generateDesertTrackPBR,
  generateSandstonePBR,
} from './desertPbrTextures';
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
  public topAutoTurret: THREE.Group;
  public shieldDome: THREE.Mesh;
  public empWave: THREE.Mesh;
  public miniEmpWave: THREE.Mesh;
  private miniEmpFx: THREE.Group;
  private miniEmpDome: THREE.Mesh;
  private miniEmpRing2: THREE.Mesh;
  private miniEmpGround: THREE.Mesh;
  private miniEmpBolts: THREE.Line[] = [];
  public mysteryCore: THREE.Group;
  private miniEmpTimer = 0;

  private gunLeftRecoil = 0;
  private gunRightRecoil = 0;
  private targetAimP1X = 0.5;
  private targetAimP1Y = 0.5;
  private targetAimP2X = 0.5;
  private targetAimP2Y = 0.5;
  private smoothBankZ = 0;
  private smoothPitchX = 0;
  private smoothAimSwayX = 0;
  private stageElapsed = 0;
  private rearChaseActive = false;
  private rearWhipAnim = -1; // -1 = idle, 0..1 = actual 0.85s 180° horizontal whip-pan spin
  private rearWhipDir = 1; // +1 turning to rear, -1 returning to front
  private rearFlowDir = 1; // +1 forward view, -1 rear-pursuit view (flips right at 90° mid-whip!)
  private muzzleLightL: THREE.PointLight;
  private muzzleLightR: THREE.PointLight;
  private shipDestroying = false;
  private shipDestroyTimer = 0;

  private ambientLight: THREE.AmbientLight;
  private dirLight: THREE.DirectionalLight;
  private emergencyLight: THREE.PointLight;
  private envGroup: THREE.Group;
  private trackChunks: THREE.Group[] = [];
  private trafficStreaks: THREE.Mesh[] = [];
  private rainPoints: THREE.Points;
  private rainPositions: Float32Array;
  private hiveTower: THREE.Group | null = null;
  private towerTemplate: THREE.Group | null = null;
  private desertRoadTemplate: THREE.Group | null = null;
  private desertMesaTemplate: THREE.Group | null = null;
  private desertCliffTemplate: THREE.Group | null = null;
  private desertMapGroup: THREE.Group;
  private desertMapChunks: { mesh: THREE.Mesh; center: THREE.Vector3; radius: number }[] = [];
  private desertMapSpanZ = 160;
  private desertHeightSamples: { x: number; z: number; y: number }[] = [];
  private desertGroundY = 0;
  private desertGroundPitch = 0;
  private desertGroundRoll = 0;
  private desertSteerX = 0;
  private desertSteerYaw = 0;
  private desertHeightGrid: Float32Array | null = null;
  private desertGridMinX = -120;
  private desertGridMaxX = 120;
  private desertGridMinZ = -100;
  private desertGridMaxZ = 100;
  private desertGridRes = 128;
  private cullFrustum = new THREE.Frustum();
  private cullProjMat = new THREE.Matrix4();
  private cullSphere = new THREE.Sphere();
  private cullWorldPos = new THREE.Vector3();
  private desertFullTruck: THREE.Group;
  private desertFullTruckFallback: THREE.Group;
  private desertDustPoints: THREE.Points;
  private desertDustPos: Float32Array;
  private desertDustVel: Float32Array;
  private desertCraterGroup: THREE.Group;
  private desertTornadoGroup: THREE.Group;
  private desertTornadoTex: THREE.CanvasTexture;
  private desertTornadoDebris: THREE.Mesh[] = [];
  private desertBunkerGroup: THREE.Group;
  private bunkerHatchPivot: THREE.Group;
  private bunkerLightL: THREE.PointLight;
  private bunkerLightR: THREE.PointLight;
  private desertBossBlocked = false;
  private desertEndingStopped = false;
  private desertSpeedScale = 1.0;
  // Mid-Stage 2 mysterious Wyvern Boss Flyover teaser
  private flyoverGroup: THREE.Group;
  private flyoverModel: THREE.Object3D | null = null;
  private flyoverShadow: THREE.Mesh;
  private flyoverFeathers: THREE.Points;
  private flyoverFeatherPos: Float32Array;
  private flyoverMixer: THREE.AnimationMixer | null = null;
  private flyoverTriggered = false;
  private flyoverActive = false;
  private flyoverElapsed = 0;
  private flyoverBurstPlayed = false;
  private valkyrieChassisObj: THREE.Object3D | null = null;
  private desertTruckChassisObj: THREE.Object3D | null = null;
  private valkyrieTurretLeft: THREE.Object3D | null = null;
  private valkyrieTurretRight: THREE.Object3D | null = null;
  private desertTurretLeft: THREE.Object3D | null = null;
  private desertTurretRight: THREE.Object3D | null = null;
  private chassisFallbackRef: THREE.Group | null = null;

  // Live animated 3D main-menu battle diorama (Valkyrie-X vs Centipede Titan)
  private menuMode = false;
  private menuDiorama: THREE.Group;
  private menuShip: THREE.Group;
  private menuMuzzleL: THREE.Object3D;
  private menuMuzzleR: THREE.Object3D;
  private menuBossRoot: THREE.Group;
  private menuBossShadow: THREE.Mesh | null = null;
  private menuBossSegs: THREE.Group[] = [];
  private menuBossLegs: THREE.Object3D[] = [];
  private menuBoltL: THREE.Mesh;
  private menuBoltR: THREE.Mesh;
  private menuImpact: THREE.Mesh;
  private menuImpactLight: THREE.PointLight;
  private menuVecA = new THREE.Vector3();
  private menuVecB = new THREE.Vector3();
  private menuVecDir = new THREE.Vector3();
  private menuUp = new THREE.Vector3(0, 1, 0);
  private menuQuat = new THREE.Quaternion();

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
  private desertSandPBR: PBRMapSet;
  private desertTrackPBR: PBRMapSet;
  private desertSandstonePBR: PBRMapSet;
  private desertCactusPBR: PBRMapSet;
  private desertEnvMap: THREE.Texture;
  private desertInstancing: DesertInstancing;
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
    // PCF Soft Shadow Mapping scoped tightly to Valkyrie-X & Mini-AMP turret
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(512, 512);
    this.dirLight.shadow.camera.near = 2;
    this.dirLight.shadow.camera.far = 60;
    this.dirLight.shadow.camera.left = -8;
    this.dirLight.shadow.camera.right = 8;
    this.dirLight.shadow.camera.top = 8;
    this.dirLight.shadow.camera.bottom = -8;
    this.dirLight.shadow.bias = -0.0005;
    this.dirLight.shadow.normalBias = 0.02;
    this.scene.add(this.dirLight);

    // Three-Point Lighting: warm-magenta Fill + electric-cyan Rim (zero shadow cost!)
    const fillLight = new THREE.DirectionalLight(0xff4da6, 0.72);
    fillLight.position.set(-14, 10, 12);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x00f3ff, 1.15);
    rimLight.position.set(0, 16, -24);
    this.scene.add(rimLight);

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

    // === Arc 3 (Padang Pasir) Enhancements #1–#3: Full Desert PBR, Golden EnvMap & GPU Instancing ===
    this.desertSandPBR = generateDesertSandPBR(RENDER_CONFIG.desert.pbr.textureSize);
    this.desertTrackPBR = generateDesertTrackPBR(RENDER_CONFIG.desert.pbr.textureSize);
    this.desertSandstonePBR = generateSandstonePBR(256);
    this.desertCactusPBR = generateCactusBarkPBR(256);
    this.desertEnvMap = generateDesertEnvMap(this.renderer);
    this.desertInstancing = new DesertInstancing(this.desertSandstonePBR, this.desertCactusPBR);
    this.desertInstancing.setVisible(false);
    this.scene.add(this.desertInstancing.group);

    this.desertMapGroup = new THREE.Group();
    this.desertMapGroup.visible = false;
    this.scene.add(this.desertMapGroup);

    // Full 6x6 Desert Truck actor for high 3/4 drone stage-transition cutscenes
    this.desertFullTruck = new THREE.Group();
    this.desertFullTruck.visible = false;
    this.desertFullTruckFallback = this.buildDesertTruckFallback();
    this.desertFullTruck.add(this.desertFullTruckFallback);
    this.scene.add(this.desertFullTruck);

    // Thick billowing rear-wheel sand dust particles for Desert transitions
    const dustCount = 90;
    this.desertDustPos = new Float32Array(dustCount * 3);
    this.desertDustVel = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      this.desertDustPos[i * 3] = (i % 2 === 0 ? -1.2 : 1.2) + (Math.random() - 0.5) * 0.8;
      this.desertDustPos[i * 3 + 1] = Math.random() * 1.6;
      this.desertDustPos[i * 3 + 2] = Math.random() * 8.0;
      this.desertDustVel[i * 3] = (Math.random() - 0.5) * 1.6;
      this.desertDustVel[i * 3 + 1] = 1.2 + Math.random() * 2.2;
      this.desertDustVel[i * 3 + 2] = 6.0 + Math.random() * 7.5;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.desertDustPos, 3));
    this.desertDustPoints = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({
        color: 0xdca86e,
        size: 1.55,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    this.desertDustPoints.visible = false;
    this.scene.add(this.desertDustPoints);

    // Swirling Danger Zone sand crater for Desert boss emergence
    this.desertCraterGroup = new THREE.Group();
    this.desertCraterGroup.position.set(0, 0.14, -29);
    for (let r = 0; r < 3; r++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3.2 + r * 2.1, 0.42 - r * 0.08, 8, 28),
        new THREE.MeshBasicMaterial({
          color: r === 0 ? 0xffb347 : r === 1 ? 0xd9924b : 0xa6632d,
          transparent: true,
          opacity: 0.72 - r * 0.16,
          depthWrite: false,
        })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = r * 0.16;
      this.desertCraterGroup.add(ring);
    }
    const craterPit = new THREE.Mesh(
      new THREE.CircleGeometry(3.6, 24),
      new THREE.MeshBasicMaterial({ color: 0x1a0c04, transparent: true, opacity: 0.88 })
    );
    craterPit.rotation.x = -Math.PI / 2;
    craterPit.position.y = -0.05;
    this.desertCraterGroup.add(craterPit);
    this.desertCraterGroup.visible = false;
    this.scene.add(this.desertCraterGroup);

    // Towering smooth TEXTURED swirling Desert Sand Tornado (NO rigid torus rings!)
    const tCanvas = document.createElement('canvas');
    tCanvas.width = 512;
    tCanvas.height = 512;
    const tCtx = tCanvas.getContext('2d')!;
    tCtx.clearRect(0, 0, 512, 512);
    for (let s = 0; s < 160; s++) {
      const yy = Math.random() * 512;
      const alpha = 0.08 + Math.random() * 0.22;
      const h = 4 + Math.random() * 26;
      const tone = Math.random() < 0.5 ? '210, 158, 102' : '156, 106, 62';
      tCtx.fillStyle = `rgba(${tone}, ${alpha})`;
      tCtx.fillRect(0, yy, 512, h);
    }
    // Soft feathered diagonal dust wisps
    tCtx.strokeStyle = 'rgba(232, 190, 134, 0.24)';
    tCtx.lineWidth = 6;
    for (let w = 0; w < 42; w++) {
      const y0 = Math.random() * 512;
      tCtx.beginPath();
      tCtx.moveTo(-40, y0);
      tCtx.bezierCurveTo(160, y0 + 28, 340, y0 - 28, 560, y0 + 18);
      tCtx.stroke();
    }
    // Feather top & bottom edges smoothly so funnel blends seamlessly into sky & ground
    tCtx.globalCompositeOperation = 'destination-in';
    const vGrad = tCtx.createLinearGradient(0, 0, 0, 512);
    vGrad.addColorStop(0.0, 'rgba(0,0,0,0)');
    vGrad.addColorStop(0.18, 'rgba(0,0,0,0.92)');
    vGrad.addColorStop(0.84, 'rgba(0,0,0,0.95)');
    vGrad.addColorStop(1.0, 'rgba(0,0,0,0)');
    tCtx.fillStyle = vGrad;
    tCtx.fillRect(0, 0, 512, 512);
    tCtx.globalCompositeOperation = 'source-over';
    this.desertTornadoTex = new THREE.CanvasTexture(tCanvas);
    this.desertTornadoTex.wrapS = THREE.RepeatWrapping;
    this.desertTornadoTex.wrapT = THREE.RepeatWrapping;

    this.desertTornadoGroup = new THREE.Group();
    // 3 nested tapered open-ended swirling funnel layers (inner dense core + mid + wispy outer veil)
    const layerDefs = [
      { topR: 12.5, botR: 1.9, h: 48, op: 0.72, col: 0x9e6e3e },
      { topR: 16.5, botR: 3.1, h: 50, op: 0.50, col: 0xc9965c },
      { topR: 21.0, botR: 4.6, h: 52, op: 0.30, col: 0xe0b47c },
    ];
    for (const def of layerDefs) {
      const fGeo = new THREE.CylinderGeometry(def.topR, def.botR, def.h, 28, 12, true);
      const fPos = fGeo.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < fPos.count; vi++) {
        const py = fPos.getY(vi);
        const norm = (py + def.h * 0.5) / def.h;
        // Organic gentle S-curve bend so the funnel looks alive & menacing!
        const bendX = Math.sin(norm * Math.PI * 1.4) * 2.2;
        const bendZ = Math.cos(norm * Math.PI * 1.1) * 1.1;
        fPos.setX(vi, fPos.getX(vi) + bendX);
        fPos.setZ(vi, fPos.getZ(vi) + bendZ);
      }
      fGeo.computeVertexNormals();
      const mesh = new THREE.Mesh(
        fGeo,
        new THREE.MeshBasicMaterial({
          map: this.desertTornadoTex,
          color: def.col,
          transparent: true,
          opacity: def.op,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      );
      mesh.position.y = def.h * 0.5 - 1.0;
      this.desertTornadoGroup.add(mesh);
    }

    // Orbiting jagged rock & sand debris flying upward around the funnel
    const debrisMat = new THREE.MeshStandardMaterial({ color: 0x6e4726, roughness: 0.92 });
    for (let di = 0; di < 32; di++) {
      const d = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42 + (di % 3) * 0.24, 0), debrisMat);
      d.userData = {
        angle: (di / 32) * Math.PI * 2,
        height: 1.5 + (di / 32) * 40,
        radius: 3.2 + (di / 32) * 15,
        speed: 2.6 + (di % 5) * 0.45,
      };
      this.desertTornadoGroup.add(d);
      this.desertTornadoDebris.push(d);
    }
    this.desertTornadoGroup.position.set(0, 0, 72);
    this.desertTornadoGroup.visible = false;
    this.scene.add(this.desertTornadoGroup);

    // === Angled Circular Cliffside Bunker with Single Hinged Steel Blast Hatch (Desert Ending!) ===
    this.desertBunkerGroup = new THREE.Group();
    const bunkerConcreteMat = new THREE.MeshStandardMaterial({
      map: this.concretePBR.map,
      normalMap: this.concretePBR.normalMap,
      roughnessMap: this.concretePBR.roughnessMap,
      roughness: 0.9,
      metalness: 0.1,
    });
    const bunkerSteelMat = new THREE.MeshStandardMaterial({
      map: this.hullPBR.map,
      normalMap: this.hullPBR.normalMap,
      roughnessMap: this.hullPBR.roughnessMap,
      metalnessMap: this.hullPBR.metalnessMap,
      color: 0x52575e,
      roughness: 0.46,
      metalness: 0.84,
      envMapIntensity: 1.15,
    });
    const bunkerCliffMat = new THREE.MeshStandardMaterial({
      map: this.desertSandstonePBR.map,
      normalMap: this.desertSandstonePBR.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.desertSandstonePBR.roughnessMap,
      roughness: 0.92,
      metalness: 0.03,
    });
    const hazardMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

    // Layered jagged sandstone cliffs pushed cleanly OUTSIDE the circular collar (ZERO clipping!)
    for (let ci = 0; ci < 7; ci++) {
      const side = ci === 3 ? 0 : ci < 3 ? -1 : 1;
      const offset = Math.abs(ci - 3);
      const ch = 12 + (ci % 3) * 4.5 + (side === 0 ? 6.5 : 0);
      const cr = 7.0 + (ci % 2) * 2.2 + (side === 0 ? 4.0 : 0);
      const cliffGeo = new THREE.CylinderGeometry(cr * 0.52, cr, ch, 9, 4);
      const cp = cliffGeo.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < cp.count; vi++) {
        const vx = cp.getX(vi);
        const vy = cp.getY(vi);
        const vz = cp.getZ(vi);
        const ang = Math.atan2(vz, vx);
        const shelf = Math.sin((vy / ch) * Math.PI * 5 + ci) * 0.14;
        const jag = Math.sin(ang * 3 + ci * 1.7) * 0.16 + Math.cos(ang * 5 - vy * 0.3) * 0.10;
        const sc = 1.0 + shelf + jag;
        cp.setX(vi, vx * sc);
        cp.setZ(vi, vz * sc);
      }
      cliffGeo.computeVertexNormals();
      const cliff = new THREE.Mesh(cliffGeo, bunkerCliffMat);
      cliff.position.set(
        side * (14.2 + offset * 6.8),
        ch * 0.45 - 1.2,
        side === 0 ? -44.0 : -32.0 - offset * 2.5
      );
      cliff.rotation.y = ci * 0.7;
      this.desertBunkerGroup.add(cliff);
    }

    // Flush descending concrete entry ramp (width 7.2 fits cleanly inside circular inner radius!)
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.72, 15.0), bunkerConcreteMat);
    ramp.position.set(0, -0.78, -21.2);
    ramp.rotation.x = -0.11;
    this.desertBunkerGroup.add(ramp);

    // Angled Circular Bunker Mouth (tilted upward/forward ~38 deg!)
    const mouthGroup = new THREE.Group();
    mouthGroup.position.set(0, 2.3, -29.2);
    mouthGroup.rotation.x = -0.66; // Angled upward facing sky & approaching truck!

    const collar = new THREE.Mesh(new THREE.TorusGeometry(6.1, 1.35, 12, 32), bunkerConcreteMat);
    mouthGroup.add(collar);
    const hazardRing = new THREE.Mesh(new THREE.TorusGeometry(5.55, 0.22, 8, 32), hazardMat);
    hazardRing.position.z = 1.05;
    mouthGroup.add(hazardRing);

    // 16 heavy metallic rim bolts around the circular steel collar
    const boltGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.55, 8);
    boltGeo.rotateX(Math.PI / 2);
    for (let bi = 0; bi < 16; bi++) {
      const ang = (bi / 16) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, bunkerSteelMat);
      bolt.position.set(Math.cos(ang) * 6.1, Math.sin(ang) * 6.1, 1.25);
      mouthGroup.add(bolt);
    }

    // Deep dark circular blast shaft recess directly behind hatch (no huge boxy building!)
    const shaft = new THREE.Mesh(
      new THREE.CircleGeometry(5.45, 28),
      new THREE.MeshBasicMaterial({ color: 0x07080a })
    );
    shaft.position.z = -0.35;
    mouthGroup.add(shaft);

    // SINGLE HINGED CIRCULAR STEEL BLAST HATCH (pivots from upper edge & slams down shut!)
    this.bunkerHatchPivot = new THREE.Group();
    this.bunkerHatchPivot.position.set(0, 5.55, 0.92);
    const hatchDisc = new THREE.Mesh(new THREE.CylinderGeometry(5.45, 5.45, 0.72, 28), bunkerSteelMat);
    hatchDisc.rotation.x = Math.PI / 2;
    hatchDisc.position.set(0, -5.55, 0);
    this.bunkerHatchPivot.add(hatchDisc);

    // Cross reinforcement ribs & central locking wheel on the circular steel hatch
    const ribA = new THREE.Mesh(new THREE.BoxGeometry(9.6, 0.65, 0.92), bunkerSteelMat);
    ribA.position.set(0, -5.55, 0.22);
    const ribB = new THREE.Mesh(new THREE.BoxGeometry(0.65, 9.6, 0.92), bunkerSteelMat);
    ribB.position.set(0, -5.55, 0.22);
    const lockWheel = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.18, 8, 18), hazardMat);
    lockWheel.position.set(0, -5.55, 0.76);
    this.bunkerHatchPivot.add(ribA, ribB, lockWheel);
    // Start wide open upward
    this.bunkerHatchPivot.rotation.x = -1.78;
    mouthGroup.add(this.bunkerHatchPivot);

    // Flashing red/amber warning beacons mounted on top rim of circular collar
    this.bunkerLightL = new THREE.PointLight(0xff2a2a, 0, 32);
    this.bunkerLightL.position.set(-4.6, 5.6, 1.5);
    this.bunkerLightR = new THREE.PointLight(0xffa500, 0, 32);
    this.bunkerLightR.position.set(4.6, 5.6, 1.5);
    mouthGroup.add(this.bunkerLightL, this.bunkerLightR);
    const beaconGeo = new THREE.SphereGeometry(0.45, 10, 8);
    const beaconL = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
    beaconL.position.copy(this.bunkerLightL.position);
    const beaconR = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: 0xffa500 }));
    beaconR.position.copy(this.bunkerLightR.position);
    mouthGroup.add(beaconL, beaconR);

    this.desertBunkerGroup.add(mouthGroup);
    this.desertBunkerGroup.visible = false;
    this.scene.add(this.desertBunkerGroup);

    // === Mid-Stage 2 Mysterious Wyvern Boss Flyover Teaser ===
    this.flyoverGroup = new THREE.Group();
    this.flyoverGroup.visible = false;
    this.scene.add(this.flyoverGroup);

    const fShCanvas = document.createElement('canvas');
    fShCanvas.width = 128;
    fShCanvas.height = 128;
    const fsCtx = fShCanvas.getContext('2d')!;
    const fsGrad = fsCtx.createRadialGradient(64, 64, 8, 64, 64, 60);
    fsGrad.addColorStop(0, 'rgba(26, 14, 6, 0.62)');
    fsGrad.addColorStop(0.55, 'rgba(32, 18, 8, 0.28)');
    fsGrad.addColorStop(1, 'rgba(32, 18, 8, 0)');
    fsCtx.fillStyle = fsGrad;
    fsCtx.fillRect(0, 0, 128, 128);
    const fShGeo = new THREE.PlaneGeometry(18, 22);
    fShGeo.rotateX(-Math.PI / 2);
    this.flyoverShadow = new THREE.Mesh(
      fShGeo,
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fShCanvas), transparent: true, opacity: 0, depthWrite: false })
    );
    this.flyoverShadow.position.set(0, 0.14, -45);
    this.flyoverShadow.visible = false;
    this.scene.add(this.flyoverShadow);

    // Drifting feathers & golden dust burst released during vertical ascent
    const fCount = 32;
    this.flyoverFeatherPos = new Float32Array(fCount * 3);
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.BufferAttribute(this.flyoverFeatherPos, 3));
    this.flyoverFeathers = new THREE.Points(
      fGeo,
      new THREE.PointsMaterial({ color: 0x3b2616, size: 0.72, transparent: true, opacity: 0, depthWrite: false })
    );
    this.flyoverFeathers.visible = false;
    this.scene.add(this.flyoverFeathers);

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
    const chassisFallback = new THREE.Group();
    this.valkyrieGroup.add(chassisFallback);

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

    // Sculpted beveled aerodynamic center hood
    const hoodShape = new THREE.Shape();
    hoodShape.moveTo(-1.18, 0);
    hoodShape.quadraticCurveTo(-1.14, 1.85, -0.78, 3.15);
    hoodShape.quadraticCurveTo(-0.46, 3.55, 0, 3.68);
    hoodShape.quadraticCurveTo(0.46, 3.55, 0.78, 3.15);
    hoodShape.quadraticCurveTo(1.14, 1.85, 1.18, 0);
    hoodShape.closePath();

    const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.09,
      bevelSegments: 4,
      curveSegments: 16,
    });
    hoodGeo.rotateX(-Math.PI / 2);
    const hoodCenter = new THREE.Mesh(hoodGeo, armorMat);
    hoodCenter.position.set(0, 0.78, -0.68);
    chassisFallback.add(hoodCenter);

    // Center aerodynamic spine ridge
    const spineGeo = new THREE.CylinderGeometry(0.06, 0.14, 2.75, 12);
    spineGeo.rotateX(Math.PI / 2);
    const spine = new THREE.Mesh(spineGeo, darkMetal);
    spine.position.set(0, 1.12, -2.18);
    chassisFallback.add(spine);

    for (const side of [-1, 1]) {
      // Swept beveled side fenders / canards
      const fenderShape = new THREE.Shape();
      fenderShape.moveTo(0, 0);
      fenderShape.lineTo(side * 0.95, 0.15);
      fenderShape.quadraticCurveTo(side * 1.05, 1.55, side * 0.62, 2.85);
      fenderShape.quadraticCurveTo(side * 0.35, 3.2, 0, 3.05);
      fenderShape.closePath();

      const fenderGeo = new THREE.ExtrudeGeometry(fenderShape, {
        depth: 0.24,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.08,
        bevelSegments: 4,
        curveSegments: 12,
      });
      fenderGeo.rotateX(-Math.PI / 2);
      const fender = new THREE.Mesh(fenderGeo, darkMetal);
      fender.position.set(side * 1.06, 0.84, -0.62);
      fender.rotation.z = side * -0.14;
      chassisFallback.add(fender);

      // Swept winglet accent tip
      const wingletGeo = new THREE.CylinderGeometry(0.015, 0.055, 1.25, 10);
      wingletGeo.rotateX(Math.PI / 2);
      const winglet = new THREE.Mesh(wingletGeo, armorMat);
      winglet.position.set(side * 2.08, 1.02, -2.1);
      winglet.rotation.y = side * -0.18;
      chassisFallback.add(winglet);

      // Recessed glowing intake strip
      const ventGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.65, 12);
      ventGeo.rotateX(Math.PI / 2);
      const vent = new THREE.Mesh(
        ventGeo,
        new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
      );
      vent.position.set(side * 0.88, 1.11, -2.55);
      vent.rotation.y = side * 0.12;
      chassisFallback.add(vent);
    }

    // Smooth curved front energy splitter bar
    const trimGeo = new THREE.CylinderGeometry(0.032, 0.032, 2.5, 16);
    trimGeo.rotateZ(Math.PI / 2);
    const trimCyan = new THREE.Mesh(trimGeo, new THREE.MeshBasicMaterial({ color: 0x00f3ff }));
    trimCyan.position.set(0, 0.96, -4.22);
    chassisFallback.add(trimCyan);

    // Sculpted beveled dashboard console
    const dashShape = new THREE.Shape();
    dashShape.moveTo(-2.22, 0);
    dashShape.quadraticCurveTo(0, -0.18, 2.22, 0);
    dashShape.lineTo(2.14, 0.62);
    dashShape.quadraticCurveTo(0, 0.78, -2.14, 0.62);
    dashShape.closePath();
    const dashGeo = new THREE.ExtrudeGeometry(dashShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3,
      curveSegments: 16,
    });
    dashGeo.rotateX(-Math.PI / 2);
    const dash = new THREE.Mesh(dashGeo, armorMat);
    dash.position.set(0, 1.04, -0.92);
    chassisFallback.add(dash);

    // Physical 3D glowing red Overdrive button on center console
    const odBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.29, 0.11, 24), darkMetal);
    odBase.position.set(0, 1.33, -1.25);
    chassisFallback.add(odBase);
    const odCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.19, 0.11, 24),
      new THREE.MeshBasicMaterial({ color: 0xff003c })
    );
    odCap.position.set(0, 1.40, -1.25);
    chassisFallback.add(odCap);

    // Smooth tapered windshield roll-cage pillars
    const pillarGeo = new THREE.CylinderGeometry(0.068, 0.092, 2.42, 16);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(pillarGeo, armorMat);
      pillar.position.set(side * 2.34, 2.02, -1.62);
      pillar.rotation.z = side * 0.22;
      pillar.rotation.x = 0.06;
      chassisFallback.add(pillar);

      const neonRail = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.02, 2.25, 12),
        new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
      );
      neonRail.position.set(side * 2.24, 2.02, -1.55);
      neonRail.rotation.z = side * 0.22;
      neonRail.rotation.x = 0.06;
      chassisFallback.add(neonRail);
    }

    // Dual Upgraded Plasma Light-Gun Turrets
    this.gunLeft = this.createTurret(0x00f3ff);
    this.gunLeft.position.set(-1.35, 1.28, -1.72);
    this.valkyrieGroup.add(this.gunLeft);

    this.gunRight = this.createTurret(0xff00e5);
    this.gunRight.position.set(1.35, 1.28, -1.72);
    this.valkyrieGroup.add(this.gunRight);

    // Center-top auxiliary Auto-Laser Turret (unlocked by Mini-EMP pickup!)
    this.topAutoTurret = this.createTurret(0xffbe0b);
    this.topAutoTurret.position.set(0, 1.88, -2.05);
    this.topAutoTurret.scale.setScalar(0.92);
    this.topAutoTurret.visible = false;
    this.valkyrieGroup.add(this.topAutoTurret);

    // Build live animated 3D menu battle diorama (hidden during gameplay)
    const menuBuilt = this.buildMenuDiorama(armorMat, darkMetal);
    this.menuDiorama = menuBuilt.root;
    this.menuShip = menuBuilt.ship;
    this.menuMuzzleL = menuBuilt.muzzleL;
    this.menuMuzzleR = menuBuilt.muzzleR;
    this.menuBossRoot = menuBuilt.bossRoot;
    this.menuBoltL = menuBuilt.boltL;
    this.menuBoltR = menuBuilt.boltR;
    this.menuImpact = menuBuilt.impact;
    this.menuImpactLight = menuBuilt.impactLight;
    this.menuDiorama.visible = false;
    this.scene.add(this.menuDiorama);

    // Load Blender-crafted 3D Valkyrie-X GLB models (exported from Colab)
    this.loadValkyrieModels(chassisFallback);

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

    // Expanding 3D Multi-Layer Mini EMP Shockwave (triggered at 3/3 charges)
    this.miniEmpFx = new THREE.Group();
    this.miniEmpFx.position.set(0, 2.2, -3.5);
    this.miniEmpFx.visible = false;

    this.miniEmpWave = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.22, 12, 48),
      new THREE.MeshBasicMaterial({
        color: 0x00f3ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.miniEmpFx.add(this.miniEmpWave);

    this.miniEmpDome = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1.85, 2),
      new THREE.MeshBasicMaterial({
        color: 0x38f9ff,
        wireframe: true,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.miniEmpFx.add(this.miniEmpDome);

    this.miniEmpRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.35, 0.08, 10, 40),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.miniEmpRing2.position.z = 0.6;
    this.miniEmpFx.add(this.miniEmpRing2);

    this.miniEmpGround = new THREE.Mesh(
      new THREE.RingGeometry(1.2, 2.2, 40),
      new THREE.MeshBasicMaterial({
        color: 0x00f3ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.miniEmpGround.rotation.x = -Math.PI / 2;
    this.miniEmpGround.position.y = -1.95;
    this.miniEmpFx.add(this.miniEmpGround);

    for (let i = 0; i < 8; i++) {
      const pts: THREE.Vector3[] = [];
      const angle = (i / 8) * Math.PI * 2;
      for (let s = 0; s <= 4; s++) {
        const t = s / 4;
        const r = 0.3 + t * 1.65;
        const j = s === 0 || s === 4 ? 0 : (Math.random() - 0.5) * 0.25;
        pts.push(new THREE.Vector3(Math.cos(angle + j) * r, Math.sin(angle + j) * r, (Math.random() - 0.5) * 0.35));
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const bolt = new THREE.Line(
        lineGeo,
        new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
        })
      );
      this.miniEmpBolts.push(bolt);
      this.miniEmpFx.add(bolt);
    }

    this.scene.add(this.miniEmpFx);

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
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x1a243a, metalness: 0.9, roughness: 0.22 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0c1322, metalness: 0.94, roughness: 0.28 });
    const glowMat = new THREE.MeshBasicMaterial({ color: neonColor });

    // Smooth chamfered receiver housing
    const bodyShape = new THREE.Shape();
    bodyShape.moveTo(-0.18, -0.11);
    bodyShape.lineTo(0.18, -0.11);
    bodyShape.lineTo(0.21, 0);
    bodyShape.lineTo(0.15, 0.13);
    bodyShape.lineTo(-0.15, 0.13);
    bodyShape.lineTo(-0.21, 0);
    bodyShape.closePath();

    const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
      depth: 1.05,
      bevelEnabled: true,
      bevelThickness: 0.035,
      bevelSize: 0.028,
      bevelSegments: 3,
    });
    const body = new THREE.Mesh(bodyGeo, housingMat);
    body.position.z = -0.92;
    g.add(body);

    // Sleek glowing cooling rails on both sides
    for (const sx of [-0.19, 0.19]) {
      const railGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.78, 12);
      railGeo.rotateX(Math.PI / 2);
      const rail = new THREE.Mesh(railGeo, glowMat);
      rail.position.set(sx, 0.02, -0.45);
      g.add(rail);
    }

    // Twin smooth tapered plasma barrels with cooling torus rings
    for (const sx of [-0.088, 0.088]) {
      const barrelGeo = new THREE.CylinderGeometry(0.042, 0.056, 1.18, 20);
      barrelGeo.rotateX(Math.PI / 2);
      const barrel = new THREE.Mesh(barrelGeo, darkMat);
      barrel.position.set(sx, 0, -1.0);
      g.add(barrel);

      for (const rz of [-0.78, -1.08, -1.34]) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.054, 0.011, 10, 20),
          rz < -1.25 ? glowMat : housingMat
        );
        ring.position.set(sx, 0, rz);
        g.add(ring);
      }

      const tipGeo = new THREE.CylinderGeometry(0.046, 0.046, 0.14, 20);
      tipGeo.rotateX(Math.PI / 2);
      const tip = new THREE.Mesh(tipGeo, glowMat);
      tip.position.set(sx, 0, -1.52);
      g.add(tip);
    }

    // Top smooth plasma energy spine
    const coreGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.62, 16);
    coreGeo.rotateX(Math.PI / 2);
    const core = new THREE.Mesh(coreGeo, glowMat);
    core.position.set(0, 0.155, -0.32);
    g.add(core);
    return g;
  }

  private loadValkyrieModels(chassisFallback: THREE.Group): void {
    this.chassisFallbackRef = chassisFallback;
    const loader = new GLTFLoader();

    loader.load(
      '/models/valkyrie_chassis.glb',
      (gltf) => {
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.receiveShadow = true;
            const name = obj.material.name;
            if (name === 'HullArmor' || name === 'HullDark') {
              obj.material.envMapIntensity = 0.85;
              obj.material.needsUpdate = true;
            } else {
              // Keep cockpit neon strips subtle right in front of the camera
              obj.material.color.multiplyScalar(0.35);
              obj.material.emissiveIntensity = 0.28;
              obj.material.envMapIntensity = 0.2;
              obj.material.roughness = 0.45;
              obj.material.needsUpdate = true;
            }
          }
        });
        this.valkyrieChassisObj = gltf.scene;
        this.valkyrieGroup.add(gltf.scene);
        this.applyVehicleForArc();
      },
      undefined,
      (err) => console.warn('Valkyrie chassis GLB load failed, using procedural fallback:', err)
    );

    loader.load(
      '/models/valkyrie_turret.glb',
      (gltf) => {
        const makeValkyrieTurret = (neonHex: number) => {
          const clone = gltf.scene.clone(true);
          clone.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
              const mat = obj.material.clone();
              if (mat.name === 'TurretGlow') {
                mat.color.setHex(neonHex).multiplyScalar(0.45);
                mat.emissive.setHex(neonHex);
                mat.emissiveIntensity = 0.32;
                mat.envMapIntensity = 0.2;
                mat.roughness = 0.45;
              } else {
                mat.envMapIntensity = 0.85;
              }
              obj.material = mat;
            }
          });
          return clone;
        };
        this.valkyrieTurretLeft = makeValkyrieTurret(0x00f3ff);
        this.valkyrieTurretRight = makeValkyrieTurret(0xff00e5);
        this.gunLeft.children.forEach((c) => {
          if (c !== this.desertTurretLeft) c.visible = false;
        });
        this.gunRight.children.forEach((c) => {
          if (c !== this.desertTurretRight) c.visible = false;
        });
        this.gunLeft.add(this.valkyrieTurretLeft);
        this.gunRight.add(this.valkyrieTurretRight);
        this.applyVehicleForArc();
      },
      undefined,
      (err) => console.warn('Valkyrie turret GLB load failed, using procedural fallback:', err)
    );

    // Optional Arc 3 (Padang Pasir) replacement vehicle: Armored 6x6 Gun-Truck + M2 .50 Cal
    loader.load(
      '/models/desert_truck_chassis.glb',
      (gltf) => {
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.receiveShadow = true;
            // Subtle warm golden-hour sheen on armored hood reflecting desert sunlight
            obj.material.envMapIntensity = 1.25;
            obj.material.roughness = Math.min(obj.material.roughness, 0.58);
            obj.material.needsUpdate = true;
          }
        });
        gltf.scene.visible = false;
        this.desertTruckChassisObj = gltf.scene;
        this.valkyrieGroup.add(gltf.scene);
        this.applyVehicleForArc();
      },
      undefined,
      () => console.info('desert_truck_chassis.glb belum ada di public/models/ (fallback ke Valkyrie-X).')
    );

    loader.load(
      '/models/desert_truck_turret.glb',
      (gltf) => {
        const makeTurret = (mirrorX: boolean) => {
          const clone = gltf.scene.clone(true);
          if (mirrorX) clone.scale.x = -1;
          clone.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
              obj.material = obj.material.clone();
              // Heat-haze specular sheen on metal M2 .50 cal barrels catching harsh desert sun
              obj.material.envMapIntensity = 1.45;
              if (obj.material.name.includes('Barrel') || obj.material.name.includes('Gunmetal')) {
                obj.material.roughness = 0.28;
                obj.material.metalness = 0.92;
              }
              if (mirrorX) obj.material.side = THREE.DoubleSide;
            }
          });
          clone.visible = false;
          return clone;
        };
        this.desertTurretLeft = makeTurret(true);
        this.desertTurretRight = makeTurret(false);
        this.gunLeft.add(this.desertTurretLeft);
        this.gunRight.add(this.desertTurretRight);
        this.applyVehicleForArc();
      },
      undefined,
      () => console.info('desert_truck_turret.glb belum ada di public/models/ (fallback ke Valkyrie-X turret).')
    );

    loader.load(
      '/models/desert_truck_full.glb',
      (gltf) => {
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.envMapIntensity = 0.9;
            obj.material.needsUpdate = true;
          }
        });
        this.desertFullTruckFallback.visible = false;
        this.desertFullTruck.add(gltf.scene);
      },
      undefined,
      () => console.info('desert_truck_full.glb belum ada di public/models/ (pakai placeholder 6x6 sementara).')
    );

    // Preload desert_wyvern.glb for the mysterious mid-Stage 2 backlit silhouette flyover!
    loader.load(
      '/models/desert_wyvern.glb?v=3',
      (gltf) => {
        const wyv = cloneSkinned(gltf.scene) as THREE.Group;
        wyv.scale.setScalar(4.4);
        wyv.rotation.y = Math.PI; // Fly forward away/overhead along the valley
        wyv.traverse((o) => {
          if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) {
            o.material = o.material.clone();
            // Dark backlit silhouette reading starkly against the blazing Sahara sun!
            o.material.color.setHex(0x1f140c);
            o.material.roughness = 0.78;
            o.material.metalness = 0.12;
            o.material.envMapIntensity = 0.35;
          }
        });
        this.flyoverModel = wyv;
        this.flyoverGroup.add(wyv);
        if (gltf.animations && gltf.animations.length > 0) {
          this.flyoverMixer = new THREE.AnimationMixer(wyv);
          const act = this.flyoverMixer.clipAction(gltf.animations[0]);
          act.timeScale = 0.38; // Minimal tense gliding wingbeats!
          act.play();
        }
      },
      undefined,
      () => console.info('desert_wyvern.glb belum ada untuk flyover Stage 2.')
    );

    loader.load(
      '/models/cyber_tower.glb',
      (gltf) => {
        this.towerTemplate = gltf.scene;
        if (this.arcId === 'cybercity' && (this.stageId === 1 || this.stageId === 2)) {
          this.attachCyberTowers();
        }
      },
      undefined,
      (err) => console.warn('Cyber tower GLB load failed:', err)
    );

    loader.load(
      '/models/desert_road.glb',
      (gltf) => {
        const root = gltf.scene;
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            // Hide the thin floating Sand_Dune ribbons from the GLB;
            // we replace them with solid grounded dunes in Three.js Y-up space!
            if (obj.name.startsWith('Sand_Dune')) {
              obj.visible = false;
              return;
            }
            if (obj.material instanceof THREE.Material) {
              obj.material.side = THREE.DoubleSide;
            }
          }
        });
        this.desertRoadTemplate = root;
        if (this.arcId === 'desert') {
          this.buildStage(this.stageId, 'desert');
        }
      },
      undefined,
      (err) => console.warn('Desert road GLB load failed:', err)
    );

    // Original Desert canyon road restored per user request (desert_map.glb disabled).
    // Load real desert prop GLBs (saguaro cactus, mesa, cliff) to replace procedural blocks!
    const normalizeProp = (root: THREE.Group, targetHeight: number): THREE.Group => {
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const scale = targetHeight / Math.max(size.y, 0.001);
      root.scale.setScalar(scale);
      root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
      root.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.receiveShadow = true;
          o.castShadow = true;
          if (o.material instanceof THREE.MeshStandardMaterial) {
            o.material.envMapIntensity = 0.72;
            o.material.needsUpdate = true;
          }
        }
      });
      const wrapper = new THREE.Group();
      wrapper.add(root);
      return wrapper;
    };

    loader.load(
      '/models/desert_cactus.glb',
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const g = (obj.geometry as THREE.BufferGeometry).clone();
            g.applyMatrix4(obj.matrixWorld);
            g.computeBoundingBox();
            if (g.boundingBox) {
              const sz = new THREE.Vector3();
              g.boundingBox.getSize(sz);
              const s = 4.2 / Math.max(sz.y, 0.001);
              g.translate(0, -g.boundingBox.min.y, 0);
              g.scale(s, s, s);
            }
            const m = (Array.isArray(obj.material) ? obj.material[0] : obj.material).clone();
            if (m instanceof THREE.MeshStandardMaterial) m.envMapIntensity = 0.65;
            this.desertInstancing.setCactusModel(g, m);
          }
        });
      },
      undefined,
      (err) => console.warn('Desert cactus GLB load failed:', err)
    );

    loader.load(
      '/models/desert_mesa.glb',
      (gltf) => {
        this.desertMesaTemplate = normalizeProp(gltf.scene, 19.0);
        if (this.arcId === 'desert') this.buildStage(this.stageId, 'desert');
      },
      undefined,
      (err) => console.warn('Desert mesa GLB load failed:', err)
    );

    loader.load(
      '/models/desert_cliff.glb',
      (gltf) => {
        this.desertCliffTemplate = normalizeProp(gltf.scene, 12.5);
        if (this.arcId === 'desert') this.buildStage(this.stageId, 'desert');
      },
      undefined,
      (err) => console.warn('Desert cliff GLB load failed:', err)
    );

    // Swap live menu diorama boss meshes with Colab Blender GLBs once loaded
    loader.load(
      '/models/cyber_titan_head.glb',
      (gltf) => {
        const seg0 = this.menuBossSegs[0];
        if (!seg0) return;
        const head = gltf.scene.clone(true);
        head.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.envMapIntensity = 1.05;
            if (obj.material.emissiveIntensity > 0.85) obj.material.emissiveIntensity = 0.85;
          }
        });
        head.scale.setScalar(1.05);
        const placeholder = seg0.getObjectByName('menuSegHull');
        if (placeholder) placeholder.visible = false;
        seg0.add(head);
      },
      undefined,
      () => {}
    );

    loader.load(
      '/models/cyber_titan_seg.glb',
      (gltf) => {
        for (let i = 1; i < this.menuBossSegs.length; i++) {
          const seg = this.menuBossSegs[i];
          const body = gltf.scene.clone(true);
          body.traverse((obj) => {
            if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
              obj.material.envMapIntensity = 1.05;
              if (obj.material.emissiveIntensity > 0.85) obj.material.emissiveIntensity = 0.85;
            }
          });
          body.scale.setScalar(Math.max(0.68, 1.08 - i * 0.05));
          const placeholder = seg.getObjectByName('menuSegHull');
          if (placeholder) placeholder.visible = false;
          seg.add(body);
        }
        // Hide old placeholder cone legs once real Feral Taotie GLB segments load
        for (const oldLeg of this.menuBossLegs) {
          oldLeg.visible = false;
        }
      },
      undefined,
      () => {}
    );
  }

  private buildMenuDiorama(armorMat: THREE.MeshStandardMaterial, darkMat: THREE.MeshStandardMaterial) {
    const root = new THREE.Group();

    // Hero Valkyrie-X fighter (facing -Z toward the boss)
    const ship = new THREE.Group();
    ship.position.set(-0.6, 2.5, -5.0);

    const fuseGeo = new THREE.CylinderGeometry(0.45, 1.05, 4.4, 14);
    fuseGeo.rotateX(Math.PI / 2);
    const fuse = new THREE.Mesh(fuseGeo, armorMat);
    fuse.scale.set(1.25, 0.48, 1.0);
    ship.add(fuse);

    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 16, 12),
      new THREE.MeshStandardMaterial({ color: 0x0b2538, metalness: 0.9, roughness: 0.1 })
    );
    canopy.scale.set(0.82, 0.52, 1.65);
    canopy.position.set(0, 0.42, -0.15);
    ship.add(canopy);

    for (const s of [-1, 1]) {
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, -1.6);
      wingShape.lineTo(s * 2.45, -2.05);
      wingShape.lineTo(s * 2.45, -1.05);
      wingShape.lineTo(0, 1.0);
      wingShape.closePath();
      const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.04,
        bevelSegments: 2,
      });
      wingGeo.rotateX(-Math.PI / 2);
      const wing = new THREE.Mesh(wingGeo, darkMat);
      wing.position.set(s * 0.65, -0.04, 0.25);
      ship.add(wing);

      const trimColor = s < 0 ? 0x00d9ff : 0xe028c8;
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.72, 14), darkMat);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(s * 0.52, 0.02, 2.25);
      ship.add(nozzle);

      const flame = new THREE.Mesh(
        new THREE.ConeGeometry(0.28, 1.8, 12),
        new THREE.MeshBasicMaterial({ color: trimColor, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
      );
      flame.rotation.x = Math.PI / 2;
      flame.position.set(s * 0.52, 0.02, 3.2);
      ship.add(flame);

      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 1.65, 10), darkMat);
      gun.rotation.x = Math.PI / 2;
      gun.position.set(s * 1.5, 0.14, -1.25);
      ship.add(gun);
    }

    const muzzleL = new THREE.Object3D();
    muzzleL.position.set(-1.5, 0.14, -2.1);
    ship.add(muzzleL);
    const muzzleR = new THREE.Object3D();
    muzzleR.position.set(1.5, 0.14, -2.1);
    ship.add(muzzleR);
    root.add(ship);

    // Colossal 8-segment Centipede Titan boss facing +Z back toward Valkyrie-X
    const bossRoot = new THREE.Group();
    bossRoot.position.set(2.4, 4.1, -22.5);
    const bossArmor = new THREE.MeshStandardMaterial({ color: 0x1a0812, metalness: 0.9, roughness: 0.25 });
    const bossRed = new THREE.MeshBasicMaterial({ color: 0xff1f48 });
    const bossAmber = new THREE.MeshBasicMaterial({ color: 0xff9d1a });
    this.menuBossSegs = [];
    this.menuBossLegs = [];

    for (let i = 0; i < 8; i++) {
      const seg = new THREE.Group();
      const rad = i === 0 ? 2.1 : Math.max(1.05, 1.75 - i * 0.09);

      const hull = new THREE.Group();
      hull.name = 'menuSegHull';
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.95, rad, 2.2, 12), bossArmor);
      cyl.rotation.x = Math.PI / 2;
      hull.add(cyl);
      const core = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.56, 10, 8), bossRed);
      core.position.set(0, -0.15, 0.72);
      hull.add(core);
      seg.add(hull);

      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.ConeGeometry(0.14, 2.2, 6), i % 2 === 0 ? bossAmber : bossArmor);
        leg.position.set(side * (rad + 0.75), -0.45, 0);
        leg.rotation.z = side * 0.95 + Math.PI;
        seg.add(leg);
        this.menuBossLegs.push(leg);
      }

      seg.position.set(0, 0, -i * 2.55);
      bossRoot.add(seg);
      this.menuBossSegs.push(seg);
    }
    root.add(bossRoot);

    // Responsive dark contact shadow directly under the lobby boss on the wet asphalt
    const shCanvas = document.createElement('canvas');
    shCanvas.width = 128;
    shCanvas.height = 128;
    const sctx = shCanvas.getContext('2d')!;
    const sgrad = sctx.createRadialGradient(64, 64, 10, 64, 64, 60);
    sgrad.addColorStop(0, 'rgba(0, 0, 0, 0.95)');
    sgrad.addColorStop(0.6, 'rgba(0, 0, 0, 0.65)');
    sgrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sctx.fillStyle = sgrad;
    sctx.fillRect(0, 0, 128, 128);
    const shGeo = new THREE.PlaneGeometry(1, 1);
    shGeo.rotateX(-Math.PI / 2);
    const bossShadow = new THREE.Mesh(
      shGeo,
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(shCanvas),
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    bossShadow.position.set(2.0, 0.09, -29.0);
    bossShadow.scale.set(9.8, 1, 20.5);
    bossShadow.renderOrder = -1;
    this.menuBossShadow = bossShadow;
    root.add(bossShadow);

    // Perfectly straight unit-length laser bolts (aligned dynamically every frame!)
    const boltGeo = new THREE.CylinderGeometry(0.065, 0.065, 1, 10);
    const boltL = new THREE.Mesh(
      boltGeo,
      new THREE.MeshBasicMaterial({ color: 0x00f3ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    const boltR = new THREE.Mesh(
      boltGeo,
      new THREE.MeshBasicMaterial({ color: 0xff2ed9, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    root.add(boltL, boltR);

    const impact = new THREE.Mesh(
      new THREE.SphereGeometry(0.68, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    root.add(impact);

    const impactLight = new THREE.PointLight(0xff8c2b, 3.2, 18);
    root.add(impactLight);

    return { root, ship, muzzleL, muzzleR, bossRoot, boltL, boltR, impact, impactLight };
  }

  public setMenuMode(active: boolean): void {
    if (this.menuMode === active) return;
    this.menuMode = active;
    this.menuDiorama.visible = active;
    this.valkyrieGroup.visible = !active;
  }

  public updateMenuScene(dt: number, elapsed: number): void {
    const cfg = getStageConfig('cybercity', 1);
    const speed = cfg.speed * 0.42;
    this.scrollZ += speed * dt;
    this.instancing.update(speed, dt);
    this.desertInstancing.update(speed, dt);
    this.volumetric.update(speed, dt, elapsed);
    this.planarReflection.update(elapsed, this.scrollZ);
    const chunkLen = 30;
    const totalLen = this.trackChunks.length * chunkLen;
    for (const chunk of this.trackChunks) {
      chunk.position.z += speed * dt;
      if (chunk.position.z > chunkLen) chunk.position.z -= totalLen;
    }

    // Smooth slithering Feral Taotie boss (raised clearance so legs NEVER clip the road!)
    const bob = Math.sin(elapsed * 1.1) * 0.25;
    this.menuBossRoot.position.set(
      1.6 + Math.sin(elapsed * 0.55) * 0.65,
      4.55 + bob,
      -22.5
    );
    for (let s = 0; s < this.menuBossSegs.length; s++) {
      const seg = this.menuBossSegs[s];
      const phase = elapsed * 3.1 - s * 0.58;
      const legRipple = Math.sin(elapsed * 10.2 - s * 1.15);
      seg.position.x = Math.sin(phase) * (s === 0 ? 0.55 : 0.95 + s * 0.08);
      seg.position.y = Math.cos(elapsed * 2.2 - s * 0.45) * 0.34 + legRipple * 0.09;
      seg.rotation.y = Math.cos(phase) * 0.25;
      seg.rotation.z = -Math.sin(phase) * 0.14 + legRipple * 0.14;
      seg.rotation.x = Math.sin(elapsed * 2.2 - s * 0.45) * 0.09;
    }
    if (this.menuBossShadow) {
      const hFactor = THREE.MathUtils.clamp(1 - (this.menuBossRoot.position.y - 3.8) * 0.12, 0.72, 1.0);
      this.menuBossShadow.position.x = this.menuBossRoot.position.x;
      this.menuBossShadow.position.z = this.menuBossRoot.position.z - 6.8;
      this.menuBossShadow.scale.set(9.8 * hFactor, 1, 20.5 * hFactor);
      (this.menuBossShadow.material as THREE.MeshBasicMaterial).opacity = 0.92 * hFactor;
    }
    for (let l = 0; l < this.menuBossLegs.length; l++) {
      const side = l % 2 === 0 ? -1 : 1;
      this.menuBossLegs[l].rotation.z = side * (0.95 + Math.sin(elapsed * 10 + l * 0.7) * 0.22) + Math.PI;
    }

    // Smooth hovering & banking Valkyrie-X tracking boss line so twin lasers stay parallel & straight
    const trackX = this.menuBossRoot.position.x * 0.85 + Math.sin(elapsed * 0.85) * 0.28;
    this.menuShip.position.set(
      trackX,
      2.6 + Math.sin(elapsed * 1.6) * 0.18,
      -5.0 + Math.cos(elapsed * 0.65) * 0.25
    );
    this.menuShip.rotation.set(
      Math.cos(elapsed * 1.6) * 0.035,
      Math.sin(elapsed * 0.85) * -0.04,
      -Math.cos(elapsed * 0.85) * 0.11
    );

    // Update world matrices BEFORE reading muzzle & boss positions so lasers lock perfectly with zero 1-frame lag!
    this.menuDiorama.updateMatrixWorld(true);

    // Straight twin laser bolts hitting left & right sides of the boss chest with clamped horizontal angle
    const targetPos = this.menuBossSegs[0].getWorldPosition(this.menuVecB);
    targetPos.z += 1.1;

    const placeStraightBolt = (bolt: THREE.Mesh, muzzle: THREE.Object3D, lateralOffset: number, pulsePhase: number) => {
      const from = muzzle.getWorldPosition(this.menuVecA);
      const aimX = THREE.MathUtils.clamp(targetPos.x + lateralOffset, from.x - 1.15, from.x + 1.15);
      const aimY = THREE.MathUtils.clamp(targetPos.y, from.y + 0.4, from.y + 1.8);
      this.menuVecDir.set(aimX - from.x, aimY - from.y, targetPos.z - from.z);
      const dist = this.menuVecDir.length();
      bolt.position.copy(from).addScaledVector(this.menuVecDir, 0.5);
      this.menuVecDir.normalize();
      this.menuQuat.setFromUnitVectors(this.menuUp, this.menuVecDir);
      bolt.quaternion.copy(this.menuQuat);
      const pulse = 0.75 + 0.45 * Math.sin(elapsed * 22 + pulsePhase);
      bolt.scale.set(pulse, dist, pulse);
      (bolt.material as THREE.MeshBasicMaterial).opacity = 0.55 + 0.4 * Math.abs(Math.sin(elapsed * 16 + pulsePhase));
    };

    placeStraightBolt(this.menuBoltL, this.menuMuzzleL, -1.05, 0);
    placeStraightBolt(this.menuBoltR, this.menuMuzzleR, 1.05, Math.PI * 0.65);

    this.menuImpact.position.copy(targetPos);
    const impScale = 0.7 + 0.55 * Math.abs(Math.sin(elapsed * 18));
    this.menuImpact.scale.setScalar(impScale);
    this.menuImpactLight.position.copy(targetPos).add(new THREE.Vector3(0, 0, 1.0));
    this.menuImpactLight.intensity = 2.0 + impScale * 2.2;

    // Gentle breathing camera at ~140° side-rear angle, slightly pulled back
    const camAngle = Math.PI * (140 / 180) + Math.sin(elapsed * 0.25) * 0.04;
    const camDist = 9.4 + Math.sin(elapsed * 0.35) * 0.4;
    this.camera.position.set(
      this.menuShip.position.x - Math.sin(camAngle) * camDist,
      this.menuShip.position.y + 2.6 + Math.cos(elapsed * 0.4) * 0.2,
      this.menuShip.position.z - Math.cos(camAngle) * camDist
    );
    this.camera.lookAt(1.0, 3.2, -13.5);
    this.camera.fov = 56;
    this.camera.updateProjectionMatrix();
  }

  private attachCyberTowers(): void {
    if (!this.towerTemplate) return;
    const isStage1 = this.stageId === 1;
    for (let i = 0; i < this.trackChunks.length; i++) {
      const chunk = this.trackChunks[i];
      if (chunk.userData.hasGlbTower) continue;
      chunk.userData.hasGlbTower = true;
      for (const side of [-1, 1]) {
        const clone = this.towerTemplate.clone(true);
        const accentHex = (i + (side > 0 ? 1 : 0)) % 2 === 0 ? 0x00f3ff : 0xff00e5;
        clone.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            const mat = obj.material.clone();
            if (mat.name === 'TowerGlow') {
              mat.color.setHex(accentHex);
              mat.emissive.setHex(accentHex);
              mat.emissiveIntensity = 0.8;
            } else {
              mat.envMapIntensity = 1.1;
            }
            obj.material = mat;
          }
        });
        const scaleY = 0.85 + ((i * 3 + (side > 0 ? 1 : 0)) % 4) * 0.22;
        clone.scale.set(isStage1 ? 1.1 : 1.35, scaleY, isStage1 ? 1.1 : 1.35);
        clone.position.set(side * (isStage1 ? 23.5 : 32.0), isStage1 ? 0 : -8, -4);
        chunk.add(clone);
      }
    }
  }

  public triggerGunRecoil(playerId: 1 | 2): void {
    if (playerId === 1) {
      this.gunLeftRecoil = 0.22;
      this.muzzleLightL.intensity = 1.1;
    } else {
      this.gunRightRecoil = 0.22;
      this.muzzleLightR.intensity = 1.1;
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

  private applyVehicleForArc(): void {
    const useDesertTruck = this.arcId === 'desert' && this.desertTruckChassisObj !== null;
    if (this.desertTruckChassisObj) {
      this.desertTruckChassisObj.visible = useDesertTruck;
    }
    if (this.valkyrieChassisObj) {
      this.valkyrieChassisObj.visible = !useDesertTruck;
    }
    if (this.chassisFallbackRef) {
      this.chassisFallbackRef.visible = !useDesertTruck && this.valkyrieChassisObj === null;
    }

    const useDesertTurrets =
      this.arcId === 'desert' && this.desertTurretLeft !== null && this.desertTurretRight !== null;
    if (this.desertTurretLeft) this.desertTurretLeft.visible = useDesertTurrets;
    if (this.desertTurretRight) this.desertTurretRight.visible = useDesertTurrets;
    if (this.valkyrieTurretLeft) this.valkyrieTurretLeft.visible = !useDesertTurrets;
    if (this.valkyrieTurretRight) this.valkyrieTurretRight.visible = !useDesertTurrets;
  }

  public buildStage(stageId: StageId, arcId: ArcId = this.arcId): void {
    this.stageId = stageId;
    this.arcId = arcId;
    this.desertBossBlocked = arcId === 'desert' && stageId === 3;
    this.desertEndingStopped = false;
    this.flyoverTriggered = false;
    this.flyoverActive = false;
    this.flyoverElapsed = 0;
    this.flyoverBurstPlayed = false;
    this.flyoverGroup.visible = false;
    this.flyoverShadow.visible = false;
    this.flyoverFeathers.visible = false;
    this.applyVehicleForArc();
    this.stageElapsed = 0;
    this.rearChaseActive = false;
    this.rearWhipAnim = -1;
    this.rearFlowDir = 1;
    const cfg = getStageConfig(arcId, stageId);
    const arc = ARCS[arcId];
    const isDesert = arcId === 'desert';
    const isDesertCanyon = isDesert && stageId === 2;
    this.scene.background = new THREE.Color(isDesertCanyon ? 0xc49562 : cfg.fogColor);
    this.scene.fog = new THREE.FogExp2(
      isDesertCanyon ? 0xc49562 : cfg.fogColor,
      isDesertCanyon ? 0.0138 : isDesert ? 0.0115 : stageId === 3 ? 0.0125 : 0.0092
    );
    this.ambientLight.color.setHex(isDesert ? 0xd9b38c : cfg.ambientColor);
    this.ambientLight.intensity = arcId === 'cybercity' ? 1.65 : isDesert ? 1.15 : 1.35;
    this.dirLight.color.setHex(
      isDesert ? 0xffe0a3 : arcId === 'glacier' ? 0xf2f8ff : arcId === 'jungle' ? 0xf0f7e6 : 0xa8f2ff
    );
    this.dirLight.intensity = arcId === 'cybercity' ? 1.9 : isDesert ? 2.15 : 1.65;
    if (isDesert) {
      // Dramatic low-angle golden-hour sunlight casting long angled shadows across canyon road
      this.dirLight.position.set(22, 14, 10);
    } else {
      this.dirLight.position.set(12, 28, 16);
    }
    // Selective HDR Bloom & ACES Color Grading per Arc
    const isCyber = arcId === 'cybercity';
    if (isCyber) {
      this.bloomPass.strength = RENDER_CONFIG.bloom.cyberStrength;
      this.bloomPass.threshold = RENDER_CONFIG.bloom.cyberThreshold;
      this.bloomPass.radius = RENDER_CONFIG.bloom.cyberRadius;
      this.colorGradingPass.uniforms.uStrength.value = RENDER_CONFIG.colorGrading.cyberStrength;
      this.colorGradingPass.uniforms.uExposure.value = RENDER_CONFIG.colorGrading.exposure;
      this.colorGradingPass.uniforms.uContrast.value = RENDER_CONFIG.colorGrading.contrast;
      this.colorGradingPass.uniforms.uSaturation.value = RENDER_CONFIG.colorGrading.saturation;
      this.colorGradingPass.uniforms.uVignetteStrength.value = RENDER_CONFIG.colorGrading.vignetteStrength;
      this.colorGradingPass.uniforms.uVignetteRadius.value = RENDER_CONFIG.colorGrading.vignetteRadius;
      (this.colorGradingPass.uniforms.uShadowTint.value as THREE.Vector3).set(0.02, 0.09, 0.13);
      (this.colorGradingPass.uniforms.uHighlightTint.value as THREE.Vector3).set(1.06, 0.96, 0.88);
      this.colorGradingPass.uniforms.uAccentBoost.value = 0.0;
    } else if (isDesert) {
      this.bloomPass.strength = RENDER_CONFIG.desert.bloom.strength;
      this.bloomPass.threshold = RENDER_CONFIG.desert.bloom.threshold;
      this.bloomPass.radius = RENDER_CONFIG.desert.bloom.radius;
      this.colorGradingPass.uniforms.uStrength.value = RENDER_CONFIG.desert.colorGrading.strength;
      this.colorGradingPass.uniforms.uExposure.value = RENDER_CONFIG.desert.colorGrading.exposure;
      this.colorGradingPass.uniforms.uContrast.value = RENDER_CONFIG.desert.colorGrading.contrast;
      this.colorGradingPass.uniforms.uSaturation.value = RENDER_CONFIG.desert.colorGrading.saturation;
      this.colorGradingPass.uniforms.uVignetteStrength.value = RENDER_CONFIG.desert.colorGrading.vignetteStrength;
      this.colorGradingPass.uniforms.uVignetteRadius.value = RENDER_CONFIG.desert.colorGrading.vignetteRadius;
      // Deep terracotta/rust shadows & golden-amber highlights + plasma accent punch
      (this.colorGradingPass.uniforms.uShadowTint.value as THREE.Vector3).set(0.14, 0.04, 0.02);
      (this.colorGradingPass.uniforms.uHighlightTint.value as THREE.Vector3).set(1.12, 0.97, 0.78);
      this.colorGradingPass.uniforms.uAccentBoost.value = RENDER_CONFIG.desert.colorGrading.accentBoost;
    } else {
      this.bloomPass.strength = RENDER_CONFIG.bloom.naturalStrength;
      this.bloomPass.threshold = 0.92;
      this.bloomPass.radius = RENDER_CONFIG.bloom.cyberRadius;
      this.colorGradingPass.uniforms.uStrength.value = RENDER_CONFIG.colorGrading.naturalStrength;
      this.colorGradingPass.uniforms.uExposure.value = RENDER_CONFIG.colorGrading.exposure;
      this.colorGradingPass.uniforms.uContrast.value = RENDER_CONFIG.colorGrading.contrast;
      this.colorGradingPass.uniforms.uSaturation.value = RENDER_CONFIG.colorGrading.saturation;
      this.colorGradingPass.uniforms.uVignetteStrength.value = RENDER_CONFIG.colorGrading.vignetteStrength;
      this.colorGradingPass.uniforms.uVignetteRadius.value = RENDER_CONFIG.colorGrading.vignetteRadius;
      (this.colorGradingPass.uniforms.uShadowTint.value as THREE.Vector3).set(0.02, 0.09, 0.13);
      (this.colorGradingPass.uniforms.uHighlightTint.value as THREE.Vector3).set(1.06, 0.96, 0.88);
      this.colorGradingPass.uniforms.uAccentBoost.value = 0.0;
    }
    this.scene.environment = isCyber ? this.cyberEnvMap : isDesert ? this.desertEnvMap : null;
    this.instancing.setVisible(isCyber && stageId !== 3);
    this.desertInstancing.setVisible(isDesert);
    this.desertMapGroup.visible = false;
    for (const ch of this.trackChunks) {
      ch.visible = true;
    }
    this.volumetric.setVisible(isCyber || (isDesert && RENDER_CONFIG.desert.volumetric.enabled));
    if (isDesert) {
      this.volumetric.setDesertMode(true);
    } else {
      this.volumetric.setEmergencyMode(stageId === 3);
    }
    // Planar reflection: wet puddles in Cybercity (non-tunnel) & heat-mirage shimmer in Desert
    const activeAsphalt = stageId === 3 ? this.asphaltEmergencyPBR : this.asphaltPBR;
    if (isCyber && stageId !== 3) {
      this.planarReflection.setParams(RENDER_CONFIG.planarReflection);
      this.planarReflection.setRoughnessMap(activeAsphalt.roughnessMap);
      this.planarReflection.setVisible(true);
    } else if (isDesert && this.desertMapChunks.length === 0 && RENDER_CONFIG.desert.mirageReflection.enabled) {
      this.planarReflection.setParams(RENDER_CONFIG.desert.mirageReflection);
      this.planarReflection.setRoughnessMap(this.desertTrackPBR.roughnessMap);
      this.planarReflection.setVisible(true);
    } else {
      this.planarReflection.setVisible(false);
    }
    this.planarReflection.setFogColor(cfg.fogColor);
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
          : arcId === 'desert'
          ? new THREE.MeshStandardMaterial({
              map: this.desertTrackPBR.map,
              normalMap: this.desertTrackPBR.normalMap,
              normalScale: new THREE.Vector2(RENDER_CONFIG.desert.pbr.trackNormalScale, RENDER_CONFIG.desert.pbr.trackNormalScale),
              roughnessMap: this.desertTrackPBR.roughnessMap,
              metalnessMap: this.desertTrackPBR.metalnessMap,
              aoMap: this.desertTrackPBR.aoMap,
              metalness: 0.08,
              roughness: 1.0,
              envMapIntensity: RENDER_CONFIG.desert.pbr.envIntensity,
            })
          : new THREE.MeshStandardMaterial({
              color: roadBaseColor,
              metalness: arcId === 'glacier' ? 0.35 : 0.08,
              roughness: arcId === 'glacier' ? 0.32 : 0.82,
            })
      );
      road.rotation.x = -Math.PI / 2;
      chunk.add(road);
      if (arcId === 'cybercity' || arcId === 'desert') this.roadMeshes.push(road);

      // Glowing neon lane strips ONLY in Cybercity!
      if (arcId === 'cybercity') {
        const stripColor = stageId === 3 ? 0xff003c : stageId === 4 ? 0xb026ff : 0x00f3ff;
        const stripRightColor = stageId === 3 ? 0xff003c : 0xff00e5;

        const stripLen = chunkLength + 3.2; // Overlap slightly so curves never show gaps
        const leftStrip = new THREE.Mesh(
          new THREE.PlaneGeometry(0.28, stripLen),
          new THREE.MeshBasicMaterial({ color: stripColor })
        );
        leftStrip.rotation.x = -Math.PI / 2;
        leftStrip.position.set(-roadWidth * 0.42, 0.02, 0);
        chunk.add(leftStrip);

        const rightStrip = new THREE.Mesh(
          new THREE.PlaneGeometry(0.28, stripLen),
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
        // === ARC 3: PADANG PASIR (Organic Noise-Displaced Sandstone Mesas + Natural PBR Dunes!) ===
        const desertSandMat = new THREE.MeshStandardMaterial({
          map: this.desertSandPBR.map,
          normalMap: this.desertSandPBR.normalMap,
          normalScale: new THREE.Vector2(0.45, 0.45),
          roughnessMap: this.desertSandPBR.roughnessMap,
          metalnessMap: this.desertSandPBR.metalnessMap,
          roughness: 0.92,
          metalness: 0.02,
          envMapIntensity: 0.55,
        });
        const desertRockMat = new THREE.MeshStandardMaterial({
          map: this.desertSandstonePBR.map,
          normalMap: this.desertSandstonePBR.normalMap,
          normalScale: new THREE.Vector2(0.65, 0.65),
          roughnessMap: this.desertSandstonePBR.roughnessMap,
          metalnessMap: this.desertSandstonePBR.metalnessMap,
          roughness: 0.91,
          metalness: 0.03,
          envMapIntensity: 0.42,
        });

        if (this.desertRoadTemplate) {
          road.visible = false;
          const glbChunk = this.desertRoadTemplate.clone(true);
          glbChunk.position.set(0, 0.0, 0);
          glbChunk.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              const lowerName = obj.name.toLowerCase();
              if (lowerName.includes('road') || lowerName.includes('track') || lowerName.includes('floor')) {
                this.roadMeshes.push(obj);
              }
              if (obj.material instanceof THREE.MeshStandardMaterial) {
                obj.material.envMapIntensity = 0.55;
              }
            }
          });
          chunk.add(glbChunk);
        }

        // Wide solid desert ground base extending far to horizon (prevents any seam or gap)
        const sandBase = new THREE.Mesh(
          new THREE.PlaneGeometry(160, chunkLength + 0.5),
          desertSandMat
        );
        sandBase.rotation.x = -Math.PI / 2;
        sandBase.position.set(0, -0.04, 0);
        chunk.add(sandBase);

        // Undulating organic sand dunes along both canyon road edges
        for (const side of [-1, 1]) {
          const hillGeo = new THREE.PlaneGeometry(38, chunkLength + 0.4, 12, 10);
          hillGeo.rotateX(-Math.PI / 2);
          const pos = hillGeo.attributes.position as THREE.BufferAttribute;
          for (let vi = 0; vi < pos.count; vi++) {
            const lx = pos.getX(vi);
            const lz = pos.getZ(vi);
            const t = side > 0 ? (lx + 19) / 38 : (19 - lx) / 38;
            const wave =
              Math.sin(lz * 0.19 + i * 1.1) * 1.6 +
              Math.cos(lx * 0.16 + lz * 0.11 + i * 0.7) * 1.2;
            const h = Math.pow(Math.max(0, t), 1.65) * (6.2 + wave);
            pos.setY(vi, Math.max(0, h));
          }
          hillGeo.computeVertexNormals();
          const hillMesh = new THREE.Mesh(hillGeo, desertSandMat);
          hillMesh.position.set(side * 33, -0.05, 0);
          chunk.add(hillMesh);
        }

        // Real GLB desert mesas & cliffs along canyon edges (fallback to procedural cylinder mesas until loaded)
        for (const side of [-1, 1]) {
          const seed = i * 13 + (side > 0 ? 7 : 3);
          const useMesa = this.desertMesaTemplate && (i % 2 === 0 || !this.desertCliffTemplate);
          const useCliff = this.desertCliffTemplate && !useMesa;
          if (useMesa && this.desertMesaTemplate) {
            const mesa = this.desertMesaTemplate.clone(true);
            const s = 0.78 + (seed % 5) * 0.14;
            mesa.scale.set(s, s * (0.88 + (seed % 3) * 0.16), s);
            mesa.position.set(side * (23.0 + (seed % 4) * 2.2), -1.0, -3);
            mesa.rotation.y = (seed % 8) * 0.78;
            chunk.add(mesa);
          } else if (useCliff && this.desertCliffTemplate) {
            const cliff = this.desertCliffTemplate.clone(true);
            const s = 0.72 + (seed % 4) * 0.15;
            cliff.scale.set(s, s * (0.82 + (seed % 3) * 0.14), s);
            cliff.position.set(side * (18.5 + (seed % 3) * 2.4), -0.8, -2);
            cliff.rotation.y = (seed % 8) * 0.78;
            chunk.add(cliff);
          } else {
            const h = 11 + (seed % 11);
            const baseR = 7.4 + ((seed * 3) % 4) * 0.8;
            const mesaGeo = new THREE.CylinderGeometry(baseR * 0.48, baseR, h, 9, 4);
            const mPos = mesaGeo.attributes.position as THREE.BufferAttribute;
            for (let vi = 0; vi < mPos.count; vi++) {
              const vx = mPos.getX(vi);
              const vy = mPos.getY(vi);
              const vz = mPos.getZ(vi);
              const radial = Math.hypot(vx, vz);
              if (radial > 0.1) {
                const ang = Math.atan2(vz, vx);
                const step = Math.sin((vy / h) * Math.PI * 5.0 + seed) * 0.12;
                const jag =
                  Math.sin(ang * 3 + seed) * 0.18 +
                  Math.cos(ang * 5 - vy * 0.4 + seed) * 0.14;
                const scaleR = 1.0 + step + jag;
                mPos.setX(vi, vx * scaleR);
                mPos.setZ(vi, vz * scaleR);
              }
            }
            mesaGeo.computeVertexNormals();
            const mesa = new THREE.Mesh(mesaGeo, desertRockMat);
            mesa.position.set(side * (21.5 + (seed % 3) * 1.8), h / 2 - 1.2, -3);
            mesa.rotation.y = (seed % 6) * 0.55;
            chunk.add(mesa);
          }

          if (!this.desertRoadTemplate && (stageId === 1 || stageId === 4 || i % 2 === 0)) {
            const panel = new THREE.Mesh(
              new THREE.BoxGeometry(4.2, 0.16, 2.8),
              new THREE.MeshStandardMaterial({ color: 0x2c4257, metalness: 0.45, roughness: 0.42 })
            );
            panel.position.set(side * 10.2, 2.2, -9);
            panel.rotation.z = side * -0.45;
            panel.rotation.x = 0.2;
            chunk.add(panel);
          }

          if (!this.desertRoadTemplate) {
            const marker = new THREE.Mesh(
              new THREE.BoxGeometry(0.45, 1.4, 0.45),
              new THREE.MeshStandardMaterial({ color: 0xc29e76, roughness: 0.95 })
            );
            marker.position.set(side * 8.4, 0.7, -5);
            chunk.add(marker);
          }
        }
        // Thin HDR emissive neon magenta guide poles on right shoulder (bloom accent)
        const guidePole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.045, 0.045, 2.2, 6),
          new THREE.MeshBasicMaterial({ color: 0xff2ad4 })
        );
        guidePole.position.set(8.1, 1.1, -12);
        chunk.add(guidePole);
        if (stageId === 3) {
          const rib = new THREE.Mesh(
            new THREE.TorusGeometry(11.2, 0.65, 8, 16, Math.PI),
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
        const curbMat = new THREE.MeshStandardMaterial({ color: 0x162038, metalness: 0.78, roughness: 0.34 });
        for (const side of [-1, 1]) {
          // Smooth beveled sidewalk curb separating road and buildings
          const curb = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.34, chunkLength), curbMat);
          curb.position.set(side * (roadWidth * 0.5 + 0.85), 0.17, 0);
          chunk.add(curb);

          const h = 22 + ((i * 7 + (side > 0 ? 5 : 2)) % 22);
          const facade = (i + (side > 0 ? 1 : 0)) % 2 === 0 ? this.facadeCyanPBR : this.facadeMagentaPBR;
          const accentColor = side < 0 ? 0x00f3ff : 0xff00e5;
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

          // Recessed glowing horizontal trim band & smooth crown
          const midBand = new THREE.Mesh(
            new THREE.BoxGeometry(8.75, 0.22, chunkLength - 1.3),
            new THREE.MeshBasicMaterial({ color: accentColor, transparent: true, opacity: 0.72 })
          );
          midBand.position.set(side * 13.8, 10.5 + (i % 3) * 2.4, 0);
          chunk.add(midBand);

          const crown = new THREE.Mesh(
            new THREE.BoxGeometry(8.9, 0.36, chunkLength - 1.0),
            new THREE.MeshBasicMaterial({ color: accentColor })
          );
          crown.position.set(side * 13.8, h + 0.16, 0);
          chunk.add(crown);

          const bbMat = new THREE.MeshBasicMaterial({
            map: billboards[(i + (side > 0 ? 1 : 0)) % billboards.length],
            side: THREE.DoubleSide,
          });
          const bbFrame = new THREE.Mesh(new THREE.BoxGeometry(7.35, 3.85, 0.16), curbMat);
          bbFrame.position.set(side * 9.08, 6.8 + (i % 2) * 2.5, -5);
          bbFrame.rotation.y = side * -Math.PI * 0.38;
          chunk.add(bbFrame);

          const bb = new THREE.Mesh(new THREE.PlaneGeometry(7.0, 3.5), bbMat);
          bb.position.set(side * 8.95, 6.8 + (i % 2) * 2.5, -5);
          bb.rotation.y = side * -Math.PI * 0.38;
          chunk.add(bb);
        }

        // Smooth curved neon overhead sky-arch instead of a flat floating bar
        if (i % 2 === 0) {
          const archColor = i % 4 === 0 ? 0x00f3ff : 0xff00e5;
          const archRib = new THREE.Mesh(
            new THREE.TorusGeometry(9.4, 0.32, 12, 32, Math.PI),
            new THREE.MeshStandardMaterial({ color: 0x162038, metalness: 0.88, roughness: 0.24 })
          );
          archRib.position.set(0, 6.4, 0);
          chunk.add(archRib);

          const archGlow = new THREE.Mesh(
            new THREE.TorusGeometry(9.12, 0.11, 10, 32, Math.PI),
            new THREE.MeshBasicMaterial({ color: archColor })
          );
          archGlow.position.set(0, 6.4, 0);
          chunk.add(archGlow);
        }
      } else if (stageId === 2) {
        const railLen = chunkLength + 3.4; // Overlap cleanly so curved Skyway rails never break apart
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(0.45, 1.05, railLen),
            new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.88, roughness: 0.24 })
          );
          rail.position.set(side * 8.2, 0.52, 0);
          chunk.add(rail);

          const railGlow = new THREE.Mesh(
            new THREE.CylinderGeometry(0.055, 0.055, railLen, 8),
            new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
          );
          railGlow.rotation.x = Math.PI / 2;
          railGlow.position.set(side * 8.05, 1.12, 0);
          chunk.add(railGlow);

          const pole = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.18, 7.6, 12),
            new THREE.MeshStandardMaterial({ color: 0x26324d, metalness: 0.9, roughness: 0.24 })
          );
          pole.position.set(side * 8.5, 3.8, -10);
          chunk.add(pole);

          const lamp = new THREE.Mesh(
            new THREE.CylinderGeometry(0.12, 0.12, 1.9, 12),
            new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
          );
          lamp.rotation.z = Math.PI / 2;
          lamp.position.set(side * 7.65, 7.45, -10);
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
        // Optimized curved Bio-Reactor tunnel arch ribs (smooth look, low GPU load)
        const ribMat = new THREE.MeshStandardMaterial({ color: 0x210b13, metalness: 0.85, roughness: 0.28 });
        for (const zOff of [-7.5, 7.5]) {
          const rib = new THREE.Mesh(new THREE.TorusGeometry(9.6, 0.68, 6, 16, Math.PI), ribMat);
          rib.position.set(0, 3.0, zOff);
          chunk.add(rib);

          const ribGlow = new THREE.Mesh(
            new THREE.TorusGeometry(8.92, 0.12, 6, 16, Math.PI),
            new THREE.MeshBasicMaterial({ color: zOff < 0 ? 0xff003c : 0xff6b00 })
          );
          ribGlow.position.set(0, 3.0, zOff);
          chunk.add(ribGlow);
        }

        for (const side of [-1, 1]) {
          const conduit = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.28, chunkLength, 16),
            new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xff003c : 0xff6b00 })
          );
          conduit.rotation.x = Math.PI / 2;
          conduit.position.set(side * 8.1, 3.2, 0);
          chunk.add(conduit);
        }

        const ceiling = new THREE.Mesh(
          new THREE.BoxGeometry(20.5, 1.2, chunkLength),
          new THREE.MeshStandardMaterial({ color: 0x12060a, metalness: 0.72, roughness: 0.42 })
        );
        ceiling.position.set(0, 12.6, 0);
        chunk.add(ceiling);

        const beacon = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 2.8, 12),
          new THREE.MeshBasicMaterial({ color: 0xff003c })
        );
        beacon.rotation.x = Math.PI / 2;
        beacon.position.set(0, 11.4, 0);
        chunk.add(beacon);
      } else if (stageId === 4) {
        for (const side of [-1, 1]) {
          const parapet = new THREE.Mesh(
            new THREE.BoxGeometry(0.7, 1.5, chunkLength),
            new THREE.MeshStandardMaterial({ color: 0x191230, metalness: 0.86, roughness: 0.26 })
          );
          parapet.position.set(side * 13, 0.75, 0);
          chunk.add(parapet);

          const pylonColor = i % 2 === 0 ? 0xb026ff : 0x00f3ff;
          const pylon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.22, 0.46, 9.5, 12),
            new THREE.MeshStandardMaterial({ color: 0x181330, metalness: 0.9, roughness: 0.22 })
          );
          pylon.position.set(side * 13, 4.75, -8);
          chunk.add(pylon);

          const pylonRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.56, 0.08, 8, 20),
            new THREE.MeshBasicMaterial({ color: pylonColor })
          );
          pylonRing.rotation.x = Math.PI / 2;
          pylonRing.position.set(side * 13, 8.8, -8);
          chunk.add(pylonRing);
        }
      }

      this.envGroup.add(chunk);
      this.trackChunks.push(chunk);
    }

    if (arcId === 'cybercity' && (stageId === 1 || stageId === 2) && this.towerTemplate) {
      this.attachCyberTowers();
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
        new THREE.CylinderGeometry(2.6, 4.8, 52, 24),
        new THREE.MeshStandardMaterial({ color: towerColor, emissive: towerEmissive, emissiveIntensity: arcId === 'cybercity' ? 1.0 : 0, roughness: 0.4 })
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

  public isLookingBack(): boolean {
    return this.rearFlowDir < 0 || this.rearWhipAnim >= 0 || this.rearChaseActive;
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

  public triggerMiniEmpWave(colorHex = 0x00f3ff): void {
    this.miniEmpTimer = 1.25;
    this.miniEmpFx.visible = true;
    this.miniEmpFx.scale.setScalar(0.9);
    this.miniEmpFx.position.set(0, 2.2, -3.5);
    (this.miniEmpWave.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    (this.miniEmpDome.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    (this.miniEmpGround.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    (this.miniEmpWave.material as THREE.MeshBasicMaterial).opacity = 0.95;
    (this.miniEmpDome.material as THREE.MeshBasicMaterial).opacity = 0.55;
    (this.miniEmpRing2.material as THREE.MeshBasicMaterial).opacity = 0.9;
    (this.miniEmpGround.material as THREE.MeshBasicMaterial).opacity = 0.72;
    this.triggerShake(0.65);
  }

  public triggerJump(): void {
    this.jumpVelocity = 15;
  }

  public triggerShipDestruction(): void {
    if (this.shipDestroying) return;
    this.shipDestroying = true;
    this.shipDestroyTimer = 0;
    this.triggerShake(1.65);
    this.emergencyLight.intensity = 9.0;
  }

  public aimTurrets(p1X: number, p1Y: number, p2X: number, p2Y: number): void {
    this.targetAimP1X = p1X;
    this.targetAimP1Y = p1Y;
    this.targetAimP2X = p2X;
    this.targetAimP2Y = p2Y;
  }

  public getMuzzleWorldPos(playerId: 1 | 2): THREE.Vector3 {
    const gun = playerId === 1 ? this.gunLeft : this.gunRight;
    gun.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3(0, 0, -1.55);
    gun.localToWorld(pos);
    return pos;
  }

  public setAutoTurretActive(active: boolean): void {
    this.topAutoTurret.visible = active;
  }

  public aimAutoTurretAt(target: THREE.Vector3): void {
    this.topAutoTurret.updateWorldMatrix(true, false);
    this.topAutoTurret.lookAt(target);
    this.topAutoTurret.rotateY(Math.PI); // createTurret barrel faces -Z
  }

  public getAutoTurretMuzzlePos(): THREE.Vector3 {
    this.topAutoTurret.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3(0, 0, -1.55);
    this.topAutoTurret.localToWorld(pos);
    return pos;
  }

  public update(dt: number, elapsed: number, enemiesAlive = 0): void {
    const cfg = getStageConfig(this.arcId, this.stageId);
    const speedMult = this.nitroTimer > 0 ? 2.1 : 1.0;

    // Stage 1 & 2 rear-pursuit sequence (15s -> 25s): waits until ALL enemies are cleared before spinning!
    // NEVER triggers on Stage 3 (Boss) or Stage 4!
    let wantRearChase = this.rearChaseActive;
    if (!this.menuMode && (this.stageId === 1 || this.stageId === 2)) {
      this.stageElapsed += dt;
      if (!this.rearChaseActive && this.stageElapsed >= 15.0 && this.stageElapsed < 25.0 && enemiesAlive === 0) {
        wantRearChase = true;
      } else if (this.rearChaseActive && this.stageElapsed >= 25.0 && enemiesAlive === 0) {
        wantRearChase = false;
      }
    } else {
      wantRearChase = false;
    }
    if (wantRearChase !== this.rearChaseActive && this.rearWhipAnim < 0) {
      this.rearChaseActive = wantRearChase;
      this.rearWhipDir = wantRearChase ? 1 : -1;
      this.rearWhipAnim = 0;
    }

    let whipYaw = 0;
    let whipEnv = 0;
    if (this.rearWhipAnim >= 0) {
      this.rearWhipAnim += dt / 1.35; // Smooth 1.35s eased 180° whip-pan
      if (this.rearWhipAnim >= 1) {
        this.rearWhipAnim = -1;
        this.rearFlowDir = this.rearChaseActive ? -1 : 1;
      } else {
        const u = this.rearWhipAnim;
        const s = Math.sin(u * Math.PI);
        whipEnv = s * s; // ultra-smooth ease-in/ease-out envelope
        // Flip road direction right at mid-whip (looking straight sideways past the skyline)
        if (u >= 0.5) {
          this.rearFlowDir = this.rearChaseActive ? -1 : 1;
        }
        // Cubic ease-in-out on each 90° half-swing for silky motion
        if (u < 0.5) {
          const h = u * 2;
          const eased = h * h * (3 - 2 * h);
          whipYaw = this.rearWhipDir * eased * (Math.PI * 0.52);
        } else {
          const h = (1 - u) * 2;
          const eased = h * h * (3 - 2 * h);
          whipYaw = -this.rearWhipDir * eased * (Math.PI * 0.52);
        }
      }
    }

    // Road flows toward camera when looking forward (+1), and RUSHES AWAY when looking backward (-1)
    // When ship is destroyed, smoothly skid the entire city/road/traffic to a dead stop!
    // In Arc 3 (Desert), when the Dune-Scorpion boss blocks the road, smoothly halt the truck too!
    const destroySlow = this.shipDestroying ? Math.pow(Math.max(0, 1 - this.shipDestroyTimer / 1.4), 2) : 1.0;
    const targetDesertScale = this.arcId === 'desert' && (this.desertBossBlocked || this.desertEndingStopped) ? 0.0 : 1.0;
    this.desertSpeedScale = this.desertEndingStopped
      ? 0.0
      : THREE.MathUtils.damp(this.desertSpeedScale, targetDesertScale, 4.2, dt);
    const speed = cfg.speed * speedMult * this.rearFlowDir * destroySlow * this.desertSpeedScale;

    this.scrollZ += speed * dt;
    this.instancing.update(speed, dt);
    this.desertInstancing.update(speed, dt);
    if (this.arcId === 'desert' && this.desertMapChunks.length > 0) {
      this.desertMapGroup.visible = true;
      this.desertInstancing.setVisible(false);
      for (const ch of this.trackChunks) ch.visible = false;
      // Seamless 6-tile alternating mirror-Z loop (~1,080 units): always keeps full coverage past fog!
      const loopLen = this.desertMapSpanZ * 2.0;
      this.desertMapGroup.position.z += speed * dt;
      if (this.desertMapGroup.position.z >= loopLen) {
        this.desertMapGroup.position.z -= loopLen;
      } else if (this.desertMapGroup.position.z < 0) {
        this.desertMapGroup.position.z += loopLen;
      }
      // Whole-tile frustum+distance visibility (Minecraft-style: only render visible tiles, zero mid-hill slicing!)
      this.camera.updateMatrixWorld();
      this.cullProjMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      this.cullFrustum.setFromProjectionMatrix(this.cullProjMat);
      const maxDistSq = 1350 * 1350;
      for (let i = 0; i < this.desertMapChunks.length; i++) {
        const ch = this.desertMapChunks[i];
        this.cullWorldPos.copy(ch.center).add(this.desertMapGroup.position);
        const dx = this.cullWorldPos.x - this.camera.position.x;
        const dy = this.cullWorldPos.y - this.camera.position.y;
        const dz = this.cullWorldPos.z - this.camera.position.z;
        const inRange = dx * dx + dy * dy + dz * dz <= maxDistSq;
        if (inRange) {
          this.cullSphere.set(this.cullWorldPos, ch.radius * 1.15);
          ch.mesh.visible = this.cullFrustum.intersectsSphere(this.cullSphere);
        } else {
          ch.mesh.visible = false;
        }
      }
    }
    this.volumetric.update(speed, dt, elapsed);
    this.planarReflection.update(elapsed, this.scrollZ);
    const chunkLen = 30;
    const totalLen = this.trackChunks.length * chunkLen;
    const curvePhase = elapsed * 0.16;
    const curveAmp = this.stageId === 3 ? 2.0 : this.stageId === 4 ? 1.4 : this.stageId === 2 ? 2.4 : 3.2;

    const curveAt = (zz: number) => {
      const a = THREE.MathUtils.clamp(-zz / 60, 0, 1);
      return Math.sin(zz * 0.016 + curvePhase) * curveAmp * a;
    };

    for (const chunk of this.trackChunks) {
      chunk.position.z += speed * dt;
      if (chunk.position.z > chunkLen) {
        chunk.position.z -= totalLen;
      } else if (chunk.position.z < chunkLen - totalLen) {
        chunk.position.z += totalLen;
      }
      // Exact endpoint-matched curve tangent so adjacent road rails meet seamlessly with ZERO breaks!
      const z = chunk.position.z;
      const xBack = curveAt(z + chunkLen * 0.5);
      const xFront = curveAt(z - chunkLen * 0.5);
      chunk.position.x = (xBack + xFront) * 0.5;
      chunk.rotation.y = Math.atan2(xBack - xFront, chunkLen);
    }

    // Traffic streaks visible in cybercity outdoor stages (two-way wrap for rear-pursuit!)
    const showTraffic = this.arcId === 'cybercity' && this.stageId !== 3;
    for (const st of this.trafficStreaks) {
      st.visible = showTraffic;
      if (showTraffic) {
        st.position.z += speed * 1.65 * dt;
        if (st.position.z > 12) st.position.z = -220;
        else if (st.position.z < -220) st.position.z = 12;
      }
    }

    // Smooth frame-rate-independent turret tracking, recoil & muzzle decay
    const targetL_Y = (0.5 - this.targetAimP1X) * 0.9;
    const targetL_X = (0.5 - this.targetAimP1Y) * 0.65;
    const targetR_Y = (0.5 - this.targetAimP2X) * 0.9;
    const targetR_X = (0.5 - this.targetAimP2Y) * 0.65;
    this.gunLeft.rotation.y = THREE.MathUtils.damp(this.gunLeft.rotation.y, targetL_Y, 16, dt);
    this.gunLeft.rotation.x = THREE.MathUtils.damp(this.gunLeft.rotation.x, targetL_X, 16, dt);
    this.gunRight.rotation.y = THREE.MathUtils.damp(this.gunRight.rotation.y, targetR_Y, 16, dt);
    this.gunRight.rotation.x = THREE.MathUtils.damp(this.gunRight.rotation.x, targetR_X, 16, dt);

    this.gunLeftRecoil = THREE.MathUtils.damp(this.gunLeftRecoil, 0, 14, dt);
    this.gunRightRecoil = THREE.MathUtils.damp(this.gunRightRecoil, 0, 14, dt);
    this.gunLeft.position.z = -1.72 + this.gunLeftRecoil;
    this.gunRight.position.z = -1.72 + this.gunRightRecoil;
    this.gunLeft.rotation.x += this.gunLeftRecoil * 0.14;
    this.gunRight.rotation.x += this.gunRightRecoil * 0.14;
    this.muzzleLightL.intensity = THREE.MathUtils.damp(this.muzzleLightL.intensity, 0, 20, dt);
    this.muzzleLightR.intensity = THREE.MathUtils.damp(this.muzzleLightR.intensity, 0, 20, dt);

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

    // Expanding 3D Multi-Layer Mini EMP Shockwave sweeping forward down the street!
    if (this.miniEmpTimer > 0) {
      this.miniEmpTimer = Math.max(0, this.miniEmpTimer - dt);
      const p = 1 - this.miniEmpTimer / 1.25;
      const ease = 1 - Math.pow(1 - p, 2.2);
      const fade = Math.pow(1 - p, 1.35);

      this.miniEmpFx.scale.setScalar(0.9 + ease * 19.5);
      this.miniEmpFx.position.z = -3.5 - ease * 58;

      this.miniEmpDome.rotation.y += dt * 3.8;
      this.miniEmpDome.rotation.x += dt * 2.1;
      this.miniEmpRing2.rotation.z -= dt * 6.5;

      (this.miniEmpWave.material as THREE.MeshBasicMaterial).opacity = fade * 0.95;
      (this.miniEmpDome.material as THREE.MeshBasicMaterial).opacity = fade * 0.48;
      (this.miniEmpRing2.material as THREE.MeshBasicMaterial).opacity = fade * 0.85;
      (this.miniEmpGround.material as THREE.MeshBasicMaterial).opacity = fade * 0.68;

      // Flickering radial lightning arcs across the expanding shockwave ring
      for (let i = 0; i < this.miniEmpBolts.length; i++) {
        const bolt = this.miniEmpBolts[i];
        bolt.rotation.z += dt * (i % 2 === 0 ? 4.2 : -3.6);
        const flicker = Math.sin(elapsed * 42 + i * 2.7) > -0.15 ? 1 : 0.25;
        (bolt.material as THREE.LineBasicMaterial).opacity = fade * 0.95 * flicker;
      }

      if (this.miniEmpTimer <= 0) {
        this.miniEmpFx.visible = false;
      }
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

    const avgAimX = (this.targetAimP1X + this.targetAimP2X) * 0.5 - 0.5;
    const avgAimY = 0.5 - (this.targetAimP1Y + this.targetAimP2Y) * 0.5;

    // Dynamic Let's Go Island-style rail-shooter camera choreography (swings left/right, pulls back/in, banks into turns)
    const weaveAmp = this.stageId === 3 ? 1.95 : this.stageId === 2 ? 1.65 : this.stageId === 4 ? 1.6 : 1.35;
    const weaveSpeed = this.stageId === 2 ? 0.52 : this.stageId === 3 ? 0.46 : 0.4;
    const railX = Math.sin(elapsed * weaveSpeed) * weaveAmp + Math.sin(elapsed * (weaveSpeed * 2.15)) * 0.32;
    const railVelX = Math.cos(elapsed * weaveSpeed);
    const railY = Math.sin(elapsed * 0.55) * (this.stageId === 4 ? 0.36 : 0.18);
    const nitroPullZ = this.nitroTimer > 0 ? 1.15 : 0;
    const railZ = Math.sin(elapsed * 0.32) * (this.stageId === 2 ? 0.65 : 0.48) + nitroPullZ;
    const bobY = Math.sin(elapsed * 6.5) * 0.032 + this.jumpOffsetY;

    const roadTurnYaw = Math.sin(curvePhase) * 0.045;

    this.smoothAimSwayX = THREE.MathUtils.damp(this.smoothAimSwayX, avgAimX * 0.58, 6, dt);
    this.smoothBankZ = THREE.MathUtils.damp(
      this.smoothBankZ,
      -railVelX * 0.058 - avgAimX * 0.095 + whipEnv * this.rearWhipDir * 0.22,
      5,
      dt
    );
    this.smoothPitchX = THREE.MathUtils.damp(this.smoothPitchX, avgAimY * 0.05 + Math.cos(elapsed * 0.55) * 0.022, 5, dt);

    let sx = 0;
    let sy = 0;
    if (this.shakeIntensity > 0.01) {
      sx = (Math.random() - 0.5) * this.shakeIntensity;
      sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.pow(0.03, dt);
    } else {
      this.shakeIntensity = 0;
    }

    // Hard-collision-free steering along the 18x desert village road!
    // Scans ahead in the 128x128 heightmap for the lowest open lane and slides around any house wall.
    let bumpY = 0;
    let bumpPitch = 0;
    let bumpRoll = 0;
    let desertFollowYaw = 0;
    if (this.arcId === 'desert' && !this.desertEndingStopped) {
      const localZ = -this.desertMapGroup.position.z;
      const curX = this.desertSteerX;
      // Scan candidate lanes around curX to pick the lowest unobstructed path ahead (30u & 54u out)
      let bestX = curX;
      let bestScore = Infinity;
      const offsets = [0, -10, 10, -20, 20, -32, 32, -46, 46];
      for (const off of offsets) {
        const cx = THREE.MathUtils.clamp(curX + off, -135, 135);
        const h1 = this.sampleDesertGroundY(cx, localZ - 24);
        const h2 = this.sampleDesertGroundY(cx, localZ - 48);
        const score = Math.max(h1, h2) * 3.0 + (h1 + h2) * 0.5 + Math.abs(off) * 0.08 + Math.abs(cx) * 0.015;
        if (score < bestScore) {
          bestScore = score;
          bestX = cx;
        }
      }
      const nextX = THREE.MathUtils.damp(curX, bestX, 3.2, dt);
      const curH = this.sampleDesertGroundY(curX, localZ);
      const nextH = this.sampleDesertGroundY(nextX, localZ);
      // Hard guard: never step laterally through a steep house wall!
      if (nextH <= curH + 4.5) {
        this.desertSteerX = nextX;
      }
      this.desertMapGroup.position.x = -this.desertSteerX;

      const wantYaw = THREE.MathUtils.clamp(Math.atan2(-(bestX - curX), 36.0), -0.32, 0.32);
      this.desertSteerYaw = THREE.MathUtils.damp(this.desertSteerYaw, wantYaw, 4.8, dt);
      desertFollowYaw = this.desertSteerYaw;

      const targetGroundY = this.sampleDesertGroundY(this.desertSteerX, localZ);
      const aheadY = this.sampleDesertGroundY(this.desertSteerX, localZ - 14.0);
      const leftY = this.sampleDesertGroundY(this.desertSteerX - 5.0, localZ);
      const rightY = this.sampleDesertGroundY(this.desertSteerX + 5.0, localZ);
      const wantPitch = THREE.MathUtils.clamp(Math.atan2(aheadY - targetGroundY, 14.0), -0.28, 0.32);
      const wantRoll = THREE.MathUtils.clamp(Math.atan2(leftY - rightY, 10.0), -0.18, 0.18);
      this.desertGroundY = THREE.MathUtils.damp(this.desertGroundY, Math.max(0, targetGroundY), 6.0, dt);
      this.desertGroundPitch = THREE.MathUtils.damp(this.desertGroundPitch, wantPitch, 5.2, dt);
      this.desertGroundRoll = THREE.MathUtils.damp(this.desertGroundRoll, wantRoll, 5.2, dt);
      bumpY = this.desertGroundY;
      bumpPitch = this.desertGroundPitch;
      bumpRoll = this.desertGroundRoll;
    } else {
      this.desertGroundY = 0;
      this.desertGroundPitch = 0;
      this.desertGroundRoll = 0;
      this.desertSteerX = 0;
      this.desertSteerYaw = 0;
      this.desertMapGroup.position.x = 0;
    }

    const rearPull = this.rearFlowDir < 0 ? 1 : 0;
    const camX = railX + this.smoothAimSwayX * 0.65;
    const camY = 2.3 + railY + bobY + rearPull * 0.35;
    const camZ = railZ + rearPull * 1.1;
    this.camera.position.set(camX + sx, camY + sy, camZ);
    const focusZ = this.stageId === 3 ? -23 : -30;
    this.camera.lookAt(
      railX * 0.25 + this.smoothAimSwayX * 1.4 + roadTurnYaw * 24,
      2.3 + railY * 0.4 + avgAimY * 1.6,
      focusZ
    );
    // Real 90° -> -90° whip-pan yaw swing past the cockpit & buildings!
    this.camera.rotation.x += bumpPitch;
    this.camera.rotation.y += whipYaw;
    this.camera.rotation.z += this.smoothBankZ * 0.45 + bumpRoll;
    if (whipEnv > 0.01) {
      this.camera.fov = 65 + whipEnv * 16;
      this.camera.updateProjectionMatrix();
    }

    // Cockpit leans & banks naturally while ship keeps flying forward down the highway
    if (this.shipDestroying) {
      this.shipDestroyTimer += dt;
      const t = Math.min(1, this.shipDestroyTimer / 2.2);
      const tumble = Math.pow(t, 1.35);
      // Valkyrie-X loses control, nose-dives, rolls wildly, and turrets shear off!
      this.valkyrieGroup.position.set(
        Math.sin(this.shipDestroyTimer * 9.0) * 0.45 * (1 - t * 0.5),
        -tumble * 2.8,
        tumble * 1.6
      );
      this.valkyrieGroup.rotation.set(
        -tumble * 0.92,
        Math.sin(this.shipDestroyTimer * 5.2) * 0.55 * t,
        tumble * 1.85
      );
      this.gunLeft.position.set(-1.35 - tumble * 2.6, 1.28 - tumble * 1.4, -1.72 + tumble * 0.8);
      this.gunLeft.rotation.set(tumble * 2.8, tumble * 1.6, tumble * 3.1);
      this.gunRight.position.set(1.35 + tumble * 2.8, 1.28 - tumble * 1.7, -1.72 + tumble * 1.1);
      this.gunRight.rotation.set(-tumble * 2.5, -tumble * 1.8, -tumble * 3.4);
      this.camera.rotation.z += tumble * 0.22;
      this.emergencyLight.intensity = (1 - t * 0.65) * (4.5 + Math.sin(elapsed * 22) * 3.5);
    } else {
      this.valkyrieGroup.position.set(railX * 0.92 + this.smoothAimSwayX * 0.9, railY * 0.85 + bobY, railZ * 0.18);
      this.valkyrieGroup.rotation.set(
        this.smoothPitchX,
        -railX * 0.042 - avgAimX * 0.075 + roadTurnYaw,
        this.smoothBankZ * 1.15
      );
    }

    // Stage 4 Desert Tornado appearance & LONGER dramatic rear glance-back escape sequence!
    const desertTornadoActive = !this.menuMode && this.arcId === 'desert' && this.stageId === 4 && this.stageElapsed >= 7.5;
    if (this.arcId === 'desert' && this.stageId === 4 && !this.menuMode) {
      this.stageElapsed += dt;
    }
    if (desertTornadoActive) {
      const tAge = this.stageElapsed - 7.5;
      const grow = Math.min(1, tAge / 2.6);
      const growEase = 1 - Math.pow(1 - grow, 2.4);
      this.desertTornadoGroup.visible = true;
      this.desertTornadoGroup.position.set(Math.sin(elapsed * 0.65) * 5.0, 0, 62 - growEase * 28);
      this.desertTornadoGroup.scale.setScalar(0.42 + growEase * 1.1);
      this.desertTornadoGroup.rotation.y += dt * 1.9;
      this.desertTornadoTex.offset.x -= dt * 1.15;
      this.desertTornadoTex.offset.y -= dt * 0.28;
      for (const d of this.desertTornadoDebris) {
        d.userData.angle += dt * d.userData.speed * 1.35;
        const r = d.userData.radius;
        d.position.set(
          Math.cos(d.userData.angle) * r,
          d.userData.height + Math.sin(elapsed * 3.5 + d.userData.angle) * 1.1,
          Math.sin(d.userData.angle) * r
        );
        d.rotation.x += dt * 3.2;
        d.rotation.z += dt * 2.4;
      }
      // Extended dramatic smooth glance back at the monstrous approaching tornado (8.0s -> 14.5s)
      if (tAge >= 0.5 && tAge <= 7.0) {
        const glance = Math.sin(((tAge - 0.5) / 6.5) * Math.PI);
        const glanceEase = Math.pow(glance, 1.4);
        this.camera.rotation.y += glanceEase * Math.PI;
        this.camera.fov = 65 + glanceEase * 16;
        this.camera.updateProjectionMatrix();
        this.shakeIntensity = Math.max(this.shakeIntensity, glance * 0.28);
      }
    } else if (this.stageId !== 4 || this.arcId !== 'desert') {
      this.desertTornadoGroup.visible = false;
    }

    // === Mid-Stage 2 Mysterious Wyvern Boss Flyover Sequence (0.0s -> 8.5s) ===
    const foCfg = RENDER_CONFIG.desert.stage2Flyover;
    if (
      foCfg.enabled &&
      !this.menuMode &&
      this.arcId === 'desert' &&
      this.stageId === 2 &&
      !this.flyoverTriggered &&
      this.stageElapsed >= foCfg.triggerSec
    ) {
      this.flyoverTriggered = true;
      this.flyoverActive = true;
      this.flyoverElapsed = 0;
      this.flyoverBurstPlayed = false;
      sound.playFlyoverWindAndScreech();
    }

    let flyoverCamLift = 0;
    if (this.flyoverActive) {
      this.flyoverElapsed += dt;
      const ft = this.flyoverElapsed;
      if (this.flyoverMixer) this.flyoverMixer.update(dt);

      if (ft <= 2.0) {
        // Beat 1 (0.0 - 2.0s): Moving massive shadow glides ahead across dunes + fog softens visibility
        const u = ft / 2.0;
        const shMat = this.flyoverShadow.material as THREE.MeshBasicMaterial;
        this.flyoverShadow.visible = true;
        this.flyoverShadow.position.set(Math.sin(u * Math.PI) * 2.5, 0.14, THREE.MathUtils.lerp(-78, -32, u));
        shMat.opacity = Math.sin(u * Math.PI * 0.5) * 0.85;
        this.flyoverGroup.visible = false;
        flyoverCamLift = u * 1.4;
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.density = THREE.MathUtils.lerp(0.0138, 0.0185, u);
        }
      } else if (ft <= 6.0) {
        // Beat 2 (2.0 - 6.0s): Predatory stalking glide silhouetted against the blazing Sahara sun!
        const u = (ft - 2.0) / 4.0;
        const ease = u * u * (3 - 2 * u);
        this.flyoverGroup.visible = true;
        const zPos = THREE.MathUtils.lerp(-58, -22, u);
        const yPos = foCfg.hoverAltitude + Math.sin(u * Math.PI) * 1.2;
        this.flyoverGroup.position.set(Math.sin(u * Math.PI * 1.2) * 1.8, yPos, zPos);
        this.flyoverGroup.rotation.set(0.22, 0, Math.sin(u * Math.PI) * 0.06); // Head subtly tracks down toward player!
        this.flyoverGroup.scale.setScalar(1.0);
        this.flyoverShadow.visible = true;
        this.flyoverShadow.position.set(this.flyoverGroup.position.x, 0.14, zPos + 4);
        (this.flyoverShadow.material as THREE.MeshBasicMaterial).opacity = 0.72 * (1 - u * 0.25);
        flyoverCamLift = THREE.MathUtils.lerp(1.4, foCfg.camTiltOffsetY, Math.sin(Math.min(1, ease * 1.2) * Math.PI * 0.5));
      } else if (ft <= foCfg.durationSec) {
        // Beat 3 (6.0 - 8.5s): Violent double wing-beat -> rocket straight UP into blinding golden sun!
        if (!this.flyoverBurstPlayed) {
          this.flyoverBurstPlayed = true;
          sound.playWingBeatBurst();
          this.shakeIntensity = Math.max(this.shakeIntensity, foCfg.shakeStrength);
          this.flyoverFeathers.visible = true;
          for (let i = 0; i < this.flyoverFeatherPos.length; i += 3) {
            this.flyoverFeatherPos[i] = this.flyoverGroup.position.x + (Math.random() - 0.5) * 11;
            this.flyoverFeatherPos[i + 1] = this.flyoverGroup.position.y + (Math.random() - 0.5) * 3;
            this.flyoverFeatherPos[i + 2] = this.flyoverGroup.position.z + (Math.random() - 0.5) * 6;
          }
          this.flyoverFeathers.geometry.attributes.position.needsUpdate = true;
          if (this.flyoverMixer) {
            this.flyoverMixer.timeScale = 2.6;
          }
        }
        const u = (ft - 6.0) / Math.max(0.1, foCfg.durationSec - 6.0);
        const climb = Math.pow(u, 1.45) * foCfg.ascentVelocity;
        this.flyoverGroup.position.y = foCfg.hoverAltitude + climb;
        this.flyoverGroup.rotation.x = THREE.MathUtils.lerp(0.22, -1.15, Math.min(1, u * 1.6));
        this.flyoverGroup.scale.setScalar(Math.max(0.05, 1.0 - u * 0.85));
        (this.flyoverShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.5 * (1 - u * 1.5));

        // Drifting feathers float gently downward as golden dust settles
        for (let i = 0; i < this.flyoverFeatherPos.length; i += 3) {
          this.flyoverFeatherPos[i] += Math.sin(elapsed * 2 + i) * 1.2 * dt;
          this.flyoverFeatherPos[i + 1] -= 2.8 * dt;
          this.flyoverFeatherPos[i + 2] += 4.5 * dt;
        }
        this.flyoverFeathers.geometry.attributes.position.needsUpdate = true;
        (this.flyoverFeathers.material as THREE.PointsMaterial).opacity = Math.max(0, (1 - u) * 0.85);

        flyoverCamLift = foCfg.camTiltOffsetY * (1 - u * u);
        if (this.scene.fog instanceof THREE.FogExp2) {
          this.scene.fog.density = THREE.MathUtils.lerp(0.0185, 0.0138, u);
        }
      } else {
        this.flyoverActive = false;
        this.flyoverGroup.visible = false;
        this.flyoverShadow.visible = false;
        this.flyoverFeathers.visible = false;
        if (this.flyoverModel) this.flyoverGroup.scale.setScalar(1.0);
        if (this.flyoverMixer) this.flyoverMixer.timeScale = 0.38;
      }
    }

    // Subtle smooth rail-camera upward tilt so the player reads the Wyvern's silhouette without losing control!
    if (flyoverCamLift > 0.01) {
      this.camera.rotation.x += flyoverCamLift * 0.048;
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 72, dt * 3);
      this.camera.updateProjectionMatrix();
    }

    if (this.hiveTower) {
      this.hiveTower.children[1].rotation.z += dt * 1.4;
      this.hiveTower.children[2].rotation.x += dt * 1.1;
    }
  }

  public setGraphicsQuality(quality: 'high' | 'medium' | 'low'): void {
    if (quality === 'high') {
      this.renderer.shadowMap.enabled = true;
      this.bloomPass.enabled = true;
      this.colorGradingPass.uniforms.uDofStrength.value = 0.0022;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
    } else if (quality === 'medium') {
      this.renderer.shadowMap.enabled = false;
      this.bloomPass.enabled = true;
      this.colorGradingPass.uniforms.uDofStrength.value = 0.0012;
      this.renderer.setPixelRatio(0.85);
    } else {
      this.renderer.shadowMap.enabled = false;
      this.bloomPass.enabled = false;
      this.colorGradingPass.uniforms.uDofStrength.value = 0.0;
      this.renderer.setPixelRatio(0.75);
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.onResize();
  }

  private buildDesertTruckFallback(): THREE.Group {
    const g = new THREE.Group();
    const tan = new THREE.MeshStandardMaterial({ color: 0x997f5c, roughness: 0.8 });
    const olive = new THREE.MeshStandardMaterial({ color: 0x454432, roughness: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1b19, roughness: 0.9 });
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.85, 1.8), tan);
    hood.position.set(0, 1.45, -2.2);
    g.add(hood);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.65, 1.8), olive);
    cab.position.set(0, 1.9, -0.55);
    g.add(cab);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.95, 3.1), tan);
    bed.position.set(0, 1.45, 1.9);
    g.add(bed);
    for (const sx of [-1.2, 1.2]) {
      for (const wz of [-2.1, 1.05, 2.55]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.44, 14), dark);
        w.rotation.z = Math.PI / 2;
        w.position.set(sx, 0.6, wz);
        g.add(w);
      }
    }
    return g;
  }

  private updateDesertDust(dt: number, truckPos: THREE.Vector3, truckYaw: number, intensity: number): void {
    this.desertDustPoints.visible = true;
    const mat = this.desertDustPoints.material as THREE.PointsMaterial;
    mat.opacity = 0.72 * intensity;
    const sinY = Math.sin(truckYaw);
    const cosY = Math.cos(truckYaw);
    for (let i = 0; i < this.desertDustPos.length; i += 3) {
      this.desertDustPos[i] += this.desertDustVel[i] * dt;
      this.desertDustPos[i + 1] += this.desertDustVel[i + 1] * dt;
      this.desertDustPos[i + 2] += this.desertDustVel[i + 2] * dt * (0.6 + intensity);
      if (this.desertDustPos[i + 1] > 3.8 || this.desertDustPos[i + 2] > truckPos.z + 11.5) {
        const side = (i / 3) % 2 === 0 ? -1.25 : 1.25;
        const backZ = 2.6 + Math.random() * 1.1;
        this.desertDustPos[i] = truckPos.x + side * cosY + backZ * sinY + (Math.random() - 0.5) * 0.5;
        this.desertDustPos[i + 1] = 0.25 + Math.random() * 0.45;
        this.desertDustPos[i + 2] = truckPos.z - side * sinY + backZ * cosY;
      }
    }
    this.desertDustPoints.geometry.attributes.position.needsUpdate = true;
  }

  public setDesertBossBlocked(blocked: boolean): void {
    this.desertBossBlocked = blocked;
  }

  public resetCamera(): void {
    this.setMenuMode(false);
    this.desertFullTruck.visible = false;
    this.desertDustPoints.visible = false;
    this.desertCraterGroup.visible = false;
    this.desertTornadoGroup.visible = false;
    this.desertBunkerGroup.visible = false;
    this.desertEndingStopped = false;
    this.bunkerHatchPivot.rotation.x = -1.78;
    this.shipDestroying = false;
    this.shipDestroyTimer = 0;
    this.rearChaseActive = false;
    this.rearWhipAnim = -1;
    this.rearFlowDir = 1;
    this.stageElapsed = 0;
    this.camera.position.set(0, 2.3, 0);
    this.camera.rotation.set(0, 0, 0);
    this.camera.fov = 65;
    this.camera.updateProjectionMatrix();
    this.valkyrieGroup.position.set(0, 0, 0);
    this.valkyrieGroup.rotation.set(0, 0, 0);
    this.gunLeft.position.set(-1.35, 1.28, -1.72);
    this.gunLeft.rotation.set(0, 0, 0);
    this.gunRight.position.set(1.35, 1.28, -1.72);
    this.gunRight.rotation.set(0, 0, 0);
    this.valkyrieGroup.visible = true;
  }

  public resetEmpWave(): void {
    this.empWave.scale.setScalar(1);
    (this.empWave.material as THREE.MeshBasicMaterial).opacity = 0;
    this.mysteryCore.visible = false;
    this.mysteryCore.scale.setScalar(0.01);
  }

  public updateCutscene(
    mode: 'intro' | 'boss-intro' | 'boss-defeat' | 'victory-outro' | 'trans-1-2' | 'trans-2-3' | 'trans-3-4',
    t: number,
    dt: number,
    elapsed: number
  ): void {
    this.setMenuMode(false);
    if (mode === 'victory-outro' && this.arcId === 'desert') {
      this.desertEndingStopped = true;
    }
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
      if (this.arcId === 'desert') {
        // High 3/4 angled drone chase view showing full 6x6 truck speeding & kicking up sand!
        this.valkyrieGroup.visible = false;
        this.desertFullTruck.visible = true;
        this.desertCraterGroup.visible = false;
        const weave = Math.sin(t * Math.PI * 1.4) * 1.4;
        this.desertFullTruck.position.set(weave, Math.sin(elapsed * 22) * 0.06, -11.5);
        this.desertFullTruck.rotation.set(0, -Math.cos(t * Math.PI * 1.4) * 0.09, Math.sin(elapsed * 16) * 0.02);
        this.updateDesertDust(dt, this.desertFullTruck.position, this.desertFullTruck.rotation.y, 1.0);

        const camX = THREE.MathUtils.lerp(6.4, -5.8, t) + weave * 0.5;
        const camY = 9.2 + Math.sin(t * Math.PI) * 2.2;
        this.camera.position.set(camX, camY, 0.2);
        this.camera.lookAt(weave, 1.6, -14.5);
        this.camera.fov = 62;
        this.camera.updateProjectionMatrix();
        return;
      }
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
      if (this.arcId === 'desert') {
        // Truck turns off toward the DANGER ZONE and brakes in front of a swirling sand crater!
        this.valkyrieGroup.visible = false;
        this.desertFullTruck.visible = true;
        this.desertCraterGroup.visible = true;
        const brake = 1 - Math.pow(1 - t, 2.2);
        const turnX = THREE.MathUtils.lerp(3.2, 0.0, brake);
        const truckZ = THREE.MathUtils.lerp(-8.0, -13.5, brake);
        const driftYaw = Math.sin(t * Math.PI) * 0.36;
        this.desertFullTruck.position.set(turnX, Math.sin(elapsed * 18) * 0.05 * (1 - t * 0.6), truckZ);
        this.desertFullTruck.rotation.set(0, driftYaw, 0);
        this.updateDesertDust(dt, this.desertFullTruck.position, driftYaw, 1.15 - t * 0.35);

        this.desertCraterGroup.position.set(0, 0.14, -29);
        this.desertCraterGroup.children[0].rotation.z += dt * 3.8;
        this.desertCraterGroup.children[1].rotation.z -= dt * 2.5;
        this.desertCraterGroup.children[2].rotation.z += dt * 1.9;
        this.desertCraterGroup.scale.setScalar(0.55 + t * 0.7);

        // High 3/4 drone camera sweeps from behind truck toward the swirling crater ahead
        this.camera.position.set(
          THREE.MathUtils.lerp(7.5, -6.2, t),
          THREE.MathUtils.lerp(9.8, 7.6, t),
          THREE.MathUtils.lerp(0.8, -5.2, t)
        );
        this.camera.lookAt(0, 1.5, THREE.MathUtils.lerp(-16, -27, t));
        this.camera.fov = 64;
        this.camera.updateProjectionMatrix();
        this.emergencyLight.intensity = 2.5 + Math.sin(elapsed * 14) * 2.5;
        return;
      }
      // Seamless fog-masked high-speed dive from Skyway into Bio-Reactor Tunnel (zero sudden road pop!)
      const pulse = Math.sin(t * Math.PI);
      const smoothPulse = pulse * pulse;
      this.valkyrieGroup.visible = true;
      this.camera.position.set(
        Math.sin(t * Math.PI * 2) * 0.55,
        THREE.MathUtils.lerp(2.3, 1.7, smoothPulse),
        -smoothPulse * 2.2
      );
      this.camera.lookAt(0, 2.0, -45);
      this.camera.rotation.z = Math.sin(t * Math.PI * 2) * 0.04;
      this.camera.fov = 65 + smoothPulse * 20;
      this.camera.updateProjectionMatrix();
      this.valkyrieGroup.rotation.x = -smoothPulse * 0.09;
      this.emergencyLight.intensity = t > 0.25 ? (t - 0.25) * 8.0 : 0;

      // Smoothly thicken fog into deep crimson mist across the t=0.52 tunnel swap, then open back up
      const mistCover = t < 0.52 ? Math.pow(t / 0.52, 1.8) : Math.pow(Math.max(0, 1 - (t - 0.52) / 0.48), 1.4);
      if (this.scene.fog instanceof THREE.FogExp2) {
        const baseDensity = t < 0.52 ? 0.0092 : 0.0125;
        this.scene.fog.density = THREE.MathUtils.lerp(baseDensity, 0.062, mistCover);
        const skyColor = new THREE.Color(getStageConfig(this.arcId, 2).fogColor);
        const tunnelColor = new THREE.Color(getStageConfig(this.arcId, 3).fogColor);
        this.scene.fog.color.copy(skyColor).lerp(tunnelColor, Math.min(1, t * 1.65));
        this.scene.background = this.scene.fog.color.clone();
      }
    } else if (mode === 'trans-3-4') {
      if (this.arcId === 'desert') {
        // Boss defeated! Resume full speed & launch out of the crater zone!
        this.desertBossBlocked = false;
        // High 3/4 angled drone chase view speeding out of the crater zone!
        this.valkyrieGroup.visible = false;
        this.desertFullTruck.visible = true;
        this.desertCraterGroup.visible = false;
        const weave = Math.sin(t * Math.PI * 1.2) * 1.6;
        this.desertFullTruck.position.set(weave, Math.sin(elapsed * 24) * 0.06, -12.0);
        this.desertFullTruck.rotation.set(0, -Math.cos(t * Math.PI * 1.2) * 0.08, 0);
        this.updateDesertDust(dt, this.desertFullTruck.position, this.desertFullTruck.rotation.y, 1.1);

        this.camera.position.set(THREE.MathUtils.lerp(-6.8, 6.2, t), 9.6, 0.5);
        this.camera.lookAt(weave, 1.6, -15.5);
        this.camera.fov = 64;
        this.camera.updateProjectionMatrix();
        return;
      }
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
      if (this.arcId === 'desert') {
        // Desert Danger Zone: Truck halts before HUGE swirling sand vortex as Boss LEAPS out!
        this.desertBossBlocked = true;
        this.valkyrieGroup.visible = t > 0.86;
        this.desertFullTruck.visible = t <= 0.86;
        this.desertCraterGroup.visible = t < 0.90;
        this.desertFullTruck.position.set(0, Math.sin(elapsed * 8) * 0.02, -13.5);
        this.desertFullTruck.rotation.set(0, 0, 0);
        this.updateDesertDust(dt, this.desertFullTruck.position, 0, t < 0.78 ? 1.1 : 0.45);

        // Smoothly grow HUGE swirling sand vortex right in front of the halted truck
        const vortexGrow = t < 0.78 ? Math.min(1, t / 0.32) : Math.max(0, 1 - (t - 0.78) / 0.14);
        const vortexEase = 1 - Math.pow(1 - vortexGrow, 2.5);
        this.desertCraterGroup.position.set(0, 0.14, -27);
        this.desertCraterGroup.children[0].rotation.z += dt * (4.5 + vortexEase * 4.0);
        this.desertCraterGroup.children[1].rotation.z -= dt * (3.2 + vortexEase * 3.0);
        this.desertCraterGroup.children[2].rotation.z += dt * (2.2 + vortexEase * 2.5);
        this.desertCraterGroup.scale.setScalar(0.35 + vortexEase * 1.55);

        if (t < 0.34) {
          // Focus on swirling sand vortex building right ahead of the halted truck
          const a = t / 0.34;
          const ae = a * a * (3 - 2 * a);
          this.camera.position.set(
            THREE.MathUtils.lerp(-5.8, 6.2, ae),
            THREE.MathUtils.lerp(7.8, 5.0, ae),
            THREE.MathUtils.lerp(-4.5, -8.5, ae)
          );
          this.camera.lookAt(0, 1.8, -27);
          this.camera.fov = THREE.MathUtils.lerp(62, 58, ae);
        } else if (t < 0.74) {
          // Tilt camera smoothly upward to track the colossal Scorpion's LEAP out of the sand!
          const b = (t - 0.34) / 0.40;
          const arc = Math.sin(b * Math.PI);
          this.camera.position.set(
            THREE.MathUtils.lerp(6.2, 2.4, b),
            THREE.MathUtils.lerp(5.0, 3.6, b),
            THREE.MathUtils.lerp(-8.5, -10.5, b)
          );
          this.camera.lookAt(0, 2.8 + arc * 5.2, -27);
          this.camera.fov = 58 + arc * 10;
        } else if (t < 0.86) {
          // Hold dramatic low angle as Scorpion slams down blocking the truck
          const c = (t - 0.74) / 0.12;
          this.camera.position.set(
            THREE.MathUtils.lerp(2.4, 0.8, c),
            THREE.MathUtils.lerp(3.6, 3.2, c),
            THREE.MathUtils.lerp(-10.5, -9.5, c)
          );
          this.camera.lookAt(0, 3.4, -27);
          this.camera.fov = THREE.MathUtils.lerp(64, 60, c);
        } else {
          // Smooth whip-cut back into halted truck cockpit view!
          const d = (t - 0.86) / 0.14;
          const de = 1 - Math.pow(1 - d, 3);
          this.camera.position.set(
            THREE.MathUtils.lerp(0.8, 0, de),
            THREE.MathUtils.lerp(3.2, 2.3, de),
            THREE.MathUtils.lerp(-9.5, 0, de)
          );
          this.camera.lookAt(0, THREE.MathUtils.lerp(3.4, 2.3, de), -27);
          this.camera.fov = THREE.MathUtils.lerp(60, 65, de);
        }
        this.camera.updateProjectionMatrix();
        this.emergencyLight.intensity = 4.0 + Math.sin(elapsed * 18) * 3.5;
        return;
      }
      // Menacing 4-act boss aura reveal cutscene (pulled back so full colossal boss + horns + body read clearly!)
      this.valkyrieGroup.visible = false;
      if (t < 0.28) {
        // Act 1: Wide low-angle reveal emerging from deep crimson tunnel mist
        const a = t / 0.28;
        const ease = 1 - Math.pow(1 - a, 3);
        this.camera.position.set(
          Math.sin(elapsed * 1.8) * 0.6,
          THREE.MathUtils.lerp(2.2, 3.4, ease),
          THREE.MathUtils.lerp(1.5, -5.5, ease)
        );
        this.camera.lookAt(0, 4.0, -30);
        this.camera.fov = THREE.MathUtils.lerp(70, 64, ease);
        this.emergencyLight.intensity = 3.6 + Math.sin(elapsed * 12) * 2.4;
      } else if (t < 0.58) {
        // Act 2: Sweeping Dutch-angle wide flank showcasing full head, horns, legs & rippling segments
        const b = (t - 0.28) / 0.30;
        const ease = b * b * (3 - 2 * b);
        this.camera.position.set(
          THREE.MathUtils.lerp(-9.2, 8.8, ease),
          THREE.MathUtils.lerp(3.4, 5.6, ease),
          THREE.MathUtils.lerp(-6.5, -9.5, ease)
        );
        this.camera.lookAt(0, 4.2, -32);
        this.camera.rotation.z += Math.sin(b * Math.PI) * 0.12;
        this.camera.fov = THREE.MathUtils.lerp(64, 60, ease);
        this.emergencyLight.intensity = 5.5 + Math.sin(elapsed * 20) * 3.5;
      } else if (t < 0.82) {
        // Act 3: Centered intimidating face-off framing entire head, crown horns, mandibles & furnace maw
        const c = (t - 0.58) / 0.24;
        const ease = c * c * (3 - 2 * c);
        this.camera.position.set(
          Math.sin(elapsed * 5.0) * 0.32,
          THREE.MathUtils.lerp(4.0, 3.5, ease),
          THREE.MathUtils.lerp(-9.5, -11.8, ease)
        );
        this.camera.lookAt(0, 4.0, -29);
        this.camera.fov = THREE.MathUtils.lerp(60, 54, ease);
        this.emergencyLight.intensity = 7.5 + Math.sin(elapsed * 28) * 4.5;
      } else {
        // Act 4: Smooth whip-pull back to Valkyrie-X cockpit combat framing
        const d = (t - 0.82) / 0.18;
        const ease = 1 - Math.pow(1 - d, 3);
        this.valkyrieGroup.visible = d > 0.32;
        this.camera.position.set(
          THREE.MathUtils.lerp(0.4, 0, ease),
          THREE.MathUtils.lerp(3.5, 2.3, ease),
          THREE.MathUtils.lerp(-11.8, 0, ease)
        );
        this.camera.lookAt(0, THREE.MathUtils.lerp(4.0, 2.3, ease), -28);
        this.camera.fov = THREE.MathUtils.lerp(54, 65, ease);
        this.emergencyLight.intensity = THREE.MathUtils.lerp(6.0, 3.8, ease);
      }
      this.camera.updateProjectionMatrix();
    } else if (mode === 'boss-defeat') {
      // Dramatic boss defeat & chain-explosion death cutscene
      this.valkyrieGroup.visible = false;
      if (t < 0.35) {
        const a = t / 0.35;
        const ease = 1 - Math.pow(1 - a, 3);
        this.camera.position.set(
          THREE.MathUtils.lerp(0, -8.5, ease),
          THREE.MathUtils.lerp(2.4, 3.8, ease),
          THREE.MathUtils.lerp(-2.0, -7.0, ease)
        );
        this.camera.lookAt(0, 3.4, -29);
        this.camera.fov = THREE.MathUtils.lerp(65, 68, ease);
        this.emergencyLight.intensity = 6.0 + Math.sin(elapsed * 26) * 4.0;
      } else if (t < 0.78) {
        const b = (t - 0.35) / 0.43;
        const ease = b * b * (3 - 2 * b);
        this.camera.position.set(
          THREE.MathUtils.lerp(-8.5, 9.2, ease),
          THREE.MathUtils.lerp(3.8, 5.8, ease),
          THREE.MathUtils.lerp(-7.0, -5.5, ease)
        );
        this.camera.lookAt(0, 2.8, -30);
        this.camera.rotation.z += Math.sin(b * Math.PI) * 0.08;
        this.camera.fov = THREE.MathUtils.lerp(68, 62, ease);
        this.emergencyLight.intensity = 8.0 + Math.sin(elapsed * 38) * 5.0;
      } else {
        const c = (t - 0.78) / 0.22;
        const ease = 1 - Math.pow(1 - c, 3);
        this.camera.position.set(
          THREE.MathUtils.lerp(9.2, 0, ease),
          THREE.MathUtils.lerp(5.8, 2.3, ease),
          THREE.MathUtils.lerp(-5.5, 1.5, ease)
        );
        this.camera.lookAt(0, THREE.MathUtils.lerp(2.8, 2.3, ease), -28);
        this.camera.fov = THREE.MathUtils.lerp(62, 74, Math.sin(c * Math.PI));
        this.emergencyLight.intensity = c < 0.4 ? 14.0 : THREE.MathUtils.lerp(14.0, 2.0, (c - 0.4) / 0.6);
      }
      this.camera.updateProjectionMatrix();
    } else if (mode === 'victory-outro') {
      if (this.arcId === 'desert') {
        // === ARC 3 EXTREME ENDING (18s): Road COMPLETELY STOPPED, clean entry into cliffside circular hatch, textured tornado sweep! ===
        this.desertEndingStopped = true;
        this.valkyrieGroup.visible = false;
        this.desertCraterGroup.visible = false;
        this.desertBunkerGroup.visible = true;
        this.desertTornadoGroup.visible = true;

        // 1. Truck brakes briefly before circular mouth (0.00 -> 0.14), then creeps cleanly down ramp inside (0.14 -> 0.36)
        if (t < 0.14) {
          const b = t / 0.14;
          const be = 1 - Math.pow(1 - b, 2);
          this.desertFullTruck.visible = true;
          this.desertFullTruck.position.set(0, 0.2, THREE.MathUtils.lerp(-4.5, -14.5, be));
          this.desertFullTruck.rotation.set(0, 0, 0);
        } else {
          const d = Math.min(1, (t - 0.14) / 0.22);
          const de = d * d * (3 - 2 * d);
          // Hide right as truck passes inside the dark circular shaft (ZERO poking through collar or cliffs!)
          this.desertFullTruck.visible = d < 0.88;
          this.desertFullTruck.position.set(0, THREE.MathUtils.lerp(0.2, -1.6, de), THREE.MathUtils.lerp(-14.5, -27.8, de));
          this.desertFullTruck.rotation.set(THREE.MathUtils.lerp(0, -0.14, de), 0, 0);
        }
        this.updateDesertDust(dt, this.desertFullTruck.position, 0, t < 0.38 ? 1.1 : 1.45);

        // 2. Single hinged circular steel blast hatch swings DOWN & slams shut (0.36 -> 0.52)
        const hatchT = THREE.MathUtils.clamp((t - 0.36) / 0.16, 0, 1);
        const hatchEase = Math.pow(hatchT, 2.2);
        this.bunkerHatchPivot.rotation.x = THREE.MathUtils.lerp(-1.78, 0.0, hatchEase);

        // 3. Smooth textured tornado sweeps straight overhead (0.44 -> 0.96)
        const stormT = THREE.MathUtils.clamp((t - 0.44) / 0.52, 0, 1);
        this.desertTornadoGroup.position.set(
          Math.sin(elapsed * 1.4) * 3.2 * (1 - stormT * 0.5),
          0,
          THREE.MathUtils.lerp(42, -32, stormT)
        );
        this.desertTornadoGroup.scale.setScalar(1.0 + Math.sin(stormT * Math.PI) * 0.85);
        this.desertTornadoGroup.rotation.y += dt * (2.4 + stormT * 3.8);
        this.desertTornadoTex.offset.x -= dt * (1.8 + stormT * 2.2);
        this.desertTornadoTex.offset.y -= dt * 0.42;
        for (const d of this.desertTornadoDebris) {
          d.userData.angle += dt * d.userData.speed * (1.8 + stormT * 2.6);
          const r = d.userData.radius * (1.0 + stormT * 0.35);
          d.position.set(
            Math.cos(d.userData.angle) * r,
            d.userData.height + Math.sin(elapsed * 4 + d.userData.angle) * 1.4,
            Math.sin(d.userData.angle) * r
          );
          d.rotation.x += dt * 4.5;
          d.rotation.z += dt * 3.5;
        }

        // Intense escalating camera shake as tornado slams past bunker
        if (t > 0.44) {
          const hit = Math.sin(Math.min(1, (t - 0.44) / 0.45) * Math.PI);
          this.shakeIntensity = Math.max(this.shakeIntensity, hit * 0.95);
        }

        // 4. Flashing siren beacons on circular bunker collar
        const flash = Math.sin(elapsed * 18) > 0;
        this.bunkerLightL.intensity = flash ? 9.5 : 0.6;
        this.bunkerLightR.intensity = flash ? 0.6 : 9.5;

        // 5. Thick engulfing amber sandstorm fog closes in as tornado hits bunker (0.58 -> 1.00)
        if (this.scene.fog instanceof THREE.FogExp2) {
          const fogT = THREE.MathUtils.clamp((t - 0.56) / 0.40, 0, 1);
          const fogDensity = THREE.MathUtils.lerp(0.012, 0.088, fogT * fogT);
          this.scene.fog.density = fogDensity;
          this.scene.fog.color.setHex(0xc49562).lerp(new THREE.Color(0x9e6c3b), fogT);
          this.scene.background = this.scene.fog.color.clone();
        }

        // High 3/4 drone camera framing truck descending circular cliffside bunker & tornado slamming overhead
        this.camera.position.set(
          THREE.MathUtils.lerp(11.5, 4.5, Math.min(1, t * 1.25)),
          THREE.MathUtils.lerp(13.0, 7.6, Math.min(1, t * 1.1)),
          THREE.MathUtils.lerp(4.5, -9.5, Math.min(1, t * 1.15))
        );
        this.camera.lookAt(0, THREE.MathUtils.lerp(1.5, 3.8, t), -28.5);
        this.camera.fov = 62 + stormT * 14;
        this.camera.updateProjectionMatrix();
        this.emergencyLight.intensity = flash ? 4.8 : 1.0;
        return;
      }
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

  private buildDesertMapChunks(root: THREE.Group): void {
    // Rotate -60 deg (-PI/3) so the Battlefield 1 desert village strip runs straight along Z,
    // aligning the exact dirt road between the two rows of white adobe houses directly under the truck!
    root.updateMatrixWorld(true);
    const minZ = -23.5, maxZ = 23.8;
    const centerZ = (minZ + maxZ) * 0.5;
    // Monumental 18.0x scale paired with 0.24x truck hood & 1.65m eye height -> houses tower ~4x above truck!
    const scale = 18.0;
    this.desertMapSpanZ = (maxZ - minZ) * scale;

    const baseMeshes: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const srcGeo = obj.geometry as THREE.BufferGeometry;
      const geo = srcGeo.clone();
      geo.applyMatrix4(obj.matrixWorld);
      geo.rotateY(Math.PI / 3);
      geo.translate(-1.9, -0.9, -centerZ);
      geo.scale(scale, scale, scale);
      const mat = (Array.isArray(obj.material) ? obj.material[0] : obj.material).clone();
      mat.side = THREE.DoubleSide;
      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.envMapIntensity = 0.55;
        mat.roughness = Math.max(mat.roughness, 0.85);
      }
      baseMeshes.push({ geo, mat });
    });

    this.desertMapGroup.clear();
    this.desertMapChunks = [];

    // Far-below safety sand floor (y = -6.0) so no plane ever slices a single hill!
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.desertTrackPBR.map,
      normalMap: this.desertTrackPBR.normalMap,
      roughnessMap: this.desertTrackPBR.roughnessMap,
      roughness: 0.94,
      metalness: 0.03,
      envMapIntensity: 0.42,
    });
    const baseFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(520, this.desertMapSpanZ * 6.0),
      roadMat
    );
    baseFloor.rotation.x = -Math.PI / 2;
    baseFloor.position.set(0, -32.0, -this.desertMapSpanZ * 1.5);
    baseFloor.receiveShadow = true;
    this.desertMapGroup.add(baseFloor);

    // 4 alternating mirror-Z tiles at 7.5x = massive ~1,420-unit long desert village loop!
    const zTiles = [
      { z: 0, mirrorZ: 1 },
      { z: -this.desertMapSpanZ, mirrorZ: -1 },
      { z: -this.desertMapSpanZ * 2, mirrorZ: 1 },
      { z: -this.desertMapSpanZ * 3, mirrorZ: -1 },
    ];

    const res = this.desertGridRes;
    this.desertGridMinX = -150;
    this.desertGridMaxX = 150;
    this.desertGridMinZ = -this.desertMapSpanZ * 3.4;
    this.desertGridMaxZ = this.desertMapSpanZ * 0.6;
    const gridData = new Float32Array(res * res).fill(-10);

    for (const tile of zTiles) {
      for (const bm of baseMeshes) {
        const g = bm.geo.clone();
        if (tile.mirrorZ < 0) g.scale(1, 1, -1);
        g.translate(0, 0, tile.z);
        g.computeBoundingSphere();

        const pa = g.attributes.position as THREE.BufferAttribute;
        for (let vi = 0; vi < pa.count; vi += 4) {
          const vx = pa.getX(vi);
          if (vx < this.desertGridMinX || vx > this.desertGridMaxX) continue;
          const vz = pa.getZ(vi);
          if (vz < this.desertGridMinZ || vz > this.desertGridMaxZ) continue;
          const vy = pa.getY(vi);
          const ix = Math.min(res - 1, Math.max(0, Math.floor(((vx - this.desertGridMinX) / (this.desertGridMaxX - this.desertGridMinX)) * res)));
          const iz = Math.min(res - 1, Math.max(0, Math.floor(((vz - this.desertGridMinZ) / (this.desertGridMaxZ - this.desertGridMinZ)) * res)));
          const cell = iz * res + ix;
          if (vy > gridData[cell]) gridData[cell] = vy;
        }

        const mesh = new THREE.Mesh(g, bm.mat);
        mesh.receiveShadow = true;
        mesh.frustumCulled = false; // whole-tile culling managed below
        this.desertMapGroup.add(mesh);
        if (g.boundingSphere) {
          this.desertMapChunks.push({
            mesh,
            center: g.boundingSphere.center.clone(),
            radius: g.boundingSphere.radius,
          });
        }
      }
    }
    this.desertHeightGrid = gridData;

    // Start cleanly at the open sandy stretch matching frame 00:06 (zero roof blocking spawn!)
    this.desertMapGroup.position.set(0, 0, this.desertMapSpanZ * 1.15);
    const showNewMap = this.arcId === 'desert' && this.desertMapChunks.length > 0;
    this.desertMapGroup.visible = showNewMap;
    if (showNewMap) {
      this.desertInstancing.setVisible(false);
      this.planarReflection.setVisible(false);
      for (const ch of this.trackChunks) ch.visible = false;
    }
  }

  // Gentle natural road curve centered tightly on verified open corridor (±0.15 max -> never hits houses!)
  private static readonly DESERT_TRACK_WP: [number, number][] = [
    [-20.18, 0.0],   [-16.53, 0.05],  [-12.88, -0.06], [-9.23, -0.14],
    [-5.58, -0.08],  [-1.93, 0.03],   [1.72, 0.14],    [5.38, 0.06],
    [9.02, -0.04],   [12.68, 0.08],   [16.32, -0.03],  [19.97, 0.0],
  ];

  private sampleDesertTrackX(worldLocalZ: number): number {
    const span = this.desertMapSpanZ;
    if (span <= 1) return 0;
    const scale = 12.0;
    const half = span * 0.5;
    // Fold seamlessly across alternating [normal, mirror-Z] tiles so the spline never jumps at seams!
    const tileIdx = Math.floor((worldLocalZ + half) / span);
    let inTile = worldLocalZ - tileIdx * span;
    if (Math.abs(tileIdx) % 2 === 1) inTile = -inTile;
    const zUnscaled = inTile / scale;

    const wps = WorldScene.DESERT_TRACK_WP;
    if (zUnscaled <= wps[0][0]) return wps[0][1] * scale;
    if (zUnscaled >= wps[wps.length - 1][0]) return wps[wps.length - 1][1] * scale;
    for (let i = 0; i < wps.length - 1; i++) {
      const [z0, x0] = wps[i];
      const [z1, x1] = wps[i + 1];
      if (zUnscaled >= z0 && zUnscaled <= z1) {
        const t = (zUnscaled - z0) / (z1 - z0);
        const smooth = t * t * (3 - 2 * t); // smoothstep interpolation
        return (x0 + (x1 - x0) * smooth) * scale;
      }
    }
    return 0;
  }

  private sampleDesertGroundY(wx: number, wz: number): number {
    if (!this.desertHeightGrid) return 0;
    const res = this.desertGridRes;
    const fx = ((wx - this.desertGridMinX) / (this.desertGridMaxX - this.desertGridMinX)) * (res - 1);
    const fz = ((wz - this.desertGridMinZ) / (this.desertGridMaxZ - this.desertGridMinZ)) * (res - 1);
    if (fx < 0 || fx >= res - 1 || fz < 0 || fz >= res - 1) return 0;
    const x0 = Math.floor(fx), z0 = Math.floor(fz);
    const tx = fx - x0, tz = fz - z0;
    const g = this.desertHeightGrid;
    const h00 = Math.max(0, g[z0 * res + x0]);
    const h10 = Math.max(0, g[z0 * res + x0 + 1]);
    const h01 = Math.max(0, g[(z0 + 1) * res + x0]);
    const h11 = Math.max(0, g[(z0 + 1) * res + x0 + 1]);
    const top = h00 * (1 - tx) + h10 * tx;
    const bot = h01 * (1 - tx) + h11 * tx;
    return top * (1 - tz) + bot * tz;
  }

  public render(): void {
    // Capture lightweight 0.35x planar reflection — skip instancing, volumetric shafts & rain for massive FPS gain!
    this.planarReflection.renderReflection(this.renderer, this.scene, this.camera, [
      ...this.roadMeshes,
      this.instancing.group,
      this.desertInstancing.group,
      this.volumetric.group,
      this.rainPoints,
    ]);
    this.composer.render();
  }
}
