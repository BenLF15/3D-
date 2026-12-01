import { useState } from 'react';
import { uid } from '../model/geometry';
import { FLOOR_NAMES, emptyFloor } from '../model/sample';
import { useEditor } from '../model/store';
import type { Floor } from '../model/types';
import { Icon } from './Icon';

export function floorShort(f: Floor, i: number) {
  const n = f.name.toLowerCase();
  if (n.startsWith('erdgeschoss')) return 'EG';
  if (n.startsWith('dach')) return 'DG';
  if (n.startsWith('keller') || n.startsWith('unter')) return 'KG';
  const m = n.match(/^(\d+)\.\s*ober/);
  if (m) return `${m[1]}. OG`;
  if (n.startsWith('ober')) return 'OG';
  return f.name.length > 10 ? `${f.name.slice(0, 9)}…` : f.name || `E${i}`;
}

/** Storey switcher with add / remove. */
export function FloorBar() {
  const project = useEditor((s) => s.project)!;
  const floorIndex = useEditor((s) => s.floorIndex);
  const { apply, setFloor, showToast } = useEditor.getState();
  const [menu, setMenu] = useState(false);

  const addFloor = (copyOuter: boolean) => {
    setMenu(false);
    const top = project.floors[project.floors.length - 1];
    const used = new Set(project.floors.map((f) => f.name));
    const name = FLOOR_NAMES.find((n) => !used.has(n)) ?? `Etage ${project.floors.length + 1}`;
    const f = emptyFloor(name, top.height);
    if (copyOuter) {
      // Outer walls are the thick ones; copy them so the new storey starts with the same footprint.
      const maxT = Math.max(0, ...top.walls.map((w) => w.thickness));
      f.walls = top.walls.filter((w) => w.thickness >= maxT - 0.001 && maxT >= 0.15).map((w) => ({ ...w, id: uid('w'), a: { ...w.a }, b: { ...w.b }, height: top.height }));
    }
    apply((d) => void d.floors.push(f));
    setFloor(project.floors.length);
    showToast(`${name} angelegt`);
  };

  const removeFloor = () => {
    setMenu(false);
    if (project.floors.length < 2) return;
    const f = project.floors[floorIndex];
    if (!confirm(`„${f.name}“ mit allen Räumen und Möbeln löschen?`)) return;
    apply((d) => void d.floors.splice(floorIndex, 1));
    setFloor(Math.max(0, floorIndex - 1));
  };

  return (
    <div className="floorbar" role="group" aria-label="Etagen">
      {[...project.floors.keys()].reverse().map((i) => (
        <button key={project.floors[i].id} className="chip" aria-pressed={i === floorIndex} onClick={() => setFloor(i)} title={project.floors[i].name}>
          {floorShort(project.floors[i], i)}
        </button>
      ))}
      <div style={{ position: 'relative' }}>
        <button className="chip" aria-label="Etagen verwalten" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
          <Icon name="plus" size={15} />
        </button>
        {menu && (
          <div className="menu" role="menu" style={{ left: 0, top: 40 }}>
            <button role="menuitem" onClick={() => addFloor(true)}>
              <Icon name="layers" /> Etage darüber (Außenwände übernehmen)
            </button>
            <button role="menuitem" onClick={() => addFloor(false)}>
              <Icon name="plus" /> Leere Etage darüber
            </button>
            {project.floors.length > 1 && (
              <button role="menuitem" className="danger" onClick={removeFloor}>
                <Icon name="trash" /> „{project.floors[floorIndex].name}“ löschen
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
