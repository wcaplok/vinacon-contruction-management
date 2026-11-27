/**
 * Chữ hiển thị tiếng Việt (Đặc tả giao diện 4.2, 4.4; SRS 1.4; NFR-07).
 * Màn hình KHÔNG được gõ lại các chữ này; luôn lấy từ đây.
 */
import type {
  AccountStatus,
  ApplyStatus,
  BlockerKind,
  CatalogStatus,
  CrewTaskGroup,
  ChecklistGroup,
  ChecklistResult,
  Conclusion,
  CrewMemberRole,
  CrewStatus,
  ExceptionStatus,
  InspectionRequestStatus,
  InspectionRequestType,
  IssueCategory,
  IssueLevel,
  IssueStatus,
  ListView,
  PointTiming,
  ProgressStep,
  ProjectStatus,
  ReopenReasonType,
  ReviewDecision,
  ReviewProposal,
  ReviewReason,
  ReviewStatus,
  Role,
  SessionEndReason,
  TaskStatus,
  TaskHealthReasonType,
  TaskTrackingReasonFilter,
  TaskTransitionAction,
  ThresholdKey,
} from './enums';
import type { TaskFormPdfType } from './queries';

export const LIST_VIEW_LABEL: Record<ListView, string> = {
  OPEN: 'Cần xử lý',
  PROCESSED: 'Đã xử lý',
  ALL: 'Tất cả',
};

export const TASK_HEALTH_REASON_LABEL: Record<TaskHealthReasonType, string> = {
  BLOCKING_ISSUE: 'Vướng mắc chặn',
  EXCEPTION_PENDING: 'Chờ duyệt ngoại lệ',
  PRE_INSPECTION_PENDING: 'Điều kiện chưa đạt',
  PREDECESSOR_NOT_DONE: 'Điều kiện chưa đạt',
  CHECKLIST_NOT_MET: 'Điều kiện chưa đạt',
  NOT_ACCEPTED: 'Chưa tiếp nhận',
  NOT_ASSIGNED: 'Chưa giao Tổ',
  REWORK: 'Làm lại',
  STALE: 'Lâu chưa cập nhật',
  UNKNOWN: 'Chưa rõ lý do',
};

export const TASK_TRACKING_REASON_FILTER_LABEL: Record<TaskTrackingReasonFilter, string> = {
  BLOCKING_ISSUE: TASK_HEALTH_REASON_LABEL.BLOCKING_ISSUE,
  EXCEPTION_PENDING: TASK_HEALTH_REASON_LABEL.EXCEPTION_PENDING,
  START_CONDITION: 'Điều kiện chưa đạt',
  NOT_ACCEPTED: TASK_HEALTH_REASON_LABEL.NOT_ACCEPTED,
  NOT_ASSIGNED: TASK_HEALTH_REASON_LABEL.NOT_ASSIGNED,
  REWORK: TASK_HEALTH_REASON_LABEL.REWORK,
  STALE: TASK_HEALTH_REASON_LABEL.STALE,
  UNKNOWN: TASK_HEALTH_REASON_LABEL.UNKNOWN,
};

export const TASK_PROGRESS_LABEL = {
  OVERDUE: 'Quá hạn',
  BEHIND: 'Chậm',
  DUE_SOON: 'Sắp đến hạn',
  ON_TRACK: 'Kịp',
} as const;
export const TASK_PLAN_LABEL = 'kế hoạch';
export const TASK_PLAN_LABEL_SHORT = 'KH';
export const TASK_PROGRESS_NOT_REPORTED_LABEL = 'Chưa cập nhật';
export const TASK_PLAN_NOT_SET_LABEL = 'chưa có';
export const TASK_LATE_START_LABEL = 'Bắt đầu trễ';
export const TASK_UNKNOWN_REASON_LINE_LABEL = 'Chậm chưa rõ lý do';

