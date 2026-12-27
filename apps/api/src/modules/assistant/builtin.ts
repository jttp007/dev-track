import { addDays, weekStart } from '@devtrack/shared';
import { words } from './embed.ts';
import type { ChatProvider, ChatRequest, ToolResult } from './provider.ts';
import type { Source } from './sources.ts';

/**
 * Answers without a language model: fixed rules choose the tools, and sentence patterns present what they return.
 * It is free, private and gives the same answer every time, so it is the default and the provider of all automated tests.
 * It understands common questions about progress, sprints, tasks, releases and history. For everything else it searches.
 */
export const builtin: ChatProvider = {
  name: 'Built-in rules',
  async respond(request, onLine) {
    // The limit is there because tokens cost money. These rules use none.
    const free = { tokensIn: 0, tokensOut: 0 };
    if (!request.steps.length) {
      const plan = choose(request);
      if ('missing' in plan) { onLine(`MISSING ${plan.missing}`); return { calls: [], ...free }; }
      return { calls: plan.calls.map(([name, input], i) => ({ id: `call-${i}`, name, input })), ...free };
    }
    const lines = [...new Set(request.steps.flatMap((s) => s.results).flatMap((r) => present(r, request)))];
    // Facts first, whatever the order of the tools.
    lines.sort((a, b) => Number(a.startsWith('SUGGESTION')) - Number(b.startsWith('SUGGESTION')));
    for (const line of lines) onLine(line);
    return { calls: [], ...free };
  },
};

type Call = [name: string, input: Record<string, unknown>];
const has = (q: string, ...patterns: RegExp[]) => patterns.some((p) => p.test(q));

const flat = (text: string) => ` ${(text.toLowerCase().match(/[\p{L}\p{N}-]+/gu) ?? []).join(' ')} `;

function choose(r: ChatRequest): { calls: Call[] } | { missing: string } {
  const q = r.question.toLowerCase();
  // Whole words only: the key BILL is not in "BILL-12", and Tom is not in "tomorrow".
  const word = (text: string, w: string) => flat(text).includes(flat(w));
  const exact = r.projects.find((p) => word(r.question, p.key) || word(r.question, p.name));
  // "Billing" is enough for "Billing API", unless two projects share the word. Only numbers use this guess: for a search it would hide records.
  const named = (text: string) => {
    const some = r.projects.filter((p) => p.name.split(' ').some((w) => w.length > 4 && word(text, w)));
    return r.projects.find((p) => word(text, p.key) || word(text, p.name)) ?? (some.length === 1 ? some[0] : undefined);
  };
  const unknown = /\b(?:project|the)\s+["“]?([A-Z][\p{L}]+)["”]?\s+project\b|\bproject\s+["“]?([A-Z][\p{L}]+)/u.exec(r.question);
  if (!named(r.question) && unknown) return { missing: `There is no project called ${unknown[1] ?? unknown[2]} in this workspace.` };
  const current = r.projects.find((p) => p.key === r.current);
  const project = (named(r.question) ?? current)?.key ?? r.history.map((h) => named(h.question)?.key ?? h.project).findLast(Boolean) ?? undefined;
  const some = project ? [project] : r.projects.slice(0, 4).map((p) => p.key);
  const each = (name: string): Call[] => some.map((key) => [name, { project: key }]);
  const range = periodIn(q, r.today);
  const calls: Call[] = [];

  const person = r.people.find((p) => word(q, p)) ?? r.people.find((p) => word(q, p.split(' ')[0]!));
  const mine = has(q, /\b(i|me|my|mine)\b/);
  const aboutPeople = has(q, /\b(working on|works on|work on|assigned|workload|responsible)\b/);
  if (aboutPeople && !person && !mine) {
    const who = /\b[Ii]s ([A-Z]\p{L}+)/u.exec(r.question)?.[1];
    if (who) return { missing: `There is no member called ${who} in this workspace.` };
  }
  const done = has(q, /\b(finish(ed)?|completed?|done|achieved?)\b/) && !has(q, /\b(unfinished|not (finished|done|completed))\b/);
  const finished = { status: ['DONE'], ...(range.from ? { finishedFrom: range.from, finishedTo: range.to } : {}) };
  const open = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'IN_REVIEW'];
  if ((person && (aboutPeople || done || has(q, /\b(tasks?|doing|busy|open|overdue|late|next)\b/))) || (mine && (aboutPeople || has(q, /\btasks?\b/)))) calls.push(['list_tasks', { assignee: person ?? 'me', project: exact?.key, ...(done ? finished : { status: open }) }]);
  if (has(q, /\b(releas|deploy|lead time|failure rate|time to restore|incident|rollback|dora)/)) calls.push(['delivery_metrics', { project, ...range }]);
  if (has(q, /\b(cycle time|how long|slow|faster|speed)/)) calls.push(['cycle_time', { project, ...range }]);
  if (has(q, /\b(waiting|stuck|blocked|blocker|bottleneck|at risk|risk)/)) calls.push(['waiting_tasks', { project }]);
  if (has(q, /\b(overdue|late|behind|at risk|risk|deadline)/)) calls.push(['list_tasks', { project, due: 'overdue' }]);
  if (has(q, /\b(due (soon|this week|next)|coming up|upcoming)/)) calls.push(['list_tasks', { project, due: 'next7' }]);
  if (has(q, /\b(sprint|velocity|burndown)/)) calls.push(...each('sprint_results'));
  if (has(q, /\b(progress|status of|how is|how are|on track|milestone|summar)/) && !calls.length) calls.push(...each('project_progress'));
  if (has(q, /\b(happened|changed|recent|activity|yesterday|today|history|latest)/) && !calls.length) calls.push(['recent_activity', { project, ...range }]);
  if (has(q, /\b(bugs?|open tasks|unfinished|finished|completed|done|in review|in progress)\b/) && has(q, /\b(how many|which|what|list|show)\b/) && !calls.length) {
    calls.push(['list_tasks', { project, type: has(q, /\bbugs?\b/) ? ['BUG'] : undefined, ...(done ? finished : { status: has(q, /in review/) ? ['IN_REVIEW'] : has(q, /in progress/) ? ['IN_PROGRESS'] : open }) }]);
  }
  // Counting something that DevTrack does not count: similar words in a task would look like an answer.
  if (!calls.length && has(q, /\bhow (many|much)\b/)) return { missing: 'DevTrack counts tasks, points, sprints and releases, and this question is about something else.' };
  return { calls: calls.length ? calls.slice(0, 5) : [['search_records', { query: r.question, project: exact?.key }]] };
}

