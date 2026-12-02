import { pointInPolygon, wallDir, wallNormal } from './geometry';
import type { Floor, Vec2 } from './types';

export interface Entrance {
  /** Centre of the door opening. */
  door: Vec2;
  /** Unit vector pointing from the door to the outside. */
  out: Vec2;
  width: number;
}

/**
 * Finds the front door: a door in a wall that has a room on one side and the outside on the other.
 * Doors into a hall / entrance area win, then the widest one.
 */
export function findEntrance(f: Floor): Entrance | null {
  const roomAt = (p: Vec2) => f.rooms.find((r) => pointInPolygon(p, r.points));
  let best: (Entrance & { score: number }) | null = null;
  for (const o of f.openings) {
    if (o.kind !== 'door') continue;
    const w = f.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const d = wallDir(w);
    const n = wallNormal(w);
    const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
    const off = w.thickness / 2 + 0.35;
    const a = roomAt({ x: c.x + n.x * off, y: c.y + n.y * off });
    const b = roomAt({ x: c.x - n.x * off, y: c.y - n.y * off });
    if (!!a === !!b) continue; // interior door (or free-standing)
    const inside = a ?? b!;
    const out = a ? { x: -n.x, y: -n.y } : n;
    const score = (/(flur|diele|eingang|windfang|treppenhaus)/i.test(inside.name) ? 10 : 0) + o.width;
    if (!best || score > best.score) best = { door: c, out, width: o.width, score };
  }
  return best ? { door: best.door, out: best.out, width: best.width } : null;
}
