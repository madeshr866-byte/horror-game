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
  createDustMotes,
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

const HOUSE_ROOMS: readonly RoomZoneDef[] = [
  {
    id: 'front_porch',
    minX: -18,
    maxX: 18,
    minZ: 10,
    maxZ: 14,
    adjacent: ['foyer'],
  },
  {
    id: 'foyer',
    minX: -3.5,
    maxX: 3.5,
    minZ: -3.2,
    maxZ: 10,
    adjacent: ['front_porch', 'dining', 'living_room', 'hallway'],
  },
  {
    id: 'living_room',
    minX: 3.5,
    maxX: 10,
    minZ: -3.2,
    maxZ: 10,
    adjacent: ['foyer', 'laundry', 'hallway'],
  },
  {
    id: 'dining',
    minX: -10,
    maxX: -3.5,
    minZ: -3.2,
    maxZ: 10,
    adjacent: ['foyer', 'kitchen', 'hallway'],
  },
  {
    id: 'kitchen',
    minX: -18,
    maxX: -10,
    minZ: -3.2,
    maxZ: 10,
    adjacent: ['dining', 'hallway'],
  },
  {
    id: 'hallway',
    minX: -18,
    maxX: 10,
    minZ: -6.0,
    maxZ: -3.2,
    adjacent: ['bedroom_1', 'bedroom_2', 'bathroom', 'back_door', 'kitchen', 'dining', 'foyer', 'living_room'],
  },
  {
    id: 'bedroom_1',
    minX: -18,
    maxX: -9,
    minZ: -14,
    maxZ: -6.0,
    adjacent: ['hallway', 'bedroom_2'],
  },
  {
    id: 'bedroom_2',
    minX: -9,
    maxX: -2,
    minZ: -14,
    maxZ: -6.0,
    adjacent: ['hallway', 'bedroom_1'],
  },
  {
    id: 'bathroom',
    minX: -2,
    maxX: 4,
    minZ: -14,
    maxZ: -6.0,
    adjacent: ['hallway'],
  },
  {
    id: 'back_door',
    minX: 4,
    maxX: 10,
    minZ: -14,
    maxZ: -6.0,
    adjacent: ['hallway', 'garage'],
  },
  {
    id: 'garage',
    minX: 10,
    maxX: 18,
    minZ: -14,
    maxZ: 2.0,
    adjacent: ['back_door', 'laundry'],
  },
  {
    id: 'laundry',
    minX: 10,
    maxX: 18,
    minZ: 2.0,
    maxZ: 10.0,
    adjacent: ['garage', 'living_room'],
  },
];

