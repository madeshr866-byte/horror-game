export interface ReconnectOverlayHandle {
  element: HTMLElement;
  update: (remainingSec: number, attempt: number) => void;
  dispose: () => void;
}

export function createReconnectOverlay(onCancel: () => void): ReconnectOverlayHandle {
  const overlay = document.createElement('div');
  overlay.className = 'reconnect-overlay';
  overlay.id = 'reconnect-overlay';

  const card = document.createElement('div');
  card.className = 'panel reconnect-card';

  const title = document.createElement('h2');
  title.className = 'panel-heading';
  title.textContent = 'Reconnecting...';

  const copy = document.createElement('p');
  copy.className = 'panel-subcopy';
  copy.id = 'reconnect-status-text';
  copy.textContent = 'Connection lost. Holding your seat and role for 30s...';

  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'btn btn-small';
  cancelBtn.id = 'reconnect-cancel-btn';
  cancelBtn.textContent = 'Cancel & Return to Menu';
  cancelBtn.addEventListener('click', onCancel);

  card.append(title, copy, cancelBtn);
  overlay.appendChild(card);

  return {
    element: overlay,
    update: (remainingSec: number, attempt: number) => {
      copy.textContent = `Connection lost. Retrying (attempt ${attempt}) · ${Math.max(0, Math.ceil(remainingSec))}s left before seat is released.`;
    },
    dispose: () => {
      overlay.remove();
    },
  };
}
