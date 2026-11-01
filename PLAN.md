# Kế hoạch triển khai FR-53: Ghi nhận khi tạm mất kết nối và gửi lại

## 1. Mục tiêu và Truy vết Yêu cầu

| Hạng mục | Chi tiết |
|---|---|
| **Mã yêu cầu** | **FR-53** – Ghi nhận khi tạm mất kết nối và gửi lại (`SRS.md` dòng 1052–1061) |
| **Mốc lộ trình** | **M9 – Tác vụ nền, thông báo, ngoại tuyến** (`docs/11-lo-trinh.md` dòng 16) |
| **Quy tắc nghiệp vụ, Giao diện & Phi chức năng** | **BR-17**, **RL-10**, **GD-07** (mất kết nối chỉ bốn loại thao tác dùng được, còn lại mờ kèm `"Cần kết nối"`), **TP-06** (`NetworkStrip`), **TP-07** (`Timeline` hiện cả `deviceTime` và `receivedAt`), **NFR-04** (nén ảnh ≤ 1 MB), **NFR-10** (giữ dữ liệu chờ gửi ≥ 7 ngày qua khởi động lại ứng dụng/máy, chống trùng bằng `clientUuid`) |
| **Lệnh (`OFFLINE_COMMANDS`)** | `PROGRESS_UPDATE` (`POST /tasks/:taskId/progress`), `TASK_REPORT_DONE` (`POST /tasks/:taskId/report-done`), `TASK_REPORT_FIXED` (`POST /tasks/:taskId/report-fixed`), `ISSUE_CREATE` (`POST /tasks/:taskId/issues`), `PHOTO_UPLOAD` (`POST /photos`), `INSPECTION_RECORD` (`POST /inspection-requests/:requestId/inspections`) (`packages/shared/src/commands.ts` dòng 956; `docs/13-truy-vet.md` dòng 59) |
| **Sự kiện (`EVENTS`)** | `SYNC_NOT_APPLIED` (`packages/shared/src/events.ts` dòng 330–336) |
| **Màn hình (`SCREENS`)** | `MH-M20` (*Mục chờ gửi* – `/m/outbox`, kênh `MOBILE`, vai trò `CREW_LEADER`, `QC`) + trạng thái ngoại tuyến trên `MH-M01`, `MH-M02`, `MH-M05`, `MH-M06`, `MH-M07`, `MH-M11`, `MH-M14`, `MH-M15`, `MH-C02`, `MH-C03` (`packages/shared/src/screens.ts` dòng 111) |
| **Kiểm thử (`TC`)** | **TC-53** (`apps/api/src/test/tc-53.test.ts`): *"Ở chế độ máy bay, ghi tiến độ, Thi công xong, vướng mắc và một lần kiểm kèm 3 ảnh; tắt và mở lại ứng dụng; bật mạng thì cả bốn được gửi đúng một lần; Công việc đã bị Tạm dừng trong lúc mất mạng thì Thi công xong không áp dụng, dữ liệu vẫn lưu và có thông báo (MT-02)."* (`SRS.md` dòng 1337) |

---

## 2. Xác định Giao diện Figma cần làm (Figma MCP)

Tệp thiết kế chuẩn: **[VINACON – Thiết kế giao diện](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=0-1&p=f&t=qqNiPM1moqnbbTVb-0)**

### 2.1. Section chính `MH-M20` – Mục chờ gửi và mục không áp dụng được

