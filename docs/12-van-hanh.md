# 12. Cài đặt, chạy, triển khai

## 1. Yêu cầu máy

Node 22 LTS, pnpm 9+ (`corepack enable`), Docker Desktop (PostgreSQL), Android Studio hoặc điện thoại Android có Expo Go cho bản dev; tài khoản Expo (EAS) để dựng APK.

## 2. Thư viện (major cố định)

| Gói | Dùng ở | Major |
|---|---|---|
| `zod` | shared, api, app | 3.25.76 (khóa đúng bản) |
| `hono`, `@hono/node-server` | api | 4.x, 1.x |
| `kysely`, `pg`, `kysely-codegen` | api | 0.28.x, 8.x, 0.x |
| `bcryptjs` | api | 3.x |
| `node-cron` | api (Node.js local) | 3.x |
| `expo-server-sdk` | api | 3.x |
| `exceljs` | api | 4.x |
| `pdfkit` | api | 0.x mới nhất |
| `sharp` | api | 0.35.x (giải mã WebP sang PNG khi nhúng ảnh vào phiếu PDF; kèm libvips, không cần gói hệ thống) |
| `pino` | api (log) | 9.x |
| `vitest`, `tsx`, `typescript` | mọi gói | 3.x, 4.x, 5.x |
| Expo SDK và thư viện `expo-*` | app | bản ổn định mới nhất lúc khởi tạo, cài bằng `npx expo install` |
| `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers` | app | 5.x, 7.x, 3.x |

Không thêm thư viện ngoài bảng (thêm thì sửa `docs/00` trước).

## 3. Tệp gốc của monorepo

```yaml
# pnpm-workspace.yaml
packages: ['apps/*', 'packages/*']
```

```ini
# .npmrc  (Expo cần node_modules phẳng)
node-linker=hoisted
```

```json
// package.json (gốc)
{ "private": true, "packageManager": "pnpm@9",
  "scripts": {
    "db:reset": "bash db/reset.sh",
    "db:test": "bash db/test.sh",
    "db:types": "kysely-codegen --dialect postgres --default-schema vinacon --out-file apps/api/src/db/types.ts",
    "check": "pnpm -r typecheck && pnpm --filter @vinacon/shared check",
    "dev:api": "pnpm --filter @vinacon/api dev",
    "dev:app": "pnpm --filter @vinacon/app start",
    "test": "pnpm --filter @vinacon/api test" } }
```

```yaml
# docker-compose.yml (dev)
services:
  db:
    image: postgres:16
    environment: { POSTGRES_DB: vinacon, POSTGRES_USER: vinacon_owner, POSTGRES_PASSWORD: dev }
    ports: ['5432:5432']
    volumes: ['dbdata:/var/lib/postgresql/data', './db:/db:ro']
volumes: { dbdata: {} }
```

`db/reset.sh`: xóa và tạo lại CSDL kiểm thử, chạy lần lượt các migration trong `db/migrations/` (001 → 006), `seed.sql`, `comments.sql` bằng `psql -v ON_ERROR_STOP=1`, rồi tạo vai trò đăng nhập `vinacon_api` (docs/02 mục 7). `db/test.sh`: `cat db/test.sql db/test_002.sql | psql …` (một phiên) và báo số ĐẠT, KHÔNG ĐẠT. Không chạy `db:reset` trên production.

## 4. Biến môi trường (`.env.example`)

| Biến | Ví dụ | Ghi chú |
|---|---|---|
| `DATABASE_URL` | `postgres://vinacon_api:dev@localhost:5432/vinacon` | Vai trò `vinacon_api` |
| `PORT` | `3000` | |
| `WEB_ORIGIN` | `http://localhost:8081` | CORS; phải trùng origin của Web preview, ví dụ đổi sang `http://localhost:8093` khi chạy cổng 8093 |
| `STORAGE_DIR` | `./storage` | Thư mục ảnh kiểm lưu trên đĩa |
| `CLOUDINARY_URL` | `cloudinary://API_KEY:API_SECRET@CLOUD_NAME` | Tùy chọn, chỉ đặt ở backend. Khi có giá trị, ảnh kiểm tải mới được lưu trên Cloudinary |
| `RUN_JOBS` | `true` | Đúng một bản chạy bật |
| `EXPO_ACCESS_TOKEN` | — | Gửi thông báo đẩy (không bắt buộc ở dev) |
| `TZ` | `Asia/Ho_Chi_Minh` | Giờ tiến trình; CSDL vẫn tự tính giờ VN |
| `ALLOW_MISSING_HANDLERS` | `true` đến M10 | Cho khởi động khi còn lệnh chưa cài |
| `EXPO_PUBLIC_API_URL` | `http://192.168.1.10:3000/api/v1` | Tùy chọn ở `apps/app`; Expo Go tự lấy host của máy chạy Expo khi dev. Bản phát hành cần đặt URL HTTPS của API |

