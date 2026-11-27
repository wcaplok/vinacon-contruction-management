# 02. Cơ sở dữ liệu và cách mỗi lệnh ghi dữ liệu

## 1. Nguồn và cách chạy

| Tệp | Nội dung | Sửa được không |
|---|---|---|
| `db/migrations/001_schema.sql` | Thiết kế CSDL gốc: 32 thực thể (DATA-01–DATA-32) thành 33 bảng, trigger, hàm, khung nhìn, quyền | Không |
| `db/migrations/002_truoc_lap_trinh.sql` | 19 điểm sửa trước khi lập trình (M00–M19), xem mục 2 | Không (sửa tiếp thì viết migration mới) |
| `db/migrations/003_*.sql`–`006_quyen_doc_v_task_health.sql` | Migration tăng dần sau thiết kế gốc | Có, chỉ thêm thay đổi; áp dụng bằng tài khoản chủ sở hữu |
| `db/seed.sql` | Dữ liệu mẫu dự án NXA (đặc tả giao diện 9.3); mật khẩu mọi tài khoản `Vinacon2026` | Thêm dữ liệu thử được |
| `db/comments.sql` | Chú thích từng bảng, cột | Cập nhật khi có migration mới |
| `db/test.sql`, `db/test_002.sql` | 77 tình huống kiểm chứng luật và quyền ở CSDL; phải đạt 77/77 | Thêm tình huống được |

Chạy lại CSDL kiểm thử: migration `001` → `002` → các migration tăng dần → `seed` → `comments`. Kiểm chứng: chạy `test.sql` rồi `test_002.sql` trong **cùng một phiên psql** (dùng bảng tạm chung). Thêm kiểm chứng tương ứng khi thêm tình huống hoặc quyền.

Kiểu TypeScript của bảng sinh bằng `kysely-codegen --dialect postgres --schema vinacon --out-file apps/api/src/db/types.ts`; chạy lại sau mỗi migration, không sửa tay tệp sinh ra.

## 2. Các điểm sửa trong 002

| Mã | Nguồn | Nội dung |
|---|---|---|
| M00 | — | Hàm `set_app_context(actor, role, action, reason, device_time, client_uuid)` và `set_app_action(action, reason, inspection_id)` thay cho `act()` của seed |
| M01 | PH-29 | Tạo dự án tự tạo bộ ngưỡng mặc định |
| M02 | PH-31 | Lý do bắt buộc khi Tạm dừng, Kết thúc (kể cả từ Tạm dừng), Mở lại dự án |
| M03 | PH-32 | Dự án phải có Quản lý dự án ngay khi tạo (kiểm cuối giao dịch) |
| M04 | PH-34 | Kích hoạt lại Tổ cần Tổ trưởng là tài khoản Hoạt động |
| M05 | PH-35 | Ngày mặc định theo giờ Việt Nam |
| M06 | PH-36 | `crew_open_tasks(crew)`, `project_crew_open_tasks(project, crew)` cho hộp từ chối |
| M07 | GD-15, D6 | Mã Công việc tự cấp `<mã khu vực>-<số ba chữ số>` khi `code` để trống |
| M08 | PH-37, D1, D3, D4, D5, D7 | Thay `fn_task_status_before`: chặn lập ở chỗ Ngừng dùng; đổi lịch, hạn, nội dung của Công việc đã giao phải có lý do; Hoàn tất, Đã hủy không đổi tên, đơn vị; Mở lại cần dự án chưa kết thúc và khu vực còn Điều phối viên; Không đạt từ Đạt, Đã báo cáo cấp tổ chỉ do kiểm bổ sung; Rút lại Thi công xong bỏ qua dòng Tiếp tục khi tìm lần báo gần nhất |
| M09 | D2 | Rà checklist (`app.action = 'CHECKLIST'`) chỉ khi Đã tiếp nhận |
| M10 | D4 | Xét yêu cầu xem xét phải có phản hồi |
| M11 | D5 | Chỉ xin miễn mục bắt buộc chưa Đạt |
| M12 | D1 QT10-14 | Lần kiểm đến muộn lưu được với `NOT_APPLIED`; hàm `latest_conclusion(task, point)` bỏ qua lần không áp dụng |
| M13 | D6 QT10-14 | Ngoại lệ về việc tiền nhiệm hết tác dụng khi việc tiền nhiệm bị Mở lại |
| M14 | D7 QT10-14 | Yêu cầu kiểm khớp trạng thái Công việc (BEFORE ở Đã tiếp nhận; AFTER, REINSPECT ở Thi công xong; kiểm bổ sung ở Đã báo cáo cấp tổ) |
| M15 | D3, D12 QT10-14 | Chuyển cấp vướng mắc phải có lý do; tự tăng `escalation_count` |
| M16 | PH-33 | Kết thúc vai trò Điều phối viên tự kết thúc khu vực phụ trách; chặn bỏ trống khu vực đang có việc mở |
| M17 | PH-38 | Mỗi Loại công việc tối đa một phiên bản Nháp hoặc Chờ ban hành (Cần xác thực khi khảo sát thực tế) |
| M18 | D8 QT10-14 | `v_task_tracking` thêm hạng mục, Loại công việc, Tổ, nội dung vướng mắc chặn và ba cờ Cần chú ý; hàm `consecutive_fails(task)` |
| M19 | 10.3 | `ppc()` thêm lọc khu vực, Tổ, Loại công việc; sửa lỗi cộng nhầm ngày dừng cho Công việc chưa từng Tạm dừng |

Giữ nguyên CSDL (không sửa), xử lý ở giao diện hoặc ghi "Cần xác thực khi khảo sát thực tế": D7, D8, D9 của QT05-09 (ngoại lệ, yêu cầu còn chờ khi Công việc đi tiếp; việc tiền nhiệm được miễn rồi đổi trạng thái; khai báo lại việc tiền nhiệm khi Tạm dừng); D2 QT10-14 (`HELD` chỉ hiện chữ khi Công việc còn Tạm dừng); D10 (ô mô tả lỗi chỉ hiện khi tiêu chí Không đạt); D11 (nhắc lại theo chu kỳ ngưỡng, xem docs/06); PH-27, PH-28 (điều kiện xóa theo GD-06).

## 3. Biến phiên của giao dịch

Trigger đọc các biến đặt bằng `set_config(..., true)` (chỉ sống trong giao dịch):

