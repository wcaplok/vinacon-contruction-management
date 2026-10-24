import { serve } from '@hono/node-server';
import { config } from './config';
import { createApp } from './app';

const app = createApp();

serve({ fetch: app.fetch, port: config.PORT, hostname: '0.0.0.0' });

export { createApp };
export default app;
