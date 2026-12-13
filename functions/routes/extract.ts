import { Hono } from 'hono';
import { z } from 'zod';
import { findBrandCandidates } from '../lib/db_queries.ts';
import type { ApiBindings } from '../lib/env.ts';
import { extractPrescriptionWithGemini, stripDataUrlPrefix } from '../lib/gemini.ts';
import { checkAndIncrementRateLimit, extractClientIp } from '../lib/ratelimit.ts';
import { verifyTurnstileToken } from '../lib/turnstile.ts';
import type { ExtractedMedicineItem } from '../../shared/types.ts';

export const MAX_EXTRACT_PAYLOAD_BYTES = Math.floor(1.5 * 1024 * 1024);

const ExtractRequestSchema = z.object({
  imageBase64: z.string().trim().min(1),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  turnstileToken: z.string().optional(),
});

export const extractRoutes = new Hono<{ Bindings: ApiBindings }>();

extractRoutes.post('/', async (c) => {
  const contentLengthHeader = c.req.header('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > MAX_EXTRACT_PAYLOAD_BYTES) {
      return c.json({ ok: false, error: 'Payload exceeds 1.5 MB limit.' }, 413);
    }
  }

  const rawBuffer = await c.req.arrayBuffer();
  if (rawBuffer.byteLength > MAX_EXTRACT_PAYLOAD_BYTES) {
    return c.json({ ok: false, error: 'Payload exceeds 1.5 MB limit.' }, 413);
  }

  let bodyJson: unknown;
  try {
    bodyJson = JSON.parse(new TextDecoder().decode(rawBuffer));
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON request body.' }, 400);
  }

  const parsedBody = ExtractRequestSchema.safeParse(bodyJson);
  if (!parsedBody.success) {
    return c.json({ ok: false, error: 'Invalid extract request payload.' }, 400);
  }

  const remoteIp = extractClientIp(c.req.raw.headers);
  const turnstile = await verifyTurnstileToken({
    token: parsedBody.data.turnstileToken,
    secret: c.env.TURNSTILE_SECRET_KEY,
    environment: c.env.ENVIRONMENT,
    remoteIp,
  });
  if (!turnstile.ok) {
    return c.json({ ok: false, error: turnstile.error ?? 'Bot verification failed.' }, 403);
  }

  const rateLimit = await checkAndIncrementRateLimit(c.req.raw.headers, {
    salt: c.env.TURNSTILE_SECRET_KEY || 'saltlens-rl',
  });
  if (!rateLimit.allowed) {
    c.header('Retry-After', String(rateLimit.retryAfterSec));
    return c.json(
      { ok: false, error: 'Rate limit exceeded (8 scans/hour). Please try again later.' },
      429,
    );
  }

  const apiKey = c.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return c.json({ ok: false, error: 'Gemini extraction key is not configured.' }, 503);
  }

  const { base64, detectedMimeType } = stripDataUrlPrefix(parsedBody.data.imageBase64);
  const mimeType = (parsedBody.data.mimeType ?? detectedMimeType ?? 'image/jpeg') as
    | 'image/jpeg'
    | 'image/png'
    | 'image/webp';

  let extractedItems;
  try {
    extractedItems = await extractPrescriptionWithGemini({
      apiKey,
      imageBase64: base64,
      mimeType,
    });
  } catch {
    return c.json({ ok: false, error: 'Failed to extract medicines from prescription image.' }, 502);
  }

  const itemsWithCandidates: ExtractedMedicineItem[] = await Promise.all(
    extractedItems.map(async (item) => {
      const candidates = await findBrandCandidates(c.env.DB, item.brandName, item.saltText, 3);
      return {
        ...item,
        candidates,
      };
    }),
  );

  return c.json({ ok: true, items: itemsWithCandidates });
});
