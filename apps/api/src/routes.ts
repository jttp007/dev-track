import type { Route } from './platform/http.ts';
import { analyticsRoutes } from './modules/analytics/routes.ts';
import { activityRoutes } from './modules/activity/routes.ts';
import { assistantRoutes } from './modules/assistant/routes.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { deploymentRoutes } from './modules/deployments/routes.ts';
import { insightRoutes } from './modules/insights/routes.ts';
import { notificationRoutes } from './modules/notifications/routes.ts';
import { overviewRoutes } from './modules/overview/routes.ts';
import { projectRoutes } from './modules/projects/routes.ts';
import { reportRoutes } from './modules/reports/routes.ts';
import { searchRoutes } from './modules/search/routes.ts';
import { sprintRoutes } from './modules/sprints/routes.ts';
import { systemRoutes } from './modules/system/routes.ts';
import { taskRoutes } from './modules/tasks/routes.ts';
import { teamRoutes } from './modules/teams/routes.ts';
import { workspaceRoutes } from './modules/workspaces/routes.ts';

/** Everything under /api/v1. */
export const routes: Route[] = [
  ...authRoutes, ...workspaceRoutes, ...teamRoutes, ...projectRoutes, ...taskRoutes, ...sprintRoutes, ...activityRoutes, ...searchRoutes, ...overviewRoutes, ...notificationRoutes, ...reportRoutes, ...deploymentRoutes, ...insightRoutes, ...analyticsRoutes, ...assistantRoutes, ...systemRoutes,
];
