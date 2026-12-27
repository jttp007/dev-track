import { X, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button, IconButton } from './button';

/** A native modal dialog: focus stays inside, Escape closes it, and the page behind is inert. */
export function Dialog({ title, onClose, children, side }: { title: string; onClose: () => void; children: ReactNode; side?: 'left' | 'right' }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  const place = side
    ? `m-0 h-dvh max-h-none w-[min(400px,90vw)] ${side === 'right' ? 'ml-auto' : ''}`
    : 'm-auto max-h-[90dvh] w-[min(560px,calc(100vw-24px))] rounded-card';
  return (
    <dialog ref={ref} aria-labelledby={id} className={`${place} overflow-y-auto border border-border bg-card p-0`} onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="flex min-h-full flex-col">
        <header className="flex items-center justify-between gap-4 px-5 pt-4">
          <h2 id={id} className="text-lg">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </header>
        <div className={`flex-1 p-5 ${side ? 'flex flex-col' : ''}`}>{children}</div>
      </div>
    </dialog>
  );
}

export function ConfirmDialog({ title, children, action, busy, onConfirm, onClose }: { title: string; children: ReactNode; action: string; busy?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="text-muted">{children}</div>
      <div className="mt-5 flex justify-end gap-2">
        <Button onClick={onClose}>Keep it</Button>
        <Button variant="danger" busy={busy} onClick={onConfirm}>{action}</Button>
      </div>
    </Dialog>
  );
}

export interface MenuItem { label: string; icon?: LucideIcon; onSelect: () => void; danger?: boolean; checked?: boolean; disabled?: boolean }

/** A button with a list of actions, in the browser's top layer so that no scrolling container cuts it off. */
export function Menu({ label, icon, items, children, className }: { label: string; icon?: LucideIcon; items: MenuItem[]; children?: ReactNode; className?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const options = () => [...panel.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const onToggle = (open: boolean) => {
    if (!open) return;
    const at = button.current!.getBoundingClientRect();
    const box = panel.current!;
    box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${at.bottom + box.offsetHeight + 8 > innerHeight ? Math.max(8, at.top - box.offsetHeight - 4) : at.bottom + 4}px`;
    options()[0]?.focus();
  };
  const trigger = { ref: button, popoverTarget: id, 'aria-haspopup': 'menu' as const };
  return (
    <>
      {icon ? <IconButton icon={icon} label={label} className={className} {...trigger} /> : <button type="button" aria-label={label} className={className} {...trigger}>{children}</button>}
      <div ref={panel} id={id} popover="auto" role="menu" aria-label={label} onToggle={(e) => onToggle(e.newState === 'open')}
        className="fixed m-0 min-w-48 rounded-control border border-border bg-raised p-1 text-text shadow-[0_12px_32px_#060a1399]"
        onKeyDown={(e) => {
          const list = options();
          const at = list.indexOf(document.activeElement as HTMLButtonElement);
          const next = { ArrowDown: at + 1, ArrowUp: at - 1 + list.length, Home: 0, End: list.length - 1 }[e.key];
          if (next === undefined) return;
          e.preventDefault();
          e.stopPropagation();
          list[next % list.length]?.focus();
        }}>
        {items.map((item) => (
          <button key={item.label} type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked} disabled={item.disabled}
            className={`flex h-9 w-full items-center gap-2 rounded px-2.5 text-left text-sm hover:bg-border focus:bg-border disabled:opacity-50 ${item.danger ? 'text-danger' : ''} ${item.checked ? 'font-semibold' : ''}`}
            onClick={() => { panel.current!.hidePopover(); button.current?.focus(); item.onSelect(); }}>
            {item.icon && <item.icon className="size-4" aria-hidden />}{item.label}
          </button>
        ))}
      </div>
    </>
  );
}
