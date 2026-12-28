import type { BlockoutBoxConfig, MapConfig } from '../mapSchema.js';

interface CubiclePodDef {
  id: string;
  cx: number;
  cz: number;
  /** Skip placing a solid desk in the bay holding the office-hide-desk hiding spot. */
  hideDeskAtSouth?: boolean;
}

const CUBICLE_PODS: readonly CubiclePodDef[] = [
  { id: 'nw', cx: -7.5, cz: -5.0, hideDeskAtSouth: true },
  { id: 'nc', cx: 0.5, cz: -5.0 },
  { id: 'ne', cx: 8.5, cz: -5.0 },
  { id: 'sw', cx: -7.5, cz: 5.0 },
  { id: 'sc', cx: 0.5, cz: 5.0 },
  { id: 'se', cx: 8.5, cz: 5.0 },
];

function buildCubicleBoxes(): BlockoutBoxConfig[] {
  const out: BlockoutBoxConfig[] = [];
  for (const pod of CUBICLE_PODS) {
    // Low/mid cubicle spine partitions (1.5 m tall): block movement & sight, lightly attenuate sound (0.3)
    out.push({
      id: `cub-part-${pod.id}-spine`,
      position: { x: pod.cx, y: 0.75, z: pod.cz },
      size: { x: 4.4, y: 1.5, z: 0.22 },
      colorHex: 0x51606b,
      collidable: true,
      blocksSight: true,
      blocksSound: true,
      soundAttenuation: 0.3,
      tag: 'obstacle',
    });
    // Perpendicular wing divider between left and right desks in the pod
    out.push({
      id: `cub-part-${pod.id}-mid`,
      position: { x: pod.cx, y: 0.75, z: pod.cz },
      size: { x: 0.22, y: 1.5, z: 2.2 },
      colorHex: 0x51606b,
      collidable: true,
      blocksSight: true,
      blocksSound: true,
      soundAttenuation: 0.3,
      tag: 'obstacle',
    });

    // Desks (0.78 m tall): block movement only, never block sight or sound!
    if (pod.hideDeskAtSouth) {
      // North side desks only; south center is occupied by office-hide-desk interactable
      out.push({
        id: `cub-desk-${pod.id}-nw`,
        position: { x: pod.cx - 1.2, y: 0.39, z: pod.cz - 0.65 },
        size: { x: 1.55, y: 0.78, z: 0.78 },
        colorHex: 0x5e5041,
        collidable: true,
        blocksSight: false,
        blocksSound: false,
        tag: 'prop',
      });
      out.push({
        id: `cub-desk-${pod.id}-ne`,
        position: { x: pod.cx + 1.2, y: 0.39, z: pod.cz - 0.65 },
        size: { x: 1.55, y: 0.78, z: 0.78 },
        colorHex: 0x5e5041,
        collidable: true,
        blocksSight: false,
        blocksSound: false,
        tag: 'prop',
      });
    } else {
      for (const [dx, dz, tag] of [
        [-1.2, -0.65, 'nw'],
        [1.2, -0.65, 'ne'],
        [-1.2, 0.65, 'sw'],
        [1.2, 0.65, 'se'],
      ] as const) {
        out.push({
          id: `cub-desk-${pod.id}-${tag}`,
          position: { x: pod.cx + dx, y: 0.39, z: pod.cz + dz },
          size: { x: 1.55, y: 0.78, z: 0.78 },
          colorHex: 0x5e5041,
          collidable: true,
          blocksSight: false,
          blocksSound: false,
          tag: 'prop',
        });
      }
    }
  }
  return out;
}

const CUBICLE_BOXES = buildCubicleBoxes();

