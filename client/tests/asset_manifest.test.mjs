import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.resolve(__dirname, '../public/assets/manifest.json');
const creditsPath = path.resolve(__dirname, '../public/assets/CREDITS.md');
const publicDir = path.resolve(__dirname, '../public');
const manifestTypesPath = path.resolve(__dirname, '../src/assets/assetManifest.ts');

describe('Asset manifest integrity', () => {
  it('ensures every asset id either exists on disk or has a registered fallback, and is listed in CREDITS.md', () => {
    assert.ok(fs.existsSync(manifestPath), 'manifest.json must exist');
    assert.ok(fs.existsSync(creditsPath), 'CREDITS.md must exist');

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const credits = fs.readFileSync(creditsPath, 'utf8');
    const typesSrc = fs.readFileSync(manifestTypesPath, 'utf8');

    // Extract registered fallback IDs from REGISTERED_FALLBACK_IDS array literal.
    const match = typesSrc.match(/REGISTERED_FALLBACK_IDS[^=]*=\s*\[([\s\S]*?)\];/);
    assert.ok(match, 'Could not find REGISTERED_FALLBACK_IDS in assetManifest.ts');
    const registeredFallbacks = new Set(
      [...match[1].matchAll(/'([^']+)'/g)].map((m) => m[1]),
    );

    assert.ok(Array.isArray(manifest.assets) && manifest.assets.length > 0);
    const seenIds = new Set();

    for (const entry of manifest.assets) {
      assert.ok(entry.id && !seenIds.has(entry.id), `Duplicate or missing asset id: ${entry.id}`);
      seenIds.add(entry.id);
      assert.ok(entry.license === 'CC0-1.0', `Asset ${entry.id} must declare CC0-1.0 license`);
      assert.ok(credits.includes(`\`${entry.id}\``), `Asset ${entry.id} missing from CREDITS.md`);

      const diskPath = path.join(publicDir, entry.url.replace(/^\//, ''));
      const existsOnDisk = fs.existsSync(diskPath) && fs.statSync(diskPath).size > 0;
      const hasFallback = registeredFallbacks.has(entry.fallbackId);

      assert.ok(
        existsOnDisk || hasFallback,
        `Asset ${entry.id} neither exists on disk (${diskPath}) nor has a registered fallback (${entry.fallbackId})`,
      );

      if (entry.packaged) {
        assert.ok(
          existsOnDisk,
          `Packaged asset ${entry.id} expected on disk at ${diskPath}`,
        );
      }
    }
  });
});
