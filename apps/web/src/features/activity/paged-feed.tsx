import { useInfiniteQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import type { ActivityPage } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Button } from '@/components/ui/button';
import { EmptyState, Loaded } from '@/components/ui/display';
import { api, query, type ApiError } from '@/lib/api';
import { ActivityFeed } from './feed';

/** Newest first, with older pages on request. */
export function PagedFeed({ filter }: { filter: Record<string, string | undefined> }) {
  const { at } = useWorkspace();
  const base = at('/activity');
  const feed = useInfiniteQuery<ActivityPage, ApiError, ActivityPage['items'], unknown[], string | null>({
    queryKey: [base, filter], initialPageParam: null, getNextPageParam: (last) => last.nextCursor,
    queryFn: ({ pageParam, signal }) => api('GET', `${base}${query({ ...filter, cursor: pageParam, limit: 30 })}`, undefined, signal),
    select: (data) => data.pages.flatMap((p) => p.items),
  });
  return (
    <Loaded query={feed} empty={(items) => !items.length && <EmptyState icon={History} title="No activity matches" />}>
      {(items) => (
        <>
          <ActivityFeed items={items} />
          {feed.hasNextPage && <Button className="mt-5" busy={feed.isFetchingNextPage} onClick={() => void feed.fetchNextPage()}>Show older activity</Button>}
        </>
      )}
    </Loaded>
  );
}
