import { ChartColumn, Table2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Card } from '../ui/card';
import { IconButton } from '../ui/button';
import { DataTable, type Column } from '../ui/table';

/** A chart always comes with its data as a table, so no value depends on seeing colors or hovering. */
export function ChartCard<T>({ title, description, columns, rows, rowKey, children, className, footer }: {
  title: string; description?: ReactNode; columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; children: ReactNode; className?: string; footer?: ReactNode;
}) {
  const [table, setTable] = useState(false);
  return (
    <Card title={title} className={className} action={<IconButton icon={table ? ChartColumn : Table2} label={table ? `Show ${title} as a chart` : `Show ${title} as a table`} onClick={() => setTable(!table)} />}>
      {description && <p className="-mt-4 mb-4 max-w-[70ch] text-[13px] text-muted">{description}</p>}
      {table ? <div className="-mx-5 max-h-80 overflow-y-auto"><DataTable caption={title} columns={columns} rows={rows} rowKey={rowKey} /></div> : children}
      {footer}
    </Card>
  );
}
