import { Archive, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { labels, UpdateTask, type Task } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Card, PageHeader } from '@/components/ui/card';
import { Badge, Loaded } from '@/components/ui/display';
import { Input, optionsOf, Select, Textarea } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { memberOptions, useMembers, workers } from '@/features/people';
import { api, useGet, useSend } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { Comments } from './comments';
import { History } from './history';
import { DueDate, TypeIcon } from './parts';
import { orNull, toNumber, useProjectChoices } from './task-form';

export function TaskPage() {
  const { key } = useParams();
  const { at } = useWorkspace();
  const task = useGet<Task>(at(`/tasks/${key}`), { placeholderData: undefined });
  return <Loaded query={task}>{(t) => <TaskView key={t.id} task={t} />}</Loaded>;
}

function TaskView({ task }: { task: Task }) {
  const { at, to, can } = useWorkspace();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const editable = can('MEMBER') && !task.archivedAt;
  const archive = useSend(() => api('DELETE', at(`/tasks/${task.id}`)), { done: `${task.key} archived`, onSuccess: () => void navigate(to(`/projects/${task.project.key}`)) });
  return (
    <>
      <PageHeader
        above={<p className="mb-1 flex items-center gap-2 text-muted"><TypeIcon type={task.type} /><Link to={to(`/projects/${task.project.key}`)} className="hover:text-text hover:underline">{task.project.name}</Link><span className="tabular-nums">{task.key}</span>{task.archivedAt && <Badge>Archived</Badge>}</p>}
        title={task.title}
        actions={editable && !editing && <><Button icon={Pencil} onClick={() => setEditing(true)}>Edit text</Button><Button icon={Archive} onClick={() => setArchiving(true)}>Archive</Button></>} />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          <Card title="Description">
            {editing ? <TextForm task={task} onClose={() => setEditing(false)} /> : task.description
              ? <p className="max-w-[80ch] break-words whitespace-pre-wrap">{task.description}</p>
              : <p className="text-muted">No description.{editable && ' Use Edit text to add what is needed and why.'}</p>}
          </Card>
          <Card title="Comments"><Comments taskId={task.id} editable={editable} /></Card>
          <History taskId={task.id} />
        </div>
        <Card title="Details" className="lg:sticky lg:top-20"><Details task={task} editable={editable} /></Card>
      </div>
      {archiving && <ConfirmDialog title={`Archive ${task.key}?`} action="Archive task" busy={archive.isPending} onConfirm={() => archive.mutate(undefined)} onClose={() => setArchiving(false)}>It leaves the board, lists and counts. Its history stays, and you can find it with the Archived filter.</ConfirmDialog>}
    </>
  );
}

