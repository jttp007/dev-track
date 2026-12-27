import { CreateTask, labels, type MilestoneList, type ProjectList, type SprintList, type Task } from '@devtrack/shared';
import type { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Input, optionsOf, Select, Textarea } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { Dialog } from '@/components/ui/overlay';
import { memberOptions, useMembers, workers } from '@/features/people';
import { api, query, useGet, useSend } from '@/lib/api';

export const orNull = (value: string | undefined) => value || null;
export const toNumber = (value: string | undefined) => (value?.trim() ? Number(value) : null);

type Values = Record<'projectId' | 'title' | 'description' | 'type' | 'priority' | 'status' | 'estimate' | 'assigneeId' | 'milestoneId' | 'sprintId' | 'dueDate', string>;

/** The milestones and open sprints a task of this project can belong to. */
export function useProjectChoices(projectId: string) {
  const { at } = useWorkspace();
  const milestones = useGet<MilestoneList>(projectId ? at(`/milestones${query({ projectId })}`) : null).data?.items ?? [];
  const sprints = useGet<SprintList>(projectId ? at(`/sprints${query({ projectId, state: 'PLANNED,ACTIVE' })}`) : null).data?.items ?? [];
  return {
    milestones: [['', 'No milestone'], ...milestones.map((m) => [m.id, m.name] as const)] as const,
    sprints: [['', 'No sprint'], ...sprints.map((s) => [s.id, s.state === 'ACTIVE' ? `${s.name} (active)` : s.name] as const)] as const,
  };
}

export function NewTaskDialog({ initial = {}, onClose }: { initial?: Partial<Values>; onClose: () => void }) {
  const { at } = useWorkspace();
  const projects = useGet<ProjectList>(at('/projects'));
  const members = workers(useMembers());
  const create = useSend((input: z.output<typeof CreateTask>) => api<Task>('POST', at('/tasks'), input), { quiet: true, done: 'Task created', onSuccess: onClose });
  const form = useForm(
    CreateTask,
    { projectId: '', title: '', description: '', type: 'FEATURE', priority: 'MEDIUM', status: 'BACKLOG', estimate: '', assigneeId: '', milestoneId: '', sprintId: '', dueDate: '', ...initial } as Values,
    (v) => ({ ...v, estimate: toNumber(v.estimate), assigneeId: orNull(v.assigneeId), milestoneId: orNull(v.milestoneId), sprintId: orNull(v.sprintId), dueDate: orNull(v.dueDate) }),
    (input) => create.mutateAsync(input),
  );
  const { milestones, sprints } = useProjectChoices(form.values.projectId);
  return (
    <Dialog title="New task" onClose={onClose}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        {!initial.projectId && (
          <Select label="Project" options={[['', 'Choose a project'], ...(projects.data?.items ?? []).map((p) => [p.id, p.name] as const)]} {...form.bind('projectId')} error={form.errors.projectId && 'Choose a project'}
            onChange={(e) => form.setValues((v) => ({ ...v, projectId: e.target.value, milestoneId: '', sprintId: '' }))} />
        )}
        <Input label="Title" autoFocus maxLength={200} {...form.bind('title')} />
        <Textarea label="Description" {...form.bind('description')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select label="Type" options={optionsOf(labels.taskType)} {...form.bind('type')} />
          <Select label="Priority" options={optionsOf(labels.taskPriority)} {...form.bind('priority')} />
          <Select label="Status" options={optionsOf(labels.taskStatus)} {...form.bind('status')} />
          <Input label="Estimate in points" inputMode="numeric" {...form.bind('estimate')} error={form.errors.estimate && 'Use a whole number from 0 to 100'} />
          <Select label="Assignee" options={[['', 'Unassigned'], ...memberOptions(members)]} {...form.bind('assigneeId')} />
          <Input label="Due date" type="date" {...form.bind('dueDate')} />
          <Select label="Milestone" options={milestones} {...form.bind('milestoneId')} />
          <Select label="Sprint" options={sprints} {...form.bind('sprintId')} />
        </div>
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={form.busy}>Create task</Button></div>
      </form>
    </Dialog>
  );
}
