import { sql } from 'kysely';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import type { QueryHandler, QueryParsed } from './types';

type ReportParams = QueryParsed<'REPORT_QUALITY'>;
type InspectionRow = {
  id: string | number;
  taskId: string | number;
  taskCode: string;
  taskName: string;
  areaCode: string;
  areaName: string;
  workTypeId: string | number;
  workTypeCode: string;
  workTypeName: string;
  pointId: string | number;
  pointName: string;
  timing: 'BEFORE' | 'AFTER';
  crewId: string | number;
  crewCode: string;
  crewName: string;
  inspectorId: string | number;
  inspectorName: string;
  recordedAt: Date | string;
  receivedAt: Date | string | null;
  queuedAt: Date | string;
  requestStatus: string;
  conclusion: 'PASS' | 'FAIL';
  externalCause: boolean;
  attemptNo: number;
};
type FailurePhoto = {
  inspectionId: string | number;
  fileKey: string;
  criterionId: string | number | null;
  takenAt: Date | string;
};
type QualityGroup = {
  firstPassTotal: number;
  firstPassPassed: number;
  reworkCount: number;
  externalCauseCount: number;
  firstPassTaskIds: Set<number>;
  firstPassPassedTaskIds: Set<number>;
  reworkTaskIds: Set<number>;
  externalCauseTaskIds: Set<number>;
};
type WeeklyGroup = QualityGroup & {
  waitHours: number[];
};

