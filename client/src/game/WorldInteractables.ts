import {
  DOOR_OPEN_ANGLE_RAD,
  type EntityRole,
  GRANNY_ABILITIES,
  INTERACT_RANGE,
  type MapConfig,
  SURVIVOR_COUNTERPLAY,
  lerp,
} from '@escape/shared';
import * as THREE from 'three';
import { sharedAssetManager } from '../assets/AssetManager.js';
import type { ClientGameState } from '../net/colyseusClient.js';

export interface CrosshairTarget {
  id: string;
  label: string;
  prompt: string;
  kind: 'door' | 'hiding_spot' | 'item' | 'station' | 'trap' | 'revive';
  canSlam?: boolean;
  holdKind?: 'trap' | 'revive';
}

interface DoorVisual {
  id: string;
  pivot: THREE.Group;
  tintMats: THREE.MeshStandardMaterial[];
  baseColors: number[];
  lockStrip: THREE.Mesh;
  lockStripMat: THREE.MeshBasicMaterial;
  baseRotationY: number;
  targetAngle: number;
  currentAngle: number;
}

interface StationVisual {
  id: string;
  beaconMat: THREE.MeshBasicMaterial;
  requiredStepMatchId: string | null;
}

interface WorldItemVisual {
  id: string;
  group: THREE.Group;
  baseY: number;
}

interface TrapVisual {
  id: string;
  group: THREE.Group;
}

interface ThrownVisual {
  id: string;
  mesh: THREE.Mesh;
}

function disposeObjectResources(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.geometry.dispose();
      if (Array.isArray(child.material)) {
        for (const m of child.material) m.dispose();
      } else {
        child.material.dispose();
      }
    }
  });
}

function cloneMaterialsOnGroup(group: THREE.Group): {
  mats: THREE.MeshStandardMaterial[];
  colors: number[];
} {
  const mats: THREE.MeshStandardMaterial[] = [];
  const colors: number[] = [];
  group.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material instanceof THREE.MeshStandardMaterial) {
      const cloned = child.material.clone();
      child.material = cloned;
      mats.push(cloned);
      colors.push(cloned.color.getHex());
    }
  });
  return { mats, colors };
}

/**
 * Renders and syncs all interactables using AssetManager GLB models (with procedural fallbacks):
 * doors/gates, hiding spots (wardrobe, under-bed, shower curtain, locker), objective stations,
 * exit zone pad, floating world items, bear traps, and thrown noise makers.
 */
