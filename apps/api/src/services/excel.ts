import ExcelJS from 'exceljs';
import { ISSUE_LEVELS, ISSUE_LEVEL_LABEL, TASK_STATUSES, TASK_STATUS_LABEL } from '@vinacon/shared';
import type { OVERVIEW } from '../queries/OVERVIEW';
import type { QueryParsed } from '../queries/types';

export const EXCEL_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface ExportFile {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}

type OverviewData = Awaited<ReturnType<typeof OVERVIEW>>;
type OtherReport = Exclude<QueryParsed<'EXPORT_EXCEL'>['report'], 'overview'>;

type ExcelExportInput = {
  title: string;
  projectCode: string;
  projectName: string;
  exporterName: string;
  exportedAt: Date;
  filterSummary: string;
} & ({ report: 'overview'; data: OverviewData } | { report: OtherReport; data: unknown });

export async function createExcelExport(input: ExcelExportInput): Promise<ExportFile> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = input.exporterName;
  workbook.created = input.exportedAt;
  workbook.modified = input.exportedAt;
  const sheet = workbook.addWorksheet(input.title.slice(0, 31));
  const overview = input.report === 'overview' ? input.data : null;
  const widths = overview ? [32, 29, 21, 14, 14, 16, 19] : [28, 34, 32, 54];
  sheet.columns = widths.map((width) => ({ width }));
  sheet.views = [{ state: 'frozen', ySplit: overview ? 5 : 4, showGridLines: !overview }];
  const width = widths.length;
  addBanner(sheet, width, `Xuất bởi ${input.exporterName}, lúc ${formatDateTime(input.exportedAt)}`).height = 20;
  const title = addBanner(sheet, width, input.title);
  title.height = 32;
  title.font = { name: 'Arial', size: 17, bold: true, color: { argb: 'FFFFFFFF' } };
  title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF17365D' } };
  addBanner(sheet, width, `Dự án: ${input.projectCode} · ${input.projectName}`).height = 24;
  const filters = addBanner(sheet, width, `Phạm vi: ${input.filterSummary}`);
  filters.height = 16 * Math.max(2, Math.ceil(String(filters.getCell(1).value).length / 116));
  if (overview) {
    addBanner(sheet, width, `Số liệu tính lúc ${formatDateTime(new Date(overview.generatedAt))} (giờ Việt Nam)`).height = 20;
  }
  sheet.addRow([]);

  if (overview) appendOverview(sheet, overview, width);
  else appendSections(sheet, input.data);
  const buffer = await workbook.xlsx.writeBuffer();
  const timestamp = formatFileTimestamp(input.exportedAt);
  return {
    bytes: new Uint8Array(buffer),
    mimeType: EXCEL_MIME_TYPE,
    fileName: `${safeFileSegment(input.projectCode) || 'Du-an'}_${safeFileSegment(input.title).toLowerCase()}_${timestamp}.xlsx`,
  };
}

function addBanner(sheet: ExcelJS.Worksheet, width: number, value: string): ExcelJS.Row {
  const row = sheet.addRow([value]);
  sheet.mergeCells(row.number, 1, row.number, width);
  row.font = { name: 'Arial', size: 11, color: { argb: 'FF334155' } };
  row.alignment = { vertical: 'middle', wrapText: true, indent: 1 };
  return row;
}

