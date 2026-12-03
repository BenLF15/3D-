/**
 * Fits the planned property into the real surroundings:
 *  - flat:  into a multi-storey building whose outline holds the flat (all its storeys, seen from
 *           above), with the windows on the facade and the front door towards the inside (hall);
 *  - house: replaces a comparable house close to the address;
 *  - free:  on open ground near the address (not on a street or inside another building).
 */
import { findEntrance } from '../model/entrance';
import { centroid, floorBounds, pointInPolygon, polygonArea, wallDir, wallNormal } from '../model/geometry';
import type { Floor, Project, Vec2 } from '../model/types';
import { buildingTarget, fitToBuilding, planDirection } from './align';
import { enToLatLon, loadSurroundings, planToEn, type EN, type Surroundings } from './geo';

export type PlaceKind = 'auto' | 'flat' | 'house';
export type PlaceMode = 'flat' | 'house' | 'free';

export interface Placement {
  mode: PlaceMode;
  lat: number;
  lon: number;
  north: number;
  /** Flat: storey of the host building (0 = ground floor). */
  level?: number;
  hostLevels?: number;
  /** Area of the host / replaced building (m²). */
  buildingArea?: number;
}

const norm360 = (a: number) => ((a % 360) + 360) % 360;
const P = (e: EN): Vec2 => ({ x: e.east, y: e.north });

/** Opening on the outside of the plan: position, outward direction. */
interface Outer {
  pos: Vec2;
  out: Vec2;
  kind: 'door' | 'window';
}

function outerOpenings(f: Floor): Outer[] {
  const res: Outer[] = [];
  for (const o of f.openings) {
    const w = f.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const d = wallDir(w);
    const n = wallNormal(w);
    const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
    const off = w.thickness / 2 + 0.3;
    const a = f.rooms.some((r) => pointInPolygon({ x: c.x + n.x * off, y: c.y + n.y * off }, r.points));
    const b = f.rooms.some((r) => pointInPolygon({ x: c.x - n.x * off, y: c.y - n.y * off }, r.points));
    if (a === b) continue;
    res.push({ pos: c, out: a ? { x: -n.x, y: -n.y } : n, kind: o.kind });
  }
  return res;
}

