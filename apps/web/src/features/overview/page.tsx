import { CalendarCheck, FolderKanban } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { addDays, type Overview, type ProjectList } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { ChartCard } from '@/components/charts/chart-card';
import { BarChart, type Series } from '@/components/charts/charts';
import { ButtonLink } from '@/components/ui/button';
import { Card, KpiCard, PageHeader } from '@/components/ui/card';
import { EmptyState, ErrorState, ProgressBar, Skeleton } from '@/components/ui/display';
import { Select } from '@/components/ui/field';
import { ActivityFeed } from '@/features/activity/feed';
import { query, useGet } from '@/lib/api';
import { formatDay, percent, plural } from '@/lib/format';

const series: Series[] = [{ key: 'created', label: 'Created', color: 1 }, { key: 'finished', label: 'Finished', color: 2 }];

export function OverviewPage() {
  const { at, to, can } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const projectId = params.get('projectId') ?? '';
  const overview = useGet<Overview>(at(`/overview${query({ projectId })}`));
  const projects = useGet<ProjectList>(at('/projects'));
  const o = overview.data;
  const list = (filter: Record<string, string>) => to(`/tasks${query({ ...filter, projectId })}`);

  const header = (
    <PageHeader title="Overview" actions={!!projects.data?.items.length && (
      <Select label="Project" hideLabel value={projectId} onChange={(e) => setParams(e.target.value ? { projectId: e.target.value } : {})} options={[['', 'All projects'], ...projects.data.items.map((p) => [p.id, p.name] as const)]} />
    )} />
  );
  if (overview.error && !o) return <>{header}<ErrorState error={overview.error} retry={() => void overview.refetch()} /></>;
  if (!o) return <>{header}<div role="status" aria-label="Loading" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-28 rounded-card" />)}<Skeleton className="h-80 rounded-card sm:col-span-2 xl:col-span-4" /></div></>;
  if (projects.data && !projects.data.items.length) {
    return <>{header}<Card><EmptyState icon={FolderKanban} title="Start with a project" action={can('ADMIN') && <ButtonLink variant="primary" to={to('/projects?new=1')}>Create a project</ButtonLink>}>
      {can('ADMIN') ? 'Projects hold tasks, sprints and milestones. Your numbers appear here as soon as work begins.' : 'An admin of this workspace can create the first project.'}
    </EmptyState></Card></>;
  }

  const { counts } = o;
  const difference = counts.finishedThisWeek - counts.finishedLastWeek;
  return (
    <>
      {header}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <KpiCard label="Overdue" value={counts.overdue} tone={counts.overdue ? 'danger' : 'plain'} note={counts.overdue ? 'Open tasks past their due date' : 'Nothing is late'} to={list({ due: 'overdue' })} />
        <KpiCard label="Due in 7 days" value={counts.dueSoon} tone={counts.dueSoon ? 'warning' : 'plain'} note="Open tasks, today included" to={list({ due: 'next7' })} />
        <KpiCard label="Finished this week" value={counts.finishedThisWeek} note={difference === 0 ? 'Same as last week so far' : `${Math.abs(difference)} ${difference > 0 ? 'more' : 'fewer'} than all of last week`} to={list({ completedFrom: o.weekStart })} />
        <KpiCard label="Active projects" value={counts.activeProjects} note="In the whole workspace" to={to('/projects?status=ACTIVE')} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 xl:col-span-2">
          <ChartCard title="Created and finished per week" rows={o.weekly} rowKey={(w) => w.weekStart}
            columns={[{ header: 'Week starting', cell: (w) => formatDay(w.weekStart) }, { header: 'Created', cell: (w) => w.created, numeric: true }, { header: 'Finished', cell: (w) => w.finished, numeric: true }]}>
            <BarChart label="Tasks created and finished in each of the last 12 weeks" data={o.weekly} x="weekStart" series={series} formatX={formatDay} />
          </ChartCard>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Project progress">
              {o.projects.length ? (
                <ul className="space-y-4">
                  {o.projects.map((p) => (
                    <li key={p.id}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-3">
                        <Link to={to(`/projects/${p.key}`)} className="truncate font-medium hover:text-primary hover:underline">{p.name}</Link>
                        <span className="shrink-0 text-[13px] text-muted tabular-nums">{p.doneCount} of {p.taskCount}</span>
                      </div>
                      <ProgressBar done={p.doneCount} total={p.taskCount} label={`${p.name}: ${percent(p.doneCount, p.taskCount)}% finished`} />
                      {p.overdueCount > 0 && <Link to={to(`/tasks${query({ projectId: p.id, due: 'overdue' })}`)} className="mt-1.5 inline-block text-[13px] text-danger hover:underline">{p.overdueCount} overdue</Link>}
                    </li>
                  ))}
                </ul>
              ) : <EmptyState icon={FolderKanban} title="No active project here" />}
            </Card>
            <Card title="Upcoming milestones">
              {o.milestones.length ? (
                <ul className="space-y-4">
                  {o.milestones.map((m) => (
                    <li key={m.id} className="flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <Link to={to(`/projects/${m.projectKey}/milestones`)} className="block truncate font-medium hover:text-primary hover:underline">{m.name}</Link>
                        <p className="text-[13px] text-muted">{m.projectKey}, {m.doneCount} of {plural(m.taskCount, 'task')} finished</p>
                      </div>
                      <p className={`shrink-0 text-[13px] ${m.overdue ? 'text-danger' : 'text-muted'}`}>{m.overdue ? 'Late, due ' : ''}{formatDay(m.dueDate)}</p>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState icon={CalendarCheck} title="No open milestone has a date" />}
            </Card>
          </div>
        </div>
        <Card title="Recent activity" action={<Link to={to('/activity')} className="text-[13px] font-medium text-primary hover:underline">See all</Link>}><ActivityFeed items={o.activity} /></Card>
      </div>
      <p className="mt-4 text-[13px] text-muted">Weeks start on Monday. {counts.finishedThisWeek > 0 && <>This week runs from {formatDay(o.weekStart)} to {formatDay(addDays(o.weekStart, 6))}.</>}</p>
    </>
  );
}
