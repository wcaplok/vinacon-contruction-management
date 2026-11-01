# Kế hoạch triển khai FR-52: Ghi nhật ký truy vết tự động

## 1. Mục tiêu và Truy vết Yêu cầu

| Hạng mục | Chi tiết |
|---|---|
| **Mã yêu cầu** | **FR-52** – Ghi nhật ký truy vết tự động (`SRS.md` dòng 1041–1050) |
| **Mốc lộ trình** | **M10 – Tổng quan, báo cáo, truy vết, xuất tệp** (`docs/11-lo-trinh.md` dòng 17) |
| **Quy tắc nghiệp vụ & Phi chức năng** | **BR-15**, **RL-10**, **RL-14**, **RL-19**, **CT-04**, **NFR-12** (không lưu/lộ mật khẩu), **NFR-16** (bảng chỉ thêm `audit_log`, cấm `UPDATE`, `DELETE`, `TRUNCATE`) |
| **Cơ chế CSDL** | Trigger tự động `fn_audit()` gắn trên 31 bảng nghiệp vụ + Trigger bảo vệ `fn_append_only()` trên bảng `audit_log` (`db/migrations/001_schema.sql` dòng 690–838) + Hàm biến phiên giao dịch `vinacon.set_app_context` / `vinacon.set_app_action` (`db/migrations/002_truoc_lap_trinh.sql` mục M00; `apps/api/src/db/withAction.ts`) |
| **Lệnh (`COMMANDS`)** | Mọi lệnh ghi trong `COMMANDS` (`packages/shared/src/commands.ts`); **không có lệnh sửa hoặc xóa `audit_log`** |
| **Truy vấn (`QUERIES`)** | `AUDIT_LOG` (`GET /audit-log` – dùng chung với `FR-49`) (`packages/shared/src/queries.ts` dòng 214) |
| **Màn hình (`SCREENS`)** | Không có màn hình riêng; hiển thị tại `MH-W05` (*Lịch sử thay đổi* – `/web/audit-log`, khai báo `fr: ['FR-49', 'FR-52']`, `commands: []` tại `packages/shared/src/screens.ts` dòng 37) |
| **Kiểm thử (`TC`)** | **TC-52** (`apps/api/src/test/tc-52.test.ts`): *"Mỗi thao tác ghi một dòng nhật ký đủ trường; không có chức năng hay giao diện lập trình nào sửa, xóa nhật ký, kể cả với Quản trị viên."* (`SRS.md` dòng 1336) |

---

## 2. Xác định Giao diện Figma cần làm (Figma MCP)

Tệp thiết kế chuẩn: **[VINACON – Thiết kế giao diện](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=0-1&p=f&t=qqNiPM1moqnbbTVb-0)**

Theo `SRS.md` dòng 1044 (*"Không có màn hình riêng; xem ở FR-49"*) và `packages/shared/src/screens.ts` dòng 37, dữ liệu do `FR-52` tự động ghi vào `audit_log` được hiển thị trực tiếp trên màn hình **`MH-W05` (Lịch sử thay đổi)**:

