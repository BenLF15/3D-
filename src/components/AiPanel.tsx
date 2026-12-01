import { useEffect, useRef, useState } from 'react';
import { furnishToPieces, planToFloorParts, replaceFloorContent } from '../ai/apply';
import { getApiKey } from '../ai/key';

// The Anthropic SDK is loaded only when the AI is actually used.
const ai = () => import('../ai/claude');
import { pointInPolygon } from '../model/geometry';
import { FLOOR_NAMES, emptyFloor } from '../model/sample';
import { activeFloor, useEditor, useFloor } from '../model/store';
import { Icon } from './Icon';
import { openSettings } from './Settings';

type Busy = null | { what: string; ctrl: AbortController };

export function AiPanel() {
  const project = useEditor((s) => s.project)!;
  const floor = useFloor();
  const selection = useEditor((s) => s.selection);
  const [hasKey, setHasKey] = useState(() => !!getApiKey());
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Plan recognition state
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [area, setArea] = useState('');
  const [text, setText] = useState('');
  const [target, setTarget] = useState<'replace' | 'new'>(floor.walls.length ? 'new' : 'replace');
  const fileRef = useRef<HTMLInputElement>(null);

  // Furnishing state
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
    const on = () => setHasKey(!!getApiKey());
    window.addEventListener('hs3d-settings', on);
    return () => window.removeEventListener('hs3d-settings', on);
  }, []);
  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  useEffect(() => () => busy?.ctrl.abort(), [busy]);

  const run = async (what: string, fn: (signal: AbortSignal) => Promise<void>) => {
    const ctrl = new AbortController();
    setBusy({ what, ctrl });
    setError(null);
    setNote(null);
    try {
      await fn(ctrl.signal);
    } catch (e) {
      setError((await ai()).describeError(e));
    } finally {
      setBusy(null);
    }
  };

  const recognize = () =>
    run(file ? 'Grundriss wird erkannt …' : 'Grundriss wird entworfen …', async (signal) => {
      const { prepareImage, recognizePlan } = await ai();
      const image = file ? await prepareImage(file) : null;
      const plan = await recognizePlan(image, { area: parseFloat(area.replace(',', '.')) || undefined, text }, signal);
      const st = useEditor.getState();
      const height = activeFloor(st).height;
      const parts = planToFloorParts(plan, height);
      if (target === 'new' && st.project!.floors.some((f) => f.walls.length)) {
        const used = new Set(st.project!.floors.map((f) => f.name));
        const nf = emptyFloor(FLOOR_NAMES.find((n) => !used.has(n)) ?? `Etage ${st.project!.floors.length + 1}`, height);
        replaceFloorContent(nf, parts);
        st.apply((d) => void d.floors.push(nf));
        st.setFloor(st.project!.floors.length - 1);
      } else {
        st.applyFloor((f) => replaceFloorContent(f, parts));
      }
      st.setMode('plan');
      setNote(
        `${parts.rooms.length} Räume, ${parts.walls.length} Wände und ${parts.openings.length} Öffnungen übernommen.` +
          (parts.skipped ? ` ${parts.skipped} Öffnungen lagen auf keiner Wand.` : '') +
          (plan.notes ? ` ${plan.notes}` : '') +
          ' Mit Rückgängig lässt sich alles zurücknehmen.',
      );
      st.showToast('Grundriss übernommen – bitte Maße prüfen');
    });

  const furnish = () =>
    run('Raum wird eingerichtet …', async (signal) => {
      const st = useEditor.getState();
      const fl = activeFloor(st);
      const room = fl.rooms.find((r) => r.id === roomId);
      if (!room) throw new Error('Bitte zuerst einen Raum wählen.');
      const { furnishRoom } = await ai();
      const res = await furnishRoom(fl, room, style, keep, signal);
      const { pieces, dropped } = furnishToPieces(res, room);
      if (!pieces.length) throw new Error('Die KI hat keine passenden Möbel vorgeschlagen.');
      st.applyFloor((f) => {
        if (!keep) f.furniture = f.furniture.filter((x) => x.type === 'stairs' || !pointInPolygon({ x: x.x, y: x.y }, room.points));
        f.furniture.push(...pieces);
      });
      setNote(`${pieces.length} Möbel platziert${dropped ? `, ${dropped} verworfen (außerhalb des Raums)` : ''}. ${res.notes}`);
      st.showToast(`${room.name} eingerichtet`);
    });

  if (!hasKey) {
    return (
      <>
        <div className="eyebrow">KI</div>
        <h3 className="panel-title">KI-Assistent</h3>
        <p className="muted">
          Die KI erkennt Grundrisse aus Fotos, Scans oder Exposés und richtet Räume ein. Sie nutzt Claude von Anthropic mit deinem eigenen API-Schlüssel. Jede Anfrage kostet je nach Bild wenige Cent.
        </p>
        <button className="btn primary" onClick={() => openSettings('ai')}>
          <Icon name="sparkle" size={16} /> API-Schlüssel hinterlegen
        </button>
      </>
    );
  }

  return (
    <>
      <div className="eyebrow">KI</div>
      <h3 className="panel-title">KI-Assistent</h3>

      {busy && (
        <div className="ai-busy" role="status">
          <span className="spinner" aria-hidden />
          <span>{busy.what}</span>
          <button className="btn sm ghost" onClick={() => busy.ctrl.abort()}>
            Abbrechen
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="ai-error">
          {error}
        </p>
      )}
      {note && <p className="ai-note">{note}</p>}

      <div className="section">
        <h4 className="eyebrow">Grundriss erkennen</h4>
        <p className="muted">Foto, Scan oder Exposé hochladen, oder nur beschreiben, was du brauchst.</p>
        <button className="dropzone" onClick={() => fileRef.current?.click()} disabled={!!busy}>
          {preview ? <img src={preview} alt="Gewählter Grundriss" /> : <Icon name="image" size={28} />}
          <span>{file ? file.name : 'Bild wählen'}</span>
        </button>
        {file && (
          <button className="btn sm ghost" onClick={() => setFile(null)} disabled={!!busy}>
            Bild entfernen
          </button>
        )}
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
          <span>Wohnfläche (optional)</span>
          <span className="num">
            <input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} placeholder="z. B. 72" aria-label="Wohnfläche in Quadratmetern" />
            <em>m²</em>
          </span>
        </label>
        <textarea
          className="text-input textarea"
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={file ? 'Hinweise, z. B. „Küche ist 3,40 m breit“' : 'z. B. „3-Zimmer-Wohnung, 75 m², offene Küche, Bad mit Fenster“'}
          aria-label="Hinweise oder Beschreibung"
        />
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
        <button className="btn primary" disabled={!!busy || (!file && !text.trim())} onClick={recognize}>
          <Icon name="sparkle" size={16} /> {file ? 'Grundriss erkennen' : 'Grundriss entwerfen'}
        </button>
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
              placeholder="Wünsche, z. B. „gemütlich, Platz für 6 Personen am Esstisch“"
              aria-label="Wünsche zur Einrichtung"
            />
            <div className="field">
              <span>Vorhandene Möbel behalten</span>
              <button className="switch" role="switch" aria-checked={keep} aria-label="Vorhandene Möbel behalten" onClick={() => setKeep(!keep)} />
            </div>
            <button className="btn primary" disabled={!!busy || !roomId} onClick={furnish}>
              <Icon name="sofa" size={16} /> Mit KI einrichten
            </button>
          </>
        )}
      </div>
      <p className="muted" style={{ fontSize: 12 }}>
        Modell: Claude Opus 5.5 · {project.floors.length > 1 ? `Etage „${floor.name}“ · ` : ''}Schlüssel unter Einstellungen änderbar.
      </p>
    </>
  );
}
