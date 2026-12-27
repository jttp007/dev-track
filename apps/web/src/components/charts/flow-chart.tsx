import { formatNumber } from '@/lib/format';
import { colorOf, type Series } from './charts';

export interface FlowNode { id: string; label: string }
interface Placed extends FlowNode { count: number; top: number; height: number }
const HEIGHT = 240;
/** A label needs this much room, however small its share is. */
const ROOM = 46;

function place(nodes: FlowNode[], countOf: (id: string) => number, unit: number): Placed[] {
  let top = 0;
  return nodes.map((n) => ({ ...n, count: countOf(n.id) })).filter((n) => n.count > 0).map((n) => {
    const placed = { ...n, top, height: Math.max(4, n.count * unit) };
    top += Math.max(placed.height + 12, ROOM);
    return placed;
  });
}

/** Two sides joined by bands: what came in on the left, what became of it on the right. Both sides are buttons that narrow the list below. */
export function FlowChart({ sources, targets, links, selected, onSelect, label }: {
  sources: (FlowNode & { color: Series['color'] })[]; targets: FlowNode[]; links: { source: string; target: string; count: number }[];
  selected: string | null; onSelect: (id: string | null) => void; label: string;
}) {
  const total = links.reduce((sum, l) => sum + l.count, 0);
  const unit = HEIGHT / Math.max(1, total);
  const sum = (side: 'source' | 'target') => (id: string) => links.filter((l) => l[side] === id).reduce((n, l) => n + l.count, 0);
  const [left, right] = [place(sources, sum('source'), unit), place(targets, sum('target'), unit)];
  const height = Math.max(...[left, right].map((side) => { const last = side.at(-1); return last ? last.top + Math.max(last.height, ROOM) : 0; }), 0);
  const used = new Map<string, number>();
  const take = (id: string, size: number) => { const from = used.get(id) ?? 0; used.set(id, from + size); return from; };
  const bands = left.flatMap((s) => right.flatMap((t) => {
    const count = links.find((l) => l.source === s.id && l.target === t.id)?.count ?? 0;
    if (!count) return [];
    const size = count * unit;
    const [a, b] = [s.top + take(s.id, size), t.top + take(t.id, size)];
    return [{ s, t, count, path: `M0,${a} C50,${a} 50,${b} 100,${b} L100,${b + size} C50,${b + size} 50,${a + size} 0,${a + size} Z` }];
  }));
  const color = (id: string) => colorOf(sources.find((s) => s.id === id)!);
  const side = (nodes: Placed[], end: 'left' | 'right') => (
    <div className="relative w-28 shrink-0 sm:w-36" style={{ height }}>
      {nodes.map((n) => (
        <button key={n.id} type="button" aria-pressed={selected === n.id} onClick={() => onSelect(selected === n.id ? null : n.id)} style={{ top: n.top, minHeight: ROOM - 4 }}
          className={`absolute inset-x-0 flex flex-col justify-start rounded-control px-2 py-0.5 text-left hover:bg-raised ${selected === n.id ? 'bg-raised' : ''} ${end === 'left' ? 'items-end text-right' : ''}`}>
          <span className="font-semibold tabular-nums">{formatNumber(n.count)}</span><span className="text-[13px] leading-tight text-muted">{n.label}</span>
        </button>
      ))}
    </div>
  );
  return (
    <figure aria-label={label} className="flex items-start">
      {side(left, 'left')}
      <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="min-w-0 flex-1" style={{ height }} aria-hidden>
        {bands.map(({ s, t, path }) => <path key={s.id + t.id} d={path} fill={color(s.id)} opacity={!selected || selected === s.id || selected === t.id ? 0.45 : 0.12} />)}
        {left.map((n) => <rect key={n.id} x={0} y={n.top} width={1} height={n.height} fill={color(n.id)} />)}
        {right.map((n) => <rect key={n.id} x={99} y={n.top} width={1} height={n.height} fill="var(--color-text)" />)}
      </svg>
      {side(right, 'right')}
    </figure>
  );
}
