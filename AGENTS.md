# AGENTS.md – Luật làm việc cho AI và người lập trình

Hệ thống quản lý công việc thi công và kiểm soát chất lượng tại công trường cho VINACON: một ứng dụng Expo (Web, Android, iOS), một máy chủ Node (Hono, Kysely), một CSDL PostgreSQL 16. Mọi chữ hiển thị, chú thích, thông điệp bằng tiếng Việt; tên biến, hàm bằng tiếng Anh.

## 1. Đọc trước khi viết mã

1. `docs/00-ke-hoach-va-quyet-dinh.md` – công nghệ đã chốt, năm nguyên tắc chặn lệch.
2. `docs/01-kien-truc.md` – lớp, thư mục, luồng một lệnh, quy ước.
3. Tài liệu của phần đang làm (bảng "Muốn làm gì, xem đâu" ở mục 6).
4. Mã hợp đồng trong `packages/shared/src/` của các lệnh, truy vấn, màn hình liên quan.

## 2. Nguồn sự thật (khi lệch, nguồn đứng trước thắng)

   1. SRS (FR, NFR, bảng 3.6.1, 3.6.2) và Đặc tả giao diện (GD, TP, bảng 4.1–4.4, danh mục màn hình, [Figma thiết kế giao diện](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=0-1&p=f&t=qqNiPM1moqnbbTVb-0)) – người phụ trách cung cấp.
2. CSDL: `db/migrations/*.sql` – luật nằm trong trigger.
3. Hợp đồng: `packages/shared/src/*.ts` – mã trạng thái, nhãn, quyền, lệnh, truy vấn, màn hình, sự kiện.
4. `docs/*.md` – cách cài đặt.

## 3. Luật cứng – KHÔNG được làm

1. Không sửa `db/migrations/001_schema.sql`, `002_truoc_lap_trinh.sql`. Không thêm bảng, cột, trạng thái, giá trị chọn. Cần thì dừng lại và hỏi người phụ trách.
2. Không tắt, bỏ qua, viết lại trigger; không chuyển luật nghiệp vụ từ CSDL lên mã. Không dùng tài khoản chủ sở hữu CSDL trong máy chủ.
3. Không tạo điểm cuối HTTP ngoài `COMMANDS`, `QUERIES`. Không đổi đường dẫn, tên khóa đầu vào của danh mục.
4. Không sửa `packages/shared/` trừ khi nhiệm vụ nói rõ; sửa thì chạy `pnpm --filter @vinacon/shared check && pnpm --filter @vinacon/shared gen-docs` và cập nhật tài liệu liên quan.
5. Không ghi CSDL ngoài `withAction` (docs/02 mục 4). Không đổi `task.status` mà không đặt `app.action` đúng mã chuyển đổi.
6. Không UPDATE, DELETE các bảng chỉ thêm: `inspection`, `criterion_result`, `inspection_photo`, `daily_log`, `progress_update`, `task_status_history`, `audit_log`.
7. Không kiểm quyền rải rác trong lệnh; quyền theo `actors` qua `authorize`. Không tự quyết nút nào hiện ở giao diện; vẽ đúng `allowedActions`.
8. Không gõ tay tên trạng thái, tên nút, giá trị chọn; lấy từ `labels.ts`, `task-actions.ts`.
9. Không tạo màn hình ngoài `SCREENS` (48 màn hình), không thêm nút ngoài bảng 4.1 (`TASK_ACTION_RULES`).
10. Không ghi bảng `notification` ngoài `services/notify.ts`; không phát sự kiện không có trong `EVENTS`.
11. Không thêm thư viện ngoài `docs/00` mục 2 và `docs/12` mục 2.
12. Không làm chức năng ngoài phạm vi: nghiệm thu với tư vấn giám sát hoặc chủ đầu tư, thí nghiệm, kho vật tư, bản vẽ, chấm công, lương, dự toán, báo cáo tai nạn, phân việc cho từng Công nhân, tài khoản Công nhân, Tổ trưởng chụp ảnh, nút từ chối Công việc.
13. Không dùng `any` ngoài khai báo bảng xử lý; không tắt kiểm tra kiểu; không bỏ qua, xóa kiểm thử đang đỏ.
14. Không bịa nghiệp vụ. Chỗ tài liệu chưa nói rõ: chọn cách đơn giản nhất không trái tài liệu, ghi chú `// Cần xác thực khi khảo sát thực tế: <câu hỏi>` và báo trong phần kết thúc nhiệm vụ.
15. Không tạo dữ liệu mẫu, seed, fixture, mock hoặc dữ liệu demo vô nghĩa hay chỉ để lấp giao diện. Mọi dữ liệu được tạo phải phục vụ kịch bản nghiệp vụ hoặc TC cụ thể, có mục đích kiểm chứng hoặc minh họa rõ, và chỉ được lưu trong môi trường được chỉ định; không đưa dữ liệu kiểm thử vào môi trường thật.

## 4. Thuật ngữ trên giao diện, thông báo, báo cáo

