import {
  GRANNY_AI_CONFIG,
  type MapConfig,
  type MapId,
  NOISE_VISUAL_TTL_MS,
  cellToWorld,
  getMapConfig,
  getMapNavGrid,
} from '@escape/shared';
import * as THREE from 'three';
import type { ClientGameState } from '../net/colyseusClient.js';

const AI_CONE_COLORS: Readonly<Record<string, number>> = {
  patrol: 0xc7b96b,
  investigate: 0xe69c4c,
  search: 0xe0823d,
  chase: 0xe63c3c,
};

const NOISE_SOURCE_COLORS: Readonly<Record<string, number>> = {
  walk: 0x7da8c4,
  sprint: 0xe8a346,
  drop_item: 0xe64545,
  door_toggle: 0x8cc98c,
  door_slam: 0xf06543,
};

function parseDebugPath(rawJson: string): Array<[number, number]> {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) return [];
    const points: Array<[number, number]> = [];
    for (const entry of parsed) {
      if (
        Array.isArray(entry) &&
        typeof entry[0] === 'number' &&
        typeof entry[1] === 'number'
      ) {
        points.push([entry[0], entry[1]]);
      }
    }
    return points;
  } catch {
    return [];
  }
}

function makeDebugTagSprite(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(10, 12, 14, 0.85)';
    ctx.beginPath();
    ctx.roundRect(6, 6, 308, 44, 6);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = '600 18px JetBrains Mono, ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f2ede4';
    ctx.fillText(text, 160, 29, 290);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(1.85, 0.34, 1);
  return sprite;
}

export interface DebugOverlayStats {
  gridCols: number;
  gridRows: number;
  blockedCells: number;
  pathNodes: number;
  activeNoises: number;
}

/**
 * Extended F3 Debug visualization:
 * - Instanced nav grid (walkable vs blocked cells)
 * - Current Granny A* smoothed path
 * - Granny's view cone fan sector
 * - Active noise event radius rings
 * - 3D labels for door IDs/states, hiding spot occupancy, and item slots
 */
export class DebugOverlay {
  readonly group = new THREE.Group();
  private readonly map: MapConfig;
  private visible = false;

  private readonly walkableMesh: THREE.InstancedMesh;
  private readonly blockedMesh: THREE.InstancedMesh;
  private readonly cellGeo: THREE.PlaneGeometry;
  private readonly walkableMat: THREE.MeshBasicMaterial;
  private readonly blockedMat: THREE.MeshBasicMaterial;

  private readonly pathLine: THREE.Line;
  private readonly pathGeo: THREE.BufferGeometry;
  private readonly pathMat: THREE.LineBasicMaterial;
  private readonly pathDotsGroup = new THREE.Group();
  private readonly dotGeo: THREE.SphereGeometry;
  private readonly dotMat: THREE.MeshBasicMaterial;

  private readonly coneMesh: THREE.Mesh;
  private readonly coneGeo: THREE.BufferGeometry;
  private readonly coneMat: THREE.MeshBasicMaterial;

  private readonly noiseGroup = new THREE.Group();
  private readonly ringGeo: THREE.RingGeometry;
  private readonly noiseRings: Array<{
    mesh: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
  }> = [];

  private readonly tagGroup = new THREE.Group();
  private readonly tags = new Map<string, { text: string; sprite: THREE.Sprite }>();

  private readonly colliderGroup = new THREE.Group();
  private readonly colliderGeos: THREE.BufferGeometry[] = [];
  private readonly colliderLineMat = new THREE.LineBasicMaterial({
    color: 0x3ec5ff,
    transparent: true,
    opacity: 0.72,
  });
  private readonly doorColliderLines = new Map<string, THREE.LineSegments>();

  private lastPathJson = '';
  private stats: DebugOverlayStats;

