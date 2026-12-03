import { useEffect, useRef, useState } from 'react';
import { FLOOR_LABELS, ROOM_COLORS, ROOM_PRESETS } from '../model/catalog';
import { clampOpening, formatArea, polygonArea, totalArea, uid, wallLength } from '../model/geometry';
import { useEditor, useFloor } from '../model/store';
import type { Floor, FloorMaterial, Project, Room } from '../model/types';
import { Icon } from './Icon';
import { SiteSection } from './SiteSection';

function NumberField({
  label,
  value,
  onCommit,
  unit = 'm',
  step = 0.01,
  min = 0,
  max = 100,
  digits = 2,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  digits?: number;
}) {
  const [text, setText] = useState(value.toFixed(digits));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(value.toFixed(digits));
  }, [value, digits]);
  const commit = () => {
    const v = parseFloat(text.replace(',', '.'));
    if (Number.isFinite(v)) {
      const c = Math.max(min, Math.min(max, v));
      if (Math.abs(c - value) > 1e-9) onCommit(c);
      setText(c.toFixed(digits));
    } else setText(value.toFixed(digits));
  };
  return (
    <label className="field">
      <span>{label}</span>
      <span className="num">
        <input
          inputMode="decimal"
          value={text}
          step={step}
          onFocus={(e) => {
            focused.current = true;
            e.target.select();
          }}
          onBlur={() => {
            focused.current = false;
            commit();
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const v = Math.max(min, Math.min(max, value + (e.key === 'ArrowUp' ? step : -step)));
              onCommit(v);
            }
          }}
        />
        <em>{unit}</em>
      </span>
    </label>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <button className="switch" role="switch" aria-checked={value} aria-label={label} onClick={() => onChange(!value)} />
    </div>
  );
}

