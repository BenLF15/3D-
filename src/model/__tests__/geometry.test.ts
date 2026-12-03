import { describe, expect, it } from 'vitest';
import { openingAt, uncoveredParts, wallsForRoom, wallsFromRooms } from '../build';
import { SLAB, centroid, clampOpening, floorElevation, polygonArea, pointInPolygon, wallSegments } from '../geometry';
import { sampleHouse, sampleProject } from '../sample';
import { stairsAt } from '../stairs';
import { findEntrance } from '../entrance';
import { normalizeProject } from '../storage';
import type { Room, Wall } from '../types';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const room = (pts: ReturnType<typeof rect>): Room => ({ id: 'r', name: 'R', points: pts, color: '#fff', floor: 'oak' });
const wall = (a: [number, number], b: [number, number]): Wall => ({ id: 'w', a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] }, thickness: 0.2, height: 2.5 });

describe('polygon helpers', () => {
  it('computes area and centroid of a rectangle', () => {
    const r = rect(0, 0, 4, 3);
    expect(polygonArea(r)).toBeCloseTo(12);
    expect(centroid(r)).toEqual({ x: 2, y: 1.5 });
    expect(pointInPolygon({ x: 1, y: 1 }, r)).toBe(true);
    expect(pointInPolygon({ x: 5, y: 1 }, r)).toBe(false);
  });
});

describe('wallSegments', () => {
  it('returns one full-height piece for a wall without openings', () => {
    expect(wallSegments(wall([0, 0], [4, 0]), [])).toEqual([{ from: 0, to: 4, bottom: 0, top: 2.5 }]);
  });

  it('splits around a window into sides, parapet and lintel', () => {
    const w = wall([0, 0], [4, 0]);
    const segs = wallSegments(w, [{ id: 'o', wallId: 'w', kind: 'window', offset: 2, width: 1, height: 1.2, sill: 0.9, flip: false }]);
    expect(segs).toEqual([
      { from: 0, to: 1.5, bottom: 0, top: 2.5 },
      { from: 1.5, to: 2.5, bottom: 0, top: 0.9 },
      { from: 1.5, to: 2.5, bottom: 2.1, top: 2.5 },
      { from: 2.5, to: 4, bottom: 0, top: 2.5 },
    ]);
  });

  it('clamps openings that would stick out of the wall', () => {
    const w = wall([0, 0], [2, 0]);
    const o = clampOpening({ id: 'o', wallId: 'w', kind: 'door', offset: 1.9, width: 0.9, height: 2, sill: 0, flip: false }, w);
    expect(o.offset + o.width / 2).toBeLessThanOrEqual(2);
  });
});

describe('wall generation', () => {
  it('only adds the missing parts of a shared edge', () => {
    const existing = [wall([0, 0], [4, 0])];
    const parts = uncoveredParts({ a: { x: 0, y: 0 }, b: { x: 6, y: 0 } }, existing);
    expect(parts).toHaveLength(1);
    expect(parts[0].a.x).toBeCloseTo(4);
    expect(parts[0].b.x).toBeCloseTo(6);
  });

  it('does not duplicate the wall between two adjacent rooms', () => {
    const first = wallsForRoom(rect(0, 0, 4, 3), [], 0.12, 2.6);
    const second = wallsForRoom(rect(4, 0, 7, 3), first, 0.12, 2.6);
    expect(first).toHaveLength(4);
    expect(second).toHaveLength(3);
  });

  it('builds interior and exterior walls from room outlines', () => {
    const walls = wallsFromRooms([room(rect(0, 0, 4, 3)), room(rect(4, 0, 7, 3))], 0.24, 0.12, 2.6);
    const interior = walls.filter((w) => w.thickness === 0.12);
    expect(interior).toHaveLength(1);
    expect(interior[0].a.x).toBeCloseTo(4);
    // top and bottom edges merge across both rooms only where no wall meets them
    expect(walls.length).toBe(7);
  });

  it('places openings on the wall under the given point', () => {
    const walls = [wall([0, 0], [4, 0])];
    const o = openingAt(walls, { x: 1, y: 0.05 }, 'door', 0.9)!;
    expect(o.offset).toBeCloseTo(1);
    expect(o.sill).toBe(0);
  });
});

describe('sample project', () => {
  it('has every opening attached to an existing wall', () => {
    const p = sampleProject().floors[0];
    expect(p.rooms.length).toBe(6);
    expect(p.openings.length).toBe(13);
    for (const o of p.openings) expect(p.walls.some((w) => w.id === o.wallId)).toBe(true);
  });

  it('builds a two-storey house whose openings all sit on walls', () => {
    const h = sampleHouse();
    expect(h.floors).toHaveLength(2);
    expect(floorElevation(h, 1)).toBeCloseTo(h.floors[0].height + SLAB);
    for (const f of h.floors) for (const o of f.openings) expect(f.walls.some((w) => w.id === o.wallId)).toBe(true);
    expect(h.floors[0].furniture.some((f) => f.type === 'stairs')).toBe(true);
  });

  it('reports progress along the staircase from bottom to top', () => {
    const eg = sampleHouse().floors[0];
    const s = eg.furniture.find((f) => f.type === 'stairs')!;
    // rotation 180: the first step is at the top edge (small y), the flight climbs toward +y
    const bottom = stairsAt(eg, s.x, s.y - s.d / 2 + 0.05)!;
    const top = stairsAt(eg, s.x, s.y + s.d / 2 - 0.05)!;
    expect(bottom.u).toBeLessThan(0.05);
    expect(top.u).toBeGreaterThan(0.95);
    expect(stairsAt(eg, s.x + 2, s.y)).toBeNull();
  });

  it('finds the front door and points outwards', () => {
    const flat = sampleProject().floors[0];
    const e = findEntrance(flat)!;
    // The flat's entrance is in the top wall of the hall (y = 0), outside is −y.
    expect(e.door.y).toBeCloseTo(0);
    expect(e.out.y).toBeCloseTo(-1);
    const house = sampleHouse().floors[0];
    const h = findEntrance(house)!;
    expect(h.door.x).toBeCloseTo(9);
    expect(h.out.x).toBeCloseTo(1);
  });

  it('upgrades single-floor files from version 1', () => {
    const legacy = { id: 'x', name: 'Alt', walls: [wall([0, 0], [4, 0])], rooms: [room(rect(0, 0, 4, 3))], openings: [], furniture: [] };
    const p = normalizeProject(legacy);
    expect(p.floors).toHaveLength(1);
    expect(p.floors[0].walls).toHaveLength(1);
    expect(p.floors[0].name).toBe('Erdgeschoss');
  });

  it('survives a JSON round trip', () => {
    const p = sampleProject();
    const q = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(q).toEqual(p);
  });

  it('rejects files without walls or rooms', () => {
    expect(() => normalizeProject({ name: 'x' })).toThrow();
  });
});
