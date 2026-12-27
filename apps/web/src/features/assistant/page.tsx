import { MessageCircleQuestion, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { ConversationList } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button, IconButton } from '@/components/ui/button';
import { Card, PageHeader } from '@/components/ui/card';
import { EmptyState, Loaded } from '@/components/ui/display';
import { api, useGet, useSend } from '@/lib/api';
import { formatAgo } from '@/lib/format';
import { Chat } from './chat';

export function AssistantPage() {
  const { at, to } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const id = params.get('conversation');
  // A new chat for every conversation that is opened, but not when a new one gets its address after the first answer.
  const [chat, setChat] = useState({ id, key: 0 });
  if (chat.id !== id) setChat({ id, key: chat.key + 1 });
  const conversations = useGet<ConversationList>(at('/assistant/conversations'));
  const remove = useSend((gone: string) => api('DELETE', at(`/assistant/conversations/${gone}`)), { done: 'Conversation deleted', onSuccess: (_, gone) => { if (gone === id) setParams({}); } });
  return (
    <>
      <PageHeader title="Assistant" description="Answers from the records of this workspace. Only you can see your conversations." actions={id && <Button icon={Plus} onClick={() => setParams({})}>New conversation</Button>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_300px]">
        <Card className="flex min-h-[60dvh] flex-col"><Chat key={chat.key} id={id} onId={(next) => { setChat({ id: next, key: chat.key }); setParams({ conversation: next }, { replace: true }); }} /></Card>
        <Card title="Your conversations">
          <Loaded query={conversations} empty={(d) => !d.items.length && <EmptyState icon={MessageCircleQuestion} title="No conversations yet" />}>
            {(d) => (
              <ul className="-mx-2">
                {d.items.map((c) => (
                  <li key={c.id} className="flex items-center gap-1">
                    <Link to={to(`/assistant?conversation=${c.id}`)} aria-current={c.id === id ? 'page' : undefined} className={`min-w-0 flex-1 rounded-control px-2 py-1.5 hover:bg-raised ${c.id === id ? 'bg-raised' : ''}`}>
                      <span className="block truncate">{c.title}</span><span className="text-[13px] text-muted">{formatAgo(c.updatedAt)}</span>
                    </Link>
                    <IconButton icon={Trash2} label={`Delete the conversation "${c.title}"`} disabled={remove.isPending} onClick={() => remove.mutate(c.id)} />
                  </li>
                ))}
              </ul>
            )}
          </Loaded>
        </Card>
      </div>
    </>
  );
}
