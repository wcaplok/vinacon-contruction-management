import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { type ExportFile } from './excel';
import { createNativeFormPdf } from './native-form-pdf';
import { getWorkerPdfFonts } from './worker-fonts';

export interface FormPdfField {
  label: string;
  value: string;
}

export interface FormPdfCheck {
  label: string;
  checked: boolean;
}

export interface FormPdfTable {
  headers: string[];
  rows: string[][];
}

export interface FormPdfSection {
  title: string;
  fields?: FormPdfField[];
  paragraphs?: string[];
  checks?: FormPdfCheck[];
  table?: FormPdfTable;
}

export interface FormPdfSignature {
  role: string;
  note: string;
  name?: string | null;
}

export interface FormPdfInput {
  formCode: string;
  title: string;
  projectCode: string;
  projectName: string;
  taskCode: string;
  taskName: string;
  exportedBy: string;
  exportedAt: Date;
  fields: FormPdfField[];
  sections: FormPdfSection[];
  signatures?: FormPdfSignature[];
}

const regularFont = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/fonts/NotoSans-Regular.ttf');
const boldFont = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/fonts/NotoSans-Bold.ttf');
const pageMargin = 40;
const bodyBottomMargin = 54;
const footerOffset = 31;

export async function createFormPdf(input: FormPdfInput): Promise<ExportFile> {
  if (isNativeFormCode(input.formCode)) return createNativeFormPdf(input);

  const workerFonts = getWorkerPdfFonts();
  const [regularFontData, boldFontData] = workerFonts
    ? [Buffer.from(workerFonts.notoRegular), Buffer.from(workerFonts.notoBold)]
    : await Promise.all([readFile(regularFont), readFile(boldFont)]);
  const doc = new PDFDocument({
    size: 'A4',
    margin: pageMargin,
    info: { Title: input.title, Author: 'VINACON' },
  });
  doc.registerFont('NotoSans', regularFontData);
  doc.registerFont('NotoSansBold', boldFontData);

  const chunks: Buffer[] = [];
  const pdfBuffer = new Promise<Buffer>((resolveBuffer, rejectBuffer) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolveBuffer(Buffer.concat(chunks)));
    doc.on('error', rejectBuffer);
  });
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  let pageNumber = 1;

  doc.on('pageAdded', () => {
    pageNumber += 1;
    drawLetterhead(doc, pageWidth);
    drawFooter(doc, input, pageNumber, pageWidth);
  });

  drawFooter(doc, input, pageNumber, pageWidth);
  drawLetterhead(doc, pageWidth);
  drawDocumentTitle(doc, input.title, pageWidth);
  drawFields(doc, [
    { label: 'Mã Dự án', value: input.projectCode },
    { label: 'Dự án', value: input.projectName },
    { label: 'Mã Công việc', value: input.taskCode },
    { label: 'Tên Công việc', value: input.taskName },
    ...input.fields,
  ], pageWidth, 2);
  doc.moveDown(0.45);

  for (const section of input.sections) {
    drawSectionTitle(doc, section.title, pageWidth);
    if (section.fields && section.fields.length > 0) {
      drawFields(doc, section.fields, pageWidth, 2);
    }
    if (section.paragraphs) {
      for (const paragraph of section.paragraphs) drawParagraph(doc, paragraph, pageWidth);
    }
    if (section.checks) drawOptions(doc, section.checks, pageWidth);
    if (section.table) drawTable(doc, section.table, pageWidth);
    doc.moveDown(0.4);
  }

  if (input.signatures && input.signatures.length > 0) {
    drawSignatures(doc, input.signatures, pageWidth);
  }

  doc.end();
  const bytes = await pdfBuffer;
  return {
    bytes: new Uint8Array(bytes),
    mimeType: 'application/pdf',
    fileName: `${safeFileSegment(input.projectCode)}_${safeFileSegment(input.formCode)}_${formatFileTimestamp(input.exportedAt)}.pdf`,
  };
}