function appendOverview(sheet: ExcelJS.Worksheet, data: OverviewData, width: number): void {
  const startSection = (title: string, headers: string[]) => {
    const band = addBanner(sheet, width, title);
    styleSectionTitle(band);
    band.height = 24;
    const header = sheet.addRow(headers);
    styleHeader(header);
    header.alignment = { vertical: 'middle', wrapText: true };
    header.height = 28;
    return header;
  };
  const addRow = (values: ExcelJS.CellValue[]) => {
    const row = sheet.addRow(values);
    row.font = { name: 'Arial', size: 11, color: { argb: 'FF0F172A' } };
    row.alignment = { vertical: 'middle', wrapText: true };
    row.height = 32;
    return row;
  };
  const formatPercent = (row: ExcelJS.Row, column: number) => {
    row.getCell(column).numFmt = '0.00%';
  };

  const activeCount = data.totalTaskCount - data.cancelledTaskCount;
  const completed = data.tasksByStatus.COMPLETED;
  const openIssues = ISSUE_LEVELS.reduce((total, level) => total + data.openIssuesByLevel[level], 0);
  const firstPass = data.firstPassRateThisWeek;
  const firstPassWeek = `${dateLabel(firstPass.weekStart)} – ${dateLabel(firstPass.weekEnd)}`;
  const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  const highlights: [string, number | string, string][] = [
    ['Công việc', data.totalTaskCount, `${TASK_STATUS_LABEL.CANCELLED}: ${number.format(data.cancelledTaskCount)}`],
    [`Tỷ lệ ${TASK_STATUS_LABEL.COMPLETED}`, activeCount > 0 ? completed / activeCount : 'Chưa có',
      `${number.format(completed)}/${number.format(activeCount)} Công việc, không tính ${TASK_STATUS_LABEL.CANCELLED}`],
    ['Công việc quá hạn', data.overdueCount, 'Theo hạn hiệu lực'],
    ['Vướng mắc đang mở', openIssues, `Quá hạn: ${number.format(data.overdueIssues)}`],
    ['Hàng chờ QC', data.queueCount,
      `Chờ lâu nhất: ${data.longestWaitHours === null ? 'Chưa có' : `${number.format(data.longestWaitHours)} giờ`}`],
    ['Đạt ở lần kiểm đầu', firstPass.rate === null ? 'Chưa có' : firstPass.rate / 100,
      `${number.format(firstPass.passedCount)}/${number.format(firstPass.totalCount)} mốc · Tuần ${firstPassWeek}`],
  ];
  const highlightsHeader = startSection('Chỉ số tổng quan', ['Chỉ số', 'Giá trị', 'Diễn giải']);
  sheet.mergeCells(highlightsHeader.number, 3, highlightsHeader.number, width);
  highlightsHeader.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
  highlights.forEach((values, index) => {
    const row = addRow(values);
    sheet.mergeCells(row.number, 3, row.number, width);
    const value = row.getCell(2);
    value.font = { ...row.font, bold: true, color: { argb: 'FF17365D' } };
    value.alignment = { vertical: 'middle', horizontal: 'center' };
    if (index === 1 || index === 5) formatPercent(row, 2);
  });

  sheet.addRow([]);
  startSection('Công việc theo trạng thái', ['Trạng thái', 'Số Công việc']);
  for (const status of TASK_STATUSES) {
    const count = data.tasksByStatus[status];
    if (count > 0) addRow([TASK_STATUS_LABEL[status], count]);
  }
  if (data.totalTaskCount === 0) addBanner(sheet, width, 'Chưa có Công việc trong phạm vi lọc').height = 22;

  sheet.addRow([]);
  startSection('Vướng mắc đang mở theo cấp', ['Cấp', 'Đang mở', 'Quá hạn']);
  for (const level of ISSUE_LEVELS) {
    addRow([ISSUE_LEVEL_LABEL[level], data.openIssuesByLevel[level], data.overdueIssuesByLevel[level]]);
  }

  sheet.addRow([]);
  const areaHeader = startSection(`Tỷ lệ ${TASK_STATUS_LABEL.COMPLETED} theo khu vực`, [
    'Khu vực', 'Hạng mục', `Công việc\n(không tính ${TASK_STATUS_LABEL.CANCELLED})`, TASK_STATUS_LABEL.COMPLETED,
    TASK_STATUS_LABEL.CANCELLED, `Tỷ lệ ${TASK_STATUS_LABEL.COMPLETED}`, 'Vướng mắc đang mở',
  ]);
  areaHeader.height = 34;
  for (const area of data.completionByArea) {
    const row = addRow([
      `${area.areaCode} · ${area.areaName}`, `${area.sectionCode} · ${area.sectionName}`, area.totalActiveCount,
      area.completedCount, area.cancelledCount, area.completionRate === null ? 'Chưa có' : area.completionRate / 100,
      area.openIssueCount,
    ]);
    row.height = 15 * Math.max(2, Math.ceil(String(row.getCell(1).value).length / 29), Math.ceil(String(row.getCell(2).value).length / 26));
    row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
    formatPercent(row, 6);
  }
  if (data.completionByArea.length > 0) {
    sheet.autoFilter = { from: { row: areaHeader.number, column: 1 }, to: { row: sheet.rowCount, column: width } };
  } else {
    addBanner(sheet, width, 'Chưa có khu vực trong phạm vi lọc').height = 22;
  }
}

