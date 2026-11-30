# 13. Ma trận truy vết FR → lệnh, truy vấn → màn hình → kiểm thử

Tệp này sinh tự động bằng `pnpm --filter @vinacon/shared gen-docs`; không sửa tay.

| FR | Lệnh | Truy vấn | Màn hình | Kiểm thử |
|---|---|---|---|---|
| FR-01 | `AUTH_LOGIN`, `AUTH_LOGOUT` | `ME` | MH-C01, MH-C02 | TC-01 (`apps/api/src/test/tc-01.test.ts`) |
| FR-02 | `ACCOUNT_CREATE`, `ACCOUNT_UPDATE`, `ACCOUNT_LOCK`, `ACCOUNT_UNLOCK` | `ACCOUNTS`, `ACCOUNT_HOLDINGS` | MH-W01 | TC-02 (`apps/api/src/test/tc-02.test.ts`) |
| FR-03 | `AUTH_CHANGE_PASSWORD`, `ACCOUNT_RESET_PASSWORD` | — | MH-C02, MH-W01 | TC-03 (`apps/api/src/test/tc-03.test.ts`) |
| FR-04 | authz/authorize.ts, authz/scopes.ts (mọi lệnh, truy vấn) | `ME` | — | TC-04 (`apps/api/src/test/tc-04.test.ts`) |
| FR-05 | `CREW_CREATE`, `CREW_UPDATE`, `CREW_DEACTIVATE`, `CREW_REACTIVATE`, `TRADE_CREATE`, `TRADE_UPDATE`, `TRADE_DELETE` | `TRADES`, `ACCOUNT_OPTIONS`, `CREWS` | MH-W02 | TC-05 (`apps/api/src/test/tc-05.test.ts`) |
| FR-06 | `CREW_MEMBER_ADD`, `CREW_MEMBER_LEAVE`, `CREW_MEMBER_RETURN`, `CREW_MEMBER_EDIT` | `CREW_PROFILE`, `CREW_MEMBERS` | MH-W03, MH-M12 | TC-06 (`apps/api/src/test/tc-06.test.ts`) |
| FR-07 | `CREW_CHANGE_LEADER` | `ACCOUNT_OPTIONS`, `CREW_PROFILE` | MH-W03 | TC-07 (`apps/api/src/test/tc-07.test.ts`) |
| FR-08 | — | `CREWS`, `CREW_PROFILE` | MH-W02, MH-W03 | TC-08 (`apps/api/src/test/tc-08.test.ts`) |
| FR-09 | `PROJECT_CREATE`, `PROJECT_UPDATE`, `PROJECT_ACTIVATE`, `PROJECT_SUSPEND`, `PROJECT_RESUME`, `PROJECT_CLOSE`, `PROJECT_REOPEN`, `PROJECT_REPLACE_MANAGER` | `ACCOUNT_OPTIONS`, `PROJECTS`, `PROJECT` | MH-W04, MH-W06 | TC-09 (`apps/api/src/test/tc-09.test.ts`) |
| FR-10 | `SECTION_CREATE`, `SECTION_UPDATE`, `SECTION_SET_ACTIVE`, `SECTION_DELETE`, `AREA_CREATE`, `AREA_UPDATE`, `AREA_SET_ACTIVE`, `AREA_DELETE` | `PROJECT_STRUCTURE` | MH-W07 | TC-10 (`apps/api/src/test/tc-10.test.ts`) |
| FR-11 | `PROJECT_REPLACE_MANAGER`, `MEMBER_ADD`, `MEMBER_SET_AREAS`, `MEMBER_END` | `ACCOUNT_OPTIONS`, `PROJECT_MEMBERS` | MH-W04, MH-W08 | TC-11 (`apps/api/src/test/tc-11.test.ts`) |
| FR-12 | `PROJECT_CREW_ADD`, `PROJECT_CREW_REMOVE` | `PROJECT_CREWS` | MH-W09 | TC-12 (`apps/api/src/test/tc-12.test.ts`) |
| FR-13 | `WORK_TYPE_CREATE`, `WORK_TYPE_UPDATE`, `WORK_TYPE_COPY`, `WORK_TYPE_SET_ACTIVE`, `WORK_TYPE_DELETE` | `TRADES`, `WORK_TYPES`, `CATALOG_SOURCES` | MH-W11 | TC-13 (`apps/api/src/test/tc-13.test.ts`) |
| FR-14 | `CATALOG_DRAFT_CREATE`, `CATALOG_DRAFT_SAVE`, `CATALOG_DRAFT_DELETE`, `CATALOG_SUBMIT`, `CATALOG_ISSUE`, `CATALOG_RETURN` | `CATALOG_VERSIONS`, `CATALOG_VERSION` | MH-W12 | TC-14 (`apps/api/src/test/tc-14.test.ts`) |
| FR-15 | `THRESHOLD_UPDATE` | `PROJECT` | MH-W10 | TC-15 (`apps/api/src/test/tc-15.test.ts`) |
| FR-16 | `TASK_CREATE`, `TASK_UPDATE_DRAFT`, `TASK_DELETE`, `TASK_CLONE` | `TASK_TRACKING` | MH-W13, MH-W14 | TC-16 (`apps/api/src/test/tc-16.test.ts`) |
| FR-17 | `TASK_CREATE`, `TASK_SET_PREDECESSORS` | `TASK`, `TASK_PREDECESSOR_OPTIONS` | MH-W13, MH-W14 | TC-17 (`apps/api/src/test/tc-17.test.ts`) |
| FR-18 | `TASK_ASSIGN`, `REVIEW_REQUEST_DECIDE`, `TASK_REVOKE` | `CREW_LOAD` | MH-W15 | TC-18 (`apps/api/src/test/tc-18.test.ts`) |
| FR-19 | `TASK_ACCEPT` | `CATALOG_VERSION`, `MY_CREW_TASKS`, `TASK` | MH-M01, MH-M02 | TC-19 (`apps/api/src/test/tc-19.test.ts`) |
| FR-20 | `REVIEW_REQUEST_CREATE`, `REVIEW_REQUEST_WITHDRAW` | `REVIEW_REQUESTS` | MH-M01, MH-M02, MH-M09, MH-M18 | TC-20 (`apps/api/src/test/tc-20.test.ts`) |
| FR-21 | `REVIEW_REQUEST_DECIDE`, `TASK_REVOKE` | `REVIEW_REQUESTS` | MH-W16, MH-W17, MH-M18 | TC-21 (`apps/api/src/test/tc-21.test.ts`) |
| FR-22 | `CHECKLIST_SAVE` | `TASK_START_BLOCKERS` | MH-M03 | TC-22 (`apps/api/src/test/tc-22.test.ts`) |
| FR-23 | `INSPECTION_REQUEST_BEFORE`, `INSPECTION_REQUEST_WITHDRAW` | — | MH-M03, MH-M07 | TC-23 (`apps/api/src/test/tc-23.test.ts`) |
| FR-24 | `EXCEPTION_REQUEST`, `EXCEPTION_DECIDE`, `EXCEPTION_WITHDRAW` | `EXCEPTIONS` | MH-W16, MH-W18, MH-M01, MH-M02, MH-M03, MH-M04, MH-M19 | TC-24 (`apps/api/src/test/tc-24.test.ts`) |
| FR-25 | `TASK_START` | `MY_CREW_TASKS`, `TASK_START_BLOCKERS` | MH-M01, MH-M02 | TC-25 (`apps/api/src/test/tc-25.test.ts`) |
| FR-26 | `PROGRESS_UPDATE` | — | MH-M05 | TC-26 (`apps/api/src/test/tc-26.test.ts`) |
| FR-27 | `PROGRESS_UPDATE`, `DAILY_LOG_CREATE` | `DAILY_LOGS` | MH-W16, MH-M01, MH-M02, MH-M05, MH-M06 | TC-27 (`apps/api/src/test/tc-27.test.ts`) |
| FR-28 | `TASK_REPORT_DONE`, `TASK_WITHDRAW_DONE` | `MY_CREW_TASKS` | MH-M01, MH-M02 | TC-28 (`apps/api/src/test/tc-28.test.ts`) |
| FR-29 | `ISSUE_CREATE`, `ISSUE_MARK_EXTERNAL` | `ISSUES` | MH-W19, MH-M07, MH-M11 | TC-29 (`apps/api/src/test/tc-29.test.ts`) |
| FR-30 | `ISSUE_ACCEPT`, `ISSUE_ESCALATE` | `ISSUES`, `ISSUE` | MH-W19, MH-M10 | TC-30 (`apps/api/src/test/tc-30.test.ts`) |
| FR-31 | `ISSUE_RESOLVE`, `ISSUE_CONFIRM_CLOSE`, `ISSUE_REJECT_RESOLUTION`, `ISSUE_MARK_EXTERNAL` | `ISSUES`, `ISSUE` | MH-W19, MH-M10 | TC-31 (`apps/api/src/test/tc-31.test.ts`) |
| FR-32 | jobs/escalate-issues.ts | — | MH-C03 | TC-32 (`apps/api/src/test/tc-32.test.ts`) |
| FR-33 | — | `TASK_TRACKING`, `TASK` | MH-W13, MH-W16, MH-M17 | TC-33 (`apps/api/src/test/tc-33.test.ts`) |
| FR-34 | `REVIEW_REQUEST_DECIDE`, `TASK_CHANGE_PLAN` | — | MH-W16 | TC-34 (`apps/api/src/test/tc-34.test.ts`) |
| FR-35 | `TASK_SUSPEND`, `TASK_RESUME` | — | MH-W16, MH-M02 | TC-35 (`apps/api/src/test/tc-35.test.ts`) |
| FR-36 | `TASK_CANCEL` | `TASK_DEPENDENTS` | MH-W16 | TC-36 (`apps/api/src/test/tc-36.test.ts`) |
| FR-37 | — | `INSPECTION_QUEUE` | MH-W20, MH-M07, MH-M13 | TC-37 (`apps/api/src/test/tc-37.test.ts`) |
| FR-38 | `PHOTO_UPLOAD`, `INSPECTION_RECORD` | `INSPECTION_REQUEST`, `INSPECTION`, `PHOTO` | MH-M14, MH-M15 | TC-38 (`apps/api/src/test/tc-38.test.ts`) |
| FR-39 | `TASK_REPORT_FIXED`, `INSPECTION_RECORD` | `INSPECTION_REQUEST`, `INSPECTION` | MH-M07, MH-M14 | TC-39 (`apps/api/src/test/tc-39.test.ts`) |
| FR-40 | `INSPECTION_RECORD` | — | MH-C03 | TC-40 (`apps/api/src/test/tc-40.test.ts`) |
| FR-41 | `CREW_REPORT_SUBMIT` | `CREW_REPORT_PREFILL` | MH-W16, MH-M08 | TC-41 (`apps/api/src/test/tc-41.test.ts`) |
| FR-42 | `TASK_REQUEST_REVISION`, `TASK_CONFIRM_COMPLETE`, `INSPECTION_REQUEST_SUPPLEMENTARY` | `TASK`, `TASK_COMPLETE_BLOCKERS` | MH-W16, MH-M02 | TC-42 (`apps/api/src/test/tc-42.test.ts`) |
| FR-43 | `TASK_REOPEN` | `TASK`, `TASK_TIMELINE`, `TASK_DEPENDENTS` | MH-W16 | TC-43 (`apps/api/src/test/tc-43.test.ts`) |
| FR-44 | — | `INSPECTION_QUEUE`, `OVERVIEW` | MH-W21, MH-M16 | TC-44 (`apps/api/src/test/tc-44.test.ts`) |
| FR-45 | — | `REPORT_PROGRESS` | MH-W22 | TC-45 (`apps/api/src/test/tc-45.test.ts`) |
| FR-46 | — | `REPORT_QUALITY` | MH-W23 | TC-46 (`apps/api/src/test/tc-46.test.ts`) |
| FR-47 | — | `REPORT_ISSUES` | MH-W24 | TC-47 (`apps/api/src/test/tc-47.test.ts`) |
| FR-48 | — | `TASK_TRACKING`, `TASK_TIMELINE`, `INSPECTION` | MH-W25, MH-M02 | TC-48 (`apps/api/src/test/tc-48.test.ts`) |
| FR-49 | — | `AUDIT_LOG` | MH-W05 | TC-49 (`apps/api/src/test/tc-49.test.ts`) |
| FR-50 | — | `EXPORT_EXCEL`, `EXPORT_INSPECTION_PDF`, `EXPORT_TASK_FORM_PDF` | MH-W16, MH-W21, MH-W22, MH-W23, MH-W24 | TC-50 (`apps/api/src/test/tc-50.test.ts`) |
| FR-51 | `AUTH_SET_PUSH_TOKEN`, `NOTIFICATION_MARK_READ`, `NOTIFICATION_MARK_ALL_READ` | `NOTIFICATIONS` | MH-C03 | TC-51 (`apps/api/src/test/tc-51.test.ts`) |
| FR-52 | Trigger fn_audit trong CSDL (tự động) | — | MH-W05 | TC-52 (`apps/api/src/test/tc-52.test.ts`) |
| FR-53 | `PROGRESS_UPDATE`, `TASK_REPORT_DONE`, `TASK_REPORT_FIXED`, `ISSUE_CREATE`, `PHOTO_UPLOAD`, `INSPECTION_RECORD` | — | MH-M20 | TC-53 (`apps/api/src/test/tc-53.test.ts`) |

