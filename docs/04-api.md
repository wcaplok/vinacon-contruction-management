# 04. API

Mục 1–5 là quy ước viết tay; mục 6 sinh tự động từ `packages/shared/src/commands.ts`, `queries.ts` bằng `pnpm --filter @vinacon/shared gen-docs`. Khi lệch, mã trong `packages/shared` thắng.

## 1. Quy ước chung

| Mục | Quy ước |
|---|---|
| Gốc | `https://<máy chủ>/api/v1` |
| Định dạng | JSON UTF-8; khóa camelCase; ngày `yyyy-mm-dd` (ngày theo giờ Việt Nam); thời điểm ISO 8601 có múi giờ |
| Header bắt buộc | `Authorization: Bearer <mã phiên>` (trừ đăng nhập); `X-Channel: WEB` hoặc `MOBILE` (phải khớp kênh của phiên); `X-App-Version` (phiên bản ứng dụng, để ghi log) |
| Đọc | Chỉ `GET`, theo `QUERIES`. Tham số ở đường dẫn và chuỗi truy vấn |
| Ghi | Theo `COMMANDS`: `POST`, `PUT`, `PATCH`, `DELETE`. Đầu vào = tham số đường dẫn + thân JSON |
| Kết quả lệnh | `CommandResult` (`dto.ts`): `{ ok: true, id, applied?, notAppliedReason?, duplicate?, data? }` |
| Phân trang | Danh sách dài nhận `page` (từ 1), `pageSize` (≤ 200, mặc định 50); trả `{ items, total }` |
| Sắp xếp mặc định | Tài khoản, Tổ, Dự án Web, Loại công việc và truy vấn Công việc Web không chọn thẻ ưu tiên thời điểm tạo mới nhất, sau đó ID giảm dần. Theo dõi theo thẻ giữ thứ tự của từng nhóm đang xử lý và đã xử lý. Danh sách Loại công việc dùng để chọn (`onlyUsable`) theo mã. Hàng chờ kiểm ưu tiên yêu cầu chưa tạm dừng, mốc trước thi công rồi thời điểm vào hàng. Thông báo ưu tiên mới nhất. |
| CORS | Chỉ cho miền của bản Web (biến `WEB_ORIGIN`) |
| Giới hạn | `AUTH_LOGIN` tối đa 10 lần/phút/IP (ngoài khóa 5 lần sai của NFR-12) |
| Kích thước | Thân JSON ≤ 1 MB; ảnh ≤ 1 MB mỗi tệp (NFR-04) |

## 2. Phiên làm việc

`GET` của truy vấn `NOTIFICATIONS` hỗ trợ thương lượng nội dung qua `Accept: text/event-stream`. Vẫn xác thực Bearer token, kiểm kênh và `authorize` như yêu cầu JSON; không thêm đường dẫn hay khóa đầu vào. Luồng trả các khung `data: {"queries":[<mã truy vấn>],"projectIds":[<dự án được phép>]}` để thiết bị xóa bộ nhớ đệm, không chứa nội dung nghiệp vụ. Khung đầu làm mới một lần sau kết nối; heartbeat là dòng chú thích SSE, kiểm tra phiên nhưng không gia hạn phiên. Thiết bị vẫn gọi các truy vấn JSON đã có để nhận dữ liệu theo quyền hiện tại. Mất kết nối có thể bỏ lỡ tín hiệu; không dùng luồng này làm nhật ký nghiệp vụ.

- Đăng nhập trả `{ token, me }`. App lưu `token`: Mobile bằng `expo-secure-store`; Web bằng `localStorage` (bản Web chỉ dùng trên máy văn phòng; phiên Web tự hết hạn sau 8 giờ không thao tác).
- Mỗi yêu cầu của phiên Web đẩy `expires_at` thêm 8 giờ. Phiên Mobile không hết hạn (NFR-12).
- Phiên bị kết thúc (khóa tài khoản, đặt lại mật khẩu, đăng xuất ở nơi khác) trả 401 `UNAUTHENTICATED`, câu `MESSAGES.SESSION_ENDED`; hết hạn trả 401 `SESSION_EXPIRED`, câu `MESSAGES.SESSION_EXPIRED`.
- Ngoại lệ duy nhất (FR-53 (5)): phiên Mobile kết thúc vì `ACCOUNT_LOCKED` vẫn được gửi các lệnh ngoại tuyến có `deviceTime` trước `account.locked_at`; máy chủ lưu dữ liệu, không áp dụng chuyển trạng thái (docs/07 mục 4).

## 3. Lỗi

Mọi lỗi có dạng `ErrorBody` (`errors.ts`):

```json
{ "error": { "code": "BLOCKED", "rule": "FR-25", "message": "Chưa bắt đầu được K1-002 Đổ bê tông móng Khu 1. Còn thiếu 3 điều kiện.",
             "blockers": [ { "kind": "CHECKLIST", "refId": 31, "description": "Hố đào có rào chắn", "todo": "Rà lại điều kiện", "screen": "MH-M03" } ] } }
```

Đổi lỗi CSDL (`apps/api/src/db/errors.ts`):

| Lỗi PostgreSQL | Mã API | Cách soạn câu |
|---|---|---|
| `check_violation` có thông điệp `[FR-25] …` từ `fail()` | `BLOCKED` | Đọc lại `start_blockers(taskId)` trong giao dịch chỉ đọc mới, mỗi dòng thành `Blocker` (mẫu 4.3) |
| `[RL-17] …` | `BLOCKED` | Đọc lại `complete_blockers(taskId, actor)` |
| `[FR-05] …` khi ngừng hoạt động Tổ | `BLOCKED` | `crew_open_tasks(crewId)` |
| `[FR-12] …` khi rút Tổ | `BLOCKED` | `project_crew_open_tasks(projectId, crewId)` |
| `[FR-09] Còn … Công việc mở …` | `BLOCKED` | Danh sách Công việc mở, vướng mắc chưa đóng của dự án |
| `[FR-11] …`, `[FR-17] …` (vòng chờ nhau) | `BLOCKED` | Một dòng với thông điệp của CSDL (đã có tên khu vực, các Công việc trong vòng) |
| `[<mã khác>] <câu>` | `RULE` | `rule` = mã, `message` = câu sau dấu `]` |
| `unique_violation` (23505) | `CONFLICT` | Theo bảng câu của ràng buộc dưới |
| `check_violation` tên `ck_…` (23514) | `VALIDATION` | Theo bảng câu của ràng buộc; `fields` trỏ ô liên quan nếu biết |
| `foreign_key_violation` (23503) khi xóa | `RULE` | "Đối tượng đã được dùng, không xóa được; dùng Ngừng dùng" (GD-06) |
| `insufficient_privilege` (42501) | `RULE` | `rule = 'NFR-16'`, "Bản ghi này không sửa, không xóa được" |
| `40001`, `40P01` | — | Thử lại tối đa 2 lần rồi `CONFLICT` "Dữ liệu vừa thay đổi, thử lại" |
| Khác | `INTERNAL` | "Lỗi máy chủ"; ghi log đầy đủ, không trả chi tiết |

Câu cho các ràng buộc hay gặp (`db/errors.ts` giữ bảng này):

| Ràng buộc | Câu |
|---|---|
| `uq_account_phone` | Số điện thoại đã thuộc tài khoản khác |
| `uq_crew_code`, `uq_project_code`, `uq_section_code`, `uq_area_code`, `uq_work_type_code` | Mã đã có, chọn mã khác |
| `uq_member_active` | Người này đã có vai trò này trong dự án |
| `uq_project_crew_active` | Tổ đã ở trong dự án |
| `uq_crew_one_leader` | Tổ đã có Tổ trưởng hiệu lực |
| `uq_assignment_active` | Công việc đang được giao cho một Tổ |
| `uq_review_pending` | Công việc đã có yêu cầu xem xét đang chờ xét |
| `uq_ir_open` | Mốc này đã có yêu cầu kiểm đang chờ |
| `uq_catalog_one_open` | Loại công việc đã có một bản Nháp hoặc bản Chờ ban hành |
| `uq_task_code` | Mã Công việc vừa bị cấp trùng, lưu lại lần nữa |
| `uq_pu_client`, `uq_log_client`, `uq_issue_client`, `uq_insp_client`, `uq_photo_client`, `uq_history_client` | Không phải lỗi: lệnh ngoại tuyến gửi lại → trả `duplicate: true` (docs/07) |
| `ck_task_dates` | Hạn không được trước ngày bắt đầu |
| `ck_crit_defect` | Tiêu chí Không đạt phải có mô tả lỗi; tiêu chí Đạt không ghi mô tả |
| `ck_report_backlog` | Ghi nội dung tồn đọng |
| `ck_rr_response` | Ghi phản hồi khi xét yêu cầu |
| `ck_ex_rejected_note` | Không duyệt phải ghi ý kiến |
| `ck_photo_size` | Ảnh quá 1 MB |
| `ck_threshold_positive` | Giá trị ngưỡng phải là số dương |

