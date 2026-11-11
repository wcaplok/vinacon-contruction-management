/** Sinh dữ liệu AS-11 cho TC-54 và đo truy vấn trên CSDL hiệu năng riêng. */
type JsonObject = Record<string, unknown>;
type Session = { token: string; accountId: number };
type LoadArea = { id: number; coordinator: Session };
type LoadProject = { id: number; code: string; areas: LoadArea[]; workTypeId: number };

const PROJECT_COUNT = 5;
const TASKS_PER_PROJECT = 2_000;
const EXPECTED_TOTAL = PROJECT_COUNT * TASKS_PER_PROJECT;
const API_BASE_URL = process.env.PERF_API_URL ?? 'http://127.0.0.1:3001';
const ALLOW_WRITE = process.env.PERF_DATASET_ALLOW_WRITE;
const BENCHMARK_ONLY = process.argv.includes('--benchmark-only');
const REQUEST_COUNT = positiveInteger(process.env.PERF_REQUESTS, 50);
const CONCURRENCY = positiveInteger(process.env.PERF_CONCURRENCY, 5);
const REPORT_FROM = '2026-11-01';
const REPORT_TO = '2027-04-30';
const CODES = ['NXA', 'PERF01', 'PERF02', 'PERF03', 'PERF04'];

function positiveInteger(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error('Cấu hình phải là số nguyên dương.');
  return parsed;
}

function asObject(value: unknown, label: string): JsonObject {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`Phản hồi không đúng dạng tại ${label}.`);
  return value as JsonObject;
}

function asArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Phản hồi không có danh sách tại ${label}.`);
  return value;
}

function asId(value: unknown, label: string): number {
  const id = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(id) || id < 1) throw new Error(`Không lấy được mã định danh tại ${label}.`);
  return id;
}

function requireSafeTarget(): void {
  if (ALLOW_WRITE !== 'YES') throw new Error('Chỉ chạy khi PERF_DATASET_ALLOW_WRITE=YES.');
  const apiUrl = new URL(API_BASE_URL);
  if (!['127.0.0.1', 'localhost'].includes(apiUrl.hostname) || !['http:', 'https:'].includes(apiUrl.protocol)) {
    throw new Error('Chỉ gửi dữ liệu đo tới API trên máy này.');
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('Cần DATABASE_URL để xác nhận CSDL hiệu năng riêng.');
  const database = new URL(databaseUrl);
  if (!['127.0.0.1', 'localhost'].includes(database.hostname) || database.pathname !== '/vinacon_perf') {
    throw new Error('Chỉ cho phép chạy khi DATABASE_URL trỏ tới CSDL vinacon_perf trên máy này.');
  }
}

async function api<T = unknown>(path: string, options: { method?: string; body?: unknown; session?: Session } = {}): Promise<T> {
  const headers = new Headers({ 'X-Forwarded-For': '127.0.0.1' });
  if (options.session) {
    headers.set('Authorization', `Bearer ${options.session.token}`);
    headers.set('X-Channel', 'WEB');
  }
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await fetch(new URL(`/api/v1${path}`, API_BASE_URL), {
    method: options.method ?? 'GET', headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  let payload: unknown;
  try { payload = await response.json(); } catch { payload = null; }
  if (!response.ok) throw new Error(`${options.method ?? 'GET'} ${path} HTTP ${response.status}: ${JSON.stringify(payload)}`);
  return payload as T;
}

async function command<T = unknown>(session: Session, path: string, body: JsonObject): Promise<T> {
  return api<T>(path, { method: 'POST', body, session });
}

async function login(phone: string): Promise<Session> {
  const result = asObject(await api('/auth/login', { method: 'POST', body: { phone, password: 'Vinacon2026', channel: 'WEB' } }), 'đăng nhập');
  const me = asObject(result.me, 'đăng nhập.me');
  if (typeof result.token !== 'string') throw new Error('Phản hồi đăng nhập không có phiên.');
  return { token: result.token, accountId: asId(me.accountId, 'đăng nhập.me.accountId') };
}

function responseId(value: unknown, label: string): number {
  return asId(asObject(value, label).id, `${label}.id`);
}

async function sourceWorkTypeId(qc: Session): Promise<number> {
  const projects = asArray(await api('/projects?q=NXA', { session: qc }), 'dự án nguồn');
  const project = projects.map((item) => asObject(item, 'dự án')).find((item) => item.code === 'NXA');
  if (!project) throw new Error('Không tìm thấy dự án nguồn NXA.');
  const types = asArray(await api(`/projects/${asId(project.id, 'dự án NXA')}/work-types?onlyUsable=true`, { session: qc }), 'Loại công việc nguồn');
  const type = types.map((item) => asObject(item, 'Loại công việc')).find((item) => item.code === 'LCV-04');
  if (!type) throw new Error('Dự án NXA chưa có Loại công việc LCV-04 dùng được.');
  return asId(type.id, 'Loại công việc LCV-04');
}

async function createLoadProject(admin: Session, pm: Session, co: Session, qc: Session, sourceId: number, index: number): Promise<LoadProject> {
  const code = `PERF0${index}`;
  const projectId = responseId(await command(admin, '/projects', { code, name: `Dữ liệu đo hiệu năng TC-54 ${index}`, managerAccountId: pm.accountId }), `dự án ${code}`);
  const sectionId = responseId(await command(pm, `/projects/${projectId}/sections`, { projectId, code: 'HM01', name: 'Hạng mục đo hiệu năng' }), `hạng mục ${code}`);
  const areas: LoadArea[] = [];
  for (let index = 1; index <= 3; index += 1) {
    const areaId = responseId(await command(pm, `/sections/${sectionId}/areas`, {
      sectionId, code: `KV0${index}`, name: `Khu vực đo hiệu năng ${index}`, locationDesc: 'Phạm vi dữ liệu TC-54',
    }), `khu vực ${code}`);
    areas.push({ id: areaId, coordinator: co });
  }
  await command(pm, `/projects/${projectId}/members`, { projectId, accountId: co.accountId, role: 'COORDINATOR', areaIds: areas.map((area) => area.id) });
  await command(pm, `/projects/${projectId}/members`, { projectId, accountId: qc.accountId, role: 'QC', areaIds: [] });
  const workTypeId = responseId(await command(qc, `/projects/${projectId}/work-types/copy`, { projectId, sourceWorkTypeId: sourceId }), `Loại công việc ${code}`);
  const versions = asArray(await api(`/work-types/${workTypeId}/versions`, { session: qc }), `phiên bản ${code}`);
  const draft = versions.map((item) => asObject(item, 'phiên bản danh mục')).find((item) => item.status === 'DRAFT');
  if (!draft) throw new Error(`Không tìm thấy phiên bản Nháp của ${code}.`);
  const versionId = asId(draft.id, `phiên bản ${code}`);
  await command(qc, `/catalog-versions/${versionId}/submit`, { versionId });
  await command(pm, `/catalog-versions/${versionId}/issue`, { versionId });
  await command(pm, `/projects/${projectId}/activate`, { projectId });
  return { id: projectId, code, areas, workTypeId };
}

async function getLoadProjects(admin: Session, pm: Session, co: Session, coSecondary: Session, benchmarkOnly: boolean): Promise<LoadProject[]> {
  const rows = asArray(await api('/projects', { session: admin }), 'danh sách dự án').map((item) => asObject(item, 'dự án'));
  const selected = rows.filter((item) => CODES.includes(String(item.code)));
  const found = selected.map((item) => String(item.code)).sort();
  if (benchmarkOnly) {
    if (rows.length !== PROJECT_COUNT || JSON.stringify(found) !== JSON.stringify([...CODES].sort())) {
      throw new Error(`CSDL không chỉ chứa đúng năm dự án đo: ${found.join(', ') || 'không có'}.`);
    }
  } else if (rows.length !== 1 || found.length !== 1 || found[0] !== 'NXA') {
    throw new Error('CSDL phải mới, chỉ có đúng dự án NXA và chưa có dữ liệu khác.');
  }

  const nxa = selected.find((item) => item.code === 'NXA');
  if (!nxa) throw new Error('Không tìm thấy dự án NXA.');
  const nxaId = asId(nxa.id, 'dự án NXA');
  const structure = asObject(await api(`/projects/${nxaId}/structure`, { session: pm }), 'cấu trúc NXA');
  const sections = asArray(structure.sections, 'hạng mục NXA').map((item) => asObject(item, 'hạng mục NXA'));
  const areas = sections.flatMap((item) => asArray(item.areas, 'khu vực NXA').map((area) => asObject(area, 'khu vực NXA')));
  const nxaAreas: LoadArea[] = areas.filter((item) => ['K1', 'K2', 'K3'].includes(String(item.code))).map((item) => ({
    id: asId(item.id, 'khu vực NXA'),
    coordinator: item.code === 'K3' ? coSecondary : co,
  }));
  const types = asArray(await api(`/projects/${nxaId}/work-types?onlyUsable=true`, { session: pm }), 'Loại công việc NXA');
  const type = types.map((item) => asObject(item, 'Loại công việc NXA')).find((item) => item.code === 'LCV-04');
  if (nxaAreas.length !== 3 || !type) throw new Error('Cần các khu vực K1–K3 và Loại công việc LCV-04 hiệu lực ở NXA.');
  const projects: LoadProject[] = [{ id: nxaId, code: 'NXA', areas: nxaAreas, workTypeId: asId(type.id, 'Loại công việc NXA') }];

  for (const item of selected.filter((row) => row.code !== 'NXA')) {
    const id = asId(item.id, 'dự án đo');
    const projectStructure = asObject(await api(`/projects/${id}/structure`, { session: pm }), 'cấu trúc dự án đo');
    const projectSections = asArray(projectStructure.sections, 'hạng mục đo').map((section) => asObject(section, 'hạng mục đo'));
    const projectAreas = projectSections.flatMap((section) => asArray(section.areas, 'khu vực đo').map((areaRow) => asObject(areaRow, 'khu vực đo')));
    const loadAreas: LoadArea[] = projectAreas.filter((areaRow) => ['KV01', 'KV02', 'KV03'].includes(String(areaRow.code))).map((areaRow) => ({
      id: asId(areaRow.id, 'khu vực đo'), coordinator: co,
    }));
    const projectTypes = asArray(await api(`/projects/${id}/work-types?onlyUsable=true`, { session: pm }), 'Loại công việc đo');
    const projectType = projectTypes.map((typeRow) => asObject(typeRow, 'Loại công việc đo')).find((typeRow) => typeRow.code === 'LCV-04');
    if (loadAreas.length !== 3 || !projectType) throw new Error(`Thiếu dữ liệu cấu hình tại ${String(item.code)}.`);
    projects.push({ id, code: String(item.code), areas: loadAreas, workTypeId: asId(projectType.id, 'Loại công việc đo') });
  }
  return projects;
}

async function assertTaskCounts(pm: Session, projects: LoadProject[], expected: number): Promise<void> {
  for (const project of projects) {
    const query = new URLSearchParams({ page: '1', pageSize: '1' });
    const result = asObject(await api(`/projects/${project.id}/tasks?${query}`, { session: pm }), `đếm ${project.code}`);
    if (Number(result.total) !== expected) throw new Error(`${project.code} có ${String(result.total)} Công việc; yêu cầu ${expected}.`);
  }
}

async function generateTasks(project: LoadProject, report: (completed: number) => void): Promise<void> {
  for (let index = 1; index <= TASKS_PER_PROJECT; index += 1) {
    const area = project.areas[(index - 1) % project.areas.length];
    await command(area.coordinator, `/projects/${project.id}/tasks`, {
      projectId: project.id, areaId: area.id, workTypeId: project.workTypeId,
      name: `Công việc đo hiệu năng ${String(index).padStart(4, '0')}`,
      description: 'Bản ghi riêng phục vụ đo TC-54; không dùng cho thi công thật.',
      plannedStartDate: REPORT_FROM, dueDate: REPORT_TO, plannedQuantity: 1, unit: 'đợt', predecessorIds: [],
    });
    if (index % 250 === 0 || index === TASKS_PER_PROJECT) report(index);
  }
}

function percentile(values: number[], fraction: number): number {
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.max(0, Math.ceil(ordered.length * fraction) - 1)];
}

async function benchmark(title: string, path: string, session: Session): Promise<void> {
  const latencies: number[] = [];
  let next = 0;
  const workers = Array.from({ length: Math.min(CONCURRENCY, REQUEST_COUNT) }, async () => {
    while (next < REQUEST_COUNT) {
      const index = next++;
      const started = performance.now();
      await api(path, { session });
      latencies[index] = performance.now() - started;
    }
  });
  await Promise.all(workers);
  console.log(`${title}: p50 ${Math.round(percentile(latencies, 0.5))} ms; p95 ${Math.round(percentile(latencies, 0.95))} ms; lớn nhất ${Math.round(Math.max(...latencies))} ms`);
}

async function main(): Promise<void> {
  requireSafeTarget();
  const admin = await login('0900000001');
  const pm = await login('0900000002');
  const co = await login('0900000003');
  const coSecondary = await login('0900000004');
  const qc = await login('0900000005');
  let projects: LoadProject[];

  if (BENCHMARK_ONLY) {
    projects = await getLoadProjects(admin, pm, co, coSecondary, true);
    await assertTaskCounts(pm, projects, TASKS_PER_PROJECT);
  } else {
    const baseline = await getLoadProjects(admin, pm, co, coSecondary, false);
    await assertTaskCounts(pm, baseline, 0);
    const sourceId = await sourceWorkTypeId(qc);
    const generated = await Promise.all([1, 2, 3, 4].map((index) => createLoadProject(admin, pm, co, qc, sourceId, index)));
    projects = [baseline[0], ...generated];
    console.log(`Đã chuẩn bị ${projects.length} dự án; sinh ${EXPECTED_TOTAL.toLocaleString('vi-VN')} Công việc.`);
    const progress = new Map(projects.map((project) => [project.code, 0]));
    const started = performance.now();
    await Promise.all(projects.map((project) => generateTasks(project, (completed) => {
      progress.set(project.code, completed);
      const total = [...progress.values()].reduce((sum, count) => sum + count, 0);
      console.log(`Đã tạo ${total.toLocaleString('vi-VN')}/${EXPECTED_TOTAL.toLocaleString('vi-VN')} Công việc; ${project.code}: ${completed.toLocaleString('vi-VN')}`);
    })));
    console.log(`Sinh dữ liệu xong sau ${((performance.now() - started) / 1_000).toFixed(1)} giây.`);
    await assertTaskCounts(pm, projects, TASKS_PER_PROJECT);
  }

  const project = projects[0];
  const overview = `/projects/${project.id}/overview`;
  const progress = `/projects/${project.id}/reports/progress?${new URLSearchParams({ from: REPORT_FROM, to: REPORT_TO, period: 'MONTH' })}`;
  const quality = `/projects/${project.id}/reports/quality?${new URLSearchParams({ from: REPORT_FROM, to: REPORT_TO })}`;
  console.log(`Đã xác nhận ${(projects.length * TASKS_PER_PROJECT).toLocaleString('vi-VN')} Công việc (${projects.length} dự án × ${TASKS_PER_PROJECT.toLocaleString('vi-VN')}).`);
  console.log(`Đo từng điểm cuối: ${REQUEST_COUNT} yêu cầu, đồng thời tối đa ${CONCURRENCY}; tính cả thời gian đọc phản hồi.`);
  await benchmark('Tổng quan dự án', overview, pm);
  await benchmark('Báo cáo tiến độ tháng', progress, pm);
  await benchmark('Báo cáo chất lượng', quality, pm);
  console.log('Mốc TC-54: p95 ≤ 2.000 ms; truy vấn báo cáo ≤ 5.000 ms.');
}

main().catch((error: unknown) => {
  console.error(`Lỗi: ${error instanceof Error ? error.message : 'không xác định'}`);
  process.exitCode = 1;
});
