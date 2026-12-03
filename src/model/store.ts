import { create } from 'zustand';
import type { Floor, Project, Selection } from './types';
import { saveProject } from './storage';

export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'measure';
export type Mode = 'plan' | '3d' | 'walk';
export type SaveState = 'saved' | 'saving' | 'error';

interface EditorState {
  project: Project | null;
  /** Index of the storey being edited. */
  floorIndex: number;
  past: Project[];
  future: Project[];
  selection: Selection;
  tool: Tool;
  mode: Mode;
  saveState: SaveState;
  /** Short status message shown at the bottom of the screen. */
  toast: string | null;

  load(p: Project, keepView?: boolean): void;
  close(): void;
  /** Applies a change to the whole project as one undoable step. */
  apply(fn: (draft: Project) => void): void;
  /** Applies a change without creating an undo step (use after checkpoint() during drags). */
  mutate(fn: (draft: Project) => void): void;
  /** Like apply(), but hands over the active storey. */
  applyFloor(fn: (floor: Floor, project: Project) => void): void;
  mutateFloor(fn: (floor: Floor, project: Project) => void): void;
  checkpoint(): void;
  undo(): void;
  redo(): void;
  select(s: Selection): void;
  setTool(t: Tool): void;
  setMode(m: Mode): void;
  setFloor(i: number): void;
  showToast(msg: string): void;
  deleteSelection(): void;
}

const HISTORY_LIMIT = 120;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Called after every successful local save (used by device sync). */
export const afterSave: { current: ((p: Project) => void) | null } = { current: null };

/** The storey currently being edited. */
export function activeFloor(s: { project: Project | null; floorIndex: number }): Floor {
  const p = s.project!;
  return p.floors[Math.min(s.floorIndex, p.floors.length - 1)];
}

export const useFloor = () => useEditor((s) => activeFloor(s));

/** Writes a pending change immediately (e.g. before the page reloads for an update). */
export function flushSave() {
  clearTimeout(saveTimer);
  const p = useEditor.getState().project;
  if (p) saveProject(p);
}

export const useEditor = create<EditorState>((set, get) => {
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    set({ saveState: 'saving' });
    saveTimer = setTimeout(() => {
      const p = get().project;
      if (!p) return;
      const ok = saveProject(p);
      set({ saveState: ok ? 'saved' : 'error' });
      if (ok) afterSave.current?.(p);
    }, 400);
  };

  const change = (fn: (d: Project) => void) => {
    const p = get().project;
    if (!p) return;
    const draft = structuredClone(p);
    fn(draft);
    draft.updatedAt = Date.now();
    const floorIndex = Math.min(get().floorIndex, draft.floors.length - 1);
    set({ project: draft, floorIndex });
    scheduleSave();
  };

  const onFloor = (fn: (f: Floor, p: Project) => void) => (d: Project) => fn(d.floors[Math.min(get().floorIndex, d.floors.length - 1)], d);

  return {
    project: null,
    floorIndex: 0,
    past: [],
    future: [],
    selection: null,
    tool: 'select',
    mode: 'plan',
    saveState: 'saved',
    toast: null,

    load: (p, keepView = false) =>
      set(
        keepView
          ? { project: p, past: [], future: [], selection: null, floorIndex: Math.min(get().floorIndex, p.floors.length - 1) }
          : { project: p, past: [], future: [], selection: null, tool: 'select', mode: 'plan', saveState: 'saved', floorIndex: 0 },
      ),
    close: () => {
      const p = get().project;
      if (p) {
        clearTimeout(saveTimer);
        if (saveProject(p)) afterSave.current?.(p);
      }
      set({ project: null, past: [], future: [], selection: null });
    },
    checkpoint: () => {
      const p = get().project;
      if (!p) return;
      set({ past: [...get().past.slice(-HISTORY_LIMIT + 1), p], future: [] });
    },
    apply: (fn) => {
      get().checkpoint();
      change(fn);
    },
    mutate: (fn) => change(fn),
    applyFloor: (fn) => get().apply(onFloor(fn)),
    mutateFloor: (fn) => change(onFloor(fn)),
    undo: () => {
      const { past, project, future } = get();
      if (!past.length || !project) return;
      const prev = past[past.length - 1];
      set({ project: prev, past: past.slice(0, -1), future: [project, ...future], selection: null, floorIndex: Math.min(get().floorIndex, prev.floors.length - 1) });
      scheduleSave();
    },
    redo: () => {
      const { past, project, future } = get();
      if (!future.length || !project) return;
      const next = future[0];
      set({ project: next, future: future.slice(1), past: [...past, project], selection: null, floorIndex: Math.min(get().floorIndex, next.floors.length - 1) });
      scheduleSave();
    },
    select: (s) => set({ selection: s }),
    setTool: (t) => set({ tool: t, selection: t === 'select' ? get().selection : null }),
    setMode: (m) => set({ mode: m }),
    setFloor: (i) => {
      const p = get().project;
      if (!p) return;
      set({ floorIndex: Math.max(0, Math.min(p.floors.length - 1, i)), selection: null });
    },
    showToast: (msg) => {
      clearTimeout(toastTimer);
      set({ toast: msg });
      toastTimer = setTimeout(() => set({ toast: null }), 2800);
    },
    deleteSelection: () => {
      const s = get().selection;
      if (!s) return;
      get().applyFloor((d) => {
        if (s.kind === 'wall') {
          d.walls = d.walls.filter((w) => w.id !== s.id);
          d.openings = d.openings.filter((o) => o.wallId !== s.id);
        } else if (s.kind === 'room') d.rooms = d.rooms.filter((r) => r.id !== s.id);
        else if (s.kind === 'opening') d.openings = d.openings.filter((o) => o.id !== s.id);
        else d.furniture = d.furniture.filter((f) => f.id !== s.id);
      });
      set({ selection: null });
    },
  };
});
