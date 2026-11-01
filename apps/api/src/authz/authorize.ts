import type { Channel, Role } from '@vinacon/shared';
import type { Scope } from '@vinacon/shared';
import { ERROR_CODES, MESSAGES } from '@vinacon/shared';
import { ApiError } from '../db/errors';
import type { RequestCtx } from './context';
import { hasHistoricalCrewOfTaskScope, hasHistoricalQcScope, roleIsEffective, scopeAllows } from './scopes';

type Actor = { role: Role; channels: Channel[]; scope: Scope };
type AuthDef = { actors: 'PUBLIC' | 'ANY' | Actor[]; offline?: boolean } | { actors: 'ANY' | Actor[]; offline?: boolean };
type AuthorizationKind = 'COMMAND' | 'QUERY';

export async function authorize(
  ctx: RequestCtx | null,
  def: AuthDef,
  input: unknown,
  code: string,
  kind: AuthorizationKind,
): Promise<void> {
  if (def.actors === 'PUBLIC') return;
  if (!ctx) throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
  if (ctx.lockedSync && def.offline !== true) throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
  if (ctx.mustChangePassword && !ctx.lockedSync && !['AUTH_CHANGE_PASSWORD', 'AUTH_LOGOUT', 'ME'].includes(code)) {
    throw new ApiError('PASSWORD_CHANGE_REQUIRED', ERROR_CODES.PASSWORD_CHANGE_REQUIRED);
  }
  if (def.actors === 'ANY') return;

  let eligibleQueryActor = false;
  for (const actor of def.actors) {
    if (!actor.channels.includes(ctx.channel)) continue;
    if (kind === 'QUERY' && await roleIsEffective(ctx, actor.role)) eligibleQueryActor = true;
    if (ctx.lockedSync && code === 'ISSUE_CREATE' && actor.role !== 'CREW_LEADER' && actor.role !== 'QC') continue;
    if (code === 'REVIEW_REQUEST_DECIDE' && ctx.channel === 'MOBILE' && inputDecision(input) !== 'KEEP') continue;
      const hasCurrentScope = await scopeAllows(ctx, actor.role, actor.scope, input);
      const inputRecord = typeof input === 'object' && input !== null ? input as Record<string, unknown> : {};
      const allowsHistoricalCrewScope = code === 'PROGRESS_UPDATE'
        || (code === 'ISSUE_CREATE' && typeof inputRecord.clientUuid === 'string')
        || ((code === 'TASK_REPORT_DONE' || code === 'TASK_REPORT_FIXED') && typeof inputRecord.deviceTime === 'string');
      const hasHistoricalOfflineScope = !hasCurrentScope
        && allowsHistoricalCrewScope
        && def.offline === true
        && ctx.channel === 'MOBILE'
        && await hasHistoricalCrewOfTaskScope(ctx, actor.role, inputRecord);
      const allowsHistoricalQcScope = code === 'INSPECTION_RECORD'
        || code === 'PHOTO_UPLOAD'
        || (code === 'ISSUE_CREATE' && typeof inputRecord.clientUuid === 'string');
      const hasHistoricalQcAccess = !hasCurrentScope
        && allowsHistoricalQcScope
        && def.offline === true
        && ctx.channel === 'MOBILE'
        && await hasHistoricalQcScope(ctx, actor.role, inputRecord);
      if (!hasCurrentScope && !hasHistoricalOfflineScope && !hasHistoricalQcAccess) continue;
    if (kind === 'QUERY' && code === 'ISSUE' && actor.role === 'CREW_LEADER' && !await crewLeaderCanSeeIssue(ctx, input)) continue;
    ctx.actingRole = actor.role;
    return;
  }
  if (kind === 'QUERY' && eligibleQueryActor) throw new ApiError('NOT_FOUND', ERROR_CODES.NOT_FOUND);
  throw new ApiError('FORBIDDEN', MESSAGES.FORBIDDEN);
}

function inputDecision(input: unknown): unknown {
  return typeof input === 'object' && input !== null && !Array.isArray(input)
    ? (input as Record<string, unknown>).decision
    : undefined;
}

async function crewLeaderCanSeeIssue(ctx: RequestCtx, input: unknown): Promise<boolean> {
  return await scopeAllows(ctx, 'CREW_LEADER', 'CREW_OF_TASK', input)
    || await scopeAllows(ctx, 'CREW_LEADER', 'ISSUE_REPORTER', input)
    || await scopeAllows(ctx, 'CREW_LEADER', 'ISSUE_HANDLER', input);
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
