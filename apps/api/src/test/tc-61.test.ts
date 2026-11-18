import type { TaskDetailDto } from '@vinacon/shared';
import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { db } from '../db/kysely';
import { cmd, expectError, login, q, request, uniquePhone, useTestDatabase, type Session } from './helpers';

useTestDatabase();

interface Created {
  ok: true;
  id: number;
  data?: { tempPassword?: string };
}

interface Setup {
  projectId: number;
  areaId: number;
  crewId: number;
  manager: Session;
  coordinator: Session;
  coordinatorOutsideArea: Session;
  qc: Session;
  qcMobile: Session;
  otherQc: Session;
  leader: Session;
  otherLeader: Session;
  workTypeId: number;
  beforePointId: number;
}

interface InspectionDetail {
  inspection: { id: number; taskId: number; conclusion: 'PASS' | 'FAIL' };
  criteria: Array<{ criterionId: number; content: string; result: 'PASS' | 'FAIL'; defectDescription: string | null }>;
  photos: Array<{ url: string; fileKey: string; criterionId: number | null; takenAt: string }>;
}

interface RecordedInspection {
  ok: true;
  id: number;
  applied: 'APPLIED' | 'HELD' | 'NOT_APPLIED';
  status?: string;
}

let setup: Setup;
const app = createApp();
const pngBytes = Uint8Array.from(Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aN7sAAAAASUVORK5CYII=',
  'base64',
));

