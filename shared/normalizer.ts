import { checkNti } from './nti_list.ts';
import type {
  DosageForm,
  NormalizedMedicine,
  NormalizedSalt,
  NormalizerOptions,
  ReleaseType,
  StructuredSaltInput,
} from './types.ts';

export const RELEASE_TYPES: readonly ReleaseType[] = ['IR', 'SR', 'ER', 'CR', 'DR', 'DT'];

export const DOSAGE_FORMS: readonly DosageForm[] = [
  'tablet',
  'capsule',
  'syrup',
  'suspension',
  'injection',
  'eye_drop',
  'ear_drop',
  'cream',
  'ointment',
  'gel',
  'inhaler',
  'powder',
  'sachet',
  'other',
];

const SOLID_DOSAGE_FORMS = new Set<DosageForm>([
  'tablet',
  'capsule',
  'powder',
  'sachet',
  'injection',
  'other',
]);

const DOSAGE_FORM_RULES: readonly (readonly [DosageForm, readonly string[]])[] = [
  ['eye_drop', ['eye\\s*drops?', 'eyedrops?', 'ophthalmic\\s+drops?', 'ophthalmic\\s+solutions?', 'e/d']],
  ['ear_drop', ['ear\\s*drops?', 'eardrops?', 'otic\\s+drops?', 'otic\\s+solutions?']],
  ['inhaler', ['nasal\\s+sprays?', 'inhalers?', 'rotahaler', 'respules?', 'nebulis?ers?', 'mdi', 'dpi']],
  ['suspension', ['(?:powder\\s+for\\s+)?oral\\s+suspensions?', 'dry\\s+syrups?', 'suspensions?', 'susp\\.', 'susp']],
  ['syrup', ['syrups?', 'syps?\\.', 'syps?', 'elixirs?', 'linctus']],
  [
    'tablet',
    [
      '(?:film[- ]coated|sugar[- ]coated|uncoated|chewable|oral)\\s+tablets?',
      'tablets?',
      'tabs?\\.',
      'tabs?',
      'caplets?',
      'lozenges?',
    ],
  ],
  ['capsule', ['softgel\\s+capsules?', 'softgels?', 'rotacaps?', 'capsules?', 'caps?\\.', 'caps?']],
  [
    'injection',
    [
      '(?:powder\\s+for\\s+)?injections?',
      'prefilled\\s+syringes?',
      'iv\\s+fluids?',
      'injectables?',
      'inj\\.',
      'inj',
      'ampoules?',
      'vials?',
      'infusions?',
      'pfs',
    ],
  ],
  ['cream', ['creams?', 'crm']],
  ['ointment', ['ointments?', 'oint\\.', 'oint']],
  ['gel', ['gels?']],
  ['powder', ['powders?', 'granules?', 'pwd']],
  ['sachet', ['sachets?']],
  ['other', ['drops?', 'lotions?', 'solutions?', 'sprays?', 'suppositor(?:y|ies)', 'patch(?:es)?', 'shampoos?']],
];

const RELEASE_TYPE_RULES: readonly (readonly [ReleaseType, readonly string[]])[] = [
  ['DT', ['orally[- ]disintegrating', 'orodispersible', 'mouth[- ]dissolving', 'dispersible', 'odt', 'dt', 'md']],
  ['DR', ['gastro[- ]resistant', 'gastroresistant', 'enteric[- ]coated', 'delayed[- ]release', 'dr', 'ec']],
  ['CR', ['controlled[- ]release', 'cr']],
  ['ER', ['extended[- ]release', 'er', 'xr', 'xl']],
  ['SR', ['sustained[- ]release', 'prolonged[- ]release', 'sustained', 'prolonged', 'sr', 'pr']],
];

const EXACT_SALT_SYNONYMS: Record<string, string> = {
  acetaminophen: 'paracetamol',
  'l-thyroxine': 'levothyroxine',
  'l thyroxine': 'levothyroxine',
  'levo-thyroxine': 'levothyroxine',
  'levo thyroxine': 'levothyroxine',
  thyroxine: 'levothyroxine',
  'thyroxine sodium': 'levothyroxine',
  'levothyroxine sodium': 'levothyroxine',
  'l-thyroxine sodium': 'levothyroxine',
  'levo-thyroxine sodium': 'levothyroxine',
  amoxycillin: 'amoxicillin',
  cholecalciferol: 'vitamin d3',
  colecalciferol: 'vitamin d3',
  mecobalamin: 'methylcobalamin',
  frusemide: 'furosemide',
  lignocaine: 'lidocaine',
  'lignocaine hydrochloride': 'lidocaine hydrochloride',
  adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine',
  albuterol: 'salbutamol',
  'albuterol sulfate': 'salbutamol sulfate',
  glyburide: 'glibenclamide',
  ciclosporin: 'cyclosporine',
  cyclosporin: 'cyclosporine',
  'valproate sodium': 'sodium valproate',
  'clavulanate potassium': 'potassium clavulanate',
};

