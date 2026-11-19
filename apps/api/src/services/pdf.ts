import PDFDocument from 'pdfkit';
import {
  APPLY_STATUS_LABEL,
  CONCLUSION_LABEL,
  POINT_TIMING_LABEL,
  TASK_STATUS_LABEL,
  type ApplyStatus,
  type Conclusion,
  type PointTiming,
  type TaskStatus,
} from '@vinacon/shared';
import { type ExportFile } from './excel';
import { resolveSerifFonts } from './pdf-fonts';

const pageWidth = 595.28;
const pageHeight = 841.89;
const leftMargin = 42;
const rightMargin = 42;
const topMargin = 28;
const bottomMargin = 40;
const contentWidth = pageWidth - leftMargin - rightMargin;
const bodyBottom = pageHeight - bottomMargin;
const regularFace = 'InspectionSerif';
const boldFace = 'InspectionSerifBold';
const ink = '#111111';
const grid = '#333333';

export interface InspectionPdfInput {
  projectCode: string;
  projectName: string;
  projectLocation: string | null;
  taskCode: string;
  taskName: string;
  areaLabel: string;
  sectionLabel: string;
  workTypeLabel: string;
  crewLabel: string;
  inspectionId: number;
  pointName: string;
  timing: PointTiming;
  isSupplementary: boolean;
  previousInspectionId: number | null;
  attemptNo: number;
  conclusion: Conclusion;
  applyStatus: ApplyStatus;
  taskStatus: TaskStatus;
  inspectorName: string;
  recordedAt: Date;
  receivedAt: Date | null;
  remark: string | null;
  criteria: Array<{
    criterionId: number;
    content: string;
    methodTolerance: string | null;
    result: Conclusion;
    defectDescription: string | null;
  }>;
  photos: Array<{
    /** null khi tệp ảnh không còn trên đĩa; phiếu vẫn xuất và ghi chú thay ảnh. */
    bytes: Uint8Array | null;
    mimeType: string;
    caption: string;
    takenAt: Date;
    criterionId: number | null;
  }>;
  exporterName: string;
  exportedAt: Date;
}

export async function createInspectionPdf(input: InspectionPdfInput): Promise<ExportFile> {
  const [regularFont, boldFont] = await resolveSerifFonts();
  // pdfkit chỉ giải mã JPEG/PNG, mà ảnh kiểm có thể là WebP (trình duyệt và một số máy Android
  // chụp ra WebP). Chuyển sẵn sang PNG ở đây để phần vẽ ảnh vẫn chạy đồng bộ.
  const photos = await preparePhotos(input.photos);
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    info: { Title: 'Phiếu kết quả kiểm', Author: 'VINACON' },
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
  drawMetadata(doc, input);
  drawConclusion(doc, { ...input, photos });
  drawCriteriaTable(doc, { ...input, photos });
  drawPhotos(doc, { ...input, photos });
  if (input.remark?.trim()) {
    drawSectionTitle(doc, input, 'Nhận xét');
    drawParagraph(doc, input, input.remark);
  }
  drawSignatures(doc, input);
  drawFooters(doc, input);

  doc.end();
  const bytes = await pdfBuffer;
  return {
    bytes: new Uint8Array(bytes),
    mimeType: 'application/pdf',
    fileName: `${safeFileSegment(input.projectCode)}_phieu-kiem_${safeFileSegment(input.taskCode)}_lan-${input.inspectionId}.pdf`,
  };
}

