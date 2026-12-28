import type { MapConfig } from '@escape/shared';
import * as THREE from 'three';
import { ProceduralTextureLibrary } from '../../assets/proceduralTextures.js';
import {
  applyMapEnvironment,
  createDisposableBucket,
} from '../blockoutHelpers.js';
import type { BuiltMap } from '../types.js';
import {
  type InstancedBoxSpec,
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
  placeRoomProps,
} from './sharedMapBuilder.js';

/**
 * Enclosed rooms use room-based culling; the large central open-plan cubicle area
 * is split into 4 spatial chunks (cubicle_nw/ne/sw/se) so culling stays tight.
 */
const OFFICE_CULL_ZONES: readonly RoomZoneDef[] = [
  { id: 'office_lobby', minX: -25, maxX: -14, minZ: -8, maxZ: 8, adjacent: ['office_meeting_a', 'office_break', 'cubicle_nw', 'cubicle_sw'] },
  { id: 'office_meeting_a', minX: -25, maxX: -14, minZ: -18, maxZ: -8, adjacent: ['office_lobby', 'office_manager_1', 'cubicle_nw'] },
  { id: 'office_break', minX: -25, maxX: -14, minZ: 8, maxZ: 18, adjacent: ['office_lobby', 'office_supply', 'cubicle_sw'] },
  { id: 'office_supply', minX: -14, maxX: -5, minZ: 11.5, maxZ: 18, adjacent: ['office_break', 'office_lounge', 'cubicle_sw'] },
  { id: 'office_lounge', minX: -5, maxX: 15, minZ: 11.5, maxZ: 18, adjacent: ['office_supply', 'office_copier', 'cubicle_sw', 'cubicle_se'] },
  { id: 'office_manager_1', minX: -14, maxX: -4, minZ: -18, maxZ: -11.5, adjacent: ['office_meeting_a', 'office_manager_2', 'cubicle_nw'] },
  { id: 'office_manager_2', minX: -4, maxX: 6, minZ: -18, maxZ: -11.5, adjacent: ['office_manager_1', 'office_meeting_b', 'cubicle_nw', 'cubicle_ne'] },
  { id: 'office_meeting_b', minX: 6, maxX: 15, minZ: -18, maxZ: -11.5, adjacent: ['office_manager_2', 'office_server', 'cubicle_ne'] },
  { id: 'office_server', minX: 15, maxX: 25, minZ: -18, maxZ: -4, adjacent: ['office_meeting_b', 'cubicle_ne', 'office_restrooms'] },
  { id: 'office_restrooms', minX: 15, maxX: 25, minZ: -4, maxZ: 7, adjacent: ['office_server', 'office_copier', 'cubicle_ne', 'cubicle_se'] },
  { id: 'office_copier', minX: 15, maxX: 25, minZ: 7, maxZ: 18, adjacent: ['office_restrooms', 'office_lounge', 'cubicle_se'] },
  // Open-plan cubicle spatial chunks (2x2 split inside x:[-14,15], z:[-11.5,11.5])
  { id: 'cubicle_nw', minX: -14, maxX: 0.5, minZ: -11.5, maxZ: 0, adjacent: ['office_lobby', 'office_meeting_a', 'office_manager_1', 'office_manager_2', 'cubicle_ne', 'cubicle_sw'] },
  { id: 'cubicle_ne', minX: 0.5, maxX: 15, minZ: -11.5, maxZ: 0, adjacent: ['office_manager_2', 'office_meeting_b', 'office_server', 'office_restrooms', 'cubicle_nw', 'cubicle_se'] },
  { id: 'cubicle_sw', minX: -14, maxX: 0.5, minZ: 0, maxZ: 11.5, adjacent: ['office_lobby', 'office_break', 'office_supply', 'office_lounge', 'cubicle_nw', 'cubicle_se'] },
  { id: 'cubicle_se', minX: 0.5, maxX: 15, minZ: 0, maxZ: 11.5, adjacent: ['office_lounge', 'office_restrooms', 'office_copier', 'cubicle_ne', 'cubicle_sw'] },
];

