import type { QueryCode } from '@vinacon/shared';

const notificationRefreshIntervalMs = 30_000;

// SSE cập nhật ngay khi nhận được tín hiệu; tải định kỳ giúp hộp thư không phụ thuộc vào
// việc các yêu cầu có chạy cùng một tiến trình Worker hay không.
export function queryRefreshOptions(code: QueryCode) {
  return {
    refetchInterval: code === 'NOTIFICATIONS' ? notificationRefreshIntervalMs : false as const,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  };
}
