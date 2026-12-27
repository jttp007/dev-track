import { Activity, ChartSpline, ChevronsUpDown, History, Lightbulb, LayoutDashboard, FolderKanban, ListChecks, LogOut, Menu as MenuIcon, MessageCircleQuestion, Plus, Rocket, Settings, Timer, User, Users, type LucideIcon } from 'lucide-react';
import { lazy, Suspense, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import type { Role } from '@devtrack/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Avatar, LoadingRows } from '@/components/ui/display';
import { IconButton } from '@/components/ui/button';
import { Dialog, Menu } from '@/components/ui/overlay';
import { NotificationBell } from '@/features/notifications/bell';
import { SearchBox } from '@/features/search/search-box';
import { api } from '@/lib/api';
import { useWorkspace, WorkspaceProvider } from './session';

const AssistantPanel = lazy(async () => ({ default: (await import('@/features/assistant/panel')).AssistantPanel }));

interface NavItem { path: string; label: string; icon: LucideIcon; role?: Role }
/** A page is listed here only when its feature works. */
export const navigation: NavItem[] = [
  { path: '', label: 'Overview', icon: LayoutDashboard },
  { path: '/projects', label: 'Projects', icon: FolderKanban },
  { path: '/tasks', label: 'Tasks', icon: ListChecks },
  { path: '/sprints', label: 'Sprints', icon: Timer },
  { path: '/teams', label: 'Teams', icon: Users },
  { path: '/deployments', label: 'Deployments', icon: Rocket },
  { path: '/insights', label: 'Insights', icon: Lightbulb },
  { path: '/analytics', label: 'Analytics', icon: ChartSpline },
  { path: '/assistant', label: 'Assistant', icon: MessageCircleQuestion },
  { path: '/activity', label: 'Activity', icon: History },
  { path: '/infrastructure', label: 'Infrastructure', icon: Activity, role: 'ADMIN' },
];

export function Logo({ compact }: { compact?: boolean }) {
  return <span className="flex items-center gap-2.5 text-lg font-semibold"><img src="/favicon.svg" alt={compact ? 'DevTrack' : ''} className="size-7" />{!compact && 'DevTrack'}</span>;
}

/** `rail`: icons only between 768 and 1279 px, with the label as a tooltip and as the accessible name. */
function Navigation({ rail }: { rail?: boolean }) {
  const { to, can } = useWorkspace();
  const item = ({ path, label, icon: Icon }: NavItem) => (
    <li key={path}>
      <NavLink to={to(path)} end={path === ''} title={label}
        className={({ isActive }) => `relative flex h-10 items-center gap-3 rounded-control px-3 font-medium transition-colors duration-150 ${isActive ? 'bg-raised text-text before:absolute before:inset-y-2.5 before:left-0 before:w-0.5 before:rounded-full before:bg-primary' : 'text-muted hover:bg-raised/60 hover:text-text'} ${rail ? 'max-xl:justify-center max-xl:px-0' : ''}`}>
        <Icon className="size-[18px] shrink-0" aria-hidden />
        <span className={rail ? 'max-xl:sr-only' : ''}>{label}</span>
      </NavLink>
    </li>
  );
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col justify-between gap-6 overflow-y-auto p-3">
      <ul className="space-y-1">{navigation.filter((n) => !n.role || can(n.role)).map(item)}</ul>
      <ul>{item({ path: '/settings', label: 'Settings', icon: Settings })}</ul>
    </nav>
  );
}

