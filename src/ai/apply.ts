import { cleanupOutlines, openingAt, wallsFromRooms } from '../model/build';
import { CATALOG, ROOM_COLORS } from '../model/catalog';
import { pointInPolygon, polygonArea, signedArea, snap, uid } from '../model/geometry';
import type { Floor, FloorMaterial, Furniture, Room } from '../model/types';
import type { FurnishResult, RecognizedPlan } from './claude';

function floorFor(name: string): FloorMaterial {
  const n = name.toLowerCase();
  if (/(bad|wc|dusche|küche|kueche|hauswirt|abstell|keller)/.test(n)) return 'tiles';
  if (/(kind|schlaf)/.test(n)) return n.includes('kind') ? 'carpet' : 'oak';
  return 'oak';
}

/** Turns a recognised plan into rooms, walls and openings for one storey. */
export function planToFloorParts(plan: RecognizedPlan, height: number) {
  const valid = plan.rooms.filter((r) => r.points.length >= 3 && polygonArea(r.points) > 0.5);
  if (!valid.length) throw new Error('Im Bild wurden keine Räume erkannt.');
  // Move the plan so it starts near the origin.
  const minX = Math.min(...valid.flatMap((r) => r.points.map((p) => p.x)));
  const minY = Math.min(...valid.flatMap((r) => r.points.map((p) => p.y)));
  const shift = (p: { x: number; y: number }) => ({ x: p.x - minX, y: p.y - minY });
  const outlines = cleanupOutlines(valid.map((r) => r.points.map(shift)));
  const rooms: Room[] = [];
  outlines.forEach((pts, i) => {
    if (pts.length < 3 || polygonArea(pts) < 0.5) return;
    const name = valid[i].name.trim() || `Raum ${i + 1}`;
    rooms.push({
      id: uid('r'),
      name,
      points: signedArea(pts) < 0 ? [...pts].reverse() : pts,
      color: ROOM_COLORS[i % ROOM_COLORS.length],
      floor: floorFor(name),
    });
  });
  const walls = wallsFromRooms(rooms, 0.24, 0.12, height);
  const openings = [
    ...plan.doors.map((d) => openingAt(walls, shift(d), 'door', Math.min(Math.max(d.width, 0.6), 2.4), { tolerance: 0.4 })),
    ...plan.windows.map((w) => openingAt(walls, shift(w), 'window', Math.min(Math.max(w.width, 0.4), 4), { tolerance: 0.4 })),
  ].filter((o): o is NonNullable<typeof o> => !!o);
  return { rooms, walls, openings, skipped: plan.doors.length + plan.windows.length - openings.length };
}

/** Converts suggested pieces into furniture, dropping any that would sit outside the room. */
export function furnishToPieces(result: FurnishResult, room: Room): { pieces: Furniture[]; dropped: number } {
  const pieces: Furniture[] = [];
  let dropped = 0;
  for (const it of result.items) {
    const c = CATALOG.find((x) => x.type === it.type);
    if (!c || !pointInPolygon({ x: it.x, y: it.y }, room.points)) {
      dropped++;
      continue;
    }
    const w = it.width > 0.1 && it.width < 6 ? it.width : c.w;
    const d = it.depth > 0.1 && it.depth < 6 ? it.depth : c.d;
    pieces.push({
      id: uid('f'),
      type: c.type,
      name: c.name,
      x: snap(it.x, 0.01),
      y: snap(it.y, 0.01),
      w: snap(w, 0.01),
      d: snap(d, 0.01),
      h: c.h,
      rotation: ((Math.round(it.rotation) % 360) + 360) % 360,
      color: c.color,
    });
  }
  return { pieces, dropped };
}

export function replaceFloorContent(f: Floor, parts: ReturnType<typeof planToFloorParts>) {
  f.rooms = parts.rooms;
  f.walls = parts.walls;
  f.openings = parts.openings;
  f.furniture = f.furniture.filter((x) => x.type === 'stairs');
}
