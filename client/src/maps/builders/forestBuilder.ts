import { FOREST_CHUNK_SIZE, type MapConfig } from '@escape/shared';
import * as THREE from 'three';
import { sharedAssetManager } from '../../assets/AssetManager.js';
import { ProceduralTextureLibrary } from '../../assets/proceduralTextures.js';
import {
  applyMapEnvironment,
  createDisposableBucket,
} from '../blockoutHelpers.js';
import type { BuiltMap } from '../types.js';
import {
  createForestVegetationGeometries,
  createWindSwayMaterial,
} from './forestVegetation.js';
import {
  type StaticBoxSpec,
  createFloorHelper,
  createInstancedGroup,
  createPbrMaterialManager,
  disposeGroupGeosAndMats,
  makeMergedStaticBoxes,
} from './sharedMapBuilder.js';

interface TreeEntry {
  x: number;
  z: number;
  rotY: number;
  scale: number;
}

interface ForestChunk {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  group: THREE.Group;
  lod0Group: THREE.Group;
  lod1Group: THREE.Group;
  pines: TreeEntry[];
  bares: TreeEntry[];
  bushes: TreeEntry[];
}

function deterministicHash(x: number, z: number): number {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Purely visual ground height modulation (max ~0.26m) kept strictly 0.0 on trails,
 * clearing, shack, ruins, campsite, pond dock, and exit corral so 2D physics match visually.
 */
function visualGroundHeight(x: number, z: number): number {
  const onLoopX = Math.abs(Math.abs(x) - 22) <= 3.2 && Math.abs(z) <= 23.5;
  const onLoopZ = Math.abs(Math.abs(z) - 20) <= 3.2 && Math.abs(x) <= 25.0;
  const onSouth = Math.abs(x) <= 3.8 && z >= 3.0 && z <= 40.5;
  const onNorth = Math.abs(x) <= 3.2 && z >= -32.0 && z <= -3.0;
  const onEast = Math.abs(z) <= 3.2 && x >= 4.0 && x <= 34.0;
  const onWest = Math.abs(z) <= 3.2 && x >= -34.0 && x <= -4.0;
  const inClearing = Math.abs(x) <= 11.0 && z >= 14.5 && z <= 31.5;
  const inShack = Math.abs(x) <= 7.5 && Math.abs(z) <= 7.5;
  const inRuins = x >= -33.0 && x <= -12.0 && z >= -32.5 && z <= -14.0;
  const inCamp = x >= 15.0 && x <= 33.0 && z >= 8.0 && z <= 26.0;
  const inPond = x >= 14.0 && x <= 36.0 && z >= -33.5 && z <= -15.0;
  if (
    onLoopX ||
    onLoopZ ||
    onSouth ||
    onNorth ||
    onEast ||
    onWest ||
    inClearing ||
    inShack ||
    inRuins ||
    inCamp ||
    inPond
  ) {
    return 0;
  }
  const ridge = Math.sin(x * 0.14) * Math.cos(z * 0.13) * 0.14 + Math.sin((x + z) * 0.09) * 0.12;
  return Math.max(-0.08, Math.min(0.26, ridge));
}

function getForestZoneId(x: number, z: number): string {
  if (Math.abs(x) <= 5.0 && Math.abs(z) <= 4.0) return 'forest_shack';
  if (x >= -32.0 && x <= -13.0 && z >= -32.0 && z <= -14.5) return 'forest_ruins';
  if (x >= 14.0 && x <= 35.0 && z >= -33.0 && z <= -15.0) return 'forest_pond';
  if (x >= 14.5 && x <= 32.5 && z >= 8.0 && z <= 26.0) return 'forest_campsite';
  if (Math.abs(x) <= 10.5 && z >= 14.5 && z <= 34.0) return 'forest_clearing';
  return 'forest_woods';
}

function createCampfireSparks(
  x: number,
  z: number,
  parent: THREE.Group,
  bucket: ReturnType<typeof createDisposableBucket>,
): ((elapsedSec: number) => void) & { setVisible: (visible: boolean) => void } {
  const count = 64;
  const pos = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const r = deterministicHash(i * 1.7, 3.1);
    const a = deterministicHash(i * 4.3, 9.7) * Math.PI * 2;
    seeds[i * 3] = r * 0.48;
    seeds[i * 3 + 1] = a;
    seeds[i * 3 + 2] = 0.45 + deterministicHash(i * 7.1, 2.3) * 0.9;
    pos[i * 3] = x + Math.cos(a) * r * 0.48;
    pos[i * 3 + 1] = 0.35 + (i % 10) * 0.16;
    pos[i * 3 + 2] = z + Math.sin(a) * r * 0.48;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffa64d,
    size: 0.085,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = true;
  parent.add(pts);
  bucket.geometries.push(geo);
  bucket.materials.push(mat);

  let lastUpdate = -1;
  const update = (elapsedSec: number): void => {
    if (!pts.visible) return;
    if (elapsedSec - lastUpdate < 0.04) return;
    lastUpdate = elapsedSec;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < count; i += 1) {
      const r = seeds[i * 3]!;
      const a = seeds[i * 3 + 1]!;
      const speed = seeds[i * 3 + 2]!;
      const cycle = ((elapsedSec * speed + i * 0.19) % 2.4) / 2.4;
      const idx = i * 3;
      arr[idx] = x + Math.cos(a + elapsedSec * 1.4) * (r + cycle * 0.35);
      arr[idx + 1] = 0.25 + cycle * 2.3;
      arr[idx + 2] = z + Math.sin(a + elapsedSec * 1.1) * (r + cycle * 0.35);
    }
    attr.needsUpdate = true;
  };
  return Object.assign(update, {
    setVisible: (v: boolean): void => {
      pts.visible = v;
    },
  });
}

