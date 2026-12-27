import { CirclePlay, Flag, Pencil, Plus, Timer, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { CreateSprint, labels, openStatuses, UpdateSprint, type Project, type ProjectList, type Sprint, type SprintDetail, type SprintList, type SprintOutcome, type SprintState, type Task, type TaskPage, type Velocity } from '@devtrack/shared';
import type { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { ChartCard } from '@/components/charts/chart-card';
import { BarChart } from '@/components/charts/charts';
import { Button, IconButton } from '@/components/ui/button';
import { Card, KpiCard, PageHeader } from '@/components/ui/card';
import { Badge, EmptyState, Loaded, PersonName, ProgressBar, type Tone } from '@/components/ui/display';
import { Input, Select, Textarea } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { ConfirmDialog, Dialog } from '@/components/ui/overlay';
import { DataTable, type Column } from '@/components/ui/table';
import { BurndownCard } from '@/features/insights/burndown';
import { Flow } from '@/features/insights/page';
import { TaskLink, TaskStatusBadge } from '@/features/tasks/parts';
import { api, query, useGet, useSend } from '@/lib/api';
import { formatDateTime, formatDay, plural } from '@/lib/format';

type List = SprintList;
const stateTone: Record<SprintState, Tone> = { PLANNED: 'info', ACTIVE: 'success', COMPLETED: 'neutral' };
const outcomeTone: Record<SprintOutcome, Tone> = { COMPLETED: 'success', SPILLED: 'warning', DROPPED: 'neutral' };

export function SprintsPage() {
  const { at } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const projects = useGet<ProjectList>(at('/projects'));
  const project = projects.data?.items.find((p) => p.id === params.get('projectId'));
  return (
    <>
      <PageHeader title="Sprints" description="Short periods with a goal and a fixed plan." actions={
        <Select label="Project" hideLabel className="!w-auto" value={project?.id ?? ''} onChange={(e) => setParams(e.target.value ? { projectId: e.target.value } : {})} options={[['', 'All projects'], ...(projects.data?.items ?? []).map((p) => [p.id, p.name] as const)]} />
      } />
      <SprintSection project={project} projects={projects.data?.items} />
    </>
  );
}

/** The sprints of one project, with velocity, or of all projects. */
export function SprintSection({ project, projects }: { project?: Project; projects?: Project[] }) {
  const { at, to, can } = useWorkspace();
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const sprints = useGet<List>(at(`/sprints${query({ projectId: project?.id })}`));
  const columns: Column<Sprint>[] = [
    { header: 'Sprint', className: 'w-full min-w-40', cell: (s) => <><Link to={to(`/sprints/${s.id}`)} className="font-medium hover:text-primary hover:underline">{s.name}</Link>{s.goal && <p className="max-w-[60ch] text-[13px] text-muted">{s.goal}</p>}</> },
    ...(project ? [] : [{ header: 'Project', hideBelow: 'md', cell: (s: Sprint) => <span className="whitespace-nowrap">{s.project.name}</span> } as Column<Sprint>]),
    { header: 'State', cell: (s) => <Badge tone={stateTone[s.state]}>{labels.sprintState[s.state]}</Badge> },
    { header: 'Dates', hideBelow: 'md', cell: (s) => <span className="whitespace-nowrap">{formatDay(s.startsOn)} to {formatDay(s.endsOn)}</span> },
    { header: 'Points finished', numeric: true, hideBelow: 'lg', cell: (s) => `${s.donePoints} of ${s.points}` },
    { header: 'Tasks finished', numeric: true, hideBelow: 'md', cell: (s) => `${s.doneCount} of ${s.taskCount}` },
  ];
  const open = project ? !project.archivedAt : !!projects?.length;
  return (
    <div className="space-y-4">
      {project && <VelocityChart projectId={project.id} />}
      <Card title={project ? 'All sprints' : undefined} flush action={can('MEMBER') && open && <Button size="sm" variant="primary" icon={Plus} onClick={() => setCreating(true)}>New sprint</Button>}>
        {!project && can('MEMBER') && open && <div className="flex justify-end px-5 py-2"><Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New sprint</Button></div>}
        <Loaded query={sprints} empty={(d) => !d.items.length && <EmptyState icon={Timer} title="No sprints yet">Plan one, add tasks from the backlog, then start it to fix the plan.</EmptyState>}>
          {(d) => <DataTable caption="Sprints" rows={d.items} rowKey={(s) => s.id} columns={columns} />}
        </Loaded>
      </Card>
      {creating && <SprintDialog projectId={project?.id} projects={projects} onClose={() => setCreating(false)} onCreated={(s) => void navigate(to(`/sprints/${s.id}`))} />}
    </div>
  );
}

function VelocityChart({ projectId }: { projectId: string }) {
  const { at } = useWorkspace();
  const velocity = useGet<Velocity>(at(`/sprints/velocity${query({ projectId })}`));
  const items = velocity.data?.items ?? [];
  if (!items.length) return null;
  const average = items.reduce((sum, s) => sum + s.completedPoints, 0) / items.length;
  return (
    <ChartCard title="Velocity" description={`Points planned when each sprint started, and points of the tasks that were done when it closed. On average, ${average.toFixed(1)} points were completed in the last ${plural(items.length, 'sprint')}.`}
      rows={items} rowKey={(s) => s.sprintId} columns={[{ header: 'Sprint', cell: (s) => s.name }, { header: 'Planned points', cell: (s) => s.plannedPoints, numeric: true }, { header: 'Completed points', cell: (s) => s.completedPoints, numeric: true }]}>
      <BarChart label="Planned and completed points per sprint" height={220} data={items} x="name" series={[{ key: 'plannedPoints', label: 'Planned', color: 1 }, { key: 'completedPoints', label: 'Completed', color: 2 }]} />
    </ChartCard>
  );
}

function SprintDialog({ sprint, projectId = '', projects, onClose, onCreated }: { sprint?: Sprint; projectId?: string; projects?: Project[]; onClose: () => void; onCreated?: (s: SprintDetail) => void }) {
  const { at } = useWorkspace();
  const save = useSend((input: unknown) => (sprint ? api<SprintDetail>('PATCH', at(`/sprints/${sprint.id}`), input) : api<SprintDetail>('POST', at('/sprints'), input)), { quiet: true, done: 'Sprint saved', onSuccess: (s) => { onClose(); onCreated?.(s); } });
  const form = useForm<z.ZodType, Record<string, string>>(
    sprint ? UpdateSprint : CreateSprint, { projectId, name: sprint?.name ?? '', goal: sprint?.goal ?? '', startsOn: sprint?.startsOn ?? '', endsOn: sprint?.endsOn ?? '' },
    ({ projectId: project, ...v }) => ({ ...v, ...(sprint ? { version: sprint.version } : { projectId: project }) }), (input) => save.mutateAsync(input),
  );
  const date = (path: string) => (form.errors[path]?.startsWith('Invalid') ? 'Choose a date' : form.errors[path]);
  return (
    <Dialog title={sprint ? 'Edit sprint' : 'New sprint'} onClose={onClose}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        {!sprint && !projectId && <Select label="Project" options={[['', 'Choose a project'], ...(projects ?? []).map((p) => [p.id, p.name] as const)]} {...form.bind('projectId')} error={form.errors.projectId && 'Choose a project'} />}
        <Input label="Name" autoFocus {...form.bind('name')} />
        <Textarea label="Goal" rows={2} hint="What should be true when the sprint ends?" {...form.bind('goal')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Starts" type="date" {...form.bind('startsOn')} error={date('startsOn')} />
          <Input label="Ends" type="date" {...form.bind('endsOn')} error={date('endsOn')} />
        </div>
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={form.busy}>Save sprint</Button></div>
      </form>
    </Dialog>
  );
}

export function SprintPage() {
  const { id } = useParams();
  const { at } = useWorkspace();
  const sprint = useGet<SprintDetail>(at(`/sprints/${id}`), { placeholderData: undefined });
  return <Loaded query={sprint}>{(s) => <SprintView sprint={s} />}</Loaded>;
}

function SprintView({ sprint }: { sprint: SprintDetail }) {
  const { at, to, can } = useWorkspace();
  const navigate = useNavigate();
  const [open, setOpen] = useState<'edit' | 'start' | 'complete' | 'remove' | null>(null);
  const editable = can('MEMBER') && sprint.state !== 'COMPLETED';
  const start = useSend(() => api('POST', at(`/sprints/${sprint.id}/start`), { version: sprint.version }), { done: `${sprint.name} started`, onSuccess: () => setOpen(null) });
  const remove = useSend(() => api('DELETE', at(`/sprints/${sprint.id}`)), { done: 'Sprint removed', onSuccess: () => void navigate(to(`/projects/${sprint.project.key}/sprints`)) });
  const plan = useSend((v: { task: Task; sprintId: string | null }) => api('PATCH', at(`/tasks/${v.task.id}`), { sprintId: v.sprintId, version: v.task.version }));
  const later = sprint.items.filter((i) => i.origin === 'ADDED_LATER').length;
  const columns: Column<SprintDetail['items'][number]>[] = [
    { header: 'Task', className: 'w-full min-w-44', cell: (i) => <TaskLink task={i.task} /> },
    ...(sprint.state === 'COMPLETED'
      ? [{ header: 'Outcome', cell: (i) => (i.outcome ? <Badge tone={outcomeTone[i.outcome]}>{labels.sprintOutcome[i.outcome]}</Badge> : null) } as Column<SprintDetail['items'][number]>]
      : [{ header: 'Status', cell: (i) => (i.outcome === 'DROPPED' ? <Badge>Taken out</Badge> : <TaskStatusBadge status={i.task.status} />) } as Column<SprintDetail['items'][number]>]),
    ...(sprint.state === 'PLANNED' ? [] : [{ header: 'In the plan', hideBelow: 'md', cell: (i) => i.origin && <span className={`whitespace-nowrap ${i.origin === 'ADDED_LATER' ? 'text-warning' : 'text-muted'}`}>{labels.sprintOrigin[i.origin]}</span> } as Column<SprintDetail['items'][number]>]),
    { header: 'Assignee', hideBelow: 'lg', cell: (i) => <PersonName person={i.task.assignee} /> },
    { header: 'Points', numeric: true, hideBelow: 'md', cell: (i) => (i.outcome ? i.pointsAtExit : i.task.estimate) ?? <span className="text-muted">None</span> },
    ...(editable ? [{ header: 'Change', cell: (i) => i.outcome ? null : <IconButton icon={X} label={`Take ${i.task.key} out of the sprint`} disabled={plan.isPending} onClick={() => plan.mutate({ task: i.task, sprintId: null })} /> } as Column<SprintDetail['items'][number]>] : []),
  ];
  return (
    <>
      <PageHeader
        above={<Link to={to(`/projects/${sprint.project.key}/sprints`)} className="mb-1 inline-block text-muted hover:text-text hover:underline">{sprint.project.name}</Link>}
        title={<span className="flex flex-wrap items-center gap-3">{sprint.name}<Badge tone={stateTone[sprint.state]}>{labels.sprintState[sprint.state]}</Badge></span>}
        description={<>{sprint.goal && <p>{sprint.goal}</p>}<p className="mt-1 text-[13px]">{formatDay(sprint.startsOn)} to {formatDay(sprint.endsOn)}{sprint.completedAt && `, completed ${formatDateTime(sprint.completedAt)}`}</p></>}
        actions={editable && <>
          <Button icon={Pencil} onClick={() => setOpen('edit')}>Edit</Button>
          {sprint.state === 'PLANNED' && <Button icon={Trash2} onClick={() => setOpen('remove')}>Remove</Button>}
          {sprint.state === 'PLANNED' ? <Button variant="primary" icon={CirclePlay} onClick={() => setOpen('start')}>Start sprint</Button> : <Button variant="primary" icon={Flag} onClick={() => setOpen('complete')}>Complete sprint</Button>}
        </>} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 sm:gap-4">
        <KpiCard label="Points finished" value={<>{sprint.donePoints} <span className="text-lg text-muted">of {sprint.points}</span></>} note={<ProgressBar done={sprint.donePoints} total={sprint.points} label="Points finished" />} />
        <KpiCard label="Tasks finished" value={<>{sprint.doneCount} <span className="text-lg text-muted">of {sprint.taskCount}</span></>} note={sprint.state === 'PLANNED' ? 'The plan can still change freely' : undefined} />
        <KpiCard label="Added after the start" value={later} note={sprint.state === 'PLANNED' ? 'Counted once the sprint starts' : later ? 'Work that was not in the plan' : 'The plan has held'} />
      </div>
      {sprint.state !== 'PLANNED' && (
        <div className="mb-4 grid items-start gap-4 xl:grid-cols-2">
          <BurndownCard sprintId={sprint.id} />
          <Card title="Sprint flow" flush><Flow sprintId={sprint.id} /></Card>
        </div>
      )}
      <Card title={sprint.state === 'COMPLETED' ? 'What happened to each task' : 'Tasks in this sprint'} flush>
        {sprint.items.length ? <DataTable caption="Tasks in this sprint" rows={sprint.items} rowKey={(i) => `${i.task.id}${i.outcome}${i.pointsAtEntry}`} columns={columns} /> : <EmptyState icon={Timer} title="Nothing planned yet">{editable && 'Add tasks from the backlog below.'}</EmptyState>}
      </Card>
      {editable && <Backlog sprint={sprint} busy={plan.isPending} onAdd={(task) => plan.mutate({ task, sprintId: sprint.id })} />}
      {open === 'edit' && <SprintDialog sprint={sprint} onClose={() => setOpen(null)} />}
      {open === 'remove' && <ConfirmDialog title={`Remove ${sprint.name}?`} action="Remove sprint" busy={remove.isPending} onConfirm={() => remove.mutate(undefined)} onClose={() => setOpen(null)}>Only an empty planned sprint can be removed. Take its tasks out first.</ConfirmDialog>}
      {open === 'start' && (
        <Dialog title={`Start ${sprint.name}?`} onClose={() => setOpen(null)}>
          <p className="text-muted">{plural(sprint.taskCount, 'task')} with {plural(sprint.points, 'point')} become the plan. Tasks added later are marked as such, so you can see how the plan held.</p>
          <div className="mt-5 flex justify-end gap-2"><Button onClick={() => setOpen(null)}>Not yet</Button><Button variant="primary" busy={start.isPending} onClick={() => start.mutate(undefined)}>Start sprint</Button></div>
        </Dialog>
      )}
      {open === 'complete' && <CompleteDialog sprint={sprint} onClose={() => setOpen(null)} />}
    </>
  );
}

function Backlog({ sprint, busy, onAdd }: { sprint: Sprint; busy: boolean; onAdd: (t: Task) => void }) {
  const { at } = useWorkspace();
  const [text, setText] = useState('');
  const tasks = useGet<TaskPage>(at(`/tasks${query({ projectId: sprint.project.id, sprintId: 'none', status: openStatuses.join(','), q: text.trim(), limit: 20 })}`));
  return (
    <Card className="mt-4" title="Add from the backlog" flush action={<div className="w-full sm:w-60"><Input label="Filter the backlog" hideLabel placeholder="Filter the backlog" value={text} onChange={(e) => setText(e.target.value)} /></div>}>
      <Loaded query={tasks} empty={(d) => !d.items.length && <EmptyState title={text ? 'No open task matches' : 'Every open task is already in a sprint'} />}>
        {(d) => (
          <>
            <DataTable caption="Open tasks without a sprint" rows={d.items} rowKey={(t) => t.id} columns={[
              { header: 'Task', className: 'w-full min-w-40', cell: (t) => <TaskLink task={t} /> },
              { header: 'Status', hideBelow: 'md', cell: (t) => <TaskStatusBadge status={t.status} /> },
              { header: 'Points', numeric: true, cell: (t) => t.estimate ?? <span className="text-muted">None</span> },
              { header: 'Change', cell: (t) => <IconButton icon={Plus} label={`Add ${t.key} to the sprint`} disabled={busy} onClick={() => onAdd(t)} /> },
            ]} />
            {d.total > d.items.length && <p className="px-5 py-2 text-[13px] text-muted">Showing {d.items.length} of {d.total}. Filter to find the others.</p>}
          </>
        )}
      </Loaded>
    </Card>
  );
}

function CompleteDialog({ sprint, onClose }: { sprint: SprintDetail; onClose: () => void }) {
  const { at } = useWorkspace();
  const [target, setTarget] = useState('');
  const planned = useGet<List>(at(`/sprints${query({ projectId: sprint.project.id, state: 'PLANNED' })}`)).data?.items ?? [];
  const inside = sprint.items.filter((i) => !i.outcome).map((i) => i.task);
  const done = inside.filter((t) => t.status === 'DONE').length;
  const unfinished = inside.filter((t) => t.status !== 'DONE' && t.status !== 'CANCELED').length;
  const complete = useSend(() => api('POST', at(`/sprints/${sprint.id}/complete`), { moveOpenTasksTo: target || null, version: sprint.version }), { done: `${sprint.name} completed`, onSuccess: onClose });
  return (
    <Dialog title={`Complete ${sprint.name}?`} onClose={onClose}>
      <p className="text-muted">{plural(done, 'task')} finished, {unfinished} unfinished. The result of every task is recorded and cannot be changed afterwards.</p>
      {unfinished > 0 && <div className="mt-4"><Select label={`Move ${plural(unfinished, 'unfinished task')} to`} value={target} onChange={(e) => setTarget(e.target.value)} options={[['', 'The backlog'], ...planned.map((s) => [s.id, s.name] as const)]} /></div>}
      <div className="mt-5 flex justify-end gap-2"><Button onClick={onClose}>Not yet</Button><Button variant="primary" busy={complete.isPending} onClick={() => complete.mutate(undefined)}>Complete sprint</Button></div>
    </Dialog>
  );
}