export const REPORT_QUALITY: QueryHandler<'REPORT_QUALITY'> = async (ctx, params) => {
  const project = await db.selectFrom('project')
    .select('id')
    .where('id', '=', String(params.projectId))
    .executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');
  if (params.from > params.to) {
    throw new ApiError('VALIDATION', 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc');
  }

  const coordinatorAreaIds = ctx.actingRole === 'COORDINATOR'
    ? [...(ctx.projects.get(params.projectId)?.areaIds ?? [])]
    : null;
  if (coordinatorAreaIds !== null && (
    coordinatorAreaIds.length === 0
    || (params.areaId !== undefined && !coordinatorAreaIds.includes(params.areaId))
  )) return emptyReport();

  let firstQuery = selectInspections(params, coordinatorAreaIds, true, false)
    .where((eb) => eb('inspection.id', '=', eb.selectFrom('inspection as first')
      .select('first.id')
      .whereRef('first.task_id', '=', 'inspection.task_id')
      .whereRef('first.inspection_point_id', '=', 'inspection.inspection_point_id')
      .where('first.apply_status', '!=', 'NOT_APPLIED')
      .orderBy('first.recorded_at', 'asc')
      .orderBy('first.id', 'asc')
      .limit(1)));
  if (params.crewId !== undefined) firstQuery = firstQuery.where('inspection.crew_id', '=', String(params.crewId));
  const firstRows = await firstQuery.orderBy('inspection.recorded_at', 'asc')
    .orderBy('inspection.id', 'asc').execute();
  const periodRows = await selectInspections(params, coordinatorAreaIds, true, true)
    .orderBy('inspection.recorded_at', 'asc')
    .orderBy('inspection.id', 'asc')
    .execute();

  const firstPassRows = firstRows as InspectionRow[];
  const inspections = periodRows as InspectionRow[];
  const firstPassTotal = firstPassRows.length;
  const firstPassPassed = firstPassRows.filter((row) => row.conclusion === 'PASS').length;
  const failRows = inspections.filter((row) => row.conclusion === 'FAIL');
  const reworkRows = failRows.filter((row) => !row.externalCause);
  const externalRows = failRows.filter((row) => row.externalCause);
  const waitRows = inspections.filter((row) => row.requestStatus === 'INSPECTED' && row.receivedAt !== null);
  const waitValues = waitRows.map(waitHours);

  const byCrew = new Map<number, QualityGroup & { crewCode: string; crewName: string }>();
  const byWorkType = new Map<number, QualityGroup & { workTypeCode: string; workTypeName: string }>();
  for (const row of firstPassRows) {
    const crew = getCrewGroup(byCrew, row);
    addFirstPass(crew, row);
    const workType = getWorkTypeGroup(byWorkType, row);
    addFirstPass(workType, row);
  }
  for (const row of reworkRows) {
    addFailure(getCrewGroup(byCrew, row), row, false);
    addFailure(getWorkTypeGroup(byWorkType, row), row, false);
  }
  for (const row of externalRows) {
    addFailure(getCrewGroup(byCrew, row), row, true);
    addFailure(getWorkTypeGroup(byWorkType, row), row, true);
  }

  const weekly = createWeeklyGroups(params.from, params.to);
  for (const row of firstPassRows) {
    const week = weekly.get(mondayOf(localDate(row.recordedAt)))!;
    addFirstPass(week, row);
  }
  for (const row of reworkRows) addFailure(weekly.get(mondayOf(localDate(row.recordedAt)))!, row, false);
  for (const row of externalRows) addFailure(weekly.get(mondayOf(localDate(row.recordedAt)))!, row, true);
  for (const row of waitRows) weekly.get(mondayOf(localDate(row.recordedAt)))!.waitHours.push(waitHours(row));

  const failures = await buildFailures(failRows);
  return {
    generatedAt: new Date().toISOString(),
    summary: {
      firstPassTotal,
      firstPassPassed,
      firstPassRate: percentage(firstPassPassed, firstPassTotal),
      reworkCount: reworkRows.length,
      externalCauseCount: externalRows.length,
      firstPassTaskIds: uniqueIds(firstPassRows),
      firstPassPassedTaskIds: uniqueIds(firstPassRows.filter((row) => row.conclusion === 'PASS')),
      reworkTaskIds: uniqueIds(reworkRows),
      externalCauseTaskIds: uniqueIds(externalRows),
    },
    byCrew: [...byCrew.entries()].map(([crewId, group]) => ({
      crewId,
      crewCode: group.crewCode,
      crewName: group.crewName,
      ...groupOutput(group),
      filter: { crewId },
    })).sort((a, b) => a.crewCode.localeCompare(b.crewCode, 'vi')),
    byWorkType: [...byWorkType.entries()].map(([workTypeId, group]) => ({
      workTypeId,
      workTypeCode: group.workTypeCode,
      workTypeName: group.workTypeName,
      ...groupOutput(group),
      filter: { workTypeId },
    })).sort((a, b) => a.workTypeCode.localeCompare(b.workTypeCode, 'vi')),
    waitHours: {
      avg: average(waitValues),
      max: maximum(waitValues),
      inspectedRequestCount: waitRows.length,
      taskIds: uniqueIds(waitRows),
    },
    failures,
    weekly: [...weekly.entries()].map(([weekStart, group]) => {
      const weekEnd = addDays(weekStart, 6);
      return {
        weekStart,
        weekEnd,
        weekLabel: `${formatDate(weekStart)} – ${formatDate(weekEnd)}`,
        firstPassTotal: group.firstPassTotal,
        firstPassPassed: group.firstPassPassed,
        firstPassRate: percentage(group.firstPassPassed, group.firstPassTotal),
        reworkCount: group.reworkCount,
        externalCauseCount: group.externalCauseCount,
        totalFailCount: group.reworkCount + group.externalCauseCount,
        waitHoursAvg: average(group.waitHours),
        waitHoursMax: maximum(group.waitHours),
        firstPassTaskIds: sortedIds(group.firstPassTaskIds),
        reworkTaskIds: sortedIds(group.reworkTaskIds),
        externalCauseTaskIds: sortedIds(group.externalCauseTaskIds),
      };
    }),
  };
};

function selectInspections(
  params: ReportParams,
  coordinatorAreaIds: number[] | null,
  withinRange: boolean,
  filterCrew: boolean,
) {
  let query = db.selectFrom('inspection as inspection')
    .innerJoin('inspection_request as request', 'request.id', 'inspection.request_id')
    .innerJoin('task as task', 'task.id', 'inspection.task_id')
    .innerJoin('area as area', 'area.id', 'task.area_id')
    .innerJoin('work_type as workType', 'workType.id', 'task.work_type_id')
    .innerJoin('inspection_point as point', 'point.id', 'inspection.inspection_point_id')
    .innerJoin('account as inspector', 'inspector.id', 'inspection.inspector_id')
    .innerJoin('crew as crew', 'crew.id', 'inspection.crew_id')
    .select([
      'inspection.id as id',
      'task.id as taskId',
      'task.code as taskCode',
      'task.name as taskName',
      'area.code as areaCode',
      'area.name as areaName',
      'workType.id as workTypeId',
      'workType.code as workTypeCode',
      'workType.name as workTypeName',
      'point.id as pointId',
      'point.name as pointName',
      'point.timing as timing',
      'crew.id as crewId',
      'crew.code as crewCode',
      'crew.name as crewName',
      'inspector.id as inspectorId',
      'inspector.full_name as inspectorName',
      'inspection.recorded_at as recordedAt',
      'inspection.received_at as receivedAt',
      'request.queued_at as queuedAt',
      'request.status as requestStatus',
      'inspection.conclusion as conclusion',
      sql<boolean>`EXISTS (
        SELECT 1 FROM issue AS linked_issue
        WHERE linked_issue.inspection_id = inspection.id
          AND linked_issue.external_cause = true
          AND linked_issue.status = 'CLOSED'
      )`.as('externalCause'),
      sql<number>`(
        SELECT COUNT(*)::int FROM inspection AS earlier
        WHERE earlier.task_id = inspection.task_id
          AND earlier.inspection_point_id = inspection.inspection_point_id
          AND earlier.apply_status <> 'NOT_APPLIED'
          AND (earlier.recorded_at, earlier.id) <= (inspection.recorded_at, inspection.id)
      )`.as('attemptNo'),
    ])
    .where('inspection.apply_status', '!=', 'NOT_APPLIED')
    .where(qualityFilter(params, coordinatorAreaIds, withinRange, filterCrew));
  if (params.sectionId !== undefined) query = query.where('area.section_id', '=', String(params.sectionId));
  if (params.areaId !== undefined) query = query.where('task.area_id', '=', String(params.areaId));
  if (params.workTypeId !== undefined) query = query.where('task.work_type_id', '=', String(params.workTypeId));
  if (params.timing !== undefined) query = query.where('point.timing', '=', params.timing);
  if (coordinatorAreaIds !== null) query = query.where('task.area_id', 'in', coordinatorAreaIds.map(String));
  if (withinRange) {
    query = query.where(sql<boolean>`(${sql.ref('inspection.recorded_at')} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${params.from}::date AND ${params.to}::date`);
  }
  if (filterCrew && params.crewId !== undefined) query = query.where('inspection.crew_id', '=', String(params.crewId));
  return query;
}

function qualityFilter(
  params: ReportParams,
  coordinatorAreaIds: number[] | null,
  withinRange: boolean,
  filterCrew: boolean,
) {
  const filters = [
    sql<boolean>`${sql.ref('task.project_id')} = ${String(params.projectId)}`,
    sql<boolean>`${sql.ref('inspection.apply_status')} <> 'NOT_APPLIED'`,
  ];
  if (params.sectionId !== undefined) filters.push(sql<boolean>`${sql.ref('area.section_id')} = ${String(params.sectionId)}`);
  if (params.areaId !== undefined) filters.push(sql<boolean>`${sql.ref('task.area_id')} = ${String(params.areaId)}`);
  if (params.workTypeId !== undefined) filters.push(sql<boolean>`${sql.ref('task.work_type_id')} = ${String(params.workTypeId)}`);
  if (params.timing !== undefined) filters.push(sql<boolean>`${sql.ref('point.timing')} = ${params.timing}`);
  if (coordinatorAreaIds !== null) {
    filters.push(sql<boolean>`${sql.ref('task.area_id')} IN (${sql.join(coordinatorAreaIds.map((id) => sql`${String(id)}`))})`);
  }
  if (withinRange) {
    filters.push(sql<boolean>`(${sql.ref('inspection.recorded_at')} AT TIME ZONE 'Asia/Ho_Chi_Minh')::date BETWEEN ${params.from}::date AND ${params.to}::date`);
  }
  if (filterCrew && params.crewId !== undefined) filters.push(sql<boolean>`${sql.ref('inspection.crew_id')} = ${String(params.crewId)}`);
  return sql<boolean>`${sql.join(filters, sql` AND `)}`;
}

async function buildFailures(rows: InspectionRow[]) {
  if (rows.length === 0) return [];
  const ids = rows.map((row) => String(row.id));
  const [criteria, photos] = await Promise.all([
    db.selectFrom('criterion_result as result')
      .innerJoin('inspection_criterion as criterion', 'criterion.id', 'result.criterion_id')
      .select([
        'result.inspection_id as inspectionId',
        'criterion.id as criterionId',
        'criterion.content as content',
        'result.defect_description as defectDescription',
      ])
      .where('result.inspection_id', 'in', ids)
      .where('result.result', '=', 'FAIL')
      .orderBy('criterion.sort_order')
      .execute(),
    db.selectFrom('inspection_photo as photo')
      .leftJoin('criterion_result as result', 'result.id', 'photo.criterion_result_id')
      .select([
        'photo.inspection_id as inspectionId',
        'photo.file_key as fileKey',
        'result.criterion_id as criterionId',
        'photo.taken_at as takenAt',
      ])
      .where('photo.inspection_id', 'in', ids)
      .orderBy('photo.taken_at')
      .execute(),
  ]);
  const criteriaByInspection = new Map<number, typeof criteria>();
  for (const row of criteria) {
    const inspectionId = Number(row.inspectionId);
    const current = criteriaByInspection.get(inspectionId) ?? [];
    current.push(row);
    criteriaByInspection.set(inspectionId, current);
  }
  const photosByInspection = new Map<number, typeof photos>();
  for (const row of photos) {
    const inspectionId = Number(row.inspectionId);
    const current = photosByInspection.get(inspectionId) ?? [];
    current.push(row);
    photosByInspection.set(inspectionId, current);
  }
  return rows.map((row) => {
    const inspectionId = Number(row.id);
    const failedCriteria = criteriaByInspection.get(inspectionId) ?? [];
    const inspectionPhotos = photosByInspection.get(inspectionId) ?? [];
    return {
      inspectionId,
      taskId: Number(row.taskId),
      taskCode: row.taskCode,
      taskName: row.taskName,
      areaCode: row.areaCode,
      areaName: row.areaName,
      workTypeCode: row.workTypeCode,
      workTypeName: row.workTypeName,
      pointId: Number(row.pointId),
      pointName: row.pointName,
      timing: row.timing,
      attemptNo: Number(row.attemptNo),
      crewId: Number(row.crewId),
      crewCode: row.crewCode,
      crewName: row.crewName,
      inspectorId: Number(row.inspectorId),
      inspectorName: row.inspectorName,
      recordedAt: isoDateTime(row.recordedAt),
      externalCause: row.externalCause,
      criterion: failedCriteria.map((item) => item.content).join('; '),
      defect: failedCriteria.map((item) => item.defectDescription ?? '').filter(Boolean).join('; '),
      criteria: failedCriteria.map((item) => ({
        criterionId: Number(item.criterionId),
        content: item.content,
        defectDescription: item.defectDescription ?? '',
      })),
      photos: inspectionPhotos.map((photo) => ({
        fileKey: photo.fileKey,
        url: `/photos/${photo.fileKey.split('/').map(encodeURIComponent).join('/')}`,
        criterionId: photo.criterionId === null ? null : Number(photo.criterionId),
        takenAt: isoDateTime(photo.takenAt),
      })),
    };
  }).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt) || b.inspectionId - a.inspectionId);
}

