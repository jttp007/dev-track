import { z } from 'zod';
import { csv, DateOnly, Id, page, PageQuery, Timestamp } from './common.ts';
import { DeploymentStatus, StepResult, TaskStatus } from './enums.ts';
import { daysBetween } from './time.ts';
import { ProjectRef } from './work.ts';

export const Environment = z.strictObject({ id: Id, projectId: Id, name: z.string(), isProduction: z.boolean() });
export type Environment = z.infer<typeof Environment>;
export const EnvironmentList = z.strictObject({ items: z.array(Environment) });
export type EnvironmentList = z.infer<typeof EnvironmentList>;
export const OfProject = z.strictObject({ projectId: Id });
export const CreateEnvironment = z.strictObject({
  projectId: Id, name: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'Use small letters, digits and hyphens'), isProduction: z.boolean(),
});

export const IngestionToken = z.strictObject({ id: Id, projectId: Id, name: z.string(), createdAt: Timestamp, lastUsedAt: Timestamp.nullable() });
export type IngestionToken = z.infer<typeof IngestionToken>;
export const IngestionTokenList = z.strictObject({ items: z.array(IngestionToken) });
export type IngestionTokenList = z.infer<typeof IngestionTokenList>;
export const CreateIngestionToken = z.strictObject({ projectId: Id, name: z.string().trim().min(1, 'Enter a name').max(80) });
/** The token is shown once: only its hash is stored. */
export const CreatedIngestionToken = IngestionToken.extend({ token: z.string() });

/** What a pipeline or script sends. The same `source` and `externalId` always mean the same deployment. */
export const IngestDeployment = z.strictObject({
  environment: z.string().min(1).max(40),
  source: z.string().regex(/^[a-z0-9-]{1,40}$/),
  externalId: z.string().min(1).max(200),
  commitSha: z.string().regex(/^[0-9a-f]{7,64}$/),
  workflowName: z.string().min(1).max(200),
  runUrl: z.url({ protocol: /^https?$/ }).max(500).nullable().default(null),
  status: DeploymentStatus,
  startedAt: Timestamp,
  finishedAt: Timestamp.nullable().default(null),
  steps: z.array(z.strictObject({ name: z.string().min(1).max(200), result: StepResult, seconds: z.number().min(0).max(86_400).nullable() })).max(100).default([]),
  commits: z.array(z.strictObject({ sha: z.string().regex(/^[0-9a-f]{7,64}$/), committedAt: Timestamp, subject: z.string().max(500) })).max(500).default([]),
}).refine((d) => (d.status === 'RUNNING') === (d.finishedAt === null), { message: 'A finished deployment needs finishedAt, a running one must not have it', path: ['finishedAt'] })
  .refine((d) => d.finishedAt === null || d.finishedAt >= d.startedAt, { message: 'The finish must not be before the start', path: ['finishedAt'] });
export type IngestDeployment = z.infer<typeof IngestDeployment>;

export const Deployment = z.strictObject({
  id: Id, project: ProjectRef, environment: z.strictObject({ id: Id, name: z.string(), isProduction: z.boolean() }),
  source: z.string(), workflowName: z.string(), runUrl: z.string().nullable(), commitSha: z.string(), status: DeploymentStatus,
  startedAt: Timestamp, finishedAt: Timestamp.nullable(), failureDetectedAt: Timestamp.nullable(), recoveredAt: Timestamp.nullable(),
  commitCount: z.int(), taskCount: z.int(),
});
export type Deployment = z.infer<typeof Deployment>;
export const DeploymentDetail = Deployment.extend({
  steps: z.array(z.strictObject({ name: z.string(), result: StepResult, seconds: z.number().nullable() })),
  commits: z.array(z.strictObject({ sha: z.string(), committedAt: Timestamp, subject: z.string() })),
  tasks: z.array(z.strictObject({ id: Id, key: z.string(), title: z.string(), status: TaskStatus })),
});
export type DeploymentDetail = z.infer<typeof DeploymentDetail>;
export const DeploymentQuery = z.strictObject({
  projectId: Id.optional(), production: z.stringbool().optional(), status: csv(DeploymentStatus).optional(), taskId: Id.optional(), from: DateOnly.optional(), to: DateOnly.optional(), ...PageQuery,
});
export const DeploymentPage = page(Deployment);
export type DeploymentPage = z.infer<typeof DeploymentPage>;
export const RunningVersions = z.strictObject({ items: z.array(Deployment) });
export type RunningVersions = z.infer<typeof RunningVersions>;
export const ReportFailure = z.strictObject({ detectedAt: Timestamp.optional() });
export const ReportRecovery = z.strictObject({ recoveredAt: Timestamp.optional() });

export const periodQuery = { from: DateOnly, to: DateOnly };
export const inOrder = (p: { from: string; to: string }) => p.to >= p.from && daysBetween(p.from, p.to) <= 366;
export const inOrderMessage = { message: 'Choose a period of at most one year, with the end after the start', path: ['to'] };
export const DeliveryQuery = z.strictObject({ projectId: Id.optional(), ...periodQuery }).refine(inOrder, inOrderMessage);
/** `null` means that there is not enough data. It is never shown as zero. Definitions: docs/data-model.md. */
export const DeliveryMetrics = z.strictObject({
  from: DateOnly, to: DateOnly,
  successful: z.int(), failedInProduction: z.int(),
  perWeek: z.number().nullable(), leadTimeHours: z.number().nullable(), changeFailureRate: z.number().nullable(), restoreHours: z.number().nullable(),
  weekly: z.array(z.strictObject({ weekStart: DateOnly, successful: z.int(), causedFailure: z.int(), failedRuns: z.int() })),
});
export type DeliveryMetrics = z.infer<typeof DeliveryMetrics>;

// Infrastructure

export const ComponentState = z.enum(['HEALTHY', 'UNHEALTHY', 'UNKNOWN']);
export type ComponentState = z.infer<typeof ComponentState>;
export const SystemStatus = z.strictObject({
  checkedAt: Timestamp, version: z.string(),
  components: z.array(z.strictObject({ name: z.string(), state: ComponentState, detail: z.string() })),
  queues: z.array(z.strictObject({ name: z.string(), kind: z.enum(['events', 'jobs']), waiting: z.int(), failed: z.int() })),
  outbox: z.strictObject({ waiting: z.int(), oldestSeconds: z.int().nullable() }),
});
export type SystemStatus = z.infer<typeof SystemStatus>;
