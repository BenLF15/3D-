/**
 * Location services from free, open sources:
 *  - address search: OpenStreetMap Nominatim
 *  - map tiles: OpenStreetMap; aerial imagery: Esri World Imagery
 *  - surrounding buildings: OpenStreetMap via the Overpass API
 *  - sun position: computed locally (NOAA formulas)
 * Requests come from the user's browser only when location features are used.
 */
import type { Site, Vec2 } from '../model/types';

export interface GeoResult {
  label: string;
  lat: number;
  lon: number;
}

export async function searchAddress(q: string, signal?: AbortSignal): Promise<GeoResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=de&q=${encodeURIComponent(q)}`;
  const r = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`Adresssuche fehlgeschlagen (${r.status}).`);
  const list = (await r.json()) as { display_name: string; lat: string; lon: string }[];
  return list.map((x) => ({ label: x.display_name, lat: parseFloat(x.lat), lon: parseFloat(x.lon) }));
}

export async function reverseGeocode(lat: number, lon: number): Promise<string> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=de&lat=${lat}&lon=${lon}`);
    if (!r.ok) return '';
    const j = (await r.json()) as { display_name?: string };
    return j.display_name ?? '';
  } catch {
    return '';
  }
}

export function currentPosition(): Promise<{ lat: number; lon: number }> {
  return new Promise((res, rej) => {
    if (!('geolocation' in navigator)) return rej(new Error('Standortabfrage wird nicht unterstützt.'));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => rej(new Error(e.code === 1 ? 'Standortzugriff wurde verweigert.' : 'Standort konnte nicht ermittelt werden.')),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  });
}

export const googleMapsUrl = (s: { lat: number; lon: number }) => `https://www.google.com/maps/search/?api=1&query=${s.lat.toFixed(6)},${s.lon.toFixed(6)}`;
export const googleEarthUrl = (s: { lat: number; lon: number }) => `https://earth.google.com/web/@${s.lat.toFixed(6)},${s.lon.toFixed(6)},60a,250d,35y,0h,45t,0r`;
export const osmUrl = (s: { lat: number; lon: number }) => `https://www.openstreetmap.org/?mlat=${s.lat.toFixed(6)}&mlon=${s.lon.toFixed(6)}#map=19/${s.lat.toFixed(6)}/${s.lon.toFixed(6)}`;

// ---------------------------------------------------------------- local coordinates

const M_PER_DEG_LAT = 111_132;
const mPerDegLon = (lat: number) => 111_320 * Math.cos((lat * Math.PI) / 180);

/** Direction in plan coordinates (y down) that has the given compass bearing. `north` = bearing of the plan's "up". */
export function planDir(bearingDeg: number, north: number): Vec2 {
  const a = ((bearingDeg - north) * Math.PI) / 180;
  return { x: Math.sin(a), y: -Math.cos(a) };
}

/** East/north offsets in meters → plan coordinates around `origin`. */
export function enToPlan(east: number, northM: number, site: Pick<Site, 'north'>, origin: Vec2): Vec2 {
  const e = planDir(90, site.north);
  const n = planDir(0, site.north);
  return { x: origin.x + e.x * east + n.x * northM, y: origin.y + e.y * east + n.y * northM };
}

/** Plan coordinates → east/north offsets in meters. */
export function planToEn(p: Vec2, site: Pick<Site, 'north'>, origin: Vec2): { east: number; north: number } {
  const e = planDir(90, site.north);
  const n = planDir(0, site.north);
  const dx = p.x - origin.x;
  const dy = p.y - origin.y;
  return { east: dx * e.x + dy * e.y, north: dx * n.x + dy * n.y };
}

export function latLonToEn(lat: number, lon: number, site: { lat: number; lon: number }) {
  return { east: (lon - site.lon) * mPerDegLon(site.lat), north: (lat - site.lat) * M_PER_DEG_LAT };
}

