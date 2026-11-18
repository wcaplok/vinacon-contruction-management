import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type {
  FormPdfCheck,
  FormPdfField,
  FormPdfInput,
  FormPdfSection,
  FormPdfSignature,
  FormPdfTable,
} from './form-pdf';
import type { ExportFile } from './excel';

const fontDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/fonts');
const timesRegularFont = resolve(fontDirectory, 'TimesNewRoman-Regular.ttf');
const timesBoldFont = resolve(fontDirectory, 'TimesNewRoman-Bold.ttf');
const compatibleRegularFont = resolve(fontDirectory, 'LiberationSerif-Regular.ttf');
const compatibleBoldFont = resolve(fontDirectory, 'LiberationSerif-Bold.ttf');
const pageWidth = 595.28;
const pageHeight = 841.89;
const leftMargin = 42;
const rightMargin = 42;
const topMargin = 28;
const bottomMargin = 40;
const contentWidth = pageWidth - leftMargin - rightMargin;
const bodyBottom = pageHeight - bottomMargin;
const regularFace = 'FormSerif';
const boldFace = 'FormSerifBold';

async function resolveFormFonts(): Promise<[string, string]> {
  try {
    await Promise.all([readFile(timesRegularFont), readFile(timesBoldFont)]);
    return [timesRegularFont, timesBoldFont];
  } catch {
    const systemRegular = findFontconfigFont('Regular');
    const systemBold = findFontconfigFont('Bold');
    if (systemRegular && systemBold) {
      await Promise.all([readFile(systemRegular), readFile(systemBold)]);
      return [systemRegular, systemBold];
    }
    await Promise.all([readFile(compatibleRegularFont), readFile(compatibleBoldFont)]);
    return [compatibleRegularFont, compatibleBoldFont];
  }
}

function findFontconfigFont(style: 'Regular' | 'Bold'): string | null {
  try {
    const result = execFileSync('fc-match', [
      '-f', '%{family}\\n%{file}\\n',
      `Times New Roman:style=${style}`,
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const [familyList, filePath] = result.trim().split(/\r?\n/);
    const isTimesNewRoman = familyList?.split(',').some((family) => family.trim() === 'Times New Roman');
    return isTimesNewRoman && filePath ? filePath : null;
  } catch {
    return null;
  }
}

type FormCode =
  | 'TASK_ASSIGNMENT'
  | 'PRESTART_CHECKLIST'
  | 'TASK_REOPEN'
  | 'CREW_REPORT'
  | 'CORRECTION_REQUEST'
  | 'QUALITY_INSPECTION'
  | 'TASK_ADJUSTMENT'
  | 'ISSUE_REPORT'
  | 'PROGRESS_LOG'
  | 'START_EXCEPTION'
  | 'REVIEW_REQUEST';

export async function createNativeFormPdf(input: FormPdfInput): Promise<ExportFile> {
  const [regularFont, boldFont] = await resolveFormFonts();
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: { Title: input.title, Author: 'VINACON' },
  });
  doc.registerFont(regularFace, regularFont);
  doc.registerFont(boldFace, boldFont);

  const chunks: Buffer[] = [];
  const pdfBuffer = new Promise<Buffer>((resolveBuffer, rejectBuffer) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolveBuffer(Buffer.concat(chunks)));
    doc.on('error', rejectBuffer);
  });

  drawPageHeading(doc, input, false);
  doc.y = drawFormMetadata(doc, input, topMargin + 90);

  if (input.formCode === 'TASK_ASSIGNMENT') {
    drawTaskAssignment(doc, input);
  } else {
    for (const section of input.sections) drawSection(doc, input, section);
  }
  if (input.signatures?.length) drawSignatures(doc, input, input.signatures);

  doc.end();
  const bytes = await pdfBuffer;
  return {
    bytes: new Uint8Array(bytes),
    mimeType: 'application/pdf',
    fileName: `${safeFileSegment(input.projectCode)}_${safeFileSegment(input.formCode)}_${formatFileTimestamp(input.exportedAt)}.pdf`,
  };
}

