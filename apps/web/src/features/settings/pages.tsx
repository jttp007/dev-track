import { Copy, Trash2, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { Outlet, useNavigate } from 'react-router';
import { ChangePassword, CreateInvitation, labels, UpdateMe, UpdateWorkspace, type Invitation, type Member, type Role } from '@devtrack/shared';
import type { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { Button, IconButton } from '@/components/ui/button';
import { Card, PageHeader } from '@/components/ui/card';
import { Loaded, PersonName } from '@/components/ui/display';
import { Input, optionsOf, Select } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { ConfirmDialog } from '@/components/ui/overlay';
import { DataTable } from '@/components/ui/table';
import { TabLinks } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/toast';
import { timeZones } from '@/features/auth/pages';
import { api, useGet, useSend } from '@/lib/api';
import { formatDateTime } from '@/lib/format';

export function SettingsLayout() {
  const { to, can } = useWorkspace();
  const base = to('/settings');
  return <><PageHeader title="Settings" /><TabLinks label="Settings" tabs={[{ to: base, label: 'Your profile', end: true }, { to: `${base}/workspace`, label: 'Workspace' }, { to: `${base}/members`, label: 'Members' }, { to: `${base}/assistant`, label: 'Assistant' }, ...(can('ADMIN') ? [{ to: `${base}/integrations`, label: 'Deployments' }] : [])]} /><Outlet /></>;
}

export function ProfileSettings() {
  const { me } = useWorkspace();
  const save = useSend((input: z.output<typeof UpdateMe>) => api('PATCH', '/me', input), { quiet: true, done: 'Profile saved' });
  const profile = useForm(UpdateMe, { name: me.name }, (v) => v, (input) => save.mutateAsync(input));
  const change = useSend((input: z.output<typeof ChangePassword>) => api('POST', '/me/password', input), { quiet: true, done: 'Password changed. Other devices are signed out' });
  const password = useForm(ChangePassword, { currentPassword: '', newPassword: '' }, (v) => v, async (input, set) => { await change.mutateAsync(input); set({ currentPassword: '', newPassword: '' }); });
  return (
    <div className="grid max-w-4xl items-start gap-4 lg:grid-cols-2">
      <Card title="Profile">
        <form noValidate onSubmit={profile.submit} className="space-y-4">
          <FormError>{profile.message}</FormError>
          <Input label="Name" autoComplete="name" {...profile.bind('name')} />
          <Input label="Email" value={me.email} readOnly disabled hint="The email cannot be changed in this version" />
          <Button type="submit" variant="primary" busy={profile.busy}>Save profile</Button>
        </form>
      </Card>
      <Card title="Password">
        <form noValidate onSubmit={password.submit} className="space-y-4">
          <FormError>{password.message}</FormError>
          <input type="hidden" autoComplete="username" value={me.email} readOnly />
          <Input label="Current password" type="password" autoComplete="current-password" {...password.bind('currentPassword')} />
          <Input label="New password" type="password" autoComplete="new-password" hint="At least 10 characters. Other devices are signed out" {...password.bind('newPassword')} />
          <Button type="submit" variant="primary" busy={password.busy}>Change password</Button>
        </form>
      </Card>
    </div>
  );
}

export function WorkspaceSettings() {
  const { workspace, at, can } = useWorkspace();
  const owner = can('OWNER');
  const save = useSend((input: z.output<typeof UpdateWorkspace>) => api('PATCH', at(''), input), { quiet: true, done: 'Workspace saved' });
  const form = useForm(UpdateWorkspace, { name: workspace.name, timeZone: workspace.timeZone }, (v) => v, (input) => save.mutateAsync(input));
  return (
    <Card title="Workspace" className="max-w-xl">
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <Input label="Name" disabled={!owner} {...form.bind('name')} />
        <Select label="Time zone" disabled={!owner} hint="Decides when a day ends, when a task becomes overdue and where weeks begin" options={timeZones()} {...form.bind('timeZone')} />
        {owner ? <Button type="submit" variant="primary" busy={form.busy}>Save workspace</Button> : <p className="text-muted">Only an owner can change these.</p>}
      </form>
    </Card>
  );
}

const roleNotes: Record<Role, string> = {
  OWNER: 'Everything, including roles and workspace settings', ADMIN: 'Manages projects, teams and invitations', MEMBER: 'Works on tasks, sprints and milestones', VIEWER: 'Reads everything, changes nothing',
};

export function MemberSettings() {
  const { at, me, can } = useWorkspace();
  const navigate = useNavigate();
  const [removing, setRemoving] = useState<Member | null>(null);
  const members = useGet<{ items: Member[] }>(at('/members'));
  const setRole = useSend((v: { id: string; role: Role }) => api('PATCH', at(`/members/${v.id}`), { role: v.role }), { done: 'Role changed' });
  const remove = useSend((m: Member) => api('DELETE', at(`/members/${m.id}`)), { onSuccess: (_, m) => { setRemoving(null); if (m.id === me.id) void navigate('/'); } });
  return (
    <div className="space-y-4">
      {can('ADMIN') && <Invitations />}
      <Card title="Members" flush>
        <Loaded query={members}>
          {(d) => <DataTable caption="Members" rows={d.items} rowKey={(m) => m.id} columns={[
            { header: 'Name', className: 'w-full min-w-28', cell: (m) => <PersonName person={m} /> },
            { header: 'Email', hideBelow: 'md', cell: (m) => m.email },
            { header: 'Role', className: 'min-w-28', cell: (m) => (can('OWNER') ? <Select label={`Role of ${m.name}`} hideLabel value={m.role} disabled={setRole.isPending} onChange={(e) => setRole.mutate({ id: m.id, role: e.target.value as Role })} options={optionsOf(labels.role)} /> : labels.role[m.role]) },
            { header: 'Joined', hideBelow: 'lg', cell: (m) => <span className="whitespace-nowrap">{formatDateTime(m.joinedAt)}</span> },
            { header: 'Change', cell: (m) => (m.id === me.id ? <Button size="sm" onClick={() => setRemoving(m)}>Leave</Button> : can('ADMIN') && (can('OWNER') || m.role !== 'OWNER') ? <IconButton icon={UserMinus} label={`Remove ${m.name}`} onClick={() => setRemoving(m)} /> : null) },
          ]} />}
        </Loaded>
      </Card>
      <Card title="What each role can do"><dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">{optionsOf(labels.role).map(([role, label]) => <div key={role} className="contents"><dt className="font-medium">{label}</dt><dd className="text-muted">{roleNotes[role]}</dd></div>)}</dl></Card>
      {removing && (
        <ConfirmDialog title={removing.id === me.id ? 'Leave this workspace?' : `Remove ${removing.name}?`} action={removing.id === me.id ? 'Leave workspace' : 'Remove member'} busy={remove.isPending} onConfirm={() => remove.mutate(removing)} onClose={() => setRemoving(null)}>
          Access ends at once. Tasks and comments keep the name, so assign open work to someone else.
        </ConfirmDialog>
      )}
    </div>
  );
}

function Invitations() {
  const { at, can } = useWorkspace();
  const toast = useToast();
  const [link, setLink] = useState<{ email: string; link: string } | null>(null);
  const invitations = useGet<{ items: Invitation[] }>(at('/invitations'));
  const invite = useSend((input: z.output<typeof CreateInvitation>) => api<Invitation & { link: string }>('POST', at('/invitations'), input), { quiet: true, onSuccess: setLink });
  const withdraw = useSend((id: string) => api('DELETE', at(`/invitations/${id}`)), { done: 'Invitation withdrawn' });
  const form = useForm(CreateInvitation, { email: '', role: 'MEMBER' }, (v) => v, async (input, set) => { await invite.mutateAsync(input); set({ email: '' }); });
  const roles = optionsOf(labels.role).filter(([r]) => r !== 'OWNER' && (r !== 'ADMIN' || can('OWNER')));
  return (
    <Card title="Invite someone">
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <div className="grid items-start gap-3 sm:grid-cols-[minmax(0,1fr)_160px_auto]">
          <Input label="Email" type="email" {...form.bind('email')} />
          <Select label="Role" options={roles} {...form.bind('role')} />
          <Button type="submit" variant="primary" className="sm:mt-[27px]" busy={form.busy}>Create invitation</Button>
        </div>
      </form>
      {link && (
        <div className="mt-4 rounded-control border border-border bg-background p-3">
          <p className="text-muted">Send this link to {link.email}. It is shown only now, works once, and only for that address.</p>
          <div className="mt-2 flex gap-2"><Input label="Invitation link" hideLabel readOnly value={link.link} onFocus={(e) => e.target.select()} className="min-w-0" /><Button icon={Copy} onClick={() => void navigator.clipboard.writeText(link.link).then(() => toast('Link copied'))}>Copy</Button></div>
        </div>
      )}
      {!!invitations.data?.items.length && (
        <div className="-mx-5 mt-4"><DataTable caption="Open invitations" rows={invitations.data.items} rowKey={(i) => i.id} columns={[
          { header: 'Waiting for', className: 'w-full', cell: (i) => i.email }, { header: 'Role', cell: (i) => labels.role[i.role] },
          { header: 'Expires', hideBelow: 'md', cell: (i) => <span className="whitespace-nowrap">{formatDateTime(i.expiresAt)}</span> },
          { header: 'Change', cell: (i) => <IconButton icon={Trash2} label={`Withdraw the invitation for ${i.email}`} onClick={() => withdraw.mutate(i.id)} /> },
        ]} /></div>
      )}
    </Card>
  );
}
