import {
  Loader2,
  LocateFixed,
  MapPin,
  Search,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/useI18n.ts';
import {
  DEFAULT_NEIGHBOR_RADIUS_KM,
  findNearestKendrasByCoords,
  findNearestKendrasByPin,
  formatKendraDistanceLabel,
  type KendraSearchMode,
  type KendraWithDistance,
} from '../lib/geo.ts';

interface KendraLocatorProps {
  initialPin?: string;
  initialCoords?: [number, number] | null;
  onNearestChange?: (nearest: KendraWithDistance | null) => void;
}

export function KendraLocator({
  initialPin = '122001',
  initialCoords = null,
  onNearestChange,
}: KendraLocatorProps) {
  const { t, lang } = useI18n();
  const onNearestChangeRef = useRef(onNearestChange);
  onNearestChangeRef.current = onNearestChange;

  const validInitialPin = /^[1-9]\d{5}$/.test(initialPin.trim()) ? initialPin.trim() : '122001';
  const [pinInput, setPinInput] = useState(validInitialPin);
  const [searchedPin, setSearchedPin] = useState(validInitialPin);
  const [searchMode, setSearchMode] = useState<KendraSearchMode>(
    initialCoords ? 'gps' : 'pin',
  );
  const [lookupCounts, setLookupCounts] = useState({ exactCount: 0, neighborCount: 0 });
  const [kendras, setKendras] = useState<KendraWithDistance[]>([]);
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setNotice(null);
    setLocating(true);

    if (initialCoords) {
      findNearestKendrasByCoords(initialCoords[0], initialCoords[1], 12)
        .then((res) => {
          if (cancelled) return;
          setSearchMode('gps');
          setKendras(res.kendras);
          setLookupCounts({ exactCount: 0, neighborCount: res.kendras.length });
          onNearestChangeRef.current?.(res.kendras[0] ?? null);
        })
        .catch(() => {
          if (!cancelled) {
            setNotice(t.kendra.fetchErrorBanner);
          }
        })
        .finally(() => {
          if (!cancelled) setLocating(false);
        });
    } else {
      setPinInput(validInitialPin);
      findNearestKendrasByPin(validInitialPin, DEFAULT_NEIGHBOR_RADIUS_KM)
        .then((res) => {
          if (cancelled) return;
          setSearchMode('pin');
          setSearchedPin(validInitialPin);
          setKendras(res.kendras);
          setLookupCounts({
            exactCount: res.exactCount ?? res.kendras.filter((k) => k.isExactPinMatch).length,
            neighborCount: res.neighborCount ?? res.kendras.filter((k) => !k.isExactPinMatch).length,
          });
          onNearestChangeRef.current?.(res.kendras[0] ?? null);
        })
        .catch(() => {
          if (!cancelled) {
            setNotice(t.kendra.fetchErrorBanner);
          }
        })
        .finally(() => {
          if (!cancelled) setLocating(false);
        });
    }

    return () => {
      cancelled = true;
    };
    // Initial lookup fires on mount or explicit launch arguments; onNearestChange reads via ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validInitialPin, initialCoords?.[0], initialCoords?.[1]]);

  const handlePinSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.trim();
    if (!/^[1-9]\d{5}$/.test(cleaned)) {
      setNotice(t.kendra.pinError);
      return;
    }

    setNotice(null);
    setLocating(true);
    try {
      const res = await findNearestKendrasByPin(cleaned, DEFAULT_NEIGHBOR_RADIUS_KM);
      setSearchMode('pin');
      setSearchedPin(cleaned);
      setKendras(res.kendras);
      setLookupCounts({
        exactCount: res.exactCount ?? res.kendras.filter((k) => k.isExactPinMatch).length,
        neighborCount: res.neighborCount ?? res.kendras.filter((k) => !k.isExactPinMatch).length,
      });
      onNearestChangeRef.current?.(res.kendras[0] ?? null);
    } catch {
      setNotice(t.kendra.fetchErrorBanner);
    } finally {
      setLocating(false);
    }
  };

  const handleUseGps = () => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setNotice(t.kendra.gpsInsecure);
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
      setNotice(t.kendra.gpsError);
      return;
    }

    setNotice(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          // Coordinates stay strictly in browser RAM; never transmitted to /api/*.
          const res = await findNearestKendrasByCoords(
            pos.coords.latitude,
            pos.coords.longitude,
            12,
          );
          setSearchMode('gps');
          setKendras(res.kendras);
          setLookupCounts({ exactCount: 0, neighborCount: res.kendras.length });
          onNearestChangeRef.current?.(res.kendras[0] ?? null);
        } catch {
          setNotice(t.kendra.fetchErrorBanner);
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) {
          setNotice(t.kendra.gpsDenied);
        } else if (err.code === 3) {
          setNotice(t.kendra.gpsTimeout);
        } else {
          setNotice(t.kendra.gpsError);
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  };

  return (
    <section
      id="kendra-locator-section"
      className="rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-4 shadow-[0_1px_3px_rgba(36,31,25,0.05)] sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-extrabold tracking-[-0.02em] text-[#241F19]">
            <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#E3ECE6] text-[#1B5E53] ring-1 ring-[#B8CCC0]">
              <MapPin className="h-4 w-4" />
            </span>
            <span>{t.kendra.title}</span>
          </h2>
          <p className="mt-1 text-xs text-[#5A5144]">{t.kendra.privacyNote}</p>
        </div>
      </div>

      <form onSubmit={handlePinSearch} className="mt-3.5 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#857968]" />
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
            placeholder={t.kendra.pinPlaceholder}
            aria-label={t.kendra.pinPlaceholder}
            className="w-full rounded-xl border border-[#D4C5AC] bg-[#F1E8D7] py-2.5 pr-3 pl-9 font-mono text-sm text-[#241F19] transition placeholder:text-[#857968] focus:border-[#1B5E53] focus:bg-[#FAF5EB] focus:ring-2 focus:ring-[#1B5E53]/15 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={locating}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1B5E53] px-4 py-2.5 text-xs font-semibold text-[#FAF5EB] shadow-xs transition hover:bg-[#144940] active:scale-[0.98] disabled:bg-[#D8CBB6] disabled:text-[#6E6354]"
        >
          <span>{t.kendra.searchPin}</span>
        </button>
        <button
          type="button"
          disabled={locating}
          onClick={handleUseGps}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7] px-4 py-2.5 text-xs font-semibold text-[#241F19] shadow-2xs transition hover:border-[#CBBBA0] hover:bg-[#E6DAC4] active:scale-[0.98] disabled:opacity-60"
        >
          {locating ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#1B5E53]" />
          ) : (
            <LocateFixed className="h-4 w-4 text-[#1B5E53]" />
          )}
          <span>{locating ? t.kendra.locating : t.kendra.useGps}</span>
        </button>
      </form>

      {notice && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-[#D9BE8E] bg-[#F3E7CE] px-3.5 py-2 text-xs font-medium text-[#6A460A]"
        >
          {notice}
        </div>
      )}

      {kendras.length > 0 && (
        <p className="mt-4 text-xs font-medium text-[#5A5144]">
          {searchMode === 'gps'
            ? t.kendra.gpsSummary.replace('{count}', String(kendras.length))
            : t.kendra.pinSummary
                .replace('{exact}', String(lookupCounts.exactCount))
                .replace('{pin}', searchedPin)
                .replace('{nearby}', String(lookupCounts.neighborCount))
                .replace('{radius}', String(DEFAULT_NEIGHBOR_RADIUS_KM))}
        </p>
      )}

      <div className="mt-2.5 grid max-h-[540px] grid-cols-1 gap-3 overflow-y-auto pr-1 md:grid-cols-2">
        {kendras.map((k, idx) => {
          const isExact = searchMode === 'pin' && Boolean(k.isExactPinMatch);
          return (
              <article
              key={k.kendra_code}
              className={`rounded-xl border p-3.5 transition ${
                isExact
                  ? 'border-[#B8CCC0] bg-[#FAF5EB] shadow-2xs'
                  : 'border-[#DDD0BA] bg-[#F1E8D7]/75'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-start gap-2">
                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-[#FAF5EB] ${
                        isExact || searchMode === 'gps' ? 'bg-[#1B5E53]' : 'bg-[#4E7A70]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <h3 className="text-sm leading-snug font-bold text-[#241F19]">{k.name}</h3>
                  </div>
                  <p className="mt-1 font-mono text-[11px] font-semibold text-[#1B5E53]">
                    {k.kendra_code} · PIN {k.pin}
                  </p>
                  <p className="mt-0.5 line-clamp-2 text-xs text-[#5A5144]">{k.address}</p>
                </div>
                <span
                  className={`shrink-0 tabular-nums rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${
                    isExact
                      ? 'bg-[#E3ECE6] text-[#1B5E53] ring-[#B8CCC0]'
                      : 'bg-[#FAF5EB] text-[#241F19] ring-[#DDD0BA]'
                  }`}
                >
                  {formatKendraDistanceLabel(k, searchMode, searchedPin, lang)}
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
