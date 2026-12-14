import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ExtractResponse,
  LookupResponse,
  SearchResponse,
} from '../shared/types.ts';

const generateContentMock = vi.fn();

vi.mock('@google/genai', async () => {
  const actual = await vi.importActual<typeof import('@google/genai')>('@google/genai');
  return {
    ...actual,
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: generateContentMock,
      };
    },
  };
});

import { app, type Bindings } from '../functions/api/[[route]].ts';
import { EXTRACTION_PROMPT, GEMINI_MODEL } from '../functions/lib/gemini.ts';
import { resetRateLimitStore } from '../functions/lib/ratelimit.ts';

function createSqliteD1Adapter(sqlite: DatabaseSync): D1Database {
  const makePrepared = (sql: string, boundArgs: unknown[] = []) => ({
    bind: (...args: unknown[]) => makePrepared(sql, args),
    all: async <T = Record<string, unknown>>() => {
      const stmt = sqlite.prepare(sql);
      const rows = stmt.all(...(boundArgs as Array<string | number | bigint | null | Uint8Array>));
      return { results: rows as T[], success: true, meta: {} };
    },
    first: async <T = Record<string, unknown>>(colName?: string) => {
      const stmt = sqlite.prepare(sql);
      const row = stmt.get(...(boundArgs as Array<string | number | bigint | null | Uint8Array>)) as
        | Record<string, unknown>
        | undefined;
      if (!row) return null;
      return (colName ? row[colName] : row) as T;
    },
    run: async () => {
      const stmt = sqlite.prepare(sql);
      const info = stmt.run(...(boundArgs as Array<string | number | bigint | null | Uint8Array>));
      return { success: true, meta: { changes: Number(info.changes) } };
    },
    raw: async () => [],
  });

  return {
    prepare: (sql: string) => makePrepared(sql),
    exec: async (sql: string) => {
      sqlite.exec(sql);
      return { count: 1, duration: 0 };
    },
    batch: async () => [],
    dump: async () => new ArrayBuffer(0),
    withSession: () => {
      throw new Error('withSession not implemented in test adapter');
    },
  } as unknown as D1Database;
}

let db: D1Database;

function makeEnv(overrides: Partial<Bindings> = {}): Bindings {
  return {
    DB: db,
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    DATA_AS_ON_DATE: '2026-12-13',
    ENVIRONMENT: 'local',
    GEMINI_API_KEY: 'test-gemini-key',
    TURNSTILE_SECRET_KEY: 'test-turnstile-secret',
    ...overrides,
  };
}

beforeAll(() => {
  const sqlite = new DatabaseSync(':memory:');
  const schemaSql = fs.readFileSync(path.resolve('db/schema.sql'), 'utf-8');
  const seedSql = fs.readFileSync(path.resolve('db/seed_sample.sql'), 'utf-8');
  sqlite.exec(schemaSql);
  sqlite.exec(seedSql);
  db = createSqliteD1Adapter(sqlite);
});

beforeEach(() => {
  resetRateLimitStore();
  generateContentMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('GET /api/health', () => {
  it('returns 200 OK with SaltLens status and dataAsOn date', async () => {
    const res = await app.request('/api/health', {}, makeEnv());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ok: true,
      app: 'SaltLens',
      dataAsOn: '2026-12-13',
    });
  });
});