export function enToLatLon(en: { east: number; north: number }, site: { lat: number; lon: number }) {
  return { lat: site.lat + en.north / M_PER_DEG_LAT, lon: site.lon + en.east / mPerDegLon(site.lat) };
}

// ---------------------------------------------------------------- sun

/** Sun azimuth (degrees clockwise from north) and elevation (degrees) for a moment and place. */
export function sunPosition(date: Date, lat: number, lon: number): { azimuth: number; elevation: number } {
  const rad = Math.PI / 180;
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * rad;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const eps = (23.439 - 0.0000004 * n) * rad;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24;
  const lst = (gmst * 15 + lon) * rad;
  const ha = lst - ra;
  const phi = lat * rad;
  const el = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha));
  return { azimuth: ((az / rad) % 360 + 360) % 360, elevation: el / rad };
}

// ---------------------------------------------------------------- surroundings (OpenStreetMap)

export type EN = { east: number; north: number };

export interface SurroundingBuilding {
  /** Outline as east/north meters relative to the site. */
  en: EN[];
  height: number;
  levels: number;
  roof: 'flat' | 'pitched';
  color?: string;
}

export interface SurroundingRoad {
  en: EN[];
  width: number;
  kind: 'road' | 'path';
}

export interface SurroundingArea {
  en: EN[];
  kind: 'green' | 'wood' | 'water' | 'paved';
}

export interface Surroundings {
  buildings: SurroundingBuilding[];
  roads: SurroundingRoad[];
  areas: SurroundingArea[];
  trees: EN[];
}

type OsmEl = { type: string; lat?: number; lon?: number; geometry?: { lat: number; lon: number }[]; tags?: Record<string, string> };

const ROAD_WIDTH: Record<string, number> = {
  motorway: 12,
  trunk: 11,
  primary: 10,
  secondary: 8.5,
  tertiary: 7.5,
  unclassified: 6,
  residential: 6,
  living_street: 5,
  service: 4,
  pedestrian: 6,
  track: 3,
  footway: 2.2,
  path: 1.8,
  cycleway: 2.2,
  steps: 2,
  bridleway: 2,
};
const PATHS = new Set(['footway', 'path', 'cycleway', 'steps', 'bridleway', 'pedestrian', 'track']);
const PITCHED_TYPES = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'bungalow', 'farm', 'farm_auxiliary', 'barn', 'cabin', 'church', 'chapel', 'shed', 'garage']);