/** When someone else saved first, the typed text stays, their version is shown, and saving again is a deliberate choice. */
function TextForm({ task, onClose }: { task: Task; onClose: () => void }) {
  const { at } = useWorkspace();
  const [opened, setOpened] = useState(task);
  const changed = task.title !== opened.title || task.description !== opened.description;
  const save = useSend((input: UpdateTask) => api<Task>('PATCH', at(`/tasks/${task.id}`), input), { quiet: true, done: 'Task saved', onSuccess: onClose });
  const form = useForm(UpdateTask, { title: task.title, description: task.description }, (v) => ({ ...v, version: opened.version }), (input) => save.mutateAsync(input));
  return (
    <form noValidate onSubmit={form.submit} className="space-y-4">
      {opened.version === task.version ? <FormError>{form.message}</FormError> : (
        <div role="alert" className="rounded-control border border-warning/50 bg-warning/10 p-3">
          <p className="font-medium">This task changed while you were editing. Your text below is not lost.</p>
          {changed && <div className="mt-2 text-muted"><p>The saved version now reads:</p><p className="mt-1 font-medium text-text">{task.title}</p><p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap">{task.description || 'No description'}</p></div>}
          <Button size="sm" className="mt-3" onClick={() => setOpened(task)}>{changed ? 'Replace it with my text when I save' : 'Continue with my text'}</Button>
        </div>
      )}
      <Input label="Title" maxLength={200} {...form.bind('title')} />
      <Textarea label="Description" rows={10} {...form.bind('description')} />
      <div className="flex gap-2"><Button type="submit" variant="primary" busy={form.busy} disabled={opened.version !== task.version}>Save text</Button><Button onClick={onClose}>Cancel</Button></div>
    </form>
  );
}

/** Each field is saved as soon as it changes. */
function Details({ task, editable }: { task: Task; editable: boolean }) {
  const { at } = useWorkspace();
  const members = workers(useMembers());
  const { milestones, sprints } = useProjectChoices(task.project.id);
  const save = useSend((change: Omit<UpdateTask, 'version'>) => api<Task>('PATCH', at(`/tasks/${task.id}`), { ...change, version: task.version }), { done: 'Saved' });
  const people = memberOptions(members);
  // The current value stays selectable even when it is no longer offered, such as a former member.
  const withCurrent = (options: readonly (readonly [string, string])[], current: { id: string; name: string } | null) => (current && !options.some(([id]) => id === current.id) ? [...options, [current.id, current.name] as const] : options);
  const blurSave = (field: 'estimate' | 'dueDate', value: string) => {
    const next = field === 'estimate' ? toNumber(value) : orNull(value);
    if (next !== task[field]) save.mutate({ [field]: next });
  };
  const common = { disabled: !editable || save.isPending };
  return (
    <div className="space-y-4">
      <Select label="Status" value={task.status} options={optionsOf(labels.taskStatus)} {...common} onChange={(e) => save.mutate({ status: e.target.value as Task['status'] })} />
      <Select label="Assignee" value={task.assignee?.id ?? ''} options={withCurrent([['', 'Unassigned'], ...people], task.assignee)} {...common} onChange={(e) => save.mutate({ assigneeId: orNull(e.target.value) })} />
      <div className="grid grid-cols-2 gap-4">
        <Select label="Priority" value={task.priority} options={optionsOf(labels.taskPriority)} {...common} onChange={(e) => save.mutate({ priority: e.target.value as Task['priority'] })} />
        <Select label="Type" value={task.type} options={optionsOf(labels.taskType)} {...common} onChange={(e) => save.mutate({ type: e.target.value as Task['type'] })} />
      </div>
      <div className="grid grid-cols-[2fr_3fr] gap-4">
        <Input key={`e${task.version}`} label="Estimate" inputMode="numeric" defaultValue={task.estimate ?? ''} {...common} onBlur={(e) => blurSave('estimate', e.target.value)} />
        <Input key={`d${task.version}`} label="Due date" type="date" defaultValue={task.dueDate ?? ''} {...common} onBlur={(e) => blurSave('dueDate', e.target.value)} />
      </div>
      <Select label="Sprint" value={task.sprint?.id ?? ''} options={withCurrent(sprints, task.sprint)} {...common} onChange={(e) => save.mutate({ sprintId: orNull(e.target.value) })} />
      <Select label="Milestone" value={task.milestone?.id ?? ''} options={withCurrent(milestones, task.milestone)} {...common} onChange={(e) => save.mutate({ milestoneId: orNull(e.target.value) })} />
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-border pt-4 text-[13px] text-muted">
        <dt>Created</dt><dd className="text-text">{formatDateTime(task.createdAt)} by {task.createdBy.name}</dd>
        <dt>Changed</dt><dd className="text-text">{formatDateTime(task.updatedAt)}</dd>
        {task.completedAt && <><dt>Finished</dt><dd className="text-text">{formatDateTime(task.completedAt)}</dd></>}
        {task.overdue && <><dt>Overdue</dt><dd>Since <DueDate task={task} /></dd></>}
      </dl>
    </div>
  );
}
