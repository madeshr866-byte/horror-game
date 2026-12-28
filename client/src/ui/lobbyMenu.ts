import {
  type GrannyMode,
  MAP_SUMMARIES,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYERS_HARD_LIMIT,
  MIN_PLAYERS,
  type MapId,
  type MapSelectionMode,
  type MatchDifficultyPreset,
  ROOM_CODE_LENGTH,
} from '@escape/shared';
import { canUseFullscreen, toggleFullscreen } from '../mobile/device.js';
import type { LobbyMenuDraft } from './types.js';

export interface LobbyMenuCallbacks {
  onCreateRoom: (draft: LobbyMenuDraft) => void;
  onStartPractice: (draft: LobbyMenuDraft, preset: Exclude<MatchDifficultyPreset, 'custom'>) => void;
  onJoinRoom: (joinCode: string, playerName: string) => void;
  onOpenSettings: () => void;
  onOpenHowToPlay: () => void;
}

export interface LobbyMenuOptions {
  serverOnline: boolean | null;
  serverBaseUrl: string;
  busy: boolean;
  createError: string | null;
  joinError: string | null;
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

export function renderLobbyMenu(
  draft: LobbyMenuDraft,
  options: LobbyMenuOptions,
  callbacks: LobbyMenuCallbacks,
): HTMLElement {
  const shell = makeEl('div', 'screen-shell');
  const container = makeEl('div', 'lobby-container');

  // Header
  const header = makeEl('header', 'brand-header');
  const titleWrap = makeEl('div');
  titleWrap.appendChild(makeEl('h1', 'brand-title', 'Granny Escape'));
  titleWrap.appendChild(
    makeEl('p', 'brand-subtitle', 'Multiplayer & Mobile Horror Escape'),
  );
  header.appendChild(titleWrap);

  const headerRight = makeEl('div', 'header-actions');
  const serverLabel =
    options.serverOnline === true
      ? 'Server online · 20 Hz'
      : options.serverOnline === false
        ? `Server unreachable (${options.serverBaseUrl})`
        : 'Checking server...';
  const indicator = makeEl('div', 'server-indicator', serverLabel);
  indicator.id = 'server-status-indicator';
  if (canUseFullscreen()) {
    const fsBtn = makeEl('button', 'btn btn-small', 'Fullscreen');
    fsBtn.type = 'button';
    fsBtn.id = 'menu-fullscreen-btn';
    fsBtn.addEventListener('click', () => {
      void toggleFullscreen();
    });
    headerRight.appendChild(fsBtn);
  }
  const guideBtn = makeEl('button', 'btn btn-small', 'How to Play');
  guideBtn.type = 'button';
  guideBtn.id = 'open-guide-btn';
  guideBtn.addEventListener('click', callbacks.onOpenHowToPlay);
  const settingsBtn = makeEl('button', 'btn btn-small', 'Settings');
  settingsBtn.type = 'button';
  settingsBtn.id = 'open-settings-btn';
  settingsBtn.addEventListener('click', callbacks.onOpenSettings);
  headerRight.append(indicator, guideBtn, settingsBtn);
  header.appendChild(headerRight);
  container.appendChild(header);

  // Two-column menu grid
  const grid = makeEl('div', 'menu-grid');

  // Left panel: Create Room
  const createPanel = makeEl('section', 'panel');
  const createTitleWrap = makeEl('div');
  createTitleWrap.appendChild(makeEl('h2', 'panel-heading', 'Create Room'));
  createTitleWrap.appendChild(
    makeEl('p', 'panel-subcopy', 'Choose a map mode, Granny controller, and lobby size.'),
  );
  createPanel.appendChild(createTitleWrap);

  // Player name
  const nameGroup = makeEl('div', 'field-group');
  const nameLabel = makeEl('label', 'field-label', 'Display Name');
  nameLabel.htmlFor = 'player-name-input';
  const nameInput = makeEl('input', 'text-input');
  nameInput.id = 'player-name-input';
  nameInput.type = 'text';
  nameInput.maxLength = MAX_PLAYER_NAME_LENGTH;
  nameInput.placeholder = 'Enter your name';
  nameInput.value = draft.playerName;
  nameInput.addEventListener('input', () => {
    draft.playerName = nameInput.value;
  });
  nameGroup.append(nameLabel, nameInput);
  createPanel.appendChild(nameGroup);

  // Map selection mode (Fixed / Random / Vote)
  const mapSelGroup = makeEl('div', 'field-group');
  mapSelGroup.appendChild(makeEl('span', 'field-label', 'Map Selection Mode'));
  const mapSelSeg = makeEl('div', 'segmented');
  const mapSelButtons: Array<{ mode: MapSelectionMode; el: HTMLButtonElement }> = [];
  const mapSelOptions: Array<{ mode: MapSelectionMode; label: string }> = [
    { mode: 'fixed', label: 'Fixed' },
    { mode: 'random', label: 'Random' },
    { mode: 'vote', label: 'Map Vote' },
  ];
  for (const opt of mapSelOptions) {
    const btn = makeEl('button', 'seg-btn', opt.label);
    btn.type = 'button';
    btn.id = `map-mode-${opt.mode}`;
    if (draft.mapSelectionMode === opt.mode) btn.classList.add('active');
    btn.addEventListener('click', () => {
      draft.mapSelectionMode = opt.mode;
      for (const item of mapSelButtons) {
        item.el.classList.toggle('active', item.mode === draft.mapSelectionMode);
      }
      mapNote.textContent =
        opt.mode === 'fixed'
          ? 'Pick the starting map below.'
          : opt.mode === 'random'
            ? 'Server chooses a random map when the match starts.'
            : 'Players vote in the lobby; ties break randomly.';
    });
    mapSelButtons.push({ mode: opt.mode, el: btn });
    mapSelSeg.appendChild(btn);
  }
  const mapNote = makeEl(
    'span',
    'panel-subcopy',
    draft.mapSelectionMode === 'fixed'
      ? 'Pick the starting map below.'
      : draft.mapSelectionMode === 'random'
        ? 'Server chooses a random map when the match starts.'
        : 'Players vote in the lobby; ties break randomly.',
  );
  mapSelGroup.append(mapSelSeg, mapNote);
  createPanel.appendChild(mapSelGroup);

  // Map preview cards
  const mapGroup = makeEl('div', 'field-group');
  mapGroup.appendChild(makeEl('span', 'field-label', 'Map Preview'));
  const mapGrid = makeEl('div', 'map-grid');
  const mapButtons: Array<{ id: MapId; el: HTMLButtonElement }> = [];

  for (const mapSummary of MAP_SUMMARIES) {
    const btn = makeEl('button', `map-option map-preview-card map-theme-${mapSummary.theme}`);
    btn.type = 'button';
    btn.id = `map-select-${mapSummary.id}`;
    if (draft.mapId === mapSummary.id) btn.classList.add('selected');

    const previewBand = makeEl('div', `map-preview-band map-band-${mapSummary.id}`);
    previewBand.appendChild(makeEl('span', 'map-size-badge', mapSummary.sizeLabel));
    previewBand.appendChild(
      makeEl('span', `map-diff-badge diff-${mapSummary.difficulty.toLowerCase()}`, mapSummary.difficulty),
    );
    btn.appendChild(previewBand);

    const body = makeEl('div', 'map-card-body');
    const top = makeEl('div', 'map-option-top');
    top.appendChild(makeEl('span', 'map-option-name', mapSummary.name));
    top.appendChild(makeEl('span', 'map-theme-tag', mapSummary.theme));
    body.appendChild(top);
    body.appendChild(makeEl('span', 'map-option-desc', mapSummary.description));
    body.appendChild(
      makeEl('span', 'map-rec-players', `Recommended: ${mapSummary.recommendedPlayers} players`),
    );
    btn.appendChild(body);

    btn.addEventListener('click', () => {
      draft.mapId = mapSummary.id;
      for (const item of mapButtons) {
        item.el.classList.toggle('selected', item.id === draft.mapId);
      }
    });

    mapButtons.push({ id: mapSummary.id, el: btn });
    mapGrid.appendChild(btn);
  }
  mapGroup.appendChild(mapGrid);
  createPanel.appendChild(mapGroup);

  // Granny Mode & Max Players
  const controlRow = makeEl('div', 'control-row');

  const modeGroup = makeEl('div', 'field-group');
  modeGroup.appendChild(makeEl('span', 'field-label', 'Granny Mode'));
  const modeSeg = makeEl('div', 'segmented');
  const modeButtons: Array<{ mode: GrannyMode; el: HTMLButtonElement }> = [];
  const modeOptions: Array<{ mode: GrannyMode; label: string }> = [
    { mode: 'ai', label: 'AI Granny' },
    { mode: 'player', label: 'Player Granny' },
  ];

  for (const opt of modeOptions) {
    const btn = makeEl('button', 'seg-btn', opt.label);
    btn.type = 'button';
    btn.id = `granny-mode-${opt.mode}`;
    if (draft.grannyMode === opt.mode) btn.classList.add('active');
    btn.addEventListener('click', () => {
      draft.grannyMode = opt.mode;
      for (const item of modeButtons) {
        item.el.classList.toggle('active', item.mode === draft.grannyMode);
      }
    });
    modeButtons.push({ mode: opt.mode, el: btn });
    modeSeg.appendChild(btn);
  }
  modeGroup.appendChild(modeSeg);
  controlRow.appendChild(modeGroup);

  const capGroup = makeEl('div', 'field-group');
  capGroup.appendChild(makeEl('span', 'field-label', 'Max Players'));
  const capStrip = makeEl('div', 'capacity-strip');
  const capButtons: Array<{ value: number; el: HTMLButtonElement }> = [];
  for (let count = MIN_PLAYERS; count <= MAX_PLAYERS_HARD_LIMIT; count += 1) {
    const btn = makeEl('button', 'cap-btn', String(count));
    btn.type = 'button';
    btn.id = `max-players-${count}`;
    if (draft.maxPlayers === count) btn.classList.add('active');
    btn.addEventListener('click', () => {
      draft.maxPlayers = count;
      for (const item of capButtons) {
        item.el.classList.toggle('active', item.value === draft.maxPlayers);
      }
    });
    capButtons.push({ value: count, el: btn });
    capStrip.appendChild(btn);
  }
  capGroup.appendChild(capStrip);
  controlRow.appendChild(capGroup);

  createPanel.appendChild(controlRow);

  if (options.createError) {
    createPanel.appendChild(makeEl('div', 'inline-error', options.createError));
  }

  const createBtn = makeEl(
    'button',
    'btn btn-primary',
    options.busy ? 'Creating...' : 'Create Room',
  );
  createBtn.type = 'button';
  createBtn.id = 'create-room-btn';
  createBtn.disabled = options.busy;
  createBtn.addEventListener('click', () => {
    callbacks.onCreateRoom({ ...draft });
  });
  createPanel.appendChild(createBtn);

  // Right panel: Join by Code
  const joinPanel = makeEl('section', 'panel');
  const joinTitleWrap = makeEl('div');
  joinTitleWrap.appendChild(makeEl('h2', 'panel-heading', 'Join by Code'));
  joinTitleWrap.appendChild(
    makeEl('p', 'panel-subcopy', 'Enter a 6-character room code shared by the host.'),
  );
  joinPanel.appendChild(joinTitleWrap);

  const codeGroup = makeEl('div', 'field-group');
  const codeLabel = makeEl('label', 'field-label', 'Room Code');
  codeLabel.htmlFor = 'join-code-input';
  const codeInput = makeEl('input', 'text-input code-input');
  codeInput.id = 'join-code-input';
  codeInput.type = 'text';
  codeInput.maxLength = ROOM_CODE_LENGTH;
  codeInput.placeholder = 'ABC123';
  codeInput.autocomplete = 'off';
  codeInput.value = draft.joinCode;
  codeInput.addEventListener('input', () => {
    const cleaned = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    codeInput.value = cleaned;
    draft.joinCode = cleaned;
  });
  codeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !options.busy && draft.joinCode.length === ROOM_CODE_LENGTH) {
      callbacks.onJoinRoom(draft.joinCode, draft.playerName);
    }
  });
  codeGroup.append(codeLabel, codeInput);
  joinPanel.appendChild(codeGroup);

  if (draft.joinCode.length === ROOM_CODE_LENGTH && !options.joinError) {
    joinPanel.appendChild(
      makeEl('div', 'invite-hint', `Invite link ready for room ${draft.joinCode}`),
    );
  }

  if (options.joinError) {
    joinPanel.appendChild(makeEl('div', 'inline-error', options.joinError));
  }

  const joinBtn = makeEl(
    'button',
    draft.joinCode.length === ROOM_CODE_LENGTH ? 'btn btn-primary' : 'btn',
    options.busy ? 'Joining...' : 'Join Room',
  );
  joinBtn.type = 'button';
  joinBtn.id = 'join-room-btn';
  joinBtn.disabled = options.busy;
  joinBtn.addEventListener('click', () => {
    callbacks.onJoinRoom(draft.joinCode, draft.playerName);
  });
  joinPanel.appendChild(joinBtn);

  const note = makeEl('div', 'controls-note');
  const line1 = document.createElement('div');
  line1.append('Desktop: ');
  line1.appendChild(makeEl('kbd', undefined, 'WASD'));
  line1.append(' move · ');
  line1.appendChild(makeEl('kbd', undefined, 'E'));
  line1.append(' interact · ');
  line1.appendChild(makeEl('kbd', undefined, 'F'));
  line1.append(' light');
  const line2 = document.createElement('div');
  line2.append('Mobile: Left thumb move · Right thumb look · Rotate landscape');
  note.append(line1, line2);
  joinPanel.appendChild(note);

  // Solo Practice section (uses selected map card on the left)
  const practiceBox = makeEl('div', 'practice-box');
  practiceBox.appendChild(makeEl('h3', 'practice-heading', 'Solo Practice vs AI Granny'));
  practiceBox.appendChild(
    makeEl('p', 'panel-subcopy', 'Jump right in alone using your selected map above. Excluded from public stats.'),
  );
  let practiceDiff: Exclude<MatchDifficultyPreset, 'custom'> = 'normal';
  const diffSeg = makeEl('div', 'segmented');
  const diffBtns: HTMLButtonElement[] = [];
  for (const preset of ['easy', 'normal', 'hard'] as const) {
    const b = makeEl(
      'button',
      preset === practiceDiff ? 'seg-btn active' : 'seg-btn',
      preset[0]!.toUpperCase() + preset.slice(1),
    );
    b.type = 'button';
    b.id = `practice-diff-${preset}`;
    b.addEventListener('click', () => {
      practiceDiff = preset;
      for (const other of diffBtns) other.classList.toggle('active', other === b);
    });
    diffBtns.push(b);
    diffSeg.appendChild(b);
  }
  const practiceBtn = makeEl(
    'button',
    'btn btn-practice',
    options.busy ? 'Starting...' : 'Practice (Solo)',
  );
  practiceBtn.type = 'button';
  practiceBtn.id = 'practice-start-btn';
  practiceBtn.disabled = options.busy;
  practiceBtn.addEventListener('click', () => {
    callbacks.onStartPractice({ ...draft }, practiceDiff);
  });
  practiceBox.append(diffSeg, practiceBtn);
  joinPanel.appendChild(practiceBox);

  grid.append(createPanel, joinPanel);
  container.appendChild(grid);
  shell.appendChild(container);
  return shell;
}