function getCrewGroup(map: Map<number, QualityGroup & { crewCode: string; crewName: string }>, row: InspectionRow) {
  const id = Number(row.crewId);
  let group = map.get(id);
  if (!group) {
    group = { ...emptyGroup(), crewCode: row.crewCode, crewName: row.crewName };
    map.set(id, group);
  }
  return group;
}

function getWorkTypeGroup(map: Map<number, QualityGroup & { workTypeCode: string; workTypeName: string }>, row: InspectionRow) {
  const id = Number(row.workTypeId);
  let group = map.get(id);
  if (!group) {
    group = { ...emptyGroup(), workTypeCode: row.workTypeCode, workTypeName: row.workTypeName };
    map.set(id, group);
  }
  return group;
}

function addFirstPass(group: QualityGroup, row: InspectionRow) {
  const taskId = Number(row.taskId);
  group.firstPassTotal += 1;
  group.firstPassTaskIds.add(taskId);
  if (row.conclusion === 'PASS') {
    group.firstPassPassed += 1;
    group.firstPassPassedTaskIds.add(taskId);
  }
}

function addFailure(group: QualityGroup, row: InspectionRow, externalCause: boolean) {
  const taskId = Number(row.taskId);
  if (externalCause) {
    group.externalCauseCount += 1;
    group.externalCauseTaskIds.add(taskId);
  } else {
    group.reworkCount += 1;
    group.reworkTaskIds.add(taskId);
  }
}

