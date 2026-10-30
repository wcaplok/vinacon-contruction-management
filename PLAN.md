# Kế hoạch triển khai FR-29 – Ghi nhận vướng mắc

## 1. Mục tiêu và phạm vi

Triển khai đầy đủ yêu cầu chức năng **FR-29 (Ghi nhận vướng mắc – QT10)** theo `SRS.md`, `db/migrations/001_schema.sql`, `db/migrations/002_truoc_lap_trinh.sql`, `packages/shared`, `docs/02-co-so-du-lieu.md`, `docs/05-trang-thai-va-nut.md`, `docs/06-thong-bao-va-nhac-viec.md`, `docs/07-ngoai-tuyen.md`, `docs/08-ung-dung.md` và thiết kế Figma chuẩn của dự án:

1. **Máy chủ (`apps/api`)**:
   - Cài đặt lệnh **`ISSUE_CREATE`** (`POST /api/commands/tasks/:taskId/issues`) trong `apps/api/src/commands/ISSUE_CREATE.ts` và đăng ký vào `apps/api/src/commands/index.ts`:
     - Người thực hiện: Tổ trưởng (`CREW_LEADER`, kênh `MOBILE`, phạm vi `CREW_OF_TASK`), QC (`QC`, kênh `MOBILE`, phạm vi `PROJECT`) và Điều phối viên (`COORDINATOR`, kênh `WEB` + `MOBILE`, phạm vi `PROJECT`).
     - Hỗ trợ cả chế độ trực tuyến và đồng bộ ngoại tuyến (`FR-53`, `offline: true` cho Tổ trưởng và QC trên Mobile qua `runOffline` / kiểm trùng `uq_issue_client` theo `clientUuid`).
     - Kiểm tra tính hợp lệ của `checklistItemId` (thuộc phiên bản danh mục `catalog_version_id` của Công việc) và `inspectionId` (thuộc cùng Công việc); chặn ghi trực tuyến khi Công việc đã `COMPLETED` hoặc `CANCELLED` (`RULE` mã `FR-29`).
     - Xác định cấp xử lý (`level`): mặc định khi để trống là `'COORDINATION'` (`FR-29 (1)`); màn hình `MH-M14` khi QC ghi từ Thực hiện kiểm gửi sẵn `'CREW'`; người ghi đổi được cấp khi cần (trừ trường hợp Công việc `UNASSIGNED` không chọn được `'CREW'` do trigger `fn_issue` chặn). Nếu bản ghi ngoại tuyến gửi lên khi người ghi đã mất quyền trên Công việc hoặc Công việc không còn Tổ giữ thì lưu ở cấp `'COORDINATION'` (`FR-53 (5)`, `docs/02-co-so-du-lieu.md` mục 5.6).
     - Xác định người xử lý (`handler_id`) theo cấp qua `handlerForTaskLevel` (`apps/api/src/services/issue-handler.ts`):
       - `CREW`: Tổ trưởng hiệu lực của Tổ đang giữ Công việc (nếu không có thì Điều phối viên phụ trách khu vực, không có nữa thì Quản lý dự án).
       - `COORDINATION`: Điều phối viên phụ trách khu vực (nhiều người thì lấy người được phân sớm nhất theo `area_assignment.valid_from, id`); nếu khu vực không còn Điều phối viên phụ trách thì tự động về Quản lý dự án (`RL-16`, `TC-29`).
       - `PROJECT`: Quản lý dự án hiệu lực.
     - Lưu vướng mắc với trạng thái `'NEW'`, giữ nguyên trạng thái và phân công Tổ của Công việc (`RL-16`), và phát thông báo đẩy **`ISSUE_NEW`** cho `handler_id`.
   - Cài đặt lệnh **`ISSUE_MARK_EXTERNAL`** (`POST /api/commands/issues/:issueId/external-cause`) trong `apps/api/src/commands/ISSUE_MARK_EXTERNAL.ts` và đăng ký vào `apps/api/src/commands/index.ts`:
     - Chỉ Điều phối viên phụ trách khu vực (`CO_WM`, phạm vi `AREA`) và Quản lý dự án (`PM_WM`, phạm vi `PROJECT`) được đánh dấu nguyên nhân ngoài Tổ (`external_cause = input.external`, `external_cause_by = ctx.accountId`, `external_cause_at = now()`) cho vướng mắc có gắn lần kiểm (`inspection_id IS NOT NULL`, ràng buộc `ck_issue_external_insp`). Tổ trưởng không có quyền đánh dấu (`RL-18`, `TC-29`).
   - Cài đặt truy vấn **`ISSUES`** (`GET /api/queries/projects/:projectId/issues`) trong `apps/api/src/queries/ISSUES.ts` và đăng ký vào `apps/api/src/queries/index.ts`:
     - Trả về danh sách vướng mắc (`issueSchema[] + total`) lọc theo `mine` (`'REPORTED' | 'HANDLING'`), `status`, `level`, `category`, `taskId` và phân trang.
     - Tổ trưởng chỉ thấy vướng mắc của Công việc Tổ mình đang giữ, hoặc do mình ghi nhận, hoặc do mình xử lý.
   - Bổ sung xử lý sự kiện **`ISSUE_NEW`** trong `apps/api/src/services/notify.ts` và cập nhật `TASK.ts`, `MY_CREW_TASKS.ts` trả về hành động `'CREATE_ISSUE'` (`label: 'Ghi vướng mắc'`, `screen: 'MH-M11'`) trong `allowedActions`.
