import * as THREE from 'three';

interface Bolt {
  group: THREE.Group;
  coreMat: THREE.MeshBasicMaterial;
  auraMat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface MuzzleFlash {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
}

interface Spark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface LightningArc {
  line: THREE.Line;
  life: number;
}

export class ParticleSystem {
  private scene: THREE.Scene;
  private bolts: Bolt[] = [];
  private boltPool: Bolt[] = [];
  private flashes: MuzzleFlash[] = [];
  private flashPool: MuzzleFlash[] = [];
  private sparks: Spark[] = [];
  private arcs: LightningArc[] = [];

  private boltCoreGeo = new THREE.CylinderGeometry(0.036, 0.022, 1, 10);
  private boltAuraGeo = new THREE.CylinderGeometry(0.11, 0.06, 1, 10);
  private flashGeo = new THREE.SphereGeometry(0.28, 10, 8);
  private sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  private sparkMats = new Map<number, THREE.MeshBasicMaterial>();
  private arcMat = new THREE.LineBasicMaterial({ color: 0x00f3ff, transparent: true, opacity: 0.9 });

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.boltCoreGeo.rotateX(Math.PI / 2);
    this.boltAuraGeo.rotateX(Math.PI / 2);
  }

  private getSparkMat(colorHex: number): THREE.MeshBasicMaterial {
    let mat = this.sparkMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.sparkMats.set(colorHex, mat);
    }
    return mat;
  }

  public spawnPlasmaBolt(from: THREE.Vector3, to: THREE.Vector3, colorHex: number, electric: boolean): void {
    // Hard cap active bolts to prevent stutter during 2P full-auto fire
    if (this.bolts.length >= 28) {
      const oldest = this.bolts.shift()!;
      oldest.group.visible = false;
      this.boltPool.push(oldest);
    }

    const boltColor = electric ? 0xffbe0b : colorHex;
    const dist = Math.max(1, from.distanceTo(to));
    const widthMult = electric ? 1.45 : 1.0;

    // Reuse pooled bolt objects to avoid GC & material churn during 2P boss fights
    let bolt = this.boltPool.pop();
    if (!bolt) {
      const group = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const auraMat = new THREE.MeshBasicMaterial({
        color: boltColor,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      group.add(new THREE.Mesh(this.boltCoreGeo, coreMat));
      group.add(new THREE.Mesh(this.boltAuraGeo, auraMat));
      this.scene.add(group);
      bolt = { group, coreMat, auraMat, life: 0.11, maxLife: 0.11 };
    }

    bolt.auraMat.color.setHex(boltColor);
    bolt.coreMat.opacity = 0.92;
    bolt.auraMat.opacity = 0.42;
    bolt.life = 0.11;
    bolt.maxLife = 0.11;
    bolt.group.scale.set(widthMult, widthMult, dist);
    bolt.group.position.copy(from).lerp(to, 0.5);
    bolt.group.lookAt(to);
    bolt.group.visible = true;
    this.bolts.push(bolt);

    // Reuse pooled additive muzzle flare pulse
    if (this.flashes.length >= 12) {
      const oldFlash = this.flashes.shift()!;
      oldFlash.mesh.visible = false;
      this.flashPool.push(oldFlash);
    }
    let flash = this.flashPool.pop();
    if (!flash) {
      const mat = new THREE.MeshBasicMaterial({
        color: boltColor,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.flashGeo, mat);
      this.scene.add(mesh);
      flash = { mesh, mat, life: 0.075, maxLife: 0.075 };
    }
    flash.mat.color.setHex(boltColor);
    flash.mat.opacity = 0.52;
    flash.life = 0.075;
    flash.maxLife = 0.075;
    flash.mesh.position.copy(from);
    flash.mesh.scale.setScalar(electric ? 1.25 : 0.9);
    flash.mesh.visible = true;
    this.flashes.push(flash);
  }

  public spawnExplosion(pos: THREE.Vector3, colorHex: number, count = 10, scale = 1): void {
    // Cap total sparks for consistent 60 FPS on laptops
    const allowed = Math.min(count, Math.max(0, 72 - this.sparks.length));
    for (let i = 0; i < allowed; i++) {
      const mat = this.getSparkMat(i % 3 === 0 ? 0xffbe0b : colorHex);
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(scale * (0.65 + Math.random() * 0.75));
      this.scene.add(mesh);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 22 * scale,
        (Math.random() - 0.2) * 18 * scale,
        (Math.random() - 0.5) * 22 * scale
      );
      this.sparks.push({
        mesh,
        vel,
        life: 0.28 + Math.random() * 0.22,
        maxLife: 0.5,
      });
    }
  }

  public spawnLightningArc(from: THREE.Vector3, to: THREE.Vector3): void {
    if (this.arcs.length > 8) return;
    const pts: THREE.Vector3[] = [];
    const segments = 5;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = new THREE.Vector3().lerpVectors(from, to, t);
      if (i > 0 && i < segments) {
        p.x += (Math.random() - 0.5) * 1.4;
        p.y += (Math.random() - 0.5) * 1.4;
        p.z += (Math.random() - 0.5) * 1.4;
      }
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const line = new THREE.Line(geo, this.arcMat);
    this.scene.add(line);
    this.arcs.push({ line, life: 0.12 });
  }

  public update(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.group.visible = false;
        this.boltPool.push(b);
        this.bolts.splice(i, 1);
      } else {
        const s = b.life / b.maxLife;
        const ease = s * s;
        b.group.scale.x = Math.max(0.15, s * 1.15);
        b.group.scale.y = Math.max(0.15, s * 1.15);
        b.coreMat.opacity = 0.92 * ease;
        b.auraMat.opacity = 0.42 * s;
      }
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        f.mesh.visible = false;
        this.flashPool.push(f);
        this.flashes.splice(i, 1);
      } else {
        const s = f.life / f.maxLife;
        f.mesh.scale.setScalar(0.55 + (1 - s) * 1.15);
        f.mat.opacity = 0.52 * s * s;
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      s.vel.y -= 28 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += 8 * dt;
      s.mesh.rotation.y += 8 * dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.sparks.splice(i, 1);
      } else {
        const k = Math.max(0.1, s.life / s.maxLife);
        s.mesh.scale.multiplyScalar(0.96 + 0.04 * k);
      }
    }

    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.life -= dt;
      if (a.life <= 0) {
        this.scene.remove(a.line);
        a.line.geometry.dispose();
        this.arcs.splice(i, 1);
      }
    }
  }

  public clear(): void {
    for (const b of this.bolts) {
      b.group.visible = false;
      this.boltPool.push(b);
    }
    for (const f of this.flashes) {
      f.mesh.visible = false;
      this.flashPool.push(f);
    }
    for (const s of this.sparks) this.scene.remove(s.mesh);
    for (const a of this.arcs) {
      this.scene.remove(a.line);
      a.line.geometry.dispose();
    }
    this.bolts = [];
    this.flashes = [];
    this.sparks = [];
    this.arcs = [];
  }
}
