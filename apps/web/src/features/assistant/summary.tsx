import { MessageCircleQuestion } from 'lucide-react';
import { useState } from 'react';
import type { SummaryKind } from '@devtrack/shared';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { AnswerView, LiveAnswer, useAnswer, type Done } from './answer';

/** A summary on request, because an outside provider costs money. Give it a `key` with the filters: other filters need another summary. */
export function SummaryCard({ kind, title, projectId, from, to }: { kind: SummaryKind; title: string; projectId?: string; from: string; to: string }) {
  const [done, setDone] = useState<Done | null>(null);
  const { live, run } = useAnswer(setDone);
  const write = <Button size="sm" icon={MessageCircleQuestion} busy={live?.busy} onClick={() => { setDone(null); void run('summaries', { kind, projectId: projectId || undefined, from, to }, title); }}>{done ? 'Summarize again' : 'Summarize'}</Button>;
  return (
    <Card title={title} action={write}>
      <div aria-live="polite">
        {live ? <LiveAnswer live={live} /> : done ? <AnswerView {...done.message.answer} provider={done.message.provider} /> : <p className="text-muted">The assistant can put these numbers into sentences, with a link to the source of each one.</p>}
      </div>
    </Card>
  );
}
