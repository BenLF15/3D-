import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { enToPlan, loadSurroundings, planDir, sunPosition, type Surroundings } from '../geo/geo';
import polygonClipping, { type MultiPolygon, type Polygon } from 'polygon-clipping';
import { findEntrance } from '../model/entrance';
import { SLAB, centroid, pointInPolygon, wallDir, wallNormal } from '../model/geometry';
import type { Floor, Site, Vec2 } from '../model/types';

export interface Plot {
  /** Rectangle around the building (plan coordinates). */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  fence: boolean;
  /** Draw lawn and kerb (false: the house stands directly in the surroundings). */
  lawn?: boolean;
  /** Hedge per side: top (minY), right (maxX), bottom (maxY), left (minX). */
  edges?: [boolean, boolean, boolean, boolean];
}

/** How the property sits in the surroundings, reported to the viewer once the data are there. */
export interface PlacementInfo {
  mode: 'flat' | 'house' | 'free' | 'none';
  /** The world is lowered by this much so a flat's storey is at floor level. */
  offsetY: number;
  /** Where one may walk (plot, or flat + hall). */
  walkBounds: { minX: number; minY: number; maxX: number; maxY: number };
  /** Plot after fitting it into the free space (house/free). */
  plot: Plot | null;
  /** Walls of the hall/stairwell around a flat (for collisions). */
  walls: { a: Vec2; b: Vec2 }[];
  /** Openings of the flat that would look into the inside of the host building (drawn as wall). */
  blind?: string[];
}

// ---------------------------------------------------------------- procedural textures

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, metersX: number, metersY: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.repeat.set(1 / metersX, 1 / metersY);
  return t;
}

const PLASTER = ['#efe6d8', '#e7ddcc', '#f2efe9', '#ded3c4', '#e9d9c3', '#d9d4cc', '#efe2cf', '#e3d6d0'];

/** Distance from a point to a closed outline. */
function distToOutline(p: Vec2, pts: Vec2[]) {
  let best = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y));
  }
  return best;
}

/** One outline edge of the host building: start, direction, outward normal, stretches in front of the flat. */
interface FacadeEdge {
  a: Vec2;
  u: Vec2;
  n: Vec2;
  len: number;
  spans: [number, number][];
}

/** Storey height of the facade texture: window rows repeat every STOREY_H from the ground. */
const STOREY_H = 3;

/**
 * Extruded side walls get v = 1 - height above the piece's bottom (upside down, counted from the
 * piece). This sets v = height above the ground (`base` = the piece's bottom), so the facade
 * stands upright with its storey lines at whole multiples of STOREY_H, and stacked pieces line up.
 */
function shiftV(geo: THREE.BufferGeometry, base: number) {
  const uv = geo.getAttribute('uv');
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i) + base);
  uv.needsUpdate = true;
}

/** One window bay (2.6 m wide) of one storey (STOREY_H high). */
function facadeTexture(base: string, seed: number) {
  return canvasTex(
    128,
    148,
    (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 128, 148);
      // subtle plaster noise
      for (let i = 0; i < 260; i++) {
        g.fillStyle = `rgba(0,0,0,${0.02 + ((i * seed) % 7) * 0.004})`;
        g.fillRect((i * 37 + seed * 11) % 128, (i * 53 + seed * 7) % 148, 2, 2);
      }
      // window with frame and reveal
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fillRect(36, 34, 58, 72);
      g.fillStyle = '#f7f5f1';
      g.fillRect(38, 36, 54, 68);
      const glass = g.createLinearGradient(0, 40, 0, 100);
      glass.addColorStop(0, '#8fa6b6');
      glass.addColorStop(1, '#5b6f7c');
      g.fillStyle = glass;
      g.fillRect(42, 40, 46, 60);
      g.fillStyle = '#f7f5f1';
      g.fillRect(63, 40, 4, 60);
      g.fillStyle = 'rgba(255,255,255,0.18)';
      g.fillRect(44, 42, 16, 26);
      // sill and storey line
      g.fillStyle = '#cfc8bd';
      g.fillRect(32, 104, 66, 5);
      g.fillStyle = 'rgba(0,0,0,0.06)';
      g.fillRect(0, 144, 128, 4);
    },
    2.6,
    STOREY_H,
  );
}

/** Facade without painted windows (the flat's host building gets real ones matching the flat). */
function plainFacadeTexture(base: string, seed: number) {
  return canvasTex(
    128,
    148,
    (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, 128, 148);
      for (let i = 0; i < 260; i++) {
        g.fillStyle = `rgba(0,0,0,${0.02 + ((i * seed) % 7) * 0.004})`;
        g.fillRect((i * 37 + seed * 11) % 128, (i * 53 + seed * 7) % 148, 2, 2);
      }
      g.fillStyle = 'rgba(0,0,0,0.06)';
      g.fillRect(0, 144, 128, 4);
    },
    2.6,
    STOREY_H,
  );
}

/**
 * A window of the given size (m) in the style of the planned flat's windows: white frame,
 * mullion on wide windows, stone sill below. The texture covers
 * the window plus a 0.08 m sill strip at the bottom.
 */
function windowTexture(w: number, h: number) {
  const ppm = 64;
  const W = Math.max(16, Math.round(w * ppm));
  const S = Math.round(0.08 * ppm);
  const H = Math.max(16, Math.round(h * ppm)) + S;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const f = Math.max(3, Math.round(0.07 * ppm));
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 0, W, H - S);
  g.fillStyle = '#f7f5f1';
  g.fillRect(1, 1, W - 2, H - S - 2);
  const glass = g.createLinearGradient(0, f, 0, H - S - f);
  glass.addColorStop(0, '#c3d3de');
  glass.addColorStop(1, '#8ea3b1');
  g.fillStyle = glass;
  g.fillRect(f, f, W - 2 * f, H - S - 2 * f);
  g.fillStyle = '#f7f5f1';
  if (w >= 0.9) g.fillRect(W / 2 - f / 2, f, f, H - S - 2 * f);
  g.fillStyle = 'rgba(255,255,255,0.16)';
  g.fillRect(f + 3, f + 3, Math.max(2, W / 2 - 2 * f), Math.max(2, (H - S) * 0.3));
  g.fillStyle = '#cfc8bd';
  g.fillRect(0, H - S, W, S);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Roof height used by building() (0 for flat roofs). */
function roofHeight(pts: Vec2[], b: { roof: string }, noRoof = false) {
  const pitched = b.roof === 'pitched' && pts.length <= 12 && !noRoof;
  return pitched ? Math.min(4, Math.max(1.5, Math.sqrt(Math.abs(areaOf(pts))) * 0.35)) : 0;
}

