import { CircleCheck, CircleHelp, CircleX } from 'lucide-react';
import type { ComponentState, SystemStatus } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Card, PageHeader } from '@/components/ui/card';
import { Loaded } from '@/components/ui/display';
import { DataTable } from '@/components/ui/table';
import { useGet } from '@/lib/api';
import { formatDateTime, formatSeconds, plural } from '@/lib/format';

const looks: Record<ComponentState, { icon: typeof CircleCheck; color: string; label: string }> = {
  HEALTHY: { icon: CircleCheck, color: 'text-success', label: 'Healthy' }, UNHEALTHY: { icon: CircleX, color: 'text-danger', label: 'Unhealthy' }, UNKNOWN: { icon: CircleHelp, color: 'text-warning', label: 'Unknown' },
};
const queueNames: Record<string, string> = { notifications: 'Notifications', cache: 'Overview cache', reports: 'Reports', email: 'Emails', schedule: 'Scheduled work', spans: 'Status history', index: 'Assistant index' };

/** The state of the installation this browser talks to. These are live checks, never demonstration data. */
export function InfrastructurePage() {
  const { at } = useWorkspace();
  const status = useGet<SystemStatus>(at('/system/status'), { refetchInterval: 10_000 });
  return (
    <>
      <PageHeader title="Infrastructure" description="Live checks of the DevTrack installation you are using, repeated every ten seconds." />
      <Loaded query={status}>
        {(s) => {
          const broken = s.components.filter((c) => c.state !== 'HEALTHY');
          return (
            <div className="space-y-4">
              <p role="status" className="font-medium">{broken.length ? `Needs attention: ${broken.map((c) => c.name).join(', ')}` : 'Everything works'}<span className="ml-3 font-normal text-muted">Version {s.version}, checked {formatDateTime(s.checkedAt)}</span></p>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {s.components.map((c) => {
                  const { icon: Icon, color, label } = looks[c.state];
                  return <li key={c.name} className="flex gap-3 rounded-card bg-card p-5"><Icon className={`mt-0.5 size-5 shrink-0 ${color}`} aria-hidden /><div><p className="font-medium">{c.name}<span className={`ml-2 text-[13px] font-normal ${color}`}>{label}</span></p><p className="mt-0.5 text-muted">{c.detail}</p></div></li>;
                })}
              </ul>
              <Card title="Work that waits" flush>
                {s.queues.length ? <DataTable caption="Queues" rows={s.queues} rowKey={(q) => `${q.kind}.${q.name}`} columns={[
                  { header: 'Queue', cell: (q) => queueNames[q.name] ?? q.name }, { header: 'Carries', cell: (q) => (q.kind === 'events' ? 'Events, through RabbitMQ' : 'Jobs, through Redis'), hideBelow: 'md' },
                  { header: 'Waiting', cell: (q) => q.waiting, numeric: true }, { header: 'Failed', cell: (q) => <span className={q.failed ? 'font-medium text-danger' : ''}>{q.failed}</span>, numeric: true },
                ]} /> : <p className="px-5 pt-1 pb-3 text-muted">Unknown, because no worker reports it.</p>}
                <p className="border-t border-border px-5 pt-3 pb-2 text-muted">{s.outbox.waiting ? `${plural(s.outbox.waiting, 'event')} saved but not published yet, the oldest for ${formatSeconds(s.outbox.oldestSeconds ?? 0)}.` : 'Every saved event has been published.'}</p>
              </Card>
            </div>
          );
        }}
      </Loaded>
    </>
  );
}