| Dùng | Không dùng |
|---|---|
| Công việc, Tổ, Tổ trưởng, Điều phối viên, Quản lý dự án, QC, Quản trị viên | task, team, phần việc, việc con |
| Tiếp nhận; Yêu cầu xem xét | Nhận việc; Từ chối, Trả việc |
| Thi công xong, Đạt, Đã báo cáo cấp tổ, Hoàn tất (viết đủ tên) | Xong, Hoàn thành, nghiệm thu (cho kết quả trong hệ thống) |
| Ghi kết quả; Xác nhận Hoàn tất; Yêu cầu xem lại | Nghiệm thu, Duyệt, Từ chối |
| Duyệt, Không duyệt (ngoại lệ); Ban hành, Trả về (danh mục) | Chấp thuận, Từ chối, Phê duyệt |
| Ghi vướng mắc; vướng mắc | Báo sự cố, Báo lỗi |
| Thu hồi; Hủy Công việc; Xóa (chỉ Công việc chưa từng giao) | Hủy giao |
| Điểm dừng (nội bộ), mốc kiểm trước thi công | — |

Ngày `dd/mm/yyyy`, giờ 24 giờ theo giờ Việt Nam, số thập phân dấu phẩy (4,2 tấn), khối lượng cộng dồn trên dự kiến (2,5/4,2 tấn).

## 5. Quy trình một nhiệm vụ

1. Xác định mốc trong `docs/11-lo-trinh.md` và các mã liên quan (lệnh, truy vấn, màn hình, FR, TC).
2. Đọc định nghĩa trong `packages/shared`, công thức ghi ở `docs/02` mục 5, điều kiện nút ở `docs/05`, ghi chú màn hình ở `docs/08` mục 7.
3. Viết kiểm thử theo TC của SRS trước (`apps/api/src/test/tc-<nn>.test.ts`), chạy thấy đỏ.
4. Cài đặt đúng một tệp xử lý cho mỗi mã; bước dùng chung đặt ở `services/`.
5. Chạy trước khi báo xong:
   ```bash
   pnpm check            # kiểu + hợp đồng
   pnpm db:test          # 76/76 (khi đụng CSDL)
   pnpm test             # API
   ```
6. Báo cáo kết thúc: tệp đã sửa; kiểm thử đã chạy, kết quả; điểm "Cần xác thực" nếu có. Không báo xong khi còn kiểm thử đỏ.
7. Khi người dùng yêu cầu deploy/triển khai rõ ràng, xem đó là ủy quyền thực hiện trong lượt hiện tại và tiến hành theo `docs/12`; không dừng ở hướng dẫn lệnh hoặc hỏi xác nhận lại. Dùng đích, nhánh và môi trường người dùng nêu; phần nào chưa nêu thì suy ra từ cấu hình triển khai và tài liệu hiện hành. Chỉ hỏi phần thông tin thiết yếu không thể suy ra hoặc khi có lỗi/chặn triển khai. Trước khi deploy, kiểm tra trạng thái Git và giữ nguyên các thay đổi sẵn có; sau deploy, kiểm tra trạng thái triển khai và health check phù hợp.

### Quy trình Pull Request và deploy production

- Khi người dùng yêu cầu merge PR, liệt kê toàn bộ PR đang mở, kiểm tra diff, trạng thái merge/conflict và checks; merge tuần tự, xử lý conflict để giữ cả thay đổi hai phía, rồi xác nhận số PR còn mở. Không hiểu "deploy PR" là quyền merge mọi PR nếu người dùng chưa yêu cầu merge.
- Với repo này, Render tự deploy nhánh `main`; Vercel Free có thể chặn deployment nếu commit author không có quyền trong project. Khi Vercel báo đúng lỗi quyền tác giả sau khi PR đã được merge, không lặp lại redeploy cùng commit: người dùng yêu cầu tạo commit trigger rỗng trực tiếp trên `main` dưới danh tính GitHub `eszxcvfd` (`134096564+eszxcvfd@users.noreply.github.com`), không tạo nhánh phụ. Xác minh author trước khi push và kiểm tra Vercel `READY` cùng Render `live`. Push lên `main` sẽ kích hoạt cả hai dịch vụ.
- Giữ nguyên thay đổi local chưa commit. Nếu `main` local bẩn hoặc lạc nhánh, dùng worktree sạch từ `origin/main` để chuẩn bị commit; không reset, stash-pop mù hoặc ghi đè file người dùng.
- Trước migration production, tạo backup PostgreSQL Render và xác minh đọc được; tuyệt đối không chạy `db/reset.sh` trên production. Chỉ áp migration tăng dần, không xóa/tạo lại database.

## 6. Muốn làm gì, xem đâu

| Việc | Xem |
|---|---|
| Thêm, sửa một lệnh ghi | `commands.ts` → `docs/02` mục 5 → `docs/04` |
| Quyền, phạm vi, kênh, menu | `docs/03`, `commands.ts` (`SCOPES`), `screens.ts` (`WEB_MENU`, `MOBILE_TABS`) |
| Nút trên Công việc | `task-actions.ts`, `docs/05` |
| Trạng thái, chuyển đổi | `transitions.ts`, `db/migrations/*.sql` (`fn_task_status_before`), `docs/05` |
| Lỗi, câu từ chối | `errors.ts`, `docs/04` mục 3, `docs/05` mục 3 |
| Thông báo, nhắc, chuyển cấp tự động | `events.ts`, `docs/06` |
| Mất kết nối, gửi lại | `docs/07` |
| Màn hình, thành phần TP, định dạng | `screens.ts`, `docs/08`, Đặc tả giao diện, [Figma](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=0-1&p=f&t=qqNiPM1moqnbbTVb-0) |
| Báo cáo, PPC, Excel, PDF | `docs/09` |
| Kiểm thử, dữ liệu mẫu, kịch bản | `docs/10`, `db/seed.sql` |
| Thứ tự làm | `docs/11` |
| Cài đặt, chạy, triển khai | `docs/12` |
| FR nào ở đâu | `docs/13-truy-vet.md` |