function drawPageHeading(doc: PDFKit.PDFDocument, input: FormPdfInput, continued: boolean): void {
  const x = leftMargin;
  const columnGap = 14;
  const columnWidth = (contentWidth - columnGap) / 2;
  const rightX = x + columnWidth + columnGap;
  const y = topMargin;

  doc.font(boldFace).fontSize(8.3).fillColor('#111111')
    .text('CÔNG TY CỔ PHẦN ĐẦU TƯ XÂY DỰNG\nVINACON VIỆT NAM', x, y, {
      width: columnWidth,
      align: 'center',
      lineGap: 1,
    });
  doc.font(boldFace).fontSize(8.1).fillColor('#111111')
    .text('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', rightX, y, {
      width: columnWidth,
      align: 'center',
      lineBreak: false,
    });
  doc.font(regularFace).fontSize(8.2).fillColor('#111111')
    .text('Độc lập - Tự do - Hạnh phúc', rightX, y + 12, {
      width: columnWidth,
      align: 'center',
      lineBreak: false,
    });
  const mottoWidth = Math.min(120, doc.widthOfString('Độc lập - Tự do - Hạnh phúc') + 2);
  doc.moveTo(rightX + (columnWidth - mottoWidth) / 2, y + 23)
    .lineTo(rightX + (columnWidth + mottoWidth) / 2, y + 23)
    .lineWidth(0.45).strokeColor('#111111').stroke();

  if (continued) {
    doc.font(regularFace).fontSize(7.8).fillColor('#333333')
      .text(`${input.projectCode} · ${input.taskCode}`, x, y + 32, {
        width: contentWidth,
        align: 'center',
        lineBreak: false,
      });
    doc.font(boldFace).fontSize(10.5).fillColor('#111111')
      .text(`${input.title} (tiếp theo)`, x, y + 46, {
        width: contentWidth,
        align: 'center',
        lineBreak: false,
        ellipsis: true,
      });
    doc.y = y + 68;
    return;
  }

  doc.font(regularFace).fontSize(8.1).fillColor('#111111')
    .text('ngày ........ tháng ........ năm ........', rightX, y + 30, {
      width: columnWidth,
      align: 'right',
      lineBreak: false,
    });
  const titleSize = fitFontSize(doc, input.title, boldFace, 15, 11, contentWidth);
  doc.font(boldFace).fontSize(titleSize).fillColor('#111111')
    .text(input.title.toLocaleUpperCase('vi-VN'), x, y + 54, {
      width: contentWidth,
      align: 'center',
      lineBreak: false,
      ellipsis: true,
    });
  doc.y = y + 78;
}

function drawFormMetadata(doc: PDFKit.PDFDocument, input: FormPdfInput, startY: number): number {
  const values = new Map(input.fields.map((field) => [field.label, field.value]));
  const project = [input.projectCode, input.projectName].filter(Boolean).join(' · ');
  const rows: Array<Array<FormPdfField | null>> = [
    [{ label: 'Dự án', value: project }],
    [
      { label: 'Hạng mục', value: values.get('Hạng mục') ?? '' },
      { label: 'Khu vực', value: values.get('Khu vực') ?? '' },
    ],
    [
      { label: 'Mã Công việc', value: input.taskCode },
      { label: 'Loại công việc', value: values.get('Loại công việc') ?? '' },
    ],
    [{ label: 'Tên Công việc', value: input.taskName }],
    [
      { label: 'Tổ nhận việc', value: values.get('Tổ thực hiện') ?? values.get('Tổ') ?? '' },
      { label: 'Tổ trưởng', value: values.get('Tổ trưởng') ?? '' },
    ],
  ];

  doc.y = startY;
  let y = startY;
  for (const row of rows) {
    const columns = row.length;
    const gap = columns === 1 ? 0 : 18;
    const cellWidth = (contentWidth - gap * (columns - 1)) / columns;
    const cellLineSets = row.map((field) => field ? wrapText(doc, field.value, cellWidth - 8, 9.5, regularFace) : ['']);
    const height = Math.max(23, ...cellLineSets.map((lines) => 10 + lines.length * 10 + 3));
    ensureSpace(doc, input, height);
    y = doc.y;
    row.forEach((field, index) => {
      if (field) drawFieldCell(doc, leftMargin + index * (cellWidth + gap), y, cellWidth, height, field);
    });
    y += height + 2;
    doc.y = y;
  }
  doc.moveTo(leftMargin, y + 2).lineTo(leftMargin + contentWidth, y + 2)
    .lineWidth(0.55).strokeColor('#555555').stroke();
  return y + 8;
}