function groupOutput(group: QualityGroup) {
  return {
    ...groupCounts(group),
    firstPassTaskIds: sortedIds(group.firstPassTaskIds),
    firstPassPassedTaskIds: sortedIds(group.firstPassPassedTaskIds),
    reworkTaskIds: sortedIds(group.reworkTaskIds),
    externalCauseTaskIds: sortedIds(group.externalCauseTaskIds),
  };
}

function groupCounts(group: QualityGroup) {
  return {
    firstPassTotal: group.firstPassTotal,
    firstPassPassed: group.firstPassPassed,
    firstPassRate: percentage(group.firstPassPassed, group.firstPassTotal),
    reworkCount: group.reworkCount,
    externalCauseCount: group.externalCauseCount,
    totalFailCount: group.reworkCount + group.externalCauseCount,
  };
}

function emptyGroup(): QualityGroup {
  return {
    firstPassTotal: 0,
    firstPassPassed: 0,
    reworkCount: 0,
    externalCauseCount: 0,
    firstPassTaskIds: new Set(),
    firstPassPassedTaskIds: new Set(),
    reworkTaskIds: new Set(),
    externalCauseTaskIds: new Set(),
  };
}

function createWeeklyGroups(from: string, to: string): Map<string, WeeklyGroup> {
  const groups = new Map<string, WeeklyGroup>();
  let weekStart = mondayOf(from);
  const lastWeek = mondayOf(to);
  while (weekStart <= lastWeek) {
    groups.set(weekStart, { ...emptyGroup(), waitHours: [] });
    weekStart = addDays(weekStart, 7);
  }
  return groups;
}

