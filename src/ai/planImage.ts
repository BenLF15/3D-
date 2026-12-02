/**
 * Floor plan recognition from an image, without any server or AI service.
 *
 * Works on clean, axis-aligned plans (scans, exposés, screenshots):
 *  1. threshold to a dark/light mask (Otsu),
 *  2. estimate the wall stroke width and remove everything thinner (text, dimension lines, symbols),
 *  3. find straight vertical / horizontal wall bands and their centre lines,
 *  4. split the plan into a grid along those lines and merge cells that are not separated by a wall,
 *  5. cells reachable from outside are exterior; the rest form rooms,
 *  6. short gaps in walls become doors (inside) or windows (outer walls).
 */
import type { RecognizedPlan } from './types';

export interface Gray {
  width: number;
  height: number;
  /** 0 = black … 255 = white, row-major. */
  data: Uint8Array;
}

export interface ImageHints {
  /** Total area in m² — the most reliable way to get the scale. */
  area?: number;
}

function otsu(g: Gray): number {
  const hist = new Array(256).fill(0);
  for (const v of g.data) hist[v]++;
  const total = g.data.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      thr = t;
    }
  }
  return thr;
}

/** Binary min/max filter with a square window of size k (separable). */
function morph(src: Uint8Array, w: number, h: number, k: number, erode: boolean): Uint8Array {
  const r = Math.floor(k / 2);
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const want = erode ? 0 : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = erode ? 1 : 0;
      for (let dx = -r; dx <= r; dx++) {
        const xx = x + dx;
        const s = xx < 0 || xx >= w ? 0 : src[y * w + xx];
        if (s === want) {
          v = want;
          break;
        }
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = erode ? 1 : 0;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        const s = yy < 0 || yy >= h ? 0 : tmp[yy * w + x];
        if (s === want) {
          v = want;
          break;
        }
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

/**
 * Typical wall thicknesses from the run lengths of dark pixels.
 * Returns the dominant thickness and the thinnest one that still carries real weight
 * (interior walls are often half as thick as outer walls).
 */
function strokeWidths(m: Uint8Array, w: number, h: number): { main: number; thin: number } {
  const hist = new Array(81).fill(0);
  const add = (len: number) => {
    if (len >= 3 && len <= 40) hist[len] += len;
  };
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x <= w; x++) {
      if (x < w && m[y * w + x]) run++;
      else {
        add(run);
        run = 0;
      }
    }
  }
  for (let x = 0; x < w; x++) {
    let run = 0;
    for (let y = 0; y <= h; y++) {
      if (y < h && m[y * w + x]) run++;
      else {
        add(run);
        run = 0;
      }
    }
  }
  // Smooth over neighbouring lengths (anti-aliasing spreads a thickness over ±1 px).
  const sm = hist.map((_, i) => (hist[i - 1] ?? 0) + hist[i] + (hist[i + 1] ?? 0));
  let main = 0;
  for (let i = 3; i <= 40; i++) if (sm[i] > sm[main]) main = i;
  if (!main || !sm[main]) return { main: 0, thin: 0 };
  let thin = main;
  for (let i = 3; i < main; i++) {
    const peak = sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1];
    if (peak && sm[i] >= sm[main] * 0.2) {
      thin = i;
      break;
    }
  }
  return { main, thin };
}

interface Band {
  /** Centre line position (x for vertical, y for horizontal). */
  pos: number;
  from: number;
  to: number;
  thick: number;
}

/** Straight wall bands along one axis: connected pieces of long runs. */
function bands(m: Uint8Array, w: number, h: number, minLen: number, vertical: boolean): Band[] {
  // Mark pixels that belong to a long run in the chosen direction.
  const long = new Uint8Array(w * h);
  const outer = vertical ? w : h;
  const inner = vertical ? h : w;
  const idx = (o: number, i: number) => (vertical ? i * w + o : o * w + i);
  for (let o = 0; o < outer; o++) {
    let start = -1;
    for (let i = 0; i <= inner; i++) {
      const on = i < inner && m[idx(o, i)];
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        if (i - start >= minLen) for (let k = start; k < i; k++) long[idx(o, k)] = 1;
        start = -1;
      }
    }
  }
  // Connected components (4-neighbourhood) → bounding boxes.
  const seen = new Uint8Array(w * h);
  const out: Band[] = [];
  const stack: number[] = [];
  for (let p = 0; p < w * h; p++) {
    if (!long[p] || seen[p]) continue;
    let x0 = w;
    let y0 = h;
    let x1 = 0;
    let y1 = 0;
    let n = 0;
    stack.push(p);
    seen[p] = 1;
    while (stack.length) {
      const q = stack.pop()!;
      const x = q % w;
      const y = (q - x) / w;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const nb of [q - 1, q + 1, q - w, q + w]) {
        if (nb < 0 || nb >= w * h || seen[nb] || !long[nb]) continue;
        if ((nb === q - 1 && x === 0) || (nb === q + 1 && x === w - 1)) continue;
        seen[nb] = 1;
        stack.push(nb);
      }
    }
    const len = vertical ? y1 - y0 + 1 : x1 - x0 + 1;
    if (len < minLen || n < minLen) continue;
    out.push({
      pos: vertical ? (x0 + x1) / 2 : (y0 + y1) / 2,
      from: vertical ? y0 : x0,
      to: vertical ? y1 : x1,
      thick: Math.max(1, Math.round(n / len)),
    });
  }
  return out;
}