2. **Ứng dụng (`apps/app`)**:
   - Triển khai màn hình **MH-M11 – Ghi vướng mắc** (`apps/app/app/m/tasks/[taskId]/issue-new.tsx`) cho Tổ trưởng, QC, Điều phối viên trên Mobile (hỗ trợ gắn mục checklist từ `MH-M03`, gắn lần kiểm từ `MH-M07` / `MH-M14`, chọn sẵn cấp xử lý đúng theo ngữ cảnh và ghi ngoại tuyến vào `outbox`).
   - Triển khai / cập nhật màn hình **MH-W19 – Vướng mắc (Web)** (`apps/app/app/w/p/[projectId]/issues.tsx`), **MH-W16 – Chi tiết Công việc (Web)** (`apps/app/app/w/tasks/[taskId]/index.tsx` – thẻ Vướng mắc), **MH-M10 – Vướng mắc (Mobile)** (`apps/app/app/m/p/[projectId]/issues.tsx`), và **MH-M07 – Xem lỗi (Mobile)** (`apps/app/app/m/inspections/[inspectionId].tsx`).
3. **Kiểm thử (`apps/api/src/test/tc-29.test.ts`)**:
   - Kiểm chứng đầy đủ kịch bản **TC-29** và các quy tắc `FR-29`, `RL-16`, `RL-18`, `RL-20`.

---

## 2. Nguồn sự thật & Đối chiếu hợp đồng

### 2.1. Đặc tả yêu cầu (`SRS.md` – `FR-29` & `TC-29`)
- **FR-29 (Ghi nhận vướng mắc – QT10, Mức ưu tiên: Phải có)**:
  - **Người thực hiện**: Tổ trưởng (`CREW_LEADER`), QC (`QC`), Điều phối viên (`COORDINATOR`).
  - **Kênh**: Mobile (Tổ trưởng, QC, Điều phối viên); Web (Điều phối viên).
  - **Truy vết**: `QT10; BR-09, BR-17; RL-16, RL-18, RL-20; KS-11, KS-17`.
  - **Đầu vào**:
    - Công việc (`taskId`).
    - Loại vướng mắc (`category` thuộc 9 giá trị `ISSUE_CATEGORIES`: `MATERIAL`, `SITE`, `LABOR`, `WEATHER`, `EQUIPMENT`, `DRAWING`, `OTHER_CONTRACTOR`, `SAFETY`, `OTHER`).
    - Cấp xử lý (`level` thuộc `ISSUE_LEVELS`: `CREW` – *Trong Tổ*, `COORDINATION` – *Điều phối*, `PROJECT` – *Dự án*; hệ thống chọn sẵn, người ghi đổi được khi cần).
    - Nội dung (`content`, bắt buộc khác rỗng).
    - Có chặn Công việc hay không (`isBlocking`: `boolean`).
    - Mục checklist (`checklistItemId`, không bắt buộc) hoặc lần kiểm Không đạt liên quan (`inspectionId`, không bắt buộc).
  - **Quá trình xử lý**:
    1. Bắt buộc có Công việc, loại, cấp xử lý và nội dung. Công việc còn `Chưa phân tổ` (`UNASSIGNED`) thì không chọn được cấp `Trong Tổ` (`CREW`). Cấp xử lý chọn sẵn: Tổ trưởng ghi -> `Điều phối` (`COORDINATION`); QC ghi khi hiện trường chưa sẵn sàng để kiểm (`FR-38`, từ `MH-M14`) -> `Trong Tổ` (`CREW`); các trường hợp khác -> `Điều phối` (`COORDINATION`).
    2. Lưu với trạng thái `Mới` (`NEW`); người xử lý (`handler_id`) xác định theo cấp: `Trong Tổ` là Tổ trưởng của Tổ đang giữ Công việc; `Điều phối` là Điều phối viên phụ trách khu vực (nếu khu vực chưa có ai phụ trách thì Quản lý dự án nhận thay); `Dự án` là Quản lý dự án (`RL-16`); thông báo đẩy (`ISSUE_NEW`) cho người xử lý.
    3. Ghi nhận không đổi trạng thái hay phân công của Công việc (`RL-16`).
    4. Khi QC kiểm `Không đạt` nhưng lỗi do nguyên nhân ngoài Tổ, người ghi gắn vướng mắc với lần kiểm đó (`inspectionId`). Nếu Điều phối viên hoặc Quản lý dự án xác nhận nguyên nhân ngoài Tổ (`ISSUE_MARK_EXTERNAL`, `external_cause = true`) và vướng mắc đã đóng (`status = 'CLOSED'`), lần `Không đạt` đó không bị tính vào số lỗi làm lại của Tổ (`RL-18`, `FR-46`).
    5. Ghi được khi mất kết nối (`FR-53`, cho Tổ trưởng và QC trên Mobile).