| Biến | Đặt bởi | Dùng ở |
|---|---|---|
| `app.actor_id` | `set_app_context` | `audit_log.actor_id`, `task_status_history.changed_by`, `complete_blockers` (RL-05) |
| `app.actor_role` | `set_app_context` | `audit_log.actor_role`: vai trò dùng cho thao tác (`ADMIN`, `PROJECT_MANAGER`, `COORDINATOR`, `QC`, `CREW_LEADER`, `SYSTEM`) |
| `app.action` | `set_app_context`, `set_app_action` | Mã thao tác. **Khi đổi `task.status`, giá trị phải đúng mã chuyển đổi** của `task_transition_rule` (`ASSIGN`, `START`…), nếu không trigger báo `[3.6.1]` |
| `app.reason` | như trên | Lý do; bắt buộc với `REVOKE`, `REOPEN`, `SUSPEND`, `CANCEL`, `REQUEST_REVISION`, đổi lịch hạn nội dung đã giao, chuyển cấp vướng mắc, chưa đồng ý, các trạng thái dự án |
| `app.device_time` | `set_app_context` | Thời điểm ghi trên máy (FR-53) → `audit_log.device_time`, `task_status_history.device_time` |
| `app.client_uuid` | `set_app_context` | Mã gửi từ máy → `task_status_history.client_uuid` (chống trùng khi gửi lại) |
| `app.inspection_id` | `set_app_action(…, inspection_id)` | Lần kiểm làm đổi trạng thái → `task_status_history.inspection_id` |

## 4. Mẫu bắt buộc: `withAction`

Với giao dịch nghiệp vụ, `withAction` đặt `search_path` cục bộ giao dịch về `vinacon` trước khi chạy trigger; sau đó thu thập các dòng `audit_log` và thông báo mới của chính giao dịch (`xmin`), giới hạn theo ID bắt đầu để dùng chỉ mục. Thu cả khi chưa có thiết bị đăng ký, để một thiết bị mở SSE giữa lúc giao dịch đang chạy vẫn nhận được COMMIT sau đó. Chỉ sau khi giao dịch COMMIT mới phát tín hiệu xóa bộ nhớ đệm tới các kết nối trong tiến trình API; rollback/thử lại không phát. Không sửa trigger, không thêm bảng, không ghi lại nhật ký hay thông báo; bỏ phần thu thập với cập nhật hoạt động phiên. Lỗi ở một kết nối nhận không được biến giao dịch đã COMMIT thành lỗi ghi.

```ts
// apps/api/src/db/withAction.ts
import { sql, type Transaction } from 'kysely';
import { db, type DB } from './kysely';
import { mapDbError } from './errors';

export interface ActionOpts { reason?: string | null; deviceTime?: string | null; clientUuid?: string | null }
export type Trx = Transaction<DB>;

/** Mở MỘT giao dịch ghi, đặt app.* rồi chạy fn. Mọi lệnh và tác vụ nền ghi dữ liệu đều đi qua đây. */
export async function withAction<T>(ctx: ActorCtx, action: string, fn: (trx: Trx) => Promise<T>, opts: ActionOpts = {}): Promise<T> {
  try {
    return await db.transaction().execute(async (trx) => {
      await sql`SELECT vinacon.set_app_context(${ctx.accountId}, ${ctx.actingRole}, ${action},
                ${opts.reason ?? null}, ${opts.deviceTime ?? null}::timestamptz, ${opts.clientUuid ?? null}::uuid)`.execute(trx);
      return fn(trx);
    });
  } catch (e) {
    throw await mapDbError(e);     // docs/04 mục 3; với FR-25, RL-17 đọc lại danh sách điều kiện
  }
}

/** Đổi mã thao tác giữa giao dịch: trước MỖI lần đổi trạng thái hoặc bước có ý nghĩa riêng trong nhật ký */
export const setAction = (trx: Trx, action: string, reason?: string | null, inspectionId?: number | null) =>
  sql`SELECT vinacon.set_app_action(${action}, ${reason ?? null}, ${inspectionId ?? null})`.execute(trx);
```

- `ctx.actingRole` là vai trò khớp với `actors` của lệnh ở bước `authorize` (người giữ nhiều vai trò: vai trò đầu tiên khớp). Tác vụ nền dùng `accountId = null`, `actingRole = 'SYSTEM'`.
- Lỗi tuần tự hóa, khóa chết (`40001`, `40P01`) thử lại tối đa 2 lần; lỗi khác không thử lại.
- Không dùng `SET` không có `LOCAL`; không mở giao dịch lồng; không gọi `withAction` trong `withAction`.

## 5. Công thức ghi của từng lệnh

Ký hiệu: `setAction(X, lý do)` trước bước, "→ notify E" là gọi `notify(trx, E, …)` trong cùng giao dịch. Bước có dấu ⚠ là chỗ hay sai.

### 5.1 Đăng nhập, tài khoản (QT01)

| Lệnh | Các bước |
|---|---|
| `AUTH_LOGIN` | 1. Tìm `account` theo `phone`; không có → 401 câu `LOGIN_FAILED`. 2. `login_blocked_until > now()` → `LOGIN_THROTTLED`. 3. So mật khẩu (bcrypt). Sai: `failed_login_count + 1`; đến 5 thì `login_blocked_until = now() + 15 phút`, `failed_login_count = 0`; trả `LOGIN_FAILED` (lần thứ 5 trả `LOGIN_THROTTLED`). 4. Đúng mà `status = 'LOCKED'` → `ACCOUNT_LOCKED`. 5. Kiểm kênh (docs/03 mục 4) → `WRONG_CHANNEL`. 6. `failed_login_count = 0`; thêm `auth_session` (`channel`; Web: `expires_at = now() + 8 giờ`; Mobile: `device_platform`, `push_token`, `expires_at = NULL`); mã phiên 32 byte ngẫu nhiên, lưu SHA-256. 7. Trả `{ token, me }`. Ghi bằng `withAction` với `actingRole = 'SYSTEM'` |
| `AUTH_LOGOUT` | `ended_at = now()`, `end_reason = 'LOGOUT'` cho phiên hiện tại |
| `AUTH_CHANGE_PASSWORD` | So mật khẩu hiện tại; lưu băm mới; `must_change_password = false`. Được gọi khi đang `must_change_password` |
| `AUTH_SET_PUSH_TOKEN` | Cập nhật `push_token`, `device_platform` của phiên Mobile hiện tại; `pushToken = null` gỡ thiết bị khỏi danh sách nhận thông báo đẩy khi người dùng tắt quyền |
| `ACCOUNT_CREATE` | Sinh mật khẩu tạm 10 ký tự có chữ và số; thêm `account` với `must_change_password = true`; trả mật khẩu tạm trong `data.tempPassword` (chỉ lần này) |
| `ACCOUNT_LOCK` | ⚠ Trước khi khóa, đọc việc đang giữ (truy vấn `ACCOUNT_HOLDINGS`). `status = 'LOCKED'`, `lock_reason`, `locked_at = now()` (trigger kết thúc mọi phiên). Gọi `issueHandler.reassignForAccount(trx, accountId)` (mục 5.6). → notify `ACCOUNT_LOCKED_WITH_HOLDINGS` cho Quản lý dự án của từng dự án liên quan. Không gỡ phân công Tổ, không kết thúc vai trò |
| `ACCOUNT_UNLOCK` | `status = 'ACTIVE'`, `lock_reason = NULL`, `locked_at = NULL`, `failed_login_count = 0`, `login_blocked_until = NULL` |
| `ACCOUNT_RESET_PASSWORD` | Mật khẩu tạm mới; `must_change_password = true`, `failed_login_count = 0`, `login_blocked_until = NULL`; xóa `push_token`, `device_platform` của mọi phiên Mobile đang mở để ngừng gửi đẩy, nhưng giữ phiên đăng nhập (FR-03 (2), NFR-12) |

