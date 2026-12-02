import { describe, expect, it } from 'vitest';
import { recognizeGray, toPlan, type Gray } from '../planImage';

/** Draws a simple plan: 2 rooms side by side, a door between them, a window and some thin "text" lines. */
function drawPlan(): Gray {
  const w = 500;
  const h = 340;
  const data = new Uint8Array(w * h).fill(255);
  const rect = (x0: number, y0: number, x1: number, y1: number, v = 0) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * w + x] = v;
  };
  const T = 10;
  // Outer walls of a 420 × 260 px box at (40,40)
  rect(40, 40, 460, 40 + T);
  rect(40, 300 - T, 460, 300);
  rect(40, 40, 40 + T, 300);
  rect(460 - T, 40, 460, 300);
  // Interior wall at x = 270 with a door gap between y 150 and 200
  rect(265, 40, 265 + 8, 150);
  rect(265, 200, 265 + 8, 300);
  // Window gap in the top wall between x 100 and 170 (thin double line, as plans draw it)
  rect(100, 40, 170, 40 + T, 255);
  rect(100, 42, 170, 43);
  rect(100, 47, 170, 48);
  // Some thin clutter: a dimension line and "text"
  rect(60, 320, 440, 321);
  for (let i = 0; i < 6; i++) rect(100 + i * 12, 120, 102 + i * 12, 130);
  return { width: w, height: h, data };
}

describe('recognizeGray', () => {
  it('finds two rooms, the door between them and the window', () => {
    const raw = recognizeGray(drawPlan());
    expect(raw.rooms).toHaveLength(2);
    const doors = raw.openings.filter((o) => !o.exterior);
    const windows = raw.openings.filter((o) => o.exterior);
    expect(doors).toHaveLength(1);
    expect(doors[0].lengthPx).toBeGreaterThan(40);
    expect(windows).toHaveLength(1);
    expect(windows[0].x).toBeGreaterThan(100);
    expect(windows[0].x).toBeLessThan(170);
  });

  it('scales to the given total area and names the larger room', () => {
    const plan = toPlan(recognizeGray(drawPlan()), { area: 40 });
    const area = plan.rooms.reduce((s, r) => {
      let a = 0;
      r.points.forEach((p, i) => {
        const q = r.points[(i + 1) % r.points.length];
        a += p.x * q.y - q.x * p.y;
      });
      return s + Math.abs(a / 2);
    }, 0);
    expect(area).toBeCloseTo(40, 0);
    expect(plan.doors).toHaveLength(1);
    expect(plan.windows).toHaveLength(1);
    expect(plan.rooms.map((r) => r.name)).toContain('Wohnzimmer');
  });

  it('reports a clear error for an empty picture', () => {
    expect(() => recognizeGray({ width: 50, height: 50, data: new Uint8Array(2500).fill(255) })).toThrow();
  });
});
