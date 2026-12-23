import * as THREE from 'three';

interface Bolt {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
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

  private boltGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
  private sparkGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.boltGeo.rotateX(Math.PI / 2);
  }

  public spawnPlasmaBolt(from: THREE.Vector3, to: THREE.Vector3, colorHex: number, electric: boolean): void {
    const dist = from.distanceTo(to);
    const mat = new THREE.MeshBasicMaterial({
      color: electric ? 0xffbe0b : colorHex,
      transparent: true,
      opacity: 0.95,
    });
    const mesh = new THREE.Mesh(this.boltGeo, mat);
    mesh.scale.set(electric ? 1.5 : 1, electric ? 1.5 : 1, Math.max(1, dist));
    mesh.position.copy(from).lerp(to, 0.5);
    mesh.lookAt(to);
    this.scene.add(mesh);

    this.bolts.push({
      mesh,
      start: from.clone(),
      end: to.clone(),
      life: 0.09,
      maxLife: 0.09,
    });
  }

  public spawnExplosion(pos: THREE.Vector3, colorHex: number, count = 14, scale = 1): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffbe0b : colorHex,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(scale * (0.6 + Math.random() * 0.9));
      this.scene.add(mesh);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 22 * scale,
        (Math.random() - 0.2) * 18 * scale,
        (Math.random() - 0.5) * 22 * scale
      );
      this.sparks.push({
        mesh,
        vel,
        life: 0.35 + Math.random() * 0.3,
        maxLife: 0.65,
      });
    }
  }

  public spawnLightningArc(from: THREE.Vector3, to: THREE.Vector3): void {
    const pts: THREE.Vector3[] = [];
    const segments = 6;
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
    const mat = new THREE.LineBasicMaterial({ color: 0x00f3ff, transparent: true, opacity: 1 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.arcs.push({ line, life: 0.14 });
  }

  public update(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        this.bolts.splice(i, 1);
      } else {
        (b.mesh.material as THREE.MeshBasicMaterial).opacity = b.life / b.maxLife;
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
        (s.mesh.material as THREE.Material).dispose();
        this.sparks.splice(i, 1);
      } else {
        (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, s.life / 0.25);
      }
    }

    for (let i = this.arcs.length - 1; i >= 0; i--) {
      const a = this.arcs[i];
      a.life -= dt;
      if (a.life <= 0) {
        this.scene.remove(a.line);
        a.line.geometry.dispose();
        (a.line.material as THREE.Material).dispose();
        this.arcs.splice(i, 1);
      } else {
        (a.line.material as THREE.LineBasicMaterial).opacity = a.life / 0.14;
      }
    }
  }

  public clear(): void {
    for (const b of this.bolts) {
      this.scene.remove(b.mesh);
      (b.mesh.material as THREE.Material).dispose();
    }
    for (const s of this.sparks) {
      this.scene.remove(s.mesh);
      (s.mesh.material as THREE.Material).dispose();
    }
    for (const a of this.arcs) {
      this.scene.remove(a.line);
      a.line.geometry.dispose();
      (a.line.material as THREE.Material).dispose();
    }
    this.bolts = [];
    this.sparks = [];
    this.arcs = [];
  }
}
