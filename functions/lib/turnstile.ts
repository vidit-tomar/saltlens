export interface TurnstileVerificationResult {
  ok: boolean;
  bypassed?: boolean;
  error?: string;
}

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Verify a Cloudflare Turnstile token server-side.
 * Bypass is strictly restricted to ENVIRONMENT === 'local'.
 */
export async function verifyTurnstileToken(params: {
  token?: string;
  secret?: string;
  environment?: string;
  remoteIp?: string;
}): Promise<TurnstileVerificationResult> {
  if (params.environment === 'local') {
    return { ok: true, bypassed: true };
  }

  const token = params.token?.trim();
  if (!token) {
    return { ok: false, error: 'Turnstile verification token is required.' };
  }

  const secret = params.secret?.trim();
  if (!secret) {
    return { ok: false, error: 'Turnstile secret is not configured.' };
  }

  const form = new URLSearchParams({
    secret,
    response: token,
  });
  if (params.remoteIp && params.remoteIp !== 'unknown') {
    form.set('remoteip', params.remoteIp);
  }

  try {
    const resp = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    if (!resp.ok) {
      return { ok: false, error: 'Turnstile verification service unavailable.' };
    }
    const payload = (await resp.json()) as { success?: boolean };
    if (!payload.success) {
      return { ok: false, error: 'Bot verification failed.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Turnstile verification request failed.' };
  }
}