function drawPageHeading(doc: PDFKit.PDFDocument, input: InspectionPdfInput, continued: boolean): void {
  const x = leftMargin;
  const columnGap = 14;
  const columnWidth = (contentWidth - columnGap) / 2;
  const rightX = x + columnWidth + columnGap;
  const y = topMargin;

  doc.font(boldFace).fontSize(8.3).fillColor(ink)
    .text('CÔNG TY CỔ PHẦN ĐẦU TƯ XÂY DỰNG\nVINACON VIỆT NAM', x, y, {
      width: columnWidth,
      align: 'center',
      lineGap: 1,
    });
  doc.font(boldFace).fontSize(8.1).fillColor(ink)
    .text('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', rightX, y, {
      width: columnWidth,
      align: 'center',
      lineBreak: false,
    });
  doc.font(regularFace).fontSize(8.2).fillColor(ink)
    .text('Độc lập - Tự do - Hạnh phúc', rightX, y + 12, {
      width: columnWidth,
      align: 'center',
      lineBreak: false,
    });
  const mottoWidth = Math.min(120, doc.widthOfString('Độc lập - Tự do - Hạnh phúc') + 2);
  doc.moveTo(rightX + (columnWidth - mottoWidth) / 2, y + 23)
    .lineTo(rightX + (columnWidth + mottoWidth) / 2, y + 23)
    .lineWidth(0.45).strokeColor(ink).stroke();

  if (continued) {
    doc.font(regularFace).fontSize(7.8).fillColor(ink)
      .text(`${input.projectCode} · ${input.taskCode}`, x, y + 32, {
        width: contentWidth,
        align: 'center',
        lineBreak: false,
      });
    doc.font(boldFace).fontSize(10.5).fillColor(ink)
      .text('Phiếu kết quả kiểm (tiếp theo)', x, y + 46, {
        width: contentWidth,
        align: 'center',
        lineBreak: false,
      });
    doc.y = y + 68;
    return;
  }

  const locationLines = wrapText(doc, `Địa điểm: ${valueOrMissing(input.projectLocation)}`, columnWidth, 7.4, regularFace);
  locationLines.forEach((line, index) => {
    doc.font(regularFace).fontSize(7.4).fillColor(ink)
      .text(line, rightX, y + 28 + index * 8.5, {
        width: columnWidth,
        align: 'right',
        lineBreak: false,
      });
  });
  const dateY = y + 28 + locationLines.length * 8.5;
  doc.font(regularFace).fontSize(8.1).fillColor(ink)
    .text(formatVietnameseDate(input.exportedAt), rightX, dateY, {
      width: columnWidth,
      align: 'right',
      lineBreak: false,
    });
  const title = 'Phiếu kết quả kiểm';
  const titleSize = fitFontSize(doc, title, boldFace, 15, 11, contentWidth);
  const titleY = Math.max(y + 54, dateY + 14);
  doc.font(boldFace).fontSize(titleSize).fillColor(ink)
    .text(title.toLocaleUpperCase('vi-VN'), x, titleY, {
      width: contentWidth,
      align: 'center',
      lineBreak: false,
    });
  doc.y = titleY + 24;
}

function drawMetadata(doc: PDFKit.PDFDocument, input: InspectionPdfInput): void {
  const inspectionForm = input.isSupplementary
    ? 'Kiểm bổ sung'
    : input.previousInspectionId !== null
      ? 'Kiểm lại'
      : 'Kiểm lần đầu';
  const attemptLabel = input.attemptNo === 0
    ? 'Không tính vào số lần kiểm áp dụng'
    : `Lần ${input.attemptNo}`;
  const rows: Array<[string, string, string, string]> = [
    ['Dự án', joinCodeAndName(input.projectCode, input.projectName), 'Mã phiếu', `#${input.inspectionId}`],
    ['Công việc', joinCodeAndName(input.taskCode, input.taskName), 'Số lần kiểm', attemptLabel],
    ['Khu vực', input.areaLabel, 'Hạng mục', input.sectionLabel],
    ['Loại công việc', input.workTypeLabel, 'Tổ', input.crewLabel],
    ['Mốc kiểm', `${valueOrMissing(input.pointName)} · ${POINT_TIMING_LABEL[input.timing]}`, 'Hình thức kiểm', inspectionForm],
    ['Lần kiểm trước', input.previousInspectionId === null ? 'Chưa có' : `#${input.previousInspectionId}`, '', ''],
  ];
  drawInfoGrid(doc, input, rows);
  doc.y += 8;
}

