import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { EagleFeatherInstanceData, enhanceDesertEagle, updateEagleFeathers } from './eagleRendering';
import { ArcId, EnemyKind } from './types';

export interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  group: THREE.Group;
  hp: number;
  maxHp: number;
  scoreValue: number;
  age: number;
  latched: boolean;
  latchOffset: THREE.Vector3;
  attackTimer: number;
  basePos: THREE.Vector3;
  flankSide: -1 | 1;
  hitFlash: number;
  netTargetPos?: THREE.Vector3;
  segments?: THREE.Group[];
  wings?: THREE.Object3D[];
  legs?: THREE.Object3D[];
  arms?: THREE.Object3D[];
  coreRing?: THREE.Object3D;
  bossStyle?: 'serpent' | 'venom-bloom' | 'dune-scorpion' | 'frost-owl';
  petals?: THREE.Object3D[];
  petalOpen?: number; // 0 = closed guard, 1 = wide open vulnerable
  phaseTimer?: number;
  bioVariant?: 'none' | 'jungle' | 'desert' | 'glacier';
  eagleFeathers?: EagleFeatherInstanceData[];
  // 3-Phase Cybercity Centipede Titan mechanics (3 full refill HP bars + Sparky coils)
  bossPhase?: 1 | 2 | 3;
  isTwoPlayer?: boolean;
  orbActive?: boolean;
  orbMesh?: THREE.Group;
  sparkyCoils?: THREE.Mesh[];
  sparkyStage?: number; // 0..3 lit coils like Clash Royale Sparky
  orbHp?: number;
  orbMaxHp?: number;
  orbTimer?: number;
  orbMaxTimer?: number;
  orbCooldown?: number;
  blackoutCooldown?: number;
  inkSprayTimer?: number;
  inkFired?: boolean;
  wyvernBones?: {
    wingL?: THREE.Object3D;
    wingR?: THREE.Object3D;
    jaw?: THREE.Object3D;
    head?: THREE.Object3D;
    neck?: THREE.Object3D;
    tail1?: THREE.Object3D;
    tail2?: THREE.Object3D;
    club?: THREE.Object3D;
  };
  wyvernUniforms?: { uTime: { value: number }; uIntensity: { value: number } };
  mixer?: THREE.AnimationMixer;
  wyvernActions?: THREE.AnimationAction[];
  wyvernActiveClip?: number;
  isAgnaktor?: boolean;
  wyvRoot?: THREE.Object3D;
  wyvPelvis?: THREE.Object3D;
  wyvCentered?: boolean;
}

export interface EnemyProjectile {
  id: number;
  kind: 'web' | 'missile';
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  hp: number;
  netTargetPos?: THREE.Vector3;
}

export interface PowerUpEntity {
  id: number;
  kind: 'repair' | 'emp-mini';
  group: THREE.Group;
  age: number;
  baseX: number;
}

export interface EnemyCallbacks {
  onDamageHull: (amount: number, source?: 'swarm' | 'mantis' | 'web' | 'missile') => void;
  onSpawnExplosion: (pos: THREE.Vector3, color: number, count?: number, scale?: number) => void;
  onEnemyDestroyed: (enemy: EnemyEntity) => void;
  onBossPhaseChange?: (phase: 1 | 2 | 3) => void;
  onBijudamaStart?: () => void;
  onBijudamaNeutralized?: (pos: THREE.Vector3) => void;
  onBijudamaFailed?: (pos: THREE.Vector3) => void;
  onBlackoutTrigger?: () => void;
  onSpiderShoot?: () => void;
  onBossShoot?: () => void;
}

let nextEntityId = 1;

export class EnemyManager {
  private scene: THREE.Scene;
  private cb: EnemyCallbacks;
  public enemies: EnemyEntity[] = [];
  public projectiles: EnemyProjectile[] = [];
  public powerups: PowerUpEntity[] = [];
  private dyingEnemies: {
    group: THREE.Group;
    color: number;
    timer: number;
    maxTimer: number;
    vel: THREE.Vector3;
    rotVel: THREE.Vector3;
    sparkTimer: number;
  }[] = [];
  public collapsingBoss: THREE.Group | null = null;
  public collapsingBossSegs: THREE.Group[] = [];
  private collapsingBossMixer: THREE.AnimationMixer | null = null;
  private collapsingBossOrigin = new THREE.Vector3();
  private collapsingBossRotOrigin = new THREE.Euler();
  private tmpVec = new THREE.Vector3();
  public hitMeshes: THREE.Object3D[] = [];
  private droneTemplate: THREE.Group | null = null;
  private spiderTemplate: THREE.Group | null = null;
  private mantisTemplate: THREE.Group | null = null;
  private titanHeadTemplate: THREE.Group | null = null;
  private titanSegTemplate: THREE.Group | null = null;
  private healTemplate: THREE.Group | null = null;
  private empTemplate: THREE.Group | null = null;
  private desertScorpionTemplate: THREE.Group | null = null;
  private desertWyvernAnims: THREE.AnimationClip[] = [];
  private desertOwlTemplate: THREE.Group | null = null;
  private desertEagleTemplate: THREE.Group | null = null;
  private desertMonsterEagleTemplate: THREE.Group | null = null;
  private desertEagleAnims: THREE.AnimationClip[] = [];
  private desertMeerkatTemplate: THREE.Group | null = null;
  private desertAgnaktorAnims: THREE.AnimationClip[] = [];
  private contactShadowTex: THREE.CanvasTexture;
  private contactShadowGeo: THREE.PlaneGeometry;
  private contactShadows = new Map<number, THREE.Mesh>();
  private cyberArmorMaps: {
    map: THREE.Texture;
    normalMap: THREE.Texture;
    roughnessMap: THREE.Texture;
    metalnessMap: THREE.Texture;
  };

