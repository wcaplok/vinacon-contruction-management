import { describe, expect, it } from 'vitest';
import { COMMANDS, QUERIES } from '@vinacon/shared';
import { authorize } from '../authz/authorize';
const commandCodes = Object.keys(COMMANDS);
describe('TC-67: kiểm quyền tại cổng API', () => {
    for (const code of commandCodes) {
        const def = COMMANDS[code];
        const actors = actorsFor(def);
        if (!actors.length)
            continue;
        it(`${code}: từ chối tài khoản không có vai trò`, async () => {
            await expect(authorize(contextForRole(null, 'WEB'), def, { accountId: 999_999 }, code, 'COMMAND'))
                .rejects.toMatchObject({ code: 'FORBIDDEN' });
        });
        for (const actor of actors) {
            const wrongChannel = actor.channels.includes('WEB') ? 'MOBILE' : 'WEB';
            if (actor.channels.includes(wrongChannel))
                continue;
            it(`${code}: từ chối ${actor.role} trên sai kênh`, async () => {
                await expect(authorize(contextForRole(actor.role, wrongChannel), def, { accountId: 999_999 }, code, 'COMMAND'))
                    .rejects.toMatchObject({ code: 'FORBIDDEN' });
            });
        }
    }
    it('truy vấn đối tượng ngoài phạm vi trả 404, vai trò không có trong hợp đồng trả 403', async () => {
        const manager = contextForRole('PROJECT_MANAGER', 'WEB');
        const projectQuery = QUERIES.PROJECT;
        const accountsQuery = QUERIES.ACCOUNTS;
        await expect(authorize(manager, projectQuery, { projectId: 999_999 }, 'PROJECT', 'QUERY'))
            .rejects.toMatchObject({ code: 'NOT_FOUND' });
        await expect(authorize(manager, accountsQuery, {}, 'ACCOUNTS', 'QUERY'))
            .rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
    it('trên Mobile chỉ cho Điều phối viên chọn Giữ khi xét yêu cầu xem xét', async () => {
        const coordinator = contextForRole('COORDINATOR', 'MOBILE');
        const def = COMMANDS.REVIEW_REQUEST_DECIDE;
        await expect(authorize(coordinator, def, { decision: 'RESCHEDULE' }, 'REVIEW_REQUEST_DECIDE', 'COMMAND'))
            .rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
});
function actorsFor(def) {
    return Array.isArray(def.actors) ? def.actors : [];
}
function contextForRole(role, channel) {
    const projectRoles = new Set(role && role !== 'ADMIN' ? [role] : []);
    const projects = new Map();
    if (role && role !== 'ADMIN') {
        projects.set(1, {
            roles: projectRoles,
            memberIds: new Map(),
            areaIds: new Set(),
            crewIds: new Set(),
            code: 'TEST',
            name: 'Dự án kiểm quyền',
            status: 'ACTIVE',
        });
    }
    return {
        accountId: 1,
        fullName: 'Tài khoản kiểm quyền',
        phone: '0900000000',
        isAdmin: role === 'ADMIN',
        mustChangePassword: false,
        channel,
        sessionId: 'authz-test-session',
        projects,
    };
}
