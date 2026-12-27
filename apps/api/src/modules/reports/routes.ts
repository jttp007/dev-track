import { CreateReport, Report, ReportDetail, ReportList, ReportQuery } from '@devtrack/shared';
import { route } from '../../platform/http.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as reports from './service.ts';

const tag = 'Reports';
const base = '/workspaces/:workspaceId/reports';
export const reportRoutes = [
  route({ method: 'post', path: base, access: 'MEMBER', tag, summary: 'Ask for a project status report. The Location header says where it will be', params: InWorkspace, body: CreateReport, response: Report, status: 202 },
    async ({ ctx, body, res }) => {
      const report = await reports.request(ctx, body);
      res.location(`/api/v1/workspaces/${ctx.workspace.id}/reports/${report.id}`);
      return report;
    }),
  route({ method: 'get', path: base, access: 'VIEWER', tag, summary: 'Reports of a project, newest first', params: InWorkspace, query: ReportQuery, response: ReportList }, ({ ctx, query }) => reports.list(ctx, query.projectId)),
  route({ method: 'get', path: `${base}/:id`, access: 'VIEWER', tag, summary: 'A report, with its content once it is ready', params: WithId, response: ReportDetail }, ({ ctx, params }) => reports.get(ctx, params.id)),
  route({ method: 'get', path: `${base}/:id/csv`, access: 'VIEWER', tag, summary: 'All tasks of the project at the time of the report, as CSV', params: WithId, contentType: 'text/csv' }, async ({ ctx, params, res }) => {
    const { name, text } = await reports.csv(ctx, params.id);
    res.type('text/csv').attachment(name).send(text);
  }),
];