### 5.2 Tổ, dự án, danh mục (QT02–QT04)

| Lệnh | Các bước |
|---|---|
| `CREW_CREATE` | Thêm `crew`; thêm `crew_member` (`role = 'LEADER'`, `account_id = leaderAccountId`, họ tên lấy từ tài khoản). Trigger hoãn kiểm đúng một Tổ trưởng |
| `CREW_DEACTIVATE` | `status = 'INACTIVE'`; lỗi `[FR-05]` → `BLOCKED` với `crew_open_tasks(crewId)` |
| `CREW_CHANGE_LEADER` | ⚠ Thứ tự: 1. `valid_to = vn_today()` cho dòng LEADER hiệu lực. 2. Thêm dòng LEADER mới. 3. Với vướng mắc chưa đóng có `handler_id` = Tổ trưởng cũ: `handler_id` = Tổ trưởng mới (→ notify `ISSUE_TRANSFERRED`). 4. → notify `CREW_LEADER_CHANGED` |
| `CREW_MEMBER_ADD/LEAVE/RETURN/EDIT` | Chỉ dòng `WORKER`. Nghỉ: `valid_to = vn_today()`. Quay lại: thêm dòng mới cùng họ tên, ghi chú |
| `PROJECT_CREATE` | Thêm `project` (`created_by` = Quản trị viên) rồi `project_member` PROJECT_MANAGER cùng giao dịch (M03 kiểm cuối giao dịch; M01 tạo ngưỡng) |
| `PROJECT_ACTIVATE…REOPEN` | Đổi `project.status` với `app.reason`; `[FR-09]` từ CLOSE → `BLOCKED` với danh sách Công việc mở, vướng mắc chưa đóng |
| `PROJECT_REPLACE_MANAGER` | Thêm PROJECT_MANAGER mới rồi `valid_to = now()` cho `endMemberId`; `reassignForProject` |
| `SECTION_DELETE`, `AREA_DELETE` | `DELETE`; lỗi khóa ngoại (`23503`) → `RULE` câu "Đã có khu vực / Công việc / người phụ trách; dùng Ngừng dùng" (GD-06). GD-06 chặt hơn SRS FR-10 (4) ("chỉ khi chưa có Công việc") vì dòng khu vực phụ trách không xóa được (RL-19): Cần xác thực khi khảo sát thực tế |
| `TRADE_CREATE`, `TRADE_UPDATE`, `TRADE_DELETE` | Quản lý danh mục dùng chung trong `withAction`; tên tối đa 50 ký tự, trùng tên trả `CONFLICT` cho ô nhập. Khi xóa, khóa nghề rồi đếm `crew` và `work_type`; nếu còn tham chiếu thì trả `BLOCKED` với số lượng từng loại. Migration `004_quan_ly_danh_muc_nghe.sql` chỉ cấp `DELETE` cho `vinacon_app` trên `trade`. |
| `MEMBER_ADD` | Thêm `project_member`; vai trò COORDINATOR thì thêm `area_assignment` cho từng `areaId` |
| `MEMBER_SET_AREAS` | So danh sách: dòng bỏ thì `valid_to = now()`, dòng mới thì thêm. Sau đó `reassignForProject` |
| `MEMBER_END` | `valid_to = now()` (trigger tự kết thúc khu vực phụ trách và chặn bỏ trống khu vực có việc mở – `[FR-11]` → `BLOCKED`); `reassignForProject` |
| `PROJECT_CREW_REMOVE` | `left_on = coalesce(leftOn, vn_today())`, `leave_reason`; `[FR-12]` → `BLOCKED` với `project_crew_open_tasks`; thành công thì `reassignForProject` |
| `THRESHOLD_UPDATE` | Cập nhật `project_threshold`, `updated_at = now()` |
| `WORK_TYPE_COPY` | Thêm `work_type` cùng mã, tên, nghề, mô tả; thêm `catalog_version` số 1 DRAFT; sao chép mục checklist, mốc, tiêu chí từ phiên bản EFFECTIVE của nguồn |
| `WORK_TYPE_DELETE` | Xóa các phiên bản DRAFT (con tự xóa theo `ON DELETE CASCADE`) rồi xóa `work_type`; còn phiên bản đã gửi hoặc Công việc → khóa ngoại → `RULE` "dùng Ngừng dùng" |
| `CATALOG_DRAFT_CREATE` | `version_no = max + 1`; sao chép nội dung từ `fromVersionId` nếu có (M17 chặn bản Nháp thứ hai) |
| `CATALOG_DRAFT_SAVE` | Xóa `checklist_item`, `inspection_point` của bản Nháp rồi thêm lại theo thứ tự; `sort_order` = vị trí trong mảng |
| `CATALOG_SUBMIT` / `ISSUE` / `RETURN` | `status` = PENDING / EFFECTIVE (+ `issued_by`, `issued_at`) / DRAFT (+ `return_reason`). Trigger kiểm đủ mốc, tiêu chí và tự đổi bản cũ sang SUPERSEDED |

### 5.3 Lập, giao, thu hồi (QT05–QT07)

**`TASK_CREATE`**: khối lượng tùy chọn; nếu nhập thì phải dương, tối đa hai chữ số thập phân và có một đơn vị trong danh sách cố định. Không nhận đơn vị nếu thiếu khối lượng. Lấy `catalog_version_id` = phiên bản EFFECTIVE của Loại công việc; thêm `task` không có `code` (M07 cấp mã); `setAction('ADD_PREDECESSOR')` rồi thêm `task_predecessor` cho từng việc tiền nhiệm. Trả `{ id, data: { code } }`.

**`TASK_UPDATE_DRAFT`**: chỉ khi chưa có dòng `crew_assignment` nào; khối lượng và đơn vị phải cùng có hoặc cùng trống; đổi Loại công việc thì gắn lại phiên bản EFFECTIVE.

