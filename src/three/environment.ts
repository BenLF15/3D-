import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { enToPlan, loadGround, loadSurroundings, planDir, planToEn, sunPosition, type GroundKind, type Surroundings } from '../geo/geo';
import { centroid, pointInPolygon } from '../model/geometry';
import type { Site, Vec2 } from '../model/types';

export interface Plot {
  /** Rectangle around the building (plan coordinates). */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  fence: boolean;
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

/** One window bay (2.6 m wide) of one storey (3 m high). */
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
    3,
  );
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

/** Map ground, OSM surroundings, the plot frame and a physically based sky around the building. */
export class SiteEnvironment {
  readonly sky = new Sky();
  ground: THREE.Mesh | null = null;
  readonly surroundings = new THREE.Group();
  readonly plot = new THREE.Group();
  private groundKey = '';
  private surKey = '';
  private plotKey = '';
  private mats = new Map<string, THREE.Material>();

  constructor(private scene: THREE.Scene, private onChange: () => void) {
    this.sky.scale.setScalar(1000);
    this.sky.renderOrder = -100; // drawn first; flat ground layers paint over it
    const u = this.sky.material.uniforms;
    u.turbidity.value = 5;
    u.rayleigh.value = 1.4;
    u.mieCoefficient.value = 0.004;
    u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = 0.25;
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
  async update(site: Site | undefined, origin: Vec2, house: Vec2[][], plot: Plot) {
    this.sky.visible = true;
    this.buildPlot(plot);

    const imageGround = site && (site.ground === 'map' || site.ground === 'satellite');
    const gKey = imageGround ? `${site.lat},${site.lon},${site.north},${site.ground},${origin.x},${origin.y}` : '';
    if (gKey !== this.groundKey) {
      this.groundKey = gKey;
      this.disposeGround();
      if (imageGround) {
        try {
          const img = await loadGround(site, site.ground as GroundKind);
          // Only use the result if nobody asked for a different ground meanwhile.
          if (this.groundKey !== gKey) return;
          this.disposeGround();
          if (img.loaded > 0) this.buildGround(img, site, origin);
        } catch {
          // Offline: plain ground stays; allow a retry on the next update.
          if (this.groundKey === gKey) this.groundKey = '';
        }
      }
    }

    const want3d = site && (site.neighbors || site.ground === '3d');
    const sKey = want3d ? `${site.lat},${site.lon},${site.north},${site.ground},${site.neighbors},${origin.x},${origin.y},${house.length},${plot.minX},${plot.maxX},${plot.minY},${plot.maxY}` : '';
    if (sKey !== this.surKey) {
      this.surKey = sKey;
      this.clear(this.surroundings);
      if (want3d) {
        try {
          const data = await loadSurroundings(site);
          // A newer location/orientation was requested meanwhile: drop this result.
          if (this.surKey !== sKey) return;
          this.clear(this.surroundings);
          this.buildSurroundings(data, site, origin, house, plot);
        } catch {
          // Service unavailable: allow a retry on the next update.
          if (this.surKey === sKey) this.surKey = '';
        }
      }
    }
    this.onChange();
  }

  // ---------------------------------------------------------------- image ground

  private buildGround(img: Awaited<ReturnType<typeof loadGround>>, site: Site, origin: Vec2) {
    const tex = new THREE.CanvasTexture(img.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const W = img.canvas.width;
    const H = img.canvas.height;
    // Keep the rotated square inside the mosaic.
    const size = W * img.mpp * 0.68;
    const geo = new THREE.PlaneGeometry(size, size, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const p = { x: origin.x + pos.getX(i), y: origin.y + pos.getZ(i) };
      const en = planToEn(p, site, origin);
      uv.setXY(i, (img.cx + en.east / img.mpp) / W, 1 - (img.cy - en.north / img.mpp) / H);
    }
    uv.needsUpdate = true;
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 }));
    flatLayer(m, LAYER.image);
    m.position.set(origin.x, -0.009, origin.y);
    m.receiveShadow = true;
    this.ground = m;
    this.scene.add(m);
  }

  // ---------------------------------------------------------------- plot

  private buildPlot(p: Plot) {
    const key = `${p.minX},${p.minY},${p.maxX},${p.maxY},${p.fence}`;
    if (key === this.plotKey) return;
    this.plotKey = key;
    this.clear(this.plot);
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
    edge(p.minX, p.minY, p.maxX, p.minY);
    edge(p.maxX, p.minY, p.maxX, p.maxY);
    edge(p.maxX, p.maxY, p.minX, p.maxY);
    edge(p.minX, p.maxY, p.minX, p.minY);
  }

  // ---------------------------------------------------------------- OSM surroundings

  /** Geometries collected per material and merged into one mesh each (few draw calls even in dense cities). */
  private batches = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; cast: boolean; layer?: number }>();

  private batch(key: string, mat: THREE.Material, geo: THREE.BufferGeometry, cast: boolean, layer?: number) {
    let b = this.batches.get(key);
    if (!b) {
      b = { mat, geos: [], cast, layer };
      this.batches.set(key, b);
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
      this.surroundings.add(m);
    }
    this.batches.clear();
  }

  private buildSurroundings(data: Surroundings, site: Site, origin: Vec2, house: Vec2[][], plot: Plot) {
    const toPlan = (p: { east: number; north: number }) => enToPlan(p.east, p.north, site, origin);
    const inPlot = (q: Vec2) => q.x > plot.minX && q.x < plot.maxX && q.y > plot.minY && q.y < plot.maxY;
    const ground3d = site.ground === '3d';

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

    if (site.neighbors) {
      for (const b of data.buildings) {
        const pts = b.en.map(toPlan);
        // Skip the building's own outline (and anything overlapping it).
        if (house.some((poly) => poly.some((q) => pointInPolygon(q, pts))) || pointInPolygon(origin, pts)) continue;
        this.building(pts, b);
      }
      const trees = data.trees.map(toPlan).filter((q) => !inPlot(q));
      this.trees(trees);
    }
    this.flush();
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

  private building(pts: Vec2[], b: Surroundings['buildings'][number]) {
    const seed = Math.abs(Math.round(pts[0].x * 7 + pts[0].y * 13)) % PLASTER.length;
    const color = b.color && /^#/.test(b.color) ? b.color : PLASTER[seed];
    const wall = this.mat(`facade-${color}-${seed % 3}`, () => new THREE.MeshStandardMaterial({ map: facadeTexture(color, seed + 3), roughness: 0.92 }));
    const roofFlat = this.mat('roof-flat', () => new THREE.MeshStandardMaterial({ color: '#9b958d', roughness: 0.95 }));
    const roofTiles = this.mat('roof-tiles', () => new THREE.MeshStandardMaterial({ color: '#8f4f3a', roughness: 0.85 }));
    const plinth = this.mat('plinth', () => new THREE.MeshStandardMaterial({ color: '#8d8780', roughness: 0.95 }));

    const pitched = b.roof === 'pitched' && pts.length <= 12;
    const roofH = pitched ? Math.min(4, Math.max(1.5, Math.sqrt(Math.abs(areaOf(pts))) * 0.35)) : 0;
    const wallH = Math.max(2.5, b.height - roofH);
    const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.y)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: wallH, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    const [caps, sides] = splitGroups(geo);
    this.batch(pitched ? 'roof-tiles' : 'roof-flat', pitched ? roofTiles : roofFlat, caps, true);
    this.batch(`facade-${color}-${seed % 3}`, wall, sides, true);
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

    if (pitched) {
      // Hip roof: the outline joined to a smaller copy of itself, raised to the ridge.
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

  private disposeGround() {
    if (!this.ground) return;
    this.scene.remove(this.ground);
    this.ground.geometry.dispose();
    const m = this.ground.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.dispose();
    this.ground = null;
  }

  private clear(g: THREE.Group) {
    for (const c of [...g.children]) {
      (c as THREE.Mesh).geometry?.dispose();
      g.remove(c);
    }
  }

  dispose() {
    this.disposeGround();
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
export const LAYER = { base: -50, image: -40, area: -30, paved: -29, sidewalk: -28, road: -27, lawn: -20 } as const;

export function flatLayer(m: THREE.Mesh, order: number) {
  m.renderOrder = order;
  const mats = Array.isArray(m.material) ? m.material : [m.material];
  for (const mat of mats) mat.depthWrite = false;
}
