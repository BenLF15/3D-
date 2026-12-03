import { describe, expect, it } from 'vitest';
import { normalizeProject } from '../storage';
import { sampleProject } from '../sample';

describe('site upgrade', () => {
  it('switches locations from before the 3D surroundings to 3D once', () => {
    const old = { ...sampleProject(), site: { lat: 50.11, lon: 8.68, label: 'Frankfurt', north: 0, ground: 'satellite', neighbors: false } };
    const p = normalizeProject(JSON.parse(JSON.stringify(old)));
    expect(p.site).toMatchObject({ ground: '3d', neighbors: true, v: 2 });
  });
  it('keeps a choice made in the current version', () => {
    const cur = { ...sampleProject(), site: { lat: 50.11, lon: 8.68, label: 'F', north: 0, ground: 'none', neighbors: false, v: 2 } };
    expect(normalizeProject(JSON.parse(JSON.stringify(cur))).site).toMatchObject({ ground: 'none', neighbors: false });
  });
  it('turns the removed map and aerial ground into 3D', () => {
    const cur = { ...sampleProject(), site: { lat: 50.11, lon: 8.68, label: 'F', north: 0, ground: 'satellite', neighbors: false, v: 3 } };
    expect(normalizeProject(JSON.parse(JSON.stringify(cur))).site).toMatchObject({ ground: '3d', neighbors: false });
  });
});
