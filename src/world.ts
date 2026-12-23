import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { STAGES, StageId } from './types';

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

  public valkyrieGroup: THREE.Group;
  public gunLeft: THREE.Group;
  public gunRight: THREE.Group;
  public shieldDome: THREE.Mesh;
  public empWave: THREE.Mesh;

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
  private scrollZ = 0;
  private shakeIntensity = 0;
  private nitroTimer = 0;
  private shockTimer = 0;
  private jumpOffsetY = 0;
  private jumpVelocity = 0;

  private windowTexCyan: THREE.CanvasTexture;
  private windowTexMagenta: THREE.CanvasTexture;

  constructor(canvas: HTMLCanvasElement) {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050814);
    this.scene.fog = new THREE.FogExp2(0x060918, 0.0095);

    this.camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 340);
    this.camera.position.set(0, 2.3, 0);

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.22;

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // Half-resolution bloom pass significantly boosts FPS on laptops with integrated GPUs
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(window.innerWidth / 2), Math.floor(window.innerHeight / 2)),
      0.75,
      0.42,
      0.28
    );
    this.composer.addPass(this.bloomPass);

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

    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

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
      color: 0x0e1528,
      metalness: 0.85,
      roughness: 0.22,
    });
    const darkMetal = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.9,
      roughness: 0.3,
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
  };

  public buildStage(stageId: StageId): void {
    this.stageId = stageId;
    const cfg = STAGES[stageId];
    this.scene.background = new THREE.Color(cfg.fogColor);
    this.scene.fog = new THREE.FogExp2(cfg.fogColor, stageId === 3 ? 0.013 : 0.0095);
    this.ambientLight.color.setHex(cfg.ambientColor);
    this.emergencyLight.intensity = cfg.emergencyLight ? 4.5 : 0;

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

    for (let i = 0; i < numChunks; i++) {
      const chunk = new THREE.Group();
      chunk.position.z = -i * chunkLength;

      const roadWidth = stageId === 4 ? 26 : 16;
      const road = new THREE.Mesh(
        new THREE.PlaneGeometry(roadWidth, chunkLength),
        new THREE.MeshStandardMaterial({
          map: roadTex,
          metalness: 0.78,
          roughness: 0.2,
        })
      );
      road.rotation.x = -Math.PI / 2;
      chunk.add(road);

      const stripColor = stageId === 3 ? 0xff003c : stageId === 4 ? 0xb026ff : 0x00f3ff;
      const leftStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(0.28, chunkLength),
        new THREE.MeshBasicMaterial({ color: stripColor })
      );
      leftStrip.rotation.x = -Math.PI / 2;
      leftStrip.position.set(-roadWidth * 0.42, 0.02, 0);
      chunk.add(leftStrip);

      const rightStrip = new THREE.Mesh(
        new THREE.PlaneGeometry(0.28, chunkLength),
        new THREE.MeshBasicMaterial({ color: stageId === 3 ? 0xff003c : 0xff00e5 })
      );
      rightStrip.rotation.x = -Math.PI / 2;
      rightStrip.position.set(roadWidth * 0.42, 0.02, 0);
      chunk.add(rightStrip);

      if (stageId === 1) {
        for (const side of [-1, 1]) {
          const h = 22 + ((i * 7 + (side > 0 ? 5 : 2)) % 22);
          const winTex = (i + (side > 0 ? 1 : 0)) % 2 === 0 ? this.windowTexCyan : this.windowTexMagenta;
          const bldg = new THREE.Mesh(
            new THREE.BoxGeometry(8.5, h, chunkLength - 1.5),
            new THREE.MeshStandardMaterial({
              map: winTex,
              emissiveMap: winTex,
              emissive: new THREE.Color(0xffffff),
              emissiveIntensity: 0.55,
              roughness: 0.35,
              metalness: 0.65,
            })
          );
          bldg.position.set(side * 13.8, h / 2, 0);
          chunk.add(bldg);

          // Glowing rooftop crown
          const crown = new THREE.Mesh(
            new THREE.BoxGeometry(8.7, 0.35, chunkLength - 1.2),
            new THREE.MeshBasicMaterial({ color: side < 0 ? 0x00f3ff : 0xff00e5 })
          );
          crown.position.set(side * 13.8, h + 0.15, 0);
          chunk.add(crown);

          // Hologram billboard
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

          // Distant skyline towers below skyway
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

          // Glowing reactor conduit pipes along tunnel walls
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
      this.hiveTower = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(2.6, 4.8, 52, 8),
        new THREE.MeshStandardMaterial({ color: 0x120a24, emissive: 0x4c1d95, emissiveIntensity: 1.0 })
      );
      core.position.set(0, 22, -110);
      this.hiveTower.add(core);

      const ring1 = new THREE.Mesh(
        new THREE.TorusGeometry(7.2, 0.45, 12, 36),
        new THREE.MeshBasicMaterial({ color: 0xff003c })
      );
      ring1.position.set(0, 19, -110);
      ring1.rotation.x = Math.PI / 2.3;
      this.hiveTower.add(ring1);

      const ring2 = new THREE.Mesh(
        new THREE.TorusGeometry(10.5, 0.35, 12, 36),
        new THREE.MeshBasicMaterial({ color: 0x00f3ff })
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
    const cfg = STAGES[this.stageId];
    const speedMult = this.nitroTimer > 0 ? 2.1 : 1.0;
    const speed = cfg.speed * speedMult;

    this.scrollZ += speed * dt;
    const chunkLen = 30;
    const totalLen = this.trackChunks.length * chunkLen;

    for (const chunk of this.trackChunks) {
      chunk.position.z += speed * dt;
      if (chunk.position.z > chunkLen) {
        chunk.position.z -= totalLen;
      }
    }

    // Traffic streaks visible in outdoor stages
    const showTraffic = this.stageId !== 3;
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
    (this.rainPoints.material as THREE.PointsMaterial).opacity = rainOpacity * 0.58;
    this.rainPoints.visible = rainOpacity > 0.05;
    if (this.rainPoints.visible) {
      const arr = this.rainPositions;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i + 1] -= 34 * dt;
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

    const swayX = Math.sin(elapsed * 1.1) * 0.45;
    const bobY = Math.sin(elapsed * 9.5) * 0.04 + this.jumpOffsetY;
    let sx = 0;
    let sy = 0;
    if (this.shakeIntensity > 0.01) {
      sx = (Math.random() - 0.5) * this.shakeIntensity;
      sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.pow(0.03, dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.position.set(swayX + sx, 2.3 + bobY + sy, 0);
    this.camera.rotation.z = -swayX * 0.045;
    this.valkyrieGroup.position.set(swayX, bobY, 0);
    this.valkyrieGroup.rotation.z = -swayX * 0.045;

    if (this.hiveTower) {
      this.hiveTower.children[1].rotation.z += dt * 1.4;
      this.hiveTower.children[2].rotation.x += dt * 1.1;
    }
  }

  public resetEmpWave(): void {
    this.empWave.scale.setScalar(1);
    (this.empWave.material as THREE.MeshBasicMaterial).opacity = 0;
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
      // Pull back & ascend as EMP shockwave expands across HIVE-9 Tower
      this.valkyrieGroup.visible = true;
      this.camera.position.set(Math.sin(t * 1.8) * 8, THREE.MathUtils.lerp(3.0, 22, ease), THREE.MathUtils.lerp(1, 20, ease));
      this.camera.lookAt(0, 8, -32);
      this.camera.fov = THREE.MathUtils.lerp(65, 74, ease);
      this.camera.updateProjectionMatrix();

      // Expand glowing EMP sphere
      const waveScale = 1 + t * 55;
      this.empWave.scale.setScalar(waveScale);
      (this.empWave.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - t) * 0.72);
      this.empWave.rotation.y += dt * 1.5;

      // Clear sky tint after EMP blast
      this.scene.background = new THREE.Color(0x070414).lerp(new THREE.Color(0x0c2d48), ease);
      if (this.hiveTower) {
        this.hiveTower.children[1].rotation.z += dt * 5.0 * (1 - t * 0.8);
      }
    }
  }

  public render(): void {
    this.composer.render();
  }
}
