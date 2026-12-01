import * as THREE from 'three';
import type { Furniture } from '../model/types';
import { stdMat } from './materials';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
const sphGeo = new THREE.SphereGeometry(0.5, 20, 14);
const shadeGeo = new THREE.CylinderGeometry(0.12, 0.2, 0.3, 24, 1, true);
const shadeMat = new THREE.MeshStandardMaterial({ color: '#f3ead9', emissive: '#ffe2b0', emissiveIntensity: 0.6, side: THREE.DoubleSide });

function shade(hex: string, f: number) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return `#${c.getHexString()}`;
}

/** Adds a box given its min-corner style placement in local furniture space (meters). */
function box(g: THREE.Group, color: string, w: number, h: number, d: number, x: number, y: number, z: number, rough = 0.8) {
  const m = new THREE.Mesh(boxGeo, stdMat(color, rough));
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  return m;
}

function cyl(g: THREE.Group, color: string, r: number, h: number, x: number, y: number, z: number, rough = 0.6) {
  const m = new THREE.Mesh(cylGeo, stdMat(color, rough));
  m.scale.set(r * 2, h, r * 2);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  g.add(m);
  return m;
}

/**
 * Builds a simple, recognisable 3D model for a furniture piece.
 * Local frame: width along x, depth along z, front facing +z, origin at floor centre.
 */
