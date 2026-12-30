import {
  type EntityRole,
  type GrannyAbilityId,
  GRANNY_ABILITIES,
  clamp,
} from '@escape/shared';
import type { GrannyAbilityHudView } from '../game/GameScene.js';
import type { TouchButtonSize } from '../settings/settingsStore.js';

export interface TouchControlsCallbacks {
  onInteractDown: () => void;
  onInteractUp: () => void;
  onFlashlightToggle: (explicitOn?: boolean) => void;
  onDropItemNoise: () => void;
  onThrowNoiseMaker: () => void;
  onAttack: () => void;
  onUseAbility: (abilityId: GrannyAbilityId) => void;
  onHapticInteract: () => void;
}

export interface TouchControlsViewState {
  visible: boolean;
  role: EntityRole;
  status: string;
  interactPrompt: string;
  flashlightOn: boolean;
  hiding: boolean;
  hasNoiseMaker: boolean;
  buttonSize: TouchButtonSize;
  leftHanded: boolean;
  grannyAbilities: GrannyAbilityHudView | null;
}

export interface TouchRawSnapshot {
  joyX: number;
  joyY: number;
  lookDx: number;
  lookDy: number;
  sprint: boolean;
  crouch: boolean;
}

const TOUCH_RING_R = 20;
const TOUCH_RING_CIRC = 2 * Math.PI * TOUCH_RING_R;

function makeEl<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

interface TouchAbilityButton {
  btn: HTMLButtonElement;
  ring: SVGCircleElement;
  cd: HTMLSpanElement;
  sub: HTMLSpanElement;
}

function createTouchAbilityBtn(
  id: string,
  label: string,
  onPress: () => void,
): TouchAbilityButton {
  const btn = makeEl('button', 'touch-btn touch-ability-btn');
  btn.type = 'button';
  btn.id = id;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.classList.add('touch-ability-svg');

  const track = document.createElementNS(svgNS, 'circle');
  track.setAttribute('cx', '24');
  track.setAttribute('cy', '24');
  track.setAttribute('r', String(TOUCH_RING_R));
  track.classList.add('touch-ring-track');

  const ring = document.createElementNS(svgNS, 'circle');
  ring.setAttribute('cx', '24');
  ring.setAttribute('cy', '24');
  ring.setAttribute('r', String(TOUCH_RING_R));
  ring.setAttribute('stroke-dasharray', String(TOUCH_RING_CIRC));
  ring.setAttribute('stroke-dashoffset', '0');
  ring.classList.add('touch-ring-fill');

  svg.append(track, ring);
  const lbl = makeEl('span', 'touch-ability-label', label);
  const cd = makeEl('span', 'touch-ability-cd', '');
  const sub = makeEl('span', 'touch-ability-sub', '');
  btn.append(svg, lbl, cd, sub);

  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onPress();
  });

  return { btn, ring, cd, sub };
}

function updateTouchAbilityBtn(
  slot: TouchAbilityButton,
  enabled: boolean,
  cooldownMs: number,
  maxCooldownMs: number,
  subText = '',
  highlight = false,
): void {
  slot.btn.disabled = !enabled;
  slot.btn.classList.toggle('cooling', enabled && cooldownMs > 0);
  slot.btn.classList.toggle('active', enabled && highlight);
  if (!enabled) {
    slot.cd.textContent = 'OFF';
    slot.ring.setAttribute('stroke-dashoffset', String(TOUCH_RING_CIRC));
    slot.sub.textContent = subText;
    return;
  }
  const ratio = clamp(cooldownMs / Math.max(1, maxCooldownMs), 0, 1);
  slot.ring.setAttribute('stroke-dashoffset', String(TOUCH_RING_CIRC * ratio));
  slot.cd.textContent = cooldownMs > 0 ? `${Math.ceil(cooldownMs / 1000)}s` : '';
  slot.sub.textContent = subText;
}

/**
 * Multi-touch virtual controls overlay: left joystick, right look-drag surface,
 * survivor action buttons, and Player Granny ability buttons with cooldown rings.
 */
export class TouchControls {
  readonly element: HTMLElement;
  private readonly callbacks: TouchControlsCallbacks;

  private readonly joyZone: HTMLElement;
  private readonly joyBase: HTMLElement;
  private readonly joyKnob: HTMLElement;
  private readonly lookZone: HTMLElement;

  private readonly survivorCluster: HTMLElement;
  private readonly grannyCluster: HTMLElement;

  private readonly sprintBtn: HTMLButtonElement;
  private readonly crouchBtn: HTMLButtonElement;
  private readonly interactBtn: HTMLButtonElement;
  private readonly interactSub: HTMLElement;
  private readonly flashlightBtn: HTMLButtonElement;
  private readonly dropBtn: HTMLButtonElement;
  private readonly throwBtn: HTMLButtonElement;

