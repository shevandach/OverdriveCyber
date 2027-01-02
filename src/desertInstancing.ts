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
 * GPU-Accelerated Procedural Instancing for Arc 3 (Padang Pasir).
 * Densely populates 450+ rugged desert props (red-orange boulders, weathered saguaro cacti,
 * dried scrub grass tufts, and roadside rock debris) in only 4 InstancedMesh draw calls.
 */
export class DesertInstancing {
  public group = new THREE.Group();
  private layers: InstancedLayer[] = [];
  private scrollLength = RENDER_CONFIG.desert.instancing.scrollLength;
  private dummy = new THREE.Object3D();

  constructor(sandstonePBR: PBRMapSet, cactusPBR: PBRMapSet) {
    if (!RENDER_CONFIG.desert.instancing.enabled) return;
    const rand = createSeededRandom(RENDER_CONFIG.desert.instancing.seed);

    // 1. Jagged Red-Orange Desert Boulders along valley floor & dune bases
    const boulderGeo = new THREE.DodecahedronGeometry(0.95, 0);
    const boulderMat = new THREE.MeshStandardMaterial({
      map: sandstonePBR.map,
      normalMap: sandstonePBR.normalMap,
      normalScale: new THREE.Vector2(RENDER_CONFIG.desert.pbr.boulderNormalScale, RENDER_CONFIG.desert.pbr.boulderNormalScale),
      roughnessMap: sandstonePBR.roughnessMap,
      metalnessMap: sandstonePBR.metalnessMap,
      aoMap: sandstonePBR.aoMap,
      roughness: 1.0,
      metalness: 0.05,
    });
    this.layers.push(
      this.buildLayer(boulderGeo, boulderMat, RENDER_CONFIG.desert.instancing.bouldersCount, (i) => {
        const side = i % 2 === 0 ? -1 : 1;
        const dist = 9.5 + rand() * 14.0;
        const duneRise = dist > 16 ? Math.pow((dist - 16) / 36, 1.8) * 5.0 : 0;
        return {
          x: side * dist,
          y: duneRise + 0.18 + rand() * 0.35,
          z: -rand() * this.scrollLength,
          rx: (rand() - 0.5) * 0.4,
          ry: rand() * Math.PI * 2,
          rz: (rand() - 0.5) * 0.4,
          sx: 0.65 + rand() * 1.45,
          sy: 0.55 + rand() * 1.25,
          sz: 0.65 + rand() * 1.45,
        };
      })
    );

    // 2. Organic Tapered Curved Saguaro Cacti (fibrous ribbed bark PBR, NO rigid pipes!)
    const cactusCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.08, 1.3, 0.04),
      new THREE.Vector3(-0.04, 2.7, -0.05),
      new THREE.Vector3(0.02, 3.85, 0),
    ]);
    const cactusGeo = new THREE.TubeGeometry(cactusCurve, 10, 0.32, 8, false);
    const cPos = cactusGeo.attributes.position as THREE.BufferAttribute;
    for (let vi = 0; vi < cPos.count; vi++) {
      const py = cPos.getY(vi);
      const t = Math.min(1, py / 3.85);
      // Taper base & dome the top naturally
      const taper = t > 0.85 ? 1 - (t - 0.85) * 3.8 : 1.08 - t * 0.22;
      cPos.setX(vi, cPos.getX(vi) * Math.max(0.18, taper));
      cPos.setZ(vi, cPos.getZ(vi) * Math.max(0.18, taper));
    }
    cactusGeo.computeVertexNormals();
    const cactusMat = new THREE.MeshStandardMaterial({
      map: cactusPBR.map,
      normalMap: cactusPBR.normalMap,
      normalScale: new THREE.Vector2(RENDER_CONFIG.desert.pbr.cactusNormalScale * 0.65, RENDER_CONFIG.desert.pbr.cactusNormalScale * 0.65),
      roughnessMap: cactusPBR.roughnessMap,
      aoMap: cactusPBR.aoMap,
      roughness: 0.94,
      metalness: 0.0,
    });
    this.layers.push(
      this.buildLayer(cactusGeo, cactusMat, RENDER_CONFIG.desert.instancing.cactiCount, (i) => {
        const side = i % 2 === 0 ? -1 : 1;
        const dist = 10.5 + rand() * 13.5;
        const duneRise = dist > 16 ? Math.pow((dist - 16) / 36, 1.8) * 4.8 : 0;
        const scale = 0.72 + rand() * 0.78;
        return {
          x: side * dist,
          y: duneRise,
          z: -rand() * this.scrollLength,
          rx: (rand() - 0.5) * 0.1,
          ry: rand() * Math.PI * 2,
          rz: (rand() - 0.5) * 0.1,
          sx: scale,
          sy: scale * (0.85 + rand() * 0.45),
          sz: scale,
        };
      })
    );

    // 3. Dried Scrub Grass Tufts along shoulders & dune bases
    const scrubGeo = new THREE.ConeGeometry(0.45, 0.95, 5);
    scrubGeo.translate(0, 0.42, 0);
    const scrubMat = new THREE.MeshStandardMaterial({
      color: 0x8a6d3b,
      roughness: 0.96,
      metalness: 0.0,
    });
    this.layers.push(
      this.buildLayer(scrubGeo, scrubMat, RENDER_CONFIG.desert.instancing.scrubTuftsCount, (i) => {
        const side = i % 2 === 0 ? -1 : 1;
        const dist = 8.2 + rand() * 12.5;
        return {
          x: side * dist,
          y: 0,
          z: -rand() * this.scrollLength,
          rx: (rand() - 0.5) * 0.35,
          ry: rand() * Math.PI * 2,
          rz: (rand() - 0.5) * 0.35,
          sx: 0.65 + rand() * 1.1,
          sy: 0.55 + rand() * 0.95,
          sz: 0.65 + rand() * 1.1,
        };
      })
    );

    // 4. Small Desert Rock Debris hugging the worn central track edges
    const debrisGeo = new THREE.OctahedronGeometry(0.28, 0);
    this.layers.push(
      this.buildLayer(debrisGeo, boulderMat, RENDER_CONFIG.desert.instancing.debrisCount, (i) => {
        const side = i % 2 === 0 ? -1 : 1;
        return {
          x: side * (6.6 + rand() * 2.8),
          y: 0.09,
          z: -rand() * this.scrollLength,
          rx: rand() * Math.PI,
          ry: rand() * Math.PI * 2,
          rz: rand() * Math.PI,
          sx: 0.55 + rand() * 1.15,
          sy: 0.32 + rand() * 0.55,
          sz: 0.55 + rand() * 1.25,
        };
      })
    );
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

  public setCactusModel(geometry: THREE.BufferGeometry, material: THREE.Material): void {
    const cactusLayer = this.layers[1];
    if (!cactusLayer) return;
    const oldMesh = cactusLayer.mesh;
    const nextMesh = new THREE.InstancedMesh(geometry, material, cactusLayer.items.length);
    nextMesh.frustumCulled = false;
    nextMesh.receiveShadow = true;
    for (let i = 0; i < cactusLayer.items.length; i++) {
      this.applyMatrix(nextMesh, i, cactusLayer.items[i]);
    }
    nextMesh.instanceMatrix.needsUpdate = true;
    this.group.remove(oldMesh);
    this.group.add(nextMesh);
    cactusLayer.mesh = nextMesh;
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
        }
        this.applyMatrix(mesh, i, item);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
