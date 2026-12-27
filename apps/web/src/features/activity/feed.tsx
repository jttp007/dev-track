import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { activityLink, labels, type Activity, type ProjectStatus, type Role, type TaskStatus } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Avatar } from '@/components/ui/display';
import { formatAgo, formatDateTime, formatDay, plural } from '@/lib/format';

type Named = { id: string; name: string } | null;
const fieldNames: Record<string, string> = {
  title: 'title', name: 'name', description: 'description', goal: 'goal', type: 'type', priority: 'priority', estimate: 'estimate', dueDate: 'due date', startDate: 'start date',
  targetDate: 'target date', startsOn: 'start', endsOn: 'end', status: 'status', teamId: 'team', timeZone: 'time zone',
};
const show = (field: string, value: unknown): string => {
  if (value === null || value === '') return 'none';
  if (field === 'priority') return labels.taskPriority[value as keyof typeof labels.taskPriority];
  if (field === 'type') return labels.taskType[value as keyof typeof labels.taskType];
  if (field === 'status') return labels.projectStatus[value as ProjectStatus];
  return /^\d{4}-\d\d-\d\d$/.test(String(value)) ? formatDay(String(value)) : String(value);
};

function changesText(data: Record<string, unknown>): string {
  const changes = data.changes as Record<string, { from?: unknown; to?: unknown; changed?: boolean }> | string[] | undefined;
  if (!changes) return 'the details';
  if (Array.isArray(changes)) return `the ${changes.map((f) => fieldNames[f] ?? f).join(' and ')}`;
  return Object.entries(changes).map(([field, c]) => c.changed || field === 'teamId' ? `the ${fieldNames[field]}` : `the ${fieldNames[field] ?? field} from ${show(field, c.from)} to ${show(field, c.to)}`).join(', ');
}

/** One sentence per event, without the actor. `subject` is the record, or "this task" on the record's own page. */
export function describe(e: Activity, subject: ReactNode): ReactNode {
  const d = e.data;
  const [from, to] = [d.from as Named, d.to as Named];
  switch (e.type) {
    case 'task.created': return <>created {subject}</>;
    case 'task.status_changed': return <>moved {subject} from {labels.taskStatus[d.from as TaskStatus]} to <strong className="font-medium text-text">{labels.taskStatus[d.to as TaskStatus]}</strong></>;
    case 'task.assignee_changed': return to ? <>assigned {subject} to {to.name}</> : <>unassigned {subject}</>;
    case 'task.sprint_changed': return d.sprintCompleted ? <>completed {from!.name}; {subject} moved to {to?.name ?? 'the backlog'}</> : to ? <>added {subject} to {to.name}</> : <>removed {subject} from {from?.name}</>;
    case 'task.milestone_changed': return to ? <>linked {subject} to milestone {to.name}</> : <>removed {subject} from milestone {from?.name}</>;
    case 'comment.added': return <>commented on {subject}</>;
    case 'comment.edited': return <>edited a comment on {subject}</>;
    case 'comment.deleted': return <>deleted a comment on {subject}</>;
    case 'member.joined': return <>joined the workspace as {labels.role[d.role as Role].toLowerCase()}</>;
    case 'member.invited': return <>invited a new {labels.role[d.role as Role].toLowerCase()}</>;
    case 'member.role_changed': return <>changed the role of {subject} from {labels.role[d.from as Role]} to {labels.role[d.to as Role]}</>;
    case 'member.removed': return d.left ? <>left the workspace</> : <>removed {subject} from the workspace</>;
    case 'team.member_added': return <>added {(d.member as Named)?.name} to team {subject}</>;
    case 'team.member_removed': return <>removed {(d.member as Named)?.name} from team {subject}</>;
    case 'deployment.started': return <>started deployment {subject} to {String(d.environment)}</>;
    case 'deployment.finished': return d.status === 'SUCCEEDED' ? <>deployed {subject} to <strong className="font-medium text-text">{String(d.environment)}</strong></> : <>reported that deployment {subject} to {String(d.environment)} {d.status === 'FAILED' ? 'failed' : 'was canceled'}</>;
    case 'deployment.failure_reported': return <>recorded a problem caused by deployment {subject}</>;
    case 'deployment.recovered': return <>recorded that the problem from deployment {subject} is solved</>;
    case 'token.created': return <>created the deployment token {subject}</>;
    case 'token.revoked': return <>revoked the deployment token {subject}</>;
    case 'report.requested': return <>asked for the status report {subject}</>;
    case 'report.ready': return <>finished the status report {subject}</>;
    case 'sprint.started': return <>started {subject} with {plural(Number(d.tasks), 'task')}</>;
    case 'sprint.completed': return <>completed {subject}: {String(d.completed)} finished, {String(d.spilled)} spilled over, {String(d.dropped)} dropped</>;
  }
  const verb = e.type.split('.')[1]!;
  if (verb === 'updated') return <>changed {subject}: {changesText(d)}</>;
  return <>{verb} {e.entityType === 'workspace' ? 'the workspace' : <>{e.entityType} {subject}</>}</>;
}


export function ActivityItem({ e, own, exact }: { e: Activity; /** On a record's own page, its name is not repeated. */ own?: string; exact?: boolean }) {
  const { to } = useWorkspace();
  const path = activityLink(e);
  const subject = own ? own : path ? <Link className={`font-medium text-text hover:text-primary hover:underline ${e.entityType === 'task' ? 'whitespace-nowrap' : ''}`} to={to(path)}>{e.entityLabel}</Link> : e.entityLabel;
  return (
    <li className="flex gap-3">
      <Avatar name={e.actor.name} />
      <p className="min-w-0 text-muted">
        <span className="font-medium text-text">{e.actor.name}</span> {describe(e, subject)}
        <time dateTime={e.occurredAt} title={formatDateTime(e.occurredAt)} className="ml-2 text-[13px] whitespace-nowrap">{exact ? formatDateTime(e.occurredAt) : formatAgo(e.occurredAt)}</time>
      </p>
    </li>
  );
}

export const ActivityFeed = ({ items }: { items: Activity[] }) => <ol className="space-y-4">{items.map((e) => <ActivityItem key={e.id} e={e} />)}</ol>;
