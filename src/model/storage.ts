import type { Project } from './types';
import { sampleProject } from './sample';

const INDEX_KEY = 'hs3d.index.v1';
const PROJECT_KEY = (id: string) => `hs3d.project.v1.${id}`;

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

export function loadAll(): Project[] {
  let ids = readIndex();
  if (ids == null) {
    // First visit: seed the sample apartment.
    const s = sampleProject();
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

export function deleteProject(id: string) {
  memory.delete(id);
  safeRemove(PROJECT_KEY(id));
  writeIndex((readIndex() ?? []).filter((x) => x !== id));
}

/** Validates and fills in defaults for imported or stored project data. */
export function normalizeProject(raw: unknown): Project {
  if (!raw || typeof raw !== 'object') throw new Error('Keine gültige Projektdatei.');
  const r = raw as Partial<Project>;
  if (!Array.isArray(r.walls) || !Array.isArray(r.rooms)) throw new Error('Die Datei enthält keine Wände oder Räume.');
  const now = Date.now();
  return {
    id: typeof r.id === 'string' ? r.id : `p${now.toString(36)}`,
    name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Importiertes Projekt',
    createdAt: r.createdAt ?? now,
    updatedAt: r.updatedAt ?? now,
    settings: { wallHeight: 2.6, wallThickness: 0.12, grid: 0.25, showDimensions: true, ...(r.settings ?? {}) },
    walls: r.walls,
    openings: Array.isArray(r.openings) ? r.openings : [],
    rooms: r.rooms,
    furniture: Array.isArray(r.furniture) ? r.furniture : [],
    underlay: r.underlay,
  };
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