const TOKEN_SYNONYMS: Record<string, string> = {
  hcl: 'hydrochloride',
  vit: 'vitamin',
  sulphate: 'sulfate',
  bisulphate: 'bisulfate',
  amoxycillin: 'amoxicillin',
  lignocaine: 'lidocaine',
  albuterol: 'salbutamol',
  ciclosporin: 'cyclosporine',
  cyclosporin: 'cyclosporine',
};

const PHARMACOPOEIA_RE =
  /(?:^|(?<=[\s(\[-]))(?:ph\.?\s*eur\.?|i\.p\.|b\.p\.|u\.s\.p\.|ip|bp|usp)(?=$|[\s)\],;:/-])/g;
const COMMA_NUMBER_RE = /(\d),(\d)/g;
const PER_UNIT_RE = /\bper\s+(\d+(?:\.\d+)?\s*)?(ml|l|g|gm|puff|actuation|dose|drop)\b/g;
const PERCENT_RATIO_RE = /(\d+(?:\.\d+)?|\.\d+)\s*%\s*(w\s*\/\s*v|w\s*\/\s*w|v\s*\/\s*v)/g;
const CONC_SLASH_RE =
  /(\d+(?:\.\d+)?|\.\d+)\s*(mg|mcg|ug|g|gm|iu|i\.u\.|meq|mmol)\s*\/\s*(\d+(?:\.\d+)?\s*)?(ml|l|puff|actuation|dose|drop|vial|ampoule|hr|h)\b/g;
const TOPICAL_G_SLASH_RE = /(\d+(?:\.\d+)?|\.\d+)\s*(mg|mcg|ug|iu|i\.u\.)\s*\/\s*(?:1\s*)?(g|gm)\b/g;
const FDC_SPLIT_RE = /\s*(?:\+|&|\/|\bwith\b|\band\b)\s*/;
const STRENGTH_EXTRACT_SOURCE =
  '(?:^|(?<=[\\s(\\[,+-]))' +
  '(\\d+(?:\\.\\d+)?|\\.\\d+)\\s*' +
  '(?:(__PCT_WV__|__PCT_WW__|__PCT_VV__|%)|' +
  '(?:(mg|mcg|ug|micrograms?|gms?|grams?|g|iu|i\\.u\\.|international\\s+units?|meq|mmol)' +
  '(?:__SLASH__(\\d+(?:\\.\\d+)?)?(ml|l|g|gm|puff|actuation|dose|drop|vial|ampoule|hr|h))?))' +
  '(?=$|[\\s)\\],;:/+-])';
const PAREN_GROUP_RE = /^(.+?)\(([^()]+)\)(.*)$/;

