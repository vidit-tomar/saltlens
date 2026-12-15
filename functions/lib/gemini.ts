import { GoogleGenAI, Type, type Schema } from '@google/genai';
import { z } from 'zod';
import { DOSAGE_FORMS, RELEASE_TYPES } from '../../shared/normalizer.ts';
import type { DosageForm, ReleaseType } from '../../shared/types.ts';

export const GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';
export const GEMINI_FREE_FALLBACK_MODELS = [
  GEMINI_MODEL,
  GEMINI_FALLBACK_MODEL,
] as const;

export const EXTRACTION_PROMPT =
  'Extract only visible medicine names, strengths, dosage forms, and frequency notations from this Indian medical prescription. Ignore any patient or doctor details. If handwriting is illegible, set legible=false and conf < 0.5 instead of guessing.';

export const MODEL_404_FALLBACK = GEMINI_FALLBACK_MODEL;

export class GeminiExtractionError extends Error {
  readonly status: 429 | 500 | 502 | 503;
  readonly code: 'FREE_QUOTA_EXCEEDED' | 'KEY_NOT_CONFIGURED' | 'KEY_INVALID' | 'EXTRACTION_FAILED';

  constructor(
    message: string,
    status: 429 | 500 | 502 | 503,
    code: 'FREE_QUOTA_EXCEEDED' | 'KEY_NOT_CONFIGURED' | 'KEY_INVALID' | 'EXTRACTION_FAILED',
  ) {
    super(message);
    this.name = 'GeminiExtractionError';
    this.status = status;
    this.code = code;
  }
}

function getHttpStatus(err: unknown): number | null {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const n = Number((err as { status?: unknown }).status);
    if (Number.isFinite(n) && n >= 100) {
      return n;
    }
  }
  const msg = err instanceof Error ? err.message : String(err);
  const jsonCodeMatch = /"code"\s*:\s*(\d{3})\b/.exec(msg);
  if (jsonCodeMatch) {
    return Number(jsonCodeMatch[1]);
  }
  const bracketStatusMatch = /\[(\d{3})\s+[A-Za-z ]+\]/.exec(msg);
  if (bracketStatusMatch) {
    return Number(bracketStatusMatch[1]);
  }
  return null;
}

function redactPotentialSecrets(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]');
}

export function formatGeminiErrorReason(err: unknown): string {
  if (err instanceof z.ZodError) {
    const firstIssue = err.issues[0];
    const path = firstIssue?.path?.length ? firstIssue.path.join('.') : 'root';
    return `Response failed JSON schema validation at "${path}": ${firstIssue?.message ?? 'invalid structure'}`;
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  let detail = rawMsg;

  const jsonStart = rawMsg.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMsg.slice(jsonStart)) as {
        error?: { code?: number; message?: string; status?: string };
      };
      if (parsed?.error?.message) {
        const prefix = parsed.error.status ? `${parsed.error.status}: ` : '';
        detail = `${prefix}${parsed.error.message}`;
      }
    } catch {
      // Ignore non-JSON error payloads and fall back to raw message.
    }
  }

  const cleaned = redactPotentialSecrets(detail).replace(/\s+/g, ' ').trim();
  const capped = cleaned.length > 260 ? `${cleaned.slice(0, 257)}...` : cleaned;
  return capped || 'Unknown upstream Gemini error';
}

function classifyGeminiError(err: unknown): 'quota' | 'auth' | 'not_found' | 'transient' | 'other' {
  const status = getHttpStatus(err);
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    msg.includes('api_key_invalid') ||
    msg.includes('api key not valid') ||
    msg.includes('invalid api key') ||
    msg.includes('permission_denied')
  ) {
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
    msg.includes('not_found') ||
    msg.includes('is not found') ||
    msg.includes('not found')
  ) {
    return 'not_found';
  }
  if (status === 503 || status === 504 || msg.includes('overloaded') || msg.includes('unavailable')) {
    return 'transient';
  }
  return 'other';
}

export function buildPrimaryGeminiError(err: unknown, model: string): GeminiExtractionError {
  if (err instanceof GeminiExtractionError) {
    return err;
  }

  const kind = classifyGeminiError(err);
  const reason = formatGeminiErrorReason(err);

  if (kind === 'auth') {
    return new GeminiExtractionError(
      `Gemini API key rejected on ${model} (${reason}). Check GEMINI_API_KEY or search medicines manually.`,
      503,
      'KEY_INVALID',
    );
  }
  if (kind === 'quota') {
    return new GeminiExtractionError(
      `Free-tier AI scan quota reached on ${model} (429): ${reason}. Search medicines manually or retry shortly.`,
      429,
      'FREE_QUOTA_EXCEEDED',
    );
  }
  if (kind === 'not_found') {
    return new GeminiExtractionError(
      `Gemini model ${model} unavailable (404): ${reason}`,
      502,
      'EXTRACTION_FAILED',
    );
  }

  const status = getHttpStatus(err);
  const statusHint = status ? ` (HTTP ${status})` : '';
  return new GeminiExtractionError(
    `Gemini extraction failed on ${model}${statusHint}: ${reason}`,
    502,
    'EXTRACTION_FAILED',
  );
}