/** Points that must lie inside a host building: room corners pushed out by the wall, plus a grid. */
function footprintSamples(floors: Floor[]): Vec2[] {
  const pts: Vec2[] = [];
  for (const f of floors) {
    // Outer faces of the walls (exact, so a flat can sit flush with a facade).
    for (const w of f.walls) {
      const d = wallDir(w);
      const n = wallNormal(w);
      const h = w.thickness / 2;
      for (const p of [{ x: w.a.x - d.x * h, y: w.a.y - d.y * h }, { x: w.b.x + d.x * h, y: w.b.y + d.y * h }])
        for (const sgn of [-1, 1]) pts.push({ x: p.x + n.x * h * sgn, y: p.y + n.y * h * sgn });
    }
    const t = Math.max(0.1, ...f.walls.map((w) => w.thickness / 2));
    for (const r of f.rooms) {
      if (r.points.length < 3) continue;
      const c = centroid(r.points);
      for (let i = 0; i < r.points.length; i++) {
        const p = r.points[i];
        const q = r.points[(i + 1) % r.points.length];
        const l = Math.hypot(p.x - c.x, p.y - c.y) || 1;
        pts.push({ x: p.x + ((p.x - c.x) / l) * t, y: p.y + ((p.y - c.y) / l) * t });
        pts.push({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      }
    }
  }
  return pts;
}

function planCentre(f: Floor): Vec2 | null {
  const rooms = f.rooms.filter((r) => r.points.length >= 3);
  const area = rooms.reduce((s, r) => s + Math.abs(polygonArea(r.points)), 0);
  if (!area) return null;
  let x = 0;
  let y = 0;
  for (const r of rooms) {
    const c = centroid(r.points);
    const a = Math.abs(polygonArea(r.points));
    x += c.x * a;
    y += c.y * a;
  }
  return { x: x / area, y: y / area };
}

const median = (v: number[]) => {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Flat or house? Name first, then how built-up the area is. */
export function resolveKind(project: Pick<Project, 'name' | 'floors'>, data: Surroundings, kind: PlaceKind = 'auto'): 'flat' | 'house' {
  if (kind !== 'auto') return kind;
  if (/wohnung|apartment|appartement|\betw\b|penthouse|maisonette|loft/i.test(project.name)) return 'flat';
  if (/(haus|villa|bungalow|hof)\b/i.test(project.name)) return 'house';
  const near = data.buildings.filter((b) => b.en.some((p) => Math.hypot(p.east, p.north) < 80));
  return near.length >= 3 && median(near.map((b) => b.levels)) >= 4 ? 'flat' : 'house';
}

/** Where the plan origin (centre of the ground floor's bounding box) ends up, for a placement. */
function siteFor(origin: Vec2, pc: Vec2, north: number, at: EN, site: { lat: number; lon: number }) {
  const off = planToEn(origin, { north }, pc);
  return enToLatLon({ east: at.east + off.east, north: at.north + off.north }, site);
}

function placeFlat(project: Project, data: Surroundings, site: { lat: number; lon: number; north: number; level?: number }): Placement | null {
  const f0 = project.floors[0];
  const b = floorBounds(f0);
  const pc = planCentre(f0);
  const planDir = planDirection(f0);
  if (!b || !pc || planDir === null) return null;
  const origin = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const planArea = f0.rooms.reduce((s, r) => s + Math.abs(polygonArea(r.points)), 0);
  const samples = footprintSamples(project.floors);
  const openings = project.floors.flatMap(outerOpenings);
  const entrance = findEntrance(f0);
  const nFloors = project.floors.length;

  const hosts = data.buildings
    .map((bd) => ({ bd, t: buildingTarget(bd), poly: bd.en.map(P) }))
    .filter((h) => h.t.area > planArea * 1.25 && h.bd.levels >= nFloors)
    .map((h) => ({ ...h, dist: pointInPolygon({ x: 0, y: 0 }, h.poly) ? 0 : Math.hypot(h.t.c.east, h.t.c.north) }))
    .filter((h) => h.dist < 120)
    .sort((a, c) => a.dist - c.dist)
    .slice(0, 8);

  let best: { score: number; north: number; at: EN; host: (typeof hosts)[number] } | null = null;
  // Like a real flat: one outer side flush with a facade of the building, the windows on that
  // facade, the front door towards the inside. Slides along every facade in all four turns.
  for (const h of hosts) {
    const poly = h.poly;
    const inside = (x: number, y: number) => pointInPolygon({ x, y }, poly);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const c = poly[(i + 1) % poly.length];
      const len = Math.hypot(c.x - a.x, c.y - a.y);
      if (len < 3) continue;
      const u = { x: (c.x - a.x) / len, y: (c.y - a.y) / len };
      let n = { x: u.y, y: -u.x };
      const mid = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 };
      if (inside(mid.x + n.x * 0.2, mid.y + n.y * 0.2)) n = { x: -n.x, y: -n.y };
      if (inside(mid.x + n.x * 0.2, mid.y + n.y * 0.2) || !inside(mid.x - n.x * 0.2, mid.y - n.y * 0.2)) continue;
      const edgeDir = (Math.atan2(u.x, u.y) * 180) / Math.PI;
      for (let k = 0; k < 4; k++) {
        const north = norm360(edgeDir - planDir + k * 90);
        const rel = samples.map((p) => P(planToEn(p, { north }, pc)));
        const dot = (p: Vec2, v: Vec2) => p.x * v.x + p.y * v.y;
        const maxN = Math.max(...rel.map((r) => dot(r, n)));
        const minU = Math.min(...rel.map((r) => dot(r, u)));
        const maxU = Math.max(...rel.map((r) => dot(r, u)));
        if (maxU - minU > len + 0.5) continue;
        const wins = openings.map((o) => ({
          kind: o.kind,
          q: P(planToEn({ x: o.pos.x + o.out.x * 0.35, y: o.pos.y + o.out.y * 0.35 }, { north }, pc)),
        }));
        const door = entrance ? P(planToEn({ x: entrance.door.x + entrance.out.x * 1.6, y: entrance.door.y + entrance.out.y * 1.6 }, { north }, pc)) : null;
        for (let t = -minU; t <= len - maxU + 1e-6; t += 0.5) {
          // The flat's outermost wall face sits exactly on the facade line.
          const at = { x: a.x + u.x * t - n.x * maxN, y: a.y + u.y * t - n.y * maxN };
          let outside = 0;
          for (const r of rel) if (!inside(at.x + r.x - n.x * 0.08, at.y + r.y - n.y * 0.08)) outside++;
          if (outside > rel.length * 0.02) continue;
          let score = 0;
          for (const w of wins) {
            if (w.kind !== 'window') continue;
            score += inside(at.x + w.q.x, at.y + w.q.y) ? -1 : 2;
          }
          if (door) score += inside(at.x + door.x, at.y + door.y) ? 3 : -4;
          score -= Math.hypot(at.x, at.y) * 0.01 + h.dist * 0.01;
          if (!best || score > best.score) best = { score, north, at: { east: at.x, north: at.y }, host: h };
        }
      }
    }
  }
  if (!best) return null;
  const levels = best.host.bd.levels;
  const maxLevel = Math.max(0, levels - nFloors);
  const level = site.level !== undefined && site.level <= maxLevel ? Math.max(0, site.level) : Math.min(1, maxLevel);
  const ll = siteFor(origin, pc, best.north, best.at, site);
  return { mode: 'flat', ...ll, north: Math.round(best.north * 10) / 10, level, hostLevels: levels, buildingArea: Math.round(best.host.t.area) };
}

function placeHouse(project: Project, data: Surroundings, site: { lat: number; lon: number; north: number }): Placement | null {
  const f0 = project.floors[0];
  const planArea = f0.rooms.reduce((s, r) => s + Math.abs(polygonArea(r.points)), 0);
  if (!planArea) return null;
  // A comparable house: similar footprint, not a high-rise, close to the address.
  const cands = data.buildings
    .map((bd) => ({ bd, t: buildingTarget(bd), poly: bd.en.map(P) }))
    .map((h) => ({ ...h, ratio: h.t.area / planArea, dist: pointInPolygon({ x: 0, y: 0 }, h.poly) ? 0 : Math.hypot(h.t.c.east, h.t.c.north) }))
    .filter((h) => h.ratio > 0.45 && h.ratio < 2.4 && h.bd.levels <= Math.max(4, project.floors.length + 1) && h.dist < 150)
    .sort((a, c) => Math.abs(Math.log(a.ratio)) * 2 + a.dist / 40 - (Math.abs(Math.log(c.ratio)) * 2 + c.dist / 40));
  const target = cands[0];
  if (!target) return null;
  const r = fitToBuilding(f0, data, site, target.t);
  if (!r) return null;
  return { mode: 'house', lat: r.lat, lon: r.lon, north: r.north, buildingArea: Math.round(target.t.area) };
}

function distToRoad(p: Vec2, line: EN[]) {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = P(line[i]);
    const b = P(line[i + 1]);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    best = Math.min(best, Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y));
  }
  return best;
}

