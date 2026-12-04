import type { Floor, Project, Site } from './types';
import { sampleProject } from './sample';

const INDEX_KEY = 'hsx.index.v1';
const PROJECT_KEY = (id: string) => `hsx.project.v1.${id}`;

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
}

function safeGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

function safeSet(k: string, v: string): boolean {
  try {
    localStorage.setItem(k, v);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(k: string) {
  try {
    localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

function readIndex(): string[] | null {
  const raw = safeGet(INDEX_KEY);
  if (raw == null) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const writeIndex = (ids: string[]) => safeSet(INDEX_KEY, JSON.stringify(ids));

/** In-memory fallback for browsers where storage is unavailable. */
const memory = new Map<string, Project>();

/**
 * HomeStudio X keeps its own projects. On its very first start it takes over a copy of the
 * projects from the regular HomeStudio app on the same device (that app is left untouched).
 */
function importFromHomeStudio(): string[] | null {
  const raw = safeGet('hs3d.index.v1');
  if (!raw) return null;
  try {
    const ids = (JSON.parse(raw) as unknown[]).filter((x): x is string => typeof x === 'string');
    const copied = ids.filter((id) => {
      const p = safeGet(`hs3d.project.v1.${id}`);
      return p != null && safeSet(PROJECT_KEY(id), p);
    });
    if (!copied.length) return null;
    writeIndex(copied);
    return copied;
  } catch {
    return null;
  }
}

export function loadAll(): Project[] {
  let ids = readIndex() ?? importFromHomeStudio();
  if (ids == null) {
    // First visit: seed the sample apartment.
    // A fixed id lets synced devices treat their first-visit samples as the same project.
    const s = { ...sampleProject(), id: 'beispielwohnung', createdAt: 0, updatedAt: 1 };
    saveProject(s);
    ids = [s.id];
  }
  const list: Project[] = [];
  for (const id of ids) {
    const p = loadProject(id);
    if (p) list.push(p);
  }
  for (const p of memory.values()) if (!list.some((q) => q.id === p.id)) list.push(p);
  return list;
}

export function loadProject(id: string): Project | null {
  const raw = safeGet(PROJECT_KEY(id));
  if (raw) {
    try {
      return normalizeProject(JSON.parse(raw));
    } catch {
      return null;
    }
  }
  return memory.get(id) ?? null;
}

/** Returns false if the project could not be persisted (e.g. quota exceeded). */
export function saveProject(p: Project): boolean {
  memory.set(p.id, p);
  const ok = safeSet(PROJECT_KEY(p.id), JSON.stringify(p));
  const ids = readIndex() ?? [];
  if (!ids.includes(p.id)) writeIndex([p.id, ...ids]);
  return ok;
}

const TOMBSTONES_KEY = 'hsx.deleted.v1';

/** Deleted project ids with deletion time, so sync can remove them on other devices too. */
export function readTombstones(): Record<string, number> {
  try {
    const v = JSON.parse(safeGet(TOMBSTONES_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export function writeTombstones(t: Record<string, number>) {
  safeSet(TOMBSTONES_KEY, JSON.stringify(t));
}

export function deleteProject(id: string, record = true) {
  memory.delete(id);
  safeRemove(PROJECT_KEY(id));
  writeIndex((readIndex() ?? []).filter((x) => x !== id));
  if (record) writeTombstones({ ...readTombstones(), [id]: Date.now() });
}

/** Listeners notified whenever projects change outside the editor (e.g. after a sync). */
export const storageEvents = new EventTarget();

function normalizeFloor(raw: Partial<Floor> & Record<string, unknown>, i: number, defaultHeight: number): Floor {
  if (!Array.isArray(raw.walls) || !Array.isArray(raw.rooms)) throw new Error('Die Datei enthält keine Wände oder Räume.');
  const f: Floor = {
    id: typeof raw.id === 'string' ? raw.id : `fl${i}${Date.now().toString(36)}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : i === 0 ? 'Erdgeschoss' : `${i}. Obergeschoss`,
    height: typeof raw.height === 'number' && raw.height > 1 ? raw.height : defaultHeight,
    walls: raw.walls,
    openings: Array.isArray(raw.openings) ? raw.openings : [],
    rooms: raw.rooms,
    furniture: Array.isArray(raw.furniture) ? raw.furniture : [],
  };
  if (raw.underlay) f.underlay = raw.underlay;
  return f;
}

/** Validates and fills in defaults for imported or stored project data (also upgrades single-floor files). */
export function normalizeProject(raw: unknown): Project {
  if (!raw || typeof raw !== 'object') throw new Error('Keine gültige Projektdatei.');
  const r = raw as Partial<Project> & Record<string, unknown>;
  const now = Date.now();
  const settings = { wallHeight: 2.6, wallThickness: 0.12, grid: 0.25, showDimensions: true, plotMargin: 10, plotFence: true, ...(r.settings ?? {}) };
  let floors: Floor[];
  if (Array.isArray(r.floors) && r.floors.length) {
    floors = r.floors.map((f, i) => normalizeFloor(f as Floor & Record<string, unknown>, i, settings.wallHeight));
  } else {
    // Version 1 files kept walls/rooms at the top level.
    floors = [normalizeFloor({ ...(r as Record<string, unknown>), id: undefined, name: 'Erdgeschoss', height: undefined }, 0, settings.wallHeight)];
  }
  return {
    id: typeof r.id === 'string' ? r.id : `p${now.toString(36)}`,
    name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Importiertes Projekt',
    createdAt: r.createdAt ?? now,
    updatedAt: r.updatedAt ?? now,
    settings,
    floors,
    ...(validSite(r.site) ? { site: upgradeSite({ ...SITE_DEFAULTS, ...(r.site as Partial<Site>), lat: r.site.lat, lon: r.site.lon }) } : {}),
  };
}

const SITE_DEFAULTS = { label: '', north: 0, ground: '3d' as const, neighbors: true };

/** Locations set before the 3D surroundings existed only had map/aerial ground: switch them to 3D once. */
function upgradeSite(s: Site): Site {
  if ((s.v ?? 1) < 2) return { ...s, ground: '3d', neighbors: true, v: 2 };
  // Map and aerial ground no longer exist.
  return s.ground === '3d' || s.ground === 'none' ? s : { ...s, ground: '3d' };
}

function validSite(s: unknown): s is NonNullable<Project['site']> {
  if (!s || typeof s !== 'object') return false;
  const v = s as Record<string, unknown>;
  return typeof v.lat === 'number' && typeof v.lon === 'number' && Math.abs(v.lat) <= 90 && Math.abs(v.lon) <= 180;
}

export function downloadFile(name: string, data: Blob) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportJSON(p: Project) {
  const safe = p.name.replace(/[^\p{L}\p{N}\-_ ]/gu, '').trim().replace(/\s+/g, '-') || 'projekt';
  downloadFile(`${safe}.homestudio.json`, new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }));
}
