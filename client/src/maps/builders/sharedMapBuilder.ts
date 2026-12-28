import type { DoorConfig } from '@escape/shared';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { sharedAssetManager } from '../../assets/AssetManager.js';
import type { ProceduralTextureLibrary, TextureSetId } from '../../assets/proceduralTextures.js';
import type { GraphicsQuality } from '../../settings/settingsStore.js';
import type { DisposableBucket } from '../blockoutHelpers.js';
import type { RoomCullStats } from '../types.js';

export interface StaticBoxSpec {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
}

export interface RoomZoneDef {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  adjacent: readonly string[];
}

export interface RoomZone extends RoomZoneDef {
  propGroup: THREE.Group;
}

export interface PropPlacement {
  room: string;
  assetId: string;
  x: number;
  y?: number;
  z: number;
  rotY?: number;
  scale?: number;
}

export interface InstancedBoxSpec {
  x: number;
  y: number;
  z: number;
  rotY?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

export function makeMergedStaticBoxes(
  boxes: readonly StaticBoxSpec[],
  material: THREE.Material,
): THREE.Mesh | null {
  if (boxes.length === 0) return null;
  const geos: THREE.BufferGeometry[] = [];
  for (const b of boxes) {
    const g = new THREE.BoxGeometry(b.sx, b.sy, b.sz);
    g.translate(b.x, b.y, b.z);
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, material);
  mesh.frustumCulled = true;
  return mesh;
}

export function disposeGroupGeosAndMats(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
      obj.geometry.dispose();
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose();
      } else {
        obj.material.dispose();
      }
    }
  });
}

export function createPbrMaterialManager(
  texLib: ProceduralTextureLibrary,
  bucket: DisposableBucket,
): {
  registerPbr: (
    id: TextureSetId,
    rx: number,
    ry: number,
    roughness?: number,
    metalness?: number,
    bumpScale?: number,
  ) => THREE.MeshStandardMaterial;
  applyQuality: (quality: GraphicsQuality) => void;
} {
  const entries: Array<{
    mat: THREE.MeshStandardMaterial;
    id: TextureSetId;
    rx: number;
    ry: number;
  }> = [];

  const registerPbr = (
    id: TextureSetId,
    rx: number,
    ry: number,
    roughness = 0.9,
    metalness = 0.04,
    bumpScale = 0.025,
  ): THREE.MeshStandardMaterial => {
    const set = texLib.getSet(id, rx, ry);
    const mat = new THREE.MeshStandardMaterial({
      map: set.map,
      roughnessMap: set.roughnessMap,
      bumpMap: set.bumpMap,
      bumpScale,
      roughness,
      metalness,
    });
    entries.push({ mat, id, rx, ry });
    bucket.materials.push(mat);
    return mat;
  };

  const applyQuality = (quality: GraphicsQuality): void => {
    const changed = texLib.setQuality(quality);
    if (!changed) return;
    for (const entry of entries) {
      const next = texLib.getSet(entry.id, entry.rx, entry.ry);
      entry.mat.map = next.map;
      entry.mat.roughnessMap = next.roughnessMap;
      entry.mat.bumpMap = next.bumpMap;
      entry.mat.needsUpdate = true;
    }
  };

  return { registerPbr, applyQuality };
}

export function createFloorHelper(
  parent: THREE.Group,
  bucket: DisposableBucket,
): (x: number, z: number, sx: number, sz: number, mat: THREE.Material, y?: number) => THREE.Mesh {
  return (x, z, sx, sz, mat, y = 0.005) => {
    const geo = new THREE.PlaneGeometry(sx, sz);
    geo.rotateX(-Math.PI * 0.5);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    bucket.geometries.push(geo);
    return mesh;
  };
}

export function createRoomZones(
  defs: readonly RoomZoneDef[],
  parent: THREE.Group,
): { rooms: RoomZone[]; roomMap: Map<string, RoomZone> } {
  const rooms: RoomZone[] = defs.map((def) => {
    const pg = new THREE.Group();
    pg.name = `room-props-${def.id}`;
    parent.add(pg);
    return { ...def, propGroup: pg };
  });
  return { rooms, roomMap: new Map(rooms.map((r) => [r.id, r])) };
}

