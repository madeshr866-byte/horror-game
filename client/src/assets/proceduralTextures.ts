import * as THREE from 'three';
import type { GraphicsQuality } from '../settings/settingsStore.js';

export type TextureSetId =
  | 'plaster_worn'
  | 'plaster_hall'
  | 'wood_floor'
  | 'wood_dark'
  | 'carpet_aged'
  | 'tile_kitchen'
  | 'tile_bath'
  | 'concrete_stair'
  | 'ceiling_popcorn'
  | 'brushed_metal'
  | 'fabric_curtain'
  | 'forest_ground'
  | 'dirt_trail'
  | 'stone_ruin'
  | 'carpet_office'
  | 'linoleum_office'
  | 'ceiling_drop';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

const QUALITY_TEX_SIZE: Readonly<Record<GraphicsQuality, number>> = {
  mobile: 256,
  low: 256,
  medium: 512,
  high: 1024,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for procedural texture');
  return [c, ctx];
}

function finalizeTex(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = canvas.width <= 256 ? 1 : 4;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

function fillGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  rng: () => number,
  alpha: number,
  bright = false,
): void {
  const count = Math.floor(size * size * 0.045);
  for (let i = 0; i < count; i += 1) {
    const x = Math.floor(rng() * size);
    const y = Math.floor(rng() * size);
    const r = 1 + rng() * 3;
    ctx.fillStyle = bright
      ? `rgba(255,250,240,${(rng() * alpha).toFixed(3)})`
      : `rgba(10,10,12,${(rng() * alpha).toFixed(3)})`;
    ctx.fillRect(x, y, r, r);
  }
}

export class ProceduralTextureLibrary {
  private readonly cache = new Map<string, PbrTextureSet>();
  private lightPoolTex: THREE.CanvasTexture | null = null;
  private maxSize = QUALITY_TEX_SIZE.high;

  constructor(quality: GraphicsQuality = 'high') {
    this.maxSize = QUALITY_TEX_SIZE[quality];
  }

  getQualitySize(): number {
    return this.maxSize;
  }

  setQuality(quality: GraphicsQuality): boolean {
    const nextSize = QUALITY_TEX_SIZE[quality];
    if (nextSize === this.maxSize) return false;
    this.maxSize = nextSize;
    this.clearCache();
    return true;
  }

  getLightPoolTexture(): THREE.CanvasTexture {
    if (this.lightPoolTex) return this.lightPoolTex;
    const size = 256;
    const [canvas, ctx] = makeCanvas(size);
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.03,
      size * 0.5,
      size * 0.5,
      size * 0.5,
    );
    grad.addColorStop(0, 'rgba(255, 222, 165, 0.52)');
    grad.addColorStop(0.35, 'rgba(235, 185, 120, 0.22)');
    grad.addColorStop(0.75, 'rgba(180, 130, 82, 0.05)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.lightPoolTex = tex;
    return tex;
  }

  getSet(id: TextureSetId, repeatX = 1, repeatY = 1): PbrTextureSet {
    const key = `${id}:${this.maxSize}:${repeatX}:${repeatY}`;
    const existing = this.cache.get(key);
    if (existing) return existing;

    const size = Math.min(1024, this.maxSize);
    const [cMap, ctxMap] = makeCanvas(size);
    const [cRough, ctxRough] = makeCanvas(size);
    const [cBump, ctxBump] = makeCanvas(size);
    const rng = mulberry32(id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7));

    ctxRough.fillStyle = '#cfcfcf';
    ctxRough.fillRect(0, 0, size, size);
    ctxBump.fillStyle = '#808080';
    ctxBump.fillRect(0, 0, size, size);

