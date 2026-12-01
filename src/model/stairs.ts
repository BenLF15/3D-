import type { Floor } from './types';

/** If `pos` (plan coordinates) stands on a staircase of this storey: progress up the flight (0–1) and total rise. */
export function stairsAt(f: Floor, x: number, y: number) {
  for (const s of f.furniture) {
    if (s.type !== 'stairs') continue;
    const r = (s.rotation * Math.PI) / 180;
    const c = Math.cos(r);
    const sn = Math.sin(r);
    const dx = x - s.x;
    const dy = y - s.y;
    const lx = dx * c + dy * sn;
    const ly = -dx * sn + dy * c;
    if (Math.abs(lx) <= s.w / 2 && Math.abs(ly) <= s.d / 2) return { u: Math.max(0, Math.min(1, (s.d / 2 - ly) / s.d)), rise: s.h };
  }
  return null;
}
