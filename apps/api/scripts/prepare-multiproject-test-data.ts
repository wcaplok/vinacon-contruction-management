// Dữ liệu đa dự án cho TC-05–TC-14, TC-16–TC-29, TC-35, TC-38, TC-41–TC-50.
// Chỉ chạy trên CSDL phát triển vinacon ở máy cục bộ; không dựng lại CSDL.
import { randomUUID } from 'node:crypto';
import { COMMANDS, type CommandCode, type TaskDetailDto } from '@vinacon/shared';
import { createApp } from '../src/app';
import { db } from '../src/db/kysely';

type Session = { token: string; channel: 'WEB' | 'MOBILE' };
const connection = new URL(process.env.DATABASE_URL ?? '');
if (!['localhost', '127.0.0.1'].includes(connection.hostname) || connection.pathname !== '/vinacon') {
  throw new Error('Chỉ được chuẩn bị dữ liệu trên CSDL phát triển vinacon cục bộ');
}
const app = createApp();
async function request<T>(path: string, body?: unknown, session?: Session, method = 'POST'): Promise<T> {
  const response = await app.request(new Request(`http://localhost/api/v1${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.token}`, 'X-Channel': session.channel } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
  const result = await response.json() as T;
  if (!response.ok) throw new Error(`${path}: ${response.status} ${JSON.stringify(result)}`);
  return result;
}
async function command<T = { id: number }>(session: Session | undefined, code: CommandCode, input: Record<string, unknown>): Promise<T> {
  const definition = COMMANDS[code];
  if (definition.offline) input = { clientUuid: randomUUID(), deviceTime: new Date().toISOString(), ...input };
  definition.input.parse(input);
  const path = definition.path.replace(/:([A-Za-z]+)/g, (_, key: string) => String(input[key]));
  return request<T>(path, input, session, definition.method);
}
async function login(phone: string, channel: Session['channel'] = 'WEB'): Promise<Session> {
  const password = process.env[`TEST_PASSWORD_${phone}`] ?? 'Vinacon2026';
  const result = await command<{ token: string }>(undefined, 'AUTH_LOGIN', { phone, password, channel, ...(channel === 'MOBILE' ? { devicePlatform: 'ANDROID' } : {}) });
  return { token: result.token, channel };
}

const sessions: Session[] = [];
async function openSession(phone: string, channel: Session['channel'] = 'WEB') {
  const session = await login(phone, channel);
  sessions.push(session);
  return session;
}

// Ngày Việt Nam; các hạn khác nhau phục vụ kiểm chứng bộ lọc và cảnh báo.
function dateOffset(days: number) {
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000);
  today.setUTCDate(today.getUTCDate() + days);
  return today.toISOString().slice(0, 10);
}

