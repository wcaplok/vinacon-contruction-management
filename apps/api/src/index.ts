import { serve } from '@hono/node-server';
import { config, ensureStorage } from './config';
import { createApp } from './app';
import { startScheduler } from './jobs/scheduler';

// Kiểm thư mục ảnh trước khi mở cổng: cấu hình sai phải hiện ra lúc khởi động, không đợi tới lúc
// QC mở ảnh mới thấy "Không tải được ảnh kiểm tra".
await ensureStorage();

const app = createApp();

serve({ fetch: app.fetch, port: config.PORT, hostname: '0.0.0.0' });
if (config.RUN_JOBS) startScheduler();

export { createApp };
export default app;
