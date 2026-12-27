import { ActivityPage, ActivityQuery } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace } from '../../platform/params.ts';
import * as activity from './service.ts';

export const activityRoutes = [
  route(
    { method: 'get', path: '/workspaces/:workspaceId/activity', access: 'VIEWER', tag: 'Activity', summary: 'List activity events, newest first', params: InWorkspace, query: ActivityQuery, response: ActivityPage },
    ({ ctx, query }) => activity.list(ctx, query),
  ),
];
