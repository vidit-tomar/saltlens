import type { D1Database } from '@cloudflare/workers-types';

export interface ApiBindings {
  DB: D1Database;
  TURNSTILE_SITE_KEY: string;
  DATA_AS_ON_DATE: string;
  ENVIRONMENT?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  TURNSTILE_SECRET_KEY?: string;
}
