import { create } from 'zustand';
import type { Project, Selection } from './types';
import { saveProject } from './storage';

export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'measure';
export type Mode = 'plan' | '3d' | 'walk';
export type SaveState = 'saved' | 'saving' | 'error';

interface EditorState {
  project: Project | null;
  past: Project[];
  future: Project[];
  selection: Selection;
  tool: Tool;
  mode: Mode;
  saveState: SaveState;
  /** Short status message shown at the bottom of the screen. */
  toast: string | null;

  load(p: Project): void;
  close(): void;
  /** Applies a change as one undoable step. */
  apply(fn: (draft: Project) => void): void;
  /** Applies a change without creating an undo step (use after checkpoint() during drags). */
  mutate(fn: (draft: Project) => void): void;
  checkpoint(): void;
  undo(): void;
  redo(): void;
  select(s: Selection): void;
  setTool(t: Tool): void;
  setMode(m: Mode): void;
  showToast(msg: string): void;
  deleteSelection(): void;
}

const HISTORY_LIMIT = 120;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useEditor = create<EditorState>((set, get) => {
  const scheduleSave = () => {
    clearTimeout(saveTimer);
    set({ saveState: 'saving' });
    saveTimer = setTimeout(() => {
      const p = get().project;
      if (!p) return;
      set({ saveState: saveProject(p) ? 'saved' : 'error' });
    }, 400);
  };

  const change = (fn: (d: Project) => void) => {
    const p = get().project;
    if (!p) return;
    const draft = structuredClone(p);
    fn(draft);
    draft.updatedAt = Date.now();
    set({ project: draft });
    scheduleSave();
  };

  return {
    project: null,
    past: [],
    future: [],
    selection: null,
    tool: 'select',
    mode: 'plan',
    saveState: 'saved',
    toast: null,

    load: (p) => set({ project: p, past: [], future: [], selection: null, tool: 'select', mode: 'plan', saveState: 'saved' }),
    close: () => {
      const p = get().project;
      if (p) {
        clearTimeout(saveTimer);
        saveProject(p);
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
    undo: () => {
      const { past, project, future } = get();
      if (!past.length || !project) return;
      set({ project: past[past.length - 1], past: past.slice(0, -1), future: [project, ...future], selection: null });
      scheduleSave();
    },
    redo: () => {
      const { past, project, future } = get();
      if (!future.length || !project) return;
      set({ project: future[0], future: future.slice(1), past: [...past, project], selection: null });
      scheduleSave();
    },
    select: (s) => set({ selection: s }),
    setTool: (t) => set({ tool: t, selection: t === 'select' ? get().selection : null }),
    setMode: (m) => set({ mode: m }),
    showToast: (msg) => {
      clearTimeout(toastTimer);
      set({ toast: msg });
      toastTimer = setTimeout(() => set({ toast: null }), 2600);
    },
    deleteSelection: () => {
      const s = get().selection;
      if (!s) return;
      get().apply((d) => {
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
