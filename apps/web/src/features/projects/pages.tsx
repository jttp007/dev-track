import { Archive, Check, EllipsisVertical, Flag, FolderKanban, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, Outlet, useNavigate, useParams, useSearchParams } from 'react-router';
import { CreateMilestone, CreateProject, labels, UpdateMilestone, UpdateProject, type Milestone, type MilestoneList, type Project, type ProjectList, type ProjectStatus, type Team } from '@devtrack/shared';
import type { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Card, PageHeader } from '@/components/ui/card';
import { Badge, EmptyState, Loaded, ProgressBar, type Tone } from '@/components/ui/display';
import { Input, optionsOf, Select, Textarea } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { ConfirmDialog, Dialog, Menu } from '@/components/ui/overlay';
import { DataTable } from '@/components/ui/table';
import { TabLinks } from '@/components/ui/tabs';
import { ActivityExplorer } from '@/features/activity/page';
import { SprintSection } from '@/features/sprints/pages';
import { NewTaskDialog, orNull } from '@/features/tasks/task-form';
import { TaskList } from '@/features/tasks/task-list';
import { api, query, useGet, useSend } from '@/lib/api';
import { formatDateTime, formatDay, percent, plural } from '@/lib/format';
import { useProject } from './context';

const tones: Record<ProjectStatus, Tone> = { PLANNED: 'info', ACTIVE: 'success', ON_HOLD: 'warning', COMPLETED: 'neutral' };
export const ProjectStatusBadge = ({ status }: { status: ProjectStatus }) => <Badge tone={tones[status]}>{labels.projectStatus[status]}</Badge>;

export function ProjectsPage() {
  const { at, to, can } = useWorkspace();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const archived = params.get('archived') ?? '';
  const projects = useGet<ProjectList>(at(`/projects${query({ status, archived })}`));
  const set = (name: string, value: string) => setParams((p) => { if (value) p.set(name, value); else p.delete(name); return p; }, { replace: true });
  return (
    <>
      <PageHeader title="Projects" actions={
        <>
          <Select label="Status" hideLabel className="!w-auto" value={status} onChange={(e) => set('status', e.target.value)} options={[['', 'Any status'], ...optionsOf(labels.projectStatus)]} />
          <Select label="Archived" hideLabel className="!w-auto" value={archived} onChange={(e) => set('archived', e.target.value)} options={[['', 'Not archived'], ['true', 'Archived']]} />
          {can('ADMIN') && <Button variant="primary" icon={Plus} onClick={() => set('new', '1')}>New project</Button>}
        </>
      } />
      <Card flush>
        <Loaded query={projects} empty={(d) => !d.items.length && (
          <EmptyState icon={FolderKanban} title={status || archived ? 'No project matches' : 'No projects yet'}>{!status && !archived && 'A project holds tasks, sprints and milestones.'}</EmptyState>
        )}>
          {(d) => <DataTable caption="Projects" rows={d.items} rowKey={(p) => p.id} columns={[
            { header: 'Project', className: 'w-full min-w-44', cell: (p) => <Link to={to(`/projects/${p.key}`)} className="hover:text-primary hover:underline"><span className="mr-2 text-[13px] text-muted">{p.key}</span><span className="font-medium">{p.name}</span></Link> },
            { header: 'Status', cell: (p) => <ProjectStatusBadge status={p.status} /> },
            { header: 'Progress', className: 'min-w-40', hideBelow: 'md', cell: (p) => <span className="flex items-center gap-3"><ProgressBar done={p.doneCount} total={p.taskCount} label={`${p.name} progress`} /><span className="shrink-0 text-[13px] text-muted tabular-nums">{p.doneCount} of {p.taskCount}</span></span> },
            { header: 'Overdue', numeric: true, hideBelow: 'md', cell: (p) => (p.overdueCount ? <Link className="text-danger hover:underline" to={to(`/tasks${query({ projectId: p.id, due: 'overdue' })}`)}>{p.overdueCount}</Link> : <span className="text-muted">0</span>) },
            { header: 'Team', hideBelow: 'lg', cell: (p) => (p.team ? <Link className="whitespace-nowrap hover:text-primary hover:underline" to={to(`/teams/${p.team.id}`)}>{p.team.name}</Link> : <span className="text-muted">None</span>) },
            { header: 'Target date', hideBelow: 'lg', cell: (p) => (p.targetDate ? <span className="whitespace-nowrap">{formatDay(p.targetDate)}</span> : <span className="text-muted">None</span>) },
          ]} />}
        </Loaded>
      </Card>
      {params.get('new') && can('ADMIN') && <ProjectDialog onClose={() => set('new', '')} onCreated={(p) => void navigate(to(`/projects/${p.key}`))} />}
    </>
  );
}

