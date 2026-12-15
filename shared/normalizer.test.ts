import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { NTI_DRUGS } from './nti_list.ts';
import {
  DOSAGE_FORMS,
  RELEASE_TYPES,
  normalizeMedicine,
  normalizeStrength,
  normalizeStructuredMedicine,
} from './normalizer.ts';

const SINGLE_SALT_CASES: Array<[string, string]> = [
  ['Telmisartan 40 mg Tablet', 'telmisartan:40mg|IR|tablet'],
  ['Telmisartan 80 mg Tablets', 'telmisartan:80mg|IR|tablet'],
  ['Atorvastatin 10 mg Tablet', 'atorvastatin:10mg|IR|tablet'],
  ['Atorvastatin 20 mg Tab', 'atorvastatin:20mg|IR|tablet'],
  ['Atorvastatin 40 mg Tablet', 'atorvastatin:40mg|IR|tablet'],
  ['Metformin Hydrochloride 500 mg Tablet', 'metformin hydrochloride:500mg|IR|tablet'],
  ['Metformin 850 mg Tablet', 'metformin:850mg|IR|tablet'],
  ['Metformin 1000 mg Tablet', 'metformin:1000mg|IR|tablet'],
  ['Glimepiride 1 mg Tablet', 'glimepiride:1mg|IR|tablet'],
  ['Glimepiride 2 mg Tablet', 'glimepiride:2mg|IR|tablet'],
  ['Rosuvastatin 10 mg Tablet', 'rosuvastatin:10mg|IR|tablet'],
  ['Amlodipine 5 mg Tablet', 'amlodipine:5mg|IR|tablet'],
  ['Clopidogrel 75 mg Tablet', 'clopidogrel:75mg|IR|tablet'],
  ['Montelukast 10 mg Tablet', 'montelukast:10mg|IR|tablet'],
  ['Azithromycin 500 mg Tablet', 'azithromycin:500mg|IR|tablet'],
];

const PHARMACOPOEIA_CASES: Array<[string, string]> = [
  ['Paracetamol Tablets IP 650 mg', 'paracetamol:650mg|IR|tablet'],
  ['Paracetamol I.P. 650 mg Tablet', 'paracetamol:650mg|IR|tablet'],
  ['Amoxicillin Capsules BP 500 mg', 'amoxicillin:500mg|IR|capsule'],
  ['Amoxicillin B.P. 500 mg Capsule', 'amoxicillin:500mg|IR|capsule'],
  ['Atorvastatin Tablets USP 10 mg', 'atorvastatin:10mg|IR|tablet'],
  ['Atorvastatin U.S.P. 10 mg Tablet', 'atorvastatin:10mg|IR|tablet'],
  ['Omeprazole Ph.Eur 20 mg Capsule', 'omeprazole:20mg|IR|capsule'],
  ['Omeprazole Ph. Eur. 20 mg Capsule', 'omeprazole:20mg|IR|capsule'],
  ['Telmisartan 40 mg (IP) Tablet', 'telmisartan:40mg|IR|tablet'],
  ['Ipratropium 20 mcg Inhaler', 'ipratropium:20mcg|IR|inhaler'],
];

