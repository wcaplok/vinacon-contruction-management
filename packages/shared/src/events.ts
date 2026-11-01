/**
 * Sự kiện thông báo – bảng sự kiện FR-51 của SRS (24 dòng, tách thành mã sự kiện riêng để soạn câu).
 * Máy chủ tạo thông báo bằng services/notify.ts: notify(trx, event, ctx). Không tạo thông báo ở nơi khác.
 * `push`: có đẩy lên Mobile hay không (cột "Đẩy lên Mobile"). Thông báo luôn có trong ứng dụng.
 * Nội dung: câu tiếng Việt đầy đủ (4.4), thay {biến} bằng dữ liệu thật; event_code không hiện cho người dùng.
 */

/** Nhóm người nhận; máy chủ quy ra tài khoản theo vai trò hiệu lực tại thời điểm gửi (FR-51 (1)) */
export const RECIPIENTS = {
  CREW_LEADER: 'Tổ trưởng hiện tại của Tổ đang giữ Công việc',
  OLD_CREW_LEADER: 'Tổ trưởng của Tổ vừa bị thu hồi Công việc',
  ASSIGNER: 'Người giao của phân công hiện tại',
  AREA_COORDINATORS: 'Điều phối viên phụ trách khu vực của Công việc (không có thì Quản lý dự án)',
  PROJECT_MANAGERS: 'Quản lý dự án hiệu lực của dự án',
  PROJECT_QCS: 'Mọi QC hiệu lực của dự án',
  PROJECT_QCS_IF_WAITING: 'Mọi QC của dự án, chỉ khi Công việc đang có yêu cầu kiểm chờ',
  REQUESTER: 'Người xin ngoại lệ',
  REVIEW_CREW_LEADER: 'Tổ trưởng hiện tại của Tổ trong phân công mà yêu cầu xem xét gắn vào (kể cả khi phân công vừa bị thu hồi)',
  ISSUE_HANDLER: 'Người xử lý hiện tại của vướng mắc',
  ISSUE_PREVIOUS_HANDLER: 'Người xử lý trước khi chuyển cấp',
  ISSUE_REPORTER: 'Người ghi nhận vướng mắc (hoặc người nhận quyền theo SRS 3.6.2)',
  DEPENDENT_CREW_LEADERS: 'Tổ trưởng của Công việc phụ thuộc đã đủ việc tiền nhiệm',
  DEPENDENT_AREA_COORDINATORS: 'Điều phối viên phụ trách Công việc phụ thuộc',
  NEW_CREW_LEADER: 'Tổ trưởng mới',
  COORDINATORS_OF_CREW_TASKS: 'Điều phối viên có Công việc mở của Tổ',
  MANAGERS_OF_HOLDINGS: 'Quản lý dự án của các dự án có việc người bị khóa đang giữ',
  RECORDER: 'Người đã ghi dữ liệu khi mất kết nối',
  CATALOG_DRAFTER: 'QC đã soạn phiên bản danh mục',
} as const;
export type Recipient = keyof typeof RECIPIENTS;

export interface EventDef {
  fr: string;
  recipients: Recipient[];
  /** Nhóm nhận thông báo đẩy; [] = không đẩy */
  push: Recipient[];
  /** Đối tượng mở khi chạm thông báo (GD-11) */
  object: 'task' | 'issue' | 'review_request' | 'start_exception' | 'inspection' | 'inspection_request' | 'catalog_version' | 'crew' | 'account';
  template: string;
}

