import {
  CreatedIngestionToken, CreateEnvironment, CreateIngestionToken, DeliveryMetrics, DeliveryQuery, DeploymentDetail, DeploymentPage, DeploymentQuery, Environment, EnvironmentList, IngestDeployment, IngestionTokenList, OfProject,
  ReportFailure, ReportRecovery, RunningVersions,
} from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as deployments from './service.ts';

const tag = 'Deployments';
const base = '/workspaces/:workspaceId';
export const deploymentRoutes = [
  route({ method: 'post', path: '/ingest/deployments', access: 'token', tag, summary: 'Report a deployment. Sending the same report again changes nothing', body: IngestDeployment, response: DeploymentDetail },
    ({ ctx, project, body }) => deployments.ingest(ctx, project, body)),
  route({ method: 'get', path: `${base}/deployments`, access: 'VIEWER', tag, summary: 'Deployments, newest first', params: InWorkspace, query: DeploymentQuery, response: DeploymentPage }, ({ ctx, query }) => deployments.list(ctx, query)),
  route({ method: 'get', path: `${base}/deployments/running`, access: 'VIEWER', tag, summary: 'The version that runs in each environment', params: InWorkspace, response: RunningVersions }, ({ ctx }) => deployments.running(ctx)),
  route({ method: 'get', path: `${base}/deployments/:id`, access: 'VIEWER', tag, summary: 'A deployment with its steps, commits and tasks', params: WithId, response: DeploymentDetail }, ({ ctx, params }) => deployments.get(ctx, params.id)),
  route({ method: 'post', path: `${base}/deployments/:id/failure`, access: 'MEMBER', tag, summary: 'Record that the release caused a problem for users', params: WithId, body: ReportFailure, response: DeploymentDetail },
    ({ ctx, params, body }) => deployments.reportFailure(ctx, params.id, body.detectedAt)),
  route({ method: 'post', path: `${base}/deployments/:id/recovery`, access: 'MEMBER', tag, summary: 'Record that the problem is solved', params: WithId, body: ReportRecovery, response: DeploymentDetail },
    ({ ctx, params, body }) => deployments.reportRecovery(ctx, params.id, body.recoveredAt)),
  route({ method: 'get', path: `${base}/deployment-metrics`, access: 'VIEWER', tag, summary: 'The four delivery metrics for a period', params: InWorkspace, query: DeliveryQuery, response: DeliveryMetrics }, ({ ctx, query }) => deployments.metrics(ctx, query)),
  route({ method: 'get', path: `${base}/environments`, access: 'VIEWER', tag, summary: 'Environments of a project', params: InWorkspace, query: OfProject, response: EnvironmentList }, ({ ctx, query }) => deployments.listEnvironments(ctx, query.projectId)),
  route({ method: 'post', path: `${base}/environments`, access: 'ADMIN', tag, summary: 'Add an environment', params: InWorkspace, body: CreateEnvironment, response: Environment, status: 201 }, ({ ctx, body }) => deployments.createEnvironment(ctx, body)),
  route({ method: 'get', path: `${base}/ingestion-tokens`, access: 'ADMIN', tag, summary: 'Tokens that may report deployments of a project', params: InWorkspace, query: OfProject, response: IngestionTokenList }, ({ ctx, query }) => deployments.listTokens(ctx, query.projectId)),
  route({ method: 'post', path: `${base}/ingestion-tokens`, access: 'ADMIN', tag, summary: 'Create a token. It is returned once', params: InWorkspace, body: CreateIngestionToken, response: CreatedIngestionToken, status: 201 }, ({ ctx, body }) => deployments.createToken(ctx, body)),
  route({ method: 'delete', path: `${base}/ingestion-tokens/:id`, access: 'ADMIN', tag, summary: 'Revoke a token', params: WithId }, ({ ctx, params }) => deployments.revokeToken(ctx, params.id)),
];