const HOUSE_PROP_PLACEMENTS: readonly PropPlacement[] = [
  // Front Porch
  { room: 'front_porch', assetId: 'prop_porch_chair', x: -3.4, z: 11.8, rotY: 0.2 },
  { room: 'front_porch', assetId: 'prop_porch_chair', x: 3.4, z: 11.8, rotY: -0.2 },
  // Foyer
  { room: 'foyer', assetId: 'prop_grandfather_clock', x: -2.9, z: -2.35, rotY: 0 },
  { room: 'foyer', assetId: 'prop_coat_rack', x: 2.9, z: 8.6 },
  { room: 'foyer', assetId: 'prop_radiator', x: -2.8, z: 9.72, rotY: Math.PI },
  // Living Room (sofa & coffee table align with colliders)
  { room: 'living_room', assetId: 'prop_sofa', x: 6.7, z: 8.8, rotY: Math.PI },
  { room: 'living_room', assetId: 'prop_coffee_table', x: 6.7, z: 6.9, rotY: 0 },
  { room: 'living_room', assetId: 'prop_tv_stand', x: 6.7, z: -2.4, rotY: 0 },
  { room: 'living_room', assetId: 'prop_armchair', x: 4.5, z: 1.5, rotY: Math.PI * 0.45 },
  { room: 'living_room', assetId: 'prop_bookshelf', x: 9.45, z: -0.5, rotY: -Math.PI * 0.5 },
  { room: 'living_room', assetId: 'prop_floor_lamp', x: 8.8, z: 8.9 },
  // Dining Room
  { room: 'dining', assetId: 'prop_dining_table', x: -6.8, z: 1.5, rotY: 0 },
  { room: 'dining', assetId: 'prop_bookshelf', x: -9.45, z: 8.2, rotY: Math.PI * 0.5 },
  { room: 'dining', assetId: 'prop_radiator', x: -6.8, z: 9.72, rotY: Math.PI },
  { room: 'dining', assetId: 'prop_floor_lamp', x: -4.3, z: -2.3 },
  // Kitchen
  { room: 'kitchen', assetId: 'prop_fridge', x: -17.35, z: -1.8, rotY: Math.PI * 0.5 },
  { room: 'kitchen', assetId: 'prop_kitchen_counter', x: -17.35, z: 0.6, rotY: Math.PI * 0.5 },
  { room: 'kitchen', assetId: 'prop_stove', x: -17.35, z: 3.0, rotY: Math.PI * 0.5 },
  { room: 'kitchen', assetId: 'prop_kitchen_counter', x: -13.0, z: 3.2, rotY: 0 },
  { room: 'kitchen', assetId: 'prop_storage_shelf', x: -11.4, z: 9.45, rotY: Math.PI },
  // Master Bedroom (bedroom_1)
  { room: 'bedroom_1', assetId: 'prop_bed_frame', x: -13.0, z: -12.3, rotY: 0 },
  { room: 'bedroom_1', assetId: 'prop_nightstand', x: -11.3, z: -13.3, rotY: 0 },
  { room: 'bedroom_1', assetId: 'prop_desk', x: -16.2, z: -13.2, rotY: 0 },
  { room: 'bedroom_1', assetId: 'prop_floor_lamp', x: -10.1, z: -13.1 },
  // Guest Bedroom (bedroom_2) — hiding bed is placed by WorldInteractables!
  { room: 'bedroom_2', assetId: 'prop_desk', x: -2.9, z: -12.2, rotY: -Math.PI * 0.5 },
  { room: 'bedroom_2', assetId: 'prop_nightstand', x: -7.5, z: -12.8, rotY: 0 },
  { room: 'bedroom_2', assetId: 'prop_radiator', x: -3.2, z: -6.32, rotY: Math.PI },
  // Bathroom
  { room: 'bathroom', assetId: 'prop_bathtub', x: 2.8, z: -12.7, rotY: Math.PI * 0.5 },
  { room: 'bathroom', assetId: 'prop_toilet', x: 2.8, z: -8.6, rotY: -Math.PI * 0.5 },
  { room: 'bathroom', assetId: 'prop_bath_vanity', x: -0.9, z: -12.9, rotY: 0 },
  // Back Door / Mudroom
  { room: 'back_door', assetId: 'prop_coat_rack', x: 5.0, z: -13.0 },
  { room: 'back_door', assetId: 'prop_storage_shelf', x: 8.8, z: -13.3, rotY: 0 },
  // Garage (sedan & workbench align with colliders)
  { room: 'garage', assetId: 'prop_car_sedan', x: 13.8, z: -5.2, rotY: 0 },
  { room: 'garage', assetId: 'prop_workbench', x: 17.3, z: -6.2, rotY: -Math.PI * 0.5 },
  { room: 'garage', assetId: 'prop_storage_shelf', x: 11.4, z: 1.4, rotY: Math.PI },
  // Laundry / Utility Room
  { room: 'laundry', assetId: 'prop_washer', x: 11.4, z: 9.2, rotY: Math.PI },
  { room: 'laundry', assetId: 'prop_dryer', x: 12.4, z: 9.2, rotY: Math.PI },
  { room: 'laundry', assetId: 'prop_storage_shelf', x: 16.5, z: 3.0, rotY: 0 },
];