function drawConclusion(doc: PDFKit.PDFDocument, input: InspectionPdfInput): void {
  drawSectionTitle(doc, input, 'Kết quả kiểm');
  const applyLabel = APPLY_STATUS_LABEL[input.applyStatus];
  const rows: Array<[string, string, string, string]> = [
    ['Kết luận', CONCLUSION_LABEL[input.conclusion], applyLabel === null ? '' : 'Trạng thái áp dụng', applyLabel ?? ''],
    ['Trạng thái Công việc tại thời điểm xuất', TASK_STATUS_LABEL[input.taskStatus], 'Số ảnh đính kèm', String(input.photos.length)],
    ['Người kiểm', valueOrMissing(input.inspectorName), 'Ghi lúc', formatDateTime(input.recordedAt)],
    ['Máy chủ nhận lúc', input.receivedAt ? formatDateTime(input.receivedAt) : 'Chưa có', 'Xuất lúc', formatDateTime(input.exportedAt)],
  ];
  drawInfoGrid(doc, input, rows);
  doc.y += 8;
}

function drawInfoGrid(doc: PDFKit.PDFDocument, input: InspectionPdfInput, rows: Array<[string, string, string, string]>): void {
  const weights = [1.1, 2.55, 1.1, 2.55];
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  const widths = weights.map((weight) => contentWidth * weight / totalWeight);

  for (const row of rows) {
    const wrapped = row.map((value, index) => wrapText(
      doc,
      value,
      Math.max(16, (widths[index] ?? 20) - 8),
      index % 2 === 0 ? 7.5 : 8,
      index % 2 === 0 ? boldFace : regularFace,
    ));
    const lineCount = Math.max(1, ...wrapped.map((lines) => lines.length));
    const height = Math.max(23, lineCount * 9.2 + 7);
    ensureSpace(doc, input, height);
    const y = doc.y;
    doc.rect(leftMargin, y, contentWidth, height).lineWidth(0.55).strokeColor(grid).stroke();
    let cellX = leftMargin;
    row.forEach((_, index) => {
      const width = widths[index] ?? 0;
      if (index > 0) {
        doc.moveTo(cellX, y).lineTo(cellX, y + height).lineWidth(0.45).strokeColor(grid).stroke();
      }
      const lines = wrapped[index] ?? [''];
      lines.forEach((line, lineIndex) => {
        doc.font(index % 2 === 0 ? boldFace : regularFace)
          .fontSize(index % 2 === 0 ? 7.5 : 8)
          .fillColor(ink)
          .text(line, cellX + 4, y + 3 + lineIndex * 9.2, {
            width: Math.max(8, width - 8),
            lineBreak: false,
          });
      });
      cellX += width;
    });
    doc.y = y + height;
  }
}

function drawCriteriaTable(doc: PDFKit.PDFDocument, input: InspectionPdfInput): void {
  drawSectionTitle(doc, input, 'Tiêu chí kiểm tra');
  const headers = ['STT', 'Tiêu chí kiểm tra', 'Căn cứ / Yêu cầu', 'Kết quả', 'Mô tả lỗi, ghi chú', 'Ảnh'];
  const weights = [0.5, 3, 2, 1, 2.5, 0.8];
  const weightTotal = weights.reduce((total, weight) => total + weight, 0);
  const widths = weights.map((weight) => contentWidth * weight / weightTotal);
  const headerLines = headers.map((header, index) => wrapText(doc, header, (widths[index] ?? 24) - 8, 8, boldFace));
  const headerHeight = Math.max(24, ...headerLines.map((lines) => lines.length * 9.3 + 8));

  const drawHeader = () => drawTableRow(doc, headers, widths, headerLines, headerHeight, true);
  ensureSpace(doc, input, headerHeight);
  drawHeader();

  const rows = input.criteria.length > 0
    ? input.criteria.map((criterion, index) => [
      String(index + 1),
      valueOrMissing(criterion.content),
      valueOrMissing(criterion.methodTolerance),
      CONCLUSION_LABEL[criterion.result],
      criterion.defectDescription?.trim() ?? '',
      String(input.photos.filter((photo) => photo.criterionId === criterion.criterionId).length || ''),
    ])
    : [['', 'Chưa có', '', '', '', '']];

  for (const cells of rows) {
    const wrapped = cells.map((cell, index) => wrapText(doc, cell, (widths[index] ?? 24) - 8, 8, regularFace));
    const lineCount = Math.max(1, ...wrapped.map((lines) => lines.length));
    let lineOffset = 0;
    while (lineOffset < lineCount) {
      if (doc.y + 22 > bodyBottom) {
        addContinuationPage(doc, input);
        drawHeader();
      }
      const maxLines = Math.max(1, Math.floor((bodyBottom - doc.y - 7) / 9.3));
      const segmentLineCount = Math.min(lineCount - lineOffset, maxLines);
      const segment = wrapped.map((lines) => lines.slice(lineOffset, lineOffset + segmentLineCount));
      const rowHeight = Math.max(22, segmentLineCount * 9.3 + 7);
      if (doc.y + rowHeight > bodyBottom) {
        addContinuationPage(doc, input);
        drawHeader();
        continue;
      }
      drawTableRow(doc, cells, widths, segment, rowHeight, false);
      lineOffset += segmentLineCount;
      if (lineOffset < lineCount) {
        addContinuationPage(doc, input);
        drawHeader();
      }
    }
  }
  doc.y += 10;
}