## Nút bảng 4.1 → lệnh

| Nút | Vai trò | Kênh | Trạng thái | Lệnh | Màn hình |
|---|---|---|---|---|---|
| Giao Tổ | Điều phối viên | W | 1 trạng thái | `TASK_ASSIGN` | MH-W15 |
| Sửa | Điều phối viên | W | 1 trạng thái | `TASK_UPDATE_DRAFT` | MH-W14 |
| Xóa | Điều phối viên | W | 1 trạng thái | `TASK_DELETE` |  |
| Đổi lịch, hạn, nội dung | Điều phối viên | W | 9 trạng thái | `TASK_CHANGE_PLAN` |  |
| Việc tiền nhiệm | Điều phối viên | W | 3 trạng thái | `TASK_SET_PREDECESSORS` | MH-W14 |
| Nhân bản | Điều phối viên | W | 11 trạng thái | `TASK_CLONE` | MH-W14 |
| Thu hồi | Điều phối viên | W | 4 trạng thái | `TASK_REVOKE` |  |
| Xét yêu cầu xem xét | Điều phối viên | W+M | 4 trạng thái | `REVIEW_REQUEST_DECIDE` | MH-W17 |
| Tạm dừng | Điều phối viên | W+M | 5 trạng thái | `TASK_SUSPEND` |  |
| Tiếp tục | Điều phối viên | W+M | 1 trạng thái | `TASK_RESUME` |  |
| Gửi báo cáo thay | Điều phối viên | W+M | 1 trạng thái | `CREW_REPORT_SUBMIT` | MH-M08 |
| Xác nhận Hoàn tất | Điều phối viên | W+M | 1 trạng thái | `TASK_CONFIRM_COMPLETE` |  |
| Yêu cầu xem lại | Điều phối viên | W+M | 1 trạng thái | `TASK_REQUEST_REVISION` |  |
| Yêu cầu kiểm bổ sung | Điều phối viên | W+M | 1 trạng thái | `INSPECTION_REQUEST_SUPPLEMENTARY` |  |
| Duyệt, Không duyệt ngoại lệ | Quản lý dự án | W+M | 2 trạng thái | `EXCEPTION_DECIDE` | MH-W18 |
| Hủy Công việc | Quản lý dự án | W | 9 trạng thái | `TASK_CANCEL` |  |
| Mở lại | Quản lý dự án | W | 1 trạng thái | `TASK_REOPEN` |  |
| Tiếp nhận | Tổ trưởng | M | 1 trạng thái | `TASK_ACCEPT` |  |
| Bắt đầu | Tổ trưởng | M | 1 trạng thái | `TASK_START` |  |
| Rà điều kiện | Tổ trưởng | M | 1 trạng thái | (điều hướng) | MH-M03 |
| Yêu cầu kiểm mốc | Tổ trưởng | M | 1 trạng thái | `INSPECTION_REQUEST_BEFORE` | MH-M03 |
| Rút yêu cầu kiểm | Tổ trưởng | M | 1 trạng thái | `INSPECTION_REQUEST_WITHDRAW` |  |
| Cập nhật tiến độ | Tổ trưởng | M | 2 trạng thái | `PROGRESS_UPDATE` | MH-M05 |
| Báo Thi công xong | Tổ trưởng | M | 1 trạng thái | `TASK_REPORT_DONE` |  |
| Rút lại | Tổ trưởng | M | 1 trạng thái | `TASK_WITHDRAW_DONE` |  |
| Đã khắc phục | Tổ trưởng | M | 1 trạng thái | `TASK_REPORT_FIXED` |  |
| Xem lỗi | Tổ trưởng | M | 1 trạng thái | (điều hướng) | MH-M07 |
| Gửi báo cáo cấp tổ | Tổ trưởng | M | 1 trạng thái | `CREW_REPORT_SUBMIT` | MH-M08 |
| Yêu cầu xem xét | Tổ trưởng | M | 4 trạng thái | `REVIEW_REQUEST_CREATE` | MH-M09 |
| Rút yêu cầu xem xét | Tổ trưởng | M | 4 trạng thái | `REVIEW_REQUEST_WITHDRAW` |  |
| Xin ngoại lệ | Tổ trưởng, Điều phối viên | M | 2 trạng thái | `EXCEPTION_REQUEST` | MH-M04 |
| Rút yêu cầu | Tổ trưởng | M | 2 trạng thái | `EXCEPTION_WITHDRAW` | MH-M03 |
| Ghi kết quả | QC | M | 4 trạng thái | `INSPECTION_RECORD` | MH-M14 |
| Ghi nhật ký | Tổ trưởng | M | 8 trạng thái | `DAILY_LOG_CREATE` | MH-M06 |
| Ghi nhật ký | Điều phối viên | W+M | 9 trạng thái | `DAILY_LOG_CREATE` | MH-M06 |
| Ghi vướng mắc | Tổ trưởng, QC | M | 8 trạng thái | `ISSUE_CREATE` | MH-M11 |
| Ghi vướng mắc | Điều phối viên | W+M | 9 trạng thái | `ISSUE_CREATE` | MH-M11 |

