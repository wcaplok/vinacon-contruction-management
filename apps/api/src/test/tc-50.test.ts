import { beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { ISSUE_LEVEL_LABEL, POINT_TIMING_LABEL, TASK_FORM_PDF_TYPES, TASK_STATUS_LABEL } from '@vinacon/shared';
import { config } from '../config';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { createInspectionPdf, type InspectionPdfInput } from '../services/pdf';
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
  coordinator: Session;
  qc: Session;
  admin: Session;
  crewLeader: Session;
  outsider: Session;
  inspectionId: number;
  photoFileKey: string;
}

let setup: Setup;
const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));

function createPdfInput(overrides: Partial<InspectionPdfInput> = {}): InspectionPdfInput {
  return {
    projectCode: 'TC64',
    projectName: 'Dự án kiểm tra biểu mẫu',
    projectLocation: 'Hà Nội',
    taskCode: 'K1-064',
    taskName: 'Công việc kiểm tra PDF',
    areaLabel: 'K1 · Khu vực 1',
    sectionLabel: 'HM01 · Hạng mục 1',
    workTypeLabel: 'CT01 · Công tác bê tông',
    crewLabel: 'T01 · Tổ bê tông',
    inspectionId: 64,
    pointName: 'Kiểm tra trước thi công',
    timing: 'BEFORE',
    isSupplementary: false,
    previousInspectionId: null,
    attemptNo: 0,
    conclusion: 'PASS',
    applyStatus: 'NOT_APPLIED',
    taskStatus: 'IN_PROGRESS',
    inspectorName: 'Nguyễn Văn Bình',
    recordedAt: new Date('2026-11-18T09:15:00+07:00'),
    receivedAt: new Date('2026-11-18T09:16:00+07:00'),
    remark: null,
    criteria: [],
    photos: [],
    exporterName: 'Trần Minh Anh',
    exportedAt: new Date('2026-11-18T10:00:00+07:00'),
    ...overrides,
  };
}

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
    expect(response.headers.get('content-disposition')).toMatch(/filename="NXA_bao-cao-chat-luong_\d{8}-\d{4}\.xlsx"/);
    expect(response.headers.get('access-control-expose-headers')?.toLowerCase()).toContain('content-disposition');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const workbook = new ExcelJS.Workbook();
    const workbookData = Buffer.from(bytes) as unknown as Parameters<typeof workbook.xlsx.load>[0];
    await workbook.xlsx.load(workbookData);
    const sheet = workbook.worksheets[0];
    expect(sheet?.name).toBe('Báo cáo chất lượng');
    expect(String(sheet?.getCell('A1').value)).toContain('Xuất bởi');
    expect(String(sheet?.getCell('A4').value)).toContain(`Từ ngày: ${from.split('-').reverse().join('/')}`);
    expect(String(sheet?.getCell('A4').value)).toContain(`Loại mốc: ${POINT_TIMING_LABEL.BEFORE}`);

    const qcQuality = await fileRequest(url, setup.qc);
    expect(qcQuality.status).toBe(200);
    const qcTracking = await fileRequest(`/api/v1/projects/${setup.projectId}/exports/tracking`, setup.qc);
    expect(qcTracking.status).toBe(403);
    const outsider = await fileRequest(url, setup.outsider);
    expect(outsider.status).toBe(403);
  });

  it('xuất tổng quan theo khu vực với chỉ số, nhãn và kiểu ô dễ đọc', async () => {
    const area = await db.selectFrom('area as a')
      .innerJoin('project_section as s', 's.id', 'a.section_id')
      .select(['a.id', 'a.code', 'a.name', 's.code as sectionCode', 's.name as sectionName'])
      .where('a.project_id', '=', String(setup.projectId)).where('a.code', '=', 'K1')
      .executeTakeFirstOrThrow();
    const overviewPath = `/api/v1/projects/${setup.projectId}`;
    const source = await fileRequest(`${overviewPath}/overview?areaId=${area.id}`, setup.coordinator);
    expect(source.status).toBe(200);
    const data = await source.json() as {
      overdueCount: number;
      completionByArea: { completionRate: number }[];
    };

    const response = await fileRequest(`${overviewPath}/exports/overview?areaId=${area.id}`, setup.coordinator);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toMatch(/filename="NXA_bao-cao-tong-quan_\d{8}-\d{4}\.xlsx"/);
    const workbook = new ExcelJS.Workbook();
    const buffer = Buffer.from(await response.arrayBuffer()) as unknown as Parameters<typeof workbook.xlsx.load>[0];
    await workbook.xlsx.load(buffer);
    const sheet = workbook.getWorksheet('Báo cáo tổng quan')!;
    expect(sheet.getCell('A2').value).toBe('Báo cáo tổng quan');
    expect(sheet.getCell('A3').value).toContain('NXA');
    expect(sheet.getCell('A4').value).toContain(`Khu vực: ${area.code} · ${area.name}`);
    expect(sheet.getCell('A4').value).toContain('Khu vực phụ trách');
    const rows = sheet.getSheetValues().filter(Array.isArray);
    expect(rows.find((row) => row[1] === 'Công việc quá hạn')?.[2]).toBe(data.overdueCount);
    expect(rows.find((row) => row[1] === TASK_STATUS_LABEL.ACCEPTED)?.[2]).toBeGreaterThan(0);
    expect(rows.some((row) => row[1] === ISSUE_LEVEL_LABEL.PROJECT)).toBe(true);
    const areaRow = rows.find((row) => row[1] === `${area.code} · ${area.name}`);
    expect(areaRow?.[2]).toBe(`${area.sectionCode} · ${area.sectionName}`);
    expect(areaRow?.[6]).toBe(data.completionByArea[0]!.completionRate / 100);
    const areas = sheet.getRows(1, sheet.rowCount)?.find((row) => row.getCell(1).value === `${area.code} · ${area.name}`);
    expect(areas?.getCell(6).numFmt).toBe('0.00%');
    expect(rows.flat().join(' ')).not.toMatch(/area Id|UNASSIGNED|taskIds|overdueTaskIds|\{"projectId"/);
  });

  it('xuất phiếu kiểm PDF có font/ảnh nhúng và giữ quyền PM, ĐPV, QC trên Web', async () => {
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

    const pdfPath = `/api/v1/inspections/${setup.inspectionId}/pdf`;
    for (const session of [setup.coordinator, setup.qc]) {
      const allowed = await fileRequest(pdfPath, session);
      expect(allowed.status, await allowed.clone().text()).toBe(200);
      expect(allowed.headers.get('content-type')).toBe('application/pdf');
    }
    const anonymous = await fileRequest(pdfPath);
    expect(anonymous.status).toBe(401);
    const outsider = await fileRequest(pdfPath, setup.outsider);
    expect(outsider.status).toBe(403);
    const administrator = await fileRequest(pdfPath, setup.admin);
    expect(administrator.status).toBe(403);
    const crewLeader = await fileRequest(pdfPath, setup.crewLeader);
    expect(crewLeader.status).toBe(403);
    const wrongChannel = await fileRequest(pdfPath, setup.manager, 'MOBILE');
    expect(wrongChannel.status).toBe(403);
  });

  it('vẫn tải được phiếu PDF và giữ ảnh còn đọc được khi mất một tệp ảnh kiểm', async () => {
    const filePath = resolve(config.STORAGE_DIR, setup.photoFileKey);
    const movedPath = `${filePath}.tc-50`;
    await rename(filePath, movedPath);
    try {
      const missingPhoto = await fileRequest(`/api/v1/photos/${setup.photoFileKey}`, setup.manager);
      expect(missingPhoto.status).toBe(404);

      const response = await fileRequest(`/api/v1/inspections/${setup.inspectionId}/pdf`, setup.manager);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('application/pdf');
      const pdfText = new TextDecoder('latin1').decode(await response.arrayBuffer());
      expect(pdfText.startsWith('%PDF-')).toBe(true);
      expect(pdfText).toContain('/Subtype /Image');
    } finally {
      await rename(movedPath, filePath);
    }
  });

  it('ghi rõ ảnh mất tệp và ảnh WebP không thể nhúng trên phiếu', async () => {
    const text = vi.spyOn(PDFDocument.prototype, 'text');
    const photo = { caption: 'Ảnh kiểm chung', takenAt: new Date('2026-11-18T10:15:00+07:00'), criterionId: null };
    try {
      await createInspectionPdf(createPdfInput({
        photos: [
          { ...photo, mimeType: 'image/png', bytes: null },
          { ...photo, mimeType: 'image/webp', bytes: Uint8Array.of(0) },
        ],
      }));
      const labels = text.mock.calls.map(([label]) => label);
      expect(labels.filter((label) => label === 'Không tìm thấy tệp ảnh gốc khi xuất phiếu.')).toHaveLength(1);
      expect(labels).toContain('Không thể nhúng ảnh WebP vào phiếu.');
    } finally {
      text.mockRestore();
    }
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

  it('TC-50: dựng PDF không ảnh và PDF nhiều trang với tiêu chí/ảnh dài', async () => {
    const noPhotoPdf = await createInspectionPdf(createPdfInput({
      applyStatus: 'NOT_APPLIED',
      attemptNo: 0,
      photos: [],
      criteria: [],
    }));
    const noPhotoText = new TextDecoder('latin1').decode(noPhotoPdf.bytes);
    expect(noPhotoText).toContain('/FontFile2');
    expect(noPhotoText).not.toContain('/Subtype /Image');
    expect(noPhotoPdf.fileName).toContain('_lan-64.pdf');

    const multiPagePdf = await createInspectionPdf(createPdfInput({
      timing: 'AFTER',
      isSupplementary: false,
      previousInspectionId: 63,
      attemptNo: 2,
      conclusion: 'FAIL',
      applyStatus: 'HELD',
      taskStatus: 'SUSPENDED',
      criteria: Array.from({ length: 36 }, (_, index) => ({
        criterionId: index + 1,
        content: `Tiêu chí ${index + 1}: ${'Kiểm tra nội dung và đối chiếu tại hiện trường. '.repeat(3)}`,
        methodTolerance: 'Đối chiếu bản vẽ hiệu lực; dung sai theo hồ sơ kỹ thuật.',
        result: index % 2 === 0 ? 'FAIL' : 'PASS',
        defectDescription: index % 2 === 0 ? 'Mô tả lỗi dài: '.concat('Cần kiểm tra lại kích thước tại vị trí đã đánh dấu. '.repeat(4)) : null,
      })),
      photos: Array.from({ length: 3 }, (_, index) => ({
        bytes: pngBytes,
        mimeType: 'image/png',
        caption: `Tiêu chí ${index + 1} · ${'Ảnh minh chứng hiện trường có chú thích dài. '.repeat(8)}`,
        takenAt: new Date('2026-11-18T10:15:00+07:00'),
        criterionId: index === 2 ? null : index + 1,
      })),
      remark: 'Nhận xét dài để kiểm tra phân trang: '.concat('đối chiếu kết quả và hồ sơ tại hiện trường. '.repeat(100)),
    }));
    const multiPageText = new TextDecoder('latin1').decode(multiPagePdf.bytes);
    expect(multiPageText).toContain('/FontFile2');
    expect(multiPageText).toContain('/Subtype /Image');
    expect(Array.from(multiPageText.matchAll(/\/Type\s*\/Page\b/g)).length).toBeGreaterThan(1);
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
  const crewLeader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const leader = crewLeader;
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
  const secondPhotoUuid = randomUUID();
  const secondPhotoFileKey = await uploadInspectionPhoto(qcMobile, requestId, secondPhotoUuid, photoTakenAt);
  const recorded = await cmd<Created>(qcMobile, 'INSPECTION_RECORD', {
    requestId,
    conclusion: 'PASS',
    criteria: [{ criterionId: Number(criterion.id), result: 'PASS' }],
    photos: [
      { fileKey, criterionId: Number(criterion.id), takenAt: photoTakenAt, clientUuid: photoUuid },
      { fileKey: secondPhotoFileKey, takenAt: photoTakenAt, clientUuid: secondPhotoUuid },
    ],
    clientUuid: randomUUID(),
    deviceTime: photoTakenAt,
  });
  expect(recorded.response.status).toBe(200);
  return {
    projectId,
    taskId: task.body.id,
    manager,
    coordinator,
    qc,
    admin,
    crewLeader,
    outsider,
    inspectionId: recorded.body.id,
    photoFileKey: fileKey,
  };
}

async function fileRequest(path: string, session?: Session, channelOverride?: string): Promise<Response> {
  const headers = new Headers({ 'X-Forwarded-For': '198.51.100.250', Origin: config.WEB_ORIGIN });
  if (session) {
    headers.set('Authorization', `Bearer ${session.token}`);
    headers.set('X-Channel', channelOverride ?? session.channel);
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