**`TASK_CLONE`**: với mỗi khu vực đích (đều trong khu vực phụ trách): thêm `task` sao chép Loại công việc, phiên bản EFFECTIVE hiện tại, tên, nội dung, ngày, khối lượng, đơn vị, yêu cầu kỹ thuật, tài liệu; không sao chép Tổ, việc tiền nhiệm, trạng thái.

**`TASK_ASSIGN`** (mỗi Công việc, cùng một giao dịch):
1. `setAction('ASSIGN')`.
2. Thêm `crew_assignment(task_id, crew_id, assigned_by)`.
3. `UPDATE task SET status = 'AWAITING_ACCEPTANCE'`.
4. → notify `TASK_ASSIGNED`.

**`TASK_ACCEPT`**: `setAction('ACCEPT')`; `UPDATE crew_assignment SET accepted_by, accepted_at = now()` của phân công hiệu lực; rồi `UPDATE task SET status = 'ACCEPTED'`; → notify `TASK_ACCEPTED`.

**Thu hồi – `services/task-ops.revoke(trx, taskId, reason, actor)`**, dùng chung cho `TASK_REVOKE` và `REVIEW_REQUEST_DECIDE` (REVOKE):
1. Đọc Tổ trưởng hiện tại của Tổ đang giữ (để báo sau).
2. `setAction('REVOKE', reason)`.
3. ⚠ `UPDATE crew_assignment SET revoked_by, revoked_at = now(), revoke_reason = reason WHERE task_id AND revoked_at IS NULL` **trước** khi đổi trạng thái (trigger REVOKE kiểm phân công đã thu hồi).
4. `UPDATE task SET status = 'UNASSIGNED'`.
5. `setAction('REVOKE_CLEANUP', reason)`; rồi:
   - `review_request` PENDING → `WITHDRAWN`, `withdrawn_at = now()`, `withdraw_reason = 'Thu hồi Công việc: ' + reason`.
   - `start_exception` PENDING → `WITHDRAWN` (`closed_at`, `close_reason`); APPROVED → `EXPIRED` (`closed_at`, `close_reason`).
   - `inspection_request` WAITING, ON_HOLD → `WITHDRAWN` (`closed_at`, `withdraw_reason`).
   - `checklist_result` của Công việc: `result = 'NOT_PASS'`, `waived_by_exception_id = NULL`, `recorded_by = actor`, `recorded_at = now()`. Lần kiểm mốc trước thi công đã Đạt giữ nguyên (không đụng `inspection`).
6. `setAction('ISSUE_ESCALATE', 'Thu hồi Công việc khỏi Tổ')`; vướng mắc chưa đóng cấp `CREW` → `level = 'COORDINATION'`, `handler_id = issueHandler.handlerFor('COORDINATION', task)` (→ notify `ISSUE_ESCALATED`). Sau đó `issueHandler.reassignForTask(trx, taskId)`.
7. → notify `TASK_REVOKED` (Tổ trưởng cũ).
8. Có `newCrewId` thì chạy các bước của `TASK_ASSIGN` cho Công việc này.

**`REVIEW_REQUEST_DECIDE`**: `setAction('REVIEW_REQUEST_DECIDE', response)`; `UPDATE review_request SET status = 'DECIDED', decision, response, decided_by, decided_at = now()`. Rồi theo quyết định: `RESCHEDULE` → các bước của `TASK_CHANGE_PLAN` với lý do = `response`; `REVOKE` → `revoke(trx, taskId, response)` (+ giao Tổ mới nếu có). → notify `REVIEW_DECIDED`. Kênh Mobile chỉ nhận `KEEP` (ngược lại `FORBIDDEN`).

**`REVIEW_REQUEST_CREATE`**: thêm `review_request(task_id, assignment_id = phân công hiệu lực, requested_by, reason_code, proposal, note)`; trigger kiểm trạng thái, chỉ mục duy nhất chặn yêu cầu thứ hai. → notify `REVIEW_REQUESTED`.

### 5.4 Điều kiện bắt đầu (QT08)

| Lệnh | Các bước |
|---|---|
| `CHECKLIST_SAVE` | `setAction('CHECKLIST')`; với mỗi mục: `INSERT checklist_result (task_id, checklist_item_id, version_id = task.catalog_version_id, result, note, recorded_by, recorded_at = now()) ON CONFLICT (task_id, checklist_item_id) DO UPDATE SET result, note, recorded_by, recorded_at`. Nếu ghi Đạt thì xóa `waived_by_exception_id`; nếu ghi Chưa đạt thì giữ dấu miễn hiện có |
| `INSPECTION_REQUEST_BEFORE` | Thêm `inspection_request(task_id, inspection_point_id, version_id, request_type = 'BEFORE', created_by, note)`; trigger kiểm Đã tiếp nhận, chưa Đạt; `uq_ir_open` chặn trùng. → notify `INSPECTION_REQUESTED` |
| `INSPECTION_REQUEST_WITHDRAW` | Chỉ yêu cầu BEFORE đang WAITING: `status = 'WITHDRAWN'`, `closed_at`, `withdraw_reason = 'Tổ trưởng rút'` |
| `EXCEPTION_REQUEST` | Thêm `start_exception(task_id, assignment_id, requested_by, reason, risk, mitigation)`; thêm `start_exception_item` cho từng mục, từng việc tiền nhiệm (trigger M11 chặn mục an toàn, mục không bắt buộc, mục đã Đạt, việc tiền nhiệm chưa Thi công xong). → notify `EXCEPTION_REQUESTED` |
| `EXCEPTION_DECIDE` | Chỉ ngoại lệ PENDING. Duyệt: `setAction('APPROVE_EXCEPTION')`; `status = 'APPROVED'`, `decided_by`, `decided_at`, `decision_note`; với từng mục checklist của ngoại lệ, chỉ gắn dấu miễn nếu kết quả hiện tại chưa Đạt. Kết quả Chưa đạt được gắn `waived_by_exception_id = ex.id`; mục chưa ghi được thêm với `result = 'NOT_PASS'`; mục đã Đạt giữ nguyên kết quả và không bị đánh dấu miễn. Không duyệt: `status = 'REJECTED'`, `decision_note` bắt buộc. → notify `EXCEPTION_DECIDED` |
| `EXCEPTION_WITHDRAW` | Tổ trưởng của phân công hiện tại chỉ rút ngoại lệ PENDING; ghi `status = 'WITHDRAWN'`, `closed_at`, `close_reason` và lý do vào audit log. Không phát thông báo mới. |
| `TASK_START` | `setAction('START')`; `UPDATE task SET status = 'IN_PROGRESS'`. `[FR-25]` → `BLOCKED` với `start_blockers(taskId)`. → notify `TASK_STARTED` |

