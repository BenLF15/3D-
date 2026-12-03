import * as THREE from 'three';
import { SLAB, centroid, clampOpening, floorElevation, pointInPolygon, polygonArea, wallDir, wallLength, wallNormal, wallSegments, type WallSegment } from '../model/geometry';
import type { Furniture, Project, Vec2, Wall } from '../model/types';
import { buildFurniture } from './furniture3d';
import { floorMat, glassMat, stdMat } from './materials';

const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const fixtureGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.04, 24);

export interface WallEntry {
  wall: Wall;
  group: THREE.Group;
  mid: Vec2;
  normal: Vec2;
  /** Current visual cut height in meters (animated). */
  cut: number;
  floor: number;
}

export interface SegmentData {
  bottom: number;
  top: number;
}

export interface Storey {
  group: THREE.Group;
  index: number;
  elevation: number;
  height: number;
}

/** A light whose strength follows the time of day (see Viewer3D.applyLighting). */
export interface TimedLight {
  light: THREE.PointLight;
  /** ceiling: room light, lamp: floor/pendant lamp, window: daylight coming in through a window */
  kind: 'ceiling' | 'lamp' | 'window';
  base: number;
}

export interface BuiltModel {
  root: THREE.Group;
  lights: TimedLight[];
  /** Shared emissive material of the ceiling light fixtures. */
  fixtureMat: THREE.MeshStandardMaterial;
  storeys: Storey[];
  walls: WallEntry[];
  floors: THREE.Mesh[];
  /** Ceilings, only shown in the walkthrough. */
  ceilings: THREE.Mesh[];
  furniture: THREE.Group[];
  center: THREE.Vector3;
  radius: number;
  height: number;
}

function wallColor(dark: boolean) {
  return dark ? '#d9d3cb' : '#f3f0eb';
}

/** Places a unit box along a wall: [from,to] along the wall, [bottom,top] vertically. */
function placeAlong(m: THREE.Object3D, w: Wall, from: number, to: number, bottom: number, top: number, thickness: number, normalOffset = 0) {
  const d = wallDir(w);
  const n = wallNormal(w);
  const c = (from + to) / 2;
  m.scale.set(to - from, top - bottom, thickness);
  m.position.set(w.a.x + d.x * c + n.x * normalOffset, (bottom + top) / 2, w.a.y + d.y * c + n.y * normalOffset);
  m.rotation.y = -Math.atan2(d.y, d.x);
}

/** Distance along a ray (unit direction) to a segment, or null if it misses. */
function raySegment(o: Vec2, d: Vec2, a: Vec2, b: Vec2): number | null {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const den = d.x * ey - d.y * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / den;
  const u = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / den;
  return t > 0 && u >= 0 && u <= 1 ? t : null;
}