export function buildHouseMap(config: MapConfig, scene: THREE.Scene): BuiltMap {
  const group = new THREE.Group();
  const bucket = createDisposableBucket();
  const texLib = new ProceduralTextureLibrary('high');
  const { registerPbr, applyQuality } = createPbrMaterialManager(texLib, bucket);
  const addFloor = createFloorHelper(group, bucket);

  applyMapEnvironment(config, scene, group, bucket);

  // Mark front porch lamp for continuous subtle faulty-bulb flicker
  for (const lightHandle of bucket.lights) {
    if (lightHandle.id === 'house-porch-lamp') {
      lightHandle.ambientFlicker = true;
    }
  }

  const { rooms, roomMap } = createRoomZones(HOUSE_ROOMS, group);

  // --- PBR Floors & Ceiling (per-room surface character) ---
  const woodFloorMat = registerPbr('wood_floor', 8, 6, 0.86, 0.04);
  const darkPorchMat = registerPbr('wood_dark', 8, 2, 0.9, 0.03);
  const kitchenTileMat = registerPbr('tile_kitchen', 4, 5, 0.68, 0.08);
  const bathTileMat = registerPbr('tile_bath', 4, 4, 0.42, 0.12);
  const garageConcreteMat = registerPbr('concrete_stair', 5, 6, 0.92, 0.05);
  const rugMat = registerPbr('carpet_aged', 2, 2, 0.98, 0.02);
  const ceilingMat = registerPbr('ceiling_popcorn', 9, 7, 0.96, 0.02);

  addFloor(0, 0, 36, 28, woodFloorMat, 0);
  addFloor(-14.0, 3.4, 8.0, 13.2, kitchenTileMat, 0.008);
  addFloor(1.0, -10.0, 6.0, 8.0, bathTileMat, 0.008);
  addFloor(14.0, -6.0, 8.0, 16.0, garageConcreteMat, 0.008);
  addFloor(14.0, 6.0, 8.0, 8.0, kitchenTileMat, 0.008);
  addFloor(0.0, 12.0, 36.0, 4.0, darkPorchMat, 0.01);
  // Decorative rugs (foyer runner, living area, dining center)
  addFloor(0.0, 3.5, 3.6, 5.2, rugMat, 0.015);
  addFloor(6.7, 7.6, 3.8, 2.8, rugMat, 0.015);
  addFloor(-4.0, -4.6, 26.0, 1.8, rugMat, 0.014);

  const ceilGeo = new THREE.PlaneGeometry(36, 28);
  ceilGeo.rotateX(Math.PI * 0.5);
  const ceilMesh = new THREE.Mesh(ceilGeo, ceilingMat);
  ceilMesh.position.set(0, 3.4, 0);
  group.add(ceilMesh);
  bucket.geometries.push(ceilGeo);

  // --- Merged Static Architecture Walls, Lintels & Baseboards ---
  const wallOuterMat = registerPbr('plaster_worn', 7, 1.5, 0.92, 0.04);
  const wallInnerMat = registerPbr('plaster_hall', 5, 1.0, 0.9, 0.04);
  const trimWoodMat = registerPbr('wood_dark', 3, 1, 0.72, 0.08);
  const bathWallMat = registerPbr('tile_bath', 5, 2, 0.45, 0.08);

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
    if (box.id.startsWith('house-wall-') || box.id.startsWith('house-facade-')) {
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

  appendDoorLintels(config.doors, 3.4, innerBoxes, 0.35);
  // Open archway headers matching wall gaps
  innerBoxes.push(
    { x: 0.0, y: 2.9, z: -3.2, sx: 2.8, sy: 1.0, sz: 0.35 },
    { x: 7.0, y: 2.9, z: -6.0, sx: 2.2, sy: 1.0, sz: 0.35 },
    { x: -9.0, y: 2.9, z: -10.0, sx: 0.35, sy: 1.0, sz: 1.8 },
    { x: 13.7, y: 2.9, z: 2.0, sx: 2.2, sy: 1.0, sz: 0.35 },
    { x: -10.0, y: 2.9, z: 4.5, sx: 0.35, sy: 1.0, sz: 2.6 },
    { x: -3.5, y: 2.9, z: 4.5, sx: 0.35, sy: 1.0, sz: 2.6 },
    { x: 3.5, y: 2.9, z: 4.5, sx: 0.35, sy: 1.0, sz: 2.6 },
  );

  const mergedOuter = makeMergedStaticBoxes(outerBoxes, wallOuterMat);
  const mergedInner = makeMergedStaticBoxes(innerBoxes, wallInnerMat);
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

  // Bathroom lower tile wainscoting
  const bathWainscot = makeMergedStaticBoxes(
    [
      { x: 1.0, y: 1.15, z: -13.94, sx: 5.7, sy: 2.3, sz: 0.06 },
      { x: -1.78, y: 1.15, z: -10.0, sx: 0.06, sy: 2.3, sz: 7.8 },
      { x: 3.78, y: 1.15, z: -10.0, sx: 0.06, sy: 2.3, sz: 7.8 },
    ],
    bathWallMat,
  );
  if (bathWainscot) {
    roomMap.get('bathroom')?.propGroup.add(bathWainscot);
    bucket.geometries.push(bathWainscot.geometry);
  }

  // --- Room-Culled Furniture & Props ---
  placeRoomProps(HOUSE_PROP_PLACEMENTS, roomMap);

  // Dining chairs around table (-6.8, 1.5)
  placeClonedProps(
    'prop_chair',
    [
      { x: -7.5, z: 0.65, rotY: 0 },
      { x: -6.1, z: 0.65, rotY: 0 },
      { x: -7.5, z: 2.35, rotY: Math.PI },
      { x: -6.1, z: 2.35, rotY: Math.PI },
    ],
    roomMap.get('dining')?.propGroup,
  );

  // --- Instanced Architectural Details (porch posts, ceiling timber beams, wall art) ---
  createInstancedGroup(
    new THREE.BoxGeometry(0.24, 3.4, 0.24),
    trimWoodMat,
    [
      { x: -5.5, y: 1.7, z: 13.8 },
      { x: -2.1, y: 1.7, z: 13.8 },
      { x: 2.1, y: 1.7, z: 13.8 },
      { x: 5.5, y: 1.7, z: 13.8 },
    ],
    roomMap.get('front_porch')?.propGroup ?? group,
    bucket,
    false,
  );

  createInstancedGroup(
    new THREE.BoxGeometry(6.8, 0.22, 0.3),
    trimWoodMat,
    [
      { x: 0, y: 3.28, z: -0.6 },
      { x: 0, y: 3.28, z: 3.5 },
      { x: 0, y: 3.28, z: 7.4 },
    ],
    roomMap.get('foyer')?.propGroup ?? group,
    bucket,
    false,
  );

  createInstancedGroup(
    new THREE.BoxGeometry(0.85, 0.62, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.78 }),
    [
      { x: -9.5, y: 1.65, z: -5.78, rotY: 0 },
      { x: -2.2, y: 1.65, z: -5.78, rotY: 0 },
      { x: 3.8, y: 1.65, z: -5.78, rotY: 0 },
      { x: -3.28, y: 1.65, z: 1.2, rotY: Math.PI * 0.5 },
      { x: 3.28, y: 1.65, z: 1.2, rotY: -Math.PI * 0.5 },
      { x: 6.7, y: 1.65, z: 9.78, rotY: Math.PI },
    ],
    group,
    bucket,
  );

  // --- Baked-looking Lighting Aids: Emissive Ceiling Canopies + Additive Floor Light Pools ---
  // Uses zero extra dynamic PointLights beyond the 5 accent lights in house.ts!
  const fixturePositions = config.lighting.accentLights.map((l) => ({
    x: l.position.x,
    z: l.position.z,
    canopyY: l.id === 'house-porch-lamp' ? 3.25 : 3.35,
  }));
  fixturePositions.push(
    { x: 6.7, z: 3.5, canopyY: 3.35 }, // living_room
    { x: -6.8, z: 3.5, canopyY: 3.35 }, // dining
    { x: -13.5, z: -9.8, canopyY: 3.35 }, // bedroom_1
    { x: -5.5, z: -9.5, canopyY: 3.35 }, // bedroom_2
    { x: 1.0, z: -10.0, canopyY: 3.35 }, // bathroom
    { x: 14.0, z: 6.0, canopyY: 3.35 }, // laundry
    { x: 7.0, z: -9.8, canopyY: 3.35 }, // back_door
  );
  addFixtureCanopiesAndPools(fixturePositions, 3.35, texLib, group, bucket, {
    poolSize: 5.8,
    poolOpacity: 0.27,
  });

  // Drifting warm indoor dust motes (1 draw call)
  const updateDust = createDustMotes(
    { minX: -17, maxX: 17, minZ: -13, maxZ: 9.5 },
    3.1,
    180,
    0xdcc29e,
    group,
    bucket,
  );

  const updateVisibility = createRoomCulling(rooms, roomMap, 'foyer');
  scene.add(group);

  return {
    group,
    lights: bucket.lights,
    updateVisibility,
    updateAtmosphere: updateDust,
    applyQuality: (quality) => {
      updateDust.setVisible(quality !== 'mobile');
      applyQuality(quality);
    },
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
