import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { type ExportFile } from './excel';

export interface InspectionPdfInput {
  projectCode: string;
  projectName: string;
  taskCode: string;
  taskName: string;
  areaLabel: string;
  sectionLabel: string;
  workTypeLabel: string;
  crewLabel: string;
  inspectionId: number;
  pointName: string;
  timing: string;
  attemptNo: number;
  conclusion: 'PASS' | 'FAIL';
  applyStatus: string;
  inspectorName: string;
  recordedAt: Date;
  receivedAt: Date | null;
  remark: string | null;
  criteria: Array<{ content: string; result: 'PASS' | 'FAIL'; defectDescription: string | null }>;
  photos: Array<{ bytes: Uint8Array; mimeType: string; caption: string; takenAt: Date }>;
  exporterName: string;
  exportedAt: Date;
}

const regularFont = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/fonts/NotoSans-Regular.ttf');
const boldFont = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets/fonts/NotoSans-Bold.ttf');

export async function createInspectionPdf(input: InspectionPdfInput): Promise<ExportFile> {
  await Promise.all([readFile(regularFont), readFile(boldFont)]);
  const doc = new PDFDocument({ size: 'A4', margin: 32, info: { Title: 'Phiếu kết quả kiểm', Author: 'VINACON' } });
  doc.registerFont('NotoSans', regularFont);
  doc.registerFont('NotoSansBold', boldFont);
  const chunks: Buffer[] = [];
  const pdfBuffer = new Promise<Buffer>((resolveBuffer, rejectBuffer) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolveBuffer(Buffer.concat(chunks)));
    doc.on('error', rejectBuffer);
  });
  const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const left = doc.page.margins.left;

  doc.font('NotoSansBold').fontSize(10).fillColor('#2563EB').text('VINACON');
  doc.moveDown(0.35);
  doc.font('NotoSansBold').fontSize(19).fillColor('#0F172A').text('Phiếu kết quả kiểm');
  doc.moveDown(0.25);
  doc.font('NotoSans').fontSize(9).fillColor('#64748B').text(`${input.projectCode} · ${input.projectName}`);
  doc.moveDown(0.9);

  drawCodeRow(doc, left, pageWidth, `Lần kiểm #${input.inspectionId}`, `Lần ${input.attemptNo}`);
  doc.moveDown(0.8);
  drawSectionTitle(doc, 'Thông tin Công việc');
  drawFieldGrid(doc, left, pageWidth, [
    ['Công việc', `${input.taskCode} · ${input.taskName}`],
    ['Khu vực', input.areaLabel],
    ['Hạng mục', input.sectionLabel],
    ['Loại công việc', input.workTypeLabel],
    ['Tổ', input.crewLabel],
    ['Mốc kiểm', `${input.pointName} · ${timingLabel(input.timing)}`],
  ]);
  doc.moveDown(0.8);
  drawSectionTitle(doc, 'Kết quả');
  drawConclusionPill(doc, left, input.conclusion);
  doc.moveDown(0.55);
  drawFieldGrid(doc, left, pageWidth, [
    ['Người kiểm', input.inspectorName],
    ['Ghi lúc', formatDateTime(input.recordedAt)],
    ['Máy chủ nhận lúc', input.receivedAt ? formatDateTime(input.receivedAt) : 'Chưa đồng bộ'],
    ['Trạng thái áp dụng', applyStatusLabel(input.applyStatus)],
  ]);
  doc.moveDown(0.65);

  ensureSpace(doc, 70);
  drawSectionTitle(doc, 'Tiêu chí kiểm');
  for (const [index, criterion] of input.criteria.entries()) {
    ensureSpace(doc, criterion.result === 'FAIL' && criterion.defectDescription ? 60 : 42);
    const y = doc.y;
    doc.roundedRect(left, y, pageWidth, criterion.result === 'FAIL' && criterion.defectDescription ? 56 : 38, 6)
      .fill(criterion.result === 'PASS' ? '#F0FDF4' : '#FEF2F2');
    doc.font('NotoSansBold').fontSize(9).fillColor('#0F172A')
      .text(`${index + 1}. ${criterion.content}`, left + 10, y + 8, { width: pageWidth - 95 });
    const resultLabel = criterion.result === 'PASS' ? 'Đạt' : 'Không đạt';
    doc.font('NotoSansBold').fontSize(8).fillColor(criterion.result === 'PASS' ? '#15803D' : '#B91C1C')
      .text(resultLabel, left + pageWidth - 76, y + 8, { width: 66, align: 'right' });
    if (criterion.result === 'FAIL' && criterion.defectDescription) {
      doc.font('NotoSans').fontSize(8).fillColor('#475569')
        .text(`Mô tả: ${criterion.defectDescription}`, left + 10, y + 29, { width: pageWidth - 20 });
    }
    doc.y = y + (criterion.result === 'FAIL' && criterion.defectDescription ? 62 : 44);
  }

  if (input.photos.length > 0) {
    ensureSpace(doc, 145);
    drawSectionTitle(doc, 'Ảnh hiện trường');
    const gap = 10;
    const cardWidth = (pageWidth - gap) / 2;
    const imageHeight = 108;
    for (const [index, photo] of input.photos.entries()) {
      const column = index % 2;
      const row = Math.floor(index / 2);
      if (column === 0 && row > 0) ensureSpace(doc, imageHeight + 35);
      const startY = doc.y + row * 0;
      const x = left + column * (cardWidth + gap);
      doc.roundedRect(x, startY, cardWidth, imageHeight + 30, 6).fill('#F8FAFC');
      if (photo.mimeType === 'image/jpeg' || photo.mimeType === 'image/png') {
        try {
          doc.image(Buffer.from(photo.bytes), x + 6, startY + 6, { fit: [cardWidth - 12, imageHeight - 6], align: 'center', valign: 'center' });
        } catch {
          drawPhotoPlaceholder(doc, x, startY, cardWidth, imageHeight, 'Không thể đọc ảnh');
        }
      } else {
        // Cần xác thực khi khảo sát thực tế: ảnh WebP có cần chuyển đổi để nhúng trực tiếp vào PDF không?
        drawPhotoPlaceholder(doc, x, startY, cardWidth, imageHeight, 'Ảnh WebP · mở trong hồ sơ điện tử');
      }
      doc.font('NotoSans').fontSize(7).fillColor('#64748B')
        .text(`${photo.caption} · ${formatDateTime(photo.takenAt)}`, x + 6, startY + imageHeight + 10, { width: cardWidth - 12, height: 18, ellipsis: true });
      if (column === 1 || index === input.photos.length - 1) doc.y = startY + imageHeight + 38;
    }
    doc.moveDown(0.3);
  }

  if (input.remark) {
    ensureSpace(doc, 50);
    drawSectionTitle(doc, 'Ghi chú');
    doc.font('NotoSans').fontSize(9).fillColor('#334155').text(input.remark, { width: pageWidth });
    doc.moveDown(0.7);
  }

  ensureSpace(doc, 38);
  doc.moveTo(left, doc.y).lineTo(left + pageWidth, doc.y).strokeColor('#E2E8F0').stroke();
  doc.moveDown(0.6);
  doc.font('NotoSans').fontSize(8).fillColor('#64748B')
    .text(`Xuất bởi ${input.exporterName} lúc ${formatDateTime(input.exportedAt)}. Bản gốc là bản ghi trong hệ thống.`, { width: pageWidth });

  doc.end();
  const bytes = await pdfBuffer;
  return {
    bytes: new Uint8Array(bytes),
    mimeType: 'application/pdf',
    fileName: `${safeFileSegment(input.projectCode)}_phieu-kiem_${safeFileSegment(input.taskCode)}_lan-${input.inspectionId}.pdf`,
  };

  function ensureSpace(document: PDFKit.PDFDocument, needed: number): void {
    if (document.y + needed > document.page.height - document.page.margins.bottom) document.addPage();
  }
}

