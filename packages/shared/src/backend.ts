import { z } from 'zod';
import { DateOnly, Id, page, PageQuery, Person, Timestamp } from './common.ts';
import { ReportStatus, TaskStatus, TaskType } from './enums.ts';
import { daysBetween } from './time.ts';

// Notifications

export const Notification = z.strictObject({
  id: Id, kind: z.string(), title: z.string(), detail: z.string(),
  /** Path inside the workspace, for example "tasks/WEB-12". */
  link: z.string(),
  readAt: Timestamp.nullable(), createdAt: Timestamp,
});
export type Notification = z.infer<typeof Notification>;
export const NotificationQuery = z.strictObject({ unread: z.enum(['true', 'false']).default('false'), ...PageQuery });
export const NotificationPage = page(Notification).extend({ unreadCount: z.int() });
export type NotificationPage = z.infer<typeof NotificationPage>;
/** `null` marks all of them. */
export const MarkRead = z.strictObject({ ids: z.array(Id).min(1).max(100).nullable() });
export const NotificationSettings = z.strictObject({ email: z.boolean() });
export type NotificationSettings = z.infer<typeof NotificationSettings>;

// Project status reports. They are built in the background, so a request is answered before the report exists.

const ReportTask = z.strictObject({ key: z.string(), title: z.string(), type: TaskType, assignee: z.string().nullable(), date: DateOnly });
export const ReportContent = z.strictObject({
  /** The state of the project at the moment the report was built. */
  now: z.strictObject({ tasks: z.int(), done: z.int(), overdue: z.int(), openByStatus: z.array(z.strictObject({ status: TaskStatus, count: z.int() })) }),
  period: z.strictObject({ created: z.int(), finished: z.int(), points: z.int() }),
  finished: z.array(ReportTask),
  overdue: z.array(ReportTask),
  milestones: z.array(z.strictObject({ name: z.string(), dueDate: DateOnly.nullable(), completed: z.boolean(), taskCount: z.int(), doneCount: z.int() })),
  sprints: z.array(z.strictObject({ name: z.string(), plannedPoints: z.int(), completedPoints: z.int() })),
});
export type ReportContent = z.infer<typeof ReportContent>;
export const Report = z.strictObject({
  id: Id, projectId: Id, status: ReportStatus, from: DateOnly, to: DateOnly, requestedBy: Person, createdAt: Timestamp, finishedAt: Timestamp.nullable(),
});
export type Report = z.infer<typeof Report>;
export const ReportDetail = Report.extend({ content: ReportContent.nullable() });
export type ReportDetail = z.infer<typeof ReportDetail>;
export const ReportList = z.strictObject({ items: z.array(Report) });
export type ReportList = z.infer<typeof ReportList>;
export const ReportQuery = z.strictObject({ projectId: Id });
export const CreateReport = z.strictObject({ projectId: Id, from: DateOnly, to: DateOnly })
  .refine((r) => r.to >= r.from, { message: 'The end must not be before the start', path: ['to'] })
  .refine((r) => daysBetween(r.from, r.to) <= 366, { message: 'Choose a period of at most one year', path: ['to'] });