function dateLabel(isoDate: string): string {
  return isoDate.split('-').reverse().join('/');
}

function appendSections(sheet: ExcelJS.Worksheet, data: unknown): void {
  if (Array.isArray(data)) {
    appendArraySection(sheet, 'Dữ liệu', data);
    return;
  }
  if (!isRecord(data)) {
    appendValueSection(sheet, 'Dữ liệu', data);
    return;
  }
  for (const [section, value] of Object.entries(data)) {
    const rows = Array.isArray(value) ? value : null;
    if (rows) {
      appendArraySection(sheet, section, rows);
    } else if (isRecord(value)) {
      appendValueSection(sheet, section, flattenObject(value));
    } else {
      appendValueSection(sheet, section, [{ field: section, value }]);
    }
  }
}

function appendArraySection(sheet: ExcelJS.Worksheet, title: string, rows: unknown[]): void {
  sheet.addRow([humanize(title)]);
  styleSectionTitle(sheet.lastRow);
  const records: Array<Record<string, unknown>> = rows.map((row, index) => isRecord(row)
    ? { STT: index + 1, ...row }
    : { STT: index + 1, 'Giá trị': row });
  const columns = [...new Set(records.flatMap((record) => Object.keys(record)))];
  if (columns.length === 0) {
    sheet.addRow(['Không có dữ liệu']);
    return;
  }
  const header = sheet.addRow(columns.map(humanize));
  styleHeader(header);
    for (const record of records) appendTypedRow(sheet, columns.map((column) => record[column]));
}

function appendValueSection(sheet: ExcelJS.Worksheet, title: string, value: unknown): void {
  sheet.addRow([humanize(title)]);
  styleSectionTitle(sheet.lastRow);
  const records = Array.isArray(value)
    ? value.filter(isRecord).map((record) => ({ field: String(record.field ?? ''), value: record.value }))
    : [];
  const header = sheet.addRow(['Chỉ số', 'Giá trị']);
  styleHeader(header);
  for (const record of records) appendTypedRow(sheet, [record.field, record.value]);
  if (records.length === 0) appendTypedRow(sheet, ['Giá trị', value]);
}

function appendTypedRow(sheet: ExcelJS.Worksheet, values: unknown[]): void {
  const converted = values.map(toCellValue);
  const row = sheet.addRow(converted);
  converted.forEach((value, index) => {
    if (value instanceof Date) row.getCell(index + 1).numFmt = 'dd/mm/yyyy';
    if (typeof value === 'number') row.getCell(index + 1).numFmt = Number.isInteger(value) ? '#,##0' : '#,##0.0##';
  });
}

function flattenObject(record: Record<string, unknown>): Array<{ field: string; value: unknown }> {
  return Object.entries(record).map(([field, value]) => ({ field: humanize(field), value }));
}

function styleSectionTitle(row: ExcelJS.Row | undefined): void {
  if (!row) return;
  row.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF0F172A' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
}

