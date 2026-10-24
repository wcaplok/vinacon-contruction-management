import type { Channel, Role } from '@vinacon/shared';
import type { Scope } from '@vinacon/shared';
import { ERROR_CODES, MESSAGES } from '@vinacon/shared';
import { ApiError } from '../db/errors';
import type { RequestCtx } from './context';
import { scopeAllows } from './scopes';

type Actor = { role: Role; channels: Channel[]; scope: Scope };
type AuthDef = { actors: 'PUBLIC' | 'ANY' | Actor[]; offline?: boolean } | { actors: 'ANY' | Actor[]; offline?: boolean };

export async function authorize(
  ctx: RequestCtx | null,
  def: AuthDef,
  input: unknown,
  code: string,
): Promise<void> {
  if (def.actors === 'PUBLIC') return;
  if (!ctx) throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
  if (ctx.lockedSync && def.offline !== true) throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
  if (ctx.mustChangePassword && !ctx.lockedSync && !['AUTH_CHANGE_PASSWORD', 'AUTH_LOGOUT', 'ME'].includes(code)) {
    throw new ApiError('PASSWORD_CHANGE_REQUIRED', ERROR_CODES.PASSWORD_CHANGE_REQUIRED);
  }
  if (def.actors === 'ANY') return;

  for (const actor of def.actors) {
    if (!actor.channels.includes(ctx.channel)) continue;
    if (await scopeAllows(ctx, actor.role, actor.scope, input)) {
      ctx.actingRole = actor.role;
      return;
    }
  }
  throw new ApiError('FORBIDDEN', MESSAGES.FORBIDDEN);
}

export function requireContext(ctx: RequestCtx | null): RequestCtx {
  if (!ctx) throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
  return ctx;
}

export function actionContext(ctx: RequestCtx): { accountId: number; actingRole: Role | 'SYSTEM' } {
  if (ctx.actingRole) return { accountId: ctx.accountId, actingRole: ctx.actingRole };
  const role = [...ctx.projects.values()].flatMap((project) => [...project.roles]).find((item) => item !== 'ADMIN');
  return { accountId: ctx.accountId, actingRole: role ?? (ctx.isAdmin ? 'ADMIN' : 'SYSTEM') };
}