function groundTexture(kind: 'asphalt' | 'paving' | 'grass' | 'water' | 'wood' | 'lawn') {
  const colors: Record<string, [string, string, number]> = {
    asphalt: ['#5d5f61', '#6a6c6e', 3],
    paving: ['#b9b3aa', '#a8a198', 1.2],
    grass: ['#7f9a5c', '#6f8a4f', 2],
    lawn: ['#86a560', '#769552', 1.5],
    wood: ['#4f6e3c', '#3f5c31', 4],
    water: ['#6d9fb8', '#7fb0c6', 6],
  };
  const [a, b, m] = colors[kind];
  return canvasTex(
    128,
    128,
    (g) => {
      g.fillStyle = a;
      g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = i % 2 ? b : 'rgba(255,255,255,0.05)';
        g.globalAlpha = 0.35;
        g.fillRect((i * 73) % 128, (i * 41 + (i >> 3)) % 128, kind === 'paving' ? 3 : 2, kind === 'paving' ? 3 : 2);
      }
      g.globalAlpha = 1;
      if (kind === 'paving') {
        g.strokeStyle = 'rgba(0,0,0,0.12)';
        for (let i = 0; i <= 128; i += 32) {
          g.beginPath();
          g.moveTo(i, 0);
          g.lineTo(i, 128);
          g.moveTo(0, i);
          g.lineTo(128, i);
          g.stroke();
        }
      }
    },
    m,
    m,
  );
}

export type SurroundingsStatus = 'off' | 'loading' | 'ready' | 'empty' | 'error';

/** OSM surroundings, the plot frame and a physically based sky around the building. */
export class SiteEnvironment {
  readonly sky = new Sky();
  readonly surroundings = new THREE.Group();
  readonly plot = new THREE.Group();
  /** Flat: the part of the host building above the flat and the hall ceiling (only shown while walking). */
  readonly hostUpper = new THREE.Group();
  /** Flat: the flat's storey of the host building (cut low in the 3D view, full height while walking). */
  readonly hostBand = new THREE.Group();
  private bandHeight = 0;
  private walking = false;
  placement: PlacementInfo | null = null;
  private surKey = '';
  status: SurroundingsStatus = 'off';
  /** Arguments of the last update, for retry(). */
  private last: Parameters<SiteEnvironment['update']> | null = null;
  private plotKey = '';
  private mats = new Map<string, THREE.Material>();

  constructor(
    private scene: THREE.Scene,
    private onChange: () => void,
    private onStatus: (s: SurroundingsStatus) => void = () => {},
    private onPlacement: (p: PlacementInfo) => void = () => {},
  ) {
    this.sky.scale.setScalar(1000);
    this.sky.renderOrder = -100; // drawn first; flat ground layers paint over it
    const u = this.sky.material.uniforms;
    u.turbidity.value = 5;
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = 0.25;
    this.surroundings.add(this.hostUpper, this.hostBand);
    scene.add(this.sky, this.surroundings, this.plot);
  }

  private mat(key: string, make: () => THREE.Material) {
    let m = this.mats.get(key);
    if (!m) {
      m = make();
      this.mats.set(key, m);
    }
    return m;
  }

  /**
   * Updates ground, surroundings and plot. `origin` is the plan point that sits on the site
   * coordinates; `house` lists room outlines so the building's own OSM outline is skipped.
   */
  async update(site: Site | undefined, origin: Vec2, house: Vec2[][], plot: Plot, floors: Floor[] = []) {
    this.last = [site, origin, house, plot, floors];
    this.sky.visible = true;
    this.buildPlot(plot);

    const want = !!site && site.ground !== 'none';
    const flatKey = site?.mode === 'flat' ? `${site.level},${JSON.stringify(floors.map((f) => [f.height, f.rooms.map((r) => r.points), f.walls.map((w) => [w.a, w.b, w.thickness]), f.openings.length]))}` : '';
    const sKey = want ? `${site.lat},${site.lon},${site.north},${site.neighbors},${site.mode},${origin.x},${origin.y},${house.length},${plot.minX},${plot.maxX},${plot.minY},${plot.maxY},${plot.fence},${flatKey}` : '';
    if (!want) this.report({ mode: 'none', offsetY: 0, walkBounds: plot, plot, walls: [] }, plot);
    if (sKey !== this.surKey) {
      this.surKey = sKey;
      this.clear(this.surroundings);
      this.surroundings.position.y = 0;
      if (want) {
        this.setStatus('loading');
        try {
          const data = await loadSurroundings(site);
          // A newer location/orientation was requested meanwhile: drop this result.
          if (this.surKey !== sKey) return;
          this.clear(this.surroundings);
          this.buildSurroundings(data, site, origin, house, plot, floors);
          this.setStatus(data.buildings.length || data.roads.length || data.areas.length ? 'ready' : 'empty');
        } catch {
          // Service unavailable: allow a retry on the next update.
          if (this.surKey === sKey) {
            this.surKey = '';
            this.setStatus('error');
          }
        }
      } else this.setStatus('off');
    }
    this.onChange();
  }

  /** Loads the surroundings again (after an error). */
  retry() {
    if (!this.last) return;
    this.surKey = '';
    void this.update(...this.last);
  }

  private setStatus(s: SurroundingsStatus) {
    this.status = s;
    this.onStatus(s);
  }

  // ---------------------------------------------------------------- plot

