import type { Statement } from '@devtrack/shared';
import type { Source, SourceList } from './sources.ts';

export type Line = { kind: 'fact' | 'suggestion' | 'missing'; text: string; sources: number[] };

/** `FACT text [S1][S2]`, `SUGGESTION text`, `MISSING text`. A line without a known beginning counts as a fact, so it needs a source too. */
export function parseLine(line: string): Line | null {
  const sources = [...line.matchAll(/\[S(\d{1,4})\]/g)].map((m) => Number(m[1]));
  const begin = /^\W*(FACT|SUGGESTION|MISSING)\b:?\s*([^]*)$/.exec(line.trim());
  const [kind, rest] = begin ? [begin[1]!, begin[2]!] : ['FACT', line];
  const text = rest.replace(/\s*\[S\d{1,4}\]/g, '').replace(/\s+/g, ' ').trim();
  return text ? { kind: kind.toLowerCase() as Line['kind'], text, sources: [...new Set(sources)] } : null;
}

const spelled = ['two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** Every word with a digit in it, such as 27, 3.2, 40%, 2026-12-24 and BILL-12, and the numbers that people write as words. */
export const numbersIn = (text: string) => [
  ...(text.match(/[\p{L}\p{N}](?:[\p{L}\p{N}.,:/%-]*[\p{L}\p{N}%])?/gu) ?? []).filter((w) => /\p{N}/u.test(w)),
  ...(text.toLowerCase().match(/\p{L}+/gu) ?? []).flatMap((w) => (spelled.includes(w) ? String(spelled.indexOf(w) + 2) : [])),
].map((n) => n.replace(/%$/, '').toLowerCase());

const plain = (text: string) => text.replace(/\s+/g, ' ').toLowerCase();
const quotes = /[“"]([^“”"]+)[”"]/g;
const facts = (s: Source) => [s.label, ...s.values.flatMap((v) => [v.label, v.value])].join(' \n ');

/**
 * Decides what a person gets to see. The rules do not trust the model:
 * a fact needs a source that was read for this answer; quoted text must be in that source word for word; every other
 * number must be a value of that source. A number from a comment or a title is somebody's claim, so it is only allowed as a quotation.
 * What this cannot check: whether a sentence describes its source correctly.
 */
export function check(line: Line, list: SourceList): Statement | null {
  const sources = line.sources.filter((n) => list.get(n));
  if (line.kind === 'missing' || (line.kind === 'fact' && !sources.length)) return null;
  // A suggestion may speak about anything that was read, but it cannot bring numbers of its own.
  const read = (line.kind === 'fact' ? sources : list.all.map((_, i) => i + 1)).map((n) => list.get(n)!);
  const texts = read.map((s) => plain([facts(s), s.title ?? '', s.text].join('\n')));
  for (const [, quote] of line.text.matchAll(quotes)) if (!texts.some((t) => t.includes(plain(quote!).trim()))) return null;
  const allowed = new Set(read.flatMap((s) => numbersIn(facts(s))));
  if (numbersIn(line.text.replace(quotes, ' ')).some((n) => !allowed.has(n))) return null;
  return { kind: line.kind, text: line.text, sources };
}