| Mã màn hình | Kênh & Vai trò | Section / Frame (`node-id`) | Liên kết Figma | Đặc tả thiết kế trên Figma |
|---|---|---|---|---|
| **MH-M20** | `MOBILE` · Tổ trưởng, QC (`390×844`) | Section `25:1774`: `MH-M20 Mục chờ gửi và mục không áp dụng được (Tổ trưởng, QC · Mobile)` | [Mở Section `25:1774`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=25-1774) | Section chứa 3 Frame trạng thái của màn hình hàng chờ gửi ngoại tuyến. Không có nút xóa mục chờ gửi (`docs/08` mục 7). |
| ↳ Đang chờ gửi | `MOBILE` | Frame `25:1775`: `MH-M20 Mục chờ gửi` | [Mở Frame `25:1775`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=25-1775) | • Thanh tiêu đề `56px` có nút quay lại `‹`, tiêu đề `Mục chờ gửi` và mã/tên dự án.<br>• Dải mạng `TP-06` nền vàng `#FEF3C7`, chữ nâu `#854D0E`: `"Mất kết nối · <N> mục chờ gửi"`.<br>• Danh sách thẻ mục chờ gửi (bo góc `12px`, nền trắng `#FFFFFF`, khoảng cách `12px` trên nền `#F9FAFB`): mỗi thẻ có nhãn trạng thái `Chờ gửi` (nền cam nhạt `#FFEDD5`, chữ `#9A3412`), tiêu đề `<Loại thao tác> – <Mã Công việc>`, dòng phụ `"<chi tiết> · ghi trên máy <HH:mm dd/mm/yyyy>"`.<br>• Chú thích chân trang: `"Các mục tự gửi khi có kết nối, theo đúng thứ tự đã ghi."` |
| ↳ Không áp dụng được | `MOBILE` | Frame `25:1799`: `MH-M20 · Không áp dụng được` | [Mở Frame `25:1799`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=25-1799) | • Dải cảnh báo đầu trang nền đỏ nhạt `#FEE2E2`, chữ đỏ `#991B1B`: `"<N> mục không áp dụng được"`.<br>• Thẻ mục có nhãn `Không áp dụng được` (nền `#FEE2E2`, chữ `#991B1B`), hiển thị: `"Ghi trên máy <HH:mm dd/mm/yyyy>. Khi máy chủ nhận, <lý do không áp dụng>. Dữ liệu vẫn được lưu để truy vết."`<br>• Chú thích chân trang: `"Bạn và Điều phối viên phụ trách đã nhận thông báo. Trạng thái Công việc giữ nguyên; dữ liệu vẫn được lưu để truy vết."` |
| ↳ Đã gửi xong | `MOBILE` | Frame `140:3247`: `MH-M20 · Đã gửi xong` | [Mở Frame `140:3247`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=140-3247) | • Dải trạng thái nền xanh nhạt `#DBEAFE`, chữ `#1E40AF`: `"Đã kết nối · Không còn mục chờ gửi"`.<br>• Thẻ rỗng hiển thị `"Không có mục chờ gửi."` |

### 2.2. Các Frame trạng thái Mất kết nối & Cảnh báo hàng chờ trên các màn hình liên quan

| Mã màn hình | Frame (`node-id`) | Liên kết Figma | Nội dung thiết kế trên Figma |
|---|---|---|---|
| **MH-M01** | Frame `6:946` (`MH-M01 · Mất kết nối`) & Frame `140:2407` (`MH-M01 · Mất kết nối (Đã tiếp nhận)`) | [Mở `6:946`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=6-946) · [Mở `140:2407`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=140-2407) | Hiện dải `TP-06` (`Mất kết nối · <N> mục chờ gửi`, chạm mở `MH-M20`); nút `Cập nhật tiến độ`, `Thi công xong`, `Ghi vướng mắc` vẫn bấm được; các nút `Tiếp nhận`, `Bắt đầu`, `Yêu cầu xem xét` bị khóa mờ kèm dòng `"Cần kết nối"` (`GD-07`). |
| **MH-M05** | Frame `7:1154` (`MH-M05 · Mất kết nối`) | [Mở `7:1154`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=7-1154) | Ghi cập nhật tiến độ kèm dòng nhật ký khi mất kết nối, lưu vào hàng chờ `outbox:<accountId>`. |
| **MH-M06** | Frame `25:1566` (`MH-M06 · Mất kết nối`) | [Mở `25:1566`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=25-1566) | Nhật ký ghi riêng (`DAILY_LOG_CREATE`) không thuộc 4 loại ngoại tuyến nên khóa nút Lưu kèm chữ `"Cần kết nối"` (`docs/07` mục 1). |
| **MH-M07** | Frame `141:3565` (`MH-M07 · Mất kết nối`) | [Mở `141:3565`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=141-3565) | Cho phép Tổ trưởng bấm `Đã khắc phục` (`TASK_REPORT_FIXED`) khi mất mạng đối với mốc sau thi công; khóa nút gửi lại yêu cầu kiểm mốc trước thi công kèm `"Cần kết nối"`. |
| **MH-M11** | Frame `8:1186` (`MH-M11 · Mất kết nối`) | [Mở `8:1186`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=8-1186) | Cho phép Tổ trưởng và QC ghi vướng mắc (`ISSUE_CREATE`) khi mất mạng. |
| **MH-M14** | Frame `8:1552` (`MH-M14 · Mất kết nối`) | [Mở `8:1552`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=8-1552) | Cho phép QC lưu nháp và bấm `Ghi kết quả` kèm ảnh chụp (`PHOTO_UPLOAD` + `INSPECTION_RECORD`) khi mất kết nối. |
| **MH-C02** | Frame `140:2186` (`MH-C02 · Có mục chờ gửi`) & Frame `23:1364` (`MH-C02 · Đăng xuất khi còn mục chờ gửi`) | [Mở `140:2186`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=140-2186) · [Mở `23:1364`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=23-1364) | Cảnh báo hộp xác nhận `TP-04` với `MESSAGES.LOGOUT_WITH_QUEUE` khi người dùng bấm Đăng xuất lúc máy còn mục `PENDING` (`FR-53 (6)`). |
| **MH-C03** | Frame `152:3391` (`MH-C03 · Không áp dụng được (Mobile)`) | [Mở `152:3391`](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=152-3391) | Hiển thị thông báo `SYNC_NOT_APPLIED` gửi cho người ghi và Điều phối viên phụ trách khi mục ngoại tuyến không áp dụng được chuyển trạng thái. |

