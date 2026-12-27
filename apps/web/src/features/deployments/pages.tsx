import { ArrowLeft, ExternalLink, Rocket } from 'lucide-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { labels, type DeliveryMetrics, type Deployment, type DeploymentDetail, type DeploymentPage as Page, type DeploymentStatus, type RunningVersions, type StepResult } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { BarChart, type Series } from '@/components/charts/charts';
import { ChartCard } from '@/components/charts/chart-card';
import { Button } from '@/components/ui/button';
import { Card, KpiCard, PageHeader } from '@/components/ui/card';
import { Badge, EmptyState, Loaded, type Tone } from '@/components/ui/display';
import { optionsOf, Select } from '@/components/ui/field';
import { DataTable } from '@/components/ui/table';
import { PeriodFilter, usePeriod } from '@/features/period';
import { TaskName, TaskStatusBadge } from '@/features/tasks/parts';
import { api, query, useGet, useSend, type ApiError } from '@/lib/api';
import { formatAgo, formatDateTime, formatDay, formatHours, formatSeconds, plural } from '@/lib/format';

const tones: Record<DeploymentStatus, Tone> = { RUNNING: 'info', SUCCEEDED: 'success', FAILED: 'danger', CANCELED: 'neutral' };
/** The result of the workflow, and separately whether the release then caused a problem. */
export function DeploymentBadges({ d }: { d: Pick<Deployment, 'status' | 'failureDetectedAt' | 'recoveredAt'> }) {
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      <Badge tone={tones[d.status]}>{labels.deploymentStatus[d.status]}</Badge>
      {d.failureDetectedAt && <Badge tone={d.recoveredAt ? 'warning' : 'danger'}>{d.recoveredAt ? 'Caused a problem, solved' : 'Causes a problem'}</Badge>}
    </span>
  );
}
const seconds = (d: Pick<Deployment, 'startedAt' | 'finishedAt'>) => (d.finishedAt ? (Date.parse(d.finishedAt) - Date.parse(d.startedAt)) / 1000 : null);
const nothing = <span className="text-lg text-muted">Not enough data</span>;

/** The four delivery metrics of a period, with their definitions in one place. */
export function DeliveryNumbers({ m }: { m: DeliveryMetrics }) {
  return (
    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
      <KpiCard label="Production releases per week" value={m.perWeek === null ? nothing : m.perWeek.toFixed(1)} note={plural(m.successful, 'successful release')} />
      <KpiCard label="Lead time for changes" value={m.leadTimeHours === null ? nothing : formatHours(m.leadTimeHours)} note="From commit to production, median" />
      <KpiCard label="Change failure rate" value={m.changeFailureRate === null ? nothing : `${Math.round(m.changeFailureRate * 100)}%`} note={`${m.failedInProduction} of ${m.successful} caused a problem`} />
      <KpiCard label="Time to restore" value={m.restoreHours === null ? nothing : formatHours(m.restoreHours)} note="From problem to recovery, median" />
    </div>
  );
}
const releaseSeries: Series[] = [
  { key: 'successful', label: 'Released without a problem', color: 1 }, { key: 'causedFailure', label: 'Released, then caused a problem', color: 3 }, { key: 'failedRuns', label: 'Workflow failed, not released', color: 4 },
];
export function ReleaseChart({ m }: { m: DeliveryMetrics }) {
  return (
    <ChartCard title="Production deployments per week" rows={m.weekly} rowKey={(w) => w.weekStart} columns={[
      { header: 'Week starting', cell: (w) => formatDay(w.weekStart) }, { header: 'Without a problem', cell: (w) => w.successful, numeric: true },
      { header: 'Caused a problem', cell: (w) => w.causedFailure, numeric: true }, { header: 'Workflow failed', cell: (w) => w.failedRuns, numeric: true },
    ]}>
      <BarChart stacked label="Production deployments in each week of the period, by result" data={m.weekly} x="weekStart" series={releaseSeries} formatX={formatDay} />
    </ChartCard>
  );
}