export const EVENTS = {
  TASK_ASSIGNED: {
    fr: 'FR-18',
    recipients: ['CREW_LEADER'],
    push: ['CREW_LEADER'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} được giao cho {crewName}, hạn {dueDate}.',
  },
  TASK_REVOKED: {
    fr: 'FR-21',
    recipients: ['OLD_CREW_LEADER'],
    push: ['OLD_CREW_LEADER'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} đã thu hồi khỏi {crewName}. Lý do: {reason}.',
  },
  ACCEPTANCE_OVERDUE: {
    fr: 'FR-19',
    recipients: ['CREW_LEADER', 'ASSIGNER'],
    push: ['CREW_LEADER', 'ASSIGNER'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} chờ Tổ trưởng tiếp nhận quá {hours} giờ.',
  },
  TASK_ACCEPTED: {
    fr: 'FR-19',
    recipients: ['ASSIGNER', 'AREA_COORDINATORS'],
    push: [],
    object: 'task',
    template: '{crewName} đã tiếp nhận Công việc {taskCode} {taskName}.',
  },
  TASK_STARTED: {
    fr: 'FR-25',
    recipients: ['ASSIGNER', 'AREA_COORDINATORS'],
    push: [],
    object: 'task',
    template: '{crewName} đã bắt đầu Công việc {taskCode} {taskName}.',
  },
  REVIEW_REQUESTED: {
    fr: 'FR-20',
    recipients: ['AREA_COORDINATORS'],
    push: ['AREA_COORDINATORS'],
    object: 'review_request',
    template: '{crewName} gửi yêu cầu xem xét Công việc {taskCode}: {reasonLabel}.',
  },
  REVIEW_OVERDUE: {
    fr: 'FR-20',
    recipients: ['AREA_COORDINATORS', 'PROJECT_MANAGERS'],
    push: ['AREA_COORDINATORS', 'PROJECT_MANAGERS'],
    object: 'review_request',
    template: 'Yêu cầu xem xét Công việc {taskCode} chờ xét quá {hours} giờ.',
  },
  REVIEW_DECIDED: {
    fr: 'FR-21',
    recipients: ['REVIEW_CREW_LEADER'],
    push: ['REVIEW_CREW_LEADER'],
    object: 'task',
    template: 'Yêu cầu xem xét Công việc {taskCode} đã được xét: {decisionLabel}. {response}',
  },
  EXCEPTION_REQUESTED: {
    fr: 'FR-24',
    recipients: ['PROJECT_MANAGERS', 'AREA_COORDINATORS'],
    push: ['PROJECT_MANAGERS', 'AREA_COORDINATORS'],
    object: 'start_exception',
    template: 'Xin ngoại lệ điều kiện bắt đầu cho Công việc {taskCode} {taskName}.',
  },
  EXCEPTION_DECIDED: {
    fr: 'FR-24',
    recipients: ['REQUESTER'],
    push: ['REQUESTER'],
    object: 'task',
    template: 'Ngoại lệ của Công việc {taskCode}: {decisionLabel}. {note}',
  },
  INSPECTION_REQUESTED: {
    fr: 'FR-23, FR-28, FR-39, FR-42, FR-43',
    recipients: ['PROJECT_QCS', 'AREA_COORDINATORS'],
    push: ['PROJECT_QCS'],
    object: 'inspection_request',
    template: 'Công việc {taskCode} {taskName} chờ kiểm mốc {pointName} ({requestTypeLabel}).',
  },
  CONSTRUCTION_DONE_WITHDRAWN: {
    fr: 'FR-28',
    recipients: ['PROJECT_QCS', 'AREA_COORDINATORS'],
    push: ['PROJECT_QCS'],
    object: 'task',
    template: 'Tổ trưởng đã rút lại Thi công xong của Công việc {taskCode}; không cần ra kiểm.',
  },
  INSPECTION_WAIT_OVERDUE: {
    fr: 'FR-37',
    recipients: ['PROJECT_QCS', 'AREA_COORDINATORS'],
    push: ['PROJECT_QCS'],
    object: 'inspection_request',
    template: 'Công việc {taskCode} chờ QC kiểm mốc {pointName} quá {hours} giờ.',
  },
  INSPECTION_RECORDED: {
    fr: 'FR-38',
    recipients: ['CREW_LEADER', 'AREA_COORDINATORS'],
    push: ['CREW_LEADER'],
    object: 'inspection',
    template: 'Kết quả kiểm mốc {pointName} của Công việc {taskCode}: {conclusionLabel}.',
  },
  CONSECUTIVE_FAIL: {
    fr: 'FR-40',
    recipients: ['AREA_COORDINATORS', 'PROJECT_MANAGERS'],
    push: ['AREA_COORDINATORS', 'PROJECT_MANAGERS'],
    object: 'task',
      template: 'Cảnh báo Không đạt lặp lại: {taskCode} {taskName} Không đạt {count} lần liên tiếp ở mốc {pointName}. Xem lại phương án: thu hồi đổi Tổ hoặc đổi nội dung.',
  },
  TASK_PASSED: {
    fr: 'FR-41',
    recipients: ['CREW_LEADER'],
    push: ['CREW_LEADER'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} Đạt. Gửi báo cáo cấp tổ.',
  },
  REVISION_REQUESTED: {
    fr: 'FR-42',
    recipients: ['CREW_LEADER'],
    push: ['CREW_LEADER'],
    object: 'task',
    template: 'Báo cáo cấp tổ của Công việc {taskCode} cần xem lại: {reason}.',
  },
  CREW_REPORT_SUBMITTED: {
    fr: 'FR-41',
    recipients: ['AREA_COORDINATORS'],
    push: ['AREA_COORDINATORS'],
    object: 'task',
    template: 'Báo cáo cấp tổ của Công việc {taskCode} {taskName} đã gửi, chờ xác nhận Hoàn tất.',
  },
  TASK_COMPLETED: {
    fr: 'FR-42',
    recipients: ['CREW_LEADER'],
    push: [],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} đã Hoàn tất.',
  },
  PREDECESSORS_READY: {
    fr: 'FR-42',
    recipients: ['DEPENDENT_CREW_LEADERS'],
    push: ['DEPENDENT_CREW_LEADERS'],
    object: 'task',
    template: 'Việc tiền nhiệm của Công việc {taskCode} {taskName} đã Hoàn tất đủ; có thể bắt đầu khi đủ các điều kiện khác.',
  },
  ISSUE_NEW: {
    fr: 'FR-29',
    recipients: ['ISSUE_HANDLER'],
    push: ['ISSUE_HANDLER'],
    object: 'issue',
    template: 'Vướng mắc mới ở Công việc {taskCode}: {issueContent}.',
  },
  ISSUE_ESCALATED: {
    fr: 'FR-30, FR-32',
    recipients: ['ISSUE_HANDLER', 'ISSUE_PREVIOUS_HANDLER'],
    push: ['ISSUE_HANDLER', 'ISSUE_PREVIOUS_HANDLER'],
    object: 'issue',
    template: 'Vướng mắc "{issueContent}" chuyển sang cấp {levelLabel}. Lý do: {reason}.',
  },
  ISSUE_TRANSFERRED: {
    fr: 'FR-30',
    recipients: ['ISSUE_HANDLER'],
    push: ['ISSUE_HANDLER'],
    object: 'issue',
    template: 'Bạn nhận xử lý vướng mắc "{issueContent}" vì người xử lý trước không còn quyền trên Công việc {taskCode}.',
  },
  ISSUE_OVERDUE: {
    fr: 'FR-32',
    recipients: ['ISSUE_HANDLER'],
    push: ['ISSUE_HANDLER'],
    object: 'issue',
    template: 'Vướng mắc "{issueContent}" quá {hours} giờ chưa xử lý xong.',
  },
  ISSUE_REJECTED: {
    fr: 'FR-31',
    recipients: ['ISSUE_HANDLER'],
    push: ['ISSUE_HANDLER'],
    object: 'issue',
    template: 'Người ghi nhận chưa đồng ý cách giải quyết vướng mắc "{issueContent}": {reason}.',
  },
  ISSUE_ACCEPTED: {
    fr: 'FR-30',
    recipients: ['ISSUE_REPORTER'],
    push: [],
    object: 'issue',
    template: 'Vướng mắc "{issueContent}" đã được nhận xử lý.',
  },
  ISSUE_RESOLVED: {
    fr: 'FR-31',
    recipients: ['ISSUE_REPORTER'],
    push: ['ISSUE_REPORTER'],
    object: 'issue',
    template: 'Vướng mắc "{issueContent}" đã xử lý: {resolution}. Xác nhận đóng hoặc chưa đồng ý.',
  },
  ISSUE_CONFIRM_OVERDUE: {
    fr: 'FR-32',
    recipients: ['ISSUE_REPORTER'],
    push: ['ISSUE_REPORTER'],
    object: 'issue',
    template: 'Vướng mắc "{issueContent}" đã xử lý quá {hours} giờ, chờ bạn xác nhận đóng.',
  },
  BLOCKING_ISSUE_CLOSED: {
    fr: 'FR-31',
    recipients: ['CREW_LEADER'],
    push: ['CREW_LEADER'],
    object: 'task',
    template: 'Vướng mắc chặn "{issueContent}" của Công việc {taskCode} đã đóng; rà lại điều kiện liên quan.',
  },
  TASK_PLAN_CHANGED: {
    fr: 'FR-34',
    recipients: ['CREW_LEADER', 'PROJECT_QCS_IF_WAITING'],
    push: ['CREW_LEADER', 'PROJECT_QCS_IF_WAITING'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} đổi lịch, hạn hoặc nội dung. Lý do: {reason}.',
  },
  TASK_SUSPENDED: {
    fr: 'FR-35',
    recipients: ['CREW_LEADER', 'PROJECT_QCS_IF_WAITING'],
    push: ['CREW_LEADER', 'PROJECT_QCS_IF_WAITING'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} Tạm dừng. Lý do: {reason}.',
  },
  TASK_RESUMED: {
    fr: 'FR-35',
    recipients: ['CREW_LEADER', 'PROJECT_QCS_IF_WAITING'],
    push: ['CREW_LEADER', 'PROJECT_QCS_IF_WAITING'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} tiếp tục, hạn {dueDate}.',
  },
  TASK_CANCELLED: {
    fr: 'FR-36',
    recipients: ['CREW_LEADER', 'AREA_COORDINATORS', 'PROJECT_QCS_IF_WAITING', 'DEPENDENT_AREA_COORDINATORS'],
    push: ['CREW_LEADER', 'AREA_COORDINATORS', 'PROJECT_QCS_IF_WAITING', 'DEPENDENT_AREA_COORDINATORS'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} Đã hủy. Lý do: {reason}.',
  },
  TASK_REOPENED: {
    fr: 'FR-43',
    recipients: ['CREW_LEADER', 'AREA_COORDINATORS', 'PROJECT_QCS', 'DEPENDENT_AREA_COORDINATORS'],
    push: ['CREW_LEADER', 'AREA_COORDINATORS', 'PROJECT_QCS', 'DEPENDENT_AREA_COORDINATORS'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} được mở lại để kiểm lại. Lý do: {reason}.',
  },
  TASK_DUE_SOON: {
    fr: 'FR-33',
    recipients: ['AREA_COORDINATORS', 'CREW_LEADER'],
    push: ['AREA_COORDINATORS', 'CREW_LEADER'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} sắp đến hạn {dueDate}.',
  },
  TASK_OVERDUE: {
    fr: 'FR-33',
    recipients: ['AREA_COORDINATORS', 'CREW_LEADER'],
    push: ['AREA_COORDINATORS', 'CREW_LEADER'],
    object: 'task',
    template: 'Công việc {taskCode} {taskName} quá hạn {dueDate} mà chưa Thi công xong.',
  },
  CATALOG_SUBMITTED: {
    fr: 'FR-14',
    recipients: ['PROJECT_MANAGERS'],
    push: [],
    object: 'catalog_version',
    template: 'Danh mục chất lượng {workTypeCode} {workTypeName} phiên bản {versionNo} chờ ban hành.',
  },
  CATALOG_ISSUED: {
    fr: 'FR-14',
    recipients: ['CATALOG_DRAFTER'],
    push: [],
    object: 'catalog_version',
    template: 'Danh mục chất lượng {workTypeCode} phiên bản {versionNo} đã ban hành.',
  },
  CATALOG_RETURNED: {
    fr: 'FR-14',
    recipients: ['CATALOG_DRAFTER'],
    push: [],
    object: 'catalog_version',
    template: 'Danh mục chất lượng {workTypeCode} phiên bản {versionNo} bị trả về: {reason}.',
  },
  CREW_LEADER_CHANGED: {
    fr: 'FR-07',
    recipients: ['NEW_CREW_LEADER', 'COORDINATORS_OF_CREW_TASKS'],
    push: [],
    object: 'crew',
    template: '{newLeaderName} là Tổ trưởng của {crewName} từ hôm nay.',
  },
  ACCOUNT_LOCKED_WITH_HOLDINGS: {
    fr: 'FR-02',
    recipients: ['MANAGERS_OF_HOLDINGS'],
    push: [],
    object: 'account',
    template: 'Tài khoản {accountName} đã khóa; người này đang giữ {holdingSummary} trong dự án. Xử lý tiếp: đổi Tổ trưởng, thay người phụ trách.',
  },
  SYNC_NOT_APPLIED: {
    fr: 'FR-53',
    recipients: ['RECORDER', 'AREA_COORDINATORS'],
    push: ['RECORDER', 'AREA_COORDINATORS'],
    object: 'task',
    template: '{kindLabel} ghi lúc {deviceTime} cho Công việc {taskCode} đã lưu nhưng không áp dụng được: {reason}.',
  },
} as const satisfies Record<string, EventDef>;

export type EventCode = keyof typeof EVENTS;
