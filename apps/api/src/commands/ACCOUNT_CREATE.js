import bcrypt from 'bcryptjs';
import { actionContext, requireContext } from '../authz/authorize';
import { withAction } from '../db/withAction';
import { temporaryPassword } from './auth';
export const ACCOUNT_CREATE = async (rawCtx, input) => {
    const ctx = requireContext(rawCtx);
    const tempPassword = temporaryPassword();
    const passwordHash = await bcrypt.hash(tempPassword, 10);
    const row = await withAction(actionContext(ctx), 'ACCOUNT_CREATE', async (trx) => trx
        .insertInto('account')
        .values({
        full_name: input.fullName,
        phone: input.phone,
        email: input.email ?? null,
        job_title: input.jobTitle ?? null,
        is_admin: input.isAdmin,
        password_hash: passwordHash,
        must_change_password: true,
    })
        .returning('id')
        .executeTakeFirstOrThrow());
    return { ok: true, id: Number(row.id), data: { tempPassword } };
};
