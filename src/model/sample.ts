import { catalogItem } from './catalog';
import { openingAt, wallsFromRooms } from './build';
import { uid } from './geometry';
import type { Floor, FloorMaterial, Furniture, FurnitureType, Opening, Project, Room, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  wallHeight: 2.6,
  wallThickness: 0.12,
  grid: 0.25,
  showDimensions: true,
  plotMargin: 10,
  plotFence: true,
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

export const FLOOR_NAMES = ['Erdgeschoss', '1. Obergeschoss', '2. Obergeschoss', '3. Obergeschoss', 'Dachgeschoss'];

export function emptyFloor(name = 'Erdgeschoss', height = DEFAULT_SETTINGS.wallHeight): Floor {
  return { id: uid('fl'), name, height, walls: [], openings: [], rooms: [], furniture: [] };
}

export function emptyProject(name = 'Neues Projekt'): Project {
  const now = Date.now();
  return { id: uid('p'), name, createdAt: now, updatedAt: now, settings: { ...DEFAULT_SETTINGS }, floors: [emptyFloor()] };
}

/** A furnished 3-room apartment of about 72 m². */
export function sampleProject(): Project {
  const proj = emptyProject('Beispielwohnung · 3 Zimmer');
  const p = proj.floors[0];
  const settings = proj.settings;
  p.rooms = [
    room('Küche', rect(0, 0, 3.4, 3.0), '#efe4d2', 'tiles'),
    room('Badezimmer', rect(3.4, 0, 5.2, 3.0), '#dde6ea', 'tiles'),
    room('Flur', rect(5.2, 0, 7.0, 4.0), '#e8e4dc', 'oak'),
    room('Schlafzimmer', rect(7.0, 0, 10.6, 4.0), '#e6e0ec', 'oak'),
    room('Wohnzimmer', rect(0, 3.0, 5.2, 7.4), '#f0e6d8', 'oak'),
    room('Kinderzimmer', rect(5.2, 4.0, 8.6, 7.4), '#e4ebdc', 'carpet'),
  ];
  p.walls = wallsFromRooms(p.rooms, 0.24, 0.12, settings.wallHeight);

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
  return proj;
}

/** A small two-storey house with a straight staircase. */
export function sampleHouse(): Project {
  const proj = emptyProject('Beispielhaus · 2 Etagen');
  const h = 2.6;
  const eg = proj.floors[0];
  eg.rooms = [
    room('Wohnen & Essen', rect(0, 0, 6, 5), '#f0e6d8', 'oak'),
    room('Küche', rect(6, 0, 9, 3), '#efe4d2', 'tiles'),
    room('Flur', rect(6, 3, 9, 5), '#e8e4dc', 'tiles'),
    room('WC', rect(6, 5, 7.6, 7), '#dde6ea', 'tiles'),
    room('Hauswirtschaft', rect(7.6, 5, 9, 7), '#e4ebdc', 'concrete'),
  ];
  eg.walls = wallsFromRooms(eg.rooms, 0.3, 0.12, h);
  const addE = (o: Opening | null) => o && eg.openings.push(o);
  addE(openingAt(eg.walls, { x: 9, y: 4.2 }, 'door', 1.0));
  addE(openingAt(eg.walls, { x: 6, y: 4.2 }, 'door', 1.0, { height: 2.2, flip: true }));
  addE(openingAt(eg.walls, { x: 7.5, y: 3 }, 'door', 0.9));
  addE(openingAt(eg.walls, { x: 6.8, y: 5 }, 'door', 0.8));
  addE(openingAt(eg.walls, { x: 8.3, y: 5 }, 'door', 0.8, { flip: true }));
  addE(openingAt(eg.walls, { x: 3, y: 5 }, 'window', 2.4, { sill: 0.05, height: 2.1 }));
  addE(openingAt(eg.walls, { x: 0, y: 2.5 }, 'window', 1.6));
  addE(openingAt(eg.walls, { x: 4.9, y: 0 }, 'window', 1.4));
  addE(openingAt(eg.walls, { x: 7.5, y: 0 }, 'window', 1.2, { sill: 1.0, height: 1.2 }));
  eg.furniture = [
    piece('tv', 2.7, 0.4, 0),
    piece('rug', 2.7, 1.7),
    piece('sofa', 2.7, 2.75, 180),
    piece('armchair', 4.3, 1.7, 270),
    piece('table', 4.9, 3.9, 0, { w: 1.4, d: 0.8 }),
    piece('chair', 4.55, 3.3, 0),
    piece('chair', 5.25, 3.3, 0),
    piece('chair', 4.55, 4.5, 180),
    piece('chair', 5.25, 4.5, 180),
    piece('kitchen', 7.5, 0.43, 0, { w: 2.8 }),
    piece('fridge', 8.6, 2.3, 270),
    piece('toilet', 6.8, 6.6, 180),
    piece('plant', 1.6, 4.55),
    piece('stairs', 0.65, 2.9, 180, { w: 1.0, d: 3.6, h: h + 0.2 }),
  ];

  const og = emptyFloor('Obergeschoss', h);
  og.rooms = [
    // L-shaped hall: the stairwell (x 0.15–1.15, y 1.1–4.7) opens into it.
    {
      id: uid('r'),
      name: 'Flur',
      points: [
        { x: 0, y: 0 },
        { x: 1.6, y: 0 },
        { x: 1.6, y: 4 },
        { x: 7, y: 4 },
        { x: 7, y: 5 },
        { x: 0, y: 5 },
      ],
      color: '#e8e4dc',
      floor: 'oak',
    },
    room('Schlafzimmer', rect(1.6, 0, 4.5, 4), '#e6e0ec', 'oak'),
    room('Bad', rect(4.5, 0, 7, 2.6), '#dde6ea', 'tiles'),
    room('Ankleide', rect(4.5, 2.6, 7, 4), '#f3ecd6', 'oak'),
    room('Kinderzimmer', rect(7, 0, 9, 5), '#e4ebdc', 'carpet'),
  ];
  og.walls = wallsFromRooms(og.rooms, 0.3, 0.12, h);
  const addO = (o: Opening | null) => o && og.openings.push(o);
  addO(openingAt(og.walls, { x: 3.0, y: 4 }, 'door', 0.85));
  addO(openingAt(og.walls, { x: 5.9, y: 4 }, 'door', 0.85));
  addO(openingAt(og.walls, { x: 5.0, y: 2.6 }, 'door', 0.8, { flip: true }));
  addO(openingAt(og.walls, { x: 7, y: 4.5 }, 'door', 0.85));
  addO(openingAt(og.walls, { x: 3.0, y: 0 }, 'window', 1.6));
  addO(openingAt(og.walls, { x: 5.7, y: 0 }, 'window', 0.8, { sill: 1.4, height: 0.8 }));
  addO(openingAt(og.walls, { x: 8, y: 0 }, 'window', 1.2));
  addO(openingAt(og.walls, { x: 9, y: 3.4 }, 'window', 1.0));
  addO(openingAt(og.walls, { x: 0, y: 2.0 }, 'window', 0.9));
  og.furniture = [
    piece('bed', 3.05, 1.25, 0),
    piece('wardrobe', 3.05, 3.65, 180, { w: 2.0 }),
    piece('bathtub', 5.75, 0.5, 0, { w: 1.7 }),
    piece('sink', 4.8, 1.3, 90),
    piece('toilet', 6.75, 2.1, 270),
    piece('wardrobe', 5.75, 2.9, 0, { w: 2.0, d: 0.5 }),
    piece('bedSingle', 8.45, 1.2, 0),
    piece('desk', 8.1, 4.55, 180, { w: 1.2, d: 0.6 }),
  ];
  proj.floors.push(og);
  return proj;
}