function drawSectionTitle(doc: PDFKit.PDFDocument, title: string): void {
  doc.font('NotoSansBold').fontSize(10).fillColor('#0F172A').text(title);
  doc.moveDown(0.35);
}

function drawCodeRow(doc: PDFKit.PDFDocument, left: number, width: number, label: string, attempt: string): void {
  const y = doc.y;
  doc.roundedRect(left, y, width, 32, 6).fill('#F1F5F9');
  doc.font('NotoSansBold').fontSize(10).fillColor('#0F172A').text(label, left + 10, y + 9, { width: width - 110 });
  doc.font('NotoSans').fontSize(9).fillColor('#475569').text(attempt, left + width - 100, y + 10, { width: 90, align: 'right' });
  doc.y = y + 40;
}

function drawFieldGrid(doc: PDFKit.PDFDocument, left: number, width: number, fields: Array<[string, string]>): void {
  const colWidth = (width - 12) / 2;
  for (let index = 0; index < fields.length; index += 2) {
    const y = doc.y;
    const first = fields[index];
    const second = fields[index + 1];
    if (!first) continue;
    drawField(doc, left, y, colWidth, first[0], first[1]);
    if (second) drawField(doc, left + colWidth + 12, y, colWidth, second[0], second[1]);
    doc.y = y + 35;
  }
}

function drawField(doc: PDFKit.PDFDocument, x: number, y: number, width: number, label: string, value: string): void {
  doc.font('NotoSans').fontSize(7).fillColor('#64748B').text(label, x, y, { width });
  doc.font('NotoSansBold').fontSize(8).fillColor('#0F172A').text(value, x, y + 12, { width, height: 20, ellipsis: true });
}

function drawConclusionPill(doc: PDFKit.PDFDocument, x: number, conclusion: 'PASS' | 'FAIL'): void {
  const label = conclusion === 'PASS' ? 'Đạt' : 'Không đạt';
  const fill = conclusion === 'PASS' ? '#DCFCE7' : '#FEE2E2';
  const color = conclusion === 'PASS' ? '#15803D' : '#B91C1C';
  doc.roundedRect(x, doc.y, conclusion === 'PASS' ? 56 : 82, 23, 12).fill(fill);
  doc.font('NotoSansBold').fontSize(9).fillColor(color).text(label, x + 9, doc.y + 6);
  doc.y += 31;
}

function drawPhotoPlaceholder(doc: PDFKit.PDFDocument, x: number, y: number, width: number, height: number, label: string): void {
  doc.rect(x + 6, y + 6, width - 12, height - 6).fill('#E2E8F0');
  doc.font('NotoSans').fontSize(7).fillColor('#475569')
    .text(label, x + 12, y + height / 2, { width: width - 24, align: 'center' });
}

function timingLabel(value: string): string {
  return value === 'BEFORE' ? 'Trước thi công' : value === 'AFTER' ? 'Sau thi công' : value;
}

function applyStatusLabel(value: string): string {
  if (value === 'APPLIED') return 'Đã áp dụng';
  if (value === 'HELD') return 'Đang giữ';
  return 'Không áp dụng';
}

function formatDateTime(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('hour')}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`;
}

function safeFileSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_');
}
