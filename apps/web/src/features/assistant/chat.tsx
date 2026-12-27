import { useQueryClient } from '@tanstack/react-query';
import { SendHorizontal, Square } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { ConversationDetail } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { IconButton } from '@/components/ui/button';
import { LoadingRows } from '@/components/ui/display';
import { Textarea } from '@/components/ui/field';
import { useGet } from '@/lib/api';
import { AnswerView, LiveAnswer, useAnswer } from './answer';

const examples = ['What is overdue?', 'How are our sprints going?', 'What is waiting the longest?', 'How did our releases go in the last 4 weeks?'];
const Question = ({ children }: { children: ReactNode }) => <h2 className="mb-3 w-fit max-w-full rounded-card bg-raised px-3.5 py-2 text-sm font-medium break-words">{children}</h2>;

/** One conversation. The page and the panel use the same one. */
export function Chat({ id, onId, projectId }: { id: string | null; onId: (id: string) => void; projectId?: string }) {
  const { at } = useWorkspace();
  const client = useQueryClient();
  const path = (of: string) => at(`/assistant/conversations/${of}`);
  // Another conversation must not show the messages of the one before while it loads.
  const saved = useGet<ConversationDetail>(id && path(id), { placeholderData: undefined });
  const [text, setText] = useState('');
  const { live, run, stop } = useAnswer(({ conversation, message }) => {
    client.setQueryData<ConversationDetail>([path(conversation.id)], (old) => ({ ...conversation, messages: [...(old?.messages ?? []), message] }));
    onId(conversation.id);
  });
  const messages = id ? saved.data?.messages ?? [] : [];
  const end = useRef<HTMLDivElement>(null);
  const count = messages.length + (live ? 1 : 0) + (live?.statements.length ?? 0);
  useEffect(() => { if (count) end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);

  const ask = (question: string) => {
    if (question.trim().length < 3 || live?.busy) return;
    setText('');
    void run('messages', { question: question.trim(), conversationId: id ?? undefined, projectId }, question.trim());
  };
  const submit = (e: FormEvent) => { e.preventDefault(); ask(text); };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="log" aria-label="Conversation" className="flex-1 space-y-7 pb-5">
        {!messages.length && !live && (id && saved.isPending ? <LoadingRows /> : id && saved.error ? <p className="text-muted">This conversation does not exist any more.</p> : (
          <div>
            <p className="mb-4 max-w-prose text-muted">Ask about tasks, sprints, releases and what people wrote. Every fact links to the record it comes from.</p>
            <ul className="space-y-1.5">{examples.map((q) => <li key={q}><button type="button" className="text-left text-primary hover:underline" onClick={() => ask(q)}>{q}</button></li>)}</ul>
          </div>
        ))}
        {messages.map((m) => <article key={m.id}><Question>{m.question}</Question><AnswerView {...m.answer} provider={m.provider} /></article>)}
        {live && <article><Question>{live.question}</Question><LiveAnswer live={live} /></article>}
        <div ref={end} />
      </div>
      <form onSubmit={submit} className="sticky bottom-0 flex items-end gap-2 bg-card pt-2 pb-1">
        <div className="min-w-0 flex-1">
          <Textarea label="Your question" hideLabel placeholder="Ask about your projects" rows={2} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }} />
        </div>
        {live?.busy ? <IconButton icon={Square} label="Stop" onClick={stop} /> : <IconButton icon={SendHorizontal} label="Ask" type="submit" />}
      </form>
    </div>
  );
}