/** Open ground near the address that is big enough for the building (plus a little margin). */
function placeFree(project: Project, data: Surroundings, site: { lat: number; lon: number; north: number }): Placement {
  const f0 = project.floors[0];
  const b = floorBounds(f0) ?? { minX: -4, minY: -4, maxX: 4, maxY: 4 };
  const origin = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  // Turn parallel to the nearest street, if any.
  let north = site.north;
  let nearest = Infinity;
  for (const r of data.roads) {
    const d = distToRoad({ x: 0, y: 0 }, r.en);
    if (d < nearest && r.en.length > 1) {
      nearest = d;
      const a = r.en[0];
      const c = r.en[r.en.length - 1];
      const planDir = planDirection(f0) ?? 0;
      north = norm360((Math.atan2(c.east - a.east, c.north - a.north) * 180) / Math.PI - planDir);
    }
  }
  const pad = 1;
  const corners: Vec2[] = [];
  for (let x = b.minX - pad; x <= b.maxX + pad + 1e-6; x += 1) for (let y = b.minY - pad; y <= b.maxY + pad + 1e-6; y += 1) corners.push({ x, y });
  const rel = corners.map((p) => planToEn(p, { north }, origin));
  const polys = data.buildings.map((bd) => bd.en.map(P));
  const free = (at: Vec2) =>
    rel.every((r) => {
      const q = { x: at.x + r.east, y: at.y + r.north };
      return !polys.some((poly) => pointInPolygon(q, poly)) && !data.roads.some((rd) => distToRoad(q, rd.en) < rd.width / 2 + (rd.kind === 'road' ? 2.6 : 0.6));
    });
  for (let rad = 0; rad <= 120; rad += 3)
    for (let a = 0; a < 360; a += rad ? Math.max(10, 360 / ((2 * Math.PI * rad) / 3)) : 360) {
      const at = { x: Math.sin((a * Math.PI) / 180) * rad, y: Math.cos((a * Math.PI) / 180) * rad };
      if (free(at)) {
        const ll = enToLatLon({ east: at.x, north: at.y }, site);
        return { mode: 'free', ...ll, north: Math.round(north * 10) / 10 };
      }
    }
  return { mode: 'free', lat: site.lat, lon: site.lon, north: Math.round(north * 10) / 10 };
}

