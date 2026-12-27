import { addDays, dateIn, daysBetween, weekStart, type DeliveryMetrics, type DeploymentStatus } from '@devtrack/shared';

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
const hours = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 3_600_000;

/** The definitions are in docs/data-model.md. `rows` are the production deployments that finished in the period. */
export function deliveryMetrics(
  rows: { status: DeploymentStatus; finishedAt: Date; failureDetectedAt: Date | null; recoveredAt: Date | null }[], leadTimeHours: number[], from: string, to: string, timeZone: string,
): DeliveryMetrics {
  const good = rows.filter((r) => r.status === 'SUCCEEDED');
  const broken = good.filter((r) => r.failureDetectedAt);
  const first = weekStart(from);
  return {
    from, to, successful: good.length, failedInProduction: broken.length,
    perWeek: good.length ? good.length / ((daysBetween(from, to) + 1) / 7) : null,
    leadTimeHours: median(leadTimeHours),
    changeFailureRate: good.length ? broken.length / good.length : null,
    restoreHours: median(broken.flatMap((r) => (r.recoveredAt ? [hours(r.failureDetectedAt!, r.recoveredAt)] : []))),
    weekly: Array.from({ length: Math.floor(daysBetween(first, to) / 7) + 1 }, (_, i) => {
      const start = addDays(first, 7 * i);
      const inWeek = rows.filter((r) => weekStart(dateIn(r.finishedAt, timeZone)) === start);
      const ok = inWeek.filter((r) => r.status === 'SUCCEEDED');
      const caused = ok.filter((r) => r.failureDetectedAt).length;
      return { weekStart: start, successful: ok.length - caused, causedFailure: caused, failedRuns: inWeek.filter((r) => r.status === 'FAILED').length };
    }),
  };
}
