# Kế hoạch triển khai FR-08 — Tra cứu Tổ

## 1. Mục tiêu và căn cứ

### 1.1. Mục tiêu
Triển khai đầy đủ và kiểm chứng yêu cầu **FR-08 (Tra cứu Tổ)** thuộc quy trình **QT02 — Quản lý Tổ và thành viên Tổ**:
- Cho phép **Quản trị viên (`ADMIN`)**, **Quản lý dự án (`PROJECT_MANAGER`)** và **Điều phối viên (`COORDINATOR`)** trên kênh **Web (`WEB`)** tra cứu danh sách Tổ cấp công ty (`CREWS`) theo từ khóa (mã Tổ, tên Tổ, tên Tổ trưởng), nghề (`tradeId`), trạng thái (`status`), dự án (`projectId`).
- Xem hồ sơ chi tiết của một Tổ (`CREW_PROFILE` trên màn hình `MH-W03`): thông tin nghề, Tổ trưởng hiện tại (kèm lịch sử Tổ trưởng), danh sách thành viên theo đợt (và thành phần tại một ngày `atDate`), các dự án tham gia, số liệu chất lượng tổng hợp (`completedTasks`, `firstPassRate`, `reworkCount`), và danh sách Công việc của Tổ.
- Bảo đảm chặt chẽ quy tắc phạm vi dữ liệu (**RL-19**, **FR-04 (3)**, **FR-08 (3)**, **NFR-15**):
  - Số liệu chất lượng (`completedTasks`, `firstPassRate`, `reworkCount`) tính tổng hợp cho Tổ trên toàn công ty.
  - Chi tiết từng Công việc (`tasks`) **chỉ hiển thị trong các dự án mà người xem được phân công**; Công việc ở dự án khác chỉ đóng góp vào số tổng hợp, không hiển thị chi tiết.
  - Khi chưa có dữ liệu (ví dụ Tổ chưa có lần kiểm nào nên chưa có tỷ lệ Đạt ở lần kiểm đầu), hiển thị rõ `"Chưa có"`, không tự điền (**FR-08 (4)**).
  - Số điện thoại của Tổ trưởng chỉ hiển thị cho Quản trị viên hoặc người dùng cùng dự án đang tham gia với Tổ (**NFR-15**).

### 1.2. Nguồn sự thật và tài liệu tham chiếu
1. **SRS (`SRS.md`)**:
   - **FR-08** (dòng 420–429):
     - **Người thực hiện**: Quản trị viên, Quản lý dự án, Điều phối viên.
     - **Kênh**: Web.
     - **Truy vết**: `QT02; BR-02, BR-14; RL-19; KS-05`.
     - **Mô tả**: Tra danh sách Tổ và xem hồ sơ Tổ: nghề, Tổ trưởng hiện tại, thành viên hiện tại, dự án đang tham gia, Công việc đã làm và chất lượng.
     - **Đầu vào**: Từ khóa (mã, tên Tổ, tên Tổ trưởng), nghề, trạng thái, dự án.
     - **Quá trình xử lý**:
       1. Lọc danh sách theo điều kiện.
       2. Hồ sơ Tổ hiển thị số Công việc đã Hoàn tất, tỷ lệ Đạt ở lần kiểm đầu, số lần làm lại.
       3. Chi tiết từng Công việc chỉ hiển thị trong dự án người xem được phân công; dự án khác chỉ hiển thị số tổng hợp.
       4. Chưa có dữ liệu thì hiển thị chưa có.
     - **Đầu ra**: Danh sách Tổ; hồ sơ Tổ.
   - **TC-08** (dòng 1292): *"Lọc theo nghề, trạng thái đúng; hồ sơ Tổ có số liệu chất lượng; chi tiết Công việc của dự án ngoài phạm vi không hiển thị (RL-19)."*
   - Các quy tắc liên quan: **FR-04 (3)** (phạm vi dữ liệu theo dự án được phân công), **FR-12 (1)** (tra cứu Tổ đang Hoạt động từ FR-08 để chọn vào dự án), **FR-46** & **RL-18** (cách tính tỷ lệ Đạt ở lần kiểm đầu và số lần làm lại loại trừ nguyên nhân ngoài Tổ đã đóng), **RL-01** (phân công Tổ hiệu lực `revoked_at IS NULL`), **RL-19** (giữ nguyên lịch sử và giới hạn phạm vi xem), **NFR-15** (ẩn số điện thoại ngoài dự án chung).
