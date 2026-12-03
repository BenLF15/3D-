import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { wallsForRoom } from '../model/build';
import { ROOM_COLORS, ROOM_PRESETS } from '../model/catalog';
import {
  centroid,
  clampOpening,
  dist,
  formatArea,
  formatLength,
  polygonArea,
  floorBounds,
  projectOnSegment,
  snap,
  sub,
  uid,
  wallDir,
  wallLength,
  wallNormal,
} from '../model/geometry';
import { useEditor, useFloor } from '../model/store';
import type { Floor, Opening, Vec2, Wall } from '../model/types';
import { FurnitureSymbol } from './furnitureSymbols';
import { Icon } from './Icon';

interface View {
  s: number; // px per meter
  ox: number;
  oy: number;
}

/** Shared with the furniture library so new pieces land in the middle of the visible plan. */
export const planViewCenter: { current: Vec2 | null } = { current: null };

type VertexRef = { kind: 'wall'; id: string; end: 'a' | 'b' } | { kind: 'room'; id: string; index: number };

type Drag =
  | { type: 'pan'; start: Vec2; view: View }
  | { type: 'pinch'; d0: number; mid0: Vec2; view: View }
  | { type: 'furniture'; id: string; grab: Vec2; moved: boolean; start: Vec2 }
  | { type: 'vertex'; refs: VertexRef[]; moved: boolean; start: Vec2; wallId: string }
  | { type: 'wall'; id: string; refsA: VertexRef[]; refsB: VertexRef[]; a0: Vec2; b0: Vec2; start: Vec2; moved: boolean }
  | { type: 'opening'; id: string; moved: boolean; start: Vec2 }
  | { type: 'room-rect'; start: Vec2; cur: Vec2 }
  | { type: 'measure'; start: Vec2; cur: Vec2 }
  | { type: 'tap'; start: Vec2; target: { kind: string; id: string } | null };

const TAP_SLOP = 5;
const MIN_SCALE = 6;
const MAX_SCALE = 600;

function refsAt(p: Floor, pt: Vec2, tol = 0.01): VertexRef[] {
  const refs: VertexRef[] = [];
  for (const w of p.walls) {
    if (dist(w.a, pt) < tol) refs.push({ kind: 'wall', id: w.id, end: 'a' });
    if (dist(w.b, pt) < tol) refs.push({ kind: 'wall', id: w.id, end: 'b' });
  }
  for (const r of p.rooms) r.points.forEach((q, i) => dist(q, pt) < tol && refs.push({ kind: 'room', id: r.id, index: i }));
  return refs;
}

function setRefs(d: Floor, refs: VertexRef[], to: Vec2) {
  for (const r of refs) {
    if (r.kind === 'wall') {
      const w = d.walls.find((x) => x.id === r.id);
      if (w) w[r.end] = { ...to };
    } else {
      const room = d.rooms.find((x) => x.id === r.id);
      if (room && room.points[r.index]) room.points[r.index] = { ...to };
    }
  }
}

/** Rectangle polygon of a wall, extended by half its thickness at both ends so corners close. */
function wallPolygon(w: Wall): Vec2[] {
  const d = wallDir(w);
  const n = wallNormal(w);
  const h = w.thickness / 2;
  const a = { x: w.a.x - d.x * h, y: w.a.y - d.y * h };
  const b = { x: w.b.x + d.x * h, y: w.b.y + d.y * h };
  return [
    { x: a.x + n.x * h, y: a.y + n.y * h },
    { x: b.x + n.x * h, y: b.y + n.y * h },
    { x: b.x - n.x * h, y: b.y - n.y * h },
    { x: a.x - n.x * h, y: a.y - n.y * h },
  ];
}

const pts = (p: Vec2[]) => p.map((q) => `${q.x},${q.y}`).join(' ');

