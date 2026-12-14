import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { z } from 'zod';
import { DOSAGE_FORMS, RELEASE_TYPES } from '../../shared/normalizer.ts';
import type { DosageForm, ReleaseType } from '../../shared/types.ts';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_FREE_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
] as const;

export const EXTRACTION_PROMPT =
  'Extract only visible medicine names, strengths, dosage forms, and frequency notations from this Indian medical prescription. Ignore any patient or doctor details. If handwriting is illegible, set legible=false and conf < 0.5 instead of guessing.';

export class GeminiExtractionError extends Error {
  readonly status: 429 | 502 | 503;
  readonly code: 'FREE_QUOTA_EXCEEDED' | 'KEY_INVALID' | 'EXTRACTION_FAILED';

  constructor(
    message: string,
    status: 429 | 502 | 503,
    code: 'FREE_QUOTA_EXCEEDED' | 'KEY_INVALID' | 'EXTRACTION_FAILED',
  ) {
    super(message);
    this.name = 'GeminiExtractionError';
    this.status = status;
    this.code = code;
  }
}

function classifyGeminiError(err: unknown): 'quota' | 'auth' | 'transient' | 'other' {
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();

  if (status === 401 || status === 403 || msg.includes('api_key_invalid') || msg.includes('api key not valid')) {
    return 'auth';
  }
  if (
    status === 429 ||
    msg.includes('429') ||
    msg.includes('resource_exhausted') ||
    msg.includes('quota') ||
    msg.includes('rate limit')
  ) {
    return 'quota';
  }
  if (
    status === 404 ||
    status === 503 ||
    msg.includes('not found') ||
    msg.includes('overloaded') ||
    msg.includes('unavailable')
  ) {
    return 'transient';
  }
  return 'other';
}

function buildModelCandidates(preferredModel?: string): string[] {
  const preferred = preferredModel?.trim();
  if (!preferred) {
    return [...GEMINI_FREE_FALLBACK_MODELS];
  }
  const rest = GEMINI_FREE_FALLBACK_MODELS.filter((m) => m !== preferred);
  return [preferred, ...rest];
}

const ReleaseSchema = z.enum(['IR', 'SR', 'ER', 'CR', 'DR', 'DT', '']).catch('');
const DosageSchema = z
  .enum([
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
    '',
  ])
  .catch('');

const nullableText = z
  .string()
  .nullable()
  .optional()
  .transform((v) => (v ?? '').trim());

export const ExtractedItemZodSchema = z.object({
  brandName: nullableText,
  saltText: nullableText,
  strength: nullableText,
  releaseType: ReleaseSchema.nullable().optional().transform((v) => v ?? ''),
  dosageForm: DosageSchema.nullable().optional().transform((v) => v ?? ''),
  frequency: nullableText,
  durationDays: z.number().int().positive().nullable().optional().catch(null).default(null),
  legible: z.boolean().catch(true),
  conf: z.number().min(0).max(1).catch(0.5),
});

export const ExtractedPrescriptionZodSchema = z.object({
  items: z.array(ExtractedItemZodSchema).max(30),
});

export type ValidatedExtractedItem = z.infer<typeof ExtractedItemZodSchema> & {
  releaseType: ReleaseType | '';
  dosageForm: DosageForm | '';
  needsManualCheck: boolean;
};

const PRESCRIPTION_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['items'],
  properties: {
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ['brandName', 'saltText', 'strength', 'releaseType', 'dosageForm', 'frequency', 'legible', 'conf'],
        properties: {
          brandName: { type: Type.STRING, description: 'Printed or handwritten brand name if visible' },
          saltText: { type: Type.STRING, description: 'Generic salt names if visible' },
          strength: { type: Type.STRING, description: 'Strength with units e.g. 40 mg, 500 mcg' },
          releaseType: { type: Type.STRING, enum: [...RELEASE_TYPES, ''] },
          dosageForm: { type: Type.STRING, enum: [...DOSAGE_FORMS, ''] },
          frequency: { type: Type.STRING, description: 'e.g. 1-0-1, OD, BD, TDS' },
          durationDays: { type: Type.INTEGER, nullable: true },
          legible: { type: Type.BOOLEAN },
          conf: { type: Type.NUMBER, minimum: 0, maximum: 1 },
        },
      },
    },
  },
};

export function stripDataUrlPrefix(base64OrDataUrl: string): {
  base64: string;
  detectedMimeType?: string;
} {
  const trimmed = base64OrDataUrl.trim();
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,(.+)$/i.exec(trimmed);
  if (!match) {
    return { base64: trimmed };
  }
  const normalizedMime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  return { base64: match[2].trim(), detectedMimeType: normalizedMime };
}

export function validateGeminiJson(rawText: string): ValidatedExtractedItem[] {
  const parsedJson = JSON.parse(rawText) as unknown;
  const validated = ExtractedPrescriptionZodSchema.parse(parsedJson);

  return validated.items.map((item) => {
    // Enforce safety guardrail: illegible items always carry conf < 0.5 and manual check flag.
    const clampedConf = item.legible ? item.conf : Math.min(item.conf, 0.49);
    const needsManualCheck = !item.legible || clampedConf < 0.75;
    return {
      ...item,
      conf: Number(clampedConf.toFixed(3)),
      needsManualCheck,
    };
  });
}

export async function extractPrescriptionWithGemini(params: {
  apiKey: string;
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  model?: string;
}): Promise<ValidatedExtractedItem[]> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey });
  const candidates = buildModelCandidates(params.model);
  let sawQuotaExhaustion = false;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              { text: EXTRACTION_PROMPT },
              {
                inlineData: {
                  mimeType: params.mimeType,
                  data: params.imageBase64,
                },
              },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: PRESCRIPTION_RESPONSE_SCHEMA,
          maxOutputTokens: 2048,
          temperature: 0.1,
        },
      });

      const text = response.text?.trim();
      if (!text) {
        throw new GeminiExtractionError(
          'Empty response from Gemini extraction.',
          502,
          'EXTRACTION_FAILED',
        );
      }

      return validateGeminiJson(text);
    } catch (err: unknown) {
      const kind = classifyGeminiError(err);
      if (kind === 'auth') {
        throw new GeminiExtractionError(
          'Gemini free-tier API key is invalid or unauthorized.',
          503,
          'KEY_INVALID',
        );
      }
      if (kind === 'quota' || kind === 'transient') {
        if (kind === 'quota') sawQuotaExhaustion = true;
        if (i < candidates.length - 1) {
          continue;
        }
        if (sawQuotaExhaustion) {
          throw new GeminiExtractionError(
            'Free AI scan quota reached for now. Search medicines manually (zero AI quota) or retry shortly.',
            429,
            'FREE_QUOTA_EXCEEDED',
          );
        }
      }
      if (err instanceof GeminiExtractionError) {
        throw err;
      }
      throw new GeminiExtractionError(
        'Failed to extract medicines from prescription image.',
        502,
        'EXTRACTION_FAILED',
      );
    }
  }

  throw new GeminiExtractionError(
    'Failed to extract medicines from prescription image.',
    502,
    'EXTRACTION_FAILED',
  );
}
