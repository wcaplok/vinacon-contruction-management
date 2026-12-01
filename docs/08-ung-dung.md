# 08. Ứng dụng (Expo: Web, Android, iOS)

Nguồn giao diện: tài liệu "Đặc tả giao diện – VINACON" (GD-01–GD-15, TP-01–TP-11, bảng 4.1–4.4, 48 màn hình) và [tệp Figma "VINACON – Thiết kế giao diện"](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=0-1&p=f&t=qqNiPM1moqnbbTVb-0) (trang Thành phần, Mobile, Web; mỗi màn hình một Section mang mã MH). Khi lệch, đặc tả thắng Figma.

## 1. Khởi tạo

```bash
cd apps && npx create-expo-app@latest app --template tabs   # rồi xóa màn hình mẫu
cd app && npx expo install expo-router react-native-web react-dom @expo/metro-runtime \
  expo-secure-store expo-camera expo-image-manipulator expo-file-system expo-crypto expo-notifications expo-device \
  @react-native-async-storage/async-storage @react-native-community/netinfo
pnpm add @tanstack/react-query react-hook-form @hookform/resolvers zod@3.25.76 @vinacon/shared@workspace:*
```

`app.json`: `"scheme": "vinacon"`, `"web": { "bundler": "metro", "output": "single" }`, quyền camera ("Chụp ảnh kiểm tại hiện trường"), thông báo. Android là máy demo chính (NFR-18: Android 10, iOS 15 trở lên).

## 2. Cấu trúc định tuyến

Mỗi màn hình trong `SCREENS` (`packages/shared/src/screens.ts`) là đúng một tệp theo `route`; không có tệp màn hình nào khác.

```
app/
├─ _layout.tsx            QueryClientProvider, SessionProvider, font; chưa đăng nhập → /login
├─ index.tsx              chuyển tới màn hình đầu theo kênh và vai trò (docs/03 mục 5)
├─ login.tsx              MH-C01
├─ account.tsx            MH-C02
├─ notifications.tsx      MH-C03
├─ web/
│  ├─ _layout.tsx         chỉ cho Platform.OS === 'web'; WebShell: thanh trên, bộ chọn dự án TP-09, menu trái WEB_MENU
│  ├─ accounts.tsx        MH-W01
│  ├─ crews/index.tsx     MH-W02
│  ├─ crews/[crewId].tsx  MH-W03
│  ├─ projects.tsx        MH-W04
│  ├─ audit-log.tsx       MH-W05
│  └─ p/[projectId]/…     MH-W06–MH-W25 (đường dẫn đúng bảng SCREENS)
└─ m/
   ├─ _layout.tsx         chỉ cho Android, iOS; MobileShell: thanh trên, dải mạng TP-06, thanh dưới MOBILE_TABS
   ├─ outbox.tsx          MH-M20
   ├─ p/[projectId]/…     MH-M01, M10, M13, M16–M19
   ├─ tasks/[taskId]/…    MH-M02–M06, M08, M09, M11
   ├─ inspections/[inspectionId].tsx   MH-M07
   ├─ inspection-requests/[requestId]/index.tsx, camera.tsx   MH-M14, MH-M15
   └─ crews/[crewId]/members.tsx       MH-M12
```

Đầu mỗi tệp màn hình ghi một dòng chú thích `// MH-xx <tên>` và dùng hằng `SCREEN = SCREENS.find(s => s.code === 'MH-xx')`; màn hình chỉ gọi các truy vấn, lệnh có trong `SCREEN.queries`, `SCREEN.commands` (kiểm bằng lint tùy chỉnh `scripts/check-screens.ts`: đọc tệp, tìm các mã lệnh, truy vấn được gọi, so với khai báo).

## 3. Gọi API

```ts
// src/api/client.ts – chỉ có hai hàm, mọi màn hình dùng qua hooks
export async function runCommand<C extends CommandCode>(code: C, input: CommandInput<C>): Promise<CommandResult>
export async function runQuery<Q extends QueryCode>(code: Q, params: QueryParams<Q>): Promise<unknown>

// src/api/hooks.ts
export const useQ = <Q extends QueryCode>(code: Q, params: QueryParams<Q>, opts?) =>
  useQuery({ queryKey: [code, params], queryFn: () => runQuery(code, params), ...opts });
export const useCmd = <C extends CommandCode>(code: C, opts?: { invalidate?: QueryCode[] }) =>
  useMutation({ mutationFn: (input: CommandInput<C>) => runCommand(code, input), onSuccess: () => invalidateAll(opts?.invalidate) });
```

