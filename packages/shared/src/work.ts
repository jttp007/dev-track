import { z } from 'zod';
import { csv, DateOnly, Id, LongText, Name, page, PageQuery, Person, Timestamp, Version } from './common.ts';
import { eventTypes } from './events.ts';
import { ActorType, ProjectStatus, SprintOrigin, SprintOutcome, SprintState, TaskPriority, TaskStatus, TaskType } from './enums.ts';

export const ProjectRef = z.strictObject({ id: Id, key: z.string(), name: z.string() });

// Projects

export const Project = z.strictObject({
  id: Id, key: z.string(), name: z.string(), description: z.string(), status: ProjectStatus,
  team: z.strictObject({ id: Id, name: z.string() }).nullable(),
  startDate: DateOnly.nullable(), targetDate: DateOnly.nullable(), archivedAt: Timestamp.nullable(), version: Version,
  /** Tasks that are neither canceled nor archived, and how many of them are done. */
  taskCount: z.int(), doneCount: z.int(), overdueCount: z.int(),
});
export type Project = z.infer<typeof Project>;
export const ProjectList = z.strictObject({ items: z.array(Project) });
export type ProjectList = z.infer<typeof ProjectList>;
export const ProjectQuery = z.strictObject({
  status: csv(ProjectStatus).optional(), teamId: Id.optional(), archived: z.enum(['true', 'false']).default('false'),
});

const projectFields = {
  name: Name, description: LongText, status: ProjectStatus, teamId: Id.nullable(), startDate: DateOnly.nullable(), targetDate: DateOnly.nullable(),
};
const datesInOrder = (p: { startDate?: string | null; targetDate?: string | null }) => !p.startDate || !p.targetDate || p.targetDate >= p.startDate;
const datesMessage = { message: 'The target date must not be before the start date', path: ['targetDate'] };
export const CreateProject = z.strictObject({
  key: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9]{1,5}$/, 'Use 2 to 6 letters or digits, starting with a letter'),
  name: projectFields.name,
  description: projectFields.description.default(''),
  status: projectFields.status.default('ACTIVE'),
  teamId: projectFields.teamId.default(null),
  startDate: projectFields.startDate.default(null),
  targetDate: projectFields.targetDate.default(null),
}).refine(datesInOrder, datesMessage);
export const UpdateProject = z.strictObject(projectFields).partial().extend({ version: Version }).refine(datesInOrder, datesMessage);

// Milestones

export const Milestone = z.strictObject({
  id: Id, project: ProjectRef, name: z.string(), description: z.string(), dueDate: DateOnly.nullable(),
  completedAt: Timestamp.nullable(), version: Version, taskCount: z.int(), doneCount: z.int(),
});
export type Milestone = z.infer<typeof Milestone>;
export const MilestoneList = z.strictObject({ items: z.array(Milestone) });
export type MilestoneList = z.infer<typeof MilestoneList>;
export const MilestoneQuery = z.strictObject({ projectId: Id.optional() });
export const CreateMilestone = z.strictObject({
  projectId: Id, name: Name, description: z.string().max(2000).default(''), dueDate: DateOnly.nullable().default(null),
});
export const UpdateMilestone = z.strictObject({
  name: Name.optional(), description: z.string().max(2000).optional(), dueDate: DateOnly.nullable().optional(), completed: z.boolean().optional(), version: Version,
});

// Tasks

export const Task = z.strictObject({
  id: Id, key: z.string(), number: z.int(), title: z.string(), description: z.string(),
  type: TaskType, status: TaskStatus, priority: TaskPriority, estimate: z.int().nullable(),
  project: ProjectRef,
  assignee: Person.nullable(),
  milestone: z.strictObject({ id: Id, name: z.string() }).nullable(),
  sprint: z.strictObject({ id: Id, name: z.string(), state: SprintState }).nullable(),
  dueDate: DateOnly.nullable(), overdue: z.boolean(),
  completedAt: Timestamp.nullable(), archivedAt: Timestamp.nullable(), createdAt: Timestamp, updatedAt: Timestamp,
  createdBy: Person, commentCount: z.int(), version: Version,
});
export type Task = z.infer<typeof Task>;

