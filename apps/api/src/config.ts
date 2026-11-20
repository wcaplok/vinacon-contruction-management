import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().url().default('postgres://vinacon_api:dev@localhost:5432/vinacon'),
  PORT: z.coerce.number().int().positive().default(3000),
  WEB_ORIGIN: z.string().url().default('http://localhost:8081'),
  STORAGE_DIR: z.string().default('./storage'),
  CLOUDINARY_URL: z.string().trim().optional().transform((value, ctx) => {
    if (!value) return undefined;
    try {
      const url = new URL(value);
      if (url.protocol === 'cloudinary:' && /^[a-z0-9_-]+$/.test(url.hostname)
        && url.username && url.password && !url.port && (!url.pathname || url.pathname === '/')) {
        return {
          cloudName: url.hostname,
          apiKey: decodeURIComponent(url.username),
          apiSecret: decodeURIComponent(url.password),
        };
      }
    } catch {
      // Thông báo lỗi bên dưới không chứa giá trị cấu hình.
    }
    ctx.addIssue({ code: 'custom', message: 'CLOUDINARY_URL phải có dạng cloudinary://API_KEY:API_SECRET@CLOUD_NAME' });
    return z.NEVER;
  }),
  RUN_JOBS: z.string().default('true').transform((value) => value === 'true'),
  ALLOW_MISSING_HANDLERS: z.string().default('true').transform((value) => value === 'true'),
});

export const config = envSchema.parse(process.env);

/**
 * Kiểm tra thư mục ảnh ngay lúc khởi động (docs/12 mục 6).
 *
 * Ảnh kiểm chỉ nằm trên đĩa, bản ghi `inspection_photo` nằm trong CSDL. Hai bên lệch nhau là ảnh
 * hiện "Không tải được ảnh kiểm tra" mà không ai biết vì sao. Ba thứ được kiểm ở đây:
 *
 * 1. Thư mục tồn tại và ghi được — `PHOTO` gọi `realpath(STORAGE_DIR)`, thư mục không có là mọi
 *    ảnh trả 404 dù tệp vẫn còn.
 * 2. Đường dẫn tuyệt đối được in ra, để đối chiếu với ổ đĩa thật trên máy chủ.
 * 3. Đường dẫn tương đối bị cảnh báo: nó nằm trong thư mục triển khai, mà hệ tệp của service
 *    (Render, Vercel, container không gắn volume) bị xóa mỗi lần deploy — ảnh mất, CSDL vẫn giữ.
 */
export async function ensureStorage(): Promise<void> {
  if (config.CLOUDINARY_URL) {
    console.log('[storage] Ảnh kiểm mới được lưu trên Cloudinary');
    return;
  }
  const configured = config.STORAGE_DIR;
  const absolute = resolve(configured);
  if (!isAbsolute(configured)) {
    console.warn(
      `[storage] STORAGE_DIR="${configured}" là đường dẫn tương đối (${absolute}). `
      + 'Thư mục này nằm trong thư mục triển khai nên ảnh kiểm sẽ mất sau mỗi lần deploy hoặc khởi động lại. '
      + 'Trên máy chủ có ổ đĩa gắn ngoài, đặt STORAGE_DIR trỏ vào ổ đó, ví dụ /var/data/storage.',
    );
  }
  try {
    await mkdir(absolute, { recursive: true });
    const probe = resolve(absolute, '.storage-probe');
    await writeFile(probe, 'ok');
    const readBack = await readFile(probe, 'utf8');
    await rm(probe, { force: true });
    if (readBack !== 'ok') throw new Error('đọc lại tệp thử không khớp');
    console.log(`[storage] Thư mục ảnh kiểm: ${absolute}`);
  } catch (error) {
    console.error(
      `[storage] Không ghi được thư mục ảnh kiểm ${absolute}: ${(error as Error).message}. `
      + 'Ảnh chụp sẽ không lưu được; kiểm tra quyền ghi và ổ đĩa đã gắn.',
    );
  }
}
