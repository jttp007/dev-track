import { MarkRead, NotificationPage, NotificationQuery, NotificationSettings } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace } from '../../platform/params.ts';
import * as notifications from './service.ts';

const tag = 'Notifications';
const base = '/workspaces/:workspaceId';
export const notificationRoutes = [
  route({ method: 'get', path: `${base}/notifications`, access: 'VIEWER', tag, summary: 'Your notifications, newest first', params: InWorkspace, query: NotificationQuery, response: NotificationPage },
    ({ ctx, query }) => notifications.list(ctx, query)),
  route({ method: 'post', path: `${base}/notifications/read`, access: 'VIEWER', tag, summary: 'Mark notifications as read', params: InWorkspace, body: MarkRead },
    ({ ctx, body }) => notifications.markRead(ctx, body.ids)),
  route({ method: 'get', path: `${base}/notification-settings`, access: 'VIEWER', tag, summary: 'Whether you receive emails from this workspace', params: InWorkspace, response: NotificationSettings },
    ({ ctx }) => notifications.settings(ctx)),
  route({ method: 'patch', path: `${base}/notification-settings`, access: 'VIEWER', tag, summary: 'Turn emails on or off', params: InWorkspace, body: NotificationSettings, response: NotificationSettings },
    ({ ctx, body }) => notifications.saveSettings(ctx, body.email)),
];
