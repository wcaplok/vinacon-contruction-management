# 07. Ghi nhận khi tạm mất kết nối (FR-53, NFR-10, GD-07)

## 1. Phạm vi

Chỉ Tổ trưởng và QC, chỉ trên Mobile, chỉ bốn loại:

| Loại | Lệnh | Màn hình |
|---|---|---|
| Cập nhật tiến độ kèm dòng nhật ký | `PROGRESS_UPDATE` | MH-M05 |
| Báo Thi công xong, Đã khắc phục | `TASK_REPORT_DONE`, `TASK_REPORT_FIXED` | MH-M01, MH-M02, MH-M07 |
| Ghi vướng mắc | `ISSUE_CREATE` | MH-M11, MH-M14 |
| Kết quả kiểm kèm ảnh (cả lưu nháp) | `PHOTO_UPLOAD` + `INSPECTION_RECORD` | MH-M14, MH-M15 |

Mọi thao tác khác mờ đi kèm chữ "Cần kết nối" khi mất mạng: Tiếp nhận, Bắt đầu, Rút lại Thi công xong, Rà điều kiện, nhật ký ghi riêng (MH-M06), Gửi báo cáo cấp tổ và mọi thao tác của Điều phối viên, Quản lý dự án.

## 2. Phía ứng dụng (`apps/app/src/offline/`)

### 2.1 Hàng chờ gửi

```ts
// queue.ts
export interface OutboxItem {
  id: string;                 // = clientUuid (UUID v4 sinh bằng expo-crypto lúc bấm Lưu)
  accountId: number;          // chỉ gửi bằng đúng tài khoản đã ghi
  command: 'PROGRESS_UPDATE' | 'TASK_REPORT_DONE' | 'TASK_REPORT_FIXED' | 'ISSUE_CREATE' | 'INSPECTION_RECORD';
  input: Record<string, unknown>;   // đã qua COMMANDS[command].input.parse; có clientUuid, deviceTime
  photos?: { clientUuid: string; localUri: string; criterionId?: number; takenAt: string; fileKey?: string }[];
  createdAt: string;          // = deviceTime
  status: 'PENDING' | 'SENDING' | 'NOT_APPLIED' | 'FAILED';
  attempts: number;
  lastError?: string;          // câu tiếng Việt từ máy chủ
  label: string;              // mô tả cho MH-M20, ví dụ "Cập nhật tiến độ 50% – K1-001"
}
```

- Lưu bằng `@react-native-async-storage/async-storage` khóa `outbox:<accountId>`; ảnh chép vào `FileSystem.documentDirectory + 'outbox/'` (còn sau khi tắt ứng dụng, tắt máy; giữ ≥ 7 ngày – NFR-10).
- **Mọi thao tác thuộc bốn loại luôn đi qua hàng chờ**, kể cả khi đang có mạng: lưu vào hàng chờ trước, rồi gửi ngay. Như vậy chỉ có một đường đi, không có hai cách xử lý.
- `deviceTime` là giờ máy lúc bấm Lưu (`new Date().toISOString()`), máy giả định đồng bộ giờ tự động (AS-09).

### 2.2 Gửi (`sync.ts`)

- Kích hoạt khi: thêm mục mới; NetInfo báo có mạng trở lại; ứng dụng trở lại tiền cảnh; mỗi 60 giây khi còn mục PENDING.
- Gửi tuần tự theo `createdAt` (FR-53 (3)), một mục một lúc; mục sau chờ mục trước xong.
- `INSPECTION_RECORD`: tải từng ảnh bằng `PHOTO_UPLOAD` (cùng `clientUuid` của ảnh), lưu `fileKey` vào hàng chờ ngay khi máy chủ nhận ảnh, rồi gửi lệnh ghi kết quả với danh sách `fileKey`. Khi gửi lại, dùng lại `fileKey` đã lưu để không phụ thuộc tệp cục bộ đã tải lên. Nếu tệp chưa tải lên mà không còn trên thiết bị, chuyển mục sang `FAILED` và báo chụp lại ảnh; không thử lại như lỗi mạng.
- Kết quả:

| Máy chủ trả | Việc trên máy |
|---|---|
| `ok` (`APPLIED`, `HELD`, hoặc `duplicate`) | Xóa mục và ảnh khỏi máy (chỉ xóa khi máy chủ đã xác nhận) |
| `ok` với `applied: 'NOT_APPLIED'` | Chuyển mục sang `NOT_APPLIED` kèm `notAppliedReason`; xóa ảnh; hiện ở MH-M20 phần "Không áp dụng được" |
| `RULE`, `VALIDATION`, `FORBIDDEN`, `NOT_FOUND` | Chuyển `FAILED` kèm câu lỗi; hiện ở MH-M20; không gửi lại tự động (dữ liệu sai sẽ sai mãi) |
| Lỗi mạng, 5xx, 409 | Giữ `PENDING`, `attempts + 1`, gửi lại lần sau (lùi dần 1, 2, 4… tối đa 10 phút) |
| 401 | Dừng gửi; đăng nhập lại cùng tài khoản thì gửi tiếp |

- Dải mạng TP-06 hiện: tình trạng kết nối, số mục PENDING, số mục NOT_APPLIED + FAILED; chạm vào mở MH-M20.
- Đăng xuất khi còn mục PENDING: hộp xác nhận với `MESSAGES.LOGOUT_WITH_QUEUE`; hàng chờ giữ trên máy theo `accountId`.