/** Nhãn theo issue #94 cho danh sách Công việc. */
export const TASK_LIST_VIEW_LABEL: Record<ListView, string> = {
  OPEN: 'Đang mở',
  PROCESSED: 'Đã xong',
  ALL: 'Tất cả',
};

export const CREW_TASK_GROUP_LABEL: Record<CrewTaskGroup, string> = {
  NEEDS_FIX: 'Cần sửa',
  NEEDS_ACCEPTANCE: 'Cần tiếp nhận',
  NEEDS_REPORT: 'Cần gửi báo cáo',
  PREPARE_START: 'Chuẩn bị bắt đầu',
  IN_PROGRESS: 'Đang làm',
  WAITING: 'Chờ người khác',
  SUSPENDED: 'Tạm dừng',
};

/** Danh sách đơn vị dùng chung cho khối lượng Công việc. */
export const TASK_UNITS = ['tấn', 'kg', 'm³', 'm²', 'm', 'cái', 'bộ'] as const;

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  UNASSIGNED: 'Chưa phân tổ',
  AWAITING_ACCEPTANCE: 'Chờ Tổ trưởng tổ chức thực hiện',
  ACCEPTED: 'Đã tiếp nhận',
  IN_PROGRESS: 'Đang thực hiện',
  CONSTRUCTION_DONE: 'Thi công xong',
  REWORK_REQUIRED: 'Yêu cầu làm lại',
  PASSED: 'Đạt',
  CREW_REPORTED: 'Đã báo cáo cấp tổ',
  COMPLETED: 'Hoàn tất',
  SUSPENDED: 'Tạm dừng',
  CANCELLED: 'Đã hủy',
};

/** Năm nhóm màu trạng thái Công việc (Đặc tả giao diện 3.3) */
export type StatusColor = 'gray' | 'blue' | 'yellow' | 'red' | 'green' | 'orange';
export const TASK_STATUS_COLOR: Record<TaskStatus, StatusColor> = {
  UNASSIGNED: 'gray',
  CANCELLED: 'gray',
  AWAITING_ACCEPTANCE: 'blue',
  ACCEPTED: 'blue',
  IN_PROGRESS: 'blue',
  CONSTRUCTION_DONE: 'yellow',
  SUSPENDED: 'yellow',
  REWORK_REQUIRED: 'red',
  PASSED: 'green',
  CREW_REPORTED: 'green',
  COMPLETED: 'green',
};

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'Quản trị viên',
  PROJECT_MANAGER: 'Quản lý dự án',
  COORDINATOR: 'Điều phối viên',
  QC: 'QC',
  CREW_LEADER: 'Tổ trưởng',
};

export const TASK_FORM_PDF_LABEL: Record<TaskFormPdfType, string> = {
  TASK_ASSIGNMENT: 'Phiếu giao Công việc thi công',
  PRESTART_CHECKLIST: 'Phiếu kiểm tra điều kiện trước khi thi công',
  TASK_REOPEN: 'Phiếu mở lại Công việc đã Hoàn tất',
  CREW_REPORT: 'Phiếu báo cáo cấp Tổ và xác nhận Hoàn tất',
  CORRECTION_REQUEST: 'Phiếu yêu cầu khắc phục',
  QUALITY_INSPECTION: 'Phiếu kiểm tra chất lượng Công việc',
  TASK_ADJUSTMENT: 'Phiếu điều chỉnh Công việc',
  ISSUE_REPORT: 'Phiếu báo vướng mắc',
  PROGRESS_LOG: 'Phiếu cập nhật tiến độ và nhật ký hiện trường',
  START_EXCEPTION: 'Phiếu đề nghị ngoại lệ điều kiện bắt đầu',
  REVIEW_REQUEST: 'Phiếu yêu cầu xem xét',
};
export const TASK_FORM_PDF_MENU_LABEL = 'Xuất biểu mẫu';
export const TASK_FORM_PDF_MENU_TITLE = 'Chọn biểu mẫu PDF';
export const TASK_FORM_PDF_MENU_DESCRIPTION = 'Nội dung lấy từ hồ sơ Công việc và lần ghi gần nhất.';
export const TASK_FORM_PDF_MENU_BUSY = 'Đang tạo PDF…';
export const TASK_FORM_PDF_MENU_CLOSE = 'Đóng';
export const TASK_FORM_PDF_ERROR = 'Không tải được biểu mẫu PDF.';

