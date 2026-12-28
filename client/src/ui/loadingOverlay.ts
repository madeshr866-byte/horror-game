import { LOADING_TIPS } from '@escape/shared';

export interface LoadingOverlayHandle {
  element: HTMLElement;
  setProgress: (loaded: number, total: number, currentLabel: string) => void;
  hide: () => void;
  dispose: () => void;
}

export function createLoadingOverlay(mapName: string): LoadingOverlayHandle {
  const overlay = document.createElement('div');
  overlay.className = 'loading-overlay';
  overlay.id = 'loading-overlay';

  const card = document.createElement('div');
  card.className = 'panel loading-card';

  const title = document.createElement('h2');
  title.className = 'panel-heading';
  title.textContent = `Loading ${mapName}`;

  const status = document.createElement('p');
  status.className = 'panel-subcopy';
  status.id = 'loading-status-text';
  status.textContent = 'Initializing asset pipeline...';

  const track = document.createElement('div');
  track.className = 'loading-bar-track';

  const fill = document.createElement('div');
  fill.className = 'loading-bar-fill';
  fill.id = 'loading-bar-fill';
  track.appendChild(fill);

  const pct = document.createElement('div');
  pct.className = 'loading-pct';
  pct.id = 'loading-pct-text';
  pct.textContent = '0%';

  let tipIdx = Math.floor(Math.random() * LOADING_TIPS.length);
  const tipBox = document.createElement('div');
  tipBox.className = 'loading-tip';
  tipBox.id = 'loading-tip-text';
  const tipTag = document.createElement('span');
  tipTag.className = 'loading-tip-tag';
  tipTag.textContent = 'TIP';
  const tipBody = document.createElement('span');
  tipBody.textContent = LOADING_TIPS[tipIdx] ?? '';
  tipBox.append(tipTag, tipBody);

  const tipTimer = window.setInterval(() => {
    tipIdx = (tipIdx + 1) % LOADING_TIPS.length;
    tipBody.textContent = LOADING_TIPS[tipIdx] ?? '';
  }, 3500);

  card.append(title, status, track, pct, tipBox);
  overlay.appendChild(card);

  return {
    element: overlay,
    setProgress: (loaded, total, currentLabel) => {
      const ratio = Math.max(0, Math.min(1, loaded / Math.max(1, total)));
      const percent = Math.round(ratio * 100);
      fill.style.width = `${percent}%`;
      pct.textContent = `${percent}%`;
      status.textContent =
        percent >= 100 ? 'Entering match...' : `Loading asset: ${currentLabel} (${loaded}/${total})`;
    },
    hide: () => {
      overlay.classList.add('hidden');
    },
    dispose: () => {
      window.clearInterval(tipTimer);
      overlay.remove();
    },
  };
}
