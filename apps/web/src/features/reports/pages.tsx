import { ArrowLeft, Download, FileText, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { addDays, CreateReport, dateIn, labels, type Report, type ReportContent, type ReportDetail, type ReportList, type ReportStatus } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Card, KpiCard } from '@/components/ui/card';
import { Badge, EmptyState, Loaded, ProgressBar, type Tone } from '@/components/ui/display';
import { Input } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { DataTable } from '@/components/ui/table';
import { SummaryCard } from '@/features/assistant/summary';
import { useProject } from '@/features/projects/context';
import { api, query, useGet, useSend } from '@/lib/api';
import { formatDateTime, formatDay, formatNumber } from '@/lib/format';

const tones: Record<ReportStatus, Tone> = { QUEUED: 'neutral', RUNNING: 'info', READY: 'success', FAILED: 'danger' };
const pending = (r?: Pick<Report, 'status'>) => r?.status === 'QUEUED' || r?.status === 'RUNNING';
const period = (r: Report) => `${formatDay(r.from)} to ${formatDay(r.to)}`;

export function ProjectReports() {
  const project = useProject();
  const { workspace, at, to, can } = useWorkspace();
  const today = dateIn(new Date(), workspace.timeZone);
  const [creating, setCreating] = useState(false);
  // Looks again every second while a report is being built.
  const reports = useGet<ReportList>(at(`/reports${query({ projectId: project.id })}`), { refetchInterval: (q) => (q.state.data?.items.some(pending) ? 1000 : false) });
  return (
    <>
      {can('MEMBER') && !project.archivedAt && <div className="mb-4 flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New status report</Button></div>}
      <Card flush>
        <Loaded query={reports} empty={(d) => !d.items.length && <EmptyState icon={FileText} title="No reports yet">A status report sums up a period: finished work, late tasks, milestones and sprints, with a CSV of all tasks.</EmptyState>}>
          {(d) => (
            <DataTable caption="Status reports" rows={d.items} rowKey={(r) => r.id} columns={[
              { header: 'Period', cell: (r) => <Link className="font-medium hover:text-primary hover:underline" to={to(`/projects/${project.key}/reports/${r.id}`)}>{period(r)}</Link> },
              { header: 'Status', cell: (r) => <Badge tone={tones[r.status]}>{labels.reportStatus[r.status]}</Badge> },
              { header: 'Requested by', cell: (r) => r.requestedBy.name, hideBelow: 'md' },
              { header: 'Requested', cell: (r) => <span className="text-muted">{formatDateTime(r.createdAt)}</span>, hideBelow: 'md' },
            ]} />
          )}
        </Loaded>
      </Card>
      <div className="mt-4"><SummaryCard kind="progress" title="The last 4 weeks in words" projectId={project.id} from={addDays(today, -27)} to={today} /></div>
      {creating && <NewReport onClose={() => setCreating(false)} />}
    </>
  );
}

function NewReport({ onClose }: { onClose: () => void }) {
  const project = useProject();
  const { workspace, at, to } = useWorkspace();
  const navigate = useNavigate();
  const today = dateIn(new Date(), workspace.timeZone);
  const save = useSend((input: unknown) => api<Report>('POST', at('/reports'), input), { quiet: true, onSuccess: (r) => void navigate(to(`/projects/${project.key}/reports/${r.id}`)) });
  const form = useForm(CreateReport, { from: addDays(today, -27), to: today }, (v) => ({ ...v, projectId: project.id }), (input) => save.mutateAsync(input));
  return (
    <Dialog title="New status report" onClose={onClose}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <div className="grid gap-4 sm:grid-cols-2"><Input label="From" type="date" autoFocus {...form.bind('from')} /><Input label="To" type="date" {...form.bind('to')} /></div>
        <p className="text-muted">The report is built in the background. You get a notification when it is ready.</p>
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={form.busy}>Create report</Button></div>
      </form>
    </Dialog>
  );
}

export function ReportPage() {
  const project = useProject();
  const { id } = useParams();
  const { at, to } = useWorkspace();
  const report = useGet<ReportDetail>(at(`/reports/${id}`), { refetchInterval: (q) => (pending(q.state.data) ? 1000 : false) });
  return (
    <>
      <Link to={to(`/projects/${project.key}/reports`)} className="mb-3 inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-text"><ArrowLeft className="size-4" aria-hidden />All reports</Link>
      <Loaded query={report}>
        {(r) => (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex flex-wrap items-center gap-3 text-lg">Status report, {period(r)}<span role="status"><Badge tone={tones[r.status]}>{labels.reportStatus[r.status]}</Badge></span></h2>
                <p className="mt-0.5 text-[13px] text-muted">Requested by {r.requestedBy.name}, {formatDateTime(r.createdAt)}. It describes the project at the time it was built and does not change.</p>
              </div>
              {r.status === 'READY' && <a href={`/api/v1${at(`/reports/${r.id}/csv`)}`} download className="inline-flex h-9 items-center gap-2 rounded-control border border-border px-3.5 font-medium hover:bg-raised"><Download className="size-4" aria-hidden />Tasks as CSV</a>}
            </div>
            {r.content ? <Content content={r.content} />
              : <Card>{r.status === 'FAILED' ? <EmptyState icon={FileText} title="This report could not be built">Create a new one. If that fails too, the worker's log says why.</EmptyState>
                : <EmptyState icon={FileText} title="The report is being built">This page updates by itself. You can also leave: a notification tells you when it is ready.</EmptyState>}</Card>}
          </>
        )}
      </Loaded>
    </>
  );
}

function Content({ content: c }: { content: ReportContent }) {
  const { to } = useWorkspace();
  const tasks = (title: string, rows: ReportContent['finished'], dateLabel: string, none: string) => (
    <Card title={title} flush>
      {rows.length ? <DataTable caption={title} rows={rows} rowKey={(t) => t.key} columns={[
        { header: 'Task', cell: (t) => <><Link to={to(`/tasks/${t.key}`)} className="mr-2 whitespace-nowrap text-muted hover:text-primary hover:underline">{t.key}</Link>{t.title}</> },
        { header: 'Assignee', cell: (t) => t.assignee ?? <span className="text-muted">Unassigned</span>, hideBelow: 'md' },
        { header: dateLabel, cell: (t) => <span className="whitespace-nowrap">{formatDay(t.date)}</span>, numeric: true },
      ]} /> : <p className="px-5 pt-1 pb-4 text-muted">{none}</p>}
    </Card>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <KpiCard label="Finished in the period" value={formatNumber(c.period.finished)} note={`${formatNumber(c.period.points)} points`} />
        <KpiCard label="Created in the period" value={formatNumber(c.period.created)} />
        <KpiCard label="Open now" value={formatNumber(c.now.tasks - c.now.done)} note={c.now.openByStatus.filter((s) => s.count).map((s) => `${s.count} ${labels.taskStatus[s.status].toLowerCase()}`).join(', ')} />
        <KpiCard label="Overdue now" value={formatNumber(c.now.overdue)} tone={c.now.overdue ? 'danger' : 'plain'} />
      </div>
      {tasks('Overdue tasks', c.overdue, 'Due', 'Nothing was overdue.')}
      {c.milestones.length > 0 && (
        <Card title="Milestones">
          <ul className="space-y-4">
            {c.milestones.map((m) => (
              <li key={m.name} className="grid items-center gap-x-4 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_12rem_8rem]">
                <span className="font-medium">{m.name}</span><ProgressBar done={m.doneCount} total={m.taskCount} label={`${m.name} progress`} />
                <span className="text-[13px] text-muted sm:text-right">{m.completed ? 'Completed' : m.dueDate ? `Due ${formatDay(m.dueDate)}` : 'No date'}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {c.sprints.length > 0 && (
        <Card title="Sprints completed in the period" flush>
          <DataTable caption="Sprints" rows={c.sprints} rowKey={(s) => s.name} columns={[
            { header: 'Sprint', cell: (s) => s.name }, { header: 'Planned points', cell: (s) => s.plannedPoints, numeric: true }, { header: 'Completed points', cell: (s) => s.completedPoints, numeric: true },
          ]} />
        </Card>
      )}
      {tasks('Finished tasks', c.finished, 'Finished', 'Nothing was finished in this period.')}
    </div>
  );
}