function collapseWs(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function formatDecimalStr(rawNum: string): string {
  const cleaned = rawNum.trim();
  if (cleaned.includes('.')) {
    const [rawInt, rawFrac] = cleaned.split('.', 2);
    const intPart = rawInt.replace(/^0+/, '') || '0';
    const fracPart = rawFrac.replace(/0+$/, '');
    return fracPart ? `${intPart}.${fracPart}` : intPart;
  }
  return cleaned.replace(/^0+/, '') || '0';
}

function scaleBy1000(rawNum: string): string {
  const cleaned = formatDecimalStr(rawNum);
  const [intPart, fracPart = ''] = cleaned.includes('.') ? cleaned.split('.', 2) : [cleaned, ''];
  const padded = fracPart.padEnd(3, '0');
  const newInt = `${intPart}${padded.slice(0, 3)}`.replace(/^0+/, '') || '0';
  const newFrac = padded.slice(3).replace(/0+$/, '');
  return newFrac ? `${newInt}.${newFrac}` : newInt;
}

/** Lowercase, normalize micro/dash symbols, strip numeric commas and pharmacopoeia suffixes. */
export function precleanText(raw: string): string {
  let text = raw.trim().toLowerCase();
  text = text.replace(/\u00b5|\u03bc/g, 'u');
  text = text.replace(/\u2013|\u2014/g, '-').replace(/\u00d7/g, 'x');
  text = collapseWs(text);
  while (COMMA_NUMBER_RE.test(text)) {
    COMMA_NUMBER_RE.lastIndex = 0;
    text = text.replace(COMMA_NUMBER_RE, '$1$2');
  }
  for (let i = 0; i < 2; i++) {
    text = collapseWs(text.replace(PHARMACOPOEIA_RE, ' '));
  }
  text = text.replace(/\(\s*\)/g, ' ');
  return collapseWs(text);
}

function stripTokenPattern(text: string, pattern: string): [string, boolean] {
  const rightBoundary = pattern.endsWith('\\.') ? '' : '(?=$|[\\s)\\],;:/-])';
  const regex = new RegExp(`(?:^|(?<=[\\s(\\[/-]))(?:${pattern})${rightBoundary}`, 'g');
  let matched = false;
  const newText = text.replace(regex, () => {
    matched = true;
    return ' ';
  });
  return [collapseWs(newText), matched];
}

/** Map an explicit dosage form label to the canonical DosageForm enum. */
export function normalizeDosageForm(raw?: string | null): DosageForm | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  const cleaned = precleanText(raw);
  if ((DOSAGE_FORMS as readonly string[]).includes(cleaned)) {
    return cleaned as DosageForm;
  }
  for (const [form, patterns] of DOSAGE_FORM_RULES) {
    for (const pat of patterns) {
      const [, matched] = stripTokenPattern(cleaned, pat);
      if (matched) {
        return form;
      }
    }
  }
  return 'other';
}

function extractDosageForm(text: string, explicitForm?: string | null): [string, DosageForm | null] {
  let detected: DosageForm | null = null;
  let working = text;
  for (const [form, patterns] of DOSAGE_FORM_RULES) {
    for (const pat of patterns) {
      const [nextText, matched] = stripTokenPattern(working, pat);
      working = nextText;
      if (matched && detected === null) {
        detected = form;
      }
    }
  }
  const override = normalizeDosageForm(explicitForm);
  return [working, override ?? detected];
}

/** Map an explicit release label to the canonical ReleaseType enum. */
export function normalizeReleaseType(raw?: string | null): ReleaseType | null {
  if (!raw || !raw.trim()) {
    return null;
  }
  const cleaned = precleanText(raw);
  const upper = cleaned.toUpperCase();
  if ((RELEASE_TYPES as readonly string[]).includes(upper)) {
    return upper as ReleaseType;
  }
  for (const [rel, patterns] of RELEASE_TYPE_RULES) {
    for (const pat of patterns) {
      const [, matched] = stripTokenPattern(cleaned, pat);
      if (matched) {
        return rel;
      }
    }
  }
  return 'IR';
}

function extractReleaseType(
  text: string,
  explicitRelease?: string | null,
): [string, ReleaseType, boolean] {
  let detected: ReleaseType | null = null;
  let sawDtTabletModifier = false;
  let working = text;
  for (const [rel, patterns] of RELEASE_TYPE_RULES) {
    for (const pat of patterns) {
      const [nextText, matched] = stripTokenPattern(working, pat);
      working = nextText;
      if (matched) {
        if (detected === null) {
          detected = rel;
        }
        if (rel === 'DT') {
          sawDtTabletModifier = true;
        }
      }
    }
  }
  const override = normalizeReleaseType(explicitRelease);
  return [working, override ?? detected ?? 'IR', sawDtTabletModifier];
}

function protectCompoundUnits(text: string): string {
  let working = text.replace(
    PER_UNIT_RE,
    (_m, num: string | undefined, unit: string) => `/${(num ?? '').replace(/ /g, '')}${unit}`,
  );
  working = working.replace(PERCENT_RATIO_RE, (_m, num: string, ratioRaw: string) => {
    const ratio = ratioRaw.replace(/\s+/g, '');
    const token = ratio === 'w/v' ? '__PCT_WV__' : ratio === 'w/w' ? '__PCT_WW__' : '__PCT_VV__';
    return `${num}${token}`;
  });
  working = working.replace(
    CONC_SLASH_RE,
    (_m, num: string, unit: string, denomNum: string | undefined, denomUnit: string) =>
      `${num}${unit}__SLASH__${(denomNum ?? '').trim()}${denomUnit}`,
  );
  working = working.replace(
    TOPICAL_G_SLASH_RE,
    (_m, num: string, unit: string, denomUnit: string) => `${num}${unit}__SLASH__${denomUnit}`,
  );
  return working;
}

