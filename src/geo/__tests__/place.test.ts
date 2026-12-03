import { describe, expect, it } from 'vitest';
import { placeProperty, resolveKind } from '../place';
import { latLonToEn, planToEn, type Surroundings } from '../geo';
import { sampleHouse, sampleProject } from '../../model/sample';
import { floorBounds, pointInPolygon } from '../../model/geometry';
import type { Project } from '../../model/types';

const SITE = { lat: 40.7058, lon: -74.0084, north: 0 };
const rect = (e: number, n: number, w: number, d: number) => [
  { east: e, north: n },
  { east: e + w, north: n },
  { east: e + w, north: n + d },
  { east: e, north: n + d },
];
const P = (en: { east: number; north: number }[]) => en.map((p) => ({ x: p.east, y: p.north }));

/** Plan point → east/north (meters from SITE) for a placement result. */
function placed(project: Project, r: { lat: number; lon: number; north: number }) {
  const b = floorBounds(project.floors[0])!;
  const origin = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const at = latLonToEn(r.lat, r.lon, SITE);
  return (p: { x: number; y: number }) => {
    const e = planToEn(p, r, origin);
    return { x: e.east + at.east, y: e.north + at.north };
  };
}

describe('placeProperty', () => {
  it('puts a flat into a multi-storey block (not onto the street) with windows on the facade', () => {
    const project = sampleProject();
    // The address point lies on the street between two blocks.
    const data: Surroundings = {
      buildings: [
        { en: rect(-40, 6, 50, 16), height: 22, levels: 6, roof: 'flat' },
        { en: rect(-40, -22, 50, 16), height: 22, levels: 6, roof: 'flat' },
      ],
      roads: [{ en: [{ east: -60, north: 0 }, { east: 60, north: 0 }], width: 8, kind: 'road' }],
      areas: [],
      trees: [],
    };
    const r = placeProperty(project, data, SITE, 'flat')!;
    expect(r.mode).toBe('flat');
    expect(r.level).toBe(1);
    const toWorld = placed(project, r);
    const hosts = data.buildings.map((b) => P(b.en));
    const host = hosts.find((h) => pointInPolygon(toWorld({ x: 5, y: 3.7 }), h))!;
    expect(host).toBeTruthy();
    for (const room of project.floors[0].rooms) for (const p of room.points) expect(pointInPolygon(toWorld(p), host)).toBe(true);
    // Flush with the facade: windows of the flat open straight onto the outside.
    const f0 = project.floors[0];
    let onFacade = 0;
    for (const o of f0.openings) {
      if (o.kind !== 'window') continue;
      const w = f0.walls.find((x) => x.id === o.wallId)!;
      const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
      const c = { x: w.a.x + ((w.b.x - w.a.x) / L) * o.offset, y: w.a.y + ((w.b.y - w.a.y) / L) * o.offset };
      const n = { x: -(w.b.y - w.a.y) / L, y: (w.b.x - w.a.x) / L };
      const d = w.thickness / 2 + 0.3;
      const out = [toWorld({ x: c.x + n.x * d, y: c.y + n.y * d }), toWorld({ x: c.x - n.x * d, y: c.y - n.y * d })];
      if (out.some((q) => !pointInPolygon(q, host))) onFacade++;
    }
    expect(onFacade).toBeGreaterThanOrEqual(2);
  });

  it('replaces a comparable house near the address', () => {
    const project = sampleHouse();
    const data: Surroundings = {
      buildings: [
        { en: rect(-60, -60, 40, 30), height: 20, levels: 6, roof: 'flat' }, // too big
        { en: rect(20, 10, 9, 7), height: 7, levels: 2, roof: 'pitched' }, // comparable
        { en: rect(-5, 30, 3, 3), height: 3, levels: 1, roof: 'flat' }, // shed
      ],
      roads: [{ en: [{ east: 35, north: -50 }, { east: 35, north: 50 }], width: 6, kind: 'road' }],
      areas: [],
      trees: [],
    };
    const r = placeProperty(project, data, SITE, 'house')!;
    expect(r.mode).toBe('house');
    const c = placed(project, r)({ x: 4.5, y: 3.5 });
    expect(Math.hypot(c.x - 24.5, c.y - 13.5)).toBeLessThan(2.5);
  });

  it('finds open ground next to a street when nothing fits', () => {
    const project = sampleHouse();
    const data: Surroundings = {
      buildings: [{ en: rect(-80, 12, 160, 40), height: 30, levels: 9, roof: 'flat' }],
      roads: [{ en: [{ east: -80, north: 0 }, { east: 80, north: 0 }], width: 8, kind: 'road' }],
      areas: [],
      trees: [],
    };
    const r = placeProperty(project, data, SITE, 'house')!;
    expect(r.mode).toBe('free');
    const toWorld = placed(project, r);
    for (const room of project.floors[0].rooms)
      for (const p of room.points) {
        const q = toWorld(p);
        expect(Math.abs(q.y)).toBeGreaterThan(4); // off the road
        expect(pointInPolygon(q, P(data.buildings[0].en))).toBe(false);
      }
  });

  it('decides flat or house from the name and the area', () => {
    const empty: Surroundings = { buildings: [], roads: [], areas: [], trees: [] };
    expect(resolveKind(sampleProject(), empty)).toBe('flat'); // "Beispielwohnung"
    expect(resolveKind(sampleHouse(), empty)).toBe('house'); // "Beispielhaus"
    const city: Surroundings = { ...empty, buildings: [0, 1, 2, 3].map((i) => ({ en: rect(i * 30, 10, 20, 15), height: 20, levels: 6, roof: 'flat' as const })) };
    expect(resolveKind({ name: 'Projekt', floors: sampleProject().floors }, city)).toBe('flat');
  });
});