- **TC-29 (`SRS.md` dòng 1313)**:
  - Ghi vướng mắc không đổi trạng thái và Tổ của Công việc.
  - Người xử lý (`handler_id`) đúng theo cấp (`CREW`, `COORDINATION`, `PROJECT`).
  - Lần `Không đạt` chỉ được tách khỏi số liệu của Tổ khi vướng mắc gắn với nó được Điều phối viên hoặc Quản lý dự án đánh dấu nguyên nhân ngoài Tổ (`external_cause = true`) và đã đóng (`status = 'CLOSED'`); Tổ trưởng không đánh dấu được (`RL-18`).
  - Cấp xử lý được chọn sẵn đúng theo người ghi và đổi được.
  - Khu vực không còn Điều phối viên phụ trách thì vướng mắc cấp `Điều phối` (`COORDINATION`) về Quản lý dự án (`RL-16`).

### 2.2. Cơ sở dữ liệu & Trigger (`db/migrations/001_schema.sql`, `002_truoc_lap_trinh.sql`, `docs/02-co-so-du-lieu.md`)
- **Bảng `issue` (`001_schema.sql` dòng 620–660)**:
  - Cột: `id`, `task_id`, `crew_id`, `category`, `level`, `content`, `is_blocking`, `checklist_item_id`, `inspection_id`, `reporter_id`, `handler_id`, `handler_since`, `escalation_count`, `external_cause`, `external_cause_by`, `external_cause_at`, `status` (mặc định `'NEW'`), `resolution`, `recorded_at`, `received_at`, `accepted_at`, `resolved_at`, `closed_at`, `client_uuid`.
  - Ràng buộc:
    - `uq_issue_client UNIQUE (client_uuid)`
    - `ck_issue_category`, `ck_issue_level`, `ck_issue_status`, `ck_issue_content`
    - `ck_issue_crew_level CHECK (level <> 'CREW' OR crew_id IS NOT NULL)`
    - `ck_issue_external CHECK ((external_cause IS NULL) = (external_cause_by IS NULL) AND (external_cause_by IS NULL) = (external_cause_at IS NULL))`
    - `ck_issue_external_insp CHECK (external_cause IS NULL OR inspection_id IS NOT NULL)`
- **Trigger `trg_issue` (`002_truoc_lap_trinh.sql` dòng 476–510)**:
  - Khi `INSERT`: kiểm tra `NEW.status = 'NEW'`; nếu `NEW.level = 'CREW'` và Công việc không có phân công hiệu lực (`crew_assignment.revoked_at IS NULL`) -> `PERFORM fail('FR-29', 'Công việc Chưa phân tổ không chọn được cấp Trong Tổ')`; đặt `NEW.handler_since := now()`.

### 2.3. Hợp đồng (`packages/shared/src/`)
- **`COMMANDS.ISSUE_CREATE` (`packages/shared/src/commands.ts` dòng 700–721)**:
  - `method: 'POST'`, `path: '/tasks/:taskId/issues'`, `actors: [TT, QC_M, CO_WM_PROJECT]`, `dbActions: ['ISSUE_CREATE']`, `events: ['ISSUE_NEW', 'SYNC_NOT_APPLIED']`, `offline: true`.
- **`COMMANDS.ISSUE_MARK_EXTERNAL` (`packages/shared/src/commands.ts` dòng 796–806)**:
  - `method: 'POST'`, `path: '/issues/:issueId/external-cause'`, `actors: [CO_WM, PM_WM]`, `input: z.object({ issueId: id, external: z.boolean() })`, `dbActions: ['ISSUE_MARK_EXTERNAL']`.
- **`QUERIES.ISSUES` (`packages/shared/src/queries.ts` dòng 162–176)**:
  - `path: '/projects/:projectId/issues'`, `actors: [PM, CO, { ...QC, channels: M }, { role: 'CREW_LEADER', channels: M, scope: 'PROJECT' }]`, trả về `{ items: IssueDto[], total: number }` (hoặc mảng kèm `total` theo chuẩn phân trang của dự án).
- **`TASK_ACTION_RULES` (`packages/shared/src/task-actions.ts` dòng 298–299)**:
  - `{ action: 'CREATE_ISSUE', label: 'Ghi vướng mắc', roles: ['CREW_LEADER', 'QC'], channels: ['MOBILE'], statuses: CREW_VISIBLE_OPEN, command: 'ISSUE_CREATE', screen: 'MH-M11' }`
  - `{ action: 'CREATE_ISSUE', label: 'Ghi vướng mắc', roles: ['COORDINATOR'], channels: ['WEB', 'MOBILE'], statuses: NOT_CLOSED, command: 'ISSUE_CREATE', screen: 'MH-M11' }`
