/**
 * 48 màn hình của Đặc tả giao diện mục 5, với đường dẫn trong ứng dụng Expo Router và các lệnh, truy vấn được dùng.
 * Không tạo màn hình ngoài danh sách này (Đặc tả giao diện mục 1). Trạng thái phụ (hộp xác nhận, hộp từ chối,
 * danh sách trống, mất kết nối) là thành phần trong màn hình, không phải đường dẫn riêng.
 */
import type { Channel, Role } from './enums';
import type { CommandCode } from './commands';
import type { QueryCode } from './queries';

export interface ScreenDef {
  code: string;
  name: string;
  channels: Channel[];
  roles: Role[];
  fr: string[];
  /** Đường dẫn Expo Router (thư mục apps/app/app). [x] là tham số. */
  route: string;
  queries: QueryCode[];
  commands: CommandCode[];
}

const s = (d: ScreenDef) => d;
const STAFF: Role[] = ['PROJECT_MANAGER', 'COORDINATOR', 'QC'];
const ALL: Role[] = ['ADMIN', 'PROJECT_MANAGER', 'COORDINATOR', 'QC', 'CREW_LEADER'];

export const SCREENS = [
  // ---------------------------------------------------------------- dùng chung
  s({ code: 'MH-C01', name: 'Đăng nhập', channels: ['WEB', 'MOBILE'], roles: ALL, fr: ['FR-01'], route: '/login', queries: [], commands: ['AUTH_LOGIN'] }),
  s({ code: 'MH-C02', name: 'Tài khoản của tôi', channels: ['WEB', 'MOBILE'], roles: ALL, fr: ['FR-01', 'FR-03'], route: '/account', queries: ['ME'], commands: ['AUTH_CHANGE_PASSWORD', 'AUTH_LOGOUT', 'AUTH_LOGIN'] }),
  s({ code: 'MH-C03', name: 'Thông báo', channels: ['WEB', 'MOBILE'], roles: ALL, fr: ['FR-51', 'FR-32', 'FR-40'], route: '/notifications', queries: ['NOTIFICATIONS'], commands: ['NOTIFICATION_MARK_READ', 'NOTIFICATION_MARK_ALL_READ'] }),

  // ---------------------------------------------------------------- Web
  s({ code: 'MH-W01', name: 'Tài khoản', channels: ['WEB'], roles: ['ADMIN'], fr: ['FR-02', 'FR-03'], route: '/web/accounts', queries: ['ACCOUNTS', 'ACCOUNT_HOLDINGS', 'PROJECTS'], commands: ['ACCOUNT_CREATE', 'ACCOUNT_UPDATE', 'ACCOUNT_LOCK', 'ACCOUNT_UNLOCK', 'ACCOUNT_RESET_PASSWORD'] }),
  s({ code: 'MH-W02', name: 'Tổ', channels: ['WEB'], roles: ['ADMIN', 'PROJECT_MANAGER', 'COORDINATOR'], fr: ['FR-05', 'FR-08'], route: '/web/crews', queries: ['CREWS', 'TRADES', 'ACCOUNT_OPTIONS'], commands: ['CREW_CREATE', 'CREW_UPDATE', 'CREW_DEACTIVATE', 'CREW_REACTIVATE', 'TRADE_CREATE', 'TRADE_UPDATE', 'TRADE_DELETE'] }),
  s({ code: 'MH-W03', name: 'Hồ sơ Tổ', channels: ['WEB'], roles: ['ADMIN', 'PROJECT_MANAGER', 'COORDINATOR'], fr: ['FR-06', 'FR-07', 'FR-08'], route: '/web/crews/[crewId]', queries: ['CREW_PROFILE', 'ACCOUNT_OPTIONS'], commands: ['CREW_CHANGE_LEADER', 'CREW_MEMBER_ADD', 'CREW_MEMBER_LEAVE', 'CREW_MEMBER_RETURN', 'CREW_MEMBER_EDIT'] }),
  s({ code: 'MH-W04', name: 'Danh sách dự án', channels: ['WEB'], roles: ['ADMIN'], fr: ['FR-09', 'FR-11'], route: '/web/projects', queries: ['PROJECTS', 'PROJECT_MEMBERS', 'ACCOUNT_OPTIONS'], commands: ['PROJECT_CREATE', 'PROJECT_REPLACE_MANAGER'] }),
  s({ code: 'MH-W05', name: 'Lịch sử thay đổi', channels: ['WEB'], roles: ['ADMIN', 'PROJECT_MANAGER', 'COORDINATOR'], fr: ['FR-49', 'FR-52'], route: '/web/audit-log', queries: ['AUDIT_LOG', 'PROJECTS'], commands: [] }),
  s({ code: 'MH-W06', name: 'Thông tin dự án', channels: ['WEB'], roles: ['PROJECT_MANAGER'], fr: ['FR-09'], route: '/web/p/[projectId]/info', queries: ['PROJECT'], commands: ['PROJECT_UPDATE', 'PROJECT_ACTIVATE', 'PROJECT_SUSPEND', 'PROJECT_RESUME', 'PROJECT_CLOSE', 'PROJECT_REOPEN'] }),
  s({ code: 'MH-W07', name: 'Hạng mục và khu vực', channels: ['WEB'], roles: ['PROJECT_MANAGER'], fr: ['FR-10'], route: '/web/p/[projectId]/structure', queries: ['PROJECT_STRUCTURE'], commands: ['SECTION_CREATE', 'SECTION_UPDATE', 'SECTION_SET_ACTIVE', 'SECTION_DELETE', 'AREA_CREATE', 'AREA_UPDATE', 'AREA_SET_ACTIVE', 'AREA_DELETE'] }),
  s({ code: 'MH-W08', name: 'Thành viên dự án và khu vực phụ trách', channels: ['WEB'], roles: ['PROJECT_MANAGER'], fr: ['FR-11'], route: '/web/p/[projectId]/members', queries: ['PROJECT_MEMBERS', 'PROJECT_STRUCTURE', 'ACCOUNT_OPTIONS'], commands: ['MEMBER_ADD', 'MEMBER_SET_AREAS', 'MEMBER_END'] }),
  s({ code: 'MH-W09', name: 'Tổ tham gia dự án', channels: ['WEB'], roles: ['PROJECT_MANAGER'], fr: ['FR-12'], route: '/web/p/[projectId]/crews', queries: ['PROJECT_CREWS', 'CREWS'], commands: ['PROJECT_CREW_ADD', 'PROJECT_CREW_REMOVE'] }),
  s({ code: 'MH-W10', name: 'Cấu hình ngưỡng', channels: ['WEB'], roles: ['PROJECT_MANAGER'], fr: ['FR-15'], route: '/web/p/[projectId]/thresholds', queries: ['PROJECT'], commands: ['THRESHOLD_UPDATE'] }),
  s({ code: 'MH-W11', name: 'Loại công việc', channels: ['WEB'], roles: ['QC', 'PROJECT_MANAGER'], fr: ['FR-13'], route: '/web/p/[projectId]/work-types', queries: ['WORK_TYPES', 'CATALOG_SOURCES', 'TRADES'], commands: ['WORK_TYPE_CREATE', 'WORK_TYPE_UPDATE', 'WORK_TYPE_COPY', 'WORK_TYPE_SET_ACTIVE', 'WORK_TYPE_DELETE'] }),
  s({ code: 'MH-W12', name: 'Danh mục chất lượng', channels: ['WEB'], roles: ['QC', 'PROJECT_MANAGER'], fr: ['FR-14'], route: '/web/p/[projectId]/work-types/[workTypeId]', queries: ['CATALOG_VERSIONS', 'CATALOG_VERSION'], commands: ['CATALOG_DRAFT_CREATE', 'CATALOG_DRAFT_SAVE', 'CATALOG_DRAFT_DELETE', 'CATALOG_SUBMIT', 'CATALOG_ISSUE', 'CATALOG_RETURN'] }),
  s({ code: 'MH-W13', name: 'Theo dõi Công việc', channels: ['WEB'], roles: ['COORDINATOR', 'PROJECT_MANAGER'], fr: ['FR-16', 'FR-17', 'FR-33'], route: '/web/p/[projectId]/tasks', queries: ['TASK_TRACKING', 'TASK', 'PROJECT_STRUCTURE', 'WORK_TYPES', 'PROJECT_CREWS'], commands: ['TASK_DELETE'] }),
  s({ code: 'MH-W14', name: 'Lập, sửa Công việc', channels: ['WEB'], roles: ['COORDINATOR'], fr: ['FR-16', 'FR-17'], route: '/web/p/[projectId]/tasks/edit', queries: ['PROJECT_STRUCTURE', 'WORK_TYPES', 'TASK', 'TASK_TRACKING', 'TASK_PREDECESSOR_OPTIONS'], commands: ['TASK_CREATE', 'TASK_UPDATE_DRAFT', 'TASK_DELETE', 'TASK_CLONE', 'TASK_SET_PREDECESSORS'] }),
    s({ code: 'MH-W15', name: 'Giao Công việc cho Tổ', channels: ['WEB'], roles: ['COORDINATOR'], fr: ['FR-18'], route: '/web/p/[projectId]/assign', queries: ['TASK_TRACKING', 'TASK', 'CREW_LOAD'], commands: ['TASK_ASSIGN'] }),
  s({
    code: 'MH-W16',
    name: 'Chi tiết Công việc',
    channels: ['WEB'],
    roles: ['COORDINATOR', 'PROJECT_MANAGER', 'QC'],
    fr: ['FR-21', 'FR-24', 'FR-27', 'FR-33', 'FR-34', 'FR-35', 'FR-36', 'FR-41', 'FR-42', 'FR-43', 'FR-50'],
    route: '/web/p/[projectId]/tasks/[taskId]',
      queries: ['TASK', 'TASK_TRACKING', 'TASK_TIMELINE', 'TASK_COMPLETE_BLOCKERS', 'TASK_DEPENDENTS', 'ISSUES', 'INSPECTION', 'CREW_REPORT_PREFILL', 'EXPORT_INSPECTION_PDF', 'EXPORT_TASK_FORM_PDF'],
    commands: [
      'TASK_REVOKE',
      'TASK_CHANGE_PLAN',
      'TASK_SUSPEND',
      'TASK_RESUME',
      'TASK_CANCEL',
      'TASK_REOPEN',
      'TASK_CONFIRM_COMPLETE',
      'TASK_REQUEST_REVISION',
      'INSPECTION_REQUEST_SUPPLEMENTARY',
      'CREW_REPORT_SUBMIT',
      'EXCEPTION_DECIDE',
      'DAILY_LOG_CREATE',
      'ISSUE_CREATE',
    ],
  }),
  s({ code: 'MH-W17', name: 'Yêu cầu xem xét', channels: ['WEB'], roles: ['COORDINATOR'], fr: ['FR-21'], route: '/web/p/[projectId]/review-requests', queries: ['REVIEW_REQUESTS', 'CREW_LOAD'], commands: ['REVIEW_REQUEST_DECIDE'] }),
  s({ code: 'MH-W18', name: 'Danh sách ngoại lệ', channels: ['WEB'], roles: ['PROJECT_MANAGER', 'COORDINATOR'], fr: ['FR-24'], route: '/web/p/[projectId]/exceptions', queries: ['EXCEPTIONS'], commands: ['EXCEPTION_DECIDE'] }),
  s({ code: 'MH-W19', name: 'Vướng mắc', channels: ['WEB'], roles: ['COORDINATOR', 'PROJECT_MANAGER'], fr: ['FR-29', 'FR-30', 'FR-31'], route: '/web/p/[projectId]/issues', queries: ['ISSUES', 'ISSUE'], commands: ['ISSUE_CREATE', 'ISSUE_ACCEPT', 'ISSUE_ESCALATE', 'ISSUE_RESOLVE', 'ISSUE_CONFIRM_CLOSE', 'ISSUE_REJECT_RESOLUTION', 'ISSUE_MARK_EXTERNAL'] }),
  s({ code: 'MH-W20', name: 'Hàng chờ kiểm', channels: ['WEB'], roles: ['QC'], fr: ['FR-37'], route: '/web/p/[projectId]/inspection-queue', queries: ['INSPECTION_QUEUE'], commands: [] }),
  s({ code: 'MH-W21', name: 'Bảng tổng quan dự án', channels: ['WEB'], roles: STAFF, fr: ['FR-44', 'FR-50'], route: '/web/p/[projectId]/overview', queries: ['OVERVIEW', 'PROJECT_STRUCTURE', 'INSPECTION_QUEUE', 'EXPORT_EXCEL'], commands: [] }),
  s({ code: 'MH-W22', name: 'Báo cáo tiến độ', channels: ['WEB'], roles: ['PROJECT_MANAGER', 'COORDINATOR'], fr: ['FR-45', 'FR-50'], route: '/web/p/[projectId]/reports/progress', queries: ['REPORT_PROGRESS', 'DAILY_LOGS', 'PROJECT_STRUCTURE', 'PROJECT_CREWS', 'WORK_TYPES', 'EXPORT_EXCEL'], commands: [] }),
  s({ code: 'MH-W23', name: 'Báo cáo chất lượng', channels: ['WEB'], roles: STAFF, fr: ['FR-46', 'FR-50'], route: '/web/p/[projectId]/reports/quality', queries: ['REPORT_QUALITY', 'PROJECT_STRUCTURE', 'PROJECT_CREWS', 'WORK_TYPES', 'EXPORT_EXCEL', 'EXPORT_INSPECTION_PDF'], commands: [] }),
  s({ code: 'MH-W24', name: 'Báo cáo vướng mắc', channels: ['WEB'], roles: ['PROJECT_MANAGER', 'COORDINATOR'], fr: ['FR-47', 'FR-50'], route: '/web/p/[projectId]/reports/issues', queries: ['REPORT_ISSUES', 'PROJECT_STRUCTURE', 'PROJECT_CREWS', 'EXPORT_EXCEL'], commands: [] }),
  s({ code: 'MH-W25', name: 'Truy vết Công việc', channels: ['WEB'], roles: STAFF, fr: ['FR-48'], route: '/web/p/[projectId]/trace', queries: ['TASK_TRACKING', 'TASK_TIMELINE', 'INSPECTION', 'EXPORT_INSPECTION_PDF'], commands: [] }),

  // ---------------------------------------------------------------- Mobile
    s({ code: 'MH-M01', name: 'Công việc của Tổ', channels: ['MOBILE'], roles: ['CREW_LEADER'], fr: ['FR-19', 'FR-20', 'FR-24', 'FR-25', 'FR-27', 'FR-28'], route: '/m/p/[projectId]/crew-tasks', queries: ['MY_CREW_TASKS'], commands: ['TASK_ACCEPT', 'TASK_START', 'TASK_REPORT_DONE', 'TASK_REPORT_FIXED', 'TASK_WITHDRAW_DONE', 'REVIEW_REQUEST_CREATE', 'REVIEW_REQUEST_WITHDRAW', 'INSPECTION_REQUEST_WITHDRAW', 'EXCEPTION_REQUEST', 'EXCEPTION_WITHDRAW'] }),
  s({
    code: 'MH-M02',
    name: 'Chi tiết Công việc (Mobile)',
    channels: ['MOBILE'],
    roles: ['CREW_LEADER', 'COORDINATOR', 'PROJECT_MANAGER', 'QC'],
      fr: ['FR-19', 'FR-20', 'FR-24', 'FR-25', 'FR-27', 'FR-28', 'FR-35', 'FR-42', 'FR-48'],
    route: '/m/tasks/[taskId]',
    queries: ['TASK', 'TASK_TIMELINE', 'TASK_COMPLETE_BLOCKERS'],
      commands: ['TASK_ACCEPT', 'TASK_START', 'TASK_REPORT_DONE', 'TASK_REPORT_FIXED', 'TASK_WITHDRAW_DONE', 'TASK_SUSPEND', 'TASK_RESUME', 'TASK_CONFIRM_COMPLETE', 'TASK_REQUEST_REVISION', 'REVIEW_REQUEST_CREATE', 'REVIEW_REQUEST_WITHDRAW', 'INSPECTION_REQUEST_SUPPLEMENTARY', 'EXCEPTION_REQUEST', 'EXCEPTION_DECIDE', 'EXCEPTION_WITHDRAW'],
  }),
  s({ code: 'MH-M03', name: 'Rà điều kiện bắt đầu', channels: ['MOBILE'], roles: ['CREW_LEADER'], fr: ['FR-22', 'FR-23', 'FR-24'], route: '/m/tasks/[taskId]/checklist', queries: ['TASK', 'TASK_START_BLOCKERS'], commands: ['CHECKLIST_SAVE', 'INSPECTION_REQUEST_BEFORE', 'INSPECTION_REQUEST_WITHDRAW', 'EXCEPTION_REQUEST', 'EXCEPTION_WITHDRAW'] }),
  s({ code: 'MH-M04', name: 'Xin ngoại lệ điều kiện bắt đầu', channels: ['MOBILE'], roles: ['CREW_LEADER', 'COORDINATOR'], fr: ['FR-24'], route: '/m/tasks/[taskId]/exception', queries: ['TASK', 'TASK_START_BLOCKERS'], commands: ['EXCEPTION_REQUEST'] }),
  s({ code: 'MH-M05', name: 'Cập nhật tiến độ', channels: ['MOBILE'], roles: ['CREW_LEADER'], fr: ['FR-26', 'FR-27'], route: '/m/tasks/[taskId]/progress', queries: ['TASK'], commands: ['PROGRESS_UPDATE'] }),
  s({ code: 'MH-M06', name: 'Ghi nhật ký', channels: ['MOBILE'], roles: ['CREW_LEADER', 'COORDINATOR'], fr: ['FR-27'], route: '/m/tasks/[taskId]/log', queries: ['TASK'], commands: ['DAILY_LOG_CREATE'] }),
  s({ code: 'MH-M07', name: 'Chi tiết lần kiểm', channels: ['MOBILE'], roles: ['CREW_LEADER', 'QC'], fr: ['FR-37', 'FR-39', 'FR-23', 'FR-29'], route: '/m/inspections/[inspectionId]', queries: ['INSPECTION', 'PHOTO'], commands: ['TASK_REPORT_FIXED', 'INSPECTION_REQUEST_BEFORE'] }),
  s({ code: 'MH-M08', name: 'Gửi báo cáo cấp tổ', channels: ['MOBILE'], roles: ['CREW_LEADER', 'COORDINATOR'], fr: ['FR-41'], route: '/m/tasks/[taskId]/crew-report', queries: ['CREW_REPORT_PREFILL'], commands: ['CREW_REPORT_SUBMIT'] }),
  s({ code: 'MH-M09', name: 'Yêu cầu xem xét', channels: ['MOBILE'], roles: ['CREW_LEADER'], fr: ['FR-20'], route: '/m/tasks/[taskId]/review-request', queries: ['TASK'], commands: ['REVIEW_REQUEST_CREATE', 'REVIEW_REQUEST_WITHDRAW'] }),
  s({ code: 'MH-M10', name: 'Vướng mắc', channels: ['MOBILE'], roles: ['CREW_LEADER', 'QC', 'COORDINATOR', 'PROJECT_MANAGER'], fr: ['FR-30', 'FR-31'], route: '/m/p/[projectId]/issues', queries: ['ISSUES', 'ISSUE'], commands: ['ISSUE_ACCEPT', 'ISSUE_ESCALATE', 'ISSUE_RESOLVE', 'ISSUE_CONFIRM_CLOSE', 'ISSUE_REJECT_RESOLUTION', 'ISSUE_MARK_EXTERNAL'] }),
  s({ code: 'MH-M11', name: 'Ghi vướng mắc', channels: ['MOBILE'], roles: ['CREW_LEADER', 'QC', 'COORDINATOR'], fr: ['FR-29'], route: '/m/tasks/[taskId]/issue-new', queries: ['TASK'], commands: ['ISSUE_CREATE'] }),
  s({ code: 'MH-M12', name: 'Thành viên Tổ', channels: ['MOBILE'], roles: ['CREW_LEADER'], fr: ['FR-06'], route: '/m/crews/[crewId]/members', queries: ['CREW_MEMBERS'], commands: ['CREW_MEMBER_ADD', 'CREW_MEMBER_LEAVE', 'CREW_MEMBER_RETURN'] }),
  s({ code: 'MH-M13', name: 'Hàng chờ kiểm', channels: ['MOBILE'], roles: ['QC'], fr: ['FR-37'], route: '/m/p/[projectId]/inspection-queue', queries: ['INSPECTION_QUEUE'], commands: [] }),
  s({ code: 'MH-M14', name: 'Thực hiện kiểm', channels: ['MOBILE'], roles: ['QC'], fr: ['FR-38', 'FR-39'], route: '/m/inspection-requests/[requestId]', queries: ['INSPECTION_REQUEST'], commands: ['INSPECTION_RECORD', 'ISSUE_CREATE'] }),
  s({ code: 'MH-M15', name: 'Chụp ảnh kiểm', channels: ['MOBILE'], roles: ['QC'], fr: ['FR-38'], route: '/m/inspection-requests/[requestId]/camera', queries: [], commands: ['PHOTO_UPLOAD'] }),
  s({ code: 'MH-M16', name: 'Tổng quan (Mobile)', channels: ['MOBILE'], roles: STAFF, fr: ['FR-44'], route: '/m/p/[projectId]/overview', queries: ['OVERVIEW', 'PROJECT_STRUCTURE'], commands: [] }),
  s({ code: 'MH-M17', name: 'Theo dõi Công việc (Mobile)', channels: ['MOBILE'], roles: ['COORDINATOR', 'PROJECT_MANAGER'], fr: ['FR-33'], route: '/m/p/[projectId]/tasks', queries: ['TASK_TRACKING', 'PROJECT_STRUCTURE'], commands: [] }),
  s({ code: 'MH-M18', name: 'Yêu cầu xem xét', channels: ['MOBILE'], roles: ['COORDINATOR', 'CREW_LEADER'], fr: ['FR-20', 'FR-21'], route: '/m/p/[projectId]/review-requests', queries: ['REVIEW_REQUESTS'], commands: ['REVIEW_REQUEST_DECIDE'] }),
  s({ code: 'MH-M19', name: 'Danh sách ngoại lệ', channels: ['MOBILE'], roles: ['PROJECT_MANAGER', 'COORDINATOR', 'CREW_LEADER'], fr: ['FR-24'], route: '/m/p/[projectId]/exceptions', queries: ['EXCEPTIONS'], commands: ['EXCEPTION_DECIDE'] }),
  s({ code: 'MH-M20', name: 'Mục chờ gửi', channels: ['MOBILE'], roles: ['CREW_LEADER', 'QC'], fr: ['FR-53'], route: '/m/outbox', queries: [], commands: [] }),
] as const satisfies readonly ScreenDef[];