### 5.5 Thực hiện (QT09)

Ba lệnh ghi được khi mất kết nối đi qua `services/offline.ts` (docs/07): kiểm trùng theo `clientUuid`, rồi quyết định áp dụng.

**`PROGRESS_UPDATE`**: `quantityToday` nếu có phải dương, không quá hai chữ số thập phân; chỉ chấp nhận khi Công việc có khối lượng dự kiến. Mọi dòng trong ngày đều cộng dồn. Vượt dự kiến không chặn ghi, nhưng Mobile xác nhận số vượt trước khi lưu; nếu một lần nhập vượt cả khối lượng dự kiến thì yêu cầu xác nhận lần hai.
1. Trùng: đã có `progress_update.client_uuid = clientUuid` → trả `{ ok, duplicate: true }`.
2. Áp dụng được khi: Công việc ở IN_PROGRESS hoặc REWORK_REQUIRED, người gửi vẫn là Tổ trưởng hiệu lực của Tổ đang giữ Công việc.
3. `setAction('PROGRESS')` với `deviceTime`, `clientUuid`; thêm `progress_update(task_id, step, quantity_today, recorded_by, recorded_at = deviceTime, is_applied, client_uuid)`. Trigger cộng dồn khi `is_applied`.
4. Có `logContent`: thêm `daily_log(task_id, log_date = ngày VN của deviceTime, content, worker_count, progress_update_id, recorded_by, recorded_at = deviceTime)` (không đặt `client_uuid`, dòng tiến độ đã giữ mã).
5. Không áp dụng được: `is_applied = false`; → notify `SYNC_NOT_APPLIED`; trả `applied: 'NOT_APPLIED'`.

**`DAILY_LOG_CREATE`**: Công việc không ở COMPLETED, CANCELLED (ngược lại `RULE` FR-27, đặc tả giao diện 10.2); thêm `daily_log` với `log_date = coalesce(logDate, vn_today())`, `recorded_at = now()`. Ghi đính chính: `corrects_log_id` (trigger kiểm cùng Công việc).

**`TASK_REPORT_DONE`**:
1. Trùng: đã có `task_status_history.client_uuid = clientUuid` → `duplicate`.
2. Áp dụng được khi Công việc ở IN_PROGRESS, người gửi là Tổ trưởng hiệu lực của Tổ đang giữ.
3. `set_app_context` với `action = 'REPORT_DONE'`, `reason = note`, `deviceTime`, `clientUuid`; `UPDATE task SET status = 'CONSTRUCTION_DONE'`.
4. `setAction('INSPECTION_REQUEST')`; với mỗi mốc AFTER của phiên bản mà `latest_conclusion(task, point)` khác PASS và chưa có yêu cầu mở: thêm `inspection_request(request_type = 'AFTER')`.
5. → notify `INSPECTION_REQUESTED` (một thông báo cho mỗi yêu cầu).
6. Không áp dụng được: không đổi gì; → notify `SYNC_NOT_APPLIED`; trả `NOT_APPLIED`.

**`TASK_WITHDRAW_DONE`**: đọc dòng `task_status_history` gần nhất có `to_status = 'CONSTRUCTION_DONE'` và `action IN ('REPORT_DONE', 'REPORT_FIXED', 'REOPEN')` (bỏ dòng Tiếp tục sau Tạm dừng; dòng đó là REOPEN thì không cho rút); `setAction('WITHDRAW_DONE')`; `UPDATE task SET status = <from_status của dòng đó>` (trigger kiểm điều kiện FR-28 (2)); yêu cầu AFTER, REINSPECT đang WAITING → `WITHDRAWN` với lý do "Tổ trưởng rút lại Thi công xong"; → notify `CONSTRUCTION_DONE_WITHDRAWN`.

**`TASK_REPORT_FIXED`**: như `TASK_REPORT_DONE` nhưng từ REWORK_REQUIRED, `action = 'REPORT_FIXED'`, ghi chú khắc phục ở `reason`; bước 4 thêm `inspection_request(request_type = 'REINSPECT')` cho mỗi mốc AFTER có `latest_conclusion = 'FAIL'`.

### 5.6 Vướng mắc (QT10) – `services/issue-handler.ts`

**Cấp chọn sẵn khi `level` để trống (FR-29 (1))**: mọi trường hợp là `COORDINATION`. Màn hình MH-M14 (QC ghi khi hiện trường chưa sẵn sàng) gửi sẵn `level = 'CREW'`. Công việc Chưa phân tổ thì không được `CREW` (trigger chặn).

**`handlerFor(level, task)`**:

| Cấp | Người xử lý |
|---|---|
| `CREW` | Tổ trưởng hiệu lực (tài khoản Hoạt động) của Tổ đang giữ Công việc; không có (Tổ trưởng bị khóa tài khoản, Tổ đã rút) thì Điều phối viên phụ trách khu vực, không có nữa thì Quản lý dự án (SRS 3.6.2) |
| `COORDINATION` | Điều phối viên phụ trách khu vực (vai trò, khu vực phụ trách còn hiệu lực, tài khoản Hoạt động); nhiều người thì người được phân sớm nhất (`area_assignment.valid_from`, rồi `id`); không có ai thì Quản lý dự án |
| `PROJECT` | Quản lý dự án hiệu lực (nhiều người thì người được phân sớm nhất) |

**Quyền của người ghi nhận – `reporterRightsHolders(issue)`** (SRS 3.6.2), tính lúc dùng, không lưu:

| Người ghi nhận | Còn quyền khi | Mất quyền thì quyền chuyển cho |
|---|---|---|
| Tổ trưởng | Là Tổ trưởng hiệu lực của Tổ đang giữ Công việc | Tổ trưởng hiện tại của Tổ, nếu Tổ còn giữ Công việc, còn trong dự án, tài khoản Hoạt động; nếu không thì Điều phối viên phụ trách khu vực (không có thì Quản lý dự án) |
| QC | Còn vai trò QC hiệu lực trong dự án, tài khoản Hoạt động | Các QC hiệu lực của dự án |
| Điều phối viên | Còn phụ trách khu vực, tài khoản Hoạt động | Điều phối viên phụ trách khu vực; không có thì Quản lý dự án |
| Quản lý dự án | Còn vai trò, tài khoản Hoạt động | Quản lý dự án hiện tại của dự án |

