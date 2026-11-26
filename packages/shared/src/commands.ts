/**
 * DANH MỤC LỆNH (mọi thao tác ghi). Nguồn duy nhất cho máy chủ và ứng dụng.
 *
 * Luật:
 *  - Không có điểm cuối ghi nào ngoài danh mục này. Thêm lệnh = sửa tệp này + docs/04-api.md + docs/13-truy-vet.md.
 *  - Mỗi lệnh có đúng một tệp xử lý: apps/api/src/commands/<MÃ_LỆNH>.ts (docs/01 mục 5).
 *  - Đầu vào = tham số đường dẫn + thân JSON gộp lại, kiểm bằng `input`. Tên tham số đường dẫn trùng tên khóa trong `input`.
 *  - `actors` là quyền tối thiểu; điều kiện nghiệp vụ còn lại do trigger CSDL chặn (docs/02).
 *  - `dbActions` là các giá trị đặt vào app.action trong giao dịch, theo đúng thứ tự.
 *  - `events` là các sự kiện thông báo lệnh có thể phát ra (events.ts).
 */
import { z } from 'zod';
import {
  CHANNELS,
  CHECKLIST_GROUPS,
  CHECKLIST_RESULTS,
  CONCLUSIONS,
  DEVICE_PLATFORMS,
  ISSUE_CATEGORIES,
  ISSUE_LEVELS,
  POINT_TIMINGS,
  PROGRESS_STEPS,
  PROJECT_ROLES,
  REOPEN_REASON_TYPES,
  REVIEW_DECISIONS,
  REVIEW_PROPOSALS,
  REVIEW_REASONS,
  type Channel,
  type Role,
} from './enums';
import type { EventCode } from './events';
import { TASK_UNITS } from './labels';
import {
  id,
  ids,
  isoDate,
  isoDateTime,
  longText,
  newPassword,
  offlineMeta,
  optText,
  phone,
  positiveInt,
  positiveNumber,
  reason,
  text,
  uuid,
} from './schemas';

/**
 * Phạm vi quyền (docs/03-phan-quyen.md mục 3). Mỗi phạm vi cài đặt đúng một lần ở apps/api/src/authz/scopes.ts.
 */
export const SCOPES = {
  SELF: 'Chính tài khoản đang đăng nhập',
  COMPANY: 'Dữ liệu cấp công ty (tài khoản, Tổ, tạo dự án) – Quản trị viên',
  PROJECT: 'Có vai trò hiệu lực trong dự án chứa đối tượng',
  AREA: 'Điều phối viên phụ trách khu vực của Công việc hoặc khu vực đích (CT-05)',
  CREW_OF_TASK: 'Tổ trưởng hiệu lực của Tổ đang giữ Công việc, Tổ còn trong dự án',
  OWN_CREW: 'Tổ trưởng hiệu lực của chính Tổ đó',
  ISSUE_HANDLER: 'Người xử lý hiện tại của vướng mắc (kể cả người nhận quyền theo SRS 3.6.2)',
  ISSUE_REPORTER: 'Người ghi nhận vướng mắc (kể cả người nhận quyền theo SRS 3.6.2)',
  REQUESTER: 'Người đã gửi yêu cầu (Tổ trưởng hiện tại của Tổ đã gửi)',
} as const;
export type Scope = keyof typeof SCOPES;

export interface CommandActor {
  role: Role;
  channels: Channel[];
  scope: Scope;
}

export interface CommandDef<S extends z.ZodTypeAny = z.ZodTypeAny> {
  title: string;
  fr: string[];
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  /** PUBLIC: không cần đăng nhập; ANY: mọi người đã đăng nhập */
  actors: CommandActor[] | 'PUBLIC' | 'ANY';
  input: S;
  dbActions: string[];
  events: EventCode[];
  /** Ghi được khi mất kết nối (FR-53; GD-07) – chỉ bốn loại */
  offline?: boolean;
  /** Ghi chú cài đặt quan trọng */
  notes?: string;
}

const W: Channel[] = ['WEB'];
const M: Channel[] = ['MOBILE'];
const WM: Channel[] = ['WEB', 'MOBILE'];
const ADMIN: CommandActor[] = [{ role: 'ADMIN', channels: W, scope: 'COMPANY' }];
const PM_W: CommandActor = { role: 'PROJECT_MANAGER', channels: W, scope: 'PROJECT' };
const PM_WM: CommandActor = { role: 'PROJECT_MANAGER', channels: WM, scope: 'PROJECT' };
const CO_W: CommandActor = { role: 'COORDINATOR', channels: W, scope: 'AREA' };
const CO_WM: CommandActor = { role: 'COORDINATOR', channels: WM, scope: 'AREA' };
const CO_M: CommandActor = { role: 'COORDINATOR', channels: M, scope: 'AREA' };
/** Ghi nhật ký, ghi vướng mắc không thuộc nhóm lập, giao, điều chỉnh, xác nhận của FR-04 (1) nên xét theo dự án */
const CO_WM_PROJECT: CommandActor = { role: 'COORDINATOR', channels: WM, scope: 'PROJECT' };
const QC_W: CommandActor = { role: 'QC', channels: W, scope: 'PROJECT' };
const QC_M: CommandActor = { role: 'QC', channels: M, scope: 'PROJECT' };
const TT: CommandActor = { role: 'CREW_LEADER', channels: M, scope: 'CREW_OF_TASK' };

const quantityNumber = positiveNumber.refine(
  (value) => Number(value.toFixed(2)) === value,
  'Khối lượng tối đa hai chữ số thập phân',
);
const taskUnit = z.preprocess(
  (value) => value === '' ? undefined : value,
  z.enum(TASK_UNITS).optional(),
);

function def<S extends z.ZodTypeAny>(d: CommandDef<S>): CommandDef<S> {
  return d;
}

const taskPlanFields = {
  name: text(200),
  description: optText(4000),
  plannedStartDate: isoDate,
  dueDate: isoDate,
  plannedQuantity: quantityNumber.optional(),
  unit: taskUnit,
  technicalRequirements: optText(4000),
  referenceDocuments: optText(4000),
};

const checklistItemInput = z.object({
  group: z.enum(CHECKLIST_GROUPS),
  content: text(2000),
  isMandatory: z.boolean(),
});
const inspectionPointInput = z.object({
  name: text(200),
  timing: z.enum(POINT_TIMINGS),
  criteria: z.array(z.object({ content: text(2000), methodTolerance: optText(2000) })).min(1, 'Mốc kiểm phải có ít nhất một tiêu chí'),
});

