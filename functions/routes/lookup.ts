import { Hono } from 'hono';
import { z } from 'zod';
import { normalizeMedicine, normalizeStructuredMedicine } from '../../shared/normalizer.ts';
import type {
  LookupItemResult,
  LookupResponse,
  LookupSavings,
  NormalizedMedicine,
} from '../../shared/types.ts';
import {
  findCheaperBranded,
  findExactBrand,
  findPmbiMatch,
} from '../lib/db_queries.ts';
import type { ApiBindings } from '../lib/env.ts';

const StructuredSaltSchema = z.object({
  salt: z.string().trim().min(1),
  strength: z.string().trim().default(''),
});

const VerifiedMedicineSchema = z
  .object({
    brandName: z.string().trim().optional(),
    rawText: z.string().trim().optional(),
    salts: z.array(StructuredSaltSchema).optional(),
    releaseType: z.string().nullable().optional(),
    dosageForm: z.string().nullable().optional(),
    frequency: z.string().trim().optional(),
    currentUnitPriceInr: z.number().positive().nullable().optional(),
    currentMrpInr: z.number().positive().nullable().optional(),
    packSize: z.number().positive().nullable().optional(),
  })
  .refine(
    (item) =>
      Boolean(item.salts && item.salts.length > 0) ||
      Boolean(item.rawText && item.rawText.length > 0) ||
      Boolean(item.brandName && item.brandName.length > 0),
    { message: 'Each item must specify salts, rawText, or brandName.' },
  );

const LookupRequestSchema = z.object({
  items: z.array(VerifiedMedicineSchema).min(1).max(30),
});

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Estimate monthly units from Indian Rx frequency notation; defaults to 30/month. */
export function estimateMonthlyUnits(frequency?: string): number {
  const norm = frequency?.trim().toLowerCase() ?? '';
  if (!norm) {
    return 30;
  }

  const dashMatch = /^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)(?:\s*-\s*(\d+(?:\.\d+)?))?$/.exec(
    norm,
  );
  if (dashMatch) {
    const dailyDose =
      Number(dashMatch[1]) +
      Number(dashMatch[2]) +
      Number(dashMatch[3]) +
      (dashMatch[4] ? Number(dashMatch[4]) : 0);
    if (dailyDose > 0) {
      return Math.max(1, Math.round(dailyDose * 30));
    }
  }

  if (/\b(?:qid|4x|four\s+times)\b/.test(norm)) return 120;
  if (/\b(?:tds|tid|thrice|3x|three\s+times)\b/.test(norm)) return 90;
  if (/\b(?:bd|bid|twice|2x|two\s+times)\b/.test(norm)) return 60;
  if (/\b(?:weekly|once\s+a?\s*week|1\/week)\b/.test(norm)) return 4;
  if (/\b(?:od|once\s+daily|hs|bedtime|1x)\b/.test(norm)) return 30;

  return 30;
}

function resolveBaselineUnitPrice(
  input: z.infer<typeof VerifiedMedicineSchema>,
  prescribedUnitPrice: number | null,
): number | null {
  if (typeof input.currentUnitPriceInr === 'number' && Number.isFinite(input.currentUnitPriceInr)) {
    return round2(input.currentUnitPriceInr);
  }
  if (
    typeof input.currentMrpInr === 'number' &&
    typeof input.packSize === 'number' &&
    input.packSize > 0
  ) {
    return round2(input.currentMrpInr / input.packSize);
  }
  return prescribedUnitPrice !== null ? round2(prescribedUnitPrice) : null;
}

function computeSavings(
  baselineUnitPrice: number | null,
  pmbiUnitPrice: number | null,
  cheaperBrandUnitPrice: number | null,
  unitsPerMonth: number,
): LookupSavings {
  let referencePrice: number | null = null;
  let referenceSource: LookupSavings['referenceSource'] = null;

  if (pmbiUnitPrice !== null) {
    referencePrice = pmbiUnitPrice;
    referenceSource = 'jan_aushadhi';
  } else if (cheaperBrandUnitPrice !== null) {
    referencePrice = cheaperBrandUnitPrice;
    referenceSource = 'cheaper_branded';
  }

  if (baselineUnitPrice === null || referencePrice === null) {
    return {
      perUnitInr: null,
      monthlyInr: null,
      annualInr: null,
      percentSaved: null,
      referenceSource,
    };
  }

  const perUnitInr = Math.max(0, round2(baselineUnitPrice - referencePrice));
  const monthlyInr = round2(perUnitInr * unitsPerMonth);
  const annualInr = round2(monthlyInr * 12);
  const percentSaved =
    baselineUnitPrice > 0 ? round1((perUnitInr / baselineUnitPrice) * 100) : 0;

  return {
    perUnitInr,
    monthlyInr,
    annualInr,
    percentSaved,
    referenceSource,
  };
}

