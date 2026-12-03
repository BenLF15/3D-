/**
 * Typo-tolerant address search.
 *  - Photon (photon.komoot.io, OpenStreetMap data) tolerates typos and supports search-as-you-type.
 *  - Nominatim is asked in parallel with a cleaned-up query (abbreviations, misspelt city names).
 *  - Results of both are merged, de-duplicated and ranked by how well they match what was typed.
 */
import type { GeoResult } from './geo';

export interface SearchHit extends GeoResult {
  /** Short main line ("Musterstraße 3") and second line ("60311 Frankfurt am Main"). */
  title: string;
  detail: string;
  kind: 'address' | 'street' | 'place' | 'other';
}

export interface SearchOutcome {
  hits: SearchHit[];
  /** The query after spelling fixes, when that differs from the input ("Meintest du …"). */
  corrected: string | null;
  /** No exact hit: results are for the street or town only. */
  approximate: boolean;
}

// ---------------------------------------------------------------- text helpers

const fold = (s: string) =>
  s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Edit distance (Damerau: swapped neighbours count as one typo). */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[m][n];
}

/** 0–1: how well the words typed are found in a label (typos allowed). */
export function similarity(query: string, label: string): number {
  const qt = fold(query).split(' ').filter(Boolean);
  const lt = fold(label).split(' ').filter(Boolean);
  if (!qt.length || !lt.length) return 0;
  let sum = 0;
  for (const w of qt) {
    let best = 0;
    for (const l of lt) {
      if (/^\d/.test(w) || /^\d/.test(l)) {
        if (w === l) best = 1;
        continue;
      }
      // Prefixes count (typing in progress), otherwise relative edit distance.
      const s = l.startsWith(w) && w.length >= 3 ? 0.95 : 1 - editDistance(w, l) / Math.max(w.length, l.length);
      best = Math.max(best, s);
    }
    sum += best;
  }
  return sum / qt.length;
}

// Large towns in Germany, Austria and Switzerland: misspelt town names are fixed against this list.
const TOWNS = [
  'Berlin', 'Hamburg', 'München', 'Köln', 'Frankfurt am Main', 'Frankfurt', 'Stuttgart', 'Düsseldorf', 'Leipzig', 'Dortmund', 'Essen', 'Bremen', 'Dresden',
  'Hannover', 'Nürnberg', 'Duisburg', 'Bochum', 'Wuppertal', 'Bielefeld', 'Bonn', 'Münster', 'Mannheim', 'Karlsruhe', 'Augsburg', 'Wiesbaden',
  'Mönchengladbach', 'Gelsenkirchen', 'Aachen', 'Braunschweig', 'Kiel', 'Chemnitz', 'Halle', 'Magdeburg', 'Freiburg', 'Krefeld', 'Mainz', 'Lübeck',
  'Erfurt', 'Oberhausen', 'Rostock', 'Kassel', 'Hagen', 'Potsdam', 'Saarbrücken', 'Hamm', 'Ludwigshafen', 'Oldenburg', 'Mülheim', 'Osnabrück',
  'Leverkusen', 'Heidelberg', 'Darmstadt', 'Solingen', 'Regensburg', 'Herne', 'Paderborn', 'Neuss', 'Ingolstadt', 'Offenbach', 'Fürth', 'Würzburg',
  'Ulm', 'Heilbronn', 'Pforzheim', 'Wolfsburg', 'Göttingen', 'Bottrop', 'Reutlingen', 'Koblenz', 'Bremerhaven', 'Recklinghausen', 'Erlangen',
  'Bergisch Gladbach', 'Remscheid', 'Jena', 'Trier', 'Salzgitter', 'Moers', 'Siegen', 'Hildesheim', 'Cottbus', 'Gütersloh', 'Kaiserslautern',
  'Schwerin', 'Witten', 'Gera', 'Iserlohn', 'Zwickau', 'Düren', 'Esslingen', 'Ratingen', 'Hanau', 'Flensburg', 'Ludwigsburg', 'Tübingen', 'Konstanz',
  'Wien', 'Graz', 'Linz', 'Salzburg', 'Innsbruck', 'Zürich', 'Genf', 'Basel', 'Bern', 'Lausanne', 'Luzern', 'St. Gallen',
];

