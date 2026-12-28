import {
  type EntityRole,
  ROLE_RULES,
  lerp,
} from '@escape/shared';
import * as THREE from 'three';
import {
  type CharacterClipName,
  type RiggedCharacter,
  createRiggedGranny,
  createRiggedSurvivor,
} from '../assets/proceduralCharacters.js';
import type { GraphicsQuality } from '../settings/settingsStore.js';
import { CapsuleEntity } from './CapsuleEntity.js';

function createTagSprite(
  text: string,
  fill: string,
  stroke: string,
  textColor: string,
  width = 256,
): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, 64);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(14, 14, width - 28, 36, 8);
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.font = '600 22px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = textColor;
    ctx.fillText(text, width * 0.5, 33, width - 48);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(width === 256 ? 1.4 : 1.18, 0.34, 1);
  return sprite;
}

const AI_STATE_STYLES: Readonly<
  Record<string, { fill: string; stroke: string; text: string }>
> = {
  patrol: { fill: 'rgba(32, 34, 24, 0.88)', stroke: 'rgba(199, 185, 107, 0.85)', text: '#efe5a5' },
  investigate: { fill: 'rgba(48, 32, 16, 0.9)', stroke: 'rgba(230, 156, 76, 0.9)', text: '#ffd29a' },
  search: { fill: 'rgba(54, 26, 14, 0.9)', stroke: 'rgba(224, 130, 61, 0.9)', text: '#ffc292' },
  chase: { fill: 'rgba(72, 14, 14, 0.94)', stroke: 'rgba(240, 74, 74, 0.95)', text: '#ffd4d4' },
};

