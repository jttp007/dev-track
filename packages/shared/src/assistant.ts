import { z } from 'zod';
import { DateOnly, Id, Timestamp } from './common.ts';
import { inOrder, inOrderMessage } from './delivery.ts';

/** `metric`: calculated by the same query as the page behind its link. All others are records. */
export const SourceType = z.enum(['task', 'comment', 'milestone', 'sprint', 'project', 'deployment', 'event', 'metric']);
export type SourceType = z.infer<typeof SourceType>;
export const AnswerSource = z.strictObject({
  n: z.int(), type: SourceType, id: Id.nullable(), label: z.string(), title: z.string().nullable(),
  /** A page inside the workspace. Made by the server, never by the model. */
  link: z.string(),
  values: z.array(z.strictObject({ label: z.string(), value: z.string() })),
});
export type AnswerSource = z.infer<typeof AnswerSource>;
/** A fact has at least one source that was read for this answer. A suggestion is an opinion of the assistant. */
export const Statement = z.strictObject({ kind: z.enum(['fact', 'suggestion']), text: z.string(), sources: z.array(z.int()) });
export type Statement = z.infer<typeof Statement>;
export const Answer = z.strictObject({
  statements: z.array(Statement), sources: z.array(AnswerSource),
  /** What the records do not say. */
  missing: z.string().nullable(),
  /** Statements that the server removed because their sources did not support them. */
  removed: z.int(),
});
export type Answer = z.infer<typeof Answer>;

export const AssistantMessage = z.strictObject({ id: Id, question: z.string(), answer: Answer, provider: z.string(), createdAt: Timestamp });
export type AssistantMessage = z.infer<typeof AssistantMessage>;
export const Conversation = z.strictObject({ id: Id, title: z.string(), updatedAt: Timestamp });
export type Conversation = z.infer<typeof Conversation>;
export const ConversationList = z.strictObject({ items: z.array(Conversation) });
export type ConversationList = z.infer<typeof ConversationList>;
export const ConversationDetail = Conversation.extend({ messages: z.array(AssistantMessage) });
export type ConversationDetail = z.infer<typeof ConversationDetail>;

export const AskAssistant = z.strictObject({
  question: z.string().trim().min(3, 'Enter a question').max(1000),
  /** Without it, a new conversation begins once there is an answer. */
  conversationId: Id.optional(),
  /** The project that is on screen, for questions that do not name one. */
  projectId: Id.optional(),
});
export const SummaryKind = z.enum(['progress', 'delivery']);
export type SummaryKind = z.infer<typeof SummaryKind>;
export const AskSummary = z.strictObject({ kind: SummaryKind, projectId: Id.optional(), from: DateOnly, to: DateOnly }).refine(inOrder, inOrderMessage);

/** One line of the answer stream. */
export const AssistantEvent = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('progress'), text: z.string() }),
  z.strictObject({ type: z.literal('statement'), statement: Statement, sources: z.array(AnswerSource) }),
  z.strictObject({ type: z.literal('done'), conversation: Conversation, message: AssistantMessage }),
  z.strictObject({ type: z.literal('error'), code: z.string(), title: z.string() }),
]);
export type AssistantEvent = z.infer<typeof AssistantEvent>;

export const AssistantSettings = z.strictObject({
  /** The provider that answers in this workspace now, and the outside one that this installation offers. */
  provider: z.string(), outsideProvider: z.string().nullable(),
  outsideAllowed: z.boolean(), dailyTokenLimit: z.int(), tokensToday: z.int(),
});
export type AssistantSettings = z.infer<typeof AssistantSettings>;
export const UpdateAssistantSettings = z.strictObject({ outsideAllowed: z.boolean().optional(), dailyTokenLimit: z.int().min(0).max(100_000_000).optional() });