/** Turns an Overpass response into local geometry. Pure, so it can be tested. */
export function parseSurroundings(json: { elements?: OsmEl[] }, site: { lat: number; lon: number }): Surroundings {
  const out: Surroundings = { buildings: [], roads: [], areas: [], trees: [] };
  const toEn = (g: { lat: number; lon: number }[]) => g.map((p) => latLonToEn(p.lat, p.lon, site));
  for (const el of json.elements ?? []) {
    const t = el.tags ?? {};
    if (el.type === 'node') {
      if (t.natural === 'tree' && el.lat !== undefined && el.lon !== undefined) out.trees.push(latLonToEn(el.lat, el.lon, site));
      continue;
    }
    const g = el.geometry;
    if (!g || g.length < 2) continue;
    const closed = g.length > 3 && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
    if (t.building && closed) {
      const levels = parseFloat(t['building:levels'] ?? '');
      const h = parseFloat((t.height ?? '').replace(',', '.'));
      const lv = Number.isFinite(levels) ? Math.max(1, levels) : t.building === 'garage' || t.building === 'shed' ? 1 : 3;
      const height = Number.isFinite(h) && h > 2 ? h : lv * 3 + 1;
      const shape = t['roof:shape'];
      const pitched = shape ? !['flat', 'skillion'].includes(shape) : PITCHED_TYPES.has(t.building) && lv <= 3;
      const colour = t['building:colour'];
      out.buildings.push({
        en: toEn(g.slice(0, -1)),
        height: Math.min(height, 150),
        levels: lv,
        roof: pitched ? 'pitched' : 'flat',
        color: colour && /^(#[0-9a-f]{3,6}|[a-z]+)$/i.test(colour) ? colour : undefined,
      });
      continue;
    }
    if (t.highway && ROAD_WIDTH[t.highway] && t.area !== 'yes' && t.tunnel !== 'yes') {
      const lanes = parseFloat(t.lanes ?? '');
      const w = Number.isFinite(lanes) && !PATHS.has(t.highway) ? Math.max(ROAD_WIDTH[t.highway], lanes * 3.2) : ROAD_WIDTH[t.highway];
      out.roads.push({ en: toEn(g), width: w, kind: PATHS.has(t.highway) ? 'path' : 'road' });
      continue;
    }
    if (!closed) continue;
    const green = /^(grass|meadow|park|recreation_ground|village_green|garden|allotments|cemetery|orchard|vineyard)$/;
    let kind: SurroundingArea['kind'] | null = null;
    if (t.natural === 'water' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.waterway === 'riverbank') kind = 'water';
    else if (t.natural === 'wood' || t.landuse === 'forest' || t.natural === 'scrub') kind = 'wood';
    else if (green.test(t.landuse ?? '') || green.test(t.leisure ?? '') || t.natural === 'grassland' || t.leisure === 'pitch' || t.leisure === 'playground') kind = 'green';
    else if ((t.highway && t.area === 'yes') || t.place === 'square' || t.amenity === 'parking') kind = 'paved';
    if (kind) out.areas.push({ en: toEn(g.slice(0, -1)), kind });
  }
  return out;
}

const SUR_CACHE = 'hs3d.surroundings.v3.';
const RADIUS = 260;

/** Public Overpass servers; they are often busy, so several are tried. */
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

interface CacheEntry {
  lat: number;
  lon: number;
  data: Surroundings;
}

const memCache: CacheEntry[] = [];

function shift(d: Surroundings, de: number, dn: number): Surroundings {
  if (!de && !dn) return d;
  const m = (p: EN) => ({ east: p.east - de, north: p.north - dn });
  return {
    buildings: d.buildings.map((b) => ({ ...b, en: b.en.map(m) })),
    roads: d.roads.map((r) => ({ ...r, en: r.en.map(m) })),
    areas: d.areas.map((a) => ({ ...a, en: a.en.map(m) })),
    trees: d.trees.map(m),
  };
}

/** A cached area that also covers this site (data are re-centred on it). */
function fromCache(site: { lat: number; lon: number }): Surroundings | null {
  const entries = [...memCache];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(SUR_CACHE)) entries.push(JSON.parse(localStorage.getItem(k)!));
    }
  } catch {
    /* ignore */
  }
  for (const e of entries) {
    const o = latLonToEn(site.lat, site.lon, e);
    if (Math.hypot(o.east, o.north) < 60) return shift(e.data, o.east, o.north);
  }
  return null;
}

function remember(site: { lat: number; lon: number }, data: Surroundings) {
  const e: CacheEntry = { lat: site.lat, lon: site.lon, data };
  memCache.unshift(e);
  memCache.length = Math.min(memCache.length, 4);
  try {
    // Keep only the most recent locations so the cache never crowds out the projects.
    const old: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith('hs3d.surroundings.')) old.push(k);
    }
    old.slice(0, Math.max(0, old.length - 2)).forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(`${SUR_CACHE}${Date.now()}`, JSON.stringify(e));
  } catch {
    /* storage full: memory cache only */
  }
}

async function askOverpass(url: string, query: string, signal: AbortSignal) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `data=${encodeURIComponent(query)}`, signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  if (!Array.isArray(j?.elements)) throw new Error('invalid');
  if (typeof j.remark === 'string' && /error|timed out/i.test(j.remark) && !j.elements.length) throw new Error(j.remark);
  return j;
}

/**
 * Buildings, streets, green areas and trees around the site from OpenStreetMap.
 * Several servers are asked one after another (staggered); the first answer wins.
 */
