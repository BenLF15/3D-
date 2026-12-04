import { deleteProject, loadAll, normalizeProject, readTombstones, saveProject, storageEvents, writeTombstones } from '../model/storage';
import type { Project } from '../model/types';

/**
 * Device sync through one secret GitHub Gist that holds every project as a JSON file.
 * Per project the newer `updatedAt` wins; deletions travel as tombstones in the index file.
 */

const CFG_KEY = 'hsx.sync.v1';
const DESCRIPTION = 'HomeStudio X – Projekte (automatisch synchronisiert)';
const INDEX_FILE = 'homestudio-x-index.json';
const fileName = (id: string) => `project-${id}.json`;
const API = 'https://api.github.com';

export interface SyncConfig {
  token: string;
  gistId?: string;
  lastSync?: number;
  login?: string;
}

export type SyncStatus = { state: 'off' } | { state: 'idle'; lastSync?: number } | { state: 'syncing' } | { state: 'error'; message: string };

export function getSyncConfig(): SyncConfig | null {
  try {
    const v = JSON.parse(localStorage.getItem(CFG_KEY) ?? 'null');
    return v && typeof v.token === 'string' && v.token ? v : null;
  } catch {
    return null;
  }
}

function setSyncConfig(c: SyncConfig | null) {
  try {
    if (c) localStorage.setItem(CFG_KEY, JSON.stringify(c));
    else localStorage.removeItem(CFG_KEY);
  } catch {
    /* ignore */
  }
}