function drawTableRow(
  doc: PDFKit.PDFDocument,
  cells: string[],
  widths: number[],
  wrapped: string[][],
  height: number,
  header: boolean,
): void {
  const y = doc.y;
  doc.rect(leftMargin, y, contentWidth, height).lineWidth(0.55).strokeColor(grid).stroke();
  let cellX = leftMargin;
  cells.forEach((_, index) => {
    const width = widths[index] ?? 0;
    if (index > 0) {
      doc.moveTo(cellX, y).lineTo(cellX, y + height).lineWidth(0.45).strokeColor(grid).stroke();
    }
    (wrapped[index] ?? []).forEach((line, lineIndex) => {
      doc.font(header ? boldFace : regularFace).fontSize(8).fillColor(ink)
        .text(line, cellX + 4, y + 3 + lineIndex * 9.3, {
          width: Math.max(8, width - 8),
          lineBreak: false,
        });
    });
    cellX += width;
  });
  doc.y = y + height;
}

function drawPhotos(doc: PDFKit.PDFDocument, input: InspectionPdfInput): void {
  if (input.photos.length === 0) return;
  drawSectionTitle(doc, input, 'Ảnh hiện trường');

  const gap = 10;
  const cardWidth = (contentWidth - gap) / 2;
  const imageHeight = 112;
  for (let index = 0; index < input.photos.length; index += 2) {
    ensureSpace(doc, input, imageHeight + 16);
    const y = doc.y;
    const rowPhotos = input.photos.slice(index, index + 2);
    rowPhotos.forEach((photo, column) => {
      const x = leftMargin + column * (cardWidth + gap);
      drawPhotoCard(doc, photo, index + column + 1, x, y, cardWidth, imageHeight);
    });
    doc.y = y + imageHeight + 6;
    for (const [column, photo] of rowPhotos.entries()) {
      const photoNumber = index + column + 1;
      drawPhotoCaption(doc, input, photoNumber, photo);
    }
    doc.y += 4;
  }
}

