import * as THREE from 'three';
import type { FloorMaterial } from '../model/types';

const texCache = new Map<string, THREE.Texture>();

function canvasTexture(key: string, size: number, draw: (g: CanvasRenderingContext2D, s: number) => void, metersPerTile: number) {
  const cached = texCache.get(key);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / metersPerTile, 1 / metersPerTile);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}

/** Deterministic pseudo-random so textures look the same on every load. */
function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

function planks(g: CanvasRenderingContext2D, s: number, base: [number, number, number], seed: number) {
  const r = rng(seed);
  const rows = 8;
  const h = s / rows;
  for (let i = 0; i < rows; i++) {
    let x = -r() * s * 0.5;
    while (x < s) {
      const len = s * (0.35 + r() * 0.45);
      const v = (r() - 0.5) * 22;
      g.fillStyle = `rgb(${base[0] + v},${base[1] + v * 0.8},${base[2] + v * 0.6})`;
      g.fillRect(x, i * h, len, h);
      // grain
      g.strokeStyle = `rgba(60,35,15,${0.05 + r() * 0.05})`;
      g.lineWidth = 1;
      for (let k = 0; k < 5; k++) {
        const y = i * h + r() * h;
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + len * 0.3, y + (r() - 0.5) * 6, x + len * 0.7, y + (r() - 0.5) * 6, x + len, y);
        g.stroke();
      }
      g.fillStyle = 'rgba(40,25,10,0.35)';
      g.fillRect(x, i * h, 1.5, h);
      x += len;
    }
    g.fillStyle = 'rgba(40,25,10,0.3)';
    g.fillRect(0, i * h, s, 1.5);
  }
}

export function floorTexture(kind: FloorMaterial): THREE.Texture {
  switch (kind) {
    case 'oak':
      return canvasTexture('oak', 1024, (g, s) => planks(g, s, [196, 160, 118], 7), 1.6);
    case 'walnut':
      return canvasTexture('walnut', 1024, (g, s) => planks(g, s, [120, 84, 58], 11), 1.6);
    case 'tiles':
      return canvasTexture(
        'tiles',
        512,
        (g, s) => {
          const r = rng(3);
          const n = 4;
          const w = s / n;
          for (let i = 0; i < n; i++)
            for (let j = 0; j < n; j++) {
              const v = 226 + (r() - 0.5) * 10;
              g.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
              g.fillRect(i * w, j * w, w, w);
            }
          g.strokeStyle = '#b9b2a8';
          g.lineWidth = 3;
          for (let i = 0; i <= n; i++) {
            g.beginPath();
            g.moveTo(i * w, 0);
            g.lineTo(i * w, s);
            g.moveTo(0, i * w);
            g.lineTo(s, i * w);
            g.stroke();
          }
        },
        1.2,
      );
    case 'concrete':
      return canvasTexture(
        'concrete',
        512,
        (g, s) => {
          g.fillStyle = '#b7b3ad';
          g.fillRect(0, 0, s, s);
          const r = rng(5);
          for (let i = 0; i < 4000; i++) {
            const v = 150 + r() * 60;
            g.fillStyle = `rgba(${v},${v},${v - 4},0.25)`;
            g.fillRect(r() * s, r() * s, 2 + r() * 3, 2 + r() * 3);
          }
        },
        2,
      );
    case 'carpet':
    default:
      return canvasTexture(
        'carpet',
        256,
        (g, s) => {
          g.fillStyle = '#c9c1b5';
          g.fillRect(0, 0, s, s);
          const r = rng(9);
          for (let i = 0; i < 6000; i++) {
            const v = 175 + r() * 50;
            g.fillStyle = `rgba(${v},${v - 6},${v - 14},0.35)`;
            g.fillRect(r() * s, r() * s, 1.5, 1.5);
          }
        },
        0.8,
      );
  }
}

const matCache = new Map<string, THREE.Material>();

export function stdMat(color: string, roughness = 0.75, metalness = 0): THREE.MeshStandardMaterial {
  const k = `${color}|${roughness}|${metalness}`;
  let m = matCache.get(k) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    matCache.set(k, m);
  }
  return m;
}

export function floorMat(kind: FloorMaterial) {
  const k = `floor|${kind}`;
  let m = matCache.get(k) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: floorTexture(kind), roughness: kind === 'tiles' ? 0.35 : 0.7 });
    matCache.set(k, m);
  }
  return m;
}

export const glassMat = new THREE.MeshPhysicalMaterial({
  color: '#cfe3ee',
  roughness: 0.05,
  metalness: 0,
  transmission: 0.6,
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
  side: THREE.DoubleSide,
});
