import { useMutation, useQuery, useQueryClient, keepPreviousData, type UseQueryOptions } from '@tanstack/react-query';
import type { AssistantEvent, Problem } from '@devtrack/shared';
import { useToast } from '@/components/ui/toast';

export class ApiError extends Error {
  readonly problem: Problem;
  constructor(problem: Problem) {
    super(problem.title);
    this.problem = problem;
  }
  get code() { return this.problem.code; }
  field(path: string) { return this.problem.errors.find((e) => e.path === path)?.message; }
}

export type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

/** Any answer that is not a success becomes an ApiError. */
async function request(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method, signal, body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'X-Requested-With': 'devtrack', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(offline);
  }
  if (response.ok) return response;
  try {
    throw new ApiError(JSON.parse(await response.text()) as Problem);
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError({ ...offline, status: response.status });
  }
}
export async function api<T>(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const text = await (await request(method, path, body, signal)).text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Reads the answer of the assistant while it is being written: server-sent events with one JSON object each. */
export async function readAnswer(path: string, body: unknown, onEvent: (event: AssistantEvent) => void, signal: AbortSignal): Promise<void> {
  const reader = (await request('POST', path, body, signal)).body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  let complete = false;
  for (;;) {
    const { done, value } = await reader.read().catch((error: unknown) => { throw signal.aborted ? error : new ApiError(offline); });
    if (done) break;
    const events = (rest + value).split('\n\n');
    rest = events.pop()!;
    for (const text of events) {
      const event = JSON.parse(text.slice('data: '.length)) as AssistantEvent;
      if (event.type === 'error') throw new ApiError({ ...offline, status: 200, code: event.code, title: event.title });
      complete ||= event.type === 'done';
      onEvent(event);
    }
  }
  if (!complete) throw new ApiError(offline);
}
const offline: Problem = { type: '', title: 'DevTrack cannot be reached. Check your connection and try again', status: 0, code: 'unreachable', requestId: '', errors: [] };

/** Query strings without empty values. */
export function query(params: Record<string, string | number | null | undefined>): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
}

/** Reads a resource. The path is the cache key, so the same address is loaded once. */
export const useGet = <T>(path: string | null, options: Partial<UseQueryOptions<T, ApiError>> = {}) =>
  useQuery<T, ApiError>({ queryKey: [path], queryFn: ({ signal }) => api<T>('GET', path!, undefined, signal), enabled: path !== null, placeholderData: keepPreviousData, ...options });

/** Changes something, then refreshes whatever is on screen. */
export function useSend<Input, Result = unknown>(send: (input: Input) => Promise<Result>, options: { done?: string; onSuccess?: (result: Result, input: Input) => void; quiet?: boolean } = {}) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation<Result, ApiError, Input>({
    mutationFn: send,
    onSuccess: async (result, input) => {
      if (options.done) toast(options.done);
      options.onSuccess?.(result, input);
      await client.invalidateQueries();
    },
    onError: (error) => {
      if (!options.quiet) toast(error.message, 'error');
      if (error.code === 'version_conflict') void client.invalidateQueries();
    },
  });
}
