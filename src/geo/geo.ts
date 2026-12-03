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

// ---------------------------------------------------------------- map tiles

export type GroundKind = 'map' | 'satellite';
export const TILE_ATTRIBUTION: Record<GroundKind, string> = {
  map: '© OpenStreetMap-Mitwirkende',
  satellite: 'Luftbild © Esri, Maxar, Earthstar Geographics',
};

function tileUrl(kind: GroundKind, z: number, x: number, y: number) {
  return kind === 'map'
    ? `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
    : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
}

export interface GroundImage {
  canvas: HTMLCanvasElement;
  /** Meters per pixel of the mosaic. */
  mpp: number;
  /** Pixel position of the site in the mosaic. */
  cx: number;
  cy: number;
  loaded: number;
}

/** Stitches (2r+1)² tiles around the site into one canvas. Missing tiles stay blank. */
export async function loadGround(site: { lat: number; lon: number }, kind: GroundKind, z = 18, r = 2): Promise<GroundImage> {
  const n = 2 ** z;
  const xf = ((site.lon + 180) / 360) * n;
  const latR = (site.lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(latR) + 1 / Math.cos(latR)) / Math.PI) / 2) * n;
  const tx = Math.floor(xf);
  const ty = Math.floor(yf);
  const size = 256;
  const span = 2 * r + 1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = span * size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = kind === 'map' ? '#ece6dc' : '#6f7a5e';
  g.fillRect(0, 0, canvas.width, canvas.height);
  let loaded = 0;
  const jobs: Promise<void>[] = [];
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      jobs.push(
        new Promise<void>((res) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            g.drawImage(img, (dx + r) * size, (dy + r) * size, size, size);
            loaded++;
            res();
          };
          img.onerror = () => res();
          img.src = tileUrl(kind, z, tx + dx, ty + dy);
        }),
      );
    }
  await Promise.all(jobs);
  const mpp = (156543.03392 * Math.cos(latR)) / n;
  return { canvas, mpp, cx: (xf - tx + r) * size, cy: (yf - ty + r) * size, loaded };
}

// ---------------------------------------------------------------- surrounding buildings

export interface Neighbor {
  /** Outline as east/north meters relative to the site. */
  en: { east: number; north: number }[];
  height: number;
}

const NB_CACHE = 'hs3d.neighbors.v1.';

/** Building outlines around the site from OpenStreetMap (cached per location). */
export async function loadNeighbors(site: { lat: number; lon: number }, radius = 160): Promise<Neighbor[]> {
  const key = `${NB_CACHE}${site.lat.toFixed(5)},${site.lon.toFixed(5)},${radius}`;
  try {
    const c = localStorage.getItem(key);
    if (c) return JSON.parse(c);
  } catch {
    /* ignore */
  }
  const q = `[out:json][timeout:25];way["building"](around:${radius},${site.lat},${site.lon});out geom tags;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(q)}`,
  });
  if (!r.ok) throw new Error(`Umgebungsdaten nicht verfügbar (${r.status}).`);
  const j = (await r.json()) as { elements: { geometry?: { lat: number; lon: number }[]; tags?: Record<string, string> }[] };
  const out: Neighbor[] = [];
  for (const el of j.elements ?? []) {
    const geom = el.geometry;
    if (!geom || geom.length < 4) continue;
    const t = el.tags ?? {};
    const levels = parseFloat(t['building:levels'] ?? '');
    const h = parseFloat((t.height ?? '').replace(',', '.'));
    const height = Number.isFinite(h) && h > 2 ? h : Number.isFinite(levels) ? levels * 3 + 1.5 : t.building === 'garage' || t.building === 'shed' ? 3 : 8;
    out.push({ en: geom.slice(0, -1).map((p) => latLonToEn(p.lat, p.lon, site)), height: Math.min(height, 120) });
  }
  try {
    localStorage.setItem(key, JSON.stringify(out));
  } catch {
    /* storage full: skip cache */
  }
  return out;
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
