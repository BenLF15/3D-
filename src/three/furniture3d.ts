import * as THREE from 'three';
import type { Furniture } from '../model/types';
import { stdMat } from './materials';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24);
const sphGeo = new THREE.SphereGeometry(0.5, 20, 14);
const torusGeo = new THREE.TorusGeometry(0.33, 0.02, 8, 32);
const coneGeo = new THREE.ConeGeometry(0.5, 0.45, 8);
const fireMat = new THREE.MeshStandardMaterial({ color: '#ff9a50', emissive: '#ff7a20', emissiveIntensity: 1.2 });
const aquaMat = new THREE.MeshPhysicalMaterial({ color: '#7fb8d0', transparent: true, opacity: 0.55, roughness: 0.05 });
const waterMats = new Map<string, THREE.MeshPhysicalMaterial>();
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

function sph(g: THREE.Group, color: string, rx: number, ry: number, rz: number, x: number, y: number, z: number, rough = 0.9) {
  const m = new THREE.Mesh(sphGeo, stdMat(color, rough));
  m.scale.set(rx * 2, ry * 2, rz * 2);
  m.position.set(x, y, z);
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
    case 'cornerSofa': {
      // L-shape: long seat along the back (−z), short leg along the left side.
      const seatH = 0.42;
      const back = 0.22;
      const depth = 0.9;
      legs(0.08, 0.06);
      box(g, color, w, seatH - 0.08, depth, 0, 0.08, -hd + depth / 2);
      box(g, color, depth, seatH - 0.08, d - depth, -hw + depth / 2, 0.08, depth / 2);
      box(g, dark, w, h - 0.08, back, 0, 0.08, -hd + back / 2);
      box(g, dark, back, h - 0.08, d, -hw + back / 2, 0.08, 0);
      box(g, dark, 0.18, 0.62, depth, hw - 0.09, 0.08, -hd + depth / 2);
      box(g, shade(color, 1.06), w - back - 0.2, 0.12, depth - back - 0.02, back / 2 - 0.1, seatH, -hd + back + (depth - back) / 2);
      box(g, shade(color, 1.06), depth - back - 0.02, 0.12, d - depth, -hw + back + (depth - back) / 2, seatH, depth / 2);
      break;
    }
    case 'coffeeTable':
    case 'sideTable':
      legs(h - 0.03, 0.05, shade(color, 0.7), 0.018);
      box(g, color, w, 0.03, d, 0, h - 0.03, 0, 0.5);
      if (f.type === 'coffeeTable') box(g, shade(color, 0.85), w - 0.1, 0.02, d - 0.1, 0, 0.12, 0, 0.6);
      break;
    case 'sideboard':
    case 'dresser':
    case 'filingCabinet': {
      legs(0.1, 0.05, '#2f2b28', 0.015);
      box(g, color, w, h - 0.1, d, 0, 0.1, 0, 0.5);
      const rows = f.type === 'sideboard' ? 1 : 3;
      const cols = f.type === 'sideboard' ? Math.max(2, Math.round(w / 0.45)) : 1;
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const cw = w / cols;
          const rh = (h - 0.12) / rows;
          box(g, shade(color, 0.92), cw - 0.02, rh - 0.02, 0.01, -hw + cw * (c + 0.5), 0.11 + rh * r, hd + 0.005, 0.5);
          box(g, '#8f8a84', 0.12, 0.015, 0.02, -hw + cw * (c + 0.5), 0.11 + rh * (r + 0.7), hd + 0.015, 0.3);
        }
      break;
    }
    case 'bookcase': {
      box(g, color, 0.025, h, d, -hw + 0.0125, 0, 0);
      box(g, color, 0.025, h, d, hw - 0.0125, 0, 0);
      box(g, shade(color, 0.92), w, h, 0.01, 0, 0, -hd + 0.005);
      const shelves = 6;
      const cols = ['#7b8f9e', '#b5683b', '#d9c7a8', '#4f5b52', '#a24b3c', '#c9a27a'];
      for (let i = 0; i <= shelves; i++) box(g, color, w, 0.025, d, 0, (i * (h - 0.025)) / shelves, 0);
      for (let i = 0; i < shelves; i++) {
        let x = -hw + 0.04;
        let k = i * 5;
        while (x < hw - 0.08) {
          const bw = 0.025 + ((k * 31) % 4) * 0.008;
          if ((k * 11) % 6) box(g, cols[k % cols.length], bw, 0.18 + ((k * 7) % 3) * 0.03, d * 0.75, x + bw / 2, (i * (h - 0.025)) / shelves + 0.025, 0.01);
          x += bw + 0.004;
          k++;
        }
      }
      break;
    }
    case 'pouf':
      cyl(g, color, Math.min(w, d) / 2, h, 0, 0, 0, 0.95);
      break;
    case 'fireplace':
      box(g, color, w, 0.1, d, 0, 0, 0, 0.4);
      box(g, color, w * 0.9, h * 0.6, d * 0.9, 0, 0.1, 0, 0.4);
      box(g, '#ffb070', w * 0.6, h * 0.3, 0.01, 0, 0.25, hd * 0.9 + 0.006, 0.2).material = fireMat;
      cyl(g, color, 0.08, h * 0.3, 0, 0.1 + h * 0.6, -0.05, 0.4);
      break;
    case 'piano':
      box(g, color, w, h, d * 0.55, 0, 0, -hd + d * 0.275, 0.2);
      box(g, color, w, 0.06, d * 0.45, 0, 0.7, hd - d * 0.225, 0.2);
      box(g, '#f8f8f6', w - 0.1, 0.02, d * 0.2, 0, 0.76, -hd + d * 0.55 + d * 0.1, 0.3);
      legs(0.7, 0.05, color, 0.03);
      break;
    case 'nightstand':
      box(g, color, w, h, d, 0, 0, 0, 0.6);
      box(g, shade(color, 0.9), w - 0.04, 0.16, 0.01, 0, h - 0.22, hd + 0.005);
      break;
    case 'crib': {
      box(g, '#ffffff', w - 0.06, 0.12, d - 0.06, 0, 0.3, 0);
      for (const sx of [-1, 1]) box(g, color, 0.04, h, d, sx * (hw - 0.02), 0, 0);
      for (const sz of [-1, 1]) box(g, color, w, h, 0.04, 0, 0, sz * (hd - 0.02));
      break;
    }
    case 'bunkBed': {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, color, 0.06, h, 0.06, sx * (hw - 0.03), 0, sz * (hd - 0.03));
      for (const y of [0.25, h - 0.55]) {
        box(g, color, w, 0.1, d, 0, y, 0);
        box(g, '#fbfaf7', w - 0.08, 0.14, d - 0.08, 0, y + 0.1, 0);
        box(g, '#dfe5ea', w - 0.06, 0.04, d * 0.6, 0, y + 0.24, hd - d * 0.3);
      }
      box(g, color, 0.04, h, 0.04, hw - 0.15, 0, hd + 0.02);
      for (let i = 1; i < 5; i++) box(g, color, 0.3, 0.03, 0.03, hw - 0.3, (h * i) / 5, hd + 0.02);
      break;
    }
    case 'vanity':
      legs(h - 0.03, 0.04, shade(color, 0.8), 0.015);
      box(g, color, w, 0.05, d, 0, h - 0.05, 0, 0.4);
      box(g, '#dde8ee', w * 0.6, 0.7, 0.02, 0, h + 0.05, -hd + 0.02, 0.05).material = stdMat('#e6eef2', 0.05, 0.6);
      break;
    case 'roundTable': {
      cyl(g, shade(color, 0.7), 0.05, h - 0.03, 0, 0, 0, 0.5);
      cyl(g, shade(color, 0.7), 0.25, 0.03, 0, 0, 0, 0.5);
      cyl(g, color, Math.min(w, d) / 2, 0.03, 0, h - 0.03, 0, 0.5);
      break;
    }
    case 'bench':
      legs(h - 0.04, 0.06, shade(color, 0.7), 0.02);
      box(g, color, w, 0.04, d, 0, h - 0.04, 0, 0.6);
      break;
    case 'barStool':
      cyl(g, '#8f8a84', 0.02, h - 0.05, 0, 0, 0, 0.3);
      cyl(g, '#8f8a84', 0.18, 0.02, 0, 0, 0, 0.3);
      cyl(g, color, 0.18, 0.05, 0, h - 0.05, 0, 0.7);
      break;
    case 'officeChair':
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const leg = box(g, '#2b2826', 0.04, 0.03, 0.3, Math.sin(a) * 0.15, 0.04, Math.cos(a) * 0.15);
        leg.rotation.y = a;
      }
      cyl(g, '#8f8a84', 0.025, 0.4, 0, 0.05, 0, 0.3);
      box(g, color, 0.5, 0.08, 0.48, 0, 0.45, 0.03, 0.8);
      box(g, color, 0.46, 0.55, 0.06, 0, 0.55, -hd + 0.1, 0.8);
      break;
    case 'kitchenIsland':
      box(g, color, w, h - 0.04, d - 0.1, 0, 0, -0.05, 0.5);
      box(g, '#cfc8bd', w + 0.02, 0.04, d, 0, h - 0.04, 0, 0.35);
      box(g, '#1d1d1d', w * 0.4, 0.012, d * 0.5, -hw + w * 0.3, h, -0.1, 0.2);
      break;
    case 'kitchenL': {
      const kd = 0.62;
      box(g, color, w, h - 0.04, kd, 0, 0, -hd + kd / 2, 0.5);
      box(g, color, kd, h - 0.04, d - kd, -hw + kd / 2, 0, kd / 2, 0.5);
      box(g, '#cfc8bd', w, 0.04, kd + 0.02, 0, h - 0.04, -hd + kd / 2, 0.35);
      box(g, '#cfc8bd', kd + 0.02, 0.04, d - kd, -hw + kd / 2, h - 0.04, kd / 2, 0.35);
      box(g, '#b8bcc0', 0.5, 0.02, 0.4, hw - 0.6, h - 0.03, -hd + kd / 2, 0.2);
      box(g, '#1d1d1d', 0.6, 0.012, 0.5, -hw + kd / 2, h, 0.2, 0.2);
      box(g, color, w, 0.7, 0.35, 0, 1.45, -hd + 0.175, 0.5);
      for (let i = 1; i < Math.round(w / 0.6); i++) box(g, shade(color, 0.85), 0.006, h - 0.1, 0.005, -hw + (w * i) / Math.round(w / 0.6), 0.08, -hd + kd + 0.002);
      break;
    }
    case 'tallCabinet':
      box(g, color, w, h, d, 0, 0, 0, 0.5);
      box(g, '#1d1d1d', w - 0.08, 0.6, 0.01, 0, 0.85, hd + 0.005, 0.15);
      box(g, '#8f8a84', w - 0.15, 0.02, 0.03, 0, 1.4, hd + 0.015, 0.3);
      break;
    case 'doubleSink':
      box(g, shade('#c9b79c', 1), w, h - 0.12, d, 0, 0.12, 0, 0.6);
      box(g, color, w, 0.05, d, 0, h - 0.05, 0, 0.2);
      for (const sx of [-1, 1]) {
        box(g, '#cfd6da', w * 0.3, 0.01, d * 0.6, sx * w * 0.24, h - 0.005, 0.02, 0.15);
        cyl(g, '#b8bcc0', 0.012, 0.18, sx * w * 0.24, h, -hd + 0.07, 0.2);
      }
      box(g, '#cfe3ee', w * 0.9, 0.7, 0.01, 0, h + 0.25, -hd + 0.005, 0.05).material = stdMat('#e6eef2', 0.05, 0.6);
      break;
    case 'washer':
    case 'dryer': {
      box(g, color, w, h, d, 0, 0, 0, 0.4);
      const door = new THREE.Mesh(cylGeo, stdMat(f.type === 'washer' ? '#9fb6c4' : '#c8ccd0', 0.1));
      door.scale.set(0.36, 0.02, 0.36);
      door.rotation.x = Math.PI / 2;
      door.position.set(0, h * 0.45, hd + 0.01);
      g.add(door);
      box(g, '#d4d7da', w - 0.04, 0.08, 0.01, 0, h - 0.12, hd + 0.005, 0.3);
      break;
    }
    case 'towelRadiator':
      for (const sx of [-1, 1]) box(g, color, 0.03, h, 0.03, sx * (hw - 0.015), 0.15, 0, 0.3);
      for (let i = 0; i < 12; i++) box(g, color, w, 0.02, 0.02, 0, 0.2 + (i * (h - 0.1)) / 12, 0, 0.3);
      break;
    case 'radiator':
      for (let i = 0; i < Math.round(w / 0.05); i++) box(g, color, 0.035, h, d, -hw + 0.025 + i * 0.05, 0.12, 0, 0.4);
      break;
    case 'bathCabinet':
      box(g, color, w, h, d, 0, 0, 0, 0.5);
      box(g, shade(color, 0.88), w, 0.006, 0.005, 0, h * 0.5, hd + 0.003);
      break;
    case 'mirror':
      box(g, '#d9d3cb', w + 0.04, h + 0.04, 0.02, 0, 0.38, 0, 0.5);
      box(g, color, w, h, 0.01, 0, 0.4, 0.012, 0.05).material = stdMat('#dfeaf0', 0.03, 0.9);
      break;
    case 'wallArt': {
      box(g, '#2b2826', w + 0.04, h + 0.04, 0.025, 0, 1.18, 0, 0.5);
      box(g, '#f6f1e9', w - 0.06, h - 0.06, 0.01, 0, 1.23, 0.012, 0.8);
      box(g, color, w * 0.45, h * 0.5, 0.012, -w * 0.1, 1.3, 0.016, 0.8);
      box(g, '#7b8f9e', w * 0.25, h * 0.3, 0.012, w * 0.2, 1.38, 0.016, 0.8);
      break;
    }
    case 'pendant': {
      cyl(g, color, 0.006, 0.7, 0, h - 0.7, 0, 0.4);
      const sh = new THREE.Mesh(shadeGeo, shadeMat);
      sh.scale.set(1.2, 0.9, 1.2);
      sh.position.set(0, h - 0.8, 0);
      g.add(sh);
      const light = new THREE.PointLight('#ffd9a0', 0.9, 5, 2);
      light.position.set(0, h - 0.9, 0);
      g.add(light);
      break;
    }
    case 'aquarium':
      box(g, color, w, 0.7, d, 0, 0, 0, 0.4);
      box(g, '#7fb8d0', w - 0.02, 0.5, d - 0.02, 0, 0.72, 0, 0.05).material = aquaMat;
      box(g, color, w, 0.05, d, 0, h - 0.05, 0, 0.4);
      for (let i = 0; i < 4; i++) sph(g, '#5f8a4e', 0.05, 0.12, 0.05, -hw + 0.15 + i * 0.22, 0.85, (i % 2 ? 1 : -1) * 0.06, 0.9);
      break;
    case 'bicycle': {
      for (const sz of [-1, 1]) {
        const wheel = new THREE.Mesh(torusGeo, stdMat('#1d1d1d', 0.8));
        wheel.rotation.y = Math.PI / 2;
        wheel.position.set(0, 0.35, sz * (hd - 0.35));
        g.add(wheel);
      }
      const frame = box(g, color, 0.03, 0.03, d - 0.7, 0, 0.6, 0, 0.4);
      frame.rotation.x = 0.1;
      box(g, color, 0.03, 0.45, 0.03, 0, 0.35, 0.1, 0.4);
      box(g, '#1d1d1d', 0.12, 0.04, 0.24, 0, 0.82, 0.12, 0.8);
      box(g, '#8f8a84', 0.5, 0.025, 0.025, 0, 0.95, -hd + 0.4, 0.3);
      break;
    }
    case 'tree': {
      cyl(g, '#6b4f3a', 0.15, h * 0.45, 0, 0, 0, 0.9);
      const r = Math.min(w, d) / 2;
      sph(g, color, r, h * 0.3, r, 0, h * 0.62, 0);
      sph(g, shade(color, 0.85), r * 0.7, h * 0.22, r * 0.7, r * 0.3, h * 0.78, -r * 0.2);
      sph(g, shade(color, 1.08), r * 0.6, h * 0.2, r * 0.6, -r * 0.35, h * 0.7, r * 0.25);
      break;
    }
    case 'bush':
      sph(g, color, hw, h / 2, hd, 0, h / 2, 0);
      sph(g, shade(color, 0.85), hw * 0.7, h * 0.4, hd * 0.7, hw * 0.3, h * 0.55, hd * 0.2);
      break;
    case 'hedge':
      box(g, color, w, h, d, 0, 0, 0, 1);
      box(g, shade(color, 1.08), w - 0.04, 0.06, d - 0.04, 0, h, 0, 1);
      break;
    case 'car': {
      box(g, color, w, 0.55, d, 0, 0.3, 0, 0.3);
      box(g, shade(color, 0.95), w - 0.1, 0.5, d * 0.5, 0, 0.85, -d * 0.03, 0.3);
      box(g, '#2c3a44', w - 0.08, 0.38, d * 0.48, 0, 0.9, -d * 0.03, 0.05);
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          const wheel = new THREE.Mesh(cylGeo, stdMat('#1d1d1d', 0.8));
          wheel.scale.set(0.64, 0.22, 0.64);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(sx * (hw - 0.08), 0.32, sz * (hd - 0.8));
          wheel.castShadow = true;
          g.add(wheel);
        }
      break;
    }
    case 'lounger': {
      for (const sz of [-1, 1]) box(g, '#8f8a84', w - 0.05, 0.25, 0.04, 0, 0, sz * (hd - 0.1), 0.3);
      box(g, color, w, 0.08, d * 0.65, 0, 0.27, hd - d * 0.325, 0.9);
      const back = box(g, color, w, 0.08, d * 0.38, 0, 0.27, -hd + d * 0.19, 0.9);
      back.rotation.x = -0.6;
      back.position.y = 0.5;
      break;
    }
    case 'parasol': {
      cyl(g, '#8f8a84', 0.025, h, 0, 0, 0, 0.3);
      cyl(g, '#4f4a45', 0.25, 0.08, 0, 0, 0, 0.6);
      const cone = new THREE.Mesh(coneGeo, stdMat(color, 0.9));
      cone.scale.set(Math.min(w, d), 1, Math.min(w, d));
      cone.position.set(0, h - 0.2, 0);
      cone.castShadow = true;
      g.add(cone);
      break;
    }
    case 'bbq':
      legs(0.6, 0.06, '#3b342e', 0.02);
      box(g, color, w * 0.6, 0.35, d, 0, 0.6, 0, 0.5);
      box(g, '#8f8a84', w * 0.2, 0.03, d, -hw + w * 0.1, 0.85, 0, 0.5);
      box(g, '#8f8a84', w * 0.2, 0.03, d, hw - w * 0.1, 0.85, 0, 0.5);
      break;
    case 'pool': {
      box(g, '#e9e3da', w, h, d, 0, 0, 0, 0.8);
      const water = box(g, color, w - 0.3, 0.02, d - 0.3, 0, h, 0, 0.05);
      if (!waterMats.has(color)) waterMats.set(color, new THREE.MeshPhysicalMaterial({ color, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.9 }));
      water.material = waterMats.get(color)!;
      water.castShadow = false;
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