const taskFields = {
  title: z.string().trim().min(1, 'Enter a title').max(200),
  description: LongText,
  type: TaskType, status: TaskStatus, priority: TaskPriority,
  estimate: z.int().min(0).max(100).nullable(),
  assigneeId: Id.nullable(), milestoneId: Id.nullable(), sprintId: Id.nullable(), dueDate: DateOnly.nullable(),
};
export const CreateTask = z.strictObject({
  projectId: Id,
  title: taskFields.title,
  description: taskFields.description.default(''),
  type: taskFields.type.default('FEATURE'),
  status: taskFields.status.default('BACKLOG'),
  priority: taskFields.priority.default('MEDIUM'),
  estimate: taskFields.estimate.default(null),
  assigneeId: taskFields.assigneeId.default(null),
  milestoneId: taskFields.milestoneId.default(null),
  sprintId: taskFields.sprintId.default(null),
  dueDate: taskFields.dueDate.default(null),
});
export type CreateTask = z.infer<typeof CreateTask>;
export const UpdateTask = z.strictObject(taskFields).partial().extend({ version: Version });
export type UpdateTask = z.infer<typeof UpdateTask>;
/** Places the card directly below `afterTaskId`, or at the top of the column when it is null. */
export const MoveTask = z.strictObject({ status: TaskStatus, afterTaskId: Id.nullable(), version: Version });
export type MoveTask = z.infer<typeof MoveTask>;

export const TaskSort = z.enum(['-updatedAt', '-createdAt', 'createdAt', 'dueDate']);
/** The same filters drive the task list, the Overview numbers and the links between them. */
export const TaskFilter = z.strictObject({
  projectId: Id.optional(),
  status: csv(TaskStatus).optional(),
  type: csv(TaskType).optional(),
  priority: csv(TaskPriority).optional(),
  assigneeId: z.union([Id, z.enum(['me', 'none'])]).optional(),
  milestoneId: Id.optional(),
  sprintId: z.union([Id, z.literal('none')]).optional(),
  due: z.enum(['overdue', 'next7']).optional(),
  completedFrom: DateOnly.optional(),
  completedTo: DateOnly.optional(),
  q: z.string().trim().max(200).optional(),
  archived: z.enum(['true', 'false']).default('false'),
});
export type TaskFilter = z.infer<typeof TaskFilter>;
export const TaskQuery = TaskFilter.extend({ sort: TaskSort.default('-updatedAt'), ...PageQuery });
export const TaskPage = page(Task).extend({ total: z.int() });
export type TaskPage = z.infer<typeof TaskPage>;

export const BoardQuery = z.strictObject({
  projectId: Id, sprintId: z.union([Id, z.literal('none')]).optional(), assigneeId: z.union([Id, z.enum(['me', 'none'])]).optional(),
  perColumn: z.coerce.number().int().min(1).max(500).default(50),
});
export const Board = z.strictObject({ columns: z.array(z.strictObject({ status: TaskStatus, total: z.int(), tasks: z.array(Task) })) });
export type Board = z.infer<typeof Board>;

// Comments. A mention is written @[Name](user-id), so renaming a person does not break it.

export const mentionPattern = /@\[([^\]]{1,120})\]\(([0-9a-f-]{36})\)/g;
export const Comment = z.strictObject({
  id: Id, author: Person, body: z.string(), createdAt: Timestamp, editedAt: Timestamp.nullable(), deleted: z.boolean(),
});
export type Comment = z.infer<typeof Comment>;
export const CommentList = z.strictObject({ items: z.array(Comment) });
export type CommentList = z.infer<typeof CommentList>;
export const WriteComment = z.strictObject({ body: z.string().trim().min(1, 'Write a comment first').max(5000) });

// Sprints

