import { ChartSpline, ExternalLink } from 'lucide-react';
import type { DeliveryTrend, FlowTrend, Freshness, Throughput } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { ChartCard } from '@/components/charts/chart-card';
import { BarChart, LineChart, type Series } from '@/components/charts/charts';
import { Card, KpiCard, PageHeader } from '@/components/ui/card';
import { EmptyState, Loaded } from '@/components/ui/display';
import { DataTable, type Column } from '@/components/ui/table';
import { PeriodFilter, usePeriod } from '@/features/period';
import { query, useGet } from '@/lib/api';
import { formatAgo, formatDateTime, formatDay, formatHours, formatMonth, percent, plural, timeScale } from '@/lib/format';

const nothing = <span className="text-lg text-muted">Not enough data</span>;
const none = <span className="text-muted">No data</span>;
const hours = (h: number | null) => (h === null ? none : formatHours(h));

export function AnalyticsPage() {
  const { at } = useWorkspace();
  const period = usePeriod(182);
  const fresh = useGet<Freshness>(at('/analytics/freshness'), { retry: false });
  return (
    <>
      <PageHeader title="Analytics" description="Long-term trends across projects. The numbers are prepared every hour."
        actions={fresh.data?.exploreUrl && <a href={fresh.data.exploreUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-control border border-border-strong px-3 font-medium hover:bg-raised"><ExternalLink className="size-4" aria-hidden />Explore in Metabase</a>} />
      <Loaded query={fresh} empty={(f) => !f.extractedAt && <Card><EmptyState icon={ChartSpline} title="The first numbers are not ready yet">They appear after the first hourly run of the data pipeline.</EmptyState></Card>}>
        {(f) => (
          <>
            <div className="mb-2 flex flex-wrap items-end gap-3"><PeriodFilter period={period} teams /></div>
            <p className="mb-4 text-[13px] text-muted">Data up to <time dateTime={f.extractedAt!}>{formatDateTime(f.extractedAt!)}</time>, {formatAgo(f.extractedAt!)}.</p>
            <Trends search={query({ projectId: period.projectId, teamId: period.teamId, from: period.from, to: period.to })} />
          </>
        )}
      </Loaded>
    </>
  );
}

function Trends({ search }: { search: string }) {
  const { at } = useWorkspace();
  const work = useGet<Throughput>(at(`/analytics/throughput${search}`));
  const flow = useGet<FlowTrend>(at(`/analytics/flow${search}`));
  const delivery = useGet<DeliveryTrend>(at(`/analytics/delivery${search}`));
  return (
    <Loaded query={work}>{(w) => <Loaded query={flow}>{(f) => <Loaded query={delivery}>{(d) => <Charts w={w} f={f} d={d} />}</Loaded>}</Loaded>}</Loaded>
  );
}

function Charts({ w, f, d }: { w: Throughput; f: FlowTrend; d: DeliveryTrend }) {
  const label = w.unit === 'month' ? formatMonth : formatDay;
  const per = w.unit === 'month' ? 'per month' : 'per week';
  const when = <T extends { start: string }>(): Column<T> => ({ header: w.unit === 'month' ? 'Month' : 'Week starting', cell: (r) => label(r.start) });
  const cycle = timeScale(f.periods.map((p) => p.p85Hours));
  const lead = timeScale(d.periods.map((p) => p.leadTimeHours));
  const releases: Series[] = [{ key: 'successful', label: 'Without a problem', color: 1 }, { key: 'causedFailure', label: 'Caused a problem', color: 3 }, { key: 'failedRuns', label: 'Workflow failed', color: 4 }];
  // Two projects can both have a "Sprint 3".
  const several = new Set(f.sprints.map((s) => s.project)).size > 1;
  const sprints = f.sprints.map((s) => ({ ...s, title: several ? `${s.project}, ${s.name}` : s.name }));
  return (
    <>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <KpiCard label="Finished tasks" value={w.finished} note={`${plural(w.created, 'task')} created in the same time`} />
        <KpiCard label="Cycle time" value={f.medianHours === null ? nothing : formatHours(f.medianHours)} note="Median, from start to finish" />
        <KpiCard label="Releases per week" value={d.perWeek === null ? nothing : d.perWeek.toFixed(1)} note={plural(d.successful, 'production release')} />
        <KpiCard label="Change failure rate" value={d.changeFailureRate === null ? nothing : `${Math.round(d.changeFailureRate * 100)}%`} note={`${d.failedInProduction} of ${d.successful} caused a problem`} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <ChartCard title={`Tasks ${per}`} rows={w.periods} rowKey={(p) => p.start} columns={[when(), { header: 'Created', numeric: true, cell: (p) => p.created }, { header: 'Finished', numeric: true, cell: (p) => p.finished }]}>
          <BarChart label={`Tasks created and finished ${per}`} data={w.periods} x="start" formatX={label} series={[{ key: 'created', label: 'Created', color: 2 }, { key: 'finished', label: 'Finished', color: 1 }]} />
        </ChartCard>
        <ChartCard title="Open tasks" rows={w.periods} rowKey={(p) => p.start} columns={[when(), { header: 'Open at the end', numeric: true, cell: (p) => p.open ?? none }]}>
          <LineChart label="Open tasks at the end of each period" data={w.periods} x="start" formatX={label} series={[{ key: 'open', label: 'Open at the end', color: 1 }]} />
        </ChartCard>
        <ChartCard title="Cycle time" rows={f.periods} rowKey={(p) => p.start} columns={[when(), { header: 'Median', numeric: true, cell: (p) => hours(p.medianHours) }, { header: '85 of 100 within', numeric: true, cell: (p) => hours(p.p85Hours) }]}>
          <LineChart label="Cycle time of the tasks finished in each period" data={f.periods.map((p) => ({ start: p.start, median: cycle.of(p.medianHours), p85: cycle.of(p.p85Hours) }))} x="start" formatX={label} formatY={cycle.format}
            series={[{ key: 'median', label: 'Median', color: 1 }, { key: 'p85', label: '85 of 100 finish within', color: 2 }]} />
        </ChartCard>
        <ChartCard title="Plan and result of sprints" rows={sprints} rowKey={(s) => s.id} columns={[
          { header: 'Sprint', cell: (s) => s.title }, { header: 'Planned', numeric: true, cell: (s) => s.plannedPoints }, { header: 'Completed', numeric: true, cell: (s) => s.completedPoints }, { header: 'Added later', numeric: true, cell: (s) => s.addedLater }, { header: 'Spilled', numeric: true, cell: (s) => s.spilled },
        ]}>
          {sprints.length ? <BarChart label="Points planned and completed in the last sprints" data={sprints.map(({ title, plannedPoints, completedPoints }) => ({ title, plannedPoints, completedPoints }))} x="title" series={[{ key: 'plannedPoints', label: 'Points planned', color: 2 }, { key: 'completedPoints', label: 'Points completed', color: 1 }]} />
            : <p className="text-muted">No sprint was completed in this period.</p>}
        </ChartCard>
        <ChartCard title={`Production deployments ${per}`} rows={d.periods} rowKey={(p) => p.start} columns={[when(), ...releases.map((s) => ({ header: s.label, numeric: true, cell: (p: DeliveryTrend['periods'][number]) => p[s.key as 'successful'] }))]}>
          <BarChart stacked label={`Production deployments ${per}, by result`} data={d.periods} x="start" formatX={label} series={releases} />
        </ChartCard>
        <ChartCard title="Lead time for changes" rows={d.periods} rowKey={(p) => p.start} columns={[when(), { header: 'Median', numeric: true, cell: (p) => hours(p.leadTimeHours) }]}>
          <LineChart label="Median time from commit to production in each period" data={d.periods.map((p) => ({ start: p.start, lead: lead.of(p.leadTimeHours) }))} x="start" formatX={label} formatY={lead.format} series={[{ key: 'lead', label: 'Median lead time', color: 1 }]} />
        </ChartCard>
      </div>
      <Card title="Projects side by side" flush className="mt-4">
        <DataTable caption="Projects side by side" rows={w.projects} rowKey={(p) => p.id} columns={[
          { header: 'Project', className: 'w-full', cell: (p) => <span className="font-medium">{p.name}</span> }, { header: 'Team', hideBelow: 'md', cell: (p) => <span className="whitespace-nowrap text-muted">{p.team ?? 'No team'}</span> },
          { header: 'Finished', numeric: true, cell: (p) => p.finished }, { header: 'Open now', numeric: true, hideBelow: 'md', cell: (p) => p.open }, { header: 'Cycle time', numeric: true, cell: (p) => <span className="whitespace-nowrap">{hours(p.medianHours)}</span> },
          { header: 'Releases', numeric: true, hideBelow: 'md', cell: (p) => p.releases }, { header: 'Caused a problem', numeric: true, hideBelow: 'lg', cell: (p) => (p.releases ? `${percent(p.causedFailure, p.releases)}%` : none) },
        ]} />
      </Card>
    </>
  );
}
