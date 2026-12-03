import { findEntrance } from '../model/entrance';
import { centroid, floorBounds, pointInPolygon, polygonArea } from '../model/geometry';
import type { Floor, Vec2 } from '../model/types';
import { enToLatLon, planToEn, type EN, type Surroundings } from './geo';

export interface Alignment {
  lat: number;
  lon: number;
  /** Compass bearing of the plan's "up". */
  north: number;
  /** Footprint of the matched real building (m²) and how well the plan covers it (0–1). */
  buildingArea: number;
  fit: number;
  /** The plan is a flat inside a larger building: position kept, only turned. */
  partOfBuilding: boolean;
}

const norm360 = (a: number) => ((a % 360) + 360) % 360;

/** Main direction (0–90°) of a set of edges, weighted by length. Bearing: clockwise from "up". */
function dominant(edges: [Vec2, Vec2][], bearing: (a: Vec2, b: Vec2) => number): number | null {
  let sx = 0;
  let sy = 0;
  for (const [a, b] of edges) {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 0.3) continue;
    const t = (bearing(a, b) * 4 * Math.PI) / 180;
    sx += len * Math.cos(t);
    sy += len * Math.sin(t);
  }
  if (Math.hypot(sx, sy) < 1e-6) return null;
  return norm360((Math.atan2(sy, sx) * 180) / Math.PI / 4) % 90;
}

const ring = <T,>(pts: T[]): [T, T][] => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);

function distToPolyline(p: EN, line: EN[]) {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i];
    const b = line[i + 1];
    const dx = b.east - a.east;
    const dy = b.north - a.north;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p.east - a.east) * dx + (p.north - a.north) * dy) / l2));
    best = Math.min(best, Math.hypot(a.east + t * dx - p.east, a.north + t * dy - p.north));
  }
  return best;
}

/**
 * Compares the ground floor with the real buildings around the site and finds the
 * matching one: turns the plan so its walls run parallel to the real building, picks the
 * side by comparing the shapes (and the front door facing the street), and moves the
 * site onto the building when the plan is the whole house.
 * `site` is where the plan's origin (centre of the ground floor's bounding box) currently sits.
 */
export function alignToBuilding(floor: Floor, data: Surroundings, site: { lat: number; lon: number; north: number }): Alignment | null {
  const rooms = floor.rooms.filter((r) => r.points.length >= 3);
  const b = floorBounds(floor);
  if (!rooms.length || !b) return null;
  const planArea = rooms.reduce((s, r) => s + Math.abs(polygonArea(r.points)), 0);

  // The building at the site: one that contains it, else the nearest one close by.
  const here = { east: 0, north: 0 };
  const containsSite = (en: EN[]) => pointInPolygon({ x: 0, y: 0 }, en.map((p) => ({ x: p.east, y: p.north })));
  const enCentroid = (en: EN[]) => {
    const c = centroid(en.map((p) => ({ x: p.east, y: p.north })));
    return { east: c.x, north: c.y };
  };
  const candidates = data.buildings
    .map((bd) => {
      const c = enCentroid(bd.en);
      const area = Math.abs(polygonArea(bd.en.map((p) => ({ x: p.east, y: p.north }))));
      return { bd, c, area, inside: containsSite(bd.en), dist: Math.hypot(c.east - here.east, c.north - here.north) };
    })
    .filter((x) => x.area > 15 && (x.inside || x.dist < 35));
  if (!candidates.length) return null;
  candidates.sort((p, q) => Number(q.inside) - Number(p.inside) || Math.abs(Math.log(p.area / planArea)) - Math.abs(Math.log(q.area / planArea)) || p.dist - q.dist);
  return fitToBuilding(floor, data, site, candidates[0]);
}

export interface Target {
  bd: Surroundings['buildings'][number];
  /** Centroid (east/north, meters from the site). */
  c: EN;
  area: number;
}

export const buildingTarget = (bd: Surroundings['buildings'][number]): Target => {
  const pts = bd.en.map((p) => ({ x: p.east, y: p.north }));
  const c = centroid(pts);
  return { bd, c: { east: c.x, north: c.y }, area: Math.abs(polygonArea(pts)) };
};

/** Main wall direction of the plan (bearing 0–90° relative to plan-up). */
export function planDirection(floor: Floor): number | null {
  const rooms = floor.rooms.filter((r) => r.points.length >= 3);
  const planEdges: [Vec2, Vec2][] = floor.walls.length ? floor.walls.map((w) => [w.a, w.b]) : rooms.flatMap((r) => ring(r.points));
  return dominant(planEdges, (p, q) => (Math.atan2(q.x - p.x, -(q.y - p.y)) * 180) / Math.PI);
}

