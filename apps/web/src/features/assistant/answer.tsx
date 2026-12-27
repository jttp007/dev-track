import { useQueryClient } from '@tanstack/react-query';
import { CircleHelp, Lightbulb, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Answer, AnswerSource, AskAssistant, AskSummary, AssistantEvent, Statement } from '@devtrack/shared';
import type { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { ApiError, readAnswer } from '@/lib/api';
import { plural } from '@/lib/format';

export type Done = Extract<AssistantEvent, { type: 'done' }>;
export interface Live { question: string; progress: string; statements: Statement[]; sources: AnswerSource[]; busy: boolean; error?: string }

/** Asks and collects the answer while it arrives. Leaving the page stops the work on the server, too. */
export function useAnswer(onDone: (event: Done) => void) {
  const { at } = useWorkspace();
  const client = useQueryClient();
  const [live, setLive] = useState<Live | null>(null);
  const running = useRef<AbortController>(null);
  useEffect(() => () => running.current?.abort(), []);
  const run = async (path: 'messages' | 'summaries', body: z.input<typeof AskAssistant> | z.input<typeof AskSummary>, question: string) => {
    running.current?.abort();
    const mine = running.current = new AbortController();
    setLive({ question, progress: 'Sending the question', statements: [], sources: [], busy: true });
    const change = (next: (live: Live) => Partial<Live>) => setLive((l) => l && { ...l, ...next(l) });
    try {
      await readAnswer(at(`/assistant/${path}`), body, (event) => {
        if (event.type === 'progress') change(() => ({ progress: event.text }));
        if (event.type === 'statement') change((l) => ({ statements: [...l.statements, event.statement], sources: [...l.sources, ...event.sources] }));
        if (event.type === 'done') { setLive(null); onDone(event); }
      }, mine.signal);
      await client.invalidateQueries({ queryKey: [at('/assistant/conversations')] });
    } catch (error) {
      if (running.current !== mine) return;
      if (mine.signal.aborted) return setLive(null);
      if (!(error instanceof ApiError)) throw error;
      change(() => ({ busy: false, error: error.message }));
    }
  };
  return { live, run, stop: () => running.current?.abort(), clear: () => setLive(null) };
}

/** Small numbers after a sentence, as in a book. Each is a link to the record or the page with the number. */
function Cited({ of, all }: { of: Statement; all: AnswerSource[] }) {
  const { to } = useWorkspace();
  return of.sources.map((n) => {
    const at = all.findIndex((s) => s.n === n);
    return at < 0 ? null : <Link key={n} to={to(all[at]!.link)} title={all[at]!.label} aria-label={`Source ${at + 1}: ${all[at]!.label}`} className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded bg-raised px-1 text-xs font-medium text-primary hover:underline">{at + 1}</Link>;
  });
}

/** Recorded facts first, each with its sources. Suggestions look different, because nobody recorded them. */
export function AnswerView({ statements, sources, missing, removed, provider }: Pick<Answer, 'statements' | 'sources'> & Partial<Pick<Answer, 'missing' | 'removed'>> & { provider?: string }) {
  const { to } = useWorkspace();
  const facts = statements.filter((s) => s.kind === 'fact');
  const suggestions = statements.filter((s) => s.kind === 'suggestion');
  const list = (items: Statement[]) => items.map((s) => <li key={s.text}>{s.text}<Cited of={s} all={sources} /></li>);
  return (
    <div className="space-y-4 break-words">
      {facts.length > 0 && <ul aria-label="Recorded facts" className="max-w-prose space-y-2">{list(facts)}</ul>}
      {suggestions.length > 0 && (
        <section className="max-w-prose rounded-control border border-dashed border-border-strong p-3">
          <h3 className="mb-2 flex items-center gap-2 text-[13px] font-medium text-muted"><Lightbulb className="size-4 shrink-0" aria-hidden />Suggested by the assistant, not recorded</h3>
          <ul className="space-y-2">{list(suggestions)}</ul>
        </section>
      )}
      {missing && <p className="flex max-w-prose gap-2 text-muted"><CircleHelp className="mt-0.5 size-4 shrink-0" aria-hidden /><span><span className="sr-only">What is missing: </span>{missing}</span></p>}
      {sources.length > 0 && provider && (
        <section className="text-[13px]">
          <h3 className="mb-1.5 font-medium text-muted">Sources</h3>
          <ol className="space-y-1.5">
            {sources.map((s, i) => (
              <li key={s.n} className="flex gap-2">
                <span className="w-5 shrink-0 text-right text-muted">{i + 1}</span>
                <span className="min-w-0"><Link to={to(s.link)} className="text-primary hover:underline">{s.label}</Link>{s.title && `: ${s.title}`}<span className="block text-muted">{s.values.map((v) => `${v.label}: ${v.value}`).join(', ')}</span></span>
              </li>
            ))}
          </ol>
        </section>
      )}
      {provider && <p className="text-[13px] text-muted">Written by: {provider}.{removed ? ` ${plural(removed, 'statement')} without support in the records ${removed === 1 ? 'was' : 'were'} removed.` : ''}</p>}
    </div>
  );
}

export function LiveAnswer({ live }: { live: Live }) {
  return (
    <>
      {live.statements.length > 0 && <AnswerView statements={live.statements} sources={live.sources} />}
      {live.busy && <p className="flex items-center gap-2 text-muted"><LoaderCircle className="size-4 animate-spin" aria-hidden />{live.progress}</p>}
      {live.error && <p role="alert" className="text-danger">{live.error}</p>}
    </>
  );
}
