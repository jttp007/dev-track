import { useInfiniteQuery } from '@tanstack/react-query';
import { ListChecks, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { labels, type ProjectList, type TaskPage } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState, Loaded } from '@/components/ui/display';
import { Input, optionsOf, Select } from '@/components/ui/field';
import { DataTable } from '@/components/ui/table';
import { memberOptions, useMembers } from '@/features/people';
import { api, query, useGet, type ApiError } from '@/lib/api';
import { formatDay, plural } from '@/lib/format';
import { taskColumns } from './parts';

const filterNames = ['projectId', 'status', 'type', 'priority', 'assigneeId', 'milestoneId', 'sprintId', 'due', 'completedFrom', 'completedTo', 'q', 'archived', 'sort'];

/** Filters live in the address, so a filtered list can be shared, bookmarked and linked from a number on the Overview. */
export function TaskList({ projectId }: { projectId?: string }) {
  const { at } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const members = useMembers();
  const projects = useGet<ProjectList>(projectId ? null : at('/projects'));
  const filter = Object.fromEntries(filterNames.map((name) => [name, params.get(name) ?? '']));
  if (projectId) filter.projectId = projectId;
  const set = (name: string, value: string) => setParams((p) => { if (value) p.set(name, value); else p.delete(name); return p; }, { replace: true });

  const base = at('/tasks');
  const tasks = useInfiniteQuery<TaskPage, ApiError, { items: TaskPage['items']; total: number }, unknown[], string | null>({
    queryKey: [base, filter], initialPageParam: null, getNextPageParam: (last) => last.nextCursor, placeholderData: (previous) => previous,
    queryFn: ({ pageParam, signal }) => api('GET', `${base}${query({ ...filter, cursor: pageParam })}`, undefined, signal),
    select: (data) => ({ items: data.pages.flatMap((p) => p.items), total: data.pages[0]!.total }),
  });

  const [text, setText] = useState(filter.q!);
  useEffect(() => {
    if (text.trim() === filter.q) return;
    const timer = setTimeout(() => set('q', text.trim()), 250);
    return () => clearTimeout(timer);
  });
  const select = (name: string, label: string, all: string, options: readonly (readonly [string, string])[]) => {
    // A link may carry a combination that has no single choice here, such as two statuses.
    const value = filter[name]!;
    const known = !value || options.some(([v]) => v === value);
    return <Select label={label} hideLabel className="sm:!w-auto sm:max-w-44" value={value} onChange={(e) => set(name, e.target.value)} options={[['', all], ...options, ...(known ? [] : [[value, `${label}: selected`] as const])]} />;
  };
  const active = filterNames.filter((n) => n !== 'sort' && filter[n] && !(n === 'projectId' && projectId));

  return (
    <Card flush>
      <div className="grid grid-cols-2 items-center gap-2 px-5 py-3 sm:flex sm:flex-wrap">
        <div className="col-span-2 sm:w-52"><Input label="Filter by text" hideLabel placeholder="Filter by text" value={text} onChange={(e) => setText(e.target.value)} /></div>
        {!projectId && select('projectId', 'Project', 'All projects', (projects.data?.items ?? []).map((p) => [p.id, p.name]))}
        {select('status', 'Status', 'Any status', [['BACKLOG,TODO,IN_PROGRESS,IN_REVIEW', 'Open'], ...optionsOf(labels.taskStatus)])}
        {select('assigneeId', 'Assignee', 'Anyone', [['me', 'Assigned to me'], ['none', 'Unassigned'], ...memberOptions(members)])}
        {select('priority', 'Priority', 'Any priority', optionsOf(labels.taskPriority))}
        {select('type', 'Type', 'Any type', optionsOf(labels.taskType))}
        {select('due', 'Due', 'Any due date', [['overdue', 'Overdue'], ['next7', 'Due in 7 days']])}
        {select('archived', 'Archived', 'Not archived', [['true', 'Archived']])}
        <span className="ml-auto hidden sm:block" />
        <Select label="Sort by" hideLabel className="sm:!w-auto" value={filter.sort || '-updatedAt'} onChange={(e) => set('sort', e.target.value === '-updatedAt' ? '' : e.target.value)}
          options={[['-updatedAt', 'Recently changed'], ['-createdAt', 'Newest'], ['createdAt', 'Oldest'], ['dueDate', 'Due date']]} />
      </div>
      <div className="flex min-h-9 flex-wrap items-center gap-x-4 px-5 text-[13px] text-muted">
        <span role="status">{tasks.data && plural(tasks.data.total, 'task')}</span>
        {(filter.completedFrom || filter.completedTo) && (
          <span className="inline-flex items-center gap-1">Finished {filter.completedFrom && `from ${formatDay(filter.completedFrom)}`} {filter.completedTo && `until ${formatDay(filter.completedTo)}`}</span>
        )}
        {active.length > 0 && <Button size="sm" variant="ghost" icon={X} onClick={() => { setText(''); setParams({}, { replace: true }); }}>Clear filters</Button>}
      </div>
      <Loaded query={tasks} empty={(d) => !d.items.length && (
        <EmptyState icon={ListChecks} title={active.length ? 'No task matches these filters' : 'No tasks yet'}>{active.length ? 'Remove a filter to see more.' : 'Create the first one with New task.'}</EmptyState>
      )}>
        {(d) => (
          <>
            <DataTable caption="Tasks" columns={taskColumns} rows={d.items} rowKey={(t) => t.id} />
            {tasks.hasNextPage && <div className="flex justify-center p-4"><Button busy={tasks.isFetchingNextPage} onClick={() => void tasks.fetchNextPage()}>Show more tasks</Button></div>}
          </>
        )}
      </Loaded>
    </Card>
  );
}
