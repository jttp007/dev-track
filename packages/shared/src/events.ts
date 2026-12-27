/** Every activity event type. The list in docs/data-model.md describes the same set. */
export const eventTypes = [
  'workspace.created', 'workspace.updated', 'member.invited', 'member.joined', 'member.role_changed', 'member.removed',
  'team.created', 'team.updated', 'team.member_added', 'team.member_removed', 'team.archived',
  'project.created', 'project.updated', 'project.archived',
  'milestone.created', 'milestone.updated', 'milestone.completed', 'milestone.reopened', 'milestone.archived',
  'task.created', 'task.updated', 'task.status_changed', 'task.assignee_changed', 'task.sprint_changed', 'task.milestone_changed', 'task.archived',
  'sprint.created', 'sprint.updated', 'sprint.started', 'sprint.completed', 'sprint.archived',
  'comment.added', 'comment.edited', 'comment.deleted',
  'report.requested', 'report.ready',
  'environment.created', 'token.created', 'token.revoked', 'deployment.started', 'deployment.finished', 'deployment.failure_reported', 'deployment.recovered',
] as const;
export type EventType = (typeof eventTypes)[number];
