import { describe, expect, it } from 'vitest';
import { cleanQuery, editDistance, fromNominatim, fromPhoton, rank, similarity } from '../search';

describe('cleanQuery', () => {
  it.each([
    ['Hauptstrase 5 Berln', 'Hauptstraße 5 Berlin'],
    ['Hauptstr. 5, Berlin', 'Hauptstraße 5 Berlin'],
    ['Goethestrasse 12 Muenchen', 'Goethestraße 12 München'],
    ['Zeil 10 Frankfur am Mein', 'Zeil 10 Frankfurt am Main'],
    ['Bahnhofstr12 Kölln', 'Bahnhofstraße 12 Köln'],
    ['Marktpl. 1 Heidelbreg', 'Marktplatz 1 Heidelberg'],
  ])('%s → %s', (q, want) => expect(cleanQuery(q).replace(/,/g, '')).toBe(want));

  it('leaves correct and short names alone', () => {
    expect(cleanQuery('Römerberg 1 Frankfurt am Main')).toBe('Römerberg 1 Frankfurt am Main');
    expect(cleanQuery('Dorfweg 3 Born')).toBe('Dorfweg 3 Born');
    expect(cleanQuery('Elsterweg 2 Kiel')).toBe('Elsterweg 2 Kiel');
  });
});

describe('similarity', () => {
  it('tolerates typos, umlauts and swapped letters', () => {
    expect(editDistance('berlni', 'berlin')).toBe(1);
    expect(similarity('Kurfürstendam 20 Berlin', 'Kurfürstendamm 20, 10719 Berlin')).toBeGreaterThan(0.9);
    expect(similarity('Romerberg Frankfrt', 'Römerberg, Frankfurt am Main')).toBeGreaterThan(0.8);
    expect(similarity('Kurfürstendam 20 Berlin', 'Hauptstraße 3, Hamburg')).toBeLessThan(0.5);
  });
});

describe('result formatting and ranking', () => {
  const addr = fromPhoton({ geometry: { coordinates: [13.32, 52.5] }, properties: { street: 'Kurfürstendamm', housenumber: '20', postcode: '10719', city: 'Berlin', countrycode: 'DE', state: 'Berlin', osm_key: 'building' } });
  const street = fromPhoton({ geometry: { coordinates: [11.5, 48.1] }, properties: { name: 'Kurfürstenstraße', postcode: '80801', city: 'München', countrycode: 'DE', osm_key: 'highway', type: 'street' } });
  it('formats Photon hits', () => {
    expect(addr).toMatchObject({ title: 'Kurfürstendamm 20', kind: 'address' });
    expect(addr.detail).toContain('10719 Berlin');
    expect(street.kind).toBe('street');
  });
  it('formats Nominatim hits', () => {
    const n = fromNominatim({ display_name: 'Zeil 10, Innenstadt, Frankfurt am Main, Hessen, 60313, Deutschland', lat: '50.11', lon: '8.68', address: { road: 'Zeil', house_number: '10', postcode: '60313', city: 'Frankfurt am Main' } });
    expect(n).toMatchObject({ title: 'Zeil 10', detail: '60313 Frankfurt am Main', kind: 'address' });
  });
  it('puts the best match first and merges duplicates', () => {
    const dup = { ...addr, lat: addr.lat + 0.0001 };
    const r = rank('Kurfürstendam 20 Berlin', [[street, addr], [dup]]);
    expect(r[0].title).toBe('Kurfürstendamm 20');
    expect(r).toHaveLength(2);
  });
});
