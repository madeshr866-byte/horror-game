import { type MapConfig } from './mapSchema.js';
import { seededShuffle } from './math.js';
import type { ItemKind, Vec3 } from './types.js';

export interface ItemDefinition {
  id: string;
  kind: ItemKind;
  name: string;
  keyId?: string;
  colorHex: number;
}

export interface ItemSlotConfig {
  id: string;
  label: string;
  position: Vec3;
  allowedKinds?: readonly ItemKind[];
}

export interface PlacedItem {
  id: string;
  kind: ItemKind;
  name: string;
  keyId: string;
  colorHex: number;
  slotId: string;
  position: Vec3;
}

export const ITEM_TYPE_CATALOG: Readonly<
  Record<ItemKind, { defaultName: string; colorHex: number }>
> = {
  key: {
    defaultName: 'Key',
    colorHex: 0xe3b34c,
  },
  fuse: {
    defaultName: 'Fuse',
    colorHex: 0x5ca6d6,
  },
  battery: {
    defaultName: 'Battery',
    colorHex: 0x62c478,
  },
  cell: {
    defaultName: 'Flashlight Cell',
    colorHex: 0xf0d667,
  },
  noise_maker: {
    defaultName: 'Noise Maker',
    colorHex: 0xd9734a,
  },
};

export const ITEM_KINDS: readonly ItemKind[] = [
  'key',
  'fuse',
  'battery',
  'cell',
  'noise_maker',
];

/**
 * Deterministically assigns every item in map.itemPool into distinct slots in map.itemSlots
 * using the supplied PRNG seed. Honors allowedKinds when possible.
 */
export function placeItemsDeterministically(
  map: Pick<MapConfig, 'itemSlots' | 'itemPool'>,
  seed: number,
): PlacedItem[] {
  const shuffledSlots = seededShuffle(map.itemSlots, seed);
  const usedSlotIds = new Set<string>();
  const placed: PlacedItem[] = [];

  for (const itemDef of map.itemPool) {
    let chosenSlot = shuffledSlots.find(
      (slot) =>
        !usedSlotIds.has(slot.id) &&
        (!slot.allowedKinds || slot.allowedKinds.includes(itemDef.kind)),
    );

    if (!chosenSlot) {
      chosenSlot = shuffledSlots.find((slot) => !usedSlotIds.has(slot.id));
    }

    if (!chosenSlot) {
      break;
    }

    usedSlotIds.add(chosenSlot.id);
    placed.push({
      id: itemDef.id,
      kind: itemDef.kind,
      name: itemDef.name,
      keyId: itemDef.keyId ?? '',
      colorHex: itemDef.colorHex,
      slotId: chosenSlot.id,
      position: {
        x: chosenSlot.position.x,
        y: chosenSlot.position.y,
        z: chosenSlot.position.z,
      },
    });
  }

  return placed;
}

/**
 * Adjusts a map's primary objective items (fuse or battery) to match the configured
 * objectiveItemCount from MatchSettings, keeping keys, cells, and noise makers intact.
 */
export function scaleMapItemPool(
  map: Pick<MapConfig, 'itemPool' | 'itemSlots'>,
  objectiveItemCount: number,
): ItemDefinition[] {
  const targetCount = Math.max(1, Math.min(4, Math.floor(objectiveItemCount)));
  const primaryKind = map.itemPool.find((i) => i.kind === 'fuse' || i.kind === 'battery')?.kind;
  if (!primaryKind) {
    return [...map.itemPool];
  }

  const nonPrimary = map.itemPool.filter((i) => i.kind !== primaryKind);
  const primaries = map.itemPool.filter((i) => i.kind === primaryKind);
  const template = primaries[0];
  if (!template) {
    return [...map.itemPool];
  }

  const scaledPrimaries: ItemDefinition[] = [];
  for (let i = 0; i < targetCount; i += 1) {
    const existing = primaries[i];
    if (existing) {
      scaledPrimaries.push(existing);
    } else {
      scaledPrimaries.push({
        id: `${template.id}-extra-${i + 1}`,
        kind: template.kind,
        name: template.name,
        colorHex: template.colorHex,
      });
    }
  }

  // Reserve enough slots if nonPrimary + scaledPrimaries exceed itemSlots.
  const maxAllowed = map.itemSlots.length;
  return [...scaledPrimaries, ...nonPrimary].slice(0, maxAllowed);
}