Lỗi kiểm dữ liệu vào (zod) trả `VALIDATION` với `fields` = { đường dẫn ô: câu lỗi } (câu lấy từ `schemas.ts`).

## 4. Lệnh ghi khi mất kết nối

Bốn loại (`offline: true`): cập nhật tiến độ `PROGRESS_UPDATE`; Báo Thi công xong, Đã khắc phục `TASK_REPORT_DONE`, `TASK_REPORT_FIXED`; ghi vướng mắc `ISSUE_CREATE`; kết quả kiểm `INSPECTION_RECORD` (kèm `PHOTO_UPLOAD`). Thân có `clientUuid` (UUID v4 sinh trên máy lúc ghi) và `deviceTime`. Gửi lại cùng `clientUuid` không tạo bản trùng, trả `{ ok: true, duplicate: true }`. Áp dụng được hay không trả ở `applied`. Chi tiết docs/07.

## 5. Tệp

| Điểm cuối | Kiểu | Ghi chú |
|---|---|---|
| `POST /photos` | `multipart/form-data`: `file`, `clientUuid` | Trả `{ fileKey, sha256, sizeBytes, mimeType }` |
| `GET /photos/:fileKey` | ảnh | Kiểm quyền theo Công việc của lần kiểm; `Cache-Control: private, max-age=86400` |
| `GET /projects/:projectId/exports/:report` | `.xlsx` | Cùng tham số lọc với báo cáo đang xem |
| `GET /inspections/:inspectionId/pdf` | `.pdf` | Phiếu kết quả của một lần kiểm |

## 6. Danh mục điểm cuối

<!-- SINH TỰ ĐỘNG: BẮT ĐẦU -->

### 6.1 Lệnh (97)

