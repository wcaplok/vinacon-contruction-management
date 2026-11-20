import {
  ISSUE_CATEGORY_LABEL, ISSUE_LEVEL_LABEL, ISSUE_STATUS_LABEL, POINT_TIMING_LABEL, QUERIES,
  TASK_STATUS_LABEL, WARNING_LABEL,
} from '@vinacon/shared';
import { ApiError } from '../db/errors';
import { db } from '../db/kysely';
import { createExcelExport, type ExportFile } from '../services/excel';
import type { QueryHandler, QueryParsed } from './types';
import { DAILY_LOGS } from './DAILY_LOGS';
import { OVERVIEW } from './OVERVIEW';
import { REPORT_ISSUES } from './REPORT_ISSUES';
import { REPORT_PROGRESS } from './REPORT_PROGRESS';
import { REPORT_QUALITY } from './REPORT_QUALITY';
import { TASK_TRACKING } from './TASK_TRACKING';

type Report = QueryParsed<'EXPORT_EXCEL'>['report'];

const reportTitles: Record<Report, string> = {
  overview: 'Báo cáo tổng quan',
  tracking: 'Theo dõi Công việc',
  progress: 'Báo cáo tiến độ',
  quality: 'Báo cáo chất lượng',
  issues: 'Báo cáo vướng mắc',
  'daily-logs': 'Nhật ký thi công',
};

const filterKeys = [
  'sectionId', 'areaId', 'crewId', 'workTypeId', 'from', 'to', 'period', 'timing',
  'category', 'level', 'status', 'date', 'warning', 'myAreasOnly', 'warningsFirst', 'q', 'ids',
] as const;

export const EXPORT_EXCEL: QueryHandler<'EXPORT_EXCEL'> = async (ctx, input): Promise<ExportFile> => {
  const { projectId, report } = input;
  if (ctx.actingRole === 'QC' && report !== 'overview' && report !== 'quality') {
    throw new ApiError('FORBIDDEN', 'QC chỉ được xuất báo cáo tổng quan và báo cáo chất lượng');
  }
  const project = await db.selectFrom('project').select(['code', 'name'])
    .where('id', '=', String(projectId)).executeTakeFirst();
  if (!project) throw new ApiError('NOT_FOUND', 'Không tìm thấy dự án');

  const filterInput = Object.fromEntries(filterKeys
    .filter((key) => input[key] !== undefined)
    .map((key) => [key, input[key]]));
  // EXPORT_EXCEL nhận bộ lọc động qua chuỗi truy vấn, kể cả giá trị false.
  for (const key of ['myAreasOnly', 'warningsFirst']) {
    if (filterInput[key] === 'false') filterInput[key] = false;
  }
  const { filters, ...reportData } = await getReportData(ctx, projectId, report, filterInput);
  const areaScoped = ctx.actingRole === 'COORDINATOR' && report !== 'daily-logs'
    && (!('myAreasOnly' in filters) || filters.myAreasOnly !== false);
  const filterSummary = await summarizeFilters(projectId, report, filters, areaScoped);
  return createExcelExport({
    ...reportData,
    title: reportTitles[report],
    projectCode: project.code,
    projectName: project.name,
    exporterName: ctx.fullName,
    exportedAt: new Date(),
    filterSummary,
  });
};