  private buildPlot(p: Plot) {
    const key = `${p.minX},${p.minY},${p.maxX},${p.maxY},${p.fence},${p.lawn},${p.edges}`;
    if (key === this.plotKey) return;
    this.plotKey = key;
    this.clear(this.plot);
    if (p.lawn === false) return;
    const w = p.maxX - p.minX;
    const d = p.maxY - p.minY;
    const lawn = new THREE.Mesh(
      new THREE.PlaneGeometry(w, d),
      this.mat('lawn', () => new THREE.MeshStandardMaterial({ map: groundTexture('lawn'), roughness: 1 })),
    );
    lawn.rotation.x = -Math.PI / 2;
    // UVs in meters so the texture repeats at a natural scale.
    const uv = lawn.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * d);
    // Just below the building's floors (which sit at +0.002).
    lawn.position.set((p.minX + p.maxX) / 2, -0.004, (p.minY + p.maxY) / 2);
    lawn.receiveShadow = true;
    flatLayer(lawn, LAYER.lawn);
    this.plot.add(lawn);
    // Kerb around the plot, plus a low hedge if wanted.
    const kerb = this.mat('kerb', () => new THREE.MeshStandardMaterial({ color: '#cfc8bd', roughness: 0.9 }));
    const hedge = this.mat('hedge', () => new THREE.MeshStandardMaterial({ color: '#557a43', roughness: 1 }));
    const edge = (x0: number, y0: number, x1: number, y1: number) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const k = new THREE.Mesh(new THREE.BoxGeometry(len + 0.15, 0.08, 0.15), kerb);
      k.position.set((x0 + x1) / 2, 0.04, (y0 + y1) / 2);
      k.rotation.y = -Math.atan2(y1 - y0, x1 - x0);
      k.receiveShadow = true;
      this.plot.add(k);
      if (p.fence) {
        const h = new THREE.Mesh(new THREE.BoxGeometry(len, 0.9, 0.5), hedge);
        h.position.set((x0 + x1) / 2, 0.45, (y0 + y1) / 2);
        h.rotation.y = k.rotation.y;
        h.castShadow = true;
        h.receiveShadow = true;
        this.plot.add(h);
      }
    };
    const on = p.edges ?? [true, true, true, true];
    if (on[0]) edge(p.minX, p.minY, p.maxX, p.minY);
    if (on[1]) edge(p.maxX, p.minY, p.maxX, p.maxY);
    if (on[2]) edge(p.maxX, p.maxY, p.minX, p.maxY);
    if (on[3]) edge(p.minX, p.maxY, p.minX, p.minY);
  }

  // ---------------------------------------------------------------- OSM surroundings

  /** Geometries collected per material and merged into one mesh each (few draw calls even in dense cities). */
  private batches = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean; layer?: number; target: THREE.Group }>();
  /** Where batch() puts new geometry (switched while building the flat's host building). */
  private target: THREE.Group = this.surroundings;

  private batch(key: string, mat: THREE.Material, geo: THREE.BufferGeometry, cast: boolean, layer?: number) {
    const k = `${this.target.uuid}:${key}`;
    let b = this.batches.get(k);
    if (!b) {
      b = { mat, geos: [], cast, layer, target: this.target };
      this.batches.set(k, b);
    }
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.clearGroups();
    b.geos.push(g);
  }

  private flush() {
    for (const b of this.batches.values()) {
      if (!b.geos.length) continue;
      const merged = mergeGeometries(b.geos, false);
      b.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, b.mat);
      m.castShadow = b.cast;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.updateMatrix();
      if (b.layer !== undefined) flatLayer(m, b.layer);
      b.target.add(m);
    }
    this.batches.clear();
  }

  private buildSurroundings(data: Surroundings, site: Site, origin: Vec2, house: Vec2[][], requested: Plot, floors: Floor[]) {
    const toPlan = (p: { east: number; north: number }) => enToPlan(p.east, p.north, site, origin);
    const ground3d = true;

    if (ground3d) {
      // Areas first (lowest), then roads on top.
      const areaMat = (k: string) =>
        this.mat(`area-${k}`, () =>
          new THREE.MeshStandardMaterial({ map: groundTexture(k === 'green' ? 'grass' : (k as 'wood' | 'water' | 'paving')), roughness: k === 'water' ? 0.15 : 1, metalness: 0 }),
        );
      for (const a of data.areas) {
        const pts = a.en.map(toPlan);
        if (pts.length < 3) continue;
        const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.y)));
        const geo = new THREE.ShapeGeometry(shape);
        geo.rotateX(-Math.PI / 2);
        // ShapeGeometry UVs are plan meters already.
        geo.translate(0, a.kind === 'paved' ? -0.0075 : -0.008, 0);
        const k = a.kind === 'paved' ? 'paving' : a.kind;
        this.batch(`area-${k}`, areaMat(k), geo, false, a.kind === 'paved' ? LAYER.paved : LAYER.area);
        if (a.kind === 'wood') this.forest(pts);
      }
      const asphalt = this.mat('asphalt', () => new THREE.MeshStandardMaterial({ map: groundTexture('asphalt'), roughness: 0.95 }));
      const paving = this.mat('paving', () => new THREE.MeshStandardMaterial({ map: groundTexture('paving'), roughness: 0.95 }));
      for (const r of data.roads) {
        const pts = r.en.map(toPlan);
        if (r.kind === 'road') {
          this.ribbon(pts, r.width + 4.4, paving, -0.0065, 'sidewalk', LAYER.sidewalk); // sidewalks
          this.ribbon(pts, r.width, asphalt, -0.006, 'asphalt', LAYER.road);
        } else this.ribbon(pts, r.width, paving, -0.006, 'path', LAYER.road);
      }
    }

    // The flat's host building: the one that holds the middle of the ground floor.
    const plans = data.buildings.map((b) => b.en.map(toPlan));
    const f0rooms = floors[0]?.rooms.filter((r) => r.points.length >= 3) ?? [];
    const mid = f0rooms.length ? centroid(f0rooms.flatMap((r) => r.points)) : origin;
    const hostIdx = site.mode === 'flat' && floors.length ? plans.findIndex((pts) => pointInPolygon(mid, pts)) : -1;
    const overlapsHouse = (pts: Vec2[]) => house.some((poly) => poly.some((q) => pointInPolygon(q, pts))) || pointInPolygon(origin, pts);

    let info: PlacementInfo;
    if (hostIdx >= 0) {
      const h = this.hostBuilding(plans[hostIdx], data.buildings[hostIdx], floors, site.level ?? 1);
      info = { mode: 'flat', offsetY: -h.elevation, walkBounds: h.bounds, plot: null, walls: h.walls, blind: h.blind };
      this.surroundings.position.y = -h.elevation;
    } else {
      // House: the plot takes the free space around it, up to neighbours and streets.
      const obstacles = plans.filter((pts) => !overlapsHouse(pts));
      const roads = data.roads.map((r) => ({ pts: r.en.map(toPlan), half: r.width / 2 + (r.kind === 'road' ? 2.2 : 0) }));
      const fitted = fitPlot(requested, house, obstacles, roads);
      const e = floors[0] ? findEntrance(floors[0]) : null;
      const wb = { ...fitted };
      // Always room to stand in front of the house, and a little around it.
      const hb = boundsOf(house.flat()) ?? fitted;
      wb.minX = Math.min(wb.minX, hb.minX - 1);
      wb.minY = Math.min(wb.minY, hb.minY - 1);
      wb.maxX = Math.max(wb.maxX, hb.maxX + 1);
      wb.maxY = Math.max(wb.maxY, hb.maxY + 1);
      if (e) {
        if (Math.abs(e.out.x) > Math.abs(e.out.y)) e.out.x > 0 ? (wb.maxX = Math.max(wb.maxX, hb.maxX + 5.5)) : (wb.minX = Math.min(wb.minX, hb.minX - 5.5));
        else e.out.y > 0 ? (wb.maxY = Math.max(wb.maxY, hb.maxY + 5.5)) : (wb.minY = Math.min(wb.minY, hb.minY - 5.5));
      }
      info = { mode: site.mode === 'flat' ? 'free' : (site.mode ?? 'house'), offsetY: 0, walkBounds: wb, plot: fitted, walls: [] };
    }
    const plot = info.plot;
    const inPlot = (q: Vec2) => !!plot && q.x > plot.minX && q.x < plot.maxX && q.y > plot.minY && q.y < plot.maxY;

    if (site.neighbors) {
      data.buildings.forEach((b, i) => {
        if (i === hostIdx) return;
        const pts = plans[i];
        // Skip the building's own outline (and anything overlapping it): the planned house replaces it.
        if (overlapsHouse(pts)) return;
        this.building(pts, b);
      });
      const trees = data.trees.map(toPlan).filter((q) => !inPlot(q) && !(hostIdx >= 0 && pointInPolygon(q, plans[hostIdx])));
      this.trees(trees);
    }
    this.flush();
    this.setWalking(this.walking);
    this.report(info, requested);
  }

  /**
   * The flat's host building in three parts: below the flat, the flat's storey(s) with the flat
   * and a hall in front of its door cut out, and the part above (shown while walking).
   */
  private hostBuilding(pts: Vec2[], b: Surroundings['buildings'][number], floors: Floor[], level: number) {
    const levels = Math.max(1, b.levels);
    // The flat takes whole storeys of the building, on the same grid as the facade's window rows,
    // so the building's windows line up above and below it.
    const storeyH = STOREY_H;
    const lvl = Math.max(0, Math.min(level, levels - floors.length));
    const elevation = lvl * storeyH;
    const flatH = floors.reduce((sum, f) => sum + f.height + SLAB, 0);
    const aptH = Math.max(floors.length, Math.ceil(flatH / storeyH - 0.05)) * storeyH;
    const top = Math.max(b.height, elevation + aptH);

    // Below the flat.
    if (elevation > 0.3) this.building(pts, { ...b, height: elevation, roof: 'flat' }, { noRoof: true, plain: true });

    // Cut-out: rooms and walls of all storeys, plus the hall in front of the flat's door.
    const ringOf = (q: Vec2[]): [number, number][] => [...q.map((p) => [p.x, p.y] as [number, number]), [q[0].x, q[0].y]];
    const host: Polygon = [ringOf(pts)];
    const cut: Polygon[] = [];
    for (const f of floors) {
      for (const r of f.rooms) if (r.points.length >= 3) cut.push([ringOf(r.points)]);
      for (const w of f.walls) {
        const d = wallDir(w);
        const n = wallNormal(w);
        const t = w.thickness / 2 + 0.01;
        const a = { x: w.a.x - d.x * t, y: w.a.y - d.y * t };
        const c = { x: w.b.x + d.x * t, y: w.b.y + d.y * t };
        cut.push([ringOf([
          { x: a.x + n.x * t, y: a.y + n.y * t },
          { x: c.x + n.x * t, y: c.y + n.y * t },
          { x: c.x - n.x * t, y: c.y - n.y * t },
          { x: a.x - n.x * t, y: a.y - n.y * t },
        ])]);
        // An outer wall close to the facade: open the building up to the facade line, so no
        // strip of the building stands in front of the flat's windows (OSM outlines are not
        // always exactly where the plan's wall is).
        const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
        const room = (q: Vec2) => f.rooms.some((r) => pointInPolygon(q, r.points));
        const side = (k: number) => ({ x: mid.x + n.x * k, y: mid.y + n.y * k });
        const plus = room(side(t + 0.3));
        if (plus !== room(side(-(t + 0.3)))) {
          const sg = plus ? -1 : 1;
          if (!pointInPolygon(side(sg * (t + 1.2)), pts)) {
            const o = { x: n.x * sg, y: n.y * sg };
            cut.push([ringOf([
              { x: a.x + o.x * t, y: a.y + o.y * t },
              { x: c.x + o.x * t, y: c.y + o.y * t },
              { x: c.x + o.x * (t + 1.3), y: c.y + o.y * (t + 1.3) },
              { x: a.x + o.x * (t + 1.3), y: a.y + o.y * (t + 1.3) },
            ])]);
          }
        }
      }
    }
    const e = findEntrance(floors[0]);
    let hall: MultiPolygon = [];
    if (e) {
      const tg = { x: -e.out.y, y: e.out.x };
      const hw = Math.max(1.3, e.width / 2 + 0.8);
      const p0 = { x: e.door.x - e.out.x * 0.05, y: e.door.y - e.out.y * 0.05 };
      const p1 = { x: e.door.x + e.out.x * 2.6, y: e.door.y + e.out.y * 2.6 };
      const rect = [
        { x: p0.x + tg.x * hw, y: p0.y + tg.y * hw },
        { x: p1.x + tg.x * hw, y: p1.y + tg.y * hw },
        { x: p1.x - tg.x * hw, y: p1.y - tg.y * hw },
        { x: p0.x - tg.x * hw, y: p0.y - tg.y * hw },
      ];
      try {
        hall = polygonClipping.intersection([ringOf(rect)], host);
      } catch {
        hall = [];
      }
    }
    // A real flat only has windows on the outside: openings whose outside lies within the
    // building (not the hall in front of the door) are closed up.
    const blind: string[] = [];
    const hallRings = hall.map((poly) => poly[0].map(([x, y]) => ({ x, y })));
    for (const f of floors) {
      const roomAt = (q: Vec2) => f.rooms.some((r) => pointInPolygon(q, r.points));
      for (const o of f.openings) {
        const w = f.walls.find((x) => x.id === o.wallId);
        if (!w) continue;
        const d = wallDir(w);
        const n = wallNormal(w);
        const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
        const off = w.thickness / 2 + 0.3;
        const pa = { x: c.x + n.x * off, y: c.y + n.y * off };
        const pb = { x: c.x - n.x * off, y: c.y - n.y * off };
        const ia = roomAt(pa);
        if (ia === roomAt(pb)) continue; // between two rooms
        const q = ia ? pb : pa;
        if (o.kind === 'door' && hallRings.some((r) => pointInPolygon(q, r))) continue; // the front door
        // Near the facade (within about a metre) it is a real outer window and stays.
        if (distToOutline(c, pts) < w.thickness / 2 + 1.3) continue;
        if (pointInPolygon(q, pts) && !hallRings.some((r) => pointInPolygon(q, r))) blind.push(o.id);
      }
    }
    let band: MultiPolygon = [host];
    let hole: MultiPolygon = [];
    try {
      hole = cut.length ? polygonClipping.union(cut[0], ...cut.slice(1), hall) : hall;
      band = polygonClipping.difference(host, hole);
    } catch {
      /* degenerate outline: keep the storey closed */
    }

    // The flat's storey band.
    const { wall, key, color } = this.facade(pts, b, true);
    const plaster = this.mat('hall-plaster', () => new THREE.MeshStandardMaterial({ color: '#ece7df', roughness: 0.95 }));
    const cutTop = this.mat('band-cut', () => new THREE.MeshStandardMaterial({ color: '#a39d95', roughness: 0.95 }));
    this.target = this.hostBand;
    const walls: { a: Vec2; b: Vec2 }[] = [];
    const onOutline = (x: number, y: number) => {
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i];
        const c = pts[(i + 1) % pts.length];
        const dx = c.x - a.x;
        const dy = c.y - a.y;
        const l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
        if (Math.hypot(a.x + t * dx - x, a.y + t * dy - y) < 0.06) return true;
      }
      return false;
    };
    for (const poly of band) {
      const shape = new THREE.Shape(poly[0].map(([x, y]) => new THREE.Vector2(x, -y)));
      for (const h of poly.slice(1)) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, -y))));
      for (const r of poly) for (let i = 0; i + 1 < r.length; i++) walls.push({ a: { x: r[i][0], y: r[i][1] }, b: { x: r[i + 1][0], y: r[i + 1][1] } });
      const geo = new THREE.ExtrudeGeometry(shape, { depth: aptH, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      const [caps, sides] = splitGroups(geo);
      shiftV(sides, elevation);
      this.batch('band-cut', cutTop, caps, true);
      // Outer faces get the facade, faces towards the flat and the hall are plastered.
      const [outer, inner] = splitByFace(sides, (x, z) => onOutline(x, z));
      if (outer) this.batch(`facade-${key}`, wall, outer, true);
      if (inner) this.batch('hall-plaster', plaster, inner, true);
    }
    // Where the flat meets the facade: a thin skin of plain plaster in the building's colour
    // over the flat's outer walls, open at the flat's own windows and doors.
    const skinMat = this.mat(`skin-${color}`, () => new THREE.MeshStandardMaterial({ color, roughness: 0.92, side: THREE.DoubleSide }));
    const inHole = (x: number, y: number) =>
      hole.some((poly) => pointInPolygon({ x, y }, poly[0].map(([px, py]) => ({ x: px, y: py }))) && !poly.slice(1).some((h) => pointInPolygon({ x, y }, h.map(([px, py]) => ({ x: px, y: py })))));
    const flatOpenings: { c: Vec2; o: Floor['openings'][number]; base: number; t: number }[] = [];
    let base = 0;
    for (const f of floors) {
      for (const o of f.openings) {
        const w = f.walls.find((x) => x.id === o.wallId);
        if (!w || blind.includes(o.id)) continue;
        const d = wallDir(w);
        flatOpenings.push({ c: { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset }, o, base, t: w.thickness });
      }
      base += f.height + SLAB;
    }
    const edges: FacadeEdge[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const c = pts[(i + 1) % pts.length];
      const len = Math.hypot(c.x - a.x, c.y - a.y);
      if (len < 0.5) continue;
      const u = { x: (c.x - a.x) / len, y: (c.y - a.y) / len };
      let n = { x: u.y, y: -u.x };
      const m = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      if (pointInPolygon({ x: m.x + n.x * 0.1, y: m.y + n.y * 0.1 }, pts)) n = { x: -n.x, y: -n.y };
      // Stretches of this edge in front of the flat.
      const spans: [number, number][] = [];
      let open: number | null = null;
      for (let t = 0.05; t <= len - 0.05 + 1e-6; t += 0.1) {
        const hit = inHole(a.x + u.x * t - n.x * 0.15, a.y + u.y * t - n.y * 0.15);
        if (hit && open === null) open = Math.max(0, t - 0.05);
        if (!hit && open !== null) {
          spans.push([open, t - 0.05]);
          open = null;
        }
      }
      if (open !== null) spans.push([open, len]);
      // The flat's walls may stand slightly proud of the facade line: lay the skin just outside them.
      let proud = 0;
      for (const f of floors)
        for (const w of f.walls) {
          const wn = wallNormal(w);
          const h = w.thickness / 2;
          for (const p of [w.a, w.b])
            for (const sgn of [-1, 1]) {
              const q = { x: p.x + wn.x * h * sgn, y: p.y + wn.y * h * sgn };
              const along = (q.x - a.x) * u.x + (q.y - a.y) * u.y;
              const across = (q.x - a.x) * n.x + (q.y - a.y) * n.y;
              if (along > -0.5 && along < len + 0.5 && across > -0.8 && across < 0.8) proud = Math.max(proud, across);
            }
        }
      const lift = proud + 0.025;
      edges.push({ a, u, n, len, spans: spans.filter(([r0, r1]) => r1 - r0 >= 0.3) });
      for (const [r0, r1] of spans) {
        if (r1 - r0 < 0.3) continue;
        // A little past the flat's ends, so its wall ends don't show beside the skin.
        const s0 = Math.max(0, r0 - 0.2);
        const s1 = Math.min(len, r1 + 0.2);
        const shape = new THREE.Shape([new THREE.Vector2(s0, 0), new THREE.Vector2(s1, 0), new THREE.Vector2(s1, aptH), new THREE.Vector2(s0, aptH)]);
        for (const { c: oc, o, base: fb, t } of flatOpenings) {
          const along = (oc.x - a.x) * u.x + (oc.y - a.y) * u.y;
          const across = Math.abs((oc.x - a.x) * n.x + (oc.y - a.y) * n.y);
          if (across > t + 1.4 || along - o.width / 2 < s0 - 0.01 || along + o.width / 2 > s1 + 0.01) continue;
          const y0 = fb + o.sill + 0.01;
          const y1 = Math.min(aptH - 0.02, fb + o.sill + o.height);
          shape.holes.push(new THREE.Path([new THREE.Vector2(along - o.width / 2, y0), new THREE.Vector2(along - o.width / 2, y1), new THREE.Vector2(along + o.width / 2, y1), new THREE.Vector2(along + o.width / 2, y0)]));
        }
        const g = new THREE.ShapeGeometry(shape);
        const pos = g.attributes.position;
        for (let k = 0; k < pos.count; k++) {
          const sv = pos.getX(k);
          const hv = pos.getY(k);
          pos.setXYZ(k, a.x + u.x * sv + n.x * lift, hv, a.y + u.y * sv + n.y * lift);
        }
        g.computeVertexNormals();
        this.batch(`skin-${color}`, skinMat, g, true);
      }
    }
    // Hall floor; ceiling and light only while walking.
    const hallFloor = this.mat('hall-floor', () => new THREE.MeshStandardMaterial({ color: '#c9c2b6', roughness: 0.8 }));
    for (const poly of hall) {
      const shape = new THREE.Shape(poly[0].map(([x, y]) => new THREE.Vector2(x, -y)));
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      g.translate(0, 0.002, 0);
      this.batch('hall-floor', hallFloor, g, false);
    }
    this.flush();
    // Real windows like the flat's, on every storey of the building (see hostWindows).
    const wins = this.hostWindows(edges, flatOpenings, { elevation, aptH, top: top - roofHeight(pts, b) });
    this.target = this.surroundings;
    for (const w of wins) if (w.y < elevation) this.addWindow(w);
    this.target = this.hostUpper;
    for (const w of wins) if (w.y >= elevation) this.addWindow(w);
    for (const poly of hall) {
      const shape = new THREE.Shape(poly[0].map(([x, y]) => new THREE.Vector2(x, -y)));
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(Math.PI / 2);
      g.translate(0, elevation + floors[0].height, 0);
      this.batch('hall-plaster', plaster, g, false);
      const c = centroid(poly[0].slice(0, -1).map(([x, y]) => ({ x, y })));
      const l = new THREE.PointLight('#ffe2bf', 5, 8, 1.6);
      l.position.set(c.x, elevation + floors[0].height - 0.3, c.y);
      this.hostUpper.add(l);
    }
    // Above the flat.
    if (top - (elevation + aptH) > 0.8) this.building(pts, { ...b, height: top }, { base: elevation + aptH, plain: true });
    this.flush();
    this.target = this.surroundings;
    this.hostBand.position.y = elevation;
    this.bandHeight = aptH;

    const holeBounds = boundsOf(hole.flatMap((poly) => poly[0].map(([x, y]) => ({ x, y })))) ?? { minX: -5, minY: -5, maxX: 5, maxY: 5 };
    return { elevation, walls, bounds: holeBounds, blind };
  }

  /**
   * Windows of the host building, all shaped like the flat's: above and below the flat exactly
   * over its own windows (storeys stack), elsewhere in a regular row with the flat's usual
   * window size and spacing. `top` is where the walls end (under any roof).
   */
  private hostWindows(edges: FacadeEdge[], openings: { c: Vec2; o: Floor['openings'][number]; base: number; t: number }[], h: { elevation: number; aptH: number; top: number }) {
    type Col = { along: number; w: number; h: number; sill: number };
    // The flat's windows on each facade edge (storey-relative sill).
    const cols = edges.map((e) => {
      const res: Col[] = [];
      for (const { c, o, t } of openings) {
        const along = (c.x - e.a.x) * e.u.x + (c.y - e.a.y) * e.u.y;
        const across = Math.abs((c.x - e.a.x) * e.n.x + (c.y - e.a.y) * e.n.y);
        if (across > t + 1.4 || !e.spans.some(([r0, r1]) => along > r0 - 0.3 && along < r1 + 0.3)) continue;
        if (res.some((r) => Math.abs(r.along - along) < (r.w + o.width) / 2)) continue; // already one from a lower flat storey
        res.push({ along, w: o.width, h: o.height, sill: o.sill });
      }
      return res.sort((p, q) => p.along - q.along);
    });
    // The flat's usual window: most frequent size among its facade windows (doors only as fallback).
    const all = cols.flat();
    const plainWins = all.filter((c) => c.sill > 0.3);
    const pool = plainWins.length ? plainWins : all;
    const keyOf = (c: Col) => `${c.w.toFixed(2)}x${c.h.toFixed(2)}x${c.sill.toFixed(2)}`;
    const freq = new Map<string, number>();
    for (const c of pool) freq.set(keyOf(c), (freq.get(keyOf(c)) ?? 0) + 1);
    const usual = pool.sort((p, q) => (freq.get(keyOf(q)) ?? 0) - (freq.get(keyOf(p)) ?? 0))[0] ?? { along: 0, w: 1.2, h: 1.4, sill: 0.9 };
    const gaps: number[] = [];
    for (const cs of cols) for (let i = 1; i < cs.length; i++) gaps.push(cs[i].along - cs[i - 1].along);
    gaps.sort((p, q) => p - q);
    const bay = Math.min(6, Math.max(usual.w + 0.8, gaps.length ? gaps[Math.floor(gaps.length / 2)] : usual.w + 1.4));

    const flatFrom = Math.round(h.elevation / STOREY_H);
    const flatTo = flatFrom + Math.round(h.aptH / STOREY_H);
    const storeys = Math.floor((h.top + 0.01) / STOREY_H);
    const out: { pos: Vec2; n: Vec2; u: Vec2; y: number; w: number; h: number }[] = [];
    edges.forEach((e, i) => {
      const flatCols = cols[i];
      // Regular row, lined up with the flat's windows where it has some on this edge.
      const blocked = (s: number, w: number) => e.spans.some(([r0, r1]) => s + w / 2 > r0 - 0.5 && s - w / 2 < r1 + 0.5);
      const regular: number[] = [];
      const margin = 0.6 + usual.w / 2;
      if (e.len >= usual.w + 1.2) {
        const phase = flatCols.length ? flatCols[0].along : e.len / 2;
        for (let s = phase - Math.floor((phase - margin) / bay) * bay; s <= e.len - margin + 1e-6; s += bay) if (s >= margin - 1e-6 && !blocked(s, usual.w)) regular.push(s);
      }
      for (let k = 0; k < storeys; k++) {
        const y = k * STOREY_H;
        const inFlat = k >= flatFrom && k < flatTo;
        const put = (s: number, c: Pick<Col, 'w' | 'h' | 'sill'>) => {
          if (y + c.sill + c.h > h.top - 0.15) return;
          out.push({ pos: { x: e.a.x + e.u.x * s, y: e.a.y + e.u.y * s }, n: e.n, u: e.u, y: y + c.sill, w: c.w, h: c.h });
        };
        for (const s of regular) put(s, usual);
        if (!inFlat) for (const c of flatCols) put(c.along, k === 0 && c.sill < 0.3 ? usual : c);
      }
    });
    return out;
  }

  private addWindow(w: { pos: Vec2; n: Vec2; u: Vec2; y: number; w: number; h: number }) {
    const key = `win-${w.w.toFixed(2)}x${w.h.toFixed(2)}`;
    const mat = this.mat(key, () => new THREE.MeshStandardMaterial({ map: windowTexture(w.w, w.h), roughness: 0.4, metalness: 0.05 }));
    const off = 0.03;
    const x0 = w.pos.x - (w.u.x * w.w) / 2 + w.n.x * off;
    const z0 = w.pos.y - (w.u.y * w.w) / 2 + w.n.y * off;
    const x1 = w.pos.x + (w.u.x * w.w) / 2 + w.n.x * off;
    const z1 = w.pos.y + (w.u.y * w.w) / 2 + w.n.y * off;
    const y0 = w.y - 0.08;
    const y1 = w.y + w.h;
    // Facing outwards (counter-clockwise seen from outside).
    const flip = w.u.x * w.n.y - w.u.y * w.n.x < 0;
    const A = [x0, y0, z0];
    const B = [x1, y0, z1];
    const C = [x1, y1, z1];
    const D = [x0, y1, z0];
    const tri = flip ? [A, C, B, A, D, C] : [A, B, C, A, C, D];
    const uvA = [0, 0];
    const uvB = [1, 0];
    const uvC = [1, 1];
    const uvD = [0, 1];
    const uvs = flip ? [uvA, uvC, uvB, uvA, uvD, uvC] : [uvA, uvB, uvC, uvA, uvC, uvD];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs.flat(), 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array(6).fill([w.n.x, 0, w.n.y]).flat(), 3));
    this.batch(key, mat, g, false);
  }

  private facade(pts: Vec2[], b: Surroundings['buildings'][number], plain = false) {
    const seed = Math.abs(Math.round(pts[0].x * 7 + pts[0].y * 13)) % PLASTER.length;
    const color = b.color && /^#/.test(b.color) ? b.color : PLASTER[seed];
    const key = `${color}-${seed % 3}${plain ? '-plain' : ''}`;
    const wall = this.mat(`facade-${key}`, () => new THREE.MeshStandardMaterial({ map: plain ? plainFacadeTexture(color, seed + 3) : facadeTexture(color, seed + 3), roughness: 0.92 }));
    return { wall, key, color };
  }

  /** A flat band along a polyline (roads, paths). */
  private ribbon(pts: Vec2[], width: number, mat: THREE.Material, y: number, key: string, layer: number) {
    if (pts.length < 2) return;
    const hw = width / 2;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let along = 0;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next.x - prev.x;
      let dy = next.y - prev.y;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l;
      dy /= l;
      const nx = -dy;
      const ny = dx;
      if (i > 0) along += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      pos.push(pts[i].x + nx * hw, y, pts[i].y + ny * hw, pts[i].x - nx * hw, y, pts[i].y - ny * hw);
      uv.push(0, along, width, along);
      if (i > 0) {
        const a = (i - 1) * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // Make sure normals point up whatever the winding.
    const n = geo.attributes.normal;
    for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
    this.batch(`ribbon-${key}`, mat, geo, false, layer);
  }

  private building(pts: Vec2[], b: Surroundings['buildings'][number], opts: { base?: number; noRoof?: boolean; plain?: boolean } = {}) {
    const base = opts.base ?? 0;
    const { wall, key } = this.facade(pts, b, opts.plain);
    const roofFlat = this.mat('roof-flat', () => new THREE.MeshStandardMaterial({ color: '#9b958d', roughness: 0.95 }));
    const roofTiles = this.mat('roof-tiles', () => new THREE.MeshStandardMaterial({ color: '#8f4f3a', roughness: 0.85 }));
    const plinth = this.mat('plinth', () => new THREE.MeshStandardMaterial({ color: '#8d8780', roughness: 0.95 }));

    const pitched = b.roof === 'pitched' && pts.length <= 12 && !opts.noRoof;
    const roofH = roofHeight(pts, b, opts.noRoof);
    const wallH = Math.max(base + 0.5, base ? b.height - roofH : Math.max(2.5, b.height - roofH));
    const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: wallH - base, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    if (base) geo.translate(0, base, 0);
    const [caps, sides] = splitGroups(geo);
    shiftV(sides, base);
    this.batch(pitched ? 'roof-tiles' : 'roof-flat', pitched ? roofTiles : roofFlat, caps, true);
    this.batch(`facade-${key}`, wall, sides, true);
    if (base) {
      if (pitched) this.hipRoof(pts, wallH, roofH);
      return;
    }
    // Darker plinth so buildings sit on the ground.
    const pg = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false });
    pg.rotateX(-Math.PI / 2);
    const [, plinthSides] = splitGroups(pg);
    // Push the plinth a hair outwards so it doesn't flicker against the facade.
    const c0 = centroid(pts);
    plinthSides.translate(-c0.x, 0, -c0.y);
    plinthSides.scale(1.004, 1, 1.004);
    plinthSides.translate(c0.x, 0, c0.y);
    this.batch('plinth', plinth, plinthSides, false);

    if (pitched) this.hipRoof(pts, wallH, roofH);
  }

  /** Hip roof: the outline joined to a smaller copy of itself, raised to the ridge. */
  private hipRoof(pts: Vec2[], wallH: number, roofH: number) {
    {
      const c = centroid(pts);
      const top = pts.map((q) => ({ x: c.x + (q.x - c.x) * 0.25, y: c.y + (q.y - c.y) * 0.25 }));
      const pos: number[] = [];
      const n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[i];
        const bq = pts[(i + 1) % n];
        const ta = top[i];
        const tb = top[(i + 1) % n];
        pos.push(a.x, wallH, a.y, bq.x, wallH, bq.y, tb.x, wallH + roofH, tb.y);
        pos.push(a.x, wallH, a.y, tb.x, wallH + roofH, tb.y, ta.x, wallH + roofH, ta.y);
      }
      for (let i = 1; i < n - 1; i++) pos.push(top[0].x, wallH + roofH, top[0].y, top[i].x, wallH + roofH, top[i].y, top[i + 1].x, wallH + roofH, top[i + 1].y);
      const rg = new THREE.BufferGeometry();
      rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      rg.computeVertexNormals();
      this.batch('roof-hip', this.mat('roof-tiles-2', () => new THREE.MeshStandardMaterial({ color: '#8f4f3a', roughness: 0.85, side: THREE.DoubleSide })), rg, true);
    }
  }

  private trees(points: Vec2[], scale = 1) {
    if (!points.length) return;
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.22, 1, 8);
    trunkGeo.translate(0, 0.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(1, 1);
    const trunk = new THREE.InstancedMesh(trunkGeo, this.mat('trunk', () => new THREE.MeshStandardMaterial({ color: '#6b4f3a', roughness: 1 })), points.length);
    const crown = new THREE.InstancedMesh(crownGeo, this.mat('crown', () => new THREE.MeshStandardMaterial({ color: '#5f8a4e', roughness: 1, flatShading: true })), points.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    points.forEach((p, i) => {
      const r = (((p.x * 31 + p.y * 17) % 1) + 1) % 1; // deterministic variety
      const h = (5 + r * 6) * scale;
      const cr = (1.8 + r * 1.6) * scale;
      m.compose(new THREE.Vector3(p.x, 0, p.y), q, new THREE.Vector3(1, h * 0.55, 1));
      trunk.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(p.x, h * 0.62, p.y), q, new THREE.Vector3(cr, cr * 1.1, cr));
      crown.setMatrixAt(i, m);
    });
    trunk.castShadow = crown.castShadow = true;
    crown.receiveShadow = true;
    this.surroundings.add(trunk, crown);
  }

  /** Scatters trees inside a wood polygon. */
  private forest(pts: Vec2[]) {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const out: Vec2[] = [];
    for (let x = Math.min(...xs); x < Math.max(...xs); x += 6)
      for (let y = Math.min(...ys); y < Math.max(...ys); y += 6) {
        const q = { x: x + ((x * 7 + y * 3) % 3), y: y + ((x * 5 + y * 11) % 3) };
        if (pointInPolygon(q, pts)) out.push(q);
        if (out.length > 300) break;
      }
    this.trees(out);
  }

  /** Points the sun light (and sky) for a moment in time; returns the elevation in degrees. */
  applySun(date: Date, site: Site, sun: THREE.DirectionalLight, center: THREE.Vector3, dist: number): number {
    const { azimuth, elevation } = sunPosition(date, site.lat, site.lon);
    const d = planDir(azimuth, site.north);
    const e = (Math.max(elevation, -6) * Math.PI) / 180;
    const dir = new THREE.Vector3(d.x * Math.cos(e), Math.sin(e), d.y * Math.cos(e)).normalize();
    sun.position.copy(center).addScaledVector(dir, dist);
    sun.target.position.copy(center);
    this.sky.material.uniforms.sunPosition.value.copy(dir).multiplyScalar(450000);
    return elevation;
  }

  private clear(g: THREE.Group) {
    for (const c of [...g.children]) {
      if (c === this.hostUpper || c === this.hostBand) {
        this.clear(c as THREE.Group);
        continue;
      }
      c.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      g.remove(c);
    }
    if (g === this.surroundings) {
      this.hostBand.position.y = 0;
      this.hostBand.scale.y = 1;
      this.bandHeight = 0;
    }
  }

  private cutOpen = true;
  private cameraY = Infinity;

  /** Walking shows the whole host building. */
  setWalking(w: boolean) {
    this.walking = w;
    this.applyCut();
    this.onChange();
  }

  /**
   * 3D view of a flat: the storeys above stay in place while the camera is level with or below
   * them, and are taken away (the flat's storey cut open) as soon as one looks in from above.
   * `y` is the camera height above the flat's floor. Returns true when the view changed.
   */
  viewFrom(y: number): boolean {
    this.cameraY = y;
    const before = this.cutOpen;
    this.applyCut();
    return before !== this.cutOpen;
  }

  /** A host building stands whole around the flat (seen from the side). */
  get closed() {
    return !!this.bandHeight && !this.walking && !this.cutOpen;
  }

  private applyCut() {
    const above = this.cameraY > this.bandHeight + 0.6;
    this.cutOpen = !this.walking && !!this.bandHeight && above;
    this.hostUpper.visible = !this.cutOpen;
    this.hostBand.scale.y = this.cutOpen ? Math.min(1, 1.1 / this.bandHeight) : 1;
  }

  private report(p: PlacementInfo, requested: Plot) {
    this.placement = p;
    // The lawn/hedge follow the fitted plot (none for a flat).
    if (p.plot) this.buildPlot(p.plot);
    else if (p.mode === 'flat') this.clear(this.plot), (this.plotKey = '');
    else this.buildPlot(requested);
    this.plot.position.y = p.offsetY;
    this.onPlacement(p);
  }

  dispose() {
    this.clear(this.surroundings);
    this.clear(this.plot);
    this.scene.remove(this.sky, this.surroundings, this.plot);
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    for (const m of this.mats.values()) {
      (m as THREE.MeshStandardMaterial).map?.dispose();
      m.dispose();
    }
  }
}

