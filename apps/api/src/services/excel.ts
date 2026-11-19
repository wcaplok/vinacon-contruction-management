import ExcelJS from 'exceljs';

export const EXCEL_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export interface ExportFile {
  bytes: Uint8Array;
  mimeType: string;
  fileName: string;
}

export interface ExcelExportInput {
  report: string;
  title: string;
  projectCode: string;
  projectName: string;
  exporterName: string;
  exportedAt: Date;
  filterSummary: string;
  data: unknown;
}

export async function createExcelExport(input: ExcelExportInput): Promise<ExportFile> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = input.exporterName;
  workbook.created = input.exportedAt;
  workbook.modified = input.exportedAt;
  const sheet = workbook.addWorksheet(input.title.slice(0, 31));
  sheet.views = [{ state: 'frozen', ySplit: 4 }];
  sheet.columns = [
    { key: 'section', width: 28 },
    { key: 'record', width: 34 },
    { key: 'field', width: 32 },
    { key: 'value', width: 54 },
  ];
  sheet.mergeCells('A1:D1');
  sheet.getCell('A1').value = `Xuất bởi ${input.exporterName}, lúc ${formatDateTime(input.exportedAt)}`;
  sheet.getCell('A1').font = { name: 'Arial', size: 10, color: { argb: 'FF64748B' } };
  sheet.mergeCells('A2:D2');
  sheet.getCell('A2').value = `${input.projectCode} · ${input.projectName} · ${input.title} · ${input.filterSummary}`;
  sheet.getCell('A2').font = { name: 'Arial', size: 10, color: { argb: 'FF334155' } };
  sheet.addRow([]);

  appendSections(sheet, input.data);
  const buffer = await workbook.xlsx.writeBuffer();
  const timestamp = formatFileTimestamp(input.exportedAt);
  return {
    bytes: new Uint8Array(buffer),
    mimeType: EXCEL_MIME_TYPE,
    fileName: `${safeFileSegment(input.projectCode)}_${safeFileSegment(input.report)}_${timestamp}.xlsx`,
  };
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
  return value.replace(/[^A-Za-z0-9_-]/g, '_');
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
