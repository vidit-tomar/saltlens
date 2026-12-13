import { Hono } from 'hono';
import { normalizeQueryPrefix, searchBrandsByPrefix } from '../lib/db_queries.ts';
import type { ApiBindings } from '../lib/env.ts';

export const searchRoutes = new Hono<{ Bindings: ApiBindings }>();

searchRoutes.get('/', async (c) => {
  const rawQuery = c.req.query('q') ?? '';
  const query = normalizeQueryPrefix(rawQuery);

  if (query.length < 2) {
    return c.json({ ok: false, error: 'Query parameter "q" must be at least 2 characters.' }, 400);
  }
  if (query.length > 80) {
    return c.json({ ok: false, error: 'Query parameter "q" must be 80 characters or fewer.' }, 400);
  }

  const results = await searchBrandsByPrefix(c.env.DB, query, 10);
  return c.json({ ok: true, query, results });
});
