import { describe, expect, it } from 'vitest';
import { COMMANDS, QUERIES, type Channel, type CommandCode, type ProjectRole, type Role, type Scope } from '@vinacon/shared';
import type { ProjectAccess, RequestCtx } from '../authz/context';
import { authorize } from '../authz/authorize';

type Actor = { role: Role; channels: readonly Channel[]; scope: Scope };
type AuthDef = Parameters<typeof authorize>[1];

const commandCodes = Object.keys(COMMANDS) as CommandCode[];

describe('TC-67: kiểm quyền tại cổng API', () => {
  for (const code of commandCodes) {
    const def = COMMANDS[code] as unknown as AuthDef;
    const actors = actorsFor(def);
    if (!actors.length) continue;

    it(`${code}: từ chối tài khoản không có vai trò`, async () => {
      await expect(authorize(contextForRole(null, 'WEB'), def, { accountId: 999_999 }, code, 'COMMAND'))
        .rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    for (const actor of actors) {
      const wrongChannel: Channel = actor.channels.includes('WEB') ? 'MOBILE' : 'WEB';
      if (actor.channels.includes(wrongChannel)) continue;

      it(`${code}: từ chối ${actor.role} trên sai kênh`, async () => {
        await expect(authorize(contextForRole(actor.role, wrongChannel), def, { accountId: 999_999 }, code, 'COMMAND'))
          .rejects.toMatchObject({ code: 'FORBIDDEN' });
      });
    }
  }

  it('truy vấn đối tượng ngoài phạm vi trả 404, vai trò không có trong hợp đồng trả 403', async () => {
    const manager = contextForRole('PROJECT_MANAGER', 'WEB');
    const projectQuery = QUERIES.PROJECT as unknown as AuthDef;
    const accountsQuery = QUERIES.ACCOUNTS as unknown as AuthDef;

    await expect(authorize(manager, projectQuery, { projectId: 999_999 }, 'PROJECT', 'QUERY'))
      .rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(authorize(manager, accountsQuery, {}, 'ACCOUNTS', 'QUERY'))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('trên Mobile chỉ cho Điều phối viên chọn Giữ khi xét yêu cầu xem xét', async () => {
    const coordinator = contextForRole('COORDINATOR', 'MOBILE');
    const def = COMMANDS.REVIEW_REQUEST_DECIDE as unknown as AuthDef;

    await expect(authorize(coordinator, def, { decision: 'RESCHEDULE' }, 'REVIEW_REQUEST_DECIDE', 'COMMAND'))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

function actorsFor(def: AuthDef): Actor[] {
  return Array.isArray(def.actors) ? def.actors as unknown as Actor[] : [];
}

function contextForRole(role: Role | null, channel: Channel): RequestCtx {
  const projectRoles = new Set<Role>(role && role !== 'ADMIN' ? [role] : []);
  const projects = new Map<number, ProjectAccess>();
  if (role && role !== 'ADMIN') {
    projects.set(1, {
      roles: projectRoles,
      memberIds: new Map<ProjectRole, number>(),
      areaIds: new Set<number>(),
      crewIds: new Set<number>(),
      code: 'TEST',
      name: 'Dự án kiểm quyền',
      status: 'ACTIVE',
    });
  }
  return {
    accountId: 1,
    fullName: 'Tài khoản kiểm quyền',
    phone: '0900000000',
    jobTitle: null,
    isAdmin: role === 'ADMIN',
    mustChangePassword: false,
    channel,
    sessionId: 'authz-test-session',
    projects,
  };
}
