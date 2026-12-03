/**
 * Rule-based furnishing: each room type has a recipe; pieces are placed against walls or
 * in free space while keeping door swings, paths and windows clear.
 */
import { catalogItem } from '../model/catalog';
import { pointInPolygon, polygonArea, projectOnSegment, signedArea, uid, wallDir } from '../model/geometry';
import type { Floor, Furniture, FurnitureType, Room, Vec2 } from '../model/types';
import { kindFromName, type RoomKind } from './types';

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Edge {
  a: Vec2;
  b: Vec2;
  len: number;
  dir: Vec2;
  /** Unit normal pointing into the room. */
  n: Vec2;
  /** Distance from the edge line to the inner face of the wall. */
  inset: number;
  doors: [number, number][];
  windows: [number, number][];
}

type Spot = 'wall-center' | 'wall-corner' | 'wall-window' | 'wall-free' | 'opposite' | 'center' | 'front-of' | 'beside';

export interface Want {
  type: FurnitureType;
  spot: Spot;
  w?: number;
  d?: number;
  /** For 'opposite' / 'front-of': index into the placed list of the reference piece. */
  ref?: FurnitureType;
}

/** Recipes per room kind, most important pieces first. */
export function recipe(kind: RoomKind, area: number): Want[] {
  switch (kind) {
    case 'wohnen':
      return [
        { type: 'sofa', spot: 'wall-center' },
        { type: 'tv', spot: 'opposite', ref: 'sofa' },
        { type: 'rug', spot: 'front-of', ref: 'sofa' },
        { type: 'coffeeTable', spot: 'front-of', ref: 'sofa' },
        { type: 'sideTable', spot: 'beside', ref: 'sofa' },
        { type: 'armchair', spot: 'wall-corner' },
        { type: 'sideboard', spot: 'wall-free' },
        { type: 'bookcase', spot: 'wall-free' },
        ...(area > 26 ? ([{ type: 'table', spot: 'center', w: 1.4, d: 0.8 }] as Want[]) : []),
        { type: 'plant', spot: 'wall-corner' },
        { type: 'lamp', spot: 'wall-corner' },
      ];
    case 'schlafen':
      return [
        { type: 'bed', spot: 'wall-center' },
        { type: 'nightstand', spot: 'beside', ref: 'bed' },
        { type: 'nightstand', spot: 'beside', ref: 'bed' },
        { type: 'wardrobe', spot: 'wall-free' },
        ...(area > 13 ? ([{ type: 'dresser', spot: 'wall-free' }] as Want[]) : []),
        ...(area > 15 ? ([{ type: 'desk', spot: 'wall-window', w: 1.2, d: 0.6 }] as Want[]) : []),
        { type: 'plant', spot: 'wall-corner' },
      ];
    case 'kind':
      return [
        { type: 'bedSingle', spot: 'wall-corner' },
        { type: 'nightstand', spot: 'beside', ref: 'bedSingle' },
        { type: 'desk', spot: 'wall-window', w: 1.2, d: 0.6 },
        { type: 'chair', spot: 'front-of', ref: 'desk' },
        { type: 'wardrobe', spot: 'wall-free', w: 1.2 },
        { type: 'shelf', spot: 'wall-free' },
        { type: 'rug', spot: 'center', w: 1.4, d: 1.0 },
      ];
    case 'arbeiten':
    case 'sonstig':
      return [
        { type: 'desk', spot: 'wall-window' },
        { type: 'officeChair', spot: 'front-of', ref: 'desk' },
        { type: 'filingCabinet', spot: 'beside', ref: 'desk' },
        { type: 'bookcase', spot: 'wall-free' },
        { type: 'shelf', spot: 'wall-free' },
        { type: 'armchair', spot: 'wall-corner' },
        { type: 'plant', spot: 'wall-corner' },
      ];
    case 'kueche':
      return [
        { type: 'kitchen', spot: 'wall-free' },
        { type: 'fridge', spot: 'wall-corner' },
        { type: 'tallCabinet', spot: 'beside', ref: 'fridge' },
        ...(area > 8 ? ([{ type: 'table', spot: 'center', w: 1.2, d: 0.8 }] as Want[]) : []),
      ];
    case 'essen':
      return [{ type: 'table', spot: 'center' }, { type: 'shelf', spot: 'wall-free' }, { type: 'plant', spot: 'wall-corner' }];
    case 'bad':
      return [
        area >= 5 ? { type: 'bathtub', spot: 'wall-corner' } : { type: 'shower', spot: 'wall-corner' },
        { type: 'toilet', spot: 'wall-free' },
        area >= 8 ? { type: 'doubleSink', spot: 'wall-free' } : { type: 'sink', spot: 'wall-free' },
        { type: 'towelRadiator', spot: 'wall-free' },
        ...(area >= 7 ? ([{ type: 'washer', spot: 'wall-corner' }] as Want[]) : []),
        ...(area >= 8 ? ([{ type: 'shower', spot: 'wall-corner' }] as Want[]) : []),
      ];
    case 'wc':
      return [
        { type: 'toilet', spot: 'wall-free' },
        { type: 'sink', spot: 'wall-free', w: 0.5, d: 0.35 },
      ];
    case 'flur':
      return [
        { type: 'wardrobe', spot: 'wall-free', w: 1.2, d: 0.4 },
        { type: 'mirror', spot: 'wall-free' },
        { type: 'plant', spot: 'wall-corner' },
      ];
    case 'hwr':
      return [
        { type: 'washer', spot: 'wall-corner' },
        { type: 'dryer', spot: 'beside', ref: 'washer' },
        { type: 'shelf', spot: 'wall-free' },
      ];
    case 'abstell':
      return [
        { type: 'shelf', spot: 'wall-free' },
        { type: 'shelf', spot: 'wall-free' },
      ];
  }
}