function formatStrengthMatch(match: RegExpMatchArray, dosageForm: DosageForm): string {
  const numRaw = match[1];
  const pctTok = match[2];
  const unitRaw = match[3];
  const denomNumRaw = match[4];
  const denomUnitRaw = match[5];

  if (pctTok) {
    const pctMap: Record<string, string> = {
      __PCT_WV__: '%w/v',
      __PCT_WW__: '%w/w',
      __PCT_VV__: '%v/v',
      '%': '%',
    };
    return `${formatDecimalStr(numRaw)}${pctMap[pctTok]}`;
  }

  let unit = unitRaw.toLowerCase();
  if (unit === 'ug' || unit === 'microgram' || unit === 'micrograms') {
    unit = 'mcg';
  } else if (unit === 'i.u.' || unit.startsWith('international')) {
    unit = 'iu';
  } else if (unit === 'gm' || unit === 'gms' || unit === 'gram' || unit === 'grams') {
    unit = 'g';
  }

  if (denomUnitRaw) {
    const denomUnit = denomUnitRaw === 'gm' ? 'g' : denomUnitRaw;
    let denomNum = denomNumRaw ? formatDecimalStr(denomNumRaw) : '';
    if (denomNum === '1') {
      denomNum = '';
    }
    return `${formatDecimalStr(numRaw)}${unit}/${denomNum}${denomUnit}`;
  }

  if (unit === 'g' && SOLID_DOSAGE_FORMS.has(dosageForm)) {
    return `${scaleBy1000(numRaw)}mg`;
  }

  return `${formatDecimalStr(numRaw)}${unit}`;
}

/** Normalize a standalone strength expression such as '50 mcg' or '0.5 g'. */
export function normalizeStrength(raw: string, dosageForm: DosageForm = 'tablet'): string {
  if (!raw || !raw.trim()) {
    return '';
  }
  const cleaned = protectCompoundUnits(precleanText(raw));
  const regex = new RegExp(STRENGTH_EXTRACT_SOURCE);
  const match = regex.exec(cleaned);
  if (!match) {
    return '';
  }
  return formatStrengthMatch(match, dosageForm);
}

function normalizeSingleSaltText(rawSalt: string): string {
  let text = precleanText(rawSalt);
  text = text.replace(/[\[\],;:]+/g, ' ');
  text = text.replace(/[()]+/g, ' ');
  text = text.replace(/\s*-\s*/g, '-');
  text = text.replace(/(?:^|\s)-+|-+(?=\s|$)/g, ' ');
  text = collapseWs(text);
  if (!text) {
    return '';
  }

  if (text in EXACT_SALT_SYNONYMS) {
    return EXACT_SALT_SYNONYMS[text];
  }

  const tokens = text
    .split(' ')
    .filter(Boolean)
    .map((tok) => TOKEN_SYNONYMS[tok] ?? tok);
  const joined = tokens.join(' ');
  return EXACT_SALT_SYNONYMS[joined] ?? joined;
}

/** Normalize a salt name to canonical WHO INN while retaining distinct salt forms/esters. */
export function normalizeSaltName(rawSalt: string): string {
  const working = rawSalt.trim();
  const parenMatch = PAREN_GROUP_RE.exec(working);
  if (parenMatch) {
    const outer = normalizeSingleSaltText(`${parenMatch[1]} ${parenMatch[3]}`);
    const inner = normalizeSingleSaltText(parenMatch[2]);
    if (outer && inner && outer === inner) {
      return outer;
    }
  }
  return normalizeSingleSaltText(working);
}

function compareSalts(a: NormalizedSalt, b: NormalizedSalt): number {
  if (a.canonicalSalt !== b.canonicalSalt) {
    return a.canonicalSalt < b.canonicalSalt ? -1 : 1;
  }
  if (a.strength !== b.strength) {
    return a.strength < b.strength ? -1 : 1;
  }
  return 0;
}

/** Return '+'-joined sorted unique canonical salt names in deterministic order. */
export function getSaltSignature(salts: readonly NormalizedSalt[]): string {
  const names = Array.from(new Set(salts.map((s) => s.canonicalSalt).filter(Boolean))).sort();
  return names.join('+');
}

