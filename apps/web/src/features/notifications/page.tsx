import { AtSign, Bell, CalendarClock, CheckCheck, FileText, Timer, UserCheck, type LucideIcon } from 'lucide-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import type { Notification, NotificationPage, NotificationSettings } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Card, PageHeader } from '@/components/ui/card';
import { EmptyState, Loaded } from '@/components/ui/display';
import { api, query, useGet, useSend, type ApiError } from '@/lib/api';
import { formatAgo, formatDateTime } from '@/lib/format';

const icons: Record<string, LucideIcon> = { assigned: UserCheck, mentioned: AtSign, sprint: Timer, due: CalendarClock, report: FileText };

export function NotificationsPage() {
  const { at, to } = useWorkspace();
  const path = at('/notifications');
  const list = useInfiniteQuery<NotificationPage, ApiError>({
    queryKey: [path, 'pages'], initialPageParam: '', queryFn: ({ pageParam, signal }) => api('GET', `${path}${query({ cursor: pageParam as string, limit: 30 })}`, undefined, signal),
    getNextPageParam: (last) => last.nextCursor,
  });
  const read = useSend((ids: string[] | null) => api('POST', at('/notifications/read'), { ids }));
  const settings = useGet<NotificationSettings>(at('/notification-settings'));
  const save = useSend((email: boolean) => api('PATCH', at('/notification-settings'), { email }), { done: 'Setting saved' });
  const unread = list.data?.pages[0]?.unreadCount ?? 0;
  const row = (n: Notification) => {
    const Icon = icons[n.kind] ?? Bell;
    return (
      <li key={n.id} className="border-b border-border last:border-0">
        <Link to={to(`/${n.link}`)} onClick={() => { if (!n.readAt) read.mutate([n.id]); }} className="flex items-start gap-3 px-5 py-3.5 transition-colors duration-150 hover:bg-raised/50">
          <Icon className={`mt-0.5 size-[18px] shrink-0 ${n.readAt ? 'text-muted' : 'text-primary-hover'}`} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className={n.readAt ? 'text-muted' : 'font-medium'}>{!n.readAt && <span className="sr-only">Unread: </span>}{n.title}</span>
            {n.detail && <span className="block text-muted">{n.detail}</span>}
          </span>
          <time dateTime={n.createdAt} title={formatDateTime(n.createdAt)} className="shrink-0 text-[13px] text-muted">{formatAgo(n.createdAt)}</time>
        </Link>
      </li>
    );
  };
  return (
    <div className="max-w-3xl">
      <PageHeader title="Notifications" description="Work assigned to you, mentions, due dates, sprints and finished reports."
        actions={unread > 0 && <Button icon={CheckCheck} busy={read.isPending} onClick={() => read.mutate(null)}>Mark all as read</Button>} />
      <Card flush>
        <Loaded query={list} empty={(d) => !d.pages[0]!.items.length && <EmptyState icon={Bell} title="Nothing new">You are told here when someone assigns you a task or mentions you in a comment.</EmptyState>}>
          {(d) => <ul>{d.pages.flatMap((p) => p.items).map(row)}</ul>}
        </Loaded>
        {list.hasNextPage && <div className="px-5 pt-3 pb-2"><Button busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>Show older</Button></div>}
      </Card>
      {settings.data && (
        <label className="mt-5 flex items-start gap-3">
          <input type="checkbox" className="mt-0.5 size-4 accent-primary" checked={settings.data.email} disabled={save.isPending} onChange={(e) => save.mutate(e.target.checked)} />
          <span>Also email me about assignments, mentions and due dates in this workspace</span>
        </label>
      )}
    </div>
  );
}
