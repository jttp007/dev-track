import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../generated/prisma/client.ts';
import { config } from './config.ts';

export const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.DATABASE_URL, max: 10, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30_000 }),
});

export { Prisma };
export type Tx = Prisma.TransactionClient;
export type Db = Tx | typeof db;

/** One use case, one transaction. Services own it; repositories only take the client they are given. */
export const transaction = <T>(run: (tx: Tx) => Promise<T>): Promise<T> => db.$transaction(run, { maxWait: 5000, timeout: 20_000 });

/** DATE columns arrive as UTC midnight. */
export const toDay = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);
export const fromDay = (value: string) => new Date(`${value}T00:00:00Z`);
export const fromDayOrNull = (value: string | null) => (value ? fromDay(value) : null);

export const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