2. **CSDL (`db/migrations/001_schema.sql`, `002_truoc_lap_trinh.sql`)**:
   - Bảng `crew`, `trade`, `crew_member`, `project_crew`, `project`, `crew_assignment`, `task`, `inspection`, `issue`.
   - Khung nhìn `v_first_inspection` (`002_truoc_lap_trinh.sql` mục M13, dòng 434–440): kết quả lần kiểm đầu tiên được áp dụng (`apply_status <> 'NOT_APPLIED'`) của từng mốc kiểm (`inspection_point_id`) trong từng Công việc (`task_id`).
3. **Hợp đồng (`packages/shared/src/`)**:
   - `queries.ts`: `QUERIES.CREWS`, `QUERIES.CREW_PROFILE`.
   - `screens.ts`: `MH-W02` (`/web/crews`), `MH-W03` (`/web/crews/[crewId]`), `WEB_MENU`.
   - `labels.ts`: `CREW_STATUS_LABEL`, `CREW_MEMBER_ROLE_LABEL`, `PROJECT_STATUS_LABEL`, `TASK_STATUS_LABEL`.
4. **Tài liệu kiến trúc & giao diện (`docs/`)**:
   - `docs/04-api.md` (mục 6.3 — `CREWS`, `CREW_PROFILE`).
   - `docs/08-ung-dung.md` (mục 2, 4, 5, 6).
   - `docs/09-bao-cao-va-xuat-file.md` (mục 3 — công thức tỷ lệ Đạt ở lần kiểm đầu trên `v_first_inspection` và số lần làm lại theo Tổ loại trừ `external_cause = true` đã `CLOSED`).
   - `docs/13-truy-vet.md` (dòng 14, 110, 111).
5. **Thiết kế giao diện Figma**:
   - File thiết kế tổng: [VINACON – Thiết kế giao diện](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=139-9062&t=yVqm0SiJTJpNC0lM-0)
   - **Section Web `MH-W02 Tổ`** ([`node-id=21-1731`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-1731)):
     - Frame [`21:1732` — `MH-W02 Tổ` (Quản trị viên)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-1732)
     - Frame [`143:11636` — `MH-W02 Tổ (tra cứu)` (Điều phối viên)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=143-11636)
     - Frame [`151:13468` — `MH-W02 Tổ (tra cứu · Quản lý dự án)` (Quản lý dự án)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=151-13468)
   - **Section Web `MH-W03 Hồ sơ Tổ`** ([`node-id=21-2084`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2084)):
     - Frame [`21:2085` — `MH-W03 Hồ sơ Tổ` (Quản trị viên)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2085)
     - Frame [`143:12716` — `MH-W03 Hồ sơ Tổ (xem)` (Điều phối viên)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=143-12716)
     - Frame [`151:13596` — `MH-W03 Hồ sơ Tổ (xem · Quản lý dự án)` (Quản lý dự án)](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=151-13596)

---

## 2. Phạm vi và nguyên tắc triển khai

1. **Chỉ đọc trên kênh Web**:
   - FR-08 không sinh lệnh ghi mới (`COMMANDS`: `—`), chỉ sử dụng 2 truy vấn `CREWS` (`GET /crews`) và `CREW_PROFILE` (`GET /crews/:crewId`) trên 2 màn hình Web `MH-W02` và `MH-W03`.
   - Không có màn hình Mobile thuộc FR-08.
2. **Tuân thủ tuyệt đối luật cứng (`AGENTS.md` mục 3)**:
   - Không sửa `db/migrations/001_schema.sql`, `002_truoc_lap_trinh.sql`.
   - Không sửa `packages/shared/`.
   - Không tạo điểm cuối HTTP ngoài `COMMANDS`, `QUERIES`.
   - Kiểm quyền tập trung qua `authorize` (`actors` của `CREWS` và `CREW_PROFILE`).

---

## 3. Đánh giá hiện trạng trong working tree & các điểm cần hoàn thiện

Qua đối chiếu mã nguồn hiện có với `SRS.md` (FR-08, FR-12, RL-01, RL-18, RL-19, NFR-15) và Figma (`MH-W02`, `MH-W03`):

### 3.1. Truy vấn `apps/api/src/queries/CREWS.ts`
- **Hiện trạng**:
  - Đã hỗ trợ tìm kiếm theo từ khóa `q` (`crew.code`, `crew.name`, `leader.full_name` với `ilike`), lọc theo `tradeId`, `status`, `projectId`, phân trang `page`/`pageSize` và sắp xếp theo `crew.code`.
  - Tuy nhiên, ở dòng 7–11 của `CREWS.ts`:
    ```ts
    const visibleProjectIds = params.projectId !== undefined
      ? [String(params.projectId)]
      : ctx.isAdmin
        ? null
        : [...ctx.projects.keys()].map(String);
    ```
    Khi `PROJECT_MANAGER` hoặc `COORDINATOR` gọi `CREWS` mà **không truyền `projectId`** (`params.projectId === undefined`), `CREWS.ts` đang ép lọc `WHERE EXISTS (SELECT 1 FROM project_crew WHERE crew_id = crew.id AND project_id IN (ctx.projects) AND left_on IS NULL)`.
