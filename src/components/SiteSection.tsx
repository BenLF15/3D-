import { useState } from 'react';
import { alignSite } from '../geo/align';
import { currentPosition, googleEarthUrl, googleMapsUrl, osmUrl, reverseGeocode, searchAddress, type GeoResult } from '../geo/geo';
import { useEditor } from '../model/store';
import type { Project, Site } from '../model/types';
import { Icon } from './Icon';

type AlignState = { kind: 'busy' } | { kind: 'ok' | 'info' | 'error'; text: string } | null;

/** Location of the project: address search, GPS, automatic alignment with the real building and 3D surroundings. */
export function SiteSection({ project }: { project: Project }) {
  const { apply, showToast } = useEditor.getState();
  const site = project.site;
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [align, setAlign] = useState<AlignState>(null);

  const setSite = (s: Partial<Site> | null) =>
    apply((d) => {
      if (s === null) delete d.site;
      else d.site = { lat: 0, lon: 0, label: '', north: 0, ground: '3d', neighbors: true, ...d.site, ...s, v: 3 };
    });

  /** Compares the ground floor with the real buildings at the location and adjusts position and orientation. */
  const autoAlign = async (base: Pick<Site, 'lat' | 'lon' | 'north'>, label?: string) => {
    setAlign({ kind: 'busy' });
    try {
      const floor = useEditor.getState().project?.floors[0];
      if (!floor) return;
      const { result: r, hasBuildings } = await alignSite(floor, base);
      if (!r) {
        setAlign({ kind: 'info', text: hasBuildings ? 'Kein passendes Gebäude direkt am Standort gefunden – Ausrichtung bitte von Hand einstellen.' : 'An diesem Ort gibt es keine Gebäudedaten.' });
        return;
      }
      setSite({ lat: r.lat, lon: r.lon, north: r.north, ...(label ? { label } : {}) });
      setAlign({
        kind: 'ok',
        text: r.partOfBuilding
          ? `Am Gebäude ausgerichtet (Grundfläche ${r.buildingArea} m², Wohnung liegt darin).`
          : `Auf das echte Gebäude gesetzt und ausgerichtet (${r.buildingArea} m², Übereinstimmung ${Math.round(r.fit * 100)} %).`,
      });
    } catch (e) {
      setAlign({ kind: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const choose = (lat: number, lon: number, label: string) => {
    setSite({ lat, lon, label, north: 0 });
    showToast('Standort gesetzt – wird mit der echten Umgebung abgeglichen');
    void autoAlign({ lat, lon, north: 0 });
  };

  const search = async () => {
    if (!q.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await searchAddress(q.trim());
      setResults(r);
      if (!r.length) setErr('Keine Adresse gefunden.');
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
        <input className="text-input" style={{ flex: '1 1 180px', width: 'auto' }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Straße Hausnummer, Ort" aria-label="Adresse suchen" />
        <button className="btn sm primary" type="submit" disabled={busy || !q.trim()}>
          <Icon name="search" size={15} /> Suchen
        </button>
        <button className="btn sm" type="button" onClick={useGps} disabled={busy}>
          <Icon name="pin" size={15} /> Mein Standort
        </button>
      </form>
      {err && <p className="ai-error">{err}</p>}
      {results && results.length > 0 && (
        <div className="geo-results" role="listbox" aria-label="Suchergebnisse">
          {results.map((r) => (
            <button
              key={`${r.lat},${r.lon}`}
              role="option"
              aria-selected={false}
              onClick={() => {
                setResults(null);
                setQ('');
                choose(r.lat, r.lon, r.label);
              }}>
              {r.label}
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
            <button className="btn sm primary" onClick={() => void autoAlign(site)} disabled={align?.kind === 'busy'}>
              <Icon name="pin" size={15} /> Am echten Gebäude ausrichten
            </button>
          </div>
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