- `runCommand` dựng URL từ `COMMANDS[code].path` (thay `:x` bằng `input.x`), kiểm `input` bằng `COMMANDS[code].input` trước khi gửi, thêm `Authorization`, `X-Channel` (`Platform.OS === 'web' ? 'WEB' : 'MOBILE'`).
- Lệnh `offline: true` không gọi `runCommand` trực tiếp mà qua `offline/queue.enqueue(...)` (docs/07).
- Lỗi trả về `ErrorBody`: `VALIDATION` → `setError` của react-hook-form theo `fields`; `BLOCKED` → hộp từ chối TP-05; khác → dòng lỗi dưới nút hoặc thông báo nổi.
- Sau lệnh thành công làm mới: `TASK`, `MY_CREW_TASKS`, `TASK_TRACKING` của Công việc đó và truy vấn của màn hình hiện tại.
- `useQ` không tải định kỳ. `RealtimeQueryService` mở một kết nối SSE qua truy vấn `NOTIFICATIONS` hiện có với header `Accept: text/event-stream` (yêu cầu JSON thông thường giữ nguyên). Sau COMMIT, máy chủ gửi mã truy vấn cần làm mới và dự án thuộc phạm vi phiên; thiết bị chỉ làm mới các truy vấn liên quan đang được dùng, giữ bộ lọc hiện tại. Các tín hiệu gần nhau được gộp trong 150 ms. Đây là tín hiệu xóa bộ nhớ đệm, không phải mã sự kiện nghiệp vụ mới trong `EVENTS`.
- Web dùng sự kiện hiển thị/kết nối của trình duyệt; Mobile nối AppState và NetInfo qua `QueryActivityService`. Chỉ giữ SSE khi đã đăng nhập, ứng dụng ở tiền cảnh và có mạng; hủy khi ra nền, mất mạng hoặc đăng xuất. Khi mất kết nối, thử lại có lùi thời gian 1–30 giây và độ lệch ngẫu nhiên; kết nối lại làm mới một lần để bù dữ liệu đã bỏ lỡ. Dữ liệu ngoại tuyến chỉ xuất hiện ở thiết bị khác sau khi gửi thành công.
- SSE dùng `expo/fetch` để đọc luồng trên Web và Mobile, gửi Bearer token trong header. Heartbeat 30 giây chỉ giữ kết nối và kiểm tra phiên/tài khoản, không tải lại danh sách Công việc. Không giữ kết nối CSDL riêng cho từng SSE; thiết bị không đọc kịp bị ngắt để tránh hàng đợi vô hạn. Cơ chế phát trong bộ nhớ phù hợp mô hình một tiến trình API của docs/12; nếu triển khai nhiều tiến trình cần bổ sung kênh liên tiến trình trước khi nhân bản API.

## 4. Thành phần dùng chung (`src/ui/`)

Một thành phần một tệp, tên theo mã. Màn hình không tự vẽ thành phần khác nếu một TP đã làm được việc đó.

| Mã | Tệp | Đầu vào | Ghi chú |
|---|---|---|---|
| Khung | `WebShell.tsx`, `MobileShell.tsx` | — | Theo 3.1 của đặc tả |
| TP-01 | `TaskStatusChip.tsx` | `status` | Chữ `TASK_STATUS_LABEL`, màu `TASK_STATUS_COLOR` |
| TP-02 | `StatusChip.tsx` | `label`, `color` | Trạng thái vướng mắc (kèm cấp, cờ chặn), yêu cầu, ngoại lệ, phiên bản, dự án ("Dự án: …"), tài khoản, Tổ |
| TP-03 | `TaskCard.tsx` | `TaskCardDto`, `onAction` | Tối đa một nút chính, menu Thao tác (GD-01); dòng lỗi ở Yêu cầu làm lại mở MH-M07 |
| TP-04 | `ConfirmDialog.tsx` | câu, ô bắt buộc, ô ghi chú | Ô bắt buộc trống thì nút Xác nhận khóa (GD-05) |
| TP-05 | `RefusalDialog.tsx` | `ErrorBody` hoặc `blockers` | Mỗi dòng mở `screen` của blocker (GD-04) |
| TP-06 | `NetworkStrip.tsx` | — | Đọc NetInfo và hàng chờ; chạm mở MH-M20. Khi mở để xem lỗi, ẩn các cảnh báo đã xem; lỗi mới vẫn hiện. Không xóa mục khỏi hàng chờ. |
| TP-07 | `Timeline.tsx` | `TimelineItem[]` | Hiện cả "ghi trên máy" và "máy chủ nhận" khi có |
| TP-08 | `WarningChips.tsx` | `warnings` | Quá hạn đỏ; Sắp đến hạn, Có vướng mắc chặn, Cần chú ý cam; luôn có chữ |
| TP-09 | `ProjectPicker.tsx` | — | Một dự án hiện trực tiếp. Từ hai dự án có danh sách để đổi, từ sáu dự án có ô tìm theo mã hoặc tên, hỗ trợ gõ không dấu. Web và Mobile xếp theo thời điểm tạo từ mới đến cũ, trùng thời điểm thì ID lớn hơn đứng trước. Dự án hiện tại có dấu ✓ Đang chọn ở đúng vị trí trong danh sách. Mobile mở bảng sát đáy màn hình và mở rộng khi tìm. Khi đăng nhập lại, ứng dụng mở dự án vừa chọn nếu tài khoản còn quyền, nếu không thì mở dự án mới nhất trong phạm vi. |
| TP-10 | `DataTable.tsx` | cột, dòng, phân trang | Web. Nhấn tiêu đề có mũi tên để lần lượt sắp xếp tăng, giảm và trở về mặc định. Chọn cột khác bắt đầu từ tăng dần. Mỗi lần đổi áp dụng cho toàn bộ kết quả đã lọc và đưa bảng phân trang về trang đầu. |
| TP-11 | `Field.tsx`, `SelectField.tsx`, `DateField.tsx`, `NumberField.tsx` | react-hook-form | Nhãn trên ô, `*` cho bắt buộc, lỗi dưới ô; tập đóng là danh sách chọn từ `labels.ts` |
| Lọc danh sách đã xử lý | `RetainedListTabs.tsx`, `use-retained-list-view.ts` | `view`, số lượng từng nhóm | Ba lựa chọn Cần xử lý / Đã xử lý / Tất cả; Web lưu theo danh sách và tài khoản trong trình duyệt, Mobile đặt lại Cần xử lý mỗi lần mở màn hình. Số lượng đi cùng các bộ lọc và phạm vi dữ liệu được máy chủ cho phép. |
| Nút | `Button.tsx` | `kind: 'primary' | 'secondary' | 'disabled'` | Mobile tối thiểu 48 × 48 dp |
| Hành động Công việc | `TaskActions.tsx` | `AllowedAction[]` | Ánh xạ `action` → hộp xác nhận hoặc màn hình; **không tự quyết nút nào hiện** |