  private readonly gAttackBtn: HTMLButtonElement;
  private readonly gInteractBtn: HTMLButtonElement;
  private readonly gScentBtn: TouchAbilityButton;
  private readonly gLungeBtn: TouchAbilityButton;
  private readonly gTrapBtn: TouchAbilityButton;
  private readonly gLockBtn: TouchAbilityButton;

  private joyPointerId: number | null = null;
  private joyOriginX = 0;
  private joyOriginY = 0;
  private joyX = 0;
  private joyY = 0;

  private lookPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;
  private lookDeltaX = 0;
  private lookDeltaY = 0;

  private sprintToggled = false;
  private crouchToggled = false;
  private lastRadiusPx = 46;

  constructor(callbacks: TouchControlsCallbacks) {
    this.callbacks = callbacks;

    this.element = makeEl('div', 'touch-controls-layer size-medium');
    this.element.id = 'touch-controls-layer';

    // Look drag surface (covers the look half cleanly behind buttons)
    this.lookZone = makeEl('div', 'touch-look-zone');
    this.lookZone.id = 'touch-look-zone';
    this.lookZone.addEventListener('pointerdown', this.handleLookDown);
    this.lookZone.addEventListener('pointermove', this.handleLookMove);
    this.lookZone.addEventListener('pointerup', this.handleLookUp);
    this.lookZone.addEventListener('pointercancel', this.handleLookUp);

    // Virtual joystick
    this.joyZone = makeEl('div', 'touch-joy-zone');
    this.joyZone.id = 'touch-joy-zone';
    this.joyBase = makeEl('div', 'touch-joy-base');
    this.joyKnob = makeEl('div', 'touch-joy-knob');
    this.joyBase.appendChild(this.joyKnob);
    this.joyZone.appendChild(this.joyBase);

    this.joyZone.addEventListener('pointerdown', this.handleJoyDown);
    this.joyZone.addEventListener('pointermove', this.handleJoyMove);
    this.joyZone.addEventListener('pointerup', this.handleJoyUp);
    this.joyZone.addEventListener('pointercancel', this.handleJoyUp);

    // Survivor buttons cluster
    this.survivorCluster = makeEl('div', 'touch-action-cluster touch-survivor-cluster');

    this.interactBtn = makeEl('button', 'touch-btn touch-interact-btn');
    this.interactBtn.type = 'button';
    this.interactBtn.id = 'touch-btn-interact';
    const interactTitle = makeEl('span', 'touch-btn-title', 'USE');
    this.interactSub = makeEl('span', 'touch-btn-prompt', '');
    this.interactBtn.append(interactTitle, this.interactSub);
    let interactPointerId: number | null = null;
    this.interactBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      interactPointerId = e.pointerId;
      this.interactBtn.setPointerCapture?.(e.pointerId);
      this.callbacks.onHapticInteract();
      this.callbacks.onInteractDown();
      this.interactBtn.classList.add('pressed');
    });
    const endInteract = (e?: PointerEvent): void => {
      if (e && interactPointerId !== null && e.pointerId !== interactPointerId) return;
      if (interactPointerId !== null) {
        try {
          this.interactBtn.releasePointerCapture?.(interactPointerId);
        } catch {
          // Ignore if capture was already released.
        }
        interactPointerId = null;
      }
      this.interactBtn.classList.remove('pressed');
    this.gInteractBtn.classList.remove('pressed');
      this.callbacks.onInteractUp();
    };
    this.interactBtn.addEventListener('pointerup', endInteract);
    this.interactBtn.addEventListener('pointercancel', endInteract);
    this.interactBtn.addEventListener('lostpointercapture', () => endInteract());

    this.sprintBtn = makeEl('button', 'touch-btn touch-toggle-btn', 'Sprint');
    this.sprintBtn.type = 'button';
    this.sprintBtn.id = 'touch-btn-sprint';
    this.sprintBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.sprintToggled = !this.sprintToggled;
      if (this.sprintToggled) this.crouchToggled = false;
      this.syncToggleVisuals();
      this.callbacks.onHapticInteract();
    });

    this.crouchBtn = makeEl('button', 'touch-btn touch-toggle-btn', 'Crouch');
    this.crouchBtn.type = 'button';
    this.crouchBtn.id = 'touch-btn-crouch';
    this.crouchBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.crouchToggled = !this.crouchToggled;
      if (this.crouchToggled) this.sprintToggled = false;
      this.syncToggleVisuals();
      this.callbacks.onHapticInteract();
    });

    this.flashlightBtn = makeEl('button', 'touch-btn touch-toggle-btn', 'Light');
    this.flashlightBtn.type = 'button';
    this.flashlightBtn.id = 'touch-btn-flashlight';
    this.flashlightBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onFlashlightToggle();
      this.callbacks.onHapticInteract();
    });

    this.dropBtn = makeEl('button', 'touch-btn', 'Drop');
    this.dropBtn.type = 'button';
    this.dropBtn.id = 'touch-btn-drop';
    this.dropBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onDropItemNoise();
      this.callbacks.onHapticInteract();
    });

    this.throwBtn = makeEl('button', 'touch-btn', 'Throw');
    this.throwBtn.type = 'button';
    this.throwBtn.id = 'touch-btn-throw';
    this.throwBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onThrowNoiseMaker();
      this.callbacks.onHapticInteract();
    });

    this.survivorCluster.append(
      this.throwBtn,
      this.dropBtn,
      this.flashlightBtn,
      this.crouchBtn,
      this.sprintBtn,
      this.interactBtn,
    );

    // Player Granny buttons cluster
    this.grannyCluster = makeEl('div', 'touch-action-cluster touch-granny-cluster');
    this.grannyCluster.style.display = 'none';

    this.gAttackBtn = makeEl('button', 'touch-btn touch-attack-btn', 'ATTACK');
    this.gAttackBtn.type = 'button';
    this.gAttackBtn.id = 'touch-btn-attack';
    this.gAttackBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onAttack();
      this.callbacks.onHapticInteract();
    });

    this.gInteractBtn = makeEl('button', 'touch-btn', 'Door');
    this.gInteractBtn.type = 'button';
    this.gInteractBtn.id = 'touch-btn-granny-door';
    let gInteractPointerId: number | null = null;
    this.gInteractBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      gInteractPointerId = e.pointerId;
      this.gInteractBtn.setPointerCapture?.(e.pointerId);
      this.gInteractBtn.classList.add('pressed');
      this.callbacks.onInteractDown();
      this.callbacks.onHapticInteract();
    });
    const endGrannyInteract = (e?: PointerEvent): void => {
      if (e && gInteractPointerId !== null && e.pointerId !== gInteractPointerId) return;
      if (gInteractPointerId !== null) {
        try {
          this.gInteractBtn.releasePointerCapture?.(gInteractPointerId);
        } catch {
          // Ignore if capture was already released.
        }
        gInteractPointerId = null;
      }
      this.gInteractBtn.classList.remove('pressed');
      this.callbacks.onInteractUp();
    };
    this.gInteractBtn.addEventListener('pointerup', endGrannyInteract);
    this.gInteractBtn.addEventListener('pointercancel', endGrannyInteract);
    this.gInteractBtn.addEventListener('lostpointercapture', () => endGrannyInteract());

    this.gScentBtn = createTouchAbilityBtn('touch-btn-scent', 'Scent', () => {
      this.callbacks.onUseAbility('scent_pulse');
      this.callbacks.onHapticInteract();
    });
    this.gLungeBtn = createTouchAbilityBtn('touch-btn-lunge', 'Lunge', () => {
      this.callbacks.onUseAbility('lunge');
      this.callbacks.onHapticInteract();
    });
    this.gTrapBtn = createTouchAbilityBtn('touch-btn-trap', 'Trap', () => {
      this.callbacks.onUseAbility('bear_trap');
      this.callbacks.onHapticInteract();
    });
    this.gLockBtn = createTouchAbilityBtn('touch-btn-lock', 'Lock', () => {
      this.callbacks.onUseAbility('door_lock');
      this.callbacks.onHapticInteract();
    });

    this.grannyCluster.append(
      this.gScentBtn.btn,
      this.gLungeBtn.btn,
      this.gTrapBtn.btn,
      this.gLockBtn.btn,
      this.gInteractBtn,
      this.gAttackBtn,
    );

    this.element.append(
      this.lookZone,
      this.joyZone,
      this.survivorCluster,
      this.grannyCluster,
    );
  }

  private readonly handleJoyDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (this.joyPointerId !== null) return;
    this.joyPointerId = e.pointerId;
    this.joyZone.setPointerCapture?.(e.pointerId);
    const rect = this.joyBase.getBoundingClientRect();
    this.joyOriginX = rect.left + rect.width * 0.5;
    this.joyOriginY = rect.top + rect.height * 0.5;
    this.lastRadiusPx = Math.max(30, rect.width * 0.42);
    this.updateJoyFromPoint(e.clientX, e.clientY);
  };

  private readonly handleJoyMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return;
    e.preventDefault();
    this.updateJoyFromPoint(e.clientX, e.clientY);
  };

  private readonly handleJoyUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return;
    this.joyPointerId = null;
    this.joyX = 0;
    this.joyY = 0;
    this.joyKnob.style.transform = 'translate(-50%, -50%)';
  };

  private updateJoyFromPoint(x: number, y: number): void {
    const dx = x - this.joyOriginX;
    const dy = y - this.joyOriginY;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, this.lastRadiusPx);
    const nx = dist > 0.001 ? (dx / dist) * clampedDist : 0;
    const ny = dist > 0.001 ? (dy / dist) * clampedDist : 0;
    this.joyX = clamp(nx / this.lastRadiusPx, -1, 1);
    this.joyY = clamp(ny / this.lastRadiusPx, -1, 1);
    this.joyKnob.style.transform = `translate(calc(-50% + ${nx.toFixed(1)}px), calc(-50% + ${ny.toFixed(1)}px))`;
  }

  private readonly handleLookDown = (e: PointerEvent): void => {
    e.preventDefault();
    if (this.lookPointerId !== null) return;
    this.lookPointerId = e.pointerId;
    this.lookZone.setPointerCapture?.(e.pointerId);
    this.lookLastX = e.clientX;
    this.lookLastY = e.clientY;
  };

  private readonly handleLookMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.lookPointerId) return;
    e.preventDefault();
    this.lookDeltaX += e.clientX - this.lookLastX;
    this.lookDeltaY += e.clientY - this.lookLastY;
    this.lookLastX = e.clientX;
    this.lookLastY = e.clientY;
  };

  private readonly handleLookUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.lookPointerId) return;
    this.lookPointerId = null;
  };

  private syncToggleVisuals(): void {
    this.sprintBtn.classList.toggle('active', this.sprintToggled);
    this.crouchBtn.classList.toggle('active', this.crouchToggled);
  }

  consumeRawSnapshot(): TouchRawSnapshot {
    const snap: TouchRawSnapshot = {
      joyX: this.joyX,
      joyY: this.joyY,
      lookDx: this.lookDeltaX,
      lookDy: this.lookDeltaY,
      sprint: this.sprintToggled,
      crouch: this.crouchToggled,
    };
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    return snap;
  }

  resetTransient(): void {
    this.joyPointerId = null;
    this.lookPointerId = null;
    this.joyX = 0;
    this.joyY = 0;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.joyKnob.style.transform = 'translate(-50%, -50%)';
    this.interactBtn.classList.remove('pressed');
    this.callbacks.onInteractUp();
  }

  updateView(view: TouchControlsViewState): void {
    this.element.style.display = view.visible ? 'block' : 'none';
    this.element.classList.toggle('size-small', view.buttonSize === 'small');
    this.element.classList.toggle('size-medium', view.buttonSize === 'medium');
    this.element.classList.toggle('size-large', view.buttonSize === 'large');
    this.element.classList.toggle('left-handed', view.leftHanded);

    if (!view.visible) return;

    const isGranny = view.role === 'granny';
    this.survivorCluster.style.display = isGranny ? 'none' : 'grid';
    this.grannyCluster.style.display = isGranny ? 'grid' : 'none';

    if (!isGranny) {
      const promptText = view.hiding
        ? 'Exit Hide'
        : view.interactPrompt.replace(/^E:\s*/i, '').trim();
      this.interactSub.textContent = promptText;
      this.interactBtn.classList.toggle('has-prompt', Boolean(promptText));
      this.flashlightBtn.classList.toggle('active', view.flashlightOn);
      this.throwBtn.disabled = !view.hasNoiseMaker;
      this.syncToggleVisuals();
      return;
    }

    const ab = view.grannyAbilities;
    if (ab) {
      updateTouchAbilityBtn(
        this.gScentBtn,
        ab.scentPulseEnabled,
        ab.scentPulseCooldownMs,
        GRANNY_ABILITIES.scentPulse.cooldownMs,
      );
      updateTouchAbilityBtn(
        this.gLungeBtn,
        ab.lungeEnabled,
        ab.lungeCooldownMs,
        GRANNY_ABILITIES.lunge.cooldownMs,
        ab.lungeActive ? 'BOOST' : ab.lungeSlowed ? 'SLOW' : '',
        ab.lungeActive,
      );
      updateTouchAbilityBtn(
        this.gTrapBtn,
        ab.bearTrapEnabled,
        ab.trapCooldownMs,
        GRANNY_ABILITIES.bearTrap.cooldownMs,
        `${ab.trapCharges}/${ab.maxTraps}`,
      );
      updateTouchAbilityBtn(
        this.gLockBtn,
        ab.doorLockEnabled,
        ab.doorLockCooldownMs,
        GRANNY_ABILITIES.doorLock.cooldownMs,
      );
    }
  }

  dispose(): void {
    this.resetTransient();
    this.element.remove();
  }
}