function drawTaskAssignment(doc: PDFKit.PDFDocument, input: FormPdfInput): void {
  const sections = new Map(input.sections.map((section) => [section.title, section]));
  const schedule = sections.get('Lịch và khối lượng');
  const scope = sections.get('Nội dung và phạm vi thực hiện');
  const inspectionPoints = sections.get('Mốc kiểm sau thi công');
  const scheduleFields = schedule?.fields ?? [];
  const scheduleValues = new Map(scheduleFields.map((field) => [field.label, field.value]));

  drawFieldRows(doc, input, scheduleFields.slice(0, 3));

  const description = scope?.paragraphs?.[0] ?? '';
  const location = new Map(input.fields.map((field) => [field.label, field.value])).get('Khu vực') ?? '';
  const quantity = scheduleValues.get('Khối lượng dự kiến') ?? '';
  const lastSpace = quantity.trim().lastIndexOf(' ');
  const amount = lastSpace > 0 ? quantity.slice(0, lastSpace) : quantity;
  const unit = lastSpace > 0 ? quantity.slice(lastSpace + 1) : '';
  const hasWorkRow = Boolean(description.trim() || location.trim() || quantity.trim());
  const scopeTable: FormPdfTable = {
    headers: ['STT', 'Nội dung / Phạm vi công việc', 'Vị trí', 'Khối lượng dự kiến', 'Đơn vị tính'],
    rows: [hasWorkRow ? ['1', description, location, amount, unit] : ['', '', '', '', '']],
  };
  drawSection(doc, input, {
    title: 'Nội dung và phạm vi thực hiện',
    table: scopeTable,
  });
  drawLabeledParagraph(doc, input, 'Việc tiền nhiệm (nếu có)', '');
  if (scope?.paragraphs?.[1]) {
    drawLabeledParagraph(doc, input, paragraphLabel(input.formCode, scope.title, 1), scope.paragraphs[1]);
  }
  if (scope?.paragraphs?.[2]) {
    drawLabeledParagraph(doc, input, paragraphLabel(input.formCode, scope.title, 2), scope.paragraphs[2]);
  }

  drawFieldRows(doc, input, scheduleFields.slice(3));
  if (inspectionPoints) drawSection(doc, input, inspectionPoints);
}

function drawSection(doc: PDFKit.PDFDocument, input: FormPdfInput, section: FormPdfSection): void {
  ensureSpace(doc, input, 28);
  const x = leftMargin;
  const y = doc.y + 2;
  doc.font(boldFace).fontSize(10.3).fillColor('#111111')
    .text(section.title, x, y, { width: contentWidth, lineGap: 1 });
  const titleHeight = doc.heightOfString(section.title, { width: contentWidth });
  doc.moveTo(x, y + titleHeight + 2).lineTo(x + contentWidth, y + titleHeight + 2)
    .lineWidth(0.45).strokeColor('#555555').stroke();
  doc.y = y + titleHeight + 7;

  if (section.fields?.length) drawFieldRows(doc, input, section.fields);
  if (section.checks?.length) drawChecks(doc, input, section.checks);
  if (section.paragraphs?.length) drawParagraphs(doc, input, section, section.paragraphs);
  if (section.table) drawTable(doc, input, section.title, section.table);
  doc.y += 5;
}

function drawFieldRows(doc: PDFKit.PDFDocument, input: FormPdfInput, fields: FormPdfField[]): void {
  for (let index = 0; index < fields.length;) {
    const remaining = fields.length - index;
    const columns = remaining === 1 ? 1 : 2;
    const row = fields.slice(index, index + columns);
    const gap = columns === 1 ? 0 : 18;
    const cellWidth = (contentWidth - gap * (columns - 1)) / columns;
    const lines = row.map((field) => wrapText(doc, field.value, cellWidth - 8, 9.2, regularFace));
    const height = Math.max(23, ...lines.map((valueLines) => 10 + valueLines.length * 10 + 3));
    ensureSpace(doc, input, height);
    const y = doc.y;
    row.forEach((field, column) => drawFieldCell(doc, leftMargin + column * (cellWidth + gap), y, cellWidth, height, field));
    doc.y = y + height + 2;
    index += row.length;
  }
}