`theme.ts` (giá trị lấy từ trang Thành phần của Figma):

```ts
export const color = {
  primary: '#1D4ED8', primaryLight: '#DBEAFE', text: '#111827', textMuted: '#6B7280', border: '#E5E7EB',
  bg: '#FFFFFF', bgMuted: '#F9FAFB', overlay: 'rgba(17,24,39,0.45)',
  status: { gray: ['#F3F4F6', '#374151'], blue: ['#DBEAFE', '#1E40AF'], yellow: ['#FEF3C7', '#92400E'],
            red: ['#FEE2E2', '#991B1B'], green: ['#DCFCE7', '#166534'], orange: ['#FFEDD5', '#9A3412'] }, // [nền, chữ]
};
export const font = { family: 'Inter',
  mobile: { title: 20, body: 16, bodyStrong: 16, small: 14 },           // GD-02: nội dung ≥ 16 sp
  web: { title: 20, subtitle: 16, body: 14, bodyStrong: 14, small: 12 } };
export const touch = { minSize: 48 };
```

Mã màu trên là giá trị khởi đầu; nếu kiểu màu trong Figma khác thì lấy theo Figma và cập nhật một lần ở `theme.ts`. Kiểm tương phản chữ/nền ≥ 4,5:1 (NFR-08).

### Kiểm kê bảng có tiêu đề cột

Web có 37 vị trí hiển thị bảng nghiệp vụ, gồm 35 bảng TP-10 và hai bảng Tiến độ, Nhật ký trong chi tiết Công việc. Mỗi vị trí tính một lần, kể cả bảng trong hộp thoại hoặc chỉ xuất hiện sau khi lọc. Các chế độ xem dùng chung một bảng tính một lần. Hai ví dụ trong trang trưng bày thành phần nằm ngoài tổng này. Mobile dùng thẻ và dòng tóm tắt, có 0 bảng có tiêu đề cột.

Khi các cột rộng hơn khung, thanh cuộn ngang xuất hiện ở đáy bảng. Người dùng có thể kéo thanh bằng chuột, vuốt ngang hoặc dùng phím mũi tên khi bảng có tiêu điểm. Hai bảng Tiến độ và Nhật ký ở MH-W16 dùng cùng cách cuộn.

Trong bản trước thay đổi, 25 bảng hỗ trợ tăng và giảm. Cả 25 nay có thể trở về mặc định bằng lần nhấn thứ ba. Hai tam giác xám chỉ cột có thể sắp xếp, một tam giác hướng lên hoặc xuống chỉ cột và chiều đang chọn. Cột thao tác hoặc cột tĩnh không hiện biểu tượng.

| Các bảng có tiêu đề sắp xếp | Số bảng | Thứ tự mặc định sau lần nhấn thứ ba |
|---|---:|---|
| Tài khoản, Tổ, Dự án, Loại công việc, danh sách Công việc trong truy vết báo cáo | 5 | Thời điểm tạo giảm dần. Cùng thời điểm thì ID lớn hơn trước. |
| Theo dõi Công việc | 1 | Lần nhấn thứ ba xóa lựa chọn sắp xếp đã lưu trong trình duyệt. Thẻ đang xử lý ưu tiên hạn hiệu lực, thẻ đã xử lý ưu tiên thời điểm xử lý gần nhất. Thẻ tất cả đưa Công việc đang xử lý lên trước. |
| Lịch sử thay đổi, danh sách vướng mắc dự án, yêu cầu xem xét, danh sách lần Không đạt | 4 | Mới nhất theo thời điểm sự kiện, ghi vướng mắc, gửi yêu cầu hoặc ghi kết quả kiểm. Bốn bảng này đã có thứ tự thời gian đó trước khi bổ sung lần nhấn thứ ba. |
| Hàng chờ kiểm | 1 | Cần xử lý: mốc trước thi công, thời điểm vào hàng từ cũ đến mới, Tạm rời cuối và hiển thị mờ. Đã xử lý: Đã kiểm, Đã rút theo thời điểm mới nhất; lần kiểm mở đúng kết quả, tiêu chí, ảnh và phiếu PDF. |
| Tổng quan dự án gồm trạng thái Công việc, cấp vướng mắc và mức hoàn tất theo khu vực | 3 | Thứ tự trạng thái, cấp hoặc khu vực. |
| Báo cáo tiến độ gồm hoạt động trong ngày, trạng thái cuối kỳ, PPC từng tuần và Công việc có hạn trong kỳ | 4 | Theo mã Công việc, danh mục trạng thái, tuần theo thời gian và hạn hiệu lực tương ứng. |
| Báo cáo chất lượng gồm tỷ lệ Đạt lần đầu theo nhóm và số liệu theo tuần | 2 | Theo mã Tổ hoặc Loại công việc, hoặc theo tuần. |
| Báo cáo vướng mắc gồm theo loại, theo cấp, theo trạng thái, đang mở quá hạn và theo Công việc trễ hạn | 5 | Ba bảng phân bố theo danh mục. Hai bảng chi tiết theo thời gian chờ giảm dần và hạn hiệu lực tăng dần. |