describe('GET /api/search', () => {
  it('returns prefix matches using indexed scan', async () => {
    const res = await app.request('/api/search?q=telm', {}, makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as SearchResponse;
    expect(body.ok).toBe(true);
    expect(body.query).toBe('telm');
    expect(body.results.length).toBeGreaterThanOrEqual(4);
    expect(body.results.length).toBeLessThanOrEqual(10);
    expect(body.results.some((r) => r.brandName === 'Telma 40')).toBe(true);
    expect(body.results.some((r) => r.brandName === 'Telma 80')).toBe(true);
  });

  it('normalizes whitespace and casing in query', async () => {
    const res = await app.request('/api/search?q=%20%20GLYCOMET%20500%20', {}, makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as SearchResponse;
    expect(body.query).toBe('glycomet 500');
    expect(body.results.map((r) => r.brandName)).toContain('Glycomet 500');
    expect(body.results.map((r) => r.brandName)).toContain('Glycomet 500 SR');
  });

  it('rejects queries shorter than 2 characters with 400', async () => {
    const resShort = await app.request('/api/search?q=t', {}, makeEnv());
    expect(resShort.status).toBe(400);

    const resEmpty = await app.request('/api/search', {}, makeEnv());
    expect(resEmpty.status).toBe(400);
  });

  it('returns empty results for unknown prefix', async () => {
    const res = await app.request('/api/search?q=zzzzunknown', {}, makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as SearchResponse;
    expect(body.results).toEqual([]);
  });
});

describe('POST /api/lookup', () => {
  it('computes Jan Aushadhi exact match, NPPA ceiling flag, and frequency-based savings', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ brandName: 'Telma 40', frequency: '1-0-1' }],
        }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as LookupResponse;
    expect(body.ok).toBe(true);
    expect(body.items).toHaveLength(1);

    const item = body.items[0];
    expect(item.unitsPerMonth).toBe(60);
    expect(item.baselineUnitPriceInr).toBe(12.4);
    expect(item.pmbiMatch?.drugCode).toBe('300');
    expect(item.pmbiMatch?.unitPriceInr).toBe(1.238);
    expect(item.cheaperBranded.map((b) => b.brandName)).toContain('Telmikind 40');
    expect(item.cheaperBranded.map((b) => b.brandName)).not.toContain('Telma 40');
    expect(item.nppaCeiling?.aboveCeiling).toBe(true);
    expect(item.cdscoBan.isBanned).toBe(false);
    expect(item.normalized.isNti).toBe(false);
    expect(item.savings.referenceSource).toBe('jan_aushadhi');
    expect(item.savings.perUnitInr).toBe(11.16);
    expect(item.savings.monthlyInr).toBe(669.6);
    expect(item.savings.annualInr).toBe(8035.2);
  });

  it('strictly isolates IR vs SR and salt ester forms', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { brandName: 'Glycomet 500' },
            { brandName: 'Glycomet 500 SR' },
            { brandName: 'Metolar XR 50' },
            { brandName: 'Betaloc 50' },
          ],
        }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as LookupResponse;
    expect(body.items[0].pmbiMatch?.drugCode).toBe('145');
    expect(body.items[1].pmbiMatch?.drugCode).toBe('372');
    expect(body.items[2].pmbiMatch?.drugCode).toBe('290');
    expect(body.items[3].pmbiMatch).toBeNull();
  });

  it('falls back to cheaper branded alternatives when Jan Aushadhi exact match is absent', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [{ brandName: 'Jardiance 10' }],
        }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as LookupResponse;
    const item = body.items[0];
    expect(item.pmbiMatch).toBeNull();
    expect(item.cheaperBranded.length).toBeGreaterThanOrEqual(2);
    expect(item.cheaperBranded[0].brandName).toBe('Empaglyn 10');
    expect(item.savings.referenceSource).toBe('cheaper_branded');
    expect(item.savings.perUnitInr).toBe(38.5);
    expect(item.unitsPerMonth).toBe(30);
    expect(item.savings.monthlyInr).toBe(1155);
  });

  it('flags NTI safety lock, NPPA below-ceiling status, and CDSCO banned FDCs', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { brandName: 'Thyronorm 50mcg' },
            { brandName: 'Atorlip 10' },
            {
              rawText: 'Cetirizine 10 mg + Paracetamol 500 mg + Phenylephrine 10 mg Tablet',
              brandName: 'Cold Cocktail',
            },
          ],
        }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as LookupResponse;
    const [thyronorm, atorlip, banned] = body.items;

    expect(thyronorm.normalized.isNti).toBe(true);
    expect(thyronorm.normalized.ntiDrugs).toEqual(['levothyroxine']);
    expect(thyronorm.pmbiMatch?.drugCode).toBe('396');

    expect(atorlip.nppaCeiling).not.toBeNull();
    expect(atorlip.nppaCeiling?.aboveCeiling).toBe(false);

    expect(banned.cdscoBan.isBanned).toBe(true);
    expect(banned.cdscoBan.matches[0].gazetteRef).toBe('S.O. 3385(E)');

    expect(body.summary.ntiCount).toBe(1);
    expect(body.summary.bannedCount).toBe(1);
  });

  it('supports structured user-edited salt chips in reversed order', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              salts: [
                { salt: 'Amlodipine', strength: '5mg' },
                { salt: 'Telmisartan', strength: '40mg' },
              ],
              releaseType: 'IR',
              dosageForm: 'tablet',
            },
          ],
        }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as LookupResponse;
    expect(body.items[0].pmbiMatch?.drugCode).toBe('412');
  });

  it('rejects invalid empty lookup payload with 400', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [] }),
      },
      makeEnv(),
    );
    expect(res.status).toBe(400);
  });
});

