import type { MapConfig, MapSummary } from '../mapSchema.js';
import type { MapDifficultyTag, MapId } from '../types.js';
import { APARTMENT_MAP } from './apartment.js';
import { FOREST_MAP } from './forest.js';
import { HOUSE_MAP } from './house.js';
import { OFFICE_MAP } from './office.js';

export const MAP_REGISTRY: Readonly<Record<MapId, MapConfig>> = {
  apartment: APARTMENT_MAP,
  house: HOUSE_MAP,
  forest: FOREST_MAP,
  office: OFFICE_MAP,
};

export const MAP_LIST: readonly MapConfig[] = [
  APARTMENT_MAP,
  HOUSE_MAP,
  FOREST_MAP,
  OFFICE_MAP,
];

const DEFAULT_MAP_META: Readonly<
  Record<MapId, { difficulty: MapDifficultyTag; recommendedPlayers: string }>
> = {
  apartment: { difficulty: 'Easy', recommendedPlayers: '2–4' },
  house: { difficulty: 'Normal', recommendedPlayers: '2–5' },
  forest: { difficulty: 'Hard', recommendedPlayers: '3–6' },
  office: { difficulty: 'Hard', recommendedPlayers: '3–6' },
};

export const MAP_SUMMARIES: readonly MapSummary[] = MAP_LIST.map((map) => {
  const width = Math.round(map.bounds.maxX - map.bounds.minX);
  const depth = Math.round(map.bounds.maxZ - map.bounds.minZ);
  const meta = DEFAULT_MAP_META[map.id];
  return {
    id: map.id,
    name: map.name,
    theme: map.theme,
    description: map.description,
    sizeLabel: `${width} × ${depth} m`,
    difficulty: map.difficulty ?? meta.difficulty,
    recommendedPlayers: map.recommendedPlayers ?? meta.recommendedPlayers,
  };
});

export function isValidMapId(value: string): value is MapId {
  return Object.prototype.hasOwnProperty.call(MAP_REGISTRY, value);
}

export function getMapConfig(mapId: MapId): MapConfig {
  return MAP_REGISTRY[mapId];
}

export function getMapSummary(mapId: MapId): MapSummary {
  return MAP_SUMMARIES.find((s) => s.id === mapId) ?? MAP_SUMMARIES[0]!;
}
