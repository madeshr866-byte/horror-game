import type { MapConfig } from '@escape/shared';
import * as THREE from 'three';
import type { BuiltMap, LightHandle } from './types.js';

export interface DisposableBucket {
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
  lights: LightHandle[];
}

export function createDisposableBucket(): DisposableBucket {
  return {
    geometries: [],
    materials: [],
    lights: [],
  };
}

export function applyMapEnvironment(
  config: MapConfig,
  scene: THREE.Scene,
  group: THREE.Group,
  bucket?: DisposableBucket,
): void {
  scene.background = new THREE.Color(config.lighting.backgroundHex);

  if (config.fog.type === 'exponential') {
    scene.fog = new THREE.FogExp2(config.fog.colorHex, config.fog.density ?? 0.03);
  } else {
    scene.fog = new THREE.Fog(
      config.fog.colorHex,
      config.fog.near ?? 10,
      config.fog.far ?? 35,
    );
  }

  const ambient = new THREE.AmbientLight(
    config.lighting.ambientHex,
    config.lighting.ambientIntensity,
  );
  group.add(ambient);
  bucket?.lights.push({
    light: ambient,
    baseIntensity: config.lighting.ambientIntensity,
    position: { x: 0, y: 0, z: 0 },
    isPoint: false,
  });

  const hemi = new THREE.HemisphereLight(
    config.lighting.hemiSkyHex,
    config.lighting.hemiGroundHex,
    config.lighting.hemiIntensity,
  );
  group.add(hemi);
  bucket?.lights.push({
    light: hemi,
    baseIntensity: config.lighting.hemiIntensity,
    position: { x: 0, y: 0, z: 0 },
    isPoint: false,
  });

  const dir = new THREE.DirectionalLight(
    config.lighting.dirHex,
    config.lighting.dirIntensity,
  );
  dir.position.set(
    config.lighting.dirPosition.x,
    config.lighting.dirPosition.y,
    config.lighting.dirPosition.z,
  );
  group.add(dir);
  bucket?.lights.push({
    light: dir,
    baseIntensity: config.lighting.dirIntensity,
    position: { ...config.lighting.dirPosition },
    isPoint: false,
  });

  for (const lightCfg of config.lighting.accentLights) {
    const point = new THREE.PointLight(
      lightCfg.colorHex,
      lightCfg.intensity,
      lightCfg.distance,
    );
    point.position.set(lightCfg.position.x, lightCfg.position.y, lightCfg.position.z);
    group.add(point);
    bucket?.lights.push({
      id: lightCfg.id,
      light: point,
      baseIntensity: lightCfg.intensity,
      position: { ...lightCfg.position },
      isPoint: true,
    });
  }
}

export function buildBlockoutPlanes(
  config: MapConfig,
  group: THREE.Group,
  bucket: DisposableBucket,
): void {
  for (const planeCfg of config.planes) {
    const geometry = new THREE.PlaneGeometry(planeCfg.sizeX, planeCfg.sizeZ);
    const material = new THREE.MeshStandardMaterial({
      color: planeCfg.colorHex,
      roughness: planeCfg.roughness ?? 0.92,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(planeCfg.position.x, planeCfg.position.y, planeCfg.position.z);
    mesh.rotation.x = -Math.PI * 0.5 + (planeCfg.rotationX ?? 0);
    mesh.name = planeCfg.id;

    group.add(mesh);
    bucket.geometries.push(geometry);
    bucket.materials.push(material);
  }
}

export function buildBlockoutBoxes(
  config: MapConfig,
  group: THREE.Group,
  bucket: DisposableBucket,
): void {
  for (const boxCfg of config.boxes) {
    const geometry = new THREE.BoxGeometry(boxCfg.size.x, boxCfg.size.y, boxCfg.size.z);
    const material = new THREE.MeshStandardMaterial({
      color: boxCfg.colorHex,
      roughness: boxCfg.roughness ?? 0.88,
      metalness: boxCfg.tag === 'pillar' ? 0.12 : 0.04,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(boxCfg.position.x, boxCfg.position.y, boxCfg.position.z);
    mesh.name = boxCfg.id;

    group.add(mesh);
    bucket.geometries.push(geometry);
    bucket.materials.push(material);
  }
}

export function finalizeBuiltMap(
  group: THREE.Group,
  bucket: DisposableBucket,
): BuiltMap {
  return {
    group,
    lights: bucket.lights,
    dispose: () => {
      for (const geo of bucket.geometries) {
        geo.dispose();
      }
      for (const mat of bucket.materials) {
        mat.dispose();
      }
    },
  };
}