**Chuyển người xử lý khi mất quyền – `reassignForTask / reassignForProject / reassignForAccount`**: với mỗi vướng mắc chưa đóng trong phạm vi, nếu `handler_id` không còn là người hợp lệ của cấp hiện tại (theo bảng `handlerFor`, Quản lý dự án luôn hợp lệ ở mọi cấp khi đứng thay) thì `handler_id = handlerFor(level, task)` với `setAction('ISSUE_TRANSFER', 'Người xử lý không còn quyền trên Công việc')`; → notify `ISSUE_TRANSFERRED`. Gọi sau: thu hồi Công việc, đổi Tổ trưởng, khóa tài khoản, kết thúc vai trò, đổi khu vực phụ trách, rút Tổ, thay Quản lý dự án.

| Lệnh | Các bước |
|---|---|
| `ISSUE_CREATE` | Trùng `client_uuid` → `duplicate`. Kiểm `checklistItemId` thuộc phiên bản của Công việc, `inspectionId` thuộc Công việc. Trực tuyến: Công việc ở COMPLETED, CANCELLED → `RULE`. Ngoại tuyến gửi lại: vẫn lưu; người ghi đã mất quyền trên Công việc thì lưu ở cấp `COORDINATION` (FR-53 (5)). `crew_id` = Tổ đang giữ (có thể rỗng). `recorded_at = coalesce(deviceTime, now())`. `setAction('ISSUE_CREATE')`; thêm `issue(..., status 'NEW', reporter_id, handler_id = handlerFor(level, task))`. → notify `ISSUE_NEW` |
| `ISSUE_ACCEPT` | `status = 'IN_PROGRESS'` (trigger ghi `accepted_at`). → notify `ISSUE_ACCEPTED` |
| `ISSUE_ESCALATE` | `setAction('ISSUE_ESCALATE', reason)`; `level`, `handler_id = handlerFor(level mới)`; trạng thái giữ nguyên. → notify `ISSUE_ESCALATED` |
| `ISSUE_RESOLVE` | `setAction('ISSUE_RESOLVE')`; `status = 'RESOLVED'`, `resolution`. Người xử lý cũng là người ghi nhận (hoặc nằm trong `reporterRightsHolders`) thì `setAction('ISSUE_CLOSE')`, `status = 'CLOSED'` luôn. → notify `ISSUE_RESOLVED` hoặc, khi đóng luôn và `is_blocking`, `BLOCKING_ISSUE_CLOSED` |
| `ISSUE_CONFIRM_CLOSE` | `status = 'CLOSED'`; `is_blocking` → notify `BLOCKING_ISSUE_CLOSED` |
| `ISSUE_REJECT_RESOLUTION` | `setAction('ISSUE_REJECT', reason)`; `status = 'IN_PROGRESS'`. → notify `ISSUE_REJECTED` |
| `ISSUE_MARK_EXTERNAL` | `external_cause`, `external_cause_by`, `external_cause_at = now()` (CSDL đòi vướng mắc gắn lần kiểm) |

### 5.7 Theo dõi, điều chỉnh (QT11)

| Lệnh | Các bước |
|---|---|
| `TASK_CHANGE_PLAN` | Kiểm tra cặp khối lượng/đơn vị; nếu đơn vị khác hiện tại thì từ chối khi đã có bất kỳ dòng `progress_update`. `setAction('TASK_CHANGE_PLAN', reason)`; cập nhật các trường gửi lên (trigger M08 đòi lý do, chặn ở Hoàn tất, Đã hủy). → notify `TASK_PLAN_CHANGED` |
| `TASK_SUSPEND` | `setAction('SUSPEND', reason)`; `status = 'SUSPENDED'`; `inspection_request` WAITING → `ON_HOLD`. → notify `TASK_SUSPENDED` |
| `TASK_RESUME` | Đọc `from_status` của dòng SUSPEND gần nhất; `setAction('RESUME')`; `status = from_status` (trigger cộng ngày dừng); `inspection_request` ON_HOLD → WAITING; rồi áp dụng các lần kiểm `HELD` (mục 5.9). → notify `TASK_RESUMED` |
| `TASK_CANCEL` | `setAction('CANCEL', reason)`; `status = 'CANCELLED'`; `setAction('CANCEL_CLEANUP', reason)`: yêu cầu kiểm WAITING, ON_HOLD → WITHDRAWN; yêu cầu xem xét PENDING → WITHDRAWN; ngoại lệ PENDING → WITHDRAWN. Đọc Công việc phụ thuộc (`task_predecessor.predecessor_id = taskId`). → notify `TASK_CANCELLED`; trả `data.dependents`. Vướng mắc chưa đóng giữ nguyên (FR-36 (4)) |

### 5.8 Kiểm tra (QT12, QT13)

**`PHOTO_UPLOAD`** (multipart): nhận tệp ≤ 1 MB, kiểu jpeg, png, webp; tính SHA-256. Khi dùng đĩa, lưu tệp ở `storage/inspections/<yyyy>/<mm>/<clientUuid>.<đuôi>`; `file_key` là đường dẫn tương đối tính từ `storage/`. Khi dùng Cloudinary, lưu ảnh `authenticated` cùng thông tin ràng buộc lượt tải; `file_key` có dạng `inspections/cloudinary/<clientUuid>.<đuôi>`. Gửi lại cùng `clientUuid` với cùng ảnh và yêu cầu trả lại kết quả cũ. Dòng `inspection_photo` được thêm ở `INSPECTION_RECORD`.

**`INSPECTION_RECORD`**:
1. Trùng: đã có `inspection.client_uuid = clientUuid` → `duplicate`.
2. `SELECT … FROM inspection_request WHERE id = requestId FOR UPDATE` (hai QC cùng kiểm một dòng thì người sau thấy đã kiểm); đọc Công việc `FOR UPDATE`.
3. `crew_id` = Tổ đang giữ Công việc; đã thu hồi thì Tổ của phân công gần nhất.
4. Chọn cách áp dụng:

| Tình huống | `apply_status` |
|---|---|
| Yêu cầu WAITING, người ghi còn vai trò QC | `APPLIED` |
| Yêu cầu ON_HOLD (Công việc Tạm dừng) | `HELD` |
| Yêu cầu đã INSPECTED (QC khác đã ghi) hoặc WITHDRAWN (rút lại, thu hồi, hủy), hoặc người ghi không còn vai trò QC | `NOT_APPLIED` |

