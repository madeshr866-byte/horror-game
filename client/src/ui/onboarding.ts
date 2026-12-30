import { isTouchDevice } from '../mobile/device.js';
import { FIRST_RUN_HINT_STORAGE_KEY } from '@escape/shared';
import type { EntityRole } from '@escape/shared';
import type { HudView } from './types.js';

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

export function isFirstRunDismissed(): boolean {
  try {
    return window.localStorage.getItem(FIRST_RUN_HINT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissFirstRunHint(): void {
  try {
    window.localStorage.setItem(FIRST_RUN_HINT_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors.
  }
}

export function createHowToPlayModal(onClose: () => void): HTMLElement {
  const backdrop = makeEl('div', 'settings-backdrop');
  backdrop.id = 'how-to-play-modal';
  backdrop.addEventListener('pointerdown', (e) => e.stopPropagation());
  backdrop.addEventListener('mousedown', (e) => e.stopPropagation());
  backdrop.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === backdrop) onClose();
  });

  const card = makeEl('div', 'panel guide-card');
  const header = makeEl('div', 'settings-header');
  header.appendChild(makeEl('h2', 'panel-heading', 'How to Play'));
  const closeBtn = makeEl('button', 'btn btn-small', 'Close');
  closeBtn.type = 'button';
  closeBtn.id = 'guide-close-btn';
  closeBtn.addEventListener('click', onClose);
  header.appendChild(closeBtn);
  card.appendChild(header);

  const sections = makeEl('div', 'guide-grid');

  // Survivor section
  const surv = makeEl('section', 'guide-section');
  surv.appendChild(makeEl('h3', 'guide-heading guide-survivor', 'Survivor Controls'));
  const survList = makeEl('ul', 'guide-list');
  const isTouch = isTouchDevice();
  for (const line of isTouch
    ? [
        'Left Thumb — Move joystick',
        'Right Thumb — Drag to look around',
        'Sprint — Toggle sprint (faster, drains stamina, loud footsteps)',
        'Crouch — Toggle crouch (silent footsteps, slower speed)',
        'USE — Interact (doors, items, objective stations, hiding spots)',
        'Hold USE — Disarm bear trap (2 s) or revive downed teammate (4 s)',
        'Light — Toggle flashlight (drains battery; makes you easier to spot)',
        'Drop — Drop first item (loud distraction noise)',
        'Throw — Throw Noise Maker item to lure Granny away',
        'Settings — Pause & adjust controls mid-match',
      ]
    : [
        'WASD + Mouse — Move & look (Click canvas to lock cursor)',
        'Shift — Sprint (faster, drains stamina, loud footsteps)',
        'C — Crouch (silent footsteps, slower speed)',
        'E — Interact (doors, items, objective stations, hiding spots)',
        'Hold E — Disarm bear trap (2 s) or revive downed teammate (4 s)',
        'F — Toggle flashlight (drains battery; makes you easier to spot)',
        'G — Drop first item (loud distraction noise)',
        'Right-Click — Throw Noise Maker item to lure Granny away',
        'P / Settings — Pause & adjust settings mid-match',
      ]) {
    survList.appendChild(makeEl('li', undefined, line));
  }
  surv.appendChild(survList);

  // Granny section
  const granny = makeEl('section', 'guide-section');
  granny.appendChild(makeEl('h3', 'guide-heading guide-granny', 'Granny Controls'));
  const grannyList = makeEl('ul', 'guide-list');
  for (const line of isTouch
    ? [
        'ATTACK — Strike nearby survivor',
        'Door — Open or close unlocked doors',
        'Scent — Scent Pulse (reveals nearest unhidden survivor, 25 s CD)',
        'Lunge — Speed burst +40% then brief slow (20 s CD)',
        'Trap — Place Bear Trap (up to 2; roots survivors 3 s)',
        'Lock — Seal a closed door for 10 s (30 s CD)',
        'Stare into an occupied hiding spot from <1.5 m for 2 s to reveal',
      ]
    : [
        'Left-Click / F — Attack nearby survivor',
        'E — Open or close unlocked doors',
        'Q — Scent Pulse (reveals nearest unhidden survivor, 25 s CD)',
        'Shift — Lunge (speed burst +40% then brief slow, 20 s CD)',
        'R — Bear Trap (place up to 2; roots survivors 3 s)',
        'T — Door Lock (seal a closed door for 10 s, 30 s CD)',
        'Stare into an occupied hiding spot from <1.5 m for 2 s to reveal',
      ]) {
    grannyList.appendChild(makeEl('li', undefined, line));
  }
  granny.appendChild(grannyList);

  sections.append(surv, granny);
  card.appendChild(sections);

  // Objective chain & tips
  const objBox = makeEl('div', 'guide-section');
  objBox.appendChild(makeEl('h3', 'guide-heading', 'Escape Objective Chain'));
  objBox.appendChild(
    makeEl(
      'p',
      'guide-copy',
      'Collect the required items (Fuses or Batteries) → Power the main station (Fuse Box / Generator / Server Terminal) → Complete the secondary step → Find the Exit Key / Keycard → Unlock the Exit and step inside the zone to escape.',
    ),
  );
  const tipsList = makeEl('ul', 'guide-list');
  for (const tip of [
    'Check the top-left Objective tracker even while spectating.',
    'Flashlight Cells refill your light automatically and do not occupy inventory slots.',
    'Map voting ties are broken randomly at match start; disconnected voters are ignored.',
  ]) {
    tipsList.appendChild(makeEl('li', undefined, tip));
  }
  objBox.appendChild(tipsList);
  card.appendChild(objBox);

  backdrop.appendChild(card);
  return backdrop;
}

export function createFirstRunHintOverlay(
  role: EntityRole,
  onDismiss: () => void,
): HTMLElement {
  const wrap = makeEl('div', 'first-run-hint');
  wrap.id = 'first-run-hint-overlay';
  wrap.addEventListener('pointerdown', (e) => e.stopPropagation());
  wrap.addEventListener('click', (e) => e.stopPropagation());

  const title = role === 'granny' ? 'First Match — You are Granny' : 'First Match — Quick Controls';
  const body =
    role === 'granny'
      ? (isTouchDevice() ? 'Hunt down survivors before they unlock the exit. Tap ATTACK to strike, use the ability buttons, and watch closed doors or hiding spots.' : 'Hunt down survivors before they unlock the exit. Attack with Click/F, use Q/Shift/R/T for abilities, and watch closed doors or hiding spots.')
      : (isTouchDevice() ? 'Tap Crouch to stay quiet, save Sprint for chases, tap Light for your flashlight, tap USE to interact or hide, and follow the Objective tracker to escape.' : 'Stay quiet with C (crouch), save Shift (sprint) for chases, toggle light with F, press E to interact/hide, and follow the top-left Objective tracker to escape.');

  const textCol = makeEl('div', 'first-run-copy');
  textCol.append(makeEl('strong', undefined, title), makeEl('span', undefined, body));

  const dismissBtn = makeEl('button', 'btn btn-small btn-primary', 'Got it');
  dismissBtn.type = 'button';
  dismissBtn.id = 'first-run-dismiss-btn';
  dismissBtn.addEventListener('pointerdown', () => {
    dismissFirstRunHint();
    onDismiss();
  });

  wrap.append(textCol, dismissBtn);
  return wrap;
}

/**
 * Picks a single non-intrusive contextual HUD hint based on live state.
 */
export function getContextualHint(view: HudView): string {
  let hint = desktopHint(view);
  if (!isTouchDevice()) return hint;
  const swaps: Array<[string, string]> = [['Press Q for Scent Pulse', 'Tap Scent'], ['Press R to', 'Tap Trap to'],
    ['Left-click or press F', 'Tap ATTACK'], ['Right-click to throw', 'Tap Throw to toss'],
    ['Press F to', 'Tap Light to'], ['Hold C to', 'Tap Crouch to'],
    ['Ease off Shift', 'Toggle Sprint off'], ['Press G to', 'Tap Drop to']];
  for (const [from, to] of swaps) hint = hint.replace(from, to);
  return hint;
}

function desktopHint(view: HudView): string {
  if (view.phase !== 'playing' || view.status !== 'alive' || view.hidingSpotId !== '') {
    return '';
  }

  if (view.role === 'granny') {
    if ((view.grannyAbilities?.scentPulseCooldownMs ?? 1) === 0 && view.grannyAbilities?.scentPulseEnabled) {
      return 'Tip: Press Q for Scent Pulse to locate the nearest unhidden survivor.';
    }
    if ((view.grannyAbilities?.activeTrapCount ?? 0) < (view.grannyAbilities?.maxTraps ?? 2) && view.grannyAbilities?.bearTrapEnabled) {
      return 'Tip: Press R to place a Bear Trap near doors or hiding spots.';
    }
    return 'Tip: Left-click or press F to strike survivors within range.';
  }

  if (view.inventory.some((i) => i.kind === 'noise_maker')) {
    return 'Tip: Right-click to throw your Noise Maker and lure Granny away.';
  }
  if (view.fearIntensity > 0.35) {
    return view.flashlightOn
      ? 'Tip: Press F to kill your flashlight and duck into a hiding spot!'
      : 'Tip: Hold C to crouch silently or break line of sight around loops.';
  }
  if (view.sprinting && view.stamina < 35) {
    return 'Tip: Ease off Shift to let stamina recover before the next chase.';
  }
  if (!view.flashlightOn && view.flashlightBattery > 40) {
    return 'Tip: Press F to toggle your flashlight in dark rooms (raises visibility).';
  }
  if (view.interactPrompt.toLowerCase().includes('hide')) {
    return 'Tip: Granny only reveals hidden players she saw enter or stares at closely for 2 s.';
  }
  if (!view.crouching) {
    return 'Tip: Hold C to crouch silently — footsteps make zero noise.';
  }
  return 'Tip: Press G to drop an item as a loud distraction.';
}
