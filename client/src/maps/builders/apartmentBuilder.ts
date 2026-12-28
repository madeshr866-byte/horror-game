import type { MapConfig } from '@escape/shared';
import * as THREE from 'three';
import { ProceduralTextureLibrary } from '../../assets/proceduralTextures.js';
import {
  applyMapEnvironment,
  createDisposableBucket,
} from '../blockoutHelpers.js';
import type { BuiltMap } from '../types.js';
import {
  type PropPlacement,
  type RoomZoneDef,
  type StaticBoxSpec,
  addFixtureCanopiesAndPools,
  appendDoorLintels,
  createFloorHelper,
  createInstancedGroup,
  createPbrMaterialManager,
  createRoomCulling,
  createRoomZones,
  disposeGroupGeosAndMats,
  makeMergedStaticBoxes,
  placeClonedProps,
  placeRoomProps,
} from './sharedMapBuilder.js';

const APARTMENT_PROP_PLACEMENTS: readonly PropPlacement[] = [
  // Living room
  { room: 'living_room', assetId: 'prop_sofa', x: -4.0, z: 9.8, rotY: Math.PI },
  { room: 'living_room', assetId: 'prop_coffee_table', x: -4.0, z: 7.7, rotY: 0 },
  { room: 'living_room', assetId: 'prop_tv_stand', x: -4.0, z: 3.1, rotY: 0 },
  { room: 'living_room', assetId: 'prop_armchair', x: -10.8, z: 4.2, rotY: Math.PI * 0.25 },
  { room: 'living_room', assetId: 'prop_bookshelf', x: -1.4, z: 3.05, rotY: 0 },
  { room: 'living_room', assetId: 'prop_floor_lamp', x: -1.9, z: 9.8 },
  { room: 'living_room', assetId: 'prop_radiator', x: -8.6, z: 10.85, rotY: Math.PI },
  // Kitchen
  { room: 'kitchen', assetId: 'prop_fridge', x: 14.0, z: 3.4, rotY: -Math.PI * 0.5 },
  { room: 'kitchen', assetId: 'prop_kitchen_counter', x: 14.05, z: 6.2, rotY: -Math.PI * 0.5 },
  { room: 'kitchen', assetId: 'prop_stove', x: 14.05, z: 9.1, rotY: -Math.PI * 0.5 },
  { room: 'kitchen', assetId: 'prop_dining_table', x: 8.6, z: 6.7, rotY: 0 },
  { room: 'kitchen', assetId: 'prop_radiator', x: 10.2, z: 10.85, rotY: Math.PI },
  // Master Bedroom
  { room: 'master_bed', assetId: 'prop_desk', x: -5.2, z: -9.8, rotY: 0 },
  { room: 'master_bed', assetId: 'prop_nightstand', x: -14.2, z: -7.1, rotY: Math.PI * 0.5 },
  { room: 'master_bed', assetId: 'prop_floor_lamp', x: -14.1, z: -10.1 },
  { room: 'master_bed', assetId: 'prop_radiator', x: -9.4, z: -10.85, rotY: 0 },
  // Bathroom
  { room: 'bathroom', assetId: 'prop_toilet', x: 2.8, z: -9.9, rotY: 0 },
  { room: 'bathroom', assetId: 'prop_bath_vanity', x: -2.9, z: -9.9, rotY: 0 },
  // Bedroom 2
  { room: 'bedroom_2', assetId: 'prop_bed_frame', x: 5.5, z: -9.7, rotY: Math.PI * 0.5 },
  { room: 'bedroom_2', assetId: 'prop_bookshelf', x: 14.3, z: -5.2, rotY: -Math.PI * 0.5 },
  { room: 'bedroom_2', assetId: 'prop_floor_lamp', x: 4.9, z: -3.2 },
  { room: 'bedroom_2', assetId: 'prop_radiator', x: 10.5, z: -10.85, rotY: 0 },
  // Entry Hall
  { room: 'entry_hall', assetId: 'prop_coat_rack', x: -10.6, z: -1.75 },
  { room: 'entry_hall', assetId: 'prop_radiator', x: 3.5, z: -2.14, rotY: 0 },
];