function drawLetterhead(doc: PDFKit.PDFDocument, width: number): void {
  const x = doc.page.margins.left;
  const top = doc.y;
  const gap = 12;
  const columnWidth = (width - gap) / 2;

  doc.font('NotoSansBold').fontSize(8.5).fillColor('#0F172A')
    .text('CÔNG TY CỔ PHẦN ĐẦU TƯ XÂY DỰNG\nVINACON VIỆT NAM', x, top, {
      width: columnWidth,
      align: 'center',
      lineGap: 2,
    });
  doc.font('NotoSansBold').fontSize(8.2).fillColor('#0F172A')
    .text('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', x + columnWidth + gap, top, {
      width: columnWidth,
      align: 'center',
    });
  doc.font('NotoSans').fontSize(8).fillColor('#334155')
    .text('Độc lập - Tự do - Hạnh phúc', x + columnWidth + gap, top + 15, {
      width: columnWidth,
      align: 'center',
    });

  const dividerY = top + 41;
  doc.moveTo(x, dividerY).lineTo(x + width, dividerY).lineWidth(0.8).strokeColor('#94A3B8').stroke();
  doc.y = dividerY + 12;
}

function drawDocumentTitle(doc: PDFKit.PDFDocument, title: string, width: number): void {
  const fontSize = 15;
  const text = emptyAsUnavailable(title);
  const height = measureText(doc, text, 'NotoSansBold', fontSize, width) + 4;
  ensureSpace(doc, height + 8);
  const y = doc.y;
  doc.font('NotoSansBold').fontSize(fontSize).fillColor('#0F172A')
    .text(text, doc.page.margins.left, y, { width, align: 'center' });
  doc.y = y + height + 5;
}

function drawSectionTitle(doc: PDFKit.PDFDocument, title: string, width: number): void {
  const fontSize = 9.5;
  const text = emptyAsUnavailable(title);
  const height = Math.max(19, measureText(doc, text, 'NotoSansBold', fontSize, width - 16) + 10);
  ensureSpace(doc, height + 7);
  const x = doc.page.margins.left;
  const y = doc.y;
  doc.roundedRect(x, y, width, height, 3).fill('#F1F5F9');
  doc.font('NotoSansBold').fontSize(fontSize).fillColor('#0F172A')
    .text(text, x + 8, y + 5, { width: width - 16 });
  doc.y = y + height + 7;
}

function drawFields(doc: PDFKit.PDFDocument, fields: FormPdfField[], width: number, columns: 1 | 2): void {
  if (fields.length === 0) return;
  const columnCount = Math.min(columns, fields.length);
  const gap = 12;
  const cellWidth = (width - gap * (columnCount - 1)) / columnCount;

  for (let start = 0; start < fields.length; start += columnCount) {
    const row = fields.slice(start, start + columnCount);
    const rowHeight = Math.max(28, ...row.map((field) => fieldHeight(doc, field, cellWidth))) + 7;
    ensureSpace(doc, rowHeight);
    const x = doc.page.margins.left;
    const y = doc.y;

    row.forEach((field, index) => drawField(doc, x + index * (cellWidth + gap), y, cellWidth, field));
    doc.y = y + rowHeight;
  }
}

function fieldHeight(doc: PDFKit.PDFDocument, field: FormPdfField, width: number): number {
  const labelHeight = measureText(doc, emptyAsUnavailable(field.label), 'NotoSans', 7, width);
  const valueHeight = measureText(doc, emptyAsUnavailable(field.value), 'NotoSansBold', 8.5, width);
  return labelHeight + valueHeight + 8;
}

function drawField(doc: PDFKit.PDFDocument, x: number, y: number, width: number, field: FormPdfField): void {
  const label = emptyAsUnavailable(field.label);
  const labelHeight = measureText(doc, label, 'NotoSans', 7, width);
  doc.font('NotoSans').fontSize(7).fillColor('#64748B').text(label, x, y, { width });
  doc.font('NotoSansBold').fontSize(8.5).fillColor('#0F172A')
    .text(emptyAsUnavailable(field.value), x, y + labelHeight + 2, { width });
}

function drawParagraph(doc: PDFKit.PDFDocument, content: string, width: number): void {
  const text = emptyAsUnavailable(content);
  const height = measureText(doc, text, 'NotoSans', 8.5, width);
  ensureSpace(doc, Math.min(height, availableBodyHeight(doc)));
  doc.font('NotoSans').fontSize(8.5).fillColor('#1E293B')
    .text(text, doc.page.margins.left, doc.y, { width, lineGap: 2 });
  doc.moveDown(0.2);
}