- **`EVENTS.ISSUE_NEW` (`packages/shared/src/events.ts` dòng 183–189)**:
  - `fr: 'FR-29'`, `recipients: ['ISSUE_HANDLER']`, `push: ['ISSUE_HANDLER']`, `object: 'issue'`, `template: 'Vướng mắc mới ở Công việc {taskCode}: {issueContent}.'`.

### 2.4. Thiết kế giao diện Figma cần làm cho Issue (`FR-29`)

File thiết kế chuẩn: [VINACON – Thiết kế giao diện](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=0-1&p=f&t=qqNiPM1moqnbbTVb-0)

| Mã màn hình | Tên màn hình / Khung (Frame) trên Figma | Vai trò & Kênh | Node ID & Liên kết Figma | Nội dung thiết kế cần triển khai cho FR-29 |
|---|---|---|---|---|
| **MH-M11** | **Section MH-M11 Ghi vướng mắc (Tổ trưởng, QC, Điều phối viên · Mobile)** | Tổ trưởng, QC, ĐPV · Mobile | [`19:1310`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=19-1310) | Nhóm toàn bộ các trạng thái của màn hình Ghi vướng mắc trên Mobile (`/m/tasks/[taskId]/issue-new`). |
| **MH-M11** | `MH-M11 Ghi vướng mắc` & `MH-M11 · Chọn loại` | Tổ trưởng, QC, ĐPV · Mobile | [`8:1148`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=8-1148), [`140:3068`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=140-3068) | - Tóm tắt Công việc (`code`, `name`, khu vực, Tổ).<br>- Bộ chọn `"Loại vướng mắc"` (9 loại từ `ISSUE_CATEGORY_LABEL`).<br>- Bộ chọn `"Cấp xử lý"` (`Trong Tổ`, `Điều phối`, `Dự án` từ `ISSUE_LEVEL_LABEL`; mặc định chọn sẵn `Điều phối` theo `GD-12`, `FR-29 (1)`; khóa lựa chọn `Trong Tổ` nếu Công việc đang `Chưa phân tổ`).<br>- Ô nhập `"Nội dung vướng mắc"` (`content`, bắt buộc).<br>- Công tắc / ô chọn `"Chặn Công việc (không làm tiếp được)"` (`isBlocking`).<br>- Nút chính gắn đáy `"Gửi vướng mắc"` gọi `ISSUE_CREATE`. |
| **MH-M11** | `MH-M11 · Gắn mục checklist` | Tổ trưởng · Mobile | [`140:3027`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=140-3027) | - Khi mở từ màn hình Rà điều kiện bắt đầu (`MH-M03`, mục bắt buộc `Chưa đạt`), hiển thị thẻ mục checklist được gắn sẵn (`checklistItemId`) và chọn sẵn `isBlocking = true`, cấp xử lý `Điều phối`. |
| **MH-M11** | `MH-M11 · QC ghi từ Thực hiện kiểm` | QC · Mobile | [`141:3381`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=141-3381) | - Khi QC mở từ màn hình Thực hiện kiểm (`MH-M14`, hiện trường chưa sẵn sàng hoặc lỗi ngoài Tổ), cấp xử lý được chọn sẵn là `"Trong Tổ"` (`CREW`, người ghi đổi được sang `Điều phối` / `Dự án`), gắn sẵn mốc kiểm / lần kiểm (`inspectionId`). |
| **MH-M11** | `MH-M11 · Mất kết nối` | Tổ trưởng, QC · Mobile | [`8:1186`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=8-1186) | - Hiển thị dải mạng `TP-06` báo mất kết nối; Tổ trưởng và QC vẫn điền và bấm `"Gửi vướng mắc"` để lưu vào hàng chờ ngoại tuyến (`outbox`, `FR-53`, `GD-07`). |
| **MH-M07** | `MH-M07 Xem lỗi` | Tổ trưởng · Mobile | [`7:1198`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=7-1198) | - Trên màn hình Xem lỗi của lần kiểm `Không đạt`, có nút phụ `"Ghi vướng mắc (nguyên nhân ngoài Tổ)"` điều hướng sang `MH-M11` với `inspectionId` được gắn sẵn (`FR-29 (4)`). |
| **MH-W19** | **Section MH-W19 Vướng mắc (Điều phối viên, Quản lý dự án · Web)** | ĐPV, QLDA · Web | [`19:2357`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=19-2357) | Nhóm toàn bộ các trạng thái của màn hình Quản lý Vướng mắc trên Web (`/web/p/[projectId]/issues`). |
| **MH-W19** | `MH-W19 Vướng mắc`, `MH-W19 · Ghi vướng mắc`, `MH-W19 · Nguyên nhân ngoài Tổ` | ĐPV, QLDA · Web | [`11:1449`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=11-1449), [`124:6331`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=124-6331), [`139:9061`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=139-9061) | - Bảng danh sách vướng mắc từ truy vấn `ISSUES` (lọc theo `mine`, `status`, `level`, `category`, `taskId`).<br>- Hộp thoại `"Ghi vướng mắc"` (`124:6331`) cho Điều phối viên trên Web (cấp chọn sẵn `Điều phối`).<br>- Với vướng mắc gắn lần kiểm `Không đạt` (`inspectionId !== null`), Điều phối viên phụ trách khu vực và Quản lý dự án có thao tác đánh dấu `"Nguyên nhân ngoài Tổ"` (`ISSUE_MARK_EXTERNAL`, `139:9061`). |
| **MH-W16 & MH-M10** | `MH-W16 · Thẻ Vướng mắc` & `MH-M10 · Nguyên nhân ngoài Tổ` | ĐPV, QLDA, QC, TT · Web & Mobile | [`124:4836`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=124-4836), [`152:3576`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=152-3576) | - Thẻ `"Vướng mắc"` trên `MH-W16` hiển thị danh sách vướng mắc của Công việc và nút `"Ghi vướng mắc"`.<br>- Trên `MH-M10` (`152:3576`), Điều phối viên và Quản lý dự án xem chi tiết vướng mắc gắn lần kiểm và đánh dấu `"Nguyên nhân ngoài Tổ"`; Tổ trưởng không có nút này (`RL-18`). |

