import { CircleAlert, Inbox, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ApiError } from '@/lib/api';
import { percent } from '@/lib/format';
import { Button } from './button';

const tones = {
  neutral: 'bg-border text-text', primary: 'bg-primary/15 text-primary-hover', success: 'bg-success/15 text-success',
  warning: 'bg-warning/15 text-warning', danger: 'bg-danger/15 text-danger', info: 'bg-info/15 text-info', secondary: 'bg-secondary/15 text-secondary',
};
export type Tone = keyof typeof tones;
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-flex h-[22px] items-center gap-1 rounded px-2 text-xs font-medium whitespace-nowrap ${tones[tone]}`}>{children}</span>;
}

const initials = (name: string) => name.split(/\s+/).map((w) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase();
export function Avatar({ name, size = 24 }: { name: string; size?: number }) {
  return (
    <span title={name} aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-full bg-border font-semibold text-text" style={{ width: size, height: size, fontSize: size * 0.4 }}>
      {initials(name)}
    </span>
  );
}
export function PersonName({ person }: { person: { name: string } | null }) {
  if (!person) return <span className="text-muted">Unassigned</span>;
  return <span className="inline-flex min-w-0 items-center gap-2"><Avatar name={person.name} /><span className="truncate">{person.name}</span></span>;
}

export function ProgressBar({ done, total, label, tone = 'secondary' }: { done: number; total: number; label: string; tone?: 'secondary' | 'danger' }) {
  const value = percent(done, total);
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className={`h-1.5 w-full overflow-hidden rounded-full ${tone === 'danger' ? 'bg-danger/20' : 'bg-secondary/20'}`}>
      <div className={`h-full rounded-full ${tone === 'danger' ? 'bg-danger' : 'bg-secondary'}`} style={{ width: `${value}%` }} />
    </div>
  );
}

export function Skeleton({ className = 'h-4 w-full' }: { className?: string }) {
  return <div className={`animate-pulse rounded bg-border/60 ${className}`} />;
}
export function LoadingRows({ rows = 5 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading" className="space-y-3 p-5">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-5" />)}
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title, children, action }: { icon?: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <Icon className="size-7 text-muted" aria-hidden />
      <p className="mt-3 font-medium">{title}</p>
      {children && <p className="mt-1 max-w-[48ch] text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: ApiError; retry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-10 text-center">
      <CircleAlert className="size-7 text-danger" aria-hidden />
      <p className="mt-3 font-medium">{error.message}</p>
      {error.problem.requestId && <p className="mt-1 text-[13px] text-muted">Request ID {error.problem.requestId}</p>}
      {retry && error.problem.status !== 404 && <Button className="mt-4" onClick={retry}>Try again</Button>}
    </div>
  );
}

/** The four states every loaded area has. */
export function Loaded<T>({ query, loading, empty, children }: {
  query: { data?: T; error: ApiError | null; isPending: boolean; refetch: () => unknown }; loading?: ReactNode; empty?: (data: T) => ReactNode; children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return empty?.(query.data) || children(query.data);
  if (query.error) return <ErrorState error={query.error} retry={() => void query.refetch()} />;
  return loading ?? <LoadingRows />;
}
