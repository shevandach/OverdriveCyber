import * as THREE from 'three';

interface Bolt {
  mesh: THREE.Mesh;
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
  private sparks: Spark[] = [];
  private arcs: LightningArc[] = [];

  private boltGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 5);
  private sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  private boltMats = new Map<number, THREE.MeshBasicMaterial>();
  private sparkMats = new Map<number, THREE.MeshBasicMaterial>();
  private arcMat = new THREE.LineBasicMaterial({ color: 0x00f3ff, transparent: true, opacity: 0.9 });

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.boltGeo.rotateX(Math.PI / 2);
  }

  private getBoltMat(colorHex: number): THREE.MeshBasicMaterial {
    let mat = this.boltMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.boltMats.set(colorHex, mat);
    }
    return mat;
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
    if (this.bolts.length > 28) {
      const oldest = this.bolts.shift()!;
      this.scene.remove(oldest.mesh);
    }

    const dist = from.distanceTo(to);
    const mesh = new THREE.Mesh(this.boltGeo, this.getBoltMat(electric ? 0xffbe0b : colorHex));
    mesh.scale.set(electric ? 1.5 : 1, electric ? 1.5 : 1, Math.max(1, dist));
    mesh.position.copy(from).lerp(to, 0.5);
    mesh.lookAt(to);
    this.scene.add(mesh);

    this.bolts.push({
      mesh,
      life: 0.08,
      maxLife: 0.08,
    });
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
        this.scene.remove(b.mesh);
        this.bolts.splice(i, 1);
      } else {
        const s = b.life / b.maxLife;
        b.mesh.scale.x = s * 1.1;
        b.mesh.scale.y = s * 1.1;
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
    for (const b of this.bolts) this.scene.remove(b.mesh);
    for (const s of this.sparks) this.scene.remove(s.mesh);
    for (const a of this.arcs) {
      this.scene.remove(a.line);
      a.line.geometry.dispose();
    }
    this.bolts = [];
    this.sparks = [];
    this.arcs = [];
  }
}
