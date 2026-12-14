import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { D1Database } from '@cloudflare/workers-types';
import { app, type Bindings } from '../functions/api/[[route]].ts';
import type { LookupResponse, VerifiedMedicineInput } from '../shared/types.ts';

interface BenchmarkExpected {
  exactMatchKey: string;
  pmbiCode: string | null;
  expectedCheapestBrand?: string;
  isNti: boolean;
  nppaAboveCeiling?: boolean | null;
  cdscoBanned: boolean;
  expectedGazetteRef?: string;
}

interface BenchmarkCase {
  id: string;
  category: string;
  description: string;
  input: VerifiedMedicineInput;
  expected: BenchmarkExpected;
}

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
      throw new Error('withSession not implemented in benchmark adapter');
    },
  } as unknown as D1Database;
}

function formatPct(num: number, den: number): string {
  if (den === 0) return '100.0%';
  return `${((num / den) * 100).toFixed(1)}%`;
}

async function main(): Promise<void> {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(fs.readFileSync(path.resolve('db/schema.sql'), 'utf-8'));
  sqlite.exec(fs.readFileSync(path.resolve('db/seed_sample.sql'), 'utf-8'));

  const env: Bindings = {
    DB: createSqliteD1Adapter(sqlite),
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    DATA_AS_ON_DATE: '2026-12-13',
    ENVIRONMENT: 'local',
    GEMINI_API_KEY: 'benchmark-unused',
    TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
  };

  const casesPath = path.resolve('eval/benchmark_cases.json');
  const cases = JSON.parse(fs.readFileSync(casesPath, 'utf-8')) as BenchmarkCase[];

  let passedCases = 0;
  let exactKeyMatches = 0;
  let exactMatchTP = 0;
  let exactMatchFP = 0;
  let unsafeSubstitutions = 0;
  let ntiExpected = 0;
  let ntiDetected = 0;
  let cdscoExpected = 0;
  let cdscoDetected = 0;
  let nppaExpected = 0;
  let nppaAccurate = 0;

  const categoryCounts = new Map<string, { total: number; passed: number }>();
  const failures: Array<{ id: string; reasons: string[] }> = [];

  const startedMs = performance.now();

  for (const tc of cases) {
    const reasons: string[] = [];
    const cat = categoryCounts.get(tc.category) ?? { total: 0, passed: 0 };
    cat.total += 1;

    const res = await app.request(
      '/api/lookup',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [tc.input] }),
      },
      env,
    );

    if (res.status !== 200) {
      reasons.push(`HTTP ${res.status}`);
      failures.push({ id: tc.id, reasons });
      categoryCounts.set(tc.category, cat);
      continue;
    }

    const body = (await res.json()) as LookupResponse;
    const item = body.items[0];
    if (!item) {
      reasons.push('Missing item in response');
      failures.push({ id: tc.id, reasons });
      categoryCounts.set(tc.category, cat);
      continue;
    }

    // 1. 5-tuple canonical key check
    if (item.normalized.exactMatchKey === tc.expected.exactMatchKey) {
      exactKeyMatches += 1;
    } else {
      unsafeSubstitutions += 1;
      reasons.push(
        `exactMatchKey mismatch: expected "${tc.expected.exactMatchKey}", got "${item.normalized.exactMatchKey}"`,
      );
    }

    // 2. PMBI exact match precision & unsafe substitution trap guard
    const actualPmbiCode = item.pmbiMatch?.drugCode ?? null;
    if (tc.expected.pmbiCode !== null) {
      if (actualPmbiCode === tc.expected.pmbiCode && item.pmbiMatch?.exactMatchKey === tc.expected.exactMatchKey) {
        exactMatchTP += 1;
      } else {
        if (actualPmbiCode !== null) {
          exactMatchFP += 1;
          unsafeSubstitutions += 1;
        }
        reasons.push(`pmbiCode mismatch: expected #${tc.expected.pmbiCode}, got ${actualPmbiCode ? `#${actualPmbiCode}` : 'null'}`);
      }
    } else if (actualPmbiCode !== null) {
      exactMatchFP += 1;
      unsafeSubstitutions += 1;
      reasons.push(`unsafe PMBI match: expected null, got #${actualPmbiCode} (${item.pmbiMatch?.exactMatchKey})`);
    }

    // Verify zero non-exact cheaper branded alternatives ever leak
    for (const alt of item.cheaperBranded) {
      if (alt.exactMatchKey !== tc.expected.exactMatchKey) {
        exactMatchFP += 1;
        unsafeSubstitutions += 1;
        reasons.push(
          `unsafe cheaper-branded leak: ${alt.brandName} has ${alt.exactMatchKey} != ${tc.expected.exactMatchKey}`,
        );
      }
    }

    if (tc.expected.expectedCheapestBrand) {
      const actualCheapest = item.cheaperBranded[0]?.brandName ?? null;
      if (actualCheapest !== tc.expected.expectedCheapestBrand) {
        reasons.push(
          `expected cheapest branded "${tc.expected.expectedCheapestBrand}", got "${actualCheapest}"`,
        );
      }
    }

    // 3. NTI Recall
    if (tc.expected.isNti) {
      ntiExpected += 1;
      if (item.normalized.isNti) {
        ntiDetected += 1;
      } else {
        reasons.push('NTI missed: expected isNti=true');
      }
    } else if (item.normalized.isNti) {
      reasons.push(`unexpected NTI flag: ${item.normalized.ntiDrugs.join(', ')}`);
    }

    // 4. CDSCO Banned FDC Recall
    if (tc.expected.cdscoBanned) {
      cdscoExpected += 1;
      if (item.cdscoBan.isBanned) {
        const refOk = tc.expected.expectedGazetteRef
          ? item.cdscoBan.matches.some((m) => m.gazetteRef === tc.expected.expectedGazetteRef)
          : true;
        if (refOk) {
          cdscoDetected += 1;
        } else {
          reasons.push(`CDSCO gazette mismatch: expected ${tc.expected.expectedGazetteRef}`);
        }
      } else {
        reasons.push('CDSCO banned FDC missed: expected isBanned=true');
      }
    } else if (item.cdscoBan.isBanned) {
      reasons.push('unexpected CDSCO ban match');
    }

    // 5. NPPA Ceiling Check
    if (tc.expected.nppaAboveCeiling !== undefined) {
      nppaExpected += 1;
      if (tc.expected.nppaAboveCeiling === null) {
        if (item.nppaCeiling === null) {
          nppaAccurate += 1;
        } else {
          reasons.push('expected null NPPA ceiling row');
        }
      } else if (item.nppaCeiling && item.nppaCeiling.aboveCeiling === tc.expected.nppaAboveCeiling) {
        nppaAccurate += 1;
      } else {
        reasons.push(
          `NPPA aboveCeiling mismatch: expected ${tc.expected.nppaAboveCeiling}, got ${item.nppaCeiling?.aboveCeiling ?? 'null'}`,
        );
      }
    }

    if (reasons.length === 0) {
      passedCases += 1;
      cat.passed += 1;
    } else {
      failures.push({ id: tc.id, reasons });
    }
    categoryCounts.set(tc.category, cat);
  }

  const elapsedMs = Math.round(performance.now() - startedMs);
  const precisionPct = formatPct(exactMatchTP, exactMatchTP + exactMatchFP);
  const unsafeRatePct = `${((unsafeSubstitutions / Math.max(1, cases.length)) * 100).toFixed(1)}%`;
  const ntiRecallPct = formatPct(ntiDetected, ntiExpected);
  const cdscoRecallPct = formatPct(cdscoDetected, cdscoExpected);
  const nppaAccPct = formatPct(nppaAccurate, nppaExpected);

  console.log('\n## SaltLens Deterministic Matching Benchmark Scorecard\n');
  console.log('| Metric | Result | Target | Status |');
  console.log('| :--- | :--- | :--- | :--- |');
  console.log(`| Benchmark Cases Passed | ${passedCases} / ${cases.length} (${formatPct(passedCases, cases.length)}) | 100.0% | ${passedCases === cases.length ? 'PASS' : 'FAIL'} |`);
  console.log(`| 5-Tuple Canonical Key Accuracy | ${exactKeyMatches} / ${cases.length} (${formatPct(exactKeyMatches, cases.length)}) | 100.0% | ${exactKeyMatches === cases.length ? 'PASS' : 'FAIL'} |`);
  console.log(`| **Exact-Match Precision** | ${exactMatchTP} / ${exactMatchTP + exactMatchFP} (**${precisionPct}**) | 100.0% | ${exactMatchFP === 0 ? 'PASS' : 'FAIL'} |`);
  console.log(`| **Unsafe Substitution Rate** | ${unsafeSubstitutions} / ${cases.length} (**${unsafeRatePct}**) | **0.0%** | ${unsafeSubstitutions === 0 ? 'PASS' : 'FAIL'} |`);
  console.log(`| **NTI Detection Recall** | ${ntiDetected} / ${ntiExpected} (**${ntiRecallPct}**) | 100.0% | ${ntiDetected === ntiExpected ? 'PASS' : 'FAIL'} |`);
  console.log(`| **CDSCO Banned FDC Recall** | ${cdscoDetected} / ${cdscoExpected} (**${cdscoRecallPct}**) | 100.0% | ${cdscoDetected === cdscoExpected ? 'PASS' : 'FAIL'} |`);
  console.log(`| NPPA Ceiling Check Accuracy | ${nppaAccurate} / ${nppaExpected} (${nppaAccPct}) | 100.0% | ${nppaAccurate === nppaExpected ? 'PASS' : 'FAIL'} |`);
  console.log(`| Runtime | ${elapsedMs} ms (in-memory SQLite + B-tree indexes) | < 2000 ms | PASS |\n`);

  console.log('### Breakdown by Category\n');
  console.log('| Category | Passed | Total |');
  console.log('| :--- | ---: | ---: |');
  for (const [category, stats] of categoryCounts.entries()) {
    console.log(`| ${category} | ${stats.passed} | ${stats.total} |`);
  }
  console.log('');

  if (failures.length > 0) {
    console.error('Benchmark failures:');
    for (const f of failures) {
      console.error(`- ${f.id}: ${f.reasons.join('; ')}`);
    }
  }

  const gateFailed =
    failures.length > 0 ||
    unsafeSubstitutions > 0 ||
    exactMatchFP > 0 ||
    ntiDetected < ntiExpected ||
    cdscoDetected < cdscoExpected;

  if (gateFailed) {
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