export const PROGRESS_STEP_LABEL: Record<ProgressStep, string> = {
  P25: '25%',
  P50: '50%',
  P75: '75%',
  NEAR_DONE: 'Hoàn tất',
};

export const REOPEN_REASON_LABEL: Record<ReopenReasonType, string> = {
  LATE_DEFECT: 'Lỗi phát hiện muộn',
  LAB_FAILED: 'Kết quả thí nghiệm không đạt',
  OTHER: 'Khác',
};

export const CHECKLIST_GROUP_LABEL: Record<ChecklistGroup, string> = {
  SITE: 'Mặt bằng',
  MATERIAL: 'Vật tư',
  LABOR: 'Nhân lực',
  PREDECESSOR: 'Việc tiền nhiệm',
  DOCUMENT: 'Tài liệu',
  SAFETY: 'An toàn',
};

export const CHECKLIST_RESULT_LABEL: Record<ChecklistResult | 'WAIVED', string> = {
  PASS: 'Đạt',
  NOT_PASS: 'Chưa đạt',
  WAIVED: 'Được miễn',
};

export const POINT_TIMING_LABEL: Record<PointTiming, string> = {
  BEFORE: 'Trước thi công (điểm dừng nội bộ)',
  AFTER: 'Sau thi công',
};

export const INSPECTION_REQUEST_TYPE_LABEL: Record<InspectionRequestType | 'SUPPLEMENTARY', string> = {
  BEFORE: 'Trước thi công',
  AFTER: 'Sau thi công',
  REINSPECT: 'Kiểm lại',
  SUPPLEMENTARY: 'Kiểm bổ sung',
};

export const INSPECTION_REQUEST_STATUS_LABEL: Record<InspectionRequestStatus, string> = {
  WAITING: 'Đang chờ',
  ON_HOLD: 'Tạm rời',
  INSPECTED: 'Đã kiểm',
  WITHDRAWN: 'Đã rút',
};

export const CONCLUSION_LABEL: Record<Conclusion, string> = { PASS: 'Đạt', FAIL: 'Không đạt' };

/** APPLIED không hiện. HELD chỉ hiện khi Công việc còn Tạm dừng (002, D2 QT10-14). */
export const APPLY_STATUS_LABEL: Record<ApplyStatus, string | null> = {
  APPLIED: null,
  HELD: 'Chờ áp dụng khi Tiếp tục',
  NOT_APPLIED: 'Không áp dụng được',
};

export const REVIEW_REASON_LABEL: Record<ReviewReason, string> = {
  SHORT_STAFFED: 'Thiếu người',
  OVERLOADED: 'Quá tải',
  BUSY_ELSEWHERE: 'Đang kẹt ở công trình khác',
  OTHER: 'Khác',
};
export const REVIEW_PROPOSAL_LABEL: Record<ReviewProposal, string> = { RESCHEDULE: 'Dời lịch', CHANGE_CREW: 'Đổi Tổ' };
export const REVIEW_DECISION_LABEL: Record<ReviewDecision, string> = {
  KEEP: 'Giữ phân công',
  RESCHEDULE: 'Đổi lịch',
  REVOKE: 'Thu hồi',
};
export const REVIEW_STATUS_LABEL: Record<ReviewStatus, string> = { PENDING: 'Chờ xét', DECIDED: 'Đã xét', WITHDRAWN: 'Đã rút' };

export const EXCEPTION_STATUS_LABEL: Record<ExceptionStatus, string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  REJECTED: 'Không duyệt',
  WITHDRAWN: 'Đã rút',
  EXPIRED: 'Hết hiệu lực',
};