| Các bảng có tiêu đề tĩnh | Số bảng |
|---|---:|
| Hồ sơ Tổ gồm thành viên, dự án tham gia và Công việc của Tổ | 3 |
| Giao Tổ gồm danh sách Tổ và danh sách Công việc trùng lịch | 2 |
| Tổ tham gia dự án, thành viên dự án, yêu cầu ngoại lệ, cơ cấu hạng mục và khu vực | 4 |
| Chi tiết Công việc gồm danh sách Công việc bên cạnh, Tiến độ và Nhật ký | 3 |

Trong nhóm tiêu đề tĩnh, danh sách ngoại lệ xếp yêu cầu chờ duyệt từ cũ đến mới, sau đó xếp các yêu cầu đã xử lý theo thời điểm xử lý gần nhất. Bảng cập nhật tiến độ hiện lần ghi mới nhất trước. Danh sách Công việc bên cạnh dùng cùng truy vấn với Theo dõi Công việc. Nhật ký thi công ưu tiên ngày nhật ký, sau đó mới đến thời điểm ghi.

## 5. Định dạng (`src/format.ts`)

| Hàm | Ví dụ |
|---|---|
| `fmtDate('2026-10-16')` | `16/10/2026` |
| `fmtDateTime(iso)` | `07:50 13/10/2026` (24 giờ, giờ Việt Nam) |
| `fmtQty(2.5, 4.2, 'tấn')` | `2,5/4,2 tấn` |
| `fmtDue(card)` | `Hạn 23/10/2026 (gốc 20/10/2026, dừng 3 ngày)` (GD-14) |
| `fmtNumber(4.2)` | `4,2` |

Dùng `Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })`.

## 6. Quy tắc vẽ màn hình

Mỗi màn hình làm theo thứ tự: đọc mục của màn hình trong đặc tả giao diện (mục 5, 11, 12 và đặc tả gọn 8.1 nếu có) và Section tương ứng trong Figma → khai báo `SCREEN` → gọi truy vấn → vẽ bằng TP → nối nút với lệnh → vẽ trạng thái phụ (danh sách trống, mất kết nối, không còn quyền, hộp xác nhận, hộp từ chối) → tự kiểm theo bảng 8.3 của đặc tả giao diện.

Luật bắt buộc rút từ GD:

| Luật | Nội dung |
|---|---|
| GD-01 | Tổ trưởng: Tiếp nhận, Bắt đầu = nút chính, Xác nhận (2 chạm); Cập nhật tiến độ = nút chính, chọn bước, Lưu (3); Báo Thi công xong, Đã khắc phục = menu, chọn, Xác nhận (3) |
| GD-03 | Không chữ "nghiệm thu" cho kết quả trong hệ thống; không nút Từ chối; bốn mức xong viết đủ tên |
| GD-05 | Lý do bắt buộc nằm trong hộp xác nhận; trống thì không bấm được |
| GD-06 | Không nút Sửa, Xóa cho lần kiểm, kết quả tiêu chí, ảnh, tiến độ, nhật ký, báo cáo đã gửi, lịch sử |
| GD-07 | Mất kết nối: chỉ bốn loại thao tác dùng được, còn lại mờ kèm "Cần kết nối" |
| GD-08 | Chỉ vẽ nút do máy chủ trả; điều kiện theo Công việc thì nút khóa kèm lý do |
| GD-10 | Mọi con số trên tổng quan, báo cáo bấm được, mở danh sách Công việc tạo nên số đó |
| GD-11 | Chạm thông báo đi thẳng tới đối tượng (docs/05 mục 5) rồi đánh dấu đã đọc |
| GD-12 | Điền sẵn (tóm tắt báo cáo cấp tổ), chọn sẵn (cấp vướng mắc), ngày tự ghi |
| GD-14 | Hạn hiển thị theo `fmtDue` |

## 7. Ghi chú riêng từng màn hình