/** Rotation (degrees, clockwise) that makes a piece's front face direction n. */
function rotationFor(n: Vec2) {
  const deg = (Math.atan2(-n.x, n.y) * 180) / Math.PI;
  return ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
}

function boxOf(x: number, y: number, w: number, d: number, rot: number): Box {
  const swap = rot % 180 !== 0;
  const hw = (swap ? d : w) / 2;
  const hd = (swap ? w : d) / 2;
  return { x0: x - hw, y0: y - hd, x1: x + hw, y1: y + hd };
}

const overlap = (a: Box, b: Box, gap = 0) => a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.y0 < b.y1 + gap && a.y1 > b.y0 - gap;

function roomEdges(floor: Floor, room: Room): Edge[] {
  const ccw = signedArea(room.points) > 0;
  return room.points.map((a, i) => {
    const b = room.points[(i + 1) % room.points.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    // y points down, so a positive shoelace area means clockwise on screen; interior is to the right.
    const n = ccw ? { x: -dir.y, y: dir.x } : { x: dir.y, y: -dir.x };
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const wall = floor.walls.find((w) => projectOnSegment(mid, w.a, w.b).distance < 0.05);
    const e: Edge = { a, b, len, dir, n, inset: (wall?.thickness ?? 0.12) / 2 + 0.02, doors: [], windows: [] };
    for (const o of floor.openings) {
      const w = floor.walls.find((x) => x.id === o.wallId);
      if (!w) continue;
      const d = wallDir(w);
      const c = { x: w.a.x + d.x * o.offset, y: w.a.y + d.y * o.offset };
      const pr = projectOnSegment(c, a, b);
      if (pr.distance > 0.1) continue;
      const t = pr.t * len;
      (o.kind === 'door' ? e.doors : e.windows).push([t - o.width / 2, t + o.width / 2]);
    }
    return e;
  });
}

export interface FurnishOptions {
  /** Extra pieces requested by the user (e.g. from wishes). */
  extra?: Want[];
  remove?: FurnitureType[];
  /** Seats at the dining table. */
  seats?: number;
  keepExisting?: boolean;
}

export function furnishRoomLocal(floor: Floor, room: Room, opts: FurnishOptions = {}): { pieces: Furniture[]; skipped: string[] } {
  const kind = kindFromName(room.name);
  const area = polygonArea(room.points);
  const edges = roomEdges(floor, room);
  const inside = (p: Vec2) => pointInPolygon(p, room.points);

  // Space that must stay free: door swings (both sides) plus a walkway in front.
  const keepFree: Box[] = [];
  for (const e of edges) {
    for (const [s, t] of e.doors) {
      const reach = t - s + 0.25;
      const p0 = { x: e.a.x + e.dir.x * (s - 0.1), y: e.a.y + e.dir.y * (s - 0.1) };
      const p1 = { x: e.a.x + e.dir.x * (t + 0.1), y: e.a.y + e.dir.y * (t + 0.1) };
      const q0 = { x: p0.x + e.n.x * reach, y: p0.y + e.n.y * reach };
      const q1 = { x: p1.x + e.n.x * reach, y: p1.y + e.n.y * reach };
      const xs = [p0.x, p1.x, q0.x, q1.x];
      const ys = [p0.y, p1.y, q0.y, q1.y];
      keepFree.push({ x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) });
    }
  }

  const placed: { f: Furniture; box: Box; edge?: Edge; t?: number }[] = [];
  if (opts.keepExisting !== false) {
    for (const f of floor.furniture) if (inside({ x: f.x, y: f.y })) placed.push({ f, box: boxOf(f.x, f.y, f.w, f.d, f.rotation) });
  }
  const pieces: Furniture[] = [];
  const skipped: string[] = [];

  const fits = (box: Box, tall: boolean, edge: Edge | undefined, type: FurnitureType) => {
    const pts = [
      { x: box.x0 + 0.01, y: box.y0 + 0.01 },
      { x: box.x1 - 0.01, y: box.y0 + 0.01 },
      { x: box.x1 - 0.01, y: box.y1 - 0.01 },
      { x: box.x0 + 0.01, y: box.y1 - 0.01 },
    ];
    if (!pts.every(inside)) return false;
    if (keepFree.some((k) => overlap(k, box))) return false;
    const soft = type === 'rug';
    for (const p of placed) {
      if (soft || p.f.type === 'rug') continue;
      if (overlap(p.box, box, 0.02)) return false;
    }
    // Tall pieces don't stand in front of windows.
    if (tall && edge) {
      const along = (q: Vec2) => (q.x - edge.a.x) * edge.dir.x + (q.y - edge.a.y) * edge.dir.y;
      const s = Math.min(along({ x: box.x0, y: box.y0 }), along({ x: box.x1, y: box.y1 }));
      const t = Math.max(along({ x: box.x0, y: box.y0 }), along({ x: box.x1, y: box.y1 }));
      if (edge.windows.some(([a, b]) => s < b && t > a)) return false;
    }
    return true;
  };

  const add = (type: FurnitureType, x: number, y: number, w: number, d: number, rot: number, edge?: Edge, t?: number) => {
    const c = catalogItem(type);
    const h = type === 'pendant' ? floor.height : c.h;
    const f: Furniture = { id: uid('f'), type, name: c.name, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, w, d, h, rotation: rot, color: c.color };
    placed.push({ f, box: boxOf(f.x, f.y, w, d, rot), edge, t });
    pieces.push(f);
    return f;
  };

  const center = (() => {
    const xs = room.points.map((p) => p.x);
    const ys = room.points.map((p) => p.y);
    const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    return inside(c) ? c : room.points[0];
  })();

  /** Tries wall positions; score decides between candidates. */
  const onWall = (want: Want, w: number, d: number, score: (e: Edge, t: number) => number) => {
    const tall = catalogItem(want.type).h > 1.05;
    let best: { x: number; y: number; rot: number; e: Edge; s: number; t: number } | null = null;
    for (const e of edges) {
      if (e.len < w + 0.04) continue;
      const rot = rotationFor(e.n);
      const off = e.inset + d / 2;
      for (let t = w / 2 + 0.02; t <= e.len - w / 2 - 0.02 + 1e-6; t += 0.05) {
        const x = e.a.x + e.dir.x * t + e.n.x * off;
        const y = e.a.y + e.dir.y * t + e.n.y * off;
        const box = boxOf(x, y, w, d, rot);
        if (!fits(box, tall, e, want.type)) continue;
        const s = score(e, t);
        if (!Number.isFinite(s)) continue;
        if (!best || s > best.s) best = { x, y, rot, e, s, t };
      }
    }
    return best;
  };

  const freeSpot = (want: Want, w: number, d: number, target: Vec2, rot: number) => {
    let best: { x: number; y: number; s: number } | null = null;
    for (let dx = -2; dx <= 2.001; dx += 0.1) {
      for (let dy = -2; dy <= 2.001; dy += 0.1) {
        const x = target.x + dx;
        const y = target.y + dy;
        if (!fits(boxOf(x, y, w, d, rot), false, undefined, want.type)) continue;
        const s = -Math.hypot(dx, dy);
        if (!best || s > best.s) best = { x, y, s };
      }
    }
    return best;
  };

  const base = recipe(kind, area);
  const extra = (opts.extra ?? []).filter((x) => !base.some((b) => b.type === x.type));
  const wants = [...base, ...extra].filter((x) => !opts.remove?.includes(x.type));
  for (const want of wants) {
    const c = catalogItem(want.type);
    const w = want.w ?? c.w;
    const d = want.d ?? c.d;
    let ref = want.ref ? [...placed].reverse().find((p) => p.f.type === want.ref) : undefined;
    let done = false;

    if (want.spot === 'center' || (want.spot === 'front-of' && ref && (want.type === 'rug' || want.type === 'coffeeTable'))) {
      let target = center;
      let rot = 0;
      if (want.spot === 'front-of' && ref?.edge) {
        const n = ref.edge.n;
        const dist = ref.f.d / 2 + d / 2 + (want.type === 'coffeeTable' ? 0.45 : 0.05);
        target = { x: ref.f.x + n.x * dist, y: ref.f.y + n.y * dist };
        rot = ref.f.rotation;
      } else {
        const xs = room.points.map((p) => p.x);
        const ys = room.points.map((p) => p.y);
        rot = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? 0 : 90;
      }
      const spot = freeSpot(want, w, d, target, rot);
      if (spot) {
        const f = add(want.type, spot.x, spot.y, w, d, rot);
        done = true;
        if (want.type === 'table') addChairs(f, opts.seats ?? (w >= 1.4 ? 6 : 4));
      }
    } else if (want.spot === 'front-of' && ref) {
      // A chair in front of a desk, facing it.
      const e = ref.edge;
      if (e) {
        const dist = ref.f.d / 2 + d / 2 - 0.12;
        const x = ref.f.x + e.n.x * dist;
        const y = ref.f.y + e.n.y * dist;
        const rot = rotationFor({ x: -e.n.x, y: -e.n.y });
        // Tucked half under the desk, so no collision test against it.
        add(want.type, x, y, w, d, rot);
        done = true;
      }
    } else if (want.spot === 'opposite' && ref?.edge) {
      // e.g. a TV across from the sofa. If the opposite wall is blocked, move the sofa to another wall.
      const facing = (e: Edge) => -(e.n.x * ref!.edge!.n.x + e.n.y * ref!.edge!.n.y);
      const across = (e: Edge, t: number) => -Math.abs((e.a.x + e.dir.x * t - ref!.f.x) * e.dir.x + (e.a.y + e.dir.y * t - ref!.f.y) * e.dir.y);
      const strict = (e: Edge, t: number) => (facing(e) > 0.9 ? across(e, t) : -Infinity);
      let best = onWall(want, w, d, strict);
      const original = ref;
      if (!best && pieces.includes(ref.f)) {
        const drop = (f: Furniture) => {
          placed.splice(placed.findIndex((p) => p.f === f), 1);
          pieces.splice(pieces.indexOf(f), 1);
        };
        drop(original.f);
        const tries = [...edges].sort((a, b) => b.len - a.len);
        for (const e2 of tries) {
          const r2 = onWall({ type: original.f.type, spot: 'wall-center' }, original.f.w, original.f.d, (e, t) => (e === e2 ? -Math.abs(t - e.len / 2) : -Infinity));
          if (!r2) continue;
          add(original.f.type, r2.x, r2.y, original.f.w, original.f.d, r2.rot, r2.e, r2.t);
          ref = placed[placed.length - 1];
          best = onWall(want, w, d, strict);
          if (best) break;
          drop(ref.f);
        }
        if (!best) {
          placed.push(original);
          pieces.push(original.f);
          ref = original;
        }
      }
      best ??= onWall(want, w, d, (e) => e.len / 10);
      if (best) {
        add(want.type, best.x, best.y, w, d, best.rot, best.e, best.t);
        done = true;
      }
    } else if (want.spot === 'beside' && ref?.edge && ref.t !== undefined) {
      // Directly next to the reference piece along the same wall, left side first.
      const e = ref.edge;
      const off = e.inset + d / 2;
      const tall = c.h > 1.05;
      for (const side of [-1, 1]) {
        const t = ref.t + side * (ref.f.w / 2 + w / 2 + 0.03);
        if (t - w / 2 < 0 || t + w / 2 > e.len) continue;
        const x = e.a.x + e.dir.x * t + e.n.x * off;
        const y = e.a.y + e.dir.y * t + e.n.y * off;
        const rot = rotationFor(e.n);
        if (!fits(boxOf(x, y, w, d, rot), tall, e, want.type)) continue;
        add(want.type, x, y, w, d, rot, e, t);
        done = true;
        break;
      }
    } else {
      const doorEdge = (e: Edge) => (e.doors.length ? 1 : 0);
      const mid = (e: Edge, t: number) => -Math.abs(t - e.len / 2) / e.len;
      const corner = (e: Edge, t: number) => Math.abs(t - e.len / 2) / e.len;
      let score: (e: Edge, t: number) => number;
      switch (want.spot) {
        case 'wall-center':
          score = (e, t) => mid(e, t) * 2 + e.len / 10 - doorEdge(e) * 2 - e.windows.length * 0.3;
          break;
        case 'wall-corner':
          score = (e, t) => corner(e, t) - doorEdge(e) * 0.3;
          break;
        case 'wall-window':
          score = (e, t) => {
            const win = e.windows.find(([a, b]) => t > a - 0.2 && t < b + 0.2);
            return (win ? 3 : 0) + mid(e, t);
          };
          break;
        case 'opposite':
          score = (e, t) => {
            const r = ref?.edge;
            const facing = r ? -(e.n.x * r.n.x + e.n.y * r.n.y) : 0;
            const across = ref ? -Math.abs((e.a.x + e.dir.x * t - ref.f.x) * e.dir.x + (e.a.y + e.dir.y * t - ref.f.y) * e.dir.y) : 0;
            return facing * 4 + across;
          };
          break;
        default:
          score = (e, t) => e.len / 10 - doorEdge(e) * 0.5 + corner(e, t) * 0.5;
      }
      // Kitchens and wardrobes may shrink to fit the wall.
      const widths = want.type === 'kitchen' || want.type === 'wardrobe' || want.type === 'shelf' ? [w, w * 0.8, w * 0.6, Math.max(0.8, w * 0.45)] : [w];
      for (const ww of widths) {
        const best = onWall(want, Math.round(ww * 20) / 20, d, score);
        if (best) {
          add(want.type, best.x, best.y, Math.round(ww * 20) / 20, d, best.rot, best.e, best.t);
          done = true;
          break;
        }
      }
    }
    if (!done) skipped.push(c.name);
  }

  function addChairs(table: Furniture, seats: number) {
    const swap = table.rotation % 180 !== 0;
    const lw = swap ? table.d : table.w;
    const ld = swap ? table.w : table.d;
    const perSide = Math.max(1, Math.min(4, Math.floor(seats / 2)));
    const step = lw / perSide;
    for (let i = 0; i < perSide; i++) {
      const x = table.x - lw / 2 + step * (i + 0.5);
      for (const side of [-1, 1]) {
        const y = table.y + side * (ld / 2 + 0.2);
        const rot = side < 0 ? 0 : 180;
        if (fits(boxOf(x, y, 0.46, 0.5, rot), false, undefined, 'chair')) add('chair', x, y, 0.46, 0.5, rot);
      }
    }
  }

  return { pieces, skipped };
}