const SYNONYM_CASES: Array<[string, string]> = [
  ['Acetaminophen 650 mg Tablet', 'paracetamol:650mg|IR|tablet'],
  ['L-Thyroxine 50 mcg Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['L Thyroxine 50 mcg Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['Levo-Thyroxine Tablets IP 50 mcg', 'levothyroxine:50mcg|IR|tablet'],
  ['Thyroxine Sodium 50 mcg Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['Levothyroxine Sodium 50 mcg Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['Amoxycillin 500 mg Capsule', 'amoxicillin:500mg|IR|capsule'],
  ['Amoxycillin Trihydrate 500 mg Capsule', 'amoxicillin trihydrate:500mg|IR|capsule'],
  ['Cholecalciferol 60000 IU Sachet', 'vitamin d3:60000iu|IR|sachet'],
  ['Colecalciferol 60000 IU Sachet', 'vitamin d3:60000iu|IR|sachet'],
  ['Cholecalciferol (Vitamin D3) 60000 IU Sachet', 'vitamin d3:60000iu|IR|sachet'],
  ['Vitamin D3 (Cholecalciferol) 60000 IU Sachet', 'vitamin d3:60000iu|IR|sachet'],
  ['Mecobalamin 1500 mcg Tablet', 'methylcobalamin:1500mcg|IR|tablet'],
  ['Frusemide 40 mg Tablet', 'furosemide:40mg|IR|tablet'],
  ['Lignocaine Hydrochloride 2% w/v Injection', 'lidocaine hydrochloride:2%w/v|IR|injection'],
  ['Albuterol 2 mg Tablet', 'salbutamol:2mg|IR|tablet'],
  ['Glyburide 5 mg Tablet', 'glibenclamide:5mg|IR|tablet'],
  ['Ciclosporin 50 mg Capsule', 'cyclosporine:50mg|IR|capsule'],
  ['Metformin HCl 500 mg Tablet', 'metformin hydrochloride:500mg|IR|tablet'],
];

const SALT_FORM_RETENTION_PAIRS: Array<[string, string]> = [
  ['Metoprolol Succinate 50 mg ER Tablet', 'Metoprolol Tartrate 50 mg ER Tablet'],
  ['Diclofenac Sodium 50 mg Tablet', 'Diclofenac Potassium 50 mg Tablet'],
  ['Perindopril Erbumine 4 mg Tablet', 'Perindopril Arginine 4 mg Tablet'],
  ['Fluticasone Propionate 50 mcg Inhaler', 'Fluticasone Furoate 50 mcg Inhaler'],
  ['Amlodipine 5 mg Tablet', 'S-Amlodipine 5 mg Tablet'],
  ['Hydroxyzine Hydrochloride 25 mg Tablet', 'Hydroxyzine Pamoate 25 mg Tablet'],
  ['Sodium Valproate 500 mg CR Tablet', 'Divalproex Sodium 500 mg CR Tablet'],
  ['Sodium Valproate 500 mg Capsule', 'Valproic Acid 500 mg Capsule'],
  ['Clopidogrel 75 mg Tablet', 'Clopidogrel Bisulfate 75 mg Tablet'],
  ['Losartan 50 mg Tablet', 'Losartan Potassium 50 mg Tablet'],
];

const ORDER_INVARIANCE_PAIRS: Array<[string, string, string]> = [
  [
    'Telmisartan 40 mg + Amlodipine 5 mg Tablet',
    'Amlodipine 5 mg + Telmisartan 40 mg Tablet',
    'amlodipine:5mg+telmisartan:40mg|IR|tablet',
  ],
  [
    'Telmisartan 40mg / Amlodipine 5mg Tablet',
    'Amlodipine 5mg & Telmisartan 40mg Tablets IP',
    'amlodipine:5mg+telmisartan:40mg|IR|tablet',
  ],
  [
    'Telmisartan 40mg with Amlodipine 5mg Tablet',
    'Amlodipine 5mg and Telmisartan 40mg Tablet',
    'amlodipine:5mg+telmisartan:40mg|IR|tablet',
  ],
  [
    'Telmisartan + Amlodipine 40mg/5mg Tablet',
    'Amlodipine + Telmisartan (5mg + 40mg) Tablet',
    'amlodipine:5mg+telmisartan:40mg|IR|tablet',
  ],
  [
    'Amoxycillin 500 mg + Clavulanic Acid 125 mg Tablet',
    'Clavulanic Acid 125 mg / Amoxicillin 500 mg Tablets IP',
    'amoxicillin:500mg+clavulanic acid:125mg|IR|tablet',
  ],
  [
    'Glimepiride 2 mg + Metformin Hydrochloride 500 mg SR Tablet',
    'Metformin HCl 500 mg + Glimepiride 2 mg Sustained Release Tablet',
    'glimepiride:2mg+metformin hydrochloride:500mg|SR|tablet',
  ],
  [
    'Telmisartan 40 mg + Amlodipine 5 mg + Hydrochlorothiazide 12.5 mg Tablet',
    'Hydrochlorothiazide 12.5 mg + Telmisartan 40 mg + Amlodipine 5 mg Tablet',
    'amlodipine:5mg+hydrochlorothiazide:12.5mg+telmisartan:40mg|IR|tablet',
  ],
  [
    'Glimepiride 2 mg + Metformin 500 mg + Voglibose 0.2 mg Tablet',
    'Voglibose 0.2 mg + Metformin 500 mg + Glimepiride 2 mg Tablet',
    'glimepiride:2mg+metformin:500mg+voglibose:0.2mg|IR|tablet',
  ],
  [
    'Aceclofenac 100 mg + Paracetamol 325 mg + Serratiopeptidase 15 mg Tablet',
    'Serratiopeptidase 15 mg + Acetaminophen 325 mg + Aceclofenac 100 mg Tablet',
    'aceclofenac:100mg+paracetamol:325mg+serratiopeptidase:15mg|IR|tablet',
  ],
  [
    'Budesonide 200 mcg + Formoterol 6 mcg Inhaler',
    'Formoterol 6 mcg + Budesonide 200 mcg Inhaler',
    'budesonide:200mcg+formoterol:6mcg|IR|inhaler',
  ],
  [
    'Ampicillin 1 g / Sulbactam 0.5 g Injection',
    'Sulbactam 500 mg + Ampicillin 1000 mg Injection',
    'ampicillin:1000mg+sulbactam:500mg|IR|injection',
  ],
];

const STRENGTH_NORMALIZATION_CASES: Array<[string, string]> = [
  ['Levothyroxine 50 µg Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['Levothyroxine 50 μg Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['Levothyroxine 50 ug Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['Levothyroxine 50.00 mcg Tablet', 'levothyroxine:50mcg|IR|tablet'],
  ['Paracetamol 0.5 g Tablet', 'paracetamol:500mg|IR|tablet'],
  ['Paracetamol .5 gm Tablet', 'paracetamol:500mg|IR|tablet'],
  ['Amoxicillin 1 gm Tablet', 'amoxicillin:1000mg|IR|tablet'],
  ['Ceftriaxone 1.0 g Injection', 'ceftriaxone:1000mg|IR|injection'],
  ['Cefuroxime 0.29 g Tablet', 'cefuroxime:290mg|IR|tablet'],
  ['Cholecalciferol 60,000 I.U. Sachet', 'vitamin d3:60000iu|IR|sachet'],
  ['Cholecalciferol 1,00,000 IU Injection', 'vitamin d3:100000iu|IR|injection'],
  ['Paracetamol 250 mg / 5 ml Syrup', 'paracetamol:250mg/5ml|IR|syrup'],
  ['Paracetamol 250 mg per 5 ml Syrup', 'paracetamol:250mg/5ml|IR|syrup'],
  [
    'Amoxicillin 200mg/5ml + Clavulanic Acid 28.5mg/5ml Suspension',
    'amoxicillin:200mg/5ml+clavulanic acid:28.5mg/5ml|IR|suspension',
  ],
  ['Ondansetron 2 mg / 1 ml Injection', 'ondansetron:2mg/ml|IR|injection'],
  ['Ciprofloxacin 0.3 % w/v Eye Drops', 'ciprofloxacin:0.3%w/v|IR|eye_drop'],
  ['Hydrocortisone 1 % w / w Cream', 'hydrocortisone:1%w/w|IR|cream'],
  ['Mometasone 1 mg/g Cream', 'mometasone:1mg/g|IR|cream'],
  ['Lactulose 10 g/15ml Syrup', 'lactulose:10g/15ml|IR|syrup'],
];

const STRENGTH_ISOLATION_PAIRS: Array<[string, string]> = [
  ['Telmisartan 40 mg Tablet', 'Telmisartan 80 mg Tablet'],
  ['Levothyroxine 500 mcg Tablet', 'Levothyroxine 500 mg Tablet'],
  ['Levothyroxine 50 mcg Tablet', 'Levothyroxine 75 mcg Tablet'],
  ['Atorvastatin 10 mg Tablet', 'Atorvastatin 20 mg Tablet'],
  ['Paracetamol 125 mg/5ml Syrup', 'Paracetamol 250 mg/5ml Syrup'],
  ['Ciprofloxacin 0.3% w/v Eye Drops', 'Ciprofloxacin 0.5% w/v Eye Drops'],
];

const RELEASE_CASES: Array<[string, string, string]> = [
  ['Metformin 500 mg Tablet', 'IR', 'metformin:500mg|IR|tablet'],
  ['Metformin 500 mg SR Tablet', 'SR', 'metformin:500mg|SR|tablet'],
  ['Metformin 500 mg Sustained Release Tablet', 'SR', 'metformin:500mg|SR|tablet'],
  ['Metformin 500 mg Prolonged-Release Tablet', 'SR', 'metformin:500mg|SR|tablet'],
  ['Diclofenac 100 mg PR Tablet', 'SR', 'diclofenac:100mg|SR|tablet'],
  ['Metformin-SR 500 mg Tablet', 'SR', 'metformin:500mg|SR|tablet'],
  ['Metoprolol Succinate 50 mg ER Tablet', 'ER', 'metoprolol succinate:50mg|ER|tablet'],
  ['Metoprolol Succinate 50 mg XR Tablet', 'ER', 'metoprolol succinate:50mg|ER|tablet'],
  ['Metoprolol Succinate 50 mg XL Tablet', 'ER', 'metoprolol succinate:50mg|ER|tablet'],
  ['Metoprolol Succinate 50 mg Extended-Release Tablet', 'ER', 'metoprolol succinate:50mg|ER|tablet'],
  ['Carbamazepine 200 mg CR Tablet', 'CR', 'carbamazepine:200mg|CR|tablet'],
  ['Carbamazepine 200 mg Controlled Release Tablet', 'CR', 'carbamazepine:200mg|CR|tablet'],
  ['Pantoprazole 40 mg DR Tablet', 'DR', 'pantoprazole:40mg|DR|tablet'],
  ['Pantoprazole 40 mg EC Tablet', 'DR', 'pantoprazole:40mg|DR|tablet'],
  ['Pantoprazole 40 mg Gastro-resistant Tablets IP', 'DR', 'pantoprazole:40mg|DR|tablet'],
  ['Aspirin 75 mg Enteric-Coated Tablet', 'DR', 'aspirin:75mg|DR|tablet'],
  ['Pantoprazole 40 mg Delayed-Release Capsule', 'DR', 'pantoprazole:40mg|DR|capsule'],
  ['Cefixime 200 mg DT', 'DT', 'cefixime:200mg|DT|tablet'],
  ['Cefixime 200 mg Dispersible Tablet', 'DT', 'cefixime:200mg|DT|tablet'],
  ['Ondansetron 4 mg MD', 'DT', 'ondansetron:4mg|DT|tablet'],
  ['Ondansetron 4 mg ODT', 'DT', 'ondansetron:4mg|DT|tablet'],
  ['Ondansetron 4 mg Orally Disintegrating Tablet', 'DT', 'ondansetron:4mg|DT|tablet'],
];

const DOSAGE_FORM_CASES: Array<[string, string, string]> = [
  ['Tab.Paracetamol 650 mg', 'tablet', 'paracetamol:650mg|IR|tablet'],
  ['Cap.Amoxicillin 500 mg', 'capsule', 'amoxicillin:500mg|IR|capsule'],
  ['Syp.Paracetamol 250 mg/5ml', 'syrup', 'paracetamol:250mg/5ml|IR|syrup'],
  ['Amoxicillin 125 mg/5ml Dry Syrup', 'suspension', 'amoxicillin:125mg/5ml|IR|suspension'],
  ['Cefixime 100 mg/5ml Oral Suspension', 'suspension', 'cefixime:100mg/5ml|IR|suspension'],
  ['Inj.Ceftriaxone 1 g', 'injection', 'ceftriaxone:1000mg|IR|injection'],
  ['Ceftriaxone 1 g Powder for Injection', 'injection', 'ceftriaxone:1000mg|IR|injection'],
  ['Ciprofloxacin 0.3% w/v Eye Drops', 'eye_drop', 'ciprofloxacin:0.3%w/v|IR|eye_drop'],
  ['Ofloxacin 0.3% w/v Ear Drops', 'ear_drop', 'ofloxacin:0.3%w/v|IR|ear_drop'],
  ['Clotrimazole 1% w/w Cream', 'cream', 'clotrimazole:1%w/w|IR|cream'],
  ['Mupirocin 2% w/w Ointment', 'ointment', 'mupirocin:2%w/w|IR|ointment'],
  ['Diclofenac 1% w/w Gel', 'gel', 'diclofenac:1%w/w|IR|gel'],
  ['Salbutamol 100 mcg/puff Inhaler', 'inhaler', 'salbutamol:100mcg/puff|IR|inhaler'],
  ['Cholecalciferol 60000 IU Granules', 'powder', 'vitamin d3:60000iu|IR|powder'],
  ['Cholecalciferol 60000 IU Sachet', 'sachet', 'vitamin d3:60000iu|IR|sachet'],
  ['Paracetamol 500 mg', 'other', 'paracetamol:500mg|IR|other'],
  ['Calamine 8% Lotion', 'other', 'calamine:8%|IR|other'],
];

const NTI_POSITIVE_CASES: Array<[string, string]> = [
  ['Levothyroxine 50 mcg Tablet', 'levothyroxine'],
  ['Thyroxine Sodium 50 mcg Tablet', 'levothyroxine'],
  ['Warfarin Sodium 5 mg Tablet', 'warfarin'],
  ['Phenytoin Sodium 100 mg Tablet', 'phenytoin'],
  ['Carbamazepine 200 mg Tablet', 'carbamazepine'],
  ['Lithium Carbonate 300 mg Tablet', 'lithium'],
  ['Digoxin 0.25 mg Tablet', 'digoxin'],
  ['Etophylline 77 mg + Theophylline 23 mg Tablet', 'theophylline'],
  ['Tacrolimus 1 mg Capsule', 'tacrolimus'],
  ['Cyclosporine 50 mg Capsule', 'cyclosporine'],
  ['Ciclosporin 50 mg Capsule', 'cyclosporine'],
  ['Sodium Valproate 500 mg CR Tablet', 'valproate'],
  ['Divalproex Sodium 500 mg ER Tablet', 'valproate'],
  ['Valproic Acid 250 mg Capsule', 'valproate'],
  ['Amiodarone Hydrochloride 200 mg Tablet', 'amiodarone'],
];

const NTI_NEGATIVE_CASES = [
  'Telmisartan 40 mg Tablet',
  'Oxcarbazepine 300 mg Tablet',
  'Metformin 500 mg SR Tablet',
  'Atorvastatin 10 mg Tablet',
];

interface PythonNormalizedOutput {
  salts: Array<{ canonical_salt: string; strength: string }>;
  release_type: string;
  dosage_form: string;
  exact_match_key: string;
  salt_signature: string;
  is_nti: boolean;
  nti_drugs: string[];
}

function runPythonBatch(
  inputs: Array<{ raw: string; releaseType?: string; dosageForm?: string }>,
): PythonNormalizedOutput[] {
  const payload = JSON.stringify(inputs);
  for (const cmd of ['python', 'python3']) {
    try {
      const stdout = execFileSync(cmd, ['etl/normalizer.py', '--batch'], {
        input: payload,
        encoding: 'utf-8',
      });
      return JSON.parse(stdout) as PythonNormalizedOutput[];
    } catch {
      // Try next python executable candidate.
    }
  }
  throw new Error('Could not invoke Python normalizer (python / python3) for parity check.');
}

describe('5-Tuple Salt Normalizer (TypeScript)', () => {
  it.each(SINGLE_SALT_CASES)('normalizes single salt %s', (raw, expected) => {
    expect(normalizeMedicine(raw).exactMatchKey).toBe(expected);
  });

  it.each(PHARMACOPOEIA_CASES)('strips pharmacopoeia suffix in %s', (raw, expected) => {
    expect(normalizeMedicine(raw).exactMatchKey).toBe(expected);
  });

  it.each(SYNONYM_CASES)('maps WHO INN synonym in %s', (raw, expected) => {
    expect(normalizeMedicine(raw).exactMatchKey).toBe(expected);
  });

  it.each(SALT_FORM_RETENTION_PAIRS)('retains distinct salt forms %s != %s', (a, b) => {
    expect(normalizeMedicine(a).exactMatchKey).not.toBe(normalizeMedicine(b).exactMatchKey);
  });

  it('normalizes equivalent salt spelling variants consistently', () => {
    expect(normalizeMedicine('Sodium Valproate 500 mg CR Tablet').exactMatchKey).toBe(
      normalizeMedicine('Valproate Sodium 500 mg CR Tablet').exactMatchKey,
    );
    expect(
      normalizeMedicine('Amoxicillin 500 mg + Potassium Clavulanate 125 mg Tablet').exactMatchKey,
    ).toBe(
      normalizeMedicine('Amoxycillin 500 mg + Clavulanate Potassium 125 mg Tablet').exactMatchKey,
    );
    expect(normalizeMedicine('Clopidogrel Bisulphate 75 mg Tablet').exactMatchKey).toBe(
      normalizeMedicine('Clopidogrel Bisulfate 75 mg Tablet').exactMatchKey,
    );
  });

  it.each(ORDER_INVARIANCE_PAIRS)(
    'normalizes multi-salt FDCs deterministically (%s == %s)',
    (left, right, expected) => {
      const resLeft = normalizeMedicine(left);
      const resRight = normalizeMedicine(right);
      expect(resLeft.exactMatchKey).toBe(expected);
      expect(resRight.exactMatchKey).toBe(expected);
      expect(resLeft.saltSignature).toBe(resRight.saltSignature);
    },
  );

  it.each(STRENGTH_NORMALIZATION_CASES)('normalizes strength %s', (raw, expected) => {
    expect(normalizeMedicine(raw).exactMatchKey).toBe(expected);
  });

  it.each(STRENGTH_ISOLATION_PAIRS)('isolates different strengths %s != %s', (a, b) => {
    expect(normalizeMedicine(a).exactMatchKey).not.toBe(normalizeMedicine(b).exactMatchKey);
  });

  it('exposes normalizeStrength and normalizeStructuredMedicine helpers', () => {
    expect(normalizeStrength('50 µg')).toBe('50mcg');
    expect(normalizeStrength('0.5 gm', 'tablet')).toBe('500mg');
    expect(normalizeStrength('250 mg / 5 ml', 'syrup')).toBe('250mg/5ml');
    expect(normalizeStrength('1 % w/v', 'eye_drop')).toBe('1%w/v');

    const structured = normalizeStructuredMedicine(
      [
        { salt: 'Telmisartan', strength: '40 mg' },
        { salt: 'Amlodipine', strength: '5 mg' },
      ],
      { releaseType: 'IR', dosageForm: 'tablet' },
    );
    expect(structured.exactMatchKey).toBe('amlodipine:5mg+telmisartan:40mg|IR|tablet');
  });

  it.each(RELEASE_CASES)('normalizes release kinetics %s -> %s', (raw, rel, expectedKey) => {
    const res = normalizeMedicine(raw);
    expect(res.releaseType).toBe(rel);
    expect(res.exactMatchKey).toBe(expectedKey);
  });

  it('strictly isolates all 6 release types', () => {
    const variants = new Set([
      normalizeMedicine('Metformin 500 mg Tablet').exactMatchKey,
      normalizeMedicine('Metformin 500 mg SR Tablet').exactMatchKey,
      normalizeMedicine('Metformin 500 mg ER Tablet').exactMatchKey,
      normalizeMedicine('Metformin 500 mg CR Tablet').exactMatchKey,
      normalizeMedicine('Metformin 500 mg DR Tablet').exactMatchKey,
      normalizeMedicine('Metformin 500 mg DT Tablet').exactMatchKey,
    ]);
    expect(variants.size).toBe(RELEASE_TYPES.length);
  });

  it.each(DOSAGE_FORM_CASES)('normalizes dosage form %s -> %s', (raw, form, expectedKey) => {
    const res = normalizeMedicine(raw);
    expect(res.dosageForm).toBe(form);
    expect(res.exactMatchKey).toBe(expectedKey);
  });

  it('covers and isolates all 14 dosage forms', () => {
    const observed = new Set(DOSAGE_FORM_CASES.map(([raw]) => normalizeMedicine(raw).dosageForm));
    expect(observed).toEqual(new Set(DOSAGE_FORMS));
    expect(normalizeMedicine('Amoxicillin 500 mg Tablet').exactMatchKey).not.toBe(
      normalizeMedicine('Amoxicillin 500 mg Capsule').exactMatchKey,
    );
    expect(normalizeMedicine('Ciprofloxacin 0.3% Eye Drops').exactMatchKey).not.toBe(
      normalizeMedicine('Ciprofloxacin 0.3% Ear Drops').exactMatchKey,
    );
    expect(normalizeMedicine('Clotrimazole 1% Cream').exactMatchKey).not.toBe(
      normalizeMedicine('Clotrimazole 1% Ointment').exactMatchKey,
    );
    expect(normalizeMedicine('Diclofenac 1% Gel').exactMatchKey).not.toBe(
      normalizeMedicine('Diclofenac 1% Cream').exactMatchKey,
    );
  });

  it('supports explicit releaseType and dosageForm overrides', () => {
    expect(
      normalizeMedicine('Telmisartan 40 mg', { releaseType: 'ER', dosageForm: 'tablet' })
        .exactMatchKey,
    ).toBe('telmisartan:40mg|ER|tablet');
  });

  it.each(NTI_POSITIVE_CASES)('flags NTI drug in %s -> %s', (raw, expectedNti) => {
    const res = normalizeMedicine(raw);
    expect(res.isNti).toBe(true);
    expect(res.ntiDrugs).toContain(expectedNti);
  });

  it.each(NTI_NEGATIVE_CASES)('does not flag non-NTI drug %s', (raw) => {
    const res = normalizeMedicine(raw);
    expect(res.isNti).toBe(false);
    expect(res.ntiDrugs).toEqual([]);
  });

  it('covers all 11 NTI drugs from AGENT_PLAN', () => {
    const covered = new Set(NTI_POSITIVE_CASES.map(([, nti]) => nti));
    expect(covered).toEqual(new Set(NTI_DRUGS));
  });

  it('achieves 100% cross-language parity with etl/normalizer.py across all test vectors', () => {
    const allStrings = Array.from(
      new Set([
        ...SINGLE_SALT_CASES.map(([s]) => s),
        ...PHARMACOPOEIA_CASES.map(([s]) => s),
        ...SYNONYM_CASES.map(([s]) => s),
        ...SALT_FORM_RETENTION_PAIRS.flat(),
        ...ORDER_INVARIANCE_PAIRS.flatMap(([a, b]) => [a, b]),
        ...STRENGTH_NORMALIZATION_CASES.map(([s]) => s),
        ...STRENGTH_ISOLATION_PAIRS.flat(),
        ...RELEASE_CASES.map(([s]) => s),
        ...DOSAGE_FORM_CASES.map(([s]) => s),
        ...NTI_POSITIVE_CASES.map(([s]) => s),
        ...NTI_NEGATIVE_CASES,
      ]),
    );

    const batchInputs: Array<{ raw: string; releaseType?: string; dosageForm?: string }> = [
      ...allStrings.map((raw) => ({ raw })),
      { raw: 'Telmisartan 40 mg', releaseType: 'ER', dosageForm: 'tablet' },
      { raw: 'Metformin 500 mg', releaseType: 'SR', dosageForm: 'tablet' },
    ];

    const pyResults = runPythonBatch(batchInputs);
    expect(pyResults).toHaveLength(batchInputs.length);

    for (let i = 0; i < batchInputs.length; i++) {
      const inp = batchInputs[i];
      const tsRes = normalizeMedicine(inp.raw, {
        releaseType: inp.releaseType,
        dosageForm: inp.dosageForm,
      });
      const pyRes = pyResults[i];
      const tsAsSnake = {
        salts: tsRes.salts.map((s) => ({
          canonical_salt: s.canonicalSalt,
          strength: s.strength,
        })),
        release_type: tsRes.releaseType,
        dosage_form: tsRes.dosageForm,
        exact_match_key: tsRes.exactMatchKey,
        salt_signature: tsRes.saltSignature,
        is_nti: tsRes.isNti,
        nti_drugs: tsRes.ntiDrugs,
      };
      expect(tsAsSnake, `Parity mismatch for input: ${JSON.stringify(inp)}`).toEqual(pyRes);
    }
  }, 15000);
});
