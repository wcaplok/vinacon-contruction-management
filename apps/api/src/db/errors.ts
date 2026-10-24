import { HTTP_STATUS, parseDbRuleMessage, type ErrorCode } from '@vinacon/shared';

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly rule?: string;
  readonly fields?: Record<string, string>;

  constructor(code: ErrorCode, message: string, options: { rule?: string; fields?: Record<string, string> } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = HTTP_STATUS[code];
    this.rule = options.rule;
    this.fields = options.fields;
  }
}

interface PgError extends Error {
  code?: string;
  constraint?: string;
}

const constraintMessages: Record<string, string> = {
  uq_account_phone: 'Số điện thoại đã thuộc tài khoản khác',
  ck_account_phone: 'Số điện thoại gồm 9–15 chữ số',
  ck_account_status: 'Trạng thái tài khoản không hợp lệ',
};

export function mapDbError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const pgError = error as PgError;
  const message = typeof pgError.message === 'string' ? pgError.message : '';

  if (pgError.code === '23505') {
    const constraint = pgError.constraint ?? 'unique_violation';
    return new ApiError('CONFLICT', constraintMessages[constraint] ?? 'Dữ liệu đã tồn tại', { rule: constraint });
  }
  if (pgError.code === '23514') {
    const constraint = pgError.constraint ?? 'check_violation';
    return new ApiError('VALIDATION', constraintMessages[constraint] ?? 'Dữ liệu nhập không hợp lệ', { rule: constraint });
  }
  if (pgError.code === '23503') {
    return new ApiError('RULE', 'Đối tượng đã được sử dụng, không thể xóa', { rule: pgError.constraint ?? 'foreign_key_violation' });
  }
  if (pgError.code === '42501') {
    return new ApiError('RULE', 'Bản ghi này không sửa, không xóa được', { rule: 'NFR-16' });
  }
  const parsed = parseDbRuleMessage(message);
  if (parsed) return new ApiError('RULE', parsed.text, { rule: parsed.rule });

  console.error('Lỗi cơ sở dữ liệu:', error);
  return new ApiError('INTERNAL', 'Lỗi máy chủ');
}
