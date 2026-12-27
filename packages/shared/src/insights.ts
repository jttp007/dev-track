import { z } from 'zod';
import { DateOnly, Id, Timestamp } from './common.ts';
import { inOrder, inOrderMessage, periodQuery } from './delivery.ts';
import { SprintOrigin, SprintOutcome, SprintState, TaskStatus, TaskType } from './enums.ts';
import { Activity } from './work.ts';

const PersonRef = z.strictObject({ id: Id, name: z.string() });
const TaskRef = z.strictObject({ id: Id, key: z.string(), title: z.string() });

/** Everything that happened to one task, oldest first. Deployments are recorded for the release, so they are joined in here. */
export const HistoryEntry = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('event'), at: Timestamp, event: Activity }),
  z.strictObject({ kind: z.literal('deployment'), at: Timestamp, deployment: z.strictObject({ id: Id, environment: z.string(), isProduction: z.boolean(), commitSha: z.string(), projectName: z.string() }) }),
]);
export type HistoryEntry = z.infer<typeof HistoryEntry>;
export const TimeInStatus = z.strictObject({ status: TaskStatus, seconds: z.int() });
export const TaskHistory = z.strictObject({ items: z.array(HistoryEntry), truncated: z.boolean(), timeInStatus: z.array(TimeInStatus) });
export type TaskHistory = z.infer<typeof TaskHistory>;

export const FlowEnd = z.enum([...SprintOutcome.options, 'OPEN']);
export type FlowEnd = z.infer<typeof FlowEnd>;
export const SprintFlow = z.strictObject({
  sprint: z.strictObject({ id: Id, name: z.string(), state: SprintState }),
  /** One entry per time a task entered the sprint, so the groups always add up. */
  items: z.array(z.strictObject({ task: TaskRef, origin: SprintOrigin, end: FlowEnd })),
  links: z.array(z.strictObject({ origin: SprintOrigin, end: FlowEnd, count: z.int() })),
});
export type SprintFlow = z.infer<typeof SprintFlow>;

const Amount = z.strictObject({ tasks: z.int(), points: z.int() });
export const Burndown = z.strictObject({
  days: z.array(z.strictObject({ date: DateOnly, remaining: Amount.nullable(), scope: Amount.nullable(), ideal: z.strictObject({ tasks: z.number(), points: z.number() }) })),
});
export type Burndown = z.infer<typeof Burndown>;

export const InsightQuery = z.strictObject({ projectId: Id.optional(), ...periodQuery }).refine(inOrder, inOrderMessage);
export const CycleTime = z.strictObject({
  from: DateOnly, to: DateOnly,
  /** Tasks finished in the period, and how many of them went through "In progress" so that a cycle time exists. */
  finished: z.int(), measured: z.int(), medianHours: z.number().nullable(), p85Hours: z.number().nullable(),
  weekly: z.array(z.strictObject({ weekStart: DateOnly, medianHours: z.number().nullable(), finished: z.int() })),
  /** Average hours that a finished task spent in each status before its last finish. */
  timeInStatus: z.array(z.strictObject({ status: TaskStatus, averageHours: z.number() })),
  slowest: z.array(z.strictObject({ task: TaskRef, hours: z.number() })),
});
export type CycleTime = z.infer<typeof CycleTime>;
export const Waiting = z.strictObject({ items: z.array(z.strictObject({ task: TaskRef, status: TaskStatus, since: Timestamp, assignee: PersonRef.nullable() })) });
export type Waiting = z.infer<typeof Waiting>;
export const WorkDistribution = z.strictObject({
  from: DateOnly, to: DateOnly,
  finishedByType: z.array(z.strictObject({ type: TaskType, count: z.int() })),
  openByAssignee: z.array(z.strictObject({ assignee: PersonRef.nullable(), count: z.int() })),
});
export type WorkDistribution = z.infer<typeof WorkDistribution>;
