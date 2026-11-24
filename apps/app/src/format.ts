import type { TaskCardDto } from '@vinacon/shared';

const viNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const viDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
const viDateTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const viTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function fmtDate(value: string): string {
  const date = parseDate(value);
  return date ? viDate.format(date) : 'Chưa có';
}

export function fmtDateTime(value: string): string {
  const date = parseDate(value);
  return date ? viDateTime.format(date).replace(',', '') : 'Chưa có';
}

export function fmtNotificationDateTime(value: string): string {
  const date = parseDate(value);
  return date ? `${viDate.format(date)} ${viTime.format(date)}` : 'Chưa có';
}

const vnDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' });

export function fmtNotificationDateGroup(value: string, now: Date = new Date()): 'Hôm nay' | 'Hôm qua' | 'Trước đó' {
  const date = parseDate(value);
  if (!date) return 'Trước đó';
  const daysAgo = vnCalendarDay(now) - vnCalendarDay(date);
  if (daysAgo === 0) return 'Hôm nay';
  if (daysAgo === 1) return 'Hôm qua';
  return 'Trước đó';
}

/**
 * Thời điểm tương đối của thông báo theo giờ Việt Nam; ngày giờ đầy đủ hiển thị ở tooltip hoặc khi nhấn giữ.
 * Dưới 1 phút hoặc thời điểm chưa tới (lệch đồng hồ) hiện "Vừa xong".
 */
export function fmtRelativeTime(value: string, now: Date = new Date()): string {
  const date = parseDate(value);
  if (!date) return '';
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'Vừa xong'; // Cần xác thực khi khảo sát thực tế: dưới 1 phút hiện chữ gì
  if (minutes < 60) return `${minutes} phút trước`;
  const daysAgo = vnCalendarDay(now) - vnCalendarDay(date);
  if (daysAgo === 0) return `${Math.floor(minutes / 60)} giờ trước`;
  return fmtNotificationDateTime(value);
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

function vnCalendarDay(date: Date): number {
  const parts = vnDay.formatToParts(date);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}
