import type { Burndown } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { ChartCard } from '@/components/charts/chart-card';
import { LineChart } from '@/components/charts/charts';
import { useGet } from '@/lib/api';
import { formatDay } from '@/lib/format';

/** Points when the plan was estimated, otherwise tasks. */
export function BurndownCard({ sprintId }: { sprintId: string }) {
  const { at } = useWorkspace();
  const { data } = useGet<Burndown>(at(`/sprints/${sprintId}/burndown`));
  if (!data?.days.length) return null;
  const unit = data.days[0]!.scope!.points > 0 ? 'points' : 'tasks';
  const rows = data.days.map((d) => ({ date: d.date, remaining: d.remaining?.[unit] ?? null, scope: d.scope?.[unit] ?? null, ideal: Math.round(d.ideal[unit] * 10) / 10 }));
  const day = (date: string) => (date === rows[0]!.date ? 'Start' : formatDay(date));
  return (
    <ChartCard title={unit === 'points' ? 'Points left per day' : 'Tasks left per day'} rows={rows} rowKey={(r) => r.date} columns={[
      { header: 'End of', cell: (r) => day(r.date) }, { header: 'Left', cell: (r) => r.remaining ?? '', numeric: true }, { header: 'In the sprint', cell: (r) => r.scope ?? '', numeric: true }, { header: 'Even pace', cell: (r) => r.ideal, numeric: true },
    ]}>
      <LineChart label="Unfinished work at the end of each day" data={rows} x="date" height={240} formatX={day} series={[{ key: 'remaining', label: 'Left', color: 1 }, { key: 'scope', label: 'In the sprint', color: 2 }, { key: 'ideal', label: 'Even pace', color: 'muted' }]} />
    </ChartCard>
  );
}