function drawFieldCell(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  height: number,
  field: FormPdfField,
): void {
  doc.font(boldFace).fontSize(7.8).fillColor('#222222')
    .text(field.label, x + 2, y, { width: width - 4, lineBreak: false, ellipsis: true });
  const lines = wrapText(doc, field.value, width - 8, 9.2, regularFace);
  const shownLines = field.value.trim() ? lines : [''];
  shownLines.forEach((line, index) => {
    doc.font(regularFace).fontSize(9.2).fillColor('#111111')
      .text(line, x + 4, y + 9 + index * 9.8, { width: width - 8, lineBreak: false });
  });
  doc.moveTo(x, y + height - 1).lineTo(x + width, y + height - 1)
    .lineWidth(0.35).strokeColor('#777777').stroke();
}

function drawChecks(doc: PDFKit.PDFDocument, input: FormPdfInput, checks: FormPdfCheck[]): void {
  const size = 8;
  const gap = 15;
  let x = leftMargin;
  let y = doc.y;
  let rowHeight = 15;

  for (const check of checks) {
    const labelWidth = Math.min(contentWidth - size - 7, Math.max(30, measureText(doc, check.label, regularFace, 8.5)));
    const itemWidth = size + 6 + labelWidth + gap;
    if (x > leftMargin && x + itemWidth - gap > leftMargin + contentWidth) {
      y += rowHeight;
      x = leftMargin;
      rowHeight = 15;
    }
    if (y + rowHeight > bodyBottom) {
      doc.y = y;
      addContinuationPage(doc, input);
      x = leftMargin;
      y = doc.y;
    }
    doc.rect(x, y + 3, size, size).lineWidth(0.7).strokeColor('#222222').stroke();
    if (check.checked) {
      doc.moveTo(x + 1.5, y + 7).lineTo(x + 3.4, y + 9)
        .lineTo(x + 7, y + 4).lineWidth(1).strokeColor('#111111').stroke();
    }
    doc.font(regularFace).fontSize(8.5).fillColor('#111111')
      .text(check.label, x + size + 5, y + 1, { width: labelWidth, height: 12, lineBreak: false, ellipsis: true });
    x += itemWidth;
  }
  doc.y = y + rowHeight + 2;
}

function drawParagraphs(
  doc: PDFKit.PDFDocument,
  input: FormPdfInput,
  section: FormPdfSection,
  paragraphs: string[],
): void {
  paragraphs.forEach((paragraph, index) => {
    drawLabeledParagraph(doc, input, paragraphLabel(input.formCode, section.title, index), paragraph);
  });
}

function drawLabeledParagraph(doc: PDFKit.PDFDocument, input: FormPdfInput, label: string, paragraph: string): void {
  ensureSpace(doc, input, 34);
  doc.font(boldFace).fontSize(8.2).fillColor('#222222')
    .text(label, leftMargin + 2, doc.y, { width: contentWidth - 4, lineBreak: false, ellipsis: true });
  doc.y += 11;

  const visibleText = stripRepeatedPrefix(paragraph, label);
  const textLines = visibleText.trim()
    ? wrapText(doc, visibleText, contentWidth - 4, 9.2, regularFace)
    : [''];
  let lineIndex = 0;
  while (lineIndex < textLines.length) {
    const availableLines = Math.floor((bodyBottom - doc.y - 5) / 13);
    if (availableLines < 1) {
      addContinuationPage(doc, input);
      doc.y += 3;
      continue;
    }
    const pageLines = textLines.slice(lineIndex, lineIndex + availableLines);
    for (const line of pageLines) {
      const y = doc.y;
      if (line) {
        doc.font(regularFace).fontSize(9.2).fillColor('#111111')
          .text(line, leftMargin + 3, y, { width: contentWidth - 6, lineBreak: false });
      }
      doc.moveTo(leftMargin + 1, y + 11).lineTo(leftMargin + contentWidth - 1, y + 11)
        .lineWidth(0.35).strokeColor('#999999').stroke();
      doc.y = y + 13;
    }
    lineIndex += pageLines.length;
    if (lineIndex < textLines.length) addContinuationPage(doc, input);
  }
  doc.y += 3;
}