function drawPhotoCard(
  doc: PDFKit.PDFDocument,
  photo: InspectionPdfInput['photos'][number],
  photoNumber: number,
  x: number,
  y: number,
  width: number,
  imageHeight: number,
): void {
  doc.rect(x, y, width, imageHeight).lineWidth(0.55).strokeColor(grid).stroke();
  doc.font(boldFace).fontSize(7.5).fillColor(ink)
    .text(`Ảnh ${photoNumber}`, x + 6, y + 3, { width: width - 12, lineBreak: false });
  const imageX = x + 6;
  const imageY = y + 15;
  const imageWidth = width - 12;
  const usableImageHeight = imageHeight - 20;
  if (photo.bytes === null) {
    drawPhotoNotice(doc, imageX, imageY, imageWidth, usableImageHeight, 'Không tìm thấy tệp ảnh; xem bản gốc trong hồ sơ điện tử');
    return;
  }
  if (photo.mimeType === 'image/jpeg' || photo.mimeType === 'image/png') {
    try {
      doc.image(Buffer.from(photo.bytes), imageX, imageY, {
        fit: [imageWidth, usableImageHeight],
        align: 'center',
        valign: 'center',
      });
    } catch {
      drawPhotoNotice(doc, imageX, imageY, imageWidth, usableImageHeight, 'Không thể đọc ảnh; xem bản gốc trong hồ sơ điện tử');
    }
  } else {
    // docs/09 mục 7: WebP không nhúng vào PDF, ghi chú mở bản gốc trong hồ sơ điện tử.
    drawPhotoNotice(doc, imageX, imageY, imageWidth, usableImageHeight, 'Ảnh WebP · mở trong hồ sơ điện tử');
  }
}

function drawPhotoCaption(
  doc: PDFKit.PDFDocument,
  input: InspectionPdfInput,
  photoNumber: number,
  photo: InspectionPdfInput['photos'][number],
): void {
  const caption = `Ảnh ${photoNumber}: ${valueOrMissing(photo.caption)} · chụp lúc ${formatDateTime(photo.takenAt)}`;
  const lines = wrapText(doc, caption, contentWidth, 8, regularFace);
  for (const line of lines) {
    ensureSpace(doc, input, 11);
    doc.font(regularFace).fontSize(8).fillColor(ink)
      .text(line, leftMargin, doc.y, { width: contentWidth, lineBreak: false });
    doc.y += 10;
  }
}

/**
 * Chuẩn hóa ảnh trước khi vẽ: pdfkit chỉ giải mã JPEG/PNG nên ảnh WebP được chuyển sang PNG.
 * Ảnh không chuyển được giữ `bytes: null` để phiếu ghi chú thay vì hỏng cả phiếu.
 */
async function preparePhotos(
  photos: InspectionPdfInput['photos'],
): Promise<InspectionPdfInput['photos']> {
  return Promise.all(photos.map(async (photo) => {
    if (photo.bytes === null || photo.mimeType !== 'image/webp') return photo;
    const png = await webpToPng(photo.bytes);
    return png === null ? { ...photo, bytes: null } : { ...photo, bytes: png, mimeType: 'image/png' };
  }));
}

async function webpToPng(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const { default: sharp } = await import('sharp');
    const png = await sharp(Buffer.from(bytes)).png().toBuffer();
    return new Uint8Array(png);
  } catch {
    return null;
  }
}

function drawPhotoNotice(doc: PDFKit.PDFDocument, x: number, y: number, width: number, height: number, label: string): void {
  doc.rect(x, y, width, height).lineWidth(0.45).strokeColor(grid).stroke();
  doc.moveTo(x + 5, y + 5).lineTo(x + width - 5, y + height - 5).lineWidth(0.35).strokeColor('#888888').stroke();
  doc.moveTo(x + width - 5, y + 5).lineTo(x + 5, y + height - 5).lineWidth(0.35).strokeColor('#888888').stroke();
  doc.font(regularFace).fontSize(7.2).fillColor(ink)
    .text(label, x + 14, y + height / 2 - 12, {
      width: width - 28,
      align: 'center',
    });
}

function drawParagraph(doc: PDFKit.PDFDocument, input: InspectionPdfInput, value: string): void {
  const lines = wrapText(doc, value, contentWidth, 9, regularFace);
  for (const line of lines) {
    ensureSpace(doc, input, 13);
    doc.font(regularFace).fontSize(9).fillColor(ink)
      .text(line, leftMargin, doc.y, { width: contentWidth, lineBreak: false });
    doc.y += 12;
  }
  doc.y += 5;
}