5. `set_app_context(action = 'INSPECTION_RECORD', device_time = deviceTime, client_uuid)`; thêm `inspection(request_id, task_id, inspection_point_id, crew_id, inspector_id, recorded_at = deviceTime, conclusion, remark, apply_status, client_uuid)`. Trigger RL-05 chặn người kiểm là Tổ trưởng của Tổ thực hiện (trả `RULE`, ứng dụng xếp mục vào "không áp dụng được").
6. Thêm `criterion_result` cho mọi tiêu chí của mốc; thêm `inspection_photo` (đọc `sha256`, `size_bytes`, `mime_type` từ tệp đã lưu; `taken_by` = người kiểm; `criterion_result_id` theo `criterionId`; `client_uuid` của ảnh). Trigger hoãn kiểm đủ tiêu chí, kết luận khớp, Không đạt có ảnh.
7. Chỉ khi `APPLIED` (hoặc `HELD` được áp dụng lúc Tiếp tục):
   - Mọi mốc (trước và sau thi công), kết luận `FAIL`: số lần Không đạt liên tiếp của **chính mốc đó** (đếm các lần kiểm có hiệu lực, có lần Đạt thì đếm lại từ 0) ≥ `consecutive_fail_limit` → notify `CONSECUTIVE_FAIL` (FR-40).
   - Mốc BEFORE không đổi trạng thái (RL-07); các bước dưới chỉ cho mốc AFTER.
   - `FAIL`: `setAction('INSPECT_FAIL', null, inspection.id)`; `status = 'REWORK_REQUIRED'` (từ CONSTRUCTION_DONE; hoặc từ PASSED, CREW_REPORTED khi yêu cầu là kiểm bổ sung).
   - `PASS` và Công việc ở CONSTRUCTION_DONE và `pass_blockers(task)` rỗng: `setAction('INSPECT_PASS', null, inspection.id)`; `status = 'PASSED'`; → notify `TASK_PASSED`. Còn mốc khác chưa Đạt thì giữ Thi công xong. Ở PASSED, CREW_REPORTED (kiểm bổ sung Đạt) thì giữ nguyên.
8. → notify `INSPECTION_RECORDED`; `NOT_APPLIED` thì thêm `SYNC_NOT_APPLIED` và trả `applied: 'NOT_APPLIED'` kèm lý do (mẫu D1 QT10-14: "Mốc này đã có kết quả do QC khác ghi lúc …; lần kiểm của bạn được lưu nhưng không áp dụng").

### 5.9 Áp dụng lần kiểm HELD khi Tiếp tục

Trong `TASK_RESUME`, sau khi đổi trạng thái: lấy các `inspection` của Công việc có `apply_status = 'HELD'`, `recorded_at` sau dòng SUSPEND gần nhất, chưa có dòng `task_status_history.inspection_id` trỏ tới, sắp theo `recorded_at`; với mỗi lần kiểm chạy bước 7 của mục 5.8 với chính lần kiểm đó. Lần kiểm không đổi được trạng thái (Công việc không ở trạng thái hợp lệ) thì bỏ qua. Giao diện chỉ hiện chữ "Chờ áp dụng khi Tiếp tục" khi Công việc còn Tạm dừng.

### 5.10 Báo cáo cấp tổ, Hoàn tất, Mở lại (QT14)

| Lệnh | Các bước |
|---|---|
| `CREW_REPORT_SUBMIT` | Tổ trưởng: Công việc PASSED, Tổ còn giữ, còn trong dự án. Điều phối viên gửi thay: chỉ khi điều kiện `REOPENED_AND_CREW_GONE` (docs/05) và có `proxyReason`. Thêm `crew_report(task_id, summary, has_backlog, backlog_note, submitted_by, is_proxy, proxy_reason)` (trigger cấp `submission_no`); `setAction('SUBMIT_REPORT')`; `status = 'CREW_REPORTED'`. → notify `CREW_REPORT_SUBMITTED` |
| `TASK_REQUEST_REVISION` | Báo cáo gần nhất: `revision_reason = reason`, `reviewed_by`, `reviewed_at = now()`; `setAction('REQUEST_REVISION', reason)`; `status = 'PASSED'`. → notify `REVISION_REQUESTED` |
| `TASK_CONFIRM_COMPLETE` | `setAction('CONFIRM_COMPLETE')`; `status = 'COMPLETED'` (`[RL-17]` → `BLOCKED` với `complete_blockers`); báo cáo gần nhất: `reviewed_by`, `reviewed_at`. Với mỗi Công việc phụ thuộc ở AWAITING_ACCEPTANCE, ACCEPTED mà mọi việc tiền nhiệm đã COMPLETED → notify `PREDECESSORS_READY` |
| `INSPECTION_REQUEST_SUPPLEMENTARY` | Thêm `inspection_request(request_type = 'AFTER', is_supplementary = true, created_by, note)` cho mốc AFTER đã chọn (trigger M14 đòi CREW_REPORTED). → notify `INSPECTION_REQUESTED` |
| `TASK_REOPEN` | `reason = '<nhãn loại>: <mô tả>'` (REOPEN_REASON_LABEL); `setAction('REOPEN', reason)`; `status = 'CONSTRUCTION_DONE'` (trigger M08 kiểm dự án, khu vực); `setAction('INSPECTION_REQUEST')`: thêm `REINSPECT` cho mọi mốc AFTER. Công việc phụ thuộc chưa bắt đầu tự bị chặn vì việc tiền nhiệm không còn COMPLETED (M13 bỏ hiệu lực ngoại lệ). → notify `TASK_REOPENED` (Tổ trưởng chỉ khi Tổ cũ còn trong dự án và Hoạt động), `INSPECTION_REQUESTED` |

### 5.11 Lệnh thêm, sửa đơn giản

Mỗi lệnh dưới đây là một câu lệnh SQL trong `withAction(ctx, <MÃ_LỆNH>)`; ràng buộc, nhật ký truy vết do CSDL lo.

