import type { z } from 'zod';
import { dateIn, type NotificationQuery } from '@devtrack/shared';
import type { Consumer, Message } from '../../platform/broker.ts';
import { config } from '../../platform/config.ts';
import { actingUser, type Ctx } from '../../platform/context.ts';
import { decodeCursor, encodeCursor, scopeOf } from '../../platform/cursor.ts';
import { db } from '../../platform/db.ts';
import { enqueue, type JobData } from '../../platform/jobs.ts';
import { sendMail } from '../../platform/mail.ts';
import { peopleIn } from '../sprints/service.ts';
import { invitationMail } from '../workspaces/service.ts';
import * as repo from './repository.ts';

// Reading

export async function list(ctx: Ctx, { unread, cursor, limit }: z.output<typeof NotificationQuery>) {
  const user = actingUser(ctx);
  const scope = scopeOf([ctx.workspace.id, user, 'notifications', unread]);
  const [rows, unreadCount] = await Promise.all([
    repo.list(db, ctx.workspace.id, user, unread === 'true', cursor ? decodeCursor(scope, cursor)[0]! : undefined, limit + 1), repo.unreadCount(db, ctx.workspace.id, user),
  ]);
  const items = rows.slice(0, limit);
  return {
    items: items.map(({ id, kind, title, detail, link, readAt, createdAt }) => ({ id, kind, title, detail, link, readAt, createdAt })), unreadCount,
    nextCursor: rows.length > limit ? encodeCursor(scope, [items.at(-1)!.id]) : null,
  };
}
export const markRead = async (ctx: Ctx, ids: string[] | null) => { await repo.markRead(db, ctx.workspace.id, actingUser(ctx), ids, ctx.now); };
export const settings = async (ctx: Ctx) => ({ email: (await repo.settings(db, ctx.workspace.id, actingUser(ctx))).emailNotifications });
export const saveSettings = async (ctx: Ctx, email: boolean) => ({ email: (await repo.saveSettings(db, ctx.workspace.id, actingUser(ctx), email)).emailNotifications });

// Creating

interface News { kind: string; title: string; detail?: string; link: string; to: string[]; email: boolean }

/** Who should hear about an event, and what it says. Nobody is told about their own actions. */
async function newsFrom(message: Message): Promise<News | null> {
  const { type, data, entity, actor, workspaceId } = message;
  const others = (ids: string[]) => ids.filter((id) => id !== actor.id);
  const who = async () => (actor.id && (await repo.nameOf(db, actor.id))) || 'DevTrack';
  const task = async () => ({ detail: (await repo.taskTitle(db, workspaceId, entity.id)) ?? '', link: `tasks/${entity.label}` });
  switch (type) {
    case 'task.created':
    case 'task.assignee_changed': {
      const assignee = (type === 'task.created' ? data.assignee : data.to) as { id: string } | null;
      const to = others(assignee ? [assignee.id] : []);
      return to.length ? { kind: 'assigned', title: `${await who()} assigned ${entity.label} to you`, ...(await task()), to, email: true } : null;
    }
    case 'comment.added':
    case 'comment.edited': {
      const to = others(data.mentionedUserIds as string[]);
      return to.length ? { kind: 'mentioned', title: `${await who()} mentioned you on ${entity.label}`, ...(await task()), to, email: true } : null;
    }
    case 'sprint.started':
      return { kind: 'sprint', title: `${entity.label} started`, link: `sprints/${entity.id}`, to: others(await peopleIn(workspaceId, entity.id)), email: false };
    case 'sprint.completed':
      return { kind: 'sprint', title: `${entity.label} is complete`, detail: `${String(data.completed)} finished, ${String(data.spilled)} spilled over`, link: `sprints/${entity.id}`, to: others(await peopleIn(workspaceId, entity.id)), email: false };
    case 'report.ready':
      return { kind: 'report', title: 'Your status report is ready', detail: entity.label, link: String(data.link), to: [String(data.requestedById)], email: false };
    default:
      return null;
  }
}

/**
 * Stores one notification per person, then asks for the emails. The order matters: if the process stops in between, the
 * message comes again, the insert changes nothing and the job is still added. The job's ID makes a second request harmless.
 */
async function deliver(news: News, at: { workspaceId: string; requestId: string; now: Date; key(userId: string): string }) {
  const people = await repo.recipients(db, at.workspaceId, news.to);
  await repo.insert(db, people.map(({ userId }) => ({ workspaceId: at.workspaceId, userId, dedupeKey: at.key(userId), kind: news.kind, title: news.title, detail: news.detail ?? '', link: news.link, createdAt: at.now })));
  if (!news.email) return;
  for (const { userId, emailNotifications } of people) if (emailNotifications) await enqueue('email', at.key(userId), { requestId: at.requestId, notificationKey: at.key(userId) });
}

export async function handle(message: Message, email = true) {
  if (message.type === 'member.invited' && email) return void (await enqueue('email', `invitation:${message.entity.id}`, { requestId: message.requestId, invitationId: message.entity.id }));
  const news = await newsFrom(message);
  if (news) await deliver({ ...news, email: news.email && email }, { workspaceId: message.workspaceId, requestId: message.requestId, now: new Date(message.occurredAt), key: (user) => `event:${message.id}:${user}` });
}
export const consumer: Consumer = {
  name: 'notifications', patterns: ['task.created', 'task.assignee_changed', 'comment.added', 'comment.edited', 'sprint.started', 'sprint.completed', 'member.invited', 'report.ready'],
  handle: (message) => handle(message),
};

const count = (n: number, what: string) => (n ? [`${n} ${n === 1 ? 'task' : 'tasks'} ${what}`] : []);
/** Runs every quarter of an hour. The key holds the local date, so each person hears once a day, however often and wherever this runs. */
export async function remind(now: Date, requestId: string) {
  for (const { id: workspaceId, timeZone } of await repo.timeZones(db)) {
    const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(now));
    if (hour < 8) continue;
    const day = dateIn(now, timeZone);
    for (const { userId, today, late } of await repo.dueWork(db, workspaceId, day)) {
      const title = `You have ${[...count(today, 'due today'), ...count(late, 'overdue')].join(' and ')}`;
      await deliver({ kind: 'due', title, link: `tasks?assigneeId=me&due=${late ? 'overdue' : 'next7'}`, to: [userId], email: true }, { workspaceId, requestId, now, key: (user) => `due:${workspaceId}:${user}:${day}` });
    }
  }
}

// Sending

export async function sendEmail(data: JobData) {
  if (data.invitationId) {
    const mail = await invitationMail(data.invitationId, new Date());
    if (!mail) return;
    await sendMail({
      to: mail.to, subject: `${mail.inviter} invited you to ${mail.workspace} on DevTrack`,
      text: `${mail.inviter} invited you to join ${mail.workspace} on DevTrack.\n\nOpen this link to accept. It works until ${mail.expiresAt.toISOString().slice(0, 10)}:\n${mail.link}\n\nIf you did not expect this, you can ignore it.\n`,
    });
    return;
  }
  const notification = await repo.byKey(db, data.notificationKey!);
  if (!notification || notification.member.removedAt) return;
  const { user, workspace } = notification.member;
  await sendMail({
    to: user.email, subject: notification.title,
    text: `${notification.title}${notification.detail && `\n${notification.detail}`}\n\n${config.WEB_ORIGIN}/w/${workspace.slug}/${notification.link}\n\nYou receive this as a member of ${workspace.name}. You can turn emails off on the notifications page.\n`,
  });
}