## 5. Chạy dev

Nếu máy đã cài PostgreSQL và đang dùng cổng 5432, chạy Docker ở cổng 5433. Trong PowerShell: `$env:POSTGRES_PORT='5433'` rồi `docker compose up -d db`. Trước khi chạy API trong cùng terminal, đặt `$env:DATABASE_URL='postgres://vinacon_api:dev@localhost:5433/vinacon'`. Dữ liệu trong volume Docker được giữ nguyên. Các lệnh dùng kết nối từ máy Windows cũng cần dùng cổng 5433; kết nối bên trong container vẫn dùng cổng 5432.

Lệnh `pnpm dev:api` tự đọc tệp `.env` ở gốc dự án bằng Node. Có thể lưu `POSTGRES_PORT=5433` và `DATABASE_URL=postgres://vinacon_api:dev@localhost:5433/vinacon` trong tệp này để Docker Compose và API dùng cùng CSDL qua các lần mở terminal. Nếu terminal đã đặt `DATABASE_URL`, biến đó được ưu tiên; xóa hoặc sửa giá trị cũ trước khi khởi động lại API. Tệp `.env` chỉ lưu cục bộ, không đưa vào Git.

```bash
pnpm i
docker compose up -d db
pnpm db:reset && pnpm db:test          # kiểm chứng lược đồ và quyền CSDL
pnpm db:types
pnpm dev:api                            # http://localhost:3000/api/v1/health
pnpm dev:app                            # w: Web; a: Android
```

`db/reset.sh`, `db/test.sh` cần lệnh `psql` trên máy. Không cài psql thì chạy trong container: `docker compose exec -e OWNER_URL=postgres://vinacon_owner:dev@localhost:5432/vinacon db bash -c 'cd /db && bash reset.sh'` (thư mục `db/` đã gắn vào `/db` của container).

Đăng nhập thử: `0900000003` / `Vinacon2026` (Điều phối viên), `0900000011` / `Vinacon2026` (Tổ trưởng, trên điện thoại).

## 6. Triển khai

- Production: Web trên Vercel, API trên Cloudflare Workers, PostgreSQL 16 trên Render. Hyperdrive kết nối Worker tới PostgreSQL; Cloudflare Cron Triggers chạy tác vụ định kỳ. Render chỉ lưu CSDL, không chạy API.
- Docker Compose vẫn dùng cho phát triển cục bộ và kiểm thử PostgreSQL.
- Ảnh kiểm production lưu trên Cloudinary; `storage/` chỉ dùng khi phát triển bằng Node.js.
- Android: `eas build -p android --profile preview` ra APK cài nội bộ (DP-03); iOS dựng khi có tài khoản Apple Developer.
- Expo Push trên Android cần `apps/app/google-services.json` của Firebase Android app `vn.vinacon.app` và khóa tài khoản dịch vụ FCM V1 được lưu trong EAS Credentials. Không lưu khóa tài khoản dịch vụ trong Git.

### Môi trường production (chuyển API sang Cloudflare, 27/11/2026)

