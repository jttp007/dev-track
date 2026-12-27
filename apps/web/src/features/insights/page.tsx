import { Lightbulb } from 'lucide-react';
import { useState } from 'react';
import { labels, openStatuses, type CycleTime, type FlowEnd, type SprintFlow, type SprintList, type SprintOrigin, type Waiting, type WorkDistribution } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { BarList } from '@/components/charts/bar-list';
import { ChartCard } from '@/components/charts/chart-card';
import { BarChart, LineChart } from '@/components/charts/charts';
import { FlowChart } from '@/components/charts/flow-chart';
import { Card, KpiCard, PageHeader } from '@/components/ui/card';
import { EmptyState, Loaded, PersonName } from '@/components/ui/display';
import { Select } from '@/components/ui/field';
import { DataTable } from '@/components/ui/table';
import { SummaryCard } from '@/features/assistant/summary';
import { PeriodFilter, usePeriod } from '@/features/period';
import { TaskName, TaskStatusBadge } from '@/features/tasks/parts';
import { query, useGet } from '@/lib/api';
import { formatAgo, formatDateTime, formatDay, formatHours, plural, timeScale } from '@/lib/format';

const nothing = <span className="text-lg text-muted">Not enough data</span>;
const endLabels: Record<FlowEnd, string> = { ...labels.sprintOutcome, OPEN: 'Still open' };

export function InsightsPage() {
  const { at, to } = useWorkspace();
  const period = usePeriod();
  const cycle = useGet<CycleTime>(at(`/insights/cycle-time${period.search}`));
  const work = useGet<WorkDistribution>(at(`/insights/work-distribution${period.search}`));
  const waiting = useGet<Waiting>(at(`/insights/waiting${query({ projectId: period.projectId })}`));
  const { projectId } = period;
  return (
    <>
      <PageHeader title="Engineering insights" description="How work moves from start to finish, where it waits, and how the plan held." />
      <div className="mb-4 flex flex-wrap items-end gap-3"><PeriodFilter period={period} /></div>
      <Loaded query={cycle}>
        {(c) => {
          const [weeks, statuses] = [timeScale(c.weekly.map((w) => w.medianHours)), timeScale(c.timeInStatus.map((t) => t.averageHours))];
          return (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <KpiCard label="Finished tasks" value={c.finished} note={`${formatDay(c.from)} to ${formatDay(c.to)}`} to={to(`/tasks${query({ projectId, status: 'DONE', completedFrom: c.from, completedTo: c.to })}`)} />
              <KpiCard label="Cycle time" value={c.medianHours === null ? nothing : formatHours(c.medianHours)} note={`Median, from start to finish, of ${plural(c.measured, 'task')}`} />
              <KpiCard label="85 of 100 tasks finish within" value={c.p85Hours === null ? nothing : formatHours(c.p85Hours)} note="A safer number for promises than the median" />
            </div>
            <div className="mt-4"><SummaryCard key={period.search} kind="delivery" title="This period in words" projectId={projectId} from={period.from} to={period.to} /></div>
            <div className="mt-4"><FlowCard projectId={projectId} /></div>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <ChartCard title="Cycle time per week" rows={c.weekly} rowKey={(w) => w.weekStart} columns={[
                { header: 'Week starting', cell: (w) => formatDay(w.weekStart) }, { header: 'Median cycle time', cell: (w) => (w.medianHours === null ? 'No data' : formatHours(w.medianHours)), numeric: true }, { header: 'Finished', cell: (w) => w.finished, numeric: true },
              ]}>
                <LineChart label="Median cycle time of the tasks finished in each week" data={c.weekly.map((w) => ({ weekStart: w.weekStart, time: weeks.of(w.medianHours) }))} x="weekStart" series={[{ key: 'time', label: 'Median cycle time', color: 1 }]} formatX={formatDay} formatY={weeks.format} />
              </ChartCard>
              <ChartCard title="Where finished tasks spent their time" rows={c.timeInStatus} rowKey={(t) => t.status} columns={[
                { header: 'Status', cell: (t) => labels.taskStatus[t.status] }, { header: 'Average per task', cell: (t) => formatHours(t.averageHours), numeric: true },
              ]}>
                {c.timeInStatus.length ? <BarChart label="Average time that a finished task spent in each status" data={c.timeInStatus.map((t) => ({ status: t.status, time: statuses.of(t.averageHours) }))} x="status" series={[{ key: 'time', label: 'Average per task', color: 1 }]} formatX={(s) => labels.taskStatus[s as keyof typeof labels.taskStatus]} formatY={statuses.format} />
                  : <p className="text-muted">No task was finished in this period.</p>}
              </ChartCard>
            </div>
          </>
          );
        }}
      </Loaded>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <Loaded query={work}>
          {(d) => (
            <>
              <Card title="Finished work by type">
                {d.finishedByType.length ? <BarList label="Finished tasks by type" rows={d.finishedByType.map(({ type, count }) => ({ id: type, name: labels.taskType[type], count, to: to(`/tasks${query({ projectId, type, status: 'DONE', completedFrom: d.from, completedTo: d.to })}`) }))} />
                  : <p className="text-muted">No task was finished in this period.</p>}
              </Card>
              <Card title="Open work by person">
                {d.openByAssignee.length ? <BarList label="Open tasks by person" rows={d.openByAssignee.map(({ assignee, count }) => ({ id: assignee?.id ?? 'none', name: assignee?.name ?? 'Unassigned', count, to: to(`/tasks${query({ projectId, assigneeId: assignee?.id ?? 'none', status: openStatuses.join(',') })}`) }))} />
                  : <p className="text-muted">No open tasks.</p>}
                <p className="mt-3 text-[13px] text-muted">How much each person has to look after now. Numbers of tasks say nothing about how well somebody works.</p>
              </Card>
            </>
          )}
        </Loaded>
        <Card title="Started, and waiting the longest" flush className="lg:col-span-2">
          <Loaded query={waiting} empty={(d) => !d.items.length && <EmptyState icon={Lightbulb} title="Nothing is in progress" />}>
            {(d) => <DataTable caption="Started tasks by time in their status" rows={d.items} rowKey={(r) => r.task.id} columns={[
              { header: 'Task', className: 'w-full min-w-44', cell: (r) => <TaskName task={r.task} /> }, { header: 'Status', cell: (r) => <TaskStatusBadge status={r.status} /> },
              { header: 'Assignee', hideBelow: 'lg', cell: (r) => <PersonName person={r.assignee} /> }, { header: 'Since', numeric: true, hideBelow: 'md', cell: (r) => <time dateTime={r.since} title={formatDateTime(r.since)} className="whitespace-nowrap text-muted">{formatAgo(r.since)}</time> },
            ]} />}
          </Loaded>
        </Card>
      </div>
    </>
  );
}