| Mã | Tên | Phương thức, đường dẫn | Ai, kênh, phạm vi | FR | Đầu vào | app.action | Sự kiện | Ngoại tuyến |
|---|---|---|---|---|---|---|---|---|
| `AUTH_LOGIN` | Đăng nhập | `POST /auth/login` | Không cần đăng nhập | FR-01 | phone, password, channel, devicePlatform?, pushToken? | LOGIN |  |  |
| `AUTH_LOGOUT` | Đăng xuất | `POST /auth/logout` | Mọi người dùng | FR-01 |  | LOGOUT |  |  |
| `AUTH_CHANGE_PASSWORD` | Đổi mật khẩu | `POST /auth/change-password` | Mọi người dùng | FR-03 | currentPassword, newPassword, confirmPassword | CHANGE_PASSWORD |  |  |
| `AUTH_SET_PUSH_TOKEN` | Cập nhật mã nhận thông báo đẩy | `POST /auth/push-token` | Mọi người dùng | FR-51 | devicePlatform, pushToken | SET_PUSH_TOKEN |  |  |
| `ACCOUNT_CREATE` | Tạo tài khoản | `POST /accounts` | QTV W (COMPANY) | FR-02 | fullName, phone, email?, jobTitle?, isAdmin? | ACCOUNT_CREATE |  |  |
| `ACCOUNT_UPDATE` | Sửa tài khoản | `PATCH /accounts/:accountId` | QTV W (COMPANY) | FR-02 | accountId, fullName?, phone?, email?, jobTitle?, isAdmin? | ACCOUNT_UPDATE |  |  |
| `ACCOUNT_LOCK` | Khóa tài khoản | `POST /accounts/:accountId/lock` | QTV W (COMPANY) | FR-02 | accountId, reason | ACCOUNT_LOCK | ACCOUNT_LOCKED_WITH_HOLDINGS, ISSUE_TRANSFERRED |  |
| `ACCOUNT_UNLOCK` | Mở khóa tài khoản | `POST /accounts/:accountId/unlock` | QTV W (COMPANY) | FR-02 | accountId | ACCOUNT_UNLOCK |  |  |
| `ACCOUNT_RESET_PASSWORD` | Đặt lại mật khẩu | `POST /accounts/:accountId/reset-password` | QTV W (COMPANY) | FR-03 | accountId | ACCOUNT_RESET_PASSWORD |  |  |
| `CREW_CREATE` | Tạo Tổ | `POST /crews` | QTV W (COMPANY) | FR-05 | code, name, tradeId, leaderAccountId, note? | CREW_CREATE |  |  |
| `CREW_UPDATE` | Sửa Tổ | `PATCH /crews/:crewId` | QTV W (COMPANY) | FR-05 | crewId, name?, tradeId?, note? | CREW_UPDATE |  |  |
| `CREW_DEACTIVATE` | Ngừng hoạt động Tổ | `POST /crews/:crewId/deactivate` | QTV W (COMPANY) | FR-05 | crewId | CREW_DEACTIVATE |  |  |
| `CREW_REACTIVATE` | Kích hoạt lại Tổ | `POST /crews/:crewId/reactivate` | QTV W (COMPANY) | FR-05 | crewId | CREW_REACTIVATE |  |  |
| `TRADE_CREATE` | Thêm nghề | `POST /trades` | QTV W (COMPANY) | FR-05 | name | TRADE_CREATE |  |  |
| `TRADE_UPDATE` | Sửa nghề | `PATCH /trades/:tradeId` | QTV W (COMPANY) | FR-05 | tradeId, name | TRADE_UPDATE |  |  |
| `TRADE_DELETE` | Xóa nghề | `DELETE /trades/:tradeId` | QTV W (COMPANY) | FR-05 | tradeId | TRADE_DELETE |  |  |
| `CREW_CHANGE_LEADER` | Đổi Tổ trưởng | `POST /crews/:crewId/change-leader` | QTV W (COMPANY) | FR-07 | crewId, newLeaderAccountId, reason | CREW_CHANGE_LEADER | CREW_LEADER_CHANGED, ISSUE_TRANSFERRED |  |
| `CREW_MEMBER_ADD` | Thêm thành viên Tổ | `POST /crews/:crewId/members` | TT M (OWN_CREW); QTV W (COMPANY) | FR-06 | crewId, fullName, note? | CREW_MEMBER_ADD |  |  |
| `CREW_MEMBER_LEAVE` | Nghỉ | `POST /crew-members/:crewMemberId/leave` | TT M (OWN_CREW); QTV W (COMPANY) | FR-06 | crewMemberId | CREW_MEMBER_LEAVE |  |  |
| `CREW_MEMBER_RETURN` | Quay lại | `POST /crew-members/:crewMemberId/return` | TT M (OWN_CREW); QTV W (COMPANY) | FR-06 | crewMemberId | CREW_MEMBER_RETURN |  |  |
| `CREW_MEMBER_EDIT` | Sửa dòng thành viên nhập sai | `PATCH /crew-members/:crewMemberId` | QTV W (COMPANY) | FR-06 | crewMemberId, fullName?, note?, validFrom?, validTo? | CREW_MEMBER_EDIT |  |  |
| `PROJECT_CREATE` | Tạo dự án | `POST /projects` | QTV W (COMPANY) | FR-09 | code, name, managerAccountId | PROJECT_CREATE |  |  |
| `PROJECT_UPDATE` | Sửa thông tin dự án | `PATCH /projects/:projectId` | QLDA W (PROJECT) | FR-09 | projectId, name?, location?, investor?, plannedStartDate?, plannedEndDate?, description? | PROJECT_UPDATE |  |  |
| `PROJECT_ACTIVATE` | Kích hoạt dự án | `POST /projects/:projectId/activate` | QLDA W (PROJECT) | FR-09 | projectId | PROJECT_ACTIVATE |  |  |
| `PROJECT_SUSPEND` | Tạm dừng dự án | `POST /projects/:projectId/suspend` | QLDA W (PROJECT) | FR-09 | projectId, reason | PROJECT_SUSPEND |  |  |
| `PROJECT_RESUME` | Tiếp tục dự án | `POST /projects/:projectId/resume` | QLDA W (PROJECT) | FR-09 | projectId | PROJECT_RESUME |  |  |
| `PROJECT_CLOSE` | Kết thúc dự án | `POST /projects/:projectId/close` | QLDA W (PROJECT) | FR-09 | projectId, reason | PROJECT_CLOSE |  |  |
| `PROJECT_REOPEN` | Mở lại dự án | `POST /projects/:projectId/reopen` | QLDA W (PROJECT) | FR-09 | projectId, reason | PROJECT_REOPEN |  |  |
| `PROJECT_REPLACE_MANAGER` | Chỉ định, thay Quản lý dự án | `POST /projects/:projectId/replace-manager` | QTV W (COMPANY) | FR-09, FR-11 | projectId, newManagerAccountId, endMemberId? | MEMBER_ADD, MEMBER_END | ISSUE_TRANSFERRED |  |
| `SECTION_CREATE` | Thêm hạng mục | `POST /projects/:projectId/sections` | QLDA W (PROJECT) | FR-10 | projectId, code, name | SECTION_CREATE |  |  |
| `SECTION_UPDATE` | Sửa hạng mục | `PATCH /sections/:sectionId` | QLDA W (PROJECT) | FR-10 | sectionId, name | SECTION_UPDATE |  |  |
| `SECTION_SET_ACTIVE` | Ngừng dùng, dùng lại hạng mục | `POST /sections/:sectionId/set-active` | QLDA W (PROJECT) | FR-10 | sectionId, active | SECTION_SET_ACTIVE |  |  |
| `SECTION_DELETE` | Xóa hạng mục | `DELETE /sections/:sectionId` | QLDA W (PROJECT) | FR-10 | sectionId | SECTION_DELETE |  |  |
| `AREA_CREATE` | Thêm khu vực | `POST /sections/:sectionId/areas` | QLDA W (PROJECT) | FR-10 | sectionId, code, name, locationDesc? | AREA_CREATE |  |  |
| `AREA_UPDATE` | Sửa khu vực | `PATCH /areas/:areaId` | QLDA W (PROJECT) | FR-10 | areaId, name?, locationDesc? | AREA_UPDATE |  |  |
| `AREA_SET_ACTIVE` | Ngừng dùng, dùng lại khu vực | `POST /areas/:areaId/set-active` | QLDA W (PROJECT) | FR-10 | areaId, active | AREA_SET_ACTIVE |  |  |
| `AREA_DELETE` | Xóa khu vực | `DELETE /areas/:areaId` | QLDA W (PROJECT) | FR-10 | areaId | AREA_DELETE |  |  |
| `MEMBER_ADD` | Thêm thành viên dự án | `POST /projects/:projectId/members` | QLDA W (PROJECT) | FR-11 | projectId, accountId, role, areaIds? | MEMBER_ADD |  |  |
| `MEMBER_SET_AREAS` | Gán khu vực phụ trách | `PUT /project-members/:memberId/areas` | QLDA W (PROJECT) | FR-11 | memberId, areaIds | MEMBER_SET_AREAS | ISSUE_TRANSFERRED |  |
| `MEMBER_END` | Kết thúc vai trò | `POST /project-members/:memberId/end` | QLDA W (PROJECT) | FR-11 | memberId | MEMBER_END | ISSUE_TRANSFERRED |  |
| `PROJECT_CREW_ADD` | Chọn Tổ vào dự án | `POST /projects/:projectId/crews` | QLDA W (PROJECT) | FR-12 | projectId, crewId, joinedOn? | PROJECT_CREW_ADD |  |  |
| `PROJECT_CREW_REMOVE` | Rút Tổ khỏi dự án | `POST /project-crews/:projectCrewId/remove` | QLDA W (PROJECT) | FR-12 | projectCrewId, reason, leftOn? | PROJECT_CREW_REMOVE | ISSUE_TRANSFERRED |  |
| `THRESHOLD_UPDATE` | Cấu hình ngưỡng | `PUT /projects/:projectId/thresholds` | QLDA W (PROJECT) | FR-15 | projectId, acceptanceWaitHours, dueSoonDays, issueResolveHours, reviewWaitHours, inspectionWaitHours, consecutiveFailLimit, staleProgressDays | THRESHOLD_UPDATE |  |  |
| `WORK_TYPE_CREATE` | Tạo Loại công việc | `POST /projects/:projectId/work-types` | QC W (PROJECT) | FR-13 | projectId, code, name, tradeId?, description? | WORK_TYPE_CREATE |  |  |
| `WORK_TYPE_UPDATE` | Sửa Loại công việc | `PATCH /work-types/:workTypeId` | QC W (PROJECT) | FR-13 | workTypeId, name?, tradeId?, description? | WORK_TYPE_UPDATE |  |  |
| `WORK_TYPE_COPY` | Sao chép Loại công việc từ dự án khác | `POST /projects/:projectId/work-types/copy` | QC W (PROJECT) | FR-13 | projectId, sourceWorkTypeId | WORK_TYPE_COPY |  |  |
| `WORK_TYPE_SET_ACTIVE` | Ngừng dùng, dùng lại Loại công việc | `POST /work-types/:workTypeId/set-active` | QC W (PROJECT) | FR-13 | workTypeId, active | WORK_TYPE_SET_ACTIVE |  |  |
| `WORK_TYPE_DELETE` | Xóa Loại công việc | `DELETE /work-types/:workTypeId` | QC W (PROJECT) | FR-13 | workTypeId | WORK_TYPE_DELETE |  |  |
| `CATALOG_DRAFT_CREATE` | Soạn phiên bản mới | `POST /work-types/:workTypeId/versions` | QC W (PROJECT) | FR-14 | workTypeId, fromVersionId? | CATALOG_DRAFT_CREATE |  |  |
| `CATALOG_DRAFT_SAVE` | Lưu bản Nháp danh mục | `PUT /catalog-versions/:versionId` | QC W (PROJECT) | FR-14 | versionId, changeNote?, checklistItems, inspectionPoints | CATALOG_DRAFT_SAVE |  |  |
| `CATALOG_DRAFT_DELETE` | Xóa bản Nháp | `DELETE /catalog-versions/:versionId` | QC W (PROJECT) | FR-14 | versionId | CATALOG_DRAFT_DELETE |  |  |
| `CATALOG_SUBMIT` | Gửi đề xuất | `POST /catalog-versions/:versionId/submit` | QC W (PROJECT) | FR-14 | versionId | CATALOG_SUBMIT | CATALOG_SUBMITTED |  |
| `CATALOG_ISSUE` | Ban hành | `POST /catalog-versions/:versionId/issue` | QLDA W (PROJECT) | FR-14 | versionId | CATALOG_ISSUE | CATALOG_ISSUED |  |
| `CATALOG_RETURN` | Trả về | `POST /catalog-versions/:versionId/return` | QLDA W (PROJECT) | FR-14 | versionId, reason | CATALOG_RETURN | CATALOG_RETURNED |  |
| `TASK_CREATE` | Lập Công việc | `POST /projects/:projectId/tasks` | ĐPV W (AREA) | FR-16, FR-17 | projectId, areaId, workTypeId, name, description?, plannedStartDate, dueDate, plannedQuantity?, unit?, technicalRequirements?, referenceDocuments?, predecessorIds? | CREATE, ADD_PREDECESSOR |  |  |
| `TASK_UPDATE_DRAFT` | Sửa Công việc chưa từng giao | `PATCH /tasks/:taskId` | ĐPV W (AREA) | FR-16 | taskId, areaId?, workTypeId?, name?, description?, plannedStartDate?, dueDate?, plannedQuantity?, unit?, technicalRequirements?, referenceDocuments? | TASK_UPDATE_DRAFT |  |  |
| `TASK_DELETE` | Xóa Công việc chưa từng giao | `DELETE /tasks/:taskId` | ĐPV W (AREA) | FR-16 | taskId | DELETE_TASK |  |  |
| `TASK_CLONE` | Nhân bản Công việc | `POST /tasks/:taskId/clone` | ĐPV W (AREA) | FR-16 | taskId, areaIds | CREATE |  |  |
| `TASK_SET_PREDECESSORS` | Khai báo việc tiền nhiệm | `PUT /tasks/:taskId/predecessors` | ĐPV W (AREA) | FR-17 | taskId, predecessorIds | ADD_PREDECESSOR, REMOVE_PREDECESSOR |  |  |
| `TASK_ASSIGN` | Giao Tổ | `POST /tasks/assign` | ĐPV W (AREA) | FR-18 | taskIds, crewId | ASSIGN | TASK_ASSIGNED |  |
| `TASK_ACCEPT` | Tiếp nhận | `POST /tasks/:taskId/accept` | TT M (CREW_OF_TASK) | FR-19 | taskId | ACCEPT | TASK_ACCEPTED |  |
| `REVIEW_REQUEST_CREATE` | Yêu cầu xem xét | `POST /tasks/:taskId/review-requests` | TT M (CREW_OF_TASK) | FR-20 | taskId, reasonCode, proposal?, note? | REVIEW_REQUEST_CREATE | REVIEW_REQUESTED |  |
| `REVIEW_REQUEST_WITHDRAW` | Rút yêu cầu xem xét | `POST /review-requests/:reviewRequestId/withdraw` | TT M (REQUESTER) | FR-20 | reviewRequestId | REVIEW_REQUEST_WITHDRAW |  |  |
| `REVIEW_REQUEST_DECIDE` | Xét yêu cầu xem xét | `POST /review-requests/:reviewRequestId/decide` | ĐPV W+M (AREA) | FR-21, FR-34, FR-18 | reviewRequestId, decision, response, plannedStartDate?, dueDate?, newCrewId? | REVIEW_REQUEST_DECIDE, TASK_CHANGE_PLAN, REVOKE, ASSIGN | REVIEW_DECIDED, TASK_PLAN_CHANGED, TASK_REVOKED, TASK_ASSIGNED |  |
| `TASK_REVOKE` | Thu hồi | `POST /tasks/:taskId/revoke` | ĐPV W (AREA) | FR-21, FR-18 | taskId, reason, newCrewId? | REVOKE, ASSIGN | TASK_REVOKED, TASK_ASSIGNED, ISSUE_ESCALATED, ISSUE_TRANSFERRED |  |
| `CHECKLIST_SAVE` | Rà điều kiện (lưu kết quả checklist) | `PUT /tasks/:taskId/checklist` | TT M (CREW_OF_TASK) | FR-22 | taskId, items | CHECKLIST |  |  |
| `INSPECTION_REQUEST_BEFORE` | Yêu cầu kiểm mốc | `POST /tasks/:taskId/inspection-requests` | TT M (CREW_OF_TASK) | FR-23 | taskId, inspectionPointId, note? | INSPECTION_REQUEST | INSPECTION_REQUESTED |  |
| `INSPECTION_REQUEST_WITHDRAW` | Rút yêu cầu kiểm | `POST /inspection-requests/:requestId/withdraw` | TT M (CREW_OF_TASK) | FR-23 | requestId | INSPECTION_REQUEST_WITHDRAW |  |  |
| `EXCEPTION_REQUEST` | Xin ngoại lệ | `POST /tasks/:taskId/exceptions` | TT M (CREW_OF_TASK); ĐPV M (AREA) | FR-24 | taskId, checklistItemIds?, predecessorTaskIds?, reason, risk, mitigation | EXCEPTION_REQUEST | EXCEPTION_REQUESTED |  |
| `EXCEPTION_DECIDE` | Duyệt, Không duyệt ngoại lệ | `POST /exceptions/:exceptionId/decide` | QLDA W+M (PROJECT) | FR-24 | exceptionId, approve, note? | APPROVE_EXCEPTION | EXCEPTION_DECIDED |  |
| `EXCEPTION_WITHDRAW` | Rút yêu cầu ngoại lệ | `POST /exceptions/:exceptionId/withdraw` | TT M (REQUESTER) | FR-24 | exceptionId, reason | EXCEPTION_WITHDRAW |  |  |
| `TASK_START` | Bắt đầu | `POST /tasks/:taskId/start` | TT M (CREW_OF_TASK) | FR-25 | taskId | START | TASK_STARTED |  |
| `PROGRESS_UPDATE` | Cập nhật tiến độ | `POST /tasks/:taskId/progress` | TT M (CREW_OF_TASK) | FR-26, FR-27, FR-53 | taskId, step, quantityToday?, logContent?, workerCount?, clientUuid, deviceTime | PROGRESS | SYNC_NOT_APPLIED | Có |
| `DAILY_LOG_CREATE` | Ghi nhật ký, ghi đính chính | `POST /tasks/:taskId/daily-logs` | TT M (CREW_OF_TASK); ĐPV W+M (PROJECT) | FR-27 | taskId, logDate?, content, workerCount?, correctsLogId? | DAILY_LOG |  |  |
| `TASK_REPORT_DONE` | Báo Thi công xong | `POST /tasks/:taskId/report-done` | TT M (CREW_OF_TASK) | FR-28, FR-53 | taskId, note?, clientUuid, deviceTime | REPORT_DONE | INSPECTION_REQUESTED, SYNC_NOT_APPLIED | Có |
| `TASK_WITHDRAW_DONE` | Rút lại Thi công xong | `POST /tasks/:taskId/withdraw-done` | TT M (CREW_OF_TASK) | FR-28 | taskId | WITHDRAW_DONE | CONSTRUCTION_DONE_WITHDRAWN |  |
| `TASK_REPORT_FIXED` | Đã khắc phục | `POST /tasks/:taskId/report-fixed` | TT M (CREW_OF_TASK) | FR-39, FR-53 | taskId, note?, clientUuid, deviceTime | REPORT_FIXED | INSPECTION_REQUESTED, SYNC_NOT_APPLIED | Có |
| `ISSUE_CREATE` | Ghi vướng mắc | `POST /tasks/:taskId/issues` | TT M (CREW_OF_TASK); QC M (PROJECT); ĐPV W+M (PROJECT) | FR-29, FR-53 | taskId, category, level?, content, isBlocking, checklistItemId?, inspectionId?, clientUuid?, deviceTime? | ISSUE_CREATE | ISSUE_NEW, SYNC_NOT_APPLIED | Có |
| `ISSUE_ACCEPT` | Nhận xử lý | `POST /issues/:issueId/accept` | TT M (ISSUE_HANDLER); ĐPV W+M (ISSUE_HANDLER); QLDA W+M (ISSUE_HANDLER) | FR-30 | issueId | ISSUE_ACCEPT | ISSUE_ACCEPTED |  |
| `ISSUE_ESCALATE` | Chuyển cấp | `POST /issues/:issueId/escalate` | TT M (ISSUE_HANDLER); ĐPV W+M (ISSUE_HANDLER); QLDA W+M (ISSUE_HANDLER) | FR-30 | issueId, level, reason | ISSUE_ESCALATE | ISSUE_ESCALATED |  |
| `ISSUE_RESOLVE` | Ghi cách giải quyết | `POST /issues/:issueId/resolve` | TT M (ISSUE_HANDLER); ĐPV W+M (ISSUE_HANDLER); QLDA W+M (ISSUE_HANDLER) | FR-31 | issueId, resolution | ISSUE_RESOLVE, ISSUE_CLOSE | ISSUE_RESOLVED, BLOCKING_ISSUE_CLOSED |  |
| `ISSUE_CONFIRM_CLOSE` | Xác nhận đóng | `POST /issues/:issueId/close` | TT M (ISSUE_REPORTER); QC M (ISSUE_REPORTER); ĐPV W+M (ISSUE_REPORTER); QLDA W+M (ISSUE_REPORTER) | FR-31 | issueId | ISSUE_CLOSE | BLOCKING_ISSUE_CLOSED |  |
| `ISSUE_REJECT_RESOLUTION` | Chưa đồng ý | `POST /issues/:issueId/reject` | TT M (ISSUE_REPORTER); QC M (ISSUE_REPORTER); ĐPV W+M (ISSUE_REPORTER); QLDA W+M (ISSUE_REPORTER) | FR-31 | issueId, reason | ISSUE_REJECT | ISSUE_REJECTED |  |
| `ISSUE_MARK_EXTERNAL` | Đánh dấu nguyên nhân ngoài Tổ | `POST /issues/:issueId/external-cause` | ĐPV W+M (AREA); QLDA W+M (PROJECT) | FR-31, FR-29 | issueId, external | ISSUE_MARK_EXTERNAL |  |  |
| `TASK_CHANGE_PLAN` | Đổi lịch, hạn, nội dung | `POST /tasks/:taskId/change-plan` | ĐPV W (AREA) | FR-34 | taskId, name?, description?, plannedStartDate?, dueDate?, plannedQuantity?, unit?, technicalRequirements?, referenceDocuments?, reason | TASK_CHANGE_PLAN | TASK_PLAN_CHANGED |  |
| `TASK_SUSPEND` | Tạm dừng | `POST /tasks/:taskId/suspend` | ĐPV W+M (AREA) | FR-35 | taskId, reason | SUSPEND | TASK_SUSPENDED |  |
| `TASK_RESUME` | Tiếp tục | `POST /tasks/:taskId/resume` | ĐPV W+M (AREA) | FR-35 | taskId | RESUME, INSPECT_PASS, INSPECT_FAIL | TASK_RESUMED, INSPECTION_RECORDED, TASK_PASSED, CONSECUTIVE_FAIL |  |
| `TASK_CANCEL` | Hủy Công việc | `POST /tasks/:taskId/cancel` | QLDA W (PROJECT) | FR-36 | taskId, reason | CANCEL | TASK_CANCELLED |  |
| `PHOTO_UPLOAD` | Tải ảnh kiểm | `POST /photos` | QC M (PROJECT) | FR-38, FR-53 | clientUuid |  |  | Có |
| `INSPECTION_RECORD` | Ghi kết quả | `POST /inspection-requests/:requestId/inspections` | QC M (PROJECT) | FR-38, FR-39, FR-40, FR-53 | requestId, conclusion, remark?, criteria, photos?, clientUuid, deviceTime | INSPECTION_RECORD, INSPECT_PASS, INSPECT_FAIL | INSPECTION_RECORDED, TASK_PASSED, CONSECUTIVE_FAIL, SYNC_NOT_APPLIED | Có |
| `CREW_REPORT_SUBMIT` | Gửi báo cáo cấp tổ | `POST /tasks/:taskId/crew-reports` | TT M (CREW_OF_TASK); ĐPV W+M (AREA) | FR-41 | taskId, summary, hasBacklog, backlogNote?, proxyReason? | SUBMIT_REPORT | CREW_REPORT_SUBMITTED |  |
| `TASK_REQUEST_REVISION` | Yêu cầu xem lại | `POST /tasks/:taskId/request-revision` | ĐPV W+M (AREA) | FR-42 | taskId, reason | REQUEST_REVISION | REVISION_REQUESTED |  |
| `TASK_CONFIRM_COMPLETE` | Xác nhận Hoàn tất | `POST /tasks/:taskId/confirm-complete` | ĐPV W+M (AREA) | FR-42 | taskId | CONFIRM_COMPLETE | TASK_COMPLETED, PREDECESSORS_READY |  |
| `INSPECTION_REQUEST_SUPPLEMENTARY` | Yêu cầu kiểm bổ sung | `POST /tasks/:taskId/supplementary-inspections` | ĐPV W+M (AREA) | FR-42 | taskId, inspectionPointId, note? | INSPECTION_REQUEST_SUPPLEMENTARY | INSPECTION_REQUESTED |  |
| `TASK_REOPEN` | Mở lại Công việc | `POST /tasks/:taskId/reopen` | QLDA W (PROJECT) | FR-43 | taskId, reasonType, description | REOPEN, INSPECTION_REQUEST | TASK_REOPENED, INSPECTION_REQUESTED |  |
| `NOTIFICATION_MARK_READ` | Đánh dấu đã đọc | `POST /notifications/:notificationId/read` | Mọi người dùng | FR-51 | notificationId |  |  |  |
| `NOTIFICATION_MARK_ALL_READ` | Đánh dấu tất cả đã đọc | `POST /notifications/read-all` | Mọi người dùng | FR-51 | projectId? |  |  |  |