function WorkspaceSwitcher({ rail }: { rail?: boolean }) {
  const { workspace, me } = useWorkspace();
  const navigate = useNavigate();
  return (
    <div className="px-3 pt-1">
      <Menu label={`Workspace: ${workspace.name}. Switch workspace`} className={`flex h-10 w-full items-center gap-2.5 rounded-control border border-border px-2.5 text-left hover:bg-raised ${rail ? 'max-xl:justify-center max-xl:px-0' : ''}`}
        items={[
          ...me.workspaces.map((w) => ({ label: w.name, checked: w.id === workspace.id, onSelect: () => void navigate(`/w/${w.slug}`) })),
          { label: 'Create a workspace', icon: Plus, onSelect: () => void navigate('/new-workspace') },
        ]}>
        <span className="flex size-6 shrink-0 items-center justify-center rounded bg-primary text-xs font-bold text-on-primary" aria-hidden>{workspace.name[0]!.toUpperCase()}</span>
        <span className={`min-w-0 flex-1 truncate font-medium ${rail ? 'max-xl:hidden' : ''}`}>{workspace.name}</span>
        <ChevronsUpDown className={`size-4 shrink-0 text-muted ${rail ? 'max-xl:hidden' : ''}`} aria-hidden />
      </Menu>
    </div>
  );
}

function AccountMenu() {
  const { me, to } = useWorkspace();
  const navigate = useNavigate();
  const client = useQueryClient();
  const signOut = async () => {
    await api('POST', '/auth/sign-out');
    client.clear();
    void navigate('/sign-in');
  };
  return (
    <Menu label={`Account: ${me.name}`} className="rounded-full" items={[
      { label: 'Your profile', icon: User, onSelect: () => void navigate(to('/settings')) },
      { label: 'Sign out', icon: LogOut, onSelect: () => void signOut() },
    ]}><Avatar name={me.name} size={34} /></Menu>
  );
}

function Shell() {
  const { workspace, to } = useWorkspace();
  const [assistantOn, setAssistantOn] = useState(false);
  // Open only on the page where it was opened, so following a link closes it.
  const { pathname } = useLocation();
  const [drawerOn, setDrawerOn] = useState<string | null>(null);
  return (
    <div className="flex min-h-dvh">
      <a href="#main" className="sr-only z-50 rounded-control bg-primary px-3 py-2 text-on-primary focus:not-sr-only focus:fixed focus:top-3 focus:left-3">Skip to content</a>
      <aside className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col bg-sidebar md:flex xl:w-60">
        <div className="flex h-16 items-center px-[18px]"><span className="xl:hidden"><Logo compact /></span><span className="max-xl:hidden"><Logo /></span></div>
        <WorkspaceSwitcher rail />
        <Navigation rail />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-border bg-background/95 px-4 md:gap-4 md:px-6">
          <IconButton icon={MenuIcon} label="Open navigation" className="md:hidden" onClick={() => setDrawerOn(pathname)} />
          <SearchBox />
          <div className="ml-auto flex items-center gap-1.5 md:gap-3">
            {pathname !== to('/assistant') && <IconButton icon={MessageCircleQuestion} label="Ask the assistant" aria-expanded={assistantOn} onClick={() => setAssistantOn(!assistantOn)} />}
            <NotificationBell /><AccountMenu /></div>
        </header>
        {workspace.isDemo && <p className="border-b border-warning/30 bg-warning/10 px-4 py-1.5 text-[13px] text-warning md:px-6">Demonstration data. People, projects and results in this workspace are invented.</p>}
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1440px] min-w-0 flex-1 p-4 outline-none md:p-6">
          <Suspense fallback={<LoadingRows />}><Outlet /></Suspense>
        </main>
      </div>
      {assistantOn && pathname !== to('/assistant') && <Suspense fallback={null}><AssistantPanel key={workspace.id} onClose={() => setAssistantOn(false)} /></Suspense>}
      {drawerOn === pathname && (
        <Dialog title="Navigation" side="left" onClose={() => setDrawerOn(null)}>
          <div className="-m-5 flex flex-col"><WorkspaceSwitcher /><Navigation /></div>
        </Dialog>
      )}
    </div>
  );
}

export const WorkspaceShell = () => <WorkspaceProvider><Shell /></WorkspaceProvider>;