describe('POST /api/extract', () => {
  it('rejects payloads larger than 1.5 MB with 413', async () => {
    const oversized = 'A'.repeat(1_600_000);
    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: oversized }),
      },
      makeEnv(),
    );
    expect(res.status).toBe(413);
  });

  it('rejects missing or invalid Turnstile token when ENVIRONMENT !== local', async () => {
    const resMissing = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'production' }),
    );
    expect(resMissing.status).toBe(403);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: false }), { status: 200 }),
      ),
    );
    const resInvalid = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==', turnstileToken: 'bad-token' }),
      },
      makeEnv({ ENVIRONMENT: 'production' }),
    );
    expect(resInvalid.status).toBe(403);
    expect(generateContentMock).not.toHaveBeenCalled();
  });

  it('calls gemini-3.5-flash-lite, validates with zod, flags low confidence, and attaches top 3 candidates', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true }), { status: 200 }),
      ),
    );

    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        items: [
          {
            brandName: 'Telma 40',
            saltText: 'Telmisartan',
            strength: '40 mg',
            releaseType: 'IR',
            dosageForm: 'tablet',
            frequency: 'OD',
            durationDays: 30,
            legible: true,
            conf: 0.94,
          },
          {
            brandName: 'Pantocid',
            saltText: 'Pantoprazole',
            strength: '40 mg',
            releaseType: 'DR',
            dosageForm: 'tablet',
            frequency: '1-0-0',
            durationDays: null,
            legible: false,
            conf: 0.85,
          },
        ],
      }),
    });

    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({
          imageBase64: 'data:image/jpeg;base64,ZmFrZQ==',
          turnstileToken: 'valid-token',
        }),
      },
      makeEnv({ ENVIRONMENT: 'production' }),
    );

    expect(res.status).toBe(200);
    expect(generateContentMock).toHaveBeenCalledTimes(1);
    const callArgs = generateContentMock.mock.calls[0][0];
    expect(callArgs.model).toBe(GEMINI_MODEL);
    expect(callArgs.model).toBe('gemini-3.5-flash-lite');
    expect(callArgs.config.responseMimeType).toBe('application/json');
    expect(callArgs.config.maxOutputTokens).toBe(2048);
    expect(callArgs.contents[0].parts[0].text).toBe(EXTRACTION_PROMPT);
    expect(callArgs.contents[0].parts[1].inlineData).toEqual({
      mimeType: 'image/jpeg',
      data: 'ZmFrZQ==',
    });

    const body = (await res.json()) as ExtractResponse;
    expect(body.ok).toBe(true);
    expect(body.items).toHaveLength(2);

    expect(body.items[0].needsManualCheck).toBe(false);
    expect(body.items[0].candidates.length).toBeGreaterThanOrEqual(1);
    expect(body.items[0].candidates.length).toBeLessThanOrEqual(3);
    expect(body.items[0].candidates[0].brandName).toBe('Telma 40');

    // Illegible item is clamped below 0.5 and marked for manual check.
    expect(body.items[1].legible).toBe(false);
    expect(body.items[1].conf).toBeLessThan(0.5);
    expect(body.items[1].needsManualCheck).toBe(true);
    expect(body.items[1].candidates.length).toBeLessThanOrEqual(3);
  });

  it('returns 502 when Gemini returns invalid JSON', async () => {
    generateContentMock.mockResolvedValue({ text: 'not valid json {' });
    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local' }),
    );
    expect(res.status).toBe(502);
  });

  it('enforces per-IP 8 scans/hour rate limit and rejects the 9th scan with 429', async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({ items: [] }),
    });

    for (let i = 0; i < 8; i++) {
      const res = await app.request(
        '/api/extract',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '198.51.100.42',
          },
          body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
        },
        makeEnv({ ENVIRONMENT: 'local' }),
      );
      expect(res.status).toBe(200);
    }

    const blocked = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.42',
        },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local' }),
    );
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);

    // Separate client IP has its own independent budget.
    const otherIp = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.99',
        },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local' }),
    );
    expect(otherIp.status).toBe(200);
  });

  it('falls back across free-tier models when primary model returns 429 quota error', async () => {
    generateContentMock
      .mockRejectedValueOnce(Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }))
      .mockResolvedValueOnce({
        text: JSON.stringify({
          items: [
            {
              brandName: 'Telma 40',
              saltText: 'Telmisartan',
              strength: '40 mg',
              releaseType: 'IR',
              dosageForm: 'tablet',
              frequency: 'OD',
              durationDays: 30,
              legible: true,
              conf: 0.91,
            },
          ],
        }),
      });

    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.11',
        },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local' }),
    );

    expect(res.status).toBe(200);
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(generateContentMock.mock.calls[1][0].model).toBe('gemini-2.5-flash-lite');
  });

  it('returns 429 FREE_QUOTA_EXCEEDED with Retry-After when all free-tier models hit 429', async () => {
    generateContentMock.mockRejectedValue(
      Object.assign(new Error('429 RESOURCE_EXHAUSTED'), { status: 429 }),
    );

    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.12',
        },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local' }),
    );

    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    const body = (await res.json()) as { ok: boolean; code?: string };
    expect(body.ok).toBe(false);
    expect(body.code).toBe('FREE_QUOTA_EXCEEDED');
  });

  it('respects GEMINI_MODEL env override and returns 503 KEY_NOT_CONFIGURED for placeholder key', async () => {
    generateContentMock.mockResolvedValue({ text: JSON.stringify({ items: [] }) });

    const resOverride = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.13',
        },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local', GEMINI_MODEL: 'gemini-2.5-flash' }),
    );
    expect(resOverride.status).toBe(200);
    expect(generateContentMock.mock.calls[0][0].model).toBe('gemini-2.5-flash');

    const resMissing = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.14',
        },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local', GEMINI_API_KEY: 'your-gemini-free-tier-api-key' }),
    );
    expect(resMissing.status).toBe(503);
    const bodyMissing = (await resMissing.json()) as { code?: string };
    expect(bodyMissing.code).toBe('KEY_NOT_CONFIGURED');
  });

  it('enforces global Free Tier RPM limit across distinct IPs', async () => {
    generateContentMock.mockResolvedValue({ text: JSON.stringify({ items: [] }) });

    for (let i = 0; i < 12; i++) {
      const res = await app.request(
        '/api/extract',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': `198.51.100.${100 + i}`,
          },
          body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
        },
        makeEnv({ ENVIRONMENT: 'local' }),
      );
      expect(res.status).toBe(200);
    }

    const blockedGlobal = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.250',
        },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ ENVIRONMENT: 'local' }),
    );
    expect(blockedGlobal.status).toBe(429);
    const body = (await blockedGlobal.json()) as { code?: string };
    expect(body.code).toBe('FREE_QUOTA_EXCEEDED');
  });
});
