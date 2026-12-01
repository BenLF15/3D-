import { CATALOG, type CatalogItem } from '../model/catalog';
import { SLAB, floorBounds, snap, uid } from '../model/geometry';
import { activeFloor, useEditor } from '../model/store';
import { FurnitureSymbol } from './furnitureSymbols';
import { planViewCenter } from './PlanView';

export function Library({ onPlaced }: { onPlaced?: () => void }) {
  const groups = CATALOG.reduce<Record<string, CatalogItem[]>>((acc, c) => {
    (acc[c.category] ??= []).push(c);
    return acc;
  }, {});

  const place = (c: CatalogItem) => {
    const st = useEditor.getState();
    const { project, mode, applyFloor, select, showToast } = st;
    if (!project) return;
    const floor = activeFloor(st);
    let at = mode === 'plan' ? planViewCenter.current : null;
    if (!at) {
      const b = floorBounds(floor);
      at = b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : { x: 0, y: 0 };
    }
    const id = uid('f');
    const h = c.type === 'stairs' ? floor.height + SLAB : c.h;
    applyFloor((d) =>
      void d.furniture.push({ id, type: c.type, name: c.name, x: snap(at.x, 0.05), y: snap(at.y, 0.05), w: c.w, d: c.d, h, rotation: 0, color: c.color }),
    );
    select({ kind: 'furniture', id });
    if (c.type === 'stairs' && st.floorIndex === project.floors.length - 1)
      showToast('Treppe platziert – lege darüber eine neue Etage an, damit sie hinaufführt');
    else showToast(`${c.name} platziert${mode === 'plan' ? ' – jetzt an die richtige Stelle ziehen' : ''}`);
    onPlaced?.();
  };

  return (
    <>
      <div className="eyebrow">Möbel</div>
      <h3 className="panel-title">Einrichten</h3>
      {Object.entries(groups).map(([cat, items]) => (
        <div key={cat}>
          <div className="eyebrow lib-cat">{cat}</div>
          <div className="lib-grid">
            {items.map((c) => {
              const m = Math.max(c.w, c.d) * 1.15;
              return (
                <button key={c.type} className="lib-item" onClick={() => place(c)}>
                  <svg viewBox={`${-m / 2} ${-m / 2} ${m} ${m}`} aria-hidden>
                    <FurnitureSymbol type={c.type} w={c.w} d={c.d} color={c.color} />
                  </svg>
                  {c.name}
                  <small>
                    {Math.round(c.w * 100)} × {Math.round(c.d * 100)} cm
                  </small>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}