| Mã màn hình | Kênh & Vai trò | Section / Frame (`node-id`) | Liên kết Figma | Đặc tả hiển thị dữ liệu của FR-52 trên Figma |
|---|---|---|---|---|
| **MH-W05** | `WEB` · Quản trị viên, Quản lý dự án, Điều phối viên (`1440×900`) | Section `24:2499`: `MH-W05 Lịch sử thay đổi (Quản trị viên cấp công ty; Quản lý dự án, Điều phối viên · Web)` | [Mở Section `24:2499`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=24-2499) | Section chứa 2 Frame cho chế độ dự án (Quản lý dự án, Điều phối viên) và chế độ cấp công ty (Quản trị viên). |
| ↳ Chế độ Dự án | `WEB` · Quản lý dự án, Điều phối viên | Frame `24:2500`: `MH-W05 Lịch sử thay đổi` | [Mở Frame `24:2500`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=24-2500) | • Thanh lọc 5 ô: `Đối tượng`, `Người thao tác`, `Loại thao tác`, `Từ ngày`, `Đến ngày`.<br>• Bảng `TP-10` (`1152px`) gồm 7 cột: `Thời điểm` (`occurredAt` + chú thích `deviceTime` khi ghi lúc mất kết nối), `Người` (`<Họ tên> · <Vai trò>` hoặc `Hệ thống`), `Thao tác` (`actionLabel`), `Đối tượng` (`<Loại đối tượng> <Mã/Tên>`), `Trường` (`fieldLabel`), `Giá trị cũ → mới` (`old → new`), `Lý do` (`reason`).<br>• Dòng chú thích chân trang khẳng định tính bất biến của `FR-52`: *"Lịch sử chỉ xem; không có Sửa, Xóa, kể cả với Quản trị viên. Mật khẩu không bao giờ hiện."* |
| ↳ Chế độ Quản trị viên | `WEB` · Quản trị viên (`ADMIN`) | Frame `142:8678`: `MH-W05 · Quản trị viên` | [Mở Frame `142:8678`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=142-8678) | • Hiển thị các dòng nhật ký cấp công ty (`Tài khoản`, `Tổ`, `Thành viên Tổ`, `Nghề`, `Dự án`).<br>• Minh họa rõ quy tắc `FR-52 (3)`: thao tác đổi/đặt lại mật khẩu chỉ hiển thị trường `Mật khẩu` với giá trị `— → Đã thay đổi`, tuyệt đối không ghi và không hiển thị mật khẩu hay `password_hash`.<br>• Hoàn toàn không có bất kỳ nút `Sửa` hay `Xóa` nào trên bảng hoặc trên từng dòng (`FR-52 (2)`). |
| **MH-W16 / MH-W25 / MH-M02** *(Liên đới)* | `WEB` & `MOBILE` | Section `19:2356` (`MH-W16`), Section `24:3122` (`MH-W25`), Section `19:1304` (`MH-M02`) | [Mở `19:2356`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=19-2356) · [Mở `24:3122`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=24-3122) | Thẻ `Lịch sử` trên `MH-W16` và thành phần dòng thời gian `TP-07` (`TASK_TIMELINE`) đọc các thay đổi lịch, hạn, nội dung từ `audit_log` kèm cả `device_time` (ghi trên máy) và `occurred_at` (máy chủ nhận). |

---

## 3. Phân tích Hiện trạng & Khoảng trống cần Hoàn thiện

