# 01. Kiến trúc

## 1. Thành phần

| Thành phần | Thư mục | Công nghệ | Việc |
|---|---|---|---|
| Ứng dụng | `apps/app` | Expo (React Native) + Expo Router + react-native-web | Một mã nguồn. Bản Web cho Quản trị viên, Quản lý dự án, Điều phối viên, QC. Bản Android/iOS cho Quản lý dự án, Điều phối viên, QC, Tổ trưởng. Hàng chờ gửi ngoại tuyến cho Tổ trưởng, QC |
| Máy chủ API | `apps/api` | Hono + Kysely + pg trên Cloudflare Workers (Node.js compatibility); Hyperdrive nối PostgreSQL Render | Đăng nhập, kiểm quyền, chạy lệnh trong giao dịch, truy vấn, thông báo, tác vụ định kỳ bằng Cron Triggers, ảnh, Excel, PDF. Worker tạo pool PostgreSQL theo từng invocation; Hyperdrive giữ pool kết nối tới Render |
| Hợp đồng dùng chung | `packages/shared` | TypeScript + zod | Mã trạng thái, nhãn tiếng Việt, bảng chuyển trạng thái, bảng nút 4.1, danh mục lệnh, truy vấn, sự kiện, màn hình, kiểu dữ liệu trả về |
| CSDL | `db/` | PostgreSQL 16 | Bảng, ràng buộc, trigger luật nghiệp vụ, nhật ký truy vết tự động |
| Tệp ảnh | `storage/` (trên máy chủ) | Thư mục đĩa | Ảnh kiểm, tên tệp là `file_key` |

Không có thành phần nào khác: không hàng đợi tin nhắn, không bộ nhớ đệm riêng, không dịch vụ vi mô.

## 2. Phân lớp máy chủ và hướng phụ thuộc

```
routes (HTTP) ──▶ middleware: auth → channel → parse input (zod) → authorize
                    │
                    ├──▶ commands/<MÃ>.ts ────────▶ db/withAction (một giao dịch, đặt app.*) ──▶ CSDL (trigger chặn luật)
                    │          └──▶ services/* (notify, issue-handler, task-actions, revoke…) dùng chung trx
                    └──▶ queries/<MÃ>.ts  ──▶ db (chỉ SELECT, lọc phạm vi)
Cloudflare Cron Triggers (1/5 phút) ──▶ jobs/* ──▶ services/* ──▶ db/withAction với actor = hệ thống
```

Luật phụ thuộc:

- `routes` không chứa SQL, không chứa luật nghiệp vụ. Mọi điểm cuối được sinh tự động từ `COMMANDS` và `QUERIES` (mục 5).
- `commands` chỉ gọi `services`, không gọi `commands` khác. Khi hai lệnh cần cùng một bước (ví dụ thu hồi trong `TASK_REVOKE` và `REVIEW_REQUEST_DECIDE`), bước đó nằm trong `services/`.
- `queries` không ghi dữ liệu.
- `services/notify.ts` là nơi duy nhất ghi bảng `notification`.
- Chỉ `db/withAction.ts` mở giao dịch ghi.

## 3. Luồng một lệnh

Ví dụ Tổ trưởng bấm Bắt đầu (FR-25):

1. App gọi `POST /api/v1/tasks/42/start` với `Authorization: Bearer <mã phiên>` và `X-Channel: MOBILE`.
2. `auth`: băm mã phiên, tìm `auth_session` còn hiệu lực (chưa `ended_at`; Web chưa quá `expires_at`), nạp tài khoản. Tài khoản `LOCKED` thì 401. Phiên Web: gia hạn `expires_at = now() + 8 giờ`, cập nhật `last_activity_at`.
3. `channel`: `X-Channel` phải bằng `auth_session.channel`.
4. `parse`: gộp tham số đường dẫn và thân JSON, kiểm bằng `COMMANDS.TASK_START.input`.
5. `authorize`: xét `COMMANDS.TASK_START.actors` (CREW_LEADER, MOBILE, scope CREW_OF_TASK) bằng `authz/scopes.ts`. Không đạt thì 403 `FORBIDDEN`.
6. `withAction(ctx, 'START', ...)`: `BEGIN` → `SELECT set_app_context(actor, 'CREW_LEADER', 'START', null, deviceTime, clientUuid)` → `UPDATE task SET status = 'IN_PROGRESS' WHERE id = 42` → trigger kiểm `start_blockers` và ghi `task_status_history`, `audit_log` → `notify(trx, 'TASK_STARTED', …)` → `COMMIT`.
7. Trigger báo `[FR-25] Chưa đủ điều kiện bắt đầu – …` thì `db/errors.ts` đổi thành 422 `BLOCKED`, kèm danh sách `start_blockers(42)` đọc lại trong một giao dịch chỉ đọc mới.
8. App nhận `{ ok: true, id: 42 }`, làm mới các truy vấn liên quan (TanStack Query `invalidateQueries(['task', 42])`, `['my-crew-tasks']`).

