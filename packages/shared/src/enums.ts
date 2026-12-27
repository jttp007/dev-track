import { z } from 'zod';

export const Role = z.enum(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']);
export type Role = z.infer<typeof Role>;
/** Higher number, more rights. A role can do everything the roles below it can. */
export const roleRank: Record<Role, number> = { VIEWER: 0, MEMBER: 1, ADMIN: 2, OWNER: 3 };
export const hasRole = (actual: Role, needed: Role) => roleRank[actual] >= roleRank[needed];

export const ProjectStatus = z.enum(['PLANNED', 'ACTIVE', 'ON_HOLD', 'COMPLETED']);
export type ProjectStatus = z.infer<typeof ProjectStatus>;
export const SprintState = z.enum(['PLANNED', 'ACTIVE', 'COMPLETED']);
export type SprintState = z.infer<typeof SprintState>;
export const TaskStatus = z.enum(['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELED']);
export type TaskStatus = z.infer<typeof TaskStatus>;
export const TaskType = z.enum(['FEATURE', 'BUG', 'CHORE']);
export type TaskType = z.infer<typeof TaskType>;
export const TaskPriority = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
export type TaskPriority = z.infer<typeof TaskPriority>;
export const SprintOrigin = z.enum(['PLANNED', 'CARRIED_OVER', 'ADDED_LATER']);
export type SprintOrigin = z.infer<typeof SprintOrigin>;
export const SprintOutcome = z.enum(['COMPLETED', 'SPILLED', 'DROPPED']);
export type SprintOutcome = z.infer<typeof SprintOutcome>;
export const DeploymentStatus = z.enum(['RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED']);
export type DeploymentStatus = z.infer<typeof DeploymentStatus>;
export const StepResult = z.enum(['SUCCEEDED', 'FAILED', 'SKIPPED', 'RUNNING']);
export type StepResult = z.infer<typeof StepResult>;
export const ReportStatus = z.enum(['QUEUED', 'RUNNING', 'READY', 'FAILED']);
export type ReportStatus = z.infer<typeof ReportStatus>;
export const ActorType = z.enum(['USER', 'INTEGRATION', 'SYSTEM']);
export type ActorType = z.infer<typeof ActorType>;

/** Statuses in which work is still open. */
export const openStatuses = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW'] as const satisfies TaskStatus[];

export const labels = {
  role: { OWNER: 'Owner', ADMIN: 'Admin', MEMBER: 'Member', VIEWER: 'Viewer' },
  projectStatus: { PLANNED: 'Planned', ACTIVE: 'Active', ON_HOLD: 'On hold', COMPLETED: 'Completed' },
  sprintState: { PLANNED: 'Planned', ACTIVE: 'Active', COMPLETED: 'Completed' },
  taskStatus: { BACKLOG: 'Backlog', TODO: 'To do', IN_PROGRESS: 'In progress', IN_REVIEW: 'In review', DONE: 'Done', CANCELED: 'Canceled' },
  taskType: { FEATURE: 'Feature', BUG: 'Bug', CHORE: 'Chore' },
  taskPriority: { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High', URGENT: 'Urgent' },
  deploymentStatus: { RUNNING: 'Running', SUCCEEDED: 'Succeeded', FAILED: 'Failed', CANCELED: 'Canceled' },
  reportStatus: { QUEUED: 'Waiting', RUNNING: 'Being built', READY: 'Ready', FAILED: 'Failed' },
  sprintOrigin: { PLANNED: 'Planned', CARRIED_OVER: 'Carried over', ADDED_LATER: 'Added later' },
  sprintOutcome: { COMPLETED: 'Completed', SPILLED: 'Spilled over', DROPPED: 'Dropped' },
} as const;
