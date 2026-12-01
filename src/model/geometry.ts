import type { Floor, Opening, Project, Room, Vec2, Wall } from './types';

/** Thickness of the slab between two storeys. */
export const SLAB = 0.2;

/** Height of the finished floor of storey `index` above ground. */
export function floorElevation(p: Project, index: number) {
  let e = 0;
  for (let i = 0; i < index && i < p.floors.length; i++) e += p.floors[i].height + SLAB;
  return e;
}

export const projectArea = (p: Project) => p.floors.reduce((s, f) => s + totalArea(f.rooms), 0);
export const projectRoomCount = (p: Project) => p.floors.reduce((s, f) => s + f.rooms.length, 0);

export const EPS = 1e-6;

export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const mul = (a: Vec2, s: number): Vec2 => ({ x: a.x * s, y: a.y * s });
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y;
export const len = (a: Vec2) => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

export function norm(a: Vec2): Vec2 {
  const l = len(a);
  return l < EPS ? { x: 0, y: 0 } : { x: a.x / l, y: a.y / l };
}

export const wallLength = (w: Wall) => dist(w.a, w.b);
export const wallDir = (w: Wall) => norm(sub(w.b, w.a));
/** Left-hand normal of the wall direction (in plan coordinates). */
export const wallNormal = (w: Wall): Vec2 => {
  const d = wallDir(w);
  return { x: -d.y, y: d.x };
};

export function snap(v: number, step: number) {
  return step > 0 ? Math.round(v / step) * step : v;
}

export function snapPoint(p: Vec2, step: number): Vec2 {
  return { x: snap(p.x, step), y: snap(p.y, step) };
}

/** Signed polygon area (shoelace). */
export function signedArea(pts: Vec2[]) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

export const polygonArea = (pts: Vec2[]) => Math.abs(signedArea(pts));

/** Area-weighted centroid; falls back to vertex average for degenerate polygons. */
export function centroid(pts: Vec2[]): Vec2 {
  const a = signedArea(pts);
  if (Math.abs(a) < EPS) {
    const s = pts.reduce((acc, p) => add(acc, p), { x: 0, y: 0 });
    return mul(s, 1 / Math.max(1, pts.length));
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    const f = p.x * q.y - q.x * p.y;
    cx += (p.x + q.x) * f;
    cy += (p.y + q.y) * f;
  }
  return { x: cx / (6 * a), y: cy / (6 * a) };
}

export function pointInPolygon(p: Vec2, pts: Vec2[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Projects p onto segment ab. Returns parameter t ∈ [0,1], closest point and distance. */
export function projectOnSegment(p: Vec2, a: Vec2, b: Vec2) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab);
  const t = l2 < EPS ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / l2));
  const point = lerp(a, b, t);
  return { t, point, distance: dist(p, point) };
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function projectBounds(p: Project): Bounds | null {
  return boundsOf(p.floors);
}

export function floorBounds(f: Floor): Bounds | null {
  return boundsOf([f]);
}

function boundsOf(floors: Floor[]): Bounds | null {
  const pts: Vec2[] = [];
  for (const f of floors) {
    f.walls.forEach((w) => pts.push(w.a, w.b));
    f.rooms.forEach((r) => pts.push(...r.points));
    f.furniture.forEach((q) => pts.push({ x: q.x, y: q.y }));
  }
  if (!pts.length) return null;
  return {
    minX: Math.min(...pts.map((q) => q.x)),
    minY: Math.min(...pts.map((q) => q.y)),
    maxX: Math.max(...pts.map((q) => q.x)),
    maxY: Math.max(...pts.map((q) => q.y)),
  };
}

export const totalArea = (rooms: Room[]) => rooms.reduce((s, r) => s + polygonArea(r.points), 0);

/** Clamp an opening so it lies fully on its wall. */
export function clampOpening(o: Opening, w: Wall): Opening {
  const L = wallLength(w);
  const width = Math.min(o.width, Math.max(0.3, L - 0.1));
  const half = width / 2;
  const offset = Math.max(half + 0.05, Math.min(L - half - 0.05, o.offset));
  return { ...o, width, offset };
}

export interface WallSegment {
  /** Start/end distance along the wall. */
  from: number;
  to: number;
  /** Vertical range. */
  bottom: number;
  top: number;
}

/**
 * Splits a wall into solid boxes around its openings:
 * full-height pieces between openings, plus a lintel above and a parapet below each opening.
 */
export function wallSegments(w: Wall, openings: Opening[]): WallSegment[] {
  const L = wallLength(w);
  const ops = openings
    .filter((o) => o.wallId === w.id)
    .map((o) => clampOpening(o, w))
    .sort((a, b) => a.offset - b.offset);
  const segs: WallSegment[] = [];
  let cursor = 0;
  for (const o of ops) {
    const s = Math.max(cursor, o.offset - o.width / 2);
    const e = Math.min(L, o.offset + o.width / 2);
    if (e <= s) continue;
    if (s - cursor > EPS) segs.push({ from: cursor, to: s, bottom: 0, top: w.height });
    if (o.sill > EPS) segs.push({ from: s, to: e, bottom: 0, top: Math.min(o.sill, w.height) });
    const head = o.sill + o.height;
    if (head < w.height - EPS) segs.push({ from: s, to: e, bottom: head, top: w.height });
    cursor = e;
  }
  if (L - cursor > EPS) segs.push({ from: cursor, to: L, bottom: 0, top: w.height });
  return segs;
}

/** True if segment [a,b] is already covered by an existing collinear wall. */
export function isCoveredByWall(a: Vec2, b: Vec2, walls: Wall[], tol = 0.02) {
  return walls.some((w) => {
    const pa = projectOnSegment(a, w.a, w.b);
    const pb = projectOnSegment(b, w.a, w.b);
    return pa.distance < tol && pb.distance < tol;
  });
}

export function formatLength(m: number, unit: 'm' | 'cm' = 'm') {
  return unit === 'cm' ? `${Math.round(m * 100)} cm` : `${m.toFixed(2).replace('.', ',')} m`;
}

export function formatArea(m2: number) {
  return `${m2.toFixed(1).replace('.', ',')} m²`;
}

export function uid(prefix = '') {
  return prefix + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
}
