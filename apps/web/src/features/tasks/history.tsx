import { Rocket } from 'lucide-react';
import { Link } from 'react-router';
import { labels, type TaskHistory } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Card } from '@/components/ui/card';
import { Loaded } from '@/components/ui/display';
import { ActivityItem } from '@/features/activity/feed';
import { useGet } from '@/lib/api';
import { formatDateTime, formatHours } from '@/lib/format';

/** One line of time: changes, comments and the releases that carried the task, oldest first. */
export function History({ taskId }: { taskId: string }) {
  const { at, to } = useWorkspace();
  const history = useGet<TaskHistory>(at(`/tasks/${taskId}/history`));
  return (
    <Card title="History">
      <Loaded query={history}>
        {(h) => (
          <>
            {h.timeInStatus.length > 0 && (
              <dl className="mb-5 flex flex-wrap gap-x-6 gap-y-2 border-b border-border pb-4">
                {h.timeInStatus.map((t) => <div key={t.status}><dt className="text-[13px] text-muted">{labels.taskStatus[t.status]}</dt><dd className="font-medium tabular-nums">{formatHours(t.seconds / 3600)}</dd></div>)}
              </dl>
            )}
            <ol className="space-y-4">
              {h.items.map((i) => i.kind === 'event' ? <ActivityItem key={i.event.id} e={i.event} own="this task" exact /> : (
                <li key={i.deployment.id} className="flex gap-3">
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-secondary/15 text-secondary"><Rocket className="size-4" aria-hidden /></span>
                  <p className="min-w-0 text-muted">Released to <strong className="font-medium text-text">{i.deployment.environment}</strong> with <Link className="font-medium text-text hover:text-primary hover:underline" to={to(`/deployments/${i.deployment.id}`)}>{i.deployment.projectName} {i.deployment.commitSha.slice(0, 7)}</Link>
                    <time dateTime={i.at} className="ml-2 text-[13px] whitespace-nowrap">{formatDateTime(i.at)}</time></p>
                </li>
              ))}
            </ol>
            {h.truncated && <p className="mt-4 text-muted">This task has a very long history. Only its first 1,000 events are shown.</p>}
          </>
        )}
      </Loaded>
    </Card>
  );
}
