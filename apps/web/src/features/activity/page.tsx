import { useSearchParams } from 'react-router';
import type { EventType, ProjectList } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Card, PageHeader } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/field';
import { memberOptions, useMembers } from '@/features/people';
import { useGet } from '@/lib/api';
import { PagedFeed } from './paged-feed';

const groups: [string, EventType[]][] = [
  ['Status changes', ['task.status_changed']],
  ['Tasks created or changed', ['task.created', 'task.updated', 'task.assignee_changed', 'task.sprint_changed', 'task.milestone_changed', 'task.archived']],
  ['Comments', ['comment.added', 'comment.edited', 'comment.deleted']],
  ['Sprints', ['sprint.created', 'sprint.updated', 'sprint.started', 'sprint.completed', 'sprint.archived']],
  ['Milestones', ['milestone.created', 'milestone.updated', 'milestone.completed', 'milestone.reopened', 'milestone.archived']],
  ['Deployments', ['deployment.started', 'deployment.finished', 'deployment.failure_reported', 'deployment.recovered']],
  ['People and teams', ['member.invited', 'member.joined', 'member.role_changed', 'member.removed', 'team.created', 'team.updated', 'team.member_added', 'team.member_removed', 'team.archived']],
];

/** What happened, narrowed by filters that live in the address. */
export function ActivityExplorer({ projectId }: { projectId?: string }) {
  const { at } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const members = useMembers();
  const projects = useGet<ProjectList>(projectId ? null : at('/projects'));
  const names = ['projectId', 'actorId', 'type', 'from', 'to'];
  const filter = Object.fromEntries(names.map((n) => [n, params.get(n) ?? '']));
  if (projectId) filter.projectId = projectId;
  const bind = (name: string) => ({ value: filter[name]!, onChange: (e: { target: { value: string } }) => setParams((p) => { if (e.target.value) p.set(name, e.target.value); else p.delete(name); return p; }, { replace: true }) });
  const active = names.some((n) => params.get(n));
  return (
    <Card>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        {!projectId && <div className="w-full sm:w-44"><Select label="Project" options={[['', 'All projects'], ...(projects.data?.items ?? []).map((p) => [p.id, p.name] as const)]} {...bind('projectId')} /></div>}
        <div className="w-full sm:w-40"><Select label="Person" options={[['', 'Everyone'], ...memberOptions(members)]} {...bind('actorId')} /></div>
        <div className="w-full sm:w-52"><Select label="What" options={[['', 'Everything'], ...groups.map(([name, types]) => [types.join(','), name] as const)]} {...bind('type')} /></div>
        <div className="min-w-0 flex-1 sm:flex-none"><Input label="From" type="date" max={filter.to || undefined} {...bind('from')} /></div>
        <div className="min-w-0 flex-1 sm:flex-none"><Input label="To" type="date" min={filter.from || undefined} {...bind('to')} /></div>
        {active && <Button onClick={() => setParams({}, { replace: true })}>Clear filters</Button>}
      </div>
      <PagedFeed filter={filter} />
    </Card>
  );
}

export const ActivityPage = () => <><PageHeader title="Activity" description="Everything that people, pipelines and DevTrack itself have done in this workspace." /><ActivityExplorer /></>;
