import { z } from 'zod';
import { activityLink, addDays, DateOnly, daysBetween, formatHours, formatRate, inOrder, labels, openStatuses, TaskStatus, TaskType, type EventType } from '@devtrack/shared';
import { today, type Ctx } from '../../platform/context.ts';
import { db } from '../../platform/db.ts';
import * as activity from '../activity/service.ts';
import * as deployments from '../deployments/service.ts';
import * as insights from '../insights/service.ts';
import * as projects from '../projects/service.ts';
import * as sprints from '../sprints/service.ts';
import * as tasks from '../tasks/service.ts';
import { listMembers } from '../workspaces/service.ts';
import { localEmbeddings as embeddings } from './embed.ts';
import * as repo from './repository.ts';
import { fromRecord, metric, type Source } from './sources.ts';

/** What the tools know about the workspace. Read once per question, always for the person who asks. */
export interface Scope {
  ctx: Ctx;
  projects: Awaited<ReturnType<typeof projects.list>>['items'];
  people: { id: string; name: string }[];
}
export const loadScope = async (ctx: Ctx): Promise<Scope> => {
  const [list, people] = await Promise.all([projects.list(ctx, { archived: 'false' }), listMembers(ctx)]);
  return { ctx, projects: list.items, people };
};

/** The model asked for something that does not exist. It gets the message and can correct itself. */
export class ToolError extends Error {}
export interface Found { sources: Source[]; note?: string }
interface Tool<S extends z.ZodType = z.ZodType> { description: string; progress: string; input: S; run(scope: Scope, input: z.output<S>): Promise<Found> }
const tool = <S extends z.ZodType>(t: Tool<S>) => t as unknown as Tool;

const project = z.string().max(20).describe('Key of a project, such as BILL').optional();
const period = { from: DateOnly.optional().describe('First day, YYYY-MM-DD. Default: 84 days ending on the last day'), to: DateOnly.optional().describe('Last day, YYYY-MM-DD. Default: today') };

function projectOf(scope: Scope, key?: string) {
  if (!key) return undefined;
  const found = scope.projects.find((p) => p.key === key.toUpperCase());
  // The same answer for a wrong key and for a project of somebody else.
  if (!found) throw new ToolError(`There is no project with the key ${key.slice(0, 20)}`);
  return found;
}
/** The chosen period and the one of the same length before it. */
function periods(scope: Scope, { from, to }: { from?: string; to?: string }) {
  const end = to ?? today(scope.ctx);
  const now = { from: from ?? addDays(end, -83), to: end };
  if (!inOrder(now)) throw new ToolError('Choose a period of at most one year, with the end after the start');
  const days = daysBetween(now.from, now.to) + 1;
  return [now, { from: addDays(now.from, -days), to: addDays(now.from, -1) }] as const;
}
const link = (path: string, query: Record<string, string | undefined>) => {
  const set = Object.entries(query).filter((e): e is [string, string] => e[1] !== undefined);
  return set.length ? `${path}?${new URLSearchParams(set)}` : path;
};
const none = 'Not enough data';
const live = async (scope: Scope, type: repo.RecordType, ids: string[], more: (id: string) => Source['values'] = () => []) =>
  (await repo.records(db, scope.ctx.workspace.id, scope.ctx.workspace.timeZone, ids.map((id) => ({ type, id })))).map((r) => fromRecord(r, more(r.id)));

/** Records that share nothing with the question are noise: the nearest vector always exists. */
export async function search(scope: Pick<Scope, 'ctx'>, question: string, options: { projectId?: string; types?: repo.RecordType[]; limit?: number; mode?: repo.SearchMode } = {}) {
  const [vector] = await embeddings.embed([question]);
  const hits = await repo.search(db, { workspaceId: scope.ctx.workspace.id, question, vector: vector!, model: embeddings.model, projectId: options.projectId ?? null, types: options.types ?? null, limit: options.limit ?? 6 }, options.mode);
  return hits.filter((h) => h.matched > 0 || (h.distance ?? 1) < 0.7);
}