- Web (Vercel): https://vinacon-web.vercel.app
- API Cloudflare Worker: https://vinacon-api.eszxcvfd.workers.dev; API v1 ở `/api/v1`, health check ở `/health`. Worker dùng binding Hyperdrive để nối tới PostgreSQL Render `vinacon_db`; `CLOUDINARY_URL` là secret của Worker; Cron Triggers đã bật mỗi phút và mỗi 5 phút.
- Render chỉ lưu PostgreSQL production. Không triển khai hoặc trỏ ứng dụng vào API Render cũ.
- Trên Cloudflare, tạo Kysely và `pg.Pool` riêng cho từng invocation HTTP/Cron; không tái sử dụng client/pool PostgreSQL toàn cục qua nhiều request. Hyperdrive quản lý pool kết nối upstream tới Render. Luồng SSE giữ pool đến khi stream đóng.
- Các truy vấn gọi view/hàm SQL có tham chiếu bảng không ghi schema phải đặt `SET LOCAL search_path TO vinacon` trong cùng transaction. Hyperdrive chạy transaction pooling và reset trạng thái phiên sau truy vấn, nên không dựa vào `SET` phiên hoặc `Pool` startup options.
- Web Vercel đã cập nhật `EXPO_PUBLIC_API_URL` ở Production/Preview và redeploy production thành công; Web hiện gọi Worker. Mã nguồn app và cấu hình EAS mặc định đã trỏ tới Worker cho bản build tiếp theo; APK đang cài sẽ tiếp tục dùng URL cũ cho đến lần build sau.
- Worker hiện gửi Expo Push không kèm `EXPO_ACCESS_TOKEN`. Nếu dự án cấp token riêng, đặt secret bằng Wrangler: `wrangler secret put EXPO_ACCESS_TOKEN --config apps/api/wrangler.jsonc`. Không lưu connection string hoặc secret trong Git.
- Worker chạy `PUSH_SENDER` mỗi phút và các tác vụ nhắc/chuyển cấp mỗi 5 phút bằng Cron Triggers. Không bật `node-cron` trong Worker.
- Triển khai API từ gốc repository bằng `wrangler deploy --config apps/api/wrangler.jsonc`; xem log bằng `wrangler tail vinacon-api --config apps/api/wrangler.jsonc --format pretty`. Sau deploy, `/health` phải trả `200`; `/api/v1/me` với token giả trả `401 UNAUTHENTICATED`; CORS cho phép `https://vinacon-web.vercel.app`.
- Web Vercel đặt `EXPO_PUBLIC_API_URL=https://vinacon-api.eszxcvfd.workers.dev/api/v1` cho Production và Preview. Mã nguồn ứng dụng và cấu hình EAS cũng dùng Worker; APK cũ chỉ đổi API khi được build lại.
- Workers Free giới hạn 10 ms CPU cho mỗi HTTP/Cron invocation và 100.000 HTTP request/ngày; Hyperdrive Free giới hạn 100.000 câu SQL/ngày. Theo dõi log Workers và mức sử dụng; tác vụ xuất PDF/Excel hoặc Cron có thể cần gói Workers trả phí nếu vượt CPU limit.
- Trước khi áp migration production, tạo backup PostgreSQL Render và xác minh có thể đọc danh sách nội dung backup; áp dụng migration tăng dần bằng quyền chủ sở hữu, không chạy `db:reset` trên production.
- Android: EAS project `@eszxcvfds-team/vinacon`, package `vn.vinacon.app`. Phiên bản trong mã nguồn là `1.0.19` (`versionCode` 20). Dựng APK bằng workflow GitHub Actions `Dựng APK Android và tạo GitHub Release`; thẻ release phải khớp phiên bản và chưa tồn tại.

### Bản riêng `wcaplok/vinacon-contruction-management`

