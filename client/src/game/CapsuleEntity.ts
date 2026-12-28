import {
  type EntityRole,
  ROLE_RULES,
  SURVIVOR_CROUCH_HEIGHT_SCALE,
  lerp,
} from '@escape/shared';
import * as THREE from 'three';

function createLabelSprite(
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
    ctx.clearRect(0, 0, canvas.width, canvas.height);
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
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: true,
  });

  const sprite = new THREE.Sprite(material);
  sprite.scale.set(width === 256 ? 1.45 : 1.18, 0.36, 1);
  return sprite;
}

const AI_STATE_STYLES: Readonly<
  Record<string, { fill: string; stroke: string; text: string }>
> = {
  patrol: {
    fill: 'rgba(32, 34, 24, 0.88)',
    stroke: 'rgba(199, 185, 107, 0.85)',
    text: '#efe5a5',
  },
  investigate: {
    fill: 'rgba(48, 32, 16, 0.9)',
    stroke: 'rgba(230, 156, 76, 0.9)',
    text: '#ffd29a',
  },
  search: {
    fill: 'rgba(54, 26, 14, 0.9)',
    stroke: 'rgba(224, 130, 61, 0.9)',
    text: '#ffc292',
  },
  chase: {
    fill: 'rgba(72, 14, 14, 0.94)',
    stroke: 'rgba(240, 74, 74, 0.95)',
    text: '#ffd4d4',
  },
};

export class CapsuleEntity {
  readonly id: string;
  readonly group = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly bodyMesh: THREE.Mesh;
  private readonly visorMesh: THREE.Mesh;
  private readonly bodyGeometry: THREE.CapsuleGeometry;
  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private readonly visorGeometry: THREE.BoxGeometry;
  private readonly visorMaterial: THREE.MeshStandardMaterial;
  private readonly labelSprite: THREE.Sprite;
  private readonly debugStateSprite: THREE.Sprite;

  // Remote flashlight beam (for survivors)
  private readonly beamGroup = new THREE.Group();
  private readonly beamGeo: THREE.ConeGeometry;
  private readonly beamMat: THREE.MeshBasicMaterial;
  private readonly beamMesh: THREE.Mesh;
  private readonly beamLight: THREE.SpotLight;

  // Faint warm lantern glow (for Granny)
  private readonly grannyLantern: THREE.PointLight | null = null;

  private currentRole: EntityRole;
  private currentColorHex: number;
  private currentLabel: string;
  private currentDebugStateText = '';
  private currentScaleY = 1;
  private readonly baseHeight: number;
  private readonly eyeHeight: number;

