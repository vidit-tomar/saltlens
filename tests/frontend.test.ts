import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { LookupItemResult } from '../shared/types.ts';
import en from '../src/i18n/en.json';
import hi from '../src/i18n/hi.json';
import {
  buildGoogleMapsUrl,
  buildTelUrl,
  buildWhatsAppStockUrl,
  findNearestKendrasByCoords,
  findNearestKendrasByPin,
  haversineKm,
  resetGeoCache,
} from '../src/lib/geo.ts';
import { computeScaledDimensions } from '../src/lib/imagePrep.ts';
import {
  compute30DayPrice,
  formatCheaperMultiplier,
  formatInrAmount,
  SUPPLY_UNITS,
} from '../src/lib/pricing.ts';
import { formatCounterSlipWhatsAppText } from '../src/lib/slipExport.ts';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, full));
    } else {
      expect(typeof v, `Expected string at ${full}`).toBe('string');
      expect((v as string).trim().length, `Empty string at ${full}`).toBeGreaterThan(0);
      keys.push(full);
    }
  }
  return keys.sort();
}

function makeStaticKendraFetcher(): typeof fetch {
  return (async (input: Parameters<typeof fetch>[0]) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const relPath = urlStr.replace(/^\//, '');
    const fullPath = path.resolve('public', relPath);
    if (!fs.existsSync(fullPath)) {
      return new Response('Not Found', { status: 404 });
    }
    const content = fs.readFileSync(fullPath, 'utf-8');
    return new Response(content, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
}

describe('Phase 4 i18n parity', () => {
  it('en.json and hi.json have identical keys and non-empty strings', () => {
    const enKeys = collectKeys(en);
    const hiKeys = collectKeys(hi);
    expect(hiKeys).toEqual(enKeys);
  });
});

describe('imagePrep dimension scaling', () => {
  it('scales large landscape and portrait images down to <= 1024px', () => {
    expect(computeScaledDimensions(2400, 1800)).toEqual({ width: 1024, height: 768 });
    expect(computeScaledDimensions(1500, 3000)).toEqual({ width: 512, height: 1024 });
    expect(computeScaledDimensions(800, 600)).toEqual({ width: 800, height: 600 });
  });
});

describe('geo.ts local Haversine & PIN shard engine', () => {
  beforeEach(() => {
    resetGeoCache();
  });

  it('computes Haversine distance accurately between Delhi and Gurugram', () => {
    const dist = haversineKm(28.6256, 77.202, 28.4694, 77.0125);
    expect(dist).toBeGreaterThan(22);
    expect(dist).toBeLessThan(28);
  });

  it('loads Gurugram 12.json shard and returns 3 nearest Kendras', async () => {
    const res = await findNearestKendrasByPin('122001', 3, makeStaticKendraFetcher());
    expect(res.shardFound).toBe(true);
    expect(res.usedFallback).toBe(false);
    expect(res.kendras).toHaveLength(3);
    expect(res.kendras[0].pin).toBe('122001');
  });

  it('loads Bengaluru 56.json shard directly for PIN 560001', async () => {
    const res = await findNearestKendrasByPin('560001', 3, makeStaticKendraFetcher());
    expect(res.shardFound).toBe(true);
    expect(res.usedFallback).toBe(false);
    expect(res.kendras).toHaveLength(3);
    expect(res.kendras[0].pin.startsWith('56')).toBe(true);
  });

  it('falls back to nearest demo shard cleanly for unseeded PIN 682001', async () => {
    const res = await findNearestKendrasByPin('682001', 3, makeStaticKendraFetcher());
    expect(res.usedFallback).toBe(true);
    expect(res.kendras.length).toBeGreaterThan(0);
  });

  it('ignores text/html SPA fallback responses and still resolves nearest fallback Kendras', async () => {
    const staticFetcher = makeStaticKendraFetcher();
    const htmlFallbackFetcher = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.endsWith('/99.json')) {
        return new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      return staticFetcher(input, init);
    }) as typeof fetch;

    const res = await findNearestKendrasByPin('990001', 3, htmlFallbackFetcher);
    expect(res.usedFallback).toBe(true);
    expect(res.kendras.length).toBeGreaterThan(0);
  });

  it('finds 3 nearest Kendras from GPS coordinates without network backend', async () => {
    const res = await findNearestKendrasByCoords(28.634, 77.211, 3, makeStaticKendraFetcher());
    expect(res.shardFound).toBe(true);
    expect(res.kendras).toHaveLength(3);
    expect(res.kendras[0].pin).toBe('110001');
    expect(res.kendras[0].distanceKm).toBeLessThanOrEqual(res.kendras[1].distanceKm);
  });

  it('formats tel, WhatsApp stock check, and Google Maps URLs properly', () => {
    expect(buildTelUrl('9810000001')).toBe('tel:+919810000001');
    expect(buildTelUrl('18001808080')).toBe('tel:18001808080');

    const wa = buildWhatsAppStockUrl('9810000001', '300', 'Telmisartan 40 mg');
    expect(wa).toContain('https://wa.me/919810000001?text=');
    expect(decodeURIComponent(wa)).toContain(
      'PMBI Drug Code 300 (Telmisartan 40 mg) stock mein available hai?',
    );

    expect(buildGoogleMapsUrl(28.6256, 77.202)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=28.6256,77.202',
    );
  });
});

describe('slipExport.ts WhatsApp formatting', () => {
  it('includes PMBI drug code, INN, strength, release type, authenticity guide, and Rule 65 notice', () => {
    const sampleItem: LookupItemResult = {
      inputBrandName: 'Telma 40',
      prescribedBrand: null,
      normalized: {
        salts: [{ canonicalSalt: 'telmisartan', strength: '40mg' }],
        releaseType: 'IR',
        dosageForm: 'tablet',
        exactMatchKey: 'telmisartan:40mg|IR|tablet',
        saltSignature: 'telmisartan',
        isNti: false,
        ntiDrugs: [],
      },
      unitsPerMonth: 30,
      baselineUnitPriceInr: 12.4,
      pmbiMatch: {
        drugCode: '300',
        genericName: 'Telmisartan Tablets IP 40 mg',
        exactMatchKey: 'telmisartan:40mg|IR|tablet',
        salts: [{ canonicalSalt: 'telmisartan', strength: '40mg' }],
        releaseType: 'IR',
        dosageForm: 'tablet',
        packSize: 10,
        packUnit: 'tablets',
        mrpInr: 12.38,
        unitPriceInr: 1.238,
      },
      cheaperBranded: [],
      nppaCeiling: null,
      cdscoBan: { isBanned: false, matches: [] },
      savings: {
        perUnitInr: 11.16,
        monthlyInr: 334.8,
        annualInr: 4017.6,
        percentSaved: 90,
        referenceSource: 'jan_aushadhi',
      },
    };

    const textEn = formatCounterSlipWhatsAppText(
      [sampleItem],
      {
        kendra_code: 'PMBJK00737',
        name: 'Jan Aushadhi Kendra Sec 4-7',
        address: 'Gurugram',
        pin: '122001',
        lat: 28.4694,
        lng: 77.0125,
        phone: '18001808080',
        state: 'Haryana',
        distanceKm: 0.4,
      },
      en,
    );

    expect(textEn).toContain('#300');
    expect(textEn).toContain('telmisartan 40mg');
    expect(textEn).toContain('IR');
    expect(textEn).toContain('PMBJK00737');
    expect(textEn).toContain('1800-180-8080');
    expect(textEn).toContain('Rule 65');

    const textHi = formatCounterSlipWhatsAppText([sampleItem], null, hi);
    expect(textHi).toContain('#300');
    expect(textHi).toContain('1800-180-8080');
    expect(textHi).toContain('नियम 65');
  });
});

describe('pricing.ts 30-tab multiplier badges', () => {
  const labels = {
    cheaperSuffix: 'cheaper',
    similarPrice: 'Similar price',
  };

  it('computes 30-unit prices accurately', () => {
    expect(SUPPLY_UNITS).toBe(30);
    expect(compute30DayPrice(10)).toBe(300);
    expect(compute30DayPrice(1.238)).toBe(37.14);
    expect(formatInrAmount(500)).toBe('500');
  });

  it('formats Nx cheaper multipliers, drops .0, and handles <1.2x ratios cleanly', () => {
    expect(formatCheaperMultiplier(500, 100, labels)?.label).toBe('5x cheaper');
    expect(formatCheaperMultiplier(250, 100, labels)?.label).toBe('2.5x cheaper');
    expect(formatCheaperMultiplier(110, 100, labels)?.label).toBe('9% cheaper');
    expect(formatCheaperMultiplier(100, 100, labels)?.label).toBe('Similar price');
    expect(formatCheaperMultiplier(null, 100, labels)).toBeNull();
  });
});
