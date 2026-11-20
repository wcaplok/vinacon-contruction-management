import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { MESSAGES, type CommandResult } from '@vinacon/shared';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { ApiError } from '../db/errors';
import { loadProjectAccess } from '../auth/session';
import type { CommandHandler } from './types';

export interface LoginResponse {
  token: string;
  me: {
    accountId: number;
    fullName: string;
    phone: string;
    jobTitle: string | null;
    isAdmin: boolean;
    mustChangePassword: boolean;
    channel: 'WEB' | 'MOBILE';
    projects: Array<{
      id: number;
      code: string;
      name: string;
      status: string;
      roles: string[];
      crewIds: number[];
      areaIds: number[];
    }>;
  };
}

type LoginOutcome =
  | { failure: 'LOGIN_FAILED' | 'LOGIN_THROTTLED' | 'ACCOUNT_LOCKED' | 'WRONG_CHANNEL_ADMIN' | 'WRONG_CHANNEL_LEADER' }
  | { token: string; accountId: number; sessionId: string; fullName: string; phone: string; jobTitle: string | null; isAdmin: boolean; mustChangePassword: boolean };

export const AUTH_LOGIN: CommandHandler<'AUTH_LOGIN'> = async (_ctx, input): Promise<LoginResponse> => {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const outcome = await withAction({ accountId: null, actingRole: 'SYSTEM' }, 'LOGIN', async (trx): Promise<LoginOutcome> => {
    const account = await trx
      .selectFrom('account')
      .select(['id', 'phone', 'full_name', 'job_title', 'is_admin', 'status', 'password_hash', 'must_change_password', 'failed_login_count', 'login_blocked_until'])
      .where('phone', '=', input.phone)
      .forUpdate()
      .executeTakeFirst();
    if (!account) return { failure: 'LOGIN_FAILED' };
    if (account.login_blocked_until && account.login_blocked_until.getTime() > Date.now()) return { failure: 'LOGIN_THROTTLED' };
    if (!(await bcrypt.compare(input.password, account.password_hash))) {
      const failedCount = Number(account.failed_login_count) + 1;
      if (failedCount >= 5) {
        await trx.updateTable('account').set({ failed_login_count: 0, login_blocked_until: new Date(Date.now() + 15 * 60_000) }).where('id', '=', account.id).execute();
        return { failure: 'LOGIN_THROTTLED' };
      }
      await trx.updateTable('account').set({ failed_login_count: failedCount }).where('id', '=', account.id).execute();
      return { failure: 'LOGIN_FAILED' };
    }
    if (account.status === 'LOCKED') return { failure: 'ACCOUNT_LOCKED' };

    const accountId = Number(account.id);
    const projectMember = await trx
      .selectFrom('project_member')
      .select('id')
      .where('account_id', '=', String(accountId))
      .where('valid_to', 'is', null)
      .executeTakeFirst();
    const leader = await trx
      .selectFrom('crew_member as member')
      .innerJoin('crew as crew', 'crew.id', 'member.crew_id')
      .innerJoin('project_crew as projectCrew', 'projectCrew.crew_id', 'crew.id')
      .select('member.id')
      .where('member.account_id', '=', String(accountId))
      .where('member.role', '=', 'LEADER')
      .where('member.valid_to', 'is', null)
      .where('crew.status', '=', 'ACTIVE')
      .where('projectCrew.left_on', 'is', null)
      .executeTakeFirst();
    const hasProjectRole = Boolean(projectMember);
    const hasCrewRole = Boolean(leader);
    if (account.is_admin && !hasProjectRole && !hasCrewRole && input.channel === 'MOBILE') return { failure: 'WRONG_CHANNEL_ADMIN' };
    if (!account.is_admin && !hasProjectRole && hasCrewRole && input.channel === 'WEB') return { failure: 'WRONG_CHANNEL_LEADER' };

    await trx.updateTable('account').set({ failed_login_count: 0, login_blocked_until: null }).where('id', '=', account.id).execute();
    const session = await trx
      .insertInto('auth_session')
      .values({
        account_id: account.id,
        channel: input.channel,
        token_hash: tokenHash,
        device_platform: input.channel === 'MOBILE' ? input.devicePlatform ?? null : null,
        push_token: input.channel === 'MOBILE' ? input.pushToken ?? null : null,
        expires_at: input.channel === 'WEB' ? new Date(Date.now() + 8 * 60 * 60_000) : null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return {
      token,
      accountId,
      sessionId: session.id,
      fullName: account.full_name,
      phone: account.phone,
      jobTitle: account.job_title,
      isAdmin: account.is_admin,
      mustChangePassword: account.must_change_password,
    };
  });

  if ('failure' in outcome) {
    if (outcome.failure === 'LOGIN_THROTTLED') throw new ApiError('UNAUTHENTICATED', MESSAGES.LOGIN_THROTTLED);
    if (outcome.failure === 'ACCOUNT_LOCKED') throw new ApiError('UNAUTHENTICATED', MESSAGES.ACCOUNT_LOCKED);
    if (outcome.failure === 'WRONG_CHANNEL_ADMIN') throw new ApiError('WRONG_CHANNEL', MESSAGES.WRONG_CHANNEL_ADMIN);
    if (outcome.failure === 'WRONG_CHANNEL_LEADER') throw new ApiError('WRONG_CHANNEL', MESSAGES.WRONG_CHANNEL_LEADER);
    throw new ApiError('UNAUTHENTICATED', MESSAGES.LOGIN_FAILED);
  }

  const projects = await loadProjectAccess(outcome.accountId);
  return {
    token: outcome.token,
    me: {
      accountId: outcome.accountId,
      fullName: outcome.fullName,
      phone: outcome.phone,
      jobTitle: outcome.jobTitle,
      isAdmin: outcome.isAdmin,
      mustChangePassword: outcome.mustChangePassword,
      channel: input.channel,
      projects: [...projects.entries()].map(([id, project]) => ({
        id,
        code: project.code,
        name: project.name,
        status: project.status,
        roles: [...project.roles],
        crewIds: [...project.crewIds],
        areaIds: [...project.areaIds],
      })),
    },
  };
};

export const AUTH_LOGOUT: CommandHandler<'AUTH_LOGOUT'> = async (ctx) => {
  if (!ctx) throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
  await withAction({ accountId: ctx.accountId, actingRole: 'SYSTEM' }, 'LOGOUT', async (trx) => {
    await trx.updateTable('auth_session').set({ ended_at: new Date(), end_reason: 'LOGOUT' }).where('id', '=', ctx.sessionId).where('ended_at', 'is', null).execute();
  });
  return { ok: true, id: null } satisfies CommandResult;
};

export const AUTH_CHANGE_PASSWORD: CommandHandler<'AUTH_CHANGE_PASSWORD'> = async (ctx, input) => {
  if (!ctx) throw new ApiError('UNAUTHENTICATED', MESSAGES.SESSION_ENDED);
  const account = await db.selectFrom('account').select(['password_hash']).where('id', '=', String(ctx.accountId)).executeTakeFirst();
  if (!account || !(await bcrypt.compare(input.currentPassword, account.password_hash))) {
    throw new ApiError('VALIDATION', 'Mật khẩu hiện tại không đúng', { fields: { currentPassword: 'Mật khẩu hiện tại không đúng' } });
  }
  const passwordHash = await bcrypt.hash(input.newPassword, 10);
  await withAction({ accountId: ctx.accountId, actingRole: 'SYSTEM' }, 'CHANGE_PASSWORD', async (trx) => {
    await trx.updateTable('account').set({ password_hash: passwordHash, must_change_password: false }).where('id', '=', String(ctx.accountId)).execute();
  });
  return { ok: true, id: ctx.accountId } satisfies CommandResult;
};

export function temporaryPassword(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const all = `${letters}${digits}`;
  const bytes = randomBytes(10);
  const chars = [...bytes].map((byte) => all[byte % all.length]);
  chars[0] = letters[bytes[0]! % letters.length]!;
  chars[1] = digits[bytes[1]! % digits.length]!;
  return chars.join('');
}
