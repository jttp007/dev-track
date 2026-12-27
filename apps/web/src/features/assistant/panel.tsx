import { Plus, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';
import type { ProjectList } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { ButtonLink, IconButton } from '@/components/ui/button';
import { Dialog } from '@/components/ui/overlay';
import { useGet } from '@/lib/api';
import { Chat } from './chat';

/** Beside the page only where the page keeps enough room for its own columns. */
const wide = matchMedia('(min-width: 1536px)');
const watch = (changed: () => void) => { wide.addEventListener('change', changed); return () => wide.removeEventListener('change', changed); };

/** The project that is on screen, for questions that do not name one. */
function useCurrentProject() {
  const { at } = useWorkspace();
  const { pathname, search } = useLocation();
  const projects = useGet<ProjectList>(at('/projects'));
  const key = /\/(?:projects|tasks)\/([A-Z][A-Z0-9]*)/.exec(pathname)?.[1];
  const id = new URLSearchParams(search).get('projectId');
  return projects.data?.items.find((p) => p.key === key || p.id === id);
}

export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const { to } = useWorkspace();
  const beside = useSyncExternalStore(watch, () => wide.matches);
  const project = useCurrentProject();
  const [id, setId] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const content = (
    <>
      <div className="mb-3 flex items-center justify-between gap-2 text-[13px] text-muted">
        <span>{project ? `About ${project.name}, unless you name another project` : 'About all projects'}</span>
        <span className="flex shrink-0 gap-1">
          {id && <IconButton icon={Plus} label="New conversation" onClick={() => { setId(null); setRound(round + 1); }} />}
          <ButtonLink size="sm" variant="ghost" to={to(`/assistant${id ? `?conversation=${id}` : ''}`)}>Open as a page</ButtonLink>
        </span>
      </div>
      <Chat key={round} id={id} onId={setId} projectId={project?.id} />
    </>
  );
  if (!beside) return <Dialog title="Assistant" side="right" onClose={onClose}>{content}</Dialog>;
  return (
    <aside aria-label="Assistant" className="sticky top-0 flex h-dvh w-[380px] shrink-0 flex-col border-l border-border bg-card">
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-border px-5"><h2 className="text-lg">Assistant</h2><IconButton icon={X} label="Close the assistant" onClick={onClose} /></header>
      <div tabIndex={0} role="group" aria-label="Assistant conversation" className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-card p-5">{content}</div>
    </aside>
  );
}
