import { Overview, OverviewQuery } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace } from '../../platform/params.ts';
import { overview } from './service.ts';

export const overviewRoutes = [
  route({ method: 'get', path: '/workspaces/:workspaceId/overview', access: 'VIEWER', tag: 'Overview', summary: 'Numbers, weekly progress, milestones and recent activity', params: InWorkspace, query: OverviewQuery, response: Overview },
    ({ ctx, query }) => overview(ctx, query.projectId)),
];
