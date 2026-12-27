import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { CreateWorkspace, InvitationPreview, labels, SignIn, SignUp, type Me, type Workspace } from '@devtrack/shared';
import type { z } from 'zod';
import { Logo } from '@/app/shell';
import { useMe } from '@/app/session';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingRows } from '@/components/ui/display';
import { Input, Select } from '@/components/ui/field';
import { FormError, useForm } from '@/components/ui/form';
import { api, useSend } from '@/lib/api';
import { useQuery } from '@tanstack/react-query';
import type { ApiError } from '@/lib/api';

function Page({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center px-4 py-10">
      <Logo />
      <h1 className="mt-8 text-2xl">{title}</h1>
      <div className="mt-6">{children}</div>
      {footer && <p className="mt-6 text-muted">{footer}</p>}
    </main>
  );
}
const link = 'font-medium text-primary underline underline-offset-4 hover:text-primary-hover';

/** After signing in, people continue where they were going, such as an invitation. */
function useArrival() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/';
  return { from, arrive: (me: Me) => { client.clear(); client.setQueryData(['/me'], me); void navigate(from, { replace: true }); } };
}

export function SignInPage() {
  const { from, arrive } = useArrival();
  const form = useForm(SignIn, { email: '', password: '' }, (v) => v, async (input) => arrive(await api<Me>('POST', '/auth/sign-in', input)));
  return (
    <Page title="Sign in" footer={<>New here? <Link className={link} to="/sign-up" state={{ from }}>Create an account</Link></>}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <Input label="Email" type="email" autoComplete="username" {...form.bind('email')} />
        <Input label="Password" type="password" autoComplete="current-password" {...form.bind('password')} />
        <Button type="submit" variant="primary" className="w-full" busy={form.busy}>Sign in</Button>
      </form>
    </Page>
  );
}

export function SignUpPage() {
  const { from, arrive } = useArrival();
  const form = useForm(SignUp, { name: '', email: '', password: '' }, (v) => v, async (input) => arrive(await api<Me>('POST', '/auth/sign-up', input)));
  return (
    <Page title="Create your account" footer={<>Already have one? <Link className={link} to="/sign-in" state={{ from }}>Sign in</Link></>}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <Input label="Name" autoComplete="name" {...form.bind('name')} />
        <Input label="Email" type="email" autoComplete="username" {...form.bind('email')} />
        <Input label="Password" type="password" autoComplete="new-password" hint="At least 10 characters" {...form.bind('password')} />
        <Button type="submit" variant="primary" className="w-full" busy={form.busy}>Create account</Button>
      </form>
    </Page>
  );
}

export const timeZones = () => {
  const zones = Intl.supportedValuesOf('timeZone');
  return (zones.includes('UTC') ? zones : ['UTC', ...zones]).map((z) => [z, z.replaceAll('_', ' ')] as const);
};

export function NewWorkspacePage() {
  const navigate = useNavigate();
  const me = useMe().data!;
  const create = useSend((input: z.output<typeof CreateWorkspace>) => api<Workspace>('POST', '/workspaces', input), { quiet: true });
  const client = useQueryClient();
  const form = useForm(CreateWorkspace, { name: '', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }, (v) => v, async (input) => {
    const workspace = await create.mutateAsync(input);
    await client.refetchQueries({ queryKey: ['/me'] });
    void navigate(`/w/${workspace.slug}`);
  });
  return (
    <Page title="Create a workspace" footer={me.workspaces.length ? <Link className={link} to="/">Back to your workspace</Link> : 'Joining a team that already uses DevTrack? Ask an admin there for an invitation link.'}>
      <form noValidate onSubmit={form.submit} className="space-y-4">
        <FormError>{form.message}</FormError>
        <Input label="Workspace name" placeholder="Your company or team" {...form.bind('name')} />
        <Select label="Time zone" hint="Decides when a day ends and a task becomes overdue" options={timeZones()} {...form.bind('timeZone')} />
        <Button type="submit" variant="primary" className="w-full" busy={form.busy}>Create workspace</Button>
      </form>
    </Page>
  );
}

/** The token is in the part after #, which browsers never send to a server or write to its logs. */
export function AcceptInvitePage() {
  const location = useLocation();
  const token = location.hash.slice(1);
  const me = useMe();
  const client = useQueryClient();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const preview = useQuery<z.output<typeof InvitationPreview>, ApiError>({ queryKey: ['invitation', token], queryFn: () => api('POST', '/invitations/preview', { token }), retry: false, staleTime: Infinity });
  const accept = useSend(() => api<Workspace>('POST', '/invitations/accept', { token }), { quiet: true });
  if (!token) return <Navigate to="/" replace />;
  if (preview.error) return <Page title="Invitation"><ErrorState error={preview.error} /></Page>;
  if (!preview.data || (me.isPending && !me.error)) return <LoadingRows />;
  const { workspaceName, email, role } = preview.data;
  const here = { from: `/invite#${token}` };
  const join = async () => {
    setError('');
    try {
      const workspace = await accept.mutateAsync(undefined);
      await client.refetchQueries({ queryKey: ['/me'] });
      void navigate(`/w/${workspace.slug}`);
    } catch (e) {
      setError((e as ApiError).message);
    }
  };
  return (
    <Page title={`Join ${workspaceName}`}>
      <p className="text-muted">You are invited as {labels.role[role].toLowerCase()}, with the address {email}.</p>
      <div className="mt-6 space-y-4">
        <FormError>{error}</FormError>
        {me.data
          ? <><Button variant="primary" className="w-full" busy={accept.isPending} onClick={() => void join()}>Join workspace</Button><p className="text-muted">Signed in as {me.data.email}.</p></>
          : <p>To continue, <Link className={link} to="/sign-in" state={here}>sign in</Link> or <Link className={link} to="/sign-up" state={here}>create an account</Link> with that address.</p>}
      </div>
    </Page>
  );
}