/** Understands simple wishes like „Esstisch für 6, Schreibtisch, ohne Fernseher“. */
export function parseWishes(text: string): FurnishOptions {
  const t = text.toLowerCase();
  const opts: FurnishOptions = { extra: [], remove: [] };
  const words: [RegExp, FurnitureType, Spot][] = [
    [/couchtisch|wohnzimmertisch/, 'coffeeTable', 'center'],
    [/nachttisch/, 'nightstand', 'wall-corner'],
    [/kommode/, 'dresser', 'wall-free'],
    [/sideboard|anrichte/, 'sideboard', 'wall-free'],
    [/bücherregal|bibliothek/, 'bookcase', 'wall-free'],
    [/klavier|piano/, 'piano', 'wall-free'],
    [/kamin|ofen/, 'fireplace', 'wall-corner'],
    [/aquarium/, 'aquarium', 'wall-free'],
    [/babybett|gitterbett/, 'crib', 'wall-corner'],
    [/etagenbett|hochbett|stockbett/, 'bunkBed', 'wall-corner'],
    [/waschmaschine/, 'washer', 'wall-corner'],
    [/trockner/, 'dryer', 'wall-corner'],
    [/ecksofa|wohnlandschaft/, 'cornerSofa', 'wall-corner'],
    [/runde[rn]? tisch/, 'roundTable', 'center'],
    [/bürostuhl/, 'officeChair', 'wall-free'],
    [/schminktisch/, 'vanity', 'wall-free'],
    [/spiegel/, 'mirror', 'wall-free'],
    [/bild|poster/, 'wallArt', 'wall-free'],
    [/schreibtisch|arbeitsplatz/, 'desk', 'wall-window'],
    [/esstisch|(?<!couch|nacht|schreib|schmink|beistell|wohnzimmer)tisch/, 'table', 'center'],
    [/sessel/, 'armchair', 'wall-corner'],
    [/regal|bücher/, 'shelf', 'wall-free'],
    [/pflanze|grün/, 'plant', 'wall-corner'],
    [/lampe|leuchte/, 'lamp', 'wall-corner'],
    [/teppich/, 'rug', 'center'],
    [/sofa|couch/, 'sofa', 'wall-center'],
    [/fernseh|tv/, 'tv', 'wall-free'],
    [/kleiderschrank|schrank/, 'wardrobe', 'wall-free'],
    [/doppelbett/, 'bed', 'wall-center'],
    [/einzelbett|gästebett/, 'bedSingle', 'wall-corner'],
    [/dusche/, 'shower', 'wall-corner'],
    [/badewanne|wanne/, 'bathtub', 'wall-corner'],
  ];
  for (const [re, type, spot] of words) {
    const no = new RegExp(`(?:ohne|kein[e]?[nrs]?)\\s+(?:\\w+\\s+)?(?:${re.source})`);
    if (no.test(t)) opts.remove!.push(type);
    else if (re.test(t)) opts.extra!.push({ type, spot });
  }
  const seats = t.match(/(\d+)\s*(?:personen|leute|plätze|stühle|sitzplätze)/);
  if (seats) opts.seats = Math.min(8, parseInt(seats[1], 10));
  return opts;
}
