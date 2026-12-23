import * as THREE from 'three';
import { EnemyKind } from './types';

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
  segments?: THREE.Group[];
  wings?: THREE.Object3D[];
  legs?: THREE.Object3D[];
  arms?: THREE.Object3D[];
  coreRing?: THREE.Object3D;
}

export interface EnemyProjectile {
  id: number;
  kind: 'web' | 'missile';
  mesh: THREE.Mesh;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  hp: number;
}

export interface PowerUpEntity {
  id: number;
  kind: 'repair' | 'emp-mini';
  group: THREE.Group;
  age: number;
  baseX: number;
}

export interface EnemyCallbacks {
  onDamageHull: (amount: number) => void;
  onSpawnExplosion: (pos: THREE.Vector3, color: number, count?: number, scale?: number) => void;
  onEnemyDestroyed: (enemy: EnemyEntity) => void;
}

let nextEntityId = 1;

export class EnemyManager {
  private scene: THREE.Scene;
  private cb: EnemyCallbacks;
  public enemies: EnemyEntity[] = [];
  public projectiles: EnemyProjectile[] = [];
  public powerups: PowerUpEntity[] = [];
  public hitMeshes: THREE.Object3D[] = [];

  constructor(scene: THREE.Scene, cb: EnemyCallbacks) {
    this.scene = scene;
    this.cb = cb;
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

  public spawnByteSwarm(count = 4): void {
    for (let i = 0; i < count; i++) {
      const id = nextEntityId++;
      const g = new THREE.Group();

      const shellMat = new THREE.MeshStandardMaterial({
        color: 0x161d34,
        metalness: 0.85,
        roughness: 0.25,
      });
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 1), shellMat);
      body.scale.set(1.05, 0.62, 1.4);
      g.add(body);
      this.registerHitMesh(body, id, false);

      // Rear carapace glow plate
      const rearPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.28, 0.45),
        new THREE.MeshBasicMaterial({ color: 0xff003c })
      );
      rearPlate.position.set(0, 0.14, -0.58);
      g.add(rearPlate);
      this.registerHitMesh(rearPlate, id, true);

      // Glowing eyes & antennae
      const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffbe0b });
      for (const sx of [-0.26, 0.26]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), eyeMat);
        eye.position.set(sx, 0.1, 0.68);
        g.add(eye);
        this.registerHitMesh(eye, id, true);

        const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 5), eyeMat);
        ant.position.set(sx * 1.1, 0.34, 0.72);
        ant.rotation.x = 0.65;
        ant.rotation.z = sx * -0.45;
        g.add(ant);
      }

      // Flapping articulated wings
      const wings: THREE.Object3D[] = [];
      const wingMat = new THREE.MeshBasicMaterial({
        color: 0xff003c,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
      });
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.4, 0.22, -0.05);
        const blade = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.48), wingMat);
        blade.position.set(side * 0.58, 0, 0);
        blade.rotation.x = -Math.PI / 2;
        pivot.add(blade);
        g.add(pivot);
        wings.push(pivot);
      }

      const startPos = new THREE.Vector3(
        (Math.random() - 0.5) * 18,
        2.5 + Math.random() * 5,
        -48 - Math.random() * 20
      );
      g.position.copy(startPos);
      this.scene.add(g);

      this.enemies.push({
        id,
        kind: 'byte-swarm',
        group: g,
        hp: 2,
        maxHp: 2,
        scoreValue: 150,
        age: Math.random() * 3,
        latched: false,
        latchOffset: new THREE.Vector3((Math.random() - 0.5) * 2.2, 1.7 + Math.random() * 1.1, -3.6 - Math.random() * 0.45),
        attackTimer: 1.6,
        basePos: startPos.clone(),
        flankSide: Math.random() < 0.5 ? -1 : 1,
        hitFlash: 0,
        wings,
      });
    }
  }

  public spawnVoltSpider(): void {
    const id = nextEntityId++;
    const g = new THREE.Group();

    const chassisMat = new THREE.MeshStandardMaterial({ color: 0x151b32, metalness: 0.85, roughness: 0.22 });
    const trimMat = new THREE.MeshBasicMaterial({ color: 0x00f3ff });

    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.95, 12, 12), chassisMat);
    torso.scale.set(1.15, 0.72, 1.25);
    g.add(torso);
    this.registerHitMesh(torso, id, false);

    // Front glowing visor eyes
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.2), trimMat);
    visor.position.set(0, 0.05, 1.05);
    g.add(visor);
    this.registerHitMesh(visor, id, false);

    // Weakpoint: Pulsing Purple Battery Core + Energy Ring on back
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xb026ff });
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.66, 1), coreMat);
    core.position.set(0, 0.72, -0.15);
    g.add(core);
    this.registerHitMesh(core, id, true);

    const coreRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.88, 0.07, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xdf80ff })
    );
    coreRing.position.set(0, 0.72, -0.15);
    coreRing.rotation.x = Math.PI / 2;
    g.add(coreRing);

    // 8 Articulated animated mechanical legs
    const legs: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const zOff = -0.65 + i * 0.44;
      for (const side of [-1, 1]) {
        const pivot = new THREE.Group();
        pivot.position.set(side * 0.75, 0.05, zOff);

        const upperLeg = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.16, 0.16), chassisMat);
        upperLeg.position.set(side * 0.48, 0.18, 0);
        upperLeg.rotation.z = side * 0.35;
        pivot.add(upperLeg);
        this.registerHitMesh(upperLeg, id, false);

        const lowerLeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.15, 0.14), trimMat);
        lowerLeg.position.set(side * 0.96, -0.32, 0);
        lowerLeg.rotation.z = side * -0.25;
        pivot.add(lowerLeg);

        g.add(pivot);
        legs.push(pivot);
      }
    }

    const startPos = new THREE.Vector3((Math.random() - 0.5) * 12, 6 + Math.random() * 3, -36 - Math.random() * 10);
    g.position.copy(startPos);
    this.scene.add(g);

    this.enemies.push({
      id,
      kind: 'volt-spider',
      group: g,
      hp: 8,
      maxHp: 8,
      scoreValue: 450,
      age: 0,
      latched: false,
      latchOffset: new THREE.Vector3(),
      attackTimer: 2.2,
      basePos: startPos.clone(),
      flankSide: Math.random() < 0.5 ? -1 : 1,
      hitFlash: 0,
      legs,
      coreRing,
    });
  }

  public spawnMantisRipper(side: -1 | 1 = Math.random() < 0.5 ? -1 : 1): void {
    const id = nextEntityId++;
    const g = new THREE.Group();

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x0e2922, metalness: 0.88, roughness: 0.2 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.65, 2.0), armorMat);
    g.add(body);
    this.registerHitMesh(body, id, false);

    // Hunched cyber thorax plate
    const thorax = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.4, 6), armorMat);
    thorax.position.set(0, 0.55, -0.75);
    thorax.rotation.x = -0.85;
    g.add(thorax);

    // Weakpoint: Glowing Optic Head
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff003c });
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), eyeMat);
    head.scale.set(1.2, 0.7, 1.0);
    head.position.set(0, 1.08, 0.68);
    g.add(head);
    this.registerHitMesh(head, id, true);

    // Animated Scythe Arms with glowing weakpoint joints
    const arms: THREE.Object3D[] = [];
    const jointMat = new THREE.MeshBasicMaterial({ color: 0xffbe0b });
    const bladeMat = new THREE.MeshBasicMaterial({ color: 0x00ff88 });
    for (const s of [-1, 1]) {
      const armPivot = new THREE.Group();
      armPivot.position.set(s * 0.85, 0.42, 0.62);

      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 10), jointMat);
      armPivot.add(joint);
      this.registerHitMesh(joint, id, true);

      const forearm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.24, 1.3), armorMat);
      forearm.position.set(s * 0.12, -0.25, 0.65);
      armPivot.add(forearm);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 2.3), bladeMat);
      blade.position.set(s * 0.12, -0.15, 1.75);
      blade.rotation.x = 0.28;
      armPivot.add(blade);
      this.registerHitMesh(blade, id, false);

      g.add(armPivot);
      arms.push(armPivot);
    }

    const startPos = new THREE.Vector3(side * 6.2, 2.0, -24);
    g.position.copy(startPos);
    this.scene.add(g);

    this.enemies.push({
      id,
      kind: 'mantis-ripper',
      group: g,
      hp: 10,
      maxHp: 10,
      scoreValue: 650,
      age: 0,
      latched: false,
      latchOffset: new THREE.Vector3(),
      attackTimer: 2.5,
      basePos: startPos.clone(),
      flankSide: side,
      hitFlash: 0,
      arms,
    });
  }

  public spawnCentipedeTitan(): EnemyEntity {
    const id = nextEntityId++;
    const g = new THREE.Group();
    const segments: THREE.Group[] = [];
    const legs: THREE.Object3D[] = [];

    const armorMat = new THREE.MeshStandardMaterial({ color: 0x1e0b15, metalness: 0.88, roughness: 0.22 });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xff003c });
    const spineMat = new THREE.MeshBasicMaterial({ color: 0xff6b00 });
    const mandiblesMat = new THREE.MeshBasicMaterial({ color: 0xffbe0b });

    const numSegs = 8;
    for (let i = 0; i < numSegs; i++) {
      const seg = new THREE.Group();
      const radius = i === 0 ? 1.95 : 1.55 - i * 0.08;
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 2.2, 10), armorMat);
      shell.rotation.x = Math.PI / 2;
      seg.add(shell);
      this.registerHitMesh(shell, id, false);

      // Dorsal armor spine
      const spine = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.35, 5), spineMat);
      spine.position.set(0, radius + 0.45, 0);
      seg.add(spine);

      // Weakpoint: Glowing red chest core
      const core = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.65, 12, 12), coreMat);
      core.position.set(0, -0.2, 0.72);
      seg.add(core);
      this.registerHitMesh(core, id, true);

      // Animated lateral legs per segment
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.22, 0.28), spineMat);
        leg.position.set(side * (radius + 0.65), -0.35, 0);
        leg.rotation.z = side * -0.45;
        seg.add(leg);
        legs.push(leg);
      }

      if (i === 0) {
        for (const s of [-1, 1]) {
          const mand = new THREE.Mesh(new THREE.ConeGeometry(0.38, 2.2, 6), mandiblesMat);
          mand.rotation.x = Math.PI / 2;
          mand.position.set(s * 1.15, -0.05, 1.8);
          seg.add(mand);
          this.registerHitMesh(mand, id, true);
        }
      }

      seg.position.set(0, 0, -i * 2.55);
      g.add(seg);
      segments.push(seg);
    }

    const startPos = new THREE.Vector3(0, 3.6, -28);
    g.position.copy(startPos);
    this.scene.add(g);

    const boss: EnemyEntity = {
      id,
      kind: 'centipede-titan',
      group: g,
      hp: 140,
      maxHp: 140,
      scoreValue: 5000,
      age: 0,
      latched: false,
      latchOffset: new THREE.Vector3(),
      attackTimer: 2.6,
      basePos: startPos.clone(),
      flankSide: 1,
      hitFlash: 0,
      segments,
      legs,
    };
    this.enemies.push(boss);
    return boss;
  }

  private spawnProjectile(kind: 'web' | 'missile', origin: THREE.Vector3): void {
    const id = nextEntityId++;
    const color = kind === 'web' ? 0x00f3ff : 0xff003c;
    const geo =
      kind === 'web'
        ? new THREE.OctahedronGeometry(0.58, 0)
        : new THREE.ConeGeometry(0.34, 1.4, 6);
    if (kind === 'missile') geo.rotateX(Math.PI / 2);

    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color, wireframe: kind === 'web' })
    );
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.registerProjectileMesh(mesh, id);

    const target = new THREE.Vector3((Math.random() - 0.5) * 1.6, 1.8, -1.5);
    const speed = kind === 'web' ? 18 : 22;
    const vel = target.sub(origin).normalize().multiplyScalar(speed);

    this.projectiles.push({
      id,
      kind,
      mesh,
      pos: origin.clone(),
      vel,
      damage: kind === 'web' ? 7 : 12,
      hp: kind === 'web' ? 1 : 2,
    });
  }

  public damageEnemy(enemyId: number, damage: number, isWeakPoint: boolean): { hit: boolean; killed: boolean; crit: boolean; pos: THREE.Vector3 } {
    const idx = this.enemies.findIndex((e) => e.id === enemyId);
    if (idx === -1) return { hit: false, killed: false, crit: false, pos: new THREE.Vector3() };

    const enemy = this.enemies[idx];
    const finalDmg = isWeakPoint ? damage * 2.5 : damage;
    enemy.hp -= finalDmg;
    enemy.hitFlash = 0.1;

    const pos = enemy.group.position.clone();
    if (enemy.hp <= 0) {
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
    this.scene.remove(enemy.group);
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
    this.cb.onSpawnExplosion(pos, color, isBoss ? 48 : 18, isBoss ? 2.2 : 1.05);
    this.cb.onEnemyDestroyed(enemy);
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
    projSnap: { id: number; kind: 'web' | 'missile'; x: number; y: number; z: number }[]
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

    for (const s of enemiesSnap) {
      let existing = this.enemies.find((e) => e.id === s.id);
      if (!existing) {
        if (s.kind === 'byte-swarm') this.spawnByteSwarm(1);
        else if (s.kind === 'volt-spider') this.spawnVoltSpider();
        else if (s.kind === 'mantis-ripper') this.spawnMantisRipper();
        else if (s.kind === 'centipede-titan') this.spawnCentipedeTitan();
        existing = this.enemies[this.enemies.length - 1];
        if (existing) existing.id = s.id;
      }
      if (existing) {
        existing.group.position.lerp(new THREE.Vector3(s.x, s.y, s.z), 0.45);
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
    for (const ps of projSnap) {
      let existingP = this.projectiles.find((p) => p.id === ps.id);
      if (!existingP) {
        this.spawnProjectile(ps.kind, new THREE.Vector3(ps.x, ps.y, ps.z));
        existingP = this.projectiles[this.projectiles.length - 1];
        if (existingP) existingP.id = ps.id;
      }
      if (existingP) {
        existingP.pos.set(ps.x, ps.y, ps.z);
        existingP.mesh.position.set(ps.x, ps.y, ps.z);
      }
    }
  }

  public updateVisualsOnly(dt: number): void {
    for (const e of this.enemies) {
      e.age += dt;
      if (e.wings) {
        const flap = Math.sin(e.age * 42) * 0.68;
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
      if (e.arms) {
        const swing = Math.sin(e.age * 5) * 0.25;
        e.arms[0].rotation.x = swing;
        e.arms[1].rotation.x = -swing * 0.85;
      }
      if (e.segments) {
        for (let s = 0; s < e.segments.length; s++) {
          const seg = e.segments[s];
          seg.position.x = Math.sin(e.age * 3.2 - s * 0.55) * 1.45;
          seg.position.y = Math.cos(e.age * 2.5 - s * 0.4) * 0.65;
        }
      }
      if (e.legs && e.kind === 'centipede-titan') {
        for (let l = 0; l < e.legs.length; l++) {
          const side = l % 2 === 0 ? -1 : 1;
          e.legs[l].rotation.z = side * (-0.45 + Math.sin(e.age * 14 + l * 0.7) * 0.25);
        }
      }
    }
    for (const p of this.projectiles) {
      p.mesh.rotation.z += 7 * dt;
    }
  }

  public update(dt: number, shockShieldActive: boolean): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      e.age += dt;
      if (e.hitFlash > 0) e.hitFlash -= dt;

      if (e.kind === 'byte-swarm') {
        // High-speed wing buzz animation
        if (e.wings) {
          const flap = Math.sin(e.age * 42) * 0.68;
          e.wings[0].rotation.z = flap;
          e.wings[1].rotation.z = -flap;
        }
        if (!e.latched) {
          e.group.position.z += 15 * dt;
          e.group.position.x += Math.sin(e.age * 5) * 3.5 * dt;
          e.group.position.y = THREE.MathUtils.lerp(e.group.position.y, e.latchOffset.y, dt * 2.2);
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
            if (!shockShieldActive) this.cb.onDamageHull(4);
          }
        }
      } else if (e.kind === 'volt-spider') {
        e.group.position.z = THREE.MathUtils.lerp(e.group.position.z, -16, dt * 1.8);
        e.group.position.x = e.basePos.x + Math.sin(e.age * 2.2) * 3.2;
        e.group.position.y = 3.2 + Math.abs(Math.sin(e.age * 3.1)) * 2.4;
        e.group.lookAt(0, 2, 0);

        if (e.coreRing) {
          e.coreRing.rotation.z += dt * 3.8;
          e.coreRing.rotation.y += dt * 1.8;
        }
        if (e.legs) {
          for (let l = 0; l < e.legs.length; l++) {
            e.legs[l].rotation.z = Math.sin(e.age * 9 + l * 0.9) * 0.28;
          }
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 2.8;
          this.spawnProjectile('web', e.group.position.clone());
        }
      } else if (e.kind === 'mantis-ripper') {
        e.group.position.z = THREE.MathUtils.lerp(e.group.position.z, -8.5, dt * 3.0);
        const attackLunge = e.attackTimer < 0.45 ? -e.flankSide * 2.8 : 0;
        e.group.position.x = e.flankSide * 4.6 + attackLunge;
        e.group.position.y = 2.1 + Math.sin(e.age * 8) * 0.25;
        e.group.lookAt(0, 2, -1);

        // Animate scythe arms wind-up & slash
        if (e.arms) {
          const swing = e.attackTimer < 0.5 ? Math.sin(e.age * 24) * 0.95 : Math.sin(e.age * 5) * 0.25;
          e.arms[0].rotation.x = swing;
          e.arms[1].rotation.x = -swing * 0.85;
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 2.6;
          if (!shockShieldActive) this.cb.onDamageHull(8);
        }
      } else if (e.kind === 'centipede-titan') {
        e.group.position.x = Math.sin(e.age * 1.4) * 5.2;
        e.group.position.y = 3.4 + Math.cos(e.age * 1.9) * 1.1;
        e.group.position.z = -20 + Math.sin(e.age * 0.8) * 4;

        if (e.segments) {
          for (let s = 0; s < e.segments.length; s++) {
            const seg = e.segments[s];
            seg.position.x = Math.sin(e.age * 3.2 - s * 0.55) * 1.45;
            seg.position.y = Math.cos(e.age * 2.5 - s * 0.4) * 0.65;
          }
        }
        if (e.legs) {
          for (let l = 0; l < e.legs.length; l++) {
            const side = l % 2 === 0 ? -1 : 1;
            e.legs[l].rotation.z = side * (-0.45 + Math.sin(e.age * 14 + l * 0.7) * 0.25);
          }
        }

        e.attackTimer -= dt;
        if (e.attackTimer <= 0) {
          e.attackTimer = 2.1;
          this.spawnProjectile('missile', e.group.position.clone().add(new THREE.Vector3(0, 0.5, 1)));
        }
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.z += 7 * dt;

      if (p.pos.z >= -1.8) {
        if (!shockShieldActive) {
          this.cb.onDamageHull(p.damage);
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
      pu.group.position.x = pu.baseX + Math.sin(pu.age * 2.4) * 1.4;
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
