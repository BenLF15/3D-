import { useEffect, useRef, useState } from 'react';
import { planToFloorParts, replaceFloorContent } from '../ai/apply';
import { furnishRoomLocal, parseWishes, type FurnishOptions } from '../ai/furnish';
import { modelEnabled, understandDescription, understandWishes, type Progress } from '../ai/llm';
import { recognizePlanImage } from '../ai/planImage';
import { layoutProgram, parseDescription } from '../ai/planText';
import type { RecognizedPlan } from '../ai/types';
import { pointInPolygon } from '../model/geometry';
import { FLOOR_NAMES, emptyFloor } from '../model/sample';
import { activeFloor, useEditor, useFloor } from '../model/store';
import { Icon } from './Icon';
import { openSettings } from './Settings';

type Busy = null | { what: string; progress?: number };


export function AiPanel() {
  const floor = useFloor();
  const selection = useEditor((s) => s.selection);
  const [useModel, setUseModel] = useState(modelEnabled);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [area, setArea] = useState('');
  const [text, setText] = useState('');
  const [target, setTarget] = useState<'replace' | 'new'>(floor.walls.length ? 'new' : 'replace');
  const fileRef = useRef<HTMLInputElement>(null);

  const selectedRoom = selection?.kind === 'room' ? selection.id : null;
  const [roomId, setRoomId] = useState<string>(selectedRoom ?? floor.rooms[0]?.id ?? '');
  const [style, setStyle] = useState('');
  const [keep, setKeep] = useState(true);

  useEffect(() => {
    if (selectedRoom) setRoomId(selectedRoom);
  }, [selectedRoom]);
  useEffect(() => {
    if (!floor.rooms.some((r) => r.id === roomId)) setRoomId(floor.rooms[0]?.id ?? '');
  }, [floor, roomId]);
  useEffect(() => {
    const on = () => setUseModel(modelEnabled());
    window.addEventListener('hs3d-settings', on);
    return () => window.removeEventListener('hs3d-settings', on);
  }, []);
  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const run = async (what: string, fn: (progress: Progress) => Promise<void>) => {
    setBusy({ what });
    setError(null);
    setNote(null);
    const progress: Progress = (p) => setBusy({ what: p.progress < 1 ? `KI-Modell wird geladen … ${p.text.split(' - ')[0].slice(0, 60)}` : what, progress: p.progress < 1 ? p.progress : undefined });
    try {
      await fn(progress);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const applyPlan = (plan: RecognizedPlan, extraNote = '') => {
    const st = useEditor.getState();
    const height = activeFloor(st).height;
    const parts = planToFloorParts(plan, height);
    if (target === 'new' && st.project!.floors.some((f) => f.walls.length)) {
      const used = new Set(st.project!.floors.map((f) => f.name));
      const nf = emptyFloor(FLOOR_NAMES.find((n) => !used.has(n)) ?? `Etage ${st.project!.floors.length + 1}`, height);
      replaceFloorContent(nf, parts);
      st.apply((d) => void d.floors.push(nf));
      st.setFloor(useEditor.getState().project!.floors.length - 1);
    } else {
      st.applyFloor((f) => replaceFloorContent(f, parts));
    }
    st.setMode('plan');
    setNote(
      `${parts.rooms.length} Räume, ${parts.walls.length} Wände und ${parts.openings.length} Öffnungen übernommen. ${plan.notes}${extraNote} Rückgängig nimmt alles zurück.`,
    );
    st.showToast('Grundriss übernommen – bitte Maße prüfen');
  };

  const recognize = () =>
    run('Grundriss wird erkannt …', async () => {
      if (!file) return;
      const plan = await recognizePlanImage(file, { area: parseFloat(area.replace(',', '.')) || undefined });
      applyPlan(plan);
    });

  const design = () =>
    run('Grundriss wird entworfen …', async (progress) => {
      let program = parseDescription(text);
      let how = '';
      if (useModel) {
        try {
          program = await understandDescription(text, progress);
          how = ' Beschreibung mit dem KI-Modell ausgewertet.';
        } catch (e) {
          how = ` KI-Modell nicht verfügbar (${e instanceof Error ? e.message : e}), einfache Auswertung verwendet.`;
        }
      }
      const a = parseFloat(area.replace(',', '.'));
      if (a > 10) program.totalArea = a;
      applyPlan(layoutProgram(program), how);
    });

  const furnish = () =>
    run('Raum wird eingerichtet …', async (progress) => {
      const st = useEditor.getState();
      const fl = activeFloor(st);
      const room = fl.rooms.find((r) => r.id === roomId);
      if (!room) throw new Error('Bitte zuerst einen Raum wählen.');
      let opts: FurnishOptions = parseWishes(style);
      if (style.trim() && useModel) {
        try {
          opts = await understandWishes(style, room.name, progress);
        } catch {
          /* keyword parsing as fallback */
        }
      }
      // Work on a copy that already lacks the pieces we're about to replace.
      const base = keep ? fl : { ...fl, furniture: fl.furniture.filter((x) => x.type === 'stairs' || !pointInPolygon({ x: x.x, y: x.y }, room.points)) };
      const { pieces, skipped } = furnishRoomLocal(base, room, { ...opts, keepExisting: true });
      if (!pieces.length) throw new Error('Im Raum ist kein Platz für weitere Möbel.');
      st.applyFloor((f) => {
        if (!keep) f.furniture = f.furniture.filter((x) => x.type === 'stairs' || !pointInPolygon({ x: x.x, y: x.y }, room.points));
        f.furniture.push(...pieces);
      });
      setNote(`${pieces.length} Möbel platziert.${skipped.length ? ` Kein Platz für: ${[...new Set(skipped)].join(', ')}.` : ''} Alles lässt sich im Plan verschieben.`);
      st.showToast(`${room.name} eingerichtet`);
    });

  return (
    <>
      <div className="eyebrow">KI</div>
      <h3 className="panel-title">KI-Assistent</h3>
      <p className="muted">Läuft komplett auf deinem Gerät: kostenlos, ohne Konto und ohne dass Bilder das Gerät verlassen.</p>

      {busy && (
        <div className="ai-busy" role="status">
          <span className="spinner" aria-hidden />
          <span>
            {busy.what}
            {busy.progress !== undefined && <progress max={1} value={busy.progress} style={{ display: 'block', width: '100%', marginTop: 6 }} />}
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="ai-error">
          {error}
        </p>
      )}
      {note && <p className="ai-note">{note}</p>}

      <div className="section">
        <h4 className="eyebrow">Grundriss aus Bild</h4>
        <p className="muted">Am besten mit geraden, kontrastreichen Plänen (Scan, Exposé, Screenshot) und gefüllten Wänden. Mit Wohnfläche stimmen die Maße.</p>
        <button className="dropzone" onClick={() => fileRef.current?.click()} disabled={!!busy}>
          {preview ? <img src={preview} alt="Gewählter Grundriss" /> : <Icon name="image" size={28} />}
          <span>{file ? file.name : 'Bild wählen'}</span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) setFile(f);
          }}
        />
        <label className="field">
          <span>Wohnfläche</span>
          <span className="num">
            <input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} placeholder="z. B. 72" aria-label="Wohnfläche in Quadratmetern" />
            <em>m²</em>
          </span>
        </label>
        <div className="field">
          <span>Ergebnis</span>
          <div className="segmented">
            <button aria-pressed={target === 'replace'} onClick={() => setTarget('replace')}>
              {floor.name.length > 12 ? 'Diese Etage' : floor.name}
            </button>
            <button aria-pressed={target === 'new'} onClick={() => setTarget('new')}>
              Neue Etage
            </button>
          </div>
        </div>
        {target === 'replace' && floor.walls.length > 0 && <p className="muted">Ersetzt Wände und Räume von „{floor.name}“.</p>}
        <button className="btn primary" disabled={!!busy || !file} onClick={recognize}>
          <Icon name="sparkle" size={16} /> Grundriss erkennen
        </button>
      </div>

      <div className="section">
        <h4 className="eyebrow">Grundriss aus Beschreibung</h4>
        <textarea
          className="text-input textarea"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="z. B. „3-Zimmer-Wohnung, 75 m², offene Küche, Gäste-WC, Arbeitszimmer“"
          aria-label="Beschreibung der Wohnung"
        />
        <button className="btn primary" disabled={!!busy || !text.trim()} onClick={design}>
          <Icon name="pencil" size={16} /> Grundriss entwerfen
        </button>
        <p className="muted" style={{ marginTop: 8 }}>
          Zielt auf „Ergebnis“ oben.{' '}
          {useModel ? 'Freie Texte versteht das KI-Modell im Browser.' : 'Für freiere Beschreibungen kannst du das KI-Modell im Browser einschalten.'}
        </p>
      </div>

      <div className="section">
        <h4 className="eyebrow">Raum einrichten</h4>
        {floor.rooms.length === 0 ? (
          <p className="muted">Auf dieser Etage gibt es noch keine Räume.</p>
        ) : (
          <>
            <label className="field">
              <span>Raum</span>
              <select className="text-input" style={{ width: 'auto', maxWidth: 190 }} value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                {floor.rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <textarea
              className="text-input textarea"
              rows={2}
              value={style}
              onChange={(e) => setStyle(e.target.value)}
              placeholder="Wünsche, z. B. „Esstisch für 6, Schreibtisch, ohne Fernseher“"
              aria-label="Wünsche zur Einrichtung"
            />
            <div className="field">
              <span>Vorhandene Möbel behalten</span>
              <button className="switch" role="switch" aria-checked={keep} aria-label="Vorhandene Möbel behalten" onClick={() => setKeep(!keep)} />
            </div>
            <button className="btn primary" disabled={!!busy || !roomId} onClick={furnish}>
              <Icon name="sofa" size={16} /> Raum einrichten
            </button>
          </>
        )}
      </div>

      <div className="section">
        <h4 className="eyebrow">KI-Modell im Browser</h4>
        <p className="muted">
          {useModel ? 'Eingeschaltet: ein freies Sprachmodell versteht Beschreibungen und Wünsche besser. Läuft lokal über WebGPU.' : 'Aus. Optional: ein freies Sprachmodell (einmalig ca. 1 GB Download) versteht Beschreibungen und Wünsche besser.'}
        </p>
        <button className="btn sm" onClick={() => openSettings('ai')}>
          <Icon name="gear" size={16} /> Einstellungen
        </button>
      </div>
    </>
  );
}
