import type { z } from 'zod';
import type { Answer, AskAssistant, AskSummary, AssistantEvent, UpdateAssistantSettings } from '@devtrack/shared';
import { config } from '../../platform/config.ts';
import { actingUser, today, type Ctx } from '../../platform/context.ts';
import { db, transaction } from '../../platform/db.ts';
import { AppError, notFound } from '../../platform/errors.ts';
import { limit } from '../../platform/rate-limit.ts';
import * as activity from '../activity/service.ts';
import { anthropic } from './anthropic.ts';
import { builtin } from './builtin.ts';
import { check, numbersIn, parseLine } from './check.ts';
import { estimateTokens, type ChatProvider, type ChatRequest, type Step, type ToolCall, type ToolResult } from './provider.ts';
import * as repo from './repository.ts';
import { SourceList } from './sources.ts';
import { loadScope, ToolError, tools, type Scope } from './tools.ts';

/** `outside` sends project text to another company. It exists only if the operator configured it, and answers only where an owner allowed it. */
export const providers: { builtin: ChatProvider; outside: ChatProvider | null } = { builtin, outside: config.ASSISTANT_PROVIDER === 'anthropic' ? anthropic(config.ASSISTANT_MODEL) : null };
const providerFor = (s: { aiExternal: boolean }) => (s.aiExternal && providers.outside) || providers.builtin;

const STEPS = 5;
const TIMEOUT = 120_000;
const HISTORY = 4;
const dayOf = (at: Date) => new Date(at.toISOString().slice(0, 10));
type Emit = (event: Loose<z.output<typeof AssistantEvent>>) => void;
type Loose<T> = T extends string ? T | Date : T extends (infer U)[] ? Loose<U>[] : T extends object ? { [K in keyof T]: Loose<T[K]> } : T;

export async function settings(ctx: Ctx) {
  const [s, tokensToday] = await Promise.all([repo.settings(db, ctx.workspace.id), repo.tokensOn(db, ctx.workspace.id, dayOf(ctx.now))]);
  return { provider: providerFor(s).name, outsideProvider: providers.outside?.name ?? null, outsideAllowed: s.aiExternal, dailyTokenLimit: s.aiDailyTokenLimit, tokensToday };
}
export async function updateSettings(ctx: Ctx, input: z.output<typeof UpdateAssistantSettings>) {
  await transaction(async (tx) => {
    const { name } = await repo.saveSettings(tx, ctx.workspace.id, { aiExternal: input.outsideAllowed, aiDailyTokenLimit: input.dailyTokenLimit });
    // Allowing an outside provider is a decision that others must be able to see later.
    await activity.record(tx, ctx, { type: 'workspace.updated', entity: { type: 'workspace', id: ctx.workspace.id, label: name }, data: { changes: ['assistant settings'], ...input } });
  });
  return settings(ctx);
}

const messageDto = (m: Awaited<ReturnType<typeof repo.addMessage>>) => ({ id: m.id, question: m.question, answer: m.answer as unknown as Answer, provider: m.provider, createdAt: m.createdAt });
export const list = async (ctx: Ctx) => ({ items: await repo.conversations(db, ctx.workspace.id, actingUser(ctx)) });
export async function get(ctx: Ctx, id: string) {
  const found = await repo.findConversation(db, ctx.workspace.id, actingUser(ctx), id);
  if (!found) throw notFound('Conversation');
  return { ...found, messages: found.messages.map(messageDto) };
}
export async function remove(ctx: Ctx, id: string) {
  if (!(await repo.removeConversation(db, ctx.workspace.id, actingUser(ctx), id)).count) throw notFound('Conversation');
}