async function getReportData(
  ctx: Parameters<QueryHandler<'EXPORT_EXCEL'>>[0],
  projectId: number,
  report: Report,
  filters: Record<string, unknown>,
) {
  switch (report) {
    case 'overview': {
      const params = QUERIES.OVERVIEW.params.parse({ projectId, ...filters });
      return { report, data: await OVERVIEW(ctx, params), filters: params };
    }
    case 'tracking': {
      const items: unknown[] = [];
      let page = 1;
      let total = 0;
      const params = QUERIES.TASK_TRACKING.params.parse({ projectId, ...filters, page, pageSize: 100 });
      do {
        const result = await TASK_TRACKING(ctx, { ...params, page }) as { items: unknown[]; total: number };
        items.push(...result.items);
        total = result.total;
        page += 1;
      } while (items.length < total);
      return { report, data: { items, total }, filters: params };
    }
    case 'progress': {
      const params = QUERIES.REPORT_PROGRESS.params.parse({ projectId, ...filters });
      return { report, data: await REPORT_PROGRESS(ctx, params), filters: params };
    }
    case 'quality': {
      const params = QUERIES.REPORT_QUALITY.params.parse({ projectId, ...filters });
      return { report, data: await REPORT_QUALITY(ctx, params), filters: params };
    }
    case 'issues': {
      const params = QUERIES.REPORT_ISSUES.params.parse({ projectId, ...filters });
      return { report, data: await REPORT_ISSUES(ctx, params), filters: params };
    }
    case 'daily-logs': {
      const date = filters.date ?? filters.to ?? filters.from ?? new Date().toISOString().slice(0, 10);
      const params = QUERIES.DAILY_LOGS.params.parse({ projectId, ...filters, date });
      return { report, data: await DAILY_LOGS(ctx, params), filters: params };
    }
  }
}

async function summarizeFilters(
  projectId: number, report: Report, filters: Record<string, unknown>, areaScoped: boolean,
): Promise<string> {
  const project = String(projectId);
  const [section, area, crew, workType] = await Promise.all([
    filters.sectionId === undefined ? undefined : db.selectFrom('project_section')
      .select(['code', 'name']).where('project_id', '=', project).where('id', '=', String(filters.sectionId)).executeTakeFirst(),
    filters.areaId === undefined ? undefined : db.selectFrom('area')
      .select(['code', 'name']).where('project_id', '=', project).where('id', '=', String(filters.areaId)).executeTakeFirst(),
    filters.crewId === undefined ? undefined : db.selectFrom('project_crew as pc').innerJoin('crew as c', 'c.id', 'pc.crew_id')
      .select(['c.code', 'c.name']).where('pc.project_id', '=', project).where('c.id', '=', String(filters.crewId)).executeTakeFirst(),
    filters.workTypeId === undefined ? undefined : db.selectFrom('work_type')
      .select(['code', 'name']).where('project_id', '=', project).where('id', '=', String(filters.workTypeId)).executeTakeFirst(),
  ]);
  const entities: Record<string, { code: string; name: string } | undefined> = {
    sectionId: section, areaId: area, crewId: crew, workTypeId: workType,
  };
  const valueLabels: Record<string, Readonly<Record<string, string>>> = {
    period: { DAY: 'Ngày', WEEK: 'Tuần', MONTH: 'Tháng' },
    timing: POINT_TIMING_LABEL, category: ISSUE_CATEGORY_LABEL, level: ISSUE_LEVEL_LABEL,
    status: report === 'issues' ? ISSUE_STATUS_LABEL : TASK_STATUS_LABEL, warning: WARNING_LABEL,
  };
  const labels: Record<string, string> = {
    sectionId: 'Hạng mục', areaId: 'Khu vực', crewId: 'Tổ', workTypeId: 'Loại công việc',
    from: 'Từ ngày', to: 'Đến ngày', period: 'Kỳ', timing: 'Loại mốc', category: 'Loại vướng mắc',
    level: 'Cấp', status: 'Trạng thái', date: 'Ngày', warning: 'Cảnh báo',
    q: 'Từ khóa', ids: 'Danh sách Công việc',
  };
  const entries = Object.entries(labels).flatMap(([key, label]) => {
    const value = filters[key];
    if (value === undefined || value === '') return [];
    const raw = String(value);
    const entity = entities[key];
    let display = valueLabels[key]?.[raw] ?? raw;
    if (Object.hasOwn(entities, key)) display = entity ? `${entity.code} · ${entity.name}` : 'Không tìm thấy';
    if (key === 'from' || key === 'to' || key === 'date') display = raw.split('-').reverse().join('/');
    if (key === 'ids') display = 'Theo danh sách truy vết';
    return [`${label}: ${display}`];
  });
  return [areaScoped ? 'Khu vực phụ trách' : 'Toàn dự án', ...entries].join(' | ');
}