/** Fixes typical spellings: "Hauptstr.", "strasse", glued house numbers and misspelt town names. */
export function cleanQuery(q: string): string {
  let s = q.replace(/\s+/g, ' ').trim();
  // "Hauptstr12" → "Hauptstr 12"
  s = s.replace(/([a-zäöüß.])(\d+[a-z]?)\b/gi, '$1 $2');
  // Street suffixes: str. / str / strasse / strase / sraße / strße …
  s = s.replace(/(\p{L}+?)(str\.?|strasse|strase|srasse|sraße|strße|strabe|stasse|straß)(?=\s|,|$)/giu, (_, a: string) => `${a}straße`);
  s = s.replace(/\b(Str\.?|Strasse|Strase)(?=\s|,|$)/g, 'Straße');
  s = s.replace(/(\p{L}+?)pl\.(?=\s|,|$)/giu, (_, a: string) => `${a}platz`);
  // Town: compare the last one to four words with the list.
  const words = s.split(/[\s,]+/).filter(Boolean);
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
    const tail = words.slice(-n).join(' ');
    if (/\d/.test(tail) || tail.length < 4) continue;
    const f = fold(tail);
    let best: { town: string; d: number } | null = null;
    for (const t of TOWNS) {
      const d = editDistance(f, fold(t));
      if (d === 0) {
        // Already correct – only written differently ("Muenchen", "koeln")?
        best = tail === t ? null : { town: t, d: 0 };
        break;
      }
      // Short names (Kiel, Bonn, Born …) are too close to each other to be guessed.
      const allowed = f.length >= 8 ? 2 : f.length >= 5 ? 1 : 0;
      if (d <= allowed && (!best || d < best.d)) best = { town: t, d };
    }
    if (best) {
      s = [...words.slice(0, -n), best.town].join(' ');
      break;
    }
    if (TOWNS.some((t) => fold(t) === f)) break;
  }
  return s;
}

// ---------------------------------------------------------------- services

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    district?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    type?: string;
    osm_key?: string;
  };
}

export function fromPhoton(f: PhotonFeature): SearchHit {
  const p = f.properties;
  const [lon, lat] = f.geometry.coordinates;
  const street = p.street ? `${p.street}${p.housenumber ? ` ${p.housenumber}` : ''}` : '';
  const title = p.housenumber && p.street ? street : p.name || street || p.city || 'Ort';
  const town = [p.postcode, p.city && p.city !== title ? p.city : p.district].filter(Boolean).join(' ');
  const region = p.countrycode && p.countrycode !== 'DE' ? p.country : p.state;
  const detail = [title === street ? '' : street, town, region && region !== p.city && region !== title ? region : ''].filter(Boolean).join(', ');
  const kind: SearchHit['kind'] = p.housenumber ? 'address' : p.osm_key === 'highway' || p.type === 'street' ? 'street' : p.osm_key === 'place' || ['city', 'town', 'village', 'district', 'locality'].includes(p.type ?? '') ? 'place' : 'other';
  return { lat, lon, title, detail, kind, label: [title, detail].filter(Boolean).join(', ') };
}

interface NominatimItem {
  display_name: string;
  lat: string;
  lon: string;
  addresstype?: string;
  type?: string;
  address?: Record<string, string>;
}

export function fromNominatim(x: NominatimItem): SearchHit {
  const a = x.address ?? {};
  const road = a.road ?? a.pedestrian ?? a.footway ?? a.square;
  const town = a.city ?? a.town ?? a.village ?? a.municipality;
  const title = road ? `${road}${a.house_number ? ` ${a.house_number}` : ''}` : x.display_name.split(',')[0];
  let detail = [a.postcode, town !== title ? town : ''].filter(Boolean).join(' ') || x.display_name.split(',').slice(1, 3).join(',').trim();
  if (fold(detail) === fold(title)) detail = x.display_name.split(',').slice(1, 3).join(',').trim();
  const kind: SearchHit['kind'] = a.house_number ? 'address' : road ? 'street' : ['city', 'town', 'village', 'suburb'].includes(x.addresstype ?? '') ? 'place' : 'other';
  return { lat: parseFloat(x.lat), lon: parseFloat(x.lon), title, detail, kind, label: x.display_name };
}

/** Prefer results near this point (current location of the project, if any). */
export type Bias = { lat: number; lon: number } | null;

async function photon(q: string, bias: Bias, limit: number, signal?: AbortSignal): Promise<SearchHit[]> {
  const params = new URLSearchParams({ q, limit: String(limit), lang: 'de' });
  if (bias) {
    params.set('lat', bias.lat.toFixed(4));
    params.set('lon', bias.lon.toFixed(4));
  }
  const r = await fetch(`https://photon.komoot.io/api/?${params}`, { signal });
  if (!r.ok) throw new Error(`Photon ${r.status}`);
  const j = (await r.json()) as { features?: PhotonFeature[] };
  return (j.features ?? []).map(fromPhoton);
}