## 4. Cấu trúc thư mục

```
vinacon/
├─ AGENTS.md                     luật cho AI (đọc trước)
├─ CLAUDE.md                     trỏ về AGENTS.md
├─ package.json, pnpm-workspace.yaml, tsconfig.base.json, .env.example, docker-compose.yml
├─ docs/                         bộ thiết kế này
├─ db/
│  ├─ migrations/001_schema.sql  thiết kế CSDL gốc (không sửa)
│  ├─ migrations/002_truoc_lap_trinh.sql
│  ├─ seed.sql, comments.sql     dữ liệu mẫu, chú thích cột
│  ├─ test.sql, test_002.sql     kiểm chứng CSDL (76 tình huống)
│  └─ reset.sh                   tạo lại CSDL dev: 001 → 002 → seed → comments
├─ packages/shared/src/          hợp đồng dùng chung (đã có, đã kiểm)
├─ apps/api/
│  └─ src/
│     ├─ index.ts                khởi động Hono cho Node.js cục bộ, bật jobs
│     ├─ worker.ts               entry Cloudflare Workers, Hyperdrive và Cron Triggers
│     ├─ config.ts               đọc biến môi trường (zod)
│     ├─ http/
│     │  ├─ register.ts          sinh route từ COMMANDS, QUERIES (mục 5)
│     │  ├─ middleware.ts        auth, channel, lỗi
│     │  └─ uploads.ts           nhận ảnh multipart (PHOTO_UPLOAD)
│     ├─ db/
│     │  ├─ kysely.ts            kết nối, schema 'vinacon'
│     │  ├─ types.ts             sinh bằng kysely-codegen, không sửa tay
│     │  ├─ withAction.ts        mở giao dịch ghi, đặt app.*
│     │  └─ errors.ts            đổi lỗi PostgreSQL → ErrorBody
│     ├─ auth/                   password.ts (bcrypt), session.ts
│     ├─ authz/
│     │  ├─ context.ts           nạp vai trò hiệu lực của người dùng
│     │  ├─ scopes.ts            9 phạm vi của SCOPES
│     │  └─ authorize.ts
│     ├─ commands/<MÃ_LỆNH>.ts   92 tệp phẳng, một lệnh một tệp, tên tệp = mã
│     ├─ queries/<MÃ>.ts          44 tệp phẳng, tên tệp = mã
│     ├─ services/
│     │  ├─ notify.ts            tạo thông báo theo EVENTS
│     │  ├─ recipients.ts        quy nhóm người nhận ra tài khoản
│     │  ├─ issue-handler.ts     người xử lý theo cấp, chuyển quyền 3.6.2
│     │  ├─ task-actions.ts      tính allowedActions từ TASK_ACTION_RULES
│     │  ├─ task-ops.ts          bước dùng chung: thu hồi, đưa mốc vào hàng chờ, áp dụng lần kiểm…
│     │  ├─ offline.ts           idempotency theo clientUuid, quyết định APPLIED/HELD/NOT_APPLIED
│     │  ├─ files.ts             lưu, đọc ảnh
│     │  ├─ excel.ts, pdf.ts
│     │  └─ clock.ts             vnToday(), giờ Việt Nam
│     ├─ jobs/
│     │  ├─ scheduler.ts         node-cron cho Node.js cục bộ
│     │  ├─ worker-jobs.ts       chạy tác vụ theo Cron Triggers trên Cloudflare
│     │  ├─ reminders.ts         FR-19 (4), FR-20 (4), FR-33 (3), FR-37 (4)
│     │  ├─ escalate-issues.ts   FR-32
│     │  └─ push-sender.ts       gửi thông báo đẩy còn chờ
│     └─ test/                   vitest, mỗi tệp một nhóm TC
└─ apps/app/
   ├─ app/                       Expo Router; mỗi màn hình một tệp theo SCREENS[].route
   │  ├─ _layout.tsx             nạp phiên, chọn nhánh web/ hoặc m/ theo Platform.OS
   │  ├─ login.tsx, account.tsx, notifications.tsx
   │  ├─ web/…                   25 màn hình MH-W
   │  └─ m/…                     20 màn hình MH-M
   └─ src/
      ├─ api/                    client.ts (gọi theo COMMANDS, QUERIES), hooks.ts
      ├─ offline/                queue.ts, sync.ts, photos.ts
      ├─ ui/                     TP-01…TP-11, khung trang, theme.ts
      ├─ format.ts               định dạng ngày, số theo 3.3
      └─ session.ts
```

