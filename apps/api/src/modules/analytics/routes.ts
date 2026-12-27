import { AnalyticsQuery, DeliveryTrend, FlowTrend, Freshness, Throughput } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace } from '../../platform/params.ts';
import * as analytics from './service.ts';

const tag = 'Analytics';
const base = '/workspaces/:workspaceId/analytics';
export const analyticsRoutes = [
  route({ method: 'get', path: `${base}/freshness`, access: 'VIEWER', tag, summary: 'How old the analytics numbers are', params: InWorkspace, response: Freshness }, () => analytics.freshness()),
  route({ method: 'get', path: `${base}/throughput`, access: 'VIEWER', tag, summary: 'Created, finished and open tasks over time, and a comparison of projects', params: InWorkspace, query: AnalyticsQuery, response: Throughput }, ({ ctx, query }) => analytics.throughput(ctx, query)),
  route({ method: 'get', path: `${base}/flow`, access: 'VIEWER', tag, summary: 'Cycle time over time, and how completed sprints compare with their plans', params: InWorkspace, query: AnalyticsQuery, response: FlowTrend }, ({ ctx, query }) => analytics.flow(ctx, query)),
  route({ method: 'get', path: `${base}/delivery`, access: 'VIEWER', tag, summary: 'The four delivery metrics over time', params: InWorkspace, query: AnalyticsQuery, response: DeliveryTrend }, ({ ctx, query }) => analytics.delivery(ctx, query)),
];
