import {
  MATCH_DIFFICULTY_PRESETS,
  MATCH_SETTINGS_LIMITS,
  type MatchDifficultyPreset,
  type MatchSettings,
  cloneMatchSettings,
} from '@escape/shared';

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

function formatTimerOption(sec: number): string {
  if (sec <= 0) return 'Off';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem === 0 ? `${m}m` : `${m}m ${rem}s`;
}

export function renderMatchSettingsPanel(
  settings: MatchSettings,
  isHost: boolean,
  onUpdate: (next: MatchSettings) => void,
): HTMLElement {
  const box = makeEl('div', 'match-settings-panel');
  const header = makeEl('div', 'match-settings-header');
  header.appendChild(
    makeEl(
      'span',
      'field-label',
      isHost ? 'Match Settings (Host Only)' : 'Active Match Settings',
    ),
  );
  const badge = makeEl(
    'span',
    'meta-tag',
    `PRESET: ${settings.preset.toUpperCase()}`,
  );
  badge.id = 'match-settings-preset-badge';
  header.appendChild(badge);
  box.appendChild(header);

  // Active summary visible to everyone
  const enabledList = [
    settings.abilitiesEnabled.scentPulse ? 'Scent' : null,
    settings.abilitiesEnabled.lunge ? 'Lunge' : null,
    settings.abilitiesEnabled.bearTrap ? 'Trap' : null,
    settings.abilitiesEnabled.doorLock ? 'Lock' : null,
  ].filter(Boolean);

  const summary = makeEl('div', 'meta-strip match-settings-summary');
  summary.id = 'match-settings-summary';
  summary.append(
    makeEl('span', 'meta-tag', `SPEED: ${settings.grannySpeedMultiplier.toFixed(2)}×`),
    makeEl('span', 'meta-tag', `HEARING: ${settings.hearingRadius}m`),
    makeEl('span', 'meta-tag', `LIVES: ${settings.survivorLives}`),
    makeEl('span', 'meta-tag', `ITEMS: ${settings.objectiveItemCount}`),
    makeEl('span', 'meta-tag', `LIGHT DRAIN: ${settings.flashlightDrainMultiplier.toFixed(2)}×`),
    makeEl('span', 'meta-tag', `TIMER: ${formatTimerOption(settings.matchTimerSec)}`),
    makeEl('span', 'meta-tag', `ABILITIES: ${enabledList.length > 0 ? enabledList.join('/') : 'None'}`),
  );
  box.appendChild(summary);

  if (!isHost) {
    return box;
  }

  // Preset selector strip
  const presetsRow = makeEl('div', 'preset-row');
  const presetOrder: MatchDifficultyPreset[] = ['easy', 'normal', 'hard', 'custom'];
  for (const preset of presetOrder) {
    const btn = makeEl(
      'button',
      settings.preset === preset ? 'pick-btn selected' : 'pick-btn',
      preset.charAt(0).toUpperCase() + preset.slice(1),
    );
    btn.type = 'button';
    btn.id = `match-preset-${preset}`;
    btn.addEventListener('click', () => {
      if (preset === 'custom') {
        const next = cloneMatchSettings(settings);
        next.preset = 'custom';
        onUpdate(next);
      } else {
        const next = cloneMatchSettings(MATCH_DIFFICULTY_PRESETS[preset]);
        next.matchTimerSec = settings.matchTimerSec;
        onUpdate(next);
      }
    });
    presetsRow.appendChild(btn);
  }
  box.appendChild(presetsRow);

  // Timer selector (available on all presets)
  const timerRow = makeEl('div', 'setting-toggle-row');
  timerRow.appendChild(makeEl('span', 'field-label', 'Match Timer (Granny wins at 0:00)'));
  const timerSelect = makeEl('select', 'text-input timer-select');
  timerSelect.id = 'match-timer-select';
  const timerOptions = [0, 60, 180, 300, 480, 600, 900];
  for (const sec of timerOptions) {
    const opt = document.createElement('option');
    opt.value = String(sec);
    opt.textContent = formatTimerOption(sec);
    if (settings.matchTimerSec === sec) opt.selected = true;
    timerSelect.appendChild(opt);
  }
  if (!timerOptions.includes(settings.matchTimerSec) && settings.matchTimerSec > 0) {
    const opt = document.createElement('option');
    opt.value = String(settings.matchTimerSec);
    opt.textContent = formatTimerOption(settings.matchTimerSec);
    opt.selected = true;
    timerSelect.appendChild(opt);
  }
  timerSelect.addEventListener('change', () => {
    const next = cloneMatchSettings(settings);
    next.matchTimerSec = Number(timerSelect.value);
    onUpdate(next);
  });
  timerRow.appendChild(timerSelect);
  box.appendChild(timerRow);

  // Custom sliders & ability toggles
  if (settings.preset === 'custom') {
    const grid = makeEl('div', 'custom-settings-grid');

    const addSlider = (
      id: string,
      label: string,
      min: number,
      max: number,
      step: number,
      value: number,
      format: (v: number) => string,
      apply: (draft: MatchSettings, v: number) => void,
    ): void => {
      const wrap = makeEl('div', 'setting-row');
      const top = makeEl('div', 'setting-top');
      top.appendChild(makeEl('span', 'field-label', label));
      const valSpan = makeEl('span', 'setting-val', format(value));
      top.appendChild(valSpan);
      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'setting-slider';
      input.id = id;
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.value = String(value);
      input.addEventListener('input', () => {
        valSpan.textContent = format(Number(input.value));
      });
      input.addEventListener('change', () => {
        const next = cloneMatchSettings(settings);
        next.preset = 'custom';
        apply(next, Number(input.value));
        onUpdate(next);
      });
      wrap.append(top, input);
      grid.appendChild(wrap);
    };

    addSlider(
      'custom-granny-speed',
      'Granny Speed',
      MATCH_SETTINGS_LIMITS.grannySpeedMultiplier.min,
      MATCH_SETTINGS_LIMITS.grannySpeedMultiplier.max,
      0.05,
      settings.grannySpeedMultiplier,
      (v) => `${v.toFixed(2)}×`,
      (d, v) => {
        d.grannySpeedMultiplier = v;
      },
    );
    addSlider(
      'custom-hearing-radius',
      'Hearing Radius',
      MATCH_SETTINGS_LIMITS.hearingRadius.min,
      MATCH_SETTINGS_LIMITS.hearingRadius.max,
      1,
      settings.hearingRadius,
      (v) => `${Math.round(v)} m`,
      (d, v) => {
        d.hearingRadius = Math.round(v);
      },
    );
    addSlider(
      'custom-survivor-lives',
      'Survivor Lives',
      MATCH_SETTINGS_LIMITS.survivorLives.min,
      MATCH_SETTINGS_LIMITS.survivorLives.max,
      1,
      settings.survivorLives,
      (v) => String(Math.round(v)),
      (d, v) => {
        d.survivorLives = Math.round(v);
      },
    );
    addSlider(
      'custom-obj-items',
      'Objective Items',
      MATCH_SETTINGS_LIMITS.objectiveItemCount.min,
      MATCH_SETTINGS_LIMITS.objectiveItemCount.max,
      1,
      settings.objectiveItemCount,
      (v) => String(Math.round(v)),
      (d, v) => {
        d.objectiveItemCount = Math.round(v);
      },
    );
    addSlider(
      'custom-light-drain',
      'Flashlight Drain',
      MATCH_SETTINGS_LIMITS.flashlightDrainMultiplier.min,
      MATCH_SETTINGS_LIMITS.flashlightDrainMultiplier.max,
      0.05,
      settings.flashlightDrainMultiplier,
      (v) => `${v.toFixed(2)}×`,
      (d, v) => {
        d.flashlightDrainMultiplier = v;
      },
    );

    box.appendChild(grid);

    const toggleRow = makeEl('div', 'ability-toggle-row');
    const toggleSpecs: Array<{
      id: string;
      label: string;
      key: keyof MatchSettings['abilitiesEnabled'];
    }> = [
      { id: 'toggle-ab-scent', label: 'Scent Pulse', key: 'scentPulse' },
      { id: 'toggle-ab-lunge', label: 'Lunge', key: 'lunge' },
      { id: 'toggle-ab-trap', label: 'Bear Trap', key: 'bearTrap' },
      { id: 'toggle-ab-lock', label: 'Door Lock', key: 'doorLock' },
    ];
    for (const spec of toggleSpecs) {
      const active = settings.abilitiesEnabled[spec.key];
      const btn = makeEl(
        'button',
        active ? 'pick-btn selected' : 'pick-btn',
        `${spec.label}: ${active ? 'ON' : 'OFF'}`,
      );
      btn.type = 'button';
      btn.id = spec.id;
      btn.addEventListener('click', () => {
        const next = cloneMatchSettings(settings);
        next.preset = 'custom';
        next.abilitiesEnabled[spec.key] = !active;
        onUpdate(next);
      });
      toggleRow.appendChild(btn);
    }
    box.appendChild(toggleRow);
  }

  return box;
}