- **Vấn đề cần chỉnh**:
  - Tổ được lập ở cấp công ty (`FR-05`: *"Tổ lập ở cấp công ty, không gắn dự án; chọn Tổ vào dự án ở màn hình Tổ tham gia"*).
  - Theo `FR-08` và `FR-12 (1)` (*"Chọn: chỉ hiển thị Tổ đang Hoạt động (tra cứu ở FR-08)"* tại `MH-W09`), `PROJECT_MANAGER` và `COORDINATOR` phải tra cứu được toàn bộ danh sách Tổ cấp công ty (kể cả Tổ mới lập chưa tham gia dự án nào hoặc Tổ đang ở dự án khác) khi không truyền bộ lọc `projectId`, và chỉ khi truyền `params.projectId` thì mới lọc các Tổ đang tham gia dự án `params.projectId` (`left_on IS NULL`).
  - Khi người dùng không phải `ADMIN` truyền `params.projectId`, tầng `authorize` (`hasProjectScope` trong `apps/api/src/authz/scopes.ts`) đã kiểm tra chặt `params.projectId` phải thuộc `ctx.projects` (nếu truyền `projectId` của dự án không được phân công sẽ trả `404 NOT_FOUND`).
- **Cách hoàn thiện**:
  - Trong `CREWS.ts`: chỉ lọc theo `project_crew` (`project_id = params.projectId AND left_on IS NULL`) khi `params.projectId !== undefined`.
  - Trường `projectCodes` của mỗi dòng trả về danh sách mã các dự án Tổ đang tham gia (`left_on IS NULL`) để hiển thị đúng thông tin dự án đang tham gia theo `FR-08`.

### 3.2. Truy vấn `apps/api/src/queries/CREW_PROFILE.ts`
- **Hiện trạng**:
  - Đã trả về đầy đủ `crew`, `leaderHistory`, `members` (lọc theo `atDate` nếu có), `projects`, `stats` (`completedTasks`, `firstPassRate`, `firstPassPassed`, `firstPassTotal`, `reworkCount`, `inspectionTotal`, `inspectionPassed`, `inspectionFailed`), và `tasks` (lọc theo `ctx.projects`).
  - Đã ẩn `phone` của Tổ trưởng hiện tại và trong `leaderHistory` nếu người xem không phải `ADMIN` và không có dự án đang tham gia chung với Tổ (`canSeePhone`, **NFR-15**).
  - Đã tính `firstPassRate` từ `v_first_inspection` (trả `null` khi `firstPassTotal === 0` để giao diện hiển thị `"Chưa có"` theo **FR-08 (4)**) và `reworkCount` loại trừ lần kiểm Không đạt có vướng mắc `external_cause = true` và `status = 'CLOSED'` (**RL-18**).
- **Vấn đề cần chỉnh**:
  - Ở truy vấn đếm `completedTasks` (dòng 69–74) và truy vấn danh sách `tasks` (dòng 127–143) trong `CREW_PROFILE.ts`, hiện đang nối `crew_assignment` mà **chưa lọc `assignment.revoked_at IS NULL`**.
  - Theo **RL-01** và **FR-21**, nếu một Công việc từng giao cho Tổ A nhưng đã bị thu hồi (`revoked_at IS NOT NULL`) rồi giao cho Tổ B thực hiện đến `COMPLETED`, thì Công việc đó thuộc Tổ B chứ không phải Tổ A. Nếu thiếu `.where('assignment.revoked_at', 'is', null)`, Tổ A sẽ bị tính nhầm Công việc đã thu hồi vào `completedTasks` và danh sách `tasks`.
- **Cách hoàn thiện**:
  - Thêm `.where('assignment.revoked_at', 'is', null)` vào cả truy vấn `completedTasks` và truy vấn `tasks` trong `apps/api/src/queries/CREW_PROFILE.ts`.

