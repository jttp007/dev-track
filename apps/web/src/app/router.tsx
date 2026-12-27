import { createBrowserRouter, Navigate, useRouteError, type RouteObject } from 'react-router';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/display';
import { AcceptInvitePage, NewWorkspacePage, SignInPage, SignUpPage } from '@/features/auth/pages';
import { RequireSession, useMe } from './session';
import { WorkspaceShell } from './shell';

function Home() {
  const [first] = useMe().data!.workspaces;
  return <Navigate to={first ? `/w/${first.slug}` : '/new-workspace'} replace />;
}

function Broken() {
  const error = useRouteError();
  console.error(error);
  return <EmptyState title="This page stopped working" action={<Button variant="primary" onClick={() => location.reload()}>Reload the page</Button>}>Your saved work is safe. Reload to continue.</EmptyState>;
}
const NotFound = () => <EmptyState title="There is no page at this address">Check the link, or use the navigation to continue.</EmptyState>;

const page = (path: string | undefined, load: () => Promise<Record<string, unknown>>, name: string, children?: RouteObject[]): RouteObject =>
  ({ ...(path === undefined ? { index: true } : { path, children }), lazy: async () => ({ Component: (await load())[name] as React.ComponentType }), hydrateFallbackElement: <span /> }) as RouteObject;

const projects = () => import('@/features/projects/pages');
const tasks = () => import('@/features/tasks/pages');
const sprints = () => import('@/features/sprints/pages');
const reports = () => import('@/features/reports/pages');
const deployments = () => import('@/features/deployments/pages');
const settings = () => import('@/features/settings/pages');

export const router = createBrowserRouter([
  {
    errorElement: <Broken />,
    children: [
      { path: '/sign-in', element: <SignInPage /> },
      { path: '/sign-up', element: <SignUpPage /> },
      { path: '/invite', element: <AcceptInvitePage /> },
      {
        element: <RequireSession />,
        children: [
          { path: '/', element: <Home /> },
          { path: '/new-workspace', element: <NewWorkspacePage /> },
          {
            path: '/w/:slug',
            element: <WorkspaceShell />,
            children: [
              {
                errorElement: <Broken />,
                children: [
                  page(undefined, () => import('@/features/overview/page'), 'OverviewPage'),
                  page('projects', projects, 'ProjectsPage'),
                  page('projects/:key', projects, 'ProjectLayout', [
                    page(undefined, () => import('@/features/tasks/board'), 'ProjectBoard'),
                    page('tasks', projects, 'ProjectTasks'),
                    page('sprints', projects, 'ProjectSprints'),
                    page('milestones', projects, 'ProjectMilestones'),
                    page('activity', projects, 'ProjectActivity'),
                    page('reports', reports, 'ProjectReports'),
                    page('reports/:id', reports, 'ReportPage'),
                  ]),
                  page('tasks', tasks, 'TasksPage'),
                  page('tasks/:key', () => import('@/features/tasks/task-page'), 'TaskPage'),
                  page('sprints', sprints, 'SprintsPage'),
                  page('sprints/:id', sprints, 'SprintPage'),
                  page('deployments', deployments, 'DeploymentsPage'),
                  page('deployments/:id', deployments, 'DeploymentPage'),
                  page('insights', () => import('@/features/insights/page'), 'InsightsPage'),
                  page('analytics', () => import('@/features/analytics/page'), 'AnalyticsPage'),
                  page('assistant', () => import('@/features/assistant/page'), 'AssistantPage'),
                  page('activity', () => import('@/features/activity/page'), 'ActivityPage'),
                  page('infrastructure', () => import('@/features/system/page'), 'InfrastructurePage'),
                  page('notifications', () => import('@/features/notifications/page'), 'NotificationsPage'),
                  page('teams', () => import('@/features/teams/pages'), 'TeamsPage'),
                  page('teams/:id', () => import('@/features/teams/pages'), 'TeamPage'),
                  page('settings', settings, 'SettingsLayout', [
                    page(undefined, settings, 'ProfileSettings'),
                    page('workspace', settings, 'WorkspaceSettings'),
                    page('members', settings, 'MemberSettings'),
                    page('assistant', () => import('@/features/assistant/settings'), 'AssistantSettingsPage'),
                    page('integrations', () => import('@/features/deployments/settings'), 'IntegrationSettings'),
                  ]),
                  { path: '*', element: <NotFound /> },
                ],
              },
            ],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
