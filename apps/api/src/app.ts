import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { config } from './config';
import { registerRoutes } from './http/register';

export function createApp(): Hono {
  const app = new Hono();

  app.use('/api/*', cors({
    origin: config.WEB_ORIGIN,
    allowHeaders: ['Authorization', 'Content-Type', 'X-Channel', 'X-App-Version'],
    exposeHeaders: ['Content-Disposition'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }));
  app.get('/health', (c) => c.json({ ok: true }));
  registerRoutes(app);
  return app;
}