### 3.1. Phần đã có sẵn
1. **Trigger CSDL (`db/migrations/001_schema.sql` dòng 690–838 – tuyệt đối không sửa theo Luật cứng #1)**:
   - Bảng `audit_log` lưu đầy đủ: `id`, `occurred_at`, `device_time`, `actor_id`, `actor_role`, `action`, `object_type`, `object_id`, `project_id`, `old_values`, `new_values`, `reason`, `client_uuid`.
   - Hàm `fn_audit()` tự động bắt mọi lệnh `INSERT`, `UPDATE`, `DELETE` trên 31 bảng nghiệp vụ, chỉ lưu các trường thực sự thay đổi khi `UPDATE` (bỏ qua `updated_at`), tự động loại bỏ `password_hash` và thay bằng `{"password_changed": true}` khi cập nhật mật khẩu (`FR-52 (3)`).
   - Hàm `fn_append_only()` gắn vào `trg_audit_log_append_only` (`BEFORE UPDATE OR DELETE`) và `trg_audit_log_no_truncate` (`BEFORE TRUNCATE`), chặn mọi thao tác sửa/xóa ở tầng PostgreSQL với lỗi `[NFR-16] Bảng audit_log chỉ được thêm, không được sửa hoặc xóa` (`FR-52 (2)`).
2. **Giao dịch `withAction` (`apps/api/src/db/withAction.ts`)**:
   - Đã gọi `vinacon.set_app_context(accountId, actingRole, action, reason, deviceTime, clientUuid)` và `vinacon.set_app_action(action, reason, inspectionId)` để truyền ngữ cảnh xuống trigger `fn_audit()`.
3. **Truy vấn `AUDIT_LOG` (`apps/api/src/queries/AUDIT_LOG.ts`) & Màn hình `MH-W05` (`apps/app/app/web/audit-log.tsx`)**:
   - Đã cài đặt trong `FR-49` và vượt qua kiểm thử `tc-49.test.ts`.

### 3.2. Các điểm cần hoàn thiện để đạt trọn vẹn FR-52 & TC-52
1. **Bổ sung truyền `reason` và `deviceTime` vào `withAction` ở một số lệnh ghi để `audit_log` luôn đủ trường (`FR-52 (1)`)**:
   - Qua rà soát các tệp trong `apps/api/src/commands/`:
     - `EXCEPTION_REQUEST.ts`: có `input.reason` nhưng chưa truyền `{ reason: input.reason.trim() }` vào `withAction`, làm dòng `audit_log` của `start_exception` và `start_exception_item` có `reason = null`.
     - `EXCEPTION_DECIDE.ts`: có `note` (`decision_note`) nhưng chưa truyền `{ reason: note }` vào `withAction` / `setAction`, làm dòng `audit_log` khi duyệt/không duyệt ngoại lệ có `reason = null`.
     - `REVIEW_REQUEST_DECIDE.ts`: có `input.response.trim()` nhưng chưa truyền `{ reason: input.response.trim() }` vào `withAction`, làm dòng `audit_log` của `review_request` thiếu `reason`.
     - `REVIEW_REQUEST_WITHDRAW.ts`: rút yêu cầu xem xét với `MESSAGES.LEADER_WITHDRAW_REASON` nhưng chưa truyền `{ reason: MESSAGES.LEADER_WITHDRAW_REASON }` vào `withAction`.
     - `CATALOG_DRAFT_SAVE.ts`: có `input.changeNote` nhưng chưa truyền `{ reason: input.changeNote?.trim() || null }` vào `withAction`.
     - `ISSUE_RESOLVE.ts`: có `resolution = input.resolution.trim()` nhưng chưa truyền `{ reason: resolution }` vào `withAction`.
     - `ISSUE_CREATE.ts`: ở nhánh trực tuyến (dòng 44, khi không có `clientUuid` nhưng có thể có `input.deviceTime`), cần truyền `{ deviceTime: input.deviceTime ?? null }` vào `withAction`.
2. **Hoàn thiện suy diễn `project_id` trong `apps/api/src/queries/AUDIT_LOG.ts` cho 7 bảng con cấp dự án**:
   - Trong `001_schema.sql`, `fn_audit()` chỉ lấy `project_id` trực tiếp từ cột `project_id`, `project.id`, hoặc qua `task_id`. Với 7 bảng con không có cột `project_id` hay `task_id` trực tiếp (`catalog_version`, `checklist_item`, `inspection_point`, `inspection_criterion`, `start_exception_item`, `criterion_result`, `inspection_photo`), cột `audit_log.project_id` được ghi là `NULL`.
   - Do đó trong `apps/api/src/queries/AUDIT_LOG.ts`:
     - Ở chế độ `ADMIN` (`isCompanyMode = true`): chỉ lọc `log.object_type IN ('account', 'crew', 'crew_member', 'trade', 'project')` thay vì `log.project_id IS NULL OR ...` để Quản trị viên không nhìn thấy nhầm các dòng của 7 bảng con dự án có `project_id IS NULL`.
     - Ở chế độ dự án (`PROJECT_MANAGER`, `COORDINATOR`): bổ sung biểu thức SQL suy diễn `project_id` từ JSON `coalesce(log.new_values, log.old_values)` hoặc bảng cha cho 7 bảng con trên, giúp Quản lý dự án và Điều phối viên tra cứu được đầy đủ nhật ký của cả 31 bảng đúng phạm vi dự án/khu vực.
3. **Viết bộ kiểm thử tự động `TC-52` (`apps/api/src/test/tc-52.test.ts`)**:
   - Hiện chưa có tệp `apps/api/src/test/tc-52.test.ts` theo bảng truy vết `docs/13-truy-vet.md` dòng 58.

---

## 4. Thiết kế Kỹ thuật Chi tiết

### 4.1. Chuẩn hóa truyền `reason` và `deviceTime` vào `withAction` (`apps/api/src/commands/`)
- Cập nhật các bộ xử lý lệnh sau để mọi dòng `audit_log` sinh ra đều có đủ `reason` và `device_time` theo `FR-52 (1)`:
  1. [EXCEPTION_REQUEST.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/EXCEPTION_REQUEST.ts): truyền `{ reason: input.reason.trim() }` vào tham số thứ 4 của `withAction`.
  2. [EXCEPTION_DECIDE.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/EXCEPTION_DECIDE.ts): truyền `{ reason: note }` vào `withAction` và `await setAction(trx, 'APPROVE_EXCEPTION', note)`.
  3. [REVIEW_REQUEST_DECIDE.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/REVIEW_REQUEST_DECIDE.ts): truyền `{ reason: input.response.trim() }` vào `withAction`.
  4. [REVIEW_REQUEST_WITHDRAW.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/REVIEW_REQUEST_WITHDRAW.ts): truyền `{ reason: MESSAGES.LEADER_WITHDRAW_REASON }` vào `withAction`.
  5. [CATALOG_DRAFT_SAVE.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/CATALOG_DRAFT_SAVE.ts): truyền `{ reason: input.changeNote?.trim() || null }` vào `withAction`.
  6. [ISSUE_RESOLVE.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/ISSUE_RESOLVE.ts): truyền `{ reason: resolution }` vào `withAction` và `await setAction(trx, 'ISSUE_CLOSE', resolution)`.
  7. [ISSUE_CREATE.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/ISSUE_CREATE.ts): truyền `{ deviceTime: input.deviceTime ?? null }` vào `withAction` ở dòng 44.

### 4.2. Hoàn thiện phạm vi truy vấn `AUDIT_LOG` (`apps/api/src/queries/AUDIT_LOG.ts`)
- Định nghĩa hàm biểu thức SQL `resolvedProjectIdSql()` cho `audit_log as log`:
  - Nếu `log.project_id IS NOT NULL` -> `log.project_id`.
  - Nếu `log.object_type = 'catalog_version'` -> tra `work_type.project_id` theo `(coalesce(log.new_values, log.old_values) ->> 'work_type_id')::bigint`.
  - Nếu `log.object_type IN ('checklist_item', 'inspection_point')` -> tra `catalog_version` -> `work_type.project_id` theo `(coalesce(log.new_values, log.old_values) ->> 'version_id')::bigint`.
  - Nếu `log.object_type = 'inspection_criterion'` -> tra `inspection_point` -> `catalog_version` -> `work_type.project_id` theo `(coalesce(log.new_values, log.old_values) ->> 'point_id')::bigint`.
  - Nếu `log.object_type = 'start_exception_item'` -> tra `start_exception` -> `task.project_id` theo `(coalesce(log.new_values, log.old_values) ->> 'exception_id')::bigint`.
  - Nếu `log.object_type IN ('criterion_result', 'inspection_photo')` -> tra `inspection` -> `task.project_id` theo `(coalesce(log.new_values, log.old_values) ->> 'inspection_id')::bigint`.
- Trong `createScopedQuery`:
  - Khi `isCompanyMode === true` (`ADMIN`): lọc `log.object_type IN ('account', 'crew', 'crew_member', 'trade', 'project')`.
  - Khi `isCompanyMode === false` (`PROJECT_MANAGER` / `COORDINATOR`): lọc `${resolvedProjectIdSql()} IN (${projectIds})` và trả `projectId` đã suy diễn trong kết quả.

---

## 5. Kế hoạch Kiểm thử (`TC-52` – `apps/api/src/test/tc-52.test.ts`)

Viết tệp kiểm thử `apps/api/src/test/tc-52.test.ts` kiểm chứng toàn diện 3 mệnh đề của `FR-52` và `TC-52`:

1. **Kịch bản 1 – Mỗi thao tác tạo, sửa, chuyển trạng thái ghi một dòng nhật ký đủ trường (`FR-52 (1)`, `TC-52`)**:
   - Thực hiện chuỗi thao tác đại diện trên cả dữ liệu cấp công ty, thiết lập dự án, danh mục, vòng đời Công việc, kiểm tra chất lượng, vướng mắc và đồng bộ ngoại tuyến:
     - Tạo tài khoản (`ACCOUNT_CREATE`), khóa/mở khóa tài khoản có lý do (`ACCOUNT_LOCK`, `ACCOUNT_UNLOCK`).
     - Lập Công việc (`TASK_CREATE`), giao Tổ (`TASK_ASSIGN`), đổi hạn có lý do (`TASK_CHANGE_PLAN`), tiếp nhận (`TASK_ACCEPT`), rà checklist (`CHECKLIST_SAVE`), xin & duyệt ngoại lệ có lý do (`EXCEPTION_REQUEST`, `EXCEPTION_DECIDE`), bắt đầu (`TASK_START`).
     - Thao tác ghi kèm `deviceTime` và `clientUuid` (mô phỏng ghi khi mất kết nối rồi gửi lại: `PROGRESS_UPDATE`, `TASK_REPORT_DONE`, `ISSUE_CREATE`, `INSPECTION_RECORD`).
   - Truy vấn trực tiếp bảng `audit_log` và qua `AUDIT_LOG` (`MH-W05`) để kiểm chứng mỗi thao tác đều sinh dòng nhật ký có đủ:
     - `actor_id` (người thực hiện), `actor_role` (vai trò thực hiện),
     - `occurred_at` (thời điểm máy chủ nhận), `device_time` (thời điểm ghi trên máy cho thao tác ngoại tuyến), `client_uuid`,
     - `action` (mã thao tác đúng `dbActions` / `task_transition_rule`),
     - `object_type`, `object_id`, `project_id`,
     - `old_values` (`null` khi `INSERT`, chứa đúng giá trị cũ của các cột thay đổi khi `UPDATE`), `new_values` (chứa giá trị mới),
     - `reason` (lý do khớp chính xác dữ liệu đầu vào).
2. **Kịch bản 2 – Nhật ký chỉ thêm, không có chức năng hay giao diện lập trình nào sửa, xóa, kể cả với Quản trị viên (`FR-52 (2)`, `NFR-16`, `TC-52`)**:
   - Kiểm tra hợp đồng `COMMANDS` và `SCREENS`:
     - Không có bất kỳ lệnh nào trong `COMMANDS` cho phép sửa hoặc xóa `audit_log`.
     - Màn hình `MH-W05` có `commands: []`.
     - Thử gọi các phương thức HTTP `PUT /audit-log`, `PATCH /audit-log/:id`, `DELETE /audit-log/:id` bằng phiên `ADMIN`, `PROJECT_MANAGER`, `COORDINATOR` đều bị từ chối (`404` / không tồn tại điểm cuối).
   - Kiểm tra trực tiếp ở tầng CSDL (kể cả khi đặt ngữ cảnh `actingRole = 'ADMIN'` hoặc `'SYSTEM'`):
     - Thực hiện `UPDATE audit_log`, `DELETE FROM audit_log`, `TRUNCATE audit_log` đều bị trigger `trg_audit_log_append_only` / `trg_audit_log_no_truncate` chặn với mã lỗi `[NFR-16]`.
3. **Kịch bản 3 – Không ghi nội dung mật khẩu trong nhật ký truy vết (`FR-52 (3)`, `NFR-12`)**:
   - Thực hiện `ACCOUNT_CREATE`, `AUTH_CHANGE_PASSWORD`, `ACCOUNT_RESET_PASSWORD`.
   - Kiểm tra trực tiếp cột `old_values` và `new_values` trong bảng `audit_log` cũng như phản hồi của truy vấn `AUDIT_LOG`:
     - Không có khóa `password_hash`, không chứa mật khẩu dạng rõ hay chuỗi băm bcrypt (`$2a$`, `$2b$`).
     - Khi đổi/đặt lại mật khẩu, `new_values` chỉ ghi nhận `{"password_changed": true}` và trên `AUDIT_LOG` hiển thị `field: 'password_changed'`, `fieldLabel: 'Mật khẩu'`, `old: null`, `new: 'Đã thay đổi'`.

---

## 6. Trình tự Thực hiện & Kiểm tra Nghiệm thu

1. **Bước 1**: Viết kiểm thử `apps/api/src/test/tc-52.test.ts` theo 3 kịch bản trên, chạy thử để thấy đỏ ở các điểm thiếu `reason`/`deviceTime` và suy diễn `project_id` của bảng con.
2. **Bước 2**: Cập nhật truyền `reason` / `deviceTime` vào `withAction` tại `EXCEPTION_REQUEST.ts`, `EXCEPTION_DECIDE.ts`, `REVIEW_REQUEST_DECIDE.ts`, `REVIEW_REQUEST_WITHDRAW.ts`, `CATALOG_DRAFT_SAVE.ts`, `ISSUE_RESOLVE.ts`, `ISSUE_CREATE.ts`.
3. **Bước 3**: Cập nhật `apps/api/src/queries/AUDIT_LOG.ts` để tách biệt chặt chẽ `COMPANY_OBJECT_TYPES` cho `ADMIN` và suy diễn `project_id` cho 7 bảng con cấp dự án.
4. **Bước 4**: Chạy bộ lệnh kiểm tra bắt buộc theo `AGENTS.md` mục 5:
   ```bash
   pnpm check
   pnpm db:test
   pnpm test
   ```