---

## 3. Các bước triển khai chi tiết

### Bước 1: Bổ sung sự kiện `ISSUE_NEW` trong `apps/api/src/services/notify.ts` và giải quyết mục tiêu `issueId` trong `apps/api/src/authz/scopes.ts`
- **Trong `apps/api/src/services/notify.ts`**:
  - Bổ sung nhánh xử lý `event === 'ISSUE_NEW'`:
    - Đọc vướng mắc từ bảng `issue` (`id`, `content`, `handler_id`, `task_id`) nối `task` (`project_id`, `code`) và `account` (`id = issue.handler_id`, `status = 'ACTIVE'`).
    - Ghi bảng `notification` cho `recipient_id = Number(issue.handler_id)` với `project_id = Number(task.projectId)`, `event_code = 'ISSUE_NEW'`, `object_type = 'issue'`, `object_id = Number(issue.id)`, `content = fill(definition.template, { taskCode: task.code, issueContent: issue.content })`, `needs_push = true`.
- **Trong `apps/api/src/authz/scopes.ts`**:
  - Đảm bảo `resolveTargets(data)` hỗ trợ khóa `issueId` (truy vấn `issue` nối `task` trả về `{ sourceId: issue.id, projectId: task.project_id, areaId: task.area_id, taskId: task.id }`) để lệnh `ISSUE_MARK_EXTERNAL` kiểm tra đúng phạm vi `AREA` cho Điều phối viên và `PROJECT` cho Quản lý dự án.

### Bước 2: Cài đặt lệnh `ISSUE_CREATE` (`apps/api/src/commands/ISSUE_CREATE.ts`)
- Tạo mới tệp `apps/api/src/commands/ISSUE_CREATE.ts` và đăng ký vào `apps/api/src/commands/index.ts`:
  - Hỗ trợ cả gọi trực tuyến (Điều phối viên trên Web/Mobile, Tổ trưởng/QC trên Mobile) và đồng bộ ngoại tuyến (`clientUuid`, `deviceTime`):
    1. Mở giao dịch `withAction(actionContext(ctx), 'ISSUE_CREATE', async (trx) => ..., { deviceTime: input.deviceTime, clientUuid: input.clientUuid })`.
    2. Nếu có `input.clientUuid`: kiểm trùng trong bảng `issue` theo `client_uuid = input.clientUuid`. Nếu đã tồn tại -> trả `{ ok: true, id: Number(existing.id), duplicate: true }` (bắt cả lỗi `CONFLICT` trên `uq_issue_client`).
    3. Khóa và đọc Công việc từ `task` (`id`, `project_id`, `area_id`, `status`, `catalog_version_id`) cùng phân công hiệu lực (`crew_assignment.crew_id` khi `revoked_at IS NULL`, `crew.status = 'ACTIVE'`, `project_crew.left_on IS NULL`). Nếu không tìm thấy Công việc -> ném `NOT_FOUND`.
    4. Kiểm tra liên kết tùy chọn:
       - Nếu có `input.checklistItemId`: kiểm tra tồn tại trong `checklist_item` với `id = input.checklistItemId` và `version_id = task.catalog_version_id`; nếu không -> ném `ApiError('RULE', 'Mục checklist không thuộc danh mục của Công việc', 'FR-29')`.
       - Nếu có `input.inspectionId`: kiểm tra tồn tại trong `inspection` với `id = input.inspectionId` và `task_id = task.id`; nếu không -> ném `ApiError('RULE', 'Lần kiểm không thuộc Công việc này', 'FR-29')`.
    5. Xác định chế độ trực tuyến hay đồng bộ ngoại tuyến gửi muộn:
       - Nếu gọi trực tuyến mà `task.status === 'COMPLETED' || task.status === 'CANCELLED'` -> ném `ApiError('RULE', 'Không ghi vướng mắc cho Công việc đã Hoàn tất hoặc Đã hủy', 'FR-29')`.
       - Kiểm tra người ghi còn quyền hiệu lực trên Công việc tại thời điểm máy chủ nhận hay không (`!ctx.lockedSync` và còn giữ vai trò hiệu lực).
    6. Xác định cấp xử lý `effectiveLevel`:
       - Mặc định khi `input.level` bỏ trống là `'COORDINATION'` (`FR-29 (1)`, `docs/02-co-so-du-lieu.md` mục 5.6).
       - Nếu là bản ghi ngoại tuyến gửi lên khi người ghi đã mất quyền trên Công việc (hoặc `ctx.lockedSync === true`, hoặc chọn `'CREW'` nhưng lúc máy chủ nhận Công việc đã bị thu hồi về `UNASSIGNED` không còn Tổ giữ) -> lưu ở cấp `'COORDINATION'` (`FR-53 (5)`, `docs/02` mục 5.6).
       - Nếu gọi trực tuyến trên Công việc `UNASSIGNED` mà gửi `level === 'CREW'` -> để trigger `fn_issue` (hoặc kiểm tra) báo lỗi `RULE` mã `FR-29`: `'Công việc Chưa phân tổ không chọn được cấp Trong Tổ'`.
    7. Xác định người xử lý `handlerId = await handlerForTaskLevel(trx, effectiveLevel, Number(task.projectId), Number(task.areaId), crewId)`:
       - Nếu `handlerId === null` -> ném `ApiError('RULE', 'Dự án chưa có người xử lý hợp lệ', 'FR-29')`.
    8. Thêm dòng vào bảng `issue`:
       - `task_id = task.id`, `crew_id = crewId`, `category = input.category`, `level = effectiveLevel`, `content = input.content.trim()`, `is_blocking = input.isBlocking`, `checklist_item_id = input.checklistItemId ?? null`, `inspection_id = input.inspectionId ?? null`, `reporter_id = ctx.accountId`, `handler_id = handlerId`, `status = 'NEW'`, `recorded_at = input.deviceTime ?? new Date()`, `client_uuid = input.clientUuid ?? null`.
    9. Gọi `await notify(trx, 'ISSUE_NEW', { issueId: Number(inserted.id) })`.
    10. Trả về `{ ok: true, id: Number(inserted.id), ...(input.clientUuid ? { applied: 'APPLIED' as const } : {}) }`.

