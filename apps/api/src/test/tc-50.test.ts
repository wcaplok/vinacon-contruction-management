import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { TASK_FORM_PDF_TYPES } from '@vinacon/shared';
import ExcelJS from 'exceljs';
import { db } from '../db/kysely';
import { withAction } from '../db/withAction';
import { createApp } from '../app';
import { cmd, login, uniquePhone, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
}

interface Setup {
  projectId: number;
  taskId: number;
  manager: Session;
  qc: Session;
  outsider: Session;
  inspectionId: number;
}

let setup: Setup;
const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));

describe('TC-50: Xuất báo cáo (FR-50)', () => {
  beforeAll(async () => {
    setup = await prepare();
  });

  it('xuất Excel theo bộ lọc, có thông tin người xuất và giới hạn vai trò QC', async () => {
    const from = new Date().toISOString().slice(0, 10);
    const url = `/api/v1/projects/${setup.projectId}/exports/quality?from=${from}&to=${from}&timing=BEFORE`;
    const response = await fileRequest(url, setup.manager);
    expect(response.status, await response.clone().text()).toBe(200);
    expect(response.headers.get('content-type')).toContain('spreadsheetml.sheet');
    expect(response.headers.get('content-disposition')).toContain('.xlsx');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const workbook = new ExcelJS.Workbook();
    const workbookData = Buffer.from(bytes) as unknown as Parameters<typeof workbook.xlsx.load>[0];
    await workbook.xlsx.load(workbookData);
    const sheet = workbook.worksheets[0];
    expect(sheet?.name).toBe('Báo cáo chất lượng');
    expect(String(sheet?.getCell('A1').value)).toContain('Xuất bởi');
    expect(String(sheet?.getCell('A2').value)).toContain(`Từ ngày: ${from}`);
    expect(String(sheet?.getCell('A2').value)).toContain('Loại mốc: BEFORE');

    const qcQuality = await fileRequest(url, setup.qc);
    expect(qcQuality.status).toBe(200);
    const qcTracking = await fileRequest(`/api/v1/projects/${setup.projectId}/exports/tracking`, setup.qc);
    expect(qcTracking.status).toBe(403);
    const outsider = await fileRequest(url, setup.outsider);
    expect(outsider.status).toBe(403);
  });

  it('xuất phiếu kiểm PDF có mã lần kiểm, phông tiếng Việt và từ chối người chưa đăng nhập', async () => {
    const response = await fileRequest(`/api/v1/inspections/${setup.inspectionId}/pdf`, setup.manager);
    expect(response.status, await response.clone().text()).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(response.headers.get('content-disposition')).toContain('.pdf');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(new TextDecoder('latin1').decode(bytes.slice(0, 8))).toContain('%PDF-');
    expect(bytes.length).toBeGreaterThan(1_000);
    const pdfText = new TextDecoder('latin1').decode(bytes);
    expect(pdfText).toContain('/FontFile2');
    expect(pdfText).toContain('/Subtype /Image');

    const anonymous = await fileRequest(`/api/v1/inspections/${setup.inspectionId}/pdf`);
    expect(anonymous.status).toBe(401);
    const outsider = await fileRequest(`/api/v1/inspections/${setup.inspectionId}/pdf`, setup.outsider);
    expect(outsider.status).toBe(403);
  });

  it('xuất đủ 11 biểu mẫu PDF từ Công việc và kiểm quyền theo dự án', async () => {
    for (const form of TASK_FORM_PDF_TYPES) {
      const response = await fileRequest(`/api/v1/tasks/${setup.taskId}/forms/${form}/pdf`, setup.manager);
      expect(response.status, `${form}: ${await response.clone().text()}`).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/pdf');
      expect(response.headers.get('content-disposition')).toContain('.pdf');
      const bytes = new Uint8Array(await response.arrayBuffer());
      expect(new TextDecoder('latin1').decode(bytes.slice(0, 8))).toContain('%PDF-');
      expect(bytes.length).toBeGreaterThan(1_000);
      expect(new TextDecoder('latin1').decode(bytes)).toContain('/FontFile2');
    }

    const qcResponse = await fileRequest(`/api/v1/tasks/${setup.taskId}/forms/TASK_ASSIGNMENT/pdf`, setup.qc);
    expect(qcResponse.status).toBe(200);
    const anonymous = await fileRequest(`/api/v1/tasks/${setup.taskId}/forms/TASK_ASSIGNMENT/pdf`);
    expect(anonymous.status).toBe(401);
    const outsider = await fileRequest(`/api/v1/tasks/${setup.taskId}/forms/TASK_ASSIGNMENT/pdf`, setup.outsider);
    expect(outsider.status).toBe(403);
  });
});