/** Whatever the model asks for is checked like the input of a stranger, and runs with the rights of the person who asks. */
async function runTool(scope: Scope, call: ToolCall, sources: SourceList): Promise<ToolResult> {
  const tool = Object.hasOwn(tools, call.name) ? tools[call.name]! : null;
  const input = tool?.input.safeParse(call.input);
  if (!tool || !input?.success) return { call, sources: [], note: tool ? `The input is not valid: ${input!.error!.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}` : 'There is no such tool' };
  try {
    const found = await tool.run(scope, input.data);
    return { call, sources: found.sources.map((source) => { const n = sources.add(source); return { n, source: sources.get(n)! }; }), note: found.note ?? null };
  } catch (error) {
    if (error instanceof ToolError || error instanceof AppError) return { call, sources: [], note: error.message };
    throw error;
  }
}

interface Task { question: string; projectId?: string; history: { question: string; answer: string; projectId: string | null }[]; /** Tools that the server runs before the model speaks. */ first: (scope: Scope) => Omit<ToolCall, 'id'>[] }

async function answer(ctx: Ctx, task: Task, emit: Emit, signal: AbortSignal) {
  const workspace = await repo.settings(db, ctx.workspace.id);
  const provider = providerFor(workspace);
  const day = dayOf(ctx.now);
  // shortcut: answers that run at the same moment can pass the limit together, by one answer each. Reserve tokens first if that costs too much.
  const left = async () => (provider === providers.builtin ? 1 : workspace.aiDailyTokenLimit - await repo.tokensOn(db, ctx.workspace.id, day));
  if (await left() <= 0) throw new AppError(429, 'assistant_limit_reached', 'This workspace has used its assistant tokens for today. The count starts again at 00:00 UTC, and an owner can raise the limit in Settings');

  const scope = await loadScope(ctx);
  const sources = new SourceList();
  const result: Answer = { statements: [], sources: [], missing: null, removed: 0 };
  const tokens = { in: 0, out: 0 };
  const onLine = (text: string) => {
    if (signal.aborted) return;
    const line = parseLine(text);
    if (!line) return;
    if (line.kind === 'missing') {
      const known = new Set([task.question, ...sources.all.flatMap((s) => [s.label, ...s.values.map((v) => v.value)])].flatMap(numbersIn));
      if (numbersIn(line.text).every((n) => known.has(n))) result.missing ??= line.text.slice(0, 400);
      return;
    }
    const statement = check(line, sources);
    // A sentence like "Let me look" is not a statement, so it does not count as a removed one.
    if (!statement) { if (/^\W*(FACT|SUGGESTION)/.test(text)) result.removed++; return; }
    if (result.statements.some((s) => s.text === statement.text)) return;
    result.statements.push(statement);
    const fresh = statement.sources.filter((n) => !result.sources.some((s) => s.n === n)).map(sources.view);
    result.sources.push(...fresh);
    emit({ type: 'statement', statement, sources: fresh });
  };

  const keyOf = (id?: string | null) => scope.projects.find((p) => p.id === id)?.key ?? null;
  const steps: Step[] = [];
  const read = async (calls: ToolCall[], raw?: unknown) => {
    const labels = new Set(calls.flatMap((c) => (Object.hasOwn(tools, c.name) ? tools[c.name]!.progress : [])));
    for (const text of labels) emit({ type: 'progress', text });
    // One after the other: source numbers must not depend on which query is faster.
    const results: ToolResult[] = [];
    for (const call of calls) results.push(await runTool(scope, call, sources));
    steps.push({ results, raw });
  };
  emit({ type: 'progress', text: 'Reading the question' });
  const first = task.first(scope).map((c, i) => ({ ...c, id: `first-${i}` }));
  if (first.length) await read(first);
  for (let i = 0; ; i++) {
    const request: ChatRequest = {
      question: task.question, today: today(ctx), projects: scope.projects.map(({ key, name }) => ({ key, name })), people: scope.people.map((p) => p.name),
      current: keyOf(task.projectId), history: task.history.map(({ projectId, ...h }) => ({ ...h, project: keyOf(projectId) })), steps, last: i === STEPS || (i > 0 && await left() <= 0),
    };
    let reply;
    try {
      reply = await provider.respond(request, onLine, signal);
    } catch (error) {
      // The provider may charge for an answer that never arrived, so it counts too.
      if (provider !== providers.builtin) await repo.addTokens(db, ctx.workspace.id, day, estimateTokens(request));
      throw error;
    }
    tokens.in += reply.tokensIn;
    tokens.out += reply.tokensOut;
    if (reply.tokensIn + reply.tokensOut) await repo.addTokens(db, ctx.workspace.id, day, reply.tokensIn + reply.tokensOut);
    if (!reply.calls.length || request.last) break;
    await read(reply.calls.slice(0, 8), reply.raw);
  }
  // Advice without a single supported fact would be general knowledge in the clothes of an answer.
  if (!result.statements.some((s) => s.kind === 'fact')) Object.assign(result, { statements: [], sources: [], missing: result.missing ?? 'No record in this workspace answers the question.' });
  return { result, tokens, provider: provider.name };
}

