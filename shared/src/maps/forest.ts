import type { BlockoutBoxConfig, MapConfig } from '../mapSchema.js';
import { createSeededRng } from '../math.js';

interface KeepOutRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function insideRect(x: number, z: number, r: KeepOutRect, margin = 0): boolean {
  return (
    x >= r.minX - margin &&
    x <= r.maxX + margin &&
    z >= r.minZ - margin &&
    z <= r.maxZ + margin
  );
}

/**
 * Deterministically generates forest tree trunks (0.5m AABBs with blocksSound: false)
 * and sight-blocking dense bush clusters (collidable: false, blocksSight: true, blocksSound: false)
 * across the 80x80m map while keeping trails, zones, spawns, slots, and hiding spots completely clear.
 */
function buildForestVegetation(
  keepOutRects: readonly KeepOutRect[],
  keepOutPoints: ReadonlyArray<{ x: number; z: number; r: number }>,
): BlockoutBoxConfig[] {
  const rng = createSeededRng(0x8b40f357);
  const out: BlockoutBoxConfig[] = [];
  const trunks: Array<{ x: number; z: number }> = [];

  const isOnTrail = (x: number, z: number): boolean => {
    const loopX = Math.abs(Math.abs(x) - 22) <= 2.9 && Math.abs(z) <= 23.0;
    const loopZ = Math.abs(Math.abs(z) - 20) <= 2.9 && Math.abs(x) <= 24.5;
    const southSpine = Math.abs(x) <= 3.1 && z >= 3.5 && z <= 40.0;
    const northSpine = Math.abs(x) <= 2.9 && z >= -32.0 && z <= -3.5;
    const eastSpur = Math.abs(z) <= 2.9 && x >= 4.5 && x <= 34.0;
    const westSpur = Math.abs(z) <= 2.9 && x >= -34.0 && x <= -4.5;
    return loopX || loopZ || southSpine || northSpine || eastSpur || westSpur;
  };

  const canPlaceTree = (x: number, z: number, minSpacing: number): boolean => {
    if (Math.abs(x) > 38.0 || Math.abs(z) > 38.0) return false;
    if (isOnTrail(x, z)) return false;
    for (const r of keepOutRects) {
      if (insideRect(x, z, r, 1.35)) return false;
    }
    for (const p of keepOutPoints) {
      if (Math.hypot(x - p.x, z - p.z) < p.r) return false;
    }
    const minSq = minSpacing * minSpacing;
    for (const t of trunks) {
      const dx = x - t.x;
      const dz = z - t.z;
      if (dx * dx + dz * dz < minSq) return false;
    }
    return true;
  };

  let pineIdx = 0;
  let bareIdx = 0;

  // Thick dark woods priority ring (west woods & outer wilderness border)
  const scatterBounds = [
    { minX: -38, maxX: -10, minZ: -13, maxZ: 24, attempts: 240, minGap: 3.3 },
    { minX: -38, maxX: 38, minZ: -38, maxZ: 38, attempts: 620, minGap: 3.7 },
  ];

  for (const pass of scatterBounds) {
    for (let i = 0; i < pass.attempts; i += 1) {
      const x = Math.round((pass.minX + rng() * (pass.maxX - pass.minX)) * 10) / 10;
      const z = Math.round((pass.minZ + rng() * (pass.maxZ - pass.minZ)) * 10) / 10;
      if (!canPlaceTree(x, z, pass.minGap)) continue;

      trunks.push({ x, z });
      const isBare = rng() < 0.24;
      const id = isBare ? `bare-trunk-${bareIdx++}` : `pine-trunk-${pineIdx++}`;
      const height = isBare ? 5.6 + Math.round(rng() * 14) / 10 : 6.2 + Math.round(rng() * 22) / 10;
      out.push({
        id,
        position: { x, y: height * 0.5, z },
        size: { x: 0.5, y: height, z: 0.5 },
        colorHex: isBare ? 0x3b3029 : 0x3e2e22,
        collidable: true,
        blocksSound: false,
        blocksSight: true,
        tag: 'pillar',
      });
    }
  }

  // Dense sight-blocking bushes between trunks (non-collidable, silent, break long LOS)
  let bushIdx = 0;
  const bushes: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < 320 && bushIdx < 68; i += 1) {
    const x = Math.round((-36.5 + rng() * 73.0) * 10) / 10;
    const z = Math.round((-36.5 + rng() * 73.0) * 10) / 10;
    if (isOnTrail(x, z)) continue;
    let blocked = false;
    for (const r of keepOutRects) {
      if (insideRect(x, z, r, 1.0)) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (const p of keepOutPoints) {
      if (Math.hypot(x - p.x, z - p.z) < p.r * 0.9) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (const t of trunks) {
      if (Math.hypot(x - t.x, z - t.z) < 1.9) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (const b of bushes) {
      if (Math.hypot(x - b.x, z - b.z) < 2.8) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    bushes.push({ x, z });
    out.push({
      id: `sight-bush-${bushIdx++}`,
      position: { x, y: 0.95, z },
      size: { x: 1.5, y: 1.9, z: 1.5 },
      colorHex: 0x1d3423,
      collidable: false,
      blocksSound: false,
      blocksSight: true,
      tag: 'foliage',
    });
  }

  return out;
}

const FOREST_KEEP_OUT_RECTS: readonly KeepOutRect[] = [
  // Starting clearing & exit corral
  { minX: -10.5, maxX: 10.5, minZ: 15.0, maxZ: 31.0 },
  { minX: -5.0, maxX: 5.0, minZ: 31.0, maxZ: 40.5 },
  // Ranger shack + porch apron
  { minX: -7.0, maxX: 7.0, minZ: -6.5, maxZ: 7.0 },
  // Old stone ruins courtyard & perimeter approaches
  { minX: -32.8, maxX: -12.0, minZ: -32.0, maxZ: -14.2 },
  // Campsite clearing
  { minX: 15.0, maxX: 32.5, minZ: 8.5, maxZ: 25.5 },
  // Pond basin + walkable shoreline margin
  { minX: 13.5, maxX: 36.0, minZ: -34.0, maxZ: -14.5 },
];

const FOREST_SPAWN_POINTS = [
  { x: -7.0, y: 0, z: 26.0 },
  { x: -3.5, y: 0, z: 27.5 },
  { x: 0.0, y: 0, z: 28.0 },
  { x: 3.5, y: 0, z: 27.5 },
  { x: 7.0, y: 0, z: 26.0 },
  { x: 0.0, y: 0, z: 24.5 },
];

const FOREST_HIDING_SPOTS = [
  {
    id: 'forest-hide-bush-1',
    label: 'Fern Thicket',
    kind: 'bush' as const,
    entryPosition: { x: -15.0, y: 0, z: 8.5 },
    hiddenPosition: { x: -16.8, y: 0, z: 8.5 },
    facingYaw: -Math.PI * 0.5,
    size: { x: 1.65, y: 1.4, z: 1.5 },
    colorHex: 0x224029,
  },
  {
    id: 'forest-hide-bush-2',
    label: 'North Woods Brush',
    kind: 'bush' as const,
    entryPosition: { x: 9.5, y: 0, z: -22.5 },
    hiddenPosition: { x: 9.5, y: 0, z: -24.5 },
    facingYaw: 0,
    size: { x: 1.65, y: 1.4, z: 1.5 },
    colorHex: 0x203b27,
  },
  {
    id: 'forest-hide-log',
    label: 'Hollow Log',
    kind: 'hollow_log' as const,
    entryPosition: { x: -12.5, y: 0, z: 24.5 },
    hiddenPosition: { x: -14.5, y: 0, z: 24.5 },
    facingYaw: -Math.PI * 0.5,
    size: { x: 1.5, y: 1.35, z: 2.25 },
    colorHex: 0x453224,
  },
  {
    id: 'forest-hide-closet',
    label: 'Ranger Shack Closet',
    kind: 'closet' as const,
    entryPosition: { x: -2.0, y: 0, z: -2.2 },
    hiddenPosition: { x: -3.7, y: 0, z: -2.2 },
    facingYaw: -Math.PI * 0.5,
    size: { x: 1.25, y: 2.2, z: 0.95 },
    colorHex: 0x4f3829,
  },
  {
    id: 'forest-hide-tent',
    label: 'Campsite Tent',
    kind: 'tent' as const,
    entryPosition: { x: 28.2, y: 0, z: 12.0 },
    hiddenPosition: { x: 30.2, y: 0, z: 12.0 },
    facingYaw: Math.PI * 0.5,
    size: { x: 1.9, y: 1.5, z: 2.25 },
    colorHex: 0x47543c,
  },
  {
    id: 'forest-hide-dumpster',
    label: 'Campsite Dumpster',
    kind: 'dumpster' as const,
    entryPosition: { x: 17.2, y: 0, z: 21.8 },
    hiddenPosition: { x: 17.2, y: 0, z: 23.8 },
    facingYaw: 0,
    size: { x: 1.9, y: 1.35, z: 1.25 },
    colorHex: 0x2f4438,
  },
];

const FOREST_ITEM_SLOTS = [
  { id: 'forest-slot-1', label: 'Shack Porch W', position: { x: -2.6, y: 0, z: 6.2 } },
  { id: 'forest-slot-2', label: 'Shack Crate E', position: { x: 3.1, y: 0, z: 1.8 } },
  { id: 'forest-slot-3', label: 'Campsite Picnic', position: { x: 22.0, y: 0, z: 16.5 } },
  { id: 'forest-slot-4', label: 'Campsite Fire NW', position: { x: 23.2, y: 0, z: 11.2 } },
  { id: 'forest-slot-5', label: 'Ruins Altar', position: { x: -22.0, y: 0, z: -26.2 } },
  { id: 'forest-slot-6', label: 'Ruins East Arch', position: { x: -16.2, y: 0, z: -22.8 } },
  { id: 'forest-slot-7', label: 'Pond Dock', position: { x: 16.0, y: 0, z: -20.8 } },
  { id: 'forest-slot-8', label: 'Pond South Shore', position: { x: 26.5, y: 0, z: -15.8 } },
  { id: 'forest-slot-9', label: 'North Trail Crossing', position: { x: 0.0, y: 0, z: -20.0 } },
  { id: 'forest-slot-10', label: 'North Pine Hollow', position: { x: 10.2, y: 0, z: -20.2 } },
  { id: 'forest-slot-11', label: 'Dark Woods Crossroads', position: { x: -22.0, y: 0, z: 0.0 } },
  { id: 'forest-slot-12', label: 'West Trail Stump', position: { x: -22.0, y: 0, z: 12.5 } },
  { id: 'forest-slot-13', label: 'Clearing Signpost E', position: { x: 7.5, y: 0, z: 20.0 } },
  { id: 'forest-slot-14', label: 'Hollow Log Approach', position: { x: -11.5, y: 0, z: 21.5 } },
];

const FOREST_WAYPOINTS = [
  { x: -22.0, y: 0, z: -23.0 }, // Old stone ruins
  { x: -22.0, y: 0, z: -12.0 }, // NW trail approach
  { x: 0.0, y: 0, z: -20.0 },   // North dirt loop
  { x: 16.0, y: 0, z: -20.0 },  // Pond dock / NE shore
  { x: 22.0, y: 0, z: -10.0 },  // East trail north
  { x: 22.0, y: 0, z: 0.0 },    // East trail center
  { x: 22.0, y: 0, z: 14.0 },   // Campsite loop
  { x: 22.0, y: 0, z: 20.0 },   // Campsite south corner
  { x: 0.0, y: 0, z: 20.0 },    // Starting clearing center
  { x: 0.0, y: 0, z: 32.5 },    // Perimeter gate approach
  { x: 0.0, y: 0, z: 8.0 },     // Ranger shack south
  { x: 0.0, y: 0, z: 0.0 },     // Inside ranger shack
  { x: -22.0, y: 0, z: 20.0 },  // SW trail corner
  { x: -22.0, y: 0, z: 8.0 },   // Thick dark woods west
  { x: -22.0, y: 0, z: 0.0 },   // West spur
];

const vegetationKeepOutPoints: Array<{ x: number; z: number; r: number }> = [
  ...FOREST_SPAWN_POINTS.map((p) => ({ x: p.x, z: p.z, r: 2.8 })),
  ...FOREST_WAYPOINTS.map((p) => ({ x: p.x, z: p.z, r: 2.6 })),
  ...FOREST_ITEM_SLOTS.map((s) => ({ x: s.position.x, z: s.position.z, r: 2.3 })),
  ...FOREST_HIDING_SPOTS.flatMap((h) => [
    { x: h.entryPosition.x, z: h.entryPosition.z, r: 2.4 },
    { x: h.hiddenPosition.x, z: h.hiddenPosition.z, r: 2.2 },
  ]),
  { x: 0, z: 0, r: 6.5 },
  { x: -3.2, z: 34.4, r: 3.0 },
  { x: 26.0, z: 12.0, r: 3.5 },
];

const VEGETATION_BOXES = buildForestVegetation(FOREST_KEEP_OUT_RECTS, vegetationKeepOutPoints);

export const FOREST_MAP: MapConfig = {
  id: 'forest',
  name: 'Blackpine Clearing',
  theme: 'wilderness',
  description: 'An 80x80m fog-choked pine forest with a dirt trail loop, ranger shack, stone ruins, campsite, and dark pond.',
  bounds: {
    minX: -40,
    maxX: 40,
    minZ: -40,
    maxZ: 40,
  },
  spawnPoints: FOREST_SPAWN_POINTS,
  grannySpawn: { x: -22.0, y: 0, z: -23.0 },
  grannyWaypoints: FOREST_WAYPOINTS,
  objectiveStations: [
    {
      id: 'forest-shack-gen',
      label: 'Shack Generator',
      position: { x: 3.4, y: 0.7, z: -2.0 },
      size: { x: 1.4, y: 1.1, z: 0.9 },
      colorHex: 0x4b7799,
      kind: 'generator',
      requiredItemKind: 'fuse',
      requiredCount: 2,
    },
    {
      id: 'forest-winch',
      label: 'Gate Winch Switch',
      position: { x: -3.2, y: 1.0, z: 34.4 },
      size: { x: 0.7, y: 1.3, z: 0.6 },
      colorHex: 0xb38b47,
      kind: 'fuse_box',
      requiresStepId: 'forest-step-power',
    },
  ],
  objectiveChain: [
    {
      id: 'forest-step-find-fuse',
      label: 'Find the Generator Fuses',
      kind: 'collect_item',
      targetId: 'forest-item-fuse-1',
      targetIds: ['forest-item-fuse-1', 'forest-item-fuse-2'],
      requiredCount: 2,
      itemKind: 'fuse',
    },
    {
      id: 'forest-step-power',
      label: 'Start the Shack Generator',
      kind: 'use_item_at_station',
      targetId: 'forest-shack-gen',
      requiredCount: 2,
      itemKind: 'fuse',
      requiresStepId: 'forest-step-find-fuse',
    },
    {
      id: 'forest-step-winch',
      label: 'Release the Gate Winch',
      kind: 'use_item_at_station',
      targetId: 'forest-winch',
      requiresStepId: 'forest-step-power',
    },
    {
      id: 'forest-step-find-key',
      label: 'Find the Trail Gate Key',
      kind: 'collect_item',
      targetId: 'forest-item-gate-key',
      itemKind: 'key',
      keyId: 'forest-gate-key',
      requiresStepId: 'forest-step-winch',
    },
    {
      id: 'forest-step-unlock-gate',
      label: 'Unlock the Perimeter Trail Gate',
      kind: 'unlock_door',
      targetId: 'forest-gate-door',
      keyId: 'forest-gate-key',
      requiresStepId: 'forest-step-winch',
    },
    {
      id: 'forest-step-escape',
      label: 'Escape through the Trail Gate',
      kind: 'reach_exit',
      targetId: 'forest-exit-zone',
      requiresStepId: 'forest-step-unlock-gate',
    },
  ],
  exitZone: {
    id: 'forest-exit-zone',
    label: 'Perimeter Trail Gate',
    position: { x: 0, y: 0, z: 38.2 },
    radius: 1.4,
    requiredDoorId: 'forest-gate-door',
    requiresStepId: 'forest-step-winch',
  },
  doors: [
    {
      id: 'forest-gate-door',
      label: 'Perimeter Trail Gate',
      position: { x: 0, y: 0, z: 36.0 },
      size: { x: 3.6, y: 2.2, z: 0.24 },
      rotationY: 0,
      initialState: 'locked',
      keyId: 'forest-gate-key',
      requiresStepId: 'forest-step-winch',
      isExit: true,
      isGate: true,
      colorHex: 0x3b6e52,
    },
  ],
  hidingSpots: FOREST_HIDING_SPOTS,
  itemSlots: FOREST_ITEM_SLOTS,
  itemPool: [
    { id: 'forest-item-fuse-1', kind: 'fuse', name: 'Fuse', colorHex: 0x5ca6d6 },
    { id: 'forest-item-fuse-2', kind: 'fuse', name: 'Fuse', colorHex: 0x5ca6d6 },
    { id: 'forest-item-gate-key', kind: 'key', name: 'Trail Gate Key', keyId: 'forest-gate-key', colorHex: 0xe3b34c },
    { id: 'forest-item-cell-1', kind: 'cell', name: 'Flashlight Cell', colorHex: 0xf0d667 },
    { id: 'forest-item-cell-2', kind: 'cell', name: 'Flashlight Cell', colorHex: 0xf0d667 },
    { id: 'forest-item-cell-3', kind: 'cell', name: 'Flashlight Cell', colorHex: 0xf0d667 },
    { id: 'forest-item-noisemaker', kind: 'noise_maker', name: 'Noise Maker', colorHex: 0xd9734a },
  ],
  lighting: {
    backgroundHex: 0x060b12,
    ambientHex: 0x1b2638,
    ambientIntensity: 0.14,
    hemiSkyHex: 0x263a52,
    hemiGroundHex: 0x0e140e,
    hemiIntensity: 0.24,
    dirHex: 0x7fa2d1,
    dirIntensity: 0.38,
    dirPosition: { x: 24, y: 42, z: -18 },
    // Strictly <= 5 dynamic point lights on High
    accentLights: [
      { id: 'forest-lamp-shack', colorHex: 0xe8a862, intensity: 10.5, distance: 15, position: { x: 0.0, y: 2.5, z: 1.5 } },
      { id: 'forest-lamp-campfire', colorHex: 0xff8538, intensity: 11.0, distance: 16, position: { x: 26.0, y: 1.35, z: 12.0 } },
      { id: 'forest-lamp-ruins', colorHex: 0xc99c61, intensity: 8.5, distance: 14, position: { x: -22.0, y: 2.5, z: -23.0 } },
      { id: 'forest-lamp-pond', colorHex: 0x99bcd4, intensity: 7.5, distance: 13, position: { x: 16.5, y: 2.3, z: -21.0 } },
      { id: 'forest-lamp-gate', colorHex: 0xe0a45e, intensity: 8.5, distance: 14, position: { x: 0.0, y: 2.6, z: 33.8 } },
    ],
  },
  fog: {
    type: 'exponential',
    colorHex: 0x060b12,
    density: 0.068,
  },
  planes: [
    { id: 'forest-ground', position: { x: 0, y: 0, z: 0 }, sizeX: 84, sizeZ: 84, colorHex: 0x223020, tag: 'floor', roughness: 0.98 },
  ],
  boxes: [
    // Outer perimeter timber fence (blocks movement, sight, and sound)
    { id: 'forest-fence-n', position: { x: 0, y: 1.2, z: -40.3 }, size: { x: 81.2, y: 2.4, z: 0.6 }, colorHex: 0x3b3128, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-fence-s', position: { x: 0, y: 1.2, z: 40.3 }, size: { x: 81.2, y: 2.4, z: 0.6 }, colorHex: 0x3b3128, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-fence-w', position: { x: -40.3, y: 1.2, z: 0 }, size: { x: 0.6, y: 2.4, z: 81.2 }, colorHex: 0x3b3128, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-fence-e', position: { x: 40.3, y: 1.2, z: 0 }, size: { x: 0.6, y: 2.4, z: 81.2 }, colorHex: 0x3b3128, collidable: true, blocksSound: true, tag: 'wall' },

    // Trail Gate corral sealing exit zone behind forest-gate-door
    { id: 'forest-gate-wing-w', position: { x: -2.0, y: 1.1, z: 38.0 }, size: { x: 0.4, y: 2.2, z: 4.4 }, colorHex: 0x3b3128, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-gate-wing-e', position: { x: 2.0, y: 1.1, z: 38.0 }, size: { x: 0.4, y: 2.2, z: 4.4 }, colorHex: 0x3b3128, collidable: true, blocksSound: true, tag: 'wall' },

    // Ranger Shack (10x8m shell with South & North doorways for chase loop; blocksSound: true)
    { id: 'forest-shack-w', position: { x: -5.0, y: 1.6, z: 0 }, size: { x: 0.4, y: 3.2, z: 8.0 }, colorHex: 0x4a392d, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-shack-e', position: { x: 5.0, y: 1.6, z: 0 }, size: { x: 0.4, y: 3.2, z: 8.0 }, colorHex: 0x4a392d, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-shack-sw', position: { x: -3.1, y: 1.6, z: 4.0 }, size: { x: 3.8, y: 3.2, z: 0.4 }, colorHex: 0x4a392d, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-shack-se', position: { x: 3.1, y: 1.6, z: 4.0 }, size: { x: 3.8, y: 3.2, z: 0.4 }, colorHex: 0x4a392d, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-shack-nw', position: { x: -3.1, y: 1.6, z: -4.0 }, size: { x: 3.8, y: 3.2, z: 0.4 }, colorHex: 0x4a392d, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-shack-ne', position: { x: 3.1, y: 1.6, z: -4.0 }, size: { x: 3.8, y: 3.2, z: 0.4 }, colorHex: 0x4a392d, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-shack-roof', position: { x: 0, y: 3.35, z: 0 }, size: { x: 11.2, y: 0.35, z: 9.2 }, colorHex: 0x2a211b, collidable: false, tag: 'foliage' },

    // Old Stone Ruins (NW courtyard with 3 wide archway gaps for mini-loop; blocksSound: true)
    { id: 'forest-ruin-w', position: { x: -30.5, y: 1.4, z: -23.0 }, size: { x: 0.8, y: 2.8, z: 12.0 }, colorHex: 0x565c53, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-ruin-nw', position: { x: -27.2, y: 1.4, z: -29.0 }, size: { x: 6.4, y: 2.8, z: 0.8 }, colorHex: 0x565c53, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-ruin-ne', position: { x: -17.2, y: 1.4, z: -29.0 }, size: { x: 5.6, y: 2.8, z: 0.8 }, colorHex: 0x565c53, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-ruin-sw', position: { x: -27.2, y: 1.4, z: -17.0 }, size: { x: 6.4, y: 2.8, z: 0.8 }, colorHex: 0x565c53, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-ruin-se', position: { x: -17.2, y: 1.4, z: -17.0 }, size: { x: 5.6, y: 2.8, z: 0.8 }, colorHex: 0x565c53, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-ruin-en', position: { x: -14.5, y: 1.4, z: -26.8 }, size: { x: 0.8, y: 2.8, z: 4.4 }, colorHex: 0x565c53, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'forest-ruin-es', position: { x: -14.5, y: 1.4, z: -19.2 }, size: { x: 0.8, y: 2.8, z: 4.4 }, colorHex: 0x565c53, collidable: true, blocksSound: true, tag: 'wall' },

    // Blocked Pond / Ravine basin (blocks walking only, never sound or sight!)
    { id: 'forest-pond-blocker', position: { x: 25.5, y: 0.2, z: -25.0 }, size: { x: 14.0, y: 0.4, z: 12.0 }, colorHex: 0x11242b, collidable: true, blocksSound: false, blocksSight: false, tag: 'obstacle' },

    // Campfire ring collider (low, doesn't block sight or sound)
    { id: 'forest-campfire-col', position: { x: 26.0, y: 0.28, z: 12.0 }, size: { x: 1.4, y: 0.56, z: 1.4 }, colorHex: 0x454542, collidable: true, blocksSound: false, blocksSight: false, tag: 'obstacle' },

    // Shoreline & clearing boulders (low or mid height, blocksSound: false)
    { id: 'forest-rock-1', position: { x: -6.5, y: 0.55, z: 17.5 }, size: { x: 1.6, y: 1.1, z: 1.3 }, colorHex: 0x4e5450, collidable: true, blocksSound: false, tag: 'obstacle' },
    { id: 'forest-rock-2', position: { x: 8.2, y: 0.55, z: 16.5 }, size: { x: 1.5, y: 1.1, z: 1.4 }, colorHex: 0x4e5450, collidable: true, blocksSound: false, tag: 'obstacle' },
    { id: 'forest-rock-3', position: { x: 20.0, y: 0.55, z: -17.8 }, size: { x: 1.5, y: 1.1, z: 1.2 }, colorHex: 0x4e5450, collidable: true, blocksSound: false, tag: 'obstacle' },
    { id: 'forest-rock-4', position: { x: 31.8, y: 0.6, z: -17.6 }, size: { x: 1.6, y: 1.2, z: 1.4 }, colorHex: 0x4e5450, collidable: true, blocksSound: false, tag: 'obstacle' },

    // Deterministic pine trunks, bare tree trunks (0.5m AABB, blocksSound: false) & sight-blocking bushes
    ...VEGETATION_BOXES,
  ],
};