  constructor(scene: THREE.Scene, cb: EnemyCallbacks) {
    this.scene = scene;
    this.cb = cb;
    const texLoader = new THREE.TextureLoader();
    const prep = (url: string, isSRGB: boolean) => {
      const t = texLoader.load(url);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(2, 2);
      t.anisotropy = 4;
      t.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    };
    this.cyberArmorMaps = {
      map: prep('/textures/cyber_armor_albedo.png', true),
      normalMap: prep('/textures/cyber_armor_normal.png', false),
      roughnessMap: prep('/textures/cyber_armor_roughness.png', false),
      metalnessMap: prep('/textures/cyber_armor_metalness.png', false),
    };
    // Tight soft-edged ambient occlusion contact shadow decal (natural grounded feel, NO harsh black ovals!)
    const sc = document.createElement('canvas');
    sc.width = 128;
    sc.height = 128;
    const sctx = sc.getContext('2d')!;
    const grad = sctx.createRadialGradient(64, 64, 4, 64, 64, 60);
    grad.addColorStop(0, 'rgba(38, 22, 10, 0.62)');
    grad.addColorStop(0.42, 'rgba(42, 24, 12, 0.34)');
    grad.addColorStop(0.75, 'rgba(48, 28, 14, 0.10)');
    grad.addColorStop(1, 'rgba(48, 28, 14, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
    this.contactShadowTex = new THREE.CanvasTexture(sc);
    this.contactShadowGeo = new THREE.PlaneGeometry(1, 1);
    this.contactShadowGeo.rotateX(-Math.PI / 2);
    this.preloadCyberModels();
  }

  private tuneLoadedModel(root: THREE.Group, keepColors = false): THREE.Group {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        const m = obj.material;
        m.envMapIntensity = keepColors ? 1.1 : 1.25;
        if (m.emissiveIntensity > 0.85) m.emissiveIntensity = 0.85;
        // Apply 1024x1024 Colab PBR gunmetal/dented/scratched armor textures (skip glowing parts & custom chitin models)
        if (!keepColors && m.emissiveIntensity < 0.25) {
          m.map = this.cyberArmorMaps.map;
          m.normalMap = this.cyberArmorMaps.normalMap;
          m.normalScale.set(1.35, 1.35);
          m.roughnessMap = this.cyberArmorMaps.roughnessMap;
          m.metalnessMap = this.cyberArmorMaps.metalnessMap;
          m.metalness = 1.0;
          m.roughness = 1.0;
        }
        m.needsUpdate = true;
      }
    });
    return root;
  }

  private preloadCyberModels(): void {
    const loader = new GLTFLoader();
    const loadOne = (url: string, assign: (g: THREE.Group) => void, label: string, keepColors = false) => {
      loader.load(
        url,
        (gltf) => assign(this.tuneLoadedModel(gltf.scene, keepColors)),
        undefined,
        (err) => console.warn(`${label} GLB load failed, using procedural fallback:`, err)
      );
    };
    loadOne('/models/cyber_drone.glb', (g) => (this.droneTemplate = g), 'Cyber drone');
    loadOne('/models/cyber_spider.glb', (g) => (this.spiderTemplate = g), 'Cyber spider');
    loadOne('/models/cyber_mantis.glb', (g) => (this.mantisTemplate = g), 'Cyber mantis');
    loadOne('/models/cyber_titan_head.glb', (g) => (this.titanHeadTemplate = g), 'Cyber titan head', true);
    loadOne('/models/cyber_titan_seg.glb', (g) => (this.titanSegTemplate = g), 'Cyber titan seg', true);
    loadOne('/models/pickup_heal.glb', (g) => (this.healTemplate = g), 'Pickup heal');
    loadOne('/models/pickup_emp.glb', (g) => (this.empTemplate = g), 'Pickup emp');
    loader.load(
      '/models/desert_wyvern.glb?v=3',
      (gltf) => {
        this.desertScorpionTemplate = this.tuneLoadedModel(gltf.scene, true);
        this.desertWyvernAnims = gltf.animations || [];
      },
      undefined,
      (err) => console.warn('Desert wyvern GLB load failed, using procedural fallback:', err)
    );
    loadOne('/models/desert_owl.glb?v=2', (g) => (this.desertOwlTemplate = g), 'Desert owl', true);
    loadOne('/models/desert_monster_eagle.glb', (g) => (this.desertMonsterEagleTemplate = g), 'Monster desert eagle', true);
    loader.load(
      '/models/desert_eagle.glb?v=2',
      (gltf) => {
        this.desertEagleTemplate = this.tuneLoadedModel(gltf.scene, true);
        this.desertEagleAnims = gltf.animations || [];
      },
      undefined,
      (err) => console.warn('Desert eagle/wyvern GLB load failed, using procedural fallback:', err)
    );
    loader.load(
      '/models/desert_agnaktor.glb?v=2',
      (gltf) => {
        this.desertMeerkatTemplate = this.tuneLoadedModel(gltf.scene, true);
        this.desertAgnaktorAnims = gltf.animations || [];
      },
      undefined,
      (err) => console.warn('Desert agnaktor GLB load failed, using procedural fallback:', err)
    );
  }

  private registerHitMesh(mesh: THREE.Object3D, enemyId: number, isWeakPoint: boolean): void {
    mesh.userData = { enemyId, isWeakPoint };
    this.hitMeshes.push(mesh);
  }

  private registerProjectileMesh(mesh: THREE.Object3D, projectileId: number): void {
    mesh.userData = { projectileId };
    this.hitMeshes.push(mesh);
  }

  private unregisterObjectMeshes(root: THREE.Object3D): void {
    const toRemove = new Set<THREE.Object3D>();
    root.traverse((obj) => toRemove.add(obj));
    this.hitMeshes = this.hitMeshes.filter((m) => !toRemove.has(m));
  }

  public spawnByteSwarm(count = 4, arcId: ArcId = 'cybercity'): void {
    const isJungle = arcId === 'jungle';
    const isDesert = arcId === 'desert';
    const isGlacier = arcId === 'glacier';
    for (let i = 0; i < count; i++) {
      const id = nextEntityId++;
      const g = new THREE.Group();
      const wings: THREE.Object3D[] = [];

      let mixer: THREE.AnimationMixer | undefined;
      let wyvRoot: THREE.Object3D | undefined;
      let wyvPelvis: THREE.Object3D | undefined;
      if (isDesert && this.desertEagleTemplate) {
        // === ARC 3: PROTOFACTOR FLYING WYVERN (replaces flying cat/swarm, compact scale 0.72, Pelvis-locked hitbox!) ===
        const wyv = cloneSkinned(this.desertEagleTemplate) as THREE.Group;
        wyv.scale.setScalar(0.72);
        wyv.position.set(0, 0, 0);
        wyvRoot = wyv;
        wyv.traverse((o) => {
          if (!wyvPelvis && /pelvis|hips|spine/i.test(o.name)) wyvPelvis = o;
          if (o instanceof THREE.Mesh) {
            o.frustumCulled = false;
            o.castShadow = true;
            o.receiveShadow = true;
            if (o.material instanceof THREE.MeshStandardMaterial) {
              o.material.envMapIntensity = 1.2;
              o.material.side = THREE.DoubleSide;
              o.material.needsUpdate = true;
            }
          }
        });
        if (this.desertEagleAnims.length > 0) {
          mixer = new THREE.AnimationMixer(wyv);
          const clip =
            this.desertEagleAnims.find((a) => /flystationaryloop/i.test(a.name)) ||
            this.desertEagleAnims.find((a) => /flynormalloop|glidenormal/i.test(a.name)) ||
            this.desertEagleAnims[0];
          mixer.clipAction(clip).play();
        }
        g.add(wyv);
        // Attach hitbox directly to root group g (NOT inside scaled FBX bones!)
        // True world-space radius 2.75 (5.5 units wide) with opacity:0 material so Raycaster ALWAYS hits!
        const hitProxy = new THREE.Mesh(
          new THREE.SphereGeometry(2.75, 10, 10),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
        );
        g.add(hitProxy);
        this.registerHitMesh(hitProxy, id, false);
      } else if (isDesert) {
        // === ARC 3: SAND-LOCUST (Natural Bronze-Tan Desert Locust) ===
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x6e4726, roughness: 0.72 });
        const glowMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.45 });
        const thorax = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 1.5, 6), bodyMat);
        thorax.rotation.x = Math.PI / 2;
        g.add(thorax);
        this.registerHitMesh(thorax, id, false);
        const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.24, 0.28), glowMat);
        eyes.position.set(0, 0.14, 0.72);
        g.add(eyes);
        this.registerHitMesh(eyes, id, true);
        const wingMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.68, side: THREE.DoubleSide });
        for (const side of [-1, 1]) {
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.26, 0.22, -0.05);
          const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.38), wingMat);
          blade.position.set(side * 0.65, 0, -0.1);
          blade.rotation.x = -Math.PI / 2;
          pivot.add(blade);
          g.add(pivot);
          wings.push(pivot);
        }
      } else if (isGlacier) {
        // === ARC 4: FROST-MOTH (Natural Snowy Ice-Moth) ===
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3b5875, roughness: 0.65 });
        const iceMat = new THREE.MeshStandardMaterial({ color: 0xcbe4f5, roughness: 0.45 });
        const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), bodyMat);
        body.scale.set(0.85, 0.85, 1.6);
        g.add(body);
        this.registerHitMesh(body, id, false);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), iceMat);
        head.position.set(0, 0.1, 0.6);
        g.add(head);
        this.registerHitMesh(head, id, true);
        const wingMat = new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.72, side: THREE.DoubleSide });
        for (const side of [-1, 1]) {
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.22, 0.15, 0);
          const blade = new THREE.Mesh(new THREE.ConeGeometry(0.65, 1.25, 3), wingMat);
          blade.rotation.z = side * -Math.PI / 2;
          blade.position.set(side * 0.65, 0, 0);
          pivot.add(blade);
          g.add(pivot);
          wings.push(pivot);
        }
      } else if (isJungle) {
        // === ARC 2: MOSS-WASP (Natural Forest Wasp) ===
        const thoraxMat = new THREE.MeshStandardMaterial({ color: 0x2a3b1f, roughness: 0.72 });
        const stripeMat = new THREE.MeshStandardMaterial({ color: 0xc9b44a, roughness: 0.6 });
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), thoraxMat);
        head.position.set(0, 0.05, 0.52);
        g.add(head);
        this.registerHitMesh(head, id, true);

        const abdomen = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.35, 7), thoraxMat);
        abdomen.rotation.x = -Math.PI / 2;
        abdomen.position.set(0, 0, -0.35);
        g.add(abdomen);
        this.registerHitMesh(abdomen, id, false);

        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.06, 6, 12), stripeMat);
        ring.position.set(0, 0, -0.2);
        g.add(ring);

        const stinger = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.58, 5), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
        stinger.rotation.x = -Math.PI / 2;
        stinger.position.set(0, -0.05, -1.15);
        g.add(stinger);

        const wingMat = new THREE.MeshBasicMaterial({
          color: 0x4ade80,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
        });
        for (const side of [-1, 1]) {
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.25, 0.26, 0.05);
          const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 0.42), wingMat);
          blade.position.set(side * 0.62, 0, 0);
          blade.rotation.x = -Math.PI / 2;
          pivot.add(blade);
          g.add(pivot);
          wings.push(pivot);
        }
      } else {
        // === ARC 1 (CYBERCITY): STEALTH CYBER-WASP DRONE ===
        const crimsonGlow = new THREE.MeshBasicMaterial({ color: 0xff003c });
        if (this.droneTemplate) {
          const model = this.droneTemplate.clone(true);
          model.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              const matName = (obj.material as THREE.MeshStandardMaterial)?.name || '';
              const isWeak = matName === 'DroneGlow' || matName === 'DroneVisor';
              this.registerHitMesh(obj, id, isWeak);
            }
          });
          g.add(model);
        } else {
          const shellMat = new THREE.MeshStandardMaterial({
            color: 0x161d34,
            metalness: 0.9,
            roughness: 0.2,
            envMapIntensity: 1.4,
          });
          const darkMat = new THREE.MeshStandardMaterial({
            color: 0x0b0f1d,
            metalness: 0.92,
            roughness: 0.28,
          });
          const amberGlow = new THREE.MeshBasicMaterial({ color: 0xffbe0b });
          const cyanGlow = new THREE.MeshBasicMaterial({ color: 0x00f3ff });

          // Sculpted tapered fuselage
          const bodyGeo = new THREE.CylinderGeometry(0.32, 0.56, 1.45, 16);
          bodyGeo.rotateX(Math.PI / 2);
          const body = new THREE.Mesh(bodyGeo, shellMat);
          body.scale.set(1.12, 0.68, 1.0);
          g.add(body);
          this.registerHitMesh(body, id, false);

          // Armored dorsal spine ridge
          const dorsalGeo = new THREE.BoxGeometry(0.24, 0.16, 1.15);
          const dorsal = new THREE.Mesh(dorsalGeo, darkMat);
          dorsal.position.set(0, 0.28, -0.05);
          g.add(dorsal);

          // Glowing rear reactor core (weakpoint!)
          const rearPlate = new THREE.Mesh(new THREE.SphereGeometry(0.34, 14, 12), crimsonGlow);
          rearPlate.scale.set(1.0, 0.72, 1.25);
          rearPlate.position.set(0, 0.06, -0.78);
          g.add(rearPlate);
          this.registerHitMesh(rearPlate, id, true);

          const rearRing = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.045, 8, 20), amberGlow);
          rearRing.position.set(0, 0.06, -0.68);
          g.add(rearRing);

          // Tapered tail stinger
          const stinger = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.62, 10), crimsonGlow);
          stinger.rotation.x = -Math.PI / 2;
          stinger.position.set(0, -0.02, -1.25);
          g.add(stinger);

          // Menacing front optic visor + antennae
          const visor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.14, 0.22), amberGlow);
          visor.position.set(0, 0.08, 0.72);
          g.add(visor);
          this.registerHitMesh(visor, id, true);

          for (const sx of [-0.24, 0.24]) {
            const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.036, 0.58, 8), cyanGlow);
            ant.position.set(sx * 1.15, 0.34, 0.74);
            ant.rotation.x = 0.72;
            ant.rotation.z = sx * -0.5;
            g.add(ant);

            // Twin under-wing thruster pods
            const podGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.52, 10);
            podGeo.rotateX(Math.PI / 2);
            const pod = new THREE.Mesh(podGeo, darkMat);
            pod.position.set(sx * 1.85, -0.14, -0.12);
            g.add(pod);
            const thrust = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), cyanGlow);
            thrust.position.set(sx * 1.85, -0.14, -0.39);
            g.add(thrust);
          }
        }

        // Sleek swept energy blade wings
        const wingMat = new THREE.MeshBasicMaterial({
          color: 0xff003c,
          transparent: true,
          opacity: 0.62,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        for (const side of [-1, 1]) {
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.42, 0.18, 0.02);

          const wShape = new THREE.Shape();
          wShape.moveTo(0, 0.2);
          wShape.quadraticCurveTo(side * 0.65, 0.45, side * 1.28, -0.05);
          wShape.lineTo(side * 0.88, -0.26);
          wShape.quadraticCurveTo(side * 0.4, -0.18, 0, -0.2);
          wShape.closePath();

          const blade = new THREE.Mesh(new THREE.ShapeGeometry(wShape), wingMat);
          blade.rotation.x = -Math.PI / 2;
          pivot.add(blade);

          const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.036, 1.25, 8), crimsonGlow);
          spar.rotation.z = side * -Math.PI / 2;
          spar.position.set(side * 0.62, 0.01, -0.04);
          pivot.add(spar);

          g.add(pivot);
          wings.push(pivot);
        }
      }

      // Spawn desert flying Wyvern much closer & lower so players clearly see & shoot it before it latches!
      const isWyv = isDesert && Boolean(wyvRoot);
      const startPos = isWyv
        ? new THREE.Vector3((Math.random() - 0.5) * 9, 2.0 + Math.random() * 2.2, -26 - Math.random() * 10)
        : new THREE.Vector3((Math.random() - 0.5) * 11, 2.5 + Math.random() * 5, -48 - Math.random() * 20);
      g.position.copy(startPos);
      this.scene.add(g);

      this.enemies.push({
        id,
        kind: 'byte-swarm',
        group: g,
        hp: 2,
        maxHp: 2,
        scoreValue: isJungle ? 170 : 150,
        age: Math.random() * 3,
        latched: false,
        latchOffset: new THREE.Vector3((Math.random() - 0.5) * 2.2, 1.7 + Math.random() * 1.1, -3.6 - Math.random() * 0.45),
        attackTimer: 1.6,
        basePos: startPos.clone(),
        flankSide: Math.random() < 0.5 ? -1 : 1,
        hitFlash: 0,
        wings,
        bioVariant: arcId === 'cybercity' ? 'none' : arcId,
        mixer,
        wyvRoot,
        wyvPelvis,
      });
    }
  }

  public spawnVoltSpider(arcId: ArcId = 'cybercity'): void {
    const isJungle = arcId === 'jungle';
    const isDesert = arcId === 'desert';
    const isGlacier = arcId === 'glacier';
    const id = nextEntityId++;
    const g = new THREE.Group();
    const legs: THREE.Object3D[] = [];
    let coreRing: THREE.Object3D | undefined;

    let mixer: THREE.AnimationMixer | undefined;
    let wyvRoot: THREE.Object3D | undefined;
    let wyvPelvis: THREE.Object3D | undefined;
    let eagleFeathers: EagleFeatherInstanceData[] | undefined;
    const useMonsterEagle = isDesert && this.desertMonsterEagleTemplate !== null;
    if (isDesert && (this.desertMonsterEagleTemplate || this.desertOwlTemplate)) {
      // === ARC 3 SECOND FLYING ENEMY: MONSTER DESERT EAGLE (falls back to desert_owl.glb until GLB is placed) ===
      const bird = (useMonsterEagle ? this.desertMonsterEagleTemplate! : this.desertOwlTemplate!).clone(true);
      if (useMonsterEagle) {
        // Leaner, sleeker silhouette while keeping fierce broad wingspan
        bird.scale.set(0.84, 0.8, 0.72);
      } else {
        bird.scale.setScalar(1.1);
      }
      const wingL = new THREE.Group();
      const wingR = new THREE.Group();
      wingL.position.set(-0.46, 0.16, 0.0);
      wingR.position.set(0.46, 0.16, 0.0);
      const toMoveL: THREE.Object3D[] = [];
      const toMoveR: THREE.Object3D[] = [];
      bird.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          const lower = o.name.toLowerCase();
          o.castShadow = true;
          o.receiveShadow = true;
          if (useMonsterEagle && o.material instanceof THREE.MeshStandardMaterial) {
            o.material = o.material.clone();
            if (lower.includes('eye')) {
              o.material.emissiveIntensity = 1.6;
            } else if (lower.includes('horn') || lower.includes('beak') || lower.includes('claw') || lower.includes('spur')) {
              o.material.envMapIntensity = 1.05;
            } else {
              // Preserve matte feather roughness (0.85-0.92) in desert sunlight
              o.material.envMapIntensity = 0.65;
            }
          }
          this.registerHitMesh(o, id, lower.includes('eye') || lower.includes('beak') || lower.includes('head'));
          if (lower.includes('wing') || lower.includes('feather') || lower.includes('primary') || lower.includes('covert')) {
            if (lower.includes('_-1')) toMoveL.push(o);
            else if (lower.includes('_1')) toMoveR.push(o);
          }
        }
      });
      for (const m of toMoveL) {
        m.position.x += 0.46;
        wingL.add(m);
      }
      for (const m of toMoveR) {
        m.position.x -= 0.46;
        wingR.add(m);
      }
      bird.add(wingL, wingR);
      if (useMonsterEagle) {
        // Photorealistic 6-stage Sahara Eagle pipeline: instanced feathers, PBR, localized glossy eye/beak reflection & SSS backlight!
        eagleFeathers = enhanceDesertEagle(bird, wingL, wingR, id * 97 + 13);
      }
      legs.push(wingL, wingR);
      g.add(bird);
    } else if (isDesert) {
      // === ARC 3: SOLAR-SCARAB (Burnished Gold Beetle with Sun-Disk Weakpoint) ===
      const goldMat = new THREE.MeshStandardMaterial({ color: 0x92400e, metalness: 0.85, roughness: 0.24 });
      const sunMat = new THREE.MeshBasicMaterial({ color: 0xff6b00 });
      const shell = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 10), goldMat);
      shell.scale.set(1.2, 0.68, 1.35);
      g.add(shell);
      this.registerHitMesh(shell, id, false);
      const sunCore = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 10), sunMat);
      sunCore.position.set(0, 0.72, 0);
      g.add(sunCore);
      this.registerHitMesh(sunCore, id, true);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 6, 18), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
      halo.position.set(0, 0.72, 0);
      halo.rotation.x = Math.PI / 2;
      g.add(halo);
      coreRing = halo;
    } else if (isGlacier) {
      // === ARC 4: ICE-GOLEM (Crystalline Ice Brute with Cryo Heart Weakpoint) ===
      const iceMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0c4a6e, emissiveIntensity: 0.35, metalness: 0.7, roughness: 0.16 });
      const heartMat = new THREE.MeshBasicMaterial({ color: 0xc4b5fd });
      const torso = new THREE.Mesh(new THREE.OctahedronGeometry(1.2, 0), iceMat);
      torso.scale.set(1.25, 1.15, 0.95);
      g.add(torso);
      this.registerHitMesh(torso, id, false);
      const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.64, 1), heartMat);
      heart.position.set(0, 0.15, 0.95);
      g.add(heart);
      this.registerHitMesh(heart, id, true);
      coreRing = heart;
      for (const side of [-1, 1]) {
        const fist = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.95, 0.75), iceMat);
        fist.position.set(side * 1.45, -0.1, 0.35);
        g.add(fist);
        legs.push(fist);
      }
    } else if (isJungle) {
      // === ARC 2: SPORE-FROG (Giant Leaping Poison Frog with Glowing Throat Sac Weakpoint) ===
      const frogMat = new THREE.MeshStandardMaterial({ color: 0x154734, metalness: 0.45, roughness: 0.42 });
      const spotMat = new THREE.MeshBasicMaterial({ color: 0x4ade80 });
      const sacMat = new THREE.MeshBasicMaterial({ color: 0xe879f9 });

      const body = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 10), frogMat);
      body.scale.set(1.15, 0.78, 1.3);
      g.add(body);
      this.registerHitMesh(body, id, false);

      // Glowing bulging throat sac (weakpoint!)
      const sac = new THREE.Mesh(new THREE.SphereGeometry(0.68, 10, 10), sacMat);
      sac.position.set(0, -0.22, 1.02);
      g.add(sac);
      this.registerHitMesh(sac, id, true);
      coreRing = sac;

      // Eyes on top
      for (const sx of [-0.55, 0.55]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), spotMat);
        eye.position.set(sx, 0.58, 0.72);
        g.add(eye);
        this.registerHitMesh(eye, id, true);
      }

      // Strong rear crouching legs
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.95, -0.25, -0.45);
        const thigh = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.15, 0.85), frogMat);
        thigh.position.set(side * 0.3, 0.1, 0);
        thigh.rotation.x = 0.5;
        pivot.add(thigh);
        g.add(pivot);
        legs.push(pivot);
      }
    } else {
      // === ARC 1 (CYBERCITY): ARMORED CYBER-ARACHNID ===
      const chassisMat = new THREE.MeshStandardMaterial({
        color: 0x151b32,
        metalness: 0.9,
        roughness: 0.18,
        envMapIntensity: 1.4,
      });
      const darkArmor = new THREE.MeshStandardMaterial({
        color: 0x0a0e1d,
        metalness: 0.94,
        roughness: 0.28,
      });
      const trimMat = new THREE.MeshBasicMaterial({ color: 0x00f3ff });
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xb026ff });
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xdf80ff });

      if (this.spiderTemplate) {
        const model = this.spiderTemplate.clone(true);
        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const matName = (obj.material as THREE.MeshStandardMaterial)?.name || '';
            const isWeak = matName === 'SpiderCore';
            this.registerHitMesh(obj, id, isWeak);
          }
        });
        g.add(model);
      } else {
        // Sculpted armored carapace dome (procedural fallback)
        const torso = new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 14), chassisMat);
        torso.scale.set(1.2, 0.68, 1.32);
        g.add(torso);
        this.registerHitMesh(torso, id, false);

        // Overlapping dorsal shoulder collar
        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.14, 10, 20), darkArmor);
        collar.rotation.x = Math.PI / 2;
        collar.position.set(0, 0.24, 0.05);
        g.add(collar);

        // Rear twin plasma capacitor pods
        for (const sx of [-0.56, 0.56]) {
          const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.72, 12), darkArmor);
          cap.rotation.x = Math.PI / 2 + 0.2;
          cap.position.set(sx, 0.26, -0.88);
          g.add(cap);
          const capGlow = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), trimMat);
          capGlow.position.set(sx, 0.32, -1.24);
          g.add(capGlow);
        }

        // Triple-optic menacing cyber visor cluster
        const eyePositions: [number, number, number, number][] = [
          [0, 0.08, 1.18, 0.22],
          [-0.36, 0.14, 1.08, 0.13],
          [0.36, 0.14, 1.08, 0.13],
        ];
        for (const [ex, ey, ez, er] of eyePositions) {
          const eye = new THREE.Mesh(new THREE.SphereGeometry(er, 12, 10), trimMat);
          eye.scale.set(1.15, 0.78, 0.85);
          eye.position.set(ex, ey, ez);
          g.add(eye);
          this.registerHitMesh(eye, id, false);
        }

        // Glowing reactor core weakpoint
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 2), coreMat);
        core.position.set(0, 0.78, -0.15);
        g.add(core);
        this.registerHitMesh(core, id, true);
      }

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.94, 0.068, 10, 28), ringMat);
      ring.position.set(0, 0.78, -0.15);
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
      coreRing = ring;

      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.045, 8, 24), trimMat);
      innerRing.position.set(0, 0.78, -0.15);
      innerRing.rotation.y = Math.PI / 3;
      g.add(innerRing);

      // 4 pairs of articulated smooth cyber-legs
      for (let i = 0; i < 4; i++) {
        const zOff = -0.68 + i * 0.45;
        for (const side of [-1, 1]) {
          const pivot = new THREE.Group();
          pivot.position.set(side * 0.82, 0.04, zOff);

          const hip = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), darkArmor);
          pivot.add(hip);

          const upperLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.125, 1.12, 12), chassisMat);
          upperLeg.position.set(side * 0.5, 0.22, 0);
          upperLeg.rotation.z = side * -1.16;
          pivot.add(upperLeg);
          this.registerHitMesh(upperLeg, id, false);

          const knee = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), trimMat);
          knee.position.set(side * 0.98, 0.42, 0);
          pivot.add(knee);

          const lowerLeg = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.38, 10), trimMat);
          lowerLeg.position.set(side * 1.12, -0.24, 0);
          lowerLeg.rotation.z = side * 0.22 + Math.PI;
          pivot.add(lowerLeg);

          g.add(pivot);
          legs.push(pivot);
        }
      }
    }

    const startPos = new THREE.Vector3((Math.random() - 0.5) * 8, 6 + Math.random() * 3, -36 - Math.random() * 10);
    g.position.copy(startPos);
    this.scene.add(g);

    this.enemies.push({
      id,
      kind: 'volt-spider',
      eagleFeathers,
      group: g,
      hp: isJungle ? 9 : 8,
      maxHp: isJungle ? 9 : 8,
      scoreValue: isJungle ? 500 : 450,
      age: 0,
      latched: false,
      latchOffset: new THREE.Vector3(),
      attackTimer: isJungle ? 2.4 : 2.2,
      basePos: startPos.clone(),
      flankSide: Math.random() < 0.5 ? -1 : 1,
      hitFlash: 0,
      legs,
      coreRing,
      bioVariant: arcId === 'cybercity' ? 'none' : arcId,
      mixer,
      wyvRoot,
      wyvPelvis,
    });
  }

  public spawnMantisRipper(side: -1 | 1 = Math.random() < 0.5 ? -1 : 1, arcId: ArcId = 'cybercity'): void {
    const isJungle = arcId === 'jungle';
    const isDesert = arcId === 'desert';
    const isGlacier = arcId === 'glacier';
    const id = nextEntityId++;
    const g = new THREE.Group();
    const arms: THREE.Object3D[] = [];

    let mixer: THREE.AnimationMixer | undefined;
    let isAgnaktor = false;
    if (isDesert && this.desertMeerkatTemplate) {
      // === ARC 3: AGNAKTOR SAND-LEVIATHAN (node 0 already scales raw mesh to 15.05 units -> 0.30 = ~4.5 units!) ===
      isAgnaktor = true;
      const agn = cloneSkinned(this.desertMeerkatTemplate) as THREE.Group;
      agn.scale.setScalar(0.62);
      agn.position.set(0, 0.0, 0);
      // Rotate -90 deg (verified right facing) & force opaque depthWrite so alphaMode BLEND never hides the head!
      agn.rotation.y = -Math.PI / 2;
      agn.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.frustumCulled = false;
          o.castShadow = true;
          o.receiveShadow = true;
          if (o.material instanceof THREE.MeshStandardMaterial) {
            o.material.transparent = false;
            o.material.depthWrite = true;
            o.material.envMapIntensity = 1.25;
            o.material.side = THREE.DoubleSide;
            o.material.needsUpdate = true;
          }
        }
      });
      if (this.desertAgnaktorAnims.length > 0) {
        mixer = new THREE.AnimationMixer(agn);
        const clip = this.desertAgnaktorAnims[0];
        const act = mixer.clipAction(clip);
        act.play();
      }
      g.add(agn);
      const agnHit = new THREE.Mesh(
        new THREE.SphereGeometry(2.1, 10, 10),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
      );
      g.add(agnHit);
      this.registerHitMesh(agnHit, id, false);
    } else if (isDesert) {
      // === ARC 3: MIRAGE-JACKAL (Sleek Brass/Sandstone Flank Hunter with Heat Blades) ===
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x78350f, metalness: 0.75, roughness: 0.3 });
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 2.35), bodyMat);
      g.add(body);
      this.registerHitMesh(body, id, false);
      const visor = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.1, 4), glowMat);
      visor.rotation.x = Math.PI / 2;
      visor.position.set(0, 0.55, 1.25);
      g.add(visor);
      this.registerHitMesh(visor, id, true);
      for (const s of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(s * 0.78, 0.15, 0.75);
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 2.2), new THREE.MeshBasicMaterial({ color: 0xff6b00 }));
        blade.position.set(s * 0.15, 0, 1.1);
        pivot.add(blade);
        const node = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), glowMat);
        pivot.add(node);
        this.registerHitMesh(node, id, true);
        g.add(pivot);
        arms.push(pivot);
      }
    } else if (isGlacier) {
      // === ARC 4: CRYO-WOLF (Arctic Mechanical Wolf with Crystal Claws) ===
      const furMat = new THREE.MeshStandardMaterial({ color: 0x244c73, metalness: 0.7, roughness: 0.22 });
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0x67e8f9 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.15, 2.4), furMat);
      g.add(body);
      this.registerHitMesh(body, id, false);
      const snout = new THREE.Mesh(new THREE.ConeGeometry(0.52, 1.25, 5), eyeMat);
      snout.rotation.x = Math.PI / 2;
      snout.position.set(0, 0.58, 1.3);
      g.add(snout);
      this.registerHitMesh(snout, id, true);
      for (const s of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(s * 0.8, 0.2, 0.85);
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.22, 2.1, 4), new THREE.MeshBasicMaterial({ color: 0xc4b5fd }));
        claw.rotation.x = Math.PI / 2;
        claw.position.set(s * 0.12, -0.1, 1.05);
        pivot.add(claw);
        this.registerHitMesh(claw, id, true);
        g.add(pivot);
        arms.push(pivot);
      }
    } else if (isJungle) {
      // === ARC 2: VINE-STALKER (Armored Jungle Predator with Whipping Thorny Tendrils) ===
      const barkMat = new THREE.MeshStandardMaterial({ color: 0x263820, metalness: 0.4, roughness: 0.72 });
      const thornMat = new THREE.MeshBasicMaterial({ color: 0x84cc16 });
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.85, 2.2, 7), barkMat);
      body.rotation.x = Math.PI / 2.2;
      g.add(body);
      this.registerHitMesh(body, id, false);

      const head = new THREE.Mesh(new THREE.DodecahedronGeometry(0.58, 0), eyeMat);
      head.position.set(0, 0.55, 1.05);
      g.add(head);
      this.registerHitMesh(head, id, true);

      for (const s of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(s * 0.78, 0.25, 0.65);
        const node = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), eyeMat);
        pivot.add(node);
        this.registerHitMesh(node, id, true);
        const whip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 2.5), thornMat);
        whip.position.set(s * 0.2, -0.05, 1.35);
        pivot.add(whip);
        g.add(pivot);
        arms.push(pivot);
      }
    } else {
      // === ARC 1 (CYBERCITY): CYBER-ASSASSIN MANTIS ===
      const armorMat = new THREE.MeshStandardMaterial({
        color: 0x0e2922,
        metalness: 0.9,
        roughness: 0.18,
        envMapIntensity: 1.4,
      });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x071512, metalness: 0.94, roughness: 0.28 });
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff003c });
      const jointMat = new THREE.MeshBasicMaterial({ color: 0xffbe0b });
      const bladeMat = new THREE.MeshBasicMaterial({ color: 0x00ff88 });
      const bladeEdgeMat = new THREE.MeshBasicMaterial({
        color: 0xa7f3d0,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });

      if (this.mantisTemplate) {
        const model = this.mantisTemplate.clone(true);
        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            const matName = (obj.material as THREE.MeshStandardMaterial)?.name || '';
            const isWeak = matName === 'MantisEye' || matName === 'MantisCore';
            this.registerHitMesh(obj, id, isWeak);
          }
        });
        g.add(model);
      } else {
        // Sculpted armored torso (procedural fallback)
        const bodyGeo = new THREE.CylinderGeometry(0.55, 0.68, 1.9, 14);
        const body = new THREE.Mesh(bodyGeo, armorMat);
        body.scale.set(1.05, 1.0, 1.25);
        body.rotation.x = 0.22;
        g.add(body);
        this.registerHitMesh(body, id, false);

        // Chest reactor stripe
        const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), bladeMat);
        chestCore.position.set(0, 0.22, 0.72);
        g.add(chestCore);

        // Layered tapered abdomen tail segments
        for (let t = 0; t < 3; t++) {
          const seg = new THREE.Mesh(
            new THREE.CylinderGeometry(0.48 - t * 0.1, 0.54 - t * 0.1, 0.75, 12),
            t % 2 === 0 ? armorMat : darkMat
          );
          seg.rotation.x = -0.95 - t * 0.15;
          seg.position.set(0, 0.15 + t * 0.22, -0.82 - t * 0.55);
          g.add(seg);
        }

        // Sleek cyber-hunter triangular head (weakpoint!)
        const head = new THREE.Mesh(new THREE.ConeGeometry(0.56, 1.05, 6), darkMat);
        head.rotation.x = Math.PI * 0.58;
        head.scale.set(1.25, 1.0, 0.65);
        head.position.set(0, 1.16, 0.72);
        g.add(head);
        this.registerHitMesh(head, id, true);

        for (const s of [-1, 1]) {
          const eye = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.16), eyeMat);
          eye.position.set(s * 0.26, 1.18, 1.02);
          eye.rotation.z = s * -0.25;
          g.add(eye);
          this.registerHitMesh(eye, id, true);

          const crest = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.95, 8), bladeMat);
          crest.position.set(s * 0.24, 1.56, 0.34);
          crest.rotation.x = -0.78;
          crest.rotation.z = s * -0.22;
          g.add(crest);
        }
      }

      // Curved plasma scythe arms
      const scytheShape = new THREE.Shape();
      scytheShape.moveTo(0, -0.18);
      scytheShape.quadraticCurveTo(1.35, -0.35, 2.55, 0.35);
      scytheShape.quadraticCurveTo(1.75, 0.38, 0.95, 0.22);
      scytheShape.lineTo(0, 0.16);
      scytheShape.closePath();

      const scytheGeo = new THREE.ExtrudeGeometry(scytheShape, {
        depth: 0.08,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.025,
        bevelSegments: 2,
        curveSegments: 14,
      });
      scytheGeo.rotateY(-Math.PI / 2);

      for (const s of [-1, 1]) {
        const armPivot = new THREE.Group();
        armPivot.position.set(s * 0.88, 0.45, 0.62);

        const joint = new THREE.Mesh(new THREE.SphereGeometry(0.36, 16, 12), jointMat);
        armPivot.add(joint);
        this.registerHitMesh(joint, id, true);

        const collar = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.05, 8, 16), darkMat);
        collar.rotation.y = Math.PI / 2;
        armPivot.add(collar);

        const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 1.25, 12), armorMat);
        forearm.rotation.x = Math.PI / 2 + 0.22;
        forearm.position.set(s * 0.12, -0.22, 0.62);
        armPivot.add(forearm);

        const blade = new THREE.Mesh(scytheGeo, bladeMat);
        blade.position.set(s * 0.16, -0.22, 1.12);
        blade.rotation.x = 0.22;
        armPivot.add(blade);
        this.registerHitMesh(blade, id, false);

        const aura = new THREE.Mesh(scytheGeo, bladeEdgeMat);
        aura.scale.set(1.3, 1.15, 1.06);
        aura.position.copy(blade.position);
        aura.rotation.copy(blade.rotation);
        armPivot.add(aura);

        g.add(armPivot);
        arms.push(armPivot);
      }
    }

    const startPos = isAgnaktor
      ? new THREE.Vector3(side * 4.8, -2.8, -54)
      : new THREE.Vector3(side * 4.8, 2.0, -24);
    g.position.copy(startPos);
    this.scene.add(g);

    this.enemies.push({
      id,
      kind: 'mantis-ripper',
      group: g,
      hp: 10,
      maxHp: 10,
      scoreValue: isJungle ? 700 : 650,
      age: 0,
      latched: false,
      latchOffset: new THREE.Vector3(),
      attackTimer: 2.5,
      basePos: startPos.clone(),
      flankSide: side,
      hitFlash: 0,
      arms,
      bioVariant: arcId === 'cybercity' ? 'none' : arcId,
      mixer,
      isAgnaktor,
    });
  }

  public spawnCentipedeTitan(arcId: ArcId = 'cybercity', isTwoPlayer = false): EnemyEntity {
    const id = nextEntityId++;
    const g = new THREE.Group();
    const segments: THREE.Group[] = [];
    const legs: THREE.Object3D[] = [];
    const arms: THREE.Object3D[] = [];

    if (arcId === 'jungle') {
      // === ARC 2: VENOM-BLOOM (Natural Giant Carnivorous Plant — NO Neon!) ===
      const stemMat = new THREE.MeshStandardMaterial({ color: 0x27472a, roughness: 0.85 });
      const petalMat = new THREE.MeshStandardMaterial({
        color: 0x6e233b,
        roughness: 0.72,
      });
      const coreMat = new THREE.MeshStandardMaterial({ color: 0xe3b229, emissive: 0x5c4200, emissiveIntensity: 0.3, roughness: 0.5 });
      const vineMat = new THREE.MeshStandardMaterial({ color: 0x2f5e32, roughness: 0.88 });

      // Central bulbous base
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(2.1, 12, 12), stemMat);
      bulb.position.set(0, -0.3, -0.5);
      g.add(bulb);
      this.registerHitMesh(bulb, id, false);

      // Pulsing golden nectar weakpoint core (exposed during BLOOM phase!)
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.45, 1), coreMat);
      core.position.set(0, 0, 1.0);
      g.add(core);
      this.registerHitMesh(core, id, true);

      // 6 Articulated Outer Petals that FOLD CLOSED to shield core & OPEN WIDE to expose weakpoint!
      const petals: THREE.Object3D[] = [];
      for (let p = 0; p < 6; p++) {
        const ang = (p / 6) * Math.PI * 2;
        const holder = new THREE.Group();
        holder.rotation.z = ang;
        const hinge = new THREE.Group();
        hinge.position.set(0, 1.6, 0.3);
        const blade = new THREE.Mesh(new THREE.ConeGeometry(1.45, 4.2, 4), petalMat);
        blade.scale.set(1.1, 1.0, 0.35);
        blade.position.set(0, 2.0, 0);
        hinge.add(blade);
        this.registerHitMesh(blade, id, false);
        holder.add(hinge);
        g.add(holder);
        petals.push(hinge);
      }

      // 3 Thrashing thorny vine tentacles
      for (let t = 0; t < 3; t++) {
        const pivot = new THREE.Group();
        pivot.position.set((t - 1) * 2.8, -1.6, 0.4);
        const vine = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 3.6), vineMat);
        vine.position.set(0, 0, 1.6);
        pivot.add(vine);
        g.add(pivot);
        arms.push(pivot);
      }

      const startPos = new THREE.Vector3(0, 3.9, -24);
      g.position.copy(startPos);
      this.scene.add(g);

      const bloomBoss: EnemyEntity = {
        id,
        kind: 'centipede-titan',
        bossStyle: 'venom-bloom',
        group: g,
        hp: 150,
        maxHp: 150,
        scoreValue: 5500,
        age: 0,
        latched: false,
        latchOffset: new THREE.Vector3(),
        attackTimer: 2.2,
        basePos: startPos.clone(),
        flankSide: 1,
        hitFlash: 0,
        petals,
        arms,
        petalOpen: 0,
        phaseTimer: 3.2,
      };
      this.enemies.push(bloomBoss);
      return bloomBoss;
    } else if (arcId === 'desert') {
      // === ARC 3 BOSS: DIABLOS DESERT WYVERN (Rigged animated Diabolos.glb + AnimationMixer) ===
      let mixer: THREE.AnimationMixer | undefined = undefined;
      let wyvernActions: THREE.AnimationAction[] | undefined = undefined;
      let wyvernActiveClip: number | undefined = undefined;
      if (this.desertScorpionTemplate) {
        const model = cloneSkinned(this.desertScorpionTemplate) as THREE.Group;
        // IBM scale=100 cancels bone000 scale=0.01 -> raw mesh ~3.46m tall -> scale 3.0 = ~10.4m imposing boss
        const scale = 3.0;
        model.scale.setScalar(scale);
        model.position.set(0, -2.9, 0);

        model.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            obj.frustumCulled = false;
            const origMat = obj.material as THREE.MeshStandardMaterial | undefined;
            if (origMat) {
              const mat = origMat.clone();
              mat.side = THREE.DoubleSide;
              mat.envMapIntensity = 1.25;
              mat.needsUpdate = true;
              obj.material = mat;
            }
          }
        });
        g.add(model);

        // Root-level invisible hitProxy so raycasts match the animated SkinnedMesh reliably
        const hitProxy = new THREE.Mesh(
          new THREE.SphereGeometry(4.2, 10, 10),
          new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
        );
        hitProxy.position.set(0, 0.8, 0);
        g.add(hitProxy);
        this.registerHitMesh(hitProxy, id, false);

        if (this.desertWyvernAnims.length > 0) {
          mixer = new THREE.AnimationMixer(model);
          wyvernActions = this.desertWyvernAnims.map((clip) => {
            const act = mixer!.clipAction(clip);
            act.setLoop(THREE.LoopRepeat, Infinity);
            return act;
          });
          wyvernActiveClip = 0;
          wyvernActions[0].play();
          mixer.update(0.016);
        }
      } else {
        const armorMat = new THREE.MeshStandardMaterial({ color: 0x6b3e1e, roughness: 0.68, metalness: 0.22 });
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xb8762d, roughness: 0.55 });
        const laserMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, emissive: 0x4a1600, emissiveIntensity: 0.28, roughness: 0.4 });

        const carapace = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.65, 3.8), armorMat);
        g.add(carapace);
        this.registerHitMesh(carapace, id, false);

        const core = new THREE.Mesh(new THREE.SphereGeometry(1.15, 10, 10), goldMat);
        core.position.set(0, 0.1, 1.9);
        g.add(core);
        this.registerHitMesh(core, id, true);

        // Twin massive pincer claws
        for (const s of [-1, 1]) {
          const pivot = new THREE.Group();
          pivot.position.set(s * 2.6, 0.1, 1.3);
          const claw = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.95, 2.9), armorMat);
          claw.position.set(s * 0.35, 0, 1.2);
          pivot.add(claw);
          const tip = new THREE.Mesh(new THREE.ConeGeometry(0.68, 2.0, 5), goldMat);
          tip.rotation.x = Math.PI / 2;
          tip.position.set(s * 0.2, 0, 3.0);
          pivot.add(tip);
          this.registerHitMesh(tip, id, true);
          g.add(pivot);
          arms.push(pivot);
        }

        // Arched laser stinger tail (high weakpoint during charge!)
        const tailPivot = new THREE.Group();
        tailPivot.position.set(0, 0.9, -1.6);
        for (let i = 0; i < 5; i++) {
          const t = i / 4;
          const seg = new THREE.Mesh(new THREE.SphereGeometry(0.92 - t * 0.18, 8, 8), armorMat);
          seg.position.set(0, Math.sin(t * Math.PI * 0.85) * 3.8, -t * 1.4);
          tailPivot.add(seg);
          this.registerHitMesh(seg, id, i >= 3);
        }
        const stinger = new THREE.Mesh(new THREE.ConeGeometry(0.55, 2.5, 6), laserMat);
        stinger.rotation.x = Math.PI * 0.72;
        stinger.position.set(0, 3.6, 0.8);
        tailPivot.add(stinger);
        this.registerHitMesh(stinger, id, true);
        g.add(tailPivot);
        legs.push(tailPivot);
      }

      // Phase 2: Shootable Solar Energy Orb (Sparky-style charge for Dune-Scorpion)
      const orbGroup = new THREE.Group();
      const orbCore = new THREE.Mesh(
        new THREE.SphereGeometry(2.0, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0x3b1704 })
      );
      orbCore.userData = { enemyId: id, isWeakPoint: true, isOrb: true };
      orbGroup.add(orbCore);
      this.hitMeshes.push(orbCore);
      const orbShell = new THREE.Mesh(
        new THREE.SphereGeometry(2.55, 14, 14),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, wireframe: true, transparent: true, opacity: 0.8 })
      );
      orbShell.userData = { enemyId: id, isWeakPoint: true, isOrb: true };
      orbGroup.add(orbShell);
      this.hitMeshes.push(orbShell);
      const orbRing = new THREE.Mesh(
        new THREE.TorusGeometry(3.05, 0.16, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xff6b00 })
      );
      orbRing.userData = { enemyId: id, isWeakPoint: true, isOrb: true };
      orbGroup.add(orbRing);
      this.hitMeshes.push(orbRing);
      orbGroup.position.set(0, 0.4, 3.6);
      orbGroup.scale.setScalar(0.01);
      orbGroup.visible = false;
      g.add(orbGroup);

      // 3 Sequential Solar/Sparky Charge Coils around Dune-Scorpion's torso/tail
      const sparkyCoils: THREE.Mesh[] = [];
      for (let c = 0; c < 3; c++) {
        const coil = new THREE.Mesh(
          new THREE.TorusGeometry(2.1 - c * 0.15, 0.22, 8, 22),
          new THREE.MeshBasicMaterial({ color: 0x452612 })
        );
        coil.position.set(0, 0.6 + c * 0.35, 1.8 - c * 1.9);
        coil.visible = false;
        g.add(coil);
        sparkyCoils.push(coil);
      }

      const startPos = new THREE.Vector3(0, 3.2, -23);
      g.position.copy(startPos);
      this.scene.add(g);

      const maxHp = isTwoPlayer ? 420 : 280;
      const scorpBoss: EnemyEntity = {
        id,
        kind: 'centipede-titan',
        bossStyle: 'dune-scorpion',
        mixer,
        wyvernActions,
        wyvernActiveClip,
        group: g,
        hp: maxHp,
        maxHp,
        scoreValue: 8000,
        age: 0,
        latched: false,
        latchOffset: new THREE.Vector3(),
        attackTimer: 2.3,
        basePos: startPos.clone(),
        flankSide: 1,
        hitFlash: 0,
        arms,
        legs,
        bossPhase: 1,
        isTwoPlayer,
        orbActive: false,
        orbMesh: orbGroup,
        sparkyCoils,
        sparkyStage: 0,
        orbHp: isTwoPlayer ? 28 : 16,
        orbMaxHp: isTwoPlayer ? 28 : 16,
        orbTimer: 0,
        orbMaxTimer: 6.5,
        orbCooldown: 1.6,
        blackoutCooldown: 0.9,
        petalOpen: 0,
        phaseTimer: 3.4,
      };
      this.enemies.push(scorpBoss);
      return scorpBoss;
    } else if (arcId === 'glacier') {
      // === ARC 4 BOSS: FROST-OWL (Natural Arctic Snowy Owl — NO Neon!) ===
      const featherMat = new THREE.MeshStandardMaterial({
        color: 0xd9e6f2,
        roughness: 0.78,
        metalness: 0.08,
      });
      const crystalMat = new THREE.MeshStandardMaterial({ color: 0x6fa8cc, roughness: 0.35, metalness: 0.22 });
      const eyeMat = new THREE.MeshStandardMaterial({ color: 0xd97706, emissive: 0x5c3000, emissiveIntensity: 0.3, roughness: 0.3 });

      const torso = new THREE.Mesh(new THREE.SphereGeometry(1.9, 10, 10), featherMat);
      torso.scale.set(1.15, 1.35, 1.0);
      g.add(torso);
      this.registerHitMesh(torso, id, false);

      // Glowing diamond Cryo Core on chest
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), crystalMat);
      core.position.set(0, 0.1, 1.75);
      g.add(core);
      this.registerHitMesh(core, id, true);

      // Owl head & glowing eyes
      const head = new THREE.Mesh(new THREE.SphereGeometry(1.15, 10, 10), featherMat);
      head.position.set(0, 2.2, 0.65);
      g.add(head);
      for (const s of [-0.45, 0.45]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), eyeMat);
        eye.position.set(s, 2.35, 1.65);
        g.add(eye);
        this.registerHitMesh(eye, id, true);
      }

      // Colossal articulated crystal wings
      const wings: THREE.Object3D[] = [];
      for (const s of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(s * 1.65, 0.85, 0);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.35, 2.4), featherMat);
        wing.position.set(s * 2.9, 0, 0);
        pivot.add(wing);
        this.registerHitMesh(wing, id, false);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.8, 4), crystalMat);
        tip.rotation.z = s * -Math.PI / 2;
        tip.position.set(s * 6.2, 0, 0);
        pivot.add(tip);
        g.add(pivot);
        wings.push(pivot);
      }

      const startPos = new THREE.Vector3(0, 6.2, -26);
      g.position.copy(startPos);
      this.scene.add(g);

      const owlBoss: EnemyEntity = {
        id,
        kind: 'centipede-titan',
        bossStyle: 'frost-owl',
        group: g,
        hp: 175,
        maxHp: 175,
        scoreValue: 6500,
        age: 0,
        latched: false,
        latchOffset: new THREE.Vector3(),
        attackTimer: 2.0,
        basePos: startPos.clone(),
        flankSide: 1,
        hitFlash: 0,
        wings,
        petalOpen: 0, // 0 = soaring hover, 1 = high-speed dive swoop!
        phaseTimer: 3.6,
      };
      this.enemies.push(owlBoss);
      return owlBoss;
    } else {
      // === ARC 1 BOSS: CENTIPEDE TITAN (CYBER-MECHANICAL LEVIATHAN) ===
      const armorMat = new THREE.MeshStandardMaterial({
        color: 0x1e0b15,
        metalness: 0.92,
        roughness: 0.18,
        envMapIntensity: 1.5,
      });
      const darkPlateMat = new THREE.MeshStandardMaterial({
        color: 0x0d040c,
        metalness: 0.95,
        roughness: 0.28,
      });
      const coreMat = new THREE.MeshBasicMaterial({ color: 0xff003c });
      const spineMat = new THREE.MeshBasicMaterial({ color: 0xff6b00 });
      const mandiblesMat = new THREE.MeshBasicMaterial({ color: 0xffbe0b });
      const cyanTrim = new THREE.MeshBasicMaterial({ color: 0x00f3ff });

      // Curved pincer mandible geometry for the boss head
      const mandShape = new THREE.Shape();
      mandShape.moveTo(0, 0);
      mandShape.quadraticCurveTo(0.95, 1.35, 0.2, 2.85);
      mandShape.quadraticCurveTo(0.32, 1.45, -0.35, 0.25);
      mandShape.closePath();
      const mandGeo = new THREE.ExtrudeGeometry(mandShape, {
        depth: 0.26,
        bevelEnabled: true,
        bevelThickness: 0.08,
        bevelSize: 0.06,
        bevelSegments: 3,
        curveSegments: 14,
      });
      mandGeo.rotateX(Math.PI / 2);

      const numSegs = 8;
      for (let i = 0; i < numSegs; i++) {
        const seg = new THREE.Group();
        const radius = i === 0 ? 2.1 : 1.62 - i * 0.08;

        const useGlbHead = i === 0 && this.titanHeadTemplate !== null;
        const useGlbSeg = i > 0 && this.titanSegTemplate !== null;

        if (useGlbHead && this.titanHeadTemplate) {
          const headModel = this.titanHeadTemplate.clone(true);
          headModel.scale.setScalar(1.22);
          headModel.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              const matName = (obj.material as THREE.MeshStandardMaterial)?.name || '';
              const isWeak = matName === 'TaotieVenomGreen' || matName === 'TaotieAmberChitin' || matName === 'TitanCore' || matName === 'TitanMandible';
              this.registerHitMesh(obj, id, isWeak);
            }
          });
          seg.add(headModel);
        } else if (useGlbSeg && this.titanSegTemplate) {
          const segModel = this.titanSegTemplate.clone(true);
          segModel.scale.setScalar(Math.max(0.56, radius * 0.72));
          segModel.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              const matName = (obj.material as THREE.MeshStandardMaterial)?.name || '';
              this.registerHitMesh(obj, id, matName === 'SegCore' || matName === 'TaotieVenomGreen');
            }
          });
          seg.add(segModel);
          // Twin tall curved amber tail pincers (cerci) on the final tail segment
          if (i === numSegs - 1) {
            const tailMat = new THREE.MeshStandardMaterial({ color: 0xc25c24, roughness: 0.4, metalness: 0.18 });
            for (const side of [-1, 1]) {
              const curve = new THREE.CatmullRomCurve3([
                new THREE.Vector3(side * 0.52, 0.15, -0.45),
                new THREE.Vector3(side * 0.82, 0.75, -1.65),
                new THREE.Vector3(side * 0.74, 1.95, -2.55),
                new THREE.Vector3(side * 0.46, 3.05, -2.85),
              ]);
              const cercus = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.14, 7, false), tailMat);
              seg.add(cercus);
            }
          }
        } else {
          // Smooth armored cylindrical hull segment (procedural fallback)
          const shell = new THREE.Mesh(
            new THREE.CylinderGeometry(radius * 0.95, radius, 2.35, 14),
            armorMat
          );
          shell.rotation.x = Math.PI / 2;
          seg.add(shell);
          this.registerHitMesh(shell, id, false);

          for (const rz of [-0.92, 0.92]) {
            const collar = new THREE.Mesh(
              new THREE.TorusGeometry(radius * 0.98, 0.16, 6, 14),
              darkPlateMat
            );
            collar.position.set(0, 0, rz);
            seg.add(collar);
          }

          const spine = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.55, 6), spineMat);
          spine.scale.set(0.75, 1.0, 1.35);
          spine.position.set(0, radius + 0.55, 0);
          spine.rotation.x = -0.28;
          seg.add(spine);

          const core = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.62, 10, 8), coreMat);
          core.position.set(0, -0.18, 0.78);
          seg.add(core);
          this.registerHitMesh(core, id, true);

          if (i === 0) {
            const crown = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.05, 1.35, 12), darkPlateMat);
            crown.rotation.x = Math.PI / 2;
            crown.position.set(0, 0.55, 0.85);
            seg.add(crown);

            const eyeCoords: [number, number, number, number][] = [
              [-0.78, 0.72, 1.56, 0.3],
              [0.78, 0.72, 1.56, 0.3],
              [-1.32, 0.42, 1.32, 0.2],
              [1.32, 0.42, 1.32, 0.2],
              [0, 1.05, 1.62, 0.22],
            ];
            for (const [ex, ey, ez, er] of eyeCoords) {
              const eye = new THREE.Mesh(new THREE.SphereGeometry(er, 12, 10), coreMat);
              eye.position.set(ex, ey, ez);
              seg.add(eye);
              this.registerHitMesh(eye, id, true);
            }

            for (const s of [-1, 1]) {
              const horn = new THREE.Mesh(new THREE.ConeGeometry(0.26, 2.2, 10), spineMat);
              horn.position.set(s * 1.38, 2.15, -0.25);
              horn.rotation.x = -0.72;
              horn.rotation.z = s * -0.42;
              seg.add(horn);

              const mand = new THREE.Mesh(mandGeo, mandiblesMat);
              mand.scale.set(s, 1, 1);
              mand.position.set(s * 1.25, -0.15, 1.25);
              mand.rotation.y = s * 0.2;
              seg.add(mand);
              this.registerHitMesh(mand, id, true);
            }

            const jawGlow = new THREE.Mesh(new THREE.SphereGeometry(0.92, 16, 14), coreMat);
            jawGlow.position.set(0, -0.35, 1.35);
            seg.add(jawGlow);
            this.registerHitMesh(jawGlow, id, true);
          }
        }

        // Twin glowing energy side vents & articulated cyber-legs on every segment
        for (const side of [-1, 1]) {
          const vent = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 1.4), i % 2 === 0 ? coreMat : cyanTrim);
          vent.position.set(side * (radius + 0.04), 0.35, 0);
          seg.add(vent);

          const legGroup = new THREE.Group();
          legGroup.position.set(side * radius, -0.25, 0);

          const femur = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.45, 7), darkPlateMat);
          femur.rotation.z = side * -1.1;
          femur.position.set(side * 0.62, 0.1, 0);
          legGroup.add(femur);

          const knee = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), spineMat);
          knee.position.set(side * 1.24, 0.36, 0);
          legGroup.add(knee);

          const tibia = new THREE.Mesh(new THREE.ConeGeometry(0.14, 1.7, 7), spineMat);
          tibia.position.set(side * 1.48, -0.45, 0);
          tibia.rotation.z = side * 0.24 + Math.PI;
          legGroup.add(tibia);

          seg.add(legGroup);
          legs.push(legGroup);
        }

        seg.position.set(0, 0, -i * 2.55);
        g.add(seg);
        segments.push(seg);
      }
    }

    const startPos = new THREE.Vector3(0, 3.6, -28);
    g.position.copy(startPos);

    // Phase 2: Giant 3D "Bijudama" Dark Energy Orb in front of Centipede Titan jaws
    const orbGroup = new THREE.Group();
    const orbCore = new THREE.Mesh(
      new THREE.SphereGeometry(2.1, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x160322 })
    );
    orbCore.userData = { enemyId: id, isWeakPoint: true, isOrb: true };
    orbGroup.add(orbCore);
    this.hitMeshes.push(orbCore);

    const orbShell = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.25, 1),
      new THREE.MeshBasicMaterial({
        color: 0xff0055,
        wireframe: true,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    orbShell.userData = { enemyId: id, isWeakPoint: true, isOrb: true };
    orbGroup.add(orbShell);
    this.hitMeshes.push(orbShell);

    const orbRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.95, 0.12, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0x2dff6e, blending: THREE.AdditiveBlending })
    );
    orbRing.userData = { enemyId: id, isWeakPoint: true, isOrb: true };
    orbGroup.add(orbRing);
    this.hitMeshes.push(orbRing);

    const orbRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(3.35, 0.09, 8, 32),
      new THREE.MeshBasicMaterial({ color: 0xff0055, blending: THREE.AdditiveBlending })
    );
    orbRing2.rotation.x = Math.PI / 2;
    orbRing2.userData = { enemyId: id, isWeakPoint: true, isOrb: true };
    orbGroup.add(orbRing2);
    this.hitMeshes.push(orbRing2);

    orbGroup.position.set(0, 0.1, 4.4);
    orbGroup.scale.setScalar(0.01);
    orbGroup.visible = false;
    g.add(orbGroup);

    // 3 Sleek Sequential Discharge Arcs (hidden when idle so zero hoops ruin Feral Taotie silhouette!)
    const sparkyCoils: THREE.Mesh[] = [];
    for (let c = 0; c < 3; c++) {
      const coil = new THREE.Mesh(
        new THREE.TorusGeometry(1.78 - c * 0.12, 0.05, 6, 22),
        new THREE.MeshBasicMaterial({
          color: 0x2dff6e,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      coil.position.set(0, 0.25, 2.0 - c * 2.1);
      coil.visible = false;
      g.add(coil);
      sparkyCoils.push(coil);
    }

    // Note: No dynamic PointLights attached to the boss (prevents WebGL shader recompiles & GPU lag on guests!)
    this.scene.add(g);

    // Bar 1 HP (refills to FULL on Bar 2 and Bar 3! Tanky epic boss bars)
    const maxHp = isTwoPlayer ? 420 : 280;
    const boss: EnemyEntity = {
      id,
      kind: 'centipede-titan',
      bossStyle: 'serpent',
      group: g,
      hp: maxHp,
      maxHp,
      scoreValue: 8000,
      age: 0,
      latched: false,
      latchOffset: new THREE.Vector3(),
      attackTimer: 2.4,
      basePos: startPos.clone(),
      flankSide: 1,
      hitFlash: 0,
      segments,
      legs,
      arms,
      bossPhase: 1,
      isTwoPlayer,
      orbActive: false,
      orbMesh: orbGroup,
      sparkyCoils,
      sparkyStage: 0,
      orbHp: isTwoPlayer ? 18 : 11,
      orbMaxHp: isTwoPlayer ? 18 : 11,
      orbTimer: 0,
      orbMaxTimer: 3.6,
      orbCooldown: 1.4,
      blackoutCooldown: 0.9,
    };
    this.enemies.push(boss);
    return boss;
  }

  private spawnProjectile(kind: 'web' | 'missile', origin: THREE.Vector3): void {
    const id = nextEntityId++;
    let obj: THREE.Object3D;

    if (kind === 'web') {
      // Upgraded multi-layer electric plasma web orb (core + dual spinning ion rings + venom spikes)
      const g = new THREE.Group();
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xe6ffff })
      );
      g.add(core);

      const shell = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.46, 0),
        new THREE.MeshBasicMaterial({
          color: 0x00f3ff,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      g.add(shell);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        blending: THREE.AdditiveBlending,
      });
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.055, 8, 20), ringMat);
      g.add(r1);
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.04, 8, 18), ringMat);
      r2.rotation.x = Math.PI / 2;
      r2.rotation.y = Math.PI / 4;
      g.add(r2);

      const spikeGeo = new THREE.ConeGeometry(0.08, 0.46, 6);
      const spikeMat = new THREE.MeshBasicMaterial({ color: 0x7df9ff });
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2;
        const spike = new THREE.Mesh(spikeGeo, spikeMat);
        spike.position.set(Math.cos(ang) * 0.56, Math.sin(ang) * 0.56, 0);
        spike.rotation.z = ang - Math.PI / 2;
        g.add(spike);
      }

      // Generous invisible hit sphere for crisp player shot registration
      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.72, 8, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      g.add(hitMesh);
      this.registerProjectileMesh(hitMesh, id);
      obj = g;
    } else {
      // Upgraded multi-layer Bio-Venom Plasma Missile (easier to spot & shoot down!)
      const g = new THREE.Group();
      const bodyMat = new THREE.MeshStandardMaterial({ color: 0x2a0912, roughness: 0.35, metalness: 0.72 });
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xff1744, blending: THREE.AdditiveBlending });
      const venomMat = new THREE.MeshBasicMaterial({ color: 0x2dff6e, blending: THREE.AdditiveBlending });

      const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.15, 8), bodyMat);
      warhead.rotation.x = Math.PI / 2;
      warhead.position.z = 0.35;
      g.add(warhead);

      const core = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 10), glowMat);
      core.position.z = -0.18;
      g.add(core);

      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.95, 8), venomMat);
      tail.rotation.x = -Math.PI / 2;
      tail.position.z = -0.68;
      g.add(tail);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.055, 6, 18), glowMat);
      ring.position.z = -0.05;
      g.add(ring);

      const finGeo = new THREE.BoxGeometry(0.06, 0.44, 0.52);
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const fin = new THREE.Mesh(finGeo, bodyMat);
        fin.position.set(Math.sin(ang) * 0.36, Math.cos(ang) * 0.36, -0.15);
        fin.rotation.z = -ang;
        g.add(fin);
      }

      // Generous invisible hit sphere for crisp, satisfying interception!
      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(1.05, 8, 8),
        new THREE.MeshBasicMaterial({ visible: false })
      );
      g.add(hitMesh);
      this.registerProjectileMesh(hitMesh, id);
      obj = g;
    }

    obj.position.copy(origin);
    this.scene.add(obj);

    const target = new THREE.Vector3((Math.random() - 0.5) * 1.6, 1.8, -1.5);
    const speed = kind === 'web' ? 16.5 : 15.5;
    const vel = target.sub(origin).normalize().multiplyScalar(speed);

    this.projectiles.push({
      id,
      kind,
      mesh: obj as THREE.Mesh,
      pos: origin.clone(),
      vel,
      damage: kind === 'web' ? 7 : 12,
      hp: 1,
    });
  }

  public damageEnemy(
    enemyId: number,
    damage: number,
    isWeakPoint: boolean,
    isOrb = false
  ): { hit: boolean; killed: boolean; crit: boolean; pos: THREE.Vector3 } {
    const idx = this.enemies.findIndex((e) => e.id === enemyId);
    if (idx === -1) return { hit: false, killed: false, crit: false, pos: new THREE.Vector3() };

    const enemy = this.enemies[idx];

    // Phase 2 Bijudama / Sparky orb damage interception!
    if (isOrb && enemy.orbActive && enemy.orbMesh) {
      enemy.orbHp = Math.max(0, (enemy.orbHp ?? 0) - damage);
      const orbWorldPos = enemy.orbMesh.getWorldPosition(new THREE.Vector3());
      if (enemy.orbHp <= 0) {
        enemy.orbActive = false;
        enemy.orbMesh.visible = false;
        enemy.sparkyStage = 0;
        enemy.orbCooldown = 4.0;
        if (enemy.sparkyCoils) {
          for (const coil of enemy.sparkyCoils) {
            coil.visible = false;
          }
        }
        // Stagger bonus damage directly to current boss bar!
        enemy.hp = Math.max(1, enemy.hp - enemy.maxHp * 0.15);
        this.cb.onBijudamaNeutralized?.(orbWorldPos);
      }
      return { hit: true, killed: false, crit: true, pos: orbWorldPos };
    }

    // Unique Boss mechanics: Venom-Bloom (open/close shield), Dune-Scorpion (tail charge), Frost-Owl (dive swoop)
    let finalDmg = isWeakPoint ? damage * 2.5 : damage;
    if (enemy.bossStyle === 'venom-bloom') {
      const isOpen = (enemy.petalOpen ?? 0) > 0.55;
      finalDmg = isOpen ? (isWeakPoint ? damage * 3.0 : damage * 1.4) : damage * 0.4;
    } else if (enemy.bossStyle === 'dune-scorpion') {
      const isCharging = (enemy.petalOpen ?? 0) > 0.55;
      finalDmg = isCharging && isWeakPoint ? damage * 3.2 : isWeakPoint ? damage * 2.2 : damage * 0.85;
    } else if (enemy.bossStyle === 'frost-owl') {
      const isDiving = (enemy.petalOpen ?? 0) > 0.55;
      finalDmg = isDiving ? (isWeakPoint ? damage * 2.8 : damage * 1.35) : isWeakPoint ? damage * 2.2 : damage;
    }
    enemy.hp -= finalDmg;
    enemy.hitFlash = 0.1;

    const pos = enemy.group.position.clone();
    if (enemy.hp <= 0) {
      // === 3 FULL-REFILL HP BARS FOR CENTIPEDE TITAN & DUNE-SCORPION ===
      if (
        enemy.kind === 'centipede-titan' &&
        (enemy.bossStyle === 'serpent' || enemy.bossStyle === 'dune-scorpion') &&
        (enemy.bossPhase === 1 || enemy.bossPhase === 2)
      ) {
        const nextPhase: 2 | 3 = enemy.bossPhase === 1 ? 2 : 3;
        enemy.bossPhase = nextPhase;
        const nextMaxHp = enemy.isTwoPlayer ? (nextPhase === 2 ? 175 : 200) : nextPhase === 2 ? 120 : 140;
        enemy.maxHp = nextMaxHp;
        enemy.hp = nextMaxHp; // REFILL TO 100% FULL & STRONGER!
        enemy.orbActive = false;
        if (enemy.orbMesh) enemy.orbMesh.visible = false;
        enemy.orbCooldown = 1.4;
        enemy.blackoutCooldown = 0.7;
        enemy.sparkyStage = 0;
        if (enemy.sparkyCoils) {
          for (const coil of enemy.sparkyCoils) {
            coil.visible = false;
            (coil.material as THREE.MeshBasicMaterial).color.setHex(0x1e293b);
          }
        }
        this.cb.onSpawnExplosion(pos, nextPhase === 2 ? 0x00f3ff : 0xff0055, 28, 1.8);
        this.cb.onBossPhaseChange?.(nextPhase);
        return { hit: true, killed: false, crit: isWeakPoint, pos };
      }

      this.destroyEnemyAt(idx);
      return { hit: true, killed: true, crit: isWeakPoint, pos };
    }
    return { hit: true, killed: false, crit: isWeakPoint, pos };
  }

  public damageProjectile(projId: number, damage: number): { hit: boolean; destroyed: boolean; pos: THREE.Vector3 } {
    const idx = this.projectiles.findIndex((p) => p.id === projId);
    if (idx === -1) return { hit: false, destroyed: false, pos: new THREE.Vector3() };
    const proj = this.projectiles[idx];
    proj.hp -= damage;
    const pos = proj.pos.clone();
    if (proj.hp <= 0) {
      this.unregisterObjectMeshes(proj.mesh);
      this.scene.remove(proj.mesh);
      this.projectiles.splice(idx, 1);
      this.cb.onSpawnExplosion(pos, 0xffbe0b, 8, 0.7);
      return { hit: true, destroyed: true, pos };
    }
    return { hit: true, destroyed: false, pos };
  }

  public destroyEnemyAt(idx: number): void {
    const enemy = this.enemies[idx];
    const pos = enemy.group.position.clone();
    this.unregisterObjectMeshes(enemy.group);
    this.enemies.splice(idx, 1);

    const color =
      enemy.kind === 'byte-swarm'
        ? 0xffbe0b
        : enemy.kind === 'volt-spider'
        ? 0xb026ff
        : enemy.kind === 'mantis-ripper'
        ? 0x00ff88
        : 0xff003c;
    const isBoss = enemy.kind === 'centipede-titan';

    if (isBoss) {
      // Keep boss mesh alive for dramatic collapsing boss-defeat cutscene!
      if (this.collapsingBoss) {
        this.scene.remove(this.collapsingBoss);
      }
      this.collapsingBoss = enemy.group;
      this.collapsingBossSegs = enemy.segments ?? [];
      this.collapsingBossMixer = enemy.mixer ?? null;
      this.collapsingBossOrigin.copy(enemy.group.position);
      this.collapsingBossRotOrigin.copy(enemy.group.rotation);
      this.cb.onSpawnExplosion(pos, color, 26, 1.8);
    } else {
      // Malfunctioning tumbling robot crash animation before final burst (capped at 6 for steady 60 FPS)
      this.cb.onSpawnExplosion(pos, color, 10, 0.75);
      if (this.dyingEnemies.length >= 6) {
        const oldest = this.dyingEnemies.shift()!;
        this.scene.remove(oldest.group);
      }
      this.dyingEnemies.push({
        group: enemy.group,
        color,
        timer: 0,
        maxTimer: 0.78,
        vel: new THREE.Vector3((Math.random() - 0.5) * 7.5, 2.8 + Math.random() * 2.5, (Math.random() - 0.5) * 4.0),
        rotVel: new THREE.Vector3(
          (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 5),
          (Math.random() - 0.5) * 9,
          (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 5)
        ),
        sparkTimer: 0.08,
      });
    }
    this.cb.onEnemyDestroyed(enemy);
  }

  public clearCollapsingBoss(): void {
    if (this.collapsingBoss) {
      this.scene.remove(this.collapsingBoss);
      this.collapsingBoss = null;
      this.collapsingBossSegs = [];
      this.collapsingBossMixer = null;
    }
  }

  public tickBossCutscenePose(dt: number, roar = false): void {
    const boss = this.getBoss();
    if (!boss || !boss.mixer) return;
    if (boss.wyvernActions && boss.wyvernActions.length > 0) {
      const want = roar && boss.wyvernActions.length > 1 ? 1 : 0;
      if (boss.wyvernActiveClip !== want) {
        const prev = boss.wyvernActiveClip !== undefined ? boss.wyvernActions[boss.wyvernActiveClip] : undefined;
        if (prev) prev.fadeOut(0.22);
        boss.wyvernActions[want].reset().fadeIn(0.22).play();
        boss.wyvernActiveClip = want;
      }
    }
    boss.mixer.timeScale = roar ? 1.25 : 0.95;
    boss.mixer.update(dt);
  }

  public updateBossCollapse(t: number, dt: number): void {
    if (!this.collapsingBoss) return;
    const o = this.collapsingBossOrigin;
    const r = this.collapsingBossRotOrigin;
    if (t < 0.28) {
      // Phase 1: dramatic recoil stagger backward & upward hit-stop
      const u = t / 0.28;
      const ease = 1 - Math.pow(1 - u, 3);
      this.collapsingBoss.position.set(
        o.x + Math.sin(t * 72) * 0.16 * (1 - u * 0.5),
        o.y + ease * 1.1,
        o.z - ease * 2.8
      );
      this.collapsingBoss.rotation.set(
        r.x - ease * 0.36,
        r.y + Math.sin(t * 28) * 0.08,
        r.z + ease * 0.18
      );
      if (this.collapsingBossMixer) {
        this.collapsingBossMixer.timeScale = 0.28;
        this.collapsingBossMixer.update(dt);
      }
    } else if (t < 0.76) {
      // Phase 2: slow-mo loss of balance, rolling over with weighted momentum
      const u = (t - 0.28) / 0.48;
      const fall = u * u;
      this.collapsingBoss.position.set(
        o.x + Math.sin(u * Math.PI * 3.0) * 0.55 * (1 - u * 0.3),
        o.y + 1.1 - fall * 3.4,
        o.z - 2.8 - u * 2.2
      );
      this.collapsingBoss.rotation.set(
        THREE.MathUtils.lerp(r.x - 0.36, r.x + 0.52, u),
        r.y + Math.sin(u * Math.PI * 2.0) * 0.24,
        THREE.MathUtils.lerp(r.z + 0.18, r.z + 0.78, fall)
      );
      if (this.collapsingBossMixer) {
        this.collapsingBossMixer.timeScale = THREE.MathUtils.lerp(0.28, 0.06, u);
        this.collapsingBossMixer.update(dt);
      }
    } else {
      // Phase 3: final rapid plummet into detonation flash
      const u = (t - 0.76) / 0.24;
      this.collapsingBoss.position.y -= dt * (6.5 + u * 8.0);
      this.collapsingBoss.rotation.z += dt * 1.4;
      this.collapsingBoss.rotation.x += dt * 0.9;
    }
    for (let s = 0; s < this.collapsingBossSegs.length; s++) {
      const seg = this.collapsingBossSegs[s];
      const lag = Math.max(0, t - s * 0.035);
      seg.rotation.z += Math.sin(lag * 22 + s) * 0.035;
      seg.position.y -= dt * (0.25 + lag * (1.2 + s * 0.18));
    }
  }

  public clearAllNonBoss(shockWave = false): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (this.enemies[i].kind !== 'centipede-titan') {
        this.destroyEnemyAt(i);
      } else if (shockWave) {
        this.enemies[i].hp = Math.max(1, this.enemies[i].hp - 18);
      }
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      this.unregisterObjectMeshes(p.mesh);
      this.scene.remove(p.mesh);
      this.projectiles.splice(i, 1);
    }
  }

  public spawnPowerUp(kind: 'repair' | 'emp-mini'): void {
    const id = nextEntityId++;
    const g = new THREE.Group();
    const color = kind === 'repair' ? 0x00ff88 : 0x00f3ff;
    const template = kind === 'repair' ? this.healTemplate : this.empTemplate;

    if (template) {
      const model = template.clone(true);
      model.scale.setScalar(1.25);
      model.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.userData = { powerupId: id };
          this.hitMeshes.push(obj);
        }
      });
      g.add(model);

      // Subtle outer halo ring for clear shootability
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(1.32, 0.05, 8, 24),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72 })
      );
      halo.userData = { powerupId: id };
      g.add(halo);
      this.hitMeshes.push(halo);
    } else {
      const crateMat = new THREE.MeshStandardMaterial({
        color: 0x0f1a24,
        emissive: color,
        emissiveIntensity: 0.45,
        metalness: 0.7,
        roughness: 0.25,
      });
      const crate = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), crateMat);
      crate.userData = { powerupId: id };
      g.add(crate);
      this.hitMeshes.push(crate);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1.25, 0.08, 8, 20),
        new THREE.MeshBasicMaterial({ color })
      );
      ring.userData = { powerupId: id };
      g.add(ring);
      this.hitMeshes.push(ring);
    }

    const baseX = (Math.random() - 0.5) * 11;
    g.position.set(baseX, 3.6 + Math.random() * 1.6, -42);
    this.scene.add(g);

    this.powerups.push({
      id,
      kind,
      group: g,
      age: 0,
      baseX,
    });
  }

  public collectPowerUp(powerupId: number): { kind: 'repair' | 'emp-mini'; pos: THREE.Vector3 } | null {
    const idx = this.powerups.findIndex((p) => p.id === powerupId);
    if (idx === -1) return null;
    const pu = this.powerups[idx];
    const pos = pu.group.position.clone();
    this.unregisterObjectMeshes(pu.group);
    this.scene.remove(pu.group);
    this.powerups.splice(idx, 1);
    return { kind: pu.kind, pos };
  }

  public clearAll(): void {
    for (const sh of this.contactShadows.values()) {
      this.scene.remove(sh);
      (sh.material as THREE.Material).dispose();
    }
    this.contactShadows.clear();
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      this.unregisterObjectMeshes(e.group);
      this.scene.remove(e.group);
    }
    this.enemies = [];
    for (const p of this.projectiles) {
      this.unregisterObjectMeshes(p.mesh);
      this.scene.remove(p.mesh);
    }
    this.projectiles = [];
    for (const pu of this.powerups) {
      this.unregisterObjectMeshes(pu.group);
      this.scene.remove(pu.group);
    }
    this.powerups = [];
    for (const d of this.dyingEnemies) {
      this.scene.remove(d.group);
    }
    this.dyingEnemies = [];
    this.clearCollapsingBoss();
  }

  public getBoss(): EnemyEntity | undefined {
    return this.enemies.find((e) => e.kind === 'centipede-titan');
  }

  public getSnapshots(): {
    enemies: { id: number; kind: EnemyKind; x: number; y: number; z: number; hp: number; maxHp: number; latched: boolean }[];
    projectiles: { id: number; kind: 'web' | 'missile'; x: number; y: number; z: number }[];
  } {
    return {
      enemies: this.enemies.map((e) => ({
        id: e.id,
        kind: e.kind,
        x: e.group.position.x,
        y: e.group.position.y,
        z: e.group.position.z,
        hp: e.hp,
        maxHp: e.maxHp,
        latched: e.latched,
      })),
      projectiles: this.projectiles.map((p) => ({
        id: p.id,
        kind: p.kind,
        x: p.pos.x,
        y: p.pos.y,
        z: p.pos.z,
      })),
    };
  }

  public syncFromSnapshot(
    enemiesSnap: { id: number; kind: EnemyKind; x: number; y: number; z: number; hp: number; maxHp: number; latched: boolean }[],
    projSnap: { id: number; kind: 'web' | 'missile'; x: number; y: number; z: number }[],
    arcId: ArcId = 'cybercity'
  ): void {
    const aliveIds = new Set(enemiesSnap.map((s) => s.id));
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!aliveIds.has(e.id)) {
        this.unregisterObjectMeshes(e.group);
        this.scene.remove(e.group);
        this.enemies.splice(i, 1);
      }
    }

    const enemyMap = new Map<number, EnemyEntity>();
    for (const e of this.enemies) enemyMap.set(e.id, e);

    for (const s of enemiesSnap) {
      let existing = enemyMap.get(s.id);
      if (!existing) {
        if (s.kind === 'byte-swarm') this.spawnByteSwarm(1, arcId);
        else if (s.kind === 'volt-spider') this.spawnVoltSpider(arcId);
        else if (s.kind === 'mantis-ripper') this.spawnMantisRipper(1, arcId);
        else if (s.kind === 'centipede-titan') this.spawnCentipedeTitan(arcId, true);
        existing = this.enemies[this.enemies.length - 1];
        if (existing) {
          existing.id = s.id;
          existing.group.position.set(s.x, s.y, s.z);
          enemyMap.set(s.id, existing);
        }
      }
      if (existing) {
        // Store target only; updateVisualsOnly() smoothly interpolates every 60 Hz frame!
        if (!existing.netTargetPos) existing.netTargetPos = new THREE.Vector3(s.x, s.y, s.z);
        else existing.netTargetPos.set(s.x, s.y, s.z);
        existing.hp = s.hp;
        existing.maxHp = s.maxHp;
        existing.latched = s.latched;
      }
    }

    const aliveProjIds = new Set(projSnap.map((p) => p.id));
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!aliveProjIds.has(p.id)) {
        this.unregisterObjectMeshes(p.mesh);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
    const projMap = new Map<number, EnemyProjectile>();
    for (const p of this.projectiles) projMap.set(p.id, p);

    for (const ps of projSnap) {
      let existingP = projMap.get(ps.id);
      if (!existingP) {
        this.spawnProjectile(ps.kind, new THREE.Vector3(ps.x, ps.y, ps.z));
        existingP = this.projectiles[this.projectiles.length - 1];
        if (existingP) {
          existingP.id = ps.id;
          projMap.set(ps.id, existingP);
        }
      }
      if (existingP) {
        if (!existingP.netTargetPos) existingP.netTargetPos = new THREE.Vector3(ps.x, ps.y, ps.z);
        else existingP.netTargetPos.set(ps.x, ps.y, ps.z);
      }
    }
  }

  private updateContactShadows(): void {
    const alive = new Set<number>();
    for (const e of this.enemies) {
      alive.add(e.id);
      let sh = this.contactShadows.get(e.id);
      if (!sh) {
        sh = new THREE.Mesh(
          this.contactShadowGeo,
          new THREE.MeshBasicMaterial({
            map: this.contactShadowTex,
            transparent: true,
            opacity: 0.65,
            depthWrite: false,
          })
        );
        sh.position.y = 0.09;
        sh.renderOrder = -1;
        this.scene.add(sh);
        this.contactShadows.set(e.id, sh);
      }
      const isBoss = e.kind === 'centipede-titan';
      const baseW = isBoss ? 8.8 : e.kind === 'volt-spider' ? 3.8 : e.kind === 'mantis-ripper' ? 2.8 : 1.75;
      const baseL = isBoss ? 15.0 : baseW * 1.08;
      const height = Math.max(0, e.group.position.y - 0.5);
      // Tight height-attenuated AO shadow (shrinks & softens naturally as birds/meerkats rise)
      const hFactor = THREE.MathUtils.clamp(1 - height * 0.11, 0.32, 0.95);
      sh.position.x = e.group.position.x;
      sh.position.z = isBoss ? e.group.position.z - 2.0 : e.group.position.z;
      sh.scale.set(baseW * hFactor, 1, baseL * hFactor);
      (sh.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(0.76 * hFactor, 0.14, 0.72);
    }
    for (const [id, sh] of this.contactShadows.entries()) {
      if (!alive.has(id)) {
        this.scene.remove(sh);
        (sh.material as THREE.Material).dispose();
        this.contactShadows.delete(id);
      }
    }
  }

  public updateVisualsOnly(dt: number): void {
    const smooth = 1 - Math.exp(-16 * dt);
    for (const e of this.enemies) {
      e.age += dt;
      if (e.mixer) e.mixer.update(dt);
      if (e.netTargetPos) {
        e.group.position.lerp(e.netTargetPos, smooth);
      }
      if (e.wings && e.wings.length >= 2) {
        // Smooth organic owl wing flap with slight inertia
        const flap = Math.sin(e.age * (e.bioVariant === 'desert' ? 11.5 : 42)) * (e.bioVariant === 'desert' ? 0.56 : 0.68);
        e.wings[0].rotation.z = flap;
        e.wings[1].rotation.z = -flap;
      }
      if (e.coreRing) {
        e.coreRing.rotation.z += dt * 3.8;
        e.coreRing.rotation.y += dt * 1.8;
      }
      if (e.legs && e.kind === 'volt-spider') {
        for (let l = 0; l < e.legs.length; l++) {
          e.legs[l].rotation.z = Math.sin(e.age * 9 + l * 0.9) * 0.28;
        }
      }
      if (e.arms && e.arms.length >= 2) {
        const swing = Math.sin(e.age * 5) * 0.25;
        e.arms[0].rotation.x = swing;
        e.arms[1].rotation.x = -swing * 0.85;
      }
      if (e.segments) {
        for (let s = 0; s < e.segments.length; s++) {
          const seg = e.segments[s];
          // Metachronal traveling wave + alternating leg-scurry roll down the centipede chain
          const phase = e.age * 3.4 - s * 0.58;
          const legRipple = Math.sin(e.age * 10.5 - s * 1.15);
          seg.position.x = Math.sin(phase) * (1.25 + s * 0.12);
          seg.position.y = Math.cos(e.age * 2.6 - s * 0.45) * (0.42 + s * 0.05) + legRipple * 0.08;
          seg.rotation.y = Math.cos(phase) * 0.28;
          seg.rotation.z = -Math.sin(phase) * 0.15 + legRipple * 0.11;
          seg.rotation.x = Math.sin(e.age * 2.6 - s * 0.45) * 0.1;
        }
      }
      if (e.legs && e.kind === 'centipede-titan') {
        for (let l = 0; l < e.legs.length; l++) {
          const side = l % 2 === 0 ? -1 : 1;
          e.legs[l].rotation.z = side * (-0.45 + Math.sin(e.age * 14 + l * 0.7) * 0.28);
        }
      }
    }
    this.updateContactShadows();
    for (const p of this.projectiles) {
      if (p.netTargetPos) {
        p.pos.lerp(p.netTargetPos, smooth);
        p.mesh.position.copy(p.pos);
      }
      p.mesh.rotation.z += 7 * dt;
    }
  }

  public update(dt: number, shockShieldActive: boolean): void {
    // Animate tumbling malfunctioning robots crashing before final burst
    for (let i = this.dyingEnemies.length - 1; i >= 0; i--) {
      const d = this.dyingEnemies[i];
      d.timer += dt;
      d.vel.y -= 24 * dt; // gravity crash down
      d.group.position.addScaledVector(d.vel, dt);
      d.group.rotation.x += d.rotVel.x * dt;
      d.group.rotation.y += d.rotVel.y * dt;
      d.group.rotation.z += d.rotVel.z * dt;
      d.sparkTimer -= dt;
      if (d.sparkTimer <= 0) {
        d.sparkTimer = 0.14;
        this.cb.onSpawnExplosion(d.group.position.clone(), Math.random() < 0.5 ? 0xff6b00 : d.color, 5, 0.55);
      }
      const p = d.timer / d.maxTimer;
      if (p > 0.65) {
        const s = Math.max(0.05, 1 - (p - 0.65) / 0.35);
        d.group.scale.setScalar(s);
      }
      if (d.timer >= d.maxTimer) {
        this.cb.onSpawnExplosion(d.group.position.clone(), d.color, 18, 1.1);
        this.scene.remove(d.group);
        this.dyingEnemies.splice(i, 1);
      }
    }

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.age += dt;
      if (e.hitFlash > 0) e.hitFlash -= dt;

      if (e.kind === 'byte-swarm') {
        if (e.mixer) e.mixer.update(dt);
        if (e.wyvRoot && e.wyvPelvis && !e.wyvCentered) {
          e.group.updateWorldMatrix(true, true);
          e.wyvPelvis.getWorldPosition(this.tmpVec);
          e.wyvRoot.position.x += e.group.position.x - this.tmpVec.x;
          e.wyvRoot.position.y += e.group.position.y - this.tmpVec.y;
          e.wyvRoot.position.z += e.group.position.z - this.tmpVec.z;
          e.wyvCentered = true;
        }
        // High-speed wing buzz / organic desert owl flapping with body bob
        if (e.wings && e.wings.length >= 2) {
          const isOwl = e.bioVariant === 'desert';
          const flap = Math.sin(e.age * (isOwl ? 11.5 : 42)) * (isOwl ? 0.56 : 0.68);
          e.wings[0].rotation.z = flap;
          e.wings[1].rotation.z = -flap;
          if (isOwl) {
            // Subtle upward inertia opposite to the downstroke
            e.group.position.y += Math.sin(e.age * 11.5 - 0.8) * 0.65 * dt;
          }
        }
        if (!e.latched) {
          const weave = Math.sin(e.age * (e.wyvRoot ? 2.8 : 4.6));
          e.group.position.z += (e.wyvRoot ? 9.5 : 15) * dt;
          e.group.position.x = THREE.MathUtils.clamp(e.group.position.x + weave * 3.2 * dt, -6.0, 6.0);
          e.group.position.y = THREE.MathUtils.lerp(e.group.position.y, e.latchOffset.y, dt * 2.6);
          e.group.rotation.z = THREE.MathUtils.damp(e.group.rotation.z, -weave * 0.28, 10, dt);
          e.group.rotation.y = THREE.MathUtils.damp(e.group.rotation.y, weave * 0.18, 10, dt);
          if (e.group.position.z >= e.latchOffset.z) {
            if (shockShieldActive) {
              this.destroyEnemyAt(i);
              continue;
            }
            e.latched = true;
            e.attackTimer = 1.2;
          }
        } else {
          e.group.position.set(
            e.latchOffset.x + Math.sin(e.age * 16) * 0.08,
            e.latchOffset.y + Math.cos(e.age * 14) * 0.06,
            e.latchOffset.z
          );
          e.attackTimer -= dt;
          if (e.attackTimer <= 0) {
            e.attackTimer = 1.35;
            if (!shockShieldActive) this.cb.onDamageHull(4, 'swarm');
          }
        }
      } else if (e.kind === 'volt-spider') {
        if (e.mixer) e.mixer.update(dt);
        // Auto-center the animated Wyvern directly onto e.group.position using actual Pelvis bone world position!
        if (e.wyvRoot && e.wyvPelvis && !e.wyvCentered) {
          e.group.updateWorldMatrix(true, true);
          e.wyvPelvis.getWorldPosition(this.tmpVec);
          e.wyvRoot.position.x += e.group.position.x - this.tmpVec.x;
          e.wyvRoot.position.y += e.group.position.y - this.tmpVec.y;
          e.wyvRoot.position.z += e.group.position.z - this.tmpVec.z;
          e.wyvCentered = true;
        }
        const isFlyingWyvern = Boolean(e.mixer);
        const targetZ = isFlyingWyvern ? -15.0 : -16;
        const targetX = THREE.MathUtils.clamp(e.basePos.x + Math.sin(e.age * 1.35 + e.id) * 2.35, -5.4, 5.4);
        const prevX = e.group.position.x;
        e.group.position.z = THREE.MathUtils.lerp(e.group.position.z, targetZ, dt * 1.8);
        e.group.position.x = THREE.MathUtils.damp(e.group.position.x, targetX, 4.5, dt);

        // Smooth parabolic hop with grounded stalk/crouch phase (no stiff V-bounce!)
        const hopPhase = (e.age * 0.68 + e.id * 0.37) % 1;
        let hopArc = 0;
        let hopVel = 0;
        let crouch = 0;
        if (hopPhase < 0.28) {
          const c = hopPhase / 0.28;
          crouch = Math.sin(c * Math.PI) * 0.24;
        } else {
          const u = (hopPhase - 0.28) / 0.72;
          hopArc = 4 * u * (1 - u); // smooth parabola 0 -> 1 -> 0
          hopVel = 1 - 2 * u;       // +1 rising, 0 apex, -1 falling
        }
        const targetY = isFlyingWyvern
          ? 2.1 + Math.sin(e.age * 2.2 + e.id) * 0.3
          : 3.2 - crouch + hopArc * 2.4;
        e.group.position.y = Math.max(isFlyingWyvern ? 1.75 : 2.9, THREE.MathUtils.damp(e.group.position.y, targetY, 10, dt));

        e.group.lookAt(0, 2.0, 0);
        const strafeVel = (e.group.position.x - prevX) / Math.max(dt, 0.001);
        e.group.rotation.z += THREE.MathUtils.clamp(-strafeVel * 0.045, -0.24, 0.24);
        e.group.rotation.x += THREE.MathUtils.clamp(-hopVel * 0.22 + crouch * 0.45, -0.3, 0.3);
        e.group.scale.setScalar(1);

        if (e.coreRing) {
          e.coreRing.rotation.z += dt * 3.2;
          e.coreRing.rotation.y += dt * 1.6;
        }
        if (e.eagleFeathers) {
          updateEagleFeathers(e.eagleFeathers, e.age);
        }
        if (e.legs) {
          if (e.bioVariant === 'desert') {
            // Organic desert eagle wing flapping with soaring glide cycles!
            const glide = Math.sin(e.age * 0.9 + e.id) > 0.35;
            const flapFreq = glide ? 2.2 : 9.2;
            const flapAmp = glide ? 0.14 : 0.58;
            const flap = Math.sin(e.age * flapFreq + e.id) * flapAmp;
            if (e.legs.length >= 2) {
              e.legs[0].rotation.z = THREE.MathUtils.damp(e.legs[0].rotation.z, flap, 10, dt);
              e.legs[1].rotation.z = THREE.MathUtils.damp(e.legs[1].rotation.z, -flap, 10, dt);
            }
          } else {
            // Alternating tripod leg gait + tuck mid-air + coil during crouch
            const airborne = hopArc > 0.15;
            for (let l = 0; l < e.legs.length; l++) {
              const sidePhase = l % 2 === 0 ? 0 : Math.PI;
              const stride = airborne
                ? -0.28 + hopVel * 0.18
                : Math.sin(e.age * 8.5 + sidePhase + l * 0.5) * 0.2 + crouch * 0.5;
              e.legs[l].rotation.z = THREE.MathUtils.damp(e.legs[l].rotation.z, stride, 10, dt);
            }
          }
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 2.8;
          this.spawnProjectile('web', e.group.position.clone());
          this.cb.onSpiderShoot?.();
        }
      } else if (e.kind === 'mantis-ripper') {
        if (e.mixer) e.mixer.update(dt);
        if (e.isAgnaktor && e.age < 2.25) {
          // Dramatic sand-burrow swim from horizon (0..1.4s) -> smooth eruption & grounded settle (1.4..2.25s)!
          if (e.age < 1.4) {
            const u = e.age / 1.4;
            const swimZ = THREE.MathUtils.lerp(-46, -13.0, u * u * (3 - 2 * u));
            const swimX = e.flankSide * 4.6 + Math.sin(e.age * 5.2 + e.id) * 1.1;
            // Keep head & dorsal crest visibly slicing above the sand (nose pitched slightly up!)
            const swimY = -0.52 + Math.sin(e.age * 11) * 0.16;
            e.group.position.set(swimX, swimY, swimZ);
            e.group.lookAt(swimX + Math.cos(e.age * 5.2) * 0.6, 0.9, swimZ + 5);
            e.group.rotation.x -= 0.24;
            e.group.rotation.z = Math.sin(e.age * 9) * 0.1;
          } else {
            const u = (e.age - 1.4) / 0.85;
            const ease = 1 - Math.pow(1 - u, 3);
            const hop = Math.sin(u * Math.PI) * Math.exp(-u * 1.6) * 1.15;
            e.group.position.x = THREE.MathUtils.damp(e.group.position.x, e.flankSide * 4.5, 9, dt);
            e.group.position.z = THREE.MathUtils.lerp(-13.0, -8.5, ease);
            e.group.position.y = THREE.MathUtils.lerp(-0.52, 0.62, ease) + hop;
            e.group.lookAt(0, 1.85, -1);
            e.group.rotation.x += THREE.MathUtils.lerp(-0.32, 0, ease);
          }
          continue;
        }
        const t = e.attackTimer;
        // 3-phase smooth predatory combat cycle: stalk -> wind-up -> whip-slash lunge -> recover
        let lungeOffset = 0;
        let zOffset = 0;
        let pitchOffset = 0;
        let armPoseL = Math.sin(e.age * 2.6) * 0.14 - 0.18;
        let armPoseR = Math.sin(e.age * 2.6 + 0.5) * 0.14 + 0.18;

        if (t < 0.78 && t >= 0.34) {
          // Wind-up: coil back cleanly and raise scythes high (readable telegraph)
          const u = (0.78 - t) / 0.44;
          const ease = u * u * (3 - 2 * u);
          lungeOffset = e.flankSide * 0.65 * ease;
          zOffset = -0.9 * ease;
          pitchOffset = -0.18 * ease;
          armPoseL = THREE.MathUtils.lerp(armPoseL, -1.05, ease);
          armPoseR = THREE.MathUtils.lerp(armPoseR, -1.05, ease);
        } else if (t < 0.34 && t >= 0.08) {
          // Whip-slash lunge: fast smooth strike toward player
          const u = (0.34 - t) / 0.26;
          const ease = 1 - Math.pow(1 - u, 3);
          lungeOffset = THREE.MathUtils.lerp(e.flankSide * 0.65, -e.flankSide * 2.65, ease);
          zOffset = THREE.MathUtils.lerp(-0.9, 1.85, ease);
          pitchOffset = THREE.MathUtils.lerp(-0.18, 0.3, ease);
          armPoseL = THREE.MathUtils.lerp(-1.05, 1.12, ease);
          armPoseR = THREE.MathUtils.lerp(-1.05, 0.96, ease);
        } else if (t < 0.08) {
          // Smooth follow-through & retract
          const u = (0.08 - t) / 0.08;
          const ease = u * u * (3 - 2 * u);
          lungeOffset = THREE.MathUtils.lerp(-e.flankSide * 2.65, 0, ease);
          zOffset = THREE.MathUtils.lerp(1.85, 0, ease);
          pitchOffset = THREE.MathUtils.lerp(0.3, 0, ease);
          armPoseL = THREE.MathUtils.lerp(1.12, -0.18, ease);
          armPoseR = THREE.MathUtils.lerp(0.96, 0.18, ease);
        }

        const isGroundMeerkat = e.bioVariant === 'desert';
        const runStride = Math.sin(e.age * 13.5 + e.id);
        const targetX = e.flankSide * 4.5 + lungeOffset + Math.sin(e.age * 1.9 + e.id) * 0.25;
        // Grounded Agnaktor: feet on sand, head clearly raised toward player!
        const targetY = e.isAgnaktor
          ? 0.62
          : isGroundMeerkat
            ? 1.52 + Math.abs(runStride) * 0.34
            : 2.75 + Math.sin(e.age * 2.8 + e.id) * 0.2;
        const targetZ = -8.5 + zOffset;
        e.group.position.x = THREE.MathUtils.damp(e.group.position.x, targetX, 11, dt);
        e.group.position.y = THREE.MathUtils.damp(e.group.position.y, targetY, isGroundMeerkat ? 14 : 8, dt);
        e.group.position.z = THREE.MathUtils.damp(e.group.position.z, targetZ, 7, dt);

        e.group.lookAt(0, e.isAgnaktor ? 1.85 : isGroundMeerkat ? 1.55 : 2, -1);
        const agnBreath = e.isAgnaktor ? Math.sin(e.age * 2.8 + e.id) * 0.035 : 0;
        e.group.rotation.x += pitchOffset + (e.isAgnaktor ? agnBreath : isGroundMeerkat ? 0.14 + Math.sin(e.age * 13.5 + e.id) * 0.08 : 0);
        e.group.rotation.z +=
          -e.flankSide * (lungeOffset * 0.05) +
          (e.isAgnaktor ? Math.sin(e.age * 1.8 + e.id) * 0.03 : isGroundMeerkat ? runStride * 0.12 : Math.sin(e.age * 2.2) * 0.04);
        e.group.scale.setScalar(1);

        if (e.arms && e.arms.length >= 2) {
          if (isGroundMeerkat) {
            e.arms[0].rotation.x = THREE.MathUtils.damp(e.arms[0].rotation.x, runStride * 0.55 + armPoseL * 0.35, 16, dt);
            e.arms[1].rotation.x = THREE.MathUtils.damp(e.arms[1].rotation.x, -runStride * 0.55 + armPoseR * 0.35, 16, dt);
          } else {
            e.arms[0].rotation.x = THREE.MathUtils.damp(e.arms[0].rotation.x, armPoseL, 14, dt);
            e.arms[1].rotation.x = THREE.MathUtils.damp(e.arms[1].rotation.x, armPoseR, 14, dt);
          }
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 2.6;
          if (!shockShieldActive) this.cb.onDamageHull(8, 'mantis');
        }
      } else if (e.kind === 'centipede-titan' && e.bossStyle === 'venom-bloom') {
        // === VENOM-BLOOM UNIQUE BOSS MECHANIC: Alternate CLOSED SHIELD <-> OPEN BLOOM ===
        e.group.position.x = Math.sin(e.age * 0.85) * 4.2;
        e.group.position.y = 3.8 + Math.sin(e.age * 1.4) * 0.65;
        e.group.position.z = -21 + Math.cos(e.age * 0.6) * 2.5;

        e.phaseTimer = (e.phaseTimer ?? 3.5) - dt;
        const currentlyOpen = (e.petalOpen ?? 0) > 0.5;
        let targetOpen = currentlyOpen ? 1 : 0;
        if (e.phaseTimer <= 0) {
          targetOpen = currentlyOpen ? 0 : 1;
          e.phaseTimer = targetOpen === 1 ? 4.4 : 3.2;
        }
        e.petalOpen = THREE.MathUtils.lerp(e.petalOpen ?? 0, targetOpen, dt * 3.2);

        if (e.petals) {
          const foldAngle = THREE.MathUtils.lerp(1.22, 0.15, e.petalOpen); // 1.22 rad folded over core, 0.15 wide open
          for (const hinge of e.petals) {
            hinge.rotation.x = foldAngle;
          }
        }
        if (e.arms) {
          for (let a = 0; a < e.arms.length; a++) {
            e.arms[a].rotation.x = Math.sin(e.age * 4.2 + a * 1.3) * 0.45;
            e.arms[a].rotation.y = Math.cos(e.age * 2.8 + a) * 0.35;
          }
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          if (targetOpen === 1) {
            // Bloom phase: 3-way toxic spore fan barrage!
            e.attackTimer = 2.0;
            this.spawnProjectile('web', e.group.position.clone().add(new THREE.Vector3(-2.0, 0.5, 1.5)));
            this.spawnProjectile('missile', e.group.position.clone().add(new THREE.Vector3(0, 0.5, 1.8)));
            this.spawnProjectile('web', e.group.position.clone().add(new THREE.Vector3(2.0, 0.5, 1.5)));
          } else {
            // Guard phase: single toxic pod + pollinator wasp
            e.attackTimer = 2.2;
            this.spawnProjectile('web', e.group.position.clone().add(new THREE.Vector3(0, 0.4, 1.6)));
          }
        }
      } else if (e.kind === 'centipede-titan' && e.bossStyle === 'dune-scorpion') {
        // === DUNE-SCORPION: 3 FULL-REFILL BARS + SOLAR SPARKY COILS (P2) + SANDSTORM BLACKOUT (P3) ===
        if (e.bossPhase === 2) {
          if (!e.orbActive) {
            e.orbCooldown = (e.orbCooldown ?? 2.0) - dt;
            if (e.sparkyCoils) {
              for (const coil of e.sparkyCoils) {
                coil.visible = false;
              }
            }
            e.sparkyStage = 0;
            if (e.orbCooldown <= 0 && e.orbMesh) {
              e.orbActive = true;
              e.orbHp = e.orbMaxHp ?? 18;
              e.orbTimer = e.orbMaxTimer ?? 6.5;
              e.orbMesh.visible = true;
              this.cb.onBijudamaStart?.();
            }
          } else if (e.orbMesh) {
            e.orbTimer = (e.orbTimer ?? 0) - dt;
            const chargeProgress = 1 - Math.max(0, e.orbTimer / (e.orbMaxTimer ?? 6.5));
            const stage = chargeProgress >= 0.66 ? 3 : chargeProgress >= 0.33 ? 2 : 1;
            e.sparkyStage = stage;
            if (e.sparkyCoils) {
              const coilColors = [0xfbbf24, 0xf97316, 0xff2a00];
              for (let c = 0; c < e.sparkyCoils.length; c++) {
                const coil = e.sparkyCoils[c];
                coil.visible = c < stage;
                if (coil.visible) {
                  const mat = coil.material as THREE.MeshBasicMaterial;
                  mat.color.setHex(Math.sin(e.age * (18 + stage * 8)) > -0.2 ? coilColors[c] : 0xfff3c4);
                  coil.scale.setScalar(1.0 + Math.sin(e.age * 24 + c) * 0.08);
                }
              }
            }
            const s = 0.28 + chargeProgress * 1.3 + Math.sin(e.age * (18 + stage * 10)) * 0.07;
            e.orbMesh.scale.setScalar(s);
            e.orbMesh.rotation.y += dt * (2.5 + stage * 2.0);
            e.orbMesh.rotation.x += dt * (1.8 + stage * 1.4);
            if (e.orbTimer <= 0) {
              e.orbActive = false;
              e.orbMesh.visible = false;
              e.sparkyStage = 0;
              e.orbCooldown = 6.2;
              if (e.sparkyCoils) {
                for (const coil of e.sparkyCoils) {
                  coil.visible = false;
                }
              }
              this.cb.onBijudamaFailed?.(e.orbMesh.getWorldPosition(new THREE.Vector3()));
            }
          }
        }

        if (e.bossPhase === 3) {
          e.blackoutCooldown = (e.blackoutCooldown ?? 10.0) - dt;
          if (e.blackoutCooldown <= 0) {
            e.blackoutCooldown = 11.5;
            this.cb.onBlackoutTrigger?.();
          }
        }

        // Smooth heavy-predator patrol weave with banking roll, pitch, yaw & roaring attack telegraph!
        const prevX = e.group.position.x;
        const swayAmp = e.orbActive ? 2.0 : 5.8;
        const targetX = THREE.MathUtils.clamp(Math.sin(e.age * 1.15) * swayAmp + (e.orbActive ? 0 : Math.sin(e.age * 2.3) * 1.1), -7.2, 7.2);
        e.group.position.x = THREE.MathUtils.damp(e.group.position.x, targetX, 3.2, dt);

        // Smooth weighted stride/wing-lift arc (NO stiff Math.abs V-bounce!)
        const stridePhase = Math.sin(e.age * (e.orbActive ? 3.8 : 2.1));
        const roarLift = e.orbActive ? 0.85 + Math.sin(e.age * 6.5) * 0.18 : 0;
        const atkWindup = !e.orbActive && e.attackTimer < 0.72 ? (0.72 - e.attackTimer) / 0.72 : 0;
        const atkEase = atkWindup * atkWindup * (3 - 2 * atkWindup);

        const targetY = 3.15 + stridePhase * 0.42 + roarLift + atkEase * 0.65;
        const targetZ = -21 + Math.sin(e.age * 0.65) * (e.orbActive ? 1.2 : 2.8) - atkEase * 1.4;
        e.group.position.y = THREE.MathUtils.damp(e.group.position.y, targetY, 4.5, dt);
        e.group.position.z = THREE.MathUtils.damp(e.group.position.z, targetZ, 3.5, dt);

        // Dynamic banking roll, yaw toward player, furious roar pitch-up & charge tremor!
        const velX = (e.group.position.x - prevX) / Math.max(dt, 0.001);
        const furyShake = e.orbActive ? Math.sin(e.age * 38) * 0.035 : atkEase > 0.25 ? Math.sin(e.age * 26) * 0.025 : 0;
        e.group.rotation.z = THREE.MathUtils.damp(e.group.rotation.z, THREE.MathUtils.clamp(-velX * 0.055, -0.26, 0.26) + furyShake, 6, dt);
        e.group.rotation.y = THREE.MathUtils.damp(e.group.rotation.y, THREE.MathUtils.clamp(-e.group.position.x * 0.06, -0.35, 0.35), 5, dt);
        e.group.rotation.x = THREE.MathUtils.damp(
          e.group.rotation.x,
          -atkEase * 0.22 - (e.orbActive ? 0.24 : 0) + Math.cos(e.age * 2.1) * 0.06,
          6,
          dt
        );

        if (e.arms && e.arms.length >= 2) {
          const snap = Math.sin(e.age * 7) * 0.25;
          e.arms[0].rotation.y = snap;
          e.arms[1].rotation.y = -snap;
        }
        if (e.mixer && e.wyvernActions && e.wyvernActions.length > 0) {
          // Cross-fade between the 3 real rigged Diabolos animations based on combat state
          const wantClip =
            (e.orbActive || atkEase > 0.35) && e.wyvernActions.length > 1
              ? 1
              : e.bossPhase && e.bossPhase >= 2 && e.wyvernActions.length > 2
              ? 2
              : 0;
          if (e.wyvernActiveClip !== wantClip) {
            const prev = e.wyvernActiveClip !== undefined ? e.wyvernActions[e.wyvernActiveClip] : undefined;
            const next = e.wyvernActions[wantClip];
            if (prev) prev.fadeOut(0.28);
            next.reset().fadeIn(0.28).play();
            e.wyvernActiveClip = wantClip;
          }
          e.mixer.timeScale = e.orbActive ? 1.25 : e.bossPhase === 3 ? 1.15 : 1.0;
          e.mixer.update(dt);
        }
        if (e.legs && e.legs[0]) {
          e.legs[0].rotation.x = THREE.MathUtils.lerp(0.0, 0.55, e.orbActive ? 0.9 : 0.15);
        }

        if (!e.orbActive) {
          e.attackTimer -= dt;
          if (e.attackTimer <= 0) {
            e.attackTimer = e.bossPhase === 3 ? 1.75 : 2.3;
            this.spawnProjectile('missile', e.group.position.clone().add(new THREE.Vector3(-2.4, 0.4, 1.8)));
            this.spawnProjectile('missile', e.group.position.clone().add(new THREE.Vector3(2.4, 0.4, 1.8)));
            this.cb.onBossShoot?.();
          }
        }
      } else if (e.kind === 'centipede-titan' && e.bossStyle === 'frost-owl') {
        // === FROST-OWL UNIQUE MECHANIC: Soaring Crystal Rain <-> High-Speed Dive Swoop ===
        e.phaseTimer = (e.phaseTimer ?? 3.6) - dt;
        const diving = (e.petalOpen ?? 0) > 0.5;
        let targetDive = diving ? 1 : 0;
        if (e.phaseTimer <= 0) {
          targetDive = diving ? 0 : 1;
          e.phaseTimer = targetDive === 1 ? 2.4 : 3.6;
        }
        e.petalOpen = THREE.MathUtils.lerp(e.petalOpen ?? 0, targetDive, dt * 3.5);

        e.group.position.x = Math.sin(e.age * (diving ? 2.4 : 1.35)) * 6.2;
        e.group.position.y = THREE.MathUtils.lerp(6.4, 2.9, e.petalOpen) + Math.sin(e.age * 3.2) * 0.4;
        e.group.position.z = THREE.MathUtils.lerp(-26, -14.5, e.petalOpen);

        if (e.wings && e.wings.length >= 2) {
          const flap = Math.sin(e.age * (diving ? 12 : 6.5)) * (diving ? 0.25 : 0.62);
          e.wings[0].rotation.z = flap;
          e.wings[1].rotation.z = -flap;
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = targetDive === 1 ? 1.5 : 2.1;
          // Crystal shard rain volley
          for (const ox of [-2.4, 0, 2.4]) {
            this.spawnProjectile('web', e.group.position.clone().add(new THREE.Vector3(ox, -0.5, 1.4)));
          }
        }
      } else if (e.kind === 'centipede-titan') {
        // === 3 FULL-REFILL HP BARS CYBERCITY CENTIPEDE TITAN ===
        // Phase 2 & Phase 3: Repeating Critical Impact / Sparky-Style Energy Orb Attacks!
        if (e.bossPhase === 2 || e.bossPhase === 3) {
          if (!e.orbActive) {
            e.orbCooldown = (e.orbCooldown ?? 2.0) - dt;
            if (e.sparkyCoils) {
              for (const coil of e.sparkyCoils) {
                coil.visible = false;
              }
            }
            e.sparkyStage = 0;
            if (e.orbCooldown <= 0 && e.orbMesh) {
              e.orbActive = true;
              e.orbHp = e.orbMaxHp ?? 18;
              e.orbTimer = e.orbMaxTimer ?? 3.6;
              e.orbMesh.visible = true;
              this.cb.onBijudamaStart?.();
            }
          } else if (e.orbMesh) {
            e.orbTimer = (e.orbTimer ?? 0) - dt;
            const chargeProgress = 1 - Math.max(0, e.orbTimer / (e.orbMaxTimer ?? 3.6));
            // Sequential electric ignition: Coil 1 -> Coil 2 -> Coil 3!
            const stage = chargeProgress >= 0.66 ? 3 : chargeProgress >= 0.33 ? 2 : 1;
            e.sparkyStage = stage;

            if (e.sparkyCoils) {
              const coilColors = [0x2dff6e, 0xfbbf24, 0xff0055];
              for (let c = 0; c < e.sparkyCoils.length; c++) {
                const coil = e.sparkyCoils[c];
                coil.visible = c < stage;
                if (coil.visible) {
                  const mat = coil.material as THREE.MeshBasicMaterial;
                  const pulse = Math.sin(e.age * (24 + stage * 10)) > -0.25;
                  mat.color.setHex(pulse ? coilColors[c] : 0xffffff);
                  coil.scale.setScalar(1.0 + chargeProgress * 0.25 + Math.sin(e.age * 32 + c) * 0.12);
                  coil.rotation.z += dt * (4 + stage * 2.5);
                }
              }
            }

            const shake = Math.pow(chargeProgress, 2) * 0.22;
            const s = 0.32 + Math.pow(chargeProgress, 0.85) * 1.48 + Math.sin(e.age * (26 + stage * 12)) * 0.09;
            e.orbMesh.scale.setScalar(s);
            e.orbMesh.position.x = (Math.random() - 0.5) * shake;
            e.orbMesh.position.y = 0.1 + (Math.random() - 0.5) * shake;
            e.orbMesh.rotation.y += dt * (4.5 + stage * 3.8);
            e.orbMesh.rotation.x += dt * (3.2 + stage * 2.4);

            if (e.orbTimer <= 0) {
              // Coil 3/3 maxed -> MASSIVE CRITICAL IMPACT DISCHARGE!
              e.orbActive = false;
              e.orbMesh.visible = false;
              e.sparkyStage = 0;
              e.orbCooldown = e.bossPhase === 3 ? 3.2 : 3.8;
              if (e.sparkyCoils) {
                for (const coil of e.sparkyCoils) {
                  coil.visible = false;
                }
              }
              this.cb.onBijudamaFailed?.(e.orbMesh.getWorldPosition(new THREE.Vector3()));
            }
          }
        }

        // Phase 3: Black Venom Ink Spray Attack with realistic coil-back -> lunge -> head-shake animation!
        let sprayZ = 0;
        let sprayY = 0;
        let sprayPitch = 0;
        let sprayShakeX = 0;
        if (e.bossPhase === 3) {
          if ((e.inkSprayTimer ?? 0) > 0) {
            e.inkSprayTimer = Math.max(0, (e.inkSprayTimer ?? 0) - dt);
            const st = 1 - (e.inkSprayTimer / 1.6); // 0 -> 1
            if (st < 0.35) {
              // Coil back & rear head high (telegraph)
              const u = st / 0.35;
              const ease = u * u * (3 - 2 * u);
              sprayZ = -3.8 * ease;
              sprayY = 1.6 * ease;
              sprayPitch = -0.36 * ease;
            } else if (st < 0.72) {
              // Lunge straight forward & shake head violently while spraying black ink!
              const u = (st - 0.35) / 0.37;
              const ease = 1 - Math.pow(1 - u, 3);
              sprayZ = THREE.MathUtils.lerp(-3.8, 7.2, ease);
              sprayY = THREE.MathUtils.lerp(1.6, -0.3, ease);
              sprayPitch = THREE.MathUtils.lerp(-0.36, 0.28, ease);
              sprayShakeX = Math.sin(e.age * 48) * 1.15;
              if (!e.inkFired && u > 0.25) {
                e.inkFired = true;
                this.cb.onBlackoutTrigger?.();
              }
            } else {
              // Smooth recovery back to patrol lane
              const u = (st - 0.72) / 0.28;
              const ease = u * u * (3 - 2 * u);
              sprayZ = THREE.MathUtils.lerp(7.2, 0, ease);
              sprayY = THREE.MathUtils.lerp(-0.3, 0, ease);
              sprayPitch = THREE.MathUtils.lerp(0.28, 0, ease);
            }
          } else {
            e.blackoutCooldown = (e.blackoutCooldown ?? 9.0) - dt;
            if (e.blackoutCooldown <= 0 && !e.orbActive) {
              e.blackoutCooldown = 11.5;
              e.inkSprayTimer = 1.6;
              e.inkFired = false;
            }
          }
        }

        // Slow & lock closer to center when charging Bijudama so both players can focus-fire it
        const swayAmp = e.orbActive ? 1.8 : 5.2;
        e.group.position.x = THREE.MathUtils.lerp(e.group.position.x, Math.sin(e.age * 1.4) * swayAmp, dt * 3.5) + sprayShakeX * 0.25;
        // Keep Feral Taotie legs clearly above the asphalt (legs extend ~2.6 units downward)
        e.group.position.y = Math.max(3.55, 4.25 + Math.cos(e.age * 1.9) * (e.orbActive ? 0.35 : 0.75) + sprayY);
        e.group.position.z = -20 + Math.sin(e.age * 0.8) * (e.orbActive ? 1.0 : 4) + sprayZ;

        if (e.segments) {
          for (let s = 0; s < e.segments.length; s++) {
            const seg = e.segments[s];
            const phase = e.age * 3.4 - s * 0.58;
            const legRipple = Math.sin(e.age * (e.orbActive ? 14.0 : 10.5) - s * 1.15);
            seg.position.x = Math.sin(phase) * (e.orbActive ? 0.85 : 1.25 + s * 0.12);
            seg.position.y =
              (s === 0 && e.orbActive ? 0.45 : 0) +
              Math.cos(e.age * 2.6 - s * 0.45) * (0.42 + s * 0.05) +
              legRipple * 0.08;
            seg.rotation.y = Math.cos(phase) * 0.28 + (s === 0 ? sprayShakeX * 0.22 : 0);
            seg.rotation.z = -Math.sin(phase) * 0.15 + legRipple * 0.12;
            seg.rotation.x =
              (s === 0 && e.orbActive ? -0.22 : s === 0 ? sprayPitch : 0) +
              Math.sin(e.age * 2.6 - s * 0.45) * 0.1;
          }
        }
        if (e.eagleFeathers) {
          updateEagleFeathers(e.eagleFeathers, e.age);
        }
        if (e.legs) {
          for (let l = 0; l < e.legs.length; l++) {
            const side = l % 2 === 0 ? -1 : 1;
            e.legs[l].rotation.z = side * (-0.45 + Math.sin(e.age * 14 + l * 0.7) * 0.28);
          }
        }

        if (!e.orbActive) {
          e.attackTimer -= dt;
          if (e.attackTimer <= 0) {
            e.attackTimer = e.bossPhase === 3 ? 1.65 : 2.1;
            this.spawnProjectile('missile', e.group.position.clone().add(new THREE.Vector3(0, 0.5, 1)));
          }
        }
      }
    }
    this.updateContactShadows();

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.z += 7 * dt;

      if (p.pos.z >= -1.8) {
        if (!shockShieldActive) {
          this.cb.onDamageHull(p.damage, p.kind === 'web' ? 'web' : 'missile');
        }
        this.unregisterObjectMeshes(p.mesh);
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Update shootable floating power-ups
    for (let i = this.powerups.length - 1; i >= 0; i--) {
      const pu = this.powerups[i];
      pu.age += dt;
      pu.group.position.z += 9.5 * dt;
      pu.group.position.x = THREE.MathUtils.clamp(pu.baseX + Math.sin(pu.age * 2.4) * 1.4, -5.2, 5.2);
      pu.group.position.y += Math.sin(pu.age * 4.5) * 0.4 * dt;
      pu.group.children[0].rotation.y += dt * 2.2;
      pu.group.children[1].rotation.z -= dt * 3.0;
      if (pu.group.position.z > -2.2) {
        this.unregisterObjectMeshes(pu.group);
        this.scene.remove(pu.group);
        this.powerups.splice(i, 1);
      }
    }
  }
}