  constructor(
    id: string,
    label: string,
    role: EntityRole,
    colorHex: number,
  ) {
    this.id = id;
    this.currentRole = role;
    this.currentColorHex = colorHex;
    this.currentLabel = label;

    const rules = ROLE_RULES[role];
    const radius = rules.dimensions.radius;
    this.baseHeight = rules.dimensions.height;
    this.eyeHeight = rules.dimensions.eyeHeight;
    const bodyLength = Math.max(0.25, this.baseHeight - radius * 2);

    this.bodyGeometry = new THREE.CapsuleGeometry(radius, bodyLength, 6, 12);
    this.bodyMaterial = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: role === 'granny' ? 0.62 : 0.72,
      metalness: 0.08,
    });
    this.bodyMesh = new THREE.Mesh(this.bodyGeometry, this.bodyMaterial);
    this.bodyMesh.position.y = this.baseHeight * 0.5;

    this.visorGeometry = new THREE.BoxGeometry(radius * 1.15, 0.14, 0.14);
    this.visorMaterial = new THREE.MeshStandardMaterial({
      color: rules.accentColorHex,
      roughness: 0.35,
      metalness: 0.15,
    });
    this.visorMesh = new THREE.Mesh(this.visorGeometry, this.visorMaterial);
    this.visorMesh.position.set(0, this.eyeHeight, -radius * 0.85);

    this.bodyGroup.add(this.bodyMesh, this.visorMesh);

    // Visible volumetric flashlight beam cone pointing along -Z
    const beamLen = 7.5;
    this.beamGeo = new THREE.ConeGeometry(2.1, beamLen, 18, 1, true);
    this.beamGeo.translate(0, -beamLen * 0.5, 0);
    this.beamGeo.rotateX(Math.PI * 0.5);
    this.beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff0c8,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beamMesh = new THREE.Mesh(this.beamGeo, this.beamMat);
    this.beamLight = new THREE.SpotLight(0xfff0c8, 14, 16, Math.PI / 6, 0.5, 1.5);
    this.beamLight.target.position.set(0, 0, -6);
    this.beamGroup.position.set(0, this.eyeHeight - 0.1, -radius * 0.9);
    this.beamGroup.add(this.beamMesh, this.beamLight, this.beamLight.target);
    this.beamGroup.visible = false;

    const isGranny = role === 'granny';
    if (isGranny) {
      this.grannyLantern = new THREE.PointLight(0xd96b43, 3.2, 6.5);
      this.grannyLantern.position.set(0, this.eyeHeight - 0.2, -0.35);
      this.group.add(this.grannyLantern);
    }

    this.labelSprite = createLabelSprite(
      this.formatLabel(label, role),
      isGranny ? 'rgba(66, 18, 18, 0.82)' : 'rgba(18, 22, 26, 0.78)',
      isGranny ? 'rgba(220, 96, 96, 0.65)' : 'rgba(225, 220, 208, 0.35)',
      isGranny ? '#ffd1d1' : '#f0ebe1',
    );
    this.labelSprite.position.set(0, this.baseHeight + 0.34, 0);

    this.debugStateSprite = createLabelSprite(
      'AI: PATROL',
      'rgba(32, 34, 24, 0.88)',
      'rgba(199, 185, 107, 0.85)',
      '#efe5a5',
      220,
    );
    this.debugStateSprite.position.set(0, this.baseHeight + 0.74, 0);
    this.debugStateSprite.visible = false;

    this.group.add(this.bodyGroup, this.beamGroup, this.labelSprite, this.debugStateSprite);
  }

  private formatLabel(name: string, role: EntityRole): string {
    return role === 'granny' ? `${name} · GRANNY` : name;
  }

  updateAppearance(label: string, role: EntityRole, colorHex: number): void {
    if (this.currentColorHex !== colorHex) {
      this.currentColorHex = colorHex;
      this.bodyMaterial.color.setHex(colorHex);
    }

    if (this.currentRole !== role || this.currentLabel !== label) {
      this.currentRole = role;
      this.currentLabel = label;

      const isGranny = role === 'granny';
      const oldMap = this.labelSprite.material.map;
      const next = createLabelSprite(
        this.formatLabel(label, role),
        isGranny ? 'rgba(66, 18, 18, 0.82)' : 'rgba(18, 22, 26, 0.78)',
        isGranny ? 'rgba(220, 96, 96, 0.65)' : 'rgba(225, 220, 208, 0.35)',
        isGranny ? '#ffd1d1' : '#f0ebe1',
      );
      this.labelSprite.material.map = next.material.map;
      this.labelSprite.material.needsUpdate = true;
      next.material.dispose();
      oldMap?.dispose();
    }
  }

  setFlashlight(on: boolean, pitch: number): void {
    const show = this.currentRole === 'survivor' && on && this.group.visible;
    this.beamGroup.visible = show;
    if (show) {
      this.beamGroup.position.y = (this.eyeHeight - 0.1) * this.currentScaleY;
      this.beamGroup.rotation.x = pitch;
    }
  }

  setCrouching(crouching: boolean, dt: number): void {
    const targetScale =
      this.currentRole === 'survivor' && crouching ? SURVIVOR_CROUCH_HEIGHT_SCALE : 1;
    this.currentScaleY = lerp(this.currentScaleY, targetScale, Math.min(1, dt * 12));
    this.bodyGroup.scale.y = this.currentScaleY;
    this.labelSprite.position.y = this.baseHeight * this.currentScaleY + 0.34;
    this.debugStateSprite.position.y = this.baseHeight * this.currentScaleY + 0.74;
  }

  setDowned(downed: boolean): void {
    if (this.currentRole !== 'survivor') return;
    if (downed) {
      this.bodyGroup.rotation.x = Math.PI * 0.48;
      this.bodyGroup.position.y = 0.35;
      this.labelSprite.position.y = 1.05;
    } else {
      this.bodyGroup.rotation.x = 0;
      this.bodyGroup.position.y = 0;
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
    const next = createLabelSprite(
      `AI: ${upper}`,
      style.fill,
      style.stroke,
      style.text,
      220,
    );
    this.debugStateSprite.material.map = next.material.map;
    this.debugStateSprite.material.needsUpdate = true;
    next.material.dispose();
    oldMap?.dispose();
  }

  setPose(x: number, y: number, z: number, yaw: number): void {
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
    if (!visible) this.beamGroup.visible = false;
  }

  dispose(): void {
    this.bodyGeometry.dispose();
    this.bodyMaterial.dispose();
    this.visorGeometry.dispose();
    this.visorMaterial.dispose();
    this.beamGeo.dispose();
    this.beamMat.dispose();
    this.labelSprite.material.map?.dispose();
    this.labelSprite.material.dispose();
    this.debugStateSprite.material.map?.dispose();
    this.debugStateSprite.material.dispose();
  }
}