function drawSignatures(doc: PDFKit.PDFDocument, input: InspectionPdfInput): void {
  const roles = ['QC', 'TỔ TRƯỞNG'];
  const gap = 18;
  const cellWidth = (contentWidth - gap) / 2;
  const rowHeight = 62;
  ensureSpace(doc, input, rowHeight + 22);
  drawSectionTitle(doc, input, 'Xác nhận tại công trường');
  const y = doc.y + 2;
  roles.forEach((role, index) => {
    const x = leftMargin + index * (cellWidth + gap);
    doc.font(boldFace).fontSize(9.2).fillColor(ink)
      .text(role, x, y, { width: cellWidth, align: 'center' });
    doc.font(regularFace).fontSize(8).fillColor(ink)
      .text('Ký, ghi rõ họ tên', x + 2, y + 13, { width: cellWidth - 4, align: 'center' });
    doc.moveTo(x + 12, y + 50).lineTo(x + cellWidth - 12, y + 50)
      .lineWidth(0.45).strokeColor(grid).stroke();
  });
  doc.y = y + rowHeight;
}

function drawSectionTitle(doc: PDFKit.PDFDocument, input: InspectionPdfInput, title: string): void {
  ensureSpace(doc, input, 24);
  const y = doc.y;
  doc.font(boldFace).fontSize(9.5).fillColor(ink)
    .text(title, leftMargin, y, { width: contentWidth, lineBreak: false });
  doc.moveTo(leftMargin, y + 14).lineTo(leftMargin + contentWidth, y + 14)
    .lineWidth(0.45).strokeColor(grid).stroke();
  doc.y = y + 20;
}

function ensureSpace(doc: PDFKit.PDFDocument, input: InspectionPdfInput, needed: number): void {
  if (doc.y + needed <= bodyBottom) return;
  addContinuationPage(doc, input);
}

function addContinuationPage(doc: PDFKit.PDFDocument, input: InspectionPdfInput): void {
  doc.addPage({ size: 'A4', margin: 0 });
  drawPageHeading(doc, input, true);
}

function drawFooters(doc: PDFKit.PDFDocument, input: InspectionPdfInput): void {
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index);
    const y = pageHeight - bottomMargin + 7;
    doc.moveTo(leftMargin, y).lineTo(pageWidth - rightMargin, y)
      .lineWidth(0.45).strokeColor(grid).stroke();
    const footerLines = wrapText(
      doc,
      `Xuất bởi ${valueOrMissing(input.exporterName)} lúc ${formatDateTime(input.exportedAt)}. Bản gốc là bản ghi trong hệ thống.`,
      contentWidth - 72,
      6.8,
      regularFace,
    );
    footerLines.forEach((line, lineIndex) => {
      doc.font(regularFace).fontSize(6.8).fillColor(ink)
        .text(line, leftMargin, y + 5 + lineIndex * 7.5, { width: contentWidth - 72, lineBreak: false });
    });
    doc.font(regularFace).fontSize(7).fillColor(ink)
      .text(`Trang ${index + 1}/${totalPages}`, pageWidth - rightMargin - 68, y + 5, {
        width: 68,
        align: 'right',
        lineBreak: false,
      });
  }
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

function fitFontSize(doc: PDFKit.PDFDocument, value: string, font: string, desired: number, minimum: number, width: number): number {
  let size = desired;
  while (size > minimum) {
    doc.font(font).fontSize(size);
    if (doc.widthOfString(value) <= width) break;
    size -= 0.25;
  }
  return size;
}

function joinCodeAndName(code: string, name: string): string {
  return [code, name].map((value) => value.trim()).filter(Boolean).join(' · ') || 'Chưa có';
}

function valueOrMissing(value: string | null): string {
  return value?.trim() || 'Chưa có';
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
  return `${get('hour')}:${get('minute')} ${get('day')}/${get('month')}/${get('year')}`;
}

function formatVietnameseDate(value: Date): string {
  if (Number.isNaN(value.getTime())) return 'Ngày xuất: Chưa có';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(value);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  return `ngày ${get('day')} tháng ${get('month')} năm ${get('year')}`;
}

function safeFileSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, '_').replace(/_+/g, '_') || 'form';
}