function drawTable(doc: PDFKit.PDFDocument, input: FormPdfInput, sectionTitle: string, table: FormPdfTable): void {
  if (!table.headers.length) return;
  const fontSize = 8;
  const weights = tableColumnWeights(input.formCode, sectionTitle, table.headers);
  const weightTotal = weights.reduce((total, weight) => total + weight, 0);
  const widths = weights.map((weight) => contentWidth * weight / weightTotal);
  const headerLines = table.headers.map((value, index) => wrapText(doc, value, (widths[index] ?? 24) - 8, fontSize, boldFace));
  const headerHeight = Math.max(24, ...headerLines.map((lines) => lines.length * 9.2 + 8));
  const minimumRows = minimumTableRows(input.formCode, sectionTitle);
  const rows = [...table.rows];
  while (rows.length < minimumRows) rows.push(table.headers.map(() => ''));

  drawTableRow(doc, input, table.headers, widths, headerLines, headerHeight, true);
  for (const row of rows) {
    const cells = table.headers.map((_, index) => row[index] ?? '');
    const cellLines = cells.map((value, index) => wrapText(doc, value, (widths[index] ?? 24) - 8, fontSize, regularFace));
    const rowHeight = Math.max(22, ...cellLines.map((lines) => lines.length * 9.3 + 7));
    if (doc.y + rowHeight > bodyBottom) {
      addContinuationPage(doc, input);
      drawTableRow(doc, input, table.headers, widths, headerLines, headerHeight, true);
    }
    drawTableRow(doc, input, cells, widths, cellLines, rowHeight, false);
  }
}

function drawTableRow(
  doc: PDFKit.PDFDocument,
  input: FormPdfInput,
  cells: string[],
  widths: number[],
  wrapped: string[][],
  height: number,
  header: boolean,
): void {
  const x = leftMargin;
  const y = doc.y;
  const totalWidth = widths.reduce((total, width) => total + width, 0);
  doc.rect(x, y, totalWidth, height).lineWidth(0.55).strokeColor('#222222').stroke();
  let cellX = x;
  cells.forEach((cell, index) => {
    const width = widths[index] ?? 0;
    if (index > 0) {
      doc.moveTo(cellX, y).lineTo(cellX, y + height).lineWidth(0.45).strokeColor('#222222').stroke();
    }
    const lines = wrapped[index] ?? [];
    lines.forEach((line, lineIndex) => {
      doc.font(header ? boldFace : regularFace).fontSize(8).fillColor('#111111')
        .text(line, cellX + 4, y + 3 + lineIndex * 9.3, {
          width: Math.max(10, width - 8),
          lineBreak: false,
        });
    });
    cellX += width;
  });
  doc.y = y + height;
  if (doc.y > bodyBottom && height < bodyBottom) {
    addContinuationPage(doc, input);
  }
}

function drawSignatures(doc: PDFKit.PDFDocument, input: FormPdfInput, signatures: FormPdfSignature[]): void {
  const columns = Math.min(2, signatures.length);
  const gap = 18;
  const cellWidth = (contentWidth - gap * (columns - 1)) / columns;
  const rowHeight = 62;
  for (let start = 0; start < signatures.length; start += columns) {
    ensureSpace(doc, input, rowHeight + 6);
    const row = signatures.slice(start, start + columns);
    const y = doc.y + 3;
    row.forEach((signature, index) => {
      const x = leftMargin + index * (cellWidth + gap);
      doc.font(boldFace).fontSize(9.2).fillColor('#111111')
        .text(signature.role.toLocaleUpperCase('vi-VN'), x, y, { width: cellWidth, align: 'center' });
      if (signature.note) {
        doc.font(regularFace).fontSize(8).fillColor('#222222')
          .text(signature.note, x + 2, y + 13, { width: cellWidth - 4, align: 'center', height: 20, ellipsis: true });
      }
      doc.moveTo(x + 12, y + 50).lineTo(x + cellWidth - 12, y + 50)
        .lineWidth(0.45).strokeColor('#555555').stroke();
      if (signature.name?.trim()) {
        doc.font(regularFace).fontSize(8.5).fillColor('#111111')
          .text(signature.name, x + 3, y + 53, { width: cellWidth - 6, align: 'center', lineBreak: false, ellipsis: true });
      }
    });
    doc.y = y + rowHeight;
  }
}

