import { HTTP_STATUS, parseDbRuleMessage, type Blocker, type ErrorCode } from '@vinacon/shared';
import { sql } from 'kysely';
import { db } from './kysely';

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly rule?: string;
  readonly fields?: Record<string, string>;
  readonly blockers?: Blocker[];

  constructor(code: ErrorCode, message: string, options: { rule?: string; fields?: Record<string, string>; blockers?: Blocker[] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = HTTP_STATUS[code];
    this.rule = options.rule;
    this.fields = options.fields;
    this.blockers = options.blockers;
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
  uq_crew_code: 'Mã đã có, chọn mã khác',
  uq_crew_one_leader: 'Tổ đã có Tổ trưởng hiệu lực',
  ck_crew_status: 'Trạng thái Tổ không hợp lệ',
  ck_crew_member_role: 'Vai trò thành viên Tổ không hợp lệ',
  ck_crew_member_account: 'Tổ trưởng phải gắn với một tài khoản',
  ck_crew_member_dates: 'Đến ngày không được trước từ ngày',
  ck_crew_member_name: 'Họ tên không được để trống',
};

const missingReferenceMessages: Record<string, string> = {
  crew_trade_id_fkey: 'Không tìm thấy nghề',
  crew_member_account_id_fkey: 'Không tìm thấy tài khoản Tổ trưởng',
};

export function mapDbError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const pgError = error as PgError;
  const message = typeof pgError.message === 'string' ? pgError.message : '';
  const parsed = parseDbRuleMessage(message);
  if (parsed) return new ApiError('RULE', parsed.text, { rule: parsed.rule });

  if (pgError.code === '23505') {
    const constraint = pgError.constraint ?? 'unique_violation';
    return new ApiError('CONFLICT', constraintMessages[constraint] ?? 'Dữ liệu đã tồn tại', { rule: constraint });
  }
  if (pgError.code === '23514') {
    const constraint = pgError.constraint ?? 'check_violation';
    return new ApiError('VALIDATION', constraintMessages[constraint] ?? 'Dữ liệu nhập không hợp lệ', { rule: constraint });
  }
  if (pgError.code === '23503') {
      const constraint = pgError.constraint ?? 'foreign_key_violation';
      const missingReference = missingReferenceMessages[constraint];
      if (missingReference) return new ApiError('NOT_FOUND', missingReference, { rule: constraint });
      return new ApiError('RULE', 'Đối tượng đã được sử dụng, không thể xóa', { rule: constraint });
  }
  if (pgError.code === '42501') {
    return new ApiError('RULE', 'Bản ghi này không sửa, không xóa được', { rule: 'NFR-16' });
  }
  console.error('Lỗi cơ sở dữ liệu:', error);
  return new ApiError('INTERNAL', 'Lỗi máy chủ');
}

export async function blockersForOpenCrewTasks(crewId: number): Promise<Blocker[]> {
  const result = await sql<{ project_id: string | number; project_code: string; project_name: string; open_count: number }>`
    SELECT project_id, project_code, project_name, open_count
    FROM vinacon.crew_open_tasks(${crewId})
  `.execute(db);
  return result.rows.map((row) => ({
    kind: 'OPEN_TASK',
    refId: Number(row.project_id),
    description: `${row.project_code} ${row.project_name}: còn ${row.open_count} Công việc đang mở`,
    todo: 'Hoàn tất, thu hồi hoặc hủy các Công việc còn mở trước khi ngừng hoạt động Tổ',
  }));
}