/** Merges bands that lie on (nearly) the same line. */
function lines(bs: Band[], tol: number): number[] {
  const sorted = [...bs].sort((a, b) => a.pos - b.pos);
  const groups: { sum: number; wsum: number; last: number }[] = [];
  for (const b of sorted) {
    const g = groups[groups.length - 1];
    const weight = b.to - b.from;
    if (g && b.pos - g.last <= tol) {
      g.sum += b.pos * weight;
      g.wsum += weight;
      g.last = b.pos;
    } else groups.push({ sum: b.pos * weight, wsum: weight, last: b.pos });
  }
  return groups.map((g) => g.sum / g.wsum);
}

export interface RawRecognition {
  rooms: { cells: number; areaPx: number; points: { x: number; y: number }[]; minSidePx: number }[];
  openings: { x: number; y: number; lengthPx: number; exterior: boolean }[];
  wallPx: number;
  debug?: { T: number; k: number; xs: number[]; ys: number[] };
}

/** Core algorithm on a grayscale image; pixel coordinates out. Exported for tests. */
export function recognizeGray(g: Gray): RawRecognition {
  const { width: w, height: h } = g;
  const thr = otsu(g);
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dark[i] = g.data[i] <= thr ? 1 : 0;

  const { main: T, thin } = strokeWidths(dark, w, h);
  if (T < 3) throw new Error('Im Bild wurden keine Wände gefunden. Funktioniert am besten mit klaren, geraden Grundrissen.');
  // Remove everything clearly thinner than the thinnest walls (text, dimension lines, symbols).
  const k = Math.max(2, Math.floor(thin * 0.6));
  const wall = morph(morph(dark, w, h, k, true), w, h, k, false);

  const minLen = Math.max(4 * T, Math.round(Math.min(w, h) * 0.04));
  const vb = bands(wall, w, h, minLen, true);
  const hb = bands(wall, w, h, minLen, false);
  const xs = lines(vb, T * 1.5);
  const ys = lines(hb, T * 1.5);
  if (xs.length < 2 || ys.length < 2) throw new Error('Es konnten keine geschlossenen Räume erkannt werden.');

  const nx = xs.length - 1;
  const ny = ys.length - 1;
  const at = (x: number, y: number) => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    return xi >= 0 && yi >= 0 && xi < w && yi < h && wall[yi * w + xi] === 1;
  };
  /**
   * Wall coverage along a whole grid line. Short gaps that have wall on both sides
   * (doors, windows) are bridged so they still separate rooms; they are kept as openings.
   */
  const half = Math.max(1, Math.round(T / 2));
  const maxGap = 12 * T;
  const lineInfo = (vertical: boolean, pos: number, a: number, b: number) => {
    const n = Math.max(1, Math.round(b - a));
    const cov = new Uint8Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const t = a + ((b - a) * i) / n;
      let hit = false;
      for (let d = -half; d <= half && !hit; d++) hit = vertical ? at(pos + d, t) : at(t, pos + d);
      cov[i] = hit ? 1 : 0;
    }
    const gaps: { from: number; to: number }[] = [];
    let i = 0;
    while (i <= n) {
      if (cov[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j <= n && !cov[j]) j++;
      const bounded = i > 0 && j <= n;
      if (bounded && j - i <= maxGap) {
        cov.fill(1, i, j);
        gaps.push({ from: a + ((b - a) * i) / n, to: a + ((b - a) * j) / n });
      }
      i = j;
    }
    // A crossing wall can split one door gap in two; join such pieces.
    for (let q = gaps.length - 1; q > 0; q--) {
      if (gaps[q].from - gaps[q - 1].to < 2 * T) {
        gaps[q - 1].to = gaps[q].to;
        gaps.splice(q, 1);
      }
    }
    const frac = (s: number, t: number) => {
      const i0 = Math.max(0, Math.round(((s - a) / (b - a)) * n));
      const i1 = Math.min(n, Math.round(((t - a) / (b - a)) * n));
      let c = 0;
      for (let k2 = i0; k2 <= i1; k2++) c += cov[k2];
      return c / Math.max(1, i1 - i0 + 1);
    };
    return { frac, gaps };
  };
  const vLines = xs.map((x) => lineInfo(true, x, ys[0], ys[ny]));
  const hLines = ys.map((y) => lineInfo(false, y, xs[0], xs[nx]));

  // Cell graph. Node id = j*nx + i; OUTSIDE = -1.
  const OUT = -1;
  const id = (i: number, j: number) => j * nx + i;
  type Edge = { a: number; b: number; wall: boolean; vertical: boolean; line: number; from: number; to: number };
  const edges: Edge[] = [];
  const SEP = 0.5;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const a = i > 0 ? id(i - 1, j) : OUT;
      const b = i < nx ? id(i, j) : OUT;
      edges.push({ a, b, wall: vLines[i].frac(ys[j], ys[j + 1]) >= SEP, vertical: true, line: i, from: ys[j], to: ys[j + 1] });
    }
  }
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j > 0 ? id(i, j - 1) : OUT;
      const b = j < ny ? id(i, j) : OUT;
      edges.push({ a, b, wall: hLines[j].frac(xs[i], xs[i + 1]) >= SEP, vertical: false, line: j, from: xs[i], to: xs[i + 1] });
    }
  }

  // Union-find over open edges.
  const parent = new Map<number, number>();
  const find = (x: number): number => {
    let r = x;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (c !== r) {
      const nxt = parent.get(c) ?? r;
      parent.set(c, r);
      c = nxt;
    }
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb)); // keeps OUTSIDE (-1) as root
  };
  for (let c = 0; c < nx * ny; c++) parent.set(c, c);
  parent.set(OUT, OUT);
  for (const e of edges) if (!e.wall) union(e.a, e.b);

  // Collect rooms.
  const comps = new Map<number, number[]>();
  for (let c = 0; c < nx * ny; c++) {
    const r = find(c);
    if (r === find(OUT)) continue;
    if (!comps.has(r)) comps.set(r, []);
    comps.get(r)!.push(c);
  }

  const rooms: RawRecognition['rooms'] = [];
  const roomOf = new Map<number, number>();
  for (const cells of comps.values()) {
    const set = new Set(cells);
    let area = 0;
    let minSide = Infinity;
    for (const c of cells) {
      const i = c % nx;
      const j = (c - i) / nx;
      area += (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
    }
    // Boundary tracing: directed edges, clockwise in a y-down system.
    const next = new Map<string, [number, number]>();
    const key = (i: number, j: number) => `${i},${j}`;
    const inSet = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && set.has(id(i, j));
    for (const c of cells) {
      const i = c % nx;
      const j = (c - i) / nx;
      if (!inSet(i, j - 1)) next.set(key(i, j), [i + 1, j]); // top
      if (!inSet(i + 1, j)) next.set(key(i + 1, j), [i + 1, j + 1]); // right
      if (!inSet(i, j + 1)) next.set(key(i + 1, j + 1), [i, j + 1]); // bottom
      if (!inSet(i - 1, j)) next.set(key(i, j + 1), [i, j]); // left
    }
    // Follow the loop starting at the top-left-most vertex (outer boundary).
    const starts = [...next.keys()].map((k) => k.split(',').map(Number) as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    if (!starts.length) continue;
    const loop: [number, number][] = [];
    let cur = starts[0];
    for (let guard = 0; guard < 4 * next.size + 4; guard++) {
      loop.push(cur);
      const n = next.get(key(cur[0], cur[1]));
      if (!n) break;
      cur = n;
      if (cur[0] === starts[0][0] && cur[1] === starts[0][1]) break;
    }
    const pts = loop.map(([i, j]) => ({ x: xs[i], y: ys[j] }));
    const simple = pts.filter((p, q) => {
      const a = pts[(q + pts.length - 1) % pts.length];
      const b = pts[(q + 1) % pts.length];
      return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) > 1e-6;
    });
    if (simple.length < 3) continue;
    const bx = simple.map((p) => p.x);
    const by = simple.map((p) => p.y);
    minSide = Math.min(Math.max(...bx) - Math.min(...bx), Math.max(...by) - Math.min(...by));
    const index = rooms.length;
    cells.forEach((c) => roomOf.set(c, index));
    rooms.push({ cells: cells.length, areaPx: area, points: simple, minSidePx: minSide });
  }

  // Openings: bridged gaps on walls that separate two different rooms (or a room and outside).
  const openings: RawRecognition['openings'] = [];
  const sideOf = (c: number) => (c === OUT ? -1 : (roomOf.get(c) ?? -1));
  const addGaps = (vertical: boolean, idx: number, pos: number, gaps: { from: number; to: number }[]) => {
    for (const g of gaps) {
      const len = g.to - g.from;
      if (len < 2 * T) continue;
      const mid = (g.from + g.to) / 2;
      const e = edges.find((x) => x.vertical === vertical && x.line === idx && mid >= x.from && mid <= x.to);
      if (!e || !e.wall) continue;
      const ra = sideOf(e.a);
      const rb = sideOf(e.b);
      if (ra === rb) continue;
      openings.push({ x: vertical ? pos : mid, y: vertical ? mid : pos, lengthPx: len, exterior: ra < 0 || rb < 0 });
    }
  };
  vLines.forEach((l, i) => addGaps(true, i, xs[i], l.gaps));
  hLines.forEach((l, j) => addGaps(false, j, ys[j], l.gaps));
  return { rooms, openings, wallPx: T, debug: { T, k, xs, ys } };
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** Turns pixel results into a plan in meters, picking the scale and guessing room names. */
export function toPlan(raw: RawRecognition, hints: ImageHints): RecognizedPlan {
  if (!raw.rooms.length) throw new Error('Es konnten keine geschlossenen Räume erkannt werden.');
  // Drop specks: rooms much smaller than the biggest one.
  const maxA = Math.max(...raw.rooms.map((r) => r.areaPx));
  const rooms = raw.rooms.filter((r) => r.areaPx > maxA * 0.02);
  const totalPx = rooms.reduce((s, r) => s + r.areaPx, 0);

  let scale: number;
  let how: string;
  const doors = raw.openings.filter((o) => !o.exterior).map((o) => o.lengthPx);
  if (hints.area && hints.area > 5) {
    scale = Math.sqrt(hints.area / totalPx);
    how = `Maßstab aus der Wohnfläche (${hints.area} m²)`;
  } else if (doors.length >= 2) {
    scale = 0.9 / median(doors);
    how = 'Maßstab aus der typischen Türbreite (0,90 m) geschätzt – für genaue Maße die Wohnfläche angeben';
  } else {
    scale = 0.2 / raw.wallPx;
    how = 'Maßstab aus der Wandstärke grob geschätzt – bitte die Wohnfläche angeben';
  }

  const minX = Math.min(...rooms.flatMap((r) => r.points.map((p) => p.x)));
  const minY = Math.min(...rooms.flatMap((r) => r.points.map((p) => p.y)));
  const m = (p: { x: number; y: number }) => ({ x: (p.x - minX) * scale, y: (p.y - minY) * scale });

  // Name guesses from size and shape.
  const byArea = rooms.map((r, i) => ({ i, a: r.areaPx * scale * scale, side: r.minSidePx * scale })).sort((a, b) => b.a - a.a);
  const names: string[] = new Array(rooms.length).fill('');
  let zimmer = 1;
  let bad = false;
  byArea.forEach(({ i, a, side }, rank) => {
    if (rank === 0 && a > 12) names[i] = 'Wohnzimmer';
    else if (side < 1.7 && a > 3) names[i] = 'Flur';
    else if (a < 3) names[i] = bad ? 'Abstellraum' : 'WC';
    else if (a < 7.5 && !bad) {
      names[i] = 'Badezimmer';
      bad = true;
    } else if (a < 7.5) names[i] = 'Küche';
    else names[i] = `Zimmer ${zimmer++}`;
  });

  const ext = raw.openings.filter((o) => o.exterior);
  return {
    rooms: rooms.map((r, i) => ({ name: names[i], points: r.points.map(m) })),
    doors: raw.openings.filter((o) => !o.exterior && o.lengthPx * scale >= 0.55 && o.lengthPx * scale <= 2.2).map((o) => ({ ...m(o), width: o.lengthPx * scale })),
    windows: ext.filter((o) => o.lengthPx * scale >= 0.4 && o.lengthPx * scale <= 4).map((o) => ({ ...m(o), width: o.lengthPx * scale })),
    notes: `${how}. Raumnamen sind geschätzt und lassen sich antippen und ändern.`,
  };
}

/** Loads an image file into a grayscale buffer (long edge ≤ 900 px). */
export async function fileToGray(file: File, maxSide = 900): Promise<Gray> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Das Bild konnte nicht gelesen werden.'));
      i.src = url;
    });
    const s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * s));
    const h = Math.max(1, Math.round(img.naturalHeight * s));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const data = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) data[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
    return { width: w, height: h, data };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function recognizePlanImage(file: File, hints: ImageHints): Promise<RecognizedPlan> {
  const g = await fileToGray(file);
  // Let the UI paint the busy state before the heavy work.
  await new Promise((r) => setTimeout(r, 30));
  return toPlan(recognizeGray(g), hints);
}
