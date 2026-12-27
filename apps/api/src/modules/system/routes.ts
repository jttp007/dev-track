import { SystemStatus } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace } from '../../platform/params.ts';
import { status } from './service.ts';

export const systemRoutes = [
  route({ method: 'get', path: '/workspaces/:workspaceId/system/status', access: 'ADMIN', tag: 'System', summary: 'Whether each part of DevTrack works, and what waits', params: InWorkspace, response: SystemStatus }, ({ now }) => status(now)),
];
