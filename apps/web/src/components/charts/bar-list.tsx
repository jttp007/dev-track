import { Link } from 'react-router';
import { formatNumber } from '@/lib/format';

/** Counts by name, each opening the records behind it. */
export function BarList({ rows, label }: { rows: { id: string; name: string; count: number; to: string }[]; label: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <ul aria-label={label} className="space-y-1">
      {rows.map((r) => (
        <li key={r.id}>
          <Link to={r.to} className="-mx-2 grid grid-cols-[minmax(0,8rem)_1fr_auto] items-center gap-3 rounded-control px-2 py-1.5 hover:bg-raised">
            <span className="truncate">{r.name}</span>
            <span className="h-2.5"><span className="block h-full min-w-1 rounded-r-[4px] bg-series-1" style={{ width: `${(r.count / max) * 100}%`, background: 'var(--color-series-1)' }} /></span>
            <span className="font-medium tabular-nums">{formatNumber(r.count)}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