export function buildFurniture(f: Furniture): THREE.Group {
  const g = new THREE.Group();
  const { w, d, h, color } = f;
  const hw = w / 2;
  const hd = d / 2;
  const dark = shade(color, 0.75);
  const legs = (legH: number, inset = 0.05, col = '#3b342e', r = 0.022) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) cyl(g, col, r, legH, sx * (hw - inset), 0, sz * (hd - inset));
  };

  switch (f.type) {
    case 'sofa':
    case 'armchair': {
      const seatH = h * 0.5;
      const arm = Math.min(w * 0.12, 0.2);
      legs(0.08, 0.06);
      box(g, color, w, seatH - 0.08, d, 0, 0.08, 0);
      box(g, dark, w, h - 0.08, d * 0.25, 0, 0.08, -hd + d * 0.125);
      box(g, dark, arm, h * 0.72 - 0.08, d, -hw + arm / 2, 0.08, 0);
      box(g, dark, arm, h * 0.72 - 0.08, d, hw - arm / 2, 0.08, 0);
      const n = f.type === 'sofa' ? Math.max(2, Math.round((w - 2 * arm) / 0.7)) : 1;
      const cw = (w - 2 * arm) / n;
      for (let i = 0; i < n; i++) box(g, shade(color, 1.05), cw - 0.02, 0.12, d * 0.72, -hw + arm + cw * (i + 0.5), seatH, hd - d * 0.36);
      break;
    }
    case 'bed':
    case 'bedSingle': {
      box(g, '#8a6e55', w, 0.28, d, 0, 0, 0);
      box(g, '#7a604a', w, 0.95, 0.08, 0, 0, -hd + 0.04);
      box(g, '#fbfaf7', w - 0.06, 0.2, d - 0.12, 0, 0.28, 0.03);
      box(g, color, w - 0.02, 0.06, d * 0.62, 0, 0.45, hd - d * 0.31);
      const n = f.type === 'bed' ? 2 : 1;
      const pw = (w - 0.15 * (n + 1)) / n;
      for (let i = 0; i < n; i++) box(g, '#ffffff', pw, 0.12, 0.38, -hw + 0.15 + pw / 2 + i * (pw + 0.15), 0.46, -hd + 0.32);
      break;
    }
    case 'table':
    case 'desk':
      legs(h - 0.035, 0.06, f.type === 'desk' ? '#2f2b28' : shade(color, 0.7), 0.025);
      box(g, color, w, 0.035, d, 0, h - 0.035, 0, 0.6);
      break;
    case 'chair':
      legs(0.44, 0.04, '#2f2b28', 0.015);
      box(g, color, w, 0.04, d, 0, 0.44, 0, 0.6);
      box(g, color, w, h - 0.48, 0.03, 0, 0.48, -hd + 0.015, 0.6);
      break;
    case 'wardrobe': {
      box(g, color, w, h, d, 0, 0, 0, 0.6);
      const n = Math.max(1, Math.round(w / 0.5));
      for (let i = 1; i < n; i++) box(g, shade(color, 0.85), 0.006, h - 0.04, 0.005, -hw + (w * i) / n, 0.02, hd + 0.002);
      for (let i = 0; i < n; i++) box(g, '#8f8a84', 0.015, 0.3, 0.02, -hw + (w * (i + 0.5)) / n + (i % 2 ? -1 : 1) * 0.12, h * 0.45, hd + 0.01, 0.3);
      break;
    }
    case 'shelf': {
      const shelves = Math.max(3, Math.round(h / 0.38));
      box(g, color, 0.025, h, d, -hw + 0.0125, 0, 0);
      box(g, color, 0.025, h, d, hw - 0.0125, 0, 0);
      box(g, shade(color, 0.92), w, h, 0.01, 0, 0, -hd + 0.005);
      for (let i = 0; i <= shelves; i++) box(g, color, w, 0.025, d, 0, (i * (h - 0.025)) / shelves, 0);
      const bookCols = ['#7b8f9e', '#b5683b', '#d9c7a8', '#4f5b52', '#a24b3c'];
      for (let i = 0; i < shelves; i++) {
        let x = -hw + 0.04;
        let k = i * 3;
        while (x < hw - 0.12) {
          const bw = 0.03 + ((k * 37) % 5) * 0.008;
          const bh = 0.2 + ((k * 13) % 4) * 0.03;
          if ((k * 7) % 5 !== 0) box(g, bookCols[k % bookCols.length], bw, bh, d * 0.7, x + bw / 2, (i * (h - 0.025)) / shelves + 0.025, 0.02);
          x += bw + 0.005;
          k++;
        }
      }
      break;
    }
    case 'tv':
      box(g, color, w, h, d, 0, 0, 0, 0.5);
      box(g, '#111111', w * 0.8, w * 0.8 * 0.56, 0.04, 0, h + 0.12, -hd + 0.1, 0.25);
      box(g, '#222222', 0.2, 0.12, 0.15, 0, h, -hd + 0.1);
      break;
    case 'kitchen': {
      box(g, color, w, h - 0.04, d - 0.02, 0, 0, 0.01, 0.5);
      box(g, '#cfc8bd', w + 0.01, 0.04, d, 0, h - 0.04, 0, 0.35);
      const n = Math.max(1, Math.round(w / 0.6));
      for (let i = 1; i < n; i++) box(g, shade(color, 0.85), 0.006, h - 0.1, 0.005, -hw + (w * i) / n, 0.08, hd + 0.001);
      box(g, '#b8bcc0', w * 0.22, 0.02, d * 0.55, -hw + w * 0.26, h - 0.03, 0, 0.2);
      box(g, '#1d1d1d', w * 0.3, 0.012, d * 0.6, -hw + w * 0.72, h, 0, 0.2);
      cyl(g, '#b8bcc0', 0.015, 0.3, -hw + w * 0.26, h, -hd + 0.08, 0.2);
      // upper cabinets
      box(g, color, w, 0.7, 0.35, 0, 1.45, -hd + 0.175, 0.5);
      break;
    }
    case 'fridge':
      box(g, color, w, h, d, 0, 0, 0, 0.35);
      box(g, shade(color, 0.8), w, 0.01, 0.005, 0, h * 0.62, hd + 0.002);
      box(g, '#8f8a84', 0.02, 0.35, 0.03, hw - 0.06, h * 0.68, hd + 0.015, 0.3);
      break;
    case 'bathtub': {
      box(g, color, w, h, d, 0, 0, 0, 0.25);
      const inner = new THREE.Mesh(boxGeo, stdMat('#dde7ec', 0.15));
      inner.scale.set(w - 0.14, 0.02, d - 0.14);
      inner.position.set(0, h - 0.005, 0);
      g.add(inner);
      break;
    }
    case 'shower':
      box(g, color, w, 0.05, d, 0, 0, 0, 0.3);
      box(g, '#cfe3ee', 0.01, h, d, hw, 0, 0, 0.05).material = stdMat('#d6e6ee', 0.05);
      cyl(g, '#b8bcc0', 0.012, h - 0.2, -hw + 0.06, 0, -hd + 0.06, 0.2);
      cyl(g, '#b8bcc0', 0.1, 0.02, -hw + 0.2, h - 0.2, -hd + 0.2, 0.2);
      break;
    case 'toilet':
      box(g, color, w, 0.4, d * 0.3, 0, 0.3, -hd + d * 0.15, 0.2);
      cyl(g, color, w / 2, h, 0, 0, hd - d * 0.35, 0.2);
      break;
    case 'sink':
      box(g, shade('#c9b79c', 1), w, h - 0.12, d, 0, 0.12, 0, 0.6);
      box(g, color, w, 0.05, d, 0, h - 0.05, 0, 0.2);
      box(g, '#cfd6da', w * 0.6, 0.01, d * 0.6, 0, h - 0.005, 0.02, 0.15);
      cyl(g, '#b8bcc0', 0.012, 0.18, 0, h, -hd + 0.07, 0.2);
      box(g, '#cfe3ee', w * 0.8, 0.7, 0.01, 0, h + 0.25, -hd + 0.005, 0.05).material = stdMat('#e6eef2', 0.05, 0.6);
      break;
    case 'plant': {
      cyl(g, '#d8cbb8', Math.min(w, d) * 0.28, 0.34, 0, 0, 0, 0.8);
      const leaves = new THREE.Group();
      const r = Math.min(w, d) / 2;
      for (let i = 0; i < 6; i++) {
        const m = new THREE.Mesh(sphGeo, stdMat(i % 2 ? color : shade(color, 0.85), 0.9));
        const a = (i / 6) * Math.PI * 2;
        m.scale.set(r * 1.1, (h - 0.34) * 0.55, r * 1.1);
        m.position.set(Math.cos(a) * r * 0.35, 0.34 + (h - 0.34) * (0.4 + (i % 3) * 0.12), Math.sin(a) * r * 0.35);
        m.castShadow = true;
        leaves.add(m);
      }
      g.add(leaves);
      break;
    }
    case 'lamp': {
      cyl(g, color, 0.14, 0.03, 0, 0, 0, 0.4);
      cyl(g, color, 0.012, h - 0.3, 0, 0.03, 0, 0.4);
      const shadeM = new THREE.Mesh(shadeGeo, shadeMat);
      shadeM.position.set(0, h - 0.15, 0);
      g.add(shadeM);
      const light = new THREE.PointLight('#ffd9a0', 0.8, 4, 2);
      light.position.set(0, h - 0.2, 0);
      g.add(light);
      break;
    }
    case 'stairs': {
      // Solid straight flight: first step at the front (+z), climbing toward the back (−z).
      const n = Math.max(3, Math.round(h / 0.18));
      const run = d / n;
      for (let i = 0; i < n; i++) {
        const rise = (h * (i + 1)) / n;
        box(g, i % 2 ? color : shade(color, 0.94), w, rise, run + 0.002, 0, 0, hd - run * (i + 0.5), 0.7);
      }
      // Handrail on the open side
      const rail = Math.atan2(h, d);
      const r = new THREE.Mesh(boxGeo, stdMat('#3b342e', 0.5));
      r.scale.set(0.04, 0.04, Math.hypot(h, d));
      r.position.set(hw - 0.03, h / 2 + 0.9, 0);
      r.rotation.x = rail;
      g.add(r);
      for (let i = 0; i <= 3; i++) {
        const t = i / 3;
        cyl(g, '#3b342e', 0.012, 0.9, hw - 0.03, h * t, hd - d * t, 0.5);
      }
      break;
    }
    case 'rug': {
      const m = box(g, color, w, 0.012, d, 0, 0, 0, 1);
      m.castShadow = false;
      break;
    }
    default:
      box(g, color, w, h, d, 0, 0, 0);
  }

  g.position.set(f.x, 0, f.y);
  g.rotation.y = (-f.rotation * Math.PI) / 180;
  g.userData = { kind: 'furniture', id: f.id };
  return g;
}
