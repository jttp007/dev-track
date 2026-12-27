import { expect, test } from 'vitest';
import { addDays, dateIn, daysBetween, startOfDay, weekStart } from './time.ts';

test('calendar dates follow the time zone, not UTC', () => {
  const instant = new Date('2027-01-01T03:30:00Z');
  expect(dateIn(instant, 'UTC')).toBe('2027-01-01');
  expect(dateIn(instant, 'America/Panama')).toBe('2026-12-31');
});

test('weeks start on Monday', () => {
  expect(weekStart('2026-12-27')).toBe('2026-12-21'); // Sunday
  expect(weekStart('2026-12-28')).toBe('2026-12-28'); // Monday
});

test('day arithmetic crosses months and years', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(daysBetween('2026-02-27', '2026-03-02')).toBe(3);
});

test('start of day uses the offset in force at local midnight', () => {
  expect(startOfDay('2027-01-01', 'America/Panama').toISOString()).toBe('2027-01-01T05:00:00.000Z');
  // Clocks change at 02:00 on these days, after midnight.
  expect(startOfDay('2026-03-08', 'America/New_York').toISOString()).toBe('2026-03-08T05:00:00.000Z');
  expect(startOfDay('2026-03-09', 'America/New_York').toISOString()).toBe('2026-03-09T04:00:00.000Z');
  expect(startOfDay('2026-07-01', 'Asia/Kolkata').toISOString()).toBe('2026-06-30T18:30:00.000Z');
});