export const COMMANDS = {
  // =================================================================== QT01 Tài khoản, đăng nhập
  AUTH_LOGIN: def({
    title: 'Đăng nhập',
    fr: ['FR-01'],
    method: 'POST',
    path: '/auth/login',
    actors: 'PUBLIC',
    input: z.object({
      phone,
      password: z.string().min(1),
      channel: z.enum(CHANNELS),
      devicePlatform: z.enum(DEVICE_PLATFORMS).optional(),
      pushToken: z.string().max(255).optional(),
    }),
    dbActions: ['LOGIN'],
    events: [],
    notes: 'Sai kênh: Quản trị viên chỉ Web, người chỉ có vai trò Tổ trưởng chỉ Mobile (mẫu 4.3). 5 lần sai liên tiếp khóa đăng nhập 15 phút (NFR-12).',
  }),
  AUTH_LOGOUT: def({ title: 'Đăng xuất', fr: ['FR-01'], method: 'POST', path: '/auth/logout', actors: 'ANY', input: z.object({}), dbActions: ['LOGOUT'], events: [] }),
  AUTH_CHANGE_PASSWORD: def({
    title: 'Đổi mật khẩu',
    fr: ['FR-03'],
    method: 'POST',
    path: '/auth/change-password',
    actors: 'ANY',
    input: z
      .object({ currentPassword: z.string().min(1), newPassword, confirmPassword: z.string() })
      .refine((v) => v.newPassword === v.confirmPassword, { message: 'Hai lần nhập mật khẩu mới khác nhau', path: ['confirmPassword'] }),
    dbActions: ['CHANGE_PASSWORD'],
    events: [],
  }),
  AUTH_SET_PUSH_TOKEN: def({
    title: 'Cập nhật mã nhận thông báo đẩy',
    fr: ['FR-51'],
    method: 'POST',
    path: '/auth/push-token',
    actors: 'ANY',
    input: z.object({ devicePlatform: z.enum(DEVICE_PLATFORMS), pushToken: z.string().min(1).max(255).nullable() }),
    dbActions: ['SET_PUSH_TOKEN'],
    events: [],
    notes: 'Chỉ phiên Mobile; pushToken = null gỡ thiết bị khỏi danh sách nhận thông báo đẩy.',
  }),
  ACCOUNT_CREATE: def({
    title: 'Tạo tài khoản',
    fr: ['FR-02'],
    method: 'POST',
    path: '/accounts',
    actors: ADMIN,
    input: z.object({ fullName: text(100), phone, email: z.string().email().max(255).optional(), jobTitle: optText(100), isAdmin: z.boolean().default(false) }),
    dbActions: ['ACCOUNT_CREATE'],
    events: [],
    notes: 'Sinh mật khẩu tạm, must_change_password = true; trả mật khẩu tạm một lần trong phản hồi (MH-W01).',
  }),
  ACCOUNT_UPDATE: def({
    title: 'Sửa tài khoản',
    fr: ['FR-02'],
    method: 'PATCH',
    path: '/accounts/:accountId',
    actors: ADMIN,
    input: z.object({ accountId: id, fullName: text(100).optional(), phone: phone.optional(), email: z.string().email().max(255).nullable().optional(), jobTitle: optText(100), isAdmin: z.boolean().optional() }),
    dbActions: ['ACCOUNT_UPDATE'],
    events: [],
  }),
  ACCOUNT_LOCK: def({
    title: 'Khóa tài khoản',
    fr: ['FR-02'],
    method: 'POST',
    path: '/accounts/:accountId/lock',
    actors: ADMIN,
    input: z.object({ accountId: id, reason }),
    dbActions: ['ACCOUNT_LOCK'],
    events: ['ACCOUNT_LOCKED_WITH_HOLDINGS', 'ISSUE_TRANSFERRED'],
    notes: 'Trả danh sách việc đang giữ (Tổ trưởng hiệu lực, vai trò dự án, vướng mắc đang xử lý). Không tự gỡ phân công; chuyển người xử lý vướng mắc theo SRS 3.6.2.',
  }),
  ACCOUNT_UNLOCK: def({ title: 'Mở khóa tài khoản', fr: ['FR-02'], method: 'POST', path: '/accounts/:accountId/unlock', actors: ADMIN, input: z.object({ accountId: id }), dbActions: ['ACCOUNT_UNLOCK'], events: [] }),
  ACCOUNT_RESET_PASSWORD: def({
    title: 'Đặt lại mật khẩu',
    fr: ['FR-03'],
    method: 'POST',
    path: '/accounts/:accountId/reset-password',
    actors: ADMIN,
    input: z.object({ accountId: id }),
    dbActions: ['ACCOUNT_RESET_PASSWORD'],
    events: [],
    notes: 'Sinh mật khẩu tạm, buộc đổi ở lần đăng nhập sau (FR-03 (2)); gỡ mã push khỏi mọi phiên Mobile đang mở nhưng không kết thúc phiên.',
  }),

  // =================================================================== QT02 Tổ
  CREW_CREATE: def({
    title: 'Tạo Tổ',
    fr: ['FR-05'],
    method: 'POST',
    path: '/crews',
    actors: ADMIN,
    input: z.object({ code: text(20), name: text(100), tradeId: id, leaderAccountId: id, note: optText(255) }),
    dbActions: ['CREW_CREATE'],
    events: [],
    notes: 'Cùng giao dịch: thêm crew rồi dòng crew_member LEADER (valid_from = vn_today()).',
  }),
  CREW_UPDATE: def({ title: 'Sửa Tổ', fr: ['FR-05'], method: 'PATCH', path: '/crews/:crewId', actors: ADMIN, input: z.object({ crewId: id, name: text(100).optional(), tradeId: id.optional(), note: optText(255) }), dbActions: ['CREW_UPDATE'], events: [] }),
  CREW_DEACTIVATE: def({ title: 'Ngừng hoạt động Tổ', fr: ['FR-05'], method: 'POST', path: '/crews/:crewId/deactivate', actors: ADMIN, input: z.object({ crewId: id }), dbActions: ['CREW_DEACTIVATE'], events: [], notes: 'Bị chặn thì trả BLOCKED kèm crew_open_tasks().' }),
  CREW_REACTIVATE: def({ title: 'Kích hoạt lại Tổ', fr: ['FR-05'], method: 'POST', path: '/crews/:crewId/reactivate', actors: ADMIN, input: z.object({ crewId: id }), dbActions: ['CREW_REACTIVATE'], events: [] }),
  TRADE_CREATE: def({ title: 'Thêm nghề', fr: ['FR-05'], method: 'POST', path: '/trades', actors: ADMIN, input: z.object({ name: text(50) }), dbActions: ['TRADE_CREATE'], events: [] }),
  TRADE_UPDATE: def({ title: 'Sửa nghề', fr: ['FR-05'], method: 'PATCH', path: '/trades/:tradeId', actors: ADMIN, input: z.object({ tradeId: id, name: text(50) }), dbActions: ['TRADE_UPDATE'], events: [] }),
  TRADE_DELETE: def({ title: 'Xóa nghề', fr: ['FR-05'], method: 'DELETE', path: '/trades/:tradeId', actors: ADMIN, input: z.object({ tradeId: id }), dbActions: ['TRADE_DELETE'], events: [], notes: 'Chỉ xóa khi chưa có Tổ hoặc Loại công việc nào dùng nghề; nếu còn được dùng thì trả BLOCKED kèm số lượng từng loại.' }),
  CREW_CHANGE_LEADER: def({
    title: 'Đổi Tổ trưởng',
    fr: ['FR-07'],
    method: 'POST',
    path: '/crews/:crewId/change-leader',
    actors: ADMIN,
    input: z.object({ crewId: id, newLeaderAccountId: id, reason }),
    dbActions: ['CREW_CHANGE_LEADER'],
    events: ['CREW_LEADER_CHANGED', 'ISSUE_TRANSFERRED'],
    notes: 'Một giao dịch: đặt valid_to = vn_today() cho dòng LEADER cũ, thêm dòng LEADER mới. Chuyển quyền vướng mắc của Tổ trưởng cũ theo 3.6.2.',
  }),
  CREW_MEMBER_ADD: def({
    title: 'Thêm thành viên Tổ',
    fr: ['FR-06'],
    method: 'POST',
    path: '/crews/:crewId/members',
    actors: [{ role: 'CREW_LEADER', channels: M, scope: 'OWN_CREW' }, ...ADMIN],
    input: z.object({ crewId: id, fullName: text(100), note: optText(255) }),
    dbActions: ['CREW_MEMBER_ADD'],
    events: [],
  }),
  CREW_MEMBER_LEAVE: def({
    title: 'Nghỉ',
    fr: ['FR-06'],
    method: 'POST',
    path: '/crew-members/:crewMemberId/leave',
    actors: [{ role: 'CREW_LEADER', channels: M, scope: 'OWN_CREW' }, ...ADMIN],
    input: z.object({ crewMemberId: id }),
    dbActions: ['CREW_MEMBER_LEAVE'],
    events: [],
    notes: 'Chỉ dòng WORKER đang hiệu lực; đặt valid_to = vn_today().',
  }),
  CREW_MEMBER_RETURN: def({
    title: 'Quay lại',
    fr: ['FR-06'],
    method: 'POST',
    path: '/crew-members/:crewMemberId/return',
    actors: [{ role: 'CREW_LEADER', channels: M, scope: 'OWN_CREW' }, ...ADMIN],
    input: z.object({ crewMemberId: id }),
    dbActions: ['CREW_MEMBER_RETURN'],
    events: [],
      notes: 'Cập nhật lại đúng dòng WORKER đã nghỉ; valid_from = vn_today(), valid_to = NULL.',
  }),
  CREW_MEMBER_EDIT: def({
    title: 'Sửa dòng thành viên nhập sai',
    fr: ['FR-06'],
    method: 'PATCH',
    path: '/crew-members/:crewMemberId',
    actors: ADMIN,
      input: z.object({ crewMemberId: id, fullName: text(100).optional(), note: optText(255).nullable(), validFrom: isoDate.optional(), validTo: isoDate.nullable().optional() }),
    dbActions: ['CREW_MEMBER_EDIT'],
    events: [],
  }),

  // =================================================================== QT03 Dự án
  PROJECT_CREATE: def({
    title: 'Tạo dự án',
    fr: ['FR-09'],
    method: 'POST',
    path: '/projects',
    actors: ADMIN,
    input: z.object({ code: text(20), name: text(200), managerAccountId: id }),
    dbActions: ['PROJECT_CREATE'],
    events: [],
    notes: 'Một giao dịch: thêm project rồi project_member PROJECT_MANAGER (trigger 002 kiểm cuối giao dịch; bộ ngưỡng tự tạo).',
  }),
  PROJECT_UPDATE: def({
    title: 'Sửa thông tin dự án',
    fr: ['FR-09'],
    method: 'PATCH',
    path: '/projects/:projectId',
    actors: [PM_W],
    input: z.object({ projectId: id, name: text(200).optional(), location: optText(255), investor: optText(200), plannedStartDate: isoDate.nullable().optional(), plannedEndDate: isoDate.nullable().optional(), description: optText(4000) }),
    dbActions: ['PROJECT_UPDATE'],
    events: [],
  }),
  PROJECT_ACTIVATE: def({ title: 'Kích hoạt dự án', fr: ['FR-09'], method: 'POST', path: '/projects/:projectId/activate', actors: [PM_W], input: z.object({ projectId: id }), dbActions: ['PROJECT_ACTIVATE'], events: [] }),
  PROJECT_SUSPEND: def({ title: 'Tạm dừng dự án', fr: ['FR-09'], method: 'POST', path: '/projects/:projectId/suspend', actors: [PM_W], input: z.object({ projectId: id, reason }), dbActions: ['PROJECT_SUSPEND'], events: [] }),
  PROJECT_RESUME: def({ title: 'Tiếp tục dự án', fr: ['FR-09'], method: 'POST', path: '/projects/:projectId/resume', actors: [PM_W], input: z.object({ projectId: id }), dbActions: ['PROJECT_RESUME'], events: [] }),
  PROJECT_CLOSE: def({ title: 'Kết thúc dự án', fr: ['FR-09'], method: 'POST', path: '/projects/:projectId/close', actors: [PM_W], input: z.object({ projectId: id, reason }), dbActions: ['PROJECT_CLOSE'], events: [], notes: 'Bị chặn thì trả BLOCKED: danh sách Công việc mở và vướng mắc chưa đóng.' }),
  PROJECT_REOPEN: def({ title: 'Mở lại dự án', fr: ['FR-09'], method: 'POST', path: '/projects/:projectId/reopen', actors: [PM_W], input: z.object({ projectId: id, reason }), dbActions: ['PROJECT_REOPEN'], events: [] }),
  PROJECT_REPLACE_MANAGER: def({
    title: 'Chỉ định, thay Quản lý dự án',
    fr: ['FR-09', 'FR-11'],
    method: 'POST',
    path: '/projects/:projectId/replace-manager',
    actors: ADMIN,
    input: z.object({ projectId: id, newManagerAccountId: id, endMemberId: id.optional() }),
    dbActions: ['MEMBER_ADD', 'MEMBER_END'],
    events: ['ISSUE_TRANSFERRED'],
    notes: 'Thêm vai trò PROJECT_MANAGER mới trước, rồi kết thúc dòng endMemberId (nếu có) trong cùng giao dịch.',
  }),
  SECTION_CREATE: def({ title: 'Thêm hạng mục', fr: ['FR-10'], method: 'POST', path: '/projects/:projectId/sections', actors: [PM_W], input: z.object({ projectId: id, code: text(20), name: text(200) }), dbActions: ['SECTION_CREATE'], events: [] }),
  SECTION_UPDATE: def({ title: 'Sửa hạng mục', fr: ['FR-10'], method: 'PATCH', path: '/sections/:sectionId', actors: [PM_W], input: z.object({ sectionId: id, name: text(200) }), dbActions: ['SECTION_UPDATE'], events: [] }),
  SECTION_SET_ACTIVE: def({ title: 'Ngừng dùng, dùng lại hạng mục', fr: ['FR-10'], method: 'POST', path: '/sections/:sectionId/set-active', actors: [PM_W], input: z.object({ sectionId: id, active: z.boolean() }), dbActions: ['SECTION_SET_ACTIVE'], events: [] }),
  SECTION_DELETE: def({ title: 'Xóa hạng mục', fr: ['FR-10'], method: 'DELETE', path: '/sections/:sectionId', actors: [PM_W], input: z.object({ sectionId: id }), dbActions: ['SECTION_DELETE'], events: [], notes: 'Chỉ khi chưa có khu vực (GD-06; SRS FR-10 (4) chỉ đòi chưa có Công việc – Cần xác thực khi khảo sát thực tế).' }),
  AREA_CREATE: def({ title: 'Thêm khu vực', fr: ['FR-10'], method: 'POST', path: '/sections/:sectionId/areas', actors: [PM_W], input: z.object({ sectionId: id, code: text(20), name: text(200), locationDesc: optText(255) }), dbActions: ['AREA_CREATE'], events: [] }),
  AREA_UPDATE: def({ title: 'Sửa khu vực', fr: ['FR-10'], method: 'PATCH', path: '/areas/:areaId', actors: [PM_W], input: z.object({ areaId: id, name: text(200).optional(), locationDesc: optText(255) }), dbActions: ['AREA_UPDATE'], events: [] }),
  AREA_SET_ACTIVE: def({ title: 'Ngừng dùng, dùng lại khu vực', fr: ['FR-10'], method: 'POST', path: '/areas/:areaId/set-active', actors: [PM_W], input: z.object({ areaId: id, active: z.boolean() }), dbActions: ['AREA_SET_ACTIVE'], events: [] }),
  AREA_DELETE: def({ title: 'Xóa khu vực', fr: ['FR-10'], method: 'DELETE', path: '/areas/:areaId', actors: [PM_W], input: z.object({ areaId: id }), dbActions: ['AREA_DELETE'], events: [], notes: 'Chỉ khi chưa có Công việc và chưa từng có người phụ trách (GD-06, PH-27: dòng khu vực phụ trách không xóa được theo RL-19; SRS FR-10 (4) chỉ đòi chưa có Công việc – Cần xác thực khi khảo sát thực tế).' }),
  MEMBER_ADD: def({
    title: 'Thêm thành viên dự án',
    fr: ['FR-11'],
    method: 'POST',
    path: '/projects/:projectId/members',
    actors: [PM_W],
    input: z.object({ projectId: id, accountId: id, role: z.enum(PROJECT_ROLES), areaIds: ids.default([]) }),
    dbActions: ['MEMBER_ADD'],
    events: [],
    notes: 'areaIds chỉ dùng cho COORDINATOR. Quản lý dự án thêm được QLDA khác; thay QLDA duy nhất do Quản trị viên (PROJECT_REPLACE_MANAGER).',
  }),
  MEMBER_SET_AREAS: def({
    title: 'Gán khu vực phụ trách',
    fr: ['FR-11'],
    method: 'PUT',
    path: '/project-members/:memberId/areas',
    actors: [PM_W],
    input: z.object({ memberId: id, areaIds: ids }),
    dbActions: ['MEMBER_SET_AREAS'],
    events: ['ISSUE_TRANSFERRED'],
    notes: 'Thêm area_assignment mới, đặt valid_to cho dòng bỏ; trigger 002 chặn bỏ trống khu vực có việc mở.',
  }),
  MEMBER_END: def({
    title: 'Kết thúc vai trò',
    fr: ['FR-11'],
    method: 'POST',
    path: '/project-members/:memberId/end',
    actors: [PM_W],
    input: z.object({ memberId: id }),
    dbActions: ['MEMBER_END'],
    events: ['ISSUE_TRANSFERRED'],
    notes: 'Quản trị viên kết thúc vai trò Quản lý dự án qua PROJECT_REPLACE_MANAGER (FR-04 (3), FR-11).',
  }),
  PROJECT_CREW_ADD: def({ title: 'Chọn Tổ vào dự án', fr: ['FR-12'], method: 'POST', path: '/projects/:projectId/crews', actors: [PM_W], input: z.object({ projectId: id, crewId: id, joinedOn: isoDate.optional() }), dbActions: ['PROJECT_CREW_ADD'], events: [] }),
  PROJECT_CREW_REMOVE: def({
    title: 'Rút Tổ khỏi dự án',
    fr: ['FR-12'],
    method: 'POST',
    path: '/project-crews/:projectCrewId/remove',
    actors: [PM_W],
    input: z.object({ projectCrewId: id, reason, leftOn: isoDate.optional() }),
    dbActions: ['PROJECT_CREW_REMOVE'],
    events: ['ISSUE_TRANSFERRED'],
    notes: 'Bị chặn thì trả BLOCKED kèm project_crew_open_tasks().',
  }),
  THRESHOLD_UPDATE: def({
    title: 'Cấu hình ngưỡng',
    fr: ['FR-15'],
    method: 'PUT',
    path: '/projects/:projectId/thresholds',
    actors: [PM_W],
    input: z.object({
      projectId: id,
      acceptanceWaitHours: positiveInt,
      dueSoonDays: positiveInt,
      issueResolveHours: positiveInt,
      reviewWaitHours: positiveInt,
      inspectionWaitHours: positiveInt,
      consecutiveFailLimit: positiveInt,
      staleProgressDays: positiveInt,
    }),
    dbActions: ['THRESHOLD_UPDATE'],
    events: [],
  }),

  // =================================================================== QT04 Danh mục chất lượng
  WORK_TYPE_CREATE: def({ title: 'Tạo Loại công việc', fr: ['FR-13'], method: 'POST', path: '/projects/:projectId/work-types', actors: [QC_W], input: z.object({ projectId: id, code: text(20), name: text(200), tradeId: id.optional(), description: optText(4000) }), dbActions: ['WORK_TYPE_CREATE'], events: [] }),
  WORK_TYPE_UPDATE: def({ title: 'Sửa Loại công việc', fr: ['FR-13'], method: 'PATCH', path: '/work-types/:workTypeId', actors: [QC_W], input: z.object({ workTypeId: id, name: text(200).optional(), tradeId: id.nullable().optional(), description: optText(4000) }), dbActions: ['WORK_TYPE_UPDATE'], events: [] }),
  WORK_TYPE_COPY: def({
    title: 'Sao chép Loại công việc từ dự án khác',
    fr: ['FR-13'],
    method: 'POST',
    path: '/projects/:projectId/work-types/copy',
    actors: [QC_W],
    input: z.object({ projectId: id, sourceWorkTypeId: id }),
    dbActions: ['WORK_TYPE_COPY'],
    events: [],
    notes: 'Giữ nguyên mã; tạo bản Nháp từ phiên bản Hiệu lực của nguồn (sao chép checklist, mốc, tiêu chí).',
  }),
  WORK_TYPE_SET_ACTIVE: def({ title: 'Ngừng dùng, dùng lại Loại công việc', fr: ['FR-13'], method: 'POST', path: '/work-types/:workTypeId/set-active', actors: [QC_W], input: z.object({ workTypeId: id, active: z.boolean() }), dbActions: ['WORK_TYPE_SET_ACTIVE'], events: [] }),
  WORK_TYPE_DELETE: def({ title: 'Xóa Loại công việc', fr: ['FR-13'], method: 'DELETE', path: '/work-types/:workTypeId', actors: [QC_W], input: z.object({ workTypeId: id }), dbActions: ['WORK_TYPE_DELETE'], events: [], notes: 'Chỉ khi chưa có Công việc và chưa có phiên bản đã gửi (GD-06, PH-28: phiên bản đã ban hành là hồ sơ tự kiểm; SRS FR-13 (4) chỉ đòi chưa có Công việc – Cần xác thực khi khảo sát thực tế); xóa kèm bản Nháp.' }),
  CATALOG_DRAFT_CREATE: def({
    title: 'Soạn phiên bản mới',
    fr: ['FR-14'],
    method: 'POST',
    path: '/work-types/:workTypeId/versions',
    actors: [QC_W],
    input: z.object({ workTypeId: id, fromVersionId: id.optional() }),
    dbActions: ['CATALOG_DRAFT_CREATE'],
    events: [],
    notes: 'version_no = max + 1; sao chép nội dung từ fromVersionId nếu có.',
  }),
  CATALOG_DRAFT_SAVE: def({
    title: 'Lưu bản Nháp danh mục',
    fr: ['FR-14'],
    method: 'PUT',
    path: '/catalog-versions/:versionId',
    actors: [QC_W],
    input: z.object({
      versionId: id,
      changeNote: optText(4000),
      checklistItems: z.array(checklistItemInput),
      inspectionPoints: z.array(inspectionPointInput),
    }),
    dbActions: ['CATALOG_DRAFT_SAVE'],
    events: [],
    notes: 'Thay toàn bộ nội dung bản Nháp (xóa con rồi thêm lại theo thứ tự, sort_order theo vị trí).',
  }),
  CATALOG_DRAFT_DELETE: def({ title: 'Xóa bản Nháp', fr: ['FR-14'], method: 'DELETE', path: '/catalog-versions/:versionId', actors: [QC_W], input: z.object({ versionId: id }), dbActions: ['CATALOG_DRAFT_DELETE'], events: [] }),
  CATALOG_SUBMIT: def({ title: 'Gửi đề xuất', fr: ['FR-14'], method: 'POST', path: '/catalog-versions/:versionId/submit', actors: [QC_W], input: z.object({ versionId: id }), dbActions: ['CATALOG_SUBMIT'], events: ['CATALOG_SUBMITTED'] }),
  CATALOG_ISSUE: def({ title: 'Ban hành', fr: ['FR-14'], method: 'POST', path: '/catalog-versions/:versionId/issue', actors: [PM_W], input: z.object({ versionId: id }), dbActions: ['CATALOG_ISSUE'], events: ['CATALOG_ISSUED'] }),
  CATALOG_RETURN: def({ title: 'Trả về', fr: ['FR-14'], method: 'POST', path: '/catalog-versions/:versionId/return', actors: [PM_W], input: z.object({ versionId: id, reason }), dbActions: ['CATALOG_RETURN'], events: ['CATALOG_RETURNED'] }),

  // =================================================================== QT05 Lập và giao Công việc
  TASK_CREATE: def({
    title: 'Lập Công việc',
    fr: ['FR-16', 'FR-17'],
    method: 'POST',
    path: '/projects/:projectId/tasks',
    actors: [CO_W],
    input: z
      .object({ projectId: id, areaId: id, workTypeId: id, ...taskPlanFields, predecessorIds: ids.default([]) })
      .refine((v) => v.dueDate >= v.plannedStartDate, { message: 'Hạn không được trước ngày bắt đầu', path: ['dueDate'] })
      .refine((v) => v.plannedQuantity === undefined || v.unit !== undefined, {
        message: 'Chọn đơn vị khi đã nhập khối lượng dự kiến',
        path: ['unit'],
      })
      .refine((v) => v.plannedQuantity !== undefined || v.unit === undefined, {
        message: 'Chỉ chọn đơn vị khi có khối lượng dự kiến',
        path: ['unit'],
      }),
    dbActions: ['CREATE', 'ADD_PREDECESSOR'],
    events: [],
    notes: 'Không gửi code (GD-15). Khối lượng tùy chọn; nếu có, lớn hơn 0, tối đa hai chữ số thập phân và phải chọn đơn vị trong TASK_UNITS. catalog_version_id = phiên bản EFFECTIVE của Loại công việc tại thời điểm lập.',
  }),
  TASK_UPDATE_DRAFT: def({
    title: 'Sửa Công việc chưa từng giao',
    fr: ['FR-16'],
    method: 'PATCH',
    path: '/tasks/:taskId',
    actors: [CO_W],
    input: z.object({ taskId: id, areaId: id.optional(), workTypeId: id.optional(), ...taskPlanFields }).partial().required({ taskId: true }),
    dbActions: ['TASK_UPDATE_DRAFT'],
    events: [],
    notes: 'Chỉ khi chưa có crew_assignment nào. Khối lượng và đơn vị phải cùng có hoặc cùng trống. Đổi Loại công việc thì gắn lại phiên bản EFFECTIVE.',
  }),
  TASK_DELETE: def({ title: 'Xóa Công việc chưa từng giao', fr: ['FR-16'], method: 'DELETE', path: '/tasks/:taskId', actors: [CO_W], input: z.object({ taskId: id }), dbActions: ['DELETE_TASK'], events: [] }),
  TASK_CLONE: def({
    title: 'Nhân bản Công việc',
    fr: ['FR-16'],
    method: 'POST',
    path: '/tasks/:taskId/clone',
    actors: [CO_W],
    input: z.object({ taskId: id, areaIds: ids.min(1) }),
    dbActions: ['CREATE'],
    events: [],
    notes: 'Mỗi khu vực đích phải thuộc khu vực phụ trách; không sao chép Tổ, việc tiền nhiệm, trạng thái.',
  }),
  TASK_SET_PREDECESSORS: def({
    title: 'Khai báo việc tiền nhiệm',
    fr: ['FR-17'],
    method: 'PUT',
    path: '/tasks/:taskId/predecessors',
    actors: [CO_W],
    input: z.object({ taskId: id, predecessorIds: ids }),
    dbActions: ['ADD_PREDECESSOR', 'REMOVE_PREDECESSOR'],
    events: [],
    notes: 'So danh sách hiện có, xóa dòng bỏ rồi thêm dòng mới; vòng chờ nhau do trigger chặn (FR-17).',
  }),
  TASK_ASSIGN: def({
    title: 'Giao Tổ',
    fr: ['FR-18'],
    method: 'POST',
    path: '/tasks/assign',
    actors: [CO_W],
    input: z.object({ taskIds: ids.min(1), crewId: id }),
    dbActions: ['ASSIGN'],
    events: ['TASK_ASSIGNED'],
    notes: 'Mỗi Công việc: thêm crew_assignment rồi đổi trạng thái AWAITING_ACCEPTANCE. Một Công việc lỗi thì hủy cả lần giao.',
  }),

  // =================================================================== QT06, QT07 Tiếp nhận, đổi Tổ
  TASK_ACCEPT: def({
    title: 'Tiếp nhận',
    fr: ['FR-19'],
    method: 'POST',
    path: '/tasks/:taskId/accept',
    actors: [TT],
    input: z.object({ taskId: id }),
    dbActions: ['ACCEPT'],
    events: ['TASK_ACCEPTED'],
  }),
  REVIEW_REQUEST_CREATE: def({
    title: 'Yêu cầu xem xét',
    fr: ['FR-20'],
    method: 'POST',
    path: '/tasks/:taskId/review-requests',
    actors: [TT],
    input: z.object({ taskId: id, reasonCode: z.enum(REVIEW_REASONS), proposal: z.enum(REVIEW_PROPOSALS).optional(), note: optText(2000) }),
    dbActions: ['REVIEW_REQUEST_CREATE'],
    events: ['REVIEW_REQUESTED'],
  }),
  REVIEW_REQUEST_WITHDRAW: def({
    title: 'Rút yêu cầu xem xét',
    fr: ['FR-20'],
    method: 'POST',
    path: '/review-requests/:reviewRequestId/withdraw',
    actors: [{ role: 'CREW_LEADER', channels: M, scope: 'REQUESTER' }],
    input: z.object({ reviewRequestId: id }),
    dbActions: ['REVIEW_REQUEST_WITHDRAW'],
    events: [],
    notes: 'withdraw_reason = MESSAGES.LEADER_WITHDRAW_REASON (GD-05).',
  }),
  REVIEW_REQUEST_DECIDE: def({
    title: 'Xét yêu cầu xem xét',
    fr: ['FR-21', 'FR-34', 'FR-18'],
    method: 'POST',
    path: '/review-requests/:reviewRequestId/decide',
    actors: [CO_WM],
    input: z
      .object({
        reviewRequestId: id,
        decision: z.enum(REVIEW_DECISIONS),
        response: longText,
        plannedStartDate: isoDate.optional(),
        dueDate: isoDate.optional(),
        newCrewId: id.optional(),
      })
      .refine((v) => v.decision !== 'RESCHEDULE' || (v.plannedStartDate && v.dueDate), { message: 'Đổi lịch cần ngày bắt đầu và hạn mới', path: ['dueDate'] }),
    dbActions: ['REVIEW_REQUEST_DECIDE', 'TASK_CHANGE_PLAN', 'REVOKE', 'ASSIGN'],
    events: ['REVIEW_DECIDED', 'TASK_PLAN_CHANGED', 'TASK_REVOKED', 'TASK_ASSIGNED'],
    notes: 'Trên Mobile chỉ nhận decision KEEP (bảng 4.1). REVOKE dùng chung hàm thu hồi với TASK_REVOKE.',
  }),
  TASK_REVOKE: def({
    title: 'Thu hồi',
    fr: ['FR-21', 'FR-18'],
    method: 'POST',
    path: '/tasks/:taskId/revoke',
    actors: [CO_W],
    input: z.object({ taskId: id, reason, newCrewId: id.optional() }),
    dbActions: ['REVOKE', 'ASSIGN'],
    events: ['TASK_REVOKED', 'TASK_ASSIGNED', 'ISSUE_ESCALATED', 'ISSUE_TRANSFERRED'],
    notes: 'Các bước FR-21 (4) theo docs/02 mục 5.3.',
  }),

  // =================================================================== QT08 Điều kiện bắt đầu
  CHECKLIST_SAVE: def({
    title: 'Rà điều kiện (lưu kết quả checklist)',
    fr: ['FR-22'],
    method: 'PUT',
    path: '/tasks/:taskId/checklist',
    actors: [TT],
    input: z.object({
      taskId: id,
      items: z.array(z.object({ checklistItemId: id, result: z.enum(CHECKLIST_RESULTS), note: optText(255) })).min(1),
    }),
    dbActions: ['CHECKLIST'],
    events: [],
    notes: 'Upsert theo (task_id, checklist_item_id); không đụng waived_by_exception_id.',
  }),
  INSPECTION_REQUEST_BEFORE: def({
    title: 'Yêu cầu kiểm mốc',
    fr: ['FR-23'],
    method: 'POST',
    path: '/tasks/:taskId/inspection-requests',
    actors: [TT],
    input: z.object({ taskId: id, inspectionPointId: id, note: optText(255) }),
    dbActions: ['INSPECTION_REQUEST'],
    events: ['INSPECTION_REQUESTED'],
  }),
  INSPECTION_REQUEST_WITHDRAW: def({
    title: 'Rút yêu cầu kiểm',
    fr: ['FR-23'],
    method: 'POST',
    path: '/inspection-requests/:requestId/withdraw',
    actors: [TT],
    input: z.object({ requestId: id }),
    dbActions: ['INSPECTION_REQUEST_WITHDRAW'],
    events: [],
    notes: 'Chỉ yêu cầu BEFORE đang WAITING; withdraw_reason = "Tổ trưởng rút".',
  }),
  EXCEPTION_REQUEST: def({
    title: 'Xin ngoại lệ',
    fr: ['FR-24'],
    method: 'POST',
    path: '/tasks/:taskId/exceptions',
    actors: [TT, CO_M],
    input: z
      .object({ taskId: id, checklistItemIds: ids.default([]), predecessorTaskIds: ids.default([]), reason: longText, risk: longText, mitigation: longText })
      .refine((v) => v.checklistItemIds.length + v.predecessorTaskIds.length > 0, { message: 'Chọn ít nhất một điều kiện xin miễn', path: ['checklistItemIds'] }),
    dbActions: ['EXCEPTION_REQUEST'],
    events: ['EXCEPTION_REQUESTED'],
  }),
  EXCEPTION_DECIDE: def({
    title: 'Duyệt, Không duyệt ngoại lệ',
    fr: ['FR-24'],
    method: 'POST',
    path: '/exceptions/:exceptionId/decide',
    actors: [PM_WM],
    input: z
      .object({ exceptionId: id, approve: z.boolean(), note: optText(4000) })
      .refine((v) => v.approve || !!v.note, { message: 'Không duyệt phải ghi ý kiến', path: ['note'] }),
    dbActions: ['APPROVE_EXCEPTION'],
    events: ['EXCEPTION_DECIDED'],
    notes: 'Duyệt: ghi waived_by_exception_id cho các mục checklist (thêm dòng NOT_PASS nếu chưa có).',
  }),
  EXCEPTION_WITHDRAW: def({
    title: 'Rút yêu cầu ngoại lệ',
    fr: ['FR-24'],
    method: 'POST',
    path: '/exceptions/:exceptionId/withdraw',
    actors: [{ role: 'CREW_LEADER', channels: M, scope: 'REQUESTER' }],
    input: z.object({ exceptionId: id, reason }),
    dbActions: ['EXCEPTION_WITHDRAW'],
    events: [],
    notes: 'Chỉ Tổ trưởng của phân công hiện tại được rút ngoại lệ đang Chờ duyệt; ghi lý do vào close_reason.',
  }),
  TASK_START: def({ title: 'Bắt đầu', fr: ['FR-25'], method: 'POST', path: '/tasks/:taskId/start', actors: [TT], input: z.object({ taskId: id }), dbActions: ['START'], events: ['TASK_STARTED'], notes: 'Lỗi FR-25 trả BLOCKED với start_blockers().' }),

  // =================================================================== QT09 Thực hiện
  PROGRESS_UPDATE: def({
    title: 'Cập nhật tiến độ',
    fr: ['FR-26', 'FR-27', 'FR-53'],
    method: 'POST',
    path: '/tasks/:taskId/progress',
    actors: [TT],
    input: z
      .object({
        taskId: id,
        step: z.enum(PROGRESS_STEPS),
        quantityToday: quantityNumber.optional(),
        logContent: optText(2000),
        workerCount: positiveInt.optional(),
        ...offlineMeta,
      })
      .refine((v) => v.workerCount === undefined || !!v.logContent, { message: 'Nhập "Hôm nay làm gì" trước số người', path: ['workerCount'] }),
    dbActions: ['PROGRESS'],
    events: ['SYNC_NOT_APPLIED'],
    offline: true,
    notes: 'Một progress_update và, nếu có chữ, một daily_log nối progress_update_id; khối lượng tùy chọn, lớn hơn 0, tối đa hai chữ số thập phân; log_date = ngày của deviceTime theo giờ VN.',
  }),
  DAILY_LOG_CREATE: def({
    title: 'Ghi nhật ký, ghi đính chính',
    fr: ['FR-27'],
    method: 'POST',
    path: '/tasks/:taskId/daily-logs',
    actors: [TT, CO_WM_PROJECT],
    input: z.object({ taskId: id, logDate: isoDate.optional(), content: longText, workerCount: positiveInt.optional(), correctsLogId: id.optional() }),
    dbActions: ['DAILY_LOG'],
    events: [],
    notes: 'Cần kết nối (GD-07). logDate mặc định vn_today().',
  }),
  TASK_REPORT_DONE: def({
    title: 'Báo Thi công xong',
    fr: ['FR-28', 'FR-53'],
    method: 'POST',
    path: '/tasks/:taskId/report-done',
    actors: [TT],
    input: z.object({ taskId: id, note: optText(255), ...offlineMeta }),
    dbActions: ['REPORT_DONE'],
    events: ['INSPECTION_REQUESTED', 'SYNC_NOT_APPLIED'],
    offline: true,
    notes: 'Đổi trạng thái rồi thêm inspection_request AFTER cho mỗi mốc sau thi công chưa Đạt.',
  }),
  TASK_WITHDRAW_DONE: def({
    title: 'Rút lại Thi công xong',
    fr: ['FR-28'],
    method: 'POST',
    path: '/tasks/:taskId/withdraw-done',
    actors: [TT],
    input: z.object({ taskId: id }),
    dbActions: ['WITHDRAW_DONE'],
    events: ['CONSTRUCTION_DONE_WITHDRAWN'],
    notes: 'Về from_status của lần báo gần nhất; rút các yêu cầu AFTER/REINSPECT đang chờ.',
  }),
  TASK_REPORT_FIXED: def({
    title: 'Đã khắc phục',
    fr: ['FR-39', 'FR-53'],
    method: 'POST',
    path: '/tasks/:taskId/report-fixed',
    actors: [TT],
    input: z.object({ taskId: id, note: optText(255), ...offlineMeta }),
    dbActions: ['REPORT_FIXED'],
    events: ['INSPECTION_REQUESTED', 'SYNC_NOT_APPLIED'],
    offline: true,
    notes: 'Đổi trạng thái rồi thêm inspection_request REINSPECT cho mốc có kết quả mới nhất Không đạt; ghi chú lưu ở task_status_history.reason.',
  }),

  // =================================================================== QT10 Vướng mắc
  ISSUE_CREATE: def({
    title: 'Ghi vướng mắc',
    fr: ['FR-29', 'FR-53'],
    method: 'POST',
    path: '/tasks/:taskId/issues',
    actors: [TT, QC_M, CO_WM_PROJECT],
    input: z.object({
      taskId: id,
      category: z.enum(ISSUE_CATEGORIES),
      level: z.enum(ISSUE_LEVELS).optional(),
      content: longText,
      isBlocking: z.boolean(),
      checklistItemId: id.optional(),
      inspectionId: id.optional(),
      clientUuid: uuid.optional(),
      deviceTime: isoDateTime.optional(),
    }),
    dbActions: ['ISSUE_CREATE'],
    events: ['ISSUE_NEW', 'SYNC_NOT_APPLIED'],
    offline: true,
    notes: 'level bỏ trống thì chọn sẵn theo FR-29 (1); người xử lý theo docs/02 mục 5.6. Ghi khi mất kết nối chỉ cho Tổ trưởng, QC.',
  }),
  ISSUE_ACCEPT: def({
    title: 'Nhận xử lý',
    fr: ['FR-30'],
    method: 'POST',
    path: '/issues/:issueId/accept',
    actors: [
      { role: 'CREW_LEADER', channels: M, scope: 'ISSUE_HANDLER' },
      { role: 'COORDINATOR', channels: WM, scope: 'ISSUE_HANDLER' },
      { role: 'PROJECT_MANAGER', channels: WM, scope: 'ISSUE_HANDLER' },
    ],
    input: z.object({ issueId: id }),
    dbActions: ['ISSUE_ACCEPT'],
    events: ['ISSUE_ACCEPTED'],
  }),
  ISSUE_ESCALATE: def({
    title: 'Chuyển cấp',
    fr: ['FR-30'],
    method: 'POST',
    path: '/issues/:issueId/escalate',
    actors: [
      { role: 'CREW_LEADER', channels: M, scope: 'ISSUE_HANDLER' },
      { role: 'COORDINATOR', channels: WM, scope: 'ISSUE_HANDLER' },
      { role: 'PROJECT_MANAGER', channels: WM, scope: 'ISSUE_HANDLER' },
    ],
    input: z.object({ issueId: id, level: z.enum(ISSUE_LEVELS), reason }),
    dbActions: ['ISSUE_ESCALATE'],
    events: ['ISSUE_ESCALATED'],
    notes: 'Lên hoặc xuống cấp; trạng thái giữ nguyên; người xử lý đổi theo cấp mới.',
  }),
  ISSUE_RESOLVE: def({
    title: 'Ghi cách giải quyết',
    fr: ['FR-31'],
    method: 'POST',
    path: '/issues/:issueId/resolve',
    actors: [
      { role: 'CREW_LEADER', channels: M, scope: 'ISSUE_HANDLER' },
      { role: 'COORDINATOR', channels: WM, scope: 'ISSUE_HANDLER' },
      { role: 'PROJECT_MANAGER', channels: WM, scope: 'ISSUE_HANDLER' },
    ],
    input: z.object({ issueId: id, resolution: longText }),
    dbActions: ['ISSUE_RESOLVE', 'ISSUE_CLOSE'],
    events: ['ISSUE_RESOLVED', 'BLOCKING_ISSUE_CLOSED'],
    notes: 'Người xử lý cũng là người ghi nhận thì chuyển luôn Đã đóng trong cùng giao dịch.',
  }),
  ISSUE_CONFIRM_CLOSE: def({
    title: 'Xác nhận đóng',
    fr: ['FR-31'],
    method: 'POST',
    path: '/issues/:issueId/close',
    actors: [
      { role: 'CREW_LEADER', channels: M, scope: 'ISSUE_REPORTER' },
      { role: 'QC', channels: M, scope: 'ISSUE_REPORTER' },
      { role: 'COORDINATOR', channels: WM, scope: 'ISSUE_REPORTER' },
      { role: 'PROJECT_MANAGER', channels: WM, scope: 'ISSUE_REPORTER' },
    ],
    input: z.object({ issueId: id }),
    dbActions: ['ISSUE_CLOSE'],
    events: ['BLOCKING_ISSUE_CLOSED'],
  }),
  ISSUE_REJECT_RESOLUTION: def({
    title: 'Chưa đồng ý',
    fr: ['FR-31'],
    method: 'POST',
    path: '/issues/:issueId/reject',
    actors: [
      { role: 'CREW_LEADER', channels: M, scope: 'ISSUE_REPORTER' },
      { role: 'QC', channels: M, scope: 'ISSUE_REPORTER' },
      { role: 'COORDINATOR', channels: WM, scope: 'ISSUE_REPORTER' },
      { role: 'PROJECT_MANAGER', channels: WM, scope: 'ISSUE_REPORTER' },
    ],
    input: z.object({ issueId: id, reason }),
    dbActions: ['ISSUE_REJECT'],
    events: ['ISSUE_REJECTED'],
  }),
  ISSUE_MARK_EXTERNAL: def({
    title: 'Đánh dấu nguyên nhân ngoài Tổ',
    fr: ['FR-31', 'FR-29'],
    method: 'POST',
    path: '/issues/:issueId/external-cause',
    actors: [CO_WM, PM_WM],
    input: z.object({ issueId: id, external: z.boolean() }),
    dbActions: ['ISSUE_MARK_EXTERNAL'],
    events: [],
    notes: 'Chỉ vướng mắc gắn lần kiểm (ck_issue_external_insp). Tổ trưởng không đánh dấu được (RL-18).',
  }),

  // =================================================================== QT11 Theo dõi, điều chỉnh
  TASK_CHANGE_PLAN: def({
    title: 'Đổi lịch, hạn, nội dung',
    fr: ['FR-34'],
    method: 'POST',
    path: '/tasks/:taskId/change-plan',
    actors: [CO_W],
    input: z.object({ taskId: id, ...taskPlanFields, reason }).partial().required({ taskId: true, reason: true }),
    dbActions: ['TASK_CHANGE_PLAN'],
    events: ['TASK_PLAN_CHANGED'],
    notes: 'Khối lượng và đơn vị phải cùng có hoặc cùng trống; sau khi có progress_update thì không được đổi đơn vị.',
  }),
  TASK_SUSPEND: def({
    title: 'Tạm dừng',
    fr: ['FR-35'],
    method: 'POST',
    path: '/tasks/:taskId/suspend',
    actors: [CO_WM],
    input: z.object({ taskId: id, reason }),
    dbActions: ['SUSPEND'],
    events: ['TASK_SUSPENDED'],
    notes: 'Yêu cầu kiểm WAITING → ON_HOLD.',
  }),
  TASK_RESUME: def({
    title: 'Tiếp tục',
    fr: ['FR-35'],
    method: 'POST',
    path: '/tasks/:taskId/resume',
    actors: [CO_WM],
    input: z.object({ taskId: id }),
    dbActions: ['RESUME', 'INSPECT_PASS', 'INSPECT_FAIL'],
    events: ['TASK_RESUMED', 'INSPECTION_RECORDED', 'TASK_PASSED', 'CONSECUTIVE_FAIL'],
    notes: 'ON_HOLD → WAITING; áp dụng lần kiểm HELD theo thứ tự ghi (docs/02 mục 5.9).',
  }),
  TASK_CANCEL: def({
    title: 'Hủy Công việc',
    fr: ['FR-36'],
    method: 'POST',
    path: '/tasks/:taskId/cancel',
    actors: [PM_W],
    input: z.object({ taskId: id, reason }),
    dbActions: ['CANCEL'],
    events: ['TASK_CANCELLED'],
    notes: 'Rút yêu cầu kiểm, yêu cầu xem xét, ngoại lệ đang chờ; trả danh sách Công việc phụ thuộc.',
  }),

  // =================================================================== QT12, QT13 Kiểm tra
  PHOTO_UPLOAD: def({
    title: 'Tải ảnh kiểm',
    fr: ['FR-38', 'FR-53'],
    method: 'POST',
    path: '/photos',
    actors: [QC_M],
    input: z.object({ clientUuid: uuid }),
    dbActions: [],
    events: [],
    offline: true,
    notes: 'multipart/form-data: file (jpeg/png/webp ≤ 1 MB, NFR-04) + clientUuid. Trả fileKey, sha256, sizeBytes, mimeType. Gửi lại cùng clientUuid trả lại cùng kết quả.',
  }),
  INSPECTION_RECORD: def({
    title: 'Ghi kết quả',
    fr: ['FR-38', 'FR-39', 'FR-40', 'FR-53'],
    method: 'POST',
    path: '/inspection-requests/:requestId/inspections',
    actors: [QC_M],
    input: z.object({
      requestId: id,
      conclusion: z.enum(CONCLUSIONS),
      remark: optText(4000),
      criteria: z
        .array(z.object({ criterionId: id, result: z.enum(CONCLUSIONS), defectDescription: optText(2000) }))
        .min(1)
        .refine((rows) => rows.every((r) => r.result === 'PASS' || !!r.defectDescription), { message: 'Tiêu chí Không đạt phải có mô tả lỗi' }),
      photos: z.array(z.object({ fileKey: z.string().min(1), criterionId: id.optional(), takenAt: isoDateTime, clientUuid: uuid })).default([]),
      ...offlineMeta,
    }),
    dbActions: ['INSPECTION_RECORD', 'INSPECT_PASS', 'INSPECT_FAIL'],
    events: ['INSPECTION_RECORDED', 'TASK_PASSED', 'CONSECUTIVE_FAIL', 'SYNC_NOT_APPLIED'],
    offline: true,
    notes: 'deviceTime = recorded_at. Cách áp dụng APPLIED/HELD/NOT_APPLIED theo docs/02 mục 5.8.',
  }),

  // =================================================================== QT14 Báo cáo cấp tổ, Hoàn tất
  CREW_REPORT_SUBMIT: def({
    title: 'Gửi báo cáo cấp tổ',
    fr: ['FR-41'],
    method: 'POST',
    path: '/tasks/:taskId/crew-reports',
    actors: [TT, CO_WM],
    input: z
      .object({ taskId: id, summary: longText, hasBacklog: z.boolean(), backlogNote: optText(4000), proxyReason: optText(255) })
      .refine((v) => !v.hasBacklog || !!v.backlogNote, { message: 'Ghi nội dung tồn đọng', path: ['backlogNote'] }),
    dbActions: ['SUBMIT_REPORT'],
    events: ['CREW_REPORT_SUBMITTED'],
    notes: 'Điều phối viên chỉ gửi thay khi Công việc được mở lại mà Tổ cũ không còn; bắt buộc proxyReason, is_proxy = true.',
  }),
  TASK_REQUEST_REVISION: def({ title: 'Yêu cầu xem lại', fr: ['FR-42'], method: 'POST', path: '/tasks/:taskId/request-revision', actors: [CO_WM], input: z.object({ taskId: id, reason }), dbActions: ['REQUEST_REVISION'], events: ['REVISION_REQUESTED'], notes: 'Ghi revision_reason, reviewed_by, reviewed_at vào báo cáo gần nhất.' }),
  TASK_CONFIRM_COMPLETE: def({
    title: 'Xác nhận Hoàn tất',
    fr: ['FR-42'],
    method: 'POST',
    path: '/tasks/:taskId/confirm-complete',
    actors: [CO_WM],
    input: z.object({ taskId: id }),
    dbActions: ['CONFIRM_COMPLETE'],
    events: ['TASK_COMPLETED', 'PREDECESSORS_READY'],
    notes: 'Lỗi RL-17 trả BLOCKED với complete_blockers(). Ghi reviewed_by vào báo cáo gần nhất.',
  }),
  INSPECTION_REQUEST_SUPPLEMENTARY: def({
    title: 'Yêu cầu kiểm bổ sung',
    fr: ['FR-42'],
    method: 'POST',
    path: '/tasks/:taskId/supplementary-inspections',
    actors: [CO_WM],
    input: z.object({ taskId: id, inspectionPointId: id, note: optText(255) }),
    dbActions: ['INSPECTION_REQUEST_SUPPLEMENTARY'],
    events: ['INSPECTION_REQUESTED'],
  }),
  TASK_REOPEN: def({
    title: 'Mở lại Công việc',
    fr: ['FR-43'],
    method: 'POST',
    path: '/tasks/:taskId/reopen',
    actors: [PM_W],
    input: z.object({ taskId: id, reasonType: z.enum(REOPEN_REASON_TYPES), description: longText }),
      dbActions: ['REOPEN', 'INSPECTION_REQUEST'],
    events: ['TASK_REOPENED', 'INSPECTION_REQUESTED'],
    notes: 'reason = "<nhãn loại>: <mô tả>". Sau khi đổi trạng thái: REINSPECT cho mọi mốc sau thi công.',
  }),

  // =================================================================== Dịch vụ dùng chung
  NOTIFICATION_MARK_READ: def({
    title: 'Đánh dấu đã đọc',
    fr: ['FR-51'],
    method: 'POST',
    path: '/notifications/:notificationId/read',
    actors: 'ANY',
    input: z.object({ notificationId: id }),
    dbActions: [],
    events: [],
    notes: 'Chỉ thông báo của chính người dùng.',
  }),
  NOTIFICATION_MARK_ALL_READ: def({
    title: 'Đánh dấu tất cả đã đọc',
    fr: ['FR-51'],
    method: 'POST',
    path: '/notifications/read-all',
    actors: 'ANY',
    input: z.object({ projectId: id.optional() }).strict(),
    dbActions: [],
    events: [],
    notes: 'Đánh dấu thông báo chưa đọc của tài khoản hiện tại trong dự án được chọn, hoặc mọi dự án nếu không chọn dự án; bao gồm các trang chưa mở.',
  }),
} as const;

export type CommandCode = keyof typeof COMMANDS;
export type CommandInput<C extends CommandCode> = z.input<(typeof COMMANDS)[C]['input']>;
export type CommandParsed<C extends CommandCode> = z.output<(typeof COMMANDS)[C]['input']>;

/** Bốn loại thao tác ghi được khi mất kết nối (+ tải ảnh đi kèm lần kiểm) */
export const OFFLINE_COMMANDS = (Object.keys(COMMANDS) as CommandCode[]).filter((c) => COMMANDS[c].offline === true);