export const Sprint = z.strictObject({
  id: Id, project: ProjectRef, name: z.string(), goal: z.string(), startsOn: DateOnly, endsOn: DateOnly, state: SprintState,
  startedAt: Timestamp.nullable(), completedAt: Timestamp.nullable(), version: Version,
  taskCount: z.int(), doneCount: z.int(), points: z.int(), donePoints: z.int(),
});
export type Sprint = z.infer<typeof Sprint>;
export const SprintList = z.strictObject({ items: z.array(Sprint) });
export type SprintList = z.infer<typeof SprintList>;
export const SprintQuery = z.strictObject({ projectId: Id.optional(), state: csv(SprintState).optional() });
export const SprintDetail = Sprint.extend({
  items: z.array(z.strictObject({
    task: Task, origin: SprintOrigin.nullable(), outcome: SprintOutcome.nullable(), pointsAtEntry: z.int().nullable(), pointsAtExit: z.int().nullable(),
  })),
});
export type SprintDetail = z.infer<typeof SprintDetail>;
const sprintDates = (s: { startsOn?: string; endsOn?: string }) => !s.startsOn || !s.endsOn || s.endsOn >= s.startsOn;
const sprintDatesMessage = { message: 'The end must not be before the start', path: ['endsOn'] };
export const CreateSprint = z.strictObject({
  projectId: Id, name: Name, goal: z.string().trim().max(500).default(''), startsOn: DateOnly, endsOn: DateOnly,
}).refine(sprintDates, sprintDatesMessage);
export const UpdateSprint = z.strictObject({
  name: Name.optional(), goal: z.string().trim().max(500).optional(), startsOn: DateOnly.optional(), endsOn: DateOnly.optional(), version: Version,
}).refine(sprintDates, sprintDatesMessage);
export const StartSprint = z.strictObject({ version: Version });
/** Unfinished tasks go to the chosen planned sprint, or to the backlog when it is null. */
export const CompleteSprint = z.strictObject({ moveOpenTasksTo: Id.nullable(), version: Version });
export const Velocity = z.strictObject({
  items: z.array(z.strictObject({ sprintId: Id, name: z.string(), completedAt: Timestamp, plannedPoints: z.int(), completedPoints: z.int() })),
});
export type Velocity = z.infer<typeof Velocity>;

// Activity

export const Activity = z.strictObject({
  id: Id, seq: z.string(), type: z.string(), entityType: z.string(), entityId: Id, entityLabel: z.string(),
  project: ProjectRef.nullable(),
  actor: z.strictObject({ type: ActorType, id: Id.nullable(), name: z.string() }),
  data: z.record(z.string(), z.unknown()),
  occurredAt: Timestamp,
});
export type Activity = z.infer<typeof Activity>;
export const ActivityPage = page(Activity);
export type ActivityPage = z.infer<typeof ActivityPage>;
export const ActivityQuery = z.strictObject({ projectId: Id.optional(), entityId: Id.optional(), actorId: Id.optional(), type: csv(z.enum(eventTypes)).optional(), from: DateOnly.optional(), to: DateOnly.optional(), ...PageQuery });

// Search

export const SearchQuery = z.strictObject({ q: z.string().trim().min(1).max(200) });
export const SearchResults = z.strictObject({
  projects: z.array(ProjectRef),
  tasks: z.array(z.strictObject({ id: Id, key: z.string(), title: z.string(), status: TaskStatus, match: z.enum(['key', 'text', 'comment']) })),
});
export type SearchResults = z.infer<typeof SearchResults>;

// Overview

export const OverviewQuery = z.strictObject({ projectId: Id.optional() });
export const Overview = z.strictObject({
  generatedAt: Timestamp,
  counts: z.strictObject({ dueSoon: z.int(), overdue: z.int(), activeProjects: z.int(), finishedThisWeek: z.int(), finishedLastWeek: z.int() }),
  /** Monday of this week, in the workspace's time zone. The page uses it to link to matching tasks. */
  weekStart: DateOnly,
  weekly: z.array(z.strictObject({ weekStart: DateOnly, created: z.int(), finished: z.int() })),
  projects: z.array(z.strictObject({ id: Id, key: z.string(), name: z.string(), status: ProjectStatus, taskCount: z.int(), doneCount: z.int(), overdueCount: z.int() })),
  milestones: z.array(z.strictObject({ id: Id, name: z.string(), projectKey: z.string(), dueDate: DateOnly, overdue: z.boolean(), taskCount: z.int(), doneCount: z.int() })),
  activity: z.array(Activity),
});
export type Overview = z.infer<typeof Overview>;
