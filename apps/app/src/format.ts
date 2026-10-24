import type { TaskCardDto } from '@vinacon/shared';

const viNumber = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const viDate = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
const viDateTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function fmtDate(value: string): string {
  return viDate.format(new Date(`${value}T00:00:00+07:00`));
}

export function fmtDateTime(value: string): string {
  return viDateTime.format(new Date(value)).replace(',', '');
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
