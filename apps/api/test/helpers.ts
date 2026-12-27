import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { afterAll } from 'vitest';
import type { z } from 'zod';
import type { AskAssistant, AskSummary, AssistantEvent, AssistantMessage, Conversation, Me, Problem, Project, Role, SprintDetail, Task, Workspace } from '@devtrack/shared';
import { createApp } from '../src/app.ts';
import { db } from '../src/platform/db.ts';
import { connectRedis, redis } from '../src/platform/redis.ts';

await connectRedis();
const server = createServer(createApp()).listen(0);
export const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  redis.disconnect();
  await db.$disconnect();
});

export interface Reply<T> { status: number; body: T; headers: Headers }

/** A browser stand-in: keeps the session cookie and sends the header that the web application sends. */
export class Client {
  cookie = '';
  me!: Me;
  ws = '';
  async send<T = never>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply<T>> {
    const response = await fetch(`${origin}/api/v1${path}`, {
      method, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), 'X-Requested-With': 'devtrack', Cookie: this.cookie, ...headers },
    });
    const set = response.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0]!;
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T, headers: response.headers };
  }
  /** Sends inside this client's workspace and fails loudly on an unexpected status. */
  async ok<T>(method: string, path: string, body?: unknown): Promise<T> {
    const reply = await this.send<T>(method, `/workspaces/${this.ws}${path}`, body);
    if (reply.status >= 300) throw new Error(`${method} ${path}: ${reply.status} ${JSON.stringify(reply.body)}`);
    return reply.body;
  }
  fail(method: string, path: string, body?: unknown) {
    return this.send<Problem>(method, `/workspaces/${this.ws}${path}`, body);
  }
}

export const password = 'correct horse battery';
export async function signUp(name = 'Ana Torres'): Promise<Client> {
  const client = new Client();
  const reply = await client.send<Me>('POST', '/auth/sign-up', { name, email: `${randomUUID()}@example.com`, password });
  if (reply.status !== 201) throw new Error(JSON.stringify(reply.body));
  client.me = reply.body;
  return client;
}

/** An owner with a fresh workspace. */
export async function owner(timeZone = 'UTC'): Promise<Client> {
  const client = await signUp();
  const reply = await client.send<Workspace>('POST', '/workspaces', { name: `Workspace ${randomUUID().slice(0, 8)}`, timeZone });
  client.ws = reply.body.id;
  return client;
}

/** Another person in the same workspace, invited through the real flow. */
export async function join(boss: Client, role: Exclude<Role, 'OWNER'>, name = 'Luis Vega'): Promise<Client> {
  const client = await signUp(name);
  const { link } = await boss.ok<{ link: string }>('POST', '/invitations', { email: client.me.email, role });
  const accepted = await client.send('POST', '/invitations/accept', { token: link.split('#')[1] });
  if (accepted.status !== 200) throw new Error(JSON.stringify(accepted.body));
  client.ws = boss.ws;
  return client;
}

/** Reads the whole answer stream of the assistant. */
export async function ask(c: Client, body: z.input<typeof AskAssistant> | z.input<typeof AskSummary>, path = 'kind' in body ? 'summaries' : 'messages') {
  const response = await fetch(`${origin}/api/v1/workspaces/${c.ws}/assistant/${path}`, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'devtrack', Cookie: c.cookie } });
  const text = await response.text();
  if (!response.headers.get('content-type')!.startsWith('text/event-stream')) throw new Error(`${response.status} ${text}`);
  const stream = text.split('\n\n').filter(Boolean).map((e) => JSON.parse(e.replace(/^data: /, '')) as AssistantEvent);
  const done = stream.find((e) => e.type === 'done');
  return { stream, message: done?.message as AssistantMessage, conversation: done?.conversation as Conversation, answer: done?.message.answer as AssistantMessage['answer'] };
}

let keys = 0;
export const makeProject = (c: Client, extra: object = {}) =>
  c.ok<Project>('POST', '/projects', { key: `P${(keys++).toString(36).toUpperCase()}`, name: 'Website', ...extra });
export const makeTask = (c: Client, projectId: string, extra: object = {}) => c.ok<Task>('POST', '/tasks', { projectId, title: 'A task', ...extra });
export const makeSprint = (c: Client, projectId: string, extra: object = {}) =>
  c.ok<SprintDetail>('POST', '/sprints', { projectId, name: 'Sprint 1', startsOn: '2026-12-21', endsOn: '2027-01-03', ...extra });
export const events = async (c: Client, entityId?: string) =>
  (await db.activityEvent.findMany({ where: { workspaceId: c.ws, entityId }, orderBy: { seq: 'asc' } }));