export const EXCEPTION_CARD_STATUS_LABEL: Partial<Record<ExceptionStatus, string>> = {
  PENDING: 'Chờ duyệt ngoại lệ',
  APPROVED: 'Được miễn điều kiện',
  REJECTED: 'Ngoại lệ không duyệt',
};

export const EXCEPTION_ITEM_STATUS_LABEL: Partial<Record<ExceptionStatus, string>> = {
  PENDING: 'Đang xin miễn',
  APPROVED: 'Được miễn',
  REJECTED: 'Không được miễn',
};

export const ISSUE_CATEGORY_LABEL: Record<IssueCategory, string> = {
  MATERIAL: 'Vật tư',
  SITE: 'Mặt bằng',
  LABOR: 'Nhân lực',
  WEATHER: 'Thời tiết',
  EQUIPMENT: 'Máy móc',
  DRAWING: 'Tài liệu và bản vẽ',
  OTHER_CONTRACTOR: 'Nhà thầu khác',
  SAFETY: 'An toàn',
  OTHER: 'Khác',
};
export const ISSUE_LEVEL_LABEL: Record<IssueLevel, string> = { CREW: 'Trong Tổ', COORDINATION: 'Điều phối', PROJECT: 'Dự án' };
export const ISSUE_STATUS_LABEL: Record<IssueStatus, string> = {
  NEW: 'Mới',
  IN_PROGRESS: 'Đang xử lý',
  RESOLVED: 'Đã xử lý',
  CLOSED: 'Đã đóng',
};

export const CATALOG_STATUS_LABEL: Record<CatalogStatus, string> = {
  DRAFT: 'Nháp',
  PENDING: 'Chờ ban hành',
  EFFECTIVE: 'Hiệu lực',
  SUPERSEDED: 'Hết hiệu lực',
};

/** Luôn hiện kèm chữ "Dự án:" vì trùng tên trạng thái Công việc (TP-02) */
export const PROJECT_STATUS_LABEL: Record<ProjectStatus, string> = {
  PREPARING: 'Dự án: Đang chuẩn bị',
  ACTIVE: 'Dự án: Đang thực hiện',
  SUSPENDED: 'Dự án: Tạm dừng',
  CLOSED: 'Dự án: Đã kết thúc',
};

export const ACCOUNT_STATUS_LABEL: Record<AccountStatus, string> = { ACTIVE: 'Hoạt động', LOCKED: 'Đã khóa' };
export const CREW_STATUS_LABEL: Record<CrewStatus, string> = { ACTIVE: 'Hoạt động', INACTIVE: 'Ngừng hoạt động' };
export const CREW_MEMBER_ROLE_LABEL: Record<CrewMemberRole, string> = { LEADER: 'Tổ trưởng', WORKER: 'Công nhân' };

export const TRANSITION_ACTION_LABEL: Record<TaskTransitionAction, string> = {
  CREATE: 'Lập Công việc',
  ASSIGN: 'Giao Tổ',
  ACCEPT: 'Tiếp nhận',
  REVOKE: 'Thu hồi',
  START: 'Bắt đầu',
  REPORT_DONE: 'Báo Thi công xong',
  WITHDRAW_DONE: 'Rút lại Thi công xong',
  INSPECT_PASS: 'Kiểm Đạt',
  INSPECT_FAIL: 'Kiểm Không đạt',
  REPORT_FIXED: 'Đã khắc phục',
  SUBMIT_REPORT: 'Gửi báo cáo cấp tổ',
  REQUEST_REVISION: 'Yêu cầu xem lại',
  CONFIRM_COMPLETE: 'Xác nhận Hoàn tất',
  REOPEN: 'Mở lại',
  SUSPEND: 'Tạm dừng',
  RESUME: 'Tiếp tục',
  CANCEL: 'Hủy Công việc',
};

export const SESSION_END_REASON_LABEL: Record<SessionEndReason, string> = {
  LOGOUT: 'Đăng xuất',
  EXPIRED: 'Hết hạn',
  ACCOUNT_LOCKED: 'Tài khoản bị khóa',
  PASSWORD_RESET: 'Đặt lại mật khẩu',
};

