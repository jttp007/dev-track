import { Archive, Pencil, Plus, UserMinus, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { CreateTeam, UpdateTeam, type Team, type TeamDetail } from '@devtrack/shared';
import type { z } from 'zod';
import { useWorkspace } from '@/app/session';
import { Button, IconButton } from '@/components/ui/button';
import { Card, PageHeader } from '@/components/ui/card';
import { Avatar, Badge, EmptyState, Loaded, PersonName } from '@/components/ui/display';
import { Input, Select, Textarea } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { ConfirmDialog, Dialog } from '@/components/ui/overlay';
import { DataTable } from '@/components/ui/table';
import { memberOptions, useMembers } from '@/features/people';
import { ProjectStatusBadge } from '@/features/projects/pages';
import { api, query, useGet, useSend } from '@/lib/api';
import { formatDay, plural } from '@/lib/format';

export function TeamsPage() {
  const { at, to, can } = useWorkspace();
  const [creating, setCreating] = useState(false);
  const teams = useGet<{ items: Team[] }>(at('/teams'));
  return (
    <>
      <PageHeader title="Teams" description="Who works together, and on what." actions={can('ADMIN') && <Button variant="primary" icon={Plus} onClick={() => setCreating(true)}>New team</Button>} />
      <Loaded query={teams} empty={(d) => !d.items.length && <Card><EmptyState icon={Users} title="No teams yet">A team groups people and the projects they own.</EmptyState></Card>}>
        {(d) => (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {d.items.map((t) => (
              <li key={t.id} className="flex flex-col rounded-card bg-card p-5">
                <h2 className="text-base"><Link to={to(`/teams/${t.id}`)} className="hover:text-primary hover:underline">{t.name}</Link></h2>
                <p className="mt-1 flex-1 text-muted">{t.description}</p>
                <div className="mt-4 flex items-center justify-between gap-3 text-[13px] text-muted">
                  <span className="flex gap-1" aria-label={t.members.map((m) => m.name).join(', ')} role="img">{t.members.slice(0, 6).map((m) => <Avatar key={m.id} name={m.name} size={28} />)}</span>
                  <span>{plural(t.projectCount, 'project')}, {plural(t.openTaskCount, 'open task')}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {creating && <TeamDialog onClose={() => setCreating(false)} />}
    </>
  );
}

function TeamDialog({ team, onClose }: { team?: Team; onClose: () => void }) {
  const { at } = useWorkspace();
  const save = useSend((input: unknown) => (team ? api('PATCH', at(`/teams/${team.id}`), input) : api('POST', at('/teams'), input)), { quiet: true, done: 'Team saved', onSuccess: onClose });
  const form = useForm<z.ZodType, Record<string, string>>(team ? UpdateTeam : CreateTeam, { name: team?.name ?? '', description: team?.description ?? '' }, (v) => (team ? { ...v, version: team.version } : v), (input) => save.mutateAsync(input));
  return (
    <Dialog title={team ? 'Edit team' : 'New team'} onClose={onClose}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <Input label="Name" autoFocus {...form.bind('name')} />
        <Textarea label="Description" rows={3} {...form.bind('description')} />
        <div className="flex justify-end gap-2 pt-1"><Button onClick={onClose}>Cancel</Button><Button type="submit" variant="primary" busy={form.busy}>Save team</Button></div>
      </form>
    </Dialog>
  );
}

export function TeamPage() {
  const { id } = useParams();
  const { at } = useWorkspace();
  const team = useGet<TeamDetail>(at(`/teams/${id}`), { placeholderData: undefined });
  return <Loaded query={team}>{(t) => <TeamView team={t} />}</Loaded>;
}

function TeamView({ team }: { team: TeamDetail }) {
  const { at, to, can } = useWorkspace();
  const navigate = useNavigate();
  const members = useMembers();
  const editable = can('ADMIN') && !team.archivedAt;
  const [open, setOpen] = useState<'edit' | 'archive' | null>(null);
  const add = useSend((userId: string) => api('POST', at(`/teams/${team.id}/members`), { userId }));
  const remove = useSend((userId: string) => api('DELETE', at(`/teams/${team.id}/members/${userId}`)));
  const archive = useSend(() => api('DELETE', at(`/teams/${team.id}`)), { done: 'Team archived', onSuccess: () => void navigate(to('/teams')) });
  const others = members.filter((m) => !team.members.some((t) => t.id === m.id));
  const load = new Map(team.workload.map((w) => [w.person.id, w]));
  const people = [...team.members, ...team.workload.map((w) => w.person).filter((p) => !team.members.some((m) => m.id === p.id))];
  return (
    <>
      <PageHeader title={<span className="flex items-center gap-3">{team.name}{team.archivedAt && <Badge>Archived</Badge>}</span>} description={team.description}
        actions={editable && <><Button icon={Pencil} onClick={() => setOpen('edit')}>Edit team</Button><Button icon={Archive} onClick={() => setOpen('archive')}>Archive</Button></>} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="People and their open work" flush action={editable && others.length > 0 && (
          <Select label="Add a member" hideLabel className="!w-auto" value="" disabled={add.isPending} onChange={(e) => e.target.value && add.mutate(e.target.value)} options={[['', 'Add a member'], ...memberOptions(others)]} />
        )}>
          {people.length ? <DataTable caption="Members" rows={people} rowKey={(p) => p.id} columns={[
            { header: 'Name', className: 'w-full', cell: (p) => <PersonName person={p} /> },
            { header: 'Open tasks', numeric: true, cell: (p) => <Link className="hover:text-primary hover:underline" to={to(`/tasks${query({ assigneeId: p.id, status: 'BACKLOG,TODO,IN_PROGRESS,IN_REVIEW' })}`)}>{load.get(p.id)?.open ?? 0}</Link> },
            { header: 'Overdue', numeric: true, cell: (p) => <span className={load.get(p.id)?.overdue ? 'text-danger' : 'text-muted'}>{load.get(p.id)?.overdue ?? 0}</span> },
            ...(editable ? [{ header: 'Change', cell: (p: { id: string; name: string }) => team.members.some((m) => m.id === p.id) && <IconButton icon={UserMinus} label={`Remove ${p.name} from the team`} disabled={remove.isPending} onClick={() => remove.mutate(p.id)} /> }] : []),
          ]} /> : <EmptyState icon={Users} title="Nobody is in this team yet" />}
          <p className="px-5 py-2 text-[13px] text-muted">Counts cover this team’s projects. A name opens that person’s work in all projects.</p>
        </Card>
        <Card title="Projects" flush>
          {team.projects.length ? <DataTable caption="Projects of this team" rows={team.projects} rowKey={(p) => p.id} columns={[
            { header: 'Project', className: 'w-full', cell: (p) => <Link className="font-medium hover:text-primary hover:underline" to={to(`/projects/${p.key}`)}>{p.name}</Link> },
            { header: 'Status', cell: (p) => <ProjectStatusBadge status={p.status} /> },
            { header: 'Target', hideBelow: 'md', cell: (p) => (p.targetDate ? <span className="whitespace-nowrap">{formatDay(p.targetDate)}</span> : <span className="text-muted">None</span>) },
          ]} /> : <EmptyState title="No project belongs to this team">Choose the team when you edit a project.</EmptyState>}
        </Card>
      </div>
      {open === 'edit' && <TeamDialog team={team} onClose={() => setOpen(null)} />}
      {open === 'archive' && <ConfirmDialog title={`Archive ${team.name}?`} action="Archive team" busy={archive.isPending} onConfirm={() => archive.mutate(undefined)} onClose={() => setOpen(null)}>Move its projects to another team first. People and their work are not affected.</ConfirmDialog>}
    </>
  );
}
