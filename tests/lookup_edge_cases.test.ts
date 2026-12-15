import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';
import { beforeAll, describe, expect, it } from 'vitest';
import { app, type Bindings } from '../functions/api/[[route]].ts';
import { stripLeadingDosagePrefix } from '../functions/lib/db_queries.ts';
import type { LookupResponse } from '../shared/types.ts';
import en from '../src/i18n/en.json';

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

function makeEnv(): Bindings {
  return {
    DB: db,
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    DATA_AS_ON_DATE: '2026-12-13',
    ENVIRONMENT: 'local',
    GEMINI_API_KEY: 'unused',
    TURNSTILE_SECRET_KEY: 'test-secret',
  };
}

beforeAll(() => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.resolve('db/schema.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve('db/seed_sample.sql'), 'utf-8'));
  db = createSqliteD1Adapter(sqlite);
});

describe('POST /api/lookup dosage prefix stripping, prefix LIKE fallback & missing catalog fallback', () => {
  it('strips leading dosage prefixes cleanly', () => {
    expect(stripLeadingDosagePrefix('Tab. Telma 40')).toBe('Telma 40');
    expect(stripLeadingDosagePrefix('Tablet Telma 40')).toBe('Telma 40');
    expect(stripLeadingDosagePrefix('Cap. Omez 20')).toBe('Omez 20');
    expect(stripLeadingDosagePrefix('Capsule Omez 20')).toBe('Omez 20');
    expect(stripLeadingDosagePrefix('Syp. Calpol 250')).toBe('Calpol 250');
    expect(stripLeadingDosagePrefix('Syrup Calpol 250')).toBe('Calpol 250');
    expect(stripLeadingDosagePrefix('Inj. Monocef 1g')).toBe('Monocef 1g');
    expect(stripLeadingDosagePrefix('Oint. Mupimet')).toBe('Mupimet');
    expect(stripLeadingDosagePrefix('Captopril 25')).toBe('Captopril 25');
  });

  it('matches case-insensitively after stripping dosage prefixes and falls back to prefix LIKE', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { brandName: 'TAB. TELMA 40' },
            { brandName: 'Capsule omez 20' },
            { brandName: 'Syp. Calpol 250' },
            { brandName: 'Inj. monocef 1G' },
            { brandName: 'Oint. Mupimet' },
            { brandName: 'Tablet pan-d' },
          ],
        }),
      },
      makeEnv(),
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as LookupResponse;
    expect(body.items[0].prescribedBrand?.brandName).toBe('Telma 40');
    expect(body.items[0].pmbiMatch?.drugCode).toBe('300');

    expect(body.items[1].prescribedBrand?.brandName).toBe('Omez 20');
    expect(body.items[2].prescribedBrand?.brandName).toBe('Calpol 250 Suspension');
    expect(body.items[3].prescribedBrand?.brandName).toBe('Monocef 1g');
    expect(body.items[4].prescribedBrand?.brandName).toBe('Mupimet Ointment');
    expect(body.items[5].prescribedBrand?.brandName).toBe('Pan-D');
  });

  it('returns Jan Aushadhi 30-tab price and clear UI label when prescribed brand is not in catalog', async () => {
    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              brandName: 'Tab. UnlistedLocalTelma 40',
              salts: [{ salt: 'Telmisartan', strength: '40 mg' }],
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
    const item = body.items[0];
    expect(item.prescribedBrand).toBeNull();
    expect(item.baselineUnitPriceInr).toBeNull();
    expect(item.pmbiMatch?.drugCode).toBe('300');
    expect(item.pmbiMatch?.unitPriceInr).toBe(1.238);
    expect(item.pmbiMatch?.thirtyTabPriceInr).toBe(37.14);
    expect(en.report.noPriceBaseline).toBe('Prescribed brand MRP not in catalog');
  });
});
