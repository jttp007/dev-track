import { randomUUID } from 'node:crypto';
import { connect } from 'amqplib';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { Comment, NotificationPage, Overview, ReportDetail, Task } from '@devtrack/shared';
import type { Consumer, Message } from '../src/platform/broker.ts';
import { proxy } from './proxy.ts';

// Real RabbitMQ, Redis and Mailpit, each behind a proxy that a test can close. The configuration is read on import.
const rabbitUrl = process.env.RABBITMQ_URL!;
const [rabbit, redisServer, smtp] = await Promise.all([proxy(rabbitUrl), proxy(process.env.REDIS_URL!), proxy(process.env.SMTP_URL!)]);
Object.assign(process.env, { RABBITMQ_URL: rabbit.url, REDIS_URL: redisServer.url, SMTP_URL: smtp.url });
const { db } = await import('../src/platform/db.ts');
const { redis } = await import('../src/platform/redis.ts');
const { queue, closeQueues, enqueue } = await import('../src/platform/jobs.ts');
const { deadQueueName, queueName, retryDead } = await import('../src/platform/broker.ts');
const { runWorker } = await import('../src/run-worker.ts');
const { consumers } = await import('../src/consumers.ts');
const notifications = await import('../src/modules/notifications/service.ts');
const { join, makeProject, makeSprint, makeTask, owner } = await import('./helpers.ts');
type Client = Awaited<ReturnType<typeof owner>>;

const MAILPIT = process.env.TEST_MAILPIT_URL ?? 'http://127.0.0.1:8025';
const mailTo = async (email: string) => {
  const { messages } = (await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json()) as { messages: { ID: string; Subject: string }[] };
  return messages;
};
const mailText = async (id: string) => ((await (await fetch(`${MAILPIT}/api/v1/message/${id}`)).json()) as { Text: string }).Text;
const eventually = <T>(check: () => Promise<T>) => vi.waitFor(check, { timeout: 15_000, interval: 100 });
const inbox = async (c: Client) => (await c.ok<NotificationPage>('GET', '/notifications')).items;
const published = async (ws: string) => (await db.outboxMessage.count({ where: { publishedAt: null, eventId: { in: (await db.activityEvent.findMany({ where: { workspaceId: ws }, select: { id: true } })).map((e) => e.id) } } })) === 0;
const messageOf = async (where: { workspaceId: string; type: string }): Promise<Message> => {
  const e = await db.activityEvent.findFirstOrThrow({ where, orderBy: { seq: 'desc' } });
  return { id: e.id, seq: String(e.seq), type: e.type as Message['type'], workspaceId: e.workspaceId, projectId: e.projectId, entity: { type: e.entityType, id: e.entityId, label: e.entityLabel }, actor: { type: e.actorType, id: e.actorId }, requestId: e.requestId, data: e.data as Message['data'], occurredAt: e.occurredAt.toISOString() };
};

/** A consumer that a test can break. */
let failing = false;
let attempts = 0;
const seen: Message[] = [];
const probe: Consumer = { name: 'probe', patterns: ['team.created'], handle: async (m) => { attempts++; if (failing) throw new Error('broken on purpose'); seen.push(m); } };
consumers.push(probe);

let stop: () => Promise<void>;
let boss: Client;
let mate: Client;
let projectId: string;
beforeAll(async () => {
  // Leftovers of an earlier run point at records that no longer exist.
  const direct = await connect(rabbitUrl);
  const channel = await direct.createChannel();
  for (const { name } of consumers) for (const q of [queueName(name), deadQueueName(name)]) await channel.deleteQueue(q);
  await direct.close();
  for (const name of ['email', 'reports', 'index', 'schedule'] as const) await queue(name).obliterate({ force: true });
  boss = await owner();
  mate = await join(boss, 'MEMBER', 'Luis Vega');
  projectId = (await makeProject(boss)).id;
  stop = await runWorker();
});
afterAll(async () => {
  await stop();
  await closeQueues();
  await Promise.all([rabbit.down(), smtp.down()]);
  redis.disconnect();
  await redisServer.down();
});