    switch (id) {
      case 'wood_floor': {
        const planks = 8;
        const pH = size / planks;
        for (let row = 0; row < planks; row += 1) {
          const y = row * pH;
          const baseHue = 28 + (rng() - 0.5) * 6;
          const baseLight = 26 + rng() * 9;
          ctxMap.fillStyle = `hsl(${baseHue}, 30%, ${baseLight}%)`;
          ctxMap.fillRect(0, y, size, pH);
          for (let g = 0; g < 18; g += 1) {
            const gy = y + rng() * pH;
            ctxMap.fillStyle = `rgba(25,14,6,${(0.06 + rng() * 0.14).toFixed(3)})`;
            ctxMap.fillRect(0, gy, size, 1 + rng() * 2);
            ctxBump.fillStyle = `rgba(110,110,110,${(0.15 + rng() * 0.25).toFixed(3)})`;
            ctxBump.fillRect(0, gy, size, 1.5);
          }
          // Plank seams
          ctxMap.fillStyle = 'rgba(18,12,8,0.75)';
          ctxMap.fillRect(0, y, size, Math.max(2, size * 0.006));
          ctxBump.fillStyle = '#202020';
          ctxBump.fillRect(0, y, size, Math.max(2, size * 0.006));
          ctxRough.fillStyle = `rgb(${155 + Math.floor(rng() * 50)},${155 + Math.floor(rng() * 50)},${155 + Math.floor(rng() * 50)})`;
          ctxRough.fillRect(0, y + 2, size, pH - 2);
          const stagger = Math.floor(((row % 2) * 0.5 + rng() * 0.2) * size);
          ctxMap.fillStyle = 'rgba(18,12,8,0.7)';
          ctxMap.fillRect(stagger, y, Math.max(2, size * 0.005), pH);
          ctxBump.fillStyle = '#202020';
          ctxBump.fillRect(stagger, y, Math.max(2, size * 0.005), pH);
        }
        fillGrain(ctxMap, size, rng, 0.12);
        break;
      }
      case 'wood_dark': {
        ctxMap.fillStyle = '#4a3324';
        ctxMap.fillRect(0, 0, size, size);
        for (let i = 0; i < 42; i += 1) {
          const x = rng() * size;
          const w = 2 + rng() * (size * 0.03);
          ctxMap.fillStyle = rng() > 0.5 ? 'rgba(26,15,8,0.18)' : 'rgba(98,68,45,0.14)';
          ctxMap.fillRect(x, 0, w, size);
          ctxBump.fillStyle = rng() > 0.5 ? '#666666' : '#949494';
          ctxBump.fillRect(x, 0, w, size);
        }
        ctxRough.fillStyle = '#b4b4b4';
        ctxRough.fillRect(0, 0, size, size);
        break;
      }
      case 'plaster_worn':
      case 'plaster_hall': {
        const isHall = id === 'plaster_hall';
        ctxMap.fillStyle = isHall ? '#6a6658' : '#736f65';
        ctxMap.fillRect(0, 0, size, size);
        // Subtle aged wallpaper stripes in hall
        if (isHall) {
          const stripes = 12;
          const sw = size / stripes;
          for (let i = 0; i < stripes; i += 1) {
            ctxMap.fillStyle = i % 2 === 0 ? 'rgba(42,38,30,0.14)' : 'rgba(130,126,105,0.08)';
            ctxMap.fillRect(i * sw, 0, sw * 0.5, size);
          }
          // Lower wainscot band
          ctxMap.fillStyle = '#474036';
          ctxMap.fillRect(0, size * 0.68, size, size * 0.32);
          ctxMap.fillStyle = '#2d2620';
          ctxMap.fillRect(0, size * 0.67, size, size * 0.025);
        }
        // Water stains near top/bottom
        for (let i = 0; i < 6; i += 1) {
          const sx = rng() * size;
          const sy = rng() > 0.5 ? 0 : size * 0.8;
          const rad = size * (0.09 + rng() * 0.14);
          const g = ctxMap.createRadialGradient(sx, sy, 2, sx, sy, rad);
          g.addColorStop(0, 'rgba(32,26,19,0.28)');
          g.addColorStop(1, 'rgba(32,26,19,0)');
          ctxMap.fillStyle = g;
          ctxMap.fillRect(sx - rad, sy - rad, rad * 2, rad * 2);
        }
        fillGrain(ctxMap, size, rng, 0.16);
        fillGrain(ctxBump, size, rng, 0.25, true);
        ctxRough.fillStyle = '#e0e0e0';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxRough, size, rng, 0.18, false);
        break;
      }
      case 'tile_kitchen': {
        const grid = 6;
        const step = size / grid;
        for (let y = 0; y < grid; y += 1) {
          for (let x = 0; x < grid; x += 1) {
            const dark = (x + y) % 2 === 0;
            ctxMap.fillStyle = dark ? '#3e423d' : '#736f63';
            ctxMap.fillRect(x * step, y * step, step, step);
            ctxRough.fillStyle = dark ? '#8a8a8a' : '#727272';
            ctxRough.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
            ctxBump.fillStyle = '#999999';
            ctxBump.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
          }
        }
        ctxMap.strokeStyle = 'rgba(20,18,16,0.75)';
        ctxMap.lineWidth = Math.max(2, size * 0.008);
        ctxBump.strokeStyle = '#303030';
        ctxBump.lineWidth = Math.max(2, size * 0.008);
        for (let i = 0; i <= grid; i += 1) {
          const pos = i * step;
          ctxMap.beginPath();
          ctxMap.moveTo(pos, 0);
          ctxMap.lineTo(pos, size);
          ctxMap.moveTo(0, pos);
          ctxMap.lineTo(size, pos);
          ctxMap.stroke();
          ctxBump.beginPath();
          ctxBump.moveTo(pos, 0);
          ctxBump.lineTo(pos, size);
          ctxBump.moveTo(0, pos);
          ctxBump.lineTo(size, pos);
          ctxBump.stroke();
        }
        fillGrain(ctxMap, size, rng, 0.14);
        break;
      }
      case 'tile_bath': {
        const grid = 8;
        const step = size / grid;
        ctxMap.fillStyle = '#5d6b69';
        ctxMap.fillRect(0, 0, size, size);
        for (let y = 0; y < grid; y += 1) {
          for (let x = 0; x < grid; x += 1) {
            const v = 90 + Math.floor(rng() * 18);
            ctxMap.fillStyle = `rgb(${v},${v + 12},${v + 10})`;
            ctxMap.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
            ctxRough.fillStyle = '#555555';
            ctxRough.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
            ctxBump.fillStyle = '#a8a8a8';
            ctxBump.fillRect(x * step + 2, y * step + 2, step - 4, step - 4);
          }
        }
        fillGrain(ctxMap, size, rng, 0.1);
        break;
      }
      case 'carpet_aged': {
        ctxMap.fillStyle = '#5b3932';
        ctxMap.fillRect(0, 0, size, size);
        // Subtle woven border motif
        const pad = size * 0.08;
        ctxMap.strokeStyle = 'rgba(138,108,74,0.45)';
        ctxMap.lineWidth = Math.max(4, size * 0.025);
        ctxMap.strokeRect(pad, pad, size - pad * 2, size - pad * 2);
        ctxMap.strokeStyle = 'rgba(32,20,16,0.35)';
        ctxMap.lineWidth = Math.max(2, size * 0.01);
        ctxMap.strokeRect(pad * 1.5, pad * 1.5, size - pad * 3, size - pad * 3);
        fillGrain(ctxMap, size, rng, 0.25);
        fillGrain(ctxMap, size, rng, 0.14, true);
        ctxRough.fillStyle = '#f2f2f2';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.35, true);
        break;
      }
      case 'concrete_stair': {
        ctxMap.fillStyle = '#4e5052';
        ctxMap.fillRect(0, 0, size, size);
        fillGrain(ctxMap, size, rng, 0.24);
        fillGrain(ctxMap, size, rng, 0.12, true);
        ctxRough.fillStyle = '#dadada';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.3, false);
        break;
      }
      case 'ceiling_popcorn': {
        ctxMap.fillStyle = '#575856';
        ctxMap.fillRect(0, 0, size, size);
        fillGrain(ctxMap, size, rng, 0.2, true);
        fillGrain(ctxMap, size, rng, 0.2, false);
        ctxRough.fillStyle = '#f5f5f5';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.45, true);
        break;
      }
      case 'brushed_metal': {
        ctxMap.fillStyle = '#6c7276';
        ctxMap.fillRect(0, 0, size, size);
        for (let i = 0; i < 64; i += 1) {
          const y = rng() * size;
          ctxMap.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(10,12,14,0.12)';
          ctxMap.fillRect(0, y, size, 1 + rng() * 2);
        }
        ctxRough.fillStyle = '#666666';
        ctxRough.fillRect(0, 0, size, size);
        break;
      }
      case 'fabric_curtain': {
        ctxMap.fillStyle = '#9aa8a6';
        ctxMap.fillRect(0, 0, size, size);
        const pleats = 10;
        const pw = size / pleats;
        for (let i = 0; i < pleats; i += 1) {
          const g = ctxMap.createLinearGradient(i * pw, 0, (i + 1) * pw, 0);
          g.addColorStop(0, 'rgba(30,38,40,0.28)');
          g.addColorStop(0.5, 'rgba(220,232,230,0.18)');
          g.addColorStop(1, 'rgba(30,38,40,0.28)');
          ctxMap.fillStyle = g;
          ctxMap.fillRect(i * pw, 0, pw, size);
        }
        fillGrain(ctxMap, size, rng, 0.12);
        ctxRough.fillStyle = '#d4d4d4';
        ctxRough.fillRect(0, 0, size, size);
        break;
      }
      case 'forest_ground': {
        ctxMap.fillStyle = '#1f2b1b';
        ctxMap.fillRect(0, 0, size, size);
        // Dark loam & mossy patches
        for (let i = 0; i < 42; i += 1) {
          const x = rng() * size;
          const y = rng() * size;
          const r = size * (0.04 + rng() * 0.08);
          ctxMap.fillStyle = rng() > 0.45 ? 'rgba(42,58,31,0.34)' : 'rgba(26,22,16,0.35)';
          ctxMap.beginPath();
          ctxMap.arc(x, y, r, 0, Math.PI * 2);
          ctxMap.fill();
        }
        // Pine needles
        for (let i = 0; i < 220; i += 1) {
          const x = rng() * size;
          const y = rng() * size;
          const a = rng() * Math.PI * 2;
          const len = 6 + rng() * 14;
          ctxMap.strokeStyle = rng() > 0.5 ? 'rgba(66,46,28,0.42)' : 'rgba(34,50,26,0.42)';
          ctxMap.lineWidth = 1.5;
          ctxMap.beginPath();
          ctxMap.moveTo(x, y);
          ctxMap.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
          ctxMap.stroke();
        }
        fillGrain(ctxMap, size, rng, 0.22);
        ctxRough.fillStyle = '#f2f2f2';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.35, true);
        break;
      }
      case 'dirt_trail': {
        ctxMap.fillStyle = '#47392c';
        ctxMap.fillRect(0, 0, size, size);
        for (let i = 0; i < 36; i += 1) {
          const x = rng() * size;
          const y = rng() * size;
          const r = size * (0.03 + rng() * 0.07);
          ctxMap.fillStyle = rng() > 0.5 ? 'rgba(84,68,52,0.28)' : 'rgba(42,32,24,0.3)';
          ctxMap.beginPath();
          ctxMap.arc(x, y, r, 0, Math.PI * 2);
          ctxMap.fill();
        }
        // Small gravel pebbles
        for (let i = 0; i < 160; i += 1) {
          const x = rng() * size;
          const y = rng() * size;
          const r = 1.5 + rng() * 3.5;
          ctxMap.fillStyle = rng() > 0.5 ? 'rgba(115,105,94,0.35)' : 'rgba(28,22,18,0.4)';
          ctxMap.fillRect(x, y, r, r);
        }
        fillGrain(ctxMap, size, rng, 0.2);
        ctxRough.fillStyle = '#ededed';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.38, true);
        break;
      }
      case 'stone_ruin': {
        ctxMap.fillStyle = '#4c5149';
        ctxMap.fillRect(0, 0, size, size);
        const rows = 8;
        const rh = size / rows;
        for (let r = 0; r < rows; r += 1) {
          const offset = (r % 2) * (size * 0.125);
          const cols = 4;
          const cw = size / cols;
          for (let c = -1; c <= cols; c += 1) {
            const shade = 68 + Math.floor(rng() * 28);
            ctxMap.fillStyle = `rgb(${shade},${shade + 4},${shade - 2})`;
            ctxMap.fillRect(c * cw + offset + 2, r * rh + 2, cw - 4, rh - 4);
            // Moss smear on lower courses
            if (rng() > 0.55) {
              ctxMap.fillStyle = 'rgba(46,72,38,0.28)';
              ctxMap.fillRect(c * cw + offset + 4, r * rh + rh * 0.5, cw * 0.55, rh * 0.42);
            }
          }
        }
        fillGrain(ctxMap, size, rng, 0.24);
        ctxRough.fillStyle = '#dcdcdc';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.42, false);
        break;
      }
      case 'carpet_office': {
        ctxMap.fillStyle = '#363f48';
        ctxMap.fillRect(0, 0, size, size);
        const tiles = 4;
        const tw = size / tiles;
        for (let r = 0; r < tiles; r += 1) {
          for (let c = 0; c < tiles; c += 1) {
            const delta = ((r + c) % 2 === 0 ? 5 : -4) + Math.floor((rng() - 0.5) * 6);
            ctxMap.fillStyle = `rgb(${54 + delta},${63 + delta},${72 + delta})`;
            ctxMap.fillRect(c * tw + 1, r * tw + 1, tw - 2, tw - 2);
            ctxMap.fillStyle = 'rgba(18,22,26,0.35)';
            ctxMap.fillRect(c * tw, r * tw, tw, 2);
            ctxMap.fillRect(c * tw, r * tw, 2, tw);
          }
        }
        fillGrain(ctxMap, size, rng, 0.16, true);
        fillGrain(ctxMap, size, rng, 0.16, false);
        ctxRough.fillStyle = '#f2f2f2';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.28, true);
        break;
      }
      case 'linoleum_office': {
        ctxMap.fillStyle = '#62686b';
        ctxMap.fillRect(0, 0, size, size);
        const tiles = 4;
        const tw = size / tiles;
        for (let r = 0; r < tiles; r += 1) {
          for (let c = 0; c < tiles; c += 1) {
            const shade = (r + c) % 2 === 0 ? 104 : 92;
            ctxMap.fillStyle = `rgb(${shade},${shade + 3},${shade + 1})`;
            ctxMap.fillRect(c * tw + 1, r * tw + 1, tw - 2, tw - 2);
          }
        }
        // Subtle scuff marks
        for (let i = 0; i < 30; i += 1) {
          ctxMap.strokeStyle = 'rgba(32,34,34,0.22)';
          ctxMap.lineWidth = 2;
          const x = rng() * size;
          const y = rng() * size;
          ctxMap.beginPath();
          ctxMap.moveTo(x, y);
          ctxMap.lineTo(x + (rng() - 0.5) * 44, y + (rng() - 0.5) * 18);
          ctxMap.stroke();
        }
        fillGrain(ctxMap, size, rng, 0.14);
        ctxRough.fillStyle = '#a8a8a8';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.18, false);
        break;
      }
      case 'ceiling_drop': {
        ctxMap.fillStyle = '#5c6166';
        ctxMap.fillRect(0, 0, size, size);
        const cells = 4;
        const cw = size / cells;
        for (let r = 0; r < cells; r += 1) {
          for (let c = 0; c < cells; c += 1) {
            ctxMap.fillStyle = rng() > 0.12 ? '#686d72' : '#585d62';
            ctxMap.fillRect(c * cw + 3, r * cw + 3, cw - 6, cw - 6);
          }
        }
        ctxMap.fillStyle = '#3b4045';
        for (let i = 0; i <= cells; i += 1) {
          ctxMap.fillRect(i * cw - 2, 0, 4, size);
          ctxMap.fillRect(0, i * cw - 2, size, 4);
        }
        fillGrain(ctxMap, size, rng, 0.12);
        ctxRough.fillStyle = '#ececec';
        ctxRough.fillRect(0, 0, size, size);
        fillGrain(ctxBump, size, rng, 0.25, true);
        break;
      }
    }

    const set: PbrTextureSet = {
      map: finalizeTex(cMap, repeatX, repeatY, true),
      roughnessMap: finalizeTex(cRough, repeatX, repeatY, false),
      bumpMap: finalizeTex(cBump, repeatX, repeatY, false),
    };
    this.cache.set(key, set);
    return set;
  }

  clearCache(): void {
    for (const set of this.cache.values()) {
      set.map.dispose();
      set.roughnessMap.dispose();
      set.bumpMap.dispose();
    }
    this.cache.clear();
  }

  dispose(): void {
    this.clearCache();
    this.lightPoolTex?.dispose();
    this.lightPoolTex = null;
  }
}
