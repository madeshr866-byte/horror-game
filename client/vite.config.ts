import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function stampServiceWorkerPlugin(): Plugin {
  return {
    name: 'stamp-sw-cache-name',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const swPath = path.join(distDir, 'sw.js');
      if (!fs.existsSync(swPath)) {
        throw new Error(`Expected built service worker at ${swPath}`);
      }

      const hash = crypto.createHash('sha256');
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        hash.update(fs.readFileSync(indexPath));
      }
      const assetsDir = path.join(distDir, 'assets');
      if (fs.existsSync(assetsDir)) {
        for (const file of fs.readdirSync(assetsDir).sort()) {
          if (file.endsWith('.js') || file.endsWith('.css')) {
            hash.update(file);
            hash.update(fs.readFileSync(path.join(assetsDir, file)));
          }
        }
      }

      const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
      const shortHash = hash.digest('hex').slice(0, 8);
      const nextCacheName = `granny-escape-static-${timestamp}-${shortHash}`;

      const swSource = fs.readFileSync(swPath, 'utf8');
      const cacheNameRe = /const CACHE_NAME = ['"][^'"]+['"];/;
      if (!cacheNameRe.test(swSource)) {
        throw new Error('Could not find CACHE_NAME declaration in dist/sw.js');
      }
      fs.writeFileSync(
        swPath,
        swSource.replace(cacheNameRe, `const CACHE_NAME = '${nextCacheName}';`),
        'utf8',
      );
    },
  };
}

export default defineConfig({
  plugins: [stampServiceWorkerPlugin()],
  resolve: {
    alias: {
      '@escape/shared': path.resolve(__dirname, '../shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:2567',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'vendor-three';
          if (id.includes('node_modules/colyseus')) return 'vendor-net';
          return undefined;
        },
      },
    },
  },
});