// Nominatim's usage policy: at most one request per second.
let lastNominatim = 0;

async function nominatim(q: string, signal?: AbortSignal): Promise<SearchHit[]> {
  const wait = lastNominatim + 1100 - Date.now();
  lastNominatim = Math.max(Date.now(), lastNominatim + 1100);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&accept-language=de&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Adresssuche fehlgeschlagen (${r.status}).`);
  return ((await r.json()) as NominatimItem[]).map(fromNominatim);
}

const settle = async <T,>(p: Promise<T[]>): Promise<T[] | null> => {
  try {
    return await p;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    return null;
  }
};

/** Merges hits closer than 30 m and sorts them by match quality, exact addresses first. */
export function rank(query: string | string[], lists: SearchHit[][], limit = 6): SearchHit[] {
  const queries = Array.isArray(query) ? query : [query];
  const all: { h: SearchHit; score: number; order: number }[] = [];
  const wantsNumber = queries.some((q) => /\d/.test(q));
  lists.forEach((list) =>
    list.forEach((h, i) => {
      const dup = all.find((x) => Math.abs(x.h.lat - h.lat) * 111_000 < 30 && Math.abs(x.h.lon - h.lon) * 70_000 < 30 && fold(x.h.title) === fold(h.title));
      const score = Math.max(...queries.map((q) => similarity(q, `${h.title} ${h.detail}`))) + (wantsNumber && h.kind === 'address' ? 0.15 : 0) - i * 0.01;
      if (dup) dup.score = Math.max(dup.score, score) + 0.05; // found by both: more trustworthy
      else all.push({ h, score, order: all.length });
    }),
  );
  return all
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map((x) => x.h);
}

/** Search-as-you-type suggestions (Photon only: Nominatim does not allow autocomplete use). */
export async function suggestAddress(q: string, bias: Bias, signal?: AbortSignal): Promise<SearchHit[]> {
  if (q.trim().length < 3) return [];
  const hits = (await settle(photon(q, bias, 7, signal))) ?? [];
  return rank(q, [hits], 6);
}

/** Full search: both services, spelling fixes and fallbacks so typos still find something. */
export async function searchAddressSmart(q: string, bias: Bias, signal?: AbortSignal): Promise<SearchOutcome> {
  const query = q.trim();
  const cleaned = cleanQuery(query);
  const changed = fold(cleaned) !== fold(query);
  const [p1, p2, n1] = await Promise.all([
    settle(photon(query, bias, 7, signal)),
    changed ? settle(photon(cleaned, bias, 5, signal)) : Promise.resolve([] as SearchHit[]),
    settle(nominatim(cleaned, signal)),
  ]);
  if (p1 === null && n1 === null) throw new Error('Adresssuche gerade nicht erreichbar. Bitte später erneut versuchen.');
  let hits = rank([query, cleaned], [p1 ?? [], p2 ?? [], n1 ?? []]);
  let approximate = false;
  if (!hits.length) {
    // Last resort: without the house number, then only the town.
    const noNumber = cleaned.replace(/\b\d+\s*[a-z]?\b/gi, ' ').replace(/\s+/g, ' ').trim();
    const words = noNumber.split(/[\s,]+/).filter(Boolean);
    // Drop words from the front: "Gibtsnichtweg Frankfurt am Main" → "Frankfurt am Main" → …
    const attempts = [noNumber, ...words.slice(1).map((_, i) => words.slice(i + 1).join(' '))].filter((a, i, all) => a && a !== cleaned && all.indexOf(a) === i).slice(0, 3);
    for (const attempt of attempts) {
      const r = (await settle(nominatim(attempt, signal))) ?? [];
      if (r.length) {
        hits = rank(attempt, [r]);
        approximate = true;
        break;
      }
    }
  }
  // Show "Meintest du …" when the best hit reads clearly different from what was typed.
  let corrected: string | null = changed ? cleaned : null;
  const top = hits[0];
  if (top && similarity(query, `${top.title} ${top.detail}`) < 0.97) corrected = [top.title, top.detail.replace(/^\d{4,5}\s/, '')].filter(Boolean).join(', ');
  return { hits, corrected: hits.length ? corrected : null, approximate };
}
