import { describe, expect, it } from 'vitest';
import { enToPlan, latLonToEn, planDir, planToEn, sunPosition } from '../geo';

describe('sunPosition', () => {
  it('puts the sun due south and ~38° high at noon on the equinox in London', () => {
    const s = sunPosition(new Date(Date.UTC(2026, 2, 20, 12, 7)), 51.5, 0);
    expect(s.azimuth).toBeGreaterThan(175);
    expect(s.azimuth).toBeLessThan(185);
    expect(s.elevation).toBeGreaterThan(36);
    expect(s.elevation).toBeLessThan(41);
  });

  it('rises in the east in the morning and is below the horizon at night', () => {
    const morning = sunPosition(new Date(Date.UTC(2026, 5, 21, 5, 0)), 52.5, 13.4);
    expect(morning.azimuth).toBeGreaterThan(45);
    expect(morning.azimuth).toBeLessThan(110);
    const night = sunPosition(new Date(Date.UTC(2026, 11, 21, 23, 0)), 52.5, 13.4);
    expect(night.elevation).toBeLessThan(0);
  });
});

describe('plan orientation', () => {
  it('maps north to plan-up when north = 0 and to plan-left when up faces east', () => {
    expect(planDir(0, 0).y).toBeCloseTo(-1);
    const n = planDir(0, 90);
    expect(n.x).toBeCloseTo(-1);
    expect(n.y).toBeCloseTo(0);
  });

  it('round-trips between plan and east/north coordinates', () => {
    const site = { north: 37 };
    const o = { x: 4, y: 3 };
    const p = enToPlan(12, -5, site, o);
    const en = planToEn(p, site, o);
    expect(en.east).toBeCloseTo(12);
    expect(en.north).toBeCloseTo(-5);
  });

  it('converts small lat/lon offsets to meters', () => {
    const en = latLonToEn(52.0009, 13.0015, { lat: 52, lon: 13 });
    expect(en.north).toBeCloseTo(100, 0);
    expect(en.east).toBeCloseTo(102.8, 0);
  });
});

describe('sunTimes', () => {
  it('gives long days in June and short days in December in Berlin', async () => {
    const { sunTimes } = await import('../geo');
    const june = sunTimes(2026, 172, 52.52, 13.4);
    const dec = sunTimes(2026, 355, 52.52, 13.4);
    expect(june.set! - june.rise!).toBeGreaterThan(16);
    expect(dec.set! - dec.rise!).toBeLessThan(8);
  });
});
