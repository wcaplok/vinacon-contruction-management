import { describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { cmd, expectError, login, q, request, useTestDatabase } from './helpers';
useTestDatabase();
describe('TC-06: Quản lý thành viên Tổ', () => {
    it('TC-06: Tổ trưởng thêm, cho nghỉ và cho quay lại trên cùng dòng với ngày tự ghi', async () => {
        const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const today = await databaseToday();
        const fullName = `Thành viên TC-06 ${Date.now()}`;
        const note = 'Ca kiểm thử vào, nghỉ, quay lại';
        const added = await cmd(leader, 'CREW_MEMBER_ADD', {
            crewId: Number(crew.id),
            fullName,
            note,
        });
        expect(added.response.status).toBe(200);
        const initial = await db.selectFrom('crew_member')
            .select(['id', 'role', 'account_id', sql `valid_from::text`.as('valid_from'), sql `valid_to::text`.as('valid_to')])
            .where('id', '=', String(added.body.id))
            .executeTakeFirstOrThrow();
        expect(initial).toMatchObject({ role: 'WORKER', account_id: null, valid_from: today, valid_to: null });
        await cmd(leader, 'CREW_MEMBER_LEAVE', { crewMemberId: added.body.id });
        const left = await db.selectFrom('crew_member')
            .select(sql `valid_to::text`.as('valid_to'))
            .where('id', '=', String(added.body.id))
            .executeTakeFirstOrThrow();
        expect(left.valid_to).toBe(today);
        const returned = await cmd(leader, 'CREW_MEMBER_RETURN', { crewMemberId: added.body.id });
        expect(returned.response.status).toBe(200);
        expect(returned.body.id).toBe(added.body.id);
        await expectError(cmd(leader, 'CREW_MEMBER_RETURN', { crewMemberId: added.body.id }), 'RULE', 'FR-06');
        await cmd(leader, 'CREW_MEMBER_LEAVE', { crewMemberId: added.body.id });
        const returnedAgain = await cmd(leader, 'CREW_MEMBER_RETURN', { crewMemberId: added.body.id });
        expect(returnedAgain.body.id).toBe(added.body.id);
        const history = await db.selectFrom('crew_member')
            .select(['id', 'full_name', 'role', 'note', sql `valid_from::text`.as('valid_from'), sql `valid_to::text`.as('valid_to')])
            .where('crew_id', '=', String(crew.id))
            .where('full_name', '=', fullName)
            .orderBy('id')
            .execute();
        expect(history).toHaveLength(1);
        expect(history[0]).toMatchObject({ id: String(added.body.id), role: 'WORKER', note, valid_from: today, valid_to: null });
        const listed = await q(leader, 'CREW_MEMBERS', { crewId: Number(crew.id) });
        expect(listed.response.ok).toBe(true);
        expect(listed.body).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: added.body.id, fullName, role: 'WORKER', validFrom: today, validTo: null }),
        ]));
        await expectError(cmd(leader, 'CREW_MEMBER_ADD', { crewId: Number(crew.id), fullName: '   ' }), 'VALIDATION');
    });
    it('TC-06: Tổ trưởng không xem hoặc thao tác thành viên của Tổ khác', async () => {
        const admin = await login('0900000001');
        const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        const otherCrew = await db.selectFrom('crew').select('id').where('code', '=', 'TCP-01').executeTakeFirstOrThrow();
        const created = await cmd(admin, 'CREW_MEMBER_ADD', {
            crewId: Number(otherCrew.id),
            fullName: `Thành viên ngoài Tổ TC-06 ${Date.now()}`,
        });
        expect(created.response.status).toBe(200);
        await cmd(admin, 'CREW_MEMBER_LEAVE', { crewMemberId: created.body.id });
        await expectError(q(leader, 'CREW_MEMBERS', { crewId: Number(otherCrew.id) }), 'NOT_FOUND');
        await expectError(cmd(leader, 'CREW_MEMBER_ADD', { crewId: Number(otherCrew.id), fullName: 'Không được thêm' }), 'FORBIDDEN');
        await expectError(cmd(leader, 'CREW_MEMBER_EDIT', { crewMemberId: created.body.id, fullName: 'Không được sửa' }), 'FORBIDDEN');
        await expectError(cmd(leader, 'CREW_MEMBER_LEAVE', { crewMemberId: created.body.id }), 'FORBIDDEN');
        await expectError(cmd(leader, 'CREW_MEMBER_RETURN', { crewMemberId: created.body.id }), 'FORBIDDEN');
    });
    it('TC-06: Quản trị viên sửa dòng nhập sai, ngày được lọc bao gồm hai đầu mút và có nhật ký', async () => {
        const admin = await login('0900000001');
        const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const originalName = `Tên trước sửa TC-06 ${Date.now()}`;
        const created = await cmd(admin, 'CREW_MEMBER_ADD', {
            crewId: Number(crew.id),
            fullName: originalName,
            note: 'Ghi chú trước sửa',
        });
        expect(created.response.status).toBe(200);
        const today = await databaseToday();
        const yesterday = offsetDate(today, -1);
        const tomorrow = offsetDate(today, 1);
        const invalidDates = await expectError(cmd(admin, 'CREW_MEMBER_EDIT', {
            crewMemberId: created.body.id,
            validFrom: tomorrow,
            validTo: yesterday,
        }), 'VALIDATION', 'ck_crew_member_dates');
        expect(invalidDates.message).toBe('Đến ngày không được trước từ ngày');
        const editedName = `Tên sau sửa TC-06 ${Date.now()}`;
        const edited = await cmd(admin, 'CREW_MEMBER_EDIT', {
            crewMemberId: created.body.id,
            fullName: editedName,
            note: 'Ghi chú sau sửa',
            validFrom: today,
            validTo: today,
        });
        expect(edited.response.status).toBe(200);
        const audit = await db.selectFrom('audit_log')
            .select(['action', 'old_values', 'new_values'])
            .where('object_type', '=', 'crew_member')
            .where('object_id', '=', String(created.body.id))
            .where('action', '=', 'CREW_MEMBER_EDIT')
            .executeTakeFirstOrThrow();
        expect(audit.old_values).toMatchObject({ full_name: originalName });
        expect(audit.new_values).toMatchObject({ full_name: editedName, note: 'Ghi chú sau sửa' });
        const clearedNote = await cmd(admin, 'CREW_MEMBER_EDIT', {
            crewMemberId: created.body.id,
            note: null,
        });
        expect(clearedNote.response.status).toBe(200);
        const memberAfterClear = await db.selectFrom('crew_member')
            .select('note')
            .where('id', '=', String(created.body.id))
            .executeTakeFirstOrThrow();
        expect(memberAfterClear.note).toBeNull();
        const databaseBefore = await db.selectFrom('crew_member')
            .select('id')
            .where('id', '=', String(created.body.id))
            .where(sql.ref('valid_from'), '<=', sql `${yesterday}::date`)
            .where((eb) => eb.or([
            eb('valid_to', 'is', null),
            eb(sql.ref('valid_to'), '>=', sql `${yesterday}::date`),
        ]))
            .execute();
        expect(databaseBefore).toHaveLength(0);
        const before = await q(admin, 'CREW_MEMBERS', { crewId: Number(crew.id), atDate: yesterday });
        expect(before.response.ok).toBe(true);
        const onBoundary = await q(admin, 'CREW_MEMBERS', { crewId: Number(crew.id), atDate: today });
        const after = await q(admin, 'CREW_MEMBERS', { crewId: Number(crew.id), atDate: tomorrow });
        expect(before.body.some((member) => member.id === created.body.id)).toBe(false);
        expect(onBoundary.body).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: created.body.id, fullName: editedName, validFrom: today, validTo: today }),
        ]));
        expect(after.body.some((member) => member.id === created.body.id)).toBe(false);
        const profile = await q(admin, 'CREW_PROFILE', {
            crewId: Number(crew.id),
            atDate: yesterday,
        });
        expect(profile.response.ok).toBe(true);
        expect(profile.body.members.some((member) => member.id === created.body.id)).toBe(false);
        const profileBoundary = await q(admin, 'CREW_PROFILE', {
            crewId: Number(crew.id),
            atDate: today,
        });
        expect(profileBoundary.body.members).toEqual(expect.arrayContaining([
            expect.objectContaining({ id: created.body.id, fullName: editedName }),
        ]));
    });
    it('TC-06: Dòng Tổ trưởng không được sửa hoặc nghỉ và không có thao tác xóa thành viên', async () => {
        const admin = await login('0900000001');
        const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
        const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
        const leaderMember = await db.selectFrom('crew_member')
            .select('id')
            .where('crew_id', '=', String(crew.id))
            .where('role', '=', 'LEADER')
            .where('valid_to', 'is', null)
            .executeTakeFirstOrThrow();
        await expectError(cmd(leader, 'CREW_MEMBER_LEAVE', { crewMemberId: Number(leaderMember.id) }), 'RULE', 'FR-06');
        await expectError(cmd(leader, 'CREW_MEMBER_RETURN', { crewMemberId: Number(leaderMember.id) }), 'RULE', 'FR-06');
        await expectError(cmd(admin, 'CREW_MEMBER_EDIT', { crewMemberId: Number(leaderMember.id), fullName: 'Không sửa Tổ trưởng' }), 'RULE', 'FR-06');
        const deleteRoute = await request(`/api/v1/crew-members/${leaderMember.id}`, { method: 'DELETE', session: admin });
        expect(deleteRoute.response.status).toBe(404);
        await expect(withAction({ accountId: admin.accountId, actingRole: 'ADMIN' }, 'CREW_MEMBER_EDIT', (trx) => trx.deleteFrom('crew_member').where('id', '=', String(leaderMember.id)).execute())).rejects.toMatchObject({ code: 'RULE', rule: 'NFR-16' });
    });
});
async function databaseToday() {
    const result = await sql `SELECT vinacon.vn_today()::text AS today`.execute(db);
    return result.rows[0].today;
}
function offsetDate(date, days) {
    const value = new Date(`${date}T00:00:00.000Z`);
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
}