test('the assistant\'s index follows every edit', async () => {
  const task = await makeTask(boss, projectId, { title: 'First words' });
  const second = await boss.ok<Task>('PATCH', `/tasks/${task.id}`, { title: 'Second words', version: task.version });
  await boss.ok('PATCH', `/tasks/${task.id}`, { title: 'Third words', version: second.version });
  const comment = await boss.ok<Comment>('POST', `/tasks/${task.id}/comments`, { body: 'Soon gone' });
  const indexed = async (sourceId: string) => (await db.aiChunk.findMany({ where: { sourceId } })).map((c) => c.content);
  await eventually(async () => expect(await indexed(comment.id)).toHaveLength(1));
  await boss.ok('DELETE', `/comments/${comment.id}`);
  await eventually(async () => expect([await indexed(task.id), await indexed(comment.id)]).toEqual([[`${task.key}: Third words`], []]));
});

describe('notifications', () => {
  test('an assignment reaches the assignee in the application and by email, and nobody is told about their own actions', async () => {
    const task = await makeTask(boss, projectId, { title: 'Write the guide', assigneeId: mate.me.id });
    await makeTask(boss, projectId, { assigneeId: boss.me.id });
    await eventually(async () => expect(await inbox(mate)).toMatchObject([{ kind: 'assigned', title: `Ana Torres assigned ${task.key} to you`, detail: 'Write the guide', link: `tasks/${task.key}`, readAt: null }]));
    const [mail] = await eventually(async () => { const found = await mailTo(mate.me.email); expect(found.some((m) => m.Subject.includes(task.key))).toBe(true); return found; });
    expect(await mailText(mail!.ID)).toContain(`/tasks/${task.key}`);
    await eventually(async () => expect(await published(boss.ws)).toBe(true));
    expect((await inbox(boss)).filter((n) => n.kind === 'assigned')).toEqual([]);

    const page = await mate.ok<NotificationPage>('GET', '/notifications?unread=true');
    await mate.ok('POST', '/notifications/read', { ids: [page.items[0]!.id] });
    expect((await mate.ok<NotificationPage>('GET', '/notifications')).unreadCount).toBe(page.unreadCount - 1);
  });

  test('a mention tells the mentioned person, and an edit tells only the newly mentioned one', async () => {
    const third = await join(boss, 'MEMBER', 'Aisha Khan');
    const task = await makeTask(boss, projectId);
    const at = (c: Client) => `@[${c.me.name}](${c.me.id})`;
    const comment = await boss.ok<Comment>('POST', `/tasks/${task.id}/comments`, { body: `${at(mate)} have a look` });
    await eventually(async () => expect((await inbox(mate)).filter((n) => n.title === `Ana Torres mentioned you on ${task.key}`)).toHaveLength(1));
    await boss.ok('PATCH', `/comments/${comment.id}`, { body: `${at(mate)} ${at(third)} have a look` });
    await eventually(async () => expect((await inbox(third)).map((n) => n.kind)).toContain('mentioned'));
    expect((await inbox(mate)).filter((n) => n.title.endsWith(`on ${task.key}`))).toHaveLength(1);
  });

  test('the same message twice creates one notification and one email', async () => {
    const person = await join(boss, 'MEMBER', 'Tom Becker');
    await makeTask(boss, projectId, { assigneeId: person.me.id });
    const mails = async () => (await mailTo(person.me.email)).filter((m) => m.Subject.includes('assigned'));
    await eventually(async () => expect(await mails()).toHaveLength(1));
    const message = await messageOf({ workspaceId: boss.ws, type: 'task.created' });
    await Promise.all([notifications.handle(message), notifications.handle(message)]);
    await new Promise((r) => setTimeout(r, 500));
    expect([(await inbox(person)).length, (await mails()).length]).toEqual([1, 1]);
  });

  test('a crash after saving the notification and before adding the email does not lose the email', async () => {
    const person = await join(boss, 'MEMBER', 'Yuki Sato');
    // The state such a crash leaves behind: the row exists, the job does not, and the message was never acknowledged.
    const task = await makeTask(boss, projectId, { assigneeId: person.me.id });
    await eventually(async () => expect((await mailTo(person.me.email)).some((m) => m.Subject.includes(task.key))).toBe(true));
    const message = { ...(await messageOf({ workspaceId: boss.ws, type: 'task.created' })), id: randomUUID() };
    await notifications.handle(message, false);
    expect(await inbox(person)).toHaveLength(2);
    await notifications.handle(message);
    await eventually(async () => expect((await mailTo(person.me.email)).filter((m) => m.Subject.includes(task.key))).toHaveLength(2));
    expect(await inbox(person)).toHaveLength(2);
  });

  test('emails can be turned off for one workspace', async () => {
    const person = await join(boss, 'MEMBER', 'Marta Ruiz');
    expect(await person.ok('PATCH', '/notification-settings', { email: false })).toEqual({ email: false });
    await makeTask(boss, projectId, { assigneeId: person.me.id });
    await eventually(async () => expect(await inbox(person)).toHaveLength(1));
    expect((await mailTo(person.me.email)).every((m) => m.Subject.includes('invited'))).toBe(true);
  });

  test('an invitation email holds a working link, and no token is in any event or job', async () => {
    const guest = await (await import('./helpers.ts')).signUp('Nora Lind');
    const { link } = await boss.ok<{ link: string }>('POST', '/invitations', { email: guest.me.email, role: 'MEMBER' });
    const [mail] = await eventually(async () => { const found = await mailTo(guest.me.email); expect(found).toHaveLength(1); return found; });
    const token = /invite#(\S+)/.exec(await mailText(mail!.ID))![1]!;
    const copied = link.split('#')[1]!;
    const preview = (t: string) => guest.send('POST', '/invitations/preview', { token: t });
    expect([(await preview(token)).status, (await preview(copied)).status]).toEqual([200, 200]);
    const jobs = JSON.stringify(await queue('email').getJobs(['completed', 'waiting', 'active', 'failed', 'delayed']));
    const history = JSON.stringify((await db.activityEvent.findMany({ where: { workspaceId: boss.ws } })).map((e) => e.data));
    for (const secret of [token, copied]) expect(jobs.includes(secret) || history.includes(secret)).toBe(false);
    expect((await guest.send('POST', '/invitations/accept', { token })).status).toBe(200);
    expect((await preview(copied)).status).toBe(404);
  });

  test('a due-date reminder comes once per local day, even from two workers, and not before eight in the morning', async () => {
    const chief = await owner('Asia/Tokyo');
    const project = await makeProject(chief);
    await makeTask(chief, project.id, { assigneeId: chief.me.id, dueDate: '2027-03-10' });
    await makeTask(chief, project.id, { assigneeId: chief.me.id, dueDate: '2027-03-08' });
    const due = async () => (await inbox(chief)).filter((n) => n.kind === 'due').map((n) => n.title);
    await notifications.remind(new Date('2027-03-09T22:30:00Z'), randomUUID()); // 07:30 on the 10th in Tokyo.
    expect(await due()).toEqual([]);
    const morning = new Date('2027-03-09T23:30:00Z');
    await Promise.all([notifications.remind(morning, randomUUID()), notifications.remind(morning, randomUUID())]);
    await notifications.remind(new Date('2027-03-10T09:00:00Z'), randomUUID());
    expect(await due()).toEqual(['You have 1 task due today and 1 task overdue']);
    await notifications.remind(new Date('2027-03-11T00:00:00Z'), randomUUID());
    expect(await due()).toEqual(['You have 2 tasks overdue', 'You have 1 task due today and 1 task overdue']);
  });
});