export const lookupRoutes = new Hono<{ Bindings: ApiBindings }>();

lookupRoutes.post('/', async (c) => {
  let bodyJson: unknown;
  try {
    bodyJson = await c.req.json();
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  const parsed = LookupRequestSchema.safeParse(bodyJson);
  if (!parsed.success) {
    return c.json({ ok: false, error: 'Invalid lookup payload.' }, 400);
  }

  const results: LookupItemResult[] = await Promise.all(
    parsed.data.items.map(async (item) => {
      const prescribedBrand = item.brandName
        ? await findExactBrand(c.env.DB, item.brandName)
        : null;

      const inferredFromBrand =
        !prescribedBrand && item.brandName ? normalizeMedicine(item.brandName) : null;

      let normalized: NormalizedMedicine;
      if (item.salts && item.salts.length > 0) {
        normalized = normalizeStructuredMedicine(item.salts, {
          releaseType:
            item.releaseType ??
            prescribedBrand?.releaseType ??
            (inferredFromBrand && inferredFromBrand.releaseType !== 'IR'
              ? inferredFromBrand.releaseType
              : undefined),
          dosageForm:
            item.dosageForm ??
            prescribedBrand?.dosageForm ??
            (inferredFromBrand && inferredFromBrand.dosageForm !== 'other'
              ? inferredFromBrand.dosageForm
              : undefined),
        });
      } else if (item.rawText) {
        normalized = normalizeMedicine(item.rawText, {
          releaseType: item.releaseType ?? prescribedBrand?.releaseType,
          dosageForm: item.dosageForm ?? prescribedBrand?.dosageForm,
        });
        if (
          inferredFromBrand &&
          ((normalized.dosageForm === 'other' && inferredFromBrand.dosageForm !== 'other') ||
            (normalized.releaseType === 'IR' && inferredFromBrand.releaseType !== 'IR'))
        ) {
          normalized = normalizeMedicine(item.rawText, {
            releaseType:
              item.releaseType ??
              prescribedBrand?.releaseType ??
              (normalized.releaseType !== 'IR' ? normalized.releaseType : inferredFromBrand.releaseType),
            dosageForm:
              item.dosageForm ??
              prescribedBrand?.dosageForm ??
              (normalized.dosageForm !== 'other' ? normalized.dosageForm : inferredFromBrand.dosageForm),
          });
        }
      } else if (prescribedBrand) {
        normalized = normalizeStructuredMedicine(
          prescribedBrand.salts.map((s) => ({ salt: s.canonicalSalt, strength: s.strength })),
          {
            releaseType: item.releaseType ?? prescribedBrand.releaseType,
            dosageForm: item.dosageForm ?? prescribedBrand.dosageForm,
          },
        );
      } else {
        normalized = normalizeMedicine(item.brandName ?? '', {
          releaseType: item.releaseType,
          dosageForm: item.dosageForm,
        });
      }

      const [pmbiMatch, brandedExactMatches] = await Promise.all([
        findPmbiMatch(c.env.DB, normalized.exactMatchKey),
        findCheaperBranded(c.env.DB, normalized.exactMatchKey, 6),
      ]);

      const cheaperBranded = brandedExactMatches
        .filter((alt) => (prescribedBrand ? alt.id !== prescribedBrand.id : true))
        .slice(0, 5);

      const baselineUnitPriceInr = resolveBaselineUnitPrice(
        item,
        prescribedBrand?.unitPriceInr ?? null,
      );
      const unitsPerMonth = estimateMonthlyUnits(item.frequency);

      const savings = computeSavings(
        baselineUnitPriceInr,
        pmbiMatch?.unitPriceInr ?? null,
        cheaperBranded[0]?.unitPriceInr ?? null,
        unitsPerMonth,
      );

      return {
        inputBrandName: item.brandName ?? prescribedBrand?.brandName ?? item.rawText ?? '',
        prescribedBrand,
        normalized,
        unitsPerMonth,
        baselineUnitPriceInr,
        pmbiMatch,
        cheaperBranded,
        savings,
      };
    }),
  );

  const summary = {
    totalMonthlySavingsInr: round2(
      results.reduce((acc, r) => acc + (r.savings.monthlyInr ?? 0), 0),
    ),
    totalAnnualSavingsInr: round2(
      results.reduce((acc, r) => acc + (r.savings.annualInr ?? 0), 0),
    ),
    itemCount: results.length,
    ntiCount: results.filter((r) => r.normalized.isNti).length,
  };

  const payload: LookupResponse = { ok: true, items: results, summary };
  return c.json(payload);
});
