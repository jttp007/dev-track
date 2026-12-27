import { Bug, ChevronDown, ChevronsUp, ChevronUp, Equal, Sparkles, Wrench, type LucideIcon } from 'lucide-react';
import { Link } from 'react-router';
import { labels, type Task, type TaskPriority, type TaskStatus, type TaskType } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Badge, PersonName, type Tone } from '@/components/ui/display';
import type { Column } from '@/components/ui/table';
import { formatDay } from '@/lib/format';

const statusTone: Record<TaskStatus, Tone> = { BACKLOG: 'neutral', TODO: 'info', IN_PROGRESS: 'primary', IN_REVIEW: 'warning', DONE: 'success', CANCELED: 'neutral' };
export const TaskStatusBadge = ({ status }: { status: TaskStatus }) => <Badge tone={statusTone[status]}>{labels.taskStatus[status]}</Badge>;

const typeIcons: Record<TaskType, [LucideIcon, string]> = { FEATURE: [Sparkles, 'text-secondary'], BUG: [Bug, 'text-danger'], CHORE: [Wrench, 'text-muted'] };
export function TypeIcon({ type }: { type: TaskType }) {
  const [Icon, color] = typeIcons[type];
  return <Icon role="img" aria-label={labels.taskType[type]} className={`size-4 shrink-0 ${color}`}><title>{labels.taskType[type]}</title></Icon>;
}

const priorityIcons: Record<TaskPriority, [LucideIcon, string]> = { URGENT: [ChevronsUp, 'text-danger'], HIGH: [ChevronUp, 'text-warning'], MEDIUM: [Equal, 'text-muted'], LOW: [ChevronDown, 'text-muted'] };
export function Priority({ value, compact }: { value: TaskPriority; compact?: boolean }) {
  const [Icon, color] = priorityIcons[value];
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap" title={`${labels.taskPriority[value]} priority`}>
      <Icon className={`size-4 ${color}`} aria-hidden /><span className={compact ? 'sr-only' : ''}>{labels.taskPriority[value]}</span>
    </span>
  );
}

export function DueDate({ task }: { task: Pick<Task, 'dueDate' | 'overdue'> }) {
  if (!task.dueDate) return <span className="text-muted">None</span>;
  return <span className={`whitespace-nowrap ${task.overdue ? 'text-danger' : ''}`}>{formatDay(task.dueDate)}{task.overdue && <span className="sr-only"> (overdue)</span>}</span>;
}

export function TaskName({ task }: { task: Pick<Task, 'key' | 'title'> }) {
  const { to } = useWorkspace();
  return <Link to={to(`/tasks/${task.key}`)} className="min-w-0 hover:text-primary hover:underline"><span className="mr-1 text-[13px] text-muted tabular-nums">{task.key}</span>{' '}<span className="font-medium break-words">{task.title}</span></Link>;
}
export const TaskLink = ({ task }: { task: Pick<Task, 'key' | 'title' | 'type'> }) => <span className="flex min-w-0 items-center gap-2.5"><TypeIcon type={task.type} /><TaskName task={task} /></span>;

export const taskColumns: Column<Task>[] = [
  { header: 'Task', cell: (t) => <TaskLink task={t} />, className: 'w-full min-w-52' },
  { header: 'Status', cell: (t) => <TaskStatusBadge status={t.status} /> },
  { header: 'Priority', cell: (t) => <Priority value={t.priority} />, hideBelow: 'lg' },
  { header: 'Assignee', cell: (t) => <PersonName person={t.assignee} />, hideBelow: 'md', className: 'min-w-36' },
  { header: 'Due', cell: (t) => <DueDate task={t} />, hideBelow: 'md' },
  { header: 'Points', cell: (t) => t.estimate ?? <span className="text-muted">None</span>, numeric: true, hideBelow: 'xl' },
];