const APARTMENT_ROOMS: readonly RoomZoneDef[] = [
  { id: 'stairwell', minX: -15, maxX: -11.5, minZ: -2.4, maxZ: 2.4, adjacent: ['entry_hall'] },
  {
    id: 'entry_hall',
    minX: -11.5,
    maxX: 15,
    minZ: -2.4,
    maxZ: 2.4,
    adjacent: ['stairwell', 'master_bed', 'bathroom', 'bedroom_2', 'living_room', 'kitchen'],
  },
  { id: 'master_bed', minX: -15, maxX: -4, minZ: -11, maxZ: -2.4, adjacent: ['entry_hall'] },
  { id: 'bathroom', minX: -4, maxX: 4, minZ: -11, maxZ: -2.4, adjacent: ['entry_hall'] },
  { id: 'bedroom_2', minX: 4, maxX: 15, minZ: -11, maxZ: -2.4, adjacent: ['entry_hall'] },
  { id: 'living_room', minX: -15, maxX: 2, minZ: 2.4, maxZ: 11, adjacent: ['entry_hall', 'kitchen'] },
  { id: 'kitchen', minX: 2, maxX: 15, minZ: 2.4, maxZ: 11, adjacent: ['entry_hall', 'living_room'] },
];

export function buildApartmentMap(config: MapConfig, scene: THREE.Scene): BuiltMap {
  const group = new THREE.Group();
  const bucket = createDisposableBucket();
  const texLib = new ProceduralTextureLibrary('high');
  const { registerPbr, applyQuality } = createPbrMaterialManager(texLib, bucket);
  const addFloor = createFloorHelper(group, bucket);

  applyMapEnvironment(config, scene, group, bucket);

  const { rooms, roomMap } = createRoomZones(APARTMENT_ROOMS, group);

  // --- Textured Floors & Ceiling ---
  const woodFloorMat = registerPbr('wood_floor', 6, 4, 0.85, 0.04);
  const kitchenTileMat = registerPbr('tile_kitchen', 5, 4, 0.65, 0.08);
  const bathTileMat = registerPbr('tile_bath', 5, 5, 0.42, 0.12);
  const stairConcreteMat = registerPbr('concrete_stair', 2, 2, 0.92, 0.05);
  const rugMat = registerPbr('carpet_aged', 1, 1, 0.98, 0.02);
  const ceilingMat = registerPbr('ceiling_popcorn', 8, 6, 0.96, 0.02);

  addFloor(0, 0, 30, 22, woodFloorMat, 0);
  addFloor(8.5, 6.7, 13.0, 8.6, kitchenTileMat, 0.008);
  addFloor(0.0, -6.7, 8.0, 8.6, bathTileMat, 0.008);
  addFloor(-13.25, 0, 3.5, 4.8, stairConcreteMat, 0.009);
  addFloor(1.5, 0, 24.5, 2.2, rugMat, 0.015);
  addFloor(-4.0, 7.6, 4.6, 3.4, rugMat, 0.016);

  const ceilGeo = new THREE.PlaneGeometry(30, 22);
  ceilGeo.rotateX(Math.PI * 0.5);
  const ceilMesh = new THREE.Mesh(ceilGeo, ceilingMat);
  ceilMesh.position.set(0, 3.2, 0);
  group.add(ceilMesh);
  bucket.geometries.push(ceilGeo);

  // --- Merged Static Architecture Walls ---
  const wallOuterMat = registerPbr('plaster_worn', 6, 1.5, 0.92, 0.04);
  const wallHallMat = registerPbr('plaster_hall', 4, 1.0, 0.9, 0.04);
  const bathWallMat = registerPbr('tile_bath', 6, 2, 0.45, 0.08);
  const trimWoodMat = registerPbr('wood_dark', 2, 1, 0.72, 0.08);

  const outerBoxes: StaticBoxSpec[] = [];
  const innerBoxes: StaticBoxSpec[] = [];
  const baseboardBoxes: StaticBoxSpec[] = [];

  for (const box of config.boxes) {
    if (box.tag !== 'wall') continue;
    const entry: StaticBoxSpec = {
      x: box.position.x,
      y: box.position.y,
      z: box.position.z,
      sx: box.size.x,
      sy: box.size.y,
      sz: box.size.z,
    };
    if (box.id.startsWith('apt-wall-')) {
      outerBoxes.push(entry);
    } else {
      innerBoxes.push(entry);
    }
    baseboardBoxes.push({
      x: box.position.x,
      y: 0.09,
      z: box.position.z,
      sx: box.size.x + 0.05,
      sy: 0.18,
      sz: box.size.z + 0.05,
    });
  }

  appendDoorLintels(config.doors, 3.2, innerBoxes, 0.35);
  // Open archway header between Living Room & Kitchen (x=2.0, z=6.7, gap 2.2m)
  innerBoxes.push({ x: 2.0, y: 2.8, z: 6.7, sx: 0.35, sy: 0.8, sz: 2.2 });

  const mergedOuter = makeMergedStaticBoxes(outerBoxes, wallOuterMat);
  const mergedInner = makeMergedStaticBoxes(innerBoxes, wallHallMat);
  const mergedBaseboards = makeMergedStaticBoxes(baseboardBoxes, trimWoodMat);
  if (mergedOuter) {
    group.add(mergedOuter);
    bucket.geometries.push(mergedOuter.geometry);
  }
  if (mergedInner) {
    group.add(mergedInner);
    bucket.geometries.push(mergedInner.geometry);
  }
  if (mergedBaseboards) {
    group.add(mergedBaseboards);
    bucket.geometries.push(mergedBaseboards.geometry);
  }

  // Bathroom lower tile accent wainscoting
  const bathWainscot = makeMergedStaticBoxes(
    [
      { x: 0, y: 1.25, z: -10.95, sx: 7.7, sy: 2.5, sz: 0.06 },
      { x: -3.78, y: 1.25, z: -6.7, sx: 0.06, sy: 2.5, sz: 8.4 },
      { x: 3.78, y: 1.25, z: -6.7, sx: 0.06, sy: 2.5, sz: 8.4 },
    ],
    bathWallMat,
  );
  if (bathWainscot) {
    roomMap.get('bathroom')?.propGroup.add(bathWainscot);
    bucket.geometries.push(bathWainscot.geometry);
  }

  // --- GLB Furniture & Props ---
  placeRoomProps(APARTMENT_PROP_PLACEMENTS, roomMap);

  // --- Instanced Repeated Props ---
  const stairGroup = roomMap.get('stairwell')?.propGroup;
  if (stairGroup) {
    createInstancedGroup(
      new THREE.BoxGeometry(0.42, 0.2, 2.2),
      stairConcreteMat,
      Array.from({ length: 5 }, (_, i) => ({
        x: -14.65 + i * 0.22,
        y: 0.1 + (4 - i) * 0.08,
        z: 0,
      })),
      stairGroup,
      bucket,
      false,
    );
  }

  placeClonedProps(
    'prop_chair',
    [
      { x: 7.9, z: 5.95, rotY: 0 },
      { x: 9.3, z: 5.95, rotY: 0 },
      { x: 7.9, z: 7.45, rotY: Math.PI },
      { x: 9.3, z: 7.45, rotY: Math.PI },
    ],
    roomMap.get('kitchen')?.propGroup,
  );

  createInstancedGroup(
    new THREE.BoxGeometry(0.85, 0.62, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.78 }),
    [
      { x: -3.7, y: 1.65, z: -2.18, rotY: 0 },
      { x: 3.95, y: 1.65, z: -2.18, rotY: 0 },
      { x: 0.25, y: 1.65, z: 2.18, rotY: Math.PI },
      { x: -11.8, y: 1.65, z: 2.62, rotY: 0 },
      { x: -14.95, y: 1.68, z: 4.2, rotY: Math.PI * 0.5 },
      { x: 14.95, y: 1.68, z: -7.8, rotY: -Math.PI * 0.5 },
    ],
    group,
    bucket,
  );

  // --- Baked-looking Lighting Aids ---
  const fixturePositions = config.lighting.accentLights.map((l) => ({
    x: l.position.x,
    z: l.position.z,
  }));
  fixturePositions.push({ x: -9.5, z: -6.5 }, { x: 9.5, z: -6.5 });
  addFixtureCanopiesAndPools(fixturePositions, 3.15, texLib, group, bucket);

  const updateVisibility = createRoomCulling(rooms, roomMap, 'entry_hall');

  scene.add(group);

  return {
    group,
    lights: bucket.lights,
    updateVisibility,
    applyQuality,
    dispose: () => {
      for (const room of rooms) {
        disposeGroupGeosAndMats(room.propGroup);
      }
      for (const geo of bucket.geometries) geo.dispose();
      for (const mat of bucket.materials) mat.dispose();
      texLib.dispose();
    },
  };
}