describe('reports', () => {
  test('are accepted at once, built in the background, and match the project', async () => {
    const project = await makeProject(boss);
    const sprint = await makeSprint(boss, project.id);
    await makeTask(boss, project.id, { title: '=SUM(A1), "quoted"', status: 'DONE', estimate: 5, assigneeId: mate.me.id });
    await makeTask(boss, project.id, { title: 'Late', dueDate: '2020-01-01', sprintId: sprint.id });
    await makeTask(boss, project.id, { status: 'CANCELED' });
    const day = new Date().toISOString().slice(0, 10);
    const reply = await boss.send<ReportDetail>('POST', `/workspaces/${boss.ws}/reports`, { projectId: project.id, from: day, to: day });
    expect([reply.status, reply.body.status, reply.headers.get('location')]).toEqual([202, 'QUEUED', `/api/v1/workspaces/${boss.ws}/reports/${reply.body.id}`]);
    const report = await eventually(async () => { const r = await boss.ok<ReportDetail>('GET', `/reports/${reply.body.id}`); expect(r.status).toBe('READY'); return r; });
    expect(report.content).toMatchObject({ now: { tasks: 2, done: 1, overdue: 1 }, period: { created: 3, finished: 1, points: 5 }, overdue: [{ title: 'Late', date: '2020-01-01' }] });
    const csv = await fetch(`${(await import('./helpers.ts')).origin}/api/v1/workspaces/${boss.ws}/reports/${report.id}/csv`, { headers: { Cookie: boss.cookie } });
    expect(csv.headers.get('content-disposition')).toContain(`${project.key}-tasks-`);
    expect(await csv.text()).toContain(`${project.key}-1,"'=SUM(A1), ""quoted""",FEATURE,DONE`);
    await eventually(async () => expect((await inbox(boss)).filter((n) => n.kind === 'report')).toHaveLength(1));
  });
});