/** Footprint polygon (plan coordinates) of a furniture piece. */
export function footprint(f: Furniture): Vec2[] {
  const r = (f.rotation * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [
    [-f.w / 2, -f.d / 2],
    [f.w / 2, -f.d / 2],
    [f.w / 2, f.d / 2],
    [-f.w / 2, f.d / 2],
  ].map(([x, y]) => ({ x: f.x + x * c - y * s, y: f.y + x * s + y * c }));
}

function roomShape(points: Vec2[], holes: Vec2[][], flipY: boolean) {
  const sy = flipY ? -1 : 1;
  const shape = new THREE.Shape(points.map((q) => new THREE.Vector2(q.x, sy * q.y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map((q) => new THREE.Vector2(q.x, sy * q.y))));
  return shape;
}

export function buildModel(p: Project, dark: boolean): BuiltModel {
  const root = new THREE.Group();
  const storeys: Storey[] = [];
  const lights: TimedLight[] = [];
  const fixtureMat = new THREE.MeshStandardMaterial({ color: '#fbf7ef', emissive: '#ffd9a8', emissiveIntensity: 0, roughness: 0.6 });
  const walls: WallEntry[] = [];
  const floors: THREE.Mesh[] = [];
  const ceilings: THREE.Mesh[] = [];
  const ceilMat = stdMat(dark ? '#e6e1da' : '#fbfaf8', 0.95);
  const furniture: THREE.Group[] = [];
  const wMat = stdMat(wallColor(dark), 0.92);
  const capMat = stdMat(dark ? '#4a443f' : '#3a3531', 0.9);
  const frameMat = stdMat('#ffffff', 0.4);
  const doorMat = stdMat('#ebe4d8', 0.55);
  const slabSide = stdMat(dark ? '#8a8178' : '#cfc7bc', 0.9);
  let maxTop = 0;

  p.floors.forEach((fl, fi) => {
  const elevation = floorElevation(p, fi);
  const storey = new THREE.Group();
  storey.position.y = elevation;
  storey.userData = { storey: fi };
  root.add(storey);
  storeys.push({ group: storey, index: fi, elevation, height: fl.height });
  maxTop = Math.max(maxTop, elevation + fl.height);
  // Stairwells: stairs on the storey below cut through this floor; stairs here cut through this ceiling.
  const wellsBelow = fi > 0 ? p.floors[fi - 1].furniture.filter((f) => f.type === 'stairs').map(footprint) : [];
  const wellsHere = fi < p.floors.length - 1 ? fl.furniture.filter((f) => f.type === 'stairs').map(footprint) : [];
  const holesIn = (pts: Vec2[], wells: Vec2[][]) => wells.filter((w) => pointInPolygon(centroid(w), pts));

  // Floors (upper storeys get a slab with real thickness, so the gap between storeys is closed)
  for (const r of fl.rooms) {
    if (r.points.length < 3) continue;
    const holes = holesIn(r.points, wellsBelow);
    let geo: THREE.BufferGeometry;
    if (fi > 0) {
      geo = new THREE.ExtrudeGeometry(roomShape(r.points, holes, true), { depth: SLAB, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, -SLAB + 0.002, 0);
    } else {
      geo = new THREE.ShapeGeometry(roomShape(r.points, holes, true));
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, 0.002, 0);
    }
    const m = new THREE.Mesh(geo, fi > 0 ? [floorMat(r.floor), slabSide] : floorMat(r.floor));
    m.receiveShadow = true;
    m.castShadow = fi > 0;
    m.userData = { kind: 'room', id: r.id, floor: fi };
    storey.add(m);
    floors.push(m);

    const cgeo = new THREE.ShapeGeometry(roomShape(r.points, holesIn(r.points, wellsHere), false));
    cgeo.rotateX(Math.PI / 2);
    const ceil = new THREE.Mesh(cgeo, ceilMat);
    ceil.position.y = fl.height - 0.002;
    ceil.visible = false;
    ceil.userData = { floor: fi };
    storey.add(ceil);
    ceilings.push(ceil);
  }

  // Walls
  for (const w of fl.walls) {
    const L = wallLength(w);
    if (L < 0.01) continue;
    const g = new THREE.Group();
    g.userData = { kind: 'wall', id: w.id };
    const segs = wallSegments(w, fl.openings);
    const ext = w.thickness / 2;
    for (const s of segs) {
      // Extend full pieces touching the wall ends so corners close.
      const from = s.from < 1e-6 ? -ext : s.from;
      const to = s.to > L - 1e-6 ? L + ext : s.to;
      const m = new THREE.Mesh(boxGeo, wMat);
      placeAlong(m, w, from, to, s.bottom, s.top, w.thickness);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = { seg: { bottom: s.bottom, top: s.top } satisfies SegmentData, kind: 'wall', id: w.id };
      g.add(m);
      // Dark cap on top for a crisp architectural look when cut.
      const cap = new THREE.Mesh(boxGeo, capMat);
      placeAlong(cap, w, from, to, s.top - 0.004, s.top + 0.002, w.thickness + 0.002);
      cap.userData = { cap: true, seg: { bottom: s.bottom, top: s.top } satisfies SegmentData };
      g.add(cap);
    }

    for (const o0 of fl.openings.filter((o) => o.wallId === w.id)) {
      const o = clampOpening(o0, w);
      const s = o.offset - o.width / 2;
      const e = o.offset + o.width / 2;
      const head = Math.min(w.height, o.sill + o.height);
      const ft = 0.05;
      const mk = (mat: THREE.Material, a: number, b: number, bot: number, top: number, th: number, off = 0) => {
        const m = new THREE.Mesh(boxGeo, mat);
        placeAlong(m, w, a, b, bot, top, th, off);
        m.userData = { seg: { bottom: bot, top } satisfies SegmentData, kind: 'opening', id: o.id };
        m.castShadow = mat !== glassMat;
        g.add(m);
        return m;
      };
      // Reveal frame
      mk(frameMat, s, s + ft, o.sill, head, w.thickness + 0.01);
      mk(frameMat, e - ft, e, o.sill, head, w.thickness + 0.01);
      mk(frameMat, s, e, head - ft, head, w.thickness + 0.01);
      if (o.kind === 'window') {
        if (o.sill > 0.01) mk(frameMat, s - 0.03, e + 0.03, o.sill - 0.02, o.sill + 0.02, w.thickness + 0.08);
        mk(frameMat, s, e, o.sill, o.sill + ft, w.thickness + 0.01);
        mk(glassMat, s + ft, e - ft, o.sill + ft, head - ft, 0.02);
        if (o.width > 1.1) mk(frameMat, o.offset - 0.025, o.offset + 0.025, o.sill + ft, head - ft, 0.06);
      } else {
        // Door leaf, opened ~80° around its hinge.
        const leafW = o.width - 2 * ft;
        const hinge = new THREE.Group();
        const d = wallDir(w);
        const n = wallNormal(w);
        const side = o.flip ? -1 : 1;
        const hx = s + ft;
        hinge.position.set(w.a.x + d.x * hx + n.x * side * (w.thickness / 2), 0, w.a.y + d.y * hx + n.y * side * (w.thickness / 2));
        hinge.rotation.y = -Math.atan2(d.y, d.x) - side * (Math.PI / 180) * 80;
        const leaf = new THREE.Mesh(boxGeo, doorMat);
        leaf.scale.set(leafW, head - ft - 0.01, 0.04);
        leaf.position.set(leafW / 2, (head - ft) / 2, side * 0.02);
        leaf.castShadow = true;
        leaf.userData = { seg: { bottom: 0, top: head - ft } satisfies SegmentData };
        const handle = new THREE.Mesh(boxGeo, stdMat('#8f8a84', 0.3, 0.6));
        handle.scale.set(0.12, 0.02, 0.06);
        handle.position.set(leafW - 0.08, 1.02, side * 0.02);
        hinge.add(leaf, handle);
        hinge.userData = { door: true };
        g.add(hinge);
      }
    }

    storey.add(g);
    walls.push({ wall: w, group: g, mid: { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }, normal: wallNormal(w), cut: w.height, floor: fi });
  }

  for (const f of fl.furniture) {
    const g = buildFurniture(f);
    g.userData.floor = fi;
    storey.add(g);
    furniture.push(g);
    g.traverse((o) => {
      if (o instanceof THREE.PointLight) lights.push({ light: o, kind: 'lamp', base: o.intensity * 4 });
    });
  }

  // Interior lighting: a ceiling light per room, and daylight entering through each window.
  const hasOwnLamp = (r: (typeof fl.rooms)[number]) => fl.furniture.some((f) => f.type === 'pendant' && pointInPolygon({ x: f.x, y: f.y }, r.points));
  for (const r of fl.rooms) {
    const area = polygonArea(r.points);
    if (area < 1.5 || hasOwnLamp(r)) continue;
    let c = centroid(r.points);
    if (!pointInPolygon(c, r.points)) c = r.points[0];
    const l = new THREE.PointLight('#ffd6a8', 0, Math.sqrt(area) * 1.8 + 3, 2);
    l.position.set(c.x, fl.height - 0.35, c.y);
    storey.add(l);
    lights.push({ light: l, kind: 'ceiling', base: 5 + area * 0.45 });
    const fixture = new THREE.Mesh(fixtureGeo, fixtureMat);
    fixture.position.set(c.x, fl.height - 0.03, c.y);
    fixture.visible = false;
    storey.add(fixture);
    ceilings.push(fixture);
  }
  // Daylight: one light per room (summed over its windows) keeps the light count – and shader cost – low.
  const daylight = new Map<number, { x: number; y: number; z: number; base: number; n: number }>();
  for (const o of fl.openings) {
    if (o.kind !== 'window') continue;
    const w = fl.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const d = wallDir(w);
    const n = wallNormal(w);
    const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
    const off = w.thickness / 2 + 0.4;
    const ra = fl.rooms.some((r) => pointInPolygon({ x: c.x + n.x * off, y: c.y + n.y * off }, r.points));
    const rb = fl.rooms.some((r) => pointInPolygon({ x: c.x - n.x * off, y: c.y - n.y * off }, r.points));
    if (ra === rb) continue; // not an outer window
    const dir = ra ? n : { x: -n.x, y: -n.y };
    // Placed inside the room — at most halfway to the opposite wall — and a bit high,
    // so it brightens the room without a hot spot.
    const start = { x: c.x + dir.x * (w.thickness / 2 + 0.05), y: c.y + dir.y * (w.thickness / 2 + 0.05) };
    let free = 3;
    for (const other of fl.walls) {
      if (other === w) continue;
      const t = raySegment(start, dir, other.a, other.b);
      if (t !== null) free = Math.min(free, t - other.thickness / 2);
    }
    const inset = Math.max(0.3, Math.min(1.4, free * 0.45));
    const px = start.x + dir.x * inset;
    const pz = start.y + dir.y * inset;
    const ri = fl.rooms.findIndex((r) => pointInPolygon({ x: c.x + dir.x * off, y: c.y + dir.y * off }, r.points));
    const acc = daylight.get(ri) ?? { x: 0, y: 0, z: 0, base: 0, n: 0 };
    const wgt = o.width * o.height;
    acc.x += px * wgt;
    acc.z += pz * wgt;
    acc.y += Math.min(fl.height - 0.3, o.sill + o.height * 0.8) * wgt;
    acc.n += wgt;
    acc.base += wgt * 1.7;
    daylight.set(ri, acc);
  }
  for (const acc of daylight.values()) {
    const l = new THREE.PointLight('#eef4ff', 0, 9, 1.6);
    l.position.set(acc.x / acc.n, acc.y / acc.n, acc.z / acc.n);
    storey.add(l);
    lights.push({ light: l, kind: 'window', base: acc.base });
  }
  });

  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const o of [...floors, ...walls.map((w) => w.group), ...furniture]) box.expandByObject(o);
  const center = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
  const radius = box.isEmpty() ? 5 : Math.max(2, box.getSize(new THREE.Vector3()).length() / 2);
  return { root, lights, fixtureMat, storeys, walls, floors, ceilings, furniture, center, radius, height: maxTop || 2.6 };
}

/**
 * Lowers a wall group to `cutHeight` (dollhouse view): pieces fully above are hidden,
 * others are clipped to the new height.
 */
export function applyWallCut(entry: WallEntry, cutHeight: number) {
  entry.group.traverse((o) => {
    if (o.userData?.door) {
      o.visible = cutHeight > 1.9;
      return;
    }
    const seg = o.userData?.seg as WallSegment | SegmentData | undefined;
    if (!seg || !(o instanceof THREE.Mesh) || o.parent !== entry.group) return;
    if (o.userData.base === undefined) o.userData.base = { y: o.position.y, sy: o.scale.y };
    const base = o.userData.base as { y: number; sy: number };
    if (o.userData.cap) {
      const top = Math.min(seg.top, cutHeight);
      o.visible = seg.bottom < cutHeight - 0.01;
      o.position.y = top - 0.001;
      return;
    }
    if (seg.bottom >= cutHeight - 0.01) {
      o.visible = false;
      return;
    }
    o.visible = true;
    const top = Math.min(seg.top, cutHeight);
    const h = top - seg.bottom;
    o.scale.y = (base.sy * h) / (seg.top - seg.bottom);
    o.position.y = seg.bottom + h / 2;
  });
}