### 3.3. Màn hình `MH-W02` (`apps/app/app/web/crews/index.tsx`) và `MH-W03` (`apps/app/app/web/crews/[crewId].tsx`)
- **`MH-W02` (`apps/app/app/web/crews/index.tsx`)**:
  - Trên `MH-W02`, Quản trị viên, Quản lý dự án và Điều phối viên tra cứu danh sách Tổ cấp công ty (`projectId` không khóa cứng vào một dự án để `PROJECT_MANAGER`/`COORDINATOR` tra cứu được cả các Tổ cấp công ty chưa vào dự án hoặc đang ở dự án khác theo Figma [`143:11636`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=143-11636) và [`151:13468`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=151-13468)).
  - Quản lý dự án và Điều phối viên chỉ thấy thao tác `Xem hồ sơ` (ẩn toàn bộ nút `Tạo Tổ`, `Sửa`, `Ngừng hoạt động`, `Kích hoạt lại`).
  - Ô tìm kiếm hỗ trợ tìm theo mã Tổ, tên Tổ hoặc tên Tổ trưởng (`FR-08`).
- **`MH-W03` (`apps/app/app/web/crews/[crewId].tsx`)**:
  - Hiển thị đầy đủ các khối theo Figma [`21:2085`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=21-2085), [`143:12716`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=143-12716), [`151:13596`](https://www.figma.com/design/ULDkjvtHk4JezG0ZyMsK6Z/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy-?node-id=151-13596):
    1. **Tiêu đề trang**: `<Mã Tổ> <Tên Tổ>`, nhãn trạng thái `StatusChip` (`Hoạt động` / `Ngừng hoạt động`), nút `Đổi Tổ trưởng` (chỉ hiện với `ADMIN`).
    2. **Thông tin**: `Nghề`, `Tổ trưởng` (`<Họ tên> · <SĐT>` nếu được phép xem SĐT; `"Chưa có"` nếu chưa có).
    3. **Thành viên**: bộ lọc `Thành phần tại ngày` (`atDate`), bảng thành viên theo đợt (`Họ tên`, `Vai trò`, `Từ ngày`, `Đến ngày`, `Ghi chú`, và cột `Thao tác` + nút `Thêm thành viên` chỉ hiện với `ADMIN`).
    4. **Dự án tham gia**: bảng `Dự án` (`<Mã> · <Tên>`), `Tham gia từ` (`dd/mm/yyyy`), `Trạng thái dự án` (`StatusChip` theo `PROJECT_STATUS_LABEL`).
    5. **Số liệu chất lượng**: `Công việc đã Hoàn tất: <completedTasks> · Tỷ lệ Đạt ở lần kiểm đầu: <firstPassRate>% (<passed>/<total>) | Chưa có · Số lần làm lại: <reworkCount> · Lần kiểm: <total> (Đạt <passed>, Không đạt <failed>)`.
    6. **Công việc của Tổ**: bảng `Mã`, `Tên Công việc`, `Trạng thái` (`TaskStatusChip`) cho các Công việc thuộc dự án người xem được phân công, kèm dòng ghi chú `"Chi tiết Công việc chỉ hiện trong dự án bạn được phân công; dự án khác chỉ hiện số tổng hợp."`; khi trống hiển thị `"Chưa có"`.

---

## 4. Thiết kế chi tiết kiểm thử `TC-08` (`apps/api/src/test/tc-08.test.ts`)

Viết tệp kiểm thử tích hợp `apps/api/src/test/tc-08.test.ts` chạy trên CSDL thật (`vinacon_app`), bao phủ toàn diện các yêu cầu của **FR-08** và **TC-08**:

| STT | Kịch bản kiểm thử | Kỳ vọng |
|---|---|---|
| 1 | **Lọc danh sách Tổ (`CREWS`) theo nghề, trạng thái, từ khóa (mã, tên Tổ, tên Tổ trưởng) và dự án (`FR-08 (1)`, `TC-08`)** | - Lọc theo `tradeId` chỉ trả các Tổ đúng nghề.<br>- Lọc theo `status: 'ACTIVE'` / `'INACTIVE'` chỉ trả các Tổ đúng trạng thái.<br>- Tìm theo `q` khớp mã Tổ (`TCT-01`), tên Tổ (`Tổ cốt thép`), hoặc họ tên Tổ trưởng (`Vũ Văn Hùng`).<br>- Lọc theo `projectId` chỉ trả các Tổ đang tham gia dự án đó (`left_on IS NULL`).<br>- Khi không truyền `projectId`, cả `ADMIN`, `PROJECT_MANAGER`, `COORDINATOR` đều tra cứu được Tổ cấp công ty (kể cả Tổ mới tạo chưa gắn dự án). |
| 2 | **Kiểm quyền truy cập `CREWS` và `CREW_PROFILE` (`FR-04`, `FR-08`)** | - `ADMIN`, `PROJECT_MANAGER`, `COORDINATOR` trên kênh `WEB` gọi được `CREWS` và `CREW_PROFILE`.<br>- `QC` trên `WEB`/`MOBILE`, `CREW_LEADER` trên `MOBILE`, hoặc `PROJECT_MANAGER`/`COORDINATOR` gọi từ kênh `MOBILE` bị chặn `FORBIDDEN`.<br>- `PROJECT_MANAGER` / `COORDINATOR` truyền `projectId` của dự án mình không được phân công vào `CREWS` bị từ chối `NOT_FOUND` (404). |
| 3 | **Hồ sơ Tổ (`CREW_PROFILE`) — số liệu chất lượng (`FR-08 (2), (4)`, `FR-46`, `RL-01`, `RL-18`)** | - Tổ mới tạo chưa có dữ liệu kiểm tra: `completedTasks = 0`, `firstPassRate = null` (hiển thị `"Chưa có"`), `reworkCount = 0`.<br>- Khi Tổ có Công việc đã `COMPLETED`, có lần kiểm đầu `FAIL`, lần kiểm lại `PASS`: `completedTasks`, `firstPassRate` (`0% (0/1)` hoặc tỷ lệ chính xác theo `v_first_inspection`), `reworkCount` phản ánh đúng.<br>- Khi một lần kiểm `FAIL` có vướng mắc gắn `inspection_id` được đánh dấu `external_cause = true` và đã `CLOSED` (`RL-18`), lần `FAIL` đó không tính vào `reworkCount` của Tổ.<br>- Công việc đã bị thu hồi khỏi Tổ (`revoked_at IS NOT NULL`) rồi do Tổ khác Hoàn tất không được tính vào `completedTasks` hay `tasks` của Tổ bị thu hồi. |
| 4 | **Giới hạn phạm vi chi tiết Công việc (`RL-19`, `FR-08 (3)`) và ẩn số điện thoại ngoài dự án chung (`NFR-15`)** | - Thiết lập dự án thứ hai (`P2`) có Quản lý dự án riêng; Tổ `TCT-01` tham gia cả `NXA` và `P2`, có Công việc Hoàn tất ở cả `NXA` và `P2`.<br>- Khi Quản lý dự án hoặc Điều phối viên của `NXA` (không thuộc `P2`) xem `CREW_PROFILE` của `TCT-01`:<br>  + `stats.completedTasks` tính tổng hợp cả Công việc Hoàn tất ở `NXA` và `P2`.<br>  + `tasks` chỉ chứa các Công việc của `NXA`, tuyệt đối không chứa Công việc của `P2` (`RL-19`).<br>- Khi người xem không có dự án nào đang tham gia chung với một Tổ (và không phải `ADMIN`), `crew.leader.phone` và `leaderHistory[].phone` trả `null` (`NFR-15`). |

---

## 5. Danh mục tệp dự kiến tạo mới / cập nhật

1. `apps/api/src/test/tc-08.test.ts` *(tạo mới)* — Bộ kiểm thử tự động cho `TC-08` (FR-08).
2. `apps/api/src/queries/CREWS.ts` *(cập nhật)* — Cho phép `PROJECT_MANAGER` và `COORDINATOR` tra cứu danh sách Tổ cấp công ty khi không lọc theo `projectId`, và lọc theo `project_crew` khi có `projectId`.
3. `apps/api/src/queries/CREW_PROFILE.ts` *(cập nhật)* — Bổ sung `.where('assignment.revoked_at', 'is', null)` cho `completedTasks` và `tasks`.
4. `apps/app/app/web/crews/index.tsx` (`MH-W02`) & `apps/app/app/web/crews/[crewId].tsx` (`MH-W03`) *(rà soát/cập nhật nhỏ)* — Đồng bộ tham số truy vấn `CREWS` trên `MH-W02` và nhãn trống `"Chưa có"` / hiển thị trạng thái dự án trên `MH-W03` đúng đặc tả `FR-08 (4)` và Figma.

---

## 6. Quy trình thực hiện và tiêu chí hoàn tất

1. Viết kiểm thử `apps/api/src/test/tc-08.test.ts` theo mục 4 và chạy để xác nhận các điểm lệch hiện tại (TDD).
2. Cập nhật `apps/api/src/queries/CREWS.ts`, `apps/api/src/queries/CREW_PROFILE.ts`, `apps/app/app/web/crews/index.tsx`, `apps/app/app/web/crews/[crewId].tsx`.
3. Chạy toàn bộ bộ kiểm tra bắt buộc theo `AGENTS.md` mục 5:
   ```bash
   pnpm check
   pnpm db:test
   pnpm test
   ```
4. Đảm bảo 100% kiểm thử xanh trước khi báo cáo kết quả.