function drawTable(doc: PDFKit.PDFDocument, table: FormPdfTable, width: number): void {
  if (table.headers.length === 0) {
    drawParagraph(doc, 'Chưa có', width);
    return;
  }

  const columnWidths = table.headers.map(() => width / table.headers.length);
  const headerHeight = Math.max(28, ...table.headers.map((header, index) =>
    measureText(doc, emptyAsUnavailable(header), 'NotoSansBold', 7.5, Math.max(20, (columnWidths[index] ?? 20) - 10)) + 10,
  ));
  ensureSpace(doc, headerHeight);
  drawTableRow(doc, table.headers, columnWidths, headerHeight, true);

  if (table.rows.length === 0) {
    ensureSpace(doc, 27);
    drawTableRow(doc, ['Chưa có'], [width], 27, false);
    return;
  }

  for (const row of table.rows) {
    const cells = table.headers.map((_, index) => emptyAsUnavailable(row[index] ?? ''));
    const rowHeight = Math.max(25, ...cells.map((cell, index) =>
      measureText(doc, cell, 'NotoSans', 7.5, Math.max(20, (columnWidths[index] ?? 20) - 10)) + 10,
    ));
    ensureSpace(doc, rowHeight);
    drawTableRow(doc, cells, columnWidths, rowHeight, false);
  }
}

function drawTableRow(doc: PDFKit.PDFDocument, values: string[], widths: number[], height: number, header: boolean): void {
  const x = doc.page.margins.left;
  const y = doc.y;
  const fullWidth = widths.reduce((total, value) => total + value, 0);
  doc.rect(x, y, fullWidth, height).fillAndStroke(header ? '#E2E8F0' : '#FFFFFF', '#CBD5E1');
  let cellX = x;

  values.forEach((value, index) => {
    const cellWidth = widths[index] ?? 0;
    if (index > 0) {
      doc.moveTo(cellX, y).lineTo(cellX, y + height).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
    }
    doc.font(header ? 'NotoSansBold' : 'NotoSans').fontSize(7.5)
      .fillColor(header ? '#0F172A' : '#334155')
      .text(emptyAsUnavailable(value), cellX + 5, y + 5, {
        width: Math.max(10, cellWidth - 10),
        height: Math.max(10, height - 8),
        ellipsis: !header,
      });
    cellX += cellWidth;
  });
  doc.y = y + height;
}

function drawOptions(doc: PDFKit.PDFDocument, options: FormPdfCheck[], width: number): void {
  if (options.length === 0) {
    drawParagraph(doc, 'Chưa có', width);
    return;
  }

  const left = doc.page.margins.left;
  const right = left + width;
  const boxSize = 9;
  const gap = 16;
  let x = left;
  let y = doc.y;
  ensureSpace(doc, 20);
  y = doc.y;

  for (const option of options) {
    const label = emptyAsUnavailable(option.label);
    doc.font('NotoSans').fontSize(8);
    const optionWidth = Math.min(width, doc.widthOfString(label) + boxSize + 8);
    if (x > left && x + optionWidth > right) {
      x = left;
      y += 21;
      doc.y = y;
      ensureSpace(doc, 20);
      y = doc.y;
    }

    doc.rect(x, y + 3, boxSize, boxSize).lineWidth(0.8).strokeColor('#64748B').stroke();
    if (option.checked) {
      doc.moveTo(x + 2, y + 8).lineTo(x + 4, y + 10).lineTo(x + 8, y + 4)
        .lineWidth(1.2).strokeColor('#0F172A').stroke();
    }
    doc.font('NotoSans').fontSize(8).fillColor('#334155')
      .text(label, x + boxSize + 5, y, {
        width: Math.max(20, optionWidth - boxSize - 8),
        height: 18,
        ellipsis: true,
      });
    x += optionWidth + gap;
  }
  doc.y = y + 21;
}

