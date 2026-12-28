import * as THREE from 'three';
import type { AssetFallbackId } from './assetManifest.js';

function addBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  color: number,
  roughness = 0.8,
  metalness = 0.08,
  emissive = 0x000000,
  emissiveIntensity = 0,
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addCyl(
  parent: THREE.Group,
  rt: number,
  rb: number,
  h: number,
  x: number,
  y: number,
  z: number,
  color: number,
  segments = 10,
  roughness = 0.65,
  metalness = 0.25,
  emissive = 0x000000,
  emissiveIntensity = 0,
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rt, rb, h, segments);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

/**
 * Builds recognizable multi-part procedural Three.js fallbacks for every registered asset ID.
 * Used automatically when a GLB file fails to load or is not packaged yet.
 */
export function buildProceduralFallback(
  fallbackId: AssetFallbackId,
  options?: { colorHex?: number; width?: number; height?: number; depth?: number },
): THREE.Group {
  const g = new THREE.Group();
  const baseColor = options?.colorHex ?? 0x6b5b4e;

  switch (fallbackId) {
    case 'door_wood': {
      const w = options?.width ?? 1.8;
      const h = options?.height ?? 2.35;
      const d = options?.depth ?? 0.14;
      addBox(g, w, h, d, 0, h * 0.5, 0, baseColor, 0.78, 0.05);
      // Recessed moldings + brass handle
      addBox(g, w * 0.72, h * 0.34, d + 0.03, 0, h * 0.72, 0, 0x4b3324, 0.85, 0.05);
      addBox(g, w * 0.72, h * 0.34, d + 0.03, 0, h * 0.28, 0, 0x4b3324, 0.85, 0.05);
      addBox(g, 0.14, 0.05, d + 0.12, w * 0.35, 1.02, 0, 0xd4b264, 0.32, 0.8);
      break;
    }
    case 'door_exit_metal': {
      const w = options?.width ?? 2.0;
      const h = options?.height ?? 2.45;
      const d = options?.depth ?? 0.18;
      addBox(g, w, h, d, 0, h * 0.5, 0, 0x3b5848, 0.52, 0.45);
      // Wired glass window + steel push bar
      addBox(g, 0.45, 0.55, d + 0.03, 0, h * 0.7, 0, 0x263236, 0.2, 0.6, 0x364f47, 0.25);
      addBox(g, w * 0.74, 0.08, d + 0.14, 0, 1.05, 0, 0xc7c9c5, 0.32, 0.85);
      break;
    }
    case 'hide_wardrobe': {
      const w = options?.width ?? 1.25;
      const h = options?.height ?? 2.2;
      const d = options?.depth ?? 0.95;
      // Carcass & crown molding
      addBox(g, w, h, d, 0, h * 0.5, 0, 0x4f3829, 0.82, 0.04);
      addBox(g, w + 0.12, 0.1, d + 0.08, 0, h + 0.04, 0, 0x3b281c, 0.85, 0.05);
      // Double doors with thin louvered peek gap on front (+Z)
      addBox(g, w * 0.44, h * 0.9, 0.06, -w * 0.25, h * 0.5, d * 0.5 + 0.02, 0x624633, 0.78);
      addBox(g, w * 0.44, h * 0.9, 0.06, w * 0.25, h * 0.5, d * 0.5 + 0.02, 0x624633, 0.78);
      addBox(g, 0.06, h * 0.88, 0.04, 0, h * 0.5, d * 0.5 - 0.01, 0x0b0908, 1.0);
      addBox(g, 0.04, 0.16, 0.08, -0.09, 1.08, d * 0.5 + 0.06, 0xcab068, 0.35, 0.8);
      addBox(g, 0.04, 0.16, 0.08, 0.09, 1.08, d * 0.5 + 0.06, 0xcab068, 0.35, 0.8);
      break;
    }
    case 'hide_under_bed': {
      const w = options?.width ?? 1.95;
      const d = options?.depth ?? 1.45;
      // 4 raised legs leaving visible crawlspace underneath (y < 0.48)
      const lx = w * 0.45;
      const lz = d * 0.42;
      addBox(g, 0.1, 0.52, 0.1, -lx, 0.26, -lz, 0x3d2a1e);
      addBox(g, 0.1, 0.52, 0.1, lx, 0.26, -lz, 0x3d2a1e);
      addBox(g, 0.1, 0.52, 0.1, -lx, 0.26, lz, 0x3d2a1e);
      addBox(g, 0.1, 0.52, 0.1, lx, 0.26, lz, 0x3d2a1e);
      // Dark underside shadow volume
      addBox(g, w * 0.86, 0.32, d * 0.78, 0, 0.16, 0, 0x0c0908, 1.0);
      // Slatted wood frame + mattress + blanket + pillows
      addBox(g, w, 0.12, d, 0, 0.52, 0, 0x563c2a);
      addBox(g, w * 0.94, 0.22, d * 0.92, 0, 0.68, 0, 0x8f887d, 0.95);
      addBox(g, w * 0.66, 0.06, d * 0.95, 0.28, 0.8, 0, 0x5a3e40, 0.96);
      addBox(g, 0.44, 0.14, d * 0.36, -w * 0.29, 0.84, -d * 0.2, 0xbab4a9, 0.96);
      addBox(g, 0.44, 0.14, d * 0.36, -w * 0.29, 0.84, d * 0.2, 0xbab4a9, 0.96);
      // Headboard
      addBox(g, 0.12, 1.28, d, -w * 0.48, 0.64, 0, 0x473021);
      break;
    }
    case 'hide_shower_curtain': {
      const w = options?.width ?? 1.85;
      const h = options?.height ?? 2.15;
      const d = options?.depth ?? 1.05;
      // Ceramic bathtub base
      addBox(g, w, 0.52, d, 0, 0.26, 0, 0x8e9996, 0.38, 0.06);
      addBox(g, w - 0.18, 0.12, d - 0.18, 0, 0.48, 0, 0x3a484a, 0.4);
      // Shower rod (chrome)
      const rod = addCyl(g, 0.025, 0.025, w, 0, h - 0.05, d * 0.46, 0xb5bdc0, 10, 0.25, 0.85);
      rod.rotation.z = Math.PI * 0.5;
      // Pleated curtain panels hanging along +Z edge with slight peek gap
      for (let i = -3; i <= 3; i += 1) {
        const px = i * (w * 0.13);
        const pz = d * 0.46 + (i % 2 === 0 ? 0.03 : -0.02);
        if (i === 0) continue; // narrow peek slit
        addBox(g, w * 0.125, h - 0.34, 0.04, px, 1.18, pz, 0x9aa9a6, 0.85);
      }
      // Back tiled surround accent
      addBox(g, w, h, 0.08, 0, h * 0.5, -d * 0.46, 0x566968, 0.32);
      break;
    }
    case 'hide_locker': {
      const w = options?.width ?? 1.0;
      const h = options?.height ?? 2.1;
      const d = options?.depth ?? 1.0;
      addBox(g, w, h, d, 0, h * 0.5, 0, 0x3d4d54, 0.5, 0.45);
      for (let i = 0; i < 4; i += 1) {
        addBox(g, w * 0.65, 0.05, 0.04, 0, 1.62 - i * 0.1, d * 0.5 + 0.015, 0x101417);
      }
      break;
    }
    case 'station_breaker': {
      addBox(g, 0.42, 1.15, 0.92, 0, 0, 0, 0x4b5c69, 0.52, 0.55);
      addBox(g, 0.08, 0.92, 0.72, -0.22, 0, 0, 0x35434f, 0.48, 0.6);
      // Warning stripe + switches + conduit pipes
      addBox(g, 0.04, 0.14, 0.46, -0.27, 0.32, 0, 0xd4a23a, 0.6);
      addCyl(g, 0.04, 0.04, 0.75, 0.04, 0.9, -0.25, 0x5e656b, 8, 0.4, 0.75);
      addCyl(g, 0.04, 0.04, 0.75, 0.04, 0.9, 0.25, 0x5e656b, 8, 0.4, 0.75);
      break;
    }
    case 'station_relay': {
      addBox(g, 0.85, 0.98, 0.38, 0, 0, 0, 0x585348, 0.58, 0.45);
      addBox(g, 0.52, 0.42, 0.05, 0, 0.14, 0.2, 0x1e282e, 0.35, 0.65);
      addBox(g, 0.09, 0.09, 0.06, -0.18, -0.22, 0.2, 0xe8a84a, 0.2, 0.2, 0xe8a84a, 0.8);
      addBox(g, 0.09, 0.09, 0.06, 0.0, -0.22, 0.2, 0x56c97f, 0.2, 0.2, 0x3ca364, 0.5);
      break;
    }
    case 'item_key': {
      addCyl(g, 0.12, 0.12, 0.05, -0.14, 0, 0, 0xe3b34c, 12, 0.28, 0.85, 0x8a641c, 0.35);
      addBox(g, 0.32, 0.05, 0.07, 0.08, 0, 0, 0xe3b34c, 0.28, 0.85, 0x8a641c, 0.35);
      addBox(g, 0.05, 0.05, 0.12, 0.18, 0, 0.05, 0xe3b34c, 0.28, 0.85);
      break;
    }
    case 'item_fuse': {
      const cap1 = addCyl(g, 0.09, 0.09, 0.1, 0, 0.18, 0, 0xc9cdd1, 12, 0.25, 0.9);
      const body = addCyl(g, 0.08, 0.08, 0.26, 0, 0, 0, 0x6ec3f5, 12, 0.18, 0.1, 0x3c91c9, 0.55);
      const cap2 = addCyl(g, 0.09, 0.09, 0.1, 0, -0.18, 0, 0xc9cdd1, 12, 0.25, 0.9);
      cap1.name = 'cap1';
      body.name = 'glass';
      cap2.name = 'cap2';
      break;
    }
    case 'item_battery': {
      addBox(g, 0.32, 0.28, 0.22, 0, 0, 0, 0x325e42, 0.45, 0.3, 0x267546, 0.25);
      addCyl(g, 0.04, 0.04, 0.08, -0.09, 0.17, 0, 0xc9cdd1, 8, 0.3, 0.85);
      addCyl(g, 0.04, 0.04, 0.08, 0.09, 0.17, 0, 0xbf4747, 0.3, 0.85);
      break;
    }
    case 'item_cell': {
      addCyl(g, 0.085, 0.085, 0.28, 0, 0, 0, 0xe8c754, 12, 0.32, 0.5, 0x8f741c, 0.4);
      addCyl(g, 0.04, 0.04, 0.05, 0, 0.16, 0, 0xd4d6d8, 10, 0.25, 0.9);
      break;
    }
    case 'item_noise_maker': {
      addCyl(g, 0.14, 0.16, 0.2, 0, 0, 0, 0xc95e3a, 12, 0.42, 0.3, 0x8a3016, 0.35);
      addCyl(g, 0.11, 0.11, 0.08, 0, 0.12, 0, 0xcad0d6, 12, 0.3, 0.85);
      break;
    }
    case 'bear_trap': {
      const ringGeo = new THREE.TorusGeometry(0.32, 0.045, 6, 16);
      const ringMat = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.45, metalness: 0.82 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.rotation.x = Math.PI * 0.5;
      ring.position.y = 0.045;
      g.add(ring);
      // Central crimson pressure pan
      addCyl(g, 0.12, 0.14, 0.05, 0, 0.035, 0, 0xa83838, 10, 0.55, 0.55);
      // Sawtooth jaws
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        addBox(g, 0.045, 0.1, 0.045, Math.cos(a) * 0.31, 0.1, Math.sin(a) * 0.31, 0x62666c, 0.38, 0.85);
      }
      break;
    }
    case 'prop_sofa': {
      addBox(g, 2.35, 0.34, 0.92, 0, 0.25, 0, 0x454e52, 0.96);
      addBox(g, 2.35, 0.62, 0.22, 0, 0.65, -0.36, 0x3d464a, 0.96);
      addBox(g, 0.22, 0.52, 0.92, -1.07, 0.46, 0, 0x3d464a, 0.96);
      addBox(g, 0.22, 0.52, 0.92, 1.07, 0.46, 0, 0x3d464a, 0.96);
      addBox(g, 0.94, 0.12, 0.72, -0.49, 0.46, 0.05, 0x525d62, 0.98);
      addBox(g, 0.94, 0.12, 0.72, 0.49, 0.46, 0.05, 0x525d62, 0.98);
      break;
    }
    case 'prop_armchair': {
      addBox(g, 0.92, 0.34, 0.88, 0, 0.25, 0, 0x5a3e38, 0.96);
      addBox(g, 0.92, 0.6, 0.2, 0, 0.66, -0.34, 0x4e3530, 0.96);
      addBox(g, 0.16, 0.5, 0.86, -0.38, 0.45, 0, 0x4e3530, 0.96);
      addBox(g, 0.16, 0.5, 0.86, 0.38, 0.45, 0, 0x4e3530, 0.96);
      break;
    }
    case 'prop_coffee_table': {
      addBox(g, 1.25, 0.08, 0.72, 0, 0.44, 0, 0x5b4331, 0.72);
      for (const sx of [-0.52, 0.52]) {
        for (const sz of [-0.28, 0.28]) {
          addBox(g, 0.07, 0.42, 0.07, sx, 0.21, sz, 0x3b2a1e, 0.8);
        }
      }
      break;
    }
    case 'prop_tv_stand': {
      addBox(g, 1.72, 0.52, 0.48, 0, 0.26, 0, 0x423328, 0.78);
      // Old CRT TV on top
      addBox(g, 0.78, 0.58, 0.48, 0, 0.82, 0, 0x26282c, 0.55, 0.2);
      addBox(g, 0.62, 0.42, 0.04, 0, 0.84, 0.24, 0x2c3c3e, 0.15, 0.3, 0x1b2d30, 0.45);
      break;
    }
    case 'prop_bookshelf': {
      addBox(g, 1.35, 2.02, 0.4, 0, 1.01, 0, 0x4c3728, 0.82);
      for (let i = 0; i < 4; i += 1) {
        addBox(g, 1.22, 0.05, 0.38, 0, 0.35 + i * 0.45, 0.02, 0x624835, 0.8);
        addBox(g, 0.26, 0.26, 0.24, -0.35 + (i % 2) * 0.35, 0.5 + i * 0.45, 0.04, 0x703931 + i * 0x0b120e, 0.92);
        addBox(g, 0.18, 0.24, 0.24, 0.25, 0.49 + i * 0.45, 0.04, 0x3b4d5a, 0.92);
      }
      break;
    }
    case 'prop_dining_table': {
      addBox(g, 1.95, 0.09, 1.05, 0, 0.76, 0, 0x5c422f, 0.72);
      for (const sx of [-0.84, 0.84]) {
        for (const sz of [-0.4, 0.4]) {
          addBox(g, 0.09, 0.74, 0.09, sx, 0.37, sz, 0x3d2b1f, 0.82);
        }
      }
      break;
    }
    case 'prop_chair': {
      addBox(g, 0.44, 0.05, 0.44, 0, 0.46, 0, 0x5e4432, 0.8);
      addBox(g, 0.44, 0.48, 0.05, 0, 0.72, -0.2, 0x4c3525, 0.8);
      for (const sx of [-0.18, 0.18]) {
        for (const sz of [-0.18, 0.18]) {
          addBox(g, 0.05, 0.46, 0.05, sx, 0.23, sz, 0x38271c, 0.85);
        }
      }
      break;
    }
    case 'prop_kitchen_counter': {
      addBox(g, 2.6, 0.88, 0.72, 0, 0.44, 0, 0x5c574d, 0.78);
      addBox(g, 2.68, 0.07, 0.78, 0, 0.91, 0.02, 0x7a766d, 0.45, 0.12);
      addBox(g, 0.62, 0.08, 0.48, 0.35, 0.93, 0, 0x626b70, 0.28, 0.85);
      break;
    }
    case 'prop_fridge': {
      addBox(g, 0.86, 1.92, 0.8, 0, 0.96, 0, 0x8b8e88, 0.36, 0.25);
      addBox(g, 0.88, 0.03, 0.82, 0, 1.24, 0.01, 0x3b3d3a, 0.7);
      addBox(g, 0.04, 0.32, 0.08, -0.32, 1.52, 0.44, 0xbfc4c2, 0.25, 0.9);
      addBox(g, 0.04, 0.42, 0.08, -0.32, 0.86, 0.44, 0xbfc4c2, 0.25, 0.9);
      break;
    }
    case 'prop_stove': {
      addBox(g, 0.88, 0.9, 0.76, 0, 0.45, 0, 0x505356, 0.45, 0.55);
      addBox(g, 0.72, 0.48, 0.04, 0, 0.36, 0.38, 0x1c1f22, 0.2, 0.4);
      for (const sx of [-0.22, 0.22]) {
        for (const sz of [-0.18, 0.18]) {
          addCyl(g, 0.1, 0.1, 0.04, sx, 0.92, sz, 0x1b1d1f, 10, 0.4, 0.8);
        }
      }
      break;
    }
    case 'prop_toilet': {
      addBox(g, 0.46, 0.46, 0.24, 0, 0.62, -0.22, 0x9aa3a0, 0.3, 0.08);
      addCyl(g, 0.22, 0.16, 0.42, 0, 0.21, 0.06, 0x9aa3a0, 10, 0.3, 0.08);
      addBox(g, 0.4, 0.05, 0.46, 0, 0.44, 0.06, 0xa8b0ad, 0.28, 0.05);
      break;
    }
    case 'prop_bath_vanity': {
      addBox(g, 1.15, 0.84, 0.54, 0, 0.42, 0, 0x5c5b55, 0.78);
      addBox(g, 1.2, 0.06, 0.58, 0, 0.86, 0, 0x99a3a0, 0.32, 0.1);
      addBox(g, 0.92, 0.78, 0.04, 0, 1.48, -0.24, 0x6c8085, 0.08, 0.9);
      break;
    }
    case 'prop_desk': {
      addBox(g, 1.55, 0.07, 0.74, 0, 0.76, 0, 0x5a422f, 0.76);
      addBox(g, 0.34, 0.72, 0.68, -0.58, 0.36, 0, 0x423123, 0.82);
      addBox(g, 0.07, 0.72, 0.68, 0.7, 0.36, 0, 0x423123, 0.82);
      break;
    }
    case 'prop_nightstand': {
      addBox(g, 0.52, 0.58, 0.46, 0, 0.29, 0, 0x563f2d, 0.8);
      addBox(g, 0.42, 0.16, 0.04, 0, 0.42, 0.24, 0x423023, 0.8);
      break;
    }
    case 'prop_bed_frame': {
      addBox(g, 2.0, 0.28, 1.5, 0, 0.18, 0, 0x4a3525, 0.85);
      addBox(g, 1.9, 0.22, 1.42, 0, 0.43, 0, 0x8b847a, 0.95);
      addBox(g, 1.35, 0.08, 1.46, 0.26, 0.56, 0, 0x3b4d5a, 0.96);
      addBox(g, 0.42, 0.14, 0.54, -0.62, 0.6, -0.32, 0xbcb7ae, 0.95);
      addBox(g, 0.42, 0.14, 0.54, -0.62, 0.6, 0.32, 0xbcb7ae, 0.95);
      addBox(g, 0.1, 1.05, 1.52, -0.96, 0.52, 0, 0x3d2a1c, 0.85);
      break;
    }
    case 'prop_floor_lamp': {
      addCyl(g, 0.18, 0.22, 0.05, 0, 0.025, 0, 0x3d3832, 12, 0.4, 0.7);
      addCyl(g, 0.025, 0.03, 1.62, 0, 0.82, 0, 0x474139, 8, 0.35, 0.8);
      addCyl(g, 0.16, 0.28, 0.34, 0, 1.62, 0, 0xd9b885, 14, 0.75, 0.05, 0xe8b572, 0.85);
      break;
    }
    case 'prop_radiator': {
      addBox(g, 1.05, 0.62, 0.16, 0, 0.36, 0, 0x626669, 0.55, 0.7);
      for (let i = -3; i <= 3; i += 1) {
        addBox(g, 0.08, 0.54, 0.2, i * 0.14, 0.36, 0, 0x4e5255, 0.5, 0.75);
      }
      break;
    }
    case 'prop_coat_rack': {
      addCyl(g, 0.2, 0.24, 0.06, 0, 0.03, 0, 0x3c2c20, 10);
      addCyl(g, 0.03, 0.04, 1.82, 0, 0.92, 0, 0x4f3928, 8);
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * Math.PI * 2;
        const peg = addCyl(g, 0.015, 0.02, 0.24, Math.cos(a) * 0.1, 1.66, Math.sin(a) * 0.1, 0xb59b5c, 6);
        peg.rotation.z = Math.cos(a) * 0.85;
        peg.rotation.x = Math.sin(a) * 0.85;
      }
      break;
    }
    case 'hide_pantry': {
      const w = options?.width ?? 1.25;
      const h = options?.height ?? 2.25;
      const d = options?.depth ?? 0.95;
      addBox(g, w, h, d, 0, h * 0.5, 0, 0x6e5942, 0.85);
      addBox(g, w + 0.1, 0.08, d + 0.08, 0, h + 0.04, 0, 0x4f3d2b, 0.85);
      // Cream louvered double doors with dark peek slit down center
      addBox(g, w * 0.43, h * 0.88, 0.06, -w * 0.25, h * 0.5, d * 0.5 + 0.02, 0x9b8c74, 0.8);
      addBox(g, w * 0.43, h * 0.88, 0.06, w * 0.25, h * 0.5, d * 0.5 + 0.02, 0x9b8c74, 0.8);
      addBox(g, 0.07, h * 0.86, 0.04, 0, h * 0.5, d * 0.5 - 0.01, 0x090807, 1.0);
      for (let i = 0; i < 4; i += 1) {
        addBox(g, w * 0.32, 0.04, 0.03, -w * 0.25, 1.55 - i * 0.12, d * 0.5 + 0.055, 0x4a3e31);
        addBox(g, w * 0.32, 0.04, 0.03, w * 0.25, 1.55 - i * 0.12, d * 0.5 + 0.055, 0x4a3e31);
      }
      break;
    }
    case 'hide_laundry': {
      const w = options?.width ?? 1.25;
      const h = options?.height ?? 2.05;
      const d = options?.depth ?? 0.95;
      // Utility shelf posts + upper shelf + slatted wicker hamper cavity
      for (const sx of [-w * 0.44, w * 0.44]) {
        for (const sz of [-d * 0.44, d * 0.44]) {
          addBox(g, 0.07, h, 0.07, sx, h * 0.5, sz, 0x565c61, 0.45, 0.65);
        }
      }
      addBox(g, w, 0.06, d, 0, 1.38, 0, 0x62676b, 0.5, 0.6);
      addBox(g, w, 0.06, d, 0, h - 0.03, 0, 0x62676b, 0.5, 0.6);
      // Hamper body & slatted front
      addBox(g, w * 0.88, 1.25, d * 0.86, 0, 0.625, 0, 0x45382c, 0.92);
      for (let i = 0; i < 5; i += 1) {
        addBox(g, w * 0.82, 0.07, 0.05, 0, 0.25 + i * 0.22, d * 0.46, 0x8f7a62, 0.88);
      }
      // Folded linen stack on top shelf
      addBox(g, 0.46, 0.16, 0.42, -0.22, 1.5, 0, 0x8d9aa1, 0.96);
      addBox(g, 0.42, 0.18, 0.38, 0.26, 1.51, 0, 0x70635d, 0.96);
      break;
    }
    case 'hide_garage_cabinet': {
      const w = options?.width ?? 1.3;
      const h = options?.height ?? 2.15;
      const d = options?.depth ?? 0.95;
      addBox(g, w, h, d, 0, h * 0.5, 0, 0x3b444b, 0.46, 0.72);
      addBox(g, w * 0.44, h * 0.9, 0.05, -w * 0.25, h * 0.5, d * 0.5 + 0.02, 0x4c5861, 0.44, 0.78);
      addBox(g, w * 0.44, h * 0.9, 0.05, w * 0.25, h * 0.5, d * 0.5 + 0.02, 0x4c5861, 0.44, 0.78);
      addBox(g, 0.06, h * 0.86, 0.04, 0, h * 0.5, d * 0.5 - 0.01, 0x0b0d0e, 1.0);
      for (let i = 0; i < 3; i += 1) {
        addBox(g, w * 0.28, 0.04, 0.04, -w * 0.25, 1.65 - i * 0.09, d * 0.5 + 0.05, 0x15191c);
        addBox(g, w * 0.28, 0.04, 0.04, w * 0.25, 1.65 - i * 0.09, d * 0.5 + 0.05, 0x15191c);
      }
      break;
    }
    case 'prop_washer': {
      addBox(g, 0.74, 0.9, 0.74, 0, 0.45, 0, 0xbec2c4, 0.4, 0.28);
      addBox(g, 0.74, 0.16, 0.1, 0, 0.82, 0.34, 0x9aa0a3, 0.45, 0.35);
      const ring = addCyl(g, 0.23, 0.23, 0.07, 0, 0.44, 0.36, 0x3b4247, 16, 0.3, 0.6);
      ring.rotation.x = Math.PI * 0.5;
      const glass = addCyl(g, 0.17, 0.17, 0.08, 0, 0.44, 0.37, 0x1c2529, 14, 0.15, 0.4);
      glass.rotation.x = Math.PI * 0.5;
      break;
    }
    case 'prop_dryer': {
      addBox(g, 0.74, 0.9, 0.74, 0, 0.45, 0, 0xc3c0b8, 0.44, 0.25);
      addBox(g, 0.74, 0.16, 0.1, 0, 0.82, 0.34, 0x9c988f, 0.48, 0.3);
      addBox(g, 0.44, 0.44, 0.06, 0, 0.44, 0.36, 0xa8a49c, 0.42, 0.3);
      addCyl(g, 0.05, 0.05, 0.04, 0.24, 0.82, 0.4, 0x3d3b37, 10).rotation.x = Math.PI * 0.5;
      break;
    }
    case 'prop_workbench': {
      addBox(g, 2.2, 0.08, 0.8, 0, 0.88, 0, 0x735235, 0.82);
      for (const sx of [-0.98, 0.98]) {
        for (const sz of [-0.32, 0.32]) {
          addBox(g, 0.08, 0.88, 0.08, sx, 0.44, sz, 0x3f4347, 0.5, 0.6);
        }
      }
      addBox(g, 2.0, 0.06, 0.66, 0, 0.28, 0, 0x5c422c, 0.85);
      // Pegboard backing + metal vise
      addBox(g, 2.15, 0.65, 0.06, 0, 1.24, -0.37, 0x4d4338, 0.88);
      addBox(g, 0.24, 0.14, 0.28, -0.78, 0.98, 0.22, 0x59656e, 0.4, 0.8);
      break;
    }
    case 'prop_storage_shelf': {
      for (const sx of [-0.74, 0.74]) {
        for (const sz of [-0.24, 0.24]) {
          addBox(g, 0.05, 1.95, 0.05, sx, 0.975, sz, 0x4c5257, 0.45, 0.7);
        }
      }
      for (const sy of [0.18, 0.72, 1.26, 1.8]) {
        addBox(g, 1.56, 0.04, 0.54, 0, sy, 0, 0x62696e, 0.5, 0.65);
      }
      addBox(g, 0.48, 0.32, 0.38, -0.38, 0.9, 0, 0x705840, 0.9);
      addBox(g, 0.42, 0.28, 0.36, 0.34, 1.42, 0, 0x4f6159, 0.8);
      addCyl(g, 0.1, 0.1, 0.26, 0.35, 0.33, 0, 0x914c38, 10, 0.5, 0.4);
      break;
    }
    case 'prop_car_sedan': {
      // Lower chassis
      addBox(g, 1.95, 0.56, 4.15, 0, 0.56, 0, 0x424d57, 0.42, 0.52);
      // Cabin & darkened glass
      addBox(g, 1.66, 0.52, 2.0, 0, 1.08, -0.18, 0x353f47, 0.38, 0.45);
      addBox(g, 1.7, 0.38, 1.8, 0, 1.06, -0.18, 0x161d22, 0.18, 0.65);
      // Wheels
      for (const wx of [-0.96, 0.96]) {
        for (const wz of [-1.25, 1.25]) {
          const wheel = addCyl(g, 0.34, 0.34, 0.24, wx, 0.34, wz, 0x1d1f21, 14, 0.88, 0.1);
          wheel.rotation.z = Math.PI * 0.5;
        }
      }
      // Headlights & taillights
      addBox(g, 0.32, 0.14, 0.06, -0.64, 0.62, 2.09, 0xcac6b8, 0.2, 0.2, 0x9e9268, 0.25);
      addBox(g, 0.32, 0.14, 0.06, 0.64, 0.62, 2.09, 0xcac6b8, 0.2, 0.2, 0x9e9268, 0.25);
      addBox(g, 0.34, 0.12, 0.06, -0.62, 0.62, -2.09, 0x732727, 0.35, 0.2);
      addBox(g, 0.34, 0.12, 0.06, 0.62, 0.62, -2.09, 0x732727, 0.35, 0.2);
      break;
    }
    case 'prop_porch_chair': {
      addBox(g, 0.62, 0.06, 0.56, 0, 0.44, 0, 0x624d3b, 0.88);
      addBox(g, 0.6, 0.66, 0.07, 0, 0.78, -0.26, 0x564232, 0.9);
      for (const sx of [-0.27, 0.27]) {
        addBox(g, 0.06, 0.44, 0.06, sx, 0.22, -0.24, 0x453528, 0.9);
        addBox(g, 0.06, 0.44, 0.06, sx, 0.22, 0.24, 0x453528, 0.9);
        addBox(g, 0.07, 0.05, 0.6, sx, 0.64, -0.02, 0x624d3b, 0.88);
        // Rocking rails
        addBox(g, 0.05, 0.05, 0.82, sx, 0.03, 0, 0x453528, 0.9);
      }
      break;
    }
    case 'prop_grandfather_clock': {
      addBox(g, 0.62, 2.2, 0.4, 0, 1.1, 0, 0x472f20, 0.72);
      addBox(g, 0.7, 0.16, 0.46, 0, 2.24, 0, 0x3b2619, 0.75);
      // Cream dial face
      const dial = addCyl(g, 0.22, 0.22, 0.04, 0, 1.82, 0.21, 0xd8cdb8, 16, 0.45, 0.1);
      dial.rotation.x = Math.PI * 0.5;
      // Glass pendulum window + brass pendulum
      addBox(g, 0.34, 0.96, 0.04, 0, 0.95, 0.19, 0x16120f, 0.3, 0.2);
      addCyl(g, 0.08, 0.08, 0.04, 0, 0.72, 0.22, 0xc9a653, 12, 0.28, 0.85).rotation.x = Math.PI * 0.5;
      addBox(g, 0.02, 0.48, 0.02, 0, 0.96, 0.22, 0xc9a653, 0.3, 0.85);
      break;
    }
    case 'prop_bathtub': {
      addBox(g, 1.78, 0.58, 0.88, 0, 0.29, 0, 0xbabfb9, 0.34, 0.08);
      addBox(g, 1.54, 0.12, 0.66, 0, 0.54, 0, 0x4c585a, 0.32, 0.12);
      addCyl(g, 0.035, 0.035, 0.24, -0.82, 0.68, 0, 0xb3b8ba, 8, 0.25, 0.88);
      break;
    }
    case 'hide_bush': {
      // Dense layered dark fern/pine cluster with recessed dark hiding cavity on +Z
      addBox(g, 1.65, 1.1, 1.45, 0, 0.55, -0.1, 0x1c3422, 0.96, 0.02);
      addBox(g, 1.35, 1.38, 1.15, 0, 0.69, -0.22, 0x224029, 0.96, 0.02);
      addBox(g, 0.92, 0.96, 0.25, -0.52, 0.48, 0.55, 0x1f3926, 0.96, 0.02);
      addBox(g, 0.92, 0.96, 0.25, 0.52, 0.48, 0.55, 0x25442d, 0.96, 0.02);
      addBox(g, 1.55, 0.34, 0.55, 0, 1.24, 0.25, 0x1a301f, 0.96, 0.02);
      addBox(g, 0.64, 0.84, 0.2, 0, 0.42, 0.38, 0x070d08, 1.0, 0);
      break;
    }
    case 'hide_hollow_log': {
      // Felled moss-draped hollow timber trunk lying horizontal, opening toward +Z
      const outer = addCyl(g, 0.72, 0.76, 2.25, 0, 0.68, 0, 0x453224, 10, 0.95, 0.03);
      outer.rotation.x = Math.PI * 0.5;
      const core = addCyl(g, 0.54, 0.54, 0.22, 0, 0.66, 1.06, 0x0b0806, 10, 1.0, 0);
      core.rotation.x = Math.PI * 0.5;
      // Moss patches along top bark
      addBox(g, 0.82, 0.14, 1.15, -0.08, 1.38, -0.15, 0x354d2b, 0.98, 0.02);
      addBox(g, 0.54, 0.12, 0.72, 0.22, 1.34, 0.55, 0x3d5932, 0.98, 0.02);
      break;
    }
    case 'hide_tent': {
      // Peaked olive canvas A-frame tent with open vertical entry slit on +Z
      addBox(g, 1.9, 0.08, 2.25, 0, 0.04, 0, 0x2a2f26, 0.96, 0.02);
      const leftWall = addBox(g, 1.32, 0.07, 2.25, -0.52, 0.82, 0, 0x47543c, 0.92, 0.02);
      leftWall.rotation.z = 0.94;
      const rightWall = addBox(g, 1.32, 0.07, 2.25, 0.52, 0.82, 0, 0x3f4b35, 0.92, 0.02);
      rightWall.rotation.z = -0.94;
      addBox(g, 1.72, 1.35, 0.08, 0, 0.68, -1.08, 0x38422f, 0.94, 0.02);
      addBox(g, 0.42, 1.08, 0.12, 0, 0.54, 1.06, 0x0a0d09, 1.0, 0);
      addBox(g, 0.52, 0.96, 0.08, -0.46, 0.48, 1.08, 0x4b5a40, 0.92, 0.02);
      addBox(g, 0.52, 0.96, 0.08, 0.46, 0.48, 1.08, 0x4b5a40, 0.92, 0.02);
      addCyl(g, 0.035, 0.035, 1.56, 0, 0.78, 1.12, 0x706251, 6, 0.7, 0.4);
      break;
    }
    case 'hide_dumpster': {
      // Weathered forest-green steel dumpster with ribbed sides and hinged lid
      addBox(g, 1.9, 1.28, 1.25, 0, 0.64, 0, 0x2f4438, 0.62, 0.48);
      addBox(g, 1.98, 0.12, 1.32, 0, 1.28, 0, 0x1b211e, 0.55, 0.25);
      addBox(g, 1.96, 0.1, 0.08, 0, 0.9, 0.63, 0x233329, 0.6, 0.5);
      addBox(g, 1.96, 0.1, 0.08, 0, 0.42, 0.63, 0x233329, 0.6, 0.5);
      addBox(g, 0.6, 0.12, 0.12, 0, 1.32, 0.58, 0x0b0e0c, 0.9, 0.1);
      break;
    }
    case 'prop_campfire': {
      // Stone fire ring + crossed charred logs + glowing ember bed
      for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        addBox(g, 0.36, 0.24, 0.28, Math.cos(a) * 0.72, 0.12, Math.sin(a) * 0.72, 0x565955, 0.94, 0.04);
      }
      addCyl(g, 0.52, 0.58, 0.08, 0, 0.04, 0, 0x241712, 10, 0.95, 0.02, 0xd4581e, 1.4);
      const l1 = addCyl(g, 0.09, 0.1, 1.05, 0, 0.18, 0, 0x2b2019, 6, 0.95, 0.02);
      l1.rotation.z = 1.25;
      const l2 = addCyl(g, 0.09, 0.1, 1.05, 0, 0.18, 0, 0x33261d, 6, 0.95, 0.02);
      l2.rotation.x = 1.2;
      addCyl(g, 0.08, 0.28, 0.48, 0, 0.32, 0, 0xff7a29, 6, 0.3, 0, 0xff621a, 2.2);
      break;
    }
    case 'prop_ruin_pillar': {
      addBox(g, 0.76, 0.28, 0.76, 0, 0.14, 0, 0x585c54, 0.95, 0.04);
      addCyl(g, 0.27, 0.31, 2.15, 0, 1.22, 0, 0x62665d, 8, 0.92, 0.04);
      addBox(g, 0.62, 0.22, 0.52, 0.04, 2.35, -0.04, 0x535a4b, 0.96, 0.04);
      break;
    }
    case 'prop_ruin_arch': {
      addBox(g, 0.68, 2.8, 0.68, -1.45, 1.4, 0, 0x5b6057, 0.94, 0.04);
      addBox(g, 0.68, 2.8, 0.68, 1.45, 1.4, 0, 0x5b6057, 0.94, 0.04);
      addBox(g, 3.7, 0.56, 0.72, 0, 3.02, 0, 0x4f564a, 0.95, 0.04);
      break;
    }
    case 'prop_rock_boulder': {
      addBox(g, 1.55, 0.98, 1.32, 0, 0.46, 0, 0x505652, 0.95, 0.05);
      addBox(g, 1.1, 0.56, 0.96, -0.18, 0.94, 0.08, 0x5d645f, 0.94, 0.05);
      addBox(g, 0.85, 0.38, 0.8, 0.44, 0.26, -0.22, 0x474d48, 0.96, 0.05);
      break;
    }
    case 'prop_wooden_sign': {
      addBox(g, 0.14, 1.85, 0.14, 0, 0.925, 0, 0x473527, 0.92, 0.03);
      addBox(g, 0.96, 0.26, 0.06, 0.16, 1.58, 0.06, 0x5e4735, 0.88, 0.03);
      addBox(g, 0.82, 0.24, 0.06, -0.14, 1.24, -0.06, 0x523e2e, 0.88, 0.03);
      break;
    }
    case 'prop_picnic_table': {
      addBox(g, 2.2, 0.08, 0.84, 0, 0.78, 0, 0x594230, 0.9, 0.03);
      addBox(g, 2.2, 0.07, 0.34, 0, 0.45, -0.68, 0x513b2b, 0.9, 0.03);
      addBox(g, 2.2, 0.07, 0.34, 0, 0.45, 0.68, 0x513b2b, 0.9, 0.03);
      addBox(g, 0.1, 0.76, 1.52, -0.78, 0.38, 0, 0x3d2e22, 0.92, 0.03);
      addBox(g, 0.1, 0.76, 1.52, 0.78, 0.38, 0, 0x3d2e22, 0.92, 0.03);
      break;
    }
    case 'prop_lantern_post': {
      addBox(g, 0.16, 2.6, 0.16, 0, 1.3, 0, 0x3b2c22, 0.94, 0.03);
      addBox(g, 0.62, 0.1, 0.1, 0.26, 2.48, 0, 0x3b2c22, 0.94, 0.03);
      addBox(g, 0.24, 0.3, 0.24, 0.52, 2.22, 0, 0xffe0a8, 0.25, 0.1, 0xe8a852, 1.8);
      addBox(g, 0.32, 0.06, 0.32, 0.52, 2.4, 0, 0x26292b, 0.55, 0.75);
      break;
    }
    case 'prop_dead_log': {
      const trunk = addCyl(g, 0.28, 0.32, 2.8, 0, 0.28, 0, 0x453325, 8, 0.96, 0.02);
      trunk.rotation.z = Math.PI * 0.5;
      addBox(g, 0.85, 0.08, 0.36, -0.35, 0.56, 0, 0x39522e, 0.98, 0.02);
      break;
    }
    case 'prop_crate_stack': {
      addBox(g, 0.92, 0.82, 0.92, 0, 0.41, 0, 0x624933, 0.9, 0.04);
      addBox(g, 0.72, 0.62, 0.72, 0.06, 1.13, -0.04, 0x543e2b, 0.9, 0.04);
      addBox(g, 0.62, 0.54, 0.62, 0.82, 0.27, 0.18, 0x4a3827, 0.92, 0.04);
      break;
    }
    case 'item_keycard': {
      // RFID corporate access card with mag stripe, gold chip, and lanyard slot
      addBox(g, 0.46, 0.04, 0.3, 0, 0, 0, 0xe8e4d8, 0.28, 0.15, 0x4a7ea8, 0.25);
      addBox(g, 0.44, 0.045, 0.07, 0, 0.005, -0.08, 0x262c34, 0.4, 0.2);
      addBox(g, 0.09, 0.048, 0.07, -0.11, 0.006, 0.04, 0xe2b84f, 0.25, 0.85, 0xa88228, 0.3);
      addBox(g, 0.08, 0.05, 0.025, 0, 0.005, 0.11, 0x101418, 0.8, 0.1);
      break;
    }
    case 'hide_desk': {
      // Commercial desk with pedestal drawers and dark recessed hiding cavity facing +Z
      addBox(g, 2.0, 0.08, 1.05, 0, 0.78, 0, 0x5a4c3e, 0.68, 0.08);
      addBox(g, 0.42, 0.74, 0.98, -0.78, 0.37, 0, 0x444c54, 0.58, 0.32);
      addBox(g, 0.42, 0.74, 0.98, 0.78, 0.37, 0, 0x444c54, 0.58, 0.32);
      addBox(g, 1.14, 0.74, 0.08, 0, 0.37, -0.45, 0x363d44, 0.65, 0.28);
      addBox(g, 1.08, 0.64, 0.55, 0, 0.32, 0.02, 0x0b0e10, 1.0, 0);
      addBox(g, 0.58, 0.38, 0.05, 0, 1.02, -0.25, 0x1c2228, 0.28, 0.5, 0x264b68, 0.35);
      break;
    }
    case 'hide_server_cage': {
      // Wire-mesh server rack cage bay with LED bars and open front recess (+Z)
      addBox(g, 1.5, 2.25, 1.2, 0, 1.125, -0.05, 0x1e242b, 0.55, 0.68);
      addBox(g, 1.22, 2.0, 0.25, 0, 1.04, 0.46, 0x090d11, 1.0, 0);
      addBox(g, 0.07, 2.15, 0.07, -0.68, 1.08, 0.58, 0x3e4852, 0.42, 0.8);
      addBox(g, 0.07, 2.15, 0.07, 0.68, 1.08, 0.58, 0x3e4852, 0.42, 0.8);
      addBox(g, 1.44, 0.1, 0.12, 0, 2.2, 0.56, 0x323b45, 0.42, 0.8);
      addBox(g, 0.06, 1.75, 0.06, -0.64, 1.15, 0.62, 0x246bff, 0.2, 0.2, 0x246bff, 1.6);
      addBox(g, 0.06, 1.75, 0.06, 0.64, 1.15, 0.62, 0x22c872, 0.2, 0.2, 0x22c872, 1.2);
      break;
    }
    case 'hide_copier_cabinet': {
      // Tall print-room metal supply cabinet with double doors & central gap
      addBox(g, 1.4, 2.15, 0.95, 0, 1.075, 0, 0x525b63, 0.52, 0.55);
      addBox(g, 0.62, 1.98, 0.06, -0.34, 1.08, 0.49, 0x5e6770, 0.48, 0.58);
      addBox(g, 0.62, 1.98, 0.06, 0.34, 1.08, 0.49, 0x5e6770, 0.48, 0.58);
      addBox(g, 0.07, 1.9, 0.05, 0, 1.08, 0.46, 0x0c0e10, 1.0, 0);
      addBox(g, 0.04, 0.18, 0.06, -0.09, 1.08, 0.53, 0xc8ccd0, 0.25, 0.9);
      addBox(g, 0.04, 0.18, 0.06, 0.09, 1.08, 0.53, 0xc8ccd0, 0.25, 0.9);
      break;
    }
    case 'hide_restroom_stall': {
      // Restroom partition stall with raised bottom gap & recessed privacy door
      addBox(g, 1.35, 1.85, 1.3, 0, 1.18, -0.05, 0x6c757b, 0.52, 0.28);
      addBox(g, 1.08, 1.65, 0.2, 0, 1.1, 0.52, 0x0e1113, 1.0, 0);
      addBox(g, 0.46, 1.68, 0.05, -0.4, 1.1, 0.64, 0x7c868d, 0.48, 0.3);
      addBox(g, 0.46, 1.68, 0.05, 0.4, 1.1, 0.64, 0x7c868d, 0.48, 0.3);
      addBox(g, 0.08, 0.12, 0.08, 0.14, 1.06, 0.68, 0xc6ccd0, 0.22, 0.92);
      break;
    }
    case 'prop_office_chair': {
      addCyl(g, 0.04, 0.04, 0.42, 0, 0.24, 0, 0x2d3238, 6, 0.4, 0.78);
      addBox(g, 0.52, 0.07, 0.52, 0, 0.46, 0, 0x252b31, 0.85, 0.05);
      addBox(g, 0.48, 0.56, 0.07, 0, 0.78, -0.22, 0x283038, 0.82, 0.05);
      addBox(g, 0.56, 0.05, 0.08, 0, 0.04, 0, 0x2a2f35, 0.45, 0.7);
      addBox(g, 0.08, 0.05, 0.56, 0, 0.04, 0, 0x2a2f35, 0.45, 0.7);
      break;
    }
    case 'prop_monitor_setup': {
      addBox(g, 0.22, 0.03, 0.18, 0, 0.015, -0.05, 0x22262b, 0.4, 0.6);
      addBox(g, 0.06, 0.2, 0.05, 0, 0.12, -0.08, 0x22262b, 0.4, 0.6);
      addBox(g, 0.62, 0.36, 0.04, 0, 0.34, -0.06, 0x1b1f24, 0.32, 0.5, 0x2a4f70, 0.32);
      addBox(g, 0.46, 0.025, 0.16, 0, 0.015, 0.16, 0x333940, 0.65, 0.2);
      break;
    }
    case 'prop_server_rack': {
      addBox(g, 0.92, 2.25, 1.05, 0, 1.125, 0, 0x1c2128, 0.48, 0.72);
      addBox(g, 0.78, 1.98, 0.04, 0, 1.12, 0.53, 0x101419, 0.4, 0.6);
      addBox(g, 0.68, 0.06, 0.05, 0, 1.85, 0.54, 0x2680ff, 0.2, 0.1, 0x2680ff, 1.8);
      addBox(g, 0.68, 0.05, 0.05, 0, 1.52, 0.54, 0x32d67c, 0.2, 0.1, 0x32d67c, 1.4);
      addBox(g, 0.68, 0.05, 0.05, 0, 1.18, 0.54, 0xe84a3d, 0.2, 0.1, 0xe84a3d, 1.3);
      addBox(g, 0.68, 0.06, 0.05, 0, 0.84, 0.54, 0x2680ff, 0.2, 0.1, 0x2680ff, 1.5);
      break;
    }
    case 'prop_copier_machine': {
      addBox(g, 1.05, 1.02, 0.82, 0, 0.51, 0, 0xbec4c8, 0.48, 0.18);
      addBox(g, 0.96, 0.16, 0.74, 0, 1.09, -0.02, 0x383f46, 0.42, 0.3);
      addBox(g, 0.28, 0.08, 0.14, 0.28, 1.06, 0.36, 0x2b363d, 0.3, 0.2, 0x4fd180, 0.6);
      addBox(g, 0.64, 0.18, 0.04, -0.1, 0.48, 0.42, 0x8e969c, 0.5, 0.2);
      addBox(g, 0.64, 0.18, 0.04, -0.1, 0.24, 0.42, 0x8e969c, 0.5, 0.2);
      break;
    }
    case 'prop_vending_machine': {
      addBox(g, 1.05, 2.05, 0.82, 0, 1.025, 0, 0x33404e, 0.48, 0.35);
      addBox(g, 0.62, 1.18, 0.05, -0.14, 1.24, 0.42, 0x213240, 0.25, 0.4, 0x628ba8, 0.42);
      addBox(g, 0.22, 0.52, 0.05, 0.32, 1.22, 0.42, 0x1a2026, 0.35, 0.5);
      addBox(g, 0.72, 0.26, 0.06, -0.08, 0.32, 0.42, 0x14181c, 0.65, 0.3);
      break;
    }
    case 'prop_conference_table': {
      addBox(g, 3.8, 0.1, 1.55, 0, 0.78, 0, 0x4b382a, 0.45, 0.08);
      addBox(g, 0.28, 0.74, 0.9, -1.25, 0.37, 0, 0x2d3238, 0.5, 0.65);
      addBox(g, 0.28, 0.74, 0.9, 1.25, 0.37, 0, 0x2d3238, 0.5, 0.65);
      break;
    }
    case 'prop_water_cooler': {
      addBox(g, 0.36, 0.98, 0.38, 0, 0.49, 0, 0xd4d9dc, 0.42, 0.12);
      addCyl(g, 0.16, 0.16, 0.44, 0, 1.2, 0, 0x7cb8d8, 10, 0.18, 0.08, 0x3b6e8f, 0.22);
      break;
    }
    case 'blockout':
    default: {
      addBox(
        g,
        options?.width ?? 1,
        options?.height ?? 1,
        options?.depth ?? 1,
        0,
        (options?.height ?? 1) * 0.5,
        0,
        baseColor,
      );
      break;
    }
  }

  return g;
}