function styleHeader(row: ExcelJS.Row): void {
  row.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
}

function toCellValue(value: unknown): ExcelJS.CellValue {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') {
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
    if (match) return new Date(Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1])));
    return value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value instanceof Date) return value;
  // Mảng đối tượng (ảnh kiểm, tiêu chí lỗi) không được đổ nguyên JSON vào một ô: chuỗi dài quá
  // 32.767 ký tự làm ExcelJS hỏng cả tệp, và nội dung cũng không đọc được. Ghi số lượng kèm
  // đường dẫn ảnh để người đọc mở lại trong hồ sơ điện tử.
  if (Array.isArray(value)) return summarizeArray(value);
  return JSON.stringify(value);
}

function summarizeArray(value: unknown[]): string {
  if (value.length === 0) return '';
  const photos = value.filter((item) => isRecord(item) && typeof item.url === 'string');
  if (photos.length === value.length) {
    return photos.map((item) => String((item as Record<string, unknown>).url)).join('; ');
  }
  const labels = value.map((item) => {
    if (!isRecord(item)) return String(item);
    const content = item.content ?? item.name ?? item.code ?? item.fileKey;
    return content === undefined ? JSON.stringify(item) : String(content);
  });
  return labels.join('; ');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function humanize(value: string): string {
  const labels: Record<string, string> = {
    generatedAt: 'Thời điểm lập', tasksByStatus: 'Công việc theo trạng thái', totalTaskCount: 'Tổng Công việc',
    completionByArea: 'Tiến độ theo khu vực', overdueCount: 'Công việc quá hạn', overdueTaskIds: 'Mã Công việc quá hạn',
    openIssuesByLevel: 'Vướng mắc đang mở theo mức độ', overdueIssuesByLevel: 'Vướng mắc quá hạn theo mức độ',
    overdueIssues: 'Vướng mắc quá hạn', queueCount: 'Yêu cầu kiểm đang chờ', longestWaitHours: 'Thời gian chờ lâu nhất (giờ)',
    firstPassRateThisWeek: 'Tỷ lệ đạt lần đầu tuần này', byCrew: 'Theo Tổ', byWorkType: 'Theo Loại công việc',
    waitHours: 'Thời gian chờ kiểm (giờ)', failures: 'Lần kiểm Không đạt', weekly: 'Theo tuần',
    byCategory: 'Theo loại vướng mắc', byLevel: 'Theo mức độ', byStatus: 'Theo trạng thái', resolveHours: 'Thời gian xử lý (giờ)',
    escalationSummary: 'Chuyển cấp', overdueOpen: 'Vướng mắc mở quá hạn', byLateTask: 'Công việc có vướng mắc quá hạn',
    items: 'Công việc', total: 'Tổng số', id: 'Mã', code: 'Mã', name: 'Tên', taskCode: 'Mã Công việc', taskName: 'Tên Công việc',
    areaCode: 'Mã Khu vực', areaName: 'Khu vực', crewCode: 'Mã Tổ', crewName: 'Tổ', workTypeCode: 'Mã Loại công việc',
    workTypeName: 'Loại công việc', pointName: 'Mốc kiểm', criterion: 'Tiêu chí', defect: 'Mô tả vướng mắc',
      externalCause: 'Nguyên nhân bên ngoài', period: 'Kỳ', date: 'Ngày', logDate: 'Ngày ghi', content: 'Nội dung',
    workerCount: 'Số người', recordedByName: 'Người ghi', recordedAt: 'Thời điểm ghi', receivedAt: 'Thời điểm nhận',
      myAreasOnly: 'Khu vực phụ trách',
  };
  return labels[value] ?? value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
}

function safeFileSegment(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '')
    .replaceAll('Đ', 'D').replaceAll('đ', 'd')
    .replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function formatDateTime(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('hour')}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`;
}

function formatFileTimestamp(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}`;
}