function periodIn(q: string, today: string): { from?: string; to?: string } {
  const [, n, unit] = /\b(?:last|past)\s+(\d{1,3})\s+(day|week|month)s?\b/.exec(q) ?? [];
  if (n) return { from: addDays(today, 1 - Math.min(366, Number(n) * { day: 1, week: 7, month: 30 }[unit as 'day']!)), to: today };
  if (/\byesterday\b/.test(q)) return { from: addDays(today, -1), to: addDays(today, -1) };
  if (/\btoday\b/.test(q)) return { from: today, to: today };
  const week = weekStart(today);
  if (/\bthis week\b/.test(q)) return { from: week, to: today };
  if (/\blast week\b/.test(q)) return { from: addDays(week, -7), to: addDays(week, -1) };
  const month = `${today.slice(0, 7)}-01`;
  if (/\bthis month\b/.test(q)) return { from: month, to: today };
  if (/\blast month\b/.test(q)) return { from: `${addDays(month, -1).slice(0, 7)}-01`, to: addDays(month, -1) };
  return {};
}

const quote = (text: string) => `“${text.replace(/[“”"]/g, '')}”`;
const cut = (text: string) => { const first = text.split('\n')[0]!; return first.length <= 160 ? first : `${first.slice(0, 160).replace(/\s\S*$/, '')}`; };
/** "Releases: Billing API, 2026-10-05 to 2026-12-27" without its first word: what the numbers are about. */
const scopeOf = (s: Source) => s.label.replace(/^[^:]*: /, '');
const tasksText = (n: string) => (n === '1' ? '1 task' : `${n} tasks`);

