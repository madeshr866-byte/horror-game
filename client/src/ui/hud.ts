import {
  FLASHLIGHT_MAX_BATTERY,
  GRANNY_ABILITIES,
  type ItemKind,
  MAX_INVENTORY_SIZE,
  SURVIVOR_MAX_STAMINA,
  SURVIVOR_STARTING_LIVES,
} from '@escape/shared';
import { canUseFullscreen, isTouchDevice, toggleFullscreen } from '../mobile/device.js';
import {
  createFirstRunHintOverlay,
  getContextualHint,
  isFirstRunDismissed,
} from './onboarding.js';
import type { HudView } from './types.js';

export interface HudCallbacks {
  onRequestLook: () => void;
  onRematch: () => void;
  onReturnToLobby: () => void;
  onLeaveRoom: () => void;
  onCycleSpectate: (delta: number) => void;
  onToggleDebug: () => void;
  onOpenSettings: () => void;
  onDebugGiveItem: (kind: ItemKind) => void;
  onToggleLatencySim: () => void;
}

export interface HudHandle {
  element: HTMLElement;
  update: (view: HudView) => void;
  triggerCaughtFlash: (
    livesRemaining: number,
    eliminated: boolean,
    durationMs: number,
  ) => void;
  triggerEliminationFade: () => void;
}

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

interface AbilityRingSlot {
  wrap: HTMLDivElement;
  ring: SVGCircleElement;
  cdText: HTMLSpanElement;
  subText: HTMLSpanElement;
}

const RING_RADIUS = 19;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function createAbilityRingSlot(id: string, keyLabel: string, nameLabel: string): AbilityRingSlot {
  const wrap = makeEl('div', 'ability-slot');
  wrap.id = id;

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.classList.add('ability-svg');

  const track = document.createElementNS(svgNS, 'circle');
  track.setAttribute('cx', '24');
  track.setAttribute('cy', '24');
  track.setAttribute('r', String(RING_RADIUS));
  track.classList.add('ability-ring-track');

  const ring = document.createElementNS(svgNS, 'circle');
  ring.setAttribute('cx', '24');
  ring.setAttribute('cy', '24');
  ring.setAttribute('r', String(RING_RADIUS));
  ring.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
  ring.setAttribute('stroke-dashoffset', '0');
  ring.classList.add('ability-ring-fill');

  svg.append(track, ring);

  const keyEl = makeEl('span', 'ability-key', keyLabel);
  const cdText = makeEl('span', 'ability-cd', '');
  const circleWrap = makeEl('div', 'ability-circle');
  circleWrap.append(svg, keyEl, cdText);

  const nameEl = makeEl('span', 'ability-name', nameLabel);
  const subText = makeEl('span', 'ability-sub', '');
  wrap.append(circleWrap, nameEl, subText);

  return { wrap, ring, cdText, subText };
}

function updateAbilityRing(
  slot: AbilityRingSlot,
  enabled: boolean,
  cooldownMs: number,
  maxCooldownMs: number,
  subText = '',
  highlight = false,
): void {
  slot.wrap.classList.toggle('disabled', !enabled);
  slot.wrap.classList.toggle('cooling', enabled && cooldownMs > 0);
  slot.wrap.classList.toggle('active', enabled && highlight);
  if (!enabled) {
    slot.cdText.textContent = 'OFF';
    slot.ring.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));
    slot.subText.textContent = subText;
    return;
  }
  const ratio = Math.max(0, Math.min(1, cooldownMs / Math.max(1, maxCooldownMs)));
  slot.ring.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE * ratio));
  slot.cdText.textContent = cooldownMs > 0 ? `${Math.ceil(cooldownMs / 1000)}s` : '';
  slot.subText.textContent = subText;
}

