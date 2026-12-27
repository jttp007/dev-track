import type { Source } from './sources.ts';

export interface ToolCall { id: string; name: string; input: unknown }
/** Sources with the numbers under which an answer may cite them, and an explanation when there is nothing to show. */
export interface ToolResult { call: ToolCall; sources: { n: number; source: Source }[]; note: string | null }
export interface Step { results: ToolResult[]; /** The provider's own record of its turn, given back to it unchanged. */ raw?: unknown }

export interface ChatRequest {
  question: string;
  today: string;
  projects: { key: string; name: string }[];
  people: string[];
  /** Key of the project on screen. */
  current: string | null;
  /** Earlier questions of this conversation, with the project that was on screen then. */
  history: { question: string; answer: string; project: string | null }[];
  steps: Step[];
  /** No more tools: answer with what is there. */
  last: boolean;
}
export interface ChatReply { calls: ToolCall[]; tokensIn: number; tokensOut: number; raw?: unknown }

/** Answers a question in steps: it either asks for tools or writes lines (see check.ts). */
export interface ChatProvider {
  name: string;
  respond(request: ChatRequest, onLine: (line: string) => void, signal: AbortSignal): Promise<ChatReply>;
}
export const estimateTokens = (value: unknown) => Math.ceil((typeof value === 'string' ? value : JSON.stringify(value)).length / 4);