function areaOf(pts: Vec2[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Splits a geometry with groups (e.g. ExtrudeGeometry: 0 = caps, 1 = sides) into one geometry per material index. */
function splitGroups(geo: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const src = geo.index ? geo.toNonIndexed() : geo;
  const byMat = new Map<number, { start: number; count: number }[]>();
  for (const g of src.groups) {
    const list = byMat.get(g.materialIndex ?? 0) ?? [];
    list.push({ start: g.start, count: g.count });
    byMat.set(g.materialIndex ?? 0, list);
  }
  for (const idx of [...byMat.keys()].sort()) {
    const ranges = byMat.get(idx)!;
    const part = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      const attr = src.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!attr) continue;
      const total = ranges.reduce((s, r) => s + r.count, 0);
      const arr = new Float32Array(total * attr.itemSize);
      let o = 0;
      for (const r of ranges) {
        arr.set((attr.array as Float32Array).subarray(r.start * attr.itemSize, (r.start + r.count) * attr.itemSize), o);
        o += r.count * attr.itemSize;
      }
      part.setAttribute(name, new THREE.BufferAttribute(arr, attr.itemSize));
    }
    out[idx] = part;
  }
  if (src !== geo) src.dispose();
  geo.dispose();
  return out;
}

/**
 * Flat ground layers lie only millimetres apart; with the depth buffer they flicker against each
 * other in the distance (z-fighting). Instead they skip depth writes and are painted in a fixed
 * order before everything else – nothing in the scene lies below them.
 */
