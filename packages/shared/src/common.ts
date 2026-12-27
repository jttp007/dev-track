import { z } from 'zod';
import { isTimeZone } from './time.ts';

export const Id = z.uuid();
export const Timestamp = z.iso.datetime();
export const DateOnly = z.iso.date();
export const Version = z.int().positive();
export const TimeZone = z.string().max(64).refine(isTimeZone, 'Choose a valid time zone');

export const Email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address').max(254));
export const Password = z.string().min(10, 'Use at least 10 characters').max(200);
export const Name = z.string().trim().min(1, 'Enter a name').max(120);
export const LongText = z.string().max(20_000);

/** Query strings carry lists as "A,B". */
export const csv = <T extends z.ZodType<string, string>>(item: T) =>
  z.string().transform((s) => s.split(',').filter(Boolean)).pipe(z.array(item).min(1).max(20));

export const PageQuery = { limit: z.coerce.number().int().min(1).max(100).default(50), cursor: z.string().max(500).optional() };
export const page = <T extends z.ZodType>(item: T) => z.strictObject({ items: z.array(item), nextCursor: z.string().nullable() });

export const FieldError = z.strictObject({ path: z.string(), message: z.string() });
export const Problem = z.strictObject({
  type: z.string(),
  title: z.string(),
  status: z.int(),
  code: z.string(),
  requestId: z.string(),
  errors: z.array(FieldError),
});
export type Problem = z.infer<typeof Problem>;

/** A person as shown next to their work. */
export const Person = z.strictObject({ id: Id, name: z.string() });
export type Person = z.infer<typeof Person>;