export function Inspector({ isMobile }: { isMobile: boolean }) {
  const project = useEditor((s) => s.project)!;
  const floor = useFloor();
  const selection = useEditor((s) => s.selection);
  const { applyFloor: apply, deleteSelection, select } = useEditor.getState();

  if (selection?.kind === 'wall') {
    const w = floor.walls.find((x) => x.id === selection.id);
    if (w) {
      const L = wallLength(w);
      const setLen = (nl: number) =>
        apply((d) => {
          const ww = d.walls.find((x) => x.id === w.id)!;
          const dx = (ww.b.x - ww.a.x) / L;
          const dy = (ww.b.y - ww.a.y) / L;
          ww.b = { x: ww.a.x + dx * nl, y: ww.a.y + dy * nl };
        });
      const ops = floor.openings.filter((o) => o.wallId === w.id);
      return (
        <>
          <div className="eyebrow">Wand</div>
          <h3 className="panel-title">Wand · {L.toFixed(2).replace('.', ',')} m</h3>
          <div className="section">
            <NumberField label="Länge" value={L} min={0.2} max={50} onCommit={setLen} />
            <NumberField label="Stärke" value={w.thickness} min={0.04} max={1} onCommit={(v) => apply((d) => void (d.walls.find((x) => x.id === w.id)!.thickness = v))} />
            <NumberField label="Höhe" value={w.height} min={0.5} max={6} onCommit={(v) => apply((d) => void (d.walls.find((x) => x.id === w.id)!.height = v))} />
            <p className="muted">Die Endpunkte im Plan ziehen, um die Wand zu verlängern. Die Wand selbst ziehen, um sie parallel zu verschieben.</p>
          </div>
          <div className="section">
            <h4 className="eyebrow">Öffnungen ({ops.length})</h4>
            <div className="row-actions">
              <button className="btn sm" onClick={() => addOpening(floor, w.id, 'door')}>
                <Icon name="door" size={16} /> Tür
              </button>
              <button className="btn sm" onClick={() => addOpening(floor, w.id, 'window')}>
                <Icon name="window" size={16} /> Fenster
              </button>
            </div>
          </div>
          <div className="row-actions">
            <button className="btn danger" onClick={deleteSelection}>
              <Icon name="trash" size={16} /> Wand löschen
            </button>
          </div>
        </>
      );
    }
  }

  if (selection?.kind === 'opening') {
    const o = floor.openings.find((x) => x.id === selection.id);
    const w = o && floor.walls.find((x) => x.id === o.wallId);
    if (o && w) {
      const upd = (patch: Partial<typeof o>) =>
        apply((d) => {
          const oo = d.openings.find((x) => x.id === o.id)!;
          Object.assign(oo, clampOpening({ ...oo, ...patch }, w));
        });
      const isDoor = o.kind === 'door';
      return (
        <>
          <div className="eyebrow">{isDoor ? 'Tür' : 'Fenster'}</div>
          <h3 className="panel-title">{isDoor ? 'Tür' : 'Fenster'}</h3>
          <div className="section">
            <div className="field">
              <span>Typ</span>
              <div className="segmented">
                <button aria-pressed={isDoor} onClick={() => upd({ kind: 'door', sill: 0, height: 2.05 })}>
                  Tür
                </button>
                <button aria-pressed={!isDoor} onClick={() => upd({ kind: 'window', sill: 0.85, height: 1.35 })}>
                  Fenster
                </button>
              </div>
            </div>
            <NumberField label="Breite" value={o.width} min={0.3} max={6} onCommit={(v) => upd({ width: v })} />
            <NumberField label="Höhe" value={o.height} min={0.3} max={w.height} onCommit={(v) => upd({ height: Math.min(v, w.height - o.sill) })} />
            {!isDoor && <NumberField label="Brüstung" value={o.sill} min={0} max={w.height - 0.3} onCommit={(v) => upd({ sill: v, height: Math.min(o.height, w.height - v) })} />}
            <NumberField label="Abstand Wandanfang" value={o.offset - o.width / 2} min={0} max={wallLength(w)} onCommit={(v) => upd({ offset: v + o.width / 2 })} />
            {isDoor && <Toggle label="Aufschlag umkehren" value={o.flip} onChange={(v) => upd({ flip: v })} />}
          </div>
          <button className="btn danger" onClick={deleteSelection}>
            <Icon name="trash" size={16} /> Entfernen
          </button>
        </>
      );
    }
  }

  if (selection?.kind === 'room') {
    const r = floor.rooms.find((x) => x.id === selection.id);
    if (r) {
      const upd = (fn: (rr: Room) => void) => apply((d) => fn(d.rooms.find((x) => x.id === r.id)!));
      return (
        <>
          <div className="eyebrow">Raum</div>
          <h3 className="panel-title">{r.name}</h3>
          <div className="section">
            <label className="field" style={{ display: 'block' }}>
              <span className="sr-only">Name</span>
              <input className="text-input" value={r.name} onChange={(e) => useEditor.getState().mutateFloor((d) => void (d.rooms.find((x) => x.id === r.id)!.name = e.target.value))} onFocus={() => useEditor.getState().checkpoint()} aria-label="Raumname" />
            </label>
            <div className="chips-wrap" style={{ marginTop: 10 }}>
              {ROOM_PRESETS.slice(0, 8).map((n) => (
                <button key={n} className="chip" onClick={() => upd((rr) => void (rr.name = n))}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          <div className="section">
            <div className="stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <div className="stat">
                <b>{formatArea(polygonArea(r.points))}</b>
                <small>Fläche</small>
              </div>
              <div className="stat">
                <b>{r.points.length}</b>
                <small>Ecken</small>
              </div>
            </div>
          </div>
          <div className="section">
            <h4 className="eyebrow">Farbe im Plan</h4>
            <div className="swatches">
              {ROOM_COLORS.map((c) => (
                <button key={c} className="swatch" style={{ background: c }} aria-pressed={r.color === c} aria-label={`Farbe ${c}`} onClick={() => upd((rr) => void (rr.color = c))} />
              ))}
            </div>
          </div>
          <div className="section">
            <h4 className="eyebrow">Bodenbelag</h4>
            <div className="chips-wrap">
              {(Object.keys(FLOOR_LABELS) as FloorMaterial[]).map((k) => (
                <button key={k} className="chip" aria-pressed={r.floor === k} onClick={() => upd((rr) => void (rr.floor = k))}>
                  {FLOOR_LABELS[k]}
                </button>
              ))}
            </div>
          </div>
          <button className="btn danger" onClick={deleteSelection}>
            <Icon name="trash" size={16} /> Raum entfernen
          </button>
          <p className="muted">Entfernt nur die Bodenfläche, die Wände bleiben erhalten.</p>
        </>
      );
    }
  }

  if (selection?.kind === 'furniture') {
    const f = floor.furniture.find((x) => x.id === selection.id);
    if (f) {
      const upd = (patch: Partial<typeof f>) => apply((d) => void Object.assign(d.furniture.find((x) => x.id === f.id)!, patch));
      return (
        <>
          <div className="eyebrow">Möbel</div>
          <h3 className="panel-title">{f.name}</h3>
          <div className="section">
            <NumberField label="Breite" value={f.w} min={0.1} max={8} onCommit={(v) => upd({ w: v })} />
            <NumberField label="Tiefe" value={f.d} min={0.1} max={8} onCommit={(v) => upd({ d: v })} />
            <NumberField label="Höhe" value={f.h} min={0.01} max={3} onCommit={(v) => upd({ h: v })} />
            <NumberField label="Drehung" value={f.rotation} unit="°" min={-360} max={360} step={15} digits={0} onCommit={(v) => upd({ rotation: ((v % 360) + 360) % 360 })} />
            <div className="row-actions">
              <button className="btn sm" onClick={() => upd({ rotation: (f.rotation + 270) % 360 })}>
                <Icon name="rotate" size={16} /> −90°
              </button>
              <button className="btn sm" onClick={() => upd({ rotation: (f.rotation + 90) % 360 })}>
                <Icon name="rotate" size={16} /> +90°
              </button>
            </div>
          </div>
          <div className="section">
            <h4 className="eyebrow">Farbe</h4>
            <div className="field">
              <span>Farbton</span>
              <input type="color" value={f.color} onChange={(e) => upd({ color: e.target.value })} aria-label="Farbe wählen" style={{ width: 52, height: 36, border: 0, background: 'none' }} />
            </div>
          </div>
          <div className="row-actions">
            <button
              className="btn"
              onClick={() => {
                const id = uid('f');
                apply((d) => void d.furniture.push({ ...f, id, x: f.x + 0.3, y: f.y + 0.3 }));
                select({ kind: 'furniture', id });
              }}>
              <Icon name="copy" size={16} /> Duplizieren
            </button>
            <button className="btn danger" onClick={deleteSelection}>
              <Icon name="trash" size={16} /> Löschen
            </button>
          </div>
          <p className="muted">{isMobile ? 'Im Plan mit dem Finger verschieben.' : 'Im Plan ziehen · Q/E drehen · Entf löscht · Strg+D dupliziert'}</p>
        </>
      );
    }
  }

  return <ProjectSettings project={project} floor={floor} isMobile={isMobile} />;
}

function addOpening(floor: Floor, wallId: string, kind: 'door' | 'window') {
  const w = floor.walls.find((x) => x.id === wallId)!;
  const id = uid('o');
  const o = clampOpening(
    { id, wallId, kind, offset: wallLength(w) / 2, width: kind === 'door' ? 0.9 : 1.2, height: kind === 'door' ? 2.05 : 1.35, sill: kind === 'door' ? 0 : 0.85, flip: false },
    w,
  );
  useEditor.getState().applyFloor((d) => void d.openings.push(o));
  useEditor.getState().select({ kind: 'opening', id });
}

function ProjectSettings({ project, floor, isMobile }: { project: Project; floor: Floor; isMobile: boolean }) {
  const { apply, applyFloor, showToast } = useEditor.getState();
  const floorIndex = useEditor((st) => st.floorIndex);
  const s = project.settings;
  const set = (patch: Partial<typeof s>) => apply((d) => void Object.assign(d.settings, patch));
  const fileRef = useRef<HTMLInputElement>(null);

  const loadUnderlay = (file: File) => {
    if (file.size > 3_000_000) {
      showToast('Bild ist zu groß (max. 3 MB)');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      applyFloor((d) => {
        d.underlay = { src: String(reader.result), x: 0, y: 0, width: 12, opacity: 0.5 };
      });
      showToast('Vorlage eingeblendet – Breite anpassen, bis die Maße passen');
    };
    reader.readAsDataURL(file);
  };

  return (
    <>
      <div className="eyebrow">Etage {floorIndex + 1} von {project.floors.length}</div>
      <h3 className="panel-title">{floor.name}</h3>
      <div className="section">
        <div className="stats">
          <div className="stat">
            <b>{floor.rooms.length}</b>
            <small>Räume</small>
          </div>
          <div className="stat">
            <b>{totalArea(floor.rooms).toFixed(1).replace('.', ',')}</b>
            <small>m²</small>
          </div>
          <div className="stat">
            <b>{floor.furniture.length}</b>
            <small>Möbel</small>
          </div>
        </div>
        <p className="muted" style={{ marginTop: 12 }}>
          Nichts ausgewählt. {isMobile ? 'Tippe' : 'Klicke'} auf eine Wand, einen Raum oder ein Möbelstück, um es zu bearbeiten.
        </p>
      </div>
      <div className="section">
        <h4 className="eyebrow">Etage</h4>
        <label className="field" style={{ display: 'block' }}>
          <span className="sr-only">Name der Etage</span>
          <input
            className="text-input"
            aria-label="Name der Etage"
            value={floor.name}
            onFocus={() => useEditor.getState().checkpoint()}
            onChange={(e) => useEditor.getState().mutateFloor((d) => void (d.name = e.target.value))}
          />
        </label>
        <NumberField
          label="Raumhöhe"
          value={floor.height}
          min={1.8}
          max={6}
          onCommit={(v) =>
            applyFloor((d) => {
              d.height = v;
              d.walls.forEach((w) => (w.height = v));
              d.furniture.forEach((f) => f.type === 'stairs' && (f.h = v + 0.2));
            })
          }
        />
        <p className="muted">Gilt für alle Wände dieser Etage. Treppen passen ihre Höhe automatisch an.</p>
      </div>
      <div className="section">
        <h4 className="eyebrow">Grundstück & Bewegungsrahmen</h4>
        <NumberField label="Abstand rund ums Haus" value={s.plotMargin ?? 10} min={2} max={60} step={1} digits={0} onCommit={(v) => set({ plotMargin: v })} />
        <Toggle label="Hecke als Grundstücksgrenze" value={s.plotFence ?? true} onChange={(v) => set({ plotFence: v })} />
        <p className="muted">In 3D bleibt die Kamera auf dem Grundstück, und in der Begehung kannst du dich nur innerhalb dieses Rahmens bewegen.</p>
      </div>
      <SiteSection project={project} />
      <div className="section">
        <h4 className="eyebrow">Neue Wände</h4>
        <NumberField label="Wandstärke" value={s.wallThickness} min={0.04} max={0.8} onCommit={(v) => set({ wallThickness: v })} />
      </div>
      <div className="section">
        <h4 className="eyebrow">Anzeige</h4>
        <Toggle label="Maße anzeigen" value={s.showDimensions} onChange={(v) => set({ showDimensions: v })} />
        <div className="field">
          <span>Raster</span>
          <div className="segmented">
            {[0.05, 0.1, 0.25, 0.5].map((g) => (
              <button key={g} aria-pressed={s.grid === g} onClick={() => set({ grid: g })}>
                {Math.round(g * 100)}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="section">
        <h4 className="eyebrow">Grundriss-Vorlage</h4>
        <p className="muted">Foto, Scan oder Exposé einblenden und darüber nachzeichnen.</p>
        {floor.underlay ? (
          <>
            <NumberField label="Bildbreite" value={floor.underlay.width} min={1} max={100} onCommit={(v) => applyFloor((d) => void (d.underlay!.width = v))} />
            <NumberField label="Versatz X" value={floor.underlay.x} min={-100} max={100} onCommit={(v) => applyFloor((d) => void (d.underlay!.x = v))} />
            <NumberField label="Versatz Y" value={floor.underlay.y} min={-100} max={100} onCommit={(v) => applyFloor((d) => void (d.underlay!.y = v))} />
            <NumberField label="Deckkraft" value={floor.underlay.opacity * 100} unit="%" min={5} max={100} step={5} digits={0} onCommit={(v) => applyFloor((d) => void (d.underlay!.opacity = v / 100))} />
            <button className="btn sm danger" onClick={() => applyFloor((d) => void delete d.underlay)}>
              <Icon name="trash" size={16} /> Vorlage entfernen
            </button>
          </>
        ) : (
          <button className="btn sm" onClick={() => fileRef.current?.click()}>
            <Icon name="image" size={16} /> Bild wählen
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
            if (f) loadUnderlay(f);
          }}
        />
      </div>
    </>
  );
}