let status: SyncStatus = getSyncConfig() ? { state: 'idle', lastSync: getSyncConfig()?.lastSync } : { state: 'off' };
const listeners = new Set<() => void>();
export const getSyncStatus = () => status;
export function subscribeSync(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
function setStatus(s: SyncStatus) {
  status = s;
  listeners.forEach((l) => l());
}

interface GistFile {
  filename: string;
  content?: string;
  truncated?: boolean;
  raw_url?: string;
}
interface Gist {
  id: string;
  description: string | null;
  files: Record<string, GistFile>;
}

async function gh<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(API + path, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (res.status === 401) throw new Error('Der GitHub-Token ist ungültig oder abgelaufen.');
  if (res.status === 403 || res.status === 404) throw new Error('Der GitHub-Token hat keine Berechtigung für Gists („gist“).');
  if (!res.ok) throw new Error(`GitHub-Fehler ${res.status}`);
  return res.json() as Promise<T>;
}

async function fileContent(f: GistFile): Promise<string> {
  if (!f.truncated && typeof f.content === 'string') return f.content;
  if (!f.raw_url) return '';
  const r = await fetch(f.raw_url);
  if (!r.ok) throw new Error(`Datei ${f.filename} konnte nicht geladen werden.`);
  return r.text();
}

/** Checks the token and finds (or creates) the sync gist. */
export async function connectSync(token: string): Promise<SyncConfig> {
  const user = await gh<{ login: string }>(token, '/user');
  const gists = await gh<Gist[]>(token, '/gists?per_page=100');
  let gist = gists.find((g) => g.description === DESCRIPTION);
  if (!gist) {
    gist = await gh<Gist>(token, '/gists', {
      method: 'POST',
      body: JSON.stringify({
        description: DESCRIPTION,
        public: false,
        files: { [INDEX_FILE]: { content: JSON.stringify({ version: 1, deleted: {} }, null, 2) } },
      }),
    });
  }
  const cfg: SyncConfig = { token, gistId: gist.id, login: user.login };
  setSyncConfig(cfg);
  setStatus({ state: 'idle' });
  return cfg;
}

export function disconnectSync() {
  setSyncConfig(null);
  setStatus({ state: 'off' });
}

let running: Promise<SyncResult> | null = null;
let again = false;

export interface SyncResult {
  pulled: string[];
  pushed: number;
  removed: string[];
}

/** Two-way sync. Safe to call often: concurrent calls are coalesced. */
export function syncNow(): Promise<SyncResult> {
  if (running) {
    again = true;
    return running;
  }
  running = doSync().finally(() => {
    running = null;
    if (again) {
      again = false;
      void syncNow();
    }
  });
  return running;
}

async function doSync(): Promise<SyncResult> {
  const cfg = getSyncConfig();
  if (!cfg?.gistId) return { pulled: [], pushed: 0, removed: [] };
  setStatus({ state: 'syncing' });
  try {
    const gist = await gh<Gist>(cfg.token, `/gists/${cfg.gistId}`);
    const indexRaw = gist.files[INDEX_FILE] ? await fileContent(gist.files[INDEX_FILE]) : '';
    let remoteDeleted: Record<string, number> = {};
    try {
      remoteDeleted = JSON.parse(indexRaw || '{}').deleted ?? {};
    } catch {
      /* corrupt index: start over */
    }

    // Merge tombstones (keep the latest deletion time per id).
    const deleted = { ...remoteDeleted };
    for (const [id, t] of Object.entries(readTombstones())) deleted[id] = Math.max(deleted[id] ?? 0, t);

    const remote = new Map<string, Project>();
    for (const f of Object.values(gist.files)) {
      if (!f.filename.startsWith('project-')) continue;
      try {
        const p = normalizeProject(JSON.parse(await fileContent(f)));
        remote.set(p.id, p);
      } catch {
        /* skip unreadable file */
      }
    }

    const local = new Map(loadAll().map((p) => [p.id, p]));
    const pulled: string[] = [];
    const removed: string[] = [];

    // Apply deletions that are newer than the last change on this device.
    for (const [id, t] of Object.entries(deleted)) {
      const l = local.get(id);
      if (l && l.updatedAt <= t) {
        deleteProject(id, false);
        local.delete(id);
        removed.push(id);
      }
    }
    // Pull newer remote projects.
    for (const [id, r] of remote) {
      if (deleted[id] && deleted[id] >= r.updatedAt) continue;
      const l = local.get(id);
      if (!l || r.updatedAt > l.updatedAt) {
        saveProject(r);
        local.set(id, r);
        pulled.push(id);
      }
    }
    // Push newer local projects and remove deleted ones from the gist.
    const files: Record<string, { content: string } | null> = {};
    for (const [id, l] of local) {
      const r = remote.get(id);
      if (!r || l.updatedAt > r.updatedAt) files[fileName(id)] = { content: JSON.stringify(l) };
      if (deleted[id] && deleted[id] < l.updatedAt) delete deleted[id]; // edited after deletion elsewhere: keep it
    }
    for (const id of remote.keys()) if (!local.has(id)) files[fileName(id)] = null;
    const pushed = Object.values(files).filter(Boolean).length;
    const indexChanged = JSON.stringify(deleted) !== JSON.stringify(remoteDeleted);
    if (Object.keys(files).length || indexChanged) {
      files[INDEX_FILE] = { content: JSON.stringify({ version: 1, deleted }, null, 2) };
      await gh(cfg.token, `/gists/${cfg.gistId}`, { method: 'PATCH', body: JSON.stringify({ files }) });
    }
    writeTombstones(deleted);
    const now = Date.now();
    setSyncConfig({ ...cfg, lastSync: now });
    setStatus({ state: 'idle', lastSync: now });
    if (pulled.length || removed.length) storageEvents.dispatchEvent(new CustomEvent('changed', { detail: { pulled, removed } }));
    return { pulled, pushed, removed };
  } catch (e) {
    setStatus({ state: 'error', message: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

let debounce: ReturnType<typeof setTimeout> | undefined;
/** Schedules a sync shortly after local changes (no-op when sync is off). */
export function scheduleSync(delay = 4000) {
  if (!getSyncConfig()) return;
  clearTimeout(debounce);
  debounce = setTimeout(() => void syncNow().catch(() => {}), delay);
}
