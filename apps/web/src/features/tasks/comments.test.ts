import { expect, test } from 'vitest';
import { toStored, toTyped } from './comments';

const ana = { id: '11111111-1111-4111-8111-111111111111', name: 'Ana' };
const anaTorres = { id: '22222222-2222-4222-8222-222222222222', name: 'Ana Torres' };

test('typed names become mentions, the longest name wins, and the text survives a round trip', () => {
  const typed = 'Hi @Ana Torres and @Ana, not @Anabel or a@Ana.com? @Nobody';
  const stored = toStored(typed, [ana, anaTorres]);
  expect(stored).toBe(`Hi @[Ana Torres](${anaTorres.id}) and @[Ana](${ana.id}), not @Anabel or a@[Ana](${ana.id}).com? @Nobody`);
  expect(toTyped(stored)).toBe(typed);
});
