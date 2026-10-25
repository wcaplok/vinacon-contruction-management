import { HTTP_STATUS, MESSAGES, type ErrorCode } from '@vinacon/shared';
import { ZodError } from 'zod';
import { ApiError } from '../db/errors';

export function errorResponse(error: unknown): { status: number; body: { error: Record<string, unknown> } } {
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of error.issues) fields[issue.path.join('.')] = issue.message;
    return {
      status: HTTP_STATUS.VALIDATION,
      body: { error: { code: 'VALIDATION', message: 'Dữ liệu nhập không hợp lệ', fields } },
    };
  }
  if (error instanceof ApiError) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(error.rule ? { rule: error.rule } : {}),
          ...(error.fields ? { fields: error.fields } : {}),
            ...(error.blockers ? { blockers: error.blockers } : {}),
        },
      },
    };
  }
  console.error('Lỗi máy chủ:', error);
  const code: ErrorCode = 'INTERNAL';
  return { status: HTTP_STATUS[code], body: { error: { code, message: 'Lỗi máy chủ' } } };
}
