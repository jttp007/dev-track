const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateYear = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const monthYear = new Intl.DateTimeFormat('en', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const dateTime = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });
const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto', style: 'narrow' });
const number = new Intl.NumberFormat('en');

/** A calendar date (YYYY-MM-DD), without any time zone shift. */
export function formatDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  return (d.getUTCFullYear() === new Date().getFullYear() ? date : dateYear).format(d);
}
export const formatMonth = (day: string) => monthYear.format(new Date(`${day}T00:00:00Z`));
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatNumber = (n: number) => number.format(n);
export const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
export const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

export function formatAgo(iso: string, now = Date.now()): string {
  const seconds = (Date.parse(iso) - now) / 1000;
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [['minute', 60], ['hour', 3600], ['day', 86_400], ['week', 604_800], ['month', 2_629_800], ['year', 31_557_600]];
  if (Math.abs(seconds) < 60) return 'just now';
  const [unit, size] = steps.findLast(([, s]) => Math.abs(seconds) >= s)!;
  return relative.format(Math.round(seconds / size), unit);
}

/** 45 s, 3 min 20 s, 2 h 5 min. */
export function formatSeconds(total: number): string {
  const s = Math.round(total);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
  return `${Math.floor(s / 3600)} h${Math.floor((s % 3600) / 60) ? ` ${Math.floor((s % 3600) / 60)} min` : ''}`;
}
export { formatHours } from '@devtrack/shared';

/** One unit for a whole chart, so the steps of its axis are round numbers. */
export const timeScale = (hours: (number | null)[]) => {
  const [size, unit] = Math.max(0, ...hours.map((h) => h ?? 0)) >= 48 ? [24, 'd'] : [1, 'h'];
  return { of: (h: number | null) => (h === null ? null : h / size), format: (v: number) => `${Math.round(v * 10) / 10} ${unit}` };
};