/** The sprint to look at: a choice, else the active one, else the last completed one. */
function FlowCard({ projectId }: { projectId: string }) {
  const { at } = useWorkspace();
  const [chosen, setChosen] = useState('');
  const sprints = useGet<SprintList>(at(`/sprints${query({ projectId, state: 'ACTIVE,COMPLETED' })}`));
  const items = sprints.data?.items ?? [];
  const sprint = items.find((s) => s.id === chosen) ?? items.find((s) => s.state === 'ACTIVE') ?? items[0];
  return (
    <Card title="Sprint flow" flush action={sprint && <div className="w-full sm:w-72"><Select label="Sprint" hideLabel value={sprint.id} onChange={(e) => setChosen(e.target.value)} options={items.map((s) => [s.id, `${s.project.name}, ${s.name}${s.state === 'ACTIVE' ? ' (active)' : ''}`] as const)} /></div>}>
      <Loaded query={sprints} empty={(d) => !d.items.length && <EmptyState title="No sprint has started yet">Plan and start a sprint to see how its tasks came in and went out.</EmptyState>}>{() => <Flow key={sprint!.id} sprintId={sprint!.id} />}</Loaded>
    </Card>
  );
}

export function Flow({ sprintId }: { sprintId: string }) {
  const { at } = useWorkspace();
  const [selected, setSelected] = useState<string | null>(null);
  const flow = useGet<SprintFlow>(at(`/sprints/${sprintId}/flow`), { placeholderData: undefined });
  return (
    <Loaded query={flow} empty={(f) => !f.items.length && <EmptyState title="This sprint has no tasks" />}>
      {(f) => {
        const shown = selected ? f.items.filter((i) => i.origin === selected || i.end === selected) : [];
        return (
          <>
            <div className="px-3 pt-2 pb-3 sm:px-5">
              <FlowChart label="How tasks entered and left the sprint" selected={selected} onSelect={setSelected} links={f.links.map((l) => ({ source: l.origin, target: l.end, count: l.count }))}
                sources={(['PLANNED', 'CARRIED_OVER', 'ADDED_LATER'] as SprintOrigin[]).map((id, i) => ({ id, label: labels.sprintOrigin[id], color: ([1, 3, 2] as const)[i]! }))}
                targets={(Object.keys(endLabels) as FlowEnd[]).map((id) => ({ id, label: endLabels[id] }))} />
              <p className="mt-2 text-[13px] text-muted">{selected ? plural(shown.length, 'task') + ' in this group' : 'Choose a group to see its tasks.'}</p>
            </div>
            {selected && <DataTable caption="Tasks in the chosen group" rows={shown.map((s, i) => ({ ...s, i }))} rowKey={(s) => `${s.task.id}${s.i}`} columns={[
              { header: 'Task', className: 'w-full min-w-44', cell: (s) => <TaskName task={s.task} /> }, { header: 'Came in', hideBelow: 'md', cell: (s) => <span className="whitespace-nowrap">{labels.sprintOrigin[s.origin]}</span> }, { header: 'Result', cell: (s) => <span className="whitespace-nowrap">{endLabels[s.end]}</span> },
            ]} />}
          </>
        );
      }}
    </Loaded>
  );
}
