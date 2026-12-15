import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';
import { Type } from '@google/genai';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { generateContentMock, googleGenAiConstructorMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
  googleGenAiConstructorMock: vi.fn(),
}));

vi.mock('@google/genai', async () => {
  const actual = await vi.importActual<typeof import('@google/genai')>('@google/genai');
  return {
    ...actual,
    GoogleGenAI: class MockGoogleGenAI {
      models = {
        generateContent: generateContentMock,
      };
      constructor(opts: { apiKey: string }) {
        googleGenAiConstructorMock(opts);
      }
    },
  };
});

import { app, type Bindings } from '../functions/api/[[route]].ts';
import {
  extractPrescriptionWithGemini,
  sanitizeGeminiResponseSchema,
  stripDataUrlPrefix,
} from '../functions/lib/gemini.ts';
import { resetRateLimitStore } from '../functions/lib/ratelimit.ts';
import en from '../src/i18n/en.json';
import { formatExtractHttpError } from '../src/lib/extractError.ts';

function createSqliteD1Adapter(sqlite: DatabaseSync): D1Database {
  const makePrepared = (sql: string, boundArgs: unknown[] = []) => ({
    bind: (...args: unknown[]) => makePrepared(sql, args),
    all: async <T = Record<string, unknown>>() => {
      const rows = sqlite.prepare(sql).all(...(boundArgs as Array<string | number | bigint | null>));
      return { results: rows as T[], success: true, meta: {} };
    },
    first: async <T = Record<string, unknown>>(colName?: string) => {
      const row = sqlite.prepare(sql).get(...(boundArgs as Array<string | number | bigint | null>)) as
        | Record<string, unknown>
        | undefined;
      if (!row) return null;
      return (colName ? row[colName] : row) as T;
    },
    run: async () => {
      const info = sqlite.prepare(sql).run(...(boundArgs as Array<string | number | bigint | null>));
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
      throw new Error('withSession not implemented');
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
    GEMINI_API_KEY: 'valid-test-key',
    TURNSTILE_SECRET_KEY: 'test-secret',
    ...overrides,
  };
}

beforeAll(() => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.resolve('db/schema.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve('db/seed_sample.sql'), 'utf-8'));
  db = createSqliteD1Adapter(sqlite);
});

beforeEach(() => {
  resetRateLimitStore();
  generateContentMock.mockReset();
  googleGenAiConstructorMock.mockReset();
});

describe('Production OCR hardening for /api/extract & RedactCanvas', () => {
  it('sanitizes quoted GEMINI_API_KEY and returns clear 500 when empty or missing', async () => {
    for (const badKey of [undefined, '', '   ', '""', "''", '  "  "  ']) {
      const res = await app.request(
        '/api/extract',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.1' },
          body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
        },
        makeEnv({ GEMINI_API_KEY: badKey }),
      );
      expect(res.status).toBe(500);
      const body = (await res.json()) as { ok: boolean; code?: string; error: string };
      expect(body.ok).toBe(false);
      expect(body.code).toBe('KEY_NOT_CONFIGURED');
      expect(body.error.toLowerCase()).toContain('missing or empty');
    }

    generateContentMock.mockResolvedValue({ text: JSON.stringify({ items: [] }) });
    const quotedRes = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.2' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ GEMINI_API_KEY: '  "quoted-key-value"  ' }),
    );
    expect(quotedRes.status).toBe(200);
    expect(googleGenAiConstructorMock).toHaveBeenCalledWith({ apiKey: 'quoted-key-value' });
  });

  it('strips any data:image/...;base64, prefix before sending inlineData.data to Gemini', async () => {
    expect(stripDataUrlPrefix('data:image/heic;base64,  ZmFrZQ==\n')).toEqual({
      base64: 'ZmFrZQ==',
      detectedMimeType: undefined,
    });
    expect(stripDataUrlPrefix('data:image/png;charset=utf-8;base64,AAAA')).toEqual({
      base64: 'AAAA',
      detectedMimeType: 'image/png',
    });

    generateContentMock.mockResolvedValue({ text: JSON.stringify({ items: [] }) });
    await extractPrescriptionWithGemini({
      apiKey: 'test-key',
      imageBase64: 'data:image/webp;base64,UklGRg==',
      mimeType: 'image/webp',
    });
    expect(generateContentMock.mock.calls[0][0].contents[0].parts[1].inlineData).toEqual({
      mimeType: 'image/webp',
      data: 'UklGRg==',
    });
  });

  it('keeps Gemini responseSchema free of unsupported keywords and retries once on 404 with gemini-3.1-flash-lite', async () => {
    const cleaned = sanitizeGeminiResponseSchema({
      $schema: 'http://json-schema.org/draft-07/schema#',
      additionalProperties: false,
      type: Type.OBJECT,
      properties: {
        items: {
          type: Type.ARRAY,
          items: { type: Type.OBJECT, additionalProperties: false, properties: {} },
        },
      },
    } as unknown as Parameters<typeof sanitizeGeminiResponseSchema>[0]);
    const serialized = JSON.stringify(cleaned);
    expect(serialized).not.toContain('$schema');
    expect(serialized).not.toContain('additionalProperties');

    generateContentMock
      .mockRejectedValueOnce(new Error('[404 Not Found] models/gemini-custom-preview is not found'))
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
              conf: 0.95,
            },
          ],
        }),
      });

    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.3' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv({ GEMINI_MODEL: 'gemini-custom-preview' }),
    );
    expect(res.status).toBe(200);
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0][0].model).toBe('gemini-custom-preview');
    expect(generateContentMock.mock.calls[1][0].model).toBe('gemini-3.1-flash-lite');

    const sentSchemaStr = JSON.stringify(generateContentMock.mock.calls[0][0].config.responseSchema);
    expect(sentSchemaStr).not.toContain('$schema');
    expect(sentSchemaStr).not.toContain('additionalProperties');
    expect(generateContentMock.mock.calls[0][0].config.responseMimeType).toBe('application/json');
  });

  it('returns specific upstream error reasons and surfaces them clearly in UI error formatter', async () => {
    generateContentMock.mockRejectedValue(
      new Error(
        '{"error":{"code":400,"message":"API key not valid. Please pass a valid API key. AIzaSySecret12345","status":"INVALID_ARGUMENT"}}',
      ),
    );

    const authRes = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.4' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv(),
    );
    expect(authRes.status).toBe(503);
    const authBody = (await authRes.json()) as { code?: string; error: string };
    expect(authBody.code).toBe('KEY_INVALID');
    expect(authBody.error).toContain('API key not valid');
    expect(authBody.error).not.toContain('AIzaSySecret12345');

    const uiAuth = formatExtractHttpError({
      status: authRes.status,
      rawText: JSON.stringify(authBody),
      labels: en.redact,
    });
    expect(uiAuth.summary).toContain('API key not valid');
    expect(uiAuth.detail).toContain('HTTP 503 (KEY_INVALID)');

    const uiMissing = formatExtractHttpError({
      status: 500,
      rawText: JSON.stringify({
        ok: false,
        code: 'KEY_NOT_CONFIGURED',
        error: 'Server GEMINI_API_KEY is missing or empty.',
      }),
      labels: en.redact,
    });
    expect(uiMissing.summary).toContain('missing or empty');
    expect(uiMissing.detail).toContain('HTTP 500 (KEY_NOT_CONFIGURED)');

    const uiQuota = formatExtractHttpError({
      status: 429,
      rawText: JSON.stringify({
        ok: false,
        code: 'FREE_QUOTA_EXCEEDED',
        error: 'Free-tier AI scan quota reached (429): RESOURCE_EXHAUSTED.',
      }),
      labels: en.redact,
    });
    expect(uiQuota.summary).toBe(en.redact.errorQuota);
    expect(uiQuota.detail).toContain('RESOURCE_EXHAUSTED');
  });

  it('uses "unknown" instead of "" in Gemini enum arrays and maps "unknown"/null back to "" in /api/extract', async () => {
    generateContentMock.mockResolvedValue({
      text: JSON.stringify({
        items: [
          {
            brandName: 'Telma 40',
            saltText: 'Telmisartan',
            strength: '40 mg',
            releaseType: 'unknown',
            dosageForm: 'unknown',
            frequency: 'OD',
            durationDays: 30,
            legible: true,
            conf: 0.9,
          },
          {
            brandName: 'Glycomet 500',
            saltText: 'Metformin',
            strength: '500 mg',
            releaseType: null,
            dosageForm: null,
            frequency: 'BD',
            durationDays: null,
            legible: true,
            conf: 0.88,
          },
        ],
      }),
    });

    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.5' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(200);
    const schema = generateContentMock.mock.calls[0][0].config.responseSchema as {
      properties: {
        items: {
          items: {
            properties: {
              releaseType: { enum: string[] };
              dosageForm: { enum: string[] };
            };
          };
        };
      };
    };
    const releaseEnum = schema.properties.items.items.properties.releaseType.enum;
    const dosageEnum = schema.properties.items.items.properties.dosageForm.enum;

    expect(releaseEnum).not.toContain('');
    expect(releaseEnum).toContain('unknown');
    expect(dosageEnum).not.toContain('');
    expect(dosageEnum).toContain('unknown');

    const body = (await res.json()) as {
      ok: boolean;
      items: Array<{ releaseType: string; dosageForm: string }>;
    };
    expect(body.ok).toBe(true);
    expect(body.items).toHaveLength(2);
    expect(body.items[0].releaseType).toBe('');
    expect(body.items[0].dosageForm).toBe('');
    expect(body.items[1].releaseType).toBe('');
    expect(body.items[1].dosageForm).toBe('');
  });

  it('preserves the primary gemini-3.5-flash-lite error message if fallback also fails', async () => {
    generateContentMock
      .mockRejectedValueOnce(new Error('[404 Not Found] models/gemini-3.5-flash-lite primary 404 error'))
      .mockRejectedValueOnce(new Error('[429 Too Many Requests] fallback gemini-3.1-flash-lite error'));

    const res = await app.request(
      '/api/extract',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.6' },
        body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(502);
    expect(generateContentMock).toHaveBeenCalledTimes(2);
    expect(generateContentMock.mock.calls[0][0].model).toBe('gemini-3.5-flash-lite');
    expect(generateContentMock.mock.calls[1][0].model).toBe('gemini-3.1-flash-lite');

    const body = (await res.json()) as { ok: boolean; code?: string; error: string };
    expect(body.ok).toBe(false);
    expect(body.error).toContain('gemini-3.5-flash-lite');
    expect(body.error).toContain('primary 404 error');
    expect(body.error).not.toContain('fallback gemini-3.1-flash-lite error');
  });
});
