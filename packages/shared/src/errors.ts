/**
 * Định dạng lỗi duy nhất của API (docs/04-api.md mục 3).
 * Lỗi từ trigger CSDL có dạng "[MÃ] thông điệp" (hàm fail()); máy chủ tách thành code + message.
 */
import { z } from 'zod';
import { BLOCKER_KINDS } from './enums';

export const ERROR_CODES = {
  VALIDATION: 'Dữ liệu nhập không hợp lệ',
  UNAUTHENTICATED: 'Chưa đăng nhập hoặc phiên đã kết thúc',
  SESSION_EXPIRED: 'Phiên làm việc hết hạn',
  PASSWORD_CHANGE_REQUIRED: 'Cần đổi mật khẩu tạm trước khi tiếp tục',
  FORBIDDEN: 'Không có quyền',
  WRONG_CHANNEL: 'Sai kênh sử dụng',
  NOT_FOUND: 'Không tìm thấy hoặc không thuộc phạm vi được xem',
  CONFLICT: 'Dữ liệu đã thay đổi hoặc trùng',
  BLOCKED: 'Chưa đủ điều kiện, xem danh sách điều kiện còn thiếu',
  RULE: 'Vi phạm quy tắc nghiệp vụ (mã FR, RL, 3.6.x trong message)',
  NEEDS_CONNECTION: 'Thao tác cần kết nối',
  INTERNAL: 'Lỗi máy chủ',
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

export const HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  SESSION_EXPIRED: 401,
  PASSWORD_CHANGE_REQUIRED: 403,
  FORBIDDEN: 403,
  WRONG_CHANNEL: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  BLOCKED: 422,
  RULE: 422,
  NEEDS_CONNECTION: 503,
  INTERNAL: 500,
};

/** Một dòng trong hộp từ chối TP-05: điều kiện còn thiếu và nơi xử lý */
export const blockerSchema = z.object({
  kind: z.union([z.enum(BLOCKER_KINDS), z.string()]),
  refId: z.number().int().nullable(),
  description: z.string(),
  /** Việc cần làm (mẫu 4.3) */
  todo: z.string().optional(),
  /** Mã màn hình mở nơi xử lý, ví dụ MH-M03 */
  screen: z.string().optional(),
});
export type Blocker = z.infer<typeof blockerSchema>;

export const errorBodySchema = z.object({
  error: z.object({
    code: z.enum(Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]),
    /** Mã quy tắc gốc khi có: FR-25, RL-17, 3.6.1, uq_assignment_active… */
    rule: z.string().optional(),
    /** Câu tiếng Việt hiển thị được ngay cho người dùng */
    message: z.string(),
    /** Lỗi từng ô của biểu mẫu (VALIDATION) */
    fields: z.record(z.string(), z.string()).optional(),
    /** Danh sách điều kiện còn thiếu (BLOCKED) */
    blockers: z.array(blockerSchema).optional(),
  }),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** Tách thông điệp của fail() trong CSDL: "[FR-25] Chưa đủ điều kiện…" */
export function parseDbRuleMessage(message: string): { rule: string; text: string } | null {
  const m = /^\[([^\]]+)\]\s*(.*)$/s.exec(message);
  return m && m[1] !== undefined && m[2] !== undefined ? { rule: m[1], text: m[2] } : null;
}