function ProjectDialog({ project, onClose, onCreated }: { project?: Project; onClose: () => void; onCreated?: (p: Project) => void }) {
  const { at } = useWorkspace();
  const teams = useGet<{ items: Team[] }>(at('/teams')).data?.items ?? [];
  const save = useSend((input: unknown) => (project ? api<Project>('PATCH', at(`/projects/${project.id}`), input) : api<Project>('POST', at('/projects'), input)), {
    quiet: true, done: project ? 'Project saved' : 'Project created', onSuccess: (p) => { onClose(); onCreated?.(p); },
  });
  const form = useForm<z.ZodType, Record<string, string>>(
    project ? UpdateProject : CreateProject,
    { key: '', name: project?.name ?? '', description: project?.description ?? '', status: project?.status ?? 'ACTIVE', teamId: project?.team?.id ?? '', startDate: project?.startDate ?? '', targetDate: project?.targetDate ?? '' },
    ({ key, ...v }) => ({ ...v, teamId: orNull(v.teamId), startDate: orNull(v.startDate), targetDate: orNull(v.targetDate), ...(project ? { version: project.version } : { key }) }),
    (input) => save.mutateAsync(input),
  );
  return (
    <Dialog title={project ? 'Edit project' : 'New project'} onClose={onClose}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <Input label="Name" autoFocus {...form.bind('name')} />
        {!project && <Input label="Key" hint="Starts every task number, such as WEB-12. It cannot change later" maxLength={6} className="uppercase" {...form.bind('key')} />}
        <Textarea label="Description" {...form.bind('description')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Status" options={optionsOf(labels.projectStatus)} {...form.bind('status')} />
          <Select label="Team" options={[['', 'No team'], ...teams.map((t) => [t.id, t.name] as const)]} {...form.bind('teamId')} />
          <Input label="Start date" type="date" {...form.bind('startDate')} />
          <Input label="Target date" type="date" {...form.bind('targetDate')} />
        </div>
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={form.busy}>{project ? 'Save project' : 'Create project'}</Button></div>
      </form>
    </Dialog>
  );
}

export function ProjectLayout() {
  const { key } = useParams();
  const { at } = useWorkspace();
  const find = (list?: ProjectList) => list?.items.find((p) => p.key === key?.toUpperCase());
  const current = useGet<ProjectList>(at('/projects'));
  const live = find(current.data);
  const archived = useGet<ProjectList>(current.data && !live ? at('/projects?archived=true') : null);
  const project = live ?? find(archived.data);
  if (project) return <ProjectView key={project.id} project={project} />;
  if (archived.data) return <EmptyState icon={FolderKanban} title={`There is no project ${key} in this workspace`} />;
  return <Loaded query={archived.error ? archived : { ...current, data: undefined }}>{() => null}</Loaded>;
}

function ProjectView({ project }: { project: Project }) {
  const { at, to, can } = useWorkspace();
  const navigate = useNavigate();
  const [open, setOpen] = useState<'edit' | 'archive' | null>(null);
  const base = to(`/projects/${project.key}`);
  const archive = useSend(() => api('DELETE', at(`/projects/${project.id}`)), { done: `${project.name} archived`, onSuccess: () => void navigate(to('/projects')) });
  const editable = can('MEMBER') && !project.archivedAt;
  return (
    <>
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{project.name}<ProjectStatusBadge status={project.status} />{project.archivedAt && <Badge>Archived, read-only</Badge>}</span>}
        description={<>
          {project.description && <p>{project.description}</p>}
          <p className="mt-1 text-[13px]">{percent(project.doneCount, project.taskCount)}% finished, {project.doneCount} of {plural(project.taskCount, 'task')}.{project.team && ` Team ${project.team.name}.`}{project.targetDate && ` Target ${formatDay(project.targetDate)}.`}</p>
        </>}
        actions={editable && <>
          <Button icon={Pencil} onClick={() => setOpen('edit')}>Edit project</Button>
          {can('ADMIN') && <Button icon={Archive} onClick={() => setOpen('archive')}>Archive</Button>}
        </>} />
      <TabLinks label="Project" tabs={[{ to: base, label: 'Board', end: true }, { to: `${base}/tasks`, label: 'Tasks' }, { to: `${base}/sprints`, label: 'Sprints' }, { to: `${base}/milestones`, label: 'Milestones' }, { to: `${base}/activity`, label: 'Activity' }, { to: `${base}/reports`, label: 'Reports' }]} />
      <Outlet context={project} />
      {open === 'edit' && <ProjectDialog project={project} onClose={() => setOpen(null)} />}
      {open === 'archive' && <ConfirmDialog title={`Archive ${project.name}?`} action="Archive project" busy={archive.isPending} onConfirm={() => archive.mutate(undefined)} onClose={() => setOpen(null)}>Its tasks, sprints and milestones become read-only and leave all lists and numbers. Nothing is deleted.</ConfirmDialog>}
    </>
  );
}