function present({ call, sources, note }: ToolResult, request: ChatRequest): string[] {
  const of = (s: Source, label: string) => s.values.find((v) => v.label === label)?.value;
  const all = sources.map(({ n, source }) => ({ n, s: source, get: (label: string) => of(source, label) }));
  const metrics = all.filter((x) => x.s.type === 'metric');
  const only = (type: string) => all.filter((x) => x.s.type === type);
  const task = ({ n, s, get }: (typeof all)[number], more = '') => `FACT ${s.label} ${quote(s.title!)} is ${get('Status')?.toLowerCase()}${get('Assignee') ? `, assigned to ${get('Assignee')}` : ''}${more}. [S${n}]`;
  if (!all.length) return note ? [`MISSING ${note}.`] : [];

  switch (call.name) {
    case 'project_progress': {
      const [p] = metrics;
      if (!p) return [];
      const late = p.get('Overdue tasks')!;
      const name = p.s.label.replace(/^Progress of /, '');
      return [
        `FACT ${name}: ${p.get('Done tasks')} of ${tasksText(p.get('Tasks')!)} are done and ${p.get('Open tasks')} are open. [S${p.n}]`,
        late === '0' ? `FACT ${name}: no task is overdue. [S${p.n}]` : `FACT ${name}: ${tasksText(late)} overdue. [S${p.n}]`,
        ...only('sprint').map(({ n, s, get }) => `FACT ${quote(s.title!)} runs until ${get('Ends')} with ${get('Done points')} of ${get('Points')} points done. [S${n}]`),
        ...only('milestone').map(({ n, s, get }) => `FACT Milestone ${quote(s.title!)} has ${get('Done tasks')} of ${tasksText(get('Tasks')!)} done${get('Due') ? ` and is due on ${get('Due')}` : ''}. [S${n}]`),
        ...(late === '0' ? [] : [`SUGGESTION Agree on new dates for the overdue tasks of ${name}, or move them out of the plan. [S${p.n}]`]),
      ];
    }
    case 'sprint_results': {
      const active = only('sprint').filter((x) => x.get('State') === 'Active');
      const done = only('sprint').filter((x) => x.get('Completed points') !== undefined);
      const average = (f: string) => done.reduce((sum, x) => sum + Number(x.get(f)), 0);
      return [
        ...active.map(({ n, s, get }) => `FACT ${s.label.replace('Sprint in ', '')} ${quote(s.title!)} is active until ${get('Ends')}: ${get('Done tasks')} of ${tasksText(get('Tasks')!)} and ${get('Done points')} of ${get('Points')} points are done. [S${n}]`),
        ...done.map(({ n, s, get }) => `FACT ${s.label.replace('Sprint in ', '')} ${quote(s.title!)} completed ${get('Completed points')} points, and ${get('Planned points')} were planned. [S${n}]`),
        ...(done.length > 1 && average('Completed points') < average('Planned points') * 0.85 ? [`SUGGESTION Plan fewer points: recent sprints of ${call.input && (call.input as { project: string }).project} finished clearly less than planned. ${done.map((x) => `[S${x.n}]`).join('')}`] : []),
      ];
    }
    case 'delivery_metrics': {
      const [now, before] = metrics;
      if (!now) return [];
      const known = (x: typeof now | undefined, label: string) => (x?.get(label) === 'Not enough data' ? undefined : x?.get(label));
      if (now.get('Successful releases') === '0') return [`MISSING There is no successful production release for ${scopeOf(now.s)}.`];
      const trend = (label: string, what: string) => known(now, label) && `FACT ${what} ${now.get(label)}${known(before, label) ? `, ${now.get(label) === before!.get(label) ? 'the same as in' : `after ${before!.get(label)} in`} the period before` : ''}. [S${now.n}]${known(before, label) ? `[S${before!.n}]` : ''}`;
      const slower = Number(now.get('Change failure rate')?.replace('%', '')) > Number(before?.get('Change failure rate')?.replace('%', ''));
      return [
        `FACT ${scopeOf(now.s)}: ${now.get('Successful releases')} successful production releases, and ${now.get('Releases with a problem')} caused a problem. [S${now.n}]`,
        trend('Releases per week', 'Releases per week:'), trend('Lead time', 'Lead time for changes:'), trend('Change failure rate', 'Change failure rate:'), trend('Time to restore', 'Time to restore:'),
        ...only('deployment').filter((d) => d.get('Problem noticed')).map((d) => `FACT ${d.s.label} caused a problem on ${d.get('Problem noticed')}${d.get('Recovered') ? ` and it was solved on ${d.get('Recovered')}` : ', which is not solved yet'}. [S${d.n}]`),
        ...(slower ? [`SUGGESTION Look for something that the releases with a problem have in common before releasing more often. [S${now.n}]`] : []),
      ].filter((l) => l !== undefined && l !== '') as string[];
    }
    case 'cycle_time': {
      const [now, before] = metrics;
      if (!now || now.get('Median cycle time') === 'Not enough data') return ['MISSING No task with a measured cycle time was finished in this period.'];
      const old = before && before.get('Median cycle time') !== 'Not enough data' ? before : undefined;
      return [
        `FACT ${scopeOf(now.s)}: half of the ${now.get('Finished tasks')} finished tasks took ${now.get('Median cycle time')} or less${old ? `, after ${old.get('Median cycle time')} in the period before` : ''}. [S${now.n}]${old ? `[S${old.n}]` : ''}`,
        `FACT 85 of 100 tasks finish within ${now.get('85 of 100 tasks finish within')}. [S${now.n}]`,
        ...only('task').map(({ n, s, get }) => `FACT ${s.label} ${quote(s.title!)} took ${get('Cycle time')}. [S${n}]`),
        `SUGGESTION Promise dates with the higher number, not with the median. [S${now.n}]`,
      ];
    }
    case 'waiting_tasks':
      return [
        ...only('task').map((x) => task(x, `, for ${x.get('In this status for')}`)),
        `SUGGESTION Ask about ${only('task')[0]!.s.label} first: it has been waiting the longest. [S${only('task')[0]!.n}]`,
      ];
    case 'list_tasks': {
      const [count] = metrics;
      const listed = only('task');
      return [
        `FACT ${count!.s.label}: ${count!.get('Tasks')}. [S${count!.n}]`, ...listed.map((x) => task(x, x.get('Due') ? `, due on ${x.get('Due')}` : '')),
        ...((call.input as { due?: string }).due === 'overdue' && listed.length ? [`SUGGESTION Start with ${listed[0]!.s.label}: its date passed first. [S${listed[0]!.n}]`] : []),
      ];
    }
    case 'recent_activity':
      return all.map(({ n, s, get }) => `FACT ${get('When')}, ${get('Who')}: ${s.label}${get('To') ? `, to ${quote(get('To')!)}` : ''}. [S${n}]`);
    default: {
      // Search always finds the nearest record. It answers the question only if it is about most of the same things.
      const asked = [...new Set(words(request.question))].filter((w) => !['project', 'task', 'comment', 'record', 'find', 'say', 'said', 'know', 'about', 'decid', 'happen', 'there', 'someone', 'anyone'].includes(w));
      // Comments come along with their task, whatever their words are.
      const relevant = all.filter(({ s }, i) => {
        const text = new Set(words([s.label, s.title, s.text, ...s.values.map((v) => v.value)].join(' ')));
        if (s.type === 'comment' && all.slice(0, i).some((x) => s.label === `Comment on ${x.s.label}`) && has(request.question.toLowerCase(), /\b(why|who|decid|say|said|comment|wrote|write|happen)/)) return true;
        return asked.length > 0 && asked.filter((w) => text.has(w)).length / asked.length >= 0.5;
      });
      if (!relevant.length) return ['MISSING No record is clearly about this.'];
      return [...relevant.slice(0, 5).flatMap((x) => {
        const { n, s } = x;
        const body = cut(s.text);
        if (s.type === 'comment') return [`FACT ${x.get('Author')} wrote on ${s.label.replace('Comment on ', '')}: ${quote(body)} [S${n}]`];
        const about = s.type === 'task' ? task(x) : s.type === 'deployment' ? `FACT ${s.label} to ${x.get('Environment')}: ${x.get('Status')?.toLowerCase()}, started on ${x.get('Started')}. [S${n}]` : `FACT ${s.label} is ${quote(s.title!)}. [S${n}]`;
        return [about, ...(body ? [`FACT ${s.label} says: ${quote(body)} [S${n}]`] : [])];
      }), 'MISSING These records share words with the question. The built-in rules cannot tell whether one of them answers it.'];
    }
  }
}