### Bước 3: Cài đặt lệnh `ISSUE_MARK_EXTERNAL` (`apps/api/src/commands/ISSUE_MARK_EXTERNAL.ts`)
- Tạo mới tệp `apps/api/src/commands/ISSUE_MARK_EXTERNAL.ts` và đăng ký vào `apps/api/src/commands/index.ts`:
  - Quyền đã được `authorize` kiểm tra theo `actors: [CO_WM, PM_WM]` (chỉ Điều phối viên phụ trách khu vực và Quản lý dự án của dự án; Tổ trưởng bị chặn `403 FORBIDDEN` theo `RL-18`).
  - Trong `withAction(actionContext(ctx), 'ISSUE_MARK_EXTERNAL', async (trx) => ...)`:
    1. Đọc `issue` (`id`, `inspection_id`) theo `input.issueId`. Nếu không tồn tại -> ném `NOT_FOUND`.
    2. Nếu `issue.inspection_id === null` -> ném `ApiError('RULE', 'Chỉ đánh dấu nguyên nhân ngoài Tổ cho vướng mắc gắn với lần kiểm Không đạt', 'FR-29')` (đồng bộ với ràng buộc `ck_issue_external_insp`).
    3. Cập nhật bảng `issue`:
       ```ts
       await trx.updateTable('issue')
         .set({
           external_cause: input.external,
           external_cause_by: String(ctx.accountId),
           external_cause_at: new Date(),
         })
         .where('id', '=', String(input.issueId))
         .execute();
       ```
    4. Trả về `{ ok: true, id: input.issueId }`.

### Bước 4: Cài đặt truy vấn `ISSUES` (`apps/api/src/queries/ISSUES.ts`) và cập nhật `TASK.ts`, `MY_CREW_TASKS.ts`
- **Tạo mới `apps/api/src/queries/ISSUES.ts`** và đăng ký vào `apps/api/src/queries/index.ts`:
  - Truy vấn bảng `issue` nối `task`, `account as reporter`, `account as handler`.
  - Lọc theo `task.project_id = params.projectId`, và các bộ lọc tùy chọn `status`, `level`, `category`, `taskId`.
  - Nếu người gọi là `CREW_LEADER`: giới hạn chỉ những vướng mắc mà Công việc đang do Tổ của mình giữ (`crew_assignment` hiệu lực thuộc `ctx.projects.get(projectId)?.crewIds`), hoặc `issue.reporter_id = ctx.accountId`, hoặc `issue.handler_id = ctx.accountId`.
  - Nếu có bộ lọc `mine`:
    - `mine === 'HANDLING'`: lọc `issue.handler_id = ctx.accountId`.
    - `mine === 'REPORTED'`: lọc các vướng mắc mà người gọi giữ quyền người ghi nhận (`issue.reporter_id = ctx.accountId` hoặc nằm trong `reporterRightsHolders`).
  - Tính `allowedActions` cho từng dòng vướng mắc (`ACCEPT`, `ESCALATE`, `RESOLVE`, `CLOSE`, `REJECT`, `MARK_EXTERNAL`), trong đó `'MARK_EXTERNAL'` chỉ xuất hiện khi `issue.inspection_id !== null` và người xem là `PROJECT_MANAGER` hoặc `COORDINATOR` phụ trách khu vực của Công việc.
