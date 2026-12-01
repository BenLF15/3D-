import { EPS, dist, projectOnSegment, uid, wallLength } from './geometry';
import type { Opening, OpeningKind, Room, Vec2, Wall } from './types';

interface Edge {
  a: Vec2;
  b: Vec2;
}

const key = (p: Vec2) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`;

/** Interval along edge [a,b] that is covered by wall w (collinear only), as [t0, t1] in meters. */
function coveredInterval(e: Edge, w: Wall, tol = 0.02): [number, number] | null {
  const pa = projectOnSegment(w.a, e.a, e.b);
  const pb = projectOnSegment(w.b, e.a, e.b);
  // Wall must be collinear with the edge: both its endpoints lie on the edge's infinite line.
  const L = dist(e.a, e.b);
  const dx = (e.b.x - e.a.x) / L;
  const dy = (e.b.y - e.a.y) / L;
  const off = (p: Vec2) => Math.abs((p.x - e.a.x) * dy - (p.y - e.a.y) * dx);
  if (off(w.a) > tol || off(w.b) > tol) return null;
  const t0 = Math.min(pa.t, pb.t) * L;
  const t1 = Math.max(pa.t, pb.t) * L;
  return t1 - t0 > EPS ? [t0, t1] : null;
}

/** Returns the parts of edge e not already covered by any existing wall. */
export function uncoveredParts(e: Edge, walls: Wall[]): Edge[] {
  const L = dist(e.a, e.b);
  if (L < EPS) return [];
  const intervals = walls
    .map((w) => coveredInterval(e, w))
    .filter((x): x is [number, number] => !!x)
    .sort((a, b) => a[0] - b[0]);
  const parts: Edge[] = [];
  let cursor = 0;
  const at = (t: number): Vec2 => ({ x: e.a.x + ((e.b.x - e.a.x) * t) / L, y: e.a.y + ((e.b.y - e.a.y) * t) / L });
  for (const [s, t] of intervals) {
    if (s - cursor > 0.05) parts.push({ a: at(cursor), b: at(s) });
    cursor = Math.max(cursor, t);
  }
  if (L - cursor > 0.05) parts.push({ a: at(cursor), b: at(L) });
  return parts;
}

/** Creates walls for the outline of a new room, skipping parts that already have walls. */
export function wallsForRoom(points: Vec2[], existing: Wall[], thickness: number, height: number): Wall[] {
  const out: Wall[] = [];
  for (let i = 0; i < points.length; i++) {
    const e = { a: points[i], b: points[(i + 1) % points.length] };
    for (const part of uncoveredParts(e, [...existing, ...out])) {
      out.push({ id: uid('w'), a: part.a, b: part.b, thickness, height });
    }
  }
  return out;
}

/**
 * Builds a clean wall network from room outlines: edges are split at every vertex lying on them,
 * deduplicated (shared edges → interior walls), and collinear neighbours are merged.
 */
export function wallsFromRooms(rooms: Room[], exterior: number, interior: number, height: number): Wall[] {
  const verts = rooms.flatMap((r) => r.points);
  const count = new Map<string, { a: Vec2; b: Vec2; n: number }>();
  for (const r of rooms) {
    for (let i = 0; i < r.points.length; i++) {
      const a = r.points[i];
      const b = r.points[(i + 1) % r.points.length];
      const L = dist(a, b);
      const ts = [0, L];
      for (const v of verts) {
        const pr = projectOnSegment(v, a, b);
        if (pr.distance < 0.005 && pr.t > EPS && pr.t < 1 - EPS) ts.push(pr.t * L);
      }
      ts.sort((x, y) => x - y);
      for (let k = 0; k < ts.length - 1; k++) {
        if (ts[k + 1] - ts[k] < 0.005) continue;
        const p = { x: a.x + ((b.x - a.x) * ts[k]) / L, y: a.y + ((b.y - a.y) * ts[k]) / L };
        const q = { x: a.x + ((b.x - a.x) * ts[k + 1]) / L, y: a.y + ((b.y - a.y) * ts[k + 1]) / L };
        const [s, e] = key(p) < key(q) ? [p, q] : [q, p];
        const k2 = key(s) + '|' + key(e);
        const cur = count.get(k2);
        if (cur) cur.n++;
        else count.set(k2, { a: s, b: e, n: 1 });
      }
    }
  }
  const segs = [...count.values()].map((s) => ({ a: s.a, b: s.b, t: s.n > 1 ? interior : exterior }));

  // Merge collinear, touching segments with equal thickness.
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const A = segs[i];
        const B = segs[j];
        if (A.t !== B.t) continue;
        const shared = [
          [A.a, A.b, B.a, B.b],
          [A.a, A.b, B.b, B.a],
          [A.b, A.a, B.a, B.b],
          [A.b, A.a, B.b, B.a],
        ].find(([, a2, b1]) => dist(a2, b1) < 0.005);
        if (!shared) continue;
        const [p, , , q] = shared;
        const mid = shared[1];
        // collinearity: mid must lie on p–q
        if (projectOnSegment(mid, p, q).distance > 0.005) continue;
        // Don't merge through a T-junction where another segment meets this point.
        const junction = segs.some((s, k) => k !== i && k !== j && (dist(s.a, mid) < 0.005 || dist(s.b, mid) < 0.005));
        if (junction) continue;
        segs.splice(j, 1);
        segs[i] = { a: p, b: q, t: A.t };
        merged = true;
        break outer;
      }
    }
  }
  return segs.map((s) => ({ id: uid('w'), a: s.a, b: s.b, thickness: s.t, height }));
}

/** Finds the wall passing through point p and creates an opening centred there. */
export function openingAt(
  walls: Wall[],
  p: Vec2,
  kind: OpeningKind,
  width: number,
  opts: Partial<Pick<Opening, 'height' | 'sill' | 'flip'>> & { tolerance?: number } = {},
): Opening | null {
  let best: { w: Wall; t: number; d: number } | null = null;
  const tol = opts.tolerance ?? 0.15;
  for (const w of walls) {
    const pr = projectOnSegment(p, w.a, w.b);
    if (pr.distance < tol && (!best || pr.distance < best.d)) best = { w, t: pr.t, d: pr.distance };
  }
  if (!best) return null;
  return {
    id: uid('o'),
    wallId: best.w.id,
    kind,
    offset: best.t * wallLength(best.w),
    width,
    height: opts.height ?? (kind === 'door' ? 2.05 : 1.35),
    sill: opts.sill ?? (kind === 'door' ? 0 : 0.85),
    flip: opts.flip ?? false,
  };
}

/**
 * Cleans up room outlines that come from recognition: vertices closer than `tol` are merged,
 * everything is snapped to `step`, and duplicate or collinear points are dropped, so that
 * neighbouring rooms share exact edges (and therefore a single wall).
 */
export function cleanupOutlines(polys: Vec2[][], tol = 0.15, step = 0.05): Vec2[][] {
  const all = polys.flat();
  const clusters: { sum: Vec2; n: number; c: Vec2 }[] = [];
  const assign = all.map((p) => {
    let k = clusters.findIndex((c) => dist(c.c, p) < tol);
    if (k < 0) {
      clusters.push({ sum: { x: 0, y: 0 }, n: 0, c: p });
      k = clusters.length - 1;
    }
    const c = clusters[k];
    c.sum = { x: c.sum.x + p.x, y: c.sum.y + p.y };
    c.n++;
    c.c = { x: c.sum.x / c.n, y: c.sum.y / c.n };
    return k;
  });
  const snapped = clusters.map((c) => ({ x: Math.round(c.c.x / step) * step, y: Math.round(c.c.y / step) * step }));
  let i = 0;
  return polys
    .map((poly) => {
      const pts = poly.map(() => ({ ...snapped[assign[i++]] }));
      const dedup = pts.filter((p, j) => dist(p, pts[(j + pts.length - 1) % pts.length]) > 1e-6);
      // drop collinear middle points
      return dedup.filter((p, j) => {
        const a = dedup[(j + dedup.length - 1) % dedup.length];
        const b = dedup[(j + 1) % dedup.length];
        return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) > 1e-6;
      });
    });
}