export const OFFICE_MAP: MapConfig = {
  id: 'office',
  name: 'Northbridge Suite 4F',
  theme: 'commercial',
  description: 'A 50x36m corporate floor with buzzing fluorescents, glass meeting rooms, cubicle maze, break room, copier nook, restrooms, and a cooled server room.',
  bounds: {
    minX: -25,
    maxX: 25,
    minZ: -18,
    maxZ: 18,
  },
  spawnPoints: [
    { x: -19.5, y: 0, z: 4.5 },
    { x: -18.0, y: 0, z: 2.0 },
    { x: -19.2, y: 0, z: -2.0 },
    { x: -19.5, y: 0, z: -4.5 },
    { x: -16.2, y: 0, z: 5.5 },
    { x: -16.2, y: 0, z: -5.5 },
  ],
  grannySpawn: { x: 19.5, y: 0, z: -13.0 },
  grannyWaypoints: [
    { x: 19.5, y: 0, z: -12.5 },  // Server room
    { x: 13.5, y: 0, z: -10.0 },  // East-north corridor
    { x: 10.0, y: 0, z: -13.0 },  // Meeting room B
    { x: 2.0, y: 0, z: -14.8 },   // Manager office 2
    { x: -8.0, y: 0, z: -14.8 },  // Manager office 1
    { x: -12.5, y: 0, z: -10.0 }, // NW corridor
    { x: -16.5, y: 0, z: -12.5 }, // Meeting room A
    { x: -18.5, y: 0, z: 0.0 },   // Lobby / reception
    { x: -18.5, y: 0, z: 12.5 },  // Break room
    { x: -9.5, y: 0, z: 14.5 },   // Supply closet
    { x: 0.5, y: 0, z: 10.0 },    // South corridor
    { x: 8.5, y: 0, z: 14.5 },    // South filing lounge
    { x: 13.5, y: 0, z: 10.0 },   // SE corridor
    { x: 19.5, y: 0, z: 12.5 },   // Copier / print room
    { x: 19.5, y: 0, z: 1.5 },    // Restrooms
    { x: 13.5, y: 0, z: 0.0 },    // East corridor center
    { x: 4.5, y: 0, z: 0.0 },     // Open-plan cross aisle E
    { x: -3.5, y: 0, z: 0.0 },    // Open-plan cross aisle W
    { x: -7.5, y: 0, z: -2.0 },   // Hide desk approach
    { x: 4.5, y: 0, z: 6.5 },     // Cubicle SE aisle
    { x: -3.5, y: 0, z: -7.5 },   // Cubicle NW aisle
  ],
  objectiveStations: [
    {
      id: 'office-server-term',
      label: 'Server Terminal',
      position: { x: 23.2, y: 1.2, z: -15.5 },
      size: { x: 0.65, y: 1.6, z: 1.2 },
      colorHex: 0x4e8f5b,
      kind: 'keypad',
      requiredItemKind: 'battery',
      requiredCount: 2,
    },
    {
      id: 'office-sec-console',
      label: 'Security Console',
      position: { x: -12.2, y: 1.2, z: -16.6 },
      size: { x: 0.65, y: 1.4, z: 1.0 },
      colorHex: 0xb38b47,
      kind: 'keypad',
      requiresStepId: 'office-step-power',
    },
  ],
  objectiveChain: [
    {
      id: 'office-step-find-battery',
      label: 'Find the Backup Batteries',
      kind: 'collect_item',
      targetId: 'office-item-battery-1',
      targetIds: ['office-item-battery-1', 'office-item-battery-2'],
      requiredCount: 2,
      itemKind: 'battery',
    },
    {
      id: 'office-step-power',
      label: 'Power the Server Terminal',
      kind: 'use_item_at_station',
      targetId: 'office-server-term',
      requiredCount: 2,
      itemKind: 'battery',
      requiresStepId: 'office-step-find-battery',
    },
    {
      id: 'office-step-console',
      label: 'Override the Security Console',
      kind: 'use_item_at_station',
      targetId: 'office-sec-console',
      requiresStepId: 'office-step-power',
    },
    {
      id: 'office-step-find-key',
      label: 'Find the Elevator Keycard',
      kind: 'collect_item',
      targetId: 'office-item-exit-key',
      itemKind: 'key',
      keyId: 'office-exit-key',
      requiresStepId: 'office-step-console',
    },
    {
      id: 'office-step-unlock-exit',
      label: 'Unlock the Service Elevator',
      kind: 'unlock_door',
      targetId: 'office-door-exit',
      keyId: 'office-exit-key',
      requiresStepId: 'office-step-console',
    },
    {
      id: 'office-step-escape',
      label: 'Escape via the Service Elevator',
      kind: 'reach_exit',
      targetId: 'office-exit-zone',
      requiresStepId: 'office-step-unlock-exit',
    },
  ],
  exitZone: {
    id: 'office-exit-zone',
    label: 'Service Elevator',
    position: { x: -23.7, y: 0, z: 0 },
    radius: 1.05,
    requiredDoorId: 'office-door-exit',
    requiresStepId: 'office-step-console',
  },
  doors: [
    {
      id: 'office-door-meet-a',
      label: 'Meeting Room A Door',
      position: { x: -14.0, y: 0, z: -12.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: Math.PI * 0.5,
      initialState: 'open',
      colorHex: 0x5c6973,
    },
    {
      id: 'office-door-break',
      label: 'Break Room Door',
      position: { x: -14.0, y: 0, z: 12.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: Math.PI * 0.5,
      initialState: 'closed',
      colorHex: 0x625a52,
    },
    {
      id: 'office-door-supply',
      label: 'Supply Closet Door',
      position: { x: -9.5, y: 0, z: 11.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: 0,
      initialState: 'closed',
      colorHex: 0x545d66,
    },
    {
      id: 'office-door-mgr1',
      label: 'Manager Office 1 Door',
      position: { x: -8.0, y: 0, z: -11.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: 0,
      initialState: 'open',
      colorHex: 0x5c6973,
    },
    {
      id: 'office-door-mgr2',
      label: 'Manager Office 2 Door',
      position: { x: 2.0, y: 0, z: -11.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: 0,
      initialState: 'closed',
      colorHex: 0x5c6973,
    },
    {
      id: 'office-door-mgr-link',
      label: 'Manager Connecting Door',
      position: { x: -4.0, y: 0, z: -14.8 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: Math.PI * 0.5,
      initialState: 'open',
      colorHex: 0x5c6973,
    },
    {
      id: 'office-door-meet-b',
      label: 'Meeting Room B Door',
      position: { x: 10.0, y: 0, z: -11.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: 0,
      initialState: 'closed',
      colorHex: 0x5c6973,
    },
    {
      id: 'office-door-server',
      label: 'Server Room Door',
      position: { x: 15.0, y: 0, z: -6.2 },
      size: { x: 2.0, y: 2.5, z: 0.24 },
      rotationY: Math.PI * 0.5,
      initialState: 'closed',
      colorHex: 0x3b4d5c,
    },
    {
      id: 'office-door-server-n',
      label: 'Server Room North Door',
      position: { x: 15.0, y: 0, z: -10.0 },
      size: { x: 2.0, y: 2.5, z: 0.24 },
      rotationY: Math.PI * 0.5,
      initialState: 'open',
      colorHex: 0x3b4d5c,
    },
    {
      id: 'office-door-restroom',
      label: 'Restroom Door',
      position: { x: 15.0, y: 0, z: 1.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: Math.PI * 0.5,
      initialState: 'closed',
      colorHex: 0x626b70,
    },
    {
      id: 'office-door-copier',
      label: 'Copier Room Door',
      position: { x: 15.0, y: 0, z: 12.5 },
      size: { x: 2.0, y: 2.5, z: 0.22 },
      rotationY: Math.PI * 0.5,
      initialState: 'closed',
      colorHex: 0x5a6369,
    },
    {
      id: 'office-door-exit',
      label: 'Service Elevator Door',
      position: { x: -22.2, y: 0, z: 0 },
      size: { x: 2.2, y: 2.5, z: 0.24 },
      rotationY: Math.PI * 0.5,
      initialState: 'locked',
      keyId: 'office-exit-key',
      requiresStepId: 'office-step-console',
      isExit: true,
      colorHex: 0x3b6e52,
    },
  ],
  hidingSpots: [
    {
      id: 'office-hide-desk',
      label: 'Cubicle Desk',
      kind: 'desk',
      entryPosition: { x: -7.5, y: 0, z: -2.0 },
      hiddenPosition: { x: -7.5, y: 0, z: -4.0 },
      facingYaw: Math.PI,
      size: { x: 2.0, y: 0.85, z: 1.05 },
      colorHex: 0x5a4c3e,
    },
    {
      id: 'office-hide-supply-closet',
      label: 'Supply Closet',
      kind: 'closet',
      entryPosition: { x: -10.4, y: 0, z: 15.6 },
      hiddenPosition: { x: -12.3, y: 0, z: 15.6 },
      facingYaw: -Math.PI * 0.5,
      size: { x: 1.25, y: 2.2, z: 0.95 },
      colorHex: 0x4d4640,
    },
    {
      id: 'office-hide-server-cage',
      label: 'Server Rack Cage',
      kind: 'server_cage',
      entryPosition: { x: 21.2, y: 0, z: -10.0 },
      hiddenPosition: { x: 23.2, y: 0, z: -10.0 },
      facingYaw: Math.PI * 0.5,
      size: { x: 1.5, y: 2.25, z: 1.2 },
      colorHex: 0x1e242b,
    },
    {
      id: 'office-hide-copier-cab',
      label: 'Copier Supply Cabinet',
      kind: 'cabinet',
      entryPosition: { x: 21.2, y: 0, z: 15.6 },
      hiddenPosition: { x: 23.2, y: 0, z: 15.6 },
      facingYaw: Math.PI * 0.5,
      size: { x: 1.4, y: 2.15, z: 0.95 },
      colorHex: 0x525b63,
    },
    {
      id: 'office-hide-locker-break',
      label: 'Break Room Locker',
      kind: 'locker',
      entryPosition: { x: -21.8, y: 0, z: 16.0 },
      hiddenPosition: { x: -23.6, y: 0, z: 16.0 },
      facingYaw: -Math.PI * 0.5,
      size: { x: 1.0, y: 2.1, z: 1.1 },
      colorHex: 0x45535e,
    },
    {
      id: 'office-hide-restroom',
      label: 'Restroom Stall',
      kind: 'restroom_stall',
      entryPosition: { x: 21.2, y: 0, z: 4.4 },
      hiddenPosition: { x: 23.2, y: 0, z: 4.4 },
      facingYaw: Math.PI * 0.5,
      size: { x: 1.35, y: 2.1, z: 1.3 },
      colorHex: 0x6c757b,
    },
  ],
  itemSlots: [
    { id: 'office-slot-1', label: 'Reception Desk', position: { x: -16.8, y: 0, z: 0.0 } },
    { id: 'office-slot-2', label: 'Meeting Room A', position: { x: -20.5, y: 0, z: -14.5 } },
    { id: 'office-slot-3', label: 'Break Room Table', position: { x: -18.5, y: 0, z: 14.5 } },
    { id: 'office-slot-4', label: 'Supply Closet Shelf', position: { x: -7.2, y: 0, z: 16.0 } },
    { id: 'office-slot-5', label: 'Manager 1 Desk', position: { x: -8.5, y: 0, z: -15.8 } },
    { id: 'office-slot-6', label: 'Manager 2 Corner', position: { x: 3.5, y: 0, z: -15.8 } },
    { id: 'office-slot-7', label: 'Meeting Room B', position: { x: 13.4, y: 0, z: -14.8 } },
    { id: 'office-slot-8', label: 'Server Cooling Aisle', position: { x: 18.2, y: 0, z: -15.8 } },
    { id: 'office-slot-9', label: 'Restroom Counter', position: { x: 17.5, y: 0, z: -1.8 } },
    { id: 'office-slot-10', label: 'Copier Paper Table', position: { x: 18.2, y: 0, z: 10.2 } },
    { id: 'office-slot-11', label: 'Cubicle Cross-Aisle W', position: { x: -3.5, y: 0, z: 0.0 } },
    { id: 'office-slot-12', label: 'Cubicle Cross-Aisle E', position: { x: 4.5, y: 0, z: 0.0 } },
    { id: 'office-slot-13', label: 'South Lounge SE', position: { x: 10.5, y: 0, z: 15.2 } },
  ],
  itemPool: [
    { id: 'office-item-battery-1', kind: 'battery', name: 'Battery', colorHex: 0x62c478 },
    { id: 'office-item-battery-2', kind: 'battery', name: 'Battery', colorHex: 0x62c478 },
    { id: 'office-item-exit-key', kind: 'key', name: 'Elevator Keycard', keyId: 'office-exit-key', colorHex: 0xe3b34c },
    { id: 'office-item-cell-1', kind: 'cell', name: 'Flashlight Cell', colorHex: 0xf0d667 },
    { id: 'office-item-cell-2', kind: 'cell', name: 'Flashlight Cell', colorHex: 0xf0d667 },
    { id: 'office-item-cell-3', kind: 'cell', name: 'Flashlight Cell', colorHex: 0xf0d667 },
    { id: 'office-item-noisemaker', kind: 'noise_maker', name: 'Noise Maker', colorHex: 0xd9734a },
  ],
  lighting: {
    backgroundHex: 0x080c10,
    ambientHex: 0x4b5c69,
    ambientIntensity: 0.14,
    hemiSkyHex: 0x5c7280,
    hemiGroundHex: 0x161b20,
    hemiIntensity: 0.22,
    dirHex: 0xa6c1d4,
    dirIntensity: 0.16,
    dirPosition: { x: 16, y: 24, z: 12 },
    // Strictly <= 5 dynamic point lights on High
    accentLights: [
      { id: 'office-lamp-lobby', colorHex: 0xcfe8f2, intensity: 9.0, distance: 15, position: { x: -18.5, y: 3.05, z: 0.0 } },
      { id: 'office-lamp-cubicles', colorHex: 0xc2e2ed, intensity: 9.5, distance: 17, position: { x: 0.5, y: 3.05, z: 0.0 } },
      { id: 'office-lamp-break', colorHex: 0xe3d1ae, intensity: 7.5, distance: 13, position: { x: -19.5, y: 3.0, z: 13.0 } },
      { id: 'office-lamp-copier', colorHex: 0xbddce6, intensity: 7.5, distance: 13, position: { x: 19.5, y: 3.0, z: 12.5 } },
      { id: 'office-lamp-server', colorHex: 0x3b82ff, intensity: 11.0, distance: 15, position: { x: 19.5, y: 2.75, z: -11.5 } },
    ],
  },
  fog: {
    type: 'exponential',
    colorHex: 0x080c10,
    density: 0.046,
  },
  planes: [
    { id: 'office-floor', position: { x: 0, y: 0, z: 0 }, sizeX: 50, sizeZ: 36, colorHex: 0x383f47, tag: 'floor', roughness: 0.92 },
  ],
  boxes: [
    // Perimeter walls (blocks movement, sight, and full sound)
    { id: 'office-wall-n', position: { x: 0, y: 1.65, z: -18.3 }, size: { x: 51.2, y: 3.3, z: 0.6 }, colorHex: 0x626c75, collidable: true, blocksSound: true, blocksSight: true, tag: 'wall' },
    { id: 'office-wall-s', position: { x: 0, y: 1.65, z: 18.3 }, size: { x: 51.2, y: 3.3, z: 0.6 }, colorHex: 0x626c75, collidable: true, blocksSound: true, blocksSight: true, tag: 'wall' },
    { id: 'office-wall-w', position: { x: -25.3, y: 1.65, z: 0 }, size: { x: 0.6, y: 3.3, z: 37.2 }, colorHex: 0x565f68, collidable: true, blocksSound: true, blocksSight: true, tag: 'wall' },
    { id: 'office-wall-e', position: { x: 25.3, y: 1.65, z: 0 }, size: { x: 0.6, y: 3.3, z: 37.2 }, colorHex: 0x565f68, collidable: true, blocksSound: true, blocksSight: true, tag: 'wall' },

    // Service elevator alcove sealing exit zone at x <= -22.2, z in [-2.4, 2.4]
    { id: 'office-exit-stub-n', position: { x: -22.2, y: 1.65, z: -1.75 }, size: { x: 0.4, y: 3.3, z: 1.3 }, colorHex: 0x525b63, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-exit-stub-s', position: { x: -22.2, y: 1.65, z: 1.75 }, size: { x: 0.4, y: 3.3, z: 1.3 }, colorHex: 0x525b63, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-exit-side-n', position: { x: -23.8, y: 1.65, z: -2.4 }, size: { x: 3.2, y: 3.3, z: 0.4 }, colorHex: 0x525b63, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-exit-side-s', position: { x: -23.8, y: 1.65, z: 2.4 }, size: { x: 3.2, y: 3.3, z: 0.4 }, colorHex: 0x525b63, collidable: true, blocksSound: true, tag: 'wall' },

    // Glass walls (meeting rooms & manager offices): block movement & mostly sound (0.85), NOT sight!
    { id: 'office-glass-meet-a-s', position: { x: -19.5, y: 1.65, z: -8.0 }, size: { x: 11.0, y: 3.3, z: 0.25 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-meet-a-en', position: { x: -14.0, y: 1.65, z: -15.75 }, size: { x: 0.25, y: 3.3, z: 4.5 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-meet-a-es', position: { x: -14.0, y: 1.65, z: -9.75 }, size: { x: 0.25, y: 3.3, z: 3.5 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-mgr1-sw', position: { x: -11.5, y: 1.65, z: -11.5 }, size: { x: 5.0, y: 3.3, z: 0.25 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-mgr1-se', position: { x: -5.5, y: 1.65, z: -11.5 }, size: { x: 3.0, y: 3.3, z: 0.25 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-mgr2-sw', position: { x: -1.5, y: 1.65, z: -11.5 }, size: { x: 5.0, y: 3.3, z: 0.25 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-mgr2-se', position: { x: 4.5, y: 1.65, z: -11.5 }, size: { x: 3.0, y: 3.3, z: 0.25 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-meet-b-sw', position: { x: 7.5, y: 1.65, z: -11.5 }, size: { x: 3.0, y: 3.3, z: 0.25 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },
    { id: 'office-glass-meet-b-se', position: { x: 13.0, y: 1.65, z: -11.5 }, size: { x: 4.0, y: 3.3, z: 0.25 }, colorHex: 0x8fb4c9, collidable: true, blocksSight: false, blocksSound: true, soundAttenuation: 0.85, tag: 'wall' },

    // Solid interior walls (block movement, sight, and full sound)
    { id: 'office-int-mgr-link-n', position: { x: -4.0, y: 1.65, z: -16.9 }, size: { x: 0.3, y: 3.3, z: 2.2 }, colorHex: 0x5c6670, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-mgr-link-s', position: { x: -4.0, y: 1.65, z: -12.65 }, size: { x: 0.3, y: 3.3, z: 2.3 }, colorHex: 0x5c6670, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-mgr-b', position: { x: 6.0, y: 1.65, z: -14.75 }, size: { x: 0.3, y: 3.3, z: 6.5 }, colorHex: 0x5c6670, collidable: true, blocksSound: true, tag: 'wall' },

    // Break room walls
    { id: 'office-int-break-n', position: { x: -19.5, y: 1.65, z: 8.0 }, size: { x: 11.0, y: 3.3, z: 0.35 }, colorHex: 0x5c6670, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-break-en', position: { x: -14.0, y: 1.65, z: 9.75 }, size: { x: 0.35, y: 3.3, z: 3.5 }, colorHex: 0x5c6670, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-break-es', position: { x: -14.0, y: 1.65, z: 15.75 }, size: { x: 0.35, y: 3.3, z: 4.5 }, colorHex: 0x5c6670, collidable: true, blocksSound: true, tag: 'wall' },

    // Supply closet walls
    { id: 'office-int-supply-nw', position: { x: -12.25, y: 1.65, z: 11.5 }, size: { x: 3.5, y: 3.3, z: 0.35 }, colorHex: 0x58626b, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-supply-ne', position: { x: -6.75, y: 1.65, z: 11.5 }, size: { x: 3.5, y: 3.3, z: 0.35 }, colorHex: 0x58626b, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-supply-e', position: { x: -5.0, y: 1.65, z: 14.75 }, size: { x: 0.35, y: 3.3, z: 6.5 }, colorHex: 0x58626b, collidable: true, blocksSound: true, tag: 'wall' },

    // Server room walls (2 doors at z=-10.0 and z=-6.2)
    { id: 'office-int-server-wn', position: { x: 15.0, y: 1.65, z: -14.5 }, size: { x: 0.35, y: 3.3, z: 7.0 }, colorHex: 0x45505a, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-server-wm', position: { x: 15.0, y: 1.65, z: -8.1 }, size: { x: 0.35, y: 3.3, z: 1.8 }, colorHex: 0x45505a, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-server-ws', position: { x: 15.0, y: 1.65, z: -4.6 }, size: { x: 0.35, y: 3.3, z: 1.2 }, colorHex: 0x45505a, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-server-s', position: { x: 20.0, y: 1.65, z: -4.0 }, size: { x: 10.0, y: 3.3, z: 0.35 }, colorHex: 0x45505a, collidable: true, blocksSound: true, tag: 'wall' },

    // Restroom walls
    { id: 'office-int-rest-wn', position: { x: 15.0, y: 1.65, z: -1.75 }, size: { x: 0.35, y: 3.3, z: 4.5 }, colorHex: 0x626b72, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-rest-ws', position: { x: 15.0, y: 1.65, z: 4.75 }, size: { x: 0.35, y: 3.3, z: 4.5 }, colorHex: 0x626b72, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-rest-s', position: { x: 20.0, y: 1.65, z: 7.0 }, size: { x: 10.0, y: 3.3, z: 0.35 }, colorHex: 0x626b72, collidable: true, blocksSound: true, tag: 'wall' },

    // Copier / print room walls
    { id: 'office-int-copier-wn', position: { x: 15.0, y: 1.65, z: 9.25 }, size: { x: 0.35, y: 3.3, z: 4.5 }, colorHex: 0x5d666e, collidable: true, blocksSound: true, tag: 'wall' },
    { id: 'office-int-copier-ws', position: { x: 15.0, y: 1.65, z: 15.75 }, size: { x: 0.35, y: 3.3, z: 4.5 }, colorHex: 0x5d666e, collidable: true, blocksSound: true, tag: 'wall' },

    // Low furniture colliders (blocksSight: false, blocksSound: false)
    { id: 'office-reception-desk', position: { x: -16.8, y: 0.45, z: -1.8 }, size: { x: 1.1, y: 0.9, z: 2.6 }, colorHex: 0x4c4036, collidable: true, blocksSight: false, blocksSound: false, tag: 'prop' },
    { id: 'office-conf-table-a', position: { x: -19.5, y: 0.4, z: -12.6 }, size: { x: 3.6, y: 0.8, z: 1.4 }, colorHex: 0x4b382a, collidable: true, blocksSight: false, blocksSound: false, tag: 'prop' },
    { id: 'office-conf-table-b', position: { x: 10.6, y: 0.4, z: -14.8 }, size: { x: 3.4, y: 0.8, z: 1.4 }, colorHex: 0x4b382a, collidable: true, blocksSight: false, blocksSound: false, tag: 'prop' },

    // Open-plan structural columns
    { id: 'office-col-nw', position: { x: -11.5, y: 1.65, z: -8.5 }, size: { x: 0.85, y: 3.3, z: 0.85 }, colorHex: 0x495159, collidable: true, blocksSound: true, tag: 'pillar' },
    { id: 'office-col-ne', position: { x: 11.5, y: 1.65, z: -8.5 }, size: { x: 0.85, y: 3.3, z: 0.85 }, colorHex: 0x495159, collidable: true, blocksSound: true, tag: 'pillar' },
    { id: 'office-col-sw', position: { x: -11.5, y: 1.65, z: 8.5 }, size: { x: 0.85, y: 3.3, z: 0.85 }, colorHex: 0x495159, collidable: true, blocksSound: true, tag: 'pillar' },
    { id: 'office-col-se', position: { x: 11.5, y: 1.65, z: 8.5 }, size: { x: 0.85, y: 3.3, z: 0.85 }, colorHex: 0x495159, collidable: true, blocksSound: true, tag: 'pillar' },

    // Cubicle partition banks & desks
    ...CUBICLE_BOXES,
  ],
};
