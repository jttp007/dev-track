import type { ReactNode } from 'react';

export interface Column<T> { header: string; cell: (row: T) => ReactNode; className?: string; hideBelow?: 'md' | 'lg' | 'xl'; numeric?: boolean }
const hide = { md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' };

/** On narrow screens the less important columns are left out; the first column carries the link to everything else. */
export function DataTable<T>({ caption, columns, rows, rowKey }: { caption: string; columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string }) {
  const look = (c: Column<T>) => `${c.hideBelow ? hide[c.hideBelow] : ''} ${c.numeric ? 'text-right tabular-nums' : 'text-left'} ${c.className ?? ''}`;
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full border-collapse">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-[13px] text-muted">
            {columns.map((c) => <th key={c.header} scope="col" className={`px-2 py-2.5 font-medium sm:px-3 whitespace-nowrap first:pl-5 last:pr-5 ${look(c)}`}>{c.header}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className="border-b border-border last:border-0 hover:bg-raised/50">
              {columns.map((c) => <td key={c.header} className={`px-2 py-2.5 first:pl-5 last:pr-5 sm:px-3 ${look(c)}`}>{c.cell(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
