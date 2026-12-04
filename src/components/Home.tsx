import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { PlanThumb } from './PlanThumb';
import { navigate } from '../router';
import { formatArea, projectArea, projectRoomCount, uid } from '../model/geometry';
import { emptyProject, sampleHouse, sampleProject } from '../model/sample';
import { deleteProject, exportJSON, loadAll, normalizeProject, saveProject, storageEvents } from '../model/storage';
import { scheduleSync } from '../sync/gist';
import { openSettings, useSyncStatus } from './Settings';
import type { Project } from '../model/types';
import { useTheme } from '../theme';
import { HeroScene } from './HeroScene';

type Sort = 'recent' | 'name' | 'area';

function relTime(ts: number) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'gerade eben';
  if (s < 3600) return `vor ${Math.floor(s / 60)} Min.`;
  if (s < 86400) return `vor ${Math.floor(s / 3600)} Std.`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'gestern' : d < 30 ? `vor ${d} Tagen` : new Date(ts).toLocaleDateString('de-DE');
}

export function Home() {
  const [projects, setProjects] = useState<Project[]>(() => loadAll());
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const [menu, setMenu] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { dark, setTheme } = useTheme();

  const refresh = () => setProjects(loadAll());
  // The most recently edited project with rooms is the start screen's showpiece.
  const hero = useMemo(() => [...projects].filter((p) => p.floors.some((f) => f.rooms.length)).sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? null, [projects]);
  const sync = useSyncStatus();

  useEffect(() => {
    const on = () => setProjects(loadAll());
    storageEvents.addEventListener('changed', on);
    return () => storageEvents.removeEventListener('changed', on);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const l = projects.filter((p) => !q || p.name.toLowerCase().includes(q) || p.floors.some((f) => f.rooms.some((r) => r.name.toLowerCase().includes(q))));
    if (sort === 'name') l.sort((a, b) => a.name.localeCompare(b.name, 'de'));
    else if (sort === 'area') l.sort((a, b) => projectArea(b) - projectArea(a));
    else l.sort((a, b) => b.updatedAt - a.updatedAt);
    return l;
  }, [projects, query, sort]);

  const create = (p: Project) => {
    saveProject(p);
    navigate(`/p/${p.id}`);
  };

  const onImport = async (file: File) => {
    setError(null);
    try {
      const p = normalizeProject(JSON.parse(await file.text()));
      p.id = uid('p');
      p.updatedAt = Date.now();
      create(p);
    } catch (e) {
      setError(e instanceof Error ? `Import fehlgeschlagen: ${e.message}` : 'Import fehlgeschlagen.');
    }
  };

  const duplicate = (p: Project) => {
    const c = structuredClone(p);
    c.id = uid('p');
    c.name = `${p.name} (Kopie)`;
    c.createdAt = c.updatedAt = Date.now();
    saveProject(c);
    refresh();
  };

  const remove = (p: Project) => {
    if (!confirm(`„${p.name}“ wirklich löschen? Das kann nicht rückgängig gemacht werden.`)) return;
    deleteProject(p.id);
    refresh();
    scheduleSync(500);
  };

  return (
    <div className="home">
      <header className="topbar">
        <a className="brand" href="#/">
          <img src="./icon.svg" alt="" />
          <span>
            HOMESTUDIO <small className="x-badge">X</small>
          </span>
        </a>
        <div className="spacer" />
        <button
          className={`btn ghost icon sync-${sync.state}`}
          onClick={() => openSettings('sync')}
          aria-label={sync.state === 'off' ? 'Synchronisierung einrichten' : sync.state === 'error' ? `Synchronisierung: ${sync.message}` : 'Synchronisierung'}
          title={sync.state === 'off' ? 'Synchronisierung einrichten' : sync.state === 'error' ? sync.message : sync.state === 'syncing' ? 'Synchronisiert …' : 'Synchronisiert'}>
          <Icon name={sync.state === 'off' || sync.state === 'error' ? 'cloudOff' : 'cloud'} />
        </button>
        <button className="btn ghost icon" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Helles Design' : 'Dunkles Design'} title="Design wechseln">
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
        <button className="btn ghost icon" onClick={() => openSettings()} aria-label="Einstellungen" title="Einstellungen">
          <Icon name="gear" />
        </button>
        <button className="btn ghost desktop-only" onClick={() => fileRef.current?.click()}>
          <Icon name="upload" /> Importieren
        </button>
        <button className="btn primary" onClick={() => create(emptyProject())} aria-label="Neues Projekt">
          <Icon name="plus" /> <span className="hide-xs">Neues Projekt</span>
        </button>
      </header>

      <main className="wrap">
        <section className="hero">
          <div className="x-hero-top">
            <div className="x-hero-text">
              <div className="eyebrow x-eyebrow">HomeStudio X · Planwerkstatt</div>
              <h1>
                Dein Zuhause,
                <br />
                <span className="x-grad">bevor es existiert.</span>
              </h1>
              <p>Grundriss zeichnen oder per KI erkennen, einrichten, in Kino-Grafik ansehen, als Video teilen – und dann mit Katze Mia auf Sternejagd durch die eigenen Räume.</p>
              <div className="x-pills" aria-label="Neu in HomeStudio X">
                {['✨ Kino-Grafik', '🎬 Rundflug-Video', '⭐ Schatzsuche', '🐈 Katze Mia', '🌧️ Regen & ❄️ Schnee', '🌙 Glühwürmchen'].map((t, i) => (
                  <span key={t} style={{ animationDelay: `${0.25 + i * 0.07}s` }}>
                    {t}
                  </span>
                ))}
              </div>
              {hero && (
                <button className="btn primary x-cta" onClick={() => navigate(`/p/${hero.id}`)}>
                  <Icon name="play" /> „{hero.name}“ weiterplanen
                </button>
              )}
            </div>
            {hero && <HeroScene project={hero} dark={dark} />}
          </div>

          <div className="start-grid">
            <button className="start-card main" onClick={() => create(emptyProject())}>
              <span className="ico">
                <Icon name="pencil" size={20} />
              </span>
              <strong>Leer beginnen</strong>
              <span>Wände und Räume selbst zeichnen</span>
            </button>
            <button
              className="start-card"
              onClick={() => {
                const p = emptyProject('Erkannter Grundriss');
                try {
                  sessionStorage.setItem('hsx.openAi', p.id);
                } catch {
                  /* ignore */
                }
                create(p);
              }}>
              <span className="ico">
                <Icon name="sparkle" size={20} />
              </span>
              <strong>Aus Foto erkennen</strong>
              <span>Grundriss per KI aus Bild oder Beschreibung</span>
            </button>
            <button className="start-card" onClick={() => create(sampleHouse())}>
              <span className="ico">
                <Icon name="layers" size={20} />
              </span>
              <strong>Beispielhaus</strong>
              <span>2 Etagen mit Treppe, eingerichtet</span>
            </button>
            <button className="start-card" onClick={() => create(sampleProject())}>
              <span className="ico">
                <Icon name="room" size={20} />
              </span>
              <strong>Beispielwohnung</strong>
              <span>3 Zimmer, 72 m², eingerichtet</span>
            </button>
            <button className="start-card" onClick={() => fileRef.current?.click()}>
              <span className="ico">
                <Icon name="file" size={20} />
              </span>
              <strong>Projekt importieren</strong>
              <span>Eine .homestudio.json-Datei öffnen</span>
            </button>
          </div>
          {error && (
            <p role="alert" style={{ color: 'var(--danger)', marginTop: 12 }}>
              {error}
            </p>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) onImport(f);
            }}
          />
        </section>

        <div className="archive-head">
          <h2>Projekte</h2>
          <span className="count">{projects.length}</span>
          <div className="spacer" />
          <label className="search">
            <Icon name="search" size={16} />
            <span className="sr-only">Projekt suchen</span>
            <input type="search" placeholder="Projekt oder Raum suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="segmented" role="group" aria-label="Sortierung">
            {(
              [
                ['recent', 'Zuletzt'],
                ['name', 'Name'],
                ['area', 'Fläche'],
              ] as const
            ).map(([k, l]) => (
              <button key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>
                {l}
              </button>
            ))}
          </div>
        </div>

        {list.length === 0 ? (
          <div className="empty">
            {projects.length === 0 ? (
              <>
                <p style={{ fontSize: 17, color: 'var(--ink)', marginTop: 0 }}>Noch keine Projekte</p>
                <p>So geht's: 1. Räume aufziehen · 2. Türen und Fenster setzen · 3. Möbel platzieren und in 3D begehen.</p>
                <button className="btn primary" onClick={() => create(emptyProject())}>
                  <Icon name="plus" /> Erstes Projekt anlegen
                </button>
              </>
            ) : (
              <p>Keine Treffer für „{query}“.</p>
            )}
          </div>
        ) : (
          <div className="cards">
            {list.map((p) => (
              <article className="card" key={p.id}>
                <button className="card-open" onClick={() => navigate(`/p/${p.id}`)}>
                  <div className="thumb">
                    <PlanThumb project={p} />
                  </div>
                  <div className="meta">
                    <h3>{p.name}</h3>
                    <div className="facts">
                      {p.floors.length > 1 ? `${p.floors.length} Etagen · ` : ''}
                      {projectRoomCount(p)} Räume · {formatArea(projectArea(p))} · {relTime(p.updatedAt)}
                    </div>
                  </div>
                </button>
                <button
                  className="btn ghost icon menu-btn"
                  aria-label={`Aktionen für ${p.name}`}
                  aria-haspopup="menu"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setMenu(menu === p.id ? null : p.id)}>
                  <Icon name="more" />
                </button>
                {menu === p.id && (
                  <div className="menu" role="menu" style={{ right: 10, bottom: 56 }} onPointerDown={(e) => e.stopPropagation()}>
                    <button role="menuitem" onClick={() => navigate(`/p/${p.id}`)}>
                      <Icon name="pencil" /> Öffnen
                    </button>
                    <button role="menuitem" onClick={() => (duplicate(p), setMenu(null))}>
                      <Icon name="copy" /> Duplizieren
                    </button>
                    <button role="menuitem" onClick={() => (exportJSON(p), setMenu(null))}>
                      <Icon name="download" /> Als JSON exportieren
                    </button>
                    <button role="menuitem" className="danger" onClick={() => (setMenu(null), remove(p))}>
                      <Icon name="trash" /> Löschen
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
