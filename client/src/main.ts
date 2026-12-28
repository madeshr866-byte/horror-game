import './styles/index.css';
import { AppController } from './ui/appController.js';

const root = document.getElementById('app');
if (!root) {
  throw new Error('Root mount element #app not found.');
}

new AppController(root);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore registration issues on restricted HTTP origins.
    });
  });
}