## Màn hình → lệnh, truy vấn

| Màn hình | Tên | Kênh | Vai trò | Đường dẫn | Truy vấn | Lệnh |
|---|---|---|---|---|---|---|
| MH-C01 | Đăng nhập | W+M | QTV, QLDA, ĐPV, QC, TT | `/login` |  | AUTH_LOGIN |
| MH-C02 | Tài khoản của tôi | W+M | QTV, QLDA, ĐPV, QC, TT | `/account` | ME | AUTH_CHANGE_PASSWORD, AUTH_LOGOUT, AUTH_LOGIN |
| MH-C03 | Thông báo | W+M | QTV, QLDA, ĐPV, QC, TT | `/notifications` | NOTIFICATIONS | NOTIFICATION_MARK_READ, NOTIFICATION_MARK_ALL_READ |
| MH-W01 | Tài khoản | W | QTV | `/web/accounts` | ACCOUNTS, ACCOUNT_HOLDINGS, PROJECTS | ACCOUNT_CREATE, ACCOUNT_UPDATE, ACCOUNT_LOCK, ACCOUNT_UNLOCK, ACCOUNT_RESET_PASSWORD |
| MH-W02 | Tổ | W | QTV, QLDA, ĐPV | `/web/crews` | CREWS, TRADES, ACCOUNT_OPTIONS | CREW_CREATE, CREW_UPDATE, CREW_DEACTIVATE, CREW_REACTIVATE, TRADE_CREATE, TRADE_UPDATE, TRADE_DELETE |
| MH-W03 | Hồ sơ Tổ | W | QTV, QLDA, ĐPV | `/web/crews/[crewId]` | CREW_PROFILE, ACCOUNT_OPTIONS | CREW_CHANGE_LEADER, CREW_MEMBER_ADD, CREW_MEMBER_LEAVE, CREW_MEMBER_RETURN, CREW_MEMBER_EDIT |
| MH-W04 | Danh sách dự án | W | QTV | `/web/projects` | PROJECTS, PROJECT_MEMBERS, ACCOUNT_OPTIONS | PROJECT_CREATE, PROJECT_REPLACE_MANAGER |
| MH-W05 | Lịch sử thay đổi | W | QTV, QLDA, ĐPV | `/web/audit-log` | AUDIT_LOG, PROJECTS |  |
| MH-W06 | Thông tin dự án | W | QLDA | `/web/p/[projectId]/info` | PROJECT | PROJECT_UPDATE, PROJECT_ACTIVATE, PROJECT_SUSPEND, PROJECT_RESUME, PROJECT_CLOSE, PROJECT_REOPEN |
| MH-W07 | Hạng mục và khu vực | W | QLDA | `/web/p/[projectId]/structure` | PROJECT_STRUCTURE | SECTION_CREATE, SECTION_UPDATE, SECTION_SET_ACTIVE, SECTION_DELETE, AREA_CREATE, AREA_UPDATE, AREA_SET_ACTIVE, AREA_DELETE |
| MH-W08 | Thành viên dự án và khu vực phụ trách | W | QLDA | `/web/p/[projectId]/members` | PROJECT_MEMBERS, PROJECT_STRUCTURE, ACCOUNT_OPTIONS | MEMBER_ADD, MEMBER_SET_AREAS, MEMBER_END |
| MH-W09 | Tổ tham gia dự án | W | QLDA | `/web/p/[projectId]/crews` | PROJECT_CREWS, CREWS | PROJECT_CREW_ADD, PROJECT_CREW_REMOVE |
| MH-W10 | Cấu hình ngưỡng | W | QLDA | `/web/p/[projectId]/thresholds` | PROJECT | THRESHOLD_UPDATE |
| MH-W11 | Loại công việc | W | QC, QLDA | `/web/p/[projectId]/work-types` | WORK_TYPES, CATALOG_SOURCES, TRADES | WORK_TYPE_CREATE, WORK_TYPE_UPDATE, WORK_TYPE_COPY, WORK_TYPE_SET_ACTIVE, WORK_TYPE_DELETE |
| MH-W12 | Danh mục chất lượng | W | QC, QLDA | `/web/p/[projectId]/work-types/[workTypeId]` | CATALOG_VERSIONS, CATALOG_VERSION | CATALOG_DRAFT_CREATE, CATALOG_DRAFT_SAVE, CATALOG_DRAFT_DELETE, CATALOG_SUBMIT, CATALOG_ISSUE, CATALOG_RETURN |
| MH-W13 | Theo dõi Công việc | W | ĐPV, QLDA | `/web/p/[projectId]/tasks` | TASK_TRACKING, TASK, PROJECT_STRUCTURE, WORK_TYPES, PROJECT_CREWS | TASK_DELETE |
| MH-W14 | Lập, sửa Công việc | W | ĐPV | `/web/p/[projectId]/tasks/edit` | PROJECT_STRUCTURE, WORK_TYPES, TASK, TASK_TRACKING, TASK_PREDECESSOR_OPTIONS | TASK_CREATE, TASK_UPDATE_DRAFT, TASK_DELETE, TASK_CLONE, TASK_SET_PREDECESSORS |
| MH-W15 | Giao Công việc cho Tổ | W | ĐPV | `/web/p/[projectId]/assign` | TASK_TRACKING, TASK, CREW_LOAD | TASK_ASSIGN |
| MH-W16 | Chi tiết Công việc | W | ĐPV, QLDA, QC | `/web/p/[projectId]/tasks/[taskId]` | TASK, TASK_TRACKING, TASK_TIMELINE, TASK_COMPLETE_BLOCKERS, TASK_DEPENDENTS, ISSUES, INSPECTION, CREW_REPORT_PREFILL, EXPORT_INSPECTION_PDF, EXPORT_TASK_FORM_PDF | TASK_REVOKE, TASK_CHANGE_PLAN, TASK_SUSPEND, TASK_RESUME, TASK_CANCEL, TASK_REOPEN, TASK_CONFIRM_COMPLETE, TASK_REQUEST_REVISION, INSPECTION_REQUEST_SUPPLEMENTARY, CREW_REPORT_SUBMIT, EXCEPTION_DECIDE, DAILY_LOG_CREATE, ISSUE_CREATE |
| MH-W17 | Yêu cầu xem xét | W | ĐPV | `/web/p/[projectId]/review-requests` | REVIEW_REQUESTS, CREW_LOAD | REVIEW_REQUEST_DECIDE |
| MH-W18 | Danh sách ngoại lệ | W | QLDA, ĐPV | `/web/p/[projectId]/exceptions` | EXCEPTIONS | EXCEPTION_DECIDE |
| MH-W19 | Vướng mắc | W | ĐPV, QLDA | `/web/p/[projectId]/issues` | ISSUES, ISSUE | ISSUE_CREATE, ISSUE_ACCEPT, ISSUE_ESCALATE, ISSUE_RESOLVE, ISSUE_CONFIRM_CLOSE, ISSUE_REJECT_RESOLUTION, ISSUE_MARK_EXTERNAL |
| MH-W20 | Hàng chờ kiểm | W | QC | `/web/p/[projectId]/inspection-queue` | INSPECTION_QUEUE |  |
| MH-W21 | Bảng tổng quan dự án | W | QLDA, ĐPV, QC | `/web/p/[projectId]/overview` | OVERVIEW, PROJECT_STRUCTURE, INSPECTION_QUEUE, EXPORT_EXCEL |  |
| MH-W22 | Báo cáo tiến độ | W | QLDA, ĐPV | `/web/p/[projectId]/reports/progress` | REPORT_PROGRESS, DAILY_LOGS, PROJECT_STRUCTURE, PROJECT_CREWS, WORK_TYPES, EXPORT_EXCEL |  |
| MH-W23 | Báo cáo chất lượng | W | QLDA, ĐPV, QC | `/web/p/[projectId]/reports/quality` | REPORT_QUALITY, PROJECT_STRUCTURE, PROJECT_CREWS, WORK_TYPES, EXPORT_EXCEL, EXPORT_INSPECTION_PDF |  |
| MH-W24 | Báo cáo vướng mắc | W | QLDA, ĐPV | `/web/p/[projectId]/reports/issues` | REPORT_ISSUES, PROJECT_STRUCTURE, PROJECT_CREWS, EXPORT_EXCEL |  |
| MH-W25 | Truy vết Công việc | W | QLDA, ĐPV, QC | `/web/p/[projectId]/trace` | TASK_TRACKING, TASK_TIMELINE, INSPECTION, EXPORT_INSPECTION_PDF |  |
| MH-M01 | Công việc của Tổ | M | TT | `/m/p/[projectId]/crew-tasks` | MY_CREW_TASKS | TASK_ACCEPT, TASK_START, TASK_REPORT_DONE, TASK_REPORT_FIXED, TASK_WITHDRAW_DONE, REVIEW_REQUEST_CREATE, REVIEW_REQUEST_WITHDRAW, INSPECTION_REQUEST_WITHDRAW, EXCEPTION_REQUEST, EXCEPTION_WITHDRAW |
| MH-M02 | Chi tiết Công việc (Mobile) | M | TT, ĐPV, QLDA, QC | `/m/tasks/[taskId]` | TASK, TASK_TIMELINE, TASK_COMPLETE_BLOCKERS | TASK_ACCEPT, TASK_START, TASK_REPORT_DONE, TASK_REPORT_FIXED, TASK_WITHDRAW_DONE, TASK_SUSPEND, TASK_RESUME, TASK_CONFIRM_COMPLETE, TASK_REQUEST_REVISION, REVIEW_REQUEST_CREATE, REVIEW_REQUEST_WITHDRAW, INSPECTION_REQUEST_SUPPLEMENTARY, EXCEPTION_REQUEST, EXCEPTION_DECIDE, EXCEPTION_WITHDRAW |
| MH-M03 | Rà điều kiện bắt đầu | M | TT | `/m/tasks/[taskId]/checklist` | TASK, TASK_START_BLOCKERS | CHECKLIST_SAVE, INSPECTION_REQUEST_BEFORE, INSPECTION_REQUEST_WITHDRAW, EXCEPTION_REQUEST, EXCEPTION_WITHDRAW |
| MH-M04 | Xin ngoại lệ điều kiện bắt đầu | M | TT, ĐPV | `/m/tasks/[taskId]/exception` | TASK, TASK_START_BLOCKERS | EXCEPTION_REQUEST |
| MH-M05 | Cập nhật tiến độ | M | TT | `/m/tasks/[taskId]/progress` | TASK | PROGRESS_UPDATE |
| MH-M06 | Ghi nhật ký | M | TT, ĐPV | `/m/tasks/[taskId]/log` | TASK | DAILY_LOG_CREATE |
| MH-M07 | Chi tiết lần kiểm | M | TT, QC | `/m/inspections/[inspectionId]` | INSPECTION, PHOTO | TASK_REPORT_FIXED, INSPECTION_REQUEST_BEFORE |
| MH-M08 | Gửi báo cáo cấp tổ | M | TT, ĐPV | `/m/tasks/[taskId]/crew-report` | CREW_REPORT_PREFILL | CREW_REPORT_SUBMIT |
| MH-M09 | Yêu cầu xem xét | M | TT | `/m/tasks/[taskId]/review-request` | TASK | REVIEW_REQUEST_CREATE, REVIEW_REQUEST_WITHDRAW |
| MH-M10 | Vướng mắc | M | TT, QC, ĐPV, QLDA | `/m/p/[projectId]/issues` | ISSUES, ISSUE | ISSUE_ACCEPT, ISSUE_ESCALATE, ISSUE_RESOLVE, ISSUE_CONFIRM_CLOSE, ISSUE_REJECT_RESOLUTION, ISSUE_MARK_EXTERNAL |
| MH-M11 | Ghi vướng mắc | M | TT, QC, ĐPV | `/m/tasks/[taskId]/issue-new` | TASK | ISSUE_CREATE |
| MH-M12 | Thành viên Tổ | M | TT | `/m/crews/[crewId]/members` | CREW_MEMBERS | CREW_MEMBER_ADD, CREW_MEMBER_LEAVE, CREW_MEMBER_RETURN |
| MH-M13 | Hàng chờ kiểm | M | QC | `/m/p/[projectId]/inspection-queue` | INSPECTION_QUEUE |  |
| MH-M14 | Thực hiện kiểm | M | QC | `/m/inspection-requests/[requestId]` | INSPECTION_REQUEST | INSPECTION_RECORD, ISSUE_CREATE |
| MH-M15 | Chụp ảnh kiểm | M | QC | `/m/inspection-requests/[requestId]/camera` |  | PHOTO_UPLOAD |
| MH-M16 | Tổng quan (Mobile) | M | QLDA, ĐPV, QC | `/m/p/[projectId]/overview` | OVERVIEW, PROJECT_STRUCTURE |  |
| MH-M17 | Theo dõi Công việc (Mobile) | M | ĐPV, QLDA | `/m/p/[projectId]/tasks` | TASK_TRACKING, PROJECT_STRUCTURE |  |
| MH-M18 | Yêu cầu xem xét | M | ĐPV, TT | `/m/p/[projectId]/review-requests` | REVIEW_REQUESTS | REVIEW_REQUEST_DECIDE |
| MH-M19 | Danh sách ngoại lệ | M | QLDA, ĐPV, TT | `/m/p/[projectId]/exceptions` | EXCEPTIONS | EXCEPTION_DECIDE |
| MH-M20 | Mục chờ gửi | M | TT, QC | `/m/outbox` |  |  |
