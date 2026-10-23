/**
 * Kiểu dữ liệu nhập dùng chung (zod 3.25). Ràng buộc lấy từ NOT NULL, CHECK của CSDL và NFR-12.
 * Câu lỗi tiếng Việt để hiện ngay dưới ô (TP-11).
 */
import { z } from 'zod';

export const MSG = {
  required: 'Bắt buộc nhập',
  invalid: 'Giá trị không hợp lệ',
  positive: 'Phải là số lớn hơn 0',
  date: 'Ngày không hợp lệ (dd/mm/yyyy)',
  phone: 'Số điện thoại gồm 9–15 chữ số',
  password: 'Mật khẩu cần ít nhất 8 ký tự, có cả chữ và số',
} as const;

export const id = z.number({ required_error: MSG.required, invalid_type_error: MSG.invalid }).int().positive();
export const ids = z.array(id);

/** Chuỗi bắt buộc, cắt khoảng trắng hai đầu, không rỗng */
export const text = (max: number) => z.string({ required_error: MSG.required }).trim().min(1, MSG.required).max(max);
export const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v === '' ? undefined : v));

/** Lý do bắt buộc (GD-05) */
export const reason = text(255);
export const longText = text(4000);

/** Ngày theo giờ Việt Nam, gửi dạng yyyy-mm-dd; hiển thị dd/mm/yyyy (3.3) */
export const isoDate = z.string({ required_error: MSG.required }).regex(/^\d{4}-\d{2}-\d{2}$/, MSG.date);
/** Thời điểm có múi giờ, ISO 8601 */
export const isoDateTime = z.string().datetime({ offset: true, message: MSG.invalid });
export const uuid = z.string().uuid();

export const phone = z.string({ required_error: MSG.required }).trim().regex(/^[0-9]{9,15}$/, MSG.phone);
/** NFR-12: từ 8 ký tự, có cả chữ và số */
export const newPassword = z
  .string({ required_error: MSG.required })
  .min(8, MSG.password)
  .regex(/[A-Za-zÀ-ỹ]/, MSG.password)
  .regex(/[0-9]/, MSG.password);

export const positiveNumber = z.number({ invalid_type_error: MSG.invalid }).positive(MSG.positive);
export const positiveInt = z.number({ invalid_type_error: MSG.invalid }).int().positive(MSG.positive);

/** Trường của thao tác ghi khi mất kết nối (FR-53): mã duy nhất và thời điểm ghi trên máy */
export const offlineMeta = {
  clientUuid: uuid,
  deviceTime: isoDateTime,
};

/** Phân trang theo con trỏ cho danh sách dài; trang số cho bảng Web (TP-10) */
export const pageParams = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
