import * as THREE from 'three';
import { createSeededRandom, PBRMapSet } from './pbrTextures';
import { RENDER_CONFIG } from './renderConfig';

interface InstanceItem {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
}

interface InstancedLayer {
  mesh: THREE.InstancedMesh;
  items: InstanceItem[];
}

/**
 * GPU-Accelerated Procedural Instancing for Arc 1 (Cybercity).
 * Renders 300+ sci-fi props (antennas, AC units/pipes, streetlights, roadside debris/bollards)
 * in only 4 InstancedMesh draw calls while scrolling seamlessly with the road.
 */
export class CybercityInstancing {
  public group = new THREE.Group();
  private layers: InstancedLayer[] = [];
  private scrollLength = RENDER_CONFIG.instancing.scrollLength;
  private dummy = new THREE.Object3D();

  constructor(concretePBR: PBRMapSet, hullPBR: PBRMapSet) {
    if (!RENDER_CONFIG.instancing.enabled) return;

    const rand = createSeededRandom(RENDER_CONFIG.instancing.seed);

    // 1. Sci-Fi Rooftop Antennas (smooth tapered cylinders along skyscrapers & ledges)
    const antGeo = new THREE.CylinderGeometry(0.05, 0.22, 9.5, 12);
    antGeo.translate(0, 4.75, 0);
    const antMat = new THREE.MeshStandardMaterial({
      map: hullPBR.map,
      normalMap: hullPBR.normalMap,
      roughnessMap: hullPBR.roughnessMap,
      metalnessMap: hullPBR.metalnessMap,
      aoMap: hullPBR.aoMap,
      metalness: 0.85,
      roughness: 0.32,
    });
    const antennas = this.buildLayer(antGeo, antMat, RENDER_CONFIG.instancing.antennasCount, (i) => {
      const side = i % 2 === 0 ? -1 : 1;
      return {
        x: side * (11.2 + rand() * 5.2),
        y: 18 + rand() * 14,
        z: -rand() * this.scrollLength,
        rx: (rand() - 0.5) * 0.08,
        ry: rand() * Math.PI * 2,
        rz: (rand() - 0.5) * 0.08,
        sx: 0.7 + rand() * 0.7,
        sy: 0.65 + rand() * 1.4,
        sz: 0.7 + rand() * 0.7,
      };
    });
    this.layers.push(antennas);

    // 2. Rooftop AC Units / Industrial Conduit Boxes
    const acGeo = new THREE.BoxGeometry(1.6, 1.0, 1.8);
    const acMat = new THREE.MeshStandardMaterial({
      map: concretePBR.map,
      normalMap: concretePBR.normalMap,
      roughnessMap: concretePBR.roughnessMap,
      metalnessMap: concretePBR.metalnessMap,
      aoMap: concretePBR.aoMap,
      roughness: RENDER_CONFIG.pbr.concreteRoughness,
      metalness: 0.25,
    });
    const acUnits = this.buildLayer(acGeo, acMat, RENDER_CONFIG.instancing.acUnitsCount, (i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const onWall = rand() < 0.65;
      return {
        x: onWall ? side * (9.2 + rand() * 0.9) : side * (10.5 + rand() * 4.5),
        y: onWall ? 2.5 + rand() * 13 : 19 + rand() * 11,
        z: -rand() * this.scrollLength,
        rx: 0,
        ry: (rand() < 0.5 ? 0 : Math.PI / 2) + (rand() - 0.5) * 0.06,
        rz: 0,
        sx: 0.65 + rand() * 0.95,
        sy: 0.55 + rand() * 0.85,
        sz: 0.65 + rand() * 1.15,
      };
    });
    this.layers.push(acUnits);

    // 3. Smooth Tapered Cyber Streetlight Poles lining the wet highway
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.16, 7.6, 12);
    poleGeo.translate(0, 3.8, 0);
    const poleMat = new THREE.MeshStandardMaterial({
      map: hullPBR.map,
      normalMap: hullPBR.normalMap,
      roughnessMap: hullPBR.roughnessMap,
      metalnessMap: hullPBR.metalnessMap,
      metalness: 0.9,
      roughness: 0.26,
    });
    const streetLights = this.buildLayer(poleGeo, poleMat, RENDER_CONFIG.instancing.streetLightsCount, (i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const zSlot = -Math.floor(i / 2) * (this.scrollLength / (RENDER_CONFIG.instancing.streetLightsCount / 2));
      return {
        x: side * 8.45,
        y: 0,
        z: zSlot,
        rx: 0,
        ry: 0,
        rz: side * 0.08,
        sx: 1,
        sy: 0.92 + rand() * 0.16,
        sz: 1,
      };
    });
    this.layers.push(streetLights);

    // 4. Roadside Debris, Cable Segments & Weathered Concrete Bollards (aligned along surface normal Y+)
    const debrisGeo = new THREE.DodecahedronGeometry(0.32, 0);
    const debrisMat = new THREE.MeshStandardMaterial({
      map: concretePBR.map,
      normalMap: concretePBR.normalMap,
      roughnessMap: concretePBR.roughnessMap,
      aoMap: concretePBR.aoMap,
      roughness: 0.9,
      metalness: 0.15,
    });
    const debris = this.buildLayer(debrisGeo, debrisMat, RENDER_CONFIG.instancing.debrisCount, (i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const isBollard = rand() < 0.28;
      return {
        x: side * (6.75 + rand() * 1.4),
        y: isBollard ? 0.42 : 0.12,
        z: -rand() * this.scrollLength,
        rx: isBollard ? (rand() - 0.5) * 0.12 : rand() * Math.PI,
        ry: rand() * Math.PI * 2,
        rz: isBollard ? (rand() - 0.5) * 0.12 : rand() * Math.PI,
        sx: isBollard ? 0.55 : 0.5 + rand() * 1.25,
        sy: isBollard ? 2.4 + rand() * 0.6 : 0.35 + rand() * 0.55,
        sz: isBollard ? 0.55 : 0.5 + rand() * 1.5,
      };
    });
    this.layers.push(debris);
  }

  private buildLayer(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    count: number,
    sampler: (index: number) => InstanceItem
  ): InstancedLayer {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.frustumCulled = false;
    const items: InstanceItem[] = [];
    for (let i = 0; i < count; i++) {
      const item = sampler(i);
      items.push(item);
      this.applyMatrix(mesh, i, item);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.group.add(mesh);
    return { mesh, items };
  }

  private applyMatrix(mesh: THREE.InstancedMesh, index: number, item: InstanceItem): void {
    this.dummy.position.set(item.x, item.y, item.z);
    this.dummy.rotation.set(item.rx, item.ry, item.rz);
    this.dummy.scale.set(item.sx, item.sy, item.sz);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
  }

  public setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  public update(speed: number, dt: number): void {
    if (!this.group.visible) return;
    const wrapZ = 22;
    for (const layer of this.layers) {
      const { mesh, items } = layer;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        item.z += speed * dt;
        if (item.z > wrapZ) {
          item.z -= this.scrollLength;
        } else if (item.z < wrapZ - this.scrollLength) {
          item.z += this.scrollLength;
        }
        this.applyMatrix(mesh, i, item);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const layer of this.layers) {
      layer.mesh.geometry.dispose();
      (layer.mesh.material as THREE.Material).dispose();
    }
    this.layers = [];
  }
}