async function prepare(): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const admin = await login('0900000001');
  const coordinator = await login('0900000003');
  const qc = await login('0900000005');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const outsiderPhone = uniquePhone();
  const outsiderAccount = await cmd<{ id: number; data: { tempPassword: string } }>(admin, 'ACCOUNT_CREATE', {
    fullName: 'Tài khoản kiểm chứng ngoài dự án FR-50',
    phone: outsiderPhone,
    isAdmin: false,
  });
  expect(outsiderAccount.response.status).toBe(200);
  const temporaryPassword = outsiderAccount.body.data.tempPassword;
  const temporarySession = await login(outsiderPhone, temporaryPassword);
  expect((await cmd(temporarySession, 'AUTH_CHANGE_PASSWORD', {
    currentPassword: temporaryPassword,
    newPassword: 'StrongPass8',
    confirmPassword: 'StrongPass8',
  })).response.status).toBe(200);
  const outsider = await login(outsiderPhone, 'StrongPass8');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();
  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId)).where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE').where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC50-${Date.now().toString().slice(-8)}`,
    name: 'Loại Công việc kiểm chứng xuất phiếu kiểm',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Chuẩn bị dữ liệu có mục đích cho TC-50',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
      { group: 'LABOR', content: 'Tổ đã bố trí nhân lực', isMandatory: true },
      { group: 'DOCUMENT', content: 'Có bản vẽ thi công tại chỗ', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [{ content: 'Cốt thép đúng bản vẽ', methodTolerance: 'Đối chiếu bản vẽ hiệu lực' }] },
      { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [{ content: 'Kích thước đúng thiết kế', methodTolerance: 'Đo tại hiện trường' }] },
    ],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const point = await db.selectFrom('inspection_point').select('id')
    .where('version_id', '=', String(draft.body.id)).where('timing', '=', 'BEFORE').executeTakeFirstOrThrow();
  const task = await cmd<Created>(coordinator, 'TASK_CREATE', {
    projectId,
    areaId: Number(area.id),
    workTypeId: workType.body.id,
    name: 'Công việc kiểm chứng xuất phiếu kiểm FR-50',
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    predecessorIds: [],
  });
  expect(task.response.status).toBe(200);
  expect((await cmd(coordinator, 'TASK_ASSIGN', { taskIds: [task.body.id], crewId: Number(crew.id) })).response.status).toBe(200);
  expect((await cmd(leader, 'TASK_ACCEPT', { taskId: task.body.id })).response.status).toBe(200);
  const requestId = await withAction({ accountId: leader.accountId, actingRole: 'CREW_LEADER' }, 'INSPECTION_REQUEST', async (trx) => {
    const request = await trx.insertInto('inspection_request').values({
      task_id: String(task.body.id),
      inspection_point_id: String(point.id),
      version_id: String(draft.body.id),
      request_type: 'BEFORE',
      created_by: String(leader.accountId),
    }).returning('id').executeTakeFirstOrThrow();
    return Number(request.id);
  });
  const criterion = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(point.id)).executeTakeFirstOrThrow();
  const photoUuid = randomUUID();
  const photoTakenAt = new Date().toISOString();
  const fileKey = await uploadInspectionPhoto(qcMobile, requestId, photoUuid, photoTakenAt);
  const recorded = await cmd<Created>(qcMobile, 'INSPECTION_RECORD', {
    requestId,
    conclusion: 'PASS',
    criteria: [{ criterionId: Number(criterion.id), result: 'PASS' }],
    photos: [{ fileKey, criterionId: Number(criterion.id), takenAt: photoTakenAt, clientUuid: photoUuid }],
    clientUuid: randomUUID(),
    deviceTime: photoTakenAt,
  });
  expect(recorded.response.status).toBe(200);
  return { projectId, taskId: task.body.id, manager, qc, outsider, inspectionId: recorded.body.id };
}

async function fileRequest(path: string, session?: Session): Promise<Response> {
  const headers = new Headers({ 'X-Forwarded-For': '198.51.100.250' });
  if (session) {
    headers.set('Authorization', `Bearer ${session.token}`);
    headers.set('X-Channel', session.channel);
  }
  return await app.request(new Request(new URL(path, 'http://localhost'), { headers }));
}

async function uploadInspectionPhoto(session: Session, requestId: number, clientUuid: string, deviceTime: string): Promise<string> {
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', deviceTime);
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  form.append('file', new File([fileBuffer], 'tc-50.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const body = await response.json() as { data?: { fileKey?: string }; fileKey?: string };
  expect(response.status).toBe(200);
  const fileKey = body.data?.fileKey ?? body.fileKey;
  if (!fileKey) throw new Error('TC-50 không nhận được fileKey của ảnh kiểm');
  return fileKey;
}