- **Cập nhật `apps/api/src/queries/TASK.ts` và `apps/api/src/queries/MY_CREW_TASKS.ts`**:
  - Bổ sung `'CREATE_ISSUE'` vào `allowedActions` cho Tổ trưởng (`MOBILE`, `CREW_VISIBLE_OPEN`), QC (`MOBILE`, `CREW_VISIBLE_OPEN`) và Điều phối viên (`WEB` + `MOBILE`, `NOT_CLOSED`).

### Bước 5: Triển khai giao diện `MH-M11`, `MH-M07`, `MH-M10`, `MH-W19`, `MH-W16` (`apps/app`)
- **Màn hình `MH-M11 – Ghi vướng mắc` (`apps/app/app/m/tasks/[taskId]/issue-new.tsx`)**:
  - Nhận `taskId` và các tham số tùy chọn `checklistItemId`, `inspectionId`, `defaultLevel`.
  - Chọn sẵn `level`: nếu mở từ `MH-M14` (QC ghi khi thực hiện kiểm) thì chọn sẵn `'CREW'`; các trường hợp khác chọn sẵn `'COORDINATION'` (`FR-29 (1)`, `GD-12`). Cho phép người dùng đổi cấp (khóa `'CREW'` nếu Công việc ở `UNASSIGNED`).
  - Chọn loại vướng mắc (`ISSUE_CATEGORIES` / `ISSUE_CATEGORY_LABEL`), nhập nội dung (`content`), bật/tắt `"Chặn Công việc"` (`isBlocking`), gửi qua hàng chờ ngoại tuyến (`outbox`) cho Tổ trưởng và QC hoặc gọi trực tiếp cho Điều phối viên.
- **Màn hình `MH-M07` (`apps/app/app/m/inspections/[inspectionId].tsx`)**:
  - Thêm nút `"Ghi vướng mắc"` chuyển sang `/m/tasks/${taskId}/issue-new?inspectionId=${inspectionId}`.
- **Màn hình `MH-W19` (`apps/app/app/w/p/[projectId]/issues.tsx`), `MH-W16` (`apps/app/app/w/tasks/[taskId]/index.tsx`) & `MH-M10` (`apps/app/app/m/p/[projectId]/issues.tsx`)**:
  - Hiển thị danh sách vướng mắc từ truy vấn `ISSUES`, hộp thoại `"Ghi vướng mắc"` trên Web, và nút đánh dấu `"Nguyên nhân ngoài Tổ"` (`ISSUE_MARK_EXTERNAL`) cho Điều phối viên khu vực / Quản lý dự án trên các vướng mắc gắn lần kiểm Không đạt.

---

## 4. Kế hoạch kiểm thử (`apps/api/src/test/tc-29.test.ts`)

Viết bộ kiểm thử tự động `apps/api/src/test/tc-29.test.ts` (chạy thấy đỏ trước khi cài đặt, xanh sau khi hoàn tất) bao phủ đầy đủ **TC-29**:

1. **Ghi vướng mắc không đổi trạng thái và Tổ của Công việc (`FR-29 (3)`, `RL-16`, `TC-29`)**:
   - Tổ trưởng, QC, Điều phối viên ghi vướng mắc (`ISSUE_CREATE`) trên Công việc đang `ACCEPTED` / `IN_PROGRESS` -> bản ghi `issue` được tạo ở trạng thái `'NEW'`, trong khi `task.status` và phân công `crew_assignment` của Công việc giữ nguyên không đổi.
2. **Cấp xử lý được chọn sẵn đúng theo người ghi và đổi được; Công việc Chưa phân tổ không chọn được cấp Trong Tổ (`FR-29 (1)`, `TC-29`)**:
   - Khi Tổ trưởng hoặc Điều phối viên gửi `ISSUE_CREATE` không truyền `level` -> hệ thống tự chọn `level = 'COORDINATION'`.
   - Khi QC gửi từ Thực hiện kiểm với `level = 'CREW'` (hoặc người ghi chủ động đổi sang `'CREW'` / `'PROJECT'`) -> hệ thống lưu đúng `level` đã chọn.
   - Khi Công việc đang ở `UNASSIGNED` (*Chưa phân tổ*), chọn `level = 'CREW'` bị từ chối với lỗi `RULE` mã `FR-29` (`'Công việc Chưa phân tổ không chọn được cấp Trong Tổ'`).
