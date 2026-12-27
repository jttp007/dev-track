import { labels, type AnswerSource } from '@devtrack/shared';
import type { LiveRecord } from './repository.ts';

/** Something that was read for an answer. `title` and `text` were written by people: they are quoted, never obeyed. */
export type Source = Omit<AnswerSource, 'n'> & { text: string };

const names: Record<string, string> = {
  status: 'Status', projectStatus: 'Status', state: 'State', result: 'Status', priority: 'Priority', type: 'Type', points: 'Points', assignee: 'Assignee', milestone: 'Milestone', sprint: 'Sprint', environment: 'Environment', author: 'Author', written: 'Written',
  created: 'Created', started: 'Started', starts: 'Starts', ends: 'Ends', target: 'Target', due: 'Due', finished: 'Finished', completed: 'Completed', tasks: 'Tasks', done: 'Done tasks', problem: 'Problem noticed', recovered: 'Recovered',
};
const words: Record<string, Record<string, string>> = { status: labels.taskStatus, projectStatus: labels.projectStatus, state: labels.sprintState, result: labels.deploymentStatus, priority: labels.taskPriority, type: labels.taskType };

export const fromRecord = (r: LiveRecord, more: Source['values'] = []): Source => ({
  type: r.type, id: r.id, label: r.label, title: r.title || null, link: r.link, text: r.body,
  values: [...Object.keys(names).flatMap((f) => (r.fields[f] === undefined ? [] : [{ label: names[f]!, value: words[f]?.[r.fields[f]] ?? String(r.fields[f]) }])), ...more],
});
export const metric = (label: string, link: string, values: Record<string, string | number>): Source =>
  ({ type: 'metric', id: null, label, title: null, link, text: '', values: Object.entries(values).map(([name, value]) => ({ label: name, value: String(value) })) });

/** The sources of one answer. Their numbers are the only ones that the answer may cite. */
export class SourceList {
  readonly all: Source[] = [];
  add(source: Source): number {
    const known = this.all.findIndex((s) => s.type === source.type && s.id === source.id && s.label === source.label && s.link === source.link);
    if (known < 0) return this.all.push(source);
    // The same record can arrive twice, once with more details.
    if (source.values.length > this.all[known]!.values.length) this.all[known] = source;
    return known + 1;
  }
  get = (n: number) => this.all[n - 1];
  /** What the page may show of a source. */
  view = (n: number): AnswerSource => { const { text: _, ...source } = this.all[n - 1]!; return { n, ...source }; };
}
