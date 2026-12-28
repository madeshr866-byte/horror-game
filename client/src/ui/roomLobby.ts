import {
  type GrannySelectionMode,
  LOBBY_CHAT_MAX_LENGTH,
  type LobbyChatBroadcastMessage,
  MAP_SUMMARIES,
  MIN_PLAYERS,
  type MapId,
  type MapSelectionMode,
  type MatchSettings,
  getMapSummary,
} from '@escape/shared';
import { renderMatchSettingsPanel } from './matchSettingsPanel.js';
import type { RoomLobbyView } from './types.js';

export interface RoomLobbyCallbacks {
  onToggleReady: (nextReady: boolean) => void;
  onSelectGranny: (mode: GrannySelectionMode, targetSessionId: string) => void;
  onSetMapSelection: (mode: MapSelectionMode, mapId?: MapId) => void;
  onVoteMap: (mapId: MapId) => void;
  onSendChat: (text: string) => void;
  onUpdateMatchSettings: (settings: MatchSettings) => void;
  onKickPlayer: (targetSessionId: string) => void;
  onOpenHowToPlay: () => void;
  onOpenSettings: () => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
  onCopyCode: (code: string) => void;
  onCopyInviteLink: (code: string) => void;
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

function colorHexToCss(colorHex: number): string {
  return `#${colorHex.toString(16).padStart(6, '0')}`;
}

export function renderChatMessageElement(msg: LobbyChatBroadcastMessage): HTMLElement {
  const row = makeEl('div', 'chat-msg');
  const author = makeEl('span', 'chat-author', `${msg.senderName}: `);
  const body = makeEl('span', 'chat-text', msg.text);
  row.append(author, body);
  return row;
}

export function renderRoomLobby(
  view: RoomLobbyView,
  callbacks: RoomLobbyCallbacks,
  chatDraftRef: { value: string },
): HTMLElement {
  const shell = makeEl('div', 'screen-shell');
  const container = makeEl('div', 'lobby-container');
  const panel = makeEl('section', 'panel');

  const resolvedSummary = getMapSummary(view.resolvedMapId);
  const localPlayer = view.players.find((p) => p.sessionId === view.localSessionId);
  const localReady = localPlayer?.ready ?? false;
  const allReady = view.players.length > 0 && view.players.every((p) => p.ready);
  const hasMinPlayers = view.players.length >= MIN_PLAYERS;
  const canStart = view.isHost && hasMinPlayers && allReady;

  // Top bar
  const topbar = makeEl('div', 'room-topbar');
  const codeBadge = makeEl('div', 'code-badge');
  codeBadge.appendChild(makeEl('span', 'field-label', 'Room Code'));
  const codeVal = makeEl('span', 'code-value', view.roomCode);
  codeVal.id = 'room-code-display';
  codeBadge.appendChild(codeVal);

  const copyBtn = makeEl('button', 'btn btn-small', 'Copy');
  copyBtn.type = 'button';
  copyBtn.id = 'copy-room-code-btn';
  copyBtn.addEventListener('click', () => {
    callbacks.onCopyCode(view.roomCode);
    copyBtn.textContent = 'Copied';
    window.setTimeout(() => {
      copyBtn.textContent = 'Copy';
    }, 1500);
  });
  codeBadge.appendChild(copyBtn);

  const copyLinkBtn = makeEl('button', 'btn btn-small', 'Copy Link');
  copyLinkBtn.type = 'button';
  copyLinkBtn.id = 'copy-invite-link-btn';
  copyLinkBtn.addEventListener('click', () => {
    callbacks.onCopyInviteLink(view.roomCode);
    copyLinkBtn.textContent = 'Link Copied';
    window.setTimeout(() => {
      copyLinkBtn.textContent = 'Copy Link';
    }, 1500);
  });
  codeBadge.appendChild(copyLinkBtn);
  topbar.appendChild(codeBadge);

  const topActions = makeEl('div', 'header-actions');
  const guideBtn = makeEl('button', 'btn btn-small', 'How to Play');
  guideBtn.type = 'button';
  guideBtn.id = 'lobby-guide-btn';
  guideBtn.addEventListener('click', callbacks.onOpenHowToPlay);
  const settingsBtn = makeEl('button', 'btn btn-small', 'Settings');
  settingsBtn.type = 'button';
  settingsBtn.id = 'lobby-settings-btn';
  settingsBtn.addEventListener('click', callbacks.onOpenSettings);
  const leaveBtn = makeEl('button', 'btn btn-small', 'Leave');
  leaveBtn.type = 'button';
  leaveBtn.id = 'leave-lobby-btn';
  leaveBtn.addEventListener('click', callbacks.onLeaveRoom);
  topActions.append(guideBtn, settingsBtn, leaveBtn);
  topbar.appendChild(topActions);
  panel.appendChild(topbar);

  // Room metadata strip
  const mapModeLabel =
    view.mapSelectionMode === 'fixed'
      ? `MAP: ${resolvedSummary.name} (${resolvedSummary.sizeLabel})`
      : view.mapSelectionMode === 'random'
        ? 'MAP: Random on start'
        : 'MAP: Lobby Vote (ties random)';
  const meta = makeEl('div', 'meta-strip');
  meta.appendChild(makeEl('span', 'meta-tag', mapModeLabel));
  meta.appendChild(
    makeEl(
      'span',
      'meta-tag',
      `GRANNY: ${view.grannyMode === 'ai' ? 'AI (FSM + Abilities)' : 'Player Controlled'}`,
    ),
  );
  meta.appendChild(
    makeEl('span', 'meta-tag', `PLAYERS: ${view.players.length}/${view.maxPlayers}`),
  );
  panel.appendChild(meta);

  // Map selection & voting section
  const mapSection = makeEl('div', 'field-group lobby-map-section');
  const mapHeader = makeEl('div', 'lobby-map-header');
  mapHeader.appendChild(
    makeEl(
      'span',
      'field-label',
      view.mapSelectionMode === 'vote'
        ? 'Vote for the Next Map'
        : view.mapSelectionMode === 'random'
          ? 'Map Pool (Random Selection)'
          : 'Selected Map',
    ),
  );

  if (view.isHost) {
    const modeSeg = makeEl('div', 'segmented segmented-compact');
    for (const opt of [
      { mode: 'fixed', label: 'Fixed' },
      { mode: 'random', label: 'Random' },
      { mode: 'vote', label: 'Vote' },
    ] as const) {
      const btn = makeEl('button', 'seg-btn', opt.label);
      btn.type = 'button';
      btn.id = `lobby-map-mode-${opt.mode}`;
      if (view.mapSelectionMode === opt.mode) btn.classList.add('active');
      btn.addEventListener('click', () => {
        callbacks.onSetMapSelection(opt.mode);
      });
      modeSeg.appendChild(btn);
    }
    mapHeader.appendChild(modeSeg);
  }
  mapSection.appendChild(mapHeader);

  const voteCounts: Record<MapId, number> = {
    apartment: 0,
    house: 0,
    forest: 0,
    office: 0,
  };
  for (const [, voted] of Object.entries(view.mapVotes)) {
    voteCounts[voted] = (voteCounts[voted] ?? 0) + 1;
  }
  const myVote = view.mapVotes[view.localSessionId];

  const cardGrid = makeEl('div', 'map-grid map-grid-compact');
  for (const mapSummary of MAP_SUMMARIES) {
    const isFixedPick = view.mapSelectionMode === 'fixed' && view.mapId === mapSummary.id;
    const isVotedByMe = view.mapSelectionMode === 'vote' && myVote === mapSummary.id;
    const votes = voteCounts[mapSummary.id];
    const card = makeEl(
      'button',
      `map-option map-preview-card compact map-theme-${mapSummary.theme}`,
    );
    card.type = 'button';
    card.id = `lobby-map-card-${mapSummary.id}`;
    if (isFixedPick || isVotedByMe) card.classList.add('selected');

    const interactive =
      view.mapSelectionMode === 'vote' ||
      (view.mapSelectionMode === 'fixed' && view.isHost);
    card.disabled = !interactive;

    const band = makeEl('div', `map-preview-band map-band-${mapSummary.id}`);
    band.appendChild(makeEl('span', 'map-size-badge', mapSummary.sizeLabel));
    band.appendChild(
      makeEl('span', `map-diff-badge diff-${mapSummary.difficulty.toLowerCase()}`, mapSummary.difficulty),
    );
    card.appendChild(band);

    const body = makeEl('div', 'map-card-body');
    const top = makeEl('div', 'map-option-top');
    top.appendChild(makeEl('span', 'map-option-name', mapSummary.name));
    if (view.mapSelectionMode === 'vote') {
      const badge = makeEl(
        'span',
        votes > 0 ? 'tag tag-ready' : 'tag tag-wait',
        `${votes} vote${votes === 1 ? '' : 's'}`,
      );
      badge.id = `map-vote-count-${mapSummary.id}`;
      top.appendChild(badge);
    } else if (isFixedPick) {
      top.appendChild(makeEl('span', 'tag tag-ready', 'Chosen'));
    } else {
      top.appendChild(makeEl('span', 'map-theme-tag', mapSummary.theme));
    }
    body.appendChild(top);
    body.appendChild(
      makeEl('span', 'map-rec-players', `Rec. ${mapSummary.recommendedPlayers} players`),
    );
    card.appendChild(body);

    card.addEventListener('click', () => {
      if (view.mapSelectionMode === 'vote') {
        callbacks.onVoteMap(mapSummary.id);
      } else if (view.mapSelectionMode === 'fixed' && view.isHost) {
        callbacks.onSetMapSelection('fixed', mapSummary.id);
      }
    });
    cardGrid.appendChild(card);
  }
  mapSection.appendChild(cardGrid);
  panel.appendChild(mapSection);

  // Two-column lower lobby layout: Players + Granny Picker | Lobby Text Chat
  const split = makeEl('div', 'lobby-split');
  const leftCol = makeEl('div', 'lobby-col');

  // Player list
  const listWrap = makeEl('div', 'field-group');
  listWrap.appendChild(makeEl('span', 'field-label', 'Players'));
  const list = makeEl('div', 'player-list');

  for (const player of view.players) {
    const row = makeEl('div', 'player-row');
    if (player.sessionId === view.localSessionId) {
      row.classList.add('is-me');
    }

    const left = makeEl('div', 'player-left');
    const swatch = makeEl('span', 'swatch');
    const isPickedGranny =
      view.grannyMode === 'player' &&
      view.grannySelectionMode === 'host' &&
      view.selectedGrannySessionId === player.sessionId;
    swatch.style.backgroundColor = isPickedGranny
      ? '#9e2f2f'
      : colorHexToCss(player.colorHex);
    left.appendChild(swatch);

    const displayName =
      player.sessionId === view.localSessionId ? `${player.name} (You)` : player.name;
    left.appendChild(makeEl('span', 'player-name', displayName));
    row.appendChild(left);

    const tags = makeEl('div', 'player-tags');
    const pingText = player.reconnecting ? 'reconnecting...' : `${player.pingMs} ms`;
    const pingTag = makeEl(
      'span',
      player.reconnecting ? 'tag tag-granny' : 'tag tag-ping',
      pingText,
    );
    pingTag.id = `player-ping-${player.sessionId}`;
    tags.appendChild(pingTag);
    if (player.isHost) {
      tags.appendChild(makeEl('span', 'tag tag-host', 'Host'));
    }
    if (isPickedGranny) {
      tags.appendChild(makeEl('span', 'tag tag-granny', 'Granny'));
    }
    tags.appendChild(
      makeEl(
        'span',
        player.ready ? 'tag tag-ready' : 'tag tag-wait',
        player.ready ? 'Ready' : 'Not Ready',
      ),
    );
    if (view.isHost && player.sessionId !== view.localSessionId) {
      const kickBtn = makeEl('button', 'btn btn-small btn-kick', 'Kick');
      kickBtn.type = 'button';
      kickBtn.id = `kick-player-${player.sessionId}`;
      kickBtn.addEventListener('click', () => {
        callbacks.onKickPlayer(player.sessionId);
      });
      tags.appendChild(kickBtn);
    }
    row.appendChild(tags);
    list.appendChild(row);
  }
  listWrap.appendChild(list);
  leftCol.appendChild(listWrap);

  // Player Granny role picker
  if (view.grannyMode === 'player') {
    const picker = makeEl('div', 'granny-picker');
    const labelText = view.isHost
      ? 'Who plays Granny? (Rotates on Rematch)'
      : 'Granny Assignment (Rotates on Rematch)';
    picker.appendChild(makeEl('span', 'field-label', labelText));

    const options = makeEl('div', 'picker-options');
    const randomBtn = makeEl('button', 'pick-btn', 'Random');
    randomBtn.type = 'button';
    randomBtn.id = 'granny-pick-random';
    if (view.grannySelectionMode === 'random') randomBtn.classList.add('selected');
    randomBtn.disabled = !view.isHost;
    randomBtn.addEventListener('click', () => {
      callbacks.onSelectGranny('random', '');
    });
    options.appendChild(randomBtn);

    for (const player of view.players) {
      const btn = makeEl('button', 'pick-btn', player.name);
      btn.type = 'button';
      btn.id = `granny-pick-${player.sessionId}`;
      const selected =
        view.grannySelectionMode === 'host' &&
        view.selectedGrannySessionId === player.sessionId;
      if (selected) btn.classList.add('selected');
      btn.disabled = !view.isHost;
      btn.addEventListener('click', () => {
        callbacks.onSelectGranny('host', player.sessionId);
      });
      options.appendChild(btn);
    }

    picker.appendChild(options);
    leftCol.appendChild(picker);
  }

  // Right col: Lobby-only text chat
  const chatCol = makeEl('div', 'lobby-chat-box');
  chatCol.appendChild(makeEl('span', 'field-label', 'Lobby Chat'));
  const chatLog = makeEl('div', 'lobby-chat-log');
  chatLog.id = 'lobby-chat-log';
  if (view.chatMessages.length === 0) {
    chatLog.appendChild(makeEl('div', 'chat-empty', 'Lobby text chat (rate-limited, lobby only).'));
  } else {
    for (const msg of view.chatMessages) {
      chatLog.appendChild(renderChatMessageElement(msg));
    }
  }
  const chatForm = makeEl('form', 'lobby-chat-form');
  const chatInput = makeEl('input', 'text-input');
  chatInput.id = 'lobby-chat-input';
  chatInput.type = 'text';
  chatInput.maxLength = LOBBY_CHAT_MAX_LENGTH;
  chatInput.placeholder = 'Send a message...';
  chatInput.autocomplete = 'off';
  chatInput.value = chatDraftRef.value;
  chatInput.addEventListener('input', () => {
    chatDraftRef.value = chatInput.value;
  });
  const sendBtn = makeEl('button', 'btn btn-small', 'Send');
  sendBtn.type = 'submit';
  sendBtn.id = 'lobby-chat-send-btn';
  chatForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const trimmed = chatInput.value.trim();
    if (!trimmed) return;
    callbacks.onSendChat(trimmed);
    chatInput.value = '';
    chatDraftRef.value = '';
  });
  chatForm.append(chatInput, sendBtn);
  chatCol.append(chatLog, chatForm);

  split.append(leftCol, chatCol);
  panel.appendChild(split);

  // Match settings (host controls, visible to everyone)
  panel.appendChild(
    renderMatchSettingsPanel(
      view.matchSettings,
      view.isHost,
      callbacks.onUpdateMatchSettings,
    ),
  );

  // Footer
  const footer = makeEl('div', 'lobby-footer');
  let hint = 'Waiting for host to start the match.';
  if (!hasMinPlayers) {
    hint = `Need at least ${MIN_PLAYERS} players to start.`;
  } else if (!allReady) {
    hint = 'Waiting for all players to mark Ready.';
  } else if (view.isHost) {
    hint = 'Everyone is ready. Start when you are.';
  }
  const hintEl = makeEl('span', 'status-hint', hint);
  hintEl.id = 'lobby-status-hint';
  footer.appendChild(hintEl);

  const actions = makeEl('div', 'footer-actions');
  const readyBtn = makeEl(
    'button',
    localReady ? 'btn btn-ready' : 'btn',
    localReady ? 'Ready ✓' : 'Mark Ready',
  );
  readyBtn.type = 'button';
  readyBtn.id = 'toggle-ready-btn';
  readyBtn.addEventListener('click', () => {
    callbacks.onToggleReady(!localReady);
  });
  actions.appendChild(readyBtn);

  if (view.isHost) {
    const startBtn = makeEl('button', 'btn btn-primary', 'Start Match');
    startBtn.type = 'button';
    startBtn.id = 'start-game-btn';
    startBtn.disabled = !canStart;
    startBtn.addEventListener('click', callbacks.onStartGame);
    actions.appendChild(startBtn);
  }

  footer.appendChild(actions);
  panel.appendChild(footer);

  container.appendChild(panel);
  shell.appendChild(container);
  return shell;
}