function ensureSpace(doc: PDFKit.PDFDocument, input: FormPdfInput, needed: number): void {
  if (doc.y + needed <= bodyBottom) return;
  addContinuationPage(doc, input);
}

function addContinuationPage(doc: PDFKit.PDFDocument, input: FormPdfInput): void {
  doc.addPage({ size: 'A4', margin: 0 });
  drawPageHeading(doc, input, true);
}

function stripRepeatedPrefix(value: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return value.replace(new RegExp(`^${escaped}\\s*:\\s*`, 'i'), '');
}

function paragraphLabel(formCode: string, section: string, index: number): string {
  const code = formCode as FormCode;
  const labels: Partial<Record<FormCode, Record<string, string[]>>> = {
    TASK_ASSIGNMENT: {
      'Nội dung và phạm vi thực hiện': ['Nội dung và phạm vi thực hiện', 'Yêu cầu kỹ thuật', 'Tài liệu tham chiếu'],
    },
    PRESTART_CHECKLIST: {
      'C. Tổng hợp và kết luận': ['Nội dung cần bổ sung'],
    },
    TASK_REOPEN: { 'A. Lý do mở lại': ['Lý do mở lại'] },
    CREW_REPORT: {
      'A. Kết quả thực hiện (Tổ trưởng báo cáo)': ['Tóm tắt kết quả', 'Nội dung tồn đọng'],
    },
    TASK_ADJUSTMENT: {
      'B. Tạm dừng, tiếp tục': ['Diễn biến'],
      'C. Hủy Công việc': ['Thông tin hủy'],
      'D. Lý do và quyết định': ['Lý do và quyết định'],
    },
    ISSUE_REPORT: {
      'A. Nội dung vướng mắc': ['Nội dung vướng mắc'],
      'B. Nhận xử lý, chuyển cấp và cách giải quyết': ['Cách giải quyết'],
    },
    PROGRESS_LOG: { 'B. Tiến độ': ['Ghi nhận tiến độ'] },
    START_EXCEPTION: {
      'A. Điều kiện đề nghị miễn': ['Lý do đề nghị miễn', 'Rủi ro', 'Biện pháp giảm thiểu'],
      'B. Quyết định của Quản lý dự án': ['Ý kiến quyết định'],
    },
    REVIEW_REQUEST: {
      'A. Nội dung yêu cầu (Tổ trưởng lập)': ['Nội dung yêu cầu'],
      'B. Quyết định xét yêu cầu (Điều phối viên lập)': ['Ý kiến xét yêu cầu'],
    },
  };
  return labels[code]?.[section]?.[index] ?? 'Ghi chú';
}

