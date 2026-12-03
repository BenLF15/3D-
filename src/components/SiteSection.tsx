import { useState } from 'react';
import { currentPosition, googleEarthUrl, googleMapsUrl, osmUrl, reverseGeocode, searchAddress, type GeoResult } from '../geo/geo';
import { useEditor } from '../model/store';
import type { Project, Site } from '../model/types';
import { Icon } from './Icon';

/** Location of the project: address search, GPS, north direction and 3D surroundings. */
export function SiteSection({ project }: { project: Project }) {
  const { apply, showToast } = useEditor.getState();
  const site = project.site;
  const [q, setQ] = useState('');
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const setSite = (s: Partial<Site> | null) =>
    apply((d) => {
      if (s === null) delete d.site;
      else d.site = { lat: 0, lon: 0, label: '', north: 0, ground: '3d', neighbors: true, ...d.site, ...s, v: 2 };
    });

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
      setSite({ ...p, label });
      showToast('Standort übernommen');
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
          Adresse eingeben: In 3D liegt das Haus dann auf der echten Karte oder dem Luftbild, mit Nachbarhäusern und dem Sonnenstand des Orts.
        </p>
      )}
      {site && (
        <div className="site-card">
          <Icon name="pin" size={18} />
          <div>
            <b>{site.label.split(',').slice(0, 2).join(',') || 'Standort'}</b>
            <small className="mono">
              {site.lat.toFixed(5)}, {site.lon.toFixed(5)}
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
        <input className="text-input" style={{ flex: '1 1 180px', width: 'auto' }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Straße, Ort" aria-label="Adresse suchen" />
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
                setSite({ lat: r.lat, lon: r.lon, label: r.label });
                setResults(null);
                setQ('');
                showToast('Standort gesetzt – in 3D ansehen');
              }}>
              {r.label}
            </button>
          ))}
        </div>
      )}
      {site && (
        <>
          <label className="field">
            <span>Ausrichtung (Plan-Oben zeigt nach)</span>
            <span className="num">
              <input
                inputMode="numeric"
                aria-label="Nordrichtung in Grad"
                value={site.north}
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
            <button className="chip" onClick={() => setSite({ north: (site.north + 15) % 360 })} aria-label="15 Grad drehen">
              <Icon name="rotate" size={14} /> 15°
            </button>
          </div>
          <div className="field">
            <span>Boden in 3D</span>
            <div className="segmented">
              {(
                [
                  ['3d', '3D'],
                  ['satellite', 'Luftbild'],
                  ['map', 'Karte'],
                  ['none', 'Aus'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} aria-pressed={site.ground === k} onClick={() => setSite({ ground: k })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span>Gebäude & Bäume</span>
            <button className="switch" role="switch" aria-checked={site.neighbors} aria-label="Gebäude und Bäume der Umgebung anzeigen" onClick={() => setSite({ neighbors: !site.neighbors })} />
          </div>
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
            Mitte des Erdgeschosses = gewählter Punkt. Die Ausrichtung so einstellen, dass das Haus auf dem Luftbild passt. Karten: OpenStreetMap, Esri.
          </p>
        </>
      )}
    </div>
  );
}
