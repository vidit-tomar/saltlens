import {
  ArrowRight,
  Camera,
  Loader2,
  LocateFixed,
  Lock,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SearchBrandResult, SearchResponse } from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';

export interface OpenKendraParams {
  initialPin?: string;
  initialCoords?: [number, number] | null;
}

interface UploadHomeProps {
  dataAsOn: string;
  onSelectPhoto: (file: File) => void;
  onProceedWithSearch: (brands: SearchBrandResult[]) => void;
  onOpenKendras: (params?: OpenKendraParams) => void;
}

const QUICK_SAMPLE_QUERIES = ['Telma 40', 'Glycomet 500 SR', 'Thyronorm'] as const;

export function UploadHome({
  dataAsOn,
  onSelectPhoto,
  onProceedWithSearch,
  onOpenKendras,
}: UploadHomeProps) {
  const { t } = useI18n();
  const [consentChecked, setConsentChecked] = useState(false);
  const [draggingOver, setDraggingOver] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchBrandResult[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searchTouched, setSearchTouched] = useState(false);
  const [queuedBrands, setQueuedBrands] = useState<SearchBrandResult[]>([]);
  const [kendraPin, setKendraPin] = useState('');
  const [gpsLocating, setGpsLocating] = useState(false);
  const [kendraNotice, setKendraNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;
      if (!isTyping) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setDropdownOpen(false);
      setActiveIndex(-1);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchTouched(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setResults([]);
          setDropdownOpen(false);
          return;
        }
        const data = (await res.json()) as SearchResponse;
        const nextResults = data.results ?? [];
        setResults(nextResults);
        setDropdownOpen(nextResults.length > 0);
        setActiveIndex(nextResults.length > 0 ? 0 : -1);
      } catch {
        if (!controller.signal.aborted) {
          setResults([]);
          setDropdownOpen(false);
          setActiveIndex(-1);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 150);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!consentChecked || !file) return;
    onSelectPhoto(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDraggingOver(false);
    if (!consentChecked) return;
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      onSelectPhoto(file);
    }
  };

  const addBrand = (brand: SearchBrandResult) => {
    setQueuedBrands((prev) =>
      prev.some((b) => b.id === brand.id) ? prev : [...prev, brand],
    );
    setQuery('');
    setResults([]);
    setDropdownOpen(false);
    setActiveIndex(-1);
    setSearchTouched(false);
  };

  const removeQueued = (id: number) => {
    setQueuedBrands((prev) => prev.filter((b) => b.id !== id));
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (results.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setDropdownOpen(true);
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setDropdownOpen(true);
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && dropdownOpen && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      addBrand(results[activeIndex]);
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
      setActiveIndex(-1);
    }
  };

  const handleHomeKendraSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = kendraPin.trim();
    if (!cleaned) {
      setKendraNotice(null);
      onOpenKendras({ initialPin: '122001' });
      return;
    }
    if (!/^[1-9]\d{5}$/.test(cleaned)) {
      setKendraNotice(t.kendra.pinError);
      return;
    }
    setKendraNotice(null);
    onOpenKendras({ initialPin: cleaned });
  };

  const handleHomeUseGps = () => {
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setKendraNotice(t.kendra.gpsInsecure);
      return;
    }
    if (typeof navigator === 'undefined' || !('geolocation' in navigator) || !navigator.geolocation) {
      setKendraNotice(t.kendra.gpsError);
      return;
    }
    setKendraNotice(null);
    setGpsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLocating(false);
        onOpenKendras({
          initialCoords: [pos.coords.latitude, pos.coords.longitude],
        });
      },
      (err) => {
        setGpsLocating(false);
        if (err.code === 1) {
          setKendraNotice(t.kendra.gpsDenied);
        } else if (err.code === 3) {
          setKendraNotice(t.kendra.gpsTimeout);
        } else {
          setKendraNotice(t.kendra.gpsError);
        }
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Top Privacy & Non-Commercial Pill */}
      <div className="flex justify-center">
        <div className="inline-flex flex-col items-center justify-center gap-0.5 rounded-2xl border border-[#B8CCC0] bg-[#E3ECE6] px-3.5 py-1.5 text-center text-[11px] font-semibold text-[#1B5E53] sm:flex-row sm:gap-2 sm:rounded-full sm:py-1">
          <div className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>{t.home.trustBanner}</span>
          </div>
          <span className="text-[10px] font-medium text-[#1B5E53]/85 sm:hidden">
            {t.app.badge}
          </span>
        </div>
      </div>

      {/* Editorial Hero */}
      <div className="text-center">
        <h1 className="text-xl font-extrabold tracking-[-0.03em] text-[#241F19] sm:text-[28px] sm:leading-tight">
          {t.home.heroTitle}
        </h1>
        <p className="mx-auto mt-1.5 max-w-2xl text-xs leading-relaxed text-[#5A5144] sm:text-sm">
          {t.home.heroSubtitle}
        </p>
      </div>

      {/* Side-by-side 2-column primary section on mobile & desktop */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-5">
        {/* Left Card: Upload Prescription (gated strictly by 18+ DPDP Consent) */}
        <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-3 shadow-[0_1px_3px_rgba(36,31,25,0.05)] transition hover:border-[#CBBBA0] sm:p-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E3ECE6] text-[#1B5E53] ring-1 ring-[#B8CCC0] sm:h-8 sm:w-8">
                <Camera className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
              <h2 className="text-xs font-bold tracking-[-0.01em] text-[#241F19] sm:text-base">
                {t.home.uploadTitle}
              </h2>
            </div>

            <div
              className={`mt-3 rounded-xl border p-2 transition-colors sm:p-3 ${
                consentChecked
                  ? 'border-[#B8CCC0] bg-[#E3ECE6]'
                  : 'border-[#DDD0BA] bg-[#F1E8D7]'
              }`}
            >
              <label className="flex cursor-pointer items-start gap-2 text-[10px] leading-snug text-[#241F19] sm:text-xs sm:leading-relaxed">
                <input
                  id="dpdp-consent"
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="sl-checkbox mt-0.5 h-3.5 w-3.5 shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B5E53] sm:h-4 sm:w-4"
                />
                <span>{t.home.consentLabel}</span>
              </label>
            </div>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (consentChecked) setDraggingOver(true);
            }}
            onDragLeave={() => setDraggingOver(false)}
            onDrop={handleDrop}
            className={`mt-3 rounded-xl border border-dashed p-2 transition sm:p-2.5 ${
              !consentChecked
                ? 'border-[#D5C7B0] bg-[#F1E8D7]/80'
                : draggingOver
                  ? 'border-[#1B5E53] bg-[#DCE8DF]'
                  : 'border-[#A2BFB0] bg-[#EBF2ED]'
            }`}
          >
            {/* Single input without capture attribute so mobile OS natively offers Camera or Files/Gallery */}
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              disabled={!consentChecked}
              onChange={handleFileChange}
              aria-label={t.home.uploadCta}
              className="sr-only"
            />

            <button
              type="button"
              disabled={!consentChecked}
              onClick={() => fileInputRef.current?.click()}
              className={`flex w-full items-center justify-center gap-1.5 rounded-lg px-2.5 py-2.5 text-center text-xs font-semibold transition active:scale-[0.99] sm:px-4 sm:py-2.5 sm:text-sm ${
                consentChecked
                  ? 'bg-[#1B5E53] text-[#FAF5EB] shadow-xs hover:bg-[#144940]'
                  : 'cursor-not-allowed bg-[#E1D4BE] text-[#6E6354]'
              }`}
            >
              {consentChecked ? (
                <UploadCloud className="h-4 w-4 shrink-0" />
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{t.home.uploadCta}</span>
            </button>

            {consentChecked && (
              <p className="mt-1 hidden text-center text-[10px] font-medium text-[#1B5E53]/85 sm:block">
                {t.home.dropHint}
              </p>
            )}

            <p className="mt-1.5 text-center text-[10px] leading-snug text-[#5A5144] sm:text-[11px]">
              {consentChecked ? t.home.uploadSub : t.home.consentRequiredHint}
            </p>
          </div>
        </section>

        {/* Right Card: Search Medicine by Name */}
        <section className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-3 shadow-[0_1px_3px_rgba(36,31,25,0.05)] transition hover:border-[#CBBBA0] sm:p-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E6DAC4] text-[#241F19] ring-1 ring-[#D5C7B0] sm:h-8 sm:w-8">
                <Search className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-xs font-bold tracking-[-0.01em] text-[#241F19] sm:text-base">
                  {t.home.searchTitle}
                </h2>
              </div>
            </div>

            <div ref={searchBoxRef} className="relative mt-2.5">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[#857968] sm:top-3 sm:left-3 sm:h-4 sm:w-4" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onFocus={() => {
                  if (results.length > 0) setDropdownOpen(true);
                }}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t.home.searchPlaceholder}
                aria-label={t.home.searchTitle}
                className="w-full rounded-xl border border-[#D4C5AC] bg-[#F1E8D7] py-2 pr-8 pl-8 text-xs text-[#241F19] transition placeholder:text-[#857968] focus:border-[#1B5E53] focus:bg-[#FAF5EB] focus:ring-2 focus:ring-[#1B5E53]/15 focus:outline-none sm:py-2.5 sm:pr-10 sm:pl-9 sm:text-sm"
              />
              <div className="absolute top-2 right-2 flex items-center sm:top-2.5 sm:right-2.5">
                {searching ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#1B5E53]" />
                ) : query.length > 0 ? (
                  <button
                    type="button"
                    aria-label={t.home.clearSearch}
                    onClick={() => {
                      setQuery('');
                      setResults([]);
                      setDropdownOpen(false);
                      setSearchTouched(false);
                      searchInputRef.current?.focus();
                    }}
                    className="rounded p-0.5 text-[#5A5144] hover:bg-[#E6DAC4] hover:text-[#241F19]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <kbd className="hidden rounded border border-[#D4C5AC] bg-[#E6DAC4] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#5A5144] sm:inline-block">
                    /
                  </kbd>
                )}
              </div>

              {/* Search Dropdown anchored directly below the search input on mobile & desktop */}
              {dropdownOpen && results.length > 0 && (
                <ul className="animate-popover-enter absolute top-full right-0 z-30 mt-1.5 max-h-64 w-[calc(200%+1.75rem)] divide-y divide-[#E7DCC8] overflow-y-auto rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] shadow-xl shadow-[#241F19]/12 sm:left-0 sm:right-auto sm:w-full">
                  {results.map((brand, idx) => {
                    const isHighlighted = idx === activeIndex;
                    const alreadyAdded = queuedBrands.some((b) => b.id === brand.id);
                    return (
                      <li key={brand.id}>
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => addBrand(brand)}
                          className={`flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                            isHighlighted ? 'bg-[#E3ECE6]' : 'hover:bg-[#F1E8D7]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-[#241F19] sm:text-sm">
                                {brand.brandName}
                              </span>
                              <span className="rounded-md bg-[#E6DAC4] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#5A5144] uppercase">
                                {brand.releaseType} · {brand.dosageForm}
                              </span>
                              {brand.isNti && (
                                <span className="rounded-md bg-[#F5E2DD] px-1.5 py-0.5 text-[10px] font-bold text-[#7A241B] ring-1 ring-[#DBB0A6]">
                                  NTI
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-[#5A5144] sm:text-xs">
                              {brand.salts.map((s) => `${s.canonicalSalt} ${s.strength}`).join(' + ')} ·{' '}
                              {brand.manufacturer}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="tabular-nums text-xs font-semibold text-[#241F19]">
                              ₹{brand.unitPriceInr.toFixed(2)}
                            </span>
                            <span
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-lg transition ${
                                alreadyAdded
                                  ? 'bg-[#DCE8DF] text-[#154735]'
                                  : 'bg-[#E3ECE6] text-[#1B5E53]'
                              }`}
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </span>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Quick-try instant filter pills */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[10px] font-medium text-[#5A5144] sm:text-[11px]">
                {t.home.quickTry}
              </span>
              {QUICK_SAMPLE_QUERIES.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setQuery(sample);
                    searchInputRef.current?.focus();
                  }}
                  className="rounded-md border border-[#DDD0BA] bg-[#F1E8D7] px-2 py-0.5 text-[10px] font-medium text-[#241F19] transition hover:border-[#B8CCC0] hover:bg-[#E3ECE6] hover:text-[#1B5E53] sm:text-[11px]"
                >
                  {sample}
                </button>
              ))}
            </div>

            {searching && (
              <p className="mt-1.5 text-[11px] text-[#5A5144]">{t.home.searching}</p>
            )}
            {!searching && searchTouched && query.trim().length >= 2 && results.length === 0 && (
              <p className="mt-1.5 text-[11px] text-[#5A5144]">{t.home.noResults}</p>
            )}
          </div>

          {queuedBrands.length > 0 && (
            <button
              type="button"
              onClick={() => onProceedWithSearch(queuedBrands)}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#1B5E53] px-3 py-2.5 text-xs font-semibold text-[#FAF5EB] shadow-xs transition hover:bg-[#144940] active:scale-[0.99] sm:text-sm"
            >
              <span>
                {t.home.reviewQueueCta} ({queuedBrands.length})
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </section>
      </div>

      {/* Selected Medicines Queue Dock */}
      {queuedBrands.length > 0 && (
        <div className="animate-popover-enter flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#B8CCC0] bg-[#FAF5EB] px-3.5 py-2.5 shadow-xs">
          <span className="text-[11px] font-bold tracking-wide text-[#1B5E53] uppercase">
            {queuedBrands.length} {t.home.selectedCount}
          </span>
          {queuedBrands.map((b) => (
            <span
              key={b.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#B8CCC0] bg-[#E3ECE6] px-2.5 py-0.5 text-xs font-semibold text-[#241F19]"
            >
              {b.brandName}
              <button
                type="button"
                aria-label={`Remove ${b.brandName}`}
                onClick={() => removeQueued(b.id)}
                className="text-[#5A5144] transition hover:text-[#241F19]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Standalone Jan Aushadhi Kendra Lookup (directly below Upload & Search cards) */}
      <section className="rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-3.5 shadow-[0_1px_3px_rgba(36,31,25,0.05)] transition hover:border-[#CBBBA0] sm:p-4">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E3ECE6] text-[#1B5E53] ring-1 ring-[#B8CCC0]">
              <MapPin className="h-4 w-4" />
            </span>
            <h2 className="text-sm font-bold tracking-[-0.01em] text-[#241F19] sm:text-base">
              {t.home.kendraCardTitle}
            </h2>
          </div>

          <form
            onSubmit={handleHomeKendraSubmit}
            className="flex flex-wrap items-center gap-2 sm:flex-nowrap"
          >
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={kendraPin}
              onChange={(e) => {
                setKendraPin(e.target.value.replace(/\D/g, ''));
                if (kendraNotice) setKendraNotice(null);
              }}
              placeholder={t.kendra.pinPlaceholder}
              aria-label={t.home.kendraCardTitle}
              className="w-full rounded-xl border border-[#D4C5AC] bg-[#F1E8D7] px-3 py-2 font-mono text-xs text-[#241F19] transition placeholder:text-[#857968] focus:border-[#1B5E53] focus:bg-[#FAF5EB] focus:ring-2 focus:ring-[#1B5E53]/15 focus:outline-none sm:w-64 md:w-72"
            />
            <button
              type="submit"
              disabled={gpsLocating}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1B5E53] px-3.5 py-2 text-xs font-semibold text-[#FAF5EB] shadow-xs transition hover:bg-[#144940] active:scale-[0.98]"
            >
              <span>{t.home.kendraPinCta}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={gpsLocating}
              onClick={handleHomeUseGps}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7] px-3 py-2 text-xs font-semibold text-[#241F19] shadow-2xs transition hover:border-[#CBBBA0] hover:bg-[#E6DAC4] active:scale-[0.98] disabled:opacity-60"
            >
              {gpsLocating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#1B5E53]" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5 text-[#1B5E53]" />
              )}
              <span>{gpsLocating ? t.kendra.locating : t.kendra.useGps}</span>
            </button>
          </form>
        </div>

        {kendraNotice && (
          <p
            role="status"
            className="mt-2.5 rounded-xl border border-[#D9BE8E] bg-[#F3E7CE] px-3 py-1.5 text-xs font-medium text-[#6A460A]"
          >
            {kendraNotice}
          </p>
        )}
      </section>

      {/* Legal Disclaimer (Rule 65) + Public Data Sources Attribution */}
      <footer className="space-y-2 pt-1">
        <div className="rounded-xl border border-[#DDD0BA] border-l-[3px] border-l-[#B87A19] bg-[#FAF5EB] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#5A5144] shadow-2xs sm:text-xs">
          {t.report.rule65Banner}
        </div>
        <div className="space-y-0.5 pb-2 text-center font-mono text-[10px] text-[#5A5144] sm:text-[11px]">
          <p>
            {t.home.attributionPrefix} | {t.home.asOn} {dataAsOn}
          </p>
          <p className="flex flex-wrap items-center justify-center gap-x-1.5">
            <span>{t.home.developedByPrefix}</span>
            <a
              href="https://vidittomar.com"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#1B5E53] underline decoration-[#1B5E53]/60 underline-offset-2 transition hover:text-[#144940] hover:decoration-[#144940]"
            >
              Vidit Tomar
            </a>
          </p>
        </div>
      </footer>
    </div>
  );
}