---

## 3. Phân tích Hiện trạng & Khoảng trống cần Hoàn thiện

### 3.1. Phần đã có sẵn
1. **Phía ứng dụng (`apps/app/src/offline/` & `apps/app/app/m/outbox.tsx`)**:
   - `queue.ts`, `queue-state.ts`, `sync.ts`, `OfflineSyncService.tsx`, `inspection-draft.ts`, `task-report-done.ts`, `task-report-fixed.ts`: đã cài đặt hàng chờ `AsyncStorage` theo khóa `outbox:<accountId>`, gửi tuần tự theo `createdAt`, tải ảnh trước qua `PHOTO_UPLOAD` rồi gửi `INSPECTION_RECORD`, xử lý `APPLIED` / `HELD` / `duplicate` / `NOT_APPLIED` / `FAILED` / `401`.
   - `NetworkStrip.tsx` (`TP-06`), `outbox.tsx` (`MH-M20`), `account.tsx` (`MH-C02` cảnh báo `MESSAGES.LOGOUT_WITH_QUEUE` khi đăng xuất còn mục chờ gửi).
2. **Phía máy chủ (`apps/api/src/`)**:
   - `auth/session.ts`: đã hỗ trợ `lockedOfflineSync` (`ctx.lockedSync = true`) khi phiên Mobile bị kết thúc do `ACCOUNT_LOCKED` nhưng gửi lệnh `offline: true` có `deviceTime < account.locked_at`.
   - `services/offline.ts`: đã cài đặt `runOffline` xử lý chống trùng `clientUuid`, kiểm tra `ctx.lockedSync`, gọi `canApply`, `store`, `apply` / `notApplied`.
   - Các lệnh `PROGRESS_UPDATE.ts`, `TASK_REPORT_DONE.ts`, `TASK_REPORT_FIXED.ts`, `ISSUE_CREATE.ts`, `PHOTO_UPLOAD.ts`, `INSPECTION_RECORD.ts` đã được cài đặt.