async function respond(ctx: Ctx, conversationId: string | undefined, title: string, task: Task, emit: Emit, client: AbortSignal) {
  const userId = actingUser(ctx);
  await limit(`assistant:${userId}`, config.ASSISTANT_RATE_LIMIT_PER_MINUTE, false);
  const { result, tokens, provider } = await answer(ctx, task, emit, AbortSignal.any([client, AbortSignal.timeout(TIMEOUT)]));
  // Question and answer are saved together, so a conversation never has one without the other.
  const saved = await transaction(async (tx) => {
    const conversation = conversationId ? await repo.touchConversation(tx, conversationId, new Date()) : await repo.createConversation(tx, { workspaceId: ctx.workspace.id, userId, title: title.slice(0, 120) });
    const message = await repo.addMessage(tx, { conversationId: conversation.id, question: task.question, projectId: task.projectId, answer: result as object, provider, tokensIn: tokens.in, tokensOut: tokens.out });
    return { conversation, message: messageDto(message) };
  });
  emit({ type: 'done', ...saved });
}

export async function ask(ctx: Ctx, input: z.output<typeof AskAssistant>, emit: Emit, client: AbortSignal) {
  const before = input.conversationId ? await repo.findConversation(db, ctx.workspace.id, actingUser(ctx), input.conversationId) : null;
  if (input.conversationId && !before) throw notFound('Conversation');
  const history = (before?.messages ?? []).slice(-HISTORY).map((m) => {
    const { statements, missing } = messageDto(m).answer;
    return { question: m.question, answer: statements.map((s) => s.text).join('\n') || missing || '', projectId: m.projectId };
  });
  await respond(ctx, before?.id, input.question, { question: input.question, projectId: input.projectId, history, first: () => [] }, emit, client);
}

/** The server chooses what a summary is about. The model only puts it into words. */
export async function summarize(ctx: Ctx, { kind, projectId, from, to }: z.output<typeof AskSummary>, emit: Emit, client: AbortSignal) {
  const { projects } = await loadScope(ctx);
  const project = projects.find((p) => p.id === projectId);
  if (projectId && !project) throw notFound('Project');
  const about = project?.name ?? 'all projects';
  const question = kind === 'progress' ? `Summarize the progress of ${about} from ${from} to ${to}` : `Explain the releases and the speed of work of ${about} from ${from} to ${to}`;
  const key = project?.key;
  await respond(ctx, undefined, question, {
    question, projectId, history: [],
    first: (scope) => (kind === 'delivery'
      ? [{ name: 'delivery_metrics', input: { project: key, from, to } }, { name: 'cycle_time', input: { project: key, from, to } }]
      : [
        ...(project ? [project] : scope.projects.filter((p) => p.status === 'ACTIVE').slice(0, 5)).map((p) => ({ name: 'project_progress', input: { project: p.key } })),
        { name: 'list_tasks', input: { project: key, status: ['DONE'], finishedFrom: from, finishedTo: to } }, { name: 'list_tasks', input: { project: key, due: 'overdue' } },
      ]),
  }, emit, client);
}