## 5. Sinh điểm cuối từ danh mục

`apps/api/src/http/register.ts` lặp qua `COMMANDS` và `QUERIES`, gắn route `'/api/v1' + path` với phương thức tương ứng, rồi nạp tệp xử lý theo mã. Thiếu tệp xử lý cho một mã là lỗi khi khởi động (không chạy được), nên không lệnh nào bị bỏ sót và không có điểm cuối ngoài danh mục.

```ts
// apps/api/src/http/register.ts (mẫu bắt buộc)
import { COMMANDS, QUERIES, type CommandCode, type QueryCode } from '@vinacon/shared';
import { commandHandlers } from '../commands';   // index.ts: export const commandHandlers = { TASK_START, ... } satisfies Record<CommandCode, CommandHandler<any>>
import { queryHandlers } from '../queries';

for (const code of Object.keys(COMMANDS) as CommandCode[]) {
  const def = COMMANDS[code];
  app.on(def.method, '/api/v1' + def.path, async (c) => {
    const ctx = c.get('ctx');                              // từ middleware auth (null khi PUBLIC)
    const input = def.input.parse({ ...(await readBody(c)), ...coerceParams(c.req.param()) });
    await authorize(ctx, def, input);                      // ném FORBIDDEN
    const result = await commandHandlers[code](ctx, input);
    return c.json(result);
  });
}
// QUERIES tương tự với app.get, def.params.parse({ ...c.req.query(), ...coerceParams(c.req.param()) })
```

Kiểu của tệp xử lý:

```ts
// apps/api/src/commands/types.ts
export type CommandHandler<C extends CommandCode> = (ctx: RequestCtx, input: CommandParsed<C>) => Promise<CommandResult>;
// apps/api/src/commands/TASK_START.ts
export const TASK_START: CommandHandler<'TASK_START'> = (ctx, input) =>
  withAction(ctx, 'START', async (trx) => {
    await trx.updateTable('task').set({ status: 'IN_PROGRESS' }).where('id', '=', input.taskId).execute();
    await notify(trx, 'TASK_STARTED', { taskId: input.taskId });
    return { ok: true, id: input.taskId };
  });
```

## 6. Quy ước mã

| Mục | Quy ước |
|---|---|
| Ngôn ngữ trong mã | Tên biến, hàm tiếng Anh; chú thích, thông điệp, nhãn tiếng Việt |
| Tên tệp | Lệnh, truy vấn: đúng mã (`TASK_START.ts`); còn lại kebab-case |
| Kiểu | `strict: true`, không dùng `any` (trừ khai báo bảng xử lý); kiểu CSDL lấy từ `db/types.ts` |
| Ngày, giờ | CSDL giữ `timestamptz`; API trả ISO 8601; ngày nghiệp vụ là ngày giờ Việt Nam (`vn_today()` trong SQL, `clock.vnToday()` trong mã) |
| Số tiền, khối lượng | `numeric` trả về dạng số (đổi chuỗi của pg sang number ở `kysely.ts`) |
| Chữ hiển thị | Lấy từ `@vinacon/shared/labels`; không gõ tên trạng thái, nút trong màn hình |
| Thư viện | Chỉ các thư viện ở `docs/00` mục 2 và `docs/12` mục 2; thêm thư viện phải sửa `docs/00` trước |
| Định dạng mã | Prettier (printWidth 120, singleQuote), ESLint mặc định của TypeScript |
| Commit | `<mã mốc hoặc FR>: <việc>`, ví dụ `M5 FR-25: lệnh TASK_START` |

## 7. Những gì không làm

- Không viết lại luật đã có trong trigger (chuyển trạng thái, điều kiện Bắt đầu, Đạt, Hoàn tất, bảng chỉ thêm). Máy chủ chỉ làm phần trigger không làm được: quyền theo vai trò, tìm người nhận, chọn người xử lý vướng mắc, chuỗi bước của một lệnh, thông báo.
- Không dùng `DELETE` ngoài các bảng đã cấp quyền ở `001_schema.sql` (Công việc chưa từng giao, việc tiền nhiệm, hạng mục, khu vực, Loại công việc, phiên bản Nháp và nội dung của nó).
- Không thêm cột, bảng, trạng thái. Cần thì viết migration mới `003_...sql` sau khi sửa tài liệu thiết kế và được duyệt.
- Không thêm màn hình, nút ngoài `SCREENS`, `TASK_ACTION_RULES`.
- Không có chức năng ngoài phạm vi: nghiệm thu với giám sát, vật tư, bản vẽ, chấm công, phân việc cho Công nhân, tài khoản Công nhân, Tổ trưởng chụp ảnh.