function emptyReport() {
  return {
    generatedAt: new Date().toISOString(),
    summary: {
      firstPassTotal: 0,
      firstPassPassed: 0,
      firstPassRate: null,
      reworkCount: 0,
      externalCauseCount: 0,
      firstPassTaskIds: [],
      firstPassPassedTaskIds: [],
      reworkTaskIds: [],
      externalCauseTaskIds: [],
    },
    byCrew: [],
    byWorkType: [],
    waitHours: { avg: null, max: null, inspectedRequestCount: 0, taskIds: [] },
    failures: [],
    weekly: [],
  };
}

function waitHours(row: InspectionRow): number {
  if (row.receivedAt === null) return 0;
  const waited = (new Date(row.receivedAt).getTime() - new Date(row.queuedAt).getTime()) / 3_600_000;
  return Math.max(0, waited);
}

function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function maximum(values: number[]): number | null {
  return values.length === 0 ? null : Math.round(Math.max(...values) * 10) / 10;
}

function percentage(passed: number, total: number): number | null {
  return total === 0 ? null : Number(((passed * 100) / total).toFixed(1));
}

function uniqueIds(rows: InspectionRow[]): number[] {
  return [...new Set(rows.map((row) => Number(row.taskId)))].sort((a, b) => a - b);
}

function sortedIds(ids: Set<number>): number[] {
  return [...ids].sort((a, b) => a - b);
}

function localDate(value: Date | string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(value));
}

function isoDateTime(value: Date | string): string {
  return new Date(value).toISOString();
}

function mondayOf(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatDate(value: string): string {
  const [year, month, day] = value.split('-');
  return `${day}/${month}/${year}`;
}