function formatTimer(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function createHud(initial: HudView, callbacks: HudCallbacks): HudHandle {
  const root = makeEl('div', 'hud-layer');

  // Fear vignette pulse (Granny proximity / chase)
  const fearVignette = makeEl('div', 'fear-vignette');
  fearVignette.id = 'hud-fear-vignette';

  // Elimination fade overlay
  const elimFade = makeEl('div', 'elim-fade');
  elimFade.id = 'hud-elim-fade';

  // Limited-visibility hiding-spot peek overlay
  const hideOverlay = makeEl('div', 'hide-overlay');
  hideOverlay.id = 'hud-hide-overlay';
  const hideCaption = makeEl('div', 'hide-caption', (isTouchDevice() ? 'HIDDEN · Tap USE to exit' : 'HIDDEN · Press E to exit'));
  hideOverlay.appendChild(hideCaption);

  // Red caught flash overlay
  const flashOverlay = makeEl('div', 'caught-flash');
  const caughtBanner = makeEl('div', 'caught-banner');
  const caughtTitle = makeEl('div', 'caught-title', 'CAUGHT');
  const caughtSubtitle = makeEl('div', 'caught-subtitle');
  caughtBanner.append(caughtTitle, caughtSubtitle);
  flashOverlay.appendChild(caughtBanner);

  // Pre-match Countdown & Role Reveal Overlay
  const countdownOverlay = makeEl('div', 'countdown-overlay');
  countdownOverlay.id = 'hud-countdown-overlay';
  const countdownMapEl = makeEl('div', 'countdown-map', '');
  const countdownRoleEl = makeEl('div', 'countdown-role', '');
  const countdownSubEl = makeEl('div', 'countdown-sub', '');
  const countdownNumEl = makeEl('div', 'countdown-number', '3');
  countdownOverlay.append(countdownMapEl, countdownRoleEl, countdownSubEl, countdownNumEl);

  // Status banner (Downed / Rooted / Stunned)
  const statusAlert = makeEl('div', 'status-alert');
  statusAlert.id = 'hud-status-alert';

  // Top bar
  const top = makeEl('div', 'hud-top');
  const leftStack = makeEl('div', 'hud-left-stack');
  const leftCluster = makeEl('div', 'hud-cluster');

  const rolePill = makeEl('span', 'hud-pill');
  rolePill.id = 'hud-role-badge';
  const mapPill = makeEl('span', 'hud-pill');
  const codePill = makeEl('span', 'hud-pill');
  const countPill = makeEl('span', 'hud-pill');
  const timerPill = makeEl('span', 'hud-pill hud-timer');
  timerPill.id = 'hud-match-timer';
  const stancePill = makeEl('span', 'hud-pill hud-stance');
  stancePill.id = 'hud-stance-badge';
  leftCluster.append(rolePill, mapPill, codePill, countPill, timerPill, stancePill);

  const objectivePill = makeEl('div', 'hud-pill hud-objective');
  objectivePill.id = 'hud-objective-pill';
  leftStack.append(leftCluster, objectivePill);

  const rightCluster = makeEl('div', 'hud-actions');
  const livesBox = makeEl('div', 'lives-box');
  livesBox.id = 'hud-lives-display';
  livesBox.appendChild(makeEl('span', 'lives-label', 'LIVES'));
  const livesPips: HTMLSpanElement[] = [];
  for (let i = 0; i < SURVIVOR_STARTING_LIVES; i += 1) {
    const pip = makeEl('span', 'life-pip');
    livesPips.push(pip);
    livesBox.appendChild(pip);
  }

  const fpsPill = makeEl('span', 'hud-pill hud-fps-pill', '');
  fpsPill.id = 'hud-fps-pill';
  fpsPill.style.display = 'none';

  const fsHudBtn = canUseFullscreen() ? makeEl('button', 'btn btn-small', '⛶') : null;
  if (fsHudBtn) {
    fsHudBtn.type = 'button';
    fsHudBtn.id = 'hud-fullscreen-btn';
    fsHudBtn.title = 'Fullscreen';
    fsHudBtn.setAttribute('aria-label', 'Toggle fullscreen');
    fsHudBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      void toggleFullscreen();
    });
  }

  const settingsBtn = makeEl('button', 'btn btn-small', isTouchDevice() ? 'Pause' : 'Pause (P)');
  settingsBtn.type = 'button';
  settingsBtn.id = 'hud-settings-btn';
  settingsBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    callbacks.onOpenSettings();
  });

  const debugBtn = makeEl('button', 'btn btn-small', isTouchDevice() ? 'Dbg' : 'Debug (` / F3)');
  debugBtn.type = 'button';
  debugBtn.id = 'hud-debug-toggle-btn';
  debugBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    callbacks.onToggleDebug();
  });

  const lobbyBtn = makeEl('button', 'btn btn-small', 'Lobby');
  lobbyBtn.type = 'button';
  lobbyBtn.id = 'hud-return-lobby-btn';
  lobbyBtn.addEventListener('click', callbacks.onReturnToLobby);

  const leaveBtn = makeEl('button', 'btn btn-small', 'Leave');
  leaveBtn.type = 'button';
  leaveBtn.id = 'hud-leave-room-btn';
  leaveBtn.addEventListener('click', callbacks.onLeaveRoom);

  rightCluster.append(livesBox, fpsPill);
  if (fsHudBtn) rightCluster.appendChild(fsHudBtn);
  rightCluster.append(settingsBtn, debugBtn, lobbyBtn, leaveBtn);
  top.append(leftStack, rightCluster);

  const rotateOverlay = makeEl('div', 'rotate-prompt-overlay');
  rotateOverlay.id = 'rotate-prompt-overlay';
  const rotateCard = makeEl('div', 'rotate-prompt-card');
  rotateCard.append(
    makeEl('div', 'rotate-icon', '📱↻'),
    makeEl('h2', 'rotate-title', 'Rotate to Landscape'),
    makeEl('p', 'panel-subcopy', 'Turn your phone sideways to play Granny Escape.'),
  );
  rotateOverlay.appendChild(rotateCard);

  const reticle = makeEl('div', 'reticle');
  const interactPrompt = makeEl('div', 'interact-prompt');
  interactPrompt.id = 'hud-interact-prompt';

  // Hold-interact / Disarm / Revive progress bar
  const holdWrap = makeEl('div', 'hold-progress-wrap');
  holdWrap.id = 'hud-hold-progress';
  const holdLabelEl = makeEl('div', 'hold-progress-label', '');
  const holdTrack = makeEl('div', 'hold-progress-track');
  const holdFill = makeEl('div', 'hold-progress-fill');
  holdTrack.appendChild(holdFill);
  holdWrap.append(holdLabelEl, holdTrack);

  // Bottom bar
  const bottomArea = makeEl('div', 'hud-bottom-stack');

  const contextualHintEl = makeEl('div', 'contextual-hint');
  contextualHintEl.id = 'hud-contextual-hint';

  const debugPanel = makeEl('div', 'debug-panel');
  debugPanel.id = 'hud-debug-panel';
  debugPanel.addEventListener('pointerdown', (e) => e.stopPropagation());
  debugPanel.addEventListener('mousedown', (e) => e.stopPropagation());
  debugPanel.addEventListener('click', (e) => e.stopPropagation());
  const debugTextWrap = makeEl('div', 'debug-lines');
  debugPanel.appendChild(debugTextWrap);

  // Strictly gated to Vite DEV builds only — removed completely from production bundles.
  let debugBtnRow: HTMLDivElement | null = null;
  let latencySimBtn: HTMLButtonElement | null = null;
  if (import.meta.env.DEV) {
    debugBtnRow = makeEl('div', 'debug-btn-row');
    const specs: Array<{ id: string; text: string; kind: ItemKind }> = [
      { id: 'debug-give-fuse-btn', text: '+ Fuse', kind: 'fuse' },
      { id: 'debug-give-battery-btn', text: '+ Battery', kind: 'battery' },
      { id: 'debug-give-cell-btn', text: '+ Cell', kind: 'cell' },
      { id: 'debug-give-noise-btn', text: '+ Noise', kind: 'noise_maker' },
      { id: 'debug-give-key-btn', text: '+ Exit Key', kind: 'key' },
    ];
    for (const s of specs) {
      const btn = makeEl('button', 'btn btn-small debug-give-btn', s.text);
      btn.type = 'button';
      btn.id = s.id;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        callbacks.onDebugGiveItem(s.kind);
      });
      debugBtnRow.appendChild(btn);
    }
    debugPanel.appendChild(debugBtnRow);

    const netSimRow = makeEl('div', 'debug-btn-row');
    latencySimBtn = makeEl('button', 'btn btn-small debug-give-btn', 'Latency Sim: OFF');
    latencySimBtn.type = 'button';
    latencySimBtn.id = 'debug-latency-sim-btn';
    latencySimBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onToggleLatencySim();
    });
    netSimRow.appendChild(latencySimBtn);
    debugPanel.appendChild(netSimRow);
  }

  // Player Granny Ability Bar with cooldown rings + trap counter
  const abilityBar = makeEl('div', 'ability-bar');
  abilityBar.id = 'hud-ability-bar';
  const scentSlot = createAbilityRingSlot('ability-scent', 'Q', 'Scent');
  const lungeSlot = createAbilityRingSlot('ability-lunge', 'Shift', 'Lunge');
  const trapSlot = createAbilityRingSlot('ability-trap', 'R', 'Trap');
  const lockSlot = createAbilityRingSlot('ability-lock', 'T', 'Lock');
  const trapCounter = makeEl('div', 'trap-counter', 'TRAPS 0/2');
  trapCounter.id = 'hud-trap-counter';
  abilityBar.append(scentSlot.wrap, lungeSlot.wrap, trapSlot.wrap, lockSlot.wrap, trapCounter);

  const metersRow = makeEl('div', 'meters-row');

  const staminaWrap = makeEl('div', 'stamina-wrap');
  staminaWrap.id = 'hud-stamina-wrap';
  const staminaHeader = makeEl('div', 'stamina-header');
  staminaHeader.appendChild(makeEl('span', undefined, 'STAMINA'));
  const staminaValue = makeEl('span', undefined, '100%');
  staminaHeader.appendChild(staminaValue);
  const staminaTrack = makeEl('div', 'stamina-track');
  const staminaFill = makeEl('div', 'stamina-fill');
  staminaTrack.appendChild(staminaFill);
  staminaWrap.append(staminaHeader, staminaTrack);

  const flashlightWrap = makeEl('div', 'stamina-wrap');
  flashlightWrap.id = 'hud-flashlight-wrap';
  const flashlightHeader = makeEl('div', 'stamina-header');
  const flashlightLabel = makeEl('span', undefined, (isTouchDevice() ? 'LIGHT OFF' : 'LIGHT (F) OFF'));
  const flashlightValue = makeEl('span', undefined, '100%');
  flashlightHeader.append(flashlightLabel, flashlightValue);
  const flashlightTrack = makeEl('div', 'stamina-track');
  const flashlightFill = makeEl('div', 'stamina-fill flashlight-fill');
  flashlightTrack.appendChild(flashlightFill);
  flashlightWrap.append(flashlightHeader, flashlightTrack);

  metersRow.append(staminaWrap, flashlightWrap);

  const inventoryBar = makeEl('div', 'inventory-bar');
  inventoryBar.id = 'hud-inventory-bar';

  const spectateBar = makeEl('div', 'spectate-bar');
  spectateBar.id = 'hud-spectate-bar';
  const prevSpecBtn = makeEl('button', 'btn btn-small', (isTouchDevice() ? 'Prev' : 'Prev (Q)'));
  prevSpecBtn.type = 'button';
  prevSpecBtn.id = 'spectate-prev-btn';
  prevSpecBtn.addEventListener('click', () => callbacks.onCycleSpectate(-1));
  const specLabel = makeEl('span', 'spectate-label', 'Spectating');
  const nextSpecBtn = makeEl('button', 'btn btn-small', (isTouchDevice() ? 'Next' : 'Next (E)'));
  nextSpecBtn.type = 'button';
  nextSpecBtn.id = 'spectate-next-btn';
  nextSpecBtn.addEventListener('click', () => callbacks.onCycleSpectate(1));
  spectateBar.append(prevSpecBtn, specLabel, nextSpecBtn);

  const banner = makeEl('button', 'look-banner');
  banner.type = 'button';
  banner.id = 'pointer-lock-banner';
  banner.addEventListener('click', callbacks.onRequestLook);

  bottomArea.append(
    debugPanel,
    contextualHintEl,
    spectateBar,
    abilityBar,
    metersRow,
    inventoryBar,
    banner,
  );

  // Post-match overlay with stats table & Rematch / Return to Lobby / Leave
  const endOverlay = makeEl('div', 'match-end-overlay');
  endOverlay.id = 'match-end-overlay';
  const endCard = makeEl('div', 'panel match-end-card');
  const endHeading = makeEl('h2', 'match-end-title', 'MATCH OVER');
  const endMeta = makeEl('p', 'panel-subcopy');
  const endReason = makeEl('p', 'panel-subcopy');
  const statsTable = makeEl('table', 'stats-table');
  const thead = makeEl('thead');
  const hrow = makeEl('tr');
  for (const col of ['Player', 'Role', 'Status', 'Survived', 'Items', 'Caught', 'Escapes']) {
    hrow.appendChild(makeEl('th', undefined, col));
  }
  thead.appendChild(hrow);
  const statsBody = makeEl('tbody');
  statsBody.id = 'match-end-stats-body';
  statsTable.append(thead, statsBody);

  const endActions = makeEl('div', 'footer-actions');
  const endRematchBtn = makeEl('button', 'btn btn-primary', 'Rematch');
  endRematchBtn.type = 'button';
  endRematchBtn.id = 'match-end-rematch-btn';
  endRematchBtn.addEventListener('click', callbacks.onRematch);

  const endLobbyBtn = makeEl('button', 'btn', 'Return to Lobby');
  endLobbyBtn.type = 'button';
  endLobbyBtn.id = 'match-end-lobby-btn';
  endLobbyBtn.addEventListener('click', callbacks.onReturnToLobby);

  const endLeaveBtn = makeEl('button', 'btn', 'Leave Room');
  endLeaveBtn.type = 'button';
  endLeaveBtn.id = 'match-end-leave-btn';
  endLeaveBtn.addEventListener('click', callbacks.onLeaveRoom);

  endActions.append(endRematchBtn, endLobbyBtn, endLeaveBtn);
  endCard.append(endHeading, endMeta, endReason, statsTable, endActions);
  endOverlay.appendChild(endCard);

  root.append(
    fearVignette,
    elimFade,
    hideOverlay,
    flashOverlay,
    countdownOverlay,
    top,
    statusAlert,
    reticle,
    interactPrompt,
    holdWrap,
    bottomArea,
    endOverlay,
    rotateOverlay,
  );

  let flashTimer: number | null = null;
  let lastSummaryKey = '';
  let lastInventoryKey = '';
  let firstRunEl: HTMLElement | null = null;
  let firstRunShownForRole: string | null = null;

  const triggerCaughtFlash = (
    livesRemaining: number,
    eliminated: boolean,
    durationMs: number,
  ): void => {
    if (flashTimer !== null) {
      window.clearTimeout(flashTimer);
      flashTimer = null;
    }
    caughtTitle.textContent = eliminated ? 'ELIMINATED' : 'CAUGHT!';
    caughtSubtitle.textContent = eliminated
      ? 'No lives remaining · entering spectator mode'
      : `Lives remaining: ${livesRemaining} · respawning farthest from Granny...`;
    flashOverlay.classList.add('active');

    flashTimer = window.setTimeout(() => {
      flashOverlay.classList.remove('active');
      flashTimer = null;
    }, Math.max(800, durationMs));
  };

  const triggerEliminationFade = (): void => {
    elimFade.classList.add('active');
    window.setTimeout(() => {
      elimFade.classList.remove('active');
    }, 900);
  };

  const update = (view: HudView): void => {
    rolePill.textContent = `ROLE: ${view.role.toUpperCase()}`;
    rolePill.className =
      view.role === 'granny'
        ? 'hud-pill hud-role-granny'
        : 'hud-pill hud-role-survivor';

    mapPill.textContent = view.mapName;
    codePill.textContent = `CODE ${view.roomCode}`;
    const modeLabel = view.grannyMode === 'ai' ? 'AI Granny' : 'Player Granny';
    countPill.textContent = `${view.playerCount} players · ${modeLabel}`;

    const isCountdown = view.phase === 'countdown';
    countdownOverlay.classList.toggle('visible', isCountdown);
    if (isCountdown) {
      countdownMapEl.textContent = `${view.mapName} · ${view.mapTheme.toUpperCase()} · ${view.mapSizeLabel}`;
      countdownRoleEl.textContent = view.role === 'granny' ? 'YOU ARE GRANNY' : 'SURVIVE';
      countdownRoleEl.className =
        view.role === 'granny' ? 'countdown-role granny' : 'countdown-role survivor';
      countdownSubEl.textContent =
        view.role === 'granny'
          ? 'Stop all survivors from unlocking the exit.'
          : 'Complete the objectives and escape before Granny catches you.';
      countdownNumEl.textContent = String(Math.max(1, Math.ceil(view.countdownRemainingSec)));
    }

    // First-run dismissible hint overlay (localStorage remembered)
    if (
      view.phase === 'playing' &&
      !isFirstRunDismissed() &&
      firstRunShownForRole !== `${view.matchNumber}:${view.role}`
    ) {
      firstRunEl?.remove();
      firstRunShownForRole = `${view.matchNumber}:${view.role}`;
      firstRunEl = createFirstRunHintOverlay(view.role, () => {
        firstRunEl?.remove();
        firstRunEl = null;
      });
      root.appendChild(firstRunEl);
    }

    if (firstRunEl) firstRunEl.style.display = view.phase === 'playing' ? '' : 'none';
    const showTimer = view.phase === 'playing' && view.matchTimerRemainingSec > 0;
    timerPill.style.display = showTimer ? '' : 'none';
    if (showTimer) {
      timerPill.textContent = `TIME ${formatTimer(view.matchTimerRemainingSec)}`;
      timerPill.classList.toggle('urgent', view.matchTimerRemainingSec <= 30);
    }

    const isSpectating =
      (view.status === 'eliminated' || view.status === 'escaped') &&
      view.phase === 'playing';

    // Spectators keep seeing the Objective HUD so they can follow match progress.
    const showObjective =
      view.phase === 'playing' &&
      (view.role === 'survivor' || isSpectating) &&
      view.objectiveLabel.length > 0;
    objectivePill.style.display = showObjective ? '' : 'none';
    if (showObjective) {
      objectivePill.textContent = `OBJECTIVE: ${view.objectiveLabel}`;
    }

    // Status alert for Downed / Rooted / Granny Stunned
    if (view.phase === 'playing' && view.status === 'downed') {
      statusAlert.style.display = '';
      statusAlert.className = 'status-alert downed';
      statusAlert.textContent = `DOWNED · ${view.downedRemainingSec}s left · Wait for teammate to hold ${isTouchDevice() ? 'USE' : 'E'}`;
    } else if (view.phase === 'playing' && view.rooted && view.role === 'survivor') {
      statusAlert.style.display = '';
      statusAlert.className = 'status-alert rooted';
      statusAlert.textContent = 'TRAPPED! Rooted by Bear Trap...';
    } else if (
      view.phase === 'playing' &&
      view.role === 'granny' &&
      (view.grannyAbilities?.stunnedRemainingMs ?? 0) > 0
    ) {
      statusAlert.style.display = '';
      statusAlert.className = 'status-alert stunned';
      statusAlert.textContent = `STUNNED (${Math.ceil((view.grannyAbilities?.stunnedRemainingMs ?? 0) / 1000)}s)`;
    } else {
      statusAlert.style.display = 'none';
    }

    const showHold = view.phase === 'playing' && view.holdProgress > 0 && view.holdLabel.length > 0;
    holdWrap.style.display = showHold ? 'flex' : 'none';
    if (showHold) {
      holdLabelEl.textContent = view.holdLabel;
      holdFill.style.width = `${Math.round(Math.min(1, view.holdProgress) * 100)}%`;
    }

    const showAbilityBar =
      view.phase === 'playing' &&
      view.role === 'granny' &&
      view.grannyAbilities !== null;
    abilityBar.style.display = showAbilityBar ? 'flex' : 'none';
    if (showAbilityBar && view.grannyAbilities) {
      const ab = view.grannyAbilities;
      updateAbilityRing(
        scentSlot,
        ab.scentPulseEnabled,
        ab.scentPulseCooldownMs,
        GRANNY_ABILITIES.scentPulse.cooldownMs,
      );
      updateAbilityRing(
        lungeSlot,
        ab.lungeEnabled,
        ab.lungeCooldownMs,
        GRANNY_ABILITIES.lunge.cooldownMs,
        ab.lungeActive ? 'BOOST' : ab.lungeSlowed ? 'SLOW' : '',
        ab.lungeActive,
      );
      updateAbilityRing(
        trapSlot,
        ab.bearTrapEnabled,
        ab.trapCooldownMs,
        GRANNY_ABILITIES.bearTrap.cooldownMs,
        `${ab.trapCharges} rdy`,
      );
      updateAbilityRing(
        lockSlot,
        ab.doorLockEnabled,
        ab.doorLockCooldownMs,
        GRANNY_ABILITIES.doorLock.cooldownMs,
      );
      trapCounter.textContent = `TRAPS ${ab.activeTrapCount}/${ab.maxTraps}`;
    }

    const showStance =
      view.role === 'survivor' && view.status === 'alive' && view.hidingSpotId === '' && view.phase === 'playing';
    if (showStance && view.sprinting) {
      stancePill.textContent = 'SPRINTING';
      stancePill.className = 'hud-pill hud-stance active-sprint';
      stancePill.style.display = '';
    } else if (showStance && view.crouching) {
      stancePill.textContent = 'CROUCH (SILENT)';
      stancePill.className = 'hud-pill hud-stance active-crouch';
      stancePill.style.display = '';
    } else {
      stancePill.style.display = 'none';
    }

    // Pulsing vignette scaled by Granny proximity / chase fear intensity
    const vignetteOpacity =
      view.phase === 'playing' && view.role === 'survivor' && view.status === 'alive'
        ? Math.min(0.82, view.fearIntensity * 0.85)
        : 0;
    fearVignette.style.opacity = vignetteOpacity.toFixed(2);
    fearVignette.classList.toggle('pulsing', vignetteOpacity > 0.15);

    const isHidden =
      view.phase === 'playing' && view.status === 'alive' && view.hidingSpotId !== '';
    hideOverlay.className = isHidden
      ? `hide-overlay active kind-${view.hidingSpotKind || 'closet'}`
      : 'hide-overlay';
    if (isHidden) {
      hideCaption.textContent = `HIDDEN (${view.hidingSpotKind || 'spot'}) · ${isTouchDevice() ? 'Tap USE' : 'Press E'} to exit`;
    }

    const showPrompt =
      view.phase === 'playing' &&
      view.status === 'alive' &&
      view.interactPrompt.length > 0;
    interactPrompt.style.display = showPrompt ? '' : 'none';
    if (showPrompt) {
      interactPrompt.textContent = view.interactPrompt;
    }

    const hint = getContextualHint(view);
    contextualHintEl.style.display = hint ? '' : 'none';
    if (hint) {
      contextualHintEl.textContent = hint;
    }

    livesBox.style.display = view.role === 'survivor' ? 'inline-flex' : 'none';
    const maxLivesToShow = Math.max(SURVIVOR_STARTING_LIVES, view.lives);
    while (livesPips.length < maxLivesToShow) {
      const pip = makeEl('span', 'life-pip');
      livesPips.push(pip);
      livesBox.appendChild(pip);
    }
    for (let i = 0; i < livesPips.length; i += 1) {
      livesPips[i]!.style.display = i < Math.max(SURVIVOR_STARTING_LIVES, view.lives) ? '' : 'none';
      livesPips[i]!.classList.toggle('lost', i >= view.lives);
    }

    const showInventory =
      view.role === 'survivor' && view.status === 'alive' && view.phase === 'playing';
    inventoryBar.style.display = showInventory ? 'inline-flex' : 'none';
    if (showInventory) {
      const invKey = JSON.stringify(view.inventory);
      if (invKey !== lastInventoryKey) {
        lastInventoryKey = invKey;
        const slots: HTMLElement[] = [];
        for (let i = 0; i < MAX_INVENTORY_SIZE; i += 1) {
          const item = view.inventory[i];
          const slot = makeEl('div', item ? 'inv-slot filled' : 'inv-slot');
          if (item) {
            const dot = makeEl('span', 'swatch');
            dot.style.backgroundColor = `#${item.colorHex.toString(16).padStart(6, '0')}`;
            slot.append(dot, makeEl('span', undefined, item.name));
          } else {
            slot.appendChild(makeEl('span', 'inv-empty', `Slot ${i + 1}`));
          }
          slots.push(slot);
        }
        inventoryBar.replaceChildren(...slots);
      }
    }

    const showMeters =
      view.role === 'survivor' &&
      view.status === 'alive' &&
      view.phase === 'playing' &&
      !isHidden;
    metersRow.style.display = showMeters ? 'flex' : 'none';
    const stamPct = Math.round(
      Math.max(0, Math.min(100, (view.stamina / SURVIVOR_MAX_STAMINA) * 100)),
    );
    staminaValue.textContent = `${stamPct}%`;
    staminaFill.style.width = `${stamPct}%`;
    staminaFill.classList.toggle('low', stamPct < 20);

    const batPct = Math.round(
      Math.max(0, Math.min(100, (view.flashlightBattery / FLASHLIGHT_MAX_BATTERY) * 100)),
    );
    flashlightLabel.textContent = (view.flashlightOn ? 'LIGHT ON' : 'LIGHT OFF');
    flashlightValue.textContent = `${batPct}%`;
    flashlightFill.style.width = `${batPct}%`;
    flashlightFill.classList.toggle('active', view.flashlightOn);
    flashlightFill.classList.toggle('low', batPct < 20);

    spectateBar.style.display = isSpectating ? 'inline-flex' : 'none';
    if (isSpectating) {
      const prefix = view.status === 'escaped' ? 'ESCAPED' : 'ELIMINATED';
      const roleTag = view.spectatingRole ? ` (${view.spectatingRole})` : '';
      specLabel.textContent = view.spectatingName
        ? `${prefix} · Spectating ${view.spectatingName}${roleTag}`
        : `${prefix} · Spectating`;
    }

    fpsPill.style.display = view.showFpsCounter ? '' : 'none';
    if (view.showFpsCounter) {
      fpsPill.textContent = `${view.debugFps} FPS`;
    }

    const touchMode = isTouchDevice();
    banner.textContent =
      view.role === 'granny'
        ? 'Click lock · Click/F attack · Q Scent · Shift Lunge · R Trap · T Lock · E Door · P Pause'
        : import.meta.env.DEV
          ? 'Click lock · E interact · Right-click throw · F light · G drop · Shift sprint · C crouch · P Pause · F4 item'
          : 'Click lock · E interact · Right-click throw · F light · G drop · Shift sprint · C crouch · P Pause';
    banner.classList.toggle(
      'hidden',
      touchMode ||
        view.pointerLocked ||
        isCountdown ||
        view.phase === 'ended' ||
        isSpectating ||
        isHidden ||
        view.status === 'downed',
    );
    reticle.style.display =
      view.phase === 'playing' && view.status === 'alive' && !isHidden ? '' : 'none';

    debugPanel.style.display = view.debugEnabled ? 'flex' : 'none';
    if (debugBtnRow) {
      debugBtnRow.style.display = view.role === 'survivor' ? 'flex' : 'none';
    }
    if (latencySimBtn) {
      latencySimBtn.textContent = view.latencySimEnabled
        ? 'Latency Sim: ON (150ms + 5% loss)'
        : 'Latency Sim: OFF';
      latencySimBtn.classList.toggle('active', view.latencySimEnabled);
    }
    if (view.debugEnabled) {
      const title = import.meta.env.DEV ? 'DEBUG (` / F3) · F4 Give Item' : 'DEBUG (` / F3)';
      debugTextWrap.replaceChildren(
        makeEl('div', 'debug-title', title),
        makeEl('div', 'debug-line', `Quality: ${view.debugQualityLabel}`),
        makeEl(
          'div',
          'debug-line',
          `Perf: ${view.debugFps} FPS · ${view.debugDrawCalls} draws · ${view.debugTriangles.toLocaleString()} tris · Lights ${view.debugActiveLights}/${view.debugTotalLights}`,
        ),
        makeEl(
          'div',
          'debug-line',
          `Net: ${view.netPingMs} ms · loss ${view.netLossPct}% · snap ${view.netSnapAgeMs} ms · buf ${view.netBufferSize}`,
        ),
        makeEl('div', 'debug-line', `Rooms: ${view.debugRooms || '-'}`),
        makeEl('div', 'debug-line', `AI State: ${view.debugAiState.toUpperCase()}`),
        makeEl('div', 'debug-line', `Objective: ${view.objectiveLabel || '-'}`),
        makeEl('div', 'debug-line', `NavGrid: ${view.debugGridInfo}`),
        makeEl('div', 'debug-line', `Path Nodes: ${view.debugPathNodes} · Noises: ${view.debugActiveNoises}`),
        makeEl('div', 'debug-line', `Doors: ${view.debugDoors || '-'}`),
        makeEl('div', 'debug-line', `Hide: ${view.debugSpots || '-'}`),
        makeEl('div', 'debug-line', `Items: ${view.debugItems || '-'}`),
        makeEl('div', 'debug-line', `Pos: ${view.debugCoords}`),
      );
    }

    lobbyBtn.style.display = view.isHost && view.phase !== 'ended' ? '' : 'none';

    const isEnded = view.phase === 'ended';
    endOverlay.classList.toggle('visible', isEnded);
    if (isEnded) {
      const survivorsWon = view.winner === 'survivors';
      endHeading.textContent = survivorsWon ? 'SURVIVORS ESCAPE' : 'GRANNY WINS';
      endHeading.className = survivorsWon
        ? 'match-end-title survivors-win'
        : 'match-end-title';
      endMeta.textContent = `Match #${Math.max(1, view.matchNumber)} · ${view.mapName} · ${view.grannyMode === 'player' ? 'Player Granny (rotates on Rematch)' : 'AI Granny'}`;
      endReason.textContent = view.endReason || 'Match concluded.';
      endRematchBtn.style.display = view.isHost ? '' : 'none';
      endLobbyBtn.style.display = view.isHost ? '' : 'none';

      const summaryKey = JSON.stringify(view.matchPlayers);
      if (summaryKey !== lastSummaryKey) {
        lastSummaryKey = summaryKey;
        const rows: HTMLElement[] = [];
        for (const p of view.matchPlayers) {
          const tr = makeEl('tr');
          tr.appendChild(makeEl('td', 'stats-name', p.name));
          tr.appendChild(
            makeEl('td', undefined, p.role === 'granny' ? 'Granny' : 'Survivor'),
          );
          const statusLabel =
            p.role === 'granny'
              ? view.winner === 'granny'
                ? 'WIN'
                : 'DEFEAT'
              : p.status === 'escaped'
                ? 'ESCAPED'
                : p.status === 'eliminated'
                  ? 'ELIMINATED'
                  : p.status === 'downed'
                    ? 'DOWNED'
                    : `${p.lives} LIVES`;
          tr.appendChild(makeEl('td', undefined, statusLabel));
          tr.appendChild(
            makeEl('td', 'stats-num', p.role === 'survivor' ? formatTimer(p.timeSurvivedSec) : '—'),
          );
          tr.appendChild(
            makeEl('td', 'stats-num', p.role === 'survivor' ? String(p.itemsFound) : '—'),
          );
          tr.appendChild(
            makeEl('td', 'stats-num', p.role === 'survivor' ? String(p.timesCaught) : '—'),
          );
          tr.appendChild(
            makeEl('td', 'stats-num', p.role === 'survivor' ? String(p.escapes) : '—'),
          );
          rows.push(tr);
        }
        statsBody.replaceChildren(...rows);
      }
    }
  };

  update(initial);
  return { element: root, update, triggerCaughtFlash, triggerEliminationFade };
}
