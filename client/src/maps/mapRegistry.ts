import { type MapId, getMapConfig } from '@escape/shared';
import type * as THREE from 'three';
import type { BuiltMap } from './types.js';

/**
 * Dynamically imports only the requested map builder so Vite code-splits each map into its own chunk.
 */
export async function buildMapSceneAsync(mapId: MapId, scene: THREE.Scene): Promise<BuiltMap> {
  const config = getMapConfig(mapId);
  switch (mapId) {
    case 'apartment': {
      const { buildApartmentMap } = await import('./builders/apartmentBuilder.js');
      return buildApartmentMap(config, scene);
    }
    case 'house': {
      const { buildHouseMap } = await import('./builders/houseBuilder.js');
      return buildHouseMap(config, scene);
    }
    case 'forest': {
      const { buildForestMap } = await import('./builders/forestBuilder.js');
      return buildForestMap(config, scene);
    }
    case 'office': {
      const { buildOfficeMap } = await import('./builders/officeBuilder.js');
      return buildOfficeMap(config, scene);
    }
  }
}
