import type { FurnitureType } from '../model/types';

/**
 * Plan-view symbol for a furniture piece, drawn in a local box of w×d centred at the origin
 * (meters). Front of the piece faces +y (down in plan when rotation = 0).
 */
export function FurnitureSymbol({ type, w, d, color }: { type: FurnitureType; w: number; d: number; color: string }) {
  const x = -w / 2;
  const y = -d / 2;
  const stroke = 'var(--wall)';
  const sw = { stroke, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const, fill: 'none' };
  const body = <rect x={x} y={y} width={w} height={d} rx={Math.min(w, d) * 0.08} fill={color} {...{ stroke, strokeWidth: 1.2, vectorEffect: 'non-scaling-stroke' }} />;

  switch (type) {
    case 'sofa':
    case 'armchair': {
      const back = d * 0.25;
      const arm = Math.min(w * 0.12, 0.2);
      return (
        <g>
          {body}
          <rect x={x} y={y} width={w} height={back} {...sw} />
          <rect x={x} y={y + back} width={arm} height={d - back} {...sw} />
          <rect x={-x - arm} y={y + back} width={arm} height={d - back} {...sw} />
          {type === 'sofa' && <line x1={0} y1={y + back} x2={0} y2={-y} {...sw} />}
        </g>
      );
    }
    case 'bed':
    case 'bedSingle': {
      const pillows = type === 'bed' ? 2 : 1;
      const pw = (w - 0.15 * (pillows + 1)) / pillows;
      return (
        <g>
          {body}
          {Array.from({ length: pillows }, (_, i) => (
            <rect key={i} x={x + 0.15 + i * (pw + 0.15)} y={y + 0.1} width={pw} height={0.32} rx={0.06} fill="var(--surface)" {...{ stroke, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />
          ))}
          <line x1={x} y1={y + 0.55} x2={-x} y2={y + 0.55} {...sw} />
        </g>
      );
    }
    case 'table':
    case 'desk':
      return body;
    case 'chair':
      return (
        <g>
          {body}
          <line x1={x} y1={y + d * 0.2} x2={-x} y2={y + d * 0.2} {...sw} />
        </g>
      );
    case 'wardrobe':
    case 'shelf':
    case 'tv': {
      const n = Math.max(1, Math.round(w / 0.5));
      return (
        <g>
          {body}
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x + ((i + 1) * w) / n} y1={y} x2={x + ((i + 1) * w) / n} y2={-y} {...sw} />
          ))}
          {type === 'wardrobe' && <line x1={x} y1={-y - 0.04} x2={-x} y2={-y - 0.04} {...sw} />}
        </g>
      );
    }
    case 'kitchen':
      return (
        <g>
          {body}
          <rect x={x + w * 0.15} y={y + d * 0.2} width={w * 0.22} height={d * 0.55} rx={0.05} {...sw} />
          <circle cx={x + w * 0.62} cy={0} r={d * 0.14} {...sw} />
          <circle cx={x + w * 0.8} cy={0} r={d * 0.14} {...sw} />
        </g>
      );
    case 'fridge':
      return (
        <g>
          {body}
          <line x1={x} y1={-y - 0.06} x2={-x} y2={-y - 0.06} {...sw} />
        </g>
      );
    case 'bathtub':
      return (
        <g>
          {body}
          <rect x={x + 0.08} y={y + 0.08} width={w - 0.16} height={d - 0.16} rx={0.25} {...sw} />
        </g>
      );
    case 'shower':
      return (
        <g>
          {body}
          <line x1={x} y1={y} x2={-x} y2={-y} {...sw} />
          <line x1={-x} y1={y} x2={x} y2={-y} {...sw} />
        </g>
      );
    case 'toilet':
      return (
        <g>
          <rect x={x} y={y} width={w} height={d * 0.3} rx={0.03} fill={color} {...{ stroke, strokeWidth: 1.2, vectorEffect: 'non-scaling-stroke' }} />
          <ellipse cx={0} cy={y + d * 0.3 + (d * 0.7) / 2} rx={w / 2} ry={(d * 0.7) / 2} fill={color} {...{ stroke, strokeWidth: 1.2, vectorEffect: 'non-scaling-stroke' }} />
        </g>
      );
    case 'sink':
      return (
        <g>
          {body}
          <ellipse cx={0} cy={0.03} rx={w * 0.32} ry={d * 0.3} {...sw} />
        </g>
      );
    case 'plant':
      return (
        <g>
          <circle r={Math.min(w, d) / 2} fill={color} {...{ stroke, strokeWidth: 1.2, vectorEffect: 'non-scaling-stroke' }} />
          <circle r={Math.min(w, d) / 4} {...sw} />
        </g>
      );
    case 'lamp':
      return (
        <g>
          <circle r={Math.min(w, d) / 2} fill="var(--surface)" {...{ stroke, strokeWidth: 1.2, vectorEffect: 'non-scaling-stroke' }} />
          <circle r={Math.min(w, d) / 6} fill={color} />
        </g>
      );
    case 'stairs': {
      // Bottom step at the front (+y), climbing toward the back (−y); arrow shows the way up.
      const steps = Math.max(4, Math.round(d / 0.27));
      const run = d / steps;
      return (
        <g>
          <rect x={x} y={y} width={w} height={d} fill={color} opacity={0.85} stroke={stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
          {Array.from({ length: steps - 1 }, (_, i) => (
            <line key={i} x1={x} y1={y + run * (i + 1)} x2={-x} y2={y + run * (i + 1)} {...sw} />
          ))}
          <line x1={0} y1={-y - run / 2} x2={0} y2={y + run} stroke={stroke} strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
          <path d={`M ${-w * 0.18} ${y + run + w * 0.2} L 0 ${y + run} L ${w * 0.18} ${y + run + w * 0.2}`} {...sw} strokeWidth={1.6} />
          <circle cx={0} cy={-y - run / 2} r={Math.min(0.06, w * 0.08)} fill={stroke} />
        </g>
      );
    }
    case 'cornerSofa': {
      const depth = 0.9;
      const back = 0.22;
      const outline = `M ${x} ${y} H ${-x} V ${y + depth} H ${x + depth} V ${-y} H ${x} Z`;
      return (
        <g>
          <path d={outline} fill={color} stroke={stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
          <path d={`M ${x} ${y + back} H ${-x} M ${x + back} ${y} V ${-y}`} {...sw} />
        </g>
      );
    }
    case 'roundTable':
    case 'pouf':
    case 'barStool':
    case 'sideTable':
      return <ellipse rx={w / 2} ry={d / 2} fill={color} stroke={stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />;
    case 'coffeeTable':
    case 'bench':
    case 'nightstand':
      return body;
    case 'sideboard':
    case 'dresser':
    case 'bookcase':
    case 'filingCabinet':
    case 'tallCabinet':
    case 'bathCabinet': {
      const n = Math.max(1, Math.round(w / 0.45));
      return (
        <g>
          {body}
          {Array.from({ length: n - 1 }, (_, i) => (
            <line key={i} x1={x + ((i + 1) * w) / n} y1={y} x2={x + ((i + 1) * w) / n} y2={-y} {...sw} />
          ))}
        </g>
      );
    }
    case 'fireplace':
      return (
        <g>
          {body}
          <path d={`M ${x + w * 0.2} ${-y} Q 0 ${y + d * 0.2} ${-x - w * 0.2} ${-y}`} fill="#e07b39" opacity={0.8} />
        </g>
      );
    case 'piano':
      return (
        <g>
          {body}
          <rect x={x + 0.05} y={-y - d * 0.35} width={w - 0.1} height={d * 0.2} fill="#fff" {...{ stroke, strokeWidth: 1, vectorEffect: 'non-scaling-stroke' }} />
        </g>
      );
    case 'crib':
    case 'bunkBed':
      return (
        <g>
          {body}
          <rect x={x + 0.05} y={y + 0.05} width={w - 0.1} height={d - 0.1} {...sw} />
          {type === 'bunkBed' && <line x1={x} y1={y} x2={-x} y2={-y} {...sw} />}
        </g>
      );
    case 'vanity':
    case 'kitchenIsland':
      return (
        <g>
          {body}
          <line x1={x + 0.04} y1={y + 0.04} x2={-x - 0.04} y2={y + 0.04} {...sw} />
        </g>
      );
    case 'officeChair':
      return (
        <g>
          <circle r={Math.min(w, d) / 2} fill={color} opacity={0.35} />
          <rect x={-0.24} y={-0.22} width={0.48} height={0.46} rx={0.06} fill={color} stroke={stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <line x1={-0.22} y1={y + 0.1} x2={0.22} y2={y + 0.1} {...sw} />
        </g>
      );
    case 'kitchenL': {
      const kd = 0.62;
      return (
        <g>
          <path d={`M ${x} ${y} H ${-x} V ${y + kd} H ${x + kd} V ${-y} H ${x} Z`} fill={color} stroke={stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
          <circle cx={x + kd / 2} cy={0.2} r={0.12} {...sw} />
          <circle cx={x + kd / 2} cy={0.55} r={0.12} {...sw} />
          <rect x={-x - 0.85} y={y + 0.1} width={0.5} height={0.4} rx={0.05} {...sw} />
        </g>
      );
    }
    case 'doubleSink':
      return (
        <g>
          {body}
          <ellipse cx={-w * 0.24} cy={0.03} rx={w * 0.14} ry={d * 0.3} {...sw} />
          <ellipse cx={w * 0.24} cy={0.03} rx={w * 0.14} ry={d * 0.3} {...sw} />
        </g>
      );
    case 'washer':
    case 'dryer':
      return (
        <g>
          {body}
          <circle r={Math.min(w, d) * 0.3} {...sw} />
        </g>
      );
    case 'radiator':
    case 'towelRadiator':
    case 'mirror':
    case 'wallArt':
      return <rect x={x} y={y} width={w} height={Math.max(d, 0.04)} fill={color} stroke={stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />;
    case 'pendant':
      return (
        <g>
          <circle r={Math.min(w, d) / 2} fill="none" stroke={stroke} strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />
          <circle r={0.05} fill={stroke} />
        </g>
      );
    case 'aquarium':
      return (
        <g>
          {body}
          <rect x={x + 0.03} y={y + 0.03} width={w - 0.06} height={d - 0.06} fill="#7fb8d0" opacity={0.6} />
        </g>
      );
    case 'bicycle':
      return (
        <g>
          <line x1={0} y1={y + 0.1} x2={0} y2={-y - 0.1} stroke={color} strokeWidth={3} vectorEffect="non-scaling-stroke" />
          <line x1={-w / 2} y1={y + 0.35} x2={w / 2} y2={y + 0.35} stroke={stroke} strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </g>
      );
    case 'tree':
    case 'bush':
      return (
        <g>
          <circle r={Math.min(w, d) / 2} fill={color} opacity={0.75} stroke={stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          <circle r={Math.min(w, d) / 3.2} fill="none" {...{ stroke, strokeWidth: 0.8, vectorEffect: 'non-scaling-stroke' as const }} opacity={0.5} />
          {type === 'tree' && <circle r={0.12} fill="#6b4f3a" />}
        </g>
      );
    case 'hedge':
      return <rect x={x} y={y} width={w} height={d} rx={d / 2} fill={color} opacity={0.85} stroke={stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" />;
    case 'car':
      return (
        <g>
          <rect x={x} y={y} width={w} height={d} rx={0.35} fill={color} stroke={stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
          <rect x={x + 0.12} y={y + d * 0.28} width={w - 0.24} height={d * 0.42} rx={0.15} fill="#2c3a44" opacity={0.7} />
        </g>
      );
    case 'lounger':
      return (
        <g>
          {body}
          <line x1={x} y1={y + d * 0.35} x2={-x} y2={y + d * 0.35} {...sw} />
        </g>
      );
    case 'parasol':
      return (
        <g>
          <polygon points={Array.from({ length: 8 }, (_, i) => `${(Math.cos((i * Math.PI) / 4) * w) / 2},${(Math.sin((i * Math.PI) / 4) * d) / 2}`).join(' ')} fill={color} opacity={0.8} stroke={stroke} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          {Array.from({ length: 4 }, (_, i) => (
            <line key={i} x1={(Math.cos((i * Math.PI) / 4) * w) / 2} y1={(Math.sin((i * Math.PI) / 4) * d) / 2} x2={(-Math.cos((i * Math.PI) / 4) * w) / 2} y2={(-Math.sin((i * Math.PI) / 4) * d) / 2} {...sw} />
          ))}
        </g>
      );
    case 'bbq':
      return (
        <g>
          {body}
          <rect x={x + w * 0.2} y={y + 0.05} width={w * 0.6} height={d - 0.1} {...sw} />
        </g>
      );
    case 'pool':
      return (
        <g>
          <rect x={x} y={y} width={w} height={d} rx={0.2} fill="#e9e3da" stroke={stroke} strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
          <rect x={x + 0.15} y={y + 0.15} width={w - 0.3} height={d - 0.3} rx={0.12} fill={color} />
        </g>
      );
    case 'rug':
      return <rect x={x} y={y} width={w} height={d} rx={0.05} fill={color} opacity={0.8} stroke={stroke} strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />;
    default:
      return body;
  }
}
