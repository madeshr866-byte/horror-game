import type { GameSettings } from '../settings/settingsStore.js';

export interface SettingsModalCallbacks {
  onChange: (next: GameSettings) => void;
  onClose: () => void;
  inMatch?: boolean;
  isHost?: boolean;
  reportContext?: {
    roomCode: string;
    mapId: string;
    matchNumber: number;
    pingMs: number;
    lossPct: number;
    snapAgeMs: number;
    bufferSize: number;
  };
  onReportProblem?: (note: string) => void;
  onOpenHowToPlay?: () => void;
  onReturnToLobby?: () => void;
  onLeaveRoom?: () => void;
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

export function createSettingsModal(
  initial: GameSettings,
  callbacks: SettingsModalCallbacks,
): HTMLElement {
  const current: GameSettings = { ...initial };
  const backdrop = makeEl('div', 'settings-backdrop');
  backdrop.id = 'settings-modal';
  backdrop.addEventListener('pointerdown', (e) => e.stopPropagation());
  backdrop.addEventListener('mousedown', (e) => e.stopPropagation());
  backdrop.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === backdrop) callbacks.onClose();
  });

  const card = makeEl('div', 'panel settings-card');
  const header = makeEl('div', 'settings-header');
  header.appendChild(
    makeEl('h2', 'panel-heading', callbacks.inMatch ? 'Paused · Settings' : 'Settings'),
  );
  const closeBtn = makeEl('button', 'btn btn-small btn-primary', callbacks.inMatch ? 'Resume' : 'Close');
  closeBtn.type = 'button';
  closeBtn.id = 'settings-close-btn';
  closeBtn.addEventListener('click', callbacks.onClose);
  header.appendChild(closeBtn);
  card.appendChild(header);

  if (callbacks.inMatch) {
    card.appendChild(
      makeEl(
        'p',
        'pause-live-note',
        'Match continues live on the server while this menu is open.',
      ),
    );
  }

  const addSlider = (
    id: string,
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    format: (v: number) => string,
    onInput: (v: number) => void,
  ): void => {
    const row = makeEl('div', 'setting-row');
    const top = makeEl('div', 'setting-top');
    const labelEl = makeEl('label', 'field-label', label);
    labelEl.htmlFor = id;
    const valEl = makeEl('span', 'setting-val', format(value));
    top.append(labelEl, valEl);

    const input = makeEl('input', 'setting-slider');
    input.id = id;
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.addEventListener('input', () => {
      const nextVal = Number(input.value);
      valEl.textContent = format(nextVal);
      onInput(nextVal);
      callbacks.onChange({ ...current });
    });

    row.append(top, input);
    card.appendChild(row);
  };

  addSlider('set-master-vol', 'Master Volume', current.masterVolume, 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, (v) => {
    current.masterVolume = v;
  });
  addSlider('set-sfx-vol', 'SFX Volume', current.sfxVolume, 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, (v) => {
    current.sfxVolume = v;
  });
  addSlider('set-music-vol', 'Music Volume', current.musicVolume, 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, (v) => {
    current.musicVolume = v;
  });
  addSlider('set-ambience-vol', 'Ambience Volume', current.ambienceVolume, 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`, (v) => {
    current.ambienceVolume = v;
  });
  addSlider('set-brightness', 'Brightness', current.brightness, 0.5, 1.8, 0.05, (v) => `${Math.round(v * 100)}%`, (v) => {
    current.brightness = v;
  });
  addSlider('set-sensitivity', 'Mouse Sensitivity', current.mouseSensitivity, 0.4, 2.0, 0.05, (v) => `${v.toFixed(2)}×`, (v) => {
    current.mouseSensitivity = v;
  });

  // Jump-scare toggle
  const jumpRow = makeEl('div', 'setting-toggle-row');
  jumpRow.appendChild(makeEl('span', 'field-label', 'Jump-Scare Camera Snap'));
  const jumpBtn = makeEl(
    'button',
    current.jumpScaresEnabled ? 'seg-btn active' : 'seg-btn',
    current.jumpScaresEnabled ? 'Enabled' : 'Disabled',
  );
  jumpBtn.type = 'button';
  jumpBtn.id = 'set-jumpscare-toggle';
  jumpBtn.addEventListener('click', () => {
    current.jumpScaresEnabled = !current.jumpScaresEnabled;
    jumpBtn.textContent = current.jumpScaresEnabled ? 'Enabled' : 'Disabled';
    jumpBtn.classList.toggle('active', current.jumpScaresEnabled);
    callbacks.onChange({ ...current });
  });
  jumpRow.appendChild(jumpBtn);
  card.appendChild(jumpRow);

  // Flashlight mode toggle
  const modeRow = makeEl('div', 'setting-toggle-row');
  modeRow.appendChild(makeEl('span', 'field-label', 'Flashlight Mode (F)'));
  const seg = makeEl('div', 'segmented');
  const toggleBtn = makeEl('button', current.flashlightMode === 'toggle' ? 'seg-btn active' : 'seg-btn', 'Toggle');
  toggleBtn.type = 'button';
  toggleBtn.id = 'set-flashlight-toggle';
  const holdBtn = makeEl('button', current.flashlightMode === 'hold' ? 'seg-btn active' : 'seg-btn', 'Hold');
  holdBtn.type = 'button';
  holdBtn.id = 'set-flashlight-hold';

  toggleBtn.addEventListener('click', () => {
    current.flashlightMode = 'toggle';
    toggleBtn.classList.add('active');
    holdBtn.classList.remove('active');
    callbacks.onChange({ ...current });
  });
  holdBtn.addEventListener('click', () => {
    current.flashlightMode = 'hold';
    holdBtn.classList.add('active');
    toggleBtn.classList.remove('active');
    callbacks.onChange({ ...current });
  });

  seg.append(toggleBtn, holdBtn);
  modeRow.appendChild(seg);
  card.appendChild(modeRow);

  // Graphics quality selector (Mobile / Low / Medium / High)
  const gfxRow = makeEl('div', 'setting-toggle-row');
  gfxRow.appendChild(makeEl('span', 'field-label', 'Graphics Quality'));
  const gfxSeg = makeEl('div', 'segmented');
  const gfxChoices: Array<{ key: GameSettings['graphicsQuality']; label: string }> = [
    { key: 'mobile', label: 'Mobile' },
    { key: 'low', label: 'Low' },
    { key: 'medium', label: 'Medium' },
    { key: 'high', label: 'High' },
  ];
  const gfxBtns: HTMLButtonElement[] = [];
  for (const choice of gfxChoices) {
    const btn = makeEl(
      'button',
      current.graphicsQuality === choice.key ? 'seg-btn active' : 'seg-btn',
      choice.label,
    );
    btn.type = 'button';
    btn.id = `set-gfx-${choice.key}`;
    btn.addEventListener('click', () => {
      current.graphicsQuality = choice.key;
      for (const other of gfxBtns) {
        other.classList.toggle('active', other === btn);
      }
      callbacks.onChange({ ...current });
    });
    gfxBtns.push(btn);
    gfxSeg.appendChild(btn);
  }
  gfxRow.appendChild(gfxSeg);
  card.appendChild(gfxRow);

  // 30 FPS cap & visible FPS counter
  const addBoolRow = (
    id: string,
    label: string,
    getVal: () => boolean,
    setVal: (next: boolean) => void,
    onLabel = 'On',
    offLabel = 'Off',
  ): void => {
    const row = makeEl('div', 'setting-toggle-row');
    row.appendChild(makeEl('span', 'field-label', label));
    const btn = makeEl('button', getVal() ? 'seg-btn active' : 'seg-btn', getVal() ? onLabel : offLabel);
    btn.type = 'button';
    btn.id = id;
    btn.addEventListener('click', () => {
      const next = !getVal();
      setVal(next);
      btn.textContent = next ? onLabel : offLabel;
      btn.classList.toggle('active', next);
      callbacks.onChange({ ...current });
    });
    row.appendChild(btn);
    card.appendChild(row);
  };

  addBoolRow('set-fps-cap', '30 FPS Cap (Battery Saver)', () => current.fpsCap30, (v) => {
    current.fpsCap30 = v;
  });
  addBoolRow('set-show-fps', 'Show FPS Counter', () => current.showFpsCounter, (v) => {
    current.showFpsCounter = v;
  });

  // Mobile Touch Controls Settings
  addSlider(
    'set-touch-sens',
    'Touch Look Sensitivity',
    current.touchSensitivity,
    0.4,
    2.0,
    0.05,
    (v) => `${v.toFixed(2)}×`,
    (v) => {
      current.touchSensitivity = v;
    },
  );

  const btnSizeRow = makeEl('div', 'setting-toggle-row');
  btnSizeRow.appendChild(makeEl('span', 'field-label', 'Touch Button Size'));
  const btnSizeSeg = makeEl('div', 'segmented');
  const sizeBtns: HTMLButtonElement[] = [];
  for (const s of ['small', 'medium', 'large'] as const) {
    const btn = makeEl(
      'button',
      current.touchButtonSize === s ? 'seg-btn active' : 'seg-btn',
      s[0]!.toUpperCase() + s.slice(1),
    );
    btn.type = 'button';
    btn.id = `set-touch-size-${s}`;
    btn.addEventListener('click', () => {
      current.touchButtonSize = s;
      for (const other of sizeBtns) other.classList.toggle('active', other === btn);
      callbacks.onChange({ ...current });
    });
    sizeBtns.push(btn);
    btnSizeSeg.appendChild(btn);
  }
  btnSizeRow.appendChild(btnSizeSeg);
  card.appendChild(btnSizeRow);

  addBoolRow(
    'set-touch-left',
    'Left-Handed Touch Layout',
    () => current.touchLeftHanded,
    (v) => {
      current.touchLeftHanded = v;
    },
    'Mirrored',
    'Standard',
  );
  addBoolRow('set-haptics', 'Haptic Feedback (Vibrate)', () => current.hapticsEnabled, (v) => {
    current.hapticsEnabled = v;
  });

  if (callbacks.inMatch) {
    if (callbacks.onReportProblem && callbacks.reportContext) {
      const ctx = callbacks.reportContext;
      const reportWrap = makeEl('div', 'pause-report-wrap');
      const reportBtn = makeEl('button', 'btn btn-small', 'Report a problem');
      reportBtn.type = 'button';
      reportBtn.id = 'pause-report-toggle-btn';

      const form = makeEl('form', 'pause-report-form');
      form.id = 'pause-report-form';
      form.style.display = 'none';
      const meta = makeEl(
        'div',
        'pause-report-meta',
        `Room ${ctx.roomCode} · ${ctx.mapId} · Match #${Math.max(1, ctx.matchNumber)} · ${ctx.pingMs} ms / ${ctx.lossPct}% loss`,
      );
      const input = makeEl('input', 'text-input');
      input.id = 'pause-report-note-input';
      input.type = 'text';
      input.maxLength = 300;
      input.placeholder = 'Briefly describe what happened...';
      const sendRow = makeEl('div', 'pause-report-actions');
      const sendBtn = makeEl('button', 'btn btn-small btn-primary', 'Send Report');
      sendBtn.type = 'submit';
      sendBtn.id = 'pause-report-submit-btn';
      const statusEl = makeEl('span', 'pause-report-status', '');
      sendRow.append(statusEl, sendBtn);
      form.append(meta, input, sendRow);

      reportBtn.addEventListener('click', () => {
        const open = form.style.display !== 'none';
        form.style.display = open ? 'none' : 'flex';
        if (!open) input.focus();
      });
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const note = input.value.trim();
        if (!note) {
          statusEl.textContent = 'Enter a short note first.';
          return;
        }
        callbacks.onReportProblem?.(note);
        input.value = '';
        statusEl.textContent = 'Sent!';
        window.setTimeout(() => {
          form.style.display = 'none';
          statusEl.textContent = '';
        }, 900);
      });
      reportWrap.append(reportBtn, form);
      card.appendChild(reportWrap);
    }

    const pauseActions = makeEl('div', 'pause-actions');
    if (callbacks.onOpenHowToPlay) {
      const guideBtn = makeEl('button', 'btn btn-small', 'How to Play');
      guideBtn.type = 'button';
      guideBtn.id = 'pause-guide-btn';
      guideBtn.addEventListener('click', callbacks.onOpenHowToPlay);
      pauseActions.appendChild(guideBtn);
    }
    if (callbacks.isHost && callbacks.onReturnToLobby) {
      const lobbyBtn = makeEl('button', 'btn btn-small', 'Return to Lobby');
      lobbyBtn.type = 'button';
      lobbyBtn.id = 'pause-lobby-btn';
      lobbyBtn.addEventListener('click', () => {
        callbacks.onClose();
        callbacks.onReturnToLobby?.();
      });
      pauseActions.appendChild(lobbyBtn);
    }
    if (callbacks.onLeaveRoom) {
      const leaveBtn = makeEl('button', 'btn btn-small btn-kick', 'Leave Match');
      leaveBtn.type = 'button';
      leaveBtn.id = 'pause-leave-btn';
      leaveBtn.addEventListener('click', () => {
        callbacks.onClose();
        callbacks.onLeaveRoom?.();
      });
      pauseActions.appendChild(leaveBtn);
    }
    card.appendChild(pauseActions);
  }

  backdrop.appendChild(card);
  return backdrop;
}