| Lệnh | Câu lệnh |
|---|---|
| `ACCOUNT_UPDATE` | `UPDATE account SET <các trường gửi lên>` |
| `CREW_UPDATE` | `UPDATE crew SET name, trade_id, note` |
| `CREW_REACTIVATE` | `UPDATE crew SET status = 'ACTIVE'` (M04 kiểm Tổ trưởng) |
| `CREW_MEMBER_ADD` | `INSERT crew_member (crew_id, full_name, role = 'WORKER', note)` (`valid_from` mặc định `vn_today()`) |
| `CREW_MEMBER_LEAVE` | `UPDATE crew_member SET valid_to = vn_today() WHERE id AND role = 'WORKER' AND valid_to IS NULL` |
| `CREW_MEMBER_RETURN` | `UPDATE crew_member` đúng dòng đã nghỉ: đặt `valid_from = vn_today()`, `valid_to = NULL`; trigger ghi nhật ký giá trị cũ và mới |
| `CREW_MEMBER_EDIT` | `UPDATE crew_member SET full_name, note, valid_from, valid_to` (chỉ Quản trị viên; CHECK chặn đến ngày trước từ ngày) |
| `PROJECT_UPDATE` | `UPDATE project SET <các trường gửi lên>` |
| `PROJECT_ACTIVATE` | `UPDATE project SET status = 'ACTIVE'` |
| `PROJECT_SUSPEND` | `withAction(…, { reason })`; `status = 'SUSPENDED'` |
| `PROJECT_RESUME` | `status = 'ACTIVE'` |
| `PROJECT_CLOSE` | `withAction(…, { reason })`; `status = 'CLOSED'` |
| `PROJECT_REOPEN` | `withAction(…, { reason })`; `status = 'ACTIVE'` từ CLOSED |
| `SECTION_CREATE` | `INSERT project_section (project_id, code, name)` |
| `SECTION_UPDATE` | `UPDATE project_section SET name` |
| `SECTION_SET_ACTIVE` | `UPDATE project_section SET is_active` |
| `AREA_CREATE` | `INSERT area (section_id, project_id = dự án của hạng mục, code, name, location_desc)` |
| `AREA_UPDATE` | `UPDATE area SET name, location_desc` |
| `AREA_SET_ACTIVE` | `UPDATE area SET is_active` |
| `PROJECT_CREW_ADD` | `INSERT project_crew (project_id, crew_id, joined_on = coalesce(joinedOn, vn_today()))` (trigger chỉ nhận Tổ Hoạt động; chỉ mục duy nhất chặn trùng) |
| `WORK_TYPE_CREATE` | `INSERT work_type (project_id, code, name, trade_id, description)` |
| `WORK_TYPE_UPDATE` | `UPDATE work_type SET name, trade_id, description` |
| `WORK_TYPE_SET_ACTIVE` | `UPDATE work_type SET is_active` |
| `CATALOG_DRAFT_DELETE` | `DELETE catalog_version WHERE id AND status = 'DRAFT'` (con tự xóa) |
| `CATALOG_ISSUE` | `UPDATE catalog_version SET status = 'EFFECTIVE', issued_by, issued_at = now()` |
| `CATALOG_RETURN` | `UPDATE catalog_version SET status = 'DRAFT', return_reason = reason` |
| `TASK_DELETE` | `withAction(ctx, 'DELETE_TASK')`; `DELETE task WHERE id` (trigger chỉ cho Công việc Chưa phân tổ chưa từng giao; việc tiền nhiệm, dòng lịch sử lập tự xóa theo) |
| `TASK_SET_PREDECESSORS` | So danh sách: `setAction('REMOVE_PREDECESSOR')` rồi `DELETE task_predecessor` dòng bỏ; `setAction('ADD_PREDECESSOR')` rồi `INSERT` dòng mới (trigger chặn vòng, Công việc đã Đang thực hiện) |
| `REVIEW_REQUEST_WITHDRAW` | `UPDATE review_request SET status = 'WITHDRAWN', withdrawn_at = now(), withdraw_reason = 'Tổ trưởng rút' WHERE id AND status = 'PENDING'` |
| `NOTIFICATION_MARK_READ` | `UPDATE notification SET read_at = now() WHERE id AND recipient_id = ctx.accountId AND read_at IS NULL`; sau COMMIT, làm mới truy vấn thông báo trên các phiên của tài khoản nếu trạng thái vừa đổi |
| `NOTIFICATION_MARK_ALL_READ` | Một lượt cập nhật `read_at = now()` cho thông báo chưa đọc của `recipient_id = ctx.accountId`, giới hạn theo `projectId` nếu được chọn. Sau khi COMMIT, làm mới truy vấn thông báo ở các thiết bị của tài khoản này nếu có thay đổi. |

### 5.12 Tác vụ nền

Mọi tác vụ nền ghi bằng `withAction({ accountId: null, actingRole: 'SYSTEM' }, '<MÃ_TÁC_VỤ>', …)`. Chi tiết ở docs/06.

## 6. Bảng thực thể SRS ↔ bảng CSDL

| DATA | Bảng | DATA | Bảng |
|---|---|---|---|
| 01 Tài khoản | `account` (+ `auth_session`) | 17 Quan hệ tiền nhiệm | `task_predecessor` |
| 02 Tổ | `crew` (+ `trade`) | 18 Phân công Tổ | `crew_assignment` |
| 03 Thành viên Tổ | `crew_member` | 19 Kết quả checklist | `checklist_result` |
| 04 Dự án | `project` | 20 Yêu cầu xem xét | `review_request` |
| 05 Hạng mục | `project_section` | 21 Ngoại lệ | `start_exception`, `start_exception_item` |
| 06 Khu vực | `area` | 22 Cập nhật tiến độ | `progress_update` |
| 07 Thành viên dự án | `project_member` | 23 Nhật ký | `daily_log` |
| 08 Khu vực phụ trách | `area_assignment` | 24 Yêu cầu kiểm | `inspection_request` |
| 09 Tổ tham gia dự án | `project_crew` | 25 Lần kiểm | `inspection` |
| 10 Loại công việc | `work_type` | 26 Kết quả tiêu chí | `criterion_result` |
| 11 Phiên bản danh mục | `catalog_version` | 27 Ảnh kiểm | `inspection_photo` |
| 12 Mục checklist | `checklist_item` | 28 Báo cáo cấp tổ | `crew_report` |
| 13 Mốc kiểm | `inspection_point` | 29 Vướng mắc | `issue` |
| 14 Tiêu chí kiểm | `inspection_criterion` | 30 Lịch sử trạng thái | `task_status_history` (+ `task_transition_rule`) |
| 15 Cấu hình ngưỡng | `project_threshold` | 31 Thông báo | `notification` |
| 16 Công việc | `task` | 32 Nhật ký truy vết | `audit_log` |

## 7. Quyền ở mức CSDL

Máy chủ kết nối bằng một vai trò đăng nhập là thành viên của `vinacon_app` (đọc, thêm, sửa; xóa chỉ ở các bảng cho phép; không sửa bảng chỉ thêm). Báo cáo, sao lưu dùng `vinacon_readonly`. Tạo vai trò đăng nhập:

```sql
CREATE ROLE vinacon_api LOGIN PASSWORD '<mật khẩu>' IN ROLE vinacon_app;
ALTER ROLE vinacon_api SET search_path = vinacon;
```

Chạy migration bằng tài khoản chủ sở hữu CSDL, không bằng `vinacon_api`. Migration `004_quan_ly_danh_muc_nghe.sql` cấp riêng quyền `DELETE` trên `trade`; quyền quản lý danh mục vẫn bị giới hạn ở các lệnh API dành cho Quản trị viên trên Web. Migration `005_tong_quan_tien_do.sql` thêm ngưỡng `stale_progress_days` và view `v_task_health` dùng chung cho Tổng quan và Theo dõi Công việc; `006_quyen_doc_v_task_health.sql` cấp `SELECT` view này cho `vinacon_app` và `vinacon_readonly`.
