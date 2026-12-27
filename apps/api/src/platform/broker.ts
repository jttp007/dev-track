import { setTimeout as sleep } from 'node:timers/promises';
import { connect, type Channel, type ChannelModel, type ConfirmChannel, type ConsumeMessage } from 'amqplib';
import type { ActorType, EventType } from '@devtrack/shared';
import { config } from './config.ts';
import { db } from './db.ts';
import { logger } from './logger.ts';
import { eventsHandled } from './metrics.ts';

/** A fact that already happened, as consumers receive it. */
export interface Message {
  id: string;
  seq: string;
  type: EventType;
  workspaceId: string;
  projectId: string | null;
  entity: { type: string; id: string; label: string };
  actor: { type: ActorType; id: string | null };
  requestId: string;
  data: Record<string, unknown>;
  occurredAt: string;
}
/** Messages can arrive twice and out of order, so `handle` must tolerate both. */
export interface Consumer { name: string; patterns: string[]; handle(message: Message): Promise<void> }

const EXCHANGE = `${config.QUEUE_PREFIX}.events`;
const DEAD = `${config.QUEUE_PREFIX}.dead`;
export const queueName = (consumer: string) => `${config.QUEUE_PREFIX}.${consumer}`;
export const deadQueueName = (consumer: string) => `${queueName(consumer)}.dead`;
const ATTEMPTS = 5;
const FIRST_DELAY = config.NODE_ENV === 'test' ? 20 : 1000;

/** The publisher declares every queue too: a fact published before its queue exists would be lost. */
async function declare(channel: Channel, consumers: Consumer[]) {
  await channel.assertExchange(EXCHANGE, 'topic', { durable: true });
  await channel.assertExchange(DEAD, 'direct', { durable: true });
  for (const { name, patterns } of consumers) {
    await channel.assertQueue(deadQueueName(name), { durable: true, arguments: { 'x-queue-type': 'quorum' } });
    await channel.bindQueue(deadQueueName(name), DEAD, name);
    await channel.assertQueue(queueName(name), { durable: true, arguments: { 'x-queue-type': 'quorum', 'x-dead-letter-exchange': DEAD, 'x-dead-letter-routing-key': name } });
    for (const pattern of patterns) await channel.bindQueue(queueName(name), EXCHANGE, pattern);
  }
}

export interface Broker {
  connected(): boolean;
  /** Resolves when the broker has stored every message. */
  publish(messages: Message[]): Promise<void>;
  /** Messages that wait in a queue. */
  depth(queue: string): Promise<number>;
  stop(): Promise<void>;
}

/** `active` are the consumers this process runs; `all` are the ones that exist. Reconnects by itself. */
export async function startBroker(all: Consumer[], active = all): Promise<Broker> {
  let publisher: ConfirmChannel | null = null;
  let stopping = false;
  const busy = new Set<Promise<void>>();

  async function deliver(channel: Channel, consumer: Consumer, raw: ConsumeMessage) {
    const message = JSON.parse(raw.content.toString()) as Message;
    const log = logger.child({ consumer: consumer.name, eventId: message.id, type: message.type, requestId: message.requestId });
    for (let attempt = 1; ; attempt++) {
      try {
        await consumer.handle(message);
        channel.ack(raw);
        eventsHandled.inc({ consumer: consumer.name, result: 'handled' });
        return log.info('event handled');
      } catch (error) {
        // Not acknowledged: the broker delivers it again when this process or its successor is back.
        if (stopping || publisher === null) return;
        log.warn({ err: error, attempt }, 'event failed');
        if (attempt === ATTEMPTS) {
          eventsHandled.inc({ consumer: consumer.name, result: 'dead' });
          return channel.nack(raw, false, false);
        }
        await sleep(FIRST_DELAY * 2 ** (attempt - 1));
        // While the database is away nothing can succeed, so waiting for it does not use up attempts.
        while (!stopping && !(await db.$queryRaw`SELECT 1`.then(() => true, () => false))) await sleep(FIRST_DELAY * 2);
      }
    }
  }

  const connection = await connect(config.RABBITMQ_URL, {
    timeout: 5000,
    recovery: {
      initialDelay: 200, maxDelay: 5000, waitForConnect: false,
      setup: async (model: ChannelModel) => {
        const channel = await model.createConfirmChannel();
        channel.on('error', (error) => logger.warn({ err: error }, 'publisher channel failed'));
        channel.on('close', () => { publisher = null; });
        await declare(channel, all);
        publisher = channel;
        for (const consumer of active) {
          const own = await model.createChannel();
          own.on('error', (error) => logger.warn({ err: error, consumer: consumer.name }, 'consumer channel failed'));
          await own.prefetch(10);
          await own.consume(queueName(consumer.name), (raw) => {
            if (!raw || stopping) return;
            const work = deliver(own, consumer, raw).catch((error: unknown) => logger.warn({ err: error, consumer: consumer.name }, 'delivery was interrupted')).finally(() => busy.delete(work));
            busy.add(work);
          });
        }
        logger.info({ consumers: active.map((c) => c.name) }, 'connected to RabbitMQ');
      },
    },
  });
  connection.on('error', () => undefined);
  connection.on('disconnect', (error) => {
    publisher = null;
    logger.warn({ err: error }, 'RabbitMQ is unavailable; events wait in the outbox');
  });
  connection.on('connect-failed', () => { publisher = null; });

  return {
    connected: () => publisher !== null,
    depth: async (name) => (publisher ? (await publisher.checkQueue(name)).messageCount : 0),
    async publish(messages) {
      const channel = publisher;
      if (!channel) throw new Error('RabbitMQ is not connected');
      for (const message of messages) {
        channel.publish(EXCHANGE, message.type, Buffer.from(JSON.stringify(message)), { persistent: true, contentType: 'application/json', messageId: message.id });
      }
      const timeout = new AbortController();
      try {
        await Promise.race([channel.waitForConfirms(), sleep(10_000, undefined, { signal: timeout.signal }).then(() => { throw new Error('RabbitMQ did not confirm in time'); })]);
      } finally {
        timeout.abort();
      }
    },
    async stop() {
      stopping = true;
      await Promise.race([Promise.allSettled(busy), sleep(8000)]);
      await connection.close().catch(() => undefined);
    },
  };
}

/** Moves messages that failed for good back to their consumer. Returns how many. */
export async function retryDead(consumer: string): Promise<number> {
  const connection = await connect(config.RABBITMQ_URL);
  try {
    const channel = await connection.createConfirmChannel();
    let moved = 0;
    for (let { messageCount } = await channel.checkQueue(deadQueueName(consumer)); messageCount > 0; messageCount--) {
      const message = await channel.get(deadQueueName(consumer));
      if (!message) break;
      channel.sendToQueue(queueName(consumer), message.content, { persistent: true, contentType: 'application/json', messageId: message.properties.messageId as string });
      await channel.waitForConfirms();
      channel.ack(message);
      moved++;
    }
    await channel.close();
    return moved;
  } finally {
    await connection.close();
  }
}
