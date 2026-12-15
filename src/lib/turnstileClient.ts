interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ): string;
  remove?(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_ID = 'cf-turnstile-script';
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

/**
 * Prefer build-time VITE_TURNSTILE_SITE_KEY, then non-test runtime config,
 * and fall back to Cloudflare's dummy test key strictly in Vite DEV mode.
 */
export function resolveTurnstileSiteKey(options: {
  viteSiteKey?: string;
  runtimeSiteKey?: string;
  isDev: boolean;
}): string {
  const viteKey = options.viteSiteKey?.trim() ?? '';
  if (viteKey) {
    return viteKey;
  }

  const runtimeKey = options.runtimeSiteKey?.trim() ?? '';
  if (runtimeKey && runtimeKey !== TURNSTILE_TEST_SITE_KEY) {
    return runtimeKey;
  }

  return options.isDev ? TURNSTILE_TEST_SITE_KEY : '';
}

export function loadTurnstileScript(): Promise<TurnstileApi> {
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }

  return new Promise((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => {
        if (window.turnstile) resolve(window.turnstile);
        else reject(new Error('Turnstile failed to initialize.'));
      });
      existing.addEventListener('error', () => reject(new Error('Turnstile script failed to load.')));
      return;
    }

    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.turnstile) resolve(window.turnstile);
      else reject(new Error('Turnstile failed to initialize.'));
    };
    script.onerror = () => reject(new Error('Turnstile script failed to load.'));
    document.head.appendChild(script);
  });
}
