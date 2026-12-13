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
