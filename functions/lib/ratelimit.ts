export const RATE_LIMIT_MAX_SCANS = 8;
export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
export const GLOBAL_FREE_TIER_RPM = 12;
export const GLOBAL_RPM_WINDOW_MS = 60 * 1000;
const MAX_MEMORY_KEYS = 5000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

const memoryStore = new Map<string, number[]>();
let globalRpmTimestamps: number[] = [];

export function resetRateLimitStore(): void {
  memoryStore.clear();
  globalRpmTimestamps = [];
}

export function extractClientIp(headers: Headers): string {
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) {
    return cfIp;
  }
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || 'unknown';
}

/** Hash client IP with SHA-256 so raw IPs are never stored or logged. */
export async function hashClientIp(ip: string, salt = 'saltlens-rl'): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

interface EdgeCache {
  match(request: string | Request): Promise<Response | undefined>;
  put(request: string | Request, response: Response): Promise<void>;
}

function getDefaultEdgeCache(): EdgeCache | null {
  try {
    const maybeCaches = (globalThis as unknown as { caches?: { default?: EdgeCache } }).caches;
    if (maybeCaches && maybeCaches.default) {
      return maybeCaches.default;
    }
  } catch {
    // Ignore when Cache API is unavailable (e.g., Node/Vitest environment).
  }
  return null;
}

async function readTimestamps(ipHash: string): Promise<number[]> {
  const inMemory = memoryStore.get(ipHash);
  if (inMemory) {
    return inMemory;
  }

  const cache = getDefaultEdgeCache();
  if (!cache) {
    return [];
  }

  try {
    const cached = await cache.match(`https://ratelimit.saltlens.internal/v1/${ipHash}`);
    if (!cached) {
      return [];
    }
    const parsed = (await cached.json()) as unknown;
    return Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : [];
  } catch {
    return [];
  }
}

async function writeTimestamps(ipHash: string, timestamps: number[]): Promise<void> {
  if (memoryStore.size >= MAX_MEMORY_KEYS && !memoryStore.has(ipHash)) {
    const oldestKey = memoryStore.keys().next().value;
    if (oldestKey) {
      memoryStore.delete(oldestKey);
    }
  }
  memoryStore.set(ipHash, timestamps);

  const cache = getDefaultEdgeCache();
  if (!cache) {
    return;
  }

  try {
    const req = new Request(`https://ratelimit.saltlens.internal/v1/${ipHash}`);
    const res = new Response(JSON.stringify(timestamps), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `max-age=${Math.ceil(RATE_LIMIT_WINDOW_MS / 1000)}`,
      },
    });
    await cache.put(req, res);
  } catch {
    // Best-effort edge cache persistence; in-memory sliding window still guards this isolate.
  }
}

/**
 * Enforce an 8 scans/hour sliding-window limit keyed strictly by hashed IP.
 */
export async function checkAndIncrementRateLimit(
  headers: Headers,
  options?: {
    salt?: string;
    limit?: number;
    windowMs?: number;
    nowMs?: number;
  },
): Promise<RateLimitResult> {
  const limit = options?.limit ?? RATE_LIMIT_MAX_SCANS;
  const windowMs = options?.windowMs ?? RATE_LIMIT_WINDOW_MS;
  const now = options?.nowMs ?? Date.now();

  const ipHash = await hashClientIp(extractClientIp(headers), options?.salt ?? 'saltlens-rl');
  const existing = await readTimestamps(ipHash);
  const recent = existing.filter((ts) => ts > now - windowMs);

  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  const updated = [...recent, now];
  await writeTimestamps(ipHash, updated);
  return {
    allowed: true,
    remaining: Math.max(0, limit - updated.length),
    retryAfterSec: 0,
  };
}

/**
 * Guard against burst traffic exceeding Gemini Free Tier's 15 RPM project quota.
 */
export function checkGlobalFreeTierRpm(options?: {
  limit?: number;
  windowMs?: number;
  nowMs?: number;
}): RateLimitResult {
  const limit = options?.limit ?? GLOBAL_FREE_TIER_RPM;
  const windowMs = options?.windowMs ?? GLOBAL_RPM_WINDOW_MS;
  const now = options?.nowMs ?? Date.now();

  globalRpmTimestamps = globalRpmTimestamps.filter((ts) => ts > now - windowMs);
  if (globalRpmTimestamps.length >= limit) {
    const oldest = globalRpmTimestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  globalRpmTimestamps.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, limit - globalRpmTimestamps.length),
    retryAfterSec: 0,
  };
}