/** Read-only, all of them. There is nothing here that a clever text could use to change a record. */
export const tools: Record<string, Tool> = {
  search_records: tool({
    description: 'Find tasks, comments, milestones, sprints, projects and deployments by what their text says. Use it for questions about content, decisions and reasons. Task keys such as BILL-12 also work.',
    progress: 'Searching the records',
    input: z.strictObject({ query: z.string().min(1).max(500), project, types: z.array(z.enum(['task', 'comment', 'milestone', 'sprint', 'project', 'deployment'])).min(1).optional() }),
    async run(scope, input) {
      const { ctx } = scope;
      const keys = [...new Set((input.query.toUpperCase().match(/\b[A-Z][A-Z0-9]*-\d{1,9}\b/g) ?? []))].slice(0, 10);
      const [named, hits] = await Promise.all([keys.length ? repo.byLabel(db, ctx.workspace.id, ctx.workspace.timeZone, keys) : [], search(scope, input.query, { projectId: projectOf(scope, input.project)?.id, types: input.types })]);
      const about = [...named.map((n) => n.id), ...hits.filter((h) => h.type === 'task').map((h) => h.id)].slice(0, 2);
      const comments = !about.length || (input.types && !input.types.includes('comment')) ? [] : await repo.commentsOn(db, ctx.workspace.id, about, 4);
      const refs = [...hits, ...comments.filter((c) => !hits.some((h) => h.id === c.id))].filter((h) => !named.some((n) => n.id === h.id));
      const found = await repo.records(db, ctx.workspace.id, ctx.workspace.timeZone, refs);
      return { sources: [...named, ...found].map((r) => fromRecord(r)), note: named.length || found.length ? undefined : 'No record matches' };
    },
  }),
  project_progress: tool({
    description: 'State of one project now: number of tasks, done, open and overdue, its open milestones and its active sprint.',
    progress: 'Reading the progress of the project',
    input: z.strictObject({ project: z.string().max(20) }),
    async run(scope, input) {
      const p = projectOf(scope, input.project)!;
      const [milestones, active] = await Promise.all([projects.listMilestones(scope.ctx, p.id), sprints.list(scope.ctx, { projectId: p.id, state: ['ACTIVE'] })]);
      const progress = metric(`Progress of ${p.name}`, `/projects/${p.key}`, { Status: labels.projectStatus[p.status], Tasks: p.taskCount, 'Done tasks': p.doneCount, 'Open tasks': p.taskCount - p.doneCount, 'Overdue tasks': p.overdueCount });
      return { sources: [progress, ...await live(scope, 'milestone', milestones.items.filter((m) => !m.completedAt).slice(0, 5).map((m) => m.id)), ...await sprintSources(scope, active.items)] };
    },
  }),
  sprint_results: tool({
    description: 'The active sprint of a project with its points, and planned and completed points of its last completed sprints (velocity).',
    progress: 'Reading the sprints',
    input: z.strictObject({ project: z.string().max(20) }),
    async run(scope, input) {
      const p = projectOf(scope, input.project)!;
      const [active, done] = await Promise.all([sprints.list(scope.ctx, { projectId: p.id, state: ['ACTIVE'] }), sprints.velocity(scope.ctx, p.id)]);
      const last = done.items.slice(-4).reverse();
      const completed = await live(scope, 'sprint', last.map((s) => s.sprintId), (id) => { const s = last.find((x) => x.sprintId === id)!; return [{ label: 'Planned points', value: String(s.plannedPoints) }, { label: 'Completed points', value: String(s.completedPoints) }]; });
      return { sources: [...await sprintSources(scope, active.items), ...completed], note: active.items.length ? undefined : `No sprint of ${p.name} is active` };
    },
  }),
  list_tasks: tool({
    description: 'Count and list tasks by project, status, type, assignee or due date. Finished tasks can be limited to a period.',
    progress: 'Reading the tasks',
    input: z.strictObject({
      project, status: z.array(TaskStatus).min(1).optional(), type: z.array(TaskType).min(1).optional(), due: z.enum(['overdue', 'next7']).optional().describe('overdue, or due in the next 7 days'),
      assignee: z.string().max(120).optional().describe('Name of a member, or "me" for the person who asks'), finishedFrom: DateOnly.optional(), finishedTo: DateOnly.optional(),
    }),
    async run(scope, input) {
      const who = input.assignee?.toLowerCase();
      const person = who === undefined ? undefined : scope.people.find((p) => (who === 'me' ? p.id === scope.ctx.actor.id : p.name.toLowerCase().includes(who)));
      if (input.assignee && !person) throw new ToolError(`There is no member called ${input.assignee.slice(0, 60)}`);
      const p = projectOf(scope, input.project);
      const filter = { projectId: p?.id, status: input.status, type: input.type, due: input.due, assigneeId: person?.id, completedFrom: input.finishedFrom, completedTo: input.finishedTo };
      const found = await tasks.list(scope.ctx, { ...filter, archived: 'false', sort: input.due ? 'dueDate' : '-updatedAt', limit: 8 });
      const allOpen = input.status && openStatuses.every((s) => input.status!.includes(s)) && input.status.length === openStatuses.length;
      const label = [
        input.type?.length === 1 ? `Tasks of type ${labels.taskType[input.type[0]!]}` : 'Tasks', p && `in ${p.name}`, person && `of ${person.name}`,
        input.due === 'overdue' ? 'that are overdue' : input.due && 'due in the next days', allOpen ? 'that are open' : input.status && !input.finishedFrom && `with status ${input.status.map((s) => labels.taskStatus[s]).join(' or ')}`,
        input.finishedFrom && `finished from ${input.finishedFrom}`, input.finishedTo && `to ${input.finishedTo}`,
      ].filter(Boolean).join(' ');
      const count = metric(label, link('/tasks', { ...filter, status: input.status?.join(), type: input.type?.join() }), { Tasks: found.total });
      return { sources: [count, ...await live(scope, 'task', found.items.map((t) => t.id))] };
    },
  }),
  delivery_metrics: tool({
    description: 'Production releases of a period: how often, lead time for changes, change failure rate, time to restore. Also gives the period before it, for comparison, and the releases themselves.',
    progress: 'Reading the releases',
    input: z.strictObject({ project, ...period }),
    async run(scope, input) {
      const p = projectOf(scope, input.project);
      const [now, before] = periods(scope, input);
      const [a, b, releases] = await Promise.all([...[now, before].map((range) => deployments.metrics(scope.ctx, { projectId: p?.id, ...range })), deployments.list(scope.ctx, { projectId: p?.id, production: true, ...now, limit: 100 })]) as [Awaited<ReturnType<typeof deployments.metrics>>, Awaited<ReturnType<typeof deployments.metrics>>, Awaited<ReturnType<typeof deployments.list>>];
      const show = (m: typeof a) => metric(`Releases: ${p?.name ?? 'All projects'}, ${m.from} to ${m.to}`, link('/deployments', { projectId: p?.id, from: m.from, to: m.to }), {
        'Successful releases': m.successful, 'Releases per week': m.perWeek === null ? none : m.perWeek.toFixed(1), 'Lead time': m.leadTimeHours === null ? none : formatHours(m.leadTimeHours),
        'Releases with a problem': m.failedInProduction, 'Change failure rate': m.changeFailureRate === null ? none : formatRate(m.changeFailureRate), 'Time to restore': m.restoreHours === null ? none : formatHours(m.restoreHours),
      });
      const shown = [...releases.items.filter((d) => d.failureDetectedAt || d.status === 'FAILED').slice(0, 4), ...releases.items.slice(0, 2)];
      return { sources: [show(a), show(b), ...await live(scope, 'deployment', [...new Set(shown.map((d) => d.id))])] };
    },
  }),
  cycle_time: tool({
    description: 'How long tasks took from start to finish in a period: median, 85th percentile and the slowest tasks. Also gives the period before it, for comparison.',
    progress: 'Reading cycle times',
    input: z.strictObject({ project, ...period }),
    async run(scope, input) {
      const p = projectOf(scope, input.project);
      const [now, before] = periods(scope, input);
      const [a, b] = await Promise.all([now, before].map((range) => insights.cycleTime(scope.ctx, { projectId: p?.id, ...range }))) as [Awaited<ReturnType<typeof insights.cycleTime>>, Awaited<ReturnType<typeof insights.cycleTime>>];
      const show = (m: typeof a) => metric(`Cycle time: ${p?.name ?? 'All projects'}, ${m.from} to ${m.to}`, link('/insights', { projectId: p?.id, from: m.from, to: m.to }), {
        'Finished tasks': m.finished, 'Median cycle time': m.medianHours === null ? none : formatHours(m.medianHours), '85 of 100 tasks finish within': m.p85Hours === null ? none : formatHours(m.p85Hours),
      });
      return { sources: [show(a), show(b), ...await live(scope, 'task', a.slowest.slice(0, 3).map((s) => s.task.id), (id) => [{ label: 'Cycle time', value: formatHours(a.slowest.find((s) => s.task.id === id)!.hours) }])] };
    },
  }),
  waiting_tasks: tool({
    description: 'Started tasks that have been in their status for the longest time. Use it for questions about blocked, stuck or waiting work.',
    progress: 'Looking for work that waits',
    input: z.strictObject({ project }),
    async run(scope, input) {
      const { items } = await insights.waiting(scope.ctx, projectOf(scope, input.project)?.id);
      const days = (at: Date) => formatHours((scope.ctx.now.getTime() - at.getTime()) / 3_600_000);
      return { sources: await live(scope, 'task', items.slice(0, 5).map((i) => i.task.id), (id) => [{ label: 'In this status for', value: days(items.find((i) => i.task.id === id)!.since) }]), note: items.length ? undefined : 'No started task is waiting' };
    },
  }),
  recent_activity: tool({
    description: 'The recorded history: who changed what and when, newest first.',
    progress: 'Reading the activity',
    input: z.strictObject({ project, ...period }),
    async run(scope, input) {
      const { items } = await activity.list(scope.ctx, { projectId: projectOf(scope, input.project)?.id, from: input.from, to: input.to, limit: 12 });
      return { sources: items.map((e) => ({ type: 'event' as const, id: e.id, label: `${e.entityLabel}: ${sentence(e.type as EventType)}`, title: null, link: activityLink(e) ?? '/activity', text: '', values: eventValues(scope, e) })), note: items.length ? undefined : 'Nothing happened in this period' };
    },
  }),
};

const sprintSources = (scope: Scope, items: Awaited<ReturnType<typeof sprints.list>>['items']) => live(scope, 'sprint', items.map((s) => s.id), (id) => {
  const s = items.find((x) => x.id === id)!;
  return Object.entries({ Tasks: s.taskCount, 'Done tasks': s.doneCount, Points: s.points, 'Done points': s.donePoints }).map(([label, value]) => ({ label, value: String(value) }));
});
const sentence = (type: EventType) => type.replace('.', ' ').replaceAll('_', ' ');
function eventValues(scope: Scope, e: Awaited<ReturnType<typeof activity.list>>['items'][number]) {
  const show = (v: unknown) => (typeof v === 'string' ? (labels.taskStatus as Record<string, string>)[v] ?? v : (v as { name?: string } | null)?.name);
  const when = new Intl.DateTimeFormat('sv', { dateStyle: 'short', timeStyle: 'short', timeZone: scope.ctx.workspace.timeZone }).format(e.occurredAt);
  return Object.entries({ When: when, Who: e.actor.name, Project: e.project?.name, From: show(e.data.from), To: show(e.data.to) }).flatMap(([label, value]) => (value ? [{ label, value }] : []));
}
