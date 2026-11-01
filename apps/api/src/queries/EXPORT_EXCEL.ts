import { QUERIES } from '@vinacon/shared';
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
  const data = await getReportData(ctx, projectId, report, filterInput);
  const exportedAt = new Date();
  return createExcelExport({
    report,
    title: reportTitles[report],
    projectCode: project.code,
    projectName: project.name,
    exporterName: ctx.fullName,
    exportedAt,
    filterSummary: summarizeFilters(filterInput),
    data,
  });
};

async function getReportData(
  ctx: Parameters<QueryHandler<'EXPORT_EXCEL'>>[0],
  projectId: number,
  report: Report,
  filters: Record<string, unknown>,
): Promise<unknown> {
  switch (report) {
    case 'overview': {
      const params = QUERIES.OVERVIEW.params.parse({ projectId, ...filters });
      return OVERVIEW(ctx, params);
    }
    case 'tracking': {
      const items: unknown[] = [];
      let page = 1;
      let total = 0;
      do {
        const params = QUERIES.TASK_TRACKING.params.parse({ projectId, ...filters, page, pageSize: 100 });
        const result = await TASK_TRACKING(ctx, params) as { items: unknown[]; total: number };
        items.push(...result.items);
        total = result.total;
        page += 1;
      } while (items.length < total);
      return { items, total };
    }
    case 'progress': {
      const params = QUERIES.REPORT_PROGRESS.params.parse({ projectId, ...filters });
      return REPORT_PROGRESS(ctx, params);
    }
    case 'quality': {
      const params = QUERIES.REPORT_QUALITY.params.parse({ projectId, ...filters });
      return REPORT_QUALITY(ctx, params);
    }
    case 'issues': {
      const params = QUERIES.REPORT_ISSUES.params.parse({ projectId, ...filters });
      return REPORT_ISSUES(ctx, params);
    }
    case 'daily-logs': {
      const date = filters.date ?? filters.to ?? filters.from ?? new Date().toISOString().slice(0, 10);
      const params = QUERIES.DAILY_LOGS.params.parse({ projectId, ...filters, date });
      return DAILY_LOGS(ctx, params);
    }
  }
}

function summarizeFilters(filters: Record<string, unknown>): string {
  const labels: Record<string, string> = {
    sectionId: 'Hạng mục', areaId: 'Khu vực', crewId: 'Tổ', workTypeId: 'Loại công việc',
    from: 'Từ ngày', to: 'Đến ngày', period: 'Kỳ', timing: 'Loại mốc', category: 'Loại vướng mắc',
    level: 'Mức độ', status: 'Trạng thái', date: 'Ngày', warning: 'Cảnh báo',
  };
  const entries = Object.entries(filters)
    .filter(([key, value]) => labels[key] && value !== '' && value !== undefined)
    .map(([key, value]) => key === 'myAreasOnly' && value === true
      ? 'Phạm vi: Khu vực phụ trách'
      : `${labels[key]}: ${String(value)}`);
  return entries.length > 0 ? entries.join('; ') : 'Tất cả';
}