export const LAYER = { base: -50, area: -30, paved: -29, sidewalk: -28, road: -27, lawn: -20 } as const;

export function flatLayer(m: THREE.Mesh, order: number) {
  m.renderOrder = order;
  const mats = Array.isArray(m.material) ? m.material : [m.material];
  for (const mat of mats) mat.depthWrite = false;
}

function boundsOf(pts: Vec2[]) {
  if (!pts.length) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

/** Splits a non-indexed triangle geometry by a test on each face's centre (x, z). */
function splitByFace(geo: THREE.BufferGeometry, test: (x: number, z: number) => boolean): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const names = ['position', 'normal', 'uv'].filter((n) => geo.getAttribute(n));
  const pos = geo.getAttribute('position');
  const parts: Record<string, number[]>[] = [{}, {}];
  for (const p of parts) for (const n of names) p[n] = [];
  for (let t = 0; t < pos.count; t += 3) {
    const x = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3;
    const z = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
    const part = parts[test(x, z) ? 0 : 1];
    for (const n of names) {
      const a = geo.getAttribute(n);
      for (let v = t; v < t + 3; v++) for (let k = 0; k < a.itemSize; k++) part[n].push(a.array[v * a.itemSize + k] as number);
    }
  }
  geo.dispose();
  return parts.map((p) => {
    if (!p.position.length) return null;
    const g = new THREE.BufferGeometry();
    for (const n of names) g.setAttribute(n, new THREE.Float32BufferAttribute(p[n], n === 'uv' ? 2 : 3));
    return g;
  }) as [THREE.BufferGeometry | null, THREE.BufferGeometry | null];
}

