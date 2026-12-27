/** Long text stays out of history; only the fact that it changed is recorded. */
const textFields = new Set(['description', 'goal']);

/** The fields of `after` that differ from `before`, as { field: { from, to } }. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(after)
      .filter(([field, value]) => value !== undefined && value !== before[field])
      .map(([field, value]) => [field, textFields.has(field) ? { changed: true } : { from: before[field], to: value }]),
  );
}
