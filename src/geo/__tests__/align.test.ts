import { describe, expect, it } from 'vitest';
import { alignToBuilding } from '../align';
import { enToLatLon, latLonToEn, planToEn, type Surroundings } from '../geo';
import { sampleHouse, sampleProject } from '../../model/sample';
import { floorBounds } from '../../model/geometry';

const SITE = { lat: 50.11, lon: 8.68, north: 0 };
const angDiff = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

/** Places the house's outline in the world with a given orientation and offset (east/north meters). */
function world(north: number, de: number, dn: number, withStreet = true): Surroundings {
  const f = sampleHouse().floors[0];
  const b = floorBounds(f)!;
  // L-shaped outline of the sample house's ground floor.
  const corners = [
    { x: 0, y: 0 },
    { x: 9, y: 0 },
    { x: 9, y: 7 },
    { x: 6, y: 7 },
    { x: 6, y: 5 },
    { x: 0, y: 5 },
  ];
  const o = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const en = corners.map((c) => {
    const p = planToEn(c, { north }, o);
    return { east: p.east + de, north: p.north + dn };
  });
  // Front door of the sample house is in the east wall (x = 9): put the street there.
  const out = planToEn({ x: o.x + 12, y: o.y }, { north }, o);
  const side = planToEn({ x: o.x + 12, y: o.y + 30 }, { north }, o);
  const side2 = planToEn({ x: o.x + 12, y: o.y - 30 }, { north }, o);
  return {
    buildings: [
      { en, height: 7, levels: 2, roof: 'pitched' },
      // A large neighbour that must not be chosen.
      { en: [{ east: 40, north: 40 }, { east: 80, north: 40 }, { east: 80, north: 70 }, { east: 40, north: 70 }].map((p) => ({ east: p.east + de, north: p.north + dn })), height: 15, levels: 5, roof: 'flat' },
    ],
    roads: withStreet ? [{ en: [side, out, side2].map((p) => ({ east: p.east + de, north: p.north + dn })), width: 6, kind: 'road' }] : [],
    areas: [],
    trees: [],
  };
}

describe('alignToBuilding', () => {
  it('turns and moves the plan onto the real house', () => {
    const r = alignToBuilding(sampleHouse().floors[0], world(37, 6, -4), SITE)!;
    expect(r).not.toBeNull();
    expect(angDiff(r.north, 37)).toBeLessThan(1);
    const off = latLonToEn(r.lat, r.lon, SITE);
    expect(Math.abs(off.east - 6)).toBeLessThan(0.3);
    expect(Math.abs(off.north + 4)).toBeLessThan(0.3);
    expect(r.fit).toBeGreaterThan(0.9);
    expect(r.partOfBuilding).toBe(false);
  });

  it('uses the street side to pick between the two symmetric orientations', () => {
    for (const n of [0, 120, 200, 300]) {
      const r = alignToBuilding(sampleHouse().floors[0], world(n, 0, 0), SITE)!;
      expect(angDiff(r.north, n)).toBeLessThan(1);
    }
  });

  it('only turns a flat that lies inside a much larger building', () => {
    const block = [
      { east: -30, north: -12 },
      { east: 30, north: -12 },
      { east: 30, north: 12 },
      { east: -30, north: 12 },
    ];
    const rot = (p: { east: number; north: number }, deg: number) => {
      const a = (deg * Math.PI) / 180;
      return { east: p.east * Math.cos(a) + p.north * Math.sin(a), north: -p.east * Math.sin(a) + p.north * Math.cos(a) };
    };
    const data: Surroundings = { buildings: [{ en: block.map((p) => rot(p, 20)), height: 18, levels: 5, roof: 'flat' }], roads: [], areas: [], trees: [] };
    const r = alignToBuilding(sampleProject().floors[0], data, SITE)!;
    expect(r.partOfBuilding).toBe(true);
    expect(r.lat).toBe(SITE.lat);
    expect(angDiff(r.north % 90, 20) % 90).toBeLessThan(1);
  });

  it('returns null when there is no building nearby', () => {
    const far = enToLatLon({ east: 0, north: 0 }, SITE);
    expect(alignToBuilding(sampleHouse().floors[0], { buildings: [], roads: [], areas: [], trees: [] }, { ...far, north: 0 })).toBeNull();
  });
});