/** Main wall direction of a real building (compass bearing 0–90°). */
export function buildingDirection(en: EN[]): number | null {
  return dominant(
    ring(en).map(([p, q]) => [{ x: p.east, y: p.north }, { x: q.east, y: q.north }]),
    (p, q) => (Math.atan2(q.x - p.x, q.y - p.y) * 180) / Math.PI,
  );
}

/** Turns and moves the plan onto one given building (see alignToBuilding). */
export function fitToBuilding(floor: Floor, data: Surroundings, site: { lat: number; lon: number; north: number }, target: Target): Alignment | null {
  const rooms = floor.rooms.filter((r) => r.points.length >= 3);
  const b = floorBounds(floor);
  if (!rooms.length || !b) return null;
  const origin = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const planArea = rooms.reduce((s, r) => s + Math.abs(polygonArea(r.points)), 0);
  let pcx = 0;
  let pcy = 0;
  for (const r of rooms) {
    const c = centroid(r.points);
    const a = Math.abs(polygonArea(r.points));
    pcx += c.x * a;
    pcy += c.y * a;
  }
  const pc = { x: pcx / planArea, y: pcy / planArea };

  // Main wall directions: real building (east/north) and plan (x right, y down).
  const realDir = buildingDirection(target.bd.en);
  const planDirDeg = planDirection(floor);
  if (realDir === null || planDirDeg === null) return null;

  const similar = target.area / planArea < 2.2 && target.area / planArea > 0.45;
  const realPoly = target.bd.en.map((p) => ({ x: p.east - target.c.east, y: p.north - target.c.north }));
  const entrance = findEntrance(floor);
  // Direction (bearing) from the building to the nearest street.
  let street: number | null = null;
  let best = Infinity;
  for (const r of data.roads) {
    const d = distToPolyline(target.c, r.en);
    if (d < best) {
      best = d;
      // Bearing of the closest point: sample the road.
      let bp = r.en[0];
      let bd = Infinity;
      for (let i = 0; i + 1 < r.en.length; i++)
        for (let t = 0; t <= 1; t += 0.1) {
          const p = { east: r.en[i].east + (r.en[i + 1].east - r.en[i].east) * t, north: r.en[i].north + (r.en[i + 1].north - r.en[i].north) * t };
          const dd = Math.hypot(p.east - target.c.east, p.north - target.c.north);
          if (dd < bd) {
            bd = dd;
            bp = p;
          }
        }
      street = norm360((Math.atan2(bp.east - target.c.east, bp.north - target.c.north) * 180) / Math.PI);
    }
  }

  // Try the four orientations that make the walls parallel.
  let choice: { north: number; score: number; fit: number } | null = null;
  for (let k = 0; k < 4; k++) {
    const north = norm360(realDir - planDirDeg + k * 90);
    let fit = 0;
    if (similar) {
      // Overlap of plan and building, both centred on their centroids (sampled).
      let hit = 0;
      let n = 0;
      for (let x = b.minX; x <= b.maxX; x += 0.5)
        for (let y = b.minY; y <= b.maxY; y += 0.5) {
          const p = { x, y };
          if (!rooms.some((r) => pointInPolygon(p, r.points))) continue;
          n++;
          const en = planToEn(p, { north }, pc);
          if (pointInPolygon({ x: en.east, y: en.north }, realPoly)) hit++;
        }
      fit = n ? hit / n : 0;
    }
    let score = fit * 10;
    if (entrance && street !== null) {
      const outBearing = norm360((Math.atan2(entrance.out.x, -entrance.out.y) * 180) / Math.PI + north);
      score += Math.cos(((outBearing - street) * Math.PI) / 180);
    }
    // Small preference for the current orientation (stable when nothing else decides).
    score += 0.05 * Math.cos(((north - site.north) * Math.PI) / 180);
    if (!choice || score > choice.score) choice = { north, score, fit };
  }
  if (!choice) return null;

  let lat = site.lat;
  let lon = site.lon;
  if (similar) {
    // Put the plan's centre onto the building's centre: the site is where the plan origin sits.
    const off = planToEn(origin, { north: choice.north }, pc);
    const ll = enToLatLon({ east: target.c.east + off.east, north: target.c.north + off.north }, site);
    lat = ll.lat;
    lon = ll.lon;
  }
  return { lat, lon, north: Math.round(choice.north * 10) / 10, buildingArea: Math.round(target.area), fit: choice.fit, partOfBuilding: !similar };
}