const OFFICE_PROP_PLACEMENTS: readonly PropPlacement[] = [
  // Lobby / Reception
  { room: 'office_lobby', assetId: 'prop_water_cooler', x: -15.2, z: -6.2 },
  { room: 'office_lobby', assetId: 'prop_desk', x: -16.8, z: -1.8, rotY: Math.PI * 0.5, scale: 1.05 },
  { room: 'office_lobby', assetId: 'prop_monitor_setup', x: -16.8, y: 0.82, z: -1.8, rotY: -Math.PI * 0.5 },
  // Meeting Room A
  { room: 'office_meeting_a', assetId: 'prop_conference_table', x: -19.5, z: -12.6, rotY: 0 },
  { room: 'office_meeting_a', assetId: 'prop_office_chair', x: -20.6, z: -13.9, rotY: 0 },
  { room: 'office_meeting_a', assetId: 'prop_office_chair', x: -18.4, z: -13.9, rotY: 0 },
  { room: 'office_meeting_a', assetId: 'prop_office_chair', x: -19.5, z: -11.3, rotY: Math.PI },
  // Meeting Room B
  { room: 'office_meeting_b', assetId: 'prop_conference_table', x: 10.6, z: -14.8, rotY: 0, scale: 0.92 },
  { room: 'office_meeting_b', assetId: 'prop_office_chair', x: 9.6, z: -16.1, rotY: 0 },
  { room: 'office_meeting_b', assetId: 'prop_office_chair', x: 11.6, z: -16.1, rotY: 0 },
  // Manager Offices
  { room: 'office_manager_1', assetId: 'prop_desk', x: -9.5, z: -15.6, rotY: 0 },
  { room: 'office_manager_1', assetId: 'prop_office_chair', x: -9.5, z: -16.7, rotY: 0 },
  { room: 'office_manager_1', assetId: 'prop_bookshelf', x: -13.3, z: -13.2, rotY: Math.PI * 0.5 },
  { room: 'office_manager_2', assetId: 'prop_desk', x: 0.5, z: -15.6, rotY: 0 },
  { room: 'office_manager_2', assetId: 'prop_office_chair', x: 0.5, z: -16.7, rotY: 0 },
  { room: 'office_manager_2', assetId: 'prop_bookshelf', x: 5.2, z: -15.4, rotY: -Math.PI * 0.5 },
  // Break Room / Kitchenette
  { room: 'office_break', assetId: 'prop_vending_machine', x: -24.2, z: 10.6, rotY: Math.PI * 0.5 },
  { room: 'office_break', assetId: 'prop_fridge', x: -24.2, z: 12.6, rotY: Math.PI * 0.5 },
  { room: 'office_break', assetId: 'prop_water_cooler', x: -15.2, z: 9.0 },
  { room: 'office_break', assetId: 'prop_dining_table', x: -18.8, z: 14.2, rotY: 0 },
  // Supply Closet
  { room: 'office_supply', assetId: 'prop_storage_shelf', x: -6.2, z: 16.5, rotY: -Math.PI * 0.5 },
  { room: 'office_supply', assetId: 'prop_crate_stack', x: -12.2, z: 12.8, rotY: 0.2 },
  // South Lounge
  { room: 'office_lounge', assetId: 'prop_sofa', x: 5.0, z: 16.6, rotY: Math.PI },
  { room: 'office_lounge', assetId: 'prop_coffee_table', x: 5.0, z: 14.8, rotY: 0 },
  { room: 'office_lounge', assetId: 'prop_storage_shelf', x: 13.6, z: 16.6, rotY: Math.PI },
  // Server Room (racks lining walls)
  { room: 'office_server', assetId: 'prop_server_rack', x: 17.5, z: -16.8, rotY: 0 },
  { room: 'office_server', assetId: 'prop_server_rack', x: 19.2, z: -16.8, rotY: 0 },
  { room: 'office_server', assetId: 'prop_server_rack', x: 20.9, z: -16.8, rotY: 0 },
  { room: 'office_server', assetId: 'prop_server_rack', x: 23.8, z: -13.2, rotY: -Math.PI * 0.5 },
  { room: 'office_server', assetId: 'prop_server_rack', x: 23.8, z: -6.4, rotY: -Math.PI * 0.5 },
  // Restrooms
  { room: 'office_restrooms', assetId: 'prop_bath_vanity', x: 18.0, z: -3.0, rotY: 0 },
  { room: 'office_restrooms', assetId: 'prop_toilet', x: 23.6, z: -1.6, rotY: -Math.PI * 0.5 },
  { room: 'office_restrooms', assetId: 'prop_toilet', x: 23.6, z: 1.0, rotY: -Math.PI * 0.5 },
  // Copier / Print Room
  { room: 'office_copier', assetId: 'prop_copier_machine', x: 18.2, z: 8.6, rotY: 0 },
  { room: 'office_copier', assetId: 'prop_copier_machine', x: 20.6, z: 8.6, rotY: 0 },
  { room: 'office_copier', assetId: 'prop_storage_shelf', x: 23.8, z: 11.4, rotY: -Math.PI * 0.5 },
];