- Web: project Vercel `vinacon-contruction-management`, địa chỉ `https://vinacon-contruction-management.vercel.app`. Cấu hình build ở `vercel.json` gốc: cài bằng pnpm, xuất Expo Web vào `apps/app/dist`.
- API: `https://vinacon-management-api.wcaplok-vinacon.workers.dev`; dùng `apps/api/wrangler.management.jsonc` khi deploy, không dùng binding Hyperdrive của bản gốc.
- PostgreSQL 16: Render `vinacon-management-db`, vùng Singapore. API dùng vai trò `vinacon_api`, không dùng chủ sở hữu. Khởi tạo từ migration, không nạp dữ liệu mẫu vào production. Bản sao lưu trước khởi tạo được lưu trong `backup/`, đã kiểm tra danh sách nội dung bằng `pg_restore --list`.
- PostgreSQL đang dùng gói Free có hạn 30 ngày; cần nâng cấp hoặc chuyển dữ liệu trước khi hết hạn nếu sử dụng lâu dài.
- Đặt `CLOUDINARY_URL` làm secret của Worker riêng; không đưa khóa vào Web, Git hoặc `EXPO_PUBLIC_*`.
- Web đặt `EXPO_PUBLIC_API_URL=https://vinacon-management-api.wcaplok-vinacon.workers.dev/api/v1` cho Production và Preview.
- Mobile chạy Expo dev: tạo `apps/app/.env.local` chứa cùng biến `EXPO_PUBLIC_API_URL`, rồi chạy `pnpm dev:mobile`. Điện thoại và máy tính cần cùng mạng khi dùng LAN. Khởi động lại Expo sau khi đổi biến môi trường. Cấu hình EAS và API mặc định của bản riêng cũng trỏ tới API này.
- Triển khai API: `npx wrangler deploy --config apps/api/wrangler.management.jsonc`; triển khai Web: `npx vercel --prod`. Kiểm tra `/health`, phản hồi 401 cho phiên giả và CORS cho Web riêng sau khi deploy.

### Lưu ảnh kiểm trên Cloudinary

1. Trong [Cloudinary Console](https://console.cloudinary.com/), chọn đúng Product Environment, mở **Settings → API Keys** và sao chép **API Environment Variable**. Chỉ dùng môi trường Cloudinary riêng dành cho kiểm thử khi chạy thử ngoài production.
2. Đặt `CLOUDINARY_URL` làm secret trong Cloudflare Worker production. Nếu Cloudinary sao chép cả dòng `CLOUDINARY_URL=cloudinary://…`, chỉ dùng phần giá trị bắt đầu bằng `cloudinary://`. Để chạy cục bộ, đặt dòng đầy đủ trong `.env` ở gốc kho mã. Khóa chỉ lưu phía máy chủ, tránh đưa vào Git hoặc biến `EXPO_PUBLIC_*`.
3. Triển khai Worker theo mục 6 rồi xem log bằng `wrangler tail vinacon-api --config apps/api/wrangler.jsonc --format pretty`. Log `[storage] Ảnh kiểm mới được lưu trên Cloudinary` xác nhận ảnh mới đã được lưu ở Cloudinary. Trên môi trường kiểm thử, QC ghi một kết quả có ảnh, khởi động lại Worker và xác nhận vẫn mở được ảnh cũng như xuất được phiếu PDF có ảnh. Trong Media Library, ảnh phải có Delivery Type là `authenticated`.

Ảnh mới dùng khóa `inspections/cloudinary/<clientUuid>.<đuôi>`. API đọc ảnh trên Cloudinary sau khi kiểm quyền. Ảnh cũ vẫn được đọc từ `STORAGE_DIR` khi tệp gốc còn ở đó. Nếu lần kiểm cũ chỉ còn bản ghi trong CSDL, khôi phục tệp từ bản sao lưu về đường dẫn cũ. Giữ `CLOUDINARY_URL` trên backend để tiếp tục đọc các ảnh đã lưu ở Cloudinary.

## 7. Sao lưu (NFR-11)

`scripts/backup.sh` chạy hằng ngày bằng cron của máy chủ: `pg_dump -Fc` CSDL và `tar` thư mục ảnh vào `backup/<yyyymmdd>/`; giữ 30 bản gần nhất. Khôi phục: `pg_restore` vào CSDL trống, giải nén ảnh vào `STORAGE_DIR`. Thử khôi phục mỗi mốc M11 (TC-64).

Khi dùng Cloudinary, sao lưu riêng ảnh trên dịch vụ này cùng thông tin gắn với ảnh. `scripts/backup.sh` chỉ sao lưu tệp trên đĩa máy chủ.

## 8. Nhật ký máy chủ

`pino` ghi JSON: mỗi yêu cầu một dòng (phương thức, đường dẫn, mã lệnh, người dùng, thời gian, mã lỗi). Không ghi mật khẩu, mã phiên, nội dung ảnh.
