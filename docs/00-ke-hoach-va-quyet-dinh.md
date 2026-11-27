# 00. Kế hoạch thiết kế và các quyết định công nghệ

Tài liệu này chốt công nghệ, kiến trúc và cách tổ chức bộ thiết kế. Mọi tài liệu khác trong `docs/` bám theo đây. Ai lập trình (người hoặc AI) không đổi các quyết định ở đây; cần đổi thì sửa tài liệu này trước, ghi lý do ở mục 5.

## 1. Căn cứ

| Nguồn | Dùng để | Ưu tiên khi lệch |
|---|---|---|
| Hồ sơ khảo sát, BRD (đã khóa) | Nghiệp vụ gốc | 1 |
| SRS (FR-01–FR-53, NFR-01–NFR-18, mục 3.6) | Chức năng, kênh, trạng thái, kiểm chứng TC | 2 |
| Thiết kế CSDL: `db/migrations/001_schema.sql`, `db/comments.sql` | Bảng, cột, ràng buộc, luật trong trigger | 3 |
| Đặc tả giao diện (GD-01–GD-15, TP-01–TP-11, bảng 4.1–4.4, 48 màn hình) và [tệp Figma VINACON](https://www.figma.com/design/W20DuAHo5zY5JnBM8alGt9/VINACON-%E2%80%93-Thi%E1%BA%BFt-k%E1%BA%BF-giao-di%E1%BB%87n--Copy---Copy-?node-id=0-1&p=f&t=qqNiPM1moqnbbTVb-0) | Màn hình, nút, chữ hiển thị | 4 |
| Bộ thiết kế hệ thống này | Công nghệ, kiến trúc, API, cách cài đặt | 5 |

Bộ thiết kế này không thêm nghiệp vụ. Chỗ tài liệu đã khóa chưa nói rõ được ghi "Cần xác thực khi khảo sát thực tế" và chọn phương án đơn giản nhất.

## 2. Quyết định công nghệ

| # | Hạng mục | Chọn | Lý do chính | Đã cân nhắc, không chọn |
|---|---|---|---|---|
| Q1 | Ngôn ngữ | TypeScript ở mọi nơi | Một ngôn ngữ cho Web, Mobile, máy chủ; kiểu dữ liệu dùng chung chặn lệch giữa các phần | Java/Spring, PHP: hai ngôn ngữ, hai bộ kiểu |
| Q2 | Ứng dụng Web + Android + iOS | **Một ứng dụng Expo (React Native) dùng Expo Router**, chạy Web qua react-native-web | Một mã nguồn cho cả ba nền tảng (đúng ý "dùng lại"); camera, lưu trên máy, thông báo đẩy có sẵn | React (Vite) cho Web + React Native riêng: hai mã giao diện, gấp đôi việc; Flutter: Dart, ít ví dụ cho AI |
| Q3 | Máy chủ | **Hono** trên Cloudflare Workers (Node.js compatibility); Node.js 22 khi phát triển và kiểm thử | Nhỏ, ít khái niệm, chạy với zod; dùng chung mã API; Worker có thể chạy Cron Triggers mà không cần tiến trình máy chủ liên tục | NestJS: nhiều tầng trừu tượng; Express: không có kiểu |
| Q4 | Cơ sở dữ liệu | **PostgreSQL 16**, giữ nguyên `001_schema.sql` | Thiết kế CSDL đã có và đã kiểm 54/55 tình huống; luật nghiệp vụ nằm trong trigger nên không lập trình lại được sai | MySQL: không có trigger hoãn, chỉ mục có điều kiện |
| Q5 | Truy cập CSDL | **Kysely** (query builder có kiểu), kiểu sinh từ CSDL bằng `kysely-codegen` | Không sở hữu lược đồ, không sinh migration, tôn trọng trigger; SQL đọc được | Prisma, Drizzle: muốn quản lý lược đồ, dễ "sửa" bảng ngoài thiết kế |
| Q6 | Kiểm tra dữ liệu vào | **zod 3.25** trong `packages/shared` | Một lược đồ cho cả biểu mẫu trên app và kiểm ở máy chủ | Viết tay hai nơi |
| Q7 | Hợp đồng API | Danh mục lệnh và truy vấn viết bằng mã trong `packages/shared/src/commands.ts`, `queries.ts` | App và máy chủ cùng nhập một danh mục; thêm điểm cuối ngoài danh mục là lỗi biên dịch | OpenAPI viết tay: dễ lệch với mã |
| Q8 | Phiên đăng nhập | Mã phiên ngẫu nhiên, gửi ở header `Authorization: Bearer`; lưu băm SHA-256 ở `auth_session` | Đúng bảng đã có; Web hết hạn 8 giờ không thao tác, Mobile giữ đến khi đăng xuất (NFR-12) | JWT: khó thu hồi ngay khi khóa tài khoản (NFR-14) |
| Q9 | Mật khẩu | bcrypt (thư viện `bcryptjs`) | Tương thích băm `crypt(..., gen_salt('bf'))` của `seed.sql` | argon2: cần biên dịch gốc |
| Q10 | Tác vụ định kỳ | Cloudflare Cron Triggers: gửi thông báo đẩy mỗi phút, nhắc và chuyển cấp mỗi 5 phút; `node-cron` chỉ dùng cho Node.js cục bộ | Worker chạy theo lịch kể cả khi không có HTTP request; đạt NFR-02 (≤ 15 phút), không cần GitHub Actions hoặc hàng đợi riêng | Redis + BullMQ: thêm hạ tầng |
| Q11 | Thông báo đẩy | Expo Push Service (`expo-server-sdk`) | Một API cho Android và iOS (DP-01) | FCM/APNs trực tiếp: hai cấu hình |
| Q12 | Lưu ảnh kiểm | Thư mục `storage/` cho Node.js có đĩa; API production trên Cloudflare Workers dùng Cloudinary qua API REST với ảnh `authenticated`. `file_key` xác định nơi đọc ảnh | Worker không có ổ đĩa bền; ảnh mới giữ trên Cloudinary, API vẫn kiểm quyền trước khi trả ảnh (FR-38, NFR-11) | Render Persistent Disk cho API production |
| Q13 | Xuất file | Excel: `exceljs`; PDF: `pdfkit`, nhúng phông Noto Sans hoặc serif đủ dấu tiếng Việt; Node.js dùng `sharp` chuyển ảnh WebP sang PNG | Worker nạp phông từ asset; JPEG/PNG nhúng trực tiếp. Nếu môi trường Worker không nạp được `sharp`, phiếu vẫn xuất và hiển thị thông báo cho ảnh WebP không nhúng được | Puppeteer: nặng; `jimp`: thuần JS, chậm hơn nhiều với ảnh 1 MB |
| Q14 | Giao diện app | Thành phần tự viết theo TP-01–TP-11 bằng `StyleSheet` của React Native, bảng màu ở `theme.ts` | Đúng đặc tả giao diện, không phụ thuộc thư viện UI | React Native Paper, NativeWind: kéo theo quy ước riêng, dễ lệch Figma |
| Q15 | Gọi API, bộ nhớ đệm | TanStack Query | Phổ biến, tự làm mới dữ liệu sau lệnh | Redux: nhiều mã khuôn |
| Q16 | Biểu mẫu | react-hook-form + zod resolver | Dùng lại lược đồ của Q6 | — |
| Q17 | Ngoại tuyến | Hàng chờ gửi lưu ở AsyncStorage, ảnh lưu bằng `expo-file-system`, theo dõi mạng bằng NetInfo | Đủ cho bốn loại thao tác của FR-53, giữ ≥ 7 ngày (NFR-10) | CSDL đồng bộ hai chiều (WatermelonDB…): quá sức cần |
| Q18 | Kiểm thử | Vitest gọi API thật trên CSDL thật (Docker); mỗi tệp kiểm mang mã TC của SRS | Kiểm đúng luật trong trigger | Mock CSDL: bỏ sót luật |
| Q19 | Quản lý mã nguồn | Monorepo pnpm: `apps/api`, `apps/app`, `packages/shared` | Một lệnh cài, chia sẻ kiểu | Nhiều repo: lệch phiên bản |
| Q20 | Chạy và triển khai | Web trên Vercel; API trên Cloudflare Workers, Cron Triggers và Hyperdrive; PostgreSQL 16 trên Render; Android phát hành APK bằng EAS Build | Vercel Function không giữ tiến trình `node-cron`; Workers chạy API và lịch định kỳ, Hyperdrive nối tới PostgreSQL hiện có | GitHub Actions worker: không cần; Kubernetes: quá mức cần thiết |

Phiên bản thư viện: Node 22 LTS, PostgreSQL 16, zod 3.25.x. Các thư viện còn lại dùng bản ổn định mới nhất của major ghi ở `docs/12-van-hanh.md` tại ngày khởi tạo; thư viện của Expo cài bằng `npx expo install` để khớp phiên bản SDK. Sau khi khởi tạo, `pnpm-lock.yaml` khóa mọi phiên bản; không nâng phiên bản giữa chừng.

## 3. Kiến trúc tóm tắt

```
 Expo app (một mã nguồn)                      API Worker (Hono, Node compatibility)      PostgreSQL 16 (Render)
 ┌──────────────────────────┐   HTTPS JSON    ┌─────────────────────────────┐   SQL      ┌─────────────────────────┐
 │ Web: QTV, QLDA, ĐPV, QC   │ ─────────────▶ │ auth → authorize → command  │ ─────────▶ │ 001_schema.sql: bảng,   │
 │ Mobile: QLDA, ĐPV, QC, TT │                │ (một giao dịch, đặt app.*)  │            │ trigger = luật nghiệp vụ│
 │ hàng chờ ngoại tuyến (TT,QC)│ ◀───────────  │ query (chỉ đọc, lọc phạm vi)│ ◀───────── │ audit_log tự ghi        │
 └──────────────────────────┘                 │ jobs 5 phút: nhắc, chuyển cấp│            └─────────────────────────┘
        ▲  thông báo đẩy                       │ push, Excel, PDF, ảnh        │
        └──────── Expo Push ◀──────────────────┘─────────────────────────────┘
                     packages/shared: mã trạng thái, nhãn tiếng Việt, ma trận nút, danh mục lệnh/truy vấn, lỗi, sự kiện
```

Năm nguyên tắc chặn lệch (chi tiết ở `docs/01-kien-truc.md`):

1. **CSDL giữ luật.** Chuyển trạng thái, điều kiện Bắt đầu, Hoàn tất, Đạt, bảng chỉ thêm, nhật ký truy vết đều đã nằm trong trigger. Máy chủ không viết lại các luật đó, không tắt trigger, không sửa bảng ngoài migration.
2. **Mọi thao tác ghi là một lệnh trong danh mục.** Mỗi lệnh có mã (ví dụ `TASK_START`), một tệp xử lý, chạy trong một giao dịch có đặt `app.actor_id`, `app.action`, `app.reason`…; không có điểm cuối ghi nào ngoài danh mục.
3. **Quyền kiểm ở một chỗ.** Danh mục lệnh khai vai trò, kênh, phạm vi; hàm `authorize` dùng chung xét theo vai trò hiệu lực trong dự án (FR-04).
4. **Nút do máy chủ tính.** Chi tiết Công việc trả về `allowedActions` (theo bảng 4.1, quyền và điều kiện); giao diện chỉ vẽ các nút đó, không tự suy luận.
5. **Chữ hiển thị lấy từ `labels.ts`.** Tên trạng thái, nút, giá trị chọn theo bảng 4.2, 4.4; không gõ chữ tiếng Việt cho các giá trị này trong màn hình.

## 4. Kế hoạch bộ thiết kế

| Tệp | Nội dung | Ai đọc khi nào |
|---|---|---|
| `AGENTS.md` | Luật làm việc cho AI và người: phải đọc gì, cấm gì, quy trình một nhiệm vụ | Trước mọi phiên |
| `docs/01-kien-truc.md` | Thành phần, luồng một yêu cầu, cấu trúc thư mục, quy ước mã | Trước khi viết mã |
| `docs/02-co-so-du-lieu.md` | Migration, biến phiên `app.*`, thứ tự thao tác trong từng lệnh, ánh xạ DATA ↔ bảng | Khi viết lệnh, truy vấn |
| `docs/03-phan-quyen.md` | Vai trò, phạm vi, kênh, RL-05, đăng nhập sai kênh | Khi viết `authorize`, menu |
| `docs/04-api.md` | Quy ước HTTP, lỗi, phân trang, idempotency; bảng lệnh và truy vấn | Khi viết điểm cuối, gọi API |
| `docs/05-trang-thai-va-nut.md` | Máy trạng thái Công việc, vướng mắc; cách tính `allowedActions` | Khi viết chi tiết Công việc |
| `docs/06-thong-bao-va-tac-vu-nen.md` | 25 sự kiện FR-51, người nhận, nội dung; tác vụ định kỳ | Khi viết thông báo, nhắc |
| `docs/07-ngoai-tuyen.md` | FR-53 phía app và máy chủ | Khi viết hàng chờ gửi |
| `docs/08-ung-dung.md` | Cấu trúc app, định tuyến theo mã màn hình, thành phần TP, màn hình → API | Khi viết giao diện |
| `docs/09-bao-cao-va-xuat-file.md` | FR-44–FR-50: công thức, nguồn dữ liệu, Excel, PDF | Khi viết báo cáo |
| `docs/10-kiem-thu.md` | Chiến lược kiểm thử, ánh xạ TC, dữ liệu thử | Khi viết kiểm thử |
| `docs/11-lo-trinh.md` | 12 mốc làm tuần tự, mỗi mốc có tiêu chí xong | Khi chia việc |
| `docs/12-van-hanh.md` | Biến môi trường, Docker Compose, sao lưu, phát hành APK | Khi cài đặt, demo |
| `docs/13-truy-vet.md` | FR → lệnh/truy vấn → màn hình → TC | Khi rà soát |
| `db/migrations/002_truoc_lap_trinh.sql` | Các sửa CSDL trước khi lập trình (mục 10.3 đặc tả giao diện, nhóm D đối chiếu) | Chạy sau `001` |
| `packages/shared/src/*.ts` | Mã hợp đồng dùng chung (đã biên dịch kiểm) | Nhập vào app và máy chủ |

## 5. Nhật ký thay đổi quyết định

| Ngày | Thay đổi | Lý do |
|---|---|---|
| 18/10/2026 | Bản đầu | — |
| 27/11/2026 | Chuyển API production sang Cloudflare Workers; giữ Web trên Vercel và PostgreSQL trên Render; thay `node-cron` production bằng Cron Triggers | Vercel Function không chạy tác vụ định kỳ; Render API đã dừng do hết hạn mức tháng; không dùng phút GitHub Actions |
