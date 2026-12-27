import { SearchQuery, SearchResults } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace } from '../../platform/params.ts';
import { search } from './service.ts';

export const searchRoutes = [
  route({ method: 'get', path: '/workspaces/:workspaceId/search', access: 'VIEWER', tag: 'Search', summary: 'Find projects and tasks, including by comment text', params: InWorkspace, query: SearchQuery, response: SearchResults },
    ({ ctx, query }) => search(ctx, query.q)),
];
