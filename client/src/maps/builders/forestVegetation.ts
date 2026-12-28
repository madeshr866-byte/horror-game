import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function paintGeometry(geo: THREE.BufferGeometry, colorHex: number): THREE.BufferGeometry {
  const nonIndexed = geo.index ? geo.toNonIndexed() : geo.clone();
  if (geo !== nonIndexed) geo.dispose();
  const count = nonIndexed.attributes.position!.count;
  const color = new THREE.Color(colorHex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  nonIndexed.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  nonIndexed.deleteAttribute('uv');
  return nonIndexed;
}

function makePineGeo(lod: 0 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (lod === 0) {
    const trunk = new THREE.CylinderGeometry(0.2, 0.28, 3.0, 6);
    trunk.translate(0, 1.5, 0);
    parts.push(paintGeometry(trunk, 0x3b2c20));

    const t1 = new THREE.ConeGeometry(2.0, 2.8, 7);
    t1.translate(0, 3.4, 0);
    parts.push(paintGeometry(t1, 0x1a3022));

    const t2 = new THREE.ConeGeometry(1.55, 2.6, 7);
    t2.translate(0, 5.0, 0);
    parts.push(paintGeometry(t2, 0x203828));

    const t3 = new THREE.ConeGeometry(1.0, 2.1, 6);
    t3.translate(0, 6.4, 0);
    parts.push(paintGeometry(t3, 0x25402e));
  } else {
    const trunk = new THREE.CylinderGeometry(0.22, 0.28, 2.2, 4);
    trunk.translate(0, 1.1, 0);
    parts.push(paintGeometry(trunk, 0x37281d));

    const cone = new THREE.ConeGeometry(1.85, 5.4, 5);
    cone.translate(0, 4.4, 0);
    parts.push(paintGeometry(cone, 0x182d20));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to merge pine tree geometry');
  merged.computeBoundingSphere();
  return merged;
}

function makeBareTreeGeo(lod: 0 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (lod === 0) {
    const trunk = new THREE.CylinderGeometry(0.14, 0.28, 5.8, 6);
    trunk.translate(0, 2.9, 0);
    parts.push(paintGeometry(trunk, 0x3a3029));

    const b1 = new THREE.CylinderGeometry(0.05, 0.11, 2.2, 4);
    b1.rotateZ(0.85);
    b1.translate(-0.75, 4.2, 0.1);
    parts.push(paintGeometry(b1, 0x332a24));

    const b2 = new THREE.CylinderGeometry(0.05, 0.11, 2.0, 4);
    b2.rotateZ(-0.78);
    b2.translate(0.7, 4.7, -0.15);
    parts.push(paintGeometry(b2, 0x332a24));

    const b3 = new THREE.CylinderGeometry(0.04, 0.09, 1.6, 4);
    b3.rotateX(0.72);
    b3.translate(0.05, 5.1, 0.55);
    parts.push(paintGeometry(b3, 0x2f2620));
  } else {
    const trunk = new THREE.CylinderGeometry(0.1, 0.28, 5.8, 4);
    trunk.translate(0, 2.9, 0);
    parts.push(paintGeometry(trunk, 0x332922));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to merge bare tree geometry');
  merged.computeBoundingSphere();
  return merged;
}

function makeBushGeo(lod: 0 | 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  if (lod === 0) {
    const c = new THREE.DodecahedronGeometry(0.88, 0);
    c.scale(1.1, 0.85, 1.0);
    c.translate(0, 0.65, 0);
    parts.push(paintGeometry(c, 0x1e3625));

    const l = new THREE.DodecahedronGeometry(0.68, 0);
    l.scale(1.0, 0.78, 1.0);
    l.translate(-0.52, 0.5, 0.22);
    parts.push(paintGeometry(l, 0x24422c));

    const r = new THREE.DodecahedronGeometry(0.64, 0);
    r.scale(1.0, 0.75, 1.0);
    r.translate(0.48, 0.48, -0.2);
    parts.push(paintGeometry(r, 0x1a3020));
  } else {
    const m = new THREE.BoxGeometry(1.55, 1.15, 1.55);
    m.translate(0, 0.58, 0);
    parts.push(paintGeometry(m, 0x1c3422));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to merge bush geometry');
  merged.computeBoundingSphere();
  return merged;
}

export interface WindSwayMaterialBundle {
  foliageMat: THREE.MeshStandardMaterial;
  uniforms: { uTime: { value: number } };
}

export function createWindSwayMaterial(): WindSwayMaterialBundle {
  const uniforms = { uTime: { value: 0 } };
  const foliageMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
  });

  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uTime;`,
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float swayHeight = max(0.0, transformed.y - 0.8);
      if (swayHeight > 0.0) {
        float phase = 0.0;
        #ifdef USE_INSTANCING
          phase = instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.27;
        #endif
        float sway = sin(uTime * 1.45 + phase) * 0.032 * swayHeight;
        transformed.x += sway;
        transformed.z += cos(uTime * 1.1 + phase * 1.3) * 0.02 * swayHeight;
      }`,
    );
  };

  return { foliageMat, uniforms };
}

export interface ForestVegetationGeometries {
  pineLod0: THREE.BufferGeometry;
  pineLod1: THREE.BufferGeometry;
  bareLod0: THREE.BufferGeometry;
  bareLod1: THREE.BufferGeometry;
  bushLod0: THREE.BufferGeometry;
  bushLod1: THREE.BufferGeometry;
  all: THREE.BufferGeometry[];
}

export function createForestVegetationGeometries(): ForestVegetationGeometries {
  const pineLod0 = makePineGeo(0);
  const pineLod1 = makePineGeo(1);
  const bareLod0 = makeBareTreeGeo(0);
  const bareLod1 = makeBareTreeGeo(1);
  const bushLod0 = makeBushGeo(0);
  const bushLod1 = makeBushGeo(1);
  return {
    pineLod0,
    pineLod1,
    bareLod0,
    bareLod1,
    bushLod0,
    bushLod1,
    all: [pineLod0, pineLod1, bareLod0, bareLod1, bushLod0, bushLod1],
  };
}
