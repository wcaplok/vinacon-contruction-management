type ProgressQueueItem = {
  command: string;
  status: string;
  input: Record<string, unknown>;
};

export type ProgressQuantityPreview = {
  cumulativeAfter: number;
  remaining: number;
  excess: number;
  excessPercent: number;
};

export function sumPendingProgressQuantity(items: readonly ProgressQueueItem[], taskId: number): number {
  const total = items.reduce((sum, item) => {
    if (item.command !== 'PROGRESS_UPDATE'
      || (item.status !== 'PENDING' && item.status !== 'SENDING')
      || item.input.taskId !== taskId
      || typeof item.input.quantityToday !== 'number'
      || !Number.isFinite(item.input.quantityToday)
      || item.input.quantityToday <= 0) return sum;
    return sum + item.input.quantityToday;
  }, 0);
  return roundQuantity(total);
}

export function parseProgressQuantityInput(value: string): { validFormat: true; quantityToday: number | undefined } | { validFormat: false } {
  const input = value.trim();
  if (!input) return { validFormat: true, quantityToday: undefined };
  if (!/^\d+(?:,\d{1,2})?$/.test(input)) return { validFormat: false };
  const quantityToday = Number(input.replace(',', '.'));
  return Number.isFinite(quantityToday)
    ? { validFormat: true, quantityToday }
    : { validFormat: false };
}

export function calculateProgressQuantityPreview(
  currentQuantity: number,
  pendingQuantity: number,
  quantityToday: number,
  plannedQuantity: number,
): ProgressQuantityPreview {
  const cumulativeAfter = roundQuantity(currentQuantity + pendingQuantity + quantityToday);
  const remaining = roundQuantity(Math.max(plannedQuantity - cumulativeAfter, 0));
  const excess = roundQuantity(Math.max(cumulativeAfter - plannedQuantity, 0));
  const excessPercent = excess > 0 && plannedQuantity > 0
    ? Math.round((excess / plannedQuantity) * 1000) / 10
    : 0;
  return { cumulativeAfter, remaining, excess, excessPercent };
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
