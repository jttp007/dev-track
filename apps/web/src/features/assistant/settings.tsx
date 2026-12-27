import { useState } from 'react';
import { UpdateAssistantSettings, type AssistantSettings } from '@devtrack/shared';
import type { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Loaded, ProgressBar } from '@/components/ui/display';
import { Input } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { api, useGet, useSend } from '@/lib/api';
import { formatNumber } from '@/lib/format';

export function AssistantSettingsPage() {
  const { at } = useWorkspace();
  const settings = useGet<AssistantSettings>(at('/assistant/settings'));
  return <Loaded query={settings}>{(s) => <div className="grid max-w-4xl items-start gap-4 lg:grid-cols-2"><Provider s={s} /><Limit key={s.dailyTokenLimit} s={s} /></div>}</Loaded>;
}

const useSave = (done: string) => { const { at } = useWorkspace(); return useSend((input: z.output<typeof UpdateAssistantSettings>) => api('PATCH', at('/assistant/settings'), input), { done }); };

function Provider({ s }: { s: AssistantSettings }) {
  const { can } = useWorkspace();
  const [asking, setAsking] = useState(false);
  const save = useSave('Assistant settings saved');
  const model = s.outsideProvider;
  return (
    <Card title="Who answers">
      <div className="space-y-3">
        <p><strong className="font-medium">{s.provider}</strong></p>
        <p className="text-muted">{s.outsideAllowed && model
          ? 'A language model of Anthropic. Questions, and the records needed to answer them, are sent to Anthropic.'
          : 'Fixed rules inside DevTrack, not a language model. They know common questions about progress, sprints, tasks and releases, and search for everything else. Nothing leaves this installation.'}</p>
        {!model ? <p className="text-muted">This installation has no outside provider. Its operator can add one.</p>
          : !can('OWNER') ? <p className="text-muted">Only an owner can change this.</p>
            : s.outsideAllowed ? <Button busy={save.isPending} onClick={() => save.mutate({ outsideAllowed: false })}>Stop sending data to Anthropic</Button>
              : <Button onClick={() => setAsking(true)}>Use {model}</Button>}
      </div>
      {asking && (
        <ConfirmDialog title={`Send data to Anthropic for ${model}?`} action="Allow it" busy={save.isPending} onClose={() => setAsking(false)} onConfirm={() => save.mutate({ outsideAllowed: true }, { onSuccess: () => setAsking(false) })}>
          <ul className="list-disc space-y-2 pl-5">
            <li>For every question, DevTrack sends the question, names of members and projects, and the tasks, comments and numbers that it found.</li>
            <li>Anthropic keeps this data for 30 days, because this model requires it.</li>
            <li>If a safety filter declines a question, another model of Anthropic may answer it.</li>
            <li>The operator of this installation pays for the use. Your daily limit applies.</li>
          </ul>
        </ConfirmDialog>
      )}
    </Card>
  );
}

function Limit({ s }: { s: AssistantSettings }) {
  const { can } = useWorkspace();
  const save = useSave('Daily limit saved');
  const form = useForm(UpdateAssistantSettings, { dailyTokenLimit: String(s.dailyTokenLimit) }, (v) => ({ dailyTokenLimit: Number(v.dailyTokenLimit || NaN) }), (input) => save.mutateAsync(input));
  return (
    <Card title="Daily limit">
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <div>
          <p className="mb-2">{formatNumber(s.tokensToday)} of {formatNumber(s.dailyTokenLimit)} tokens used today</p>
          <ProgressBar label="Tokens used today" done={Math.min(s.tokensToday, s.dailyTokenLimit)} total={s.dailyTokenLimit} />
        </div>
        <FormError>{form.message}</FormError>
        <Input label="Tokens per day" type="number" min={0} step={1000} disabled={!can('OWNER')} hint="About four letters each, in questions, records and answers. The day ends at 00:00 UTC. The built-in rules use none" {...form.bind('dailyTokenLimit')} />
        {can('OWNER') && <Button type="submit" variant="primary" busy={form.busy}>Save limit</Button>}
      </form>
    </Card>
  );
}
