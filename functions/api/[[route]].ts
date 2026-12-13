import { Hono } from 'hono';
import { handle } from 'hono/cloudflare-pages';
import type { ApiBindings } from '../lib/env.ts';
import { extractRoutes } from '../routes/extract.ts';
import { lookupRoutes } from '../routes/lookup.ts';
import { searchRoutes } from '../routes/search.ts';

export type { ApiBindings as Bindings };

export const app = new Hono<{ Bindings: ApiBindings }>().basePath('/api');

app.get('/health', (c) => {
  return c.json({
    ok: true,
    app: 'SaltLens',
    dataAsOn: c.env.DATA_AS_ON_DATE,
  });
});

app.get('/config', (c) => {
  return c.json({
    ok: true,
    dataAsOn: c.env.DATA_AS_ON_DATE,
    turnstileSiteKey: c.env.TURNSTILE_SITE_KEY ?? '',
    localMode: c.env.ENVIRONMENT === 'local',
  });
});

app.route('/search', searchRoutes);
app.route('/extract', extractRoutes);
app.route('/lookup', lookupRoutes);

export const onRequest = handle(app);
