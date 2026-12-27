import { hasRole, type Member } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import type { Option } from '@/components/ui/field';
import { useGet } from '@/lib/api';

export function useMembers() {
  const { at } = useWorkspace();
  return useGet<{ items: Member[] }>(at('/members'), { staleTime: 60_000 }).data?.items ?? [];
}
export const memberOptions = (members: Member[]): Option[] => members.map((m) => [m.id, m.name]);
/** Viewers only read, so work is not assigned to them. */
export const workers = (members: Member[]) => members.filter((m) => hasRole(m.role, 'MEMBER'));