function tableColumnWeights(formCode: string, section: string, headers: string[]): number[] {
  const code = formCode as FormCode;
  const profiles: Partial<Record<FormCode, Record<string, number[]>>> = {
    TASK_ASSIGNMENT: {
      'Nội dung và phạm vi thực hiện': [0.07, 0.43, 0.18, 0.18, 0.14],
      'Mốc kiểm sau thi công': [0.42, 0.28, 0.30],
    },
    PRESTART_CHECKLIST: {
      'A. Checklist điều kiện bắt đầu (Tổ trưởng kiểm)': [0.07, 0.32, 0.19, 0.09, 0.13, 0.20],
      'B. Mốc kiểm trước thi công (QC kiểm)': [0.26, 0.22, 0.27, 0.25],
    },
    CREW_REPORT: { 'B. Các lần kiểm chất lượng': [0.07, 0.19, 0.32, 0.17, 0.25] },
    CORRECTION_REQUEST: {
      'A. Nội dung cần khắc phục (QC lập)': [0.07, 0.26, 0.15, 0.32, 0.20],
      'B. Kết quả khắc phục (Tổ trưởng ghi)': [0.08, 0.38, 0.27, 0.27],
    },
    QUALITY_INSPECTION: { 'B. Tiêu chí kiểm tra': [0.06, 0.25, 0.15, 0.12, 0.20, 0.22] },
    TASK_ADJUSTMENT: { 'A. Điều chỉnh lịch, hạn, nội dung': [0.22, 0.39, 0.39] },
    ISSUE_REPORT: { 'B. Nhận xử lý, chuyển cấp và cách giải quyết': [0.06, 0.17, 0.16, 0.34, 0.09, 0.17] },
    PROGRESS_LOG: { 'A. Nhật ký thực hiện': [0.06, 0.20, 0.43, 0.12, 0.18] },
    START_EXCEPTION: { 'A. Điều kiện đề nghị miễn': [0.30, 0.70] },
  };
  const profile = profiles[code]?.[section];
  if (profile?.length === headers.length) return profile;
  return headers.map((header) => Math.max(1, Math.min(32, header.length + 3)));
}

function minimumTableRows(formCode: string, section: string): number {
  const code = formCode as FormCode;
  const minimums: Partial<Record<FormCode, Record<string, number>>> = {
    TASK_ASSIGNMENT: {
      'Nội dung và phạm vi thực hiện': 4,
      'Mốc kiểm sau thi công': 1,
    },
    PRESTART_CHECKLIST: {
      'A. Checklist điều kiện bắt đầu (Tổ trưởng kiểm)': 5,
      'B. Mốc kiểm trước thi công (QC kiểm)': 2,
    },
    CREW_REPORT: { 'B. Các lần kiểm chất lượng': 3 },
    CORRECTION_REQUEST: {
      'A. Nội dung cần khắc phục (QC lập)': 4,
      'B. Kết quả khắc phục (Tổ trưởng ghi)': 3,
    },
    QUALITY_INSPECTION: { 'B. Tiêu chí kiểm tra': 4 },
    TASK_ADJUSTMENT: { 'A. Điều chỉnh lịch, hạn, nội dung': 4 },
    ISSUE_REPORT: { 'B. Nhận xử lý, chuyển cấp và cách giải quyết': 3 },
    PROGRESS_LOG: { 'A. Nhật ký thực hiện': 4 },
    START_EXCEPTION: { 'A. Điều kiện đề nghị miễn': 3 },
  };
  return minimums[code]?.[section] ?? 1;
}

function wrapText(doc: PDFKit.PDFDocument, value: string, width: number, fontSize: number, font: string): string[] {
  const normalized = value.replace(/\s+/g, ' ').trim();
  if (!normalized) return [''];
  doc.font(font).fontSize(fontSize);
  const lines: string[] = [];
  let current = '';
  for (const word of normalized.split(' ')) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && doc.widthOfString(candidate) > width) {
      lines.push(current);
      current = word;
      continue;
    }
    if (!current && doc.widthOfString(word) > width) {
      let fragment = '';
      for (const character of Array.from(word)) {
        if (fragment && doc.widthOfString(fragment + character) > width) {
          lines.push(fragment);
          fragment = character;
        } else {
          fragment += character;
        }
      }
      current = fragment;
      continue;
    }
    current = candidate;
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function measureText(doc: PDFKit.PDFDocument, value: string, font: string, size: number): number {
  return doc.font(font).fontSize(size).widthOfString(value);
}

function fitFontSize(doc: PDFKit.PDFDocument, value: string, font: string, desired: number, minimum: number, width: number): number {
  let size = desired;
  while (size > minimum && measureText(doc, value, font, size) > width) size -= 0.25;
  return size;
}

function safeFileSegment(value: string): string {
  const segment = value.replace(/[^A-Za-z0-9_-]/g, '_').replace(/_+/g, '_');
  return segment || 'form';
}

function formatFileTimestamp(value: Date): string {
  if (Number.isNaN(value.getTime())) return '00000000-0000';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}`;
}