export function ProjectTasks() {
  const project = useProject();
  const { can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  return (
    <>
      {can('MEMBER') && !project.archivedAt && <div className="mb-4 flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New task</Button></div>}
      <TaskList projectId={project.id} />
      {creating && <NewTaskDialog initial={{ projectId: project.id }} onClose={() => setCreating(false)} />}
    </>
  );
}
export const ProjectSprints = () => <SprintSection project={useProject()} />;
export const ProjectActivity = () => <ActivityExplorer projectId={useProject().id} />;

export function ProjectMilestones() {
  const project = useProject();
  const { at, to, can } = useWorkspace();
  const editable = can('MEMBER') && !project.archivedAt;
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null);
  const milestones = useGet<MilestoneList>(at(`/milestones${query({ projectId: project.id })}`));
  const complete = useSend((m: Milestone) => api('PATCH', at(`/milestones/${m.id}`), { completed: !m.completedAt, version: m.version }), { done: 'Milestone saved' });
  const archive = useSend((m: Milestone) => api('DELETE', at(`/milestones/${m.id}`)), { done: 'Milestone removed' });
  return (
    <>
      {editable && <div className="mb-4 flex justify-end"><Button variant="primary" icon={Plus} onClick={() => setEditing('new')}>New milestone</Button></div>}
      <Card flush>
        <Loaded query={milestones} empty={(d) => !d.items.length && <EmptyState icon={Flag} title="No milestones yet">A milestone is a date by which a set of tasks must be finished, such as a beta release.</EmptyState>}>
          {(d) => (
            <ul>
              {d.items.map((m) => (
                <li key={m.id} className="flex items-start gap-4 border-b border-border px-5 py-4 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">{m.name}{m.completedAt && <Badge tone="success">Completed {formatDateTime(m.completedAt)}</Badge>}</p>
                    {m.description && <p className="mt-0.5 max-w-[75ch] text-muted">{m.description}</p>}
                    <div className="mt-2.5 flex max-w-md items-center gap-3 text-[13px] text-muted">
                      <ProgressBar done={m.doneCount} total={m.taskCount} label={`${m.name} progress`} />
                      <Link to={`${to('/tasks')}${query({ projectId: project.id, milestoneId: m.id })}`} className="shrink-0 hover:text-text hover:underline">{m.doneCount} of {plural(m.taskCount, 'task')}</Link>
                    </div>
                  </div>
                  <p className="shrink-0 text-muted">{m.dueDate ? `Due ${formatDay(m.dueDate)}` : 'No date'}</p>
                  {editable && <Menu icon={EllipsisVertical} label={`Actions for ${m.name}`} items={[
                    { label: 'Edit', icon: Pencil, onSelect: () => setEditing(m) },
                    { label: m.completedAt ? 'Reopen' : 'Mark as completed', icon: m.completedAt ? RotateCcw : Check, onSelect: () => complete.mutate(m) },
                    { label: 'Remove', icon: Trash2, danger: true, onSelect: () => archive.mutate(m) },
                  ]} />}
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Card>
      {editing && <MilestoneDialog projectId={project.id} milestone={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function MilestoneDialog({ projectId, milestone, onClose }: { projectId: string; milestone?: Milestone; onClose: () => void }) {
  const { at } = useWorkspace();
  const save = useSend((input: unknown) => (milestone ? api('PATCH', at(`/milestones/${milestone.id}`), input) : api('POST', at('/milestones'), input)), { quiet: true, done: 'Milestone saved', onSuccess: onClose });
  const form = useForm<z.ZodType, Record<string, string>>(
    milestone ? UpdateMilestone : CreateMilestone, { name: milestone?.name ?? '', description: milestone?.description ?? '', dueDate: milestone?.dueDate ?? '' },
    (v) => ({ ...v, dueDate: orNull(v.dueDate), ...(milestone ? { version: milestone.version } : { projectId }) }), (input) => save.mutateAsync(input),
  );
  return (
    <Dialog title={milestone ? 'Edit milestone' : 'New milestone'} onClose={onClose}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <Input label="Name" autoFocus {...form.bind('name')} />
        <Textarea label="Description" rows={3} {...form.bind('description')} />
        <Input label="Due date" type="date" {...form.bind('dueDate')} />
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={form.busy}>Save milestone</Button></div>
      </form>
    </Dialog>
  );
}