export type ScreenCode = (typeof SCREENS)[number]['code'];

/** Menu theo vai trò (Đặc tả giao diện mục 6; Figma). Mục đầu là màn hình đầu sau đăng nhập. */
export const WEB_MENU: Record<Exclude<Role, 'CREW_LEADER'>, { label: string; screen: ScreenCode }[]> = {
  ADMIN: [
    { label: 'Tài khoản', screen: 'MH-W01' },
    { label: 'Tổ', screen: 'MH-W02' },
    { label: 'Dự án', screen: 'MH-W04' },
    { label: 'Lịch sử', screen: 'MH-W05' },
  ],
  PROJECT_MANAGER: [
    { label: 'Tổng quan', screen: 'MH-W21' },
    { label: 'Theo dõi', screen: 'MH-W13' },
    { label: 'Vướng mắc', screen: 'MH-W19' },
    { label: 'Ngoại lệ', screen: 'MH-W18' },
    { label: 'Báo cáo', screen: 'MH-W22' },
    { label: 'Thiết lập dự án', screen: 'MH-W06' },
    { label: 'Danh mục', screen: 'MH-W11' },
    { label: 'Tổ', screen: 'MH-W02' },
    { label: 'Lịch sử', screen: 'MH-W05' },
  ],
  COORDINATOR: [
    { label: 'Tổng quan', screen: 'MH-W21' },
    { label: 'Theo dõi', screen: 'MH-W13' },
    { label: 'Yêu cầu xem xét', screen: 'MH-W17' },
    { label: 'Ngoại lệ', screen: 'MH-W18' },
    { label: 'Vướng mắc', screen: 'MH-W19' },
    { label: 'Báo cáo', screen: 'MH-W22' },
    { label: 'Tổ', screen: 'MH-W02' },
    { label: 'Lịch sử', screen: 'MH-W05' },
  ],
  QC: [
    { label: 'Tổng quan', screen: 'MH-W21' },
    { label: 'Hàng chờ kiểm', screen: 'MH-W20' },
    { label: 'Danh mục', screen: 'MH-W11' },
    { label: 'Báo cáo', screen: 'MH-W23' },
    { label: 'Truy vết', screen: 'MH-W25' },
  ],
};

