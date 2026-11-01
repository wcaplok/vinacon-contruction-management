import { serve } from '@hono/node-server';
import { config } from './config';
import { createApp } from './app';
import { startScheduler } from './jobs/scheduler';
const app = createApp();
serve({ fetch: app.fetch, port: config.PORT, hostname: '0.0.0.0' });
if (config.RUN_JOBS)
    startScheduler();
export { createApp };
export default app;