export function createRoomCulling(
  rooms: readonly RoomZone[],
  roomMap: ReadonlyMap<string, RoomZone>,
  fallbackRoomId: string,
): (cameraX: number, cameraZ: number) => RoomCullStats {
  return (cameraX: number, cameraZ: number): RoomCullStats => {
    let active = rooms.find(
      (r) =>
        cameraX >= r.minX &&
        cameraX <= r.maxX &&
        cameraZ >= r.minZ &&
        cameraZ <= r.maxZ,
    );
    if (!active) {
      active = roomMap.get(fallbackRoomId) ?? rooms[0]!;
    }

    const visibleSet = new Set<string>([active.id, ...active.adjacent]);
    let visibleCount = 0;
    for (const room of rooms) {
      const show = visibleSet.has(room.id);
      room.propGroup.visible = show;
      if (show) visibleCount += 1;
    }
    return {
      activeRoomId: active.id,
      visibleRooms: visibleCount,
      totalRooms: rooms.length,
    };
  };
}

export function appendDoorLintels(
  doors: readonly DoorConfig[],
  ceilingY: number,
  target: StaticBoxSpec[],
  thickness = 0.35,
): void {
  for (const d of doors) {
    const rot90 = Math.abs(Math.sin(d.rotationY)) > 0.5;
    const lintelH = ceilingY - d.size.y;
    if (lintelH > 0.1) {
      target.push({
        x: d.position.x,
        y: d.size.y + lintelH * 0.5,
        z: d.position.z,
        sx: rot90 ? thickness : d.size.x + 0.1,
        sy: lintelH,
        sz: rot90 ? d.size.x + 0.1 : thickness,
      });
    }
  }
}

export function placeRoomProps(
  placements: readonly PropPlacement[],
  roomMap: ReadonlyMap<string, RoomZone>,
): void {
  for (const p of placements) {
    const inst = sharedAssetManager.instantiate(p.assetId);
    inst.group.position.set(p.x, p.y ?? 0, p.z);
    if (p.rotY) inst.group.rotation.y = p.rotY;
    if (p.scale) inst.group.scale.setScalar(p.scale);
    roomMap.get(p.room)?.propGroup.add(inst.group);
  }
}

export function placeClonedProps(
  assetId: string,
  entries: ReadonlyArray<{ x: number; z: number; rotY: number; y?: number; scale?: number }>,
  parent: THREE.Object3D | undefined,
): void {
  if (!parent || entries.length === 0) return;
  const template = sharedAssetManager.instantiate(assetId);
  for (const e of entries) {
    const clone = template.group.clone(true);
    clone.position.set(e.x, e.y ?? 0, e.z);
    clone.rotation.y = e.rotY;
    if (e.scale !== undefined) clone.scale.setScalar(e.scale);
    parent.add(clone);
  }
  disposeGroupGeosAndMats(template.group);
}

export function createInstancedGroup(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  specs: readonly InstancedBoxSpec[],
  parent: THREE.Object3D,
  bucket: DisposableBucket,
  trackMaterial = true,
): THREE.InstancedMesh {
  const inst = new THREE.InstancedMesh(geo, mat, specs.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < specs.length; i += 1) {
    const s = specs[i]!;
    dummy.position.set(s.x, s.y, s.z);
    dummy.rotation.set(0, s.rotY ?? 0, 0);
    dummy.scale.set(s.sx ?? 1, s.sy ?? 1, s.sz ?? 1);
    dummy.updateMatrix();
    inst.setMatrixAt(i, dummy.matrix);
  }
  inst.instanceMatrix.needsUpdate = true;
  parent.add(inst);
  bucket.geometries.push(geo);
  if (trackMaterial) bucket.materials.push(mat);
  return inst;
}