export function DeploymentsPage() {
  const { at, to, can } = useWorkspace();
  const period = usePeriod();
  const { projectId, from, get, set } = period;
  const running = useGet<RunningVersions>(at('/deployments/running'));
  const metrics = useGet<DeliveryMetrics>(at(`/deployment-metrics${period.search}`));
  const path = at(`/deployments${query({ projectId, production: get('production'), status: get('status'), from, to: period.to, limit: 25 })}`);
  const list = useInfiniteQuery<Page, ApiError>({
    queryKey: [path, 'pages'], initialPageParam: '', queryFn: ({ pageParam, signal }) => api('GET', path + (pageParam ? `&cursor=${encodeURIComponent(pageParam as string)}` : ''), undefined, signal), getNextPageParam: (last) => last.nextCursor,
  });
  return (
    <>
      <PageHeader title="Deployments" description="What was released, when, and how it went. Pipelines and scripts report here by themselves." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <PeriodFilter period={period} />
      </div>
      <Loaded query={metrics}>{(m) => <div className="space-y-4"><DeliveryNumbers m={m} /><ReleaseChart m={m} /></div>}</Loaded>
      {running.data && running.data.items.length > 0 && (
        <Card title="Running now" flush className="mt-4">
          <DataTable caption="Running now" rows={running.data.items.filter((d) => !projectId || d.project.id === projectId)} rowKey={(d) => d.id} columns={[
            { header: 'Project', cell: (d) => d.project.name }, { header: 'Environment', cell: (d) => d.environment.name },
            { header: 'Version', cell: (d) => <Link to={to(`/deployments/${d.id}`)} className="font-medium hover:text-primary hover:underline">{d.commitSha.slice(0, 7)}</Link> },
            { header: 'Since', cell: (d) => <span className="whitespace-nowrap text-muted">{formatAgo(d.finishedAt!)}</span>, numeric: true, hideBelow: 'md' },
          ]} />
        </Card>
      )}
      <Card title="History" flush className="mt-4" action={<div className="flex flex-wrap gap-2">
        <Select label="Environment" hideLabel value={get('production')} onChange={(e) => set({ production: e.target.value })} options={[['', 'All environments'], ['true', 'Production'], ['false', 'Not production']]} />
        <Select label="Result" hideLabel value={get('status')} onChange={(e) => set({ status: e.target.value })} options={[['', 'All results'], ...optionsOf(labels.deploymentStatus)]} />
      </div>}>
        <Loaded query={list} empty={(d) => !d.pages[0]!.items.length && (
          <EmptyState icon={Rocket} title="No deployments match" action={can('ADMIN') && <Link className="font-medium text-primary hover:underline" to={to('/settings/integrations')}>Connect a pipeline</Link>}>
            Create an environment and a token, then let your pipeline report each release.
          </EmptyState>)}>
          {(d) => <DeploymentTable rows={d.pages.flatMap((p) => p.items)} />}
        </Loaded>
        {list.hasNextPage && <div className="px-5 pt-3 pb-2"><Button busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show older</Button></div>}
      </Card>
    </>
  );
}

export function DeploymentTable({ rows }: { rows: Deployment[] }) {
  const { to } = useWorkspace();
  return (
    <DataTable caption="Deployments" rows={rows} rowKey={(d) => d.id} columns={[
      { header: 'Release', cell: (d) => <><Link to={to(`/deployments/${d.id}`)} className="font-medium hover:text-primary hover:underline">{d.project.name} {d.commitSha.slice(0, 7)}</Link><span className="block text-[13px] text-muted md:hidden">{d.environment.name}, {formatAgo(d.startedAt)}</span></> },
      { header: 'Environment', cell: (d) => d.environment.name, hideBelow: 'md' },
      { header: 'Result', cell: (d) => <DeploymentBadges d={d} /> },
      { header: 'Commits', cell: (d) => d.commitCount, numeric: true, hideBelow: 'lg' },
      { header: 'Tasks', cell: (d) => d.taskCount, numeric: true, hideBelow: 'lg' },
      { header: 'Took', cell: (d) => { const s = seconds(d); return s === null ? '' : formatSeconds(s); }, numeric: true, hideBelow: 'md' },
      { header: 'Started', cell: (d) => <time dateTime={d.startedAt} title={formatDateTime(d.startedAt)} className="whitespace-nowrap text-muted">{formatAgo(d.startedAt)}</time>, numeric: true, hideBelow: 'md' },
    ]} />
  );
}

const stepTones: Record<StepResult, Tone> = { SUCCEEDED: 'success', FAILED: 'danger', SKIPPED: 'neutral', RUNNING: 'info' };
const stepLabels: Record<StepResult, string> = { SUCCEEDED: 'Succeeded', FAILED: 'Failed', SKIPPED: 'Skipped', RUNNING: 'Running' };