### 3.2. Các điểm cần hoàn thiện để đạt trọn vẹn FR-53 & TC-53
1. **Phân quyền lịch sử (`apps/api/src/authz/authorize.ts` & `apps/api/src/authz/scopes.ts`) cho các mục ghi ngoại tuyến trước khi mất quyền (`FR-53 (4), (5)`)**:
   - Trong [authorize.ts](file:///home/trung/Documents/DATN/apps/api/src/authz/authorize.ts) dòng 35–37:
     ```ts
     const allowsHistoricalCrewScope = code === 'PROGRESS_UPDATE'
       || (code === 'ISSUE_CREATE' && typeof inputRecord.clientUuid === 'string')
       || (code === 'TASK_REPORT_FIXED' && typeof inputRecord.deviceTime === 'string');
     ```
     **Thiếu `code === 'TASK_REPORT_DONE'`**: nếu Tổ trưởng báo `Thi công xong` lúc mất mạng, sau đó Công việc bị thu hồi (`TASK_REVOKE`), đổi Tổ trưởng (`CREW_CHANGE_LEADER`), Tổ rời dự án (`PROJECT_CREW_REMOVE`), hoặc tài khoản Tổ trưởng bị khóa (`ACCOUNT_LOCK`) trước khi máy có mạng lại, `authorize` sẽ chặn `403 FORBIDDEN` thay vì cho đi vào `TASK_REPORT_DONE` để trả về `applied: 'NOT_APPLIED'` kèm thông báo `SYNC_NOT_APPLIED`!
   - Tương tự, với `ISSUE_CREATE` do `QC` ghi ngoại tuyến (`typeof inputRecord.clientUuid === 'string'`): nếu QC bị kết thúc vai trò dự án (`MEMBER_END`) hoặc bị khóa tài khoản (`ACCOUNT_LOCK`) sau thời điểm `deviceTime`, `authorize.ts` cần cho phép kiểm tra phạm vi QC lịch sử tại thời điểm `deviceTime` theo `taskId` (`hasHistoricalQcTaskScope`) để vướng mắc vẫn được lưu ở cấp `COORDINATION` theo đúng `FR-53 (5)`.
2. **Xử lý `ISSUE_CREATE` ngoại tuyến trong [ISSUE_CREATE.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/ISSUE_CREATE.ts)**:
   - Trong `canApply` của `ISSUE_CREATE.ts`: khi Công việc đã bị `CANCELLED` hoặc `COMPLETED` hoặc người ghi không còn quyền trên Công việc lúc máy chủ nhận, vướng mắc vẫn được lưu trong `store()` (với cấp `COORDINATION` nếu người ghi mất quyền trên Công việc), nhưng nếu Công việc đã `CANCELLED` / `COMPLETED` thì `canApply` cần trả `{ ok: false, reason }` để phát thông báo `SYNC_NOT_APPLIED` và trả `applied: 'NOT_APPLIED'`.
   - Trong `reporterStillHasTaskRights`: bổ sung kiểm tra `project_member` hiệu lực (`role = 'QC'`, `valid_to IS NULL`) khi `role === 'QC'` (thay vì luôn trả `true`).
3. **Áp dụng lần kiểm `HELD` khi Tiếp tục Công việc ([task-suspension.ts](file:///home/trung/Documents/DATN/apps/api/src/services/task-suspension.ts))**:
   - Tại dòng 38 của `task-suspension.ts`, truy vấn tìm các lần kiểm `HELD` đang lọc `.where('inspection.recorded_at', '>=', suspendedAt)`. Nếu QC ghi kết quả kiểm trên máy lúc mất mạng **trước** thời điểm Công việc bị Tạm dừng (`recorded_at < suspendedAt`), rồi điện thoại gửi lên máy chủ **trong lúc** Công việc đang Tạm dừng (`received_at >= suspendedAt`), lần kiểm đó được lưu với `apply_status = 'HELD'`, nhưng khi `TASK_RESUME` sẽ bị bỏ sót vì `recorded_at < suspendedAt`!
   - Cần sửa điều kiện thành `(inspection.recorded_at >= suspendedAt OR inspection.received_at >= suspendedAt)` để mọi lần kiểm `HELD` nhận trong thời gian Tạm dừng đều được áp dụng khi Tiếp tục (`FR-53 (5)`, `FR-35`).
4. **Chuẩn hóa khai báo `SCREEN` trong [outbox.tsx](file:///home/trung/Documents/DATN/apps/app/app/m/outbox.tsx)**:
   - Bổ sung dòng chú thích đầu tệp `// MH-M20 Mục chờ gửi` và `export const SCREEN = SCREENS.find((s) => s.code === 'MH-M20')!;` theo đúng quy ước ở `docs/08-ung-dung.md` mục 2.
5. **Viết bộ kiểm thử tự động `TC-53` (`apps/api/src/test/tc-53.test.ts`)**:
   - Hiện chưa có tệp `apps/api/src/test/tc-53.test.ts` theo bảng truy vết `docs/13-truy-vet.md` dòng 59.

---

## 4. Thiết kế Kỹ thuật Chi tiết

### 4.1. Mở rộng kiểm tra phạm vi lịch sử tại thời điểm `deviceTime` (`apps/api/src/authz/authorize.ts` & `apps/api/src/authz/scopes.ts`)
- Trong [authorize.ts](file:///home/trung/Documents/DATN/apps/api/src/authz/authorize.ts):
  - Bổ sung `code === 'TASK_REPORT_DONE'` vào `allowsHistoricalCrewScope`:
    ```ts
      const allowsHistoricalCrewScope = code === 'PROGRESS_UPDATE'
        || (code === 'ISSUE_CREATE' && typeof inputRecord.clientUuid === 'string')
        || ((code === 'TASK_REPORT_DONE' || code === 'TASK_REPORT_FIXED') && typeof inputRecord.deviceTime === 'string');
    ```
  - Với `allowsHistoricalQcScope`: hỗ trợ cả `INSPECTION_RECORD`, `PHOTO_UPLOAD` (theo `requestId`) và `ISSUE_CREATE` khi `typeof inputRecord.clientUuid === 'string'` (theo `taskId` qua hàm `hasHistoricalQcScope` mở rộng trong `scopes.ts`).
- Trong [scopes.ts](file:///home/trung/Documents/DATN/apps/api/src/authz/scopes.ts):
    - Trong `hasHistoricalQcScope`: nếu đầu vào có `requestId` thì tra `inspection_request -> task.project_id`; nếu đầu vào có `taskId` (cho `ISSUE_CREATE`) thì tra trực tiếp `task.project_id`, đối chiếu `project_member` (`role = 'QC'`, `valid_from <= deviceTime`, `valid_to IS NULL OR valid_to >= deviceTime`; so sánh chính xác vì hai cột là `timestamptz`).

### 4.2. Hoàn thiện `ISSUE_CREATE.ts` & `task-suspension.ts`
- Trong [ISSUE_CREATE.ts](file:///home/trung/Documents/DATN/apps/api/src/commands/ISSUE_CREATE.ts):
  - Ở `canApply`: kiểm tra `task.status`:
    - Nếu `task.status === 'CANCELLED'` -> trả `{ ok: false, reason: 'Công việc đã bị hủy' }`.
      - Nếu `task.status === 'COMPLETED'` -> trả không áp dụng với lý do “Công việc đã chuyển sang Hoàn tất” (nhãn từ `TASK_STATUS_LABEL.COMPLETED`).
  - Ở `reporterStillHasTaskRights`: khi `role === 'QC'`, kiểm tra `project_member` hiệu lực (`account_id = accountId`, `project_id = task.projectId`, `role = 'QC'`, `valid_to IS NULL`). Nếu không còn quyền hiệu lực, vướng mắc vẫn được lưu ở cấp `COORDINATION` theo đúng `FR-53 (5)`.
- Trong [task-suspension.ts](file:///home/trung/Documents/DATN/apps/api/src/services/task-suspension.ts):
  - Thay `.where('inspection.recorded_at', '>=', suspendedAt)` bằng:
    ```ts
    .where((eb) => eb.or([
      eb('inspection.recorded_at', '>=', suspendedAt),
      eb('inspection.received_at', '>=', suspendedAt),
    ]))
    ```

### 4.3. Chuẩn hóa màn hình `MH-M20` ([outbox.tsx](file:///home/trung/Documents/DATN/apps/app/app/m/outbox.tsx))
- Thêm `// MH-M20 Mục chờ gửi` ở dòng 1 và `export const SCREEN = SCREENS.find((s) => s.code === 'MH-M20')!;` để tuân thủ hợp đồng `SCREENS`.

---

## 5. Kế hoạch Kiểm thử (`TC-53` – `apps/api/src/test/tc-53.test.ts`)

Viết tệp kiểm thử `apps/api/src/test/tc-53.test.ts` kiểm chứng đầy đủ các yêu cầu của `FR-53` và `TC-53`:

1. **Kịch bản 1 – Gửi lại 4 loại thao tác ghi khi mất kết nối (cập nhật tiến độ kèm nhật ký, báo Thi công xong, ghi vướng mắc, kết quả kiểm kèm 3 ảnh) đúng thứ tự và chống trùng `clientUuid` (`FR-53 (1), (2), (3)`, `TC-53`)**:
   - Tạo Công việc đang ở `IN_PROGRESS`, ghi nhận với `deviceTime` và `clientUuid` cố định:
     1. `PROGRESS_UPDATE` (kèm `logContent`, `workerCount`),
     2. `ISSUE_CREATE` (kèm `clientUuid`, `deviceTime`),
     3. `TASK_REPORT_DONE` (chuyển sang `CONSTRUCTION_DONE`, sinh yêu cầu kiểm `AFTER`),
     4. Tải 3 ảnh qua `PHOTO_UPLOAD` (với 3 `clientUuid` riêng) và gọi `INSPECTION_RECORD` đính kèm 3 ảnh đó.
   - Gửi lại lần thứ hai toàn bộ 4 lệnh và 3 ảnh với cùng `clientUuid` (mô phỏng tắt/mở lại ứng dụng hoặc mạng chập chờn gửi lặp):
     - Máy chủ trả `ok: true, duplicate: true` và `id` bản ghi cũ.
     - Kiểm tra CSDL chỉ có **đúng 1** dòng `progress_update`, **1** dòng `daily_log`, **1** dòng `issue`, **1** dòng `task_status_history` (`REPORT_DONE`), **1** dòng `inspection` và **3** dòng `inspection_photo`.
     - Kiểm tra mỗi bản ghi đều lưu cả thời điểm ghi trên máy (`recorded_at` / `device_time`) và thời điểm máy chủ nhận (`received_at` / `changed_at`).
2. **Kịch bản 2 – Công việc bị Tạm dừng, Thu hồi hoặc Hủy trong lúc mất mạng: không áp dụng chuyển trạng thái, vẫn lưu dữ liệu và phát thông báo `SYNC_NOT_APPLIED` (`FR-53 (4)`, `TC-53`)**:
   - Tổ trưởng ghi `PROGRESS_UPDATE` và `TASK_REPORT_DONE` lúc `deviceTime = T1` khi đang mất mạng.
   - Tại `T2 > T1`, Điều phối viên bấm `TASK_SUSPEND` (Tạm dừng Công việc).
   - Tại `T3 > T2`, máy Tổ trưởng có mạng lại và gửi `PROGRESS_UPDATE` cùng `TASK_REPORT_DONE`:
     - Cả hai trả về `{ ok: true, applied: 'NOT_APPLIED', notAppliedReason: 'Công việc đang Tạm dừng' }`.
     - Trạng thái Công việc giữ nguyên là `SUSPENDED`.
     - Dữ liệu `progress_update` vẫn được lưu với `is_applied = false`.
     - Bảng `notification` có thông báo `SYNC_NOT_APPLIED` gửi cho cả Tổ trưởng (người ghi) và Điều phối viên phụ trách khu vực.
   - Kiểm tra tương tự khi Công việc đã bị `TASK_REVOKE` (thu hồi khỏi Tổ) trước khi `TASK_REPORT_DONE` được đồng bộ: trả `applied: 'NOT_APPLIED'`, `notAppliedReason: 'Công việc đã được thu hồi khỏi Tổ'`.
3. **Kịch bản 3 – Các trường hợp đặc biệt của `FR-53 (5)`: lần kiểm `HELD` khi Tạm dừng, vướng mắc của người đã mất quyền, và hai QC cùng kiểm một mốc**:
   - **Lần kiểm `HELD`**: Khi Công việc đang `CONSTRUCTION_DONE`, QC ghi kết quả kiểm `PASS` trên máy lúc `T1`, Điều phối viên `TASK_SUSPEND` lúc `T2`, điện thoại QC đồng bộ `INSPECTION_RECORD` lúc `T3`:
     - Máy chủ lưu `inspection` với `apply_status = 'HELD'`, trạng thái Công việc vẫn là `SUSPENDED`.
     - Khi Điều phối viên gọi `TASK_RESUME`, lần kiểm `HELD` tự động được áp dụng và chuyển Công việc sang `PASSED`.
   - **Hai QC cùng kiểm một yêu cầu**: QC 1 và QC 2 cùng tải yêu cầu kiểm khi có mạng rồi đi hiện trường mất mạng; QC 1 gửi trước -> `applied: 'APPLIED'`; QC 2 gửi sau -> vẫn lưu `inspection` với `apply_status = 'NOT_APPLIED'`, nhận `notAppliedReason` nêu rõ mốc đã có kết quả và thông báo `SYNC_NOT_APPLIED`.
   - **Vướng mắc của người đã mất quyền**: Tổ trưởng ghi `ISSUE_CREATE` ở cấp `CREW` lúc `T1` (khi Tổ đang giữ việc), sau đó Công việc bị thu hồi lúc `T2`, rồi máy Tổ trưởng đồng bộ lúc `T3` -> vướng mắc vẫn được lưu nhưng tự động chuyển về cấp `COORDINATION` (`FR-53 (5)`).
4. **Kịch bản 4 – Tài khoản bị khóa khi máy còn dữ liệu chờ gửi (`FR-53 (5)`)**:
   - Tổ trưởng và QC ghi dữ liệu ngoại tuyến lúc `deviceTime < locked_at`.
   - Quản trị viên gọi `ACCOUNT_LOCK` khóa tài khoản (kết thúc mọi phiên `auth_session` với `end_reason = 'ACCOUNT_LOCKED'`).
   - Phiên Mobile đã bị khóa gửi các mục ngoại tuyến có `deviceTime < locked_at`:
     - Máy chủ vẫn chấp nhận xác thực (`ctx.lockedSync = true`), lưu dữ liệu (`progress_update` với `is_applied = false`, `issue` ở cấp `COORDINATION`, `inspection` với `apply_status = 'NOT_APPLIED'`), trả `applied: 'NOT_APPLIED'` với lý do `'Tài khoản đã khóa; dữ liệu ghi trước lúc khóa được lưu nhưng không áp dụng'` và phát thông báo `SYNC_NOT_APPLIED`.
     - Nếu cùng phiên đó gọi lệnh không phải `offline: true` hoặc gửi `deviceTime >= locked_at` thì bị từ chối `401 UNAUTHENTICATED`.

---

## 6. Trình tự Thực hiện & Kiểm tra Nghiệm thu

1. [x] Viết TC-53 và chạy đỏ trước sửa; sau sửa, cả 4 ca hồi quy đều đạt.
2. [x] Mở rộng quyền lịch sử theo `deviceTime` cho `TASK_REPORT_DONE`, `ISSUE_CREATE` của QC; so sánh quyền QC theo chính xác timestamp.
3. [x] Xử lý vướng mắc ngoại tuyến trên Công việc đã Hủy/Hoàn tất, kiểm tra quyền QC hiện tại, áp dụng lần kiểm `HELD` theo `recorded_at` hoặc `received_at`; chuẩn hóa khai báo MH-M20.
4. [x] Kiểm tra theo `AGENTS.md` mục 5: `pnpm check` đạt; `pnpm db:test` đạt 76/76 trên `vinacon_test`; `pnpm test` đạt 337 API + 1 app.

### 6.1. Ghi chú còn cần xác thực

- `docs/07` quy định `TASK_REPORT_DONE` không có bản ghi riêng khi `NOT_APPLIED`, trong khi `docs/04` yêu cầu gửi lại mọi lệnh ngoại tuyến cùng `clientUuid` phải trả `duplicate`. Hiện `TASK_REPORT_DONE` chỉ tra `task_status_history`, nên lần gửi lại sau `NOT_APPLIED` chưa có bản ghi để nhận diện trùng. Cần lead xác nhận có cần lưu dấu idempotency cho trường hợp này không; chưa thêm bảng/cột vì Luật cứng #1.

## 7. Kết quả thực hiện

- Cập nhật phân quyền ngoại tuyến lịch sử, xử lý `ISSUE_CREATE` và áp dụng lần kiểm chờ; không sửa migration hoặc hợp đồng `packages/shared`.
- MH-M20 dùng `SCREEN.name` từ `SCREENS`; các kích thước, màu, thẻ và trạng thái giữ theo frame Figma đã đọc qua Figma MCP. Chưa chạy ứng dụng Mobile trên thiết bị để kiểm tra trực quan.
- TC-53 mới kiểm chứng 4 ca hồi quy máy chủ: báo Thi công xong sau thu hồi, vướng mắc QC sau khi kết thúc vai trò, vướng mắc trên Công việc đã Hủy (kèm gửi trùng), và lần kiểm ghi trước nhưng nhận trong lúc Tạm dừng rồi áp dụng khi Tiếp tục.
- Chưa chạy TC-53 trên thiết bị thật ở chế độ máy bay/khởi động lại ứng dụng; các hành vi đó chưa được xác minh runtime trong nhiệm vụ này.