### 6.2 Ghi chú cài đặt của lệnh

- `AUTH_LOGIN`: Sai kênh: Quản trị viên chỉ Web, người chỉ có vai trò Tổ trưởng chỉ Mobile (mẫu 4.3). 5 lần sai liên tiếp khóa đăng nhập 15 phút (NFR-12).
- `AUTH_SET_PUSH_TOKEN`: Chỉ phiên Mobile; pushToken = null gỡ thiết bị khỏi danh sách nhận thông báo đẩy.
- `ACCOUNT_CREATE`: Sinh mật khẩu tạm, must_change_password = true; trả mật khẩu tạm một lần trong phản hồi (MH-W01).
- `ACCOUNT_LOCK`: Trả danh sách việc đang giữ (Tổ trưởng hiệu lực, vai trò dự án, vướng mắc đang xử lý). Không tự gỡ phân công; chuyển người xử lý vướng mắc theo SRS 3.6.2.
- `ACCOUNT_RESET_PASSWORD`: Sinh mật khẩu tạm, buộc đổi ở lần đăng nhập sau (FR-03 (2)); gỡ mã push khỏi mọi phiên Mobile đang mở nhưng không kết thúc phiên.
- `CREW_CREATE`: Cùng giao dịch: thêm crew rồi dòng crew_member LEADER (valid_from = vn_today()).
- `CREW_DEACTIVATE`: Bị chặn thì trả BLOCKED kèm crew_open_tasks().
- `TRADE_DELETE`: Chỉ xóa khi chưa có Tổ hoặc Loại công việc nào dùng nghề; nếu còn được dùng thì trả BLOCKED kèm số lượng từng loại.
- `CREW_CHANGE_LEADER`: Một giao dịch: đặt valid_to = vn_today() cho dòng LEADER cũ, thêm dòng LEADER mới. Chuyển quyền vướng mắc của Tổ trưởng cũ theo 3.6.2.
- `CREW_MEMBER_LEAVE`: Chỉ dòng WORKER đang hiệu lực; đặt valid_to = vn_today().
- `CREW_MEMBER_RETURN`: Cập nhật lại đúng dòng WORKER đã nghỉ; valid_from = vn_today(), valid_to = NULL.
- `PROJECT_CREATE`: Một giao dịch: thêm project rồi project_member PROJECT_MANAGER (trigger 002 kiểm cuối giao dịch; bộ ngưỡng tự tạo).
- `PROJECT_CLOSE`: Bị chặn thì trả BLOCKED: danh sách Công việc mở và vướng mắc chưa đóng.
- `PROJECT_REPLACE_MANAGER`: Thêm vai trò PROJECT_MANAGER mới trước, rồi kết thúc dòng endMemberId (nếu có) trong cùng giao dịch.
- `SECTION_DELETE`: Chỉ khi chưa có khu vực (GD-06; SRS FR-10 (4) chỉ đòi chưa có Công việc – Cần xác thực khi khảo sát thực tế).
- `AREA_DELETE`: Chỉ khi chưa có Công việc và chưa từng có người phụ trách (GD-06, PH-27: dòng khu vực phụ trách không xóa được theo RL-19; SRS FR-10 (4) chỉ đòi chưa có Công việc – Cần xác thực khi khảo sát thực tế).
- `MEMBER_ADD`: areaIds chỉ dùng cho COORDINATOR. Quản lý dự án thêm được QLDA khác; thay QLDA duy nhất do Quản trị viên (PROJECT_REPLACE_MANAGER).
- `MEMBER_SET_AREAS`: Thêm area_assignment mới, đặt valid_to cho dòng bỏ; trigger 002 chặn bỏ trống khu vực có việc mở.
- `MEMBER_END`: Quản trị viên kết thúc vai trò Quản lý dự án qua PROJECT_REPLACE_MANAGER (FR-04 (3), FR-11).
- `PROJECT_CREW_REMOVE`: Bị chặn thì trả BLOCKED kèm project_crew_open_tasks().
- `WORK_TYPE_COPY`: Giữ nguyên mã; tạo bản Nháp từ phiên bản Hiệu lực của nguồn (sao chép checklist, mốc, tiêu chí).
- `WORK_TYPE_DELETE`: Chỉ khi chưa có Công việc và chưa có phiên bản đã gửi (GD-06, PH-28: phiên bản đã ban hành là hồ sơ tự kiểm; SRS FR-13 (4) chỉ đòi chưa có Công việc – Cần xác thực khi khảo sát thực tế); xóa kèm bản Nháp.
- `CATALOG_DRAFT_CREATE`: version_no = max + 1; sao chép nội dung từ fromVersionId nếu có.
- `CATALOG_DRAFT_SAVE`: Thay toàn bộ nội dung bản Nháp (xóa con rồi thêm lại theo thứ tự, sort_order theo vị trí).
- `TASK_CREATE`: Không gửi code (GD-15). Khối lượng tùy chọn; nếu có, lớn hơn 0, tối đa hai chữ số thập phân và phải chọn đơn vị trong TASK_UNITS. catalog_version_id = phiên bản EFFECTIVE của Loại công việc tại thời điểm lập.
- `TASK_UPDATE_DRAFT`: Chỉ khi chưa có crew_assignment nào. Khối lượng và đơn vị phải cùng có hoặc cùng trống. Đổi Loại công việc thì gắn lại phiên bản EFFECTIVE.
- `TASK_CLONE`: Mỗi khu vực đích phải thuộc khu vực phụ trách; không sao chép Tổ, việc tiền nhiệm, trạng thái.
- `TASK_SET_PREDECESSORS`: So danh sách hiện có, xóa dòng bỏ rồi thêm dòng mới; vòng chờ nhau do trigger chặn (FR-17).
- `TASK_ASSIGN`: Mỗi Công việc: thêm crew_assignment rồi đổi trạng thái AWAITING_ACCEPTANCE. Một Công việc lỗi thì hủy cả lần giao.
- `REVIEW_REQUEST_WITHDRAW`: withdraw_reason = MESSAGES.LEADER_WITHDRAW_REASON (GD-05).
- `REVIEW_REQUEST_DECIDE`: Trên Mobile chỉ nhận decision KEEP (bảng 4.1). REVOKE dùng chung hàm thu hồi với TASK_REVOKE.
- `TASK_REVOKE`: Các bước FR-21 (4) theo docs/02 mục 5.3.
- `CHECKLIST_SAVE`: Upsert theo (task_id, checklist_item_id); không đụng waived_by_exception_id.
- `INSPECTION_REQUEST_WITHDRAW`: Chỉ yêu cầu BEFORE đang WAITING; withdraw_reason = "Tổ trưởng rút".
- `EXCEPTION_DECIDE`: Duyệt: ghi waived_by_exception_id cho các mục checklist (thêm dòng NOT_PASS nếu chưa có).
- `EXCEPTION_WITHDRAW`: Chỉ Tổ trưởng của phân công hiện tại được rút ngoại lệ đang Chờ duyệt; ghi lý do vào close_reason.
- `TASK_START`: Lỗi FR-25 trả BLOCKED với start_blockers().
- `PROGRESS_UPDATE`: Một progress_update và, nếu có chữ, một daily_log nối progress_update_id; khối lượng tùy chọn, lớn hơn 0, tối đa hai chữ số thập phân; log_date = ngày của deviceTime theo giờ VN.
- `DAILY_LOG_CREATE`: Cần kết nối (GD-07). logDate mặc định vn_today().
- `TASK_REPORT_DONE`: Đổi trạng thái rồi thêm inspection_request AFTER cho mỗi mốc sau thi công chưa Đạt.
- `TASK_WITHDRAW_DONE`: Về from_status của lần báo gần nhất; rút các yêu cầu AFTER/REINSPECT đang chờ.
- `TASK_REPORT_FIXED`: Đổi trạng thái rồi thêm inspection_request REINSPECT cho mốc có kết quả mới nhất Không đạt; ghi chú lưu ở task_status_history.reason.
- `ISSUE_CREATE`: level bỏ trống thì chọn sẵn theo FR-29 (1); người xử lý theo docs/02 mục 5.6. Ghi khi mất kết nối chỉ cho Tổ trưởng, QC.
- `ISSUE_ESCALATE`: Lên hoặc xuống cấp; trạng thái giữ nguyên; người xử lý đổi theo cấp mới.
- `ISSUE_RESOLVE`: Người xử lý cũng là người ghi nhận thì chuyển luôn Đã đóng trong cùng giao dịch.
- `ISSUE_MARK_EXTERNAL`: Chỉ vướng mắc gắn lần kiểm (ck_issue_external_insp). Tổ trưởng không đánh dấu được (RL-18).
- `TASK_CHANGE_PLAN`: Khối lượng và đơn vị phải cùng có hoặc cùng trống; sau khi có progress_update thì không được đổi đơn vị.
- `TASK_SUSPEND`: Yêu cầu kiểm WAITING → ON_HOLD.
- `TASK_RESUME`: ON_HOLD → WAITING; áp dụng lần kiểm HELD theo thứ tự ghi (docs/02 mục 5.9).
- `TASK_CANCEL`: Rút yêu cầu kiểm, yêu cầu xem xét, ngoại lệ đang chờ; trả danh sách Công việc phụ thuộc.
- `PHOTO_UPLOAD`: multipart/form-data: file (jpeg/png/webp ≤ 1 MB, NFR-04) + clientUuid. Trả fileKey, sha256, sizeBytes, mimeType. Gửi lại cùng clientUuid trả lại cùng kết quả.
- `INSPECTION_RECORD`: deviceTime = recorded_at. Cách áp dụng APPLIED/HELD/NOT_APPLIED theo docs/02 mục 5.8.
- `CREW_REPORT_SUBMIT`: Điều phối viên chỉ gửi thay khi Công việc được mở lại mà Tổ cũ không còn; bắt buộc proxyReason, is_proxy = true.
- `TASK_REQUEST_REVISION`: Ghi revision_reason, reviewed_by, reviewed_at vào báo cáo gần nhất.
- `TASK_CONFIRM_COMPLETE`: Lỗi RL-17 trả BLOCKED với complete_blockers(). Ghi reviewed_by vào báo cáo gần nhất.
- `TASK_REOPEN`: reason = "<nhãn loại>: <mô tả>". Sau khi đổi trạng thái: REINSPECT cho mọi mốc sau thi công.
- `NOTIFICATION_MARK_READ`: Chỉ thông báo của chính người dùng.
- `NOTIFICATION_MARK_ALL_READ`: Đánh dấu thông báo chưa đọc của tài khoản hiện tại trong dự án được chọn, hoặc mọi dự án nếu không chọn dự án; bao gồm các trang chưa mở.