export function buildForestMap(config: MapConfig, scene: THREE.Scene): BuiltMap {
  const group = new THREE.Group();
  const bucket = createDisposableBucket();
  const texLib = new ProceduralTextureLibrary('high');
  const { registerPbr, applyQuality } = createPbrMaterialManager(texLib, bucket);
  const addFloor = createFloorHelper(group, bucket);
  const propRoots: THREE.Group[] = [];

  applyMapEnvironment(config, scene, group, bucket);

  // Mark campfire and shack lantern for continuous atmospheric flicker
  for (const h of bucket.lights) {
    if (h.id === 'forest-lamp-campfire' || h.id === 'forest-lamp-shack') {
      h.ambientFlicker = true;
    }
  }

  // --- Terrain Plane (visual height bumps <= 0.26m; flat on trails/zones) ---
  const groundMat = registerPbr('forest_ground', 16, 16, 0.98, 0.02, 0.035);
  const terrainGeo = new THREE.PlaneGeometry(86, 86, 48, 48);
  terrainGeo.rotateX(-Math.PI * 0.5);
  const posAttr = terrainGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < posAttr.count; i += 1) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    posAttr.setY(i, visualGroundHeight(vx, vz));
  }
  terrainGeo.computeVertexNormals();
  const terrainMesh = new THREE.Mesh(terrainGeo, groundMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  bucket.geometries.push(terrainGeo);

  // --- Dirt Trail Loop, Spurs, Shack Floor, Ruins Stone, Pond & Dock ---
  const trailMat = registerPbr('dirt_trail', 6, 1, 0.96, 0.02, 0.03);
  const shackFloorMat = registerPbr('wood_floor', 3, 3, 0.88, 0.04);
  const dockWoodMat = registerPbr('wood_dark', 2, 2, 0.92, 0.03);
  const stoneFloorMat = registerPbr('stone_ruin', 4, 4, 0.94, 0.04);
  const fenceMat = registerPbr('wood_dark', 12, 1, 0.9, 0.03);
  const shackWallMat = registerPbr('wood_dark', 4, 2, 0.86, 0.04);
  const ruinWallMat = registerPbr('stone_ruin', 4, 2, 0.94, 0.04);

  const trailSpecs: StaticBoxSpec[] = [
    { x: -22, y: 0.02, z: 0, sx: 3.6, sy: 0.02, sz: 43.6 },
    { x: 22, y: 0.02, z: 0, sx: 3.6, sy: 0.02, sz: 43.6 },
    { x: 0, y: 0.02, z: -20, sx: 47.6, sy: 0.02, sz: 3.6 },
    { x: 0, y: 0.02, z: 20, sx: 47.6, sy: 0.02, sz: 3.6 },
    { x: 0, y: 0.022, z: 21.5, sx: 4.0, sy: 0.02, sz: 34.5 },
    { x: 0, y: 0.022, z: -17.0, sx: 3.6, sy: 0.02, sz: 26.0 },
    { x: 18.5, y: 0.022, z: 0, sx: 27.0, sy: 0.02, sz: 3.4 },
    { x: -18.5, y: 0.022, z: 0, sx: 27.0, sy: 0.02, sz: 3.4 },
  ];
  const trailMesh = makeMergedStaticBoxes(trailSpecs, trailMat);
  if (trailMesh) {
    trailMesh.receiveShadow = true;
    group.add(trailMesh);
    bucket.geometries.push(trailMesh.geometry);
  }

  const shackFloor = addFloor(0, 0, 10.2, 8.2, shackFloorMat, 0.032);
  shackFloor.receiveShadow = true;
  const dockFloor = addFloor(16.2, -21.0, 4.6, 5.2, dockWoodMat, 0.045);
  dockFloor.receiveShadow = true;
  const ruinsFloor = addFloor(-22.0, -23.0, 16.5, 13.5, stoneFloorMat, 0.028);
  ruinsFloor.receiveShadow = true;

  // Dark pond water basin
  const pondGeo = new THREE.PlaneGeometry(14.6, 12.6);
  pondGeo.rotateX(-Math.PI * 0.5);
  const pondMat = new THREE.MeshStandardMaterial({
    color: 0x0c1e26,
    roughness: 0.14,
    metalness: 0.65,
  });
  const pondMesh = new THREE.Mesh(pondGeo, pondMat);
  pondMesh.position.set(25.5, 0.06, -25.0);
  pondMesh.receiveShadow = true;
  group.add(pondMesh);
  bucket.geometries.push(pondGeo);
  bucket.materials.push(pondMat);

  // Fallen leaf patches (1 instanced draw call)
  const leafGeo = new THREE.PlaneGeometry(1.8, 1.8);
  leafGeo.rotateX(-Math.PI * 0.5);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3b2d1f, roughness: 0.98, metalness: 0 });
  const leafSpecs = Array.from({ length: 48 }, (_, i) => ({
    x: -32 + deterministicHash(i, 1.2) * 64,
    y: 0.038,
    z: -32 + deterministicHash(i, 7.8) * 64,
    rotY: deterministicHash(i, 4.1) * Math.PI * 2,
    sx: 0.8 + deterministicHash(i, 2.9) * 0.9,
    sz: 0.8 + deterministicHash(i, 5.5) * 0.9,
  }));
  createInstancedGroup(leafGeo, leafMat, leafSpecs, group, bucket);

  // --- Merged Static Architecture (Fence, Shack, Ruins) ---
  const fenceBoxes: StaticBoxSpec[] = [];
  const shackBoxes: StaticBoxSpec[] = [];
  const ruinBoxes: StaticBoxSpec[] = [];

  for (const b of config.boxes) {
    const spec: StaticBoxSpec = {
      x: b.position.x,
      y: b.position.y,
      z: b.position.z,
      sx: b.size.x,
      sy: b.size.y,
      sz: b.size.z,
    };
    if (b.id.startsWith('forest-fence-') || b.id.startsWith('forest-gate-wing-')) {
      fenceBoxes.push(spec);
    } else if (b.id.startsWith('forest-shack-') && b.collidable) {
      shackBoxes.push(spec);
    } else if (b.id.startsWith('forest-ruin-')) {
      ruinBoxes.push(spec);
    }
  }
  const fenceMesh = makeMergedStaticBoxes(fenceBoxes, fenceMat);
  if (fenceMesh) {
    fenceMesh.receiveShadow = true;
    group.add(fenceMesh);
    bucket.geometries.push(fenceMesh.geometry);
  }
  const shackMesh = makeMergedStaticBoxes(shackBoxes, shackWallMat);
  if (shackMesh) {
    shackMesh.castShadow = true;
    shackMesh.receiveShadow = true;
    group.add(shackMesh);
    bucket.geometries.push(shackMesh.geometry);
  }
  const ruinMesh = makeMergedStaticBoxes(ruinBoxes, ruinWallMat);
  if (ruinMesh) {
    ruinMesh.castShadow = true;
    ruinMesh.receiveShadow = true;
    group.add(ruinMesh);
    bucket.geometries.push(ruinMesh.geometry);
  }

  // Shack roof visual
  const roofGeo = new THREE.BoxGeometry(11.4, 0.35, 9.4);
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x261d17, roughness: 0.96 });
  const roofMesh = new THREE.Mesh(roofGeo, roofMat);
  roofMesh.position.set(0, 3.35, 0);
  group.add(roofMesh);
  bucket.geometries.push(roofGeo);
  bucket.materials.push(roofMat);

  // --- Chunked 20x20m Grid (16 chunks) with Instanced Trees & Bushes (LOD0/LOD1 + Wind Sway) ---
  const chunksPerAxis = Math.ceil((config.bounds.maxX - config.bounds.minX) / FOREST_CHUNK_SIZE);
  const chunks: ForestChunk[] = [];
  const chunkGrid = new Map<string, ForestChunk>();

  for (let cz = 0; cz < chunksPerAxis; cz += 1) {
    for (let cx = 0; cx < chunksPerAxis; cx += 1) {
      const minX = config.bounds.minX + cx * FOREST_CHUNK_SIZE;
      const minZ = config.bounds.minZ + cz * FOREST_CHUNK_SIZE;
      const cg = new THREE.Group();
      const lod0Group = new THREE.Group();
      const lod1Group = new THREE.Group();
      cg.add(lod0Group, lod1Group);
      group.add(cg);
      const id = `c_${cx}_${cz}`;
      const chunk: ForestChunk = {
        id,
        minX,
        maxX: minX + FOREST_CHUNK_SIZE,
        minZ,
        maxZ: minZ + FOREST_CHUNK_SIZE,
        group: cg,
        lod0Group,
        lod1Group,
        pines: [],
        bares: [],
        bushes: [],
      };
      chunks.push(chunk);
      chunkGrid.set(id, chunk);
    }
  }

  const pickChunk = (x: number, z: number): ForestChunk => {
    const cx = Math.max(
      0,
      Math.min(chunksPerAxis - 1, Math.floor((x - config.bounds.minX) / FOREST_CHUNK_SIZE)),
    );
    const cz = Math.max(
      0,
      Math.min(chunksPerAxis - 1, Math.floor((z - config.bounds.minZ) / FOREST_CHUNK_SIZE)),
    );
    return chunkGrid.get(`c_${cx}_${cz}`) ?? chunks[0]!;
  };

  for (const box of config.boxes) {
    if (box.id.startsWith('pine-trunk-')) {
      const h = deterministicHash(box.position.x, box.position.z);
      pickChunk(box.position.x, box.position.z).pines.push({
        x: box.position.x,
        z: box.position.z,
        rotY: h * Math.PI * 2,
        scale: 0.88 + h * 0.28,
      });
    } else if (box.id.startsWith('bare-trunk-')) {
      const h = deterministicHash(box.position.x, box.position.z);
      pickChunk(box.position.x, box.position.z).bares.push({
        x: box.position.x,
        z: box.position.z,
        rotY: h * Math.PI * 2,
        scale: 0.88 + h * 0.25,
      });
    } else if (box.id.startsWith('sight-bush-')) {
      const h = deterministicHash(box.position.x, box.position.z);
      pickChunk(box.position.x, box.position.z).bushes.push({
        x: box.position.x,
        z: box.position.z,
        rotY: h * Math.PI * 2,
        scale: 0.9 + h * 0.28,
      });
    }
  }

  const vegGeos = createForestVegetationGeometries();
  const { foliageMat, uniforms: windUniforms } = createWindSwayMaterial();
  bucket.geometries.push(...vegGeos.all);
  bucket.materials.push(foliageMat);

  const vegMeshes: Array<{ mesh: THREE.InstancedMesh; fullCount: number }> = [];
  const dummy = new THREE.Object3D();
  const populateVeg = (
    parent: THREE.Group,
    geo: THREE.BufferGeometry,
    entries: readonly TreeEntry[],
    castShadow: boolean,
  ): void => {
    if (entries.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, foliageMat, entries.length);
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i]!;
      dummy.position.set(e.x, 0, e.z);
      dummy.rotation.set(0, e.rotY, 0);
      dummy.scale.setScalar(e.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    parent.add(inst);
    vegMeshes.push({ mesh: inst, fullCount: entries.length });
  };

  for (const chunk of chunks) {
    populateVeg(chunk.lod0Group, vegGeos.pineLod0, chunk.pines, true);
    populateVeg(chunk.lod1Group, vegGeos.pineLod1, chunk.pines, false);
    populateVeg(chunk.lod0Group, vegGeos.bareLod0, chunk.bares, true);
    populateVeg(chunk.lod1Group, vegGeos.bareLod1, chunk.bares, false);
    populateVeg(chunk.lod0Group, vegGeos.bushLod0, chunk.bushes, false);
    populateVeg(chunk.lod1Group, vegGeos.bushLod1, chunk.bushes, false);
  }

  // --- Chunked Props from AssetManager Manifest ---
  const placeProp = (assetId: string, x: number, z: number, rotY = 0, scale = 1): void => {
    const inst = sharedAssetManager.instantiate(assetId);
    inst.group.position.set(x, 0, z);
    inst.group.rotation.y = rotY;
    if (scale !== 1) inst.group.scale.setScalar(scale);
    pickChunk(x, z).group.add(inst.group);
    propRoots.push(inst.group);
  };

  // Campfire + campsite props
  placeProp('prop_campfire', 26.0, 12.0, 0);
  placeProp('prop_picnic_table', 25.0, 17.0, 0.25);
  placeProp('prop_dead_log', 23.6, 12.0, Math.PI * 0.5, 0.85);
  // Shack & clearing props
  placeProp('prop_crate_stack', -3.6, 2.2, 0.12);
  placeProp('prop_crate_stack', 3.4, 2.4, -0.35);
  placeProp('prop_wooden_sign', 2.8, 22.0, -0.4);
  placeProp('prop_wooden_sign', -2.8, 8.2, 0.35);
  // Old stone ruins props
  placeProp('prop_ruin_arch', -22.0, -17.0, 0);
  placeProp('prop_ruin_arch', -22.0, -29.0, 0);
  placeProp('prop_ruin_pillar', -26.2, -23.0, 0.2);
  placeProp('prop_ruin_pillar', -18.0, -23.0, -0.3);
  // Boulders matching shared colliders
  placeProp('prop_rock_boulder', -6.5, 17.5, 0.4, 1.0);
  placeProp('prop_rock_boulder', 8.2, 16.5, 1.2, 1.0);
  placeProp('prop_rock_boulder', 20.0, -17.8, 0.8, 0.95);
  placeProp('prop_rock_boulder', 31.8, -17.6, 2.1, 1.05);
  // Trail lantern posts (matching non-campfire dynamic light coordinates)
  placeProp('prop_lantern_post', -22.5, -23.0, 0);
  placeProp('prop_lantern_post', 16.0, -21.0, 0);
  placeProp('prop_lantern_post', -0.5, 33.8, 0);
  // Fallen decorative logs in woods
  placeProp('prop_dead_log', -13.0, -8.5, 0.65);
  placeProp('prop_dead_log', 12.5, 6.2, -0.5);

  // Near-player cheap grass tufts (1 instanced draw call; hidden on Low)
  const grassGeo = new THREE.PlaneGeometry(0.45, 0.42);
  grassGeo.translate(0, 0.21, 0);
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0x2a4224,
    roughness: 0.96,
    side: THREE.DoubleSide,
  });
  const grassSpecs = Array.from({ length: 120 }, (_, i) => ({
    x: -28 + deterministicHash(i, 3.7) * 56,
    y: 0,
    z: -28 + deterministicHash(i, 9.1) * 56,
    rotY: deterministicHash(i, 2.2) * Math.PI,
    sx: 0.8 + deterministicHash(i, 6.1) * 0.6,
    sy: 0.7 + deterministicHash(i, 8.3) * 0.7,
  }));
  const grassInst = createInstancedGroup(grassGeo, grassMat, grassSpecs, group, bucket);

  // Campfire rising sparks (1 Points draw call)
  const updateSparks = createCampfireSparks(26.0, 12.0, group, bucket);

  let currentChunkViewDist = 34;
  let currentQuality: 'mobile' | 'low' | 'medium' | 'high' = 'high';

  const updateVisibility = (cameraX: number, cameraZ: number) => {
    let visibleChunks = 0;
    const lodCutoff =
      currentQuality === 'mobile' ? 10 : currentQuality === 'low' ? 14 : 20;
    for (const chunk of chunks) {
      const clampedX = Math.max(chunk.minX, Math.min(cameraX, chunk.maxX));
      const clampedZ = Math.max(chunk.minZ, Math.min(cameraZ, chunk.maxZ));
      const dist = Math.hypot(cameraX - clampedX, cameraZ - clampedZ);
      const show = dist <= currentChunkViewDist;
      chunk.group.visible = show;
      if (show) {
        visibleChunks += 1;
        const near = dist <= lodCutoff;
        chunk.lod0Group.visible = near;
        chunk.lod1Group.visible = !near;
      }
    }
    return {
      activeRoomId: getForestZoneId(cameraX, cameraZ),
      visibleRooms: visibleChunks,
      totalRooms: chunks.length,
    };
  };

  scene.add(group);
  return {
    group,
    lights: bucket.lights,
    updateVisibility,
    updateAtmosphere: (elapsedSec: number) => {
      windUniforms.uTime.value = elapsedSec;
      updateSparks(elapsedSec);
    },
    applyQuality: (quality) => {
      currentQuality = quality;
      const isMobile = quality === 'mobile';
      currentChunkViewDist = isMobile
        ? 18
        : quality === 'low'
          ? 24
          : quality === 'medium'
            ? 28
            : 34;
      grassInst.visible = !isMobile && quality !== 'low';
      updateSparks.setVisible(!isMobile);
      for (const entry of vegMeshes) {
        entry.mesh.count = isMobile
          ? Math.max(1, Math.ceil(entry.fullCount * 0.45))
          : entry.fullCount;
      }
      applyQuality(quality);
    },
    dispose: () => {
      for (const root of propRoots) disposeGroupGeosAndMats(root);
      for (const g of bucket.geometries) g.dispose();
      for (const m of bucket.materials) m.dispose();
      texLib.dispose();
      scene.remove(group);
    },
  };
}
