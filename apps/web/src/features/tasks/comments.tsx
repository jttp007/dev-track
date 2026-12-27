import { useRef, useState, type FormEvent } from 'react';
import { mentionPattern, type Comment, type CommentList, type Member } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { Avatar, Loaded } from '@/components/ui/display';
import { Textarea } from '@/components/ui/field';
import { useMembers } from '@/features/people';
import { api, useGet, useSend } from '@/lib/api';
import { formatAgo, formatDateTime } from '@/lib/format';

/** People read and type "@Ana Torres"; the stored text carries the ID, so renaming a person does not break it. */
export const toTyped = (body: string) => body.replace(mentionPattern, '@$1');
export function toStored(text: string, people: { id: string; name: string }[]): string {
  const byLength = [...people].sort((a, b) => b.name.length - a.name.length);
  let out = '';
  for (let i = 0; i < text.length;) {
    const person = text[i] === '@' && byLength.find((p) => text.startsWith(p.name, i + 1) && !/[\p{L}\p{N}]/u.test(text[i + 1 + p.name.length] ?? ''));
    if (person) {
      out += `@[${person.name}](${person.id})`;
      i += 1 + person.name.length;
    } else out += text[i++];
  }
  return out;
}

function Body({ text }: { text: string }) {
  const parts = text.split(mentionPattern);
  // split() with two groups gives: text, name, id, text, name, id, text.
  return <p className="mt-0.5 break-words whitespace-pre-wrap">{parts.map((part, i) => (i % 3 === 0 ? part : i % 3 === 1 ? <strong key={i} className="font-medium text-primary">@{part}</strong> : null))}</p>;
}

function Editor({ label, initial = '', action, onSave, onCancel }: { label: string; initial?: string; action: string; onSave: (body: string) => Promise<unknown>; onCancel?: () => void }) {
  const members = useMembers();
  const [text, setText] = useState(initial);
  const [caret, setCaret] = useState(0);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const typed = /(?:^|\s)@([\p{L}\p{N}' -]{0,40})$/u.exec(text.slice(0, caret))?.[1];
  const matches = typed === undefined ? [] : members.filter((m) => m.name.toLowerCase().startsWith(typed.toLowerCase()) && m.name !== typed.trim()).slice(0, 5);
  const pick = (m: Member) => {
    const start = caret - typed!.length;
    const next = `${text.slice(0, start)}${m.name} ${text.slice(caret)}`;
    setText(next);
    setCaret(start + m.name.length + 1);
    form.current!.querySelector('textarea')!.focus();
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    // When saving fails, the text stays in the box and a message says why.
    await onSave(toStored(text, members)).then(() => setText(''), () => {});
    setBusy(false);
  };
  return (
    <form ref={form} onSubmit={(e) => void submit(e)}>
      <Textarea label={label} hideLabel rows={3} maxLength={5000} placeholder="Write a comment. Type @ to mention someone" value={text}
        onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart); }} onSelect={(e) => setCaret(e.currentTarget.selectionStart)} />
      {matches.length > 0 && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label="People to mention" role="group">
          {matches.map((m) => <Button key={m.id} size="sm" onClick={() => pick(m)}>{m.name}</Button>)}
        </div>
      )}
      <div className="mt-2 flex gap-2"><Button type="submit" size="sm" variant="primary" busy={busy} disabled={!text.trim()}>{action}</Button>{onCancel && <Button size="sm" onClick={onCancel}>Cancel</Button>}</div>
    </form>
  );
}

export function Comments({ taskId, editable }: { taskId: string; editable: boolean }) {
  const { at, me, can } = useWorkspace();
  const comments = useGet<CommentList>(at(`/tasks/${taskId}/comments`));
  const [editing, setEditing] = useState('');
  const add = useSend((body: string) => api('POST', at(`/tasks/${taskId}/comments`), { body }));
  const edit = useSend((c: { id: string; body: string }) => api('PATCH', at(`/comments/${c.id}`), { body: c.body }), { onSuccess: () => setEditing('') });
  const remove = useSend((id: string) => api('DELETE', at(`/comments/${id}`)), { done: 'Comment deleted' });
  const item = (c: Comment) => (
    <li key={c.id} className="flex gap-3">
      <Avatar name={c.author.name} size={28} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-muted"><span className="text-sm font-medium text-text">{c.author.name}</span> <time dateTime={c.createdAt} title={formatDateTime(c.createdAt)} className="ml-1">{formatAgo(c.createdAt)}</time>{c.editedAt && !c.deleted && ', edited'}</p>
        {c.deleted ? <p className="mt-0.5 text-muted italic">This comment was deleted</p>
          : editing === c.id ? <Editor label="Edit comment" initial={toTyped(c.body)} action="Save comment" onSave={(body) => edit.mutateAsync({ id: c.id, body })} onCancel={() => setEditing('')} />
            : <Body text={c.body} />}
        {editable && !c.deleted && editing !== c.id && (
          <div className="mt-1 -ml-2.5 flex">
            {c.author.id === me.id && <Button size="sm" variant="ghost" onClick={() => setEditing(c.id)}>Edit</Button>}
            {(c.author.id === me.id || can('ADMIN')) && <Button size="sm" variant="ghost" onClick={() => remove.mutate(c.id)}>Delete</Button>}
          </div>
        )}
      </div>
    </li>
  );
  return (
    <Loaded query={comments}>
      {({ items }) => (
        <div className="space-y-5">
          {items.length ? <ol className="space-y-5">{items.map(item)}</ol> : <p className="text-muted">No comments yet.</p>}
          {editable && <Editor label="New comment" action="Comment" onSave={(body) => add.mutateAsync(body)} />}
        </div>
      )}
    </Loaded>
  );
}
