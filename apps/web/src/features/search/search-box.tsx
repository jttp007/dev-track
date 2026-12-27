import { FolderKanban, MessageSquare, Search } from 'lucide-react';
import { useDeferredValue, useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { SearchResults } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { TaskStatusBadge } from '@/features/tasks/parts';
import { query, useGet } from '@/lib/api';

/** Combobox pattern: the input keeps focus, arrow keys move through the results, Enter opens one. "/" jumps here from anywhere. */
export function SearchBox() {
  const { at, to } = useWorkspace();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const q = useDeferredValue(text.trim());
  const [settled, setSettled] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSettled(q), 150);
    return () => clearTimeout(timer);
  }, [q]);
  const results = useGet<SearchResults>(settled ? at(`/search${query({ q: settled })}`) : null);
  useEffect(() => {
    const jump = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || (e.target as HTMLElement).closest('input, textarea, select, [contenteditable], dialog')) return;
      e.preventDefault();
      input.current?.focus();
    };
    addEventListener('keydown', jump);
    return () => removeEventListener('keydown', jump);
  }, []);

  const data = settled ? results.data : undefined;
  const items = data ? [
    ...data.projects.map((p) => ({ id: p.id, path: `/projects/${p.key}`, icon: <FolderKanban className="size-4 text-muted" aria-hidden />, code: p.key, title: p.name, extra: null })),
    ...data.tasks.map((t) => ({ id: t.id, path: `/tasks/${t.key}`, icon: null, code: t.key, title: t.title, extra: <>{t.match === 'comment' && <MessageSquare className="size-3.5 shrink-0 text-muted" aria-label="Found in a comment" />}<TaskStatusBadge status={t.status} /></> })),
  ] : [];
  const go = (path: string) => {
    setOpen(false);
    setText('');
    input.current?.blur();
    void navigate(to(path));
  };
  const visible = open && settled !== '' && data !== undefined;
  return (
    <div className="relative w-full max-w-xl" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted" aria-hidden />
      <input ref={input} role="combobox" aria-label="Search tasks and projects" aria-expanded={visible} aria-controls={id} aria-autocomplete="list" aria-activedescendant={visible && items[active] ? `${id}-${active}` : undefined}
        className="control pl-9 md:pr-10" placeholder="Search tasks and projects" value={text} onFocus={() => setOpen(true)}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setOpen(false);
          else if (e.key === 'Enter' && visible && items[active]) go(items[active].path);
          else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && items.length) {
            e.preventDefault();
            setActive((active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length);
          }
        }} />
      <kbd className="pointer-events-none absolute top-2 right-2.5 hidden rounded border border-border px-1.5 font-sans text-xs leading-[18px] text-muted md:block" aria-hidden>/</kbd>
      <ul id={id} role="listbox" aria-label="Results" hidden={!visible} className="absolute inset-x-0 top-11 max-h-[70dvh] overflow-y-auto rounded-control border border-border bg-raised p-1 shadow-[0_12px_32px_#060a1399]">
        {items.map((item, i) => (
          <li key={item.id} id={`${id}-${i}`} role="option" aria-selected={i === active} onPointerDown={(e) => e.preventDefault()} onClick={() => go(item.path)} onPointerMove={() => setActive(i)}
            className={`flex h-10 cursor-pointer items-center gap-3 rounded px-2.5 ${i === active ? 'bg-border' : ''}`}>
            {item.icon}<span className="shrink-0 text-[13px] text-muted tabular-nums">{item.code}</span><span className="min-w-0 flex-1 truncate">{item.title}</span>{item.extra}
          </li>
        ))}
        {visible && !items.length && <li role="option" aria-selected={false} aria-disabled className="px-2.5 py-3 text-muted">Nothing matches “{settled}”</li>}
      </ul>
    </div>
  );
}
