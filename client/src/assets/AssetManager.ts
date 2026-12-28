import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { type GLTF, GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type {
  AssetFallbackId,
  AssetManifest,
  AssetManifestEntry,
} from './assetManifest.js';
import { buildProceduralFallback } from './proceduralFallbacks.js';

export interface LoadedAssetRecord {
  entry: AssetManifestEntry;
  gltf: GLTF | null;
  failed: boolean;
}

export interface InstantiatedAsset {
  group: THREE.Group;
  animations: THREE.AnimationClip[];
  usedFallback: boolean;
}

/**
 * Loads and caches GLTF/GLB assets (with DRACO + Meshopt compression support)
 * defined in /assets/manifest.json. Missing or corrupt files gracefully fall back
 * to registered procedural Three.js builders with a clear warning.
 */
export class AssetManager {
  private readonly gltfLoader: GLTFLoader;
  private readonly dracoLoader: DRACOLoader;
  private readonly cache = new Map<string, LoadedAssetRecord>();
  private manifest: AssetManifest | null = null;
  private manifestPromise: Promise<AssetManifest> | null = null;
  private preloadPromise: Promise<void> | null = null;

  constructor() {
    this.gltfLoader = new GLTFLoader();
    this.dracoLoader = new DRACOLoader();
    this.dracoLoader.setDecoderPath('/assets/draco/');
    this.gltfLoader.setDRACOLoader(this.dracoLoader);
    this.gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  }

  async loadManifest(): Promise<AssetManifest> {
    if (this.manifest) return this.manifest;
    if (this.manifestPromise) return this.manifestPromise;

    this.manifestPromise = fetch('/assets/manifest.json')
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`manifest.json returned HTTP ${res.status}`);
        }
        const parsed = (await res.json()) as AssetManifest;
        if (parsed.dracoDecoderPath) {
          this.dracoLoader.setDecoderPath(parsed.dracoDecoderPath);
        }
        this.manifest = parsed;
        return parsed;
      })
      .catch((err: unknown) => {
        console.warn('[AssetManager] Failed to load manifest.json; using procedural fallbacks.', err);
        const empty: AssetManifest = { version: 1, dracoDecoderPath: '/assets/draco/', assets: [] };
        this.manifest = empty;
        return empty;
      });

    return this.manifestPromise;
  }

  async preload(
    onProgress?: (loaded: number, total: number, currentId: string) => void,
    filterIds?: ReadonlySet<string>,
  ): Promise<void> {
    if (!filterIds && this.preloadPromise) {
      return this.preloadPromise;
    }

    const run = async (): Promise<void> => {
      const manifest = await this.loadManifest();
      const entries = manifest.assets.filter(
        (entry) => entry.type === 'model' && (!filterIds || filterIds.has(entry.id)),
      );
      const total = Math.max(1, entries.length);
      let completed = 0;

      for (const entry of entries) {
        if (this.cache.has(entry.id)) {
          completed += 1;
          onProgress?.(completed, total, entry.id);
          continue;
        }

        // Skip network fetch for explicitly unbundled procedural rigs so console stays clean.
        if (!entry.packaged) {
          this.cache.set(entry.id, { entry, gltf: null, failed: false });
          completed += 1;
          onProgress?.(completed, total, entry.id);
          continue;
        }

        try {
          const gltf = await this.loadGltf(entry.url);
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.frustumCulled = true;
              obj.geometry.computeBoundingSphere();
            }
          });
          this.cache.set(entry.id, { entry, gltf, failed: false });
        } catch (err: unknown) {
          console.warn(
            `[AssetManager] Failed to load "${entry.id}" from ${entry.url}; falling back to "${entry.fallbackId}".`,
            err,
          );
          this.cache.set(entry.id, { entry, gltf: null, failed: true });
        }

        completed += 1;
        onProgress?.(completed, total, entry.id);
      }
    };

    const p = run();
    if (!filterIds) {
      this.preloadPromise = p;
    }
    return p;
  }

  private loadGltf(url: string): Promise<GLTF> {
    return new Promise((resolve, reject) => {
      this.gltfLoader.load(
        url,
        (gltf) => resolve(gltf),
        undefined,
        (err) => reject(err),
      );
    });
  }

  getManifest(): AssetManifest | null {
    return this.manifest;
  }

  hasLoaded(id: string): boolean {
    const rec = this.cache.get(id);
    return Boolean(rec?.gltf);
  }

  instantiate(
    id: string,
    fallbackIdOverride?: AssetFallbackId,
    fallbackOptions?: { colorHex?: number; width?: number; height?: number; depth?: number },
  ): InstantiatedAsset {
    const rec = this.cache.get(id);
    if (rec?.gltf) {
      let hasSkinned = false;
      rec.gltf.scene.traverse((node) => {
        if (node instanceof THREE.SkinnedMesh) hasSkinned = true;
      });
      const cloned = hasSkinned
        ? SkeletonUtils.clone(rec.gltf.scene)
        : rec.gltf.scene.clone(true);
      const wrap = new THREE.Group();
      const s = rec.entry.scale || 1;
      cloned.scale.setScalar(s);
      cloned.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.frustumCulled = true;
        }
      });
      wrap.add(cloned);
      return {
        group: wrap,
        animations: rec.gltf.animations,
        usedFallback: false,
      };
    }

    const fbId = fallbackIdOverride ?? rec?.entry.fallbackId ?? 'blockout';
    if (!rec) {
      console.warn(`[AssetManager] Unknown asset id "${id}"; using fallback "${fbId}".`);
    }
    return {
      group: buildProceduralFallback(fbId, fallbackOptions),
      animations: [],
      usedFallback: true,
    };
  }

  disposeUnused(keepIds: ReadonlySet<string>): void {
    for (const [id, rec] of this.cache.entries()) {
      if (keepIds.has(id)) continue;
      if (rec.gltf) {
        rec.gltf.scene.traverse((node) => {
          if (node instanceof THREE.Mesh) {
            node.geometry.dispose();
            const mats = Array.isArray(node.material) ? node.material : [node.material];
            for (const m of mats) {
              const std = m as THREE.MeshStandardMaterial;
              std.map?.dispose();
              std.roughnessMap?.dispose();
              std.bumpMap?.dispose();
              std.normalMap?.dispose();
              m.dispose();
            }
          }
        });
      }
      this.cache.delete(id);
    }
  }

  dispose(): void {
    for (const rec of this.cache.values()) {
      if (!rec.gltf) continue;
      rec.gltf.scene.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.geometry.dispose();
          if (Array.isArray(node.material)) {
            for (const m of node.material) m.dispose();
          } else {
            node.material.dispose();
          }
        }
      });
    }
    this.cache.clear();
    this.dracoLoader.dispose();
  }
}

export const sharedAssetManager = new AssetManager();
