import type { MapConfig } from '../mapSchema.js';

/**
 * Rebuilt single-floor Alderwood Manor (Milestone 8a).
 * 12 rooms: front_porch, foyer, living_room, dining, kitchen, hallway,
 * bedroom_1, bedroom_2, bathroom, laundry, garage, back_door.
 * Multiple chase loops, >= 1.8 m doorways, >= 1.7 m corridors,
 * max 5 dynamic PointLights (remaining rooms use emissive canopies + light-pool decals).
 */
export const HOUSE_MAP: MapConfig = {
  id: 'house',
  name: 'Alderwood Manor',
  theme: 'suburban',
  description:
    'A decaying single-floor suburban residence with a garage, laundry wing, looping hallways, and a flickering front porch.',
  bounds: {
    minX: -18,
    maxX: 18,
    minZ: -14,
    maxZ: 14,
  },
  spawnPoints: [
    { x: -1.6, y: 0, z: 6.2 },
    { x: 1.6, y: 0, z: 6.2 },
    { x: -6.8, y: 0, z: 7.4 },
    { x: 6.7, y: 0, z: 2.2 },
    { x: -13.2, y: 0, z: 7.4 },
    { x: 13.7, y: 0, z: 4.5 },
  ],
  grannySpawn: { x: 13.7, y: 0, z: -9.5 },
  grannyWaypoints: [
    { x: 13.7, y: 0, z: -9.5 }, // garage north
    { x: 7.0, y: 0, z: -9.5 }, // back_door
    { x: 6.8, y: 0, z: -4.6 }, // hallway east
    { x: 1.0, y: 0, z: -9.5 }, // bathroom
    { x: -2.5, y: 0, z: -4.6 }, // hallway mid
    { x: -5.5, y: 0, z: -9.5 }, // bedroom_2
    { x: -13.5, y: 0, z: -9.5 }, // bedroom_1
    { x: -13.5, y: 0, z: -4.6 }, // hallway west
    { x: -13.5, y: 0, z: 0.2 }, // kitchen
    { x: -6.8, y: 0, z: 4.5 }, // dining
    { x: 0.0, y: 0, z: 4.5 }, // foyer
    { x: 6.7, y: 0, z: 2.2 }, // living_room
    { x: 13.7, y: 0, z: 5.8 }, // laundry
    { x: 13.7, y: 0, z: -0.5 }, // garage south
  ],
  objectiveStations: [
    {
      id: 'house-keypad',
      label: 'Porch Keypad',
      position: { x: 2.1, y: 1.25, z: 9.65 },
      size: { x: 0.7, y: 1.0, z: 0.38 },
      colorHex: 0x4e8f5b,
      kind: 'keypad',
      requiredItemKind: 'battery',
      requiredCount: 2,
    },
    {
      id: 'house-breaker',
      label: 'Backup Breaker',
      position: { x: 17.55, y: 1.25, z: -2.0 },
      size: { x: 0.42, y: 1.15, z: 0.9 },
      colorHex: 0xb38b47,
      kind: 'fuse_box',
      requiresStepId: 'house-step-power',
    },
  ],
  objectiveChain: [
    {
      id: 'house-step-find-battery',
      label: 'Find the Batteries',
      kind: 'collect_item',
      targetId: 'house-item-battery-1',
      targetIds: ['house-item-battery-1', 'house-item-battery-2'],
      requiredCount: 2,
      itemKind: 'battery',
    },
    {
      id: 'house-step-power',
      label: 'Power the Porch Keypad',
      kind: 'use_item_at_station',
      targetId: 'house-keypad',
      requiredCount: 2,
      itemKind: 'battery',
      requiresStepId: 'house-step-find-battery',
    },
    {
      id: 'house-step-breaker',
      label: 'Flip the Backup Breaker',
      kind: 'use_item_at_station',
      targetId: 'house-breaker',
      requiresStepId: 'house-step-power',
    },
    {
      id: 'house-step-find-key',
      label: 'Find the Front Door Key',
      kind: 'collect_item',
      targetId: 'house-item-front-key',
      itemKind: 'key',
      keyId: 'house-front-key',
      requiresStepId: 'house-step-breaker',
    },
    {
      id: 'house-step-unlock-exit',
      label: 'Unlock the Front Porch Door',
      kind: 'unlock_door',
      targetId: 'house-door-exit',
      keyId: 'house-front-key',
      requiresStepId: 'house-step-breaker',
    },
    {
      id: 'house-step-escape',
      label: 'Escape via the Front Porch',
      kind: 'reach_exit',
      targetId: 'house-exit-zone',
      requiresStepId: 'house-step-unlock-exit',
    },
  ],
  exitZone: {
    id: 'house-exit-zone',
    label: 'Front Porch',
    position: { x: 0, y: 0, z: 12.2 },
    radius: 1.25,
    requiredDoorId: 'house-door-exit',
    requiresStepId: 'house-step-breaker',
  },
  doors: [
    {
      id: 'house-door-bed1',
      label: 'Master Bedroom Door',
      position: { x: -13.5, y: 0, z: -6.0 },
      size: { x: 1.8, y: 2.35, z: 0.2 },
      rotationY: 0,
      initialState: 'closed',
      colorHex: 0x634530,
    },
    {
      id: 'house-door-bed2',
      label: 'Guest Bedroom Door',
      position: { x: -5.5, y: 0, z: -6.0 },
      size: { x: 1.8, y: 2.35, z: 0.2 },
      rotationY: 0,
      initialState: 'closed',
      colorHex: 0x634530,
    },
    {
      id: 'house-door-bath',
      label: 'Bathroom Door',
      position: { x: 1.0, y: 0, z: -6.0 },
      size: { x: 1.8, y: 2.35, z: 0.2 },
      rotationY: 0,
      initialState: 'open',
      colorHex: 0x6e6961,
    },
    {
      id: 'house-door-kitchen',
      label: 'Kitchen Hall Door',
      position: { x: -14.0, y: 0, z: -3.2 },
      size: { x: 1.8, y: 2.35, z: 0.2 },
      rotationY: 0,
      initialState: 'closed',
      colorHex: 0x634530,
    },
    {
      id: 'house-door-dining',
      label: 'Dining Hall Door',
      position: { x: -6.8, y: 0, z: -3.2 },
      size: { x: 1.8, y: 2.35, z: 0.2 },
      rotationY: 0,
      initialState: 'open',
      colorHex: 0x634530,
    },
    {
      id: 'house-door-living',
      label: 'Living Room Door',
      position: { x: 6.7, y: 0, z: -3.2 },
      size: { x: 1.8, y: 2.35, z: 0.2 },
      rotationY: 0,
      initialState: 'closed',
      colorHex: 0x634530,
    },
    {
      id: 'house-door-garage',
      label: 'Garage Door',
      position: { x: 10.0, y: 0, z: -9.5 },
      size: { x: 1.8, y: 2.35, z: 0.22 },
      rotationY: Math.PI * 0.5,
      initialState: 'closed',
      colorHex: 0x52575a,
    },
    {
      id: 'house-door-laundry',
      label: 'Laundry Door',
      position: { x: 10.0, y: 0, z: 6.0 },
      size: { x: 1.8, y: 2.35, z: 0.2 },
      rotationY: Math.PI * 0.5,
      initialState: 'closed',
      colorHex: 0x634530,
    },
    {
      id: 'house-door-exit',
      label: 'Front Porch Door',
      position: { x: 0, y: 0, z: 10.0 },
      size: { x: 2.0, y: 2.45, z: 0.25 },
      rotationY: 0,
      initialState: 'locked',
      keyId: 'house-front-key',
      requiresStepId: 'house-step-breaker',
      isExit: true,
      colorHex: 0x3b6e52,
    },
  ],
  hidingSpots: [
    {
      id: 'house-hide-wardrobe',
      label: 'Master Wardrobe',
      kind: 'closet',
      entryPosition: { x: -15.6, y: 0, z: -10.5 },
      hiddenPosition: { x: -17.2, y: 0, z: -10.5 },
      facingYaw: Math.PI * 0.5,
      size: { x: 1.0, y: 2.2, z: 1.3 },
      colorHex: 0x4f3829,
    },
    {
      id: 'house-hide-bed',
      label: 'Guest Bed',
      kind: 'under_bed',
      entryPosition: { x: -5.5, y: 0, z: -11.0 },
      hiddenPosition: { x: -5.5, y: 0, z: -12.7 },
      facingYaw: 0,
      size: { x: 1.8, y: 0.65, z: 1.45 },
      colorHex: 0x5c3c36,
    },
    {
      id: 'house-hide-pantry',
      label: 'Kitchen Pantry',
      kind: 'pantry',
      entryPosition: { x: -15.6, y: 0, z: 7.4 },
      hiddenPosition: { x: -17.2, y: 0, z: 7.4 },
      facingYaw: Math.PI * 0.5,
      size: { x: 1.0, y: 2.25, z: 1.25 },
      colorHex: 0x6e5942,
    },
    {
      id: 'house-hide-laundry',
      label: 'Laundry Hamper Shelf',
      kind: 'laundry',
      entryPosition: { x: 15.6, y: 0, z: 7.2 },
      hiddenPosition: { x: 17.2, y: 0, z: 7.2 },
      facingYaw: -Math.PI * 0.5,
      size: { x: 1.0, y: 2.05, z: 1.25 },
      colorHex: 0x565c61,
    },
    {
      id: 'house-hide-garage',
      label: 'Garage Cabinet',
      kind: 'garage_cabinet',
      entryPosition: { x: 15.6, y: 0, z: -11.8 },
      hiddenPosition: { x: 17.2, y: 0, z: -11.8 },
      facingYaw: -Math.PI * 0.5,
      size: { x: 1.0, y: 2.15, z: 1.3 },
      colorHex: 0x3b444b,
    },
  ],
  itemSlots: [
    { id: 'house-slot-1', label: 'Kitchen Island', position: { x: -13.0, y: 0, z: 1.2 } },
    { id: 'house-slot-2', label: 'Dining Credenza', position: { x: -8.6, y: 0, z: 8.2 } },
    { id: 'house-slot-3', label: 'Living Side Table', position: { x: 8.4, y: 0, z: 0.4 } },
    { id: 'house-slot-4', label: 'Master Nightstand', position: { x: -10.8, y: 0, z: -12.0 } },
    { id: 'house-slot-5', label: 'Guest Desk', position: { x: -3.4, y: 0, z: -8.6 } },
    { id: 'house-slot-6', label: 'Bathroom Vanity', position: { x: -0.6, y: 0, z: -11.2 } },
    { id: 'house-slot-7', label: 'Back Door Bench', position: { x: 6.8, y: 0, z: -12.4 } },
    { id: 'house-slot-8', label: 'Garage Workbench Side', position: { x: 15.6, y: 0, z: -6.2 } },
    { id: 'house-slot-9', label: 'Laundry Utility Corner', position: { x: 12.0, y: 0, z: 8.2 } },
    { id: 'house-slot-10', label: 'Foyer Entry Table', position: { x: -2.0, y: 0, z: -0.8 } },
  ],
  itemPool: [
    {
      id: 'house-item-battery-1',
      kind: 'battery',
      name: 'Battery',
      colorHex: 0x62c478,
    },
    {
      id: 'house-item-battery-2',
      kind: 'battery',
      name: 'Battery',
      colorHex: 0x62c478,
    },
    {
      id: 'house-item-front-key',
      kind: 'key',
      name: 'Front Door Key',
      keyId: 'house-front-key',
      colorHex: 0xe3b34c,
    },
    {
      id: 'house-item-cell-1',
      kind: 'cell',
      name: 'Flashlight Cell',
      colorHex: 0xf0d667,
    },
    {
      id: 'house-item-cell-2',
      kind: 'cell',
      name: 'Flashlight Cell',
      colorHex: 0xf0d667,
    },
    {
      id: 'house-item-noisemaker',
      kind: 'noise_maker',
      name: 'Noise Maker',
      colorHex: 0xd9734a,
    },
  ],
  lighting: {
    backgroundHex: 0x0b0807,
    ambientHex: 0x6b5848,
    ambientIntensity: 0.14,
    hemiSkyHex: 0x524c48,
    hemiGroundHex: 0x1c130c,
    hemiIntensity: 0.2,
    dirHex: 0xd6b187,
    dirIntensity: 0.16,
    dirPosition: { x: -12, y: 18, z: 14 },
    // Strictly 5 dynamic point lights on High (Low=2, Medium=3, High=5).
    // All remaining rooms use emissive ceiling canopies + additive radial floor light-pool decals.
    accentLights: [
      { id: 'house-porch-lamp', colorHex: 0xf7b96b, intensity: 9.5, distance: 11, position: { x: 0, y: 2.85, z: 11.4 } },
      { id: 'house-foyer-lamp', colorHex: 0xf2aa63, intensity: 11, distance: 13, position: { x: 0, y: 3.1, z: 3.5 } },
      { id: 'house-hall-lamp', colorHex: 0xe69f5c, intensity: 8.5, distance: 13, position: { x: -4.0, y: 3.1, z: -4.6 } },
      { id: 'house-kitchen-lamp', colorHex: 0xf0be82, intensity: 8.5, distance: 12, position: { x: -13.0, y: 3.05, z: 2.0 } },
      { id: 'house-garage-lamp', colorHex: 0xcfe0d6, intensity: 8.0, distance: 13, position: { x: 13.8, y: 3.05, z: -5.5 } },
    ],
  },
  fog: {
    type: 'linear',
    colorHex: 0x0b0807,
    near: 4.5,
    far: 25,
  },
  planes: [
    { id: 'house-floor', position: { x: 0, y: 0, z: 0 }, sizeX: 36, sizeZ: 28, colorHex: 0x543c2c, tag: 'floor', roughness: 0.88 },
    { id: 'house-ceiling', position: { x: 0, y: 3.4, z: 0 }, sizeX: 36, sizeZ: 28, colorHex: 0x332923, rotationX: Math.PI, tag: 'ceiling', roughness: 0.96 },
  ],
  boxes: [
    // Outer perimeter walls (house + covered front porch z=10..14)
    { id: 'house-wall-n', position: { x: 0, y: 1.7, z: -14.3 }, size: { x: 37.2, y: 3.4, z: 0.6 }, colorHex: 0x6b5b4e, collidable: true, tag: 'wall' },
    { id: 'house-wall-s', position: { x: 0, y: 1.7, z: 14.3 }, size: { x: 37.2, y: 3.4, z: 0.6 }, colorHex: 0x453b34, collidable: true, tag: 'wall' },
    { id: 'house-wall-w', position: { x: -18.3, y: 1.7, z: 0 }, size: { x: 0.6, y: 3.4, z: 29.2 }, colorHex: 0x635548, collidable: true, tag: 'wall' },
    { id: 'house-wall-e', position: { x: 18.3, y: 1.7, z: 0 }, size: { x: 0.6, y: 3.4, z: 29.2 }, colorHex: 0x635548, collidable: true, tag: 'wall' },

    // Front house facade at z = 10.0 sealing porch behind locked front door (gap x in [-1.0, 1.0])
    { id: 'house-facade-l', position: { x: -9.5, y: 1.7, z: 10.0 }, size: { x: 17.0, y: 3.4, z: 0.35 }, colorHex: 0x6b5b4e, collidable: true, tag: 'wall' },
    { id: 'house-facade-r', position: { x: 9.5, y: 1.7, z: 10.0 }, size: { x: 17.0, y: 3.4, z: 0.35 }, colorHex: 0x6b5b4e, collidable: true, tag: 'wall' },

    // North hallway wall z = -6.0 (gaps: bed1 -13.5, bed2 -5.5, bath 1.0, back_door open 7.0)
    { id: 'house-hw-n1', position: { x: -16.2, y: 1.7, z: -6.0 }, size: { x: 3.6, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-n2', position: { x: -9.5, y: 1.7, z: -6.0 }, size: { x: 6.2, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-n3', position: { x: -2.25, y: 1.7, z: -6.0 }, size: { x: 4.7, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-n4', position: { x: 3.9, y: 1.7, z: -6.0 }, size: { x: 4.0, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-n5', position: { x: 9.05, y: 1.7, z: -6.0 }, size: { x: 1.9, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },

    // South hallway wall z = -3.2 (gaps: kitchen -14.0, dining -6.8, foyer open 0.0, living 6.7)
    { id: 'house-hw-s1', position: { x: -16.45, y: 1.7, z: -3.2 }, size: { x: 3.1, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-s2', position: { x: -10.4, y: 1.7, z: -3.2 }, size: { x: 5.4, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-s3', position: { x: -3.65, y: 1.7, z: -3.2 }, size: { x: 4.5, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-s4', position: { x: 3.6, y: 1.7, z: -3.2 }, size: { x: 4.4, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-hw-s5', position: { x: 8.8, y: 1.7, z: -3.2 }, size: { x: 2.4, y: 3.4, z: 0.35 }, colorHex: 0x776657, collidable: true, tag: 'wall' },

    // North room dividers (bedroom_1 <-> bedroom_2 has open chase-loop doorway at z=-10.0)
    { id: 'house-div-b12-n', position: { x: -9.0, y: 1.7, z: -12.45 }, size: { x: 0.35, y: 3.4, z: 3.1 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-div-b12-s', position: { x: -9.0, y: 1.7, z: -7.55 }, size: { x: 0.35, y: 3.4, z: 3.1 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-div-b2bath', position: { x: -2.0, y: 1.7, z: -10.0 }, size: { x: 0.35, y: 3.4, z: 8.0 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-div-bathback', position: { x: 4.0, y: 1.7, z: -10.0 }, size: { x: 0.35, y: 3.4, z: 8.0 }, colorHex: 0x776657, collidable: true, tag: 'wall' },

    // East wing wall x = 10.0 (gaps: garage door z=-9.5, laundry door z=6.0)
    { id: 'house-ew-1', position: { x: 10.0, y: 1.7, z: -12.2 }, size: { x: 0.35, y: 3.4, z: 3.6 }, colorHex: 0x6f655c, collidable: true, tag: 'wall' },
    { id: 'house-ew-2', position: { x: 10.0, y: 1.7, z: -1.75 }, size: { x: 0.35, y: 3.4, z: 13.7 }, colorHex: 0x6f655c, collidable: true, tag: 'wall' },
    { id: 'house-ew-3', position: { x: 10.0, y: 1.7, z: 8.45 }, size: { x: 0.35, y: 3.4, z: 3.1 }, colorHex: 0x6f655c, collidable: true, tag: 'wall' },

    // Garage <-> Laundry divider at z = 2.0 (open passage x in [12.6, 14.8])
    { id: 'house-gl-w', position: { x: 11.3, y: 1.7, z: 2.0 }, size: { x: 2.6, y: 3.4, z: 0.35 }, colorHex: 0x636669, collidable: true, tag: 'wall' },
    { id: 'house-gl-e', position: { x: 16.4, y: 1.7, z: 2.0 }, size: { x: 3.2, y: 3.4, z: 0.35 }, colorHex: 0x636669, collidable: true, tag: 'wall' },

    // South vertical dividers with wide 2.6 m archways at z in [3.2, 5.8]
    { id: 'house-sd-kd-n', position: { x: -10.0, y: 1.7, z: 0.0 }, size: { x: 0.35, y: 3.4, z: 6.4 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-sd-kd-s', position: { x: -10.0, y: 1.7, z: 7.9 }, size: { x: 0.35, y: 3.4, z: 4.2 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-sd-df-n', position: { x: -3.5, y: 1.7, z: 0.0 }, size: { x: 0.35, y: 3.4, z: 6.4 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-sd-df-s', position: { x: -3.5, y: 1.7, z: 7.9 }, size: { x: 0.35, y: 3.4, z: 4.2 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-sd-fl-n', position: { x: 3.5, y: 1.7, z: 0.0 }, size: { x: 0.35, y: 3.4, z: 6.4 }, colorHex: 0x776657, collidable: true, tag: 'wall' },
    { id: 'house-sd-fl-s', position: { x: 3.5, y: 1.7, z: 7.9 }, size: { x: 0.35, y: 3.4, z: 4.2 }, colorHex: 0x776657, collidable: true, tag: 'wall' },

    // Collidable furniture footprints (matched visually by GLBs in houseBuilder.ts)
    { id: 'house-col-kitchen-island', position: { x: -13.0, y: 0.5, z: 3.2 }, size: { x: 2.2, y: 1.0, z: 1.1 }, colorHex: 0x56473d, collidable: true, tag: 'obstacle' },
    { id: 'house-col-dining-table', position: { x: -6.8, y: 0.45, z: 1.5 }, size: { x: 2.2, y: 0.9, z: 1.2 }, colorHex: 0x4b3324, collidable: true, tag: 'obstacle' },
    { id: 'house-col-sofa', position: { x: 6.7, y: 0.45, z: 8.8 }, size: { x: 2.4, y: 0.9, z: 1.0 }, colorHex: 0x454e52, collidable: true, tag: 'obstacle' },
    { id: 'house-col-coffee', position: { x: 6.7, y: 0.28, z: 6.9 }, size: { x: 1.3, y: 0.55, z: 0.72 }, colorHex: 0x5b4331, collidable: true, tag: 'obstacle' },
    { id: 'house-col-bed1', position: { x: -13.0, y: 0.45, z: -12.3 }, size: { x: 2.1, y: 0.9, z: 1.6 }, colorHex: 0x4a3525, collidable: true, tag: 'obstacle' },
    { id: 'house-col-car', position: { x: 13.8, y: 0.72, z: -5.2 }, size: { x: 2.0, y: 1.45, z: 4.2 }, colorHex: 0x424d57, collidable: true, tag: 'obstacle' },
    { id: 'house-col-workbench', position: { x: 17.3, y: 0.65, z: -6.2 }, size: { x: 0.9, y: 1.3, z: 2.3 }, colorHex: 0x735235, collidable: true, tag: 'obstacle' },
  ],
};
