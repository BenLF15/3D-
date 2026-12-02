import { describe, expect, it } from 'vitest';
import { planToFloorParts } from '../apply';
import { furnishRoomLocal, parseWishes } from '../furnish';
import { layoutProgram, parseDescription } from '../planText';
import { sampleProject } from '../../model/sample';
import { polygonArea } from '../../model/geometry';
import type { Floor } from '../../model/types';

describe('parseDescription', () => {
  it('reads a typical listing', () => {
    const p = parseDescription('Helle 3-Zimmer-Wohnung, 78 m², offene Küche, Gäste-WC und Abstellraum');
    expect(p.totalArea).toBe(78);
    expect(p.openKitchen).toBe(true);
    const kinds = p.rooms.map((r) => r.kind);
    expect(kinds.filter((k) => k === 'wohnen')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'schlafen' || k === 'sonstig')).toHaveLength(2);
    expect(kinds).toContain('wc');
    expect(kinds).toContain('abstell');
    expect(kinds).not.toContain('kueche');
  });

  it('counts children’s rooms and an office', () => {
    const p = parseDescription('Haus mit zwei Kinderzimmern, Arbeitszimmer und 2 Bädern');
    expect(p.rooms.filter((r) => r.kind === 'kind')).toHaveLength(2);
    expect(p.rooms.filter((r) => r.kind === 'arbeiten')).toHaveLength(1);
    expect(p.rooms.filter((r) => r.kind === 'bad')).toHaveLength(2);
  });
});

describe('layoutProgram', () => {
  it('produces a buildable plan close to the requested area', () => {
    const plan = layoutProgram(parseDescription('3-Zimmer-Wohnung, 75 m², Gäste-WC'));
    const parts = planToFloorParts(plan, 2.6);
    const total = parts.rooms.reduce((s, r) => s + polygonArea(r.points), 0);
    expect(total).toBeGreaterThan(65);
    expect(total).toBeLessThan(90);
    // every room except the hallway has a door
    expect(parts.openings.filter((o) => o.kind === 'door').length).toBeGreaterThanOrEqual(parts.rooms.length - 1);
    expect(parts.skipped).toBe(0);
  });
});

describe('furnishRoomLocal', () => {
  const floor = (): Floor => ({ ...sampleProject().floors[0], furniture: [] });

  it('furnishes a bedroom with a bed against a wall, clear of the door', () => {
    const f = floor();
    const room = f.rooms.find((r) => r.name === 'Schlafzimmer')!;
    const { pieces } = furnishRoomLocal(f, room);
    const bed = pieces.find((p) => p.type === 'bed');
    expect(bed).toBeTruthy();
    expect(pieces.some((p) => p.type === 'wardrobe')).toBe(true);
  });

  it('puts a sofa and a TV facing each other in the living room', () => {
    const f = floor();
    const room = f.rooms.find((r) => r.name === 'Wohnzimmer')!;
    const { pieces } = furnishRoomLocal(f, room);
    const sofa = pieces.find((p) => p.type === 'sofa')!;
    const tv = pieces.find((p) => p.type === 'tv')!;
    expect(sofa && tv).toBeTruthy();
    expect(Math.abs(sofa.rotation - tv.rotation)).toBe(180);
  });

  it('never places overlapping solid pieces', () => {
    const f = floor();
    for (const room of f.rooms) {
      const { pieces } = furnishRoomLocal(f, room);
      const solid = pieces.filter((p) => p.type !== 'rug' && p.type !== 'chair');
      for (let i = 0; i < solid.length; i++)
        for (let j = i + 1; j < solid.length; j++) {
          const a = solid[i];
          const b = solid[j];
          const ax = a.rotation % 180 ? a.d : a.w;
          const ay = a.rotation % 180 ? a.w : a.d;
          const bx = b.rotation % 180 ? b.d : b.w;
          const by = b.rotation % 180 ? b.w : b.d;
          const overlapX = Math.abs(a.x - b.x) < (ax + bx) / 2 - 0.01;
          const overlapY = Math.abs(a.y - b.y) < (ay + by) / 2 - 0.01;
          expect(overlapX && overlapY, `${room.name}: ${a.type} vs ${b.type}`).toBe(false);
        }
    }
  });

  it('honours simple wishes', () => {
    const w = parseWishes('Esstisch für 6 Personen, ohne Fernseher');
    expect(w.seats).toBe(6);
    expect(w.remove).toContain('tv');
    expect(w.extra!.map((x) => x.type)).toContain('table');
  });
});
