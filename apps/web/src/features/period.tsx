import { useSearchParams } from 'react-router';
import { addDays, dateIn, type ProjectList, type Team } from '@devtrack/shared';
import { useWorkspace } from '@/app/session';
import { Input, Select } from '@/components/ui/field';
import { query, useGet } from '@/lib/api';

const presets = [['28', 'Last 4 weeks'], ['84', 'Last 12 weeks'], ['182', 'Last 26 weeks'], ['364', 'Last 52 weeks']] as const;
const isDate = (v: string | null): v is string => !!v && /^\d{4}-\d\d-\d\d$/.test(v);

/** Project and period of a page of numbers. They live in the address, so a view can be shared. */
export function usePeriod(defaultDays: 84 | 182 = 84) {
  const { workspace } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const today = dateIn(new Date(), workspace.timeZone);
  const to = isDate(params.get('to')) ? params.get('to')! : today;
  const from = isDate(params.get('from')) ? params.get('from')! : addDays(to, 1 - defaultDays);
  const projectId = params.get('projectId') ?? '';
  const teamId = params.get('teamId') ?? '';
  const set = (values: Record<string, string>) => setParams((p) => { for (const [k, v] of Object.entries(values)) if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });
  return { from, to, today, projectId, teamId, set, get: (name: string) => params.get(name) ?? '', search: query({ projectId, from, to }) };
}

export function PeriodFilter({ period, teams }: { period: ReturnType<typeof usePeriod>; teams?: boolean }) {
  const { at } = useWorkspace();
  const projects = useGet<ProjectList>(at('/projects'));
  const teamList = useGet<{ items: Team[] }>(teams ? at('/teams') : null);
  const { from, to, today, projectId, teamId, set } = period;
  const preset = to === today ? presets.find(([days]) => addDays(today, 1 - Number(days)) === from)?.[0] ?? '' : '';
  return (
    <>
      <div className="w-full sm:w-48"><Select label="Project" value={projectId} onChange={(e) => set({ projectId: e.target.value })} options={[['', 'All projects'], ...(projects.data?.items ?? []).map((p) => [p.id, p.name] as const)]} /></div>
      {teams && <div className="w-full sm:w-40"><Select label="Team" value={teamId} onChange={(e) => set({ teamId: e.target.value })} options={[['', 'All teams'], ...(teamList.data?.items ?? []).map((t) => [t.id, t.name] as const)]} /></div>}
        <div className="w-full sm:w-40"><Select label="Period" value={preset} onChange={(e) => e.target.value && set({ from: addDays(today, 1 - Number(e.target.value)), to: '' })} options={[...presets, ...(preset ? [] : [['', 'Chosen dates'] as const])]} /></div>
        <div className="min-w-0 flex-1 sm:flex-none"><Input label="From" type="date" max={to} value={from} onChange={(e) => isDate(e.target.value) && set({ from: e.target.value })} /></div>
        <div className="min-w-0 flex-1 sm:flex-none"><Input label="To" type="date" min={from} max={today} value={to} onChange={(e) => isDate(e.target.value) && set({ to: e.target.value })} /></div>
    </>
  );
}
