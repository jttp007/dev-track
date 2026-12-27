import type { Activity } from './work.ts';

/** Hours for short times, days for long ones. Pages and the assistant use the same function, so they show the same text. */
export const formatHours = (hours: number) => (hours < 1 ? `${Math.round(hours * 60)} min` : hours < 48 ? `${hours.toFixed(1)} h` : `${(hours / 24).toFixed(1)} days`);
export const formatRate = (rate: number) => `${Math.round(rate * 100)}%`;

/** The page of the record that an event is about, inside the workspace. */
export function activityLink(e: Pick<Activity, 'entityType' | 'entityId' | 'entityLabel'> & { project: { key: string } | null }): string | null {
  switch (e.entityType) {
    case 'task': return `/tasks/${e.entityLabel}`;
    case 'sprint': return `/sprints/${e.entityId}`;
    case 'team': return `/teams/${e.entityId}`;
    case 'project': return e.project && `/projects/${e.project.key}`;
    case 'deployment': return `/deployments/${e.entityId}`;
    case 'report': return e.project && `/projects/${e.project.key}/reports/${e.entityId}`;
    case 'milestone': return e.project && `/projects/${e.project.key}/milestones`;
    default: return null;
  }
}