/**
 * Fits the project into the surroundings. `site` is the searched address (plan origin there);
 * `kind` chooses flat/house or decides automatically.
 */
export function placeProperty(project: Project, data: Surroundings, site: { lat: number; lon: number; north: number; level?: number }, kind: PlaceKind = 'auto'): Placement | null {
  if (!project.floors[0]?.rooms.length) return null;
  if (!data.buildings.length && !data.roads.length) return null;
  const k = resolveKind(project, data, kind);
  if (k === 'flat') {
    const r = placeFlat(project, data, site);
    if (r) return r;
  }
  return placeHouse(project, data, site) ?? placeFree(project, data, site);
}

/** Loads the surroundings and fits the project into them. */
export async function placeSite(project: Project, site: { lat: number; lon: number; north: number; level?: number; kind?: PlaceKind }) {
  const data = await loadSurroundings(site);
  return { result: placeProperty(project, data, site, site.kind ?? 'auto'), hasData: data.buildings.length > 0 || data.roads.length > 0 };
}

/** One line for the user describing a placement. */
export function describePlacement(p: Placement): string {
  if (p.mode === 'flat') {
    const lvl = p.level ? `${p.level}. Obergeschoss` : 'Erdgeschoss';
    return `Wohnung in ein ${p.hostLevels ?? '?'}-geschossiges Gebäude eingepasst (${lvl}, Grundfläche ${p.buildingArea} m²). Die Begehung beginnt im Hausflur.`;
  }
  if (p.mode === 'house') return `Ersetzt ein vergleichbares Haus in der Umgebung (${p.buildingArea} m² Grundfläche); das Grundstück reicht bis zu Nachbarn und Straße.`;
  return 'Kein passendes Gebäude gefunden – auf freier Fläche in der Nähe platziert, nicht auf der Straße.';
}