export function PlanView() {
  const project = useEditor((s) => s.project)!;
  const floor = useFloor();
  const floorIndex = useEditor((s) => s.floorIndex);
  const below = floorIndex > 0 ? project.floors[floorIndex - 1] : null;
  const selection = useEditor((s) => s.selection);
  const tool = useEditor((s) => s.tool);
  const { applyFloor, mutateFloor, checkpoint, select, setTool, showToast } = useEditor.getState();

  const svgRef = useRef<SVGSVGElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [view, setView] = useState<View>({ s: 60, ox: 100, oy: 100 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const floorRef = useRef(floor);
  floorRef.current = floor;
  const pointers = useRef(new Map<number, Vec2>());
  const drag = useRef<Drag | null>(null);
  const [, force] = useState(0);
  const rerender = () => force((x) => x + 1);
  const [hover, setHover] = useState<Vec2 | null>(null);
  const [chain, setChain] = useState<Vec2[]>([]);
  const [measure, setMeasure] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  const spaceDown = useRef(false);
  const lastTap = useRef(0);

  const toWorld = useCallback((sx: number, sy: number): Vec2 => {
    const v = viewRef.current;
    return { x: (sx - v.ox) / v.s, y: (sy - v.oy) / v.s };
  }, []);

  const localPoint = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const fit = useCallback(() => {
    const b = floorBounds(floorRef.current) ?? (below ? floorBounds(below) : null);
    const { w, h } = sizeRef.current;
    const pad = Math.min(80, Math.min(w, h) * 0.12);
    if (!b) {
      setView({ s: 60, ox: w / 2 - 5 * 60, oy: h / 2 - 4 * 60 });
      return;
    }
    const bw = Math.max(1, b.maxX - b.minX);
    const bh = Math.max(1, b.maxY - b.minY);
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.min((w - pad * 2) / bw, (h - pad * 2 - 40) / bh)));
    setView({ s, ox: w / 2 - ((b.minX + b.maxX) / 2) * s, oy: h / 2 + 10 - ((b.minY + b.maxY) / 2) * s });
  }, []);

  const sizeRef = useRef(size);
  sizeRef.current = size;
  const fitted = useRef(false);

  useLayoutEffect(() => {
    const el = svgRef.current!;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) {
        sizeRef.current = { w: r.width, h: r.height };
        setSize({ w: r.width, h: r.height });
        if (!fitted.current) {
          fitted.current = true;
          fit();
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit]);

  useEffect(() => {
    planViewCenter.current = toWorld(size.w / 2, size.h / 2);
  }, [view, size, toWorld]);

  const zoomAt = (factor: number, at: Vec2) => {
    const v = viewRef.current;
    const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, v.s * factor));
    const k = s / v.s;
    setView({ s, ox: at.x - (at.x - v.ox) * k, oy: at.y - (at.y - v.oy) * k });
  };

  // Wheel zoom (non-passive so we can prevent page zoom on trackpads).
  useEffect(() => {
    const el = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = localPoint(e);
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > 40 || e.deltaMode === 1) {
        zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), at);
      } else {
        const v = viewRef.current;
        setView({ ...v, ox: v.ox - e.deltaX, oy: v.oy - e.deltaY });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Keyboard: space to pan, Escape to cancel chains.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      if (e.code === 'Space') spaceDown.current = true;
      if (e.key === 'Escape') {
        setChain([]);
        setMeasure(null);
        drag.current = null;
        rerender();
      }
      if (e.key === 'Enter') setChain([]);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDown.current = false;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  useEffect(() => {
    setChain([]);
    setMeasure(null);
  }, [tool]);

  // ---------- snapping helpers ----------
  const grid = project.settings.grid;

  /** Snaps to nearby wall endpoints first (within 12px), then to the grid. */
  const snapDraw = (p: Vec2, from?: Vec2): Vec2 => {
    const tol = 12 / viewRef.current.s;
    let best: Vec2 | null = null;
    let bd = tol;
    for (const w of floorRef.current.walls) {
      for (const q of [w.a, w.b]) {
        const d = dist(p, q);
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
    }
    if (best) return { ...best };
    let q = { x: snap(p.x, grid), y: snap(p.y, grid) };
    if (from) {
      // Lock to horizontal / vertical when close.
      const d = sub(q, from);
      if (Math.abs(d.y) < Math.abs(d.x) * 0.14) q = { x: q.x, y: from.y };
      else if (Math.abs(d.x) < Math.abs(d.y) * 0.14) q = { x: from.x, y: q.y };
    }
    return q;
  };

  const nearestWall = (p: Vec2, px = 24) => {
    let best: { w: Wall; t: number; d: number } | null = null;
    for (const w of floorRef.current.walls) {
      const pr = projectOnSegment(p, w.a, w.b);
      if (pr.distance * viewRef.current.s < px && (!best || pr.distance < best.d)) best = { w, t: pr.t, d: pr.distance };
    }
    return best;
  };

  const openingPreview = (p: Vec2 | null): Opening | null => {
    if (!p || (tool !== 'door' && tool !== 'window')) return null;
    const nw = nearestWall(p);
    if (!nw) return null;
    const isDoor = tool === 'door';
    return clampOpening(
      {
        id: 'preview',
        wallId: nw.w.id,
        kind: tool,
        offset: snap(nw.t * wallLength(nw.w), 0.05),
        width: isDoor ? 0.9 : 1.2,
        height: isDoor ? 2.05 : 1.35,
        sill: isDoor ? 0 : 0.85,
        flip: false,
      },
      nw.w,
    );
  };

  // ---------- pointer handling ----------
  const targetOf = (e: React.PointerEvent) => {
    const el = (e.target as Element).closest('[data-kind]') as SVGElement | null;
    if (!el) return null;
    return { kind: el.dataset.kind!, id: el.dataset.id!, end: el.dataset.end };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const el = svgRef.current!;
    el.setPointerCapture(e.pointerId);
    const sp = localPoint(e);
    pointers.current.set(e.pointerId, sp);

    if (pointers.current.size === 2) {
      // Second finger: switch to pinch (and abandon whatever the first finger started).
      const [a, b] = [...pointers.current.values()];
      drag.current = { type: 'pinch', d0: dist(a, b), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: viewRef.current };
      return;
    }
    if (pointers.current.size > 2) return;

    const wp = toWorld(sp.x, sp.y);
    const t = targetOf(e);

    if (e.button === 1 || spaceDown.current) {
      drag.current = { type: 'pan', start: sp, view: viewRef.current };
      return;
    }

    switch (tool) {
      case 'select': {
        if (t?.kind === 'furniture') {
          const f = floorRef.current.furniture.find((x) => x.id === t.id)!;
          select({ kind: 'furniture', id: t.id });
          drag.current = { type: 'furniture', id: t.id, grab: sub(wp, f), moved: false, start: sp };
        } else if (t?.kind === 'handle') {
          const w = floorRef.current.walls.find((x) => x.id === t.id)!;
          const pt = t.end === 'a' ? w.a : w.b;
          drag.current = { type: 'vertex', refs: refsAt(floorRef.current, pt), moved: false, start: sp, wallId: w.id };
        } else if (t?.kind === 'opening') {
          select({ kind: 'opening', id: t.id });
          drag.current = { type: 'opening', id: t.id, moved: false, start: sp };
        } else if (t?.kind === 'wall') {
          const w = floorRef.current.walls.find((x) => x.id === t.id)!;
          select({ kind: 'wall', id: t.id });
          drag.current = {
            type: 'wall',
            id: w.id,
            refsA: refsAt(floorRef.current, w.a),
            refsB: refsAt(floorRef.current, w.b),
            a0: w.a,
            b0: w.b,
            start: sp,
            moved: false,
          };
        } else {
          drag.current = { type: 'tap', start: sp, target: t ? { kind: t.kind, id: t.id } : null };
        }
        break;
      }
      case 'wall': {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const last = chain[chain.length - 1];
        const p = snapDraw(wp, last);
        if (!last) {
          setChain([p]);
        } else if (dist(p, last) > 0.05) {
          const { wallThickness } = project.settings;
          const wallHeight = floorRef.current.height;
          const closes = chain.length >= 3 && dist(p, chain[0]) < 0.01;
          applyFloor((d) => {
            d.walls.push({ id: uid('w'), a: last, b: p, thickness: wallThickness, height: wallHeight });
            if (closes) {
              const used = new Set(d.rooms.map((r) => r.name));
              d.rooms.push({
                id: uid('r'),
                name: ROOM_PRESETS.find((n) => !used.has(n)) ?? `Raum ${d.rooms.length + 1}`,
                points: chain.map((q) => ({ ...q })),
                color: ROOM_COLORS[d.rooms.length % ROOM_COLORS.length],
                floor: 'oak',
              });
            }
          });
          if (closes) {
            setChain([]);
            showToast('Raum geschlossen und angelegt');
          } else setChain([...chain, p]);
        } else {
          setChain([]); // tap on the last point again finishes the chain
        }
        break;
      }
      case 'room': {
        const p = snapDraw(wp);
        drag.current = { type: 'room-rect', start: p, cur: p };
        break;
      }
      case 'measure': {
        const p = snapDraw(wp);
        drag.current = { type: 'measure', start: p, cur: p };
        setMeasure({ a: p, b: p });
        break;
      }
      case 'door':
      case 'window': {
        const o = openingPreview(wp);
        if (!o) {
          drag.current = { type: 'pan', start: sp, view: viewRef.current };
          showToast('Auf eine Wand tippen, um zu platzieren');
          return;
        }
        const id = uid('o');
        applyFloor((d) => {
          d.openings.push({ ...o, id });
        });
        select({ kind: 'opening', id });
        break;
      }
    }
    rerender();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const sp = localPoint(e);
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, sp);
    const wp = toWorld(sp.x, sp.y);
    if (e.pointerType === 'mouse' || tool === 'wall' || tool === 'door' || tool === 'window') setHover(wp);

    const dr = drag.current;
    if (!dr) return;
    const movedFar = (start: Vec2) => dist(start, sp) > TAP_SLOP;

    switch (dr.type) {
      case 'pinch': {
        if (pointers.current.size < 2) return;
        const [a, b] = [...pointers.current.values()];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const s = Math.max(MIN_SCALE, Math.min(MAX_SCALE, (dr.view.s * dist(a, b)) / Math.max(1, dr.d0)));
        const k = s / dr.view.s;
        setView({ s, ox: mid.x - (dr.mid0.x - dr.view.ox) * k, oy: mid.y - (dr.mid0.y - dr.view.oy) * k });
        break;
      }
      case 'pan':
        setView({ ...dr.view, ox: dr.view.ox + sp.x - dr.start.x, oy: dr.view.oy + sp.y - dr.start.y });
        break;
      case 'tap':
        if (movedFar(dr.start)) drag.current = { type: 'pan', start: dr.start, view: viewRef.current };
        break;
      case 'furniture': {
        if (!dr.moved && !movedFar(dr.start)) return;
        if (!dr.moved) checkpoint();
        dr.moved = true;
        const x = snap(wp.x - dr.grab.x, 0.05);
        const y = snap(wp.y - dr.grab.y, 0.05);
        mutateFloor((d) => {
          const f = d.furniture.find((q) => q.id === dr.id);
          if (f) Object.assign(f, { x, y });
        });
        break;
      }
      case 'vertex': {
        if (!dr.moved && !movedFar(dr.start)) return;
        if (!dr.moved) checkpoint();
        dr.moved = true;
        const p = { x: snap(wp.x, grid), y: snap(wp.y, grid) };
        mutateFloor((d) => setRefs(d, dr.refs, p));
        break;
      }
      case 'wall': {
        if (!dr.moved && !movedFar(dr.start)) return;
        if (!dr.moved) checkpoint();
        dr.moved = true;
        const w0 = { a: dr.a0, b: dr.b0 } as Wall;
        const n = wallNormal(w0);
        const d0 = toWorld(dr.start.x, dr.start.y);
        const delta = sub(wp, d0);
        const k = snap(delta.x * n.x + delta.y * n.y, grid / 2);
        const off = { x: n.x * k, y: n.y * k };
        mutateFloor((d) => {
          setRefs(d, dr.refsA, { x: dr.a0.x + off.x, y: dr.a0.y + off.y });
          setRefs(d, dr.refsB, { x: dr.b0.x + off.x, y: dr.b0.y + off.y });
        });
        break;
      }
      case 'opening': {
        if (!dr.moved && !movedFar(dr.start)) return;
        const o = floorRef.current.openings.find((q) => q.id === dr.id);
        const w = o && floorRef.current.walls.find((q) => q.id === o.wallId);
        if (!o || !w) return;
        if (!dr.moved) checkpoint();
        dr.moved = true;
        const pr = projectOnSegment(wp, w.a, w.b);
        mutateFloor((d) => {
          const oo = d.openings.find((q) => q.id === dr.id)!;
          Object.assign(oo, clampOpening({ ...oo, offset: snap(pr.t * wallLength(w), 0.05) }, w));
        });
        break;
      }
      case 'room-rect':
        dr.cur = snapDraw(wp);
        rerender();
        break;
      case 'measure':
        dr.cur = snapDraw(wp, dr.start);
        setMeasure({ a: dr.start, b: dr.cur });
        break;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const dr = drag.current;
    if (dr?.type === 'pinch') {
      if (pointers.current.size === 1) {
        const [p] = [...pointers.current.values()];
        drag.current = { type: 'pan', start: p, view: viewRef.current };
      } else drag.current = null;
      return;
    }
    if (pointers.current.size > 0) return;
    drag.current = null;
    if (!dr) return;

    if (dr.type === 'tap') {
      const now = Date.now();
      if (!dr.target && now - lastTap.current < 320) fit();
      lastTap.current = now;
      if (dr.target?.kind === 'room') select({ kind: 'room', id: dr.target.id });
      else select(null);
    } else if (dr.type === 'vertex' && !dr.moved) {
      select({ kind: 'wall', id: dr.wallId });
    } else if (dr.type === 'room-rect') {
      const { start: a, cur: b } = dr;
      if (Math.abs(a.x - b.x) >= 0.5 && Math.abs(a.y - b.y) >= 0.5) {
        const x0 = Math.min(a.x, b.x);
        const x1 = Math.max(a.x, b.x);
        const y0 = Math.min(a.y, b.y);
        const y1 = Math.max(a.y, b.y);
        const poly = [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ];
        const id = uid('r');
        applyFloor((d, pr) => {
          const { wallThickness } = pr.settings;
          const wallHeight = d.height;
          d.walls.push(...wallsForRoom(poly, d.walls, wallThickness, wallHeight));
          const used = new Set(d.rooms.map((r) => r.name));
          d.rooms.push({
            id,
            name: ROOM_PRESETS.find((n) => !used.has(n)) ?? `Raum ${d.rooms.length + 1}`,
            points: poly,
            color: ROOM_COLORS[d.rooms.length % ROOM_COLORS.length],
            floor: 'oak',
          });
        });
        select({ kind: 'room', id });
      } else showToast('Zum Aufziehen eines Raums ziehen (mind. 0,5 m)');
    }
    rerender();
  };

  // ---------- derived render data ----------
  const v = view;
  const T = (p: Vec2) => ({ x: p.x * v.s + v.ox, y: p.y * v.s + v.oy });
  const preview = openingPreview(hover);
  const selWall = selection?.kind === 'wall' ? floor.walls.find((w) => w.id === selection.id) : undefined;

  const labels = useMemo(() => {
    type L = { key: string; x: number; y: number; lines: { text: string; cls: string; size: number }[]; angle: number; w: number; h: number };
    const out: L[] = [];
    const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
    const fits = (x: number, y: number, w: number, h: number) => {
      const b = { x0: x - w / 2 - 2, y0: y - h / 2 - 2, x1: x + w / 2 + 2, y1: y + h / 2 + 2 };
      if (boxes.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0)) return false;
      boxes.push(b);
      return true;
    };
    const tx = (p: Vec2) => ({ x: p.x * v.s + v.ox, y: p.y * v.s + v.oy });

    // Room labels first (most important), largest rooms win collisions.
    const rooms = [...floor.rooms].sort((a, b) => polygonArea(b.points) - polygonArea(a.points));
    for (const r of rooms) {
      const c = tx(centroid(r.points));
      const area = polygonArea(r.points);
      const nameSize = v.s > 45 ? 13 : 11.5;
      const nameW = r.name.length * nameSize * 0.6 + 8;
      const showArea = v.s >= 28;
      const h = showArea ? nameSize + 16 : nameSize + 4;
      const w = Math.max(nameW, showArea ? 64 : 0);
      if (v.s * Math.sqrt(area) < w * 0.7) continue; // room too small on screen
      if (!fits(c.x, c.y, w, h)) continue;
      out.push({
        key: r.id,
        x: c.x,
        y: c.y,
        angle: 0,
        w,
        h,
        lines: [{ text: r.name, cls: 'room-name', size: nameSize }, ...(showArea ? [{ text: formatArea(area), cls: 'room-area', size: 11 }] : [])],
      });
    }

    if (project.settings.showDimensions && v.s >= 32) {
      const b = floorBounds(floor);
      const center = b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : { x: 0, y: 0 };
      const walls = [...floor.walls].sort((a, b2) => wallLength(b2) - wallLength(a));
      for (const w of walls) {
        const L = wallLength(w);
        const text = formatLength(L);
        const tw = text.length * 6.6 + 6;
        if (L * v.s < tw + 16) continue;
        const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
        let n = wallNormal(w);
        if ((mid.x - center.x) * n.x + (mid.y - center.y) * n.y < 0) n = { x: -n.x, y: -n.y };
        const offM = w.thickness / 2 + 11 / v.s;
        const p = tx({ x: mid.x + n.x * offM, y: mid.y + n.y * offM });
        let angle = (Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) * 180) / Math.PI;
        if (angle > 90) angle -= 180;
        if (angle <= -90) angle += 180;
        const vertical = Math.abs(Math.abs(angle) - 90) < 1;
        const bw = vertical ? 14 : tw;
        const bh = vertical ? tw : 14;
        if (!fits(p.x, p.y, bw, bh)) continue;
        out.push({ key: w.id, x: p.x, y: p.y, angle, w: tw, h: 14, lines: [{ text, cls: 'dim', size: 11 }] });
      }
    }
    return out;
  }, [floor, project.settings.showDimensions, v]);

  // Grid
  const minor = grid * v.s;
  const showMinor = minor >= 9;
  const major = v.s * (v.s < 14 ? 5 : 1);

  const dr = drag.current;
  const hint =
    tool === 'wall'
      ? chain.length
        ? 'Weiter tippen für nächste Wand · Startpunkt schließt Raum · Esc beendet'
        : 'Startpunkt der Wand tippen'
      : tool === 'room'
        ? 'Rechteck aufziehen, um einen Raum mit Wänden anzulegen'
        : tool === 'door'
          ? 'Auf eine Wand tippen, um eine Tür zu setzen'
          : tool === 'window'
            ? 'Auf eine Wand tippen, um ein Fenster zu setzen'
            : tool === 'measure'
              ? 'Ziehen, um eine Strecke zu messen'
              : floor.walls.length === 0
                ? 'Leeres Projekt: Mit „Raum“ ein Rechteck aufziehen oder mit „Wand“ zeichnen'
                : null;

  return (
    <>
      <svg
        ref={svgRef}
        className="plan-svg"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={(e) => e.pointerType === 'mouse' && setHover(null)}
        onContextMenu={(e) => e.preventDefault()}
        style={{ cursor: tool === 'select' ? (dr?.type === 'pan' ? 'grabbing' : 'default') : 'crosshair' }}
        role="application"
        aria-label="Grundriss-Editor">
        <defs>
          <pattern id="g-minor" width={minor} height={minor} patternUnits="userSpaceOnUse" x={v.ox} y={v.oy}>
            <path d={`M ${minor} 0 L 0 0 0 ${minor}`} fill="none" stroke="var(--grid)" strokeWidth="1" />
          </pattern>
          <pattern id="g-major" width={major} height={major} patternUnits="userSpaceOnUse" x={v.ox} y={v.oy}>
            <path d={`M ${major} 0 L 0 0 0 ${major}`} fill="none" stroke="var(--grid-major)" strokeWidth="1" />
          </pattern>
        </defs>
        {showMinor && <rect width="100%" height="100%" fill="url(#g-minor)" />}
        <rect width="100%" height="100%" fill="url(#g-major)" />

        <g transform={`translate(${v.ox} ${v.oy}) scale(${v.s})`}>
          {floor.underlay && (
            <image
              href={floor.underlay.src}
              x={floor.underlay.x}
              y={floor.underlay.y}
              width={floor.underlay.width}
              opacity={floor.underlay.opacity}
              preserveAspectRatio="xMinYMin meet"
              style={{ pointerEvents: 'none' }}
            />
          )}

          {floor.rooms.map((r) => (
            <polygon
              key={r.id}
              data-kind="room"
              data-id={r.id}
              points={pts(r.points)}
              fill={r.color}
              opacity={0.9}
              stroke={selection?.kind === 'room' && selection.id === r.id ? 'var(--select)' : 'none'}
              strokeWidth={2.5}
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {below && (
            <g opacity={0.2} style={{ pointerEvents: 'none' }} aria-hidden>
              {below.walls.map((w) => (
                <polygon key={w.id} points={pts(wallPolygon(w))} fill="var(--ink-3)" />
              ))}
              {below.furniture
                .filter((f) => f.type === 'stairs')
                .map((f) => (
                  <g key={f.id} transform={`translate(${f.x} ${f.y}) rotate(${f.rotation})`}>
                    <FurnitureSymbol type={f.type} w={f.w} d={f.d} color={f.color} />
                  </g>
                ))}
            </g>
          )}

          {floor.furniture
            .slice()
            .sort((a, b) => (a.type === 'rug' ? -1 : 0) - (b.type === 'rug' ? -1 : 0))
            .map((f) => {
              const sel = selection?.kind === 'furniture' && selection.id === f.id;
              return (
                <g key={f.id} data-kind="furniture" data-id={f.id} transform={`translate(${f.x} ${f.y}) rotate(${f.rotation})`} style={{ cursor: tool === 'select' ? 'move' : undefined }}>
                  <FurnitureSymbol type={f.type} w={f.w} d={f.d} color={f.color} />
                  {sel && (
                    <rect x={-f.w / 2 - 0.05} y={-f.d / 2 - 0.05} width={f.w + 0.1} height={f.d + 0.1} fill="none" stroke="var(--select)" strokeWidth={2} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />
                  )}
                </g>
              );
            })}

          {floor.walls.map((w) => {
            const sel = selWall?.id === w.id;
            return (
              <g key={w.id} data-kind="wall" data-id={w.id} style={{ cursor: tool === 'select' ? 'pointer' : undefined }}>
                <line x1={w.a.x} y1={w.a.y} x2={w.b.x} y2={w.b.y} stroke="transparent" strokeWidth={16} vectorEffect="non-scaling-stroke" />
                <polygon points={pts(wallPolygon(w))} fill={sel ? 'var(--select)' : 'var(--wall)'} />
              </g>
            );
          })}

          {[...floor.openings, ...(preview ? [preview] : [])].map((o) => {
            const w = floor.walls.find((q) => q.id === o.wallId);
            if (!w) return null;
            const oc = clampOpening(o, w);
            const d = wallDir(w);
            const c = { x: w.a.x + d.x * oc.offset, y: w.a.y + d.y * oc.offset };
            const angle = (Math.atan2(d.y, d.x) * 180) / Math.PI;
            const t = w.thickness;
            const hw = oc.width / 2;
            const sel = selection?.kind === 'opening' && selection.id === o.id;
            const isPrev = o.id === 'preview';
            const col = sel || isPrev ? 'var(--select)' : 'var(--wall)';
            const side = oc.flip ? -1 : 1;
            return (
              <g
                key={o.id}
                data-kind={isPrev ? undefined : 'opening'}
                data-id={isPrev ? undefined : o.id}
                transform={`translate(${c.x} ${c.y}) rotate(${angle})`}
                opacity={isPrev ? 0.7 : 1}
                style={{ cursor: tool === 'select' ? 'ew-resize' : undefined, pointerEvents: isPrev ? 'none' : undefined }}>
                <rect x={-hw} y={-t / 2 - 0.01} width={oc.width} height={t + 0.02} fill="var(--bg)" />
                {o.kind === 'window' ? (
                  <>
                    <rect x={-hw} y={-t / 2} width={oc.width} height={t} fill="none" stroke={col} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
                    <line x1={-hw} y1={0} x2={hw} y2={0} stroke={col} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
                    <rect x={-hw} y={-t / 2} width={oc.width} height={t} fill="#9fc4d8" opacity={0.35} />
                  </>
                ) : (
                  <>
                    <line x1={-hw} y1={-t / 2} x2={-hw} y2={t / 2} stroke={col} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
                    <line x1={hw} y1={-t / 2} x2={hw} y2={t / 2} stroke={col} strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
                    {/* leaf + swing */}
                    <line x1={-hw} y1={(side * t) / 2} x2={-hw} y2={side * (t / 2 + oc.width)} stroke={col} strokeWidth={2} vectorEffect="non-scaling-stroke" />
                    <path
                      d={`M ${-hw} ${side * (t / 2 + oc.width)} A ${oc.width} ${oc.width} 0 0 ${side > 0 ? 0 : 1} ${hw} ${(side * t) / 2}`}
                      fill="none"
                      stroke={col}
                      strokeWidth={1}
                      strokeDasharray="4 3"
                      vectorEffect="non-scaling-stroke"
                    />
                  </>
                )}
                <rect x={-hw} y={-t / 2 - 0.15} width={oc.width} height={t + 0.3} fill="transparent" />
              </g>
            );
          })}

          {selWall &&
            tool === 'select' &&
            (['a', 'b'] as const).map((end) => (
              <circle
                key={end}
                data-kind="handle"
                data-id={selWall.id}
                data-end={end}
                cx={selWall[end].x}
                cy={selWall[end].y}
                r={9 / v.s}
                fill="var(--surface)"
                stroke="var(--select)"
                strokeWidth={2}
                vectorEffect="non-scaling-stroke"
                style={{ cursor: 'grab' }}
              />
            ))}
        </g>

        {/* Screen-space overlays */}
        {labels.map((l) => (
          <g key={l.key} transform={`translate(${l.x} ${l.y}) rotate(${l.angle})`}>
            {l.lines[0].cls === 'room-name' && <rect className="label-bg" x={-l.w / 2} y={-l.h / 2} width={l.w} height={l.h} rx={6} />}
            {l.lines.length === 1 && l.lines[0].cls === 'dim' && <rect className="label-bg" x={-l.w / 2} y={-8} width={l.w} height={16} rx={4} />}
            {l.lines.map((line, i) => (
              <text
                key={i}
                className={line.cls}
                fontSize={line.size}
                textAnchor="middle"
                dominantBaseline="central"
                y={l.lines.length > 1 ? (i === 0 ? -7 : 8) : 0}>
                {line.text}
              </text>
            ))}
          </g>
        ))}

        {tool === 'wall' && chain.length > 0 && hover && (
          <WallPreview from={T(chain[chain.length - 1])} to={T(snapDraw(hover, chain[chain.length - 1]))} len={dist(chain[chain.length - 1], snapDraw(hover, chain[chain.length - 1]))} />
        )}
        {tool === 'wall' &&
          chain.map((p, i) => {
            const q = T(p);
            return <circle key={i} cx={q.x} cy={q.y} r={i === 0 ? 7 : 4} fill={i === 0 ? 'var(--surface)' : 'var(--select)'} stroke="var(--select)" strokeWidth={2} />;
          })}
        {tool === 'wall' && hover && !chain.length && (() => {
          const q = T(snapDraw(hover));
          return <circle cx={q.x} cy={q.y} r={5} fill="var(--select)" opacity={0.6} />;
        })()}

        {dr?.type === 'room-rect' && (() => {
          const a = T(dr.start);
          const b = T(dr.cur);
          const wm = Math.abs(dr.cur.x - dr.start.x);
          const hm = Math.abs(dr.cur.y - dr.start.y);
          return (
            <g>
              <rect x={Math.min(a.x, b.x)} y={Math.min(a.y, b.y)} width={Math.abs(a.x - b.x)} height={Math.abs(a.y - b.y)} fill="var(--select)" fillOpacity={0.1} stroke="var(--select)" strokeWidth={2} strokeDasharray="6 4" />
              <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2} className="dim" fontSize={12} textAnchor="middle" dominantBaseline="central" style={{ fill: 'var(--select)' }}>
                {formatLength(wm)} × {formatLength(hm)} · {formatArea(wm * hm)}
              </text>
            </g>
          );
        })()}

        {measure && <WallPreview from={T(measure.a)} to={T(measure.b)} len={dist(measure.a, measure.b)} dashed />}
      </svg>

      {hint && <div className="hint">{hint}</div>}

      <div className="stage-float float-top">
        <button className="chip desktop-only" onClick={() => zoomAt(1.25, { x: size.w / 2, y: size.h / 2 })} aria-label="Vergrößern">
          <Icon name="zoomIn" size={16} />
        </button>
        <button className="chip desktop-only" onClick={() => zoomAt(0.8, { x: size.w / 2, y: size.h / 2 })} aria-label="Verkleinern">
          <Icon name="zoomOut" size={16} />
        </button>
        <span className="vsep desktop-only" />
        <button className="chip" onClick={fit}>
          <Icon name="fit" size={16} /> Einpassen
        </button>
        {tool !== 'select' && (
          <>
            <span className="vsep" />
            <button className="chip" aria-pressed onClick={() => setTool('select')}>
              Fertig
            </button>
          </>
        )}
      </div>
      {project.site && (
        <div className="compass" title={`Norden (${project.site.north}°)`} aria-label="Nordpfeil">
          <svg width="34" height="34" viewBox="-17 -17 34 34" style={{ transform: `rotate(${-project.site.north}deg)` }} aria-hidden>
            <path d="M0 -13 L5 3 L0 0 L-5 3 Z" fill="var(--accent)" />
            <path d="M0 13 L5 3 L0 0 L-5 3 Z" fill="var(--line-strong)" />
          </svg>
          <span style={{ position: 'absolute', top: 1, fontSize: 9, fontWeight: 700, transform: `rotate(${-project.site.north}deg) translateY(0)`, transformOrigin: '50% 21px' }}>N</span>
        </div>
      )}
      <div className="scale-info" aria-hidden>
        {Math.round(v.s)} px/m · Raster {formatLength(grid).replace(',00', '')}
      </div>
    </>
  );
}

function WallPreview({ from, to, len, dashed }: { from: Vec2; to: Vec2; len: number; dashed?: boolean }) {
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  return (
    <g pointerEvents="none">
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--select)" strokeWidth={dashed ? 2 : 4} strokeDasharray={dashed ? '6 4' : undefined} strokeLinecap="round" />
      <circle cx={to.x} cy={to.y} r={4} fill="var(--select)" />
      {len > 0.01 && (
        <g transform={`translate(${mid.x} ${mid.y - 16})`}>
          <rect x={-34} y={-10} width={68} height={20} rx={10} fill="var(--select)" />
          <text className="dim" fontSize={11.5} textAnchor="middle" dominantBaseline="central" style={{ fill: '#fff' }}>
            {formatLength(len)}
          </text>
        </g>
      )}
    </g>
  );
}
