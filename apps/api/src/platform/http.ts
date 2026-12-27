import express, { type Request, type Response, type Router } from 'express';
import type { z } from 'zod';
import type { Role } from '@devtrack/shared';
import type { Ctx, User } from './context.ts';
import { AppError, fromZod } from './errors.ts';

/** Handlers may return Date where the contract has an ISO string; the JSON step converts it. */
type Loose<T> = T extends string ? T | Date : T extends (infer U)[] ? Loose<U>[] : T extends object ? { [K in keyof T]: Loose<T[K]> } : T;

export interface Session { id: string; user: User }
export interface Input<P, Q, B> { params: P; query: Q; body: B; req: Request; res: Response; requestId: string; now: Date }

/** `public`: no session. `token`: a machine with an ingestion token, limited to one project. `user`: any signed-in person. A role: a member of the workspace in the path with at least that role. */
type Access = 'public' | 'token' | 'user' | Role;
export interface Machine { ctx: Ctx; project: { id: string; key: string } }
type Extra<A extends Access> = A extends 'public' ? object : A extends 'token' ? Machine : A extends 'user' ? { session: Session } : { session: Session; ctx: Ctx };

export interface RouteDef<A extends Access = Access> {
  method: 'get' | 'post' | 'patch' | 'delete';
  path: string;
  access: A;
  summary: string;
  tag: string;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  response?: z.ZodType;
  status?: number;
  /** For the few answers that are not JSON. */
  contentType?: string;
  /** Counts attempts per client address on endpoints that accept secrets. */
  limited?: boolean;
}
export interface Route extends RouteDef { handle: (input: never) => Promise<unknown> }

type Out<S> = S extends z.ZodType ? z.output<S> : undefined;
export function route<A extends Access, P extends z.ZodType | undefined = undefined, Q extends z.ZodType | undefined = undefined, B extends z.ZodType | undefined = undefined, R extends z.ZodType | undefined = undefined>(
  def: Omit<RouteDef<A>, 'params' | 'query' | 'body' | 'response'> & { params?: P; query?: Q; body?: B; response?: R },
  handle: (input: Input<Out<P>, Out<Q>, Out<B>> & Extra<A>) => Promise<R extends z.ZodType ? Loose<z.output<R>> : void>,
): Route {
  return { ...def, handle } as unknown as Route;
}

const jsonParser = express.json({ limit: '256kb', strict: true, inflate: false, type: 'application/json' });
const parseBody = (req: Request, res: Response) =>
  new Promise<void>((resolve, reject) => {
    if (!req.is('application/json')) return reject(new AppError(415, 'unsupported_media_type', 'Send the request as JSON'));
    jsonParser(req, res, (error?: unknown) => {
      if (!error) return resolve();
      const status = (error as { status?: number }).status;
      reject(status === 413 ? new AppError(413, 'too_large', 'The request is too large') : new AppError(400, 'invalid_request', 'The request is not valid JSON'));
    });
  });

export interface Guards {
  limit(req: Request): Promise<void>;
  authenticate(req: Request, now: Date): Promise<Session>;
  authenticateToken(req: Request, requestId: string, now: Date): Promise<Machine>;
  /** A limit on the total rate of one person. */
  pace(session: Session): Promise<void>;
  authorize(session: Session, workspaceId: string, needed: Role, requestId: string, now: Date): Promise<Ctx>;
  /** After every successful change in a workspace. */
  changed(workspaceId: string): Promise<unknown>;
}

/** Order: limit, identify, authorize, then read the body. Strangers cannot make the server parse anything. */
export function mount(router: Router, routes: Route[], guards: Guards): void {
  for (const def of routes) {
    router[def.method](def.path, async (req, res) => {
      const now = new Date();
      const requestId = res.locals.requestId as string;
      res.locals.route = `${def.method.toUpperCase()} ${def.path}`;
      // Machines carry their token in a header that a browser never adds by itself, so forged requests are no danger there.
      if (def.method !== 'get' && def.access !== 'token' && req.get('x-requested-with') !== 'devtrack') {
        throw new AppError(403, 'forbidden', 'The X-Requested-With header is missing');
      }
      if (def.limited) await guards.limit(req);
      let session: Session | undefined;
      let ctx: Ctx | undefined;
      let project: Machine['project'] | undefined;
      if (def.access === 'token') {
        ({ ctx, project } = await guards.authenticateToken(req, requestId, now));
        res.locals.workspaceId = ctx.workspace.id;
      } else if (def.access !== 'public') {
        session = await guards.authenticate(req, now);
        await guards.pace(session);
      }
      if (session && def.access !== 'user' && def.access !== 'public' && def.access !== 'token') {
        ctx = await guards.authorize(session, String(req.params.workspaceId), def.access, requestId, now);
        res.locals.workspaceId = ctx.workspace.id;
      }
      const params = check(def.params, req.params, 'params');
      const query = check(def.query, { ...req.query }, 'query');
      if (def.body) await parseBody(req, res);
      const body = check(def.body, req.body, 'body');
      const result = await def.handle({ params, query, body, req, res, requestId, now, session, ctx, project } as never);
      if (ctx && def.method !== 'get') await guards.changed(ctx.workspace.id);
      if (res.headersSent) return;
      if (!def.response) return void res.status(204).end();
      // Parsing the response keeps the contract honest and stops extra fields from leaking.
      res.status(def.status ?? 200).json(def.response.parse(JSON.parse(JSON.stringify(result))));
    });
  }
}

function check(schema: z.ZodType | undefined, value: unknown, part: 'params' | 'query' | 'body'): unknown {
  if (!schema) return undefined;
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  // A malformed ID in the path cannot name anything, so it is "not found".
  if (part === 'params') throw new AppError(404, 'not_found', 'Not found');
  throw fromZod(parsed.error, part === 'query' ? 400 : 422);
}
