import { HTTP_STATUS } from '@vinacon/shared';
import { ZodError } from 'zod';
import { ApiError } from '../db/errors';
export function errorResponse(error) {
    if (error instanceof ZodError) {
        const fields = {};
        for (const issue of error.issues)
            fields[issue.path.join('.')] = issue.message;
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
    const code = 'INTERNAL';
    return { status: HTTP_STATUS[code], body: { error: { code, message: 'Lỗi máy chủ' } } };
}