  constructor(mapId: MapId) {
    this.map = getMapConfig(mapId);
    this.group.visible = false;

    for (const box of this.map.boxes) {
      if (!box.collidable) continue;
      const boxGeo = new THREE.BoxGeometry(box.size.x, box.size.y, box.size.z);
      const edges = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const lines = new THREE.LineSegments(edges, this.colliderLineMat);
      lines.position.set(box.position.x, box.position.y, box.position.z);
      this.colliderGroup.add(lines);
      this.colliderGeos.push(edges);
    }
    for (const door of this.map.doors) {
      const boxGeo = new THREE.BoxGeometry(door.size.x, door.size.y, door.size.z);
      const edges = new THREE.EdgesGeometry(boxGeo);
      boxGeo.dispose();
      const mat = new THREE.LineBasicMaterial({ color: 0xffa63a, transparent: true, opacity: 0.85 });
      const lines = new THREE.LineSegments(edges, mat);
      lines.position.set(door.position.x, door.size.y * 0.5, door.position.z);
      lines.rotation.y = door.rotationY;
      this.colliderGroup.add(lines);
      this.colliderGeos.push(edges);
      this.doorColliderLines.set(door.id, lines);
    }
    this.group.add(this.colliderGroup);

    const grid = getMapNavGrid(mapId);
    let walkableCount = 0;
    let blockedCount = 0;
    for (let i = 0; i < grid.blocked.length; i += 1) {
      if (grid.blocked[i] === 1) blockedCount += 1;
      else walkableCount += 1;
    }

    this.stats = {
      gridCols: grid.cols,
      gridRows: grid.rows,
      blockedCells: blockedCount,
      pathNodes: 0,
      activeNoises: 0,
    };

    const cellScale = grid.cellSize * 0.86;
    this.cellGeo = new THREE.PlaneGeometry(cellScale, cellScale);
    this.walkableMat = new THREE.MeshBasicMaterial({
      color: 0x3b8f66,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.blockedMat = new THREE.MeshBasicMaterial({
      color: 0xa83232,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.walkableMesh = new THREE.InstancedMesh(
      this.cellGeo,
      this.walkableMat,
      Math.max(1, walkableCount),
    );
    this.blockedMesh = new THREE.InstancedMesh(
      this.cellGeo,
      this.blockedMat,
      Math.max(1, blockedCount),
    );

    const dummy = new THREE.Object3D();
    dummy.rotation.x = -Math.PI * 0.5;
    let wIdx = 0;
    let bIdx = 0;
    for (let cz = 0; cz < grid.rows; cz += 1) {
      for (let cx = 0; cx < grid.cols; cx += 1) {
        const pos = cellToWorld(grid, cx, cz);
        dummy.position.set(pos.x, 0.035, pos.z);
        dummy.updateMatrix();
        if (grid.blocked[cz * grid.cols + cx] === 1) {
          this.blockedMesh.setMatrixAt(bIdx, dummy.matrix);
          bIdx += 1;
        } else {
          this.walkableMesh.setMatrixAt(wIdx, dummy.matrix);
          wIdx += 1;
        }
      }
    }
    this.walkableMesh.count = wIdx;
    this.blockedMesh.count = bIdx;
    this.walkableMesh.instanceMatrix.needsUpdate = true;
    this.blockedMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.walkableMesh, this.blockedMesh);

    this.pathGeo = new THREE.BufferGeometry();
    this.pathMat = new THREE.LineBasicMaterial({ color: 0xffe066 });
    this.pathLine = new THREE.Line(this.pathGeo, this.pathMat);
    this.dotGeo = new THREE.SphereGeometry(0.11, 8, 8);
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0xffd166 });
    this.group.add(this.pathLine, this.pathDotsGroup);

    const halfConeRad = ((GRANNY_AI_CONFIG.viewAngleDeg * 0.5) * Math.PI) / 180;
    const range = GRANNY_AI_CONFIG.viewRange;
    const segments = 24;
    const vertices: number[] = [];
    for (let i = 0; i < segments; i += 1) {
      const a0 = -halfConeRad + (i / segments) * (halfConeRad * 2);
      const a1 = -halfConeRad + ((i + 1) / segments) * (halfConeRad * 2);
      vertices.push(0, 0.08, 0);
      vertices.push(-Math.sin(a0) * range, 0.08, -Math.cos(a0) * range);
      vertices.push(-Math.sin(a1) * range, 0.08, -Math.cos(a1) * range);
    }
    this.coneGeo = new THREE.BufferGeometry();
    this.coneGeo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    this.coneMat = new THREE.MeshBasicMaterial({
      color: AI_CONE_COLORS.patrol,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.coneMesh = new THREE.Mesh(this.coneGeo, this.coneMat);
    this.coneMesh.visible = false;
    this.group.add(this.coneMesh);

    this.ringGeo = new THREE.RingGeometry(0.95, 1.0, 48);
    this.ringGeo.rotateX(-Math.PI * 0.5);
    this.group.add(this.noiseGroup, this.tagGroup);
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(next: boolean): void {
    this.visible = next;
    this.group.visible = next;
  }

  getStats(): DebugOverlayStats {
    return this.stats;
  }

  private upsertTag(id: string, text: string, color: string, x: number, y: number, z: number): void {
    const existing = this.tags.get(id);
    if (existing && existing.text === text) {
      existing.sprite.position.set(x, y, z);
      return;
    }

    if (existing) {
      this.tagGroup.remove(existing.sprite);
      existing.sprite.material.map?.dispose();
      existing.sprite.material.dispose();
    }

    const sprite = makeDebugTagSprite(text, color);
    sprite.position.set(x, y, z);
    this.tagGroup.add(sprite);
    this.tags.set(id, { text, sprite });
  }

  updateFromState(
    state: ClientGameState,
    grannyPose: { x: number; z: number; yaw: number; aiState: string } | null,
  ): void {
    this.stats.activeNoises = state.noises.length;
    if (!this.visible) return;

    if (grannyPose) {
      this.coneMesh.visible = true;
      this.coneMesh.position.set(grannyPose.x, 0, grannyPose.z);
      this.coneMesh.rotation.y = grannyPose.yaw;
      const color = AI_CONE_COLORS[grannyPose.aiState] ?? AI_CONE_COLORS.patrol!;
      this.coneMat.color.setHex(color);
    } else {
      this.coneMesh.visible = false;
    }

    const pathJson = state.aiGranny.active ? state.aiGranny.debugPathJson : '[]';
    if (pathJson !== this.lastPathJson || (grannyPose && state.aiGranny.active)) {
      this.lastPathJson = pathJson;
      const parsed = parseDebugPath(pathJson);
      this.stats.pathNodes = parsed.length;

      const positions: number[] = [];
      if (grannyPose && parsed.length > 0) {
        positions.push(grannyPose.x, 0.25, grannyPose.z);
      }
      for (const [px, pz] of parsed) {
        positions.push(px, 0.25, pz);
      }
      this.pathGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(positions, 3),
      );

      while (this.pathDotsGroup.children.length > parsed.length) {
        const removed = this.pathDotsGroup.children.pop();
        if (removed) this.pathDotsGroup.remove(removed);
      }
      for (let i = 0; i < parsed.length; i += 1) {
        const [px, pz] = parsed[i]!;
        let dot = this.pathDotsGroup.children[i] as THREE.Mesh | undefined;
        if (!dot) {
          dot = new THREE.Mesh(this.dotGeo, this.dotMat);
          this.pathDotsGroup.add(dot);
        }
        dot.position.set(px, 0.25, pz);
      }
    }

    // Interactable 3D labels: doors, hiding spots, item slots
    for (const door of this.map.doors) {
      const ds = state.doors.get(door.id)?.state ?? door.initialState;
      const doorWire = this.doorColliderLines.get(door.id);
      if (doorWire) {
        doorWire.visible = ds !== 'open';
        const dMat = doorWire.material as THREE.LineBasicMaterial;
        dMat.color.setHex(ds === 'locked' ? 0xff4a4a : 0xffa63a);
      }
      const col = ds === 'locked' ? '#e05252' : ds === 'open' ? '#52c484' : '#c79a5e';
      this.upsertTag(
        `door:${door.id}`,
        `${door.id}: ${ds.toUpperCase()}`,
        col,
        door.position.x,
        door.size.y + 0.3,
        door.position.z,
      );
    }

    for (const spot of this.map.hidingSpots) {
      const occ = state.hidingSpots.get(spot.id)?.occupantSessionId ?? '';
      const occName = occ ? state.players.get(occ)?.name ?? occ : 'EMPTY';
      this.upsertTag(
        `spot:${spot.id}`,
        `${spot.id}: ${occName}`,
        occ ? '#f08a5d' : '#70b8c9',
        spot.hiddenPosition.x,
        spot.size.y + 0.4,
        spot.hiddenPosition.z,
      );
    }

    const slotItemMap = new Map<string, string>();
    state.worldItems.forEach((item) => {
      slotItemMap.set(item.slotId, `${item.name}`);
    });
    for (const slot of this.map.itemSlots) {
      const itemLabel = slotItemMap.get(slot.id) ?? 'empty';
      this.upsertTag(
        `slot:${slot.id}`,
        `${slot.id}: ${itemLabel}`,
        slotItemMap.has(slot.id) ? '#e3b34c' : '#6c757d',
        slot.position.x,
        1.25,
        slot.position.z,
      );
    }

    // Noise rings
    const serverNow = state.serverTime || Date.now();
    const desiredCount = state.noises.length;
    while (this.noiseRings.length < desiredCount) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      this.noiseGroup.add(mesh);
      this.noiseRings.push({ mesh, material: mat });
    }

    for (let i = 0; i < this.noiseRings.length; i += 1) {
      const slot = this.noiseRings[i]!;
      const event = state.noises[i];
      if (!event) {
        slot.mesh.visible = false;
        continue;
      }

      const ageMs = Math.max(0, serverNow - event.time);
      const t = Math.min(1, ageMs / NOISE_VISUAL_TTL_MS);
      const radius = Math.max(0.25, event.radius);
      slot.mesh.visible = t < 1;
      slot.mesh.position.set(event.x, 0.06 + (i % 4) * 0.008, event.z);
      slot.mesh.scale.set(radius, 1, radius);
      slot.material.color.setHex(NOISE_SOURCE_COLORS[event.source] ?? 0xffffff);
      slot.material.opacity = Math.max(0.08, (1 - t) * 0.72);
    }
  }

  dispose(): void {
    this.cellGeo.dispose();
    this.walkableMat.dispose();
    this.blockedMat.dispose();
    this.pathGeo.dispose();
    this.pathMat.dispose();
    this.dotGeo.dispose();
    this.dotMat.dispose();
    this.coneGeo.dispose();
    this.coneMat.dispose();
    this.ringGeo.dispose();
    for (const slot of this.noiseRings) {
      slot.material.dispose();
    }
    for (const tag of this.tags.values()) {
      tag.sprite.material.map?.dispose();
      tag.sprite.material.dispose();
    }
    this.tags.clear();
    for (const geo of this.colliderGeos) {
      geo.dispose();
    }
    this.colliderLineMat.dispose();
    for (const wire of this.doorColliderLines.values()) {
      (wire.material as THREE.Material).dispose();
    }
    this.doorColliderLines.clear();
  }
}