### 6.3 Truy vấn (45)

| Mã | Tên | Đường dẫn (GET) | Ai, kênh, phạm vi | FR | Tham số | Trả về |
|---|---|---|---|---|---|---|
| `ME` | Thông tin người dùng, dự án và vai trò | `/me` | Mọi người dùng | FR-01, FR-04 |  | meSchema |
| `TRADES` | Danh sách nghề | `/trades` | Mọi người dùng | FR-05, FR-13 |  | { id, name }[] |
| `NOTIFICATIONS` | Thông báo của tôi | `/notifications` | Mọi người dùng | FR-51 | page?, pageSize?, projectId?, unreadOnly? | notificationSchema[] + total theo bộ lọc, unreadCount của mọi trang trong dự án được chọn hoặc toàn tài khoản |
| `ACCOUNTS` | Danh sách tài khoản | `/accounts` | QTV W (COMPANY) | FR-02 | page?, pageSize?, q?, status?, view?, isAdmin?, projectId? | { items, total, viewCounts }; tìm kiếm và lọc trạng thái/quản trị viên/dự án (kể cả vai trò đã kết thúc) trước phân trang; mã ID tăng dần, Tất cả xếp Hoạt động trước Đã khóa |
| `ACCOUNT_OPTIONS` | Chọn tài khoản Hoạt động (thêm thành viên dự án, chọn Tổ trưởng, chỉ định Quản lý dự án) | `/account-options` | QTV W (COMPANY); QLDA W (PROJECT) | FR-05, FR-07, FR-09, FR-11 | q?, projectId? | { id, fullName, jobTitle }[] – chỉ tài khoản Hoạt động; không trả số điện thoại, email (GD-08) |
| `ACCOUNT_HOLDINGS` | Việc đang giữ và lịch sử dự án của tài khoản | `/accounts/:accountId/holdings` | QTV W (COMPANY) | FR-02 | accountId | { leaderOf: crew[], memberships: {project, role}[] (hiệu lực), projectHistory: { project, role, validFrom, validTo }[], openIssues: {project, count}[] } |
| `CREWS` | Tra cứu Tổ | `/crews` | QTV W (COMPANY); QLDA W (PROJECT); ĐPV W (PROJECT) | FR-05, FR-08 | page?, pageSize?, q?, tradeId?, status?, view?, projectId? | { items, total, viewCounts }; lọc trước phân trang, mã Tổ tăng dần, Tất cả xếp Tổ đang hoạt động trước |
| `CREW_PROFILE` | Hồ sơ Tổ | `/crews/:crewId` | QTV W (COMPANY); QLDA W (PROJECT); ĐPV W (PROJECT) | FR-06, FR-07, FR-08 | crewId, atDate? | { crew, leaderHistory[], members[] (theo đợt), projects[], stats: { completedTasks, firstPassRate, reworkCount } } |
| `PROJECTS` | Danh sách dự án | `/projects` | Mọi người dùng | FR-09 | q?, view?, page?, pageSize? | Không phân trang: mảng dự án cho bộ chọn. Danh sách quản trị: { items, total, viewCounts }; lọc và phân trang tại máy chủ, mã dự án tăng dần, Tất cả xếp dự án còn hoạt động trước dự án đã dừng/kết thúc |
| `PROJECT` | Thông tin dự án | `/projects/:projectId` | QTV W (COMPANY); QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W+M (PROJECT); TT M (PROJECT) | FR-09, FR-15 | projectId | { project, thresholds, allowedProjectActions[] } |
| `PROJECT_STRUCTURE` | Hạng mục, khu vực | `/projects/:projectId/structure` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W+M (PROJECT) | FR-10 | projectId | sections[{ id, code, name, isActive, canDelete, areas[{ id, code, name, locationDesc, isActive, canDelete, coordinatorNames[] }] }] |
| `PROJECT_MEMBERS` | Thành viên dự án | `/projects/:projectId/members` | QTV W (COMPANY); QLDA W (PROJECT) | FR-11 | projectId, includeEnded? | { memberId, accountId, fullName, phone, role, areaIds[], validFrom, validTo }[] |
| `PROJECT_CREWS` | Tổ tham gia dự án | `/projects/:projectId/crews` | QLDA W (PROJECT); ĐPV W (PROJECT); QC W (PROJECT) | FR-12 | projectId, includeLeft? | { projectCrewId, crewId, code, name, tradeName, leaderName, joinedOn, leftOn, leaveReason }[] |
| `WORK_TYPES` | Loại công việc | `/projects/:projectId/work-types` | QLDA W (PROJECT); ĐPV W (PROJECT); QC W (PROJECT) | FR-13 | projectId, onlyUsable? | { id, code, name, description, tradeId, isActive, effectiveVersionId, effectiveVersionNo, openVersion: { id, status, versionNo } \| null, taskCount, canDelete }[] |
| `CATALOG_SOURCES` | Loại công việc của dự án khác để sao chép | `/work-types/copy-sources` | QC W (PROJECT) | FR-13 | excludeProjectId | { workTypeId, projectCode, code, name, effectiveVersionNo }[] |
| `CATALOG_VERSIONS` | Các phiên bản danh mục | `/work-types/:workTypeId/versions` | QLDA W (PROJECT); QC W (PROJECT) | FR-14 | workTypeId | { id, versionNo, status, draftedByName, issuedByName, issuedAt, supersededAt, taskCount, changeNote, returnReason }[]; mới nhất trước |
| `CATALOG_VERSION` | Nội dung phiên bản danh mục | `/catalog-versions/:versionId` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W+M (PROJECT); TT M (PROJECT) | FR-14, FR-19 | versionId | catalogVersionSchema |
| `TASK_TRACKING` | Theo dõi Công việc | `/projects/:projectId/tasks` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W (PROJECT) | FR-16, FR-33, FR-48 | page?, pageSize?, projectId, ids?, sectionId?, areaId?, crewId?, workTypeId?, status?, warning?, reason?, from?, to?, myAreasOnly?, warningsFirst?, q?, view?, sortBy?, sortDirection? | { items: taskCardSchema[] (không có actions), total, viewCounts: { open, processed, total } }. Trả chỉ số và lý do từ v_task_health theo cùng quy tắc MH-W21; lọc và sắp trước phân trang; QC có thể dùng để mở danh sách Công việc khi truy vết (FR-48, MH-W25) |
| `MY_CREW_TASKS` | Công việc của Tổ | `/projects/:projectId/my-crew-tasks` | TT M (PROJECT) | FR-19, FR-25, FR-28 | projectId, status?, view? | { items: taskCardSchema[], total, viewCounts } khi truyền view (có actions khi mục đang mở; thứ tự theo nhóm cần làm, GD-01) |
| `TASK` | Chi tiết Công việc | `/tasks/:taskId` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W+M (PROJECT); TT M (CREW_OF_TASK) | FR-17, FR-19, FR-33, FR-42, FR-43 | taskId | taskDetailSchema |
| `TASK_TIMELINE` | Truy vết Công việc (dòng thời gian) | `/tasks/:taskId/timeline` | QLDA W (PROJECT); ĐPV W (PROJECT); QC W (PROJECT); TT M (CREW_OF_TASK) | FR-43, FR-48 | taskId | timelineItemSchema[] |
| `TASK_START_BLOCKERS` | Điều kiện bắt đầu còn thiếu | `/tasks/:taskId/start-blockers` | TT M (CREW_OF_TASK); ĐPV W+M (PROJECT); QLDA W+M (PROJECT) | FR-22, FR-25 | taskId | blockerSchema[] |
| `TASK_COMPLETE_BLOCKERS` | Điều kiện xác nhận Hoàn tất còn thiếu | `/tasks/:taskId/complete-blockers` | ĐPV W+M (PROJECT) | FR-42 | taskId | blockerSchema[] |
| `TASK_DEPENDENTS` | Công việc phụ thuộc | `/tasks/:taskId/dependents` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT) | FR-36, FR-43 | taskId | { id, code, name, status, areaCode }[] |
| `TASK_PREDECESSOR_OPTIONS` | Công việc chọn được làm việc tiền nhiệm | `/tasks/:taskId/predecessor-options` | ĐPV W (PROJECT) | FR-17 | taskId, q? | { id, code, name, status }[] (cùng dự án, khác chính nó, chưa Đã hủy) |
| `CREW_LOAD` | Tải của Tổ khi giao | `/projects/:projectId/crew-load` | ĐPV W (PROJECT) | FR-18 | projectId, from, to, workTypeId? | { crewId, code, name, tradeMatches, openTasks: { code, name, status, plannedStartDate, effectiveDueDate }[] }[] (Tổ đúng nghề lên đầu) |
| `DAILY_LOGS` | Nhật ký theo ngày, khu vực | `/projects/:projectId/daily-logs` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT) | FR-27 | projectId, date, areaId? | { id, taskCode, logDate, content, workerCount, recordedByName, recordedAt, receivedAt, correctsLogId }[] |
| `CREW_REPORT_PREFILL` | Tóm tắt điền sẵn cho báo cáo cấp tổ | `/tasks/:taskId/crew-report-prefill` | TT M (CREW_OF_TASK); ĐPV W+M (PROJECT) | FR-41 | taskId | { summary, previousSubmissions[], lastRevisionReason } |
| `CREW_MEMBERS` | Thành viên Tổ của tôi | `/crews/:crewId/members` | TT M (OWN_CREW); QTV W (COMPANY) | FR-06 | crewId, atDate? | { id, fullName, role, note, validFrom, validTo }[] |
| `REVIEW_REQUESTS` | Yêu cầu xem xét | `/projects/:projectId/review-requests` | ĐPV W+M (PROJECT); TT M (PROJECT) | FR-20, FR-21 | projectId, view?, status?, ids? | reviewRequestRowSchema[] – Cần xử lý: Chờ xét cũ nhất trước; Đã xử lý: Đã xét, Đã rút mới nhất trước; Điều phối viên theo khu vực phụ trách, Tổ trưởng chỉ thấy yêu cầu của Tổ mình trên Mobile; ids lọc theo mã yêu cầu (tổng quan) |
| `EXCEPTIONS` | Danh sách ngoại lệ | `/projects/:projectId/exceptions` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); TT M (PROJECT) | FR-24 | projectId, view?, status?, ids? | { id, taskId, taskCode, taskName, areaCode, areaName, crewName, requestedByName, requestedAt, status, reason, risk, mitigation, decidedByName, decidedAt, decisionNote, closedAt, closeReason, items[{ kind, description }], stillBlocking[] }[] – mặc định Cần xử lý (cũ nhất trước); Đã xử lý (mới xét nhất trước); Tất cả; ids lọc theo mã ngoại lệ (tổng quan) |
| `INSPECTION_QUEUE` | Hàng chờ kiểm | `/projects/:projectId/inspection-queue` | QC W+M (PROJECT); ĐPV W (PROJECT) | FR-37, FR-44 | projectId, view?, areaId?, requestIds?, timing?, type? | inspectionQueueRowSchema[] – OPEN: Đang chờ theo mốc trước thi công, thời gian vào hàng, Tạm rời cuối; PROCESSED: Đã kiểm/Đã rút mới nhất trước với kết quả, người kiểm, thời điểm hoặc lý do rút; ALL: nhóm OPEN trước PROCESSED; mặc định OPEN. requestIds dùng cho drill-down FR-44 |
| `INSPECTION_REQUEST` | Mốc cần kiểm | `/inspection-requests/:requestId` | QC M (PROJECT) | FR-38, FR-39 | requestId | { request, task, point, criteria[], previousInspection (kèm kết quả tiêu chí, ảnh) \| null, fixNote \| null } |
| `INSPECTION` | Lần kiểm | `/inspections/:inspectionId` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W+M (PROJECT); TT M (CREW_OF_TASK) | FR-38, FR-39, FR-48 | inspectionId | { inspection (kèm isSupplementary để phân biệt kiểm bổ sung với kiểm lại), criteria[{ content, result, defectDescription }], photos[{ url, criterionId, takenAt }], previousInspectionId, linkedIssues[] } |
| `PHOTO` | Tệp ảnh kiểm | `/photos/:fileKey` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W+M (PROJECT); TT M (CREW_OF_TASK) | FR-38 | fileKey | Tệp ảnh (image/*); kiểm quyền theo Công việc của lần kiểm |
| `ISSUES` | Vướng mắc | `/projects/:projectId/issues` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC M (PROJECT); TT M (PROJECT) | FR-29, FR-30, FR-31 | page?, pageSize?, projectId, mine?, view?, status?, level?, category?, taskId?, ids? | issueSchema[] + total; OPEN ưu tiên chặn, quá hạn, ghi cũ; PROCESSED mới đóng trước; ALL gồm cả hai nhóm (Tổ trưởng: chỉ vướng mắc của Công việc Tổ mình hoặc do mình ghi, mình xử lý) |
| `ISSUE` | Chi tiết vướng mắc | `/issues/:issueId` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC M (PROJECT); TT M (PROJECT) | FR-30, FR-31 | issueId | issueSchema + history[] (audit_log của vướng mắc) |
| `OVERVIEW` | Bảng tổng quan dự án | `/projects/:projectId/overview` | QLDA W+M (PROJECT); ĐPV W+M (PROJECT); QC W+M (PROJECT) | FR-44 | projectId, sectionId?, areaId?, warning?, myAreasOnly? | Các số liệu cũ kèm strip, actions[{role, type, count, oldest, overThreshold, filter}], behindTasks/readyForInspection, upcoming, areaGrid, quantities, crews, quality; actions gộp theo từng vai trò đang có; mọi số liệu có bộ lọc drill-down (GD-10, #140, #141) |
| `REPORT_PROGRESS` | Báo cáo tiến độ | `/projects/:projectId/reports/progress` | QLDA W (PROJECT); ĐPV W (PROJECT) | FR-45 | projectId, from, to, sectionId?, areaId?, crewId?, workTypeId?, period | DAY: hoạt động trong ngày; WEEK/MONTH: số theo trạng thái, đúng hạn, trễ hạn, PPC từng tuần (ppc()) |
| `REPORT_QUALITY` | Báo cáo chất lượng | `/projects/:projectId/reports/quality` | QLDA W (PROJECT); ĐPV W (PROJECT); QC W (PROJECT) | FR-46 | projectId, from, to, sectionId?, areaId?, crewId?, workTypeId?, timing? | { byCrew[], byWorkType[], waitHours: { avg, max }, failures[{ inspectionId, taskCode, pointName, criterion, defect, crewCode, externalCause }], weekly[] } |
| `REPORT_ISSUES` | Báo cáo vướng mắc | `/projects/:projectId/reports/issues` | QLDA W (PROJECT); ĐPV W (PROJECT) | FR-47 | projectId, from, to, sectionId?, areaId?, crewId?, workTypeId?, category?, level?, status? | { byCategory, byLevel, byStatus, resolveHours: { avg, max }, overdueOpen[], byLateTask[] } |
| `AUDIT_LOG` | Lịch sử thay đổi | `/audit-log` | QTV W (COMPANY); QLDA W (PROJECT); ĐPV W (PROJECT) | FR-49 | page?, pageSize?, projectId?, objectType?, objectId?, actorId?, action?, from?, to? | { occurredAt, deviceTime, actorName, actorRole, action, objectType, objectId, changes[{ field, old, new }], reason }[] – Quản trị viên xem lịch sử cấp công ty khi bỏ trống dự án hoặc lịch sử của dự án được chọn; vai trò dự án theo phạm vi được cấp |
| `EXPORT_EXCEL` | Xuất Excel | `/projects/:projectId/exports/:report` | QLDA W (PROJECT); ĐPV W (PROJECT); QC W (PROJECT) | FR-50 | projectId, report | Tệp .xlsx, đúng bộ lọc đang xem; dòng đầu ghi người xuất, thời điểm xuất |
| `EXPORT_INSPECTION_PDF` | Xuất phiếu PDF của một lần kiểm | `/inspections/:inspectionId/pdf` | QLDA W (PROJECT); ĐPV W (PROJECT); QC W (PROJECT) | FR-50 | inspectionId | Tệp .pdf (không ghi chữ "nghiệm thu", RL-12) |
| `EXPORT_TASK_FORM_PDF` | Xuất PDF biểu mẫu Công việc | `/tasks/:taskId/forms/:form/pdf` | QLDA W (PROJECT); ĐPV W (PROJECT); QC W (PROJECT) | FR-50 | taskId, form | Tệp PDF theo mẫu biểu; dữ liệu lấy từ hồ sơ Công việc và lần thao tác gần nhất |

<!-- SINH TỰ ĐỘNG: KẾT THÚC -->
