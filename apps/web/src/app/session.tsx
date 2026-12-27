import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation, useParams } from 'react-router';
import { hasRole, type Me, type Role, type Workspace } from '@devtrack/shared';
import { ErrorState, LoadingRows } from '@/components/ui/display';
import { useGet } from '@/lib/api';

export const useMe = () => useGet<Me>('/me', { staleTime: 60_000, retry: false });

/** Pages for signed-in people. Everyone else signs in first and then returns to the page they asked for. */
export function RequireSession() {
  const me = useMe();
  const location = useLocation();
  if (me.error?.problem.status === 401) return <Navigate to="/sign-in" replace state={{ from: location.pathname + location.search + location.hash }} />;
  if (me.error && !me.data) return <ErrorState error={me.error} retry={() => void me.refetch()} />;
  if (!me.data) return <LoadingRows />;
  return <Outlet />;
}

interface Current { workspace: Workspace; me: Me; can: (role: Role) => boolean; /** Page address inside the workspace. */ to: (path: string) => string; /** API path inside the workspace. */ at: (path: string) => string }
const Context = createContext<Current | null>(null);
export function useWorkspace(): Current {
  const value = useContext(Context);
  if (!value) throw new Error('useWorkspace needs a workspace page');
  return value;
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const { slug } = useParams();
  const me = useMe().data!;
  const workspace = me.workspaces.find((w) => w.slug === slug);
  const value = useMemo(() => workspace && {
    workspace, me, can: (role: Role) => hasRole(workspace.role, role), to: (path: string) => `/w/${workspace.slug}${path}`, at: (path: string) => `/workspaces/${workspace.id}${path}`,
  }, [workspace, me]);
  if (!value) return <Navigate to="/" replace />;
  return <Context value={value}>{children}</Context>;
}
