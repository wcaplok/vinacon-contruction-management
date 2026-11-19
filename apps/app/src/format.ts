import type { TaskCardDto } from '@vinacon/shared';

const viNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const viDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
const viDateTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function fmtDate(value: string): string {
  const date = parseDate(value);
  return date ? viDate.format(date) : 'Chưa có';
}

export function fmtDateTime(value: string): string {
  const date = parseDate(value);
  return date ? viDateTime.format(date).replace(',', '') : 'Chưa có';
}

const viTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const vnDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });

/**
 * Thời điểm của một thông báo: dưới 1 giờ "x phút trước"; cùng ngày (giờ Việt Nam) "x giờ trước";
 * cũ hơn "dd/MM/yyyy HH:mm". Dưới 1 phút hoặc thời điểm chưa tới (lệch đồng hồ) hiện "Vừa xong".
 */
export function fmtRelativeTime(value: string, now: Date = new Date()): string {
  const date = parseDate(value);
  if (!date) return '';
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'Vừa xong'; // Cần xác thực khi khảo sát thực tế: dưới 1 phút hiện chữ gì
  if (minutes < 60) return `${minutes} phút trước`;
  if (vnDay.format(date) === vnDay.format(now)) return `${Math.floor(minutes / 60)} giờ trước`;
  return `${viDate.format(date)} ${viTime.format(date)}`;
}

export function fmtNumber(value: number): string {
  return viNumber.format(value);
}

export function fmtQty(current: number, planned: number, unit: string): string {
  return `${fmtNumber(current)}/${fmtNumber(planned)} ${unit}`;
}

export function fmtDue(card: Pick<TaskCardDto, 'effectiveDueDate' | 'dueDate' | 'suspendedDays'>): string {
  const due = `Hạn ${fmtDate(card.effectiveDueDate)}`;
  return card.suspendedDays > 0 ? `${due} (gốc ${fmtDate(card.dueDate)}, dừng ${card.suspendedDays} ngày)` : due;
}

function parseDate(value: string): Date | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const input = value.trim();
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(input) ? `${input}T00:00:00+07:00` : input);
  return Number.isNaN(date.getTime()) ? null : date;
}