### 2.3 Lưu nháp lần kiểm (FR-38 (2))

MH-M14 lưu nháp vào AsyncStorage khóa `inspection-draft:<requestId>` (kết quả từng tiêu chí, mô tả lỗi, nhận xét, ảnh đã chụp). Nháp không vào hàng chờ; chỉ khi bấm Ghi kết quả mới tạo mục `INSPECTION_RECORD`.

## 3. Phía máy chủ (`services/offline.ts`)

```ts
export async function runOffline<C extends OfflineCommand>(
  ctx: RequestCtx, code: C, input: CommandParsed<C>,
  steps: { isDuplicate(trx): Promise<number | null>;            // trả id bản ghi đã có
           canApply(trx): Promise<{ ok: true } | { ok: false; reason: string }>;
           store(trx, applied: boolean): Promise<number>;         // luôn lưu dữ liệu
           apply(trx, id: number): Promise<void>; }               // đổi trạng thái khi áp dụng được
): Promise<CommandResult>
```

1. Một giao dịch `withAction(ctx, action, …, { deviceTime: input.deviceTime, clientUuid: input.clientUuid })`.
2. `isDuplicate`: tìm theo `client_uuid` ở bảng của lệnh (`progress_update`, `task_status_history`, `issue`, `inspection`). Có → `{ ok: true, id, duplicate: true }`. Nếu lỗi `unique_violation` của các ràng buộc `uq_*_client` xảy ra do hai lần gửi cùng lúc thì đọc lại và trả `duplicate`.
3. `canApply` xét quyền và trạng thái **tại lúc máy chủ nhận** (FR-53 (4)): còn là Tổ trưởng của Tổ đang giữ / còn vai trò QC; Công việc còn ở trạng thái cho phép; yêu cầu kiểm còn WAITING.
4. Luôn `store` dữ liệu (tiến độ `is_applied = false`, vướng mắc, lần kiểm `NOT_APPLIED`); với Báo Thi công xong, Đã khắc phục không có dữ liệu riêng để lưu.
5. Áp dụng được thì `apply`; không thì → notify `SYNC_NOT_APPLIED` cho người ghi và Điều phối viên phụ trách, trả `applied: 'NOT_APPLIED'`, `notAppliedReason`.
6. Trường hợp riêng (FR-53 (5)): kết quả kiểm của Công việc đang Tạm dừng lưu `HELD`, áp dụng khi Tiếp tục (docs/02 mục 5.9); vướng mắc do người đã mất quyền ghi lưu ở cấp COORDINATION.

Lý do không áp dụng (`notAppliedReason`), câu cố định:

| Tình huống | Câu |
|---|---|
| Công việc đã Tạm dừng | Công việc đang Tạm dừng |
| Công việc đã thu hồi khỏi Tổ | Công việc đã được thu hồi khỏi Tổ |
| Công việc đã hủy | Công việc đã bị hủy |
| Trạng thái đã đổi | Công việc đã chuyển sang <nhãn trạng thái> |
| Mốc đã có kết quả | Mốc này đã có kết quả do QC khác ghi lúc <hh:mm dd/mm/yyyy>; lần kiểm của bạn được lưu nhưng không áp dụng |
| Mất quyền | Bạn không còn quyền trên Công việc này |
| Tài khoản đã khóa | Tài khoản đã khóa; dữ liệu ghi trước lúc khóa được lưu nhưng không áp dụng |

## 4. Tài khoản bị khóa khi máy còn mục chờ gửi

Khóa tài khoản kết thúc mọi phiên (`end_reason = 'ACCOUNT_LOCKED'`). Middleware `auth` cho riêng trường hợp: phiên Mobile đã kết thúc vì `ACCOUNT_LOCKED`, lệnh có `offline: true`, `deviceTime < account.locked_at` → đặt `ctx.lockedSync = true` và cho qua. Trong `runOffline`, `canApply` luôn trả không áp dụng được ("Tài khoản đã khóa…"); dữ liệu vẫn lưu (FR-53 (5)). Mọi yêu cầu khác của phiên đó trả 401.

## 5. Thời gian

- CSDL là nguồn thời gian chuẩn; giờ Việt Nam (NFR-10).
- Bản ghi ngoại tuyến giữ cả thời điểm ghi trên máy (`recorded_at` hoặc `device_time`) và thời điểm máy chủ nhận (`received_at`, `changed_at`); dòng thời gian TP-07 hiện cả hai.
- PPC dùng thời điểm ghi trên máy của lần báo Thi công xong (`coalesce(device_time, changed_at)`).

## 6. Kiểm thử (TC-53, TC-63)

- `offline.test.ts` (máy chủ): gửi hai lần cùng `clientUuid` cho mỗi lệnh ngoại tuyến → một bản ghi, lần hai `duplicate`; Tạm dừng rồi gửi Báo Thi công xong → `NOT_APPLIED`, trạng thái giữ nguyên, có thông báo; ghi lần kiểm khi Tạm dừng → `HELD`, Tiếp tục → áp dụng; hai QC cùng kiểm một yêu cầu → một `APPLIED`, một `NOT_APPLIED`; khóa tài khoản rồi gửi mục ghi trước lúc khóa → lưu, không áp dụng.
- Trên máy thật (TC-53): chế độ máy bay, ghi tiến độ, Thi công xong, vướng mắc, một lần kiểm 3 ảnh; tắt và mở lại ứng dụng; bật mạng → cả bốn gửi đúng một lần.