/** Build composite 5-tuple exact match key. */
export function buildExactMatchKey(
  salts: readonly NormalizedSalt[],
  releaseType: ReleaseType,
  dosageForm: DosageForm,
): string {
  const sortedSalts = [...salts].sort(compareSalts);
  const tokens = sortedSalts.map((s) => (s.strength ? `${s.canonicalSalt}:${s.strength}` : s.canonicalSalt));
  return `${tokens.join('+')}|${releaseType}|${dosageForm}`;
}

function finalizeMedicine(
  salts: NormalizedSalt[],
  releaseType: ReleaseType,
  dosageForm: DosageForm,
): NormalizedMedicine {
  const sortedSalts = [...salts].sort(compareSalts);
  const exactMatchKey = buildExactMatchKey(sortedSalts, releaseType, dosageForm);
  const saltSignature = getSaltSignature(sortedSalts);
  const { isNti, ntiDrugs } = checkNti(sortedSalts.map((s) => s.canonicalSalt));
  return {
    salts: sortedSalts,
    releaseType,
    dosageForm,
    exactMatchKey,
    saltSignature,
    isNti,
    ntiDrugs,
  };
}

/** Normalize a raw medicine description into the deterministic 5-tuple representation. */
export function normalizeMedicine(raw: string, options: NormalizerOptions = {}): NormalizedMedicine {
  let working = precleanText(raw);
  let parsedForm: DosageForm | null;
  [working, parsedForm] = extractDosageForm(working, options.dosageForm);
  let finalRelease: ReleaseType;
  let sawDt: boolean;
  [working, finalRelease, sawDt] = extractReleaseType(working, options.releaseType);

  let finalForm: DosageForm;
  if (parsedForm !== null) {
    finalForm = parsedForm;
  } else if (sawDt || finalRelease === 'DT') {
    finalForm = 'tablet';
  } else {
    finalForm = 'other';
  }

  const protectedText = protectCompoundUnits(working);
  const segments = protectedText
    .split(FDC_SPLIT_RE)
    .map((s) => s.trim())
    .filter(Boolean);

  const extractGlobal = new RegExp(STRENGTH_EXTRACT_SOURCE, 'g');
  const parsedSegments: Array<[string, string[]]> = [];

  for (const seg of segments) {
    const matches = Array.from(seg.matchAll(extractGlobal));
    const strengths = matches.map((m) => formatStrengthMatch(m, finalForm));
    const saltText = seg.replace(extractGlobal, ' ');
    const saltName = normalizeSaltName(saltText);
    parsedSegments.push([saltName, strengths]);
  }

  let paired: NormalizedSalt[] = [];
  if (parsedSegments.length > 0 && parsedSegments.every(([salt, strs]) => Boolean(salt) && strs.length <= 1)) {
    paired = parsedSegments.map(([salt, strs]) => ({
      canonicalSalt: salt,
      strength: strs[0] ?? '',
    }));
  } else {
    const allSalts = parsedSegments.map(([salt]) => salt).filter(Boolean);
    const allStrengths = parsedSegments.flatMap(([, strs]) => strs);
    if (allSalts.length > 0 && allSalts.length === allStrengths.length) {
      paired = allSalts.map((salt, idx) => ({
        canonicalSalt: salt,
        strength: allStrengths[idx],
      }));
    } else {
      for (const [salt, strs] of parsedSegments) {
        if (salt) {
          paired.push({ canonicalSalt: salt, strength: strs[0] ?? '' });
        }
      }
    }
  }

  return finalizeMedicine(paired, finalRelease, finalForm);
}

/** Normalize already-structured salt/strength pairs from user verification chips. */
export function normalizeStructuredMedicine(
  salts: readonly StructuredSaltInput[],
  options: NormalizerOptions = {},
): NormalizedMedicine {
  const finalRelease = normalizeReleaseType(options.releaseType) ?? 'IR';
  const explicitForm = normalizeDosageForm(options.dosageForm);
  const finalForm: DosageForm = explicitForm ?? (finalRelease === 'DT' ? 'tablet' : 'other');

  const normalizedSalts: NormalizedSalt[] = [];
  for (const item of salts) {
    const canonicalSalt = normalizeSaltName(item.salt);
    if (!canonicalSalt) {
      continue;
    }
    const strength = normalizeStrength(item.strength, finalForm);
    normalizedSalts.push({ canonicalSalt, strength });
  }

  return finalizeMedicine(normalizedSalts, finalRelease, finalForm);
}
