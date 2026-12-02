/**
 * Floor plans from a short description, fully offline:
 * a keyword parser turns German text into a room programme, and a layout generator
 * arranges the rooms in two rows along a central hallway.
 */
import { KIND_NAMES, type RecognizedPlan, type RoomKind, type RoomProgram } from './types';

const NUM: Record<string, number> = { ein: 1, eine: 1, einem: 1, eins: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, fuenf: 5, sechs: 6 };
const num = (s: string) => (/^\d+$/.test(s) ? parseInt(s, 10) : (NUM[s] ?? 1));

function count(text: string, pattern: string): number {
  const re = new RegExp(`(\\d+|ein|eine|zwei|drei|vier|fünf|fuenf)?\\s*(?:${pattern})`, 'gi');
  let n = 0;
  for (const m of text.matchAll(re)) n += m[1] ? num(m[1].toLowerCase()) : 1;
  return n;
}

/** Understands phrases like „3-Zimmer-Wohnung, 75 m², offene Küche, Gäste-WC, 2 Kinderzimmer“. */
export function parseDescription(text: string): RoomProgram {
  const t = text.toLowerCase();
  const areaM = t.match(/(\d+(?:[.,]\d+)?)\s*(?:m²|m2|qm|quadratmeter)/);
  const totalArea = areaM ? parseFloat(areaM[1].replace(',', '.')) : undefined;
  const zM = t.match(/(\d+|ein|zwei|drei|vier|fünf|fuenf|sechs)[\s-]*(?:zimmer|zi\b|raum)/);
  const nZimmer = zM ? num(zM[1]) : undefined;
  const openKitchen = /offene[nr]?\s*küche|wohnküche|küche\s*offen|open\s*kitchen/.test(t);
  const without = (w: string) => new RegExp(`(?:ohne|kein[e]?[nr]?)\\s+${w}`).test(t);

  const kinder = without('kinderzimmer') ? 0 : count(t, 'kinderzimmer');
  const arbeit = without('(?:arbeitszimmer|büro)') ? 0 : count(t, 'arbeitszimmer|büro|homeoffice|home-office');
  const baeder = Math.max(1, count(t, 'bäder|badezimmer|\\bbad\\b'));
  const wc = /gäste-?wc|separate[sn]? wc|extra wc|\bwc\b/.test(t) && !without('wc') ? 1 : 0;
  const ess = /esszimmer|essbereich/.test(t) ? 1 : 0;
  const abstell = /abstell|vorrat|lager/.test(t) ? 1 : 0;
  const hwr = /hauswirtschaft|\bhwr\b|waschküche|technikraum/.test(t) ? 1 : 0;
  const schlafExplicit = count(t, 'schlafzimmer');

  const rooms: RoomProgram['rooms'] = [{ kind: 'wohnen', name: openKitchen ? 'Wohnen & Küche' : KIND_NAMES.wohnen }];
  // In German listings „3 Zimmer“ counts living + bedrooms + other rooms, not kitchen/bath/hall.
  const target = Math.max(1, nZimmer ?? 1 + Math.max(1, schlafExplicit) + kinder + arbeit + ess);
  let left = target - 1 - kinder - arbeit - ess;
  const schlaf = Math.max(schlafExplicit, left > 0 ? 1 : 0);
  for (let i = 0; i < schlaf; i++) rooms.push({ kind: 'schlafen', name: schlaf > 1 ? `Schlafzimmer ${i + 1}` : KIND_NAMES.schlafen });
  left -= schlaf;
  for (let i = 0; i < kinder; i++) rooms.push({ kind: 'kind', name: kinder > 1 ? `Kinderzimmer ${i + 1}` : KIND_NAMES.kind });
  for (let i = 0; i < arbeit; i++) rooms.push({ kind: 'arbeiten', name: KIND_NAMES.arbeiten });
  if (ess) rooms.push({ kind: 'essen', name: KIND_NAMES.essen });
  for (let i = 0; i < left; i++) rooms.push({ kind: 'sonstig', name: `Zimmer ${rooms.length + 1}` });
  if (!openKitchen) rooms.push({ kind: 'kueche', name: KIND_NAMES.kueche });
  for (let i = 0; i < baeder; i++) rooms.push({ kind: 'bad', name: baeder > 1 ? `Bad ${i + 1}` : KIND_NAMES.bad });
  if (wc) rooms.push({ kind: 'wc', name: KIND_NAMES.wc });
  if (abstell) rooms.push({ kind: 'abstell', name: KIND_NAMES.abstell });
  if (hwr) rooms.push({ kind: 'hwr', name: KIND_NAMES.hwr });
  return { totalArea, openKitchen, rooms };
}