export class WorldInteractables {
  readonly group = new THREE.Group();
  private readonly map: MapConfig;
  private readonly doorVisuals = new Map<string, DoorVisual>();
  private readonly stationVisuals = new Map<string, StationVisual>();
  private readonly itemVisuals = new Map<string, WorldItemVisual>();
  private readonly trapVisuals = new Map<string, TrapVisual>();
  private readonly thrownVisuals = new Map<string, ThrownVisual>();
  private readonly thrownGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.28, 10);
  private readonly thrownMat = new THREE.MeshBasicMaterial({ color: 0xff8345 });
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];
  private elapsedSec = 0;

  constructor(map: MapConfig) {
    this.map = map;
    this.sharedGeos.push(this.thrownGeo);
    this.sharedMats.push(this.thrownMat);
    this.buildDoors();
    this.buildHidingSpots();
    this.buildObjectiveStations();
    this.buildExitZone();
  }

  private buildDoors(): void {
    for (const door of this.map.doors) {
      const pivot = new THREE.Group();
      const halfSpan = door.size.x * 0.5;
      const cosY = Math.cos(door.rotationY);
      const sinY = Math.sin(door.rotationY);
      pivot.position.set(
        door.position.x - cosY * halfSpan,
        0,
        door.position.z + sinY * halfSpan,
      );
      pivot.rotation.y = door.rotationY;

      const assetId = door.isExit ? 'door_exit_metal' : 'door_wood';
      const inst = sharedAssetManager.instantiate(assetId, assetId, {
        width: door.size.x,
        height: door.size.y,
        depth: door.size.z,
        colorHex: door.colorHex,
      });
      const baseW = door.isExit ? 2.0 : 1.8;
      const baseH = door.isExit ? 2.45 : 2.35;
      const baseD = door.isExit ? 0.18 : 0.14;
      inst.group.scale.set(
        door.size.x / baseW,
        door.size.y / baseH,
        Math.max(0.85, door.size.z / baseD),
      );
      inst.group.position.set(halfSpan, 0, 0);
      const { mats: tintMats, colors: baseColors } = cloneMaterialsOnGroup(inst.group);

      // Lock indicator strip visible when door is locked.
      const stripGeo = new THREE.BoxGeometry(0.42, 0.22, door.size.z + 0.1);
      const stripMat = new THREE.MeshBasicMaterial({ color: 0xd94848 });
      const lockStrip = new THREE.Mesh(stripGeo, stripMat);
      lockStrip.position.set(door.size.x - 0.5, 1.15, 0);
      lockStrip.visible = door.initialState === 'locked';

      pivot.add(inst.group, lockStrip);
      this.group.add(pivot);

      this.sharedGeos.push(stripGeo);
      this.sharedMats.push(stripMat, ...tintMats);

      const initialAngle = door.initialState === 'open' ? DOOR_OPEN_ANGLE_RAD : 0;
      pivot.rotation.y = door.rotationY + initialAngle;

      this.doorVisuals.set(door.id, {
        id: door.id,
        pivot,
        tintMats,
        baseColors,
        lockStrip,
        lockStripMat: stripMat,
        baseRotationY: door.rotationY,
        targetAngle: initialAngle,
        currentAngle: initialAngle,
      });
    }
  }

  private buildHidingSpots(): void {
    for (const spot of this.map.hidingSpots) {
      const assetId =
        spot.kind === 'under_bed'
          ? 'hide_under_bed'
          : spot.kind === 'shower'
            ? 'hide_shower_curtain'
            : spot.kind === 'pantry'
              ? 'hide_pantry'
              : spot.kind === 'laundry'
                ? 'hide_laundry'
                : spot.kind === 'garage_cabinet'
                  ? 'hide_garage_cabinet'
                  : spot.kind === 'bush'
                    ? 'hide_bush'
                    : spot.kind === 'hollow_log'
                      ? 'hide_hollow_log'
                      : spot.kind === 'tent'
                        ? 'hide_tent'
                        : spot.kind === 'dumpster'
                          ? 'hide_dumpster'
                          : spot.kind === 'desk'
                            ? 'hide_desk'
                            : spot.kind === 'server_cage'
                              ? 'hide_server_cage'
                              : spot.kind === 'cabinet'
                                ? 'hide_copier_cabinet'
                                : spot.kind === 'restroom_stall'
                                  ? 'hide_restroom_stall'
                                  : spot.kind === 'locker'
                                    ? 'hide_locker'
                                    : 'hide_wardrobe';
      const inst = sharedAssetManager.instantiate(assetId, assetId, {
        width: spot.size.x,
        height: spot.size.y,
        depth: spot.size.z,
        colorHex: spot.colorHex,
      });
      inst.group.position.set(spot.hiddenPosition.x, 0, spot.hiddenPosition.z);
      // Orient front (+Z in local asset coords) toward the entry direction.
      const toEntryX = spot.entryPosition.x - spot.hiddenPosition.x;
      const toEntryZ = spot.entryPosition.z - spot.hiddenPosition.z;
      inst.group.rotation.y = Math.atan2(toEntryX, toEntryZ);
      this.group.add(inst.group);
    }
  }

  private buildObjectiveStations(): void {
    for (const station of this.map.objectiveStations) {
      const assetId = station.id.includes('relay') ? 'station_relay' : 'station_breaker';
      const inst = sharedAssetManager.instantiate(assetId, assetId, {
        width: station.size.x,
        height: station.size.y,
        depth: station.size.z,
        colorHex: station.colorHex,
      });
      inst.group.position.set(station.position.x, station.position.y, station.position.z);
      if (assetId === 'station_relay' && station.size.z > station.size.x) {
        inst.group.rotation.y = station.position.x < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      }

      const beaconGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
      const beaconMat = new THREE.MeshBasicMaterial({ color: 0xe6a64d });
      const beacon = new THREE.Mesh(beaconGeo, beaconMat);
      beacon.position.set(
        station.position.x,
        station.position.y + station.size.y * 0.5 + 0.26,
        station.position.z,
      );

      this.group.add(inst.group, beacon);
      this.sharedGeos.push(beaconGeo);
      this.sharedMats.push(beaconMat);

      const step = this.map.objectiveChain.find(
        (s) => s.kind === 'use_item_at_station' && s.targetId === station.id,
      );
      this.stationVisuals.set(station.id, {
        id: station.id,
        beaconMat,
        requiredStepMatchId: step?.id ?? null,
      });
    }
  }

  private buildExitZone(): void {
    const exit = this.map.exitZone;
    const padGeo = new THREE.CircleGeometry(exit.radius, 32);
    padGeo.rotateX(-Math.PI * 0.5);
    const padMat = new THREE.MeshBasicMaterial({
      color: 0x3fa36d,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.position.set(exit.position.x, 0.04, exit.position.z);
    this.group.add(pad);
    this.sharedGeos.push(padGeo);
    this.sharedMats.push(padMat);
  }

  syncAndAnimate(
    state: ClientGameState,
    dt: number,
    localRole: EntityRole = 'survivor',
    localX = 0,
    localZ = 0,
  ): void {
    this.elapsedSec += dt;
    const nowMs = state.serverTime;

    // Doors
    state.doors.forEach((doorState) => {
      const visual = this.doorVisuals.get(doorState.id);
      if (!visual) return;
      const grannyLocked = doorState.lockedByGrannyUntil > nowMs;
      visual.targetAngle = doorState.state === 'open' ? DOOR_OPEN_ANGLE_RAD : 0;
      visual.currentAngle = lerp(visual.currentAngle, visual.targetAngle, Math.min(1, dt * 10));
      visual.pivot.rotation.y = visual.baseRotationY + visual.currentAngle;
      visual.lockStrip.visible = doorState.state === 'locked' || grannyLocked;
      visual.lockStripMat.color.setHex(grannyLocked ? 0xa35cd6 : 0xd94848);
      for (let i = 0; i < visual.tintMats.length; i += 1) {
        const mat = visual.tintMats[i]!;
        if (doorState.state === 'locked') {
          mat.color.setHex(0x6b2f2f);
        } else if (grannyLocked) {
          mat.color.setHex(0x4f355c);
        } else {
          mat.color.setHex(visual.baseColors[i]!);
        }
      }
    });

    // Objective stations beacon turns green once activated
    const completed = new Set<string>();
    state.completedStepIds.forEach((id) => completed.add(id));
    for (const visual of this.stationVisuals.values()) {
      const done = visual.requiredStepMatchId !== null && completed.has(visual.requiredStepMatchId);
      visual.beaconMat.color.setHex(done ? 0x4fd180 : 0xe6a64d);
    }

    // World items (GLB models via AssetManager)
    const activeItemIds = new Set<string>();
    state.worldItems.forEach((item) => {
      activeItemIds.add(item.id);
      let visual = this.itemVisuals.get(item.id);
      if (!visual) {
        const assetId =
          item.kind === 'key'
            ? item.keyId.includes('office-exit-key') || item.name.toLowerCase().includes('keycard')
              ? 'item_keycard'
              : 'item_key'
            : item.kind === 'fuse'
              ? 'item_fuse'
              : item.kind === 'cell'
                ? 'item_cell'
                : item.kind === 'noise_maker'
                  ? 'item_noise_maker'
                  : 'item_battery';
        const inst = sharedAssetManager.instantiate(assetId, assetId, {
          colorHex: item.colorHex,
        });
        inst.group.scale.setScalar(1.3);
        this.group.add(inst.group);
        visual = { id: item.id, group: inst.group, baseY: 0.58 };
        this.itemVisuals.set(item.id, visual);
      }
      visual.group.position.set(
        item.x,
        visual.baseY + Math.sin(this.elapsedSec * 3.0 + item.x) * 0.08,
        item.z,
      );
      visual.group.rotation.y = this.elapsedSec * 1.4;
    });

    for (const [id, visual] of this.itemVisuals.entries()) {
      if (!activeItemIds.has(id)) {
        this.group.remove(visual.group);
        disposeObjectResources(visual.group);
        this.itemVisuals.delete(id);
      }
    }

    // Bear Traps (GLB model; always visible to Granny, visible to survivors within 3 m)
    const activeTrapIds = new Set<string>();
    state.traps.forEach((trap) => {
      activeTrapIds.add(trap.id);
      let visual = this.trapVisuals.get(trap.id);
      if (!visual) {
        const inst = sharedAssetManager.instantiate('bear_trap', 'bear_trap');
        this.group.add(inst.group);
        visual = { id: trap.id, group: inst.group };
        this.trapVisuals.set(trap.id, visual);
      }
      visual.group.position.set(trap.x, 0, trap.z);
      const dist = Math.hypot(trap.x - localX, trap.z - localZ);
      visual.group.visible =
        localRole === 'granny' || dist <= GRANNY_ABILITIES.bearTrap.survivorVisibleRange;
    });
    for (const [id, visual] of this.trapVisuals.entries()) {
      if (!activeTrapIds.has(id)) {
        this.group.remove(visual.group);
        disposeObjectResources(visual.group);
        this.trapVisuals.delete(id);
      }
    }

    // Thrown Noise Makers (pulsing beacon)
    const activeThrownIds = new Set<string>();
    state.thrownItems.forEach((nm) => {
      if (!nm) return;
      activeThrownIds.add(nm.id);
      let visual = this.thrownVisuals.get(nm.id);
      if (!visual) {
        const mesh = new THREE.Mesh(this.thrownGeo, this.thrownMat);
        this.group.add(mesh);
        visual = { id: nm.id, mesh };
        this.thrownVisuals.set(nm.id, visual);
      }
      visual.mesh.position.set(nm.x, 0.16 + Math.abs(Math.sin(this.elapsedSec * 10)) * 0.14, nm.z);
      const s = 0.9 + Math.abs(Math.sin(this.elapsedSec * 14)) * 0.35;
      visual.mesh.scale.set(s, s, s);
    });
    for (const [id, visual] of this.thrownVisuals.entries()) {
      if (!activeThrownIds.has(id)) {
        this.group.remove(visual.mesh);
        this.thrownVisuals.delete(id);
      }
    }
  }

  findCrosshairTarget(
    cameraPos: THREE.Vector3,
    cameraForward: THREE.Vector3,
    state: ClientGameState,
    localRole: EntityRole,
    localHidingSpotId: string,
    localSessionId = '',
  ): CrosshairTarget | null {
    if (localHidingSpotId !== '') {
      const spot = this.map.hidingSpots.find((s) => s.id === localHidingSpotId);
      return {
        id: localHidingSpotId,
        label: spot?.label ?? 'Hiding spot',
        prompt: `E: Exit ${spot?.label ?? 'hiding spot'}`,
        kind: 'hiding_spot',
      };
    }

    let best: CrosshairTarget | null = null;
    let bestScore = Number.POSITIVE_INFINITY;

    const consider = (
      x: number,
      y: number,
      z: number,
      maxDist: number,
      minDot: number,
      target: CrosshairTarget,
    ): void => {
      const dx = x - cameraPos.x;
      const dy = y - cameraPos.y;
      const dz = z - cameraPos.z;
      const dist = Math.hypot(dx, dy, dz);
      const planarDist = Math.hypot(dx, dz);
      if (planarDist > maxDist || dist < 1e-4) return;
      const dot =
        (dx / dist) * cameraForward.x +
        (dy / dist) * cameraForward.y +
        (dz / dist) * cameraForward.z;
      if (dot < minDot) return;
      const score = planarDist + (1 - dot) * 1.8;
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    };

    const nowMs = state.serverTime;

    // Doors
    for (const door of this.map.doors) {
      const doorSchema = state.doors.get(door.id);
      const dState = doorSchema?.state ?? door.initialState;
      const grannyLocked = (doorSchema?.lockedByGrannyUntil ?? 0) > nowMs;
      const halfSpan = Math.max(door.size.x, door.size.z) * 0.5;
      let prompt = '';
      let canSlam = false;
      if (grannyLocked && localRole !== 'granny') {
        const secs = Math.max(1, Math.ceil(((doorSchema?.lockedByGrannyUntil ?? nowMs) - nowMs) / 1000));
        prompt = `${door.label} (Granny Lock ${secs}s)`;
      } else if (dState === 'locked') {
        prompt =
          localRole === 'granny'
            ? `${door.label} (Locked)`
            : `E: Unlock ${door.label}`;
      } else if (dState === 'closed') {
        prompt =
          localRole === 'granny'
            ? `E: Open ${door.label} · T: Lock 10s`
            : `E: Open ${door.label}`;
      } else {
        prompt = `E: Close ${door.label} (Shift+E: Slam)`;
        canSlam = true;
      }
      consider(
        door.position.x,
        1.25,
        door.position.z,
        INTERACT_RANGE + halfSpan * 0.4,
        0.55,
        { id: door.id, label: door.label, prompt, kind: 'door', canSlam },
      );
    }

    if (localRole === 'survivor') {
      // Downed teammates to revive (Hold E 4s)
      state.players.forEach((p) => {
        if (p.sessionId === localSessionId || p.role !== 'survivor' || p.status !== 'downed') {
          return;
        }
        consider(p.x, 0.55, p.z, SURVIVOR_COUNTERPLAY.reviveRange, 0.45, {
          id: p.sessionId,
          label: p.name,
          prompt: `Hold E: Revive ${p.name} (4s)`,
          kind: 'revive',
          holdKind: 'revive',
        });
      });

      // Armed Bear Traps to disarm (Hold E 2s)
      state.traps.forEach((trap) => {
        consider(trap.x, 0.15, trap.z, 2.4, 0.42, {
          id: trap.id,
          label: 'Bear Trap',
          prompt: 'Hold E: Disarm Bear Trap (2s)',
          kind: 'trap',
          holdKind: 'trap',
        });
      });

      // Hiding spots
      for (const spot of this.map.hidingSpots) {
        const occ = state.hidingSpots.get(spot.id)?.occupantSessionId ?? '';
        const prompt =
          occ !== ''
            ? `${spot.label} (Occupied)`
            : `E: Hide in ${spot.label}`;
        consider(
          spot.hiddenPosition.x,
          Math.min(1.15, spot.size.y * 0.6),
          spot.hiddenPosition.z,
          INTERACT_RANGE + 0.5,
          0.5,
          { id: spot.id, label: spot.label, prompt, kind: 'hiding_spot' },
        );
      }

      // World items
      state.worldItems.forEach((item) => {
        consider(
          item.x,
          0.55,
          item.z,
          INTERACT_RANGE + 0.25,
          0.55,
          {
            id: item.id,
            label: item.name,
            prompt:
              item.kind === 'cell'
                ? `E: Recharge Flashlight (${item.name})`
                : `E: Pick up ${item.name}`,
            kind: 'item',
          },
        );
      });

      // Objective stations
      const completed = new Set<string>();
      state.completedStepIds.forEach((id) => completed.add(id));
      for (const station of this.map.objectiveStations) {
        const step = this.map.objectiveChain.find(
          (s) => s.kind === 'use_item_at_station' && s.targetId === station.id,
        );
        const alreadyDone = step ? completed.has(step.id) : false;
        const prompt = alreadyDone
          ? `${station.label} (Active)`
          : station.requiredItemKind
            ? `E: Activate ${station.label} (needs ${station.requiredItemKind})`
            : `E: Use ${station.label}`;
        consider(
          station.position.x,
          station.position.y,
          station.position.z,
          INTERACT_RANGE + 0.4,
          0.55,
          { id: station.id, label: station.label, prompt, kind: 'station' },
        );
      }
    }

    return best;
  }

  dispose(): void {
    for (const geo of this.sharedGeos) geo.dispose();
    for (const mat of this.sharedMats) mat.dispose();
    for (const visual of this.itemVisuals.values()) {
      disposeObjectResources(visual.group);
    }
    for (const visual of this.trapVisuals.values()) {
      disposeObjectResources(visual.group);
    }
    this.itemVisuals.clear();
    this.trapVisuals.clear();
    this.thrownVisuals.clear();
  }
}