export function buildOfficeMap(config: MapConfig, scene: THREE.Scene): BuiltMap {
  const group = new THREE.Group();
  const bucket = createDisposableBucket();
  const texLib = new ProceduralTextureLibrary('high');
  const { registerPbr, applyQuality } = createPbrMaterialManager(texLib, bucket);
  const addFloor = createFloorHelper(group, bucket);

  applyMapEnvironment(config, scene, group, bucket);

  // Mark buzzing fluorescents for subtle ambient flicker; server lamp pulses red/blue below.
  let serverPointLight: THREE.PointLight | null = null;
  for (const h of bucket.lights) {
    if (h.id === 'office-lamp-lobby' || h.id === 'office-lamp-cubicles') {
      h.ambientFlicker = true;
    } else if (h.id === 'office-lamp-server' && h.light instanceof THREE.PointLight) {
      serverPointLight = h.light;
    }
  }

  const { rooms, roomMap } = createRoomZones(OFFICE_CULL_ZONES, group);

  // --- PBR Floors & Drop-Ceiling ---
  const carpetMat = registerPbr('carpet_office', 12, 9, 0.96, 0.02);
  const linoleumMat = registerPbr('linoleum_office', 5, 5, 0.56, 0.08);
  const serverFloorMat = registerPbr('brushed_metal', 6, 7, 0.34, 0.65);
  const dropCeilingMat = registerPbr('ceiling_drop', 16, 12, 0.92, 0.04);
  const solidWallMat = registerPbr('plaster_hall', 8, 1.4, 0.88, 0.04);
  const outerWallMat = registerPbr('plaster_worn', 10, 1.5, 0.9, 0.04);
  const trimMat = registerPbr('brushed_metal', 4, 1, 0.45, 0.72);
  const cubicleMat = new THREE.MeshStandardMaterial({ color: 0x4f5f6b, roughness: 0.88, metalness: 0.08 });
  const deskMat = new THREE.MeshStandardMaterial({ color: 0x5c4e3f, roughness: 0.68, metalness: 0.06 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x8cb8d1,
    roughness: 0.14,
    metalness: 0.25,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  bucket.materials.push(cubicleMat, deskMat, glassMat);

  addFloor(0, 0, 50, 36, carpetMat, 0);
  addFloor(-19.5, 0, 11, 16, linoleumMat, 0.008); // Lobby
  addFloor(-19.5, 13, 11, 10, linoleumMat, 0.008); // Break room
  addFloor(20.0, 1.5, 10, 11, linoleumMat, 0.008); // Restrooms
  addFloor(20.0, 12.5, 10, 11, linoleumMat, 0.008); // Copier room
  addFloor(20.0, -11.0, 10, 14, serverFloorMat, 0.01); // Server raised metal floor

  const ceilGeo = new THREE.PlaneGeometry(50, 36);
  ceilGeo.rotateX(Math.PI * 0.5);
  const ceilMesh = new THREE.Mesh(ceilGeo, dropCeilingMat);
  ceilMesh.position.set(0, 3.3, 0);
  group.add(ceilMesh);
  bucket.geometries.push(ceilGeo);

  // --- Merged Static Walls, Columns, Glass Walls, Lintels & Instanced Cubicles/Desks ---
  const outerBoxes: StaticBoxSpec[] = [];
  const innerBoxes: StaticBoxSpec[] = [];
  const glassBoxes: StaticBoxSpec[] = [];
  const baseboardBoxes: StaticBoxSpec[] = [];
  const cubicleSpecs: InstancedBoxSpec[] = [];
  const deskSpecs: InstancedBoxSpec[] = [];
  const chairSpecs: InstancedBoxSpec[] = [];
  const monitorSpecs: InstancedBoxSpec[] = [];

  for (const box of config.boxes) {
    const spec: StaticBoxSpec = {
      x: box.position.x,
      y: box.position.y,
      z: box.position.z,
      sx: box.size.x,
      sy: box.size.y,
      sz: box.size.z,
    };
    if (box.id.startsWith('office-glass-')) {
      glassBoxes.push(spec);
    } else if (box.id.startsWith('cub-part-')) {
      cubicleSpecs.push(spec);
    } else if (box.id.startsWith('cub-desk-')) {
      deskSpecs.push(spec);
      const facingNorth = box.id.endsWith('-nw') || box.id.endsWith('-ne');
      chairSpecs.push({
        x: box.position.x,
        y: 0.42,
        z: box.position.z + (facingNorth ? -0.78 : 0.78),
        rotY: facingNorth ? 0 : Math.PI,
      });
      monitorSpecs.push({
        x: box.position.x,
        y: 0.98,
        z: box.position.z + (facingNorth ? 0.14 : -0.14),
        rotY: facingNorth ? Math.PI : 0,
      });
    } else if (box.id.startsWith('office-wall-') || box.id.startsWith('office-exit-')) {
      outerBoxes.push(spec);
      baseboardBoxes.push({ ...spec, y: 0.08, sy: 0.16 });
    } else if (box.tag === 'wall' || box.tag === 'pillar') {
      innerBoxes.push(spec);
      baseboardBoxes.push({ ...spec, y: 0.08, sy: 0.16 });
    }
  }

  appendDoorLintels(config.doors, 3.3, innerBoxes, 0.34);

  const outerMesh = makeMergedStaticBoxes(outerBoxes, outerWallMat);
  if (outerMesh) {
    outerMesh.receiveShadow = true;
    group.add(outerMesh);
    bucket.geometries.push(outerMesh.geometry);
  }
  const innerMesh = makeMergedStaticBoxes(innerBoxes, solidWallMat);
  if (innerMesh) {
    innerMesh.castShadow = true;
    innerMesh.receiveShadow = true;
    group.add(innerMesh);
    bucket.geometries.push(innerMesh.geometry);
  }
  const glassMesh = makeMergedStaticBoxes(glassBoxes, glassMat);
  if (glassMesh) {
    glassMesh.renderOrder = 4;
    group.add(glassMesh);
    bucket.geometries.push(glassMesh.geometry);
  }
  const baseMesh = makeMergedStaticBoxes(baseboardBoxes, trimMat);
  if (baseMesh) {
    group.add(baseMesh);
    bucket.geometries.push(baseMesh.geometry);
  }

  // Instanced repeated cubicle partitions, desks, chairs, and glowing monitors (4 draw calls total!)
  if (cubicleSpecs.length > 0) {
    createInstancedGroup(new THREE.BoxGeometry(1, 1, 1), cubicleMat, cubicleSpecs, group, bucket, false);
  }
  if (deskSpecs.length > 0) {
    createInstancedGroup(new THREE.BoxGeometry(1, 1, 1), deskMat, deskSpecs, group, bucket, false);
  }
  if (chairSpecs.length > 0) {
    const cGeo = new THREE.BoxGeometry(0.48, 0.56, 0.48);
    const cMat = new THREE.MeshStandardMaterial({ color: 0x242b33, roughness: 0.8 });
    createInstancedGroup(cGeo, cMat, chairSpecs, group, bucket);
  }
  if (monitorSpecs.length > 0) {
    const mGeo = new THREE.BoxGeometry(0.58, 0.34, 0.05);
    const mMat = new THREE.MeshStandardMaterial({
      color: 0x1a2028,
      emissive: 0x244c6e,
      emissiveIntensity: 0.48,
      roughness: 0.3,
    });
    createInstancedGroup(mGeo, mMat, monitorSpecs, group, bucket);
  }

  // Back stairwell visual-only locked fire door + glowing EXIT signs
  const stairDoorGeo = new THREE.BoxGeometry(1.4, 2.35, 0.14);
  const stairDoorMat = new THREE.MeshStandardMaterial({ color: 0x3b424a, roughness: 0.55, metalness: 0.5 });
  const stairDoor = new THREE.Mesh(stairDoorGeo, stairDoorMat);
  stairDoor.position.set(-20.0, 1.175, -17.92);
  group.add(stairDoor);
  bucket.geometries.push(stairDoorGeo);
  bucket.materials.push(stairDoorMat);

  const exitSignGeo = new THREE.BoxGeometry(0.65, 0.22, 0.08);
  const exitSignMat = new THREE.MeshStandardMaterial({
    color: 0xff3b30,
    emissive: 0xd92626,
    emissiveIntensity: 1.9,
    roughness: 0.3,
  });
  for (const [ex, ez, ry] of [
    [-20.0, -17.85, 0],
    [-22.05, 0, Math.PI * 0.5],
    [-14.2, -12.5, Math.PI * 0.5],
  ] as const) {
    const sign = new THREE.Mesh(exitSignGeo, exitSignMat);
    sign.position.set(ex, 2.75, ez);
    sign.rotation.y = ry;
    group.add(sign);
  }
  bucket.geometries.push(exitSignGeo);
  bucket.materials.push(exitSignMat);

  // Instanced fluorescent light fixtures (live + buzzing + dead tubes)
  const tubeGeo = new THREE.BoxGeometry(2.4, 0.08, 0.34);
  const liveTubeMat = new THREE.MeshStandardMaterial({
    color: 0xd8eef5,
    emissive: 0xaad6e8,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });
  const deadTubeMat = new THREE.MeshStandardMaterial({ color: 0x2f363c, roughness: 0.7 });
  const liveTubes: InstancedBoxSpec[] = [];
  const deadTubes: InstancedBoxSpec[] = [];
  for (let x = -19.5; x <= 20.5; x += 10.0) {
    for (let z = -12.0; z <= 12.0; z += 8.0) {
      const dead = (x === -9.5 && z === 4.0) || (x === 10.5 && z === -12.0);
      (dead ? deadTubes : liveTubes).push({ x, y: 3.24, z });
    }
  }
  const liveTubeInst = createInstancedGroup(tubeGeo, liveTubeMat, liveTubes, group, bucket);
  if (deadTubes.length > 0) {
    createInstancedGroup(tubeGeo.clone(), deadTubeMat, deadTubes, group, bucket);
  }
  // Pool decals for non-dynamic rooms
  addFixtureCanopiesAndPools(
    [
      { x: -19.5, z: -12.5 },
      { x: -9.5, z: -14.8 },
      { x: 0.5, z: -14.8 },
      { x: 10.5, z: -14.8 },
      { x: -9.5, z: 14.5 },
      { x: 5.0, z: 14.5 },
      { x: 19.5, z: 1.5 },
    ],
    3.24,
    texLib,
    group,
    bucket,
    { poolSize: 6.2, poolOpacity: 0.2, bulbColorHex: 0xcbe8f0, emissiveHex: 0x99cce0, emissiveIntensity: 1.1 },
  );

  // Glowing server-rack LED pulse bars (1 instanced draw call)
  const ledGeo = new THREE.BoxGeometry(0.08, 1.85, 0.08);
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x267fff,
    emissive: 0x267fff,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  createInstancedGroup(
    ledGeo,
    ledMat,
    [
      { x: 17.5, y: 1.1, z: -16.15 },
      { x: 19.2, y: 1.1, z: -16.15 },
      { x: 20.9, y: 1.1, z: -16.15 },
      { x: 23.15, y: 1.1, z: -13.2 },
      { x: 23.15, y: 1.1, z: -6.4 },
    ],
    group,
    bucket,
  );

  // --- Place Room-Culled Manifest Props ---
  placeRoomProps(OFFICE_PROP_PLACEMENTS, roomMap);

  const cullRooms = createRoomCulling(rooms, roomMap, 'cubicle_nw');
  const redColor = new THREE.Color(0xff342b);
  const blueColor = new THREE.Color(0x2e7bff);

  scene.add(group);
  return {
    group,
    lights: bucket.lights,
    updateVisibility: cullRooms,
    updateAtmosphere: (elapsedSec: number) => {
      // Subtle buzzing fluorescent flicker across ceiling tubes
      const buzz = Math.sin(elapsedSec * 21.0) > 0.94 && Math.sin(elapsedSec * 49.0) > 0.35 ? 0.52 : 1.0;
      liveTubeMat.emissiveIntensity = 1.4 * buzz;
      liveTubeInst.visible = true;

      // Pulsing red <-> blue accent inside the server room
      const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 2.1);
      ledMat.emissive.copy(blueColor).lerp(redColor, pulse * 0.65);
      ledMat.color.copy(ledMat.emissive);
      if (serverPointLight) {
        serverPointLight.color.copy(blueColor).lerp(redColor, pulse * 0.72);
      }
    },
    applyQuality,
    dispose: () => {
      for (const r of rooms) disposeGroupGeosAndMats(r.propGroup);
      for (const g of bucket.geometries) g.dispose();
      for (const m of bucket.materials) m.dispose();
      texLib.dispose();
      scene.remove(group);
    },
  };
}