Trên MH-C03, có thẻ **Tất cả** và **Chưa đọc**; khi tham gia từ ít nhất hai dự án, người dùng có thể lọc dự án, mặc định là **Mọi dự án**. Bộ lọc áp dụng cho danh sách, số chưa đọc và lệnh đánh dấu tất cả. Danh sách sắp xếp mới nhất trước, nhóm theo **Hôm nay**, **Hôm qua**, **Tuần này**, **Tuần trước**, **Tháng này**, **Tháng trước**, **Trước đó**; đầu trang có nút số trang để chuyển trực tiếp. Trong hôm nay hiện phút/giờ tương đối, thông báo từ ngày trước hiện ngày giờ đầy đủ, cũng xem được khi rê chuột trên Web hoặc nhấn giữ trên Mobile. Web hiện dấu kiểm **Đánh dấu đã đọc** khi rê chuột lên từng thông báo chưa đọc. Mobile vuốt thông báo sang trái để hiện nút **Đã đọc**; nhấn giữ xem thời gian và lựa chọn đánh dấu đã đọc. Hai thao tác riêng không mở đối tượng. Chạm nội dung vẫn đánh dấu đã đọc rồi mở đối tượng; nếu đối tượng không còn xem được, hiển thị **Bạn không còn quyền xem mục này**. Đánh dấu riêng hoặc tất cả làm mới bộ đếm chuông toàn dự án và danh sách trên các phiên của cùng tài khoản. Việc đọc không ảnh hưởng nhắc hạn hay cấp vướng mắc.

