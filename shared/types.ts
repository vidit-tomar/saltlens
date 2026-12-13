/** Release kinetics categories; strictly non-interchangeable. */
export type ReleaseType = 'IR' | 'SR' | 'ER' | 'CR' | 'DR' | 'DT';

/** Canonical dosage form enum. */
export type DosageForm =
  | 'tablet'
  | 'capsule'
  | 'syrup'
  | 'suspension'
  | 'injection'
  | 'eye_drop'
  | 'ear_drop'
  | 'cream'
  | 'ointment'
  | 'gel'
  | 'inhaler'
  | 'powder'
  | 'sachet'
  | 'other';

export interface NormalizedSalt {
  canonicalSalt: string;
  strength: string;
}

export interface NormalizedMedicine {
  salts: NormalizedSalt[];
  releaseType: ReleaseType;
  dosageForm: DosageForm;
  exactMatchKey: string;
  saltSignature: string;
  isNti: boolean;
  ntiDrugs: string[];
}

export interface NormalizerOptions {
  releaseType?: string | null;
  dosageForm?: string | null;
}

export interface StructuredSaltInput {
  salt: string;
  strength: string;
}

export interface SearchBrandResult {
  id: number;
  brandName: string;
  manufacturer: string;
  exactMatchKey: string;
  salts: NormalizedSalt[];
  releaseType: ReleaseType;
  dosageForm: DosageForm;
  packSize: number;
  mrpInr: number;
  unitPriceInr: number;
  isNti: boolean;
}

export interface SearchResponse {
  ok: true;
  query: string;
  results: SearchBrandResult[];
}

export interface ExtractedMedicineItem {
  brandName: string;
  saltText: string;
  strength: string;
  releaseType: ReleaseType | '';
  dosageForm: DosageForm | '';
  frequency: string;
  durationDays: number | null;
  legible: boolean;
  conf: number;
  needsManualCheck: boolean;
  candidates: SearchBrandResult[];
}

export interface ExtractResponse {
  ok: true;
  items: ExtractedMedicineItem[];
}

export interface VerifiedMedicineInput {
  brandName?: string;
  rawText?: string;
  salts?: StructuredSaltInput[];
  releaseType?: string | null;
  dosageForm?: string | null;
  frequency?: string;
  currentUnitPriceInr?: number | null;
  currentMrpInr?: number | null;
  packSize?: number | null;
}

export interface PmbiGenericMatch {
  drugCode: string;
  genericName: string;
  exactMatchKey: string;
  salts: NormalizedSalt[];
  releaseType: ReleaseType;
  dosageForm: DosageForm;
  packSize: number;
  packUnit: string;
  mrpInr: number;
  unitPriceInr: number;
}

export interface NppaCeilingInfo {
  formulationDesc: string;
  ceilingPricePerUnit: number;
  unitDesc: string;
  notificationRef: string;
  effectiveDate: string;
  aboveCeiling: boolean;
}

export interface CdscoBanMatch {
  saltSignature: string;
  gazetteRef: string;
  banDate: string;
  officialDescription: string;
}

export interface LookupSavings {
  perUnitInr: number | null;
  monthlyInr: number | null;
  annualInr: number | null;
  percentSaved: number | null;
  referenceSource: 'jan_aushadhi' | 'cheaper_branded' | null;
}

export interface LookupItemResult {
  inputBrandName: string;
  prescribedBrand: SearchBrandResult | null;
  normalized: NormalizedMedicine;
  unitsPerMonth: number;
  baselineUnitPriceInr: number | null;
  pmbiMatch: PmbiGenericMatch | null;
  cheaperBranded: SearchBrandResult[];
  nppaCeiling: NppaCeilingInfo | null;
  cdscoBan: {
    isBanned: boolean;
    matches: CdscoBanMatch[];
  };
  savings: LookupSavings;
}

export interface LookupSummary {
  totalMonthlySavingsInr: number;
  totalAnnualSavingsInr: number;
  itemCount: number;
  ntiCount: number;
  bannedCount: number;
  aboveCeilingCount: number;
}

export interface LookupResponse {
  ok: true;
  items: LookupItemResult[];
  summary: LookupSummary;
}
