import { dateIn, type ActorType, type Role } from '@devtrack/shared';

/** Who acts, where and when. The seed supplies its own clock, so its history obeys the same rules as real use. */
export interface Ctx {
  requestId: string;
  now: Date;
  actor: { type: ActorType; id: string | null };
  workspace: { id: string; slug: string; role: Role; timeZone: string };
  /** Set by the seed: invented history is recorded but not announced. */
  quiet?: boolean;
}

export interface User { id: string; name: string; email: string }

/** Today's date in the workspace, which decides what is overdue. */
export const today = (ctx: Ctx) => dateIn(ctx.now, ctx.workspace.timeZone);

export function actingUser(ctx: Ctx): string {
  if (!ctx.actor.id) throw new Error('This operation needs a person as the actor');
  return ctx.actor.id;
}
