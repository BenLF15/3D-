import { catalogItem } from './catalog';
import { openingAt, wallsFromRooms } from './build';
import { uid } from './geometry';
import type { FloorMaterial, Furniture, FurnitureType, Opening, Project, Room, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  wallHeight: 2.6,
  wallThickness: 0.12,
  grid: 0.25,
  showDimensions: true,
};

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function room(name: string, pts: ReturnType<typeof rect>, color: string, floor: FloorMaterial): Room {
  return { id: uid('r'), name, points: pts, color, floor };
}

function piece(type: FurnitureType, x: number, y: number, rotation = 0, over: Partial<Furniture> = {}): Furniture {
  const c = catalogItem(type);
  return { id: uid('f'), type, name: c.name, x, y, w: c.w, d: c.d, h: c.h, rotation, color: c.color, ...over };
}

export function emptyProject(name = 'Neues Projekt'): Project {
  const now = Date.now();
  return { id: uid('p'), name, createdAt: now, updatedAt: now, settings: { ...DEFAULT_SETTINGS }, walls: [], openings: [], rooms: [], furniture: [] };
}

/** A furnished 3-room apartment of about 72 m². */
export function sampleProject(): Project {
  const p = emptyProject('Beispielwohnung · 3 Zimmer');
  p.rooms = [
    room('Küche', rect(0, 0, 3.4, 3.0), '#efe4d2', 'tiles'),
    room('Badezimmer', rect(3.4, 0, 5.2, 3.0), '#dde6ea', 'tiles'),
    room('Flur', rect(5.2, 0, 7.0, 4.0), '#e8e4dc', 'oak'),
    room('Schlafzimmer', rect(7.0, 0, 10.6, 4.0), '#e6e0ec', 'oak'),
    room('Wohnzimmer', rect(0, 3.0, 5.2, 7.4), '#f0e6d8', 'oak'),
    room('Kinderzimmer', rect(5.2, 4.0, 8.6, 7.4), '#e4ebdc', 'carpet'),
  ];
  p.walls = wallsFromRooms(p.rooms, 0.24, 0.12, p.settings.wallHeight);

  const add = (o: Opening | null) => o && p.openings.push(o);
  // Doors
  add(openingAt(p.walls, { x: 6.1, y: 0 }, 'door', 1.0));
  add(openingAt(p.walls, { x: 5.2, y: 1.6 }, 'door', 0.8));
  add(openingAt(p.walls, { x: 5.2, y: 3.5 }, 'door', 0.9));
  add(openingAt(p.walls, { x: 7.0, y: 3.2 }, 'door', 0.85));
  add(openingAt(p.walls, { x: 6.1, y: 4.0 }, 'door', 0.85, { flip: true }));
  add(openingAt(p.walls, { x: 1.7, y: 3.0 }, 'door', 1.4, { height: 2.2 }));
  // Windows
  add(openingAt(p.walls, { x: 1.7, y: 0 }, 'window', 1.4, { sill: 1.0, height: 1.2 }));
  add(openingAt(p.walls, { x: 4.3, y: 0 }, 'window', 0.7, { sill: 1.45, height: 0.75 }));
  add(openingAt(p.walls, { x: 8.8, y: 0 }, 'window', 1.6));
  add(openingAt(p.walls, { x: 10.6, y: 2.0 }, 'window', 1.2));
  add(openingAt(p.walls, { x: 0, y: 5.2 }, 'window', 1.6));
  add(openingAt(p.walls, { x: 2.6, y: 7.4 }, 'window', 2.2, { sill: 0.05, height: 2.1 }));
  add(openingAt(p.walls, { x: 6.9, y: 7.4 }, 'window', 1.4));

  p.furniture = [
    // Küche
    piece('kitchen', 1.7, 0.43, 0),
    piece('fridge', 3.0, 1.0, 90),
    piece('table', 1.5, 2.0, 0, { w: 1.2, d: 0.8 }),
    piece('chair', 1.15, 1.45, 0),
    piece('chair', 1.85, 1.45, 0),
    piece('chair', 1.15, 2.55, 180),
    piece('chair', 1.85, 2.55, 180),
    // Bad
    piece('bathtub', 4.3, 0.5, 0),
    piece('toilet', 4.9, 1.6, 90),
    piece('sink', 3.7, 2.2, 270),
    // Flur
    piece('wardrobe', 6.75, 1.6, 90, { w: 1.6, d: 0.4 }),
    // Schlafzimmer
    piece('bed', 8.9, 2.85, 180),
    piece('wardrobe', 8.3, 0.45, 0, { w: 2.0 }),
    piece('plant', 10.2, 3.6),
    // Wohnzimmer
    piece('rug', 2.6, 5.0),
    piece('sofa', 2.6, 6.75, 180),
    piece('armchair', 0.75, 4.9, 90),
    piece('tv', 2.6, 3.4, 0),
    piece('shelf', 4.95, 5.6, 270),
    piece('plant', 4.75, 7.0),
    piece('lamp', 0.4, 6.9),
    // Kinderzimmer
    piece('bedSingle', 8.05, 5.4, 0),
    piece('desk', 6.0, 7.0, 180, { w: 1.2, d: 0.6 }),
    piece('chair', 6.0, 6.45, 0),
    piece('shelf', 5.45, 5.3, 90),
  ];
  return p;
}
