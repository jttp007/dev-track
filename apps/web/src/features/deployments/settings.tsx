import { Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { CreateEnvironment, CreateIngestionToken, type EnvironmentList, type IngestionToken, type IngestionTokenList, type ProjectList } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button, IconButton } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge, Loaded } from '@/components/ui/display';
import { Input, Select } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { useToast } from '@/components/ui/toast';
import { api, query, useGet, useSend } from '@/lib/api';
import { formatAgo } from '@/lib/format';

export function IntegrationSettings() {
  const { at } = useWorkspace();
  const projects = useGet<ProjectList>(at('/projects'));
  const [chosen, setChosen] = useState('');
  return (
    <Loaded query={projects} empty={(d) => !d.items.length && <p className="text-muted">Create a project first. Deployments belong to a project.</p>}>
      {(d) => {
        const projectId = chosen || d.items[0]!.id;
        return (
          <div className="max-w-4xl space-y-4">
            <div className="max-w-xs"><Select label="Project" value={projectId} onChange={(e) => setChosen(e.target.value)} options={d.items.map((p) => [p.id, p.name] as const)} /></div>
            <div key={projectId} className="grid items-start gap-4 lg:grid-cols-2"><Environments projectId={projectId} /><Tokens projectId={projectId} /></div>
          </div>
        );
      }}
    </Loaded>
  );
}

function Environments({ projectId }: { projectId: string }) {
  const { at } = useWorkspace();
  const list = useGet<EnvironmentList>(at(`/environments${query({ projectId })}`));
  const save = useSend((input: unknown) => api('POST', at('/environments'), input), { quiet: true, done: 'Environment added' });
  const form = useForm(CreateEnvironment, { name: '', kind: 'other' }, (v) => ({ name: v.name, isProduction: v.kind === 'production', projectId }), async (input, set) => { await save.mutateAsync(input); set({ name: '' }); });
  return (
    <Card title="Environments">
      <Loaded query={list} empty={(d) => !d.items.length && <p className="text-muted">None yet. Most projects need one called production.</p>}>
        {(d) => <ul className="space-y-2">{d.items.map((e) => <li key={e.id} className="flex items-center gap-2">{e.name}{e.isProduction && <Badge tone="primary">Production</Badge>}</li>)}</ul>}
      </Loaded>
      <form noValidate onSubmit={form.submit} className="mt-5 space-y-4 border-t border-border pt-4">
        <FormError>{form.message}</FormError>
        <Input label="Name" placeholder="production" {...form.bind('name')} />
        <Select label="Used by customers" options={[['other', 'No, for testing'], ['production', 'Yes, this is production']]} hint="Only production counts in the delivery metrics" {...form.bind('kind')} />
        <Button type="submit" busy={form.busy}>Add environment</Button>
      </form>
    </Card>
  );
}

function Tokens({ projectId }: { projectId: string }) {
  const { at } = useWorkspace();
  const toast = useToast();
  const list = useGet<IngestionTokenList>(at(`/ingestion-tokens${query({ projectId })}`));
  const [created, setCreated] = useState('');
  const [revoking, setRevoking] = useState<IngestionToken | null>(null);
  const save = useSend((input: unknown) => api<{ token: string }>('POST', at('/ingestion-tokens'), input), { quiet: true, done: 'Token created', onSuccess: (r) => setCreated(r.token) });
  const revoke = useSend((t: IngestionToken) => api('DELETE', at(`/ingestion-tokens/${t.id}`)), { done: 'Token revoked', onSuccess: () => setRevoking(null) });
  const form = useForm(CreateIngestionToken, { name: '' }, (v) => ({ ...v, projectId }), async (input, set) => { await save.mutateAsync(input); set({ name: '' }); });
  return (
    <Card title="Tokens">
      <p className="mb-4 text-muted">A pipeline proves with a token that it may report deployments of this project. It can do nothing else.</p>
      <Loaded query={list} empty={(d) => !d.items.length && <p className="text-muted">No tokens yet.</p>}>
        {(d) => (
          <ul className="space-y-1">
            {d.items.map((t) => (
              <li key={t.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{t.name}<span className="ml-2 text-[13px] text-muted">{t.lastUsedAt ? `used ${formatAgo(t.lastUsedAt)}` : 'never used'}</span></span>
                <IconButton icon={Trash2} label={`Revoke ${t.name}`} onClick={() => setRevoking(t)} />
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {created && (
        <div role="status" className="mt-4 rounded-control border border-success/40 bg-success/10 p-3">
          <p className="mb-2">Copy the token now. It is not shown again.</p>
          <div className="flex items-center gap-2"><code className="min-w-0 flex-1 text-[13px] break-all">{created}</code><IconButton icon={Copy} label="Copy token" onClick={() => void navigator.clipboard.writeText(created).then(() => toast('Token copied'))} /></div>
        </div>
      )}
      <form noValidate onSubmit={form.submit} className="mt-5 space-y-4 border-t border-border pt-4">
        <FormError>{form.message}</FormError>
        <Input label="Name" placeholder="GitHub Actions" {...form.bind('name')} />
        <Button type="submit" busy={form.busy}>Create token</Button>
      </form>
      {revoking && <ConfirmDialog title={`Revoke ${revoking.name}?`} action="Revoke token" busy={revoke.isPending} onConfirm={() => revoke.mutate(revoking)} onClose={() => setRevoking(null)}>Pipelines that use it can no longer report deployments. This cannot be undone.</ConfirmDialog>}
    </Card>
  );
}
