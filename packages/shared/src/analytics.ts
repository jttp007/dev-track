import { z } from 'zod';
import { DateOnly, Id, Timestamp } from './common.ts';
import { DeliveryMetrics, inOrder, inOrderMessage, periodQuery } from './delivery.ts';

/** `teamId` means the projects that belong to the team today. */
export const AnalyticsQuery = z.strictObject({ projectId: Id.optional(), teamId: Id.optional(), ...periodQuery }).refine(inOrder, inOrderMessage);
/** Weeks for up to half a year, months for longer periods. */
const Unit = z.enum(['week', 'month']);
const range = { from: DateOnly, to: DateOnly, unit: Unit };

export const Freshness = z.strictObject({ /** The marts contain everything that was saved before this moment. `null` before the first run. */ extractedAt: Timestamp.nullable(), exploreUrl: z.url().nullable() });
export type Freshness = z.infer<typeof Freshness>;

export const Throughput = z.strictObject({
  ...range, created: z.int(), finished: z.int(), finishedPoints: z.int(),
  periods: z.array(z.strictObject({ start: DateOnly, created: z.int(), finished: z.int(), open: z.int().nullable() })),
  projects: z.array(z.strictObject({ id: Id, name: z.string(), team: z.string().nullable(), finished: z.int(), open: z.int(), medianHours: z.number().nullable(), releases: z.int(), causedFailure: z.int() })),
});
export type Throughput = z.infer<typeof Throughput>;
export const FlowTrend = z.strictObject({
  ...range, finished: z.int(), measured: z.int(), medianHours: z.number().nullable(), p85Hours: z.number().nullable(),
  periods: z.array(z.strictObject({ start: DateOnly, medianHours: z.number().nullable(), p85Hours: z.number().nullable() })),
  /** The last completed sprints of the period, oldest first. */
  sprints: z.array(z.strictObject({ id: Id, name: z.string(), project: z.string(), completedOn: DateOnly, plannedPoints: z.int(), completedPoints: z.int(), spilled: z.int(), addedLater: z.int() })),
});
export type FlowTrend = z.infer<typeof FlowTrend>;
export const DeliveryTrend = DeliveryMetrics.omit({ weekly: true }).extend({
  unit: Unit, periods: z.array(z.strictObject({ start: DateOnly, successful: z.int(), causedFailure: z.int(), failedRuns: z.int(), leadTimeHours: z.number().nullable() })),
});
export type DeliveryTrend = z.infer<typeof DeliveryTrend>;
