import type { D1Database } from '@cloudflare/workers-types';
import type {
  DosageForm,
  NormalizedSalt,
  PmbiGenericMatch,
  ReleaseType,
  SearchBrandResult,
} from '../../shared/types.ts';

interface BrandedDrugRow {
  id: number;
  brand_name: string;
  brand_name_norm: string;
  manufacturer: string;
  exact_match_key: string;
  salts_json: string;
  release_type: ReleaseType;
  dosage_form: DosageForm;
  pack_size: number;
  mrp_inr: number;
  unit_price_inr: number;
  is_nti: number;
}

interface PmbiGenericRow {
  drug_code: string;
  generic_name: string;
  exact_match_key: string;
  salts_json: string;
  release_type: ReleaseType;
  dosage_form: DosageForm;
  pack_size: number;
  pack_unit: string;
  mrp_inr: number;
  unit_price_inr: number;
}

const LEADING_DOSAGE_PREFIX_RE =
  /^(?:tab(?:let)?s?|cap(?:sule)?s?|syp|syrups?|inj(?:ection)?|oint(?:ment)?)\b\.?\s*[:\-]?\s*/i;

export function stripLeadingDosagePrefix(raw: string): string {
  let working = raw.trim();
  while (LEADING_DOSAGE_PREFIX_RE.test(working)) {
    working = working.replace(LEADING_DOSAGE_PREFIX_RE, '').trim();
  }
  return working;
}

export function normalizeQueryPrefix(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function escapeSqlLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

/** Compute exclusive upper bound for indexed range prefix scan (>= prefix AND < upper). */
export function computePrefixUpperBound(prefix: string): string {
  const lastCode = prefix.charCodeAt(prefix.length - 1);
  if (lastCode < 0xffff) {
    return prefix.slice(0, -1) + String.fromCharCode(lastCode + 1);
  }
  return `${prefix}\uffff`;
}

function parseSaltsJson(rawJson: string): NormalizedSalt[] {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is NormalizedSalt =>
        Boolean(item) &&
        typeof (item as NormalizedSalt).canonicalSalt === 'string' &&
        typeof (item as NormalizedSalt).strength === 'string',
    );
  } catch {
    return [];
  }
}

function mapBrandRow(row: BrandedDrugRow): SearchBrandResult {
  return {
    id: row.id,
    brandName: row.brand_name,
    manufacturer: row.manufacturer,
    exactMatchKey: row.exact_match_key,
    salts: parseSaltsJson(row.salts_json),
    releaseType: row.release_type,
    dosageForm: row.dosage_form,
    packSize: row.pack_size,
    mrpInr: row.mrp_inr,
    unitPriceInr: row.unit_price_inr,
    isNti: row.is_nti === 1,
  };
}

/** Indexed range prefix scan on branded_drugs(brand_name_norm) via idx_brand_prefix. */
export async function searchBrandsByPrefix(
  db: D1Database,
  normalizedPrefix: string,
  limit = 10,
): Promise<SearchBrandResult[]> {
  if (normalizedPrefix.length < 2) {
    return [];
  }
  const upper = computePrefixUpperBound(normalizedPrefix);
  const { results } = await db
    .prepare(
      `SELECT id, brand_name, brand_name_norm, manufacturer, exact_match_key, salts_json,
              release_type, dosage_form, pack_size, mrp_inr, unit_price_inr, is_nti
       FROM branded_drugs
       WHERE brand_name_norm >= ? AND brand_name_norm < ?
       ORDER BY brand_name_norm ASC
       LIMIT ?`,
    )
    .bind(normalizedPrefix, upper, limit)
    .all<BrandedDrugRow>();

  return results.map(mapBrandRow);
}

/** Attach up to `limit` D1 prefix candidates for an extracted prescription line item. */
export async function findBrandCandidates(
  db: D1Database,
  brandName: string,
  saltText: string,
  limit = 3,
): Promise<SearchBrandResult[]> {
  const primary = normalizeQueryPrefix(stripLeadingDosagePrefix(brandName));
  if (primary.length >= 2) {
    const exactHits = await searchBrandsByPrefix(db, primary, limit);
    if (exactHits.length > 0) {
      return exactHits;
    }
    const firstWord = primary.split(/[\s\-/]+/)[0] ?? '';
    if (firstWord.length >= 2 && firstWord !== primary) {
      const wordHits = await searchBrandsByPrefix(db, firstWord, limit);
      if (wordHits.length > 0) {
        return wordHits;
      }
    }
  }

  const saltFirstWord = normalizeQueryPrefix(saltText).split(/[\s\-/]+/)[0] ?? '';
  if (saltFirstWord.length >= 2) {
    return searchBrandsByPrefix(db, saltFirstWord, limit);
  }
  return [];
}

