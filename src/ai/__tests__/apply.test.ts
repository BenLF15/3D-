import { describe, expect, it } from 'vitest';
import { cleanupOutlines } from '../../model/build';
import { furnishToPieces, planToFloorParts } from '../apply';

describe('cleanupOutlines', () => {
  it('merges nearly identical corners so neighbours share one edge', () => {
    const [a, b] = cleanupOutlines([
      [
        { x: 0, y: 0 },
        { x: 4.02, y: 0.01 },
        { x: 3.98, y: 3 },
        { x: 0, y: 3.03 },
      ],
      [
        { x: 4.0, y: 0 },
        { x: 7, y: 0 },
        { x: 7, y: 3 },
        { x: 4.01, y: 2.99 },
      ],
    ]);
    expect(a[1]).toEqual(b[0]);
    expect(a[2]).toEqual(b[3]);
  });
});

describe('planToFloorParts', () => {
  const plan = {
    scale_reasoning: 'labels',
    notes: '',
    rooms: [
      {
        name: 'Wohnzimmer',
        points: [
          { x: 10, y: 5 },
          { x: 15, y: 5 },
          { x: 15, y: 9 },
          { x: 10, y: 9 },
        ],
      },
      {
        name: 'Bad',
        points: [
          { x: 15.02, y: 5 },
          { x: 17.5, y: 5 },
          { x: 17.5, y: 9 },
          { x: 15, y: 8.98 },
        ],
      },
      { name: 'Müll', points: [{ x: 0, y: 0 }] },
    ],
    doors: [{ x: 15.05, y: 7, width: 0.85 }],
    windows: [
      { x: 12.5, y: 5.1, width: 1.6 },
      { x: 40, y: 40, width: 1 },
    ],
  };

  it('moves the plan to the origin, shares walls and places openings', () => {
    const parts = planToFloorParts(plan, 2.5);
    expect(parts.rooms).toHaveLength(2);
    const xs = parts.rooms.flatMap((r) => r.points.map((p) => p.x));
    expect(Math.min(...xs)).toBeCloseTo(0);
    expect(parts.walls.filter((w) => w.thickness === 0.12)).toHaveLength(1);
    expect(parts.openings.map((o) => o.kind).sort()).toEqual(['door', 'window']);
    expect(parts.skipped).toBe(1);
    expect(parts.rooms.find((r) => r.name === 'Bad')!.floor).toBe('tiles');
  });

  it('fails clearly when nothing usable was recognised', () => {
    expect(() => planToFloorParts({ ...plan, rooms: [] }, 2.5)).toThrow(/keine Räume/);
  });
});

describe('furnishToPieces', () => {
  const room = {
    id: 'r',
    name: 'Schlafzimmer',
    color: '#fff',
    floor: 'oak' as const,
    points: [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 3 },
      { x: 0, y: 3 },
    ],
  };
  it('keeps pieces inside the room and normalises rotation', () => {
    const { pieces, dropped } = furnishToPieces(
      {
        notes: '',
        items: [
          { type: 'bed', x: 2, y: 1.1, rotation: -90, width: 1.8, depth: 2.1 },
          { type: 'wardrobe', x: 9, y: 1, rotation: 0, width: 2, depth: 0.6 },
        ],
      },
      room,
    );
    expect(dropped).toBe(1);
    expect(pieces).toHaveLength(1);
    expect(pieces[0].rotation).toBe(270);
    expect(pieces[0].name).toBe('Doppelbett');
  });
});
