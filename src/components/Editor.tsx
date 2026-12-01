import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { formatArea, projectArea, projectRoomCount, uid } from '../model/geometry';
import { loadProject, exportJSON, downloadFile, storageEvents } from '../model/storage';
import { activeFloor, useEditor, type Mode, type Tool } from '../model/store';
import { navigate } from '../router';
import { useTheme } from '../theme';
import { FloorBar } from './FloorBar';
import { Icon } from './Icon';
import { Inspector } from './Inspector';
import { AiPanel } from './AiPanel';
import { openSettings } from './Settings';
import { Library } from './Library';
import { PlanView } from './PlanView';
import { Viewer3D, viewerApi } from './Viewer3D';

const MOBILE_MQ = '(max-width: 860px)';
function useIsMobile() {
  return useSyncExternalStore(
    (cb) => {
      const mq = matchMedia(MOBILE_MQ);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => matchMedia(MOBILE_MQ).matches,
  );
}

const TOOLS: { id: Tool; label: string; icon: string; key: string; mobile: boolean }[] = [
  { id: 'select', label: 'Auswahl', icon: 'select', key: 'V', mobile: true },
  { id: 'room', label: 'Raum', icon: 'room', key: 'R', mobile: true },
  { id: 'wall', label: 'Wand', icon: 'wall', key: 'W', mobile: true },
  { id: 'door', label: 'Tür', icon: 'door', key: 'T', mobile: true },
  { id: 'window', label: 'Fenster', icon: 'window', key: 'F', mobile: true },
  { id: 'measure', label: 'Messen', icon: 'measure', key: 'M', mobile: false },
];

type Sheet = 'closed' | 'peek' | 'full';
type Tab = 'props' | 'lib' | 'ai';

function ModeSwitch() {
  const mode = useEditor((s) => s.mode);
  const setMode = useEditor((s) => s.setMode);
  const items: [Mode, string, string][] = [
    ['plan', 'Plan', 'pencil'],
    ['3d', '3D', 'cube'],
    ['walk', 'Begehen', 'walk'],
  ];
  return (
    <div className="segmented" role="group" aria-label="Ansicht">
      {items.map(([m, l, ic]) => (
        <button key={m} aria-pressed={mode === m} onClick={() => setMode(m)}>
          <Icon name={ic} size={15} />
          {l}
        </button>
      ))}
    </div>
  );
}

export function Editor({ id }: { id: string }) {
  const project = useEditor((s) => s.project);
  const mode = useEditor((s) => s.mode);
  const tool = useEditor((s) => s.tool);
  const selection = useEditor((s) => s.selection);
  const saveState = useEditor((s) => s.saveState);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const toast = useEditor((s) => s.toast);
  const { load, close, undo, redo, setTool, setMode, select, applyFloor, deleteSelection, mutate, checkpoint, showToast } = useEditor.getState();
  const isMobile = useIsMobile();
  const [missing, setMissing] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [sheet, setSheet] = useState<Sheet>('closed');
  const [tab, setTab] = useState<Tab>('props');
  const [menuOpen, setMenuOpen] = useState(false);
  const { dark, setTheme } = useTheme();
  const menuRef = useRef<HTMLDivElement>(null);
  /** Set after placing furniture on a phone, so the new piece stays visible instead of reopening the sheet. */
  const skipAutoOpen = useRef(false);

  useEffect(() => {
    const p = loadProject(id);
    if (p) load(p);
    else setMissing(true);
    try {
      if (sessionStorage.getItem('hs3d.openAi') === id) {
        sessionStorage.removeItem('hs3d.openAi');
        setTab('ai');
        setSheet('full');
      }
    } catch {
      /* ignore */
    }
    return () => close();
  }, [id, load, close]);

  // A newer version arrived from another device: show it.
  useEffect(() => {
    const on = (e: Event) => {
      const { pulled, removed } = (e as CustomEvent<{ pulled: string[]; removed: string[] }>).detail;
      if (removed.includes(id)) {
        showToast('Dieses Projekt wurde auf einem anderen Gerät gelöscht');
        return;
      }
      if (!pulled.includes(id)) return;
      const p = loadProject(id);
      if (p && p.updatedAt > (useEditor.getState().project?.updatedAt ?? 0)) {
        load(p, true);
        showToast('Neuere Version von einem anderen Gerät geladen');
      }
    };
    storageEvents.addEventListener('changed', on);
    return () => storageEvents.removeEventListener('changed', on);
  }, [id, load, showToast]);

  // On phones, selecting something opens the properties sheet.
  useEffect(() => {
    if (!isMobile) return;
    if (skipAutoOpen.current) {
      skipAutoOpen.current = false;
      return;
    }
    if (selection) {
      setTab('props');
      setSheet((s) => (s === 'closed' ? 'peek' : s));
    }
  }, [selection, isMobile]);

  useEffect(() => {
    if (mode === 'walk') setSheet('closed');
  }, [mode]);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [menuOpen]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input,textarea,select')) return;
      const st = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (st.mode === 'walk') return;
      if (mod && e.key.toLowerCase() === 'd' && st.selection?.kind === 'furniture') {
        e.preventDefault();
        const f = activeFloor(st).furniture.find((x) => x.id === st.selection!.id);
        if (f) {
          const nid = uid('f');
          applyFloor((d) => void d.furniture.push({ ...f, id: nid, x: f.x + 0.3, y: f.y + 0.3 }));
          select({ kind: 'furniture', id: nid });
        }
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (st.selection) {
          e.preventDefault();
          deleteSelection();
        }
        return;
      }
      if (e.key === 'Escape') {
        setTool('select');
        select(null);
        return;
      }
      if ((e.key === 'q' || e.key === 'e') && st.selection?.kind === 'furniture') {
        const sid = st.selection.id;
        applyFloor((d) => {
          const f = d.furniture.find((x) => x.id === sid);
          if (f) f.rotation = (((f.rotation + (e.key === 'e' ? 15 : -15)) % 360) + 360) % 360;
        });
        return;
      }
      if (e.key === '1') setMode('plan');
      if (e.key === '2') setMode('3d');
      if (e.key === '3') setMode('walk');
      if (st.mode !== 'plan') return;
      const t = TOOLS.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
      if (t) setTool(t.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, redo, applyFloor, select, deleteSelection, setTool, setMode]);

  if (missing) {
    return (
      <div className="wrap" style={{ paddingTop: 80, textAlign: 'center' }}>
        <h2>Projekt nicht gefunden</h2>
        <p className="muted">Es wurde vielleicht gelöscht oder liegt in einem anderen Browser.</p>
        <button className="btn primary" onClick={() => navigate('/')}>
          Zur Übersicht
        </button>
      </div>
    );
  }
  if (!project) return null;

  const showTools = mode === 'plan';
  const showPanel = isMobile ? sheet !== 'closed' : panelOpen && mode !== 'walk';
  const bodyCls = ['ed-body', !showTools && 'no-tools', !showPanel && 'panel-closed'].filter(Boolean).join(' ');

  const screenshot = () => {
    const take = () => {
      const url = viewerApi.current?.screenshot();
      if (!url) return showToast('3D-Ansicht nicht verfügbar');
      fetch(url)
        .then((r) => r.blob())
        .then((b) => downloadFile(`${project.name}-3D.png`, b));
    };
    if (mode === 'plan') {
      setMode('3d');
      setTimeout(take, 700);
    } else take();
  };

  const openLib = () => {
    setTab('lib');
    if (isMobile) setSheet('full');
    else setPanelOpen(true);
  };

  return (
    <div className="editor">
      <header className="ed-head">
        <button className="btn ghost icon" onClick={() => navigate('/')} aria-label="Zurück zur Übersicht">
          <Icon name="back" />
        </button>
        <div className="title-block">
          <input
            className="title-input"
            value={project.name}
            aria-label="Projektname"
            onFocus={() => checkpoint()}
            onChange={(e) => mutate((d) => void (d.name = e.target.value))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
          <div className="subline">
            <span className={`dot ${saveState === 'saved' ? '' : saveState}`} />
            {saveState === 'saved' ? 'Gespeichert' : saveState === 'saving' ? 'Speichert …' : 'Nicht gespeichert'}
            <span className="hide-xs">
              · {projectRoomCount(project)} Räume · {formatArea(projectArea(project))}
            </span>
          </div>
        </div>
        <div className="head-group">
          <button className="btn ghost icon" onClick={undo} disabled={!canUndo} aria-label="Rückgängig" title="Rückgängig (Strg+Z)">
            <Icon name="undo" />
          </button>
          <button className="btn ghost icon" onClick={redo} disabled={!canRedo} aria-label="Wiederholen" title="Wiederholen (Strg+Umschalt+Z)">
            <Icon name="redo" />
          </button>
        </div>
        <div className="desktop-only" style={{ margin: '0 8px' }}>
          <ModeSwitch />
        </div>
        <div style={{ position: 'relative' }} ref={menuRef}>
          <button className="btn ghost icon" aria-label="Menü" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>
            <Icon name="more" />
          </button>
          {menuOpen && (
            <div className="menu" role="menu" style={{ right: 0, top: 46 }}>
              <button role="menuitem" onClick={() => (exportJSON(project), setMenuOpen(false))}>
                <Icon name="download" /> Projekt als JSON
              </button>
              <button role="menuitem" onClick={() => (screenshot(), setMenuOpen(false))}>
                <Icon name="camera" /> 3D-Bild als PNG
              </button>
              <button role="menuitem" onClick={() => (setTheme(dark ? 'light' : 'dark'), setMenuOpen(false))}>
                <Icon name={dark ? 'sun' : 'moon'} /> {dark ? 'Helles Design' : 'Dunkles Design'}
              </button>
              <button role="menuitem" onClick={() => (openSettings(), setMenuOpen(false))}>
                <Icon name="gear" /> Einstellungen
              </button>
            </div>
          )}
        </div>
        <button
          className="btn ghost icon desktop-only"
          aria-label={panelOpen ? 'Seitenleiste schließen' : 'Seitenleiste öffnen'}
          aria-pressed={panelOpen}
          onClick={() => setPanelOpen((o) => !o)}
          disabled={mode === 'walk'}>
          <Icon name="panel" />
        </button>
      </header>

      <div className={bodyCls}>
        <nav className="toolrail" aria-label="Werkzeuge">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={`tool ${t.mobile ? '' : 'rail-extra'}`}
              aria-pressed={tool === t.id}
              onClick={() => setTool(t.id)}
              title={`${t.label} (${t.key})`}>
              <Icon name={t.icon} size={20} />
              {t.label}
            </button>
          ))}
          <div className="sep" />
          <button className="tool" aria-pressed={showPanel && tab === 'lib'} onClick={openLib} title="Möbel einrichten">
            <Icon name="sofa" size={20} />
            Möbel
          </button>
        </nav>

        <main className="stage">
          {mode === 'plan' ? <PlanView /> : <Viewer3D />}
          {mode !== 'walk' && <FloorBar />}
          <div className="stage-float float-tl mobile-only" style={{ padding: 0, border: 0, background: 'none', boxShadow: 'none' }}>
            <ModeSwitch />
          </div>
          {isMobile && mode === '3d' && (
            <div className="stage-float float-tr" style={{ top: 64 }}>
              <button className="chip" onClick={() => (setTab('lib'), setSheet('full'))}>
                <Icon name="sofa" size={16} /> Möbel
              </button>
            </div>
          )}
        </main>

        <aside
          className="panel"
          aria-label="Eigenschaften"
          style={isMobile ? ({ '--sheet-h': sheet === 'full' ? '86dvh' : '44dvh' } as React.CSSProperties) : undefined}>
          {isMobile && (
            <button className="sheet-handle" aria-label={sheet === 'full' ? 'Verkleinern' : 'Vergrößern'} onClick={() => setSheet(sheet === 'full' ? 'peek' : 'full')} />
          )}
          <div className="panel-tabs">
            <div className="segmented" role="tablist">
              <button role="tab" aria-pressed={tab === 'props'} aria-selected={tab === 'props'} onClick={() => setTab('props')}>
                Eigenschaften
              </button>
              <button role="tab" aria-pressed={tab === 'lib'} aria-selected={tab === 'lib'} onClick={() => setTab('lib')}>
                Möbel
              </button>
              <button role="tab" aria-pressed={tab === 'ai'} aria-selected={tab === 'ai'} onClick={() => setTab('ai')}>
                <Icon name="sparkle" size={14} /> KI
              </button>
            </div>
            {isMobile && (
              <button className="btn ghost icon" aria-label="Schließen" onClick={() => setSheet('closed')}>
                <Icon name="close" />
              </button>
            )}
          </div>
          <div className="panel-body">
            {tab === 'ai' ? <AiPanel /> : tab === 'props' ? <Inspector isMobile={isMobile} /> : <Library
                onPlaced={() => {
                  if (!isMobile) return;
                  skipAutoOpen.current = true;
                  setSheet('closed');
                }}
              />}
          </div>
        </aside>
      </div>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
