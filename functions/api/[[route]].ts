import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';

type Bindings = {
  DB: D1Database;
  TURNSTILE_SITE_KEY: string;
  DATA_AS_ON_DATE: string;
  GEMINI_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
};

const app = new Hono<{ Bindings: Bindings }>().basePath('/api');

app.get('/health', (c) => {
  return c.json({
    ok: true,
    app: 'SaltLens',
    dataAsOn: c.env.DATA_AS_ON_DATE,
  });
});

export const onRequest = handle(app);
