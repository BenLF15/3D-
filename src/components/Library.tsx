import { CATALOG, type CatalogItem } from '../model/catalog';
import { projectBounds, snap, uid } from '../model/geometry';
import { useEditor } from '../model/store';
import { FurnitureSymbol } from './furnitureSymbols';
import { planViewCenter } from './PlanView';

export function Library({ onPlaced }: { onPlaced?: () => void }) {
  const groups = CATALOG.reduce<Record<string, CatalogItem[]>>((acc, c) => {
    (acc[c.category] ??= []).push(c);
    return acc;
  }, {});

  const place = (c: CatalogItem) => {
    const { project, mode, apply, select, showToast } = useEditor.getState();
    if (!project) return;
    let at = mode === 'plan' ? planViewCenter.current : null;
    if (!at) {
      const b = projectBounds(project);
      at = b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : { x: 0, y: 0 };
    }
    const id = uid('f');
    apply((d) =>
      void d.furniture.push({ id, type: c.type, name: c.name, x: snap(at.x, 0.05), y: snap(at.y, 0.05), w: c.w, d: c.d, h: c.h, rotation: 0, color: c.color }),
    );
    select({ kind: 'furniture', id });
    showToast(`${c.name} platziert${mode === 'plan' ? ' – jetzt an die richtige Stelle ziehen' : ''}`);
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