describe('TC-61: Ảnh kiểm — số ảnh trên Công việc và quyền xem ảnh (FR-38)', () => {
  beforeAll(async () => {
    setup = await prepare(Date.now().toString().slice(-7));
  });

  it('TASK trả photoCount đúng: lần Không đạt có 2 ảnh trả 2, lần Đạt không ảnh trả 0', async () => {
    const taskId = await createAcceptedTask('TC-61 Đếm ảnh kiểm');
    const requestId = await createRequest(taskId, setup.beforePointId);
    const criteria = await criteriaFor(setup.beforePointId);

    // Ảnh 1 gắn với tiêu chí Không đạt, ảnh 2 là ảnh chung của lần kiểm (không gắn tiêu chí).
    const criterionPhoto = await uploadPhoto(setup.qcMobile, requestId);
    const generalPhoto = await uploadPhoto(setup.qcMobile, requestId);
    const failed = await cmd<RecordedInspection>(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId,
      conclusion: 'FAIL',
      remark: 'Mặt bằng còn đọng nước tại vị trí kiểm',
      criteria: criteria.map((criterion, index) => ({
        criterionId: criterion.criterionId,
        result: index === 0 ? 'FAIL' : 'PASS',
        ...(index === 0 ? { defectDescription: 'Còn đọng nước tại hố móng trục 3' } : {}),
      })),
      photos: [
        { fileKey: criterionPhoto.fileKey, criterionId: criteria[0]!.criterionId, takenAt: criterionPhoto.takenAt, clientUuid: criterionPhoto.clientUuid },
        { fileKey: generalPhoto.fileKey, takenAt: generalPhoto.takenAt, clientUuid: generalPhoto.clientUuid },
      ],
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(failed.response.status).toBe(200);
    expect(failed.body).toMatchObject({ applied: 'APPLIED' });

    const detail = await q<InspectionDetail>(setup.qcMobile, 'INSPECTION', { inspectionId: failed.body.id });
    expect(detail.response.status).toBe(200);
    expect(detail.body.photos).toHaveLength(2);
    expect(detail.body.photos.filter((photo) => photo.criterionId === criteria[0]!.criterionId)).toHaveLength(1);
    expect(detail.body.photos.filter((photo) => photo.criterionId === null)).toHaveLength(1);

    // Lần kiểm Đạt gửi lại cho cùng mốc, không kèm ảnh.
    const passRequestId = await createRequest(taskId, setup.beforePointId);
    const passed = await cmd<RecordedInspection>(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId: passRequestId,
      conclusion: 'PASS',
      criteria: criteria.map((criterion) => ({ criterionId: criterion.criterionId, result: 'PASS' })),
      photos: [],
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(passed.response.status).toBe(200);
    expect(passed.body).toMatchObject({ applied: 'APPLIED' });

    const task = await q<TaskDetailDto>(setup.leader, 'TASK', { taskId });
    expect(task.response.status).toBe(200);
    const point = task.body.points.find((item) => item.id === setup.beforePointId);
    expect(point).toBeDefined();
    const inspections = point!.inspections;
    expect(inspections).toHaveLength(2);

    const failedSummary = inspections.find((item) => item.id === failed.body.id);
    const passedSummary = inspections.find((item) => item.id === passed.body.id);
    expect(failedSummary).toMatchObject({ conclusion: 'FAIL', photoCount: 2 });
    expect(passedSummary).toMatchObject({ conclusion: 'PASS', photoCount: 0 });

    // Khẳng định lại RL-11 ở tầng truy vấn: mọi lần kiểm Không đạt đều có ít nhất một ảnh.
    // Việc lệnh INSPECTION_RECORD từ chối Không đạt với photos: [] đã có ca riêng ở tc-38.
    for (const item of inspections.filter((row) => row.conclusion === 'FAIL')) {
      expect(item.photoCount).toBeGreaterThanOrEqual(1);
    }
  });

  it('chỉ Tổ trưởng của Tổ thực hiện, Quản lý dự án, QC và Điều phối viên dự án xem được ảnh kiểm', async () => {
    const taskId = await createAcceptedTask('TC-61 Quyền xem ảnh kiểm');
    const requestId = await createRequest(taskId, setup.beforePointId);
    const criteria = await criteriaFor(setup.beforePointId);
    const photo = await uploadPhoto(setup.qcMobile, requestId);
    const recorded = await cmd<RecordedInspection>(setup.qcMobile, 'INSPECTION_RECORD', {
      requestId,
      conclusion: 'FAIL',
      criteria: criteria.map((criterion, index) => ({
        criterionId: criterion.criterionId,
        result: index === 0 ? 'FAIL' : 'PASS',
        ...(index === 0 ? { defectDescription: 'Thiếu con kê tại vị trí kiểm' } : {}),
      })),
      photos: [{ fileKey: photo.fileKey, criterionId: criteria[0]!.criterionId, takenAt: photo.takenAt, clientUuid: photo.clientUuid }],
      clientUuid: randomUUID(),
      deviceTime: new Date().toISOString(),
    });
    expect(recorded.response.status).toBe(200);

    const inspectionId = recorded.body.id;
    const photoUrl = `/api/v1/photos/${photo.fileKey.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`;

    // Tổ trưởng của Tổ thực hiện: xem được cả lần kiểm và tệp ảnh.
    expect((await q<InspectionDetail>(setup.leader, 'INSPECTION', { inspectionId })).response.status).toBe(200);
    expect((await request(photoUrl, { session: setup.leader })).response.status).toBe(200);

    // Quản lý dự án và QC của dự án: xem được.
    for (const session of [setup.manager, setup.otherQc]) {
      expect((await q<InspectionDetail>(session, 'INSPECTION', { inspectionId })).response.status).toBe(200);
      expect((await request(photoUrl, { session })).response.status).toBe(200);
    }

    // Tổ trưởng của Tổ khác trong cùng dự án: ngoài phạm vi nên trả NOT_FOUND, không lộ là có tồn tại.
    await expectError(q(setup.otherLeader, 'INSPECTION', { inspectionId }), 'NOT_FOUND');
    await expectError(request(photoUrl, { session: setup.otherLeader }), 'NOT_FOUND');

    // Người ngoài dự án (chỉ có vai trò ở dự án khác): NOT_FOUND.
    const outsider = await createOutsider();
    await expectError(q(outsider, 'INSPECTION', { inspectionId }), 'NOT_FOUND');
    await expectError(request(photoUrl, { session: outsider }), 'NOT_FOUND');

    // Cần xác thực khi khảo sát thực tế: issue 61 mục "Quyền xem cần kiểm" mong đợi Điều phối viên
    // ngoài khu vực phụ trách nhận NOT_FOUND, nhưng hợp đồng hiện tại khai INSPECTION và PHOTO cho
    // vai trò Điều phối viên với phạm vi PROJECT (packages/shared/src/queries.ts, docs/03 mục 3 và 6:
    // "Điều phối viên xem toàn dự án"), nên Điều phối viên ngoài khu vực vẫn xem được. Muốn đổi phải
    // sửa hợp đồng sang phạm vi AREA, việc đó ngoài phạm vi nhiệm vụ này.
    expect((await q<InspectionDetail>(setup.coordinatorOutsideArea, 'INSPECTION', { inspectionId })).response.status).toBe(200);
    expect((await request(photoUrl, { session: setup.coordinatorOutsideArea })).response.status).toBe(200);
  });
});

async function prepare(suffix: string): Promise<Setup> {
  const projectId = 1;
  const manager = await login('0900000002');
  const coordinator = await login('0900000003');
  const coordinatorOutsideArea = await login('0900000004');
  const qc = await login('0900000005');
  const qcMobile = await login('0900000005', 'Vinacon2026', 'MOBILE');
  const otherQc = await login('0900000006');
  const leader = await login('0900000011', 'Vinacon2026', 'MOBILE');
  const otherLeader = await login('0900000013', 'Vinacon2026', 'MOBILE');
  const area = await db.selectFrom('area').select('id')
    .where('project_id', '=', String(projectId)).where('code', '=', 'K1').executeTakeFirstOrThrow();

  const workType = await cmd<Created>(qc, 'WORK_TYPE_CREATE', {
    projectId,
    code: `TC61-${suffix}`,
    name: 'Loại công việc kiểm chứng ảnh kiểm FR-38',
  });
  expect(workType.response.status).toBe(200);
  const draft = await cmd<Created>(qc, 'CATALOG_DRAFT_CREATE', { workTypeId: workType.body.id });
  expect(draft.response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_DRAFT_SAVE', {
    versionId: draft.body.id,
    changeNote: 'Danh mục có mốc trước thi công để kiểm chứng số ảnh và quyền xem ảnh',
    checklistItems: [
      { group: 'SITE', content: 'Mặt bằng đã bàn giao', isMandatory: true },
      { group: 'MATERIAL', content: 'Vật liệu đúng quy cách', isMandatory: true },
    ],
    inspectionPoints: [
      { name: 'Kiểm tra trước thi công', timing: 'BEFORE', criteria: [
        { content: 'Mặt bằng sạch, không đọng nước', methodTolerance: 'Quan sát trực tiếp' },
        { content: 'Cốt thép đúng vị trí', methodTolerance: 'Đo tại hiện trường' },
      ] },
      // CATALOG_SUBMIT bắt buộc danh mục có ít nhất một mốc sau thi công (FR-14).
      { name: 'Kiểm tra sau thi công', timing: 'AFTER', criteria: [
        { content: 'Đúng kích thước', methodTolerance: 'Đo ba vị trí' },
      ] },
    ],
  })).response.status).toBe(200);
  expect((await cmd(qc, 'CATALOG_SUBMIT', { versionId: draft.body.id })).response.status).toBe(200);
  expect((await cmd(manager, 'CATALOG_ISSUE', { versionId: draft.body.id })).response.status).toBe(200);

  const crew = await db.selectFrom('project_crew as projectCrew')
    .innerJoin('crew', 'crew.id', 'projectCrew.crew_id')
    .innerJoin('crew_member as member', (join) => join.onRef('member.crew_id', '=', 'crew.id')
      .on('member.role', '=', 'LEADER').on('member.valid_to', 'is', null))
    .select('crew.id as id')
    .where('projectCrew.project_id', '=', String(projectId))
    .where('projectCrew.left_on', 'is', null)
    .where('crew.status', '=', 'ACTIVE')
    .where('member.account_id', '=', String(leader.accountId))
    .executeTakeFirstOrThrow();
  const point = await db.selectFrom('inspection_point').select('id')
    .where('version_id', '=', String(draft.body.id))
    .where('timing', '=', 'BEFORE')
    .executeTakeFirstOrThrow();
  return {
    projectId,
    areaId: Number(area.id),
    crewId: Number(crew.id),
    manager,
    coordinator,
    coordinatorOutsideArea,
    qc,
    qcMobile,
    otherQc,
    leader,
    otherLeader,
    workTypeId: workType.body.id,
    beforePointId: Number(point.id),
  };
}