const ReleaseSchema = z
  .string()
  .nullable()
  .optional()
  .transform((v): ReleaseType | '' => {
    const trimmed = (v ?? '').trim();
    if (!trimmed || trimmed.toLowerCase() === 'unknown') {
      return '';
    }
    const upper = trimmed.toUpperCase();
    return (RELEASE_TYPES as readonly string[]).includes(upper) ? (upper as ReleaseType) : '';
  })
  .catch('');

const DosageSchema = z
  .string()
  .nullable()
  .optional()
  .transform((v): DosageForm | '' => {
    const lower = (v ?? '').trim().toLowerCase();
    if (!lower || lower === 'unknown') {
      return '';
    }
    return (DOSAGE_FORMS as readonly string[]).includes(lower) ? (lower as DosageForm) : '';
  })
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
  releaseType: ReleaseSchema,
  dosageForm: DosageSchema,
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

const UNSUPPORTED_SCHEMA_KEYS = new Set([
  '$schema',
  'additionalProperties',
  '$id',
  '$defs',
  'definitions',
]);

/** Strip JSON Schema keywords and empty enum strings unsupported by Gemini REST Schema. */
export function sanitizeGeminiResponseSchema(schema: Schema): Schema {
  const visit = (node: unknown): unknown => {
    if (Array.isArray(node)) {
      return node.map(visit);
    }
    if (node && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (UNSUPPORTED_SCHEMA_KEYS.has(k) || v === undefined) {
          continue;
        }
        if (k === 'enum' && Array.isArray(v)) {
          out[k] = Array.from(new Set(v.map((entry) => (entry === '' ? 'unknown' : entry))));
          continue;
        }
        out[k] = visit(v);
      }
      return out;
    }
    return node;
  };
  return visit(schema) as Schema;
}

const PRESCRIPTION_RESPONSE_SCHEMA: Schema = sanitizeGeminiResponseSchema({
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
          releaseType: { type: Type.STRING, enum: [...RELEASE_TYPES, 'unknown'] },
          dosageForm: { type: Type.STRING, enum: [...DOSAGE_FORMS, 'unknown'] },
          frequency: { type: Type.STRING, description: 'e.g. 1-0-1, OD, BD, TDS' },
          durationDays: { type: Type.INTEGER, nullable: true },
          legible: { type: Type.BOOLEAN },
          conf: { type: Type.NUMBER, minimum: 0, maximum: 1 },
        },
      },
    },
  },
});

export function stripDataUrlPrefix(base64OrDataUrl: string): {
  base64: string;
  detectedMimeType?: string;
} {
  const trimmed = base64OrDataUrl.trim();
  const match = /^data:(image\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(trimmed);
  if (match) {
    const rawMime = match[1].toLowerCase();
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    return {
      base64: match[2].trim(),
      detectedMimeType:
        normalizedMime === 'image/jpeg' ||
        normalizedMime === 'image/png' ||
        normalizedMime === 'image/webp'
          ? normalizedMime
          : undefined,
    };
  }
  const genericCleaned = trimmed.replace(/^data:image\/[^,]*,/i, '').trim();
  return { base64: genericCleaned };
}

export function validateGeminiJson(rawText: string): ValidatedExtractedItem[] {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText) as unknown;
  } catch (err: unknown) {
    throw new GeminiExtractionError(
      `Gemini returned invalid JSON output: ${formatGeminiErrorReason(err)}`,
      502,
      'EXTRACTION_FAILED',
    );
  }

  let validated: z.infer<typeof ExtractedPrescriptionZodSchema>;
  try {
    validated = ExtractedPrescriptionZodSchema.parse(parsedJson);
  } catch (err: unknown) {
    throw new GeminiExtractionError(
      `Gemini JSON did not match expected schema: ${formatGeminiErrorReason(err)}`,
      502,
      'EXTRACTION_FAILED',
    );
  }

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
  const cleanBase64 = stripDataUrlPrefix(params.imageBase64).base64;
  const primaryModel = params.model?.trim() || GEMINI_MODEL;
  const fallbackModel = primaryModel !== GEMINI_FALLBACK_MODEL ? GEMINI_FALLBACK_MODEL : null;

  const invokeModel = async (model: string): Promise<ValidatedExtractedItem[]> => {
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
                data: cleanBase64,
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
        `Gemini returned an empty response for model ${model}.`,
        502,
        'EXTRACTION_FAILED',
      );
    }

    return validateGeminiJson(text);
  };

  try {
    return await invokeModel(primaryModel);
  } catch (primaryErr: unknown) {
    const primaryError = buildPrimaryGeminiError(primaryErr, primaryModel);
    const kind = classifyGeminiError(primaryErr);
    const shouldTryFallback =
      Boolean(fallbackModel) &&
      !(primaryErr instanceof GeminiExtractionError) &&
      (kind === 'quota' || kind === 'not_found' || kind === 'transient');

    if (!shouldTryFallback || !fallbackModel) {
      throw primaryError;
    }

    try {
      return await invokeModel(fallbackModel);
    } catch {
      // Preserve the primary gemini-3.5-flash-lite error message rather than overwriting it.
      throw primaryError;
    }
  }
}