export async function loadSurroundings(site: { lat: number; lon: number }): Promise<Surroundings> {
  const cached = fromCache(site);
  if (cached) return cached;
  // Several parts of the app may ask at the same time (3D view and the automatic alignment).
  for (const f of inFlight) {
    const o = latLonToEn(site.lat, site.lon, f);
    if (Math.hypot(o.east, o.north) < 60) return shift(await f.promise, o.east, o.north);
  }
  const entry = { lat: site.lat, lon: site.lon, promise: fetchSurroundings(site) };
  inFlight.push(entry);
  try {
    return await entry.promise;
  } finally {
    inFlight.splice(inFlight.indexOf(entry), 1);
  }
}

const inFlight: { lat: number; lon: number; promise: Promise<Surroundings> }[] = [];

async function fetchSurroundings(site: { lat: number; lon: number }): Promise<Surroundings> {
  const a = `(around:${RADIUS},${site.lat.toFixed(6)},${site.lon.toFixed(6)})`;
  const q = `[out:json][timeout:25];(way["building"]${a};way["highway"]${a};way["landuse"]${a};way["leisure"]${a};way["natural"]${a};way["amenity"="parking"]${a};way["place"="square"]${a};node["natural"="tree"]${a};);out geom tags;`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 60_000);
  try {
    const json = await new Promise<{ elements: unknown[] }>((resolve, reject) => {
      let failed = 0;
      let started = 0;
      const start = () => {
        if (started >= OVERPASS.length || ctl.signal.aborted) return;
        const url = OVERPASS[started++];
        askOverpass(url, q, ctl.signal).then(resolve, () => {
          if (++failed === OVERPASS.length) reject(new Error('Umgebungsdaten nicht verfügbar.'));
          else start(); // this one failed: ask the next one right away
        });
      };
      start();
      // Slow server: ask the next one in parallel after a while.
      const stagger = setInterval(() => (started < OVERPASS.length ? start() : clearInterval(stagger)), 7000);
      ctl.signal.addEventListener('abort', () => {
        clearInterval(stagger);
        reject(new Error('Zeitüberschreitung beim Laden der Umgebung.'));
      });
    });
    const out = parseSurroundings(json as { elements?: OsmEl[] }, site);
    if (out.buildings.length || out.roads.length || out.areas.length) remember(site, out);
    return out;
  } finally {
    clearTimeout(timer);
    ctl.abort(); // cancel the requests still running
  }
}

/** Day of the year (1–366) → date in the given year at a local clock time (hours, may be fractional). */
export function dateFor(year: number, dayOfYear: number, hour: number): Date {
  const d = new Date(year, 0, 1, 0, 0, 0, 0);
  d.setDate(dayOfYear);
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
  return d;
}

export function dayOfYear(d: Date): number {
  const start = new Date(d.getFullYear(), 0, 1);
  return Math.floor((d.getTime() - start.getTime()) / 86400000) + 1;
}

/** Local sunrise and sunset (fractional hours) for a day, or null during polar day/night. */
export function sunTimes(year: number, day: number, lat: number, lon: number): { rise: number | null; set: number | null } {
  let rise: number | null = null;
  let set: number | null = null;
  let prev = sunPosition(dateFor(year, day, 0), lat, lon).elevation;
  for (let m = 5; m <= 24 * 60; m += 5) {
    const h = m / 60;
    const el = sunPosition(dateFor(year, day, h), lat, lon).elevation;
    // −0.833° accounts for refraction and the sun's radius.
    if (prev < -0.833 && el >= -0.833 && rise === null) rise = h;
    if (prev >= -0.833 && el < -0.833) set = h;
    prev = el;
  }
  return { rise, set };
}

/** Used for sun and sky when a project has no location yet (centre of Germany). */
export const DEFAULT_SITE = { lat: 51.16, lon: 10.45, label: 'Deutschland (Standard)', north: 0, ground: 'none' as const, neighbors: false };
