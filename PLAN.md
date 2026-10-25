# KẾ HOẠCH TRIỂN KHAI FR-09 — QUẢN LÝ DỰ ÁN

## 1. Mục tiêu và phạm vi

Triển khai đầy đủ **FR-09 — Quản lý dự án** (thuộc Mốc **M3 — Dữ liệu nền (QT01–QT03)** trong [`docs/11-lo-trinh.md`](file:///home/trung/Documents/DATN/docs/11-lo-trinh.md)) bao gồm:
- **8 lệnh API (`COMMANDS`):**
  1. `PROJECT_CREATE` (`POST /projects`) — Quản trị viên tạo dự án ở trạng thái `Đang chuẩn bị` (`PREPARING`) và chỉ định Quản lý dự án đầu tiên trong cùng giao dịch; trigger tự tạo bộ ngưỡng mặc định (`project_threshold`).
  2. `PROJECT_UPDATE` (`PATCH /projects/:projectId`) — Quản lý dự án cập nhật tên, địa điểm, chủ đầu tư, ngày bắt đầu dự kiến, ngày kết thúc dự kiến, mô tả (từ chối khi dự án ở trạng thái `Đã kết thúc` `CLOSED` vì dự án Đã kết thúc chỉ còn để xem và tra cứu).
  3. `PROJECT_ACTIVATE` (`POST /projects/:projectId/activate`) — Quản lý dự án kích hoạt dự án từ `PREPARING` sang `ACTIVE` khi dự án đã có ít nhất một QC hiệu lực (tài khoản `ACTIVE`).
  4. `PROJECT_SUSPEND` (`POST /projects/:projectId/suspend`) — Quản lý dự án tạm dừng dự án từ `ACTIVE` sang `SUSPENDED` (bắt buộc lý do `reason`).
  5. `PROJECT_RESUME` (`POST /projects/:projectId/resume`) — Quản lý dự án tiếp tục dự án từ `SUSPENDED` về `ACTIVE`.
  6. `PROJECT_CLOSE` (`POST /projects/:projectId/close`) — Quản lý dự án kết thúc dự án từ `ACTIVE` hoặc `SUSPENDED` sang `CLOSED` (bắt buộc lý do `reason`; chỉ khi mọi Công việc của dự án ở `COMPLETED` hoặc `CANCELLED` và mọi vướng mắc ở `CLOSED`, nếu còn mục mở thì trả `BLOCKED` kèm danh sách `blockers`).
  7. `PROJECT_REOPEN` (`POST /projects/:projectId/reopen`) — Quản lý dự án mở lại dự án từ `CLOSED` về `ACTIVE` (bắt buộc lý do `reason` và dự án còn ít nhất một QC hiệu lực).
  8. `PROJECT_REPLACE_MANAGER` (`POST /projects/:projectId/replace-manager`) — Quản trị viên chỉ định thêm hoặc thay Quản lý dự án (thêm dòng `PROJECT_MANAGER` mới trước, rồi kết thúc dòng `endMemberId` nếu có trong cùng giao dịch, sau đó gọi `reassignForProject` để chuyển người xử lý vướng mắc nếu người cũ không còn quyền và phát thông báo `ISSUE_TRANSFERRED`).
- **3 truy vấn API (`QUERIES`):**
  1. `PROJECTS` (`GET /projects`) — Mở rộng dữ liệu trả về cho Quản trị viên và thành viên dự án gồm thêm `investor`, `plannedStartDate`, `plannedEndDate`, `location`, `description`, `managerName`, `managerAccountId`, `managerMemberId` để phục vụ bảng `MH-W04` và bộ chọn dự án `TP-09`.
  2. `PROJECT` (`GET /projects/:projectId`) — Trả `{ project, thresholds, allowedProjectActions }` theo đúng phạm vi (`COMPANY` cho Quản trị viên trên Web; `PROJECT` cho QLDA, ĐPV, QC, TT) và tính sẵn `allowedProjectActions` trên máy chủ (GD-08).
  3. `PROJECT_MEMBERS` (`GET /projects/:projectId/members`) — Trả danh sách thành viên dự án (`{ memberId, accountId, fullName, phone, role, areaIds[], validFrom, validTo }[]`) phục vụ hộp `"Thay Quản lý dự án"` trên `MH-W04` (và dùng chung cho `MH-W08` ở FR-11).
- **2 màn hình Web (`SCREENS`):**
  1. `MH-W04` (`Danh sách dự án`, route `/web/projects`, tệp [`apps/app/app/web/projects.tsx`](file:///home/trung/Documents/DATN/apps/app/app/web/projects.tsx)) dành cho Quản trị viên.
  2. `MH-W06` (`Thông tin dự án`, route `/web/p/[projectId]/info`, tệp [`apps/app/app/web/p/[projectId]/info.tsx`](file:///home/trung/Documents/DATN/apps/app/app/web/p/%5BprojectId%5D/info.tsx)) dành cho Quản lý dự án.
- **Kiểm thử tích hợp:**
  - [`apps/api/src/test/tc-09.test.ts`](file:///home/trung/Documents/DATN/apps/api/src/test/tc-09.test.ts) bao phủ toàn bộ kịch bản của **TC-09** và các ràng buộc của **FR-09**.

---

## 2. Nguồn sự thật và căn cứ thiết kế

1. **SRS ([`SRS.md`](file:///home/trung/Documents/DATN/SRS.md#L439-L449), [`TC-09`](file:///home/trung/Documents/DATN/SRS.md#L1293)):**
   - **Người thực hiện:** Quản trị viên (tạo dự án, chỉ định Quản lý dự án); Quản lý dự án (phần còn lại).
   - **Kênh:** Web (`WEB`).
   - **Truy vết:** `QT03; BR-03; RL-19; KS-06, KS-22`.
   - **Mô tả:** Tạo, cập nhật, kích hoạt, tạm dừng, kết thúc và mở lại dự án. Trạng thái dự án: `Đang chuẩn bị` (`PREPARING`), `Đang thực hiện` (`ACTIVE`), `Tạm dừng` (`SUSPENDED`), `Đã kết thúc` (`CLOSED`).
   - **Đầu vào:** Mã, tên dự án, Quản lý dự án được chỉ định, địa điểm, chủ đầu tư, ngày bắt đầu và kết thúc dự kiến, mô tả; lý do khi tạm dừng, kết thúc, mở lại.
   - **Quá trình xử lý:**
     1. **Tạo:** Quản trị viên nhập mã, tên và chỉ định Quản lý dự án (tài khoản Hoạt động); Quản lý dự án nhập các thông tin còn lại; mã trùng hoặc ngày kết thúc trước ngày bắt đầu thì báo lỗi; hợp lệ thì dự án ở `Đang chuẩn bị`, tự tạo bộ ngưỡng mặc định.
     2. **Kích hoạt:** Quản lý dự án chuyển dự án sang `Đang thực hiện` khi thiết lập xong và dự án có ít nhất một QC hiệu lực (thiếu thì từ chối); Công việc chỉ lập được trong dự án `Đang thực hiện`.
     3. **Tạm dừng / Tiếp tục:** Tạm dừng bắt buộc có lý do, không lập, không giao Công việc; Công việc đã có giữ nguyên trạng thái (Công việc cần dừng thì Điều phối viên tạm dừng từng Công việc theo FR-35); Tiếp tục chuyển về `Đang thực hiện`.
     4. **Kết thúc:** Bắt buộc có lý do; chỉ khi mọi Công việc ở `Hoàn tất` hoặc `Đã hủy` và mọi vướng mắc ở `Đã đóng`; còn thì từ chối và liệt kê các mục còn mở. Dự án `Đã kết thúc` chỉ còn để xem và tra cứu.
     5. **Mở lại:** Bắt buộc lý do và có ít nhất một QC hiệu lực, về `Đang thực hiện`.
     6. **Chỉ định, thay Quản lý dự án:** Quản trị viên thực hiện; kết thúc vai trò cũ theo FR-11, gán người mới; dự án luôn có ít nhất một Quản lý dự án hiệu lực.
     7. **Nhật ký truy vết:** Mọi lần đổi trạng thái ghi người, thời điểm, lý do (FR-52).
   - **TC-09:** *"Quản trị viên tạo dự án và chỉ định Quản lý dự án; mã trùng bị từ chối; không lập được Công việc khi dự án Đang chuẩn bị hoặc Tạm dừng; kết thúc dự án còn Công việc mở hoặc vướng mắc chưa đóng bị từ chối kèm danh sách; dự án Đã kết thúc chỉ xem được; mở lại thiếu lý do bị từ chối."*

2. **CSDL ([`db/migrations/001_schema.sql`](file:///home/trung/Documents/DATN/db/migrations/001_schema.sql#L118-L186), [`db/migrations/002_truoc_lap_trinh.sql`](file:///home/trung/Documents/DATN/db/migrations/002_truoc_lap_trinh.sql#L35-L90)):**
   - Bảng `project`: `uq_project_code UNIQUE (code)`, `ck_project_status CHECK (status IN ('PREPARING', 'ACTIVE', 'SUSPENDED', 'CLOSED'))`, `ck_project_dates CHECK (planned_end_date IS NULL OR planned_start_date IS NULL OR planned_end_date >= planned_start_date)`.
   - Trigger `trg_project_threshold_default` (`M01`): tự thêm dòng `project_threshold` mặc định (`24 / 2 / 48 / 24 / 24 / 3`) ngay khi `INSERT INTO project`.
   - Trigger `trg_project_has_manager` (`M03`, `DEFERRABLE INITIALLY DEFERRED`): kiểm cuối giao dịch `INSERT INTO project` phải có dòng `project_member (role = 'PROJECT_MANAGER', valid_to IS NULL)`, thiếu thì `fail('FR-09', 'Tạo dự án phải chỉ định Quản lý dự án')`.
   - Trigger `trg_project_status` (`M02`, `fn_project_status`):
     - Chỉ cho 6 cặp chuyển đổi: `('PREPARING', 'ACTIVE')`, `('ACTIVE', 'SUSPENDED')`, `('SUSPENDED', 'ACTIVE')`, `('ACTIVE', 'CLOSED')`, `('SUSPENDED', 'CLOSED')`, `('CLOSED', 'ACTIVE')`; sai cặp thì `fail('FR-09', 'Không chuyển dự án từ ... sang ...')`.
     - Đích `SUSPENDED`, `CLOSED` hoặc nguồn `CLOSED` mà thiếu `app.reason` thì `fail('FR-09', 'Tạm dừng, kết thúc, mở lại dự án phải có lý do')`.
     - Đích `ACTIVE` mà không có `project_member` `role = 'QC'` hiệu lực của tài khoản `ACTIVE` thì `fail('FR-09', 'Dự án chưa có QC hiệu lực')`.
     - Đích `CLOSED` mà còn Công việc chưa ở `COMPLETED`/`CANCELLED` hoặc vướng mắc chưa ở `CLOSED` thì `fail('FR-09', 'Còn %s Công việc mở và %s vướng mắc chưa đóng')`.
   - Trigger `trg_member_before` & `trg_member_check` trên `project_member`: tài khoản thêm vào phải `ACTIVE`; dự án luôn còn ít nhất một `PROJECT_MANAGER` hiệu lực cuối giao dịch.

3. **Hợp đồng chia sẻ ([`packages/shared/src/`](file:///home/trung/Documents/DATN/packages/shared/src/)):**
   - [`commands.ts`](file:///home/trung/Documents/DATN/packages/shared/src/commands.ts#L286-L322): `PROJECT_CREATE`, `PROJECT_UPDATE`, `PROJECT_ACTIVATE`, `PROJECT_SUSPEND`, `PROJECT_RESUME`, `PROJECT_CLOSE`, `PROJECT_REOPEN`, `PROJECT_REPLACE_MANAGER`.
   - [`queries.ts`](file:///home/trung/Documents/DATN/packages/shared/src/queries.ts#L76-L107): `ACCOUNT_OPTIONS`, `PROJECTS`, `PROJECT`, `PROJECT_MEMBERS`.
   - [`screens.ts`](file:///home/trung/Documents/DATN/packages/shared/src/screens.ts#L36-L38):
     - `MH-W04`: `route: '/web/projects'`, `roles: ['ADMIN']`, `queries: ['PROJECTS', 'PROJECT_MEMBERS', 'ACCOUNT_OPTIONS']`, `commands: ['PROJECT_CREATE', 'PROJECT_REPLACE_MANAGER']`.
     - `MH-W06`: `route: '/web/p/[projectId]/info'`, `roles: ['PROJECT_MANAGER']`, `queries: ['PROJECT']`, `commands: ['PROJECT_UPDATE', 'PROJECT_ACTIVATE', 'PROJECT_SUSPEND', 'PROJECT_RESUME', 'PROJECT_CLOSE', 'PROJECT_REOPEN']`.
   - [`labels.ts`](file:///home/trung/Documents/DATN/packages/shared/src/labels.ts#L179-L184): `PROJECT_STATUS_LABEL` (`PREPARING: 'Dự án: Đang chuẩn bị'`, `ACTIVE: 'Dự án: Đang thực hiện'`, `SUSPENDED: 'Dự án: Tạm dừng'`, `CLOSED: 'Dự án: Đã kết thúc'`).

4. **Thiết kế giao diện Figma (trang Web [`node-id=21-1731`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-1731)):**
   - **Section `MH-W04 Danh sách dự án (Quản trị viên · Web)` ([`node-id=21-2220`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2220)):**
     - [`MH-W04 Danh sách dự án` (`node-id=21-2221`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2221): Tiêu đề `"Dự án"`, nút `"Tạo dự án"`, bảng `TP-10` 7 cột (`Mã`, `Tên dự án`, `Chủ đầu tư`, `Thời gian`, `Quản lý dự án`, `Trạng thái`, `Thao tác` với liên kết `"Thay Quản lý dự án"`), phân trang `TP-10`.
     - [`MH-W04 · Tạo dự án` (`node-id=144-10075`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10075) & [`MH-W04 · Tạo dự án, mã trùng` (`node-id=144-10164`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10164): Hộp thoại `"Tạo dự án"` với `"Mã dự án *"`, `"Tên dự án *"`, `"Quản lý dự án *"`, dòng ghi chú `"Dự án mới ở trạng thái Đang chuẩn bị. Quản lý dự án nhập địa điểm, chủ đầu tư, ngày và mô tả ở Thông tin dự án."`, lỗi mã trùng dưới ô `"Mã <code/> đã có. Nhập mã khác."`, nút `"Quay lại"` / `"Lưu"`.
     - [`MH-W04 · Thay Quản lý dự án` (`node-id=144-10254`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10254): Hộp thoại `"Thay Quản lý dự án – <code> <name>"` với ô chỉ đọc `"Quản lý dự án hiện tại"`, ô chọn `"Quản lý dự án mới *"`, dòng ghi chú `"Người mới có quyền Quản lý dự án từ khi lưu và nhận thông báo."`, nút `"Quay lại"` / `"Lưu"`.
   - **Section `MH-W06 Thông tin dự án (Quản lý dự án · Web)` ([`node-id=21-2400`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2400)):**
     - [`MH-W06 Thông tin dự án` (`node-id=21-2401`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2401): Trạng thái `Dự án: Đang thực hiện`, nút `"Sửa thông tin"`, `"Tạm dừng"`, `"Kết thúc dự án"`, thanh 5 thẻ Thiết lập dự án (`Thông tin dự án`, `Hạng mục và khu vực`, `Thành viên`, `Tổ tham gia`, `Ngưỡng`), khối 7 mục thông tin (`Mã`, `Tên dự án`, `Địa điểm`, `Chủ đầu tư`, `Thời gian dự kiến`, `Quản lý dự án`, `Mô tả`).
     - [`MH-W06 · Đang chuẩn bị` (`node-id=144-10462`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10462): Nhãn `"Dự án: Đang chuẩn bị"`, nút `"Sửa thông tin"` và `"Kích hoạt"`, dòng nhắc `"Công việc chỉ lập được khi dự án Đang thực hiện. Kích hoạt khi đã thiết lập xong và dự án có ít nhất một QC."`.
     - [`MH-W06 · Hộp từ chối Kích hoạt` (`node-id=144-10547`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10547): Hộp `TP-05` tiêu đề `"Chưa kích hoạt được dự án"`, lý do `"Dự án chưa có QC hiệu lực:"`, dòng `"Thành viên vai trò QC: chưa có"` kèm `"Mở ›"` (tới `MH-W08`), việc cần làm `"Việc cần làm: thêm thành viên vai trò QC ở Thành viên dự án rồi Kích hoạt lại."`, nút `"Quay lại"`.
     - [`MH-W06 · Sửa thông tin` (`node-id=144-10339`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10339): Hộp `"Sửa thông tin dự án <code>"` với `Mã dự án` (khóa), `Tên dự án`, `Địa điểm`, `Chủ đầu tư`, `Ngày bắt đầu dự kiến`, `Ngày kết thúc dự kiến`, `Mô tả`, ghi chú `"Mã, tên dự án do Quản trị viên nhập khi tạo. Ngày kết thúc phải sau ngày bắt đầu. Mỗi lần sửa được ghi vào lịch sử thay đổi."`, nút `"Quay lại"` / `"Lưu"`.
     - [`MH-W06 · Tạm dừng dự án` (`node-id=144-10649`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10649): Hộp `TP-04` `"Tạm dừng dự án <code>?"`, nội dung `"Không lập, không giao Công việc mới; Công việc đã có giữ nguyên trạng thái. Công việc cần dừng thì Điều phối viên tạm dừng từng Công việc."`, ô `"Lý do *"`, nút `"Quay lại"` / `"Xác nhận"`.
     - [`MH-W06 · Dự án Tạm dừng` (`node-id=144-10753`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10753): Nhãn `"Dự án: Tạm dừng"`, nút `"Sửa thông tin"`, `"Tiếp tục"`, `"Kết thúc dự án"`, dòng nhắc `"Dự án Tạm dừng: không lập, không giao Công việc mới; Công việc đã có giữ nguyên trạng thái."`.
     - [`MH-W06 · Kết thúc dự án` (`node-id=144-10840`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10840): Hộp `TP-04` `"Kết thúc dự án <code>?"`, nội dung `"Chỉ kết thúc được khi mọi Công việc ở Hoàn tất hoặc Đã hủy và mọi vướng mắc Đã đóng. Dự án Đã kết thúc chỉ còn để xem và tra cứu."`, ô `"Lý do *"`, nút `"Quay lại"` / `"Xác nhận"`.
     - [`MH-W06 · Hộp từ chối Kết thúc dự án` (`node-id=21-2485`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2485): Hộp `TP-05` `"Chưa kết thúc được dự án"`, lý do `"Còn <n> Công việc chưa Hoàn tất hoặc Đã hủy và <m> vướng mắc chưa đóng:"`, danh sách từng Công việc mở và vướng mắc chưa đóng, việc cần làm `"Việc cần làm: hủy Công việc không làm nữa, xử lý và đóng vướng mắc còn mở."`, nút `"Quay lại"`.
     - [`MH-W06 · Đã kết thúc` (`node-id=144-10945`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-10945): Nhãn `"Dự án: Đã kết thúc"`, chỉ có nút `"Mở lại"` (ẩn `"Sửa thông tin"`), dòng nhắc `"Dự án Đã kết thúc chỉ còn để xem và tra cứu."`.
     - [`MH-W06 · Mở lại dự án` (`node-id=144-11028`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=144-11028): Hộp `TP-04` `"Mở lại dự án <code>?"`, nội dung `"Dự án về Đang thực hiện. Cần có ít nhất một QC hiệu lực."`, ô `"Lý do *"`, nút `"Quay lại"` / `"Xác nhận"`.

---

## 3. Thiết kế chi tiết Backend (`apps/api`)

### 3.1. Ánh xạ lỗi CSDL và hàm lấy danh sách chặn ([`apps/api/src/db/errors.ts`](file:///home/trung/Documents/DATN/apps/api/src/db/errors.ts))
- Bổ sung vào `constraintMessages`:
  - `uq_project_code: 'Mã đã có, chọn mã khác'`
  - `ck_project_status: 'Trạng thái dự án không hợp lệ'`
  - `ck_project_dates: 'Ngày kết thúc dự kiến không được trước ngày bắt đầu dự kiến'`
  - `uq_member_active: 'Người này đã có vai trò này trong dự án'`
  - `ck_member_role: 'Vai trò thành viên dự án không hợp lệ'`
  - `ck_member_dates: 'Thời điểm kết thúc không được trước thời điểm bắt đầu'`
- Bổ sung vào `missingReferenceMessages`:
  - `project_created_by_fkey: 'Không tìm thấy tài khoản người tạo'`
  - `project_member_project_id_fkey: 'Không tìm thấy dự án'`
  - `project_member_account_id_fkey: 'Không tìm thấy tài khoản'`
- Bổ sung hàm `blockersForProjectClose(projectId: number): Promise<Blocker[]>`:
  - Truy vấn các Công việc chưa ở `COMPLETED`, `CANCELLED` của dự án (`ORDER BY code`) → mỗi dòng tạo `Blocker`:
    ```ts
    {
      kind: 'OPEN_TASK',
      refId: Number(task.id),
      description: `${task.code} ${task.name}: ${TASK_STATUS_LABEL[task.status as TaskStatus]}`,
      todo: 'Hủy Công việc không làm nữa, xử lý và đóng vướng mắc còn mở.',
      screen: 'MH-W16',
    }
    ```
  - Truy vấn các vướng mắc chưa ở `CLOSED` của dự án (`issue JOIN task ON task.id = issue.task_id WHERE task.project_id = projectId AND issue.status <> 'CLOSED' ORDER BY issue.id`) → mỗi dòng tạo `Blocker`:
    ```ts
    {
      kind: 'OPEN_ISSUE',
      refId: Number(issue.id),
      description: `Vướng mắc: ${issue.content} (${issue.taskCode}): ${ISSUE_STATUS_LABEL[issue.status as IssueStatus]}`,
      todo: 'Hủy Công việc không làm nữa, xử lý và đóng vướng mắc còn mở.',
      screen: 'MH-W19',
    }
    ```

### 3.2. Dịch vụ chuyển người xử lý vướng mắc theo dự án ([`apps/api/src/services/issue-handler.ts`](file:///home/trung/Documents/DATN/apps/api/src/services/issue-handler.ts))
- Bổ sung hàm `reassignForProject(trx: Trx, projectId: number): Promise<number>` theo đúng [`docs/02-co-so-du-lieu.md` mục 5.6](file:///home/trung/Documents/DATN/docs/02-co-so-du-lieu.md#L222):
  - Lấy tất cả `issue` chưa đóng (`issue.status <> 'CLOSED'`) thuộc `task.project_id = projectId` (`FOR UPDATE OF issue`).
  - Với mỗi vướng mắc, kiểm tra `handler_id` hiện tại còn là người xử lý hợp lệ của `issue.level` (hoặc Quản lý dự án hiệu lực đang đứng thay) hay không.
  - Nếu không còn hợp lệ (ví dụ Quản lý dự án cũ vừa kết thúc vai trò trong `PROJECT_REPLACE_MANAGER`), tính `nextHandlerId = await handlerFor(trx, issue.level, projectId, Number(issue.areaId), issue.crewId ? Number(issue.crewId) : null, Number(issue.handlerId))`.
  - Nếu tìm được `nextHandlerId` khác `issue.handlerId`, gọi `setAction(trx, 'ISSUE_TRANSFER', 'Người xử lý không còn quyền trên Công việc')`, cập nhật `handler_id = nextHandlerId, handler_since = new Date()`, và gọi `notify(trx, 'ISSUE_TRANSFERRED', { issueId: Number(issue.issueId) })`.

### 3.3. 8 Lệnh (`apps/api/src/commands/`)
Mỗi lệnh đặt trong đúng một tệp xử lý và đăng ký trong [`apps/api/src/commands/index.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/index.ts):

1. [`apps/api/src/commands/PROJECT_CREATE.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_CREATE.ts):
   - Chạy trong `withAction(ctx, 'PROJECT_CREATE', async (trx) => ...)`:
   - `INSERT INTO project (code, name, created_by) VALUES (input.code.trim(), input.name.trim(), ctx.accountId) RETURNING id`.
   - `INSERT INTO project_member (project_id, account_id, role) VALUES (project.id, input.managerAccountId, 'PROJECT_MANAGER')`.
   - Trigger `trg_project_threshold_default` tự tạo `project_threshold`; trigger `trg_member_before` kiểm tài khoản Quản lý dự án đang `ACTIVE`; trigger `trg_project_has_manager` kiểm cuối giao dịch.
   - Trả `{ ok: true, id: Number(project.id) }`.

2. [`apps/api/src/commands/PROJECT_UPDATE.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_UPDATE.ts):
   - Chạy trong `withAction(ctx, 'PROJECT_UPDATE', async (trx) => ...)`:
   - Đọc `project` theo `input.projectId` (`FOR UPDATE`); không có → `NOT_FOUND`.
   - Nếu `project.status === 'CLOSED'` → ném `new ApiError('RULE', 'Dự án Đã kết thúc chỉ còn để xem và tra cứu; mở lại dự án trước', { rule: 'FR-09' })` (bảo đảm `TC-09`: *"dự án Đã kết thúc chỉ xem được"*).
   - Cập nhật các trường được gửi lên (`name`, `location`, `investor`, `planned_start_date`, `planned_end_date`, `description`). Ràng buộc `ck_project_dates` tự chặn ngày kết thúc trước ngày bắt đầu (`VALIDATION`).
   - Trả `{ ok: true, id: input.projectId }`.

3. [`apps/api/src/commands/PROJECT_ACTIVATE.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_ACTIVATE.ts):
   - Chạy trong `withAction(ctx, 'PROJECT_ACTIVATE', async (trx) => ...)`:
   - `UPDATE project SET status = 'ACTIVE' WHERE id = input.projectId RETURNING id`; không có dòng → `NOT_FOUND`.
   - Nếu trigger `fn_project_status` ném `[FR-09] Dự án chưa có QC hiệu lực`, đính kèm `blockers: [{ kind: 'MISSING_QC', refId: input.projectId, description: 'Thành viên vai trò QC: chưa có', todo: 'Thêm thành viên vai trò QC ở Thành viên dự án rồi Kích hoạt lại.', screen: 'MH-W08' }]` vào `ApiError` để giao diện `MH-W06` hiển thị hộp từ chối `TP-05` đúng Figma (`node-id=144-10547`).

4. [`apps/api/src/commands/PROJECT_SUSPEND.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_SUSPEND.ts):
   - Chạy trong `withAction(ctx, 'PROJECT_SUSPEND', async (trx) => ..., { reason: input.reason.trim() })`:
   - `UPDATE project SET status = 'SUSPENDED' WHERE id = input.projectId RETURNING id`; không có dòng → `NOT_FOUND`.

5. [`apps/api/src/commands/PROJECT_RESUME.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_RESUME.ts):
   - Chạy trong `withAction(ctx, 'PROJECT_RESUME', async (trx) => ...)`:
   - `UPDATE project SET status = 'ACTIVE' WHERE id = input.projectId RETURNING id`; không có dòng → `NOT_FOUND`.

6. [`apps/api/src/commands/PROJECT_CLOSE.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_CLOSE.ts):
   - Chạy trong `withAction(ctx, 'PROJECT_CLOSE', async (trx) => ..., { reason: input.reason.trim() })`:
   - `UPDATE project SET status = 'CLOSED' WHERE id = input.projectId RETURNING id`; không có dòng → `NOT_FOUND`.
   - Bắt lỗi từ `withAction`: nếu `error instanceof ApiError && error.rule === 'FR-09' && error.message.includes('Công việc mở')`, gọi `blockersForProjectClose(input.projectId)` và ném `new ApiError('BLOCKED', error.message, { rule: 'FR-09', blockers })` theo đúng [`docs/04-api.md` dòng 45](file:///home/trung/Documents/DATN/docs/04-api.md#L45) và `TC-09`.

7. [`apps/api/src/commands/PROJECT_REOPEN.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_REOPEN.ts):
   - Chạy trong `withAction(ctx, 'PROJECT_REOPEN', async (trx) => ..., { reason: input.reason.trim() })`:
   - Chỉ cho phép mở lại từ `CLOSED` (nếu dự án đang không ở `CLOSED`, `UPDATE project SET status = 'ACTIVE'` sẽ bị `fn_project_status` hoặc kiểm tra trước chặn với `[FR-09]`).
   - Lưu ý: ở `fn_project_status`, chuyển `('SUSPENDED', 'ACTIVE')` cũng hợp lệ ở tầng trigger, nên trong `PROJECT_REOPEN` cần kiểm `project.status === 'CLOSED'` trước khi `UPDATE` (nếu `project.status !== 'CLOSED'` thì ném `new ApiError('RULE', \`Không mở lại dự án đang ở trạng thái \${project.status}\`, { rule: 'FR-09' })`), và ngược lại trong `PROJECT_RESUME` kiểm `project.status === 'SUSPENDED'` còn `PROJECT_ACTIVATE` kiểm `project.status === 'PREPARING'`, để không dùng nhầm lệnh giữa Kích hoạt / Tiếp tục / Mở lại.

8. [`apps/api/src/commands/PROJECT_REPLACE_MANAGER.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/PROJECT_REPLACE_MANAGER.ts):
   - Chạy trong `withAction(ctx, 'MEMBER_ADD', async (trx) => ...)`:
   - Kiểm dự án tồn tại (`FOR UPDATE`); không có → `NOT_FOUND`.
   - Bước 1 (`MEMBER_ADD`): Nếu `newManagerAccountId` chưa có dòng `project_member` `role = 'PROJECT_MANAGER'` hiệu lực (`valid_to IS NULL`) trong dự án, thêm dòng `INSERT INTO project_member (project_id, account_id, role) VALUES (input.projectId, input.newManagerAccountId, 'PROJECT_MANAGER')`. (Nếu chưa truyền `endMemberId` mà người mới đã là `PROJECT_MANAGER` hiệu lực thì từ chối `CONFLICT` `uq_member_active`).
   - Bước 2 (`MEMBER_END`): Nếu có `input.endMemberId`:
     - Kiểm dòng `endMemberId` thuộc `input.projectId`, có `role = 'PROJECT_MANAGER'` và `valid_to IS NULL` (không khớp → `NOT_FOUND` hoặc `RULE`).
     - Nếu `endMember.account_id !== String(input.newManagerAccountId)`: gọi `await setAction(trx, 'MEMBER_END')`, cập nhật `UPDATE project_member SET valid_to = now() WHERE id = input.endMemberId`.
   - Bước 3: Gọi `await reassignForProject(trx, input.projectId)` để chuyển người xử lý các vướng mắc chưa đóng mà Quản lý dự án cũ đang giữ sang Quản lý dự án mới (kèm thông báo `ISSUE_TRANSFERRED`).
   - Trả `{ ok: true, id: input.projectId }`.

### 3.4. 3 Truy vấn (`apps/api/src/queries/`)
1. Cập nhật [`apps/api/src/queries/PROJECTS.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/PROJECTS.ts):
   - Lấy thêm các cột của `project`: `investor`, `planned_start_date as plannedStartDate`, `planned_end_date as plannedEndDate`, `location`, `description`, cùng thông tin Quản lý dự án hiệu lực hiện tại (`managerName`, `managerAccountId`, `managerMemberId` — lấy từ `project_member JOIN account` với `role = 'PROJECT_MANAGER' AND valid_to IS NULL`, sắp theo `valid_from, id`).
   - Giữ nguyên các trường `id`, `code`, `name`, `status`, `roles`, `crewIds`, `areaIds` để tương thích tuyệt đối với `projectSummarySchema` và `TP-09`.

2. Tạo mới [`apps/api/src/queries/PROJECT.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/PROJECT.ts) và đăng ký vào [`apps/api/src/queries/index.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/index.ts):
   - Đọc dòng `project` theo `params.projectId` (không có → `NOT_FOUND`), dòng `project_threshold` của dự án, và danh sách Quản lý dự án hiệu lực (`project_member JOIN account WHERE role = 'PROJECT_MANAGER' AND valid_to IS NULL ORDER BY valid_from, id`).
   - Tính `allowedProjectActions` theo đúng GD-08:
     - Chỉ khi `ctx.channel === 'WEB'` và `ctx.projects.get(params.projectId)?.roles.has('PROJECT_MANAGER')`:
       - `PREPARING`: `['PROJECT_UPDATE', 'PROJECT_ACTIVATE']`
       - `ACTIVE`: `['PROJECT_UPDATE', 'PROJECT_SUSPEND', 'PROJECT_CLOSE']`
       - `SUSPENDED`: `['PROJECT_UPDATE', 'PROJECT_RESUME', 'PROJECT_CLOSE']`
       - `CLOSED`: `['PROJECT_REOPEN']`
     - Các trường hợp khác: `[]`.
   - Trả về:
     ```ts
     {
       project: {
         id: Number(project.id),
         code: project.code,
         name: project.name,
         status: project.status,
         location: project.location,
         investor: project.investor,
         plannedStartDate: fmtIsoDate(project.planned_start_date),
         plannedEndDate: fmtIsoDate(project.planned_end_date),
         description: project.description,
         managerName: managers.map((m) => m.fullName).join(', ') || null,
         managers,
         createdBy: Number(project.created_by),
         createdAt: project.created_at.toISOString(),
       },
       thresholds: {
         acceptanceWaitHours: thresholds.acceptance_wait_hours,
         dueSoonDays: thresholds.due_soon_days,
         issueResolveHours: thresholds.issue_resolve_hours,
         reviewWaitHours: thresholds.review_wait_hours,
         inspectionWaitHours: thresholds.inspection_wait_hours,
         consecutiveFailLimit: thresholds.consecutive_fail_limit,
         updatedAt: thresholds.updated_at.toISOString(),
       },
       allowedProjectActions,
     }
     ```

3. Tạo mới [`apps/api/src/queries/PROJECT_MEMBERS.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/PROJECT_MEMBERS.ts) và đăng ký vào [`apps/api/src/queries/index.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/index.ts):
   - Kiểm dự án tồn tại; lọc `project_member JOIN account` theo `params.projectId` (nếu `!params.includeEnded` thì lọc `valid_to IS NULL`).
   - Lấy danh sách `areaIds` hiệu lực từ `area_assignment` (`valid_to IS NULL`) cho từng `member_id`.
   - Trả về `{ memberId, accountId, fullName, phone, role, areaIds, validFrom, validTo }[]` theo đúng hợp đồng [`docs/04-api.md` dòng 266](file:///home/trung/Documents/DATN/docs/04-api.md#L266).

---

## 4. Thiết kế chi tiết Frontend (`apps/app`)

### 4.1. Màn hình `MH-W04` — Danh sách dự án ([`apps/app/app/web/projects.tsx`](file:///home/trung/Documents/DATN/apps/app/app/web/projects.tsx))
- **Khai báo đầu tệp:**
  - `// MH-W04 Danh sách dự án`
  - `const SCREEN = SCREENS.find((s) => s.code === 'MH-W04')!;`
- **Truy vấn & Lệnh sử dụng (khớp `SCREEN.queries` & `SCREEN.commands`):**
  - `useQ('PROJECTS', {})`
  - `useQ('ACCOUNT_OPTIONS', {})`
  - `useQ('PROJECT_MEMBERS', { projectId: replacingProject.id }, { enabled: Boolean(replacingProject) })`
  - `useCmd('PROJECT_CREATE', { invalidate: ['PROJECTS', 'ME'] })`
  - `useCmd('PROJECT_REPLACE_MANAGER', { invalidate: ['PROJECTS', 'PROJECT_MEMBERS', 'ME'] })`
- **Bố cục khớp Figma [`MH-W04` (`node-id=21-2220`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2220):**
  - **Tiêu đề trang:** `"Dự án"` + nút chính `"Tạo dự án"`.
  - **Bảng `DataTable` (`TP-10`) gồm 7 cột:**
    1. `Mã` (`code`)
    2. `Tên dự án` (`name`)
    3. `Chủ đầu tư` (`investor ?? MESSAGES.EMPTY`)
    4. `Thời gian` (`plannedStartDate && plannedEndDate ? `${fmtDate(plannedStartDate)} – ${fmtDate(plannedEndDate)}` : MESSAGES.EMPTY`)
    5. `Quản lý dự án` (`managerName ?? MESSAGES.EMPTY`)
    6. `Trạng thái` (`StatusChip` `TP-02` với `PROJECT_STATUS_LABEL[status]`, màu theo trạng thái dự án: `PREPARING: 'yellow'`, `ACTIVE: 'blue'`, `SUSPENDED: 'orange'`, `CLOSED: 'gray'`)
    7. `Thao tác`: nút liên kết `"Thay Quản lý dự án"`.
  - **Hộp thoại `"Tạo dự án"` (`node-id=144-10075`, `node-id=144-10164`):**
    - Các ô `TP-11`: `"Mã dự án *"`, `"Tên dự án *"`, `"Quản lý dự án *"` (`SelectField` chọn từ `ACCOUNT_OPTIONS`, placeholder `"Chọn tài khoản đang Hoạt động"`).
    - Ghi chú: `"Dự án mới ở trạng thái Đang chuẩn bị. Quản lý dự án nhập địa điểm, chủ đầu tư, ngày và mô tả ở Thông tin dự án."`
    - Lỗi mã trùng (`CONFLICT` `uq_project_code`) hiển thị ngay dưới ô Mã dự án: `"Mã <code> đã có. Nhập mã khác."`
    - Nút `"Quay lại"` và `"Lưu"`.
  - **Hộp thoại `"Thay Quản lý dự án – <code> <name>"` (`node-id=144-10254`):**
    - Ô chỉ đọc `"Quản lý dự án hiện tại"` (hiển thị tên Quản lý dự án hiệu lực từ `PROJECT_MEMBERS` / dòng dự án).
    - Ô chọn `"Quản lý dự án mới *"` (`SelectField` từ `ACCOUNT_OPTIONS`).
    - Ghi chú: `"Người mới có quyền Quản lý dự án từ khi lưu và nhận thông báo."`
    - Khi bấm `"Lưu"`, gửi `PROJECT_REPLACE_MANAGER` với `{ projectId, newManagerAccountId, endMemberId }` (trong đó `endMemberId` là `memberId` của dòng `PROJECT_MANAGER` hiệu lực hiện tại từ `PROJECT_MEMBERS`).

### 4.2. Màn hình `MH-W06` — Thông tin dự án ([`apps/app/app/web/p/[projectId]/info.tsx`](file:///home/trung/Documents/DATN/apps/app/app/web/p/%5BprojectId%5D/info.tsx))
- **Khai báo đầu tệp:**
  - `// MH-W06 Thông tin dự án`
  - `const SCREEN = SCREENS.find((s) => s.code === 'MH-W06')!;`
- **Truy vấn & Lệnh sử dụng (khớp `SCREEN.queries` & `SCREEN.commands`):**
  - `useQ('PROJECT', { projectId })`
  - `useCmd('PROJECT_UPDATE', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] })`
  - `useCmd('PROJECT_ACTIVATE', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] })`
  - `useCmd('PROJECT_SUSPEND', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] })`
  - `useCmd('PROJECT_RESUME', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] })`
  - `useCmd('PROJECT_CLOSE', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] })`
  - `useCmd('PROJECT_REOPEN', { invalidate: ['PROJECT', 'PROJECTS', 'ME'] })`
- **Bố cục khớp Figma [`MH-W06` (`node-id=21-2400`)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2400):**
  - **Tiêu đề trang:**
    - `"Thông tin dự án"` + `StatusChip` (`PROJECT_STATUS_LABEL[project.status]`).
    - Các nút hành động vẽ theo đúng `allowedProjectActions` từ máy chủ (GD-08):
      - `PROJECT_UPDATE` → `"Sửa thông tin"` (`secondary`)
      - `PROJECT_ACTIVATE` → `"Kích hoạt"` (`primary`)
      - `PROJECT_SUSPEND` → `"Tạm dừng"` (`secondary`)
      - `PROJECT_RESUME` → `"Tiếp tục"` (`primary`)
      - `PROJECT_CLOSE` → `"Kết thúc dự án"` (`secondary`)
      - `PROJECT_REOPEN` → `"Mở lại"` (`primary`)
  - **Thanh 5 thẻ Thiết lập dự án:**
    - `Thông tin dự án` (`/web/p/${projectId}/info` — đang chọn)
    - `Hạng mục và khu vực` (`/web/p/${projectId}/structure`)
    - `Thành viên` (`/web/p/${projectId}/members`)
    - `Tổ tham gia` (`/web/p/${projectId}/crews`)
    - `Ngưỡng` (`/web/p/${projectId}/thresholds`)
  - **Khối 7 trường thông tin dự án:**
    - `Mã`, `Tên dự án`, `Địa điểm`, `Chủ đầu tư`, `Thời gian dự kiến`, `Quản lý dự án`, `Mô tả` (trường trống hiển thị `MESSAGES.EMPTY` `"Chưa có"`).
  - **Dòng nhắc theo trạng thái dự án:**
    - `PREPARING`: `"Công việc chỉ lập được khi dự án Đang thực hiện. Kích hoạt khi đã thiết lập xong và dự án có ít nhất một QC."`
    - `SUSPENDED`: `"Dự án Tạm dừng: không lập, không giao Công việc mới; Công việc đã có giữ nguyên trạng thái."`
    - `CLOSED`: `"Dự án Đã kết thúc chỉ còn để xem và tra cứu."`
  - **Các hộp thoại trên `MH-W06`:**
    1. **Hộp `"Sửa thông tin dự án <code>"` (`node-id=144-10339`):**
       - Ô `Mã dự án` (chỉ đọc), `Tên dự án`, `Địa điểm`, `Chủ đầu tư`, `Ngày bắt đầu dự kiến` (`DateField`), `Ngày kết thúc dự kiến` (`DateField`), `Mô tả`.
       - Ghi chú: `"Mã, tên dự án do Quản trị viên nhập khi tạo. Ngày kết thúc phải sau ngày bắt đầu. Mỗi lần sửa được ghi vào lịch sử thay đổi."`
       - Nút `"Quay lại"` / `"Lưu"`.
    2. **Hộp xác nhận `TP-04` (`ConfirmDialog`) cho 3 lệnh có lý do bắt buộc (GD-05):**
       - `PROJECT_SUSPEND` (`node-id=144-10649`): tiêu đề `"Tạm dừng dự án <code>?"`, nội dung `"Không lập, không giao Công việc mới; Công việc đã có giữ nguyên trạng thái. Công việc cần dừng thì Điều phối viên tạm dừng từng Công việc."`, ô bắt buộc `"Lý do *"`.
       - `PROJECT_CLOSE` (`node-id=144-10840`): tiêu đề `"Kết thúc dự án <code>?"`, nội dung `"Chỉ kết thúc được khi mọi Công việc ở Hoàn tất hoặc Đã hủy và mọi vướng mắc Đã đóng. Dự án Đã kết thúc chỉ còn để xem và tra cứu."`, ô bắt buộc `"Lý do *"`.
       - `PROJECT_REOPEN` (`node-id=144-11028`): tiêu đề `"Mở lại dự án <code>?"`, nội dung `"Dự án về Đang thực hiện. Cần có ít nhất một QC hiệu lực."`, ô bắt buộc `"Lý do *"`.
    3. **Hộp từ chối `TP-05` (`RefusalDialog`) khi Kích hoạt / Mở lại thiếu QC (`node-id=144-10547`) hoặc khi Kết thúc dự án còn Công việc mở / vướng mắc chưa đóng (`node-id=21-2485`):**
       - Hiển thị tiêu đề (`"Chưa kích hoạt được dự án"` hoặc `"Chưa kết thúc được dự án"`), câu lý do, danh sách `blockers` (có hỗ trợ bấm `"Mở ›"` điều hướng tới màn hình xử lý khi có `blocker.screen`), dòng `"Việc cần làm: ..."` và nút `"Quay lại"`.

---

## 5. Thiết kế kiểm thử (`apps/api/src/test/tc-09.test.ts`)

Viết tệp kiểm thử [`apps/api/src/test/tc-09.test.ts`](file:///home/trung/Documents/DATN/apps/api/src/test/tc-09.test.ts) trước (TDD — chạy thấy đỏ trước khi cài đặt handler) bao phủ toàn bộ yêu cầu của **TC-09** và **FR-09**:
1. **Tạo dự án và chỉ định Quản lý dự án (`PROJECT_CREATE`):**
   - Quản trị viên tạo dự án mới (`code: 'DA-09'`, `name: 'Nhà máy Cơ khí Khu B'`, `managerAccountId: 2`) → trả `200`, dự án ở trạng thái `PREPARING`, có dòng `project_member` `PROJECT_MANAGER` hiệu lực cho tài khoản `2`, tự có dòng `project_threshold` mặc định (`24/2/48/24/24/3`), và có bản ghi `audit_log`.
   - Người không phải Quản trị viên (ví dụ Quản lý dự án) gọi `POST /projects` → bị từ chối `403 FORBIDDEN`.
2. **Mã dự án trùng và ngày không hợp lệ bị từ chối:**
   - Tạo dự án trùng mã `'NXA'` hoặc `'DA-09'` → bị từ chối `409 CONFLICT` (`rule: 'uq_project_code'`).
   - Quản lý dự án cập nhật thông tin dự án (`PROJECT_UPDATE`: `location`, `investor`, `plannedStartDate`, `plannedEndDate`, `description`) hợp lệ → `200`; cập nhật `plannedEndDate < plannedStartDate` → bị từ chối `400 VALIDATION` (`rule: 'ck_project_dates'`).
3. **Kích hoạt dự án (`PROJECT_ACTIVATE`) và chặn lập Công việc khi `PREPARING` / `SUSPENDED`:**
   - Dự án `DA-09` chưa có QC hiệu lực: gọi `POST /projects/:projectId/activate` → bị từ chối `422` (`rule: 'FR-09'`, thông điệp `'Dự án chưa có QC hiệu lực'`).
   - Khi dự án đang `PREPARING`, không lập được Công việc (`fn_task_status_before` chặn với `FR-16`: `'Chỉ lập Công việc trong dự án Đang thực hiện'`).
   - Sau khi có QC hiệu lực trong dự án, gọi `POST /projects/:projectId/activate` → `200`, trạng thái dự án chuyển sang `ACTIVE`.
   - Tạm dừng dự án (`PROJECT_SUSPEND`): thiếu lý do → `400 VALIDATION`; có lý do → `200`, trạng thái chuyển sang `SUSPENDED`. Khi dự án đang `SUSPENDED`, lập Công việc bị chặn (`FR-16`).
   - Tiếp tục dự án (`PROJECT_RESUME`) → `200`, trạng thái về `ACTIVE`.
4. **Kết thúc dự án còn Công việc mở hoặc vướng mắc chưa đóng bị từ chối kèm danh sách (`PROJECT_CLOSE`):**
   - Trên dự án `NXA` (đang có Công việc mở `K1-002`, `K2-001`, `T2-001` và vướng mắc chưa đóng), Quản lý dự án gọi `POST /projects/1/close` với lý do → bị từ chối `422 BLOCKED` (`rule: 'FR-09'`), `blockers` liệt kê đầy đủ các Công việc mở (`OPEN_TASK`) và vướng mắc chưa đóng (`OPEN_ISSUE`).
5. **Kết thúc dự án hợp lệ, dự án `Đã kết thúc` chỉ xem được, và Mở lại dự án (`PROJECT_CLOSE`, `PROJECT_REOPEN`):**
   - Trên dự án `DA-09` (không có Công việc mở hay vướng mắc chưa đóng), gọi `POST /projects/:projectId/close` với lý do → `200`, trạng thái chuyển sang `CLOSED`.
   - Khi dự án ở `CLOSED`:
     - Truy vấn `GET /projects/:projectId` (`PROJECT`) trả `allowedProjectActions: ['PROJECT_REOPEN']` (không có `PROJECT_UPDATE`).
     - Gọi `PATCH /projects/:projectId` (`PROJECT_UPDATE`) → bị từ chối `422 RULE` (`rule: 'FR-09'`).
   - Mở lại dự án (`PROJECT_REOPEN`):
     - Thiếu lý do (`reason: ''`) → bị từ chối `400 VALIDATION`.
     - Có lý do hợp lệ và còn QC hiệu lực → `200`, dự án về `ACTIVE`.
6. **Thay Quản lý dự án (`PROJECT_REPLACE_MANAGER`):**
   - Quản trị viên gọi `POST /projects/:projectId/replace-manager` để thay Quản lý dự án cũ bằng tài khoản Hoạt động mới → dòng `project_member` cũ có `valid_to !== null`, dòng mới có `valid_to === null`, và nếu Quản lý dự án cũ đang giữ vướng mắc chưa đóng thì vướng mắc được chuyển sang Quản lý dự án mới kèm thông báo `ISSUE_TRANSFERRED`.

---

## 6. Thứ tự thực hiện và tiêu chí hoàn tất

1. **Bước 1 (TDD):** Tạo [`apps/api/src/test/tc-09.test.ts`](file:///home/trung/Documents/DATN/apps/api/src/test/tc-09.test.ts) và chạy kiểm thử để xác nhận kiểm thử đỏ.
2. **Bước 2 (Backend — Dịch vụ & Lỗi):**
   - Cập nhật [`apps/api/src/db/errors.ts`](file:///home/trung/Documents/DATN/apps/api/src/db/errors.ts) (thêm thông điệp ràng buộc `project`, `project_member` và hàm `blockersForProjectClose`).
   - Cập nhật [`apps/api/src/services/issue-handler.ts`](file:///home/trung/Documents/DATN/apps/api/src/services/issue-handler.ts) (thêm hàm `reassignForProject`).
3. **Bước 3 (Backend — Lệnh & Truy vấn):**
   - Cài đặt 8 tệp lệnh: `PROJECT_CREATE.ts`, `PROJECT_UPDATE.ts`, `PROJECT_ACTIVATE.ts`, `PROJECT_SUSPEND.ts`, `PROJECT_RESUME.ts`, `PROJECT_CLOSE.ts`, `PROJECT_REOPEN.ts`, `PROJECT_REPLACE_MANAGER.ts` và đăng ký trong [`apps/api/src/commands/index.ts`](file:///home/trung/Documents/DATN/apps/api/src/commands/index.ts).
   - Cập nhật [`apps/api/src/queries/PROJECTS.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/PROJECTS.ts), cài đặt [`apps/api/src/queries/PROJECT.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/PROJECT.ts) và [`apps/api/src/queries/PROJECT_MEMBERS.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/PROJECT_MEMBERS.ts), đăng ký trong [`apps/api/src/queries/index.ts`](file:///home/trung/Documents/DATN/apps/api/src/queries/index.ts).
   - Chạy `tc-09.test.ts` đạt xanh 100%.
4. **Bước 4 (Frontend — Màn hình Web `MH-W04` & `MH-W06`):**
   - Cài đặt [`apps/app/src/ui/RefusalDialog.tsx`](file:///home/trung/Documents/DATN/apps/app/src/ui/RefusalDialog.tsx) (hỗ trợ hiển thị `todo` tổng và bấm mở màn hình xử lý khi `blocker.screen` có giá trị, khớp Figma `TP-05`).
   - Cài đặt [`apps/app/app/web/projects.tsx`](file:///home/trung/Documents/DATN/apps/app/app/web/projects.tsx) (`MH-W04`) và [`apps/app/app/web/p/[projectId]/info.tsx`](file:///home/trung/Documents/DATN/apps/app/app/web/p/%5BprojectId%5D/info.tsx) (`MH-W06`).
5. **Bước 5 (Kiểm증 tổng thể):**
   - Chạy đầy đủ:
     ```bash
     pnpm check
     pnpm db:test
     pnpm test
     ```
   - Đảm bảo toàn bộ kiểm thử kiểu, hợp đồng, 76/76 kiểm thử CSDL và toàn bộ bộ kiểm thử API (`tc-01` → `tc-09`) đều xanh.
