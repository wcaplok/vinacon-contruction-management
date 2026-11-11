import type { QueryCode } from '@vinacon/shared';

// Thay đổi từ thiết bị khác được nhận qua SSE, không tải dữ liệu theo đồng hồ.
export function queryRefreshOptions(_code: QueryCode) {
  return {
    refetchInterval: false as const,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  };
}