const DEFAULT_AREA: Record<RoomKind, number> = {
  wohnen: 22,
  schlafen: 14,
  kind: 11,
  arbeiten: 10,
  kueche: 9,
  essen: 11,
  bad: 6,
  wc: 2.4,
  flur: 0,
  abstell: 2.4,
  hwr: 4,
  sonstig: 12,
};

const HALL = 1.3;
const round = (v: number) => Math.round(v * 20) / 20;

/** Lays out a room programme: living rooms on the "front" row, private and wet rooms on the back row, hallway between. */
export function layoutProgram(p: RoomProgram): RecognizedPlan {
  const rooms = p.rooms.filter((r) => r.kind !== 'flur');
  if (!rooms.length) throw new Error('Keine Räume in der Beschreibung gefunden.');
  const area = (r: RoomProgram['rooms'][number]) => r.area ?? DEFAULT_AREA[r.kind] + (r.kind === 'wohnen' && p.openKitchen ? 8 : 0);
  let areas = rooms.map(area);

  const frontKinds: RoomKind[] = ['wohnen', 'kueche', 'essen', 'arbeiten'];
  const front: number[] = [];
  const back: number[] = [];
  rooms.forEach((r, i) => (frontKinds.includes(r.kind) ? front : back).push(i));
  if (!back.length && front.length > 1) back.push(front.pop()!);
  if (!front.length && back.length > 1) front.push(back.shift()!);
  // Balance the rows so neither has to be stretched far beyond its rooms.
  for (let guard = 0; guard < 10; guard++) {
    const fa = front.reduce((s, i) => s + area(rooms[i]), 0);
    const ba = back.reduce((s, i) => s + area(rooms[i]), 0);
    if (ba <= fa * 1.25) break;
    const movable = back.findIndex((i) => ['schlafen', 'kind', 'sonstig', 'arbeiten'].includes(rooms[i].kind));
    if (movable < 0 || back.length < 2) break;
    front.push(back.splice(movable, 1)[0]);
  }
  // Keep wet rooms together at the hallway's far end of the back row.
  const wet: RoomKind[] = ['bad', 'wc', 'hwr', 'abstell'];
  back.sort((a, b) => Number(wet.includes(rooms[a].kind)) - Number(wet.includes(rooms[b].kind)));

  const sum = (ids: number[]) => ids.reduce((s, i) => s + areas[i], 0);
  const widthFor = () => Math.max(sum(front) / 4.4, sum(back) / 3.8, 4);
  let W = widthFor();
  if (p.totalArea) {
    // Rooms plus the hallway should add up to the requested area.
    for (let it = 0; it < 4; it++) {
      const want = Math.max(p.totalArea * 0.6, p.totalArea - W * HALL);
      const k = want / areas.reduce((s, a) => s + a, 0);
      areas = areas.map((a) => a * k);
      W = widthFor();
    }
  }
  // Each row fills the full width; depths follow from the room areas.
  const dFront = round(Math.max(2.8, sum(front) / W));
  const dBack = round(Math.max(2.6, sum(back) / W));
  const plan: RecognizedPlan = { rooms: [], doors: [], windows: [], notes: '' };

  const row = (ids: number[], y0: number, y1: number, windowsAtTop: boolean) => {
    const total = sum(ids);
    let x = 0;
    ids.forEach((i, k) => {
      const wRoom = k === ids.length - 1 ? W - x : round((areas[i] / total) * W);
      const x0 = round(x);
      const x1 = round(x + wRoom);
      plan.rooms.push({
        name: rooms[i].name,
        points: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ],
      });
      const hallY = windowsAtTop ? y1 : y0;
      const outY = windowsAtTop ? y0 : y1;
      plan.doors.push({ x: round(x0 + Math.min((x1 - x0) / 2, 0.9)), y: hallY, width: rooms[i].kind === 'wohnen' ? 1.0 : 0.85 });
      const k2 = rooms[i].kind;
      if (k2 !== 'wc' && k2 !== 'abstell' && k2 !== 'flur') {
        const ww = k2 === 'bad' || k2 === 'hwr' ? 0.8 : Math.min(2.4, Math.max(1.0, (x1 - x0) * 0.45));
        plan.windows.push({ x: round((x0 + x1) / 2), y: outY, width: ww });
      }
      x = x1;
    });
  };
  row(front, 0, dFront, true);
  row(back, dFront + HALL, dFront + HALL + dBack, false);
  plan.rooms.push({
    name: 'Flur',
    points: [
      { x: 0, y: dFront },
      { x: round(W), y: dFront },
      { x: round(W), y: dFront + HALL },
      { x: 0, y: dFront + HALL },
    ],
  });
  plan.doors.push({ x: 0, y: dFront + HALL / 2, width: 1.0 });
  const total = W * (dFront + dBack + HALL);
  plan.notes = `Entwurf mit ${rooms.length + 1} Räumen auf etwa ${Math.round(total)} m². Wände lassen sich im Plan verschieben.`;
  return plan;
}