export const BLOCKER_KIND_LABEL: Record<BlockerKind, string> = {
  CHECKLIST: 'Mục checklist bắt buộc',
  PREDECESSOR: 'Việc tiền nhiệm',
  BEFORE_POINT: 'Mốc kiểm trước thi công',
  OPEN_ISSUE: 'Vướng mắc chưa đóng',
  SUPPLEMENTARY_REQUEST: 'Yêu cầu kiểm bổ sung chưa có kết quả',
  SELF_CONFIRM: 'Không tự xác nhận việc của Tổ mình',
  AFTER_POINT: 'Mốc kiểm sau thi công',
};

export const THRESHOLD_LABEL: Record<ThresholdKey, string> = {
  acceptanceWaitHours: 'Thời gian chờ Tổ trưởng tiếp nhận (giờ)',
  dueSoonDays: 'Số ngày trước hạn để báo sắp đến hạn',
  issueResolveHours: 'Thời gian xử lý vướng mắc trước khi nhắc và chuyển cấp (giờ)',
  reviewWaitHours: 'Thời gian chờ xét yêu cầu xem xét (giờ)',
  inspectionWaitHours: 'Thời gian chờ QC kiểm (giờ)',
  consecutiveFailLimit: 'Số lần Không đạt liên tiếp để cảnh báo',
  staleProgressDays: 'Số ngày không cập nhật tiến độ trước khi đánh dấu Lâu chưa cập nhật',
};

/** Nhãn cảnh báo TP-08 */
export const WARNING_LABEL = {
  DUE_SOON: 'Sắp đến hạn',
  OVERDUE: 'Quá hạn',
  BEHIND: 'Chậm',
  BLOCKING_ISSUE: 'Có vướng mắc chặn',
  ATTENTION: 'Cần chú ý',
  ACCEPTANCE_OVERDUE: 'chờ tiếp nhận quá ngưỡng',
  INSPECTION_WAIT_OVERDUE: 'chờ QC kiểm quá ngưỡng',
  CONSECUTIVE_FAIL: 'Không đạt liên tiếp đến ngưỡng',
} as const;

/** Câu cố định (mẫu 4.3, GD-07) */
export const MESSAGES = {
  LOGIN_FAILED: 'Tên đăng nhập hoặc mật khẩu không đúng',
  LOGIN_THROTTLED: 'Đăng nhập tạm khóa 15 phút do nhập sai 5 lần liên tiếp',
  ACCOUNT_LOCKED: 'Tài khoản đã khóa. Liên hệ Quản trị viên.',
  WRONG_CHANNEL_ADMIN: 'Tài khoản Quản trị viên dùng trên ứng dụng Web.',
  WRONG_CHANNEL_LEADER: 'Tài khoản Tổ trưởng dùng trên ứng dụng điện thoại.',
  NO_PROJECT: 'Bạn chưa được phân công vào dự án nào.',
  WEAK_PASSWORD: 'Mật khẩu cần ít nhất 8 ký tự, có cả chữ và số',
  SESSION_EXPIRED: 'Phiên làm việc đã hết hạn sau 8 giờ không thao tác. Đăng nhập lại để tiếp tục.',
  SESSION_ENDED: 'Phiên làm việc đã kết thúc. Đăng nhập lại hoặc liên hệ Quản trị viên.',
  NEEDS_CONNECTION: 'Cần kết nối',
  EMPTY: 'Chưa có',
  FORBIDDEN: 'Bạn không có quyền thực hiện thao tác này',
  LEADER_WITHDRAW_REASON: 'Tổ trưởng rút',
  LOGOUT_WITH_QUEUE: 'Còn mục chờ gửi chưa lên máy chủ. Sau khi đăng xuất, các mục này chỉ được gửi khi đăng nhập lại bằng chính tài khoản này trên máy này.',
} as const;
