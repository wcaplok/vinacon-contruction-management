// Dữ liệu có mục đích cho TC-16, 18, 19, 22, 25–29, 35, 36, 38, 41, 42.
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
try {
  const coordinator = await login('0900000003'); sessions.push(coordinator);
  const manager = await login('0900000002'); sessions.push(manager);
  const leader = await login('0900000011', 'MOBILE'); sessions.push(leader);
  const qc = await login('0900000005', 'MOBILE'); sessions.push(qc);
  const project = await db.selectFrom('project').select('id').where('code', '=', 'NXA').executeTakeFirstOrThrow();
  const area = await db.selectFrom('area').select('id').where('project_id', '=', project.id).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const workType = await db.selectFrom('work_type').select('id').where('project_id', '=', project.id).where('name', '=', 'Cốt thép móng').executeTakeFirstOrThrow();
  const crew = await db.selectFrom('crew').select('id').where('code', '=', 'TCT-01').executeTakeFirstOrThrow();
  const scenarios = [
    ['16', 'Chỉnh sửa và giao Tổ', 0], ['18', 'Tổ trưởng tiếp nhận', 1],
    ['22', 'Rà điều kiện bắt đầu', 2], ['26', 'Ghi tiến độ và nhật ký', 3],
    ['29', 'Xử lý vướng mắc thiếu con kê', 3], ['35', 'Tiếp tục sau mưa lớn', 4],
    ['38', 'QC ghi kết quả kiểm cốt thép', 5], ['41', 'Tổ trưởng gửi báo cáo cấp tổ', 6],
    ['42', 'Điều phối viên xác nhận Hoàn tất', 7], ['48', 'Xem truy vết Công việc Hoàn tất', 8],
    ['36', 'Xem lịch sử Hủy Công việc', 9],
  ] as const;
  for (const [tc, purpose, stage] of scenarios) {
    const name = `TC-${tc}: Cốt thép móng – ${purpose}`;
    const existing = await db.selectFrom('task').select(['id', 'status']).where('project_id', '=', project.id).where('name', '=', name).executeTakeFirst();
    if (existing) {
      if (stage === 5 && existing.status === 'IN_PROGRESS') await command(leader, 'TASK_REPORT_DONE', { taskId: Number(existing.id) });
      console.log(`Giữ dữ liệu đã có: ${name}`); continue;
    }
    const { id: taskId } = await command(coordinator, 'TASK_CREATE', {
      projectId: Number(project.id), areaId: Number(area.id), workTypeId: Number(workType.id), name,
      description: `Dữ liệu chạy thử cục bộ để kiểm chứng ${purpose}. Không sử dụng cho thi công thật.`,
      plannedStartDate: '2026-11-02', dueDate: '2026-11-09', plannedQuantity: 4.2, unit: 'tấn', predecessorIds: [],
    });
    if (stage >= 1) await command(coordinator, 'TASK_ASSIGN', { taskIds: [taskId], crewId: Number(crew.id) });
    if (stage >= 2) await command(leader, 'TASK_ACCEPT', { taskId });
    if (stage >= 3 && stage !== 9) {
      const detail = await request<TaskDetailDto>(`/tasks/${taskId}`, undefined, leader, 'GET');
      await command(leader, 'CHECKLIST_SAVE', { taskId, items: detail.checklist.map(item => ({ checklistItemId: item.itemId, result: 'PASS' })) });
      await command(leader, 'TASK_START', { taskId });
      await command(leader, 'PROGRESS_UPDATE', { taskId, step: 'P50', quantityToday: 2.1, workerCount: 4,
        logContent: 'Gia công, lắp đặt 2,1 tấn cốt thép móng; kiểm chứng cập nhật khối lượng cộng dồn và nhật ký.',
        clientUuid: randomUUID(), deviceTime: new Date().toISOString() });
    }
    if (tc === '29') await command(leader, 'ISSUE_CREATE', { taskId, category: 'MATERIAL', level: 'COORDINATION',
      content: 'Thiếu 20 con kê tại góc A1 móng M3; đề nghị Điều phối viên bổ sung trước khi kiểm.', isBlocking: true });
    if (stage === 4) await command(coordinator, 'TASK_SUSPEND', { taskId, reason: 'Mưa lớn, chờ mặt bằng đủ điều kiện an toàn để tiếp tục.' });
    if (stage >= 5 && stage <= 8) await command(leader, 'TASK_REPORT_DONE', { taskId });
    if (stage >= 6 && stage <= 8) {
      const requests = await db.selectFrom('inspection_request').select(['id', 'inspection_point_id']).where('task_id', '=', String(taskId)).where('status', '=', 'WAITING').execute();
      for (const inspectionRequest of requests) {
        const criteria = await db.selectFrom('inspection_criterion').select('id').where('point_id', '=', inspectionRequest.inspection_point_id).execute();
        await command(qc, 'INSPECTION_RECORD', { requestId: Number(inspectionRequest.id), conclusion: 'PASS',
          criteria: criteria.map(row => ({ criterionId: Number(row.id), result: 'PASS' })), photos: [],
          clientUuid: randomUUID(), deviceTime: new Date().toISOString() });
      }
    }
    if (stage >= 7 && stage <= 8) await command(leader, 'CREW_REPORT_SUBMIT', { taskId,
      summary: 'Đã thi công và kiểm cốt thép móng Đạt; không còn tồn đọng. Dữ liệu kiểm chứng báo cáo cấp tổ.', hasBacklog: false });
    if (stage === 8) await command(coordinator, 'TASK_CONFIRM_COMPLETE', { taskId });
    if (stage === 9) await command(manager, 'TASK_CANCEL', { taskId, reason: 'Kiểm chứng lịch sử Hủy Công việc do điều chỉnh phương án thi công.' });
    const saved = await db.selectFrom('task').select(['code', 'status']).where('id', '=', String(taskId)).executeTakeFirstOrThrow();
    console.log(`${saved.code}: ${saved.status} — ${purpose}`);
  }
} finally {
  for (const session of sessions) await command(session, 'AUTH_LOGOUT', {});
  await db.destroy();
}
