import { centroid, floorBounds, polygonArea } from '../model/geometry';
import type { Project } from '../model/types';

/** Static, labelled floor plan preview used on project cards. */
export function PlanThumb({ project }: { project: Project }) {
  const floor = project.floors[0];
  const b = floorBounds(floor);
  if (!b) {
    return (
      <svg viewBox="0 0 160 100" role="img" aria-label="Leerer Grundriss">
        <rect x="40" y="20" width="80" height="60" rx="4" fill="none" stroke="var(--line-strong)" strokeDasharray="4 4" />
      </svg>
    );
  }
  const pad = 0.6;
  const w = b.maxX - b.minX + pad * 2;
  const h = b.maxY - b.minY + pad * 2;
  const fs = Math.max(w, h) / 30;
  return (
    <svg viewBox={`${b.minX - pad} ${b.minY - pad} ${w} ${h}`} role="img" aria-label={`Grundriss ${project.name}`}>
      {floor.rooms.map((r) => (
        <polygon key={r.id} points={r.points.map((p) => `${p.x},${p.y}`).join(' ')} fill={r.color} />
      ))}
      {floor.walls.map((wl) => (
        <line key={wl.id} x1={wl.a.x} y1={wl.a.y} x2={wl.b.x} y2={wl.b.y} stroke="#2b2724" strokeWidth={Math.max(wl.thickness, 0.1)} strokeLinecap="square" />
      ))}
      {floor.rooms.map((r) => {
        if (polygonArea(r.points) < 3) return null;
        const c = centroid(r.points);
        return (
          <text key={r.id} x={c.x} y={c.y} fontSize={fs} textAnchor="middle" dominantBaseline="middle" fill="#3b3632" fontFamily="Inter, sans-serif" fontWeight={600}>
            {r.name}
          </text>
        );
      })}
    </svg>
  );
}