| Màn hình | Ghi chú |
|---|---|
| MH-C01 | Dùng chung trên Web, Android và iOS. Lần đầu mở biểu mẫu tên đăng nhập và mật khẩu, mặc định bỏ chọn Ghi nhớ đăng nhập. Nếu thiết bị có tài khoản đã ghi nhớ, ưu tiên danh sách. Chạm Tiếp tục để kiểm tra phiên của đúng tài khoản qua `ME`. Nếu chỉ còn tên, phiên đã kết thúc hoặc hết hạn, chỉ nhập lại mật khẩu. Lỗi kết nối giữ phiên để người dùng chọn lại. Dùng tài khoản khác mở biểu mẫu trống. Ghi nhớ đăng nhập lưu phiên và tên trên thiết bị. Mỗi thẻ Web giữ tài khoản đang dùng qua lần tải lại. Phiên Web hết hạn sau 8 giờ không hoạt động. Khi bỏ chọn, Web giữ phiên trong thẻ hiện tại, Android và iOS giữ phiên đến khi tiến trình ứng dụng kết thúc. Sai kênh báo ngay theo mẫu 4.3. `must_change_password` dẫn đến MH-C02 ở chế độ buộc đổi. |
| MH-C02 | `/account` mở dạng hộp thoại trên Web và Mobile. Danh sách tài khoản đã ghi nhớ nằm ngay ở phần thông tin tài khoản. Chọn một tài khoản để dùng phiên đã lưu còn hiệu lực, hoặc xác thực lại nếu chưa có phiên hay phiên đã hết hạn. Nút Thêm tài khoản chỉ mở biểu mẫu nhập tài khoản mới và ghi nhớ phiên khi đăng nhập thành công. Đăng xuất kết thúc phiên đang dùng. Nếu còn dữ liệu chờ gửi, ứng dụng yêu cầu xác nhận và giữ hàng chờ theo tài khoản. Biểu mẫu đổi mật khẩu mở qua nút Đổi mật khẩu và tự mở khi bắt buộc đổi mật khẩu tạm. |
| MH-W01 | Ba bộ lọc Hoạt động / Đã khóa / Tất cả có số lượng; tìm họ tên, số điện thoại hoặc email, lọc Quản trị viên và dự án được kết hợp trước phân trang. Lọc dự án gồm cả thành viên hiện tại và thành viên đã kết thúc; **Lịch sử dự án** hiện từng vai trò theo khoảng Từ – Đến. Nếu không có kết quả đang hoạt động nhưng có kết quả đã khóa, gợi ý mở nhóm Đã khóa. Mục Đã khóa chỉ xem và hiện mờ. Mật khẩu tạm hiện một lần trong hộp kết quả có nút sao chép; khóa tài khoản hiện việc đang giữ trước khi xác nhận; sửa số điện thoại xóa thông báo lỗi trùng cũ |
| MH-W05 | Quản trị viên mặc định xem lịch sử cấp công ty; chọn một dự án để xem các thay đổi gắn với dự án. Cột Người và chi tiết thay đổi hiển thị tài khoản cùng vai trò đã thực hiện thao tác. |
| MH-W02 | Ba bộ lọc Hoạt động / Ngừng hoạt động / Tất cả có số lượng; nghề, dự án và tìm kiếm kết hợp trước phân trang theo mã Tổ. Nếu không có kết quả đang hoạt động nhưng có kết quả ngừng hoạt động, gợi ý mở nhóm đó. Tổ ngừng hoạt động chỉ xem và hiện mờ; liên kết Xem hồ sơ mở trang chỉ xem. Thiếu Nghề hoặc Tổ trưởng khi tạo Tổ báo lỗi tiếng Việt ngay tại trường; mở xác nhận trạng thái Tổ xóa thông báo cũ. Quản trị viên có Danh mục nghề để thêm, sửa, xóa nghề chưa được dùng; mở danh mục từ đầu màn hình hoặc liên kết Thêm nghề dưới ô Nghề trong biểu mẫu Tạo Tổ. Thao tác từ biểu mẫu giữ các giá trị đã nhập, chọn nghề vừa thêm khi quay lại; tên trùng báo ngay dưới ô nhập; hộp xác nhận xóa ghi rõ tên nghề; nghề đang được dùng báo số Tổ và Loại công việc. Tên nghề được hiển thị theo khóa ngoại ở các nơi dùng nghề. |
| MH-W03 | Hồ sơ Tổ ngừng hoạt động chỉ xem. Danh sách thành viên có ba lựa chọn Đang hoạt động / Đã nghỉ / Tất cả, số lượng và ghi nhớ lựa chọn trên Web; lọc thời điểm kết hợp với danh sách. Thành viên đã nghỉ chỉ xem và hiện mờ; thành viên đang hoạt động mới có thao tác quản lý. |
| MH-W04 | Ba bộ lọc trạng thái dự án Đang chuẩn bị / thực hiện, Tạm dừng / đã kết thúc và Tất cả có số lượng; máy chủ lọc và phân trang theo mã dự án trước khi trả dữ liệu. |
| MH-W07 | Cây hai cấp (dòng hạng mục thu gọn được, cột Trạng thái Đang dùng/Ngừng dùng); nút Xóa chỉ khi `canDelete` (GD-06), không thì Ngừng dùng; hộp Sửa khóa ô mã |
| MH-W10 | Bảy ngưỡng trong card hai cột; gồm số ngày không cập nhật tiến độ trước khi đánh dấu Lâu chưa cập nhật; mọi giá trị phải là số nguyên dương; dự án Đã kết thúc chỉ xem, không lưu được |
| MH-W12 | Nút theo trạng thái phiên bản: Nháp – Lưu, Gửi đề xuất, Xóa (QC); Chờ ban hành – Ban hành, Trả về (QLDA); Hiệu lực – Soạn phiên bản mới (QC); Hết hiệu lực – chỉ xem; bản Nháp hiện lý do trả về gần nhất. Lịch sử nằm trong từng Loại công việc, có bộ lọc Cần xử lý (Nháp, Chờ ban hành, Hiệu lực), Đã xử lý (Hết hiệu lực) và Tất cả, kèm số lượng và ghi nhớ lựa chọn trên Web; phiên bản mới nhất đứng trước. Mỗi dòng hiện số Công việc đang dùng, người soạn, người ban hành và ngày ban hành; phiên bản Hết hiệu lực hiện ngày hết hiệu lực, checklist, mốc và tiêu chí ở chế độ chỉ xem. |
| MH-W17, MH-M18 | Ba bộ lọc Cần xử lý / Đã xử lý / Tất cả có số lượng. Yêu cầu Chờ xét cũ nhất đứng đầu; Đã xét và Đã rút mới nhất đứng đầu; chi tiết đã xử lý chỉ xem quyết định, người xét, phản hồi hoặc lý do rút và thời điểm. Web ghi nhớ lựa chọn; Mobile đặt lại Cần xử lý khi mở màn hình. |
| MH-W20, MH-M13 | Ba bộ lọc Cần xử lý / Đã xử lý / Tất cả có số lượng, kết hợp khu vực, mốc và loại yêu cầu. Cần kiểm: mốc trước thi công, chờ lâu nhất; Tạm rời xếp cuối. Đã kiểm / Đã rút: mới nhất trước; chọn Đã kiểm mở đúng lần kiểm. Web ghi nhớ lựa chọn; Mobile đặt lại Cần xử lý khi mở màn hình. |
| MH-W13, MH-M17 | Lọc hạng mục → khu vực (khu vực lọc theo hạng mục đã chọn), Loại công việc, trạng thái, Tổ, cảnh báo (`warning`: Sắp đến hạn, Quá hạn, Chậm, Có vướng mắc chặn, Cần chú ý), lý do (`reason`), từ ngày – đến ngày, tìm; MH-M17 gộp hạng mục, khu vực vào một ô; mặc định khu vực phụ trách cho Điều phối viên. Hai màn hình dùng chung `v_task_health` và cách ghép lý do của MH-W21/MH-M16; hiển thị thanh tiến độ 6 px, phần trăm thực tế/kế hoạch, khối lượng, nhãn tiến độ và lý do chính; lọc lý do trước phân trang; mặc định xếp Quá hạn, Chậm, Sắp đến hạn, Kịp. MH-W13 hiển thị trạng thái việc tiền nhiệm, đánh dấu việc đã hủy cần khai báo lại và mở MH-W14 từ `allowedActions` |
| MH-W14 | Không có ô mã (GD-15); chọn Hạng mục trước, danh sách khu vực chỉ khu vực đang dùng của hạng mục đó và thuộc phạm vi phụ trách (hạng mục không lưu vào `task`, chỉ để lọc); Loại công việc chỉ loại đang dùng có danh mục Hiệu lực; khối lượng dự kiến tùy chọn, dùng dấu phẩy và tối đa hai chữ số thập phân; đơn vị chọn từ danh sách cố định và phải cùng có/cùng trống với khối lượng; lỗi vòng chờ nhau hiện TP-05. Chế độ `mode=predecessors` chỉ sửa việc tiền nhiệm khi Công việc chưa Đang thực hiện |
| MH-W18, MH-M19 | Ba bộ lọc Cần xử lý / Đã xử lý / Tất cả có số lượng; Chờ duyệt cũ nhất lên trước, mục đã xử lý mới nhất lên trước. Quản lý dự án xem toàn dự án và là vai trò duy nhất có nút Duyệt, Không duyệt; Điều phối viên chỉ xem khu vực phụ trách; Tổ trưởng chỉ xem ngoại lệ của Tổ mình. Chi tiết có lý do, rủi ro, biện pháp, người duyệt, thời điểm và ý kiến; mục đã xử lý chỉ xem và luôn có nút Mở Công việc. Web ghi nhớ lựa chọn; Mobile đặt lại Cần xử lý khi mở màn hình. |
| MH-W19, MH-M10 | Hai bộ lọc trạng thái và người liên quan nằm chung trong một thanh ngang có thể cuộn; Cần xử lý / Đã xử lý / Tất cả có số lượng và kết hợp độc lập với Tôi xử lý / Tôi ghi / Mọi người. Danh sách Cần xử lý ưu tiên việc chặn, quá hạn, rồi ghi nhận cũ; Đã xử lý xếp lần đóng mới nhất trước. Dòng có nội dung, Công việc, loại, cấp, chặn, người xử lý và trạng thái. Chi tiết có cách giải quyết, nguyên nhân ngoài Tổ, số lần chuyển cấp, thời gian theo từng trạng thái và lịch sử người thực hiện/lý do/thời điểm. Web ghi nhớ lựa chọn; Mobile đặt lại Cần xử lý khi mở màn hình. |
| MH-M12 | Ba bộ lọc Đang hoạt động / Đã nghỉ / Tất cả có số lượng; thành viên sắp theo vai trò và mã dòng. Mục Đã nghỉ chỉ xem, không có nút thao tác, và hiện mờ. Mobile đặt lại Đang hoạt động khi mở màn hình. |
| MH-W21 | Lọc Hạng mục → Khu vực và Cảnh báo (Sắp đến hạn, Quá hạn, Chậm, Có vướng mắc chặn, Cần chú ý); Điều phối viên mặc định trong các khu vực phụ trách, Quản lý dự án và QC xem toàn dự án. Bộ lọc Cảnh báo áp dụng cho số liệu Công việc, các thẻ liên quan và Excel. Sáu thẻ chỉ số, nhóm cần xử lý, danh sách Công việc chậm/sắp tới, ma trận tiến độ theo khu vực (cột hiện mã · tên Loại công việc, xếp theo ngày bắt đầu dự kiến sớm nhất), khối lượng và chất lượng lấy từ `OVERVIEW`; tiêu đề ma trận, cột Khu vực và tên Hạng mục giữ cố định khi cuộn; Khối lượng và Chất lượng cùng chiều cao; bảng Theo Tổ giãn hết thẻ. Điều phối viên có liên kết mở Theo dõi Công việc toàn dự án. QC dùng `INSPECTION_QUEUE` để hiện từng yêu cầu kiểm đang chờ, Công việc sắp gọi kiểm, mốc trước thi công sắp tới và các lần Không đạt gần đây; ẩn ma trận tiến độ, khối lượng và bảng theo Tổ. Mọi số, dòng Công việc và tệp Excel giữ bộ lọc đang chọn. |
| MH-M16 | Sáu chỉ số của `OVERVIEW`; giá trị null hiện "Chưa có"; mỗi số mở MH-W25/MH-M17 với bộ lọc tương ứng |
| MH-W22 | Hai khung: kỳ Tuần/Tháng (PPC theo Thi công xong đúng hạn, PPC từng tuần) và kỳ Ngày (hoạt động trong ngày); bộ lọc Kỳ chuyển giữa hai khung. Mục Báo cáo trên thanh bên vẫn được chọn khi chuyển giữa MH-W22, MH-W23 và MH-W24. |
| MH-W23 | Phiếu PDF nằm trên từng dòng lần Không đạt, không ở đầu trang; cột Do nguyên nhân ngoài Tổ tách khỏi số lần làm lại |
| MH-W25 | Hộp chi tiết lần kiểm mở từ dòng thời gian hoặc Các lần kiểm hiện đầy đủ ảnh và thông tin liên quan; nhiều ảnh có mũi tên trái/phải, bộ đếm và hỗ trợ vuốt ngang |
| MH-W15 | Tổ đúng nghề lên đầu, kèm tải (`CREW_LOAD`); không chặn Tổ khác nghề |
| MH-W16 | Thẻ: Thông tin, Tiến độ và nhật ký, Kiểm tra, Vướng mắc, Xem xét và ngoại lệ, Lịch sử; Thông tin có tóm tắt các lần kiểm và liệt kê mọi vướng mắc của Công việc, mới nhất trước, kèm loại, nội dung và trạng thái; tab Kiểm tra hiện mọi lần kiểm, mới nhất trước, gồm kết quả tiêu chí, kết luận, mô tả lỗi, ghi chú, ảnh và nút Xuất phiếu PDF; bấm ảnh hoặc mô tả lỗi mở ảnh lớn với thông tin tiêu chí, người chụp, ngày chụp, nút mũi tên chuyển ảnh và nút Đóng; sau Hủy hiện danh sách Công việc phụ thuộc; đổi kế hoạch chọn đơn vị từ danh sách cố định và khóa đơn vị sau cập nhật tiến độ; nút `Giao Tổ` từ `allowedActions` mở MH-W15 và chọn sẵn Công việc Chưa phân tổ |
| MH-M01 | Danh sách thẻ TP-03 theo trạng thái; nút theo `actions` của `MY_CREW_TASKS` |
| MH-M02 | Thông tin liệt kê mọi vướng mắc của Công việc, mới nhất trước, kèm loại, nội dung và trạng thái. Khối Kiểm tra hiện toàn bộ lần kiểm, mới nhất trước; mỗi dòng có số lần, loại kiểm, kết quả, mốc, QC, ngày và số ảnh; bấm số ảnh mở ảnh lớn với tiêu chí, mô tả lỗi, người chụp, ngày chụp, nút mũi tên chuyển ảnh và nút Đóng. Tab Vướng mắc hiện từng vướng mắc với trạng thái, cờ Chặn Công việc, loại, cấp, nội dung, người ghi và thời điểm ghi |
| MH-M03 | Sáu nhóm; mục bắt buộc Chưa đạt có lối Ghi vướng mắc gắn sẵn mục; nhóm Việc tiền nhiệm hiện trạng thái từng việc; tóm tắt ngoại lệ gần nhất và trạng thái trên từng điều kiện; khi đang chờ duyệt, Tổ trưởng có thể rút yêu cầu kèm lý do |
| MH-M05 | Bốn nút lớn 25%, 50%, 75%, Hoàn tất; khối lượng ẩn khi Công việc không có khối lượng dự kiến; khi hiện, dùng đơn vị cố định của Công việc và khối lượng dương tối đa hai chữ số thập phân; vượt cộng dồn yêu cầu xác nhận, một lần nhập lớn hơn dự kiến yêu cầu xác nhận lần hai; hiện ngay cộng dồn sau lưu; số người chỉ nhập khi có chữ ở "Hôm nay làm gì" |
| MH-M08 | Điền sẵn từ `CREW_REPORT_PREFILL`; Điều phối viên gửi thay phải nhập lý do |
| MH-M11 | Cấp chọn sẵn Điều phối; mở từ MH-M14 thì chọn sẵn Trong Tổ và gắn lần kiểm/mốc |
| MH-M14 | Ô mô tả lỗi chỉ hiện khi tiêu chí Không đạt (đổi sang Đạt thì xóa chữ); kết luận tự theo tiêu chí; Không đạt cần ít nhất một ảnh; kiểm lại hiện lần trước để đối chiếu; Lưu nháp trên máy |
| MH-M15 | Chỉ camera trong ứng dụng (`expo-camera`), không chọn ảnh từ thư viện; nén bằng `expo-image-manipulator` về cạnh dài 1600 px, JPEG chất lượng giảm dần đến ≤ 1 MB (NFR-04); ghi `takenAt` |
| MH-M20 | Hai phần: Chờ gửi; Không áp dụng được và lỗi (kèm lý do); không có nút xóa mục chờ gửi |

