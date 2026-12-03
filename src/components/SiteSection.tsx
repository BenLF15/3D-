import { useEffect, useRef, useState } from 'react';
import { describePlacement, placeSite, type PlaceKind } from '../geo/place';
import { currentPosition, googleEarthUrl, googleMapsUrl, osmUrl, reverseGeocode } from '../geo/geo';
import { searchAddressSmart, suggestAddress, type SearchHit } from '../geo/search';
import { useEditor } from '../model/store';
import type { Project, Site } from '../model/types';
import { Icon } from './Icon';

type AlignState = { kind: 'busy' } | { kind: 'ok' | 'info' | 'error'; text: string } | null;

/** Location of the project: address search, GPS, automatic alignment with the real building and 3D surroundings. */
export function SiteSection({ project }: { project: Project }) {
  const { apply, showToast } = useEditor.getState();
  const site = project.site;
  const [q, setQ] = useState('');
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [hint, setHint] = useState<{ corrected: string | null; approximate: boolean } | null>(null);
  const [suggest, setSuggest] = useState<SearchHit[]>([]);
  const typed = useRef(false);
  const bias = site ? { lat: site.lat, lon: site.lon } : null;

  // Suggestions while typing (debounced; older requests are cancelled).
  useEffect(() => {
    const text = q.trim();
    if (!typed.current || text.length < 3) {
      setSuggest([]);
      return;
    }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      suggestAddress(text, bias, ctl.signal)
        .then((r) => setSuggest(r))
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [align, setAlign] = useState<AlignState>(null);

  const setSite = (s: Partial<Site> | null) =>
    apply((d) => {
      if (s === null) delete d.site;
      else d.site = { lat: 0, lon: 0, label: '', north: 0, ground: '3d', neighbors: true, ...d.site, ...s, v: 4 };
    });

  /** Compares the property with the real surroundings and fits it in (flat into a building, house instead of a house). */
  const autoAlign = async (base: Pick<Site, 'lat' | 'lon' | 'north'> & { kind?: PlaceKind; level?: number }, label?: string) => {
    setAlign({ kind: 'busy' });
    try {
      const p = useEditor.getState().project;
      if (!p) return;
      const { result: r, hasData } = await placeSite(p, base);
      if (!r) {
        setAlign({ kind: 'info', text: hasData ? 'Der Grundriss ist noch leer – erst Räume zeichnen.' : 'An diesem Ort gibt es keine Kartendaten.' });
        return;
      }
      setSite({ lat: r.lat, lon: r.lon, north: r.north, mode: r.mode, level: r.level, hostLevels: r.hostLevels, ...(base.kind ? { kind: base.kind } : {}), ...(label ? { label } : {}) });
      setAlign({ kind: 'ok', text: describePlacement(r) });
    } catch (e) {
      setAlign({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const choose = (lat: number, lon: number, label: string) => {
    const kind = project.site?.kind;
    setSite({ lat, lon, label, north: 0, mode: undefined, level: undefined });
    showToast('Standort gesetzt – wird in die echte Umgebung eingepasst');
    void autoAlign({ lat, lon, north: 0, kind });
  };

  const search = async () => {
    if (!q.trim()) return;
    typed.current = false;
    setSuggest([]);
    setBusy(true);
    setErr(null);
    setHint(null);
    setResults(null);
    try {
      const r = await searchAddressSmart(q.trim(), bias);
      setResults(r.hits);
      setHint({ corrected: r.corrected, approximate: r.approximate });
      if (!r.hits.length) setErr('Keine Adresse gefunden. Prüfe Straße und Ort oder gib nur den Ort ein.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const useGps = async () => {
    setBusy(true);
    setErr(null);
    try {
      const p = await currentPosition();
      const label = (await reverseGeocode(p.lat, p.lon)) || `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
      choose(p.lat, p.lon, label);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="section">
      <h4 className="eyebrow">Standort & Umgebung</h4>
      {!site && (
        <p className="muted">
          Adresse eingeben: Die App sucht das echte Gebäude, richtet den Grundriss daran aus und baut Straßen, Nachbarhäuser und Bäume in 3D nach – mit dem Sonnenstand des Orts.
        </p>
      )}
      {site && (
        <div className="site-card">
          <Icon name="pin" size={18} />
          <div>
            <b>{site.label.split(',').slice(0, 2).join(',') || 'Standort'}</b>
            <small className="mono">
              {site.lat.toFixed(5)}, {site.lon.toFixed(5)} · {Math.round(site.north)}°
            </small>
          </div>
        </div>
      )}
      <form
        className="row-actions"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}>
        <div className="geo-input">
          <input
            className="text-input"
            value={q}
            onChange={(e) => {
              typed.current = true;
              setQ(e.target.value);
            }}
            onKeyDown={(e) => e.key === 'Escape' && setSuggest([])}
            placeholder="Straße Hausnummer, Ort"
            aria-label="Adresse suchen"
            autoComplete="off"
            enterKeyHint="search"
          />
          {suggest.length > 0 && (
            <div className="geo-suggest" role="listbox" aria-label="Vorschläge">
              {suggest.map((r) => (
                <button
                  type="button"
                  key={`${r.lat},${r.lon},${r.title}`}
                  role="option"
                  aria-selected={false}
                  onClick={() => {
                    setSuggest([]);
                    setResults(null);
                    setHint(null);
                    setQ('');
                    typed.current = false;
                    choose(r.lat, r.lon, r.label);
                  }}>
                  <b>{r.title}</b>
                  {r.detail && <small>{r.detail}</small>}
                </button>
              ))}
            </div>
          )}
        </div>
        <button className="btn sm primary" type="submit" disabled={busy || !q.trim()}>
          <Icon name="search" size={15} /> {busy ? 'Suche …' : 'Suchen'}
        </button>
        <button className="btn sm" type="button" onClick={useGps} disabled={busy}>
          <Icon name="pin" size={15} /> Mein Standort
        </button>
      </form>
      {err && <p className="ai-error">{err}</p>}
      {hint && results && results.length > 0 && (hint.corrected || hint.approximate) && (
        <p className="muted" style={{ fontSize: 12.5, margin: '4px 0' }}>
          {hint.approximate ? 'Genau diese Adresse gibt es nicht – ähnliche Treffer:' : <>Meintest du: <b>{hint.corrected}</b>?</>}
        </p>
      )}
      {results && results.length > 0 && (
        <div className="geo-results" role="listbox" aria-label="Suchergebnisse">
          {results.map((r) => (
            <button
              key={`${r.lat},${r.lon},${r.title}`}
              role="option"
              aria-selected={false}
              onClick={() => {
                setResults(null);
                setHint(null);
                setQ('');
                choose(r.lat, r.lon, r.label);
              }}>
              <b>{r.title}</b>
              {r.detail && <small>{r.detail}</small>}
            </button>
          ))}
        </div>
      )}
      {align && (
        <p className={align.kind === 'error' ? 'ai-error' : 'muted'} style={{ fontSize: 12.5 }} role="status">
          {align.kind === 'busy' ? 'Vergleiche mit der echten Umgebung …' : align.text}
        </p>
      )}
      {site && (
        <>
          <div className="row-actions" style={{ marginBottom: 8 }}>
            <button className="btn sm primary" onClick={() => void autoAlign({ ...site, level: undefined })} disabled={align?.kind === 'busy'}>
              <Icon name="pin" size={15} /> Neu in die Umgebung einpassen
            </button>
          </div>
          <div className="field">
            <span>Art der Immobilie</span>
            <div className="segmented">
              {(
                [
                  ['auto', 'Automatisch'],
                  ['flat', 'Wohnung'],
                  ['house', 'Haus'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} aria-pressed={(site.kind ?? 'auto') === k} onClick={() => void autoAlign({ ...site, kind: k, level: undefined })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {site.mode === 'flat' && (site.hostLevels ?? 0) > project.floors.length && (
            <label className="field">
              <span>Stockwerk im Gebäude (0 = EG)</span>
              <span className="num">
                <input
                  inputMode="numeric"
                  aria-label="Stockwerk im Gebäude"
                  value={site.level ?? 0}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) setSite({ level: Math.max(0, Math.min((site.hostLevels ?? 1) - project.floors.length, v)) });
                  }}
                />
                <em>von {(site.hostLevels ?? 1) - 1}</em>
              </span>
            </label>
          )}
          <label className="field">
            <span>Ausrichtung (Plan-Oben zeigt nach)</span>
            <span className="num">
              <input
                inputMode="numeric"
                aria-label="Nordrichtung in Grad"
                value={Math.round(site.north)}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  if (Number.isFinite(v)) setSite({ north: ((Math.round(v) % 360) + 360) % 360 });
                }}
              />
              <em>°</em>
            </span>
          </label>
          <div className="chips-wrap" style={{ marginBottom: 8 }}>
            {(
              [
                [0, 'Norden'],
                [90, 'Osten'],
                [180, 'Süden'],
                [270, 'Westen'],
              ] as const
            ).map(([v, l]) => (
              <button key={v} className="chip" aria-pressed={site.north === v} onClick={() => setSite({ north: v })}>
                {l}
              </button>
            ))}
            <button className="chip" onClick={() => setSite({ north: (Math.round(site.north) + 15) % 360 })} aria-label="15 Grad drehen">
              <Icon name="rotate" size={14} /> 15°
            </button>
          </div>
          <div className="field">
            <span>3D-Umgebung</span>
            <button className="switch" role="switch" aria-checked={site.ground !== 'none'} aria-label="Echte 3D-Umgebung anzeigen" onClick={() => setSite({ ground: site.ground === 'none' ? '3d' : 'none' })} />
          </div>
          {site.ground !== 'none' && (
            <div className="field">
              <span>Gebäude & Bäume</span>
              <button className="switch" role="switch" aria-checked={site.neighbors} aria-label="Gebäude und Bäume der Umgebung anzeigen" onClick={() => setSite({ neighbors: !site.neighbors })} />
            </div>
          )}
          <div className="row-actions">
            <a className="btn sm" href={googleMapsUrl(site)} target="_blank" rel="noreferrer">
              Google Maps
            </a>
            <a className="btn sm" href={googleEarthUrl(site)} target="_blank" rel="noreferrer">
              Google Earth
            </a>
            <a className="btn sm" href={osmUrl(site)} target="_blank" rel="noreferrer">
              OpenStreetMap
            </a>
            <button className="btn sm danger" onClick={() => setSite(null)}>
              Entfernen
            </button>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
            Straßen, Gebäude, Grünflächen und Bäume kommen aus OpenStreetMap. Mit der genauen Hausnummer findet der Abgleich das richtige Gebäude.
          </p>
        </>
      )}
    </div>
  );
}