export function DeploymentPage() {
  const { id } = useParams();
  const { at, to, can } = useWorkspace();
  const deployment = useGet<DeploymentDetail>(at(`/deployments/${id}`));
  const failure = useSend(() => api('POST', at(`/deployments/${id}/failure`), {}), { done: 'Problem recorded' });
  const recovery = useSend(() => api('POST', at(`/deployments/${id}/recovery`), {}), { done: 'Recovery recorded' });
  return (
    <Loaded query={deployment}>
      {(d) => {
        const total = seconds(d);
        return (
          <>
            <PageHeader above={<Link to={to('/deployments')} className="mb-2 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-text"><ArrowLeft className="size-4" aria-hidden />All deployments</Link>}
              title={<span className="flex flex-wrap items-center gap-3">{d.project.name} {d.commitSha.slice(0, 7)}<DeploymentBadges d={d} /></span>}
              description={<p>{d.workflowName} to {d.environment.name}, started {formatDateTime(d.startedAt)}{total !== null && `, took ${formatSeconds(total)}`}. Reported by {d.source}.{d.source === 'demo-seed' && ' This is an invented record, not a real release.'}</p>}
              actions={<>
                {d.runUrl && <a href={d.runUrl} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-control border border-border px-3.5 font-medium hover:bg-raised"><ExternalLink className="size-4" aria-hidden />Open the run</a>}
                {can('MEMBER') && d.environment.isProduction && d.status === 'SUCCEEDED' && !d.failureDetectedAt && <Button busy={failure.isPending} onClick={() => failure.mutate(undefined)}>Record a problem</Button>}
                {can('MEMBER') && d.failureDetectedAt && !d.recoveredAt && <Button variant="primary" busy={recovery.isPending} onClick={() => recovery.mutate(undefined)}>Record the recovery</Button>}
              </>} />
            <div className="grid items-start gap-4 xl:grid-cols-2">
              <Card title="Workflow steps" flush>
                {d.steps.length ? <DataTable caption="Workflow steps" rows={d.steps.map((s, i) => ({ ...s, i }))} rowKey={(s) => String(s.i)} columns={[
                  { header: 'Step', cell: (s) => s.name }, { header: 'Result', cell: (s) => <Badge tone={stepTones[s.result]}>{stepLabels[s.result]}</Badge> }, { header: 'Took', cell: (s) => (s.seconds === null ? '' : formatSeconds(s.seconds)), numeric: true },
                ]} /> : <p className="px-5 pt-1 pb-4 text-muted">The pipeline did not report its steps.</p>}
              </Card>
              <Card title="Tasks in this release" flush>
                {d.tasks.length ? <DataTable caption="Tasks" rows={d.tasks} rowKey={(t) => t.id} columns={[
                  { header: 'Task', cell: (t) => <TaskName task={t} /> }, { header: 'Status now', cell: (t) => <TaskStatusBadge status={t.status} /> },
                ]} /> : <p className="px-5 pt-1 pb-4 text-muted">No commit subject names a task. Write a key such as {d.project.key}-12 in the subject to link it.</p>}
              </Card>
              <Card title={plural(d.commitCount, 'commit')} flush className="xl:col-span-2">
                {d.commits.length ? <DataTable caption="Commits" rows={d.commits} rowKey={(c) => c.sha} columns={[
                  { header: 'Commit', cell: (c) => <code className="text-[13px] text-muted">{c.sha.slice(0, 7)}</code> }, { header: 'Subject', cell: (c) => c.subject },
                  { header: 'Committed', cell: (c) => <span className="whitespace-nowrap text-muted">{formatDateTime(c.committedAt)}</span>, hideBelow: 'md' },
                ]} /> : <p className="px-5 pt-1 pb-4 text-muted">The pipeline did not report any commits.</p>}
              </Card>
              {d.failureDetectedAt && (
                <Card title="Problem in production" className="xl:col-span-2">
                  <p>Noticed {formatDateTime(d.failureDetectedAt)}. {d.recoveredAt ? `Solved ${formatDateTime(d.recoveredAt)}, after ${formatHours((Date.parse(d.recoveredAt) - Date.parse(d.failureDetectedAt)) / 3_600_000)}.` : 'Not solved yet.'}</p>
                </Card>
              )}
            </div>
          </>
        );
      }}
    </Loaded>
  );
}
