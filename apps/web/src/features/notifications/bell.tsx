import { Bell } from 'lucide-react';
import { Link } from 'react-router';
import type { NotificationPage } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { useGet } from '@/lib/api';

/** Opens the notifications and says how many are unread. Asks again every half minute while the page is visible. */
export function NotificationBell() {
  const { at, to } = useWorkspace();
  const unread = useGet<NotificationPage>(at('/notifications?unread=true&limit=1'), { refetchInterval: 30_000 }).data?.unreadCount ?? 0;
  return (
    <Link to={to('/notifications')} title="Notifications" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      className="relative flex size-9 items-center justify-center rounded-control text-muted transition-colors duration-150 hover:bg-raised hover:text-text">
      <Bell className="size-[18px]" aria-hidden />
      {unread > 0 && <span aria-hidden className="absolute top-0.5 right-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold text-on-primary">{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}