function drawSignatures(doc: PDFKit.PDFDocument, signatures: FormPdfSignature[], width: number): void {
  const columns = Math.min(2, signatures.length);
  const gap = 18;
  const cardWidth = (width - gap * (columns - 1)) / columns;
  const cardHeight = 105;

  for (let start = 0; start < signatures.length; start += columns) {
    const row = signatures.slice(start, start + columns);
    ensureSpace(doc, cardHeight + 4);
    const x = doc.page.margins.left;
    const y = doc.y;
    row.forEach((signature, index) => {
      drawSignature(doc, x + index * (cardWidth + gap), y, cardWidth, cardHeight, signature);
    });
    doc.y = y + cardHeight + 5;
  }
}

function drawSignature(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  height: number,
  signature: FormPdfSignature,
): void {
  doc.font('NotoSansBold').fontSize(8).fillColor('#0F172A')
    .text(emptyAsUnavailable(signature.role), x, y + 3, { width, align: 'center' });
  if (signature.note) {
    doc.font('NotoSans').fontSize(7).fillColor('#64748B')
      .text(signature.note, x, y + 17, { width, align: 'center', height: 22, ellipsis: true });
  }
  const lineY = y + height - 30;
  doc.moveTo(x + 12, lineY).lineTo(x + width - 12, lineY).lineWidth(0.6).strokeColor('#94A3B8').stroke();
  if (signature.name) {
    doc.font('NotoSans').fontSize(7.5).fillColor('#334155')
      .text(signature.name, x, lineY + 4, { width, align: 'center', height: 12, ellipsis: true });
  }
}

function measureText(doc: PDFKit.PDFDocument, text: string, font: string, fontSize: number, width: number): number {
  return doc.font(font).fontSize(fontSize).heightOfString(text || ' ', { width });
}

function ensureSpace(doc: PDFKit.PDFDocument, needed: number): void {
  const bottom = doc.page.height - bodyBottomMargin;
  if (doc.y + needed > bottom) doc.addPage();
}

function availableBodyHeight(doc: PDFKit.PDFDocument): number {
  return doc.page.height - doc.page.margins.top - bodyBottomMargin;
}

function drawFooter(doc: PDFKit.PDFDocument, input: FormPdfInput, pageNumber: number, width: number): void {
  const previousX = doc.x;
  const previousY = doc.y;
  const previousBottomMargin = doc.page.margins.bottom;
  const left = doc.page.margins.left;
  const y = doc.page.height - footerOffset;
  doc.page.margins.bottom = 0;
  doc.save();
  doc.moveTo(left, y - 7).lineTo(left + width, y - 7).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
  doc.font('NotoSans').fontSize(7).fillColor('#64748B')
    .text(`Xuất bởi ${emptyAsUnavailable(input.exportedBy)} lúc ${formatDateTime(input.exportedAt)}`, left, y, {
      width: width - 55,
      lineBreak: false,
    });
  doc.font('NotoSans').fontSize(7).fillColor('#64748B')
    .text(`Trang ${pageNumber}`, left + width - 52, y, { width: 52, align: 'right', lineBreak: false });
  doc.restore();
  doc.page.margins.bottom = previousBottomMargin;
  doc.x = previousX;
  doc.y = previousY;
}

function emptyAsUnavailable(value: string): string {
  return value.trim().length > 0 ? value : 'Chưa có';
}

function formatDateTime(value: Date): string {
  if (Number.isNaN(value.getTime())) return 'Chưa có';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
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

function safeFileSegment(value: string): string {
  const segment = value.replace(/[^A-Za-z0-9_-]/g, '_').replace(/_+/g, '_');
  return segment || 'form';
}

const nativeFormCodes = [
  'TASK_ASSIGNMENT', 'PRESTART_CHECKLIST', 'TASK_REOPEN', 'CREW_REPORT', 'CORRECTION_REQUEST',
  'QUALITY_INSPECTION', 'TASK_ADJUSTMENT', 'ISSUE_REPORT', 'PROGRESS_LOG', 'START_EXCEPTION', 'REVIEW_REQUEST',
] as const;

function isNativeFormCode(value: string): value is typeof nativeFormCodes[number] {
  return nativeFormCodes.some((code) => code === value);
}