export const MOBILE_TABS: Record<Exclude<Role, 'ADMIN'>, { label: string; screen: ScreenCode }[]> = {
  CREW_LEADER: [
    { label: 'Công việc', screen: 'MH-M01' },
    { label: 'Yêu cầu xem xét', screen: 'MH-M18' },
    { label: 'Ngoại lệ', screen: 'MH-M19' },
    { label: 'Vướng mắc', screen: 'MH-M10' },
    { label: 'Tổ của tôi', screen: 'MH-M12' },
  ],
  QC: [
    { label: 'Hàng chờ kiểm', screen: 'MH-M13' },
    { label: 'Vướng mắc', screen: 'MH-M10' },
    { label: 'Tổng quan', screen: 'MH-M16' },
  ],
  COORDINATOR: [
    { label: 'Theo dõi', screen: 'MH-M17' },
    { label: 'Ngoại lệ', screen: 'MH-M19' },
    { label: 'Yêu cầu xem xét', screen: 'MH-M18' },
    { label: 'Vướng mắc', screen: 'MH-M10' },
    { label: 'Tổng quan', screen: 'MH-M16' },
  ],
  PROJECT_MANAGER: [
    { label: 'Tổng quan', screen: 'MH-M16' },
    { label: 'Theo dõi', screen: 'MH-M17' },
    { label: 'Ngoại lệ', screen: 'MH-M19' },
    { label: 'Vướng mắc', screen: 'MH-M10' },
  ],
};

/** Thứ tự chọn màn hình đầu khi một người giữ nhiều vai trò (GD-13) */
export const ROLE_PRIORITY: Role[] = ['PROJECT_MANAGER', 'COORDINATOR', 'QC', 'CREW_LEADER'];