try {
  const admin = await openSession('0900000001');
  const manager = await openSession('0900000002');
  const coordinator = await openSession('0900000003');
  const qcWeb = await openSession('0900000005');
  const qc = await openSession('0900000005', 'MOBILE');
  const steelLeader = await openSession('0900000011', 'MOBILE');
  const masonryLeader = await openSession('0900000015', 'MOBILE');
  const concreteLeader = await openSession('0900000013', 'MOBILE');
  const managerAccount = await db.selectFrom('account').select('id').where('phone', '=', '0900000002').executeTakeFirstOrThrow();
  const existingProject = await db.selectFrom('project').select('id').where('code', '=', 'KTVP-B').executeTakeFirst();
  const projectId = existingProject ? Number(existingProject.id) : (await command(admin, 'PROJECT_CREATE', {
    code: 'KTVP-B', name: 'Nhà văn phòng Khu B – Kiểm thử', managerAccountId: Number(managerAccount.id),
  })).id;
  if (!existingProject) await command(manager, 'PROJECT_UPDATE', {
    projectId, location: 'Khu B – môi trường kiểm thử cục bộ',
    plannedStartDate: dateOffset(-10), plannedEndDate: dateOffset(60),
    description: 'Dự án kiểm chứng chuyển dự án, phạm vi, bộ lọc và vòng đời Công việc TC-05–TC-50; không sử dụng cho thi công thật.',
  });
  const areaIds = new Map<string, number>();
  for (const [sectionCode, sectionName, areas] of [
    ['VP', 'Nhà văn phòng', [['B1', 'Tầng 1'], ['B2', 'Tầng 2']]],
    ['HT', 'Hạ tầng ngoài nhà', [['SB', 'Sân phía Bắc']]],
  ] as const) {
    const existing = await db.selectFrom('project_section').select('id').where('project_id', '=', String(projectId)).where('code', '=', sectionCode).executeTakeFirst();
    const sectionId = existing ? Number(existing.id) : (await command(manager, 'SECTION_CREATE', { projectId, code: sectionCode, name: sectionName })).id;
    for (const [code, name] of areas) {
      const area = await db.selectFrom('area').select('id').where('project_id', '=', String(projectId)).where('code', '=', code).executeTakeFirst();
      areaIds.set(code, area ? Number(area.id) : (await command(manager, 'AREA_CREATE', { sectionId, code, name })).id);
    }
  }
  for (const [phone, role] of [['0900000003', 'COORDINATOR'], ['0900000005', 'QC']] as const) {
    const account = await db.selectFrom('account').select('id').where('phone', '=', phone).executeTakeFirstOrThrow();
    const member = await db.selectFrom('project_member').select('id').where('project_id', '=', String(projectId)).where('account_id', '=', account.id).where('role', '=', role).where('valid_to', 'is', null).executeTakeFirst();
    if (!member) await command(manager, 'MEMBER_ADD', { projectId, accountId: Number(account.id), role, areaIds: role === 'COORDINATOR' ? [...areaIds.values()] : [] });
  }
  const crews = new Map<string, number>();
  for (const code of ['TCT-01', 'TNE-01', 'TBT-01']) {
    const crew = await db.selectFrom('crew').select('id').where('code', '=', code).executeTakeFirstOrThrow();
    crews.set(code, Number(crew.id));
    const joined = await db.selectFrom('project_crew').select('id').where('project_id', '=', String(projectId)).where('crew_id', '=', crew.id).where('left_on', 'is', null).executeTakeFirst();
    if (!joined) await command(manager, 'PROJECT_CREW_ADD', { projectId, crewId: Number(crew.id) });
  }
  const sourceProject = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
  const workTypes = new Map<string, number>();
  for (const code of ['LCV-02', 'LCV-04', 'LCV-07']) {
    const source = await db.selectFrom('work_type').select('id').where('project_id', '=', sourceProject.id).where('code', '=', code).executeTakeFirstOrThrow();
    const existing = await db.selectFrom('work_type').select('id').where('project_id', '=', String(projectId)).where('code', '=', code).executeTakeFirst();
    const workTypeId = existing ? Number(existing.id) : (await command(qcWeb, 'WORK_TYPE_COPY', { projectId, sourceWorkTypeId: Number(source.id) })).id;
    workTypes.set(code, workTypeId);
    const version = await db.selectFrom('catalog_version').select(['id', 'status']).where('work_type_id', '=', String(workTypeId)).orderBy('version_no', 'desc').executeTakeFirstOrThrow();
    if (version.status === 'DRAFT') await command(qcWeb, 'CATALOG_SUBMIT', { versionId: Number(version.id) });
    if (version.status === 'DRAFT' || version.status === 'PENDING') await command(manager, 'CATALOG_ISSUE', { versionId: Number(version.id) });
  }
  const project = await db.selectFrom('project').select('status').where('id', '=', String(projectId)).executeTakeFirstOrThrow();
  if (project.status === 'PREPARING') await command(manager, 'PROJECT_ACTIVATE', { projectId });
  const scenarios = [
    ['TC-16: Cốt thép móng trục B1 – Chỉnh sửa và giao Tổ', 'B1', 'LCV-02', 'TCT-01', 0, 7],
    ['TC-18: Cốt thép móng trục B2 – Chờ tiếp nhận', 'B1', 'LCV-02', 'TCT-01', 1, 2],
    ['TC-25: Cốt thép móng trục B3 – Kiểm chặn Bắt đầu', 'B1', 'LCV-02', 'TCT-01', 2, 2],
    ['TC-26: Cốt thép móng trục B4 – Tiến độ và nhật ký', 'B1', 'LCV-02', 'TCT-01', 3, -1],
    ['TC-29: Cốt thép móng trục B5 – Vướng mắc vật tư', 'B1', 'LCV-02', 'TCT-01', 3, 2],
    ['TC-35: Cốt thép móng trục B6 – Tạm dừng do mưa', 'B1', 'LCV-02', 'TCT-01', 4, 7],
    ['TC-38: Cốt thép móng trục B7 – Chờ QC ghi kết quả', 'B1', 'LCV-02', 'TCT-01', 5, 2],
    ['TC-41: Tường phòng B201 – Gửi báo cáo cấp tổ', 'B2', 'LCV-07', 'TNE-01', 6, 7],
    ['TC-42: Tường phòng B202 – Xác nhận Hoàn tất', 'B2', 'LCV-07', 'TNE-01', 7, 7],
    ['TC-48: Tường phòng B203 – Truy vết Hoàn tất', 'B2', 'LCV-07', 'TNE-01', 8, 7],
    ['TC-26: Tường phòng B204 – Tiến độ Tổ nề', 'B2', 'LCV-07', 'TNE-01', 3, 7],
    ['TC-22: Bê tông nền sân Bắc – Mốc kiểm trước thi công', 'SB', 'LCV-04', 'TBT-01', 2, 7],
  ] as const;
  for (const [name, areaCode, typeCode, crewCode, stage, dueDays] of scenarios) {
    const existing = await db.selectFrom('task').select('id').where('project_id', '=', String(projectId)).where('name', '=', name).executeTakeFirst();
    if (existing) { console.log(`Giữ Công việc đã có: ${name}`); continue; }
    const leader = crewCode === 'TNE-01' ? masonryLeader : crewCode === 'TBT-01' ? concreteLeader : steelLeader;
    const quantity = typeCode === 'LCV-07' ? 40 : typeCode === 'LCV-04' ? 24 : 4.2;
    const { id: taskId } = await command(coordinator, 'TASK_CREATE', {
      projectId, areaId: areaIds.get(areaCode), workTypeId: workTypes.get(typeCode), name,
      description: `Dữ liệu kiểm thử cục bộ: ${name}. Kiểm chứng lọc theo khu vực, Loại công việc, Tổ, hạn và trạng thái; không dùng cho thi công thật.`,
      plannedStartDate: dateOffset(-7), dueDate: dateOffset(dueDays), plannedQuantity: quantity,
      unit: typeCode === 'LCV-07' ? 'm²' : typeCode === 'LCV-04' ? 'm³' : 'tấn', predecessorIds: [],
    });
    if (stage >= 1) await command(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: crews.get(crewCode) });
    if (stage >= 2) await command(leader, 'TASK_ACCEPT', { taskId });
    if (stage >= 3) {
      const detail = await request<TaskDetailDto>(`/tasks/${taskId}`, undefined, leader, 'GET');
      await command(leader, 'CHECKLIST_SAVE', { taskId, items: detail.checklist.map(item => ({ checklistItemId: item.itemId, result: 'PASS' })) });
      await command(leader, 'TASK_START', { taskId });
      await command(leader, 'PROGRESS_UPDATE', { taskId, step: 'P50', quantityToday: quantity / 2, workerCount: 4,
        logContent: 'Kiểm chứng tiến độ 50%, khối lượng cộng dồn và nhật ký của Công việc trong dự án thứ hai.' });
    }
    if (name.startsWith('TC-29:')) await command(leader, 'ISSUE_CREATE', { taskId, category: 'MATERIAL', level: 'COORDINATION',
      content: 'Thiếu 20 con kê cho móng trục B5; đề nghị Điều phối viên bổ sung. Kiểm chứng phân công xử lý vướng mắc tại dự án thứ hai.', isBlocking: true });
    if (stage === 4) await command(coordinator, 'TASK_SUSPEND', { taskId, reason: 'Mưa lớn tại khu móng B6; kiểm chứng Tạm dừng và Tiếp tục.' });
    if (stage >= 5) await command(leader, 'TASK_REPORT_DONE', { taskId });
    if (stage >= 6) {
      const waiting = await db.selectFrom('inspection_request').select(['id', 'inspection_point_id']).where('task_id', '=', String(taskId)).where('status', '=', 'WAITING').execute();
      for (const inspection of waiting) {
        const criteria = await db.selectFrom('inspection_criterion').select('id').where('point_id', '=', inspection.inspection_point_id).execute();
        await command(qc, 'INSPECTION_RECORD', { requestId: Number(inspection.id), conclusion: 'PASS',
          criteria: criteria.map(row => ({ criterionId: Number(row.id), result: 'PASS' })), photos: [] });
      }
    }
    if (stage >= 7) await command(leader, 'CREW_REPORT_SUBMIT', { taskId, summary: 'Tường xây đã kiểm Đạt, không còn tồn đọng. Kiểm chứng báo cáo cấp tổ và xác nhận Hoàn tất tại dự án thứ hai.', hasBacklog: false });
    if (stage === 8) await command(coordinator, 'TASK_CONFIRM_COMPLETE', { taskId });
    const saved = await db.selectFrom('task').select(['code', 'status']).where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    console.log(`Đã tạo ${saved.code}: ${saved.status} — ${name}`);
  }
  console.log(`Dự án kiểm thử KTVP-B: ${projectId}`);
} finally {
  for (const session of sessions) {
    try { await command(session, 'AUTH_LOGOUT', {}); }
    catch { console.error('Không kết thúc được một phiên chuẩn bị dữ liệu'); }
  }
  await db.destroy();
}
