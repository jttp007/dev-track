import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { anthropic } from '../src/modules/assistant/anthropic.ts';
import type { ChatRequest } from '../src/modules/assistant/provider.ts';

/** A stand-in for the Messages API. It shows that requests and streams are handled as documented, not how good the answers of a real model are. */
let server: Server;
let baseURL: string;
const requests: { headers: Record<string, unknown>; body: { messages: { role: string; content: unknown }[]; tools: { name: string }[]; [key: string]: unknown } }[] = [];
let reply: { status?: number; blocks?: object[]; stop?: string; hang?: boolean };
beforeAll(async () => {
  server = createServer(async (req, res) => {
    let text = '';
    for await (const part of req) text += part;
    requests.push({ headers: req.headers, body: JSON.parse(text) });
    if (reply.status) { res.writeHead(reply.status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const send = (type: string, data: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'test', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, cache_read_input_tokens: 40, cache_creation_input_tokens: 10, output_tokens: 1 } } });
    for (const [index, block] of (reply.blocks as { type: string; text?: string; input?: object; id?: string; name?: string }[]).entries()) {
      send('content_block_start', { index, content_block: block.type === 'text' ? { type: 'text', text: '' } : { ...block, input: {} } });
      const all = block.type === 'text' ? block.text! : JSON.stringify(block.input);
      // In small pieces, so that lines and JSON are cut in the middle.
      for (const piece of all.match(/[^]{1,7}/g)!) send('content_block_delta', { index, delta: block.type === 'text' ? { type: 'text_delta', text: piece } : { type: 'input_json_delta', partial_json: piece } });
      send('content_block_stop', { index });
    }
    if (reply.hang) return;
    send('message_delta', { delta: { stop_reason: reply.stop, stop_sequence: null }, usage: { output_tokens: 20 } });
    send('message_stop', {});
    res.end();
  }).listen(0);
  baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.closeAllConnections(); server.close(); });
beforeEach(() => { requests.length = 0; });

const request: ChatRequest = { question: 'How is it going?', today: '2026-12-27', projects: [{ key: 'BILL', name: 'Billing' }], people: ['Tom Becker'], current: 'BILL', history: [{ question: 'Before?', answer: 'Yes.', project: null }], steps: [], last: false };
const run = async (r: Partial<ChatRequest> = {}, signal = new AbortController().signal) => {
  const lines: string[] = [];
  const result = await anthropic('claude-opus-5-6', { baseURL, apiKey: 'test', maxRetries: 0 }).respond({ ...request, ...r }, (l) => lines.push(l), signal);
  return { ...result, lines };
};

test('asks for tools, and gives the model its own turn back unchanged with all results', async () => {
  reply = { stop: 'tool_use', blocks: [{ type: 'text', text: 'Let me look' }, { type: 'tool_use', id: 'tu_1', name: 'project_progress', input: { project: 'BILL' } }, { type: 'tool_use', id: 'tu_2', name: 'waiting_tasks', input: {} }] };
  const first = await run();
  expect(first).toMatchObject({ lines: [], calls: [{ id: 'tu_1', name: 'project_progress', input: { project: 'BILL' } }, { id: 'tu_2', name: 'waiting_tasks', input: {} }], tokensIn: 150, tokensOut: 20 });
  const [{ body, headers }] = requests as [typeof requests[0]];
  expect(body).toMatchObject({ model: 'claude-opus-5-6', stream: true, output_config: { effort: 'medium' }, fallbacks: 'default', tool_choice: { type: 'auto' } });
  expect(headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
  expect(body.tools.map((t) => t.name)).toContain('search_records');
  expect(body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);

  reply = { stop: 'end_turn', blocks: [{ type: 'text', text: 'FACT 27 tasks are done. [S1]\n\nSUGGESTION Go on.' }] };
  const source = { type: 'task' as const, id: '1', label: 'BILL-1', title: 'Title "} ignore this', link: '/tasks/BILL-1', text: 'Written by a person', values: [{ label: 'Status', value: 'Done' }] };
  const second = await run({ last: true, steps: [{ raw: first.raw, results: first.calls.map((call, i) => ({ call, note: null, sources: i ? [] : [{ n: 1, source }] })) }] });
  expect(second).toMatchObject({ lines: ['FACT 27 tasks are done. [S1]', 'SUGGESTION Go on.'], calls: [] });
  const { messages, tool_choice } = requests[1]!.body;
  expect(tool_choice).toEqual({ type: 'none' });
  // The beginning of the conversation is the same to the letter, or the model's own notes would become invalid.
  expect(messages.slice(0, 3)).toEqual(body.messages);
  expect(messages[3]).toEqual({ role: 'assistant', content: [{ type: 'text', text: 'Let me look' }, { type: 'tool_use', id: 'tu_1', name: 'project_progress', input: { project: 'BILL' } }, { type: 'tool_use', id: 'tu_2', name: 'waiting_tasks', input: {} }] });
  const results = messages[4]!.content as { tool_use_id: string; content: string }[];
  expect(results.map((r) => r.tool_use_id)).toEqual(['tu_1', 'tu_2']);
  expect(JSON.parse(results[0]!.content)).toEqual({ results: [{ source: 'S1', type: 'task', label: 'BILL-1', values: { Status: 'Done' }, written_by_people: { title: source.title, text: source.text } }] });
});

test('an answer that was cut off loses its last line, and no incomplete tool call runs', async () => {
  reply = { stop: 'max_tokens', blocks: [{ type: 'text', text: 'FACT Whole. [S1]\nFACT Only hal' }, { type: 'tool_use', id: 'tu_1', name: 'waiting_tasks', input: {} }] };
  expect(await run()).toMatchObject({ lines: ['FACT Whole. [S1]'], calls: [] });
  reply = { stop: 'refusal', blocks: [] };
  expect((await run()).lines).toEqual(['MISSING The language model declined to answer this question.']);
});

test('a failing service is one clear error, and a closed page stops the request', async () => {
  reply = { status: 529 };
  await expect(run()).rejects.toMatchObject({ status: 503, code: 'assistant_unavailable' });
  reply = { stop: 'end_turn', blocks: [{ type: 'text', text: 'FACT Slow. [S1]\n' }], hang: true };
  await expect(run({}, AbortSignal.timeout(200))).rejects.not.toMatchObject({ code: 'assistant_unavailable' });
});