export function addFixtureCanopiesAndPools(
  fixturePositions: ReadonlyArray<{ x: number; z: number; canopyY?: number; poolY?: number }>,
  defaultCanopyY: number,
  texLib: ProceduralTextureLibrary,
  parent: THREE.Group,
  bucket: DisposableBucket,
  options?: {
    poolSize?: number;
    poolOpacity?: number;
    bulbColorHex?: number;
    emissiveHex?: number;
    emissiveIntensity?: number;
  },
): { canopyInst: THREE.InstancedMesh; poolInst: THREE.InstancedMesh } {
  const canopyGeo = new THREE.CylinderGeometry(0.3, 0.36, 0.09, 12);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: options?.bulbColorHex ?? 0xffdeb0,
    emissive: options?.emissiveHex ?? 0xe6ad6c,
    emissiveIntensity: options?.emissiveIntensity ?? 1.5,
    roughness: 0.4,
  });
  const poolSize = options?.poolSize ?? 5.6;
  const poolGeo = new THREE.PlaneGeometry(poolSize, poolSize);
  poolGeo.rotateX(-Math.PI * 0.5);
  const poolMat = new THREE.MeshBasicMaterial({
    map: texLib.getLightPoolTexture(),
    transparent: true,
    opacity: options?.poolOpacity ?? 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const canopyInst = new THREE.InstancedMesh(canopyGeo, bulbMat, fixturePositions.length);
  const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, fixturePositions.length);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < fixturePositions.length; i += 1) {
    const f = fixturePositions[i]!;
    dummy.position.set(f.x, f.canopyY ?? defaultCanopyY, f.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    canopyInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(f.x, f.poolY ?? 0.022, f.z);
    dummy.updateMatrix();
    poolInst.setMatrixAt(i, dummy.matrix);
  }
  canopyInst.instanceMatrix.needsUpdate = true;
  poolInst.instanceMatrix.needsUpdate = true;
  parent.add(canopyInst, poolInst);
  bucket.geometries.push(canopyGeo, poolGeo);
  bucket.materials.push(bulbMat, poolMat);
  return { canopyInst, poolInst };
}

/**
 * Lightweight drifting indoor dust motes (1 draw call via THREE.Points).
 */
export function createDustMotes(
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
  maxHeight: number,
  count: number,
  colorHex: number,
  parent: THREE.Group,
  bucket: DisposableBucket,
): ((elapsedSec: number) => void) & { setVisible: (visible: boolean) => void } {
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  let seed = 0x51a7f31;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < count; i += 1) {
    const x = bounds.minX + 0.8 + rand() * (bounds.maxX - bounds.minX - 1.6);
    const y = 0.35 + rand() * (maxHeight - 0.65);
    const z = bounds.minZ + 0.8 + rand() * (bounds.maxZ - bounds.minZ - 1.6);
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;
    phases[i] = rand() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: colorHex,
    size: 0.045,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  parent.add(points);
  bucket.geometries.push(geo);
  bucket.materials.push(mat);

  let lastUpdateSec = -1;
  const update = (elapsedSec: number): void => {
    if (!points.visible) return;
    // Throttle vertex drift updates slightly for low CPU overhead
    if (elapsedSec - lastUpdateSec < 0.05) return;
    lastUpdateSec = elapsedSec;
    const attr = geo.getAttribute('position') as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < count; i += 1) {
      const p = phases[i]!;
      const idx = i * 3;
      arr[idx] = basePositions[idx]! + Math.sin(elapsedSec * 0.32 + p) * 0.22;
      arr[idx + 1] = basePositions[idx + 1]! + Math.sin(elapsedSec * 0.45 + p * 1.7) * 0.14;
      arr[idx + 2] = basePositions[idx + 2]! + Math.cos(elapsedSec * 0.28 + p * 1.3) * 0.22;
    }
    attr.needsUpdate = true;
  };
  return Object.assign(update, {
    setVisible: (v: boolean): void => {
      points.visible = v;
    },
  });
}
