import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function Card({ title, action, children, className = '', flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`flex min-w-0 flex-col rounded-card bg-card ${className}`}>
      {title && (
        <header className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-5 pt-4">
          <h2 className="text-base">{title}</h2>
          {action}
        </header>
      )}
      <div className={flush ? 'min-w-0 pt-2 pb-2' : 'min-w-0 flex-1 p-5'}>{children}</div>
    </section>
  );
}

/** One number that answers a question, and opens the records behind it. */
export function KpiCard({ label, value, note, to, tone = 'plain' }: { label: string; value: ReactNode; note?: ReactNode; to?: string; tone?: 'plain' | 'danger' | 'warning' }) {
  const mark = { plain: 'bg-primary', danger: 'bg-danger', warning: 'bg-warning' }[tone];
  const body = (
    <>
      <span className="flex items-center gap-2 text-[13px] text-muted"><span className={`h-3 w-1 rounded-full ${mark}`} aria-hidden />{label}</span>
      <span className="mt-1 block text-[28px] leading-tight font-semibold">{value}</span>
      <span className="mt-1 block min-h-5 text-[13px] text-muted">{note}</span>
    </>
  );
  const look = 'block min-w-0 rounded-card bg-card px-4 py-4 sm:px-5';
  return to ? <Link to={to} className={`${look} transition-colors duration-150 hover:bg-raised`}>{body}</Link> : <div className={look}>{body}</div>;
}

export function PageHeader({ title, description, actions, above }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; above?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {above}
        <h1 className="text-2xl leading-tight break-words">{title}</h1>
        {description && <div className="mt-1 max-w-[75ch] text-muted">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
