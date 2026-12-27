import type { Response } from 'express';
import { AskAssistant, AskSummary, AssistantEvent, AssistantSettings, ConversationDetail, ConversationList, UpdateAssistantSettings } from '@devtrack/shared';
import { AppError } from '../../platform/errors.ts';
import { route } from '../../platform/http.ts';
import { logger } from '../../platform/logger.ts';
import { InWorkspace, WithId } from '../../platform/params.ts';
import * as assistant from './service.ts';

const tag = 'Assistant';
const base = '/workspaces/:workspaceId/assistant';

/** Server-sent events, one JSON object each (AssistantEvent). A problem before the first event is a normal error answer. */
async function stream(res: Response, requestId: string, run: (emit: Parameters<typeof assistant.ask>[2], client: AbortSignal) => Promise<void>) {
  const gone = new AbortController();
  res.on('close', () => gone.abort());
  const emit = (event: Parameters<Parameters<typeof assistant.ask>[2]>[0]) => {
    if (gone.signal.aborted) return;
    // X-Accel-Buffering: nginx would otherwise keep the lines until the answer is complete.
    if (!res.headersSent) res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'X-Accel-Buffering': 'no' }).flushHeaders();
    res.write(`data: ${JSON.stringify(AssistantEvent.parse(JSON.parse(JSON.stringify(event))))}\n\n`);
  };
  try {
    await run(emit, gone.signal);
  } catch (error) {
    // The person closed the page. Nobody waits for this answer any more.
    if (gone.signal.aborted) return;
    if (!res.headersSent) throw error;
    if (!(error instanceof AppError)) logger.error({ requestId, err: error }, 'the assistant failed');
    const known = error instanceof AppError ? error : new AppError(500, 'internal_error', 'The answer could not be completed. Ask again');
    emit({ type: 'error', code: known.code, title: known.message });
  }
  res.end();
}

export const assistantRoutes = [
  route({ method: 'post', path: `${base}/messages`, access: 'VIEWER', tag, summary: 'Ask a question. The answer arrives as a stream of checked statements (AssistantEvent)', params: InWorkspace, body: AskAssistant, contentType: 'text/event-stream' },
    ({ ctx, body, res, requestId }) => stream(res, requestId, (emit, client) => assistant.ask(ctx, body, emit, client))),
  route({ method: 'post', path: `${base}/summaries`, access: 'VIEWER', tag, summary: 'Write a summary of progress or releases, as the same kind of stream', params: InWorkspace, body: AskSummary, contentType: 'text/event-stream' },
    ({ ctx, body, res, requestId }) => stream(res, requestId, (emit, client) => assistant.summarize(ctx, body, emit, client))),
  route({ method: 'get', path: `${base}/conversations`, access: 'VIEWER', tag, summary: 'Your own conversations, newest first', params: InWorkspace, response: ConversationList }, ({ ctx }) => assistant.list(ctx)),
  route({ method: 'get', path: `${base}/conversations/:id`, access: 'VIEWER', tag, summary: 'One of your conversations', params: WithId, response: ConversationDetail }, ({ ctx, params }) => assistant.get(ctx, params.id)),
  route({ method: 'delete', path: `${base}/conversations/:id`, access: 'VIEWER', tag, summary: 'Delete one of your conversations', params: WithId }, ({ ctx, params }) => assistant.remove(ctx, params.id)),
  route({ method: 'get', path: `${base}/settings`, access: 'VIEWER', tag, summary: 'Who answers, and how much of the daily limit is used', params: InWorkspace, response: AssistantSettings }, ({ ctx }) => assistant.settings(ctx)),
  route({ method: 'patch', path: `${base}/settings`, access: 'OWNER', tag, summary: 'Allow an outside provider, or change the daily limit', params: InWorkspace, body: UpdateAssistantSettings, response: AssistantSettings }, ({ ctx, body }) => assistant.updateSettings(ctx, body)),
];