describe('failures', () => {
  test('a message that keeps failing goes to the dead-letter queue, others carry on, and an operator can return it', async () => {
    failing = true;
    attempts = 0;
    await boss.ok('POST', '/teams', { name: 'Broken' });
    const task = await makeTask(boss, projectId, { assigneeId: mate.me.id });
    await eventually(async () => expect((await inbox(mate)).some((n) => n.title.includes(task.key))).toBe(true));
    await eventually(async () => expect(attempts).toBe(5));
    failing = false;
    let moved = 0;
    await eventually(async () => { moved += await retryDead('probe'); expect(moved).toBe(1); });
    await eventually(async () => expect(seen.map((m) => m.entity.label)).toContain('Broken'));
  });

  test('a failing job is retried with growing delays, kept, and can be run again', async () => {
    await smtp.down();
    const person = await join(boss, 'MEMBER', 'Omar Haddad');
    const [id, notificationKey] = [`test-${randomUUID()}`, `test:${randomUUID()}`];
    await db.notification.create({ data: { workspaceId: boss.ws, userId: person.me.id, dedupeKey: notificationKey, kind: 'assigned', title: 'Kept for later', link: 'tasks' } });
    const added = await enqueue('email', id, { requestId: randomUUID(), notificationKey });
    await eventually(async () => expect(await added.getState()).toBe('failed'));
    const failed = (await queue('email').getJob(id))!;
    expect([failed.attemptsMade, failed.opts.backoff]).toMatchObject([5, { type: 'exponential' }]);
    await smtp.up();
    await failed.retry('failed', { resetAttemptsMade: true });
    await eventually(async () => expect((await mailTo(person.me.email)).map((m) => m.Subject)).toContain('Kept for later'));
  });

  test('while RabbitMQ is away people keep working, and every event is delivered when it is back', async () => {
    await rabbit.down();
    const tasks = [await makeTask(boss, projectId, { assigneeId: mate.me.id }), await makeTask(boss, projectId, { assigneeId: mate.me.id })];
    expect(await published(boss.ws)).toBe(false);
    await rabbit.up();
    await eventually(async () => {
      const titles = (await inbox(mate)).map((n) => n.title).join();
      for (const { key } of tasks) expect(titles).toContain(key);
      expect(await published(boss.ws)).toBe(true);
    });
  });

  test('while Redis is away the Overview still works, and the cache never hides a person\'s own change', async () => {
    const dueSoon = async () => (await boss.ok<Overview>('GET', '/overview')).counts.dueSoon;
    const before = await dueSoon();
    const dueDate = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    await makeTask(boss, projectId, { dueDate });
    expect(await dueSoon()).toBe(before + 1);
    expect(await redis.exists(`overview:${boss.ws}`)).toBe(1);
    await redisServer.down();
    await makeTask(boss, projectId, { dueDate });
    expect(await dueSoon()).toBe(before + 2);
    await redisServer.up();
    await eventually(async () => expect(await redis.ping()).toBe('PONG'));
  });
});