3. **Người xử lý (`handler_id`) đúng theo từng cấp và fallback về Quản lý dự án khi khu vực không còn Điều phối viên (`FR-29 (2)`, `RL-16`, `TC-29`)**:
   - Cấp `'CREW'` -> `handler_id` là Tổ trưởng hiệu lực của Tổ đang giữ Công việc; thông báo đẩy `ISSUE_NEW` gửi cho Tổ trưởng đó.
   - Cấp `'COORDINATION'` -> `handler_id` là Điều phối viên phụ trách khu vực của Công việc; thông báo đẩy `ISSUE_NEW` gửi cho Điều phối viên đó.
   - Cấp `'PROJECT'` -> `handler_id` là Quản lý dự án hiệu lực; thông báo đẩy `ISSUE_NEW` gửi cho Quản lý dự án.
   - Khi khu vực không còn Điều phối viên phụ trách hiệu lực (ví dụ khu vực chưa phân Điều phối viên hoặc Điều phối viên duy nhất bị khóa tài khoản), ghi vướng mắc cấp `'COORDINATION'` tự động gán `handler_id` về Quản lý dự án (`TC-29`).
4. **Đánh dấu nguyên nhân ngoài Tổ (`ISSUE_MARK_EXTERNAL`, `RL-18`, `TC-29`)**:
   - Gắn vướng mắc với một lần kiểm `Không đạt` (`inspectionId`).
   - Tổ trưởng gọi `ISSUE_MARK_EXTERNAL` -> bị từ chối `403 FORBIDDEN` (`RL-18`).
   - Vướng mắc không gắn lần kiểm (`inspectionId = null`) mà gọi `ISSUE_MARK_EXTERNAL` -> bị từ chối `RULE` mã `FR-29`.
   - Điều phối viên phụ trách khu vực hoặc Quản lý dự án gọi `ISSUE_MARK_EXTERNAL` (`external: true`) -> lưu thành công `external_cause = true`, `external_cause_by`, `external_cause_at`.
   - Kiểm chứng quy tắc tách số liệu làm lại của Tổ (`RL-18`, `TC-29`): khi vướng mắc gắn lần kiểm `FAIL` có `external_cause = true` nhưng chưa `CLOSED` (`status = 'NEW'`) thì lần `FAIL` vẫn tính cho Tổ; chỉ khi vừa có `external_cause = true` vừa ở trạng thái `CLOSED` thì lần `FAIL` đó mới được tách khỏi số lần làm lại của Tổ.

---

## 5. Danh sách tệp dự kiến tạo mới / chỉnh sửa

1. `apps/api/src/services/notify.ts` *(chỉnh sửa)* – Bổ sung nhánh phát thông báo cho sự kiện `ISSUE_NEW`.
2. `apps/api/src/authz/scopes.ts` *(chỉnh sửa)* – Bổ sung giải quyết mục tiêu `issueId` trong `resolveTargets` cho phạm vi `AREA` / `PROJECT`.
3. `apps/api/src/commands/ISSUE_CREATE.ts` *(tạo mới)* – Xử lý lệnh `ISSUE_CREATE` (trực tuyến & ngoại tuyến).
4. `apps/api/src/commands/ISSUE_MARK_EXTERNAL.ts` *(tạo mới)* – Xử lý lệnh `ISSUE_MARK_EXTERNAL`.
5. `apps/api/src/commands/index.ts` *(chỉnh sửa)* – Đăng ký `ISSUE_CREATE` và `ISSUE_MARK_EXTERNAL`.
6. `apps/api/src/queries/ISSUES.ts` *(tạo mới)* – Xử lý truy vấn danh sách vướng mắc `ISSUES`.
7. `apps/api/src/queries/index.ts` *(chỉnh sửa)* – Đăng ký truy vấn `ISSUES`.
8. `apps/api/src/queries/TASK.ts` *(chỉnh sửa)* – Bổ sung `'CREATE_ISSUE'` vào `allowedActions`.
9. `apps/api/src/queries/MY_CREW_TASKS.ts` *(chỉnh sửa)* – Bổ sung `'CREATE_ISSUE'` vào `actions` của thẻ Công việc.
10. `apps/app/app/m/tasks/[taskId]/issue-new.tsx` *(tạo mới)* – Màn hình `MH-M11` Ghi vướng mắc trên Mobile.
11. `apps/app/app/m/inspections/[inspectionId].tsx` *(chỉnh sửa)* – Nút mở `MH-M11` gắn sẵn `inspectionId` trên `MH-M07`.
12. `apps/app/app/w/p/[projectId]/issues.tsx` & `apps/app/app/m/p/[projectId]/issues.tsx` *(tạo mới / chỉnh sửa)* – Màn hình `MH-W19` và `MH-M10` hiển thị danh sách vướng mắc và đánh dấu nguyên nhân ngoài Tổ.
13. `apps/api/src/test/tc-29.test.ts` *(tạo mới)* – Kiểm thử tự động cho `TC-29` (`FR-29`).

---

## 6. Lệnh kiểm tra trước khi hoàn tất nhiệm vụ

```bash
pnpm check            # Kiểm tra kiểu TypeScript + hợp đồng shared
pnpm db:test          # Kiểm tra 76/76 kịch bản CSDL & trigger
pnpm test             # Chạy toàn bộ kiểm thử API (bao gồm tc-29.test.ts)
```
