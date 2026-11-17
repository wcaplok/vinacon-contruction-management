import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { normalizeBooleanQueryParams } from '../http/query-params';
const querySchema = z.object({
    onlyUsable: z.coerce.boolean().default(false),
    includeEnded: z.coerce.boolean().optional(),
    q: z.string().optional(),
});
describe('Tham số truy vấn Boolean', () => {
    it('giữ false, chuyển true và không đổi chuỗi thường', () => {
        const params = normalizeBooleanQueryParams(querySchema, {
            onlyUsable: 'false',
            includeEnded: 'true',
            q: 'false',
        });
        expect(querySchema.parse(params)).toEqual({ onlyUsable: false, includeEnded: true, q: 'false' });
    });
    it('giữ mặc định false khi tham số bị bỏ qua', () => {
        expect(querySchema.parse(normalizeBooleanQueryParams(querySchema, {}))).toEqual({ onlyUsable: false });
    });
});