function hashVariant(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

/**
 * Renders a remote Survivor or Granny using a rigged SkinnedMesh + Skeleton + AnimationMixer.
 * Automatically falls back to CapsuleEntity if character rig initialization ever fails.
 */
export class CharacterEntity {
  readonly id: string;
  readonly group = new THREE.Group();

  private readonly rigged: RiggedCharacter | null = null;
  private readonly fallbackCapsule: CapsuleEntity | null = null;
  private activeClip: CharacterClipName = 'idle';
  private currentRole: EntityRole;
  private currentLabel: string;
  private currentDebugStateText = '';
  private attackAnimTimer = 0;
  private prevX = 0;
  private prevZ = 0;
  private hasPrevPos = false;
  private smoothedSpeed = 0;
  private downed = false;

  private readonly labelSprite: THREE.Sprite;
  private readonly debugStateSprite: THREE.Sprite;

  // Remote flashlight beam cone (survivors only)
  private readonly beamGroup = new THREE.Group();
  private readonly beamGeo: THREE.ConeGeometry;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly beamLight: THREE.SpotLight;
  private readonly eyeHeight: number;
  private readonly baseHeight: number;

  constructor(
    id: string,
    label: string,
    role: EntityRole,
    colorHex: number,
    variantSeed?: number,
    forceCapsuleFallback = false,
  ) {
    this.id = id;
    this.currentRole = role;
    this.currentLabel = label;

    const rules = ROLE_RULES[role];
    this.baseHeight = rules.dimensions.height;
    this.eyeHeight = rules.dimensions.eyeHeight;

    try {
      if (forceCapsuleFallback) {
        throw new Error('Forced capsule fallback');
      }
      this.rigged =
        role === 'granny'
          ? createRiggedGranny()
          : createRiggedSurvivor(variantSeed ?? hashVariant(id));
      this.group.add(this.rigged.root);
    } catch (err: unknown) {
      console.warn(
        `[CharacterEntity] Rigged model failed for "${role}" (${id}); falling back to capsule.`,
        err,
      );
      this.fallbackCapsule = new CapsuleEntity(id, label, role, colorHex);
      this.group.add(this.fallbackCapsule.group);
    }

    // Remote survivor flashlight beam
    const beamLen = 7.5;
    this.beamGeo = new THREE.ConeGeometry(2.0, beamLen, 16, 1, true);
    this.beamGeo.translate(0, -beamLen * 0.5, 0);
    this.beamGeo.rotateX(Math.PI * 0.5);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff0c8,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beamMesh = new THREE.Mesh(this.beamGeo, this.beamMat);
    this.beamLight = new THREE.SpotLight(0xfff0c8, 12, 14, Math.PI / 6, 0.5, 1.5);
    this.beamLight.target.position.set(0, 0, -6);
    this.beamGroup.position.set(0, this.eyeHeight - 0.12, -0.32);
    this.beamGroup.add(beamMesh, this.beamLight, this.beamLight.target);
    this.beamGroup.visible = false;

    this.labelSprite = createTagSprite(
      label,
      'rgba(16, 22, 26, 0.78)',
      'rgba(220, 218, 206, 0.42)',
      '#f2ede4',
    );
    this.labelSprite.position.set(0, this.baseHeight + 0.34, 0);

    this.debugStateSprite = createTagSprite(
      'AI: PATROL',
      'rgba(32, 34, 24, 0.88)',
      'rgba(199, 185, 107, 0.85)',
      '#efe5a5',
      220,
    );
    this.debugStateSprite.position.set(0, this.baseHeight + 0.74, 0);
    this.debugStateSprite.visible = false;

    this.group.add(this.beamGroup, this.labelSprite, this.debugStateSprite);
  }

  applyQuality(quality: GraphicsQuality): void {
    if (this.rigged?.lanternLight) {
      this.rigged.lanternLight.visible = quality !== 'low' && quality !== 'mobile';
    }
    this.beamLight.visible = quality === 'high' && this.beamGroup.visible;
  }

  updateAppearance(label: string, role: EntityRole, colorHex: number): void {
    if (this.fallbackCapsule) {
      this.fallbackCapsule.updateAppearance(label, role, colorHex);
    }
    if (this.currentLabel !== label || this.currentRole !== role) {
      this.currentLabel = label;
      this.currentRole = role;
      const oldMap = this.labelSprite.material.map;
      const next = createTagSprite(
        label,
        'rgba(16, 22, 26, 0.78)',
        'rgba(220, 218, 206, 0.42)',
        '#f2ede4',
      );
      this.labelSprite.material.map = next.material.map;
      this.labelSprite.material.needsUpdate = true;
      next.material.dispose();
      oldMap?.dispose();
    }
  }

  /** Teammate-only name tags: visible only when local player & remote entity are both survivors. */
  setNameTagVisible(show: boolean): void {
    this.labelSprite.visible = show && !this.fallbackCapsule;
    if (this.fallbackCapsule) {
      // Capsule fallback retains internal tag only if teammate.
      this.labelSprite.visible = show;
    }
  }

  triggerAttackAnim(): void {
    if (this.currentRole === 'granny') {
      this.attackAnimTimer = 0.55;
    }
  }

  private transitionClip(next: CharacterClipName, timeScale = 1): void {
    if (!this.rigged) return;
    if (next === this.activeClip) {
      const act = this.rigged.actions.get(next);
      if (act) act.timeScale = timeScale;
      return;
    }
    const prevAction = this.rigged.actions.get(this.activeClip);
    const nextAction = this.rigged.actions.get(next);
    if (!nextAction) return;
    nextAction.reset();
    nextAction.timeScale = timeScale;
    nextAction.play();
    if (prevAction) {
      nextAction.crossFadeFrom(prevAction, 0.14, false);
    }
    this.activeClip = next;
  }

  updateAnimation(
    dt: number,
    opts: {
      crouching: boolean;
      sprinting: boolean;
      status: string;
      hiding: boolean;
      stunned: boolean;
      aiState?: string;
    },
  ): void {
    if (this.fallbackCapsule) {
      this.fallbackCapsule.setCrouching(opts.crouching, dt);
      this.fallbackCapsule.setDowned(opts.status === 'downed');
      return;
    }
    if (!this.rigged) return;

    this.attackAnimTimer = Math.max(0, this.attackAnimTimer - dt);

    if (this.currentRole === 'granny') {
      if (opts.stunned) {
        this.transitionClip('stunned', 1.15);
      } else if (this.attackAnimTimer > 0) {
        this.transitionClip('attack', 1.0);
      } else if (this.smoothedSpeed > 3.6 || opts.aiState === 'chase') {
        this.transitionClip('run', Math.max(0.85, this.smoothedSpeed / 4.2));
      } else if (this.smoothedSpeed > 0.35) {
        this.transitionClip('walk', Math.max(0.75, this.smoothedSpeed / 2.6));
      } else {
        this.transitionClip('idle', 1.0);
      }
    } else {
      const isDowned = opts.status === 'downed';
      if (isDowned !== this.downed) {
        this.downed = isDowned;
        this.rigged.root.rotation.x = isDowned ? Math.PI * 0.48 : 0;
        this.rigged.root.position.y = isDowned ? 0.3 : 0;
        this.labelSprite.position.y = isDowned ? 1.0 : this.baseHeight + 0.34;
      }

      if (opts.status === 'caught') {
        this.transitionClip('caught', 1.0);
      } else if (opts.hiding) {
        this.transitionClip('hide', 1.0);
      } else if (opts.crouching) {
        this.transitionClip('crouch', this.smoothedSpeed > 0.3 ? 1.1 : 0.35);
      } else if (opts.sprinting || this.smoothedSpeed > 4.2) {
        this.transitionClip('sprint', Math.max(0.85, this.smoothedSpeed / 5.2));
      } else if (this.smoothedSpeed > 0.35) {
        this.transitionClip('walk', Math.max(0.75, this.smoothedSpeed / 3.2));
      } else {
        this.transitionClip('idle', 1.0);
      }
    }

    this.rigged.mixer.update(dt);
  }

  setFlashlight(on: boolean, pitch: number, quality: GraphicsQuality = 'high'): void {
    const show = this.currentRole === 'survivor' && on && this.group.visible;
    this.beamGroup.visible = show;
    this.beamLight.visible = show && quality === 'high';
    if (show) {
      this.beamGroup.rotation.x = pitch;
    }
  }

  setDebugAiState(aiState: string | null): void {
    if (!aiState || this.currentRole !== 'granny') {
      this.debugStateSprite.visible = false;
      return;
    }
    this.debugStateSprite.visible = true;
    const upper = aiState.toUpperCase();
    if (upper === this.currentDebugStateText) return;
    this.currentDebugStateText = upper;
    const style = AI_STATE_STYLES[aiState] ?? AI_STATE_STYLES.patrol!;
    const oldMap = this.debugStateSprite.material.map;
    const next = createTagSprite(`AI: ${upper}`, style.fill, style.stroke, style.text, 220);
    this.debugStateSprite.material.map = next.material.map;
    this.debugStateSprite.material.needsUpdate = true;
    next.material.dispose();
    oldMap?.dispose();
  }

  setPose(x: number, y: number, z: number, yaw: number, dt = 0.016): void {
    if (this.hasPrevPos && dt > 1e-4) {
      const dist = Math.hypot(x - this.prevX, z - this.prevZ);
      const instantSpeed = Math.min(10, dist / dt);
      this.smoothedSpeed = lerp(this.smoothedSpeed, instantSpeed, Math.min(1, dt * 10));
    }
    this.prevX = x;
    this.prevZ = z;
    this.hasPrevPos = true;

    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
    if (!visible) this.beamGroup.visible = false;
  }

  dispose(): void {
    this.rigged?.dispose();
    this.fallbackCapsule?.dispose();
    this.beamGeo.dispose();
    this.beamMat.dispose();
    this.labelSprite.material.map?.dispose();
    this.labelSprite.material.dispose();
    this.debugStateSprite.material.map?.dispose();
    this.debugStateSprite.material.dispose();
  }
}