/** Resolve brand entry case-insensitively after stripping dosage prefixes, with prefix LIKE fallback. */
export async function findExactBrand(
  db: D1Database,
  brandName: string,
): Promise<SearchBrandResult | null> {
  const norm = normalizeQueryPrefix(stripLeadingDosagePrefix(brandName));
  if (norm.length < 2) {
    return null;
  }

  const upper = computePrefixUpperBound(norm);
  const { results } = await db
    .prepare(
      `SELECT id, brand_name, brand_name_norm, manufacturer, exact_match_key, salts_json,
              release_type, dosage_form, pack_size, mrp_inr, unit_price_inr, is_nti
       FROM branded_drugs
       WHERE brand_name_norm >= ? AND brand_name_norm < ?
       ORDER BY brand_name_norm ASC
       LIMIT 5`,
    )
    .bind(norm, upper)
    .all<BrandedDrugRow>();

  const exact = results.find(
    (row) => row.brand_name_norm.toLowerCase() === norm || row.brand_name.toLowerCase() === norm,
  );
  if (exact) {
    return mapBrandRow(exact);
  }

  const likePattern = `${escapeSqlLike(norm)}%`;
  const { results: likeResults } = await db
    .prepare(
      `SELECT id, brand_name, brand_name_norm, manufacturer, exact_match_key, salts_json,
              release_type, dosage_form, pack_size, mrp_inr, unit_price_inr, is_nti
       FROM branded_drugs
       WHERE LOWER(brand_name) = ?
          OR brand_name_norm LIKE ? ESCAPE '\\'
          OR LOWER(brand_name) LIKE ? ESCAPE '\\'
       ORDER BY CASE WHEN LOWER(brand_name) = ? OR brand_name_norm = ? THEN 0 ELSE 1 END,
                LENGTH(brand_name_norm) ASC,
                brand_name_norm ASC
       LIMIT 5`,
    )
    .bind(norm, likePattern, likePattern, norm, norm)
    .all<BrandedDrugRow>();

  return likeResults.length > 0 ? mapBrandRow(likeResults[0]) : null;
}

export async function findPmbiMatch(
  db: D1Database,
  exactMatchKey: string,
): Promise<PmbiGenericMatch | null> {
  const { results } = await db
    .prepare(
      `SELECT drug_code, generic_name, exact_match_key, salts_json, release_type,
              dosage_form, pack_size, pack_unit, mrp_inr, unit_price_inr
       FROM pmbi_generics
       WHERE exact_match_key = ?`,
    )
    .bind(exactMatchKey)
    .all<PmbiGenericRow>();

  if (results.length === 0) {
    return null;
  }
  const row = [...results].sort((a, b) => a.unit_price_inr - b.unit_price_inr)[0];
  return {
    drugCode: row.drug_code,
    genericName: row.generic_name,
    exactMatchKey: row.exact_match_key,
    salts: parseSaltsJson(row.salts_json),
    releaseType: row.release_type,
    dosageForm: row.dosage_form,
    packSize: row.pack_size,
    packUnit: row.pack_unit,
    mrpInr: row.mrp_inr,
    unitPriceInr: row.unit_price_inr,
    thirtyTabPriceInr: Math.round(row.unit_price_inr * 30 * 100) / 100,
  };
}

export async function findCheaperBranded(
  db: D1Database,
  exactMatchKey: string,
  limit = 5,
): Promise<SearchBrandResult[]> {
  const { results } = await db
    .prepare(
      `SELECT id, brand_name, brand_name_norm, manufacturer, exact_match_key, salts_json,
              release_type, dosage_form, pack_size, mrp_inr, unit_price_inr, is_nti
       FROM branded_drugs
       WHERE exact_match_key = ?
       ORDER BY unit_price_inr ASC
       LIMIT ?`,
    )
    .bind(exactMatchKey, limit)
    .all<BrandedDrugRow>();

  return results.map(mapBrandRow);
}