Ở MH-C01, ô **Ghi nhớ đăng nhập trên thiết bị này** nêu rõ phạm vi lưu. Mỗi dòng tài khoản có nút **Xóa** riêng. Hộp **Xóa trên thiết bị này?** hiện họ tên, số điện thoại và hai nút **Hủy**, **Xóa**. Người đang đăng nhập có thể chọn **Đăng xuất** trong **Tài khoản của tôi** để về danh sách này. Nếu máy chỉ còn lưu tên, có thể xóa cả khi ngoại tuyến. Nếu còn lưu phiên, ứng dụng dùng `AUTH_LOGOUT` để kết thúc đúng phiên đó trước khi gỡ tên và số điện thoại. Khi mất kết nối, người dùng có thể thử lại. Xóa bản lưu cuối cùng sẽ mở biểu mẫu đăng nhập trống.

Trong **Tài khoản của tôi** (MH-C02), phần thông tin cá nhân hiện họ tên, số điện thoại và chức danh lấy từ hồ sơ tài khoản.

## 8. Thông báo đẩy trên máy

Ứng dụng Mobile xin quyền thông báo ở lần mở đầu tiên, trước khi yêu cầu đăng nhập; từ chối quyền không ảnh hưởng thông báo trong ứng dụng. Sau đăng nhập, mỗi phiên Mobile đăng ký Expo push token bằng `AUTH_SET_PUSH_TOKEN`, không phụ thuộc lựa chọn ghi nhớ đăng nhập. Khi người dùng tắt quyền trong cài đặt điện thoại, ứng dụng xóa token khỏi phiên khi được mở lại. Đăng xuất và khóa tài khoản kết thúc phiên; đặt lại mật khẩu xóa token khỏi các phiên Mobile đang mở nhưng vẫn giữ phiên đăng nhập. Máy chủ chỉ đẩy sự kiện được đánh dấu `needs_push`; lỗi gửi không làm mất thông báo trong ứng dụng. Chạm thông báo đẩy: đọc `data.notificationId`, mở mục thông báo tương ứng rồi điều hướng tới đúng đối tượng, đổi dự án đang chọn nếu khác và gọi `NOTIFICATION_MARK_READ`.