async function createAcceptedTask(name: string): Promise<number> {
  const created = await cmd<Created>(setup.coordinator, 'TASK_CREATE', {
    projectId: setup.projectId,
    areaId: setup.areaId,
    workTypeId: setup.workTypeId,
    name,
    plannedStartDate: '2026-11-02',
    dueDate: '2026-11-06',
    predecessorIds: [],
  });
  expect(created.response.status).toBe(200);
  expect((await cmd(setup.coordinator, 'TASK_ASSIGN', { taskIds: [created.body.id], crewId: setup.crewId })).response.status).toBe(200);
  expect((await cmd(setup.leader, 'TASK_ACCEPT', { taskId: created.body.id })).response.status).toBe(200);
  return created.body.id;
}

async function createRequest(taskId: number, pointId: number): Promise<number> {
  const request = await cmd<Created>(setup.leader, 'INSPECTION_REQUEST_BEFORE', {
    taskId,
    inspectionPointId: pointId,
  });
  expect(request.response.status).toBe(200);
  return request.body.id;
}

async function criteriaFor(pointId: number): Promise<{ criterionId: number }[]> {
  const rows = await db.selectFrom('inspection_criterion').select('id')
    .where('point_id', '=', String(pointId)).orderBy('sort_order').execute();
  return rows.map((row) => ({ criterionId: Number(row.id) }));
}

