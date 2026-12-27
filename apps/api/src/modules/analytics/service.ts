import type { z } from 'zod';
import { daysBetween, type AnalyticsQuery } from '@devtrack/shared';
import { config } from '../../platform/config.ts';
import type { Ctx } from '../../platform/context.ts';
import * as repo from './repository.ts';

type Query = z.output<typeof AnalyticsQuery>;
const scopeOf = (ctx: Ctx, query: Query) => {
  const unit = daysBetween(query.from, query.to) > 182 ? 'month' as const : 'week' as const;
  return { range: { from: query.from, to: query.to, unit }, scope: { ...query, unit, workspaceId: ctx.workspace.id } };
};
/** The row without a start is the whole range. */
const split = <T extends { start: string | null }>(rows: T[]) => ({ total: rows.find((r) => r.start === null)!, periods: rows.filter((r): r is T & { start: string } => r.start !== null) });

export const freshness = async () => ({ extractedAt: await repo.refreshedAt(), exploreUrl: config.METABASE_URL ?? null });

export async function throughput(ctx: Ctx, query: Query) {
  const { range, scope } = scopeOf(ctx, query);
  const [periods, projects] = await Promise.all([repo.taskPeriods(scope), repo.byProject(scope)]);
  const sum = (key: 'created' | 'finished' | 'points') => periods.reduce((n, p) => n + p[key], 0);
  return { ...range, created: sum('created'), finished: sum('finished'), finishedPoints: sum('points'), periods: periods.map(({ points: _, ...p }) => p), projects };
}

export async function flow(ctx: Ctx, query: Query) {
  const { range, scope } = scopeOf(ctx, query);
  const [rows, sprints] = await Promise.all([repo.cycle(scope), repo.lastSprints(scope, 12)]);
  const { total: { start: _, ...total }, periods } = split(rows);
  return { ...range, ...total, periods: periods.map(({ start, medianHours, p85Hours }) => ({ start, medianHours, p85Hours })), sprints };
}

export async function delivery(ctx: Ctx, query: Query) {
  const { range, scope } = scopeOf(ctx, query);
  const [releases, lead] = await Promise.all([repo.releases(scope), repo.leadTimes(scope)]);
  const { total, periods } = split(releases);
  const leads = split(lead);
  const successful = total.successful + total.causedFailure;
  return {
    ...range, successful, failedInProduction: total.causedFailure, perWeek: successful ? successful / ((daysBetween(query.from, query.to) + 1) / 7) : null,
    leadTimeHours: leads.total.hours, changeFailureRate: successful ? total.causedFailure / successful : null, restoreHours: total.restoreHours,
    periods: periods.map(({ restoreHours: _, ...p }, i) => ({ ...p, leadTimeHours: leads.periods[i]!.hours })),
  };
}