/**
 * Fits the requested plot (house + margin) into the free space: each side stops before the
 * next building or street. Sides with too little room get no hedge.
 */
export function fitPlot(requested: Plot, house: Vec2[][], obstacles: Vec2[][], roads: { pts: Vec2[]; half: number }[]): Plot {
  const hb = boundsOf(house.flat());
  if (!hb) return requested;
  const blocked = (q: Vec2) => {
    if (obstacles.some((o) => pointInPolygon(q, o))) return true;
    for (const r of roads)
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const a = r.pts[i];
        const b = r.pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / l2));
        if (Math.hypot(a.x + t * dx - q.x, a.y + t * dy - q.y) < r.half) return true;
      }
    return false;
  };
  const want = { minX: hb.minX - requested.minX, maxX: requested.maxX - hb.maxX, minY: hb.minY - requested.minY, maxY: requested.maxY - hb.maxY };
  const got = { ...want };
  const sides = ['minX', 'maxX', 'minY', 'maxY'] as const;
  for (const side of sides) {
    const horizontal = side === 'minX' || side === 'maxX';
    const sign = side.startsWith('max') ? 1 : -1;
    const edge = hb[side];
    const lo = horizontal ? hb.minY - 0.5 : hb.minX - 0.5;
    const hi = horizontal ? hb.maxY + 0.5 : hb.maxX + 0.5;
    let free = 0;
    for (let d = 0.5; d <= want[side] + 1e-6; d += 0.5) {
      let hit = false;
      for (let u = lo; u <= hi + 1e-6 && !hit; u += 0.5) hit = blocked(horizontal ? { x: edge + sign * d, y: u } : { x: u, y: edge + sign * d });
      if (hit) break;
      free = d;
    }
    got[side] = Math.max(0, Math.min(want[side], free - 0.3));
  }
  const plot: Plot = {
    minX: hb.minX - got.minX,
    maxX: hb.maxX + got.maxX,
    minY: hb.minY - got.minY,
    maxY: hb.maxY + got.maxY,
    fence: requested.fence,
    lawn: Math.min(got.minX, got.maxX, got.minY, got.maxY) > 0.6 || got.minX + got.maxX + got.minY + got.maxY > 6,
    // Hedge only along sides with room for it (order: top, right, bottom, left).
    edges: [got.minY > 0.8, got.maxX > 0.8, got.maxY > 0.8, got.minX > 0.8],
  };
  return plot;
}