interface UploadedPhoto {
  fileKey: string;
  clientUuid: string;
  takenAt: string;
}

async function uploadPhoto(session: Session, requestId: number): Promise<UploadedPhoto> {
  const clientUuid = randomUUID();
  const takenAt = new Date().toISOString();
  const form = new FormData();
  form.append('clientUuid', clientUuid);
  form.append('requestId', String(requestId));
  form.append('deviceTime', takenAt);
  const fileBuffer = new ArrayBuffer(pngBytes.byteLength);
  new Uint8Array(fileBuffer).set(pngBytes);
  form.append('file', new File([fileBuffer], 'tc-61.png', { type: 'image/png' }));
  const response = await app.request(new Request(new URL('/api/v1/photos', 'http://localhost'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.token}`, 'X-Channel': 'MOBILE' },
    body: form,
  }));
  const body = await response.json() as { data?: { fileKey?: string }; fileKey?: string };
  const fileKey = body.data?.fileKey ?? body.fileKey;
  expect(response.status).toBe(200);
  expect(fileKey).toBeTruthy();
  return { fileKey: fileKey!, clientUuid, takenAt };
}

/** Tài khoản chỉ có vai trò ở dự án khác, dùng cho ca "người ngoài dự án". */
async function createOutsider(): Promise<Session> {
  const admin = await login('0900000001');
  const phone = uniquePhone();
  const created = await cmd<Created>(admin, 'ACCOUNT_CREATE', {
    fullName: 'Tài khoản ngoài dự án TC-61', phone, isAdmin: false,
  });
  expect(created.response.status).toBe(200);
  const temporaryPassword = created.body.data?.tempPassword;
  expect(temporaryPassword).toBeTruthy();
  const otherProject = await cmd<Created>(admin, 'PROJECT_CREATE', {
    code: `T61-${Date.now()}`, name: 'Dự án ngoài phạm vi TC-61', managerAccountId: created.body.id,
  });
  expect(otherProject.response.status).toBe(200);
  const outsider = await login(phone, temporaryPassword!);
  expect((await cmd(outsider, 'AUTH_CHANGE_PASSWORD', {
    currentPassword: temporaryPassword!, newPassword: 'StrongPass8', confirmPassword: 'StrongPass8',
  })).response.status).toBe(200);
  return outsider;
}
