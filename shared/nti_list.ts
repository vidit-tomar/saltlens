/**
 * Narrow Therapeutic Index (NTI) drugs requiring prominent safety warning
 * against brand switching without explicit doctor sign-off.
 */
export const NTI_DRUGS = [
  'levothyroxine',
  'warfarin',
  'phenytoin',
  'carbamazepine',
  'lithium',
  'digoxin',
  'theophylline',
  'tacrolimus',
  'cyclosporine',
  'valproate',
  'amiodarone',
] as const;

export type NtiDrug = (typeof NTI_DRUGS)[number];

/**
 * Check whether any canonical salt matches an NTI drug or its known salt/acid forms.
 */
export function checkNti(canonicalSalts: readonly string[]): {
  isNti: boolean;
  ntiDrugs: string[];
} {
  const matched = new Set<string>();

  for (const salt of canonicalSalts) {
    const lower = salt.toLowerCase();
    for (const nti of NTI_DRUGS) {
      const pattern = new RegExp(`\\b${nti}\\b`);
      if (pattern.test(lower)) {
        matched.add(nti);
      }
    }
    if (/\b(?:valproic|divalproex)\b/.test(lower)) {
      matched.add('valproate');
    }
    if (/\b(?:cyclosporin|ciclosporin)\b/.test(lower)) {
      matched.add('cyclosporine');
    }
  }

  const ntiDrugs = Array.from(matched).sort();
  return { isNti: ntiDrugs.length > 0, ntiDrugs };
}

export function isNtiSalt(canonicalSalt: string): boolean {
  return checkNti([canonicalSalt]).isNti;
}
