import { Camera, Plus, Search, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { SearchBrandResult, SearchResponse } from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';

interface UploadHomeProps {
  dataAsOn: string;
  onSelectPhoto: (file: File) => void;
  onProceedWithSearch: (brands: SearchBrandResult[]) => void;
}

export function UploadHome({
  dataAsOn,
  onSelectPhoto,
  onProceedWithSearch,
}: UploadHomeProps) {
  const { t } = useI18n();
  const [consentChecked, setConsentChecked] = useState(false);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchBrandResult[]>([]);
  const [searchTouched, setSearchTouched] = useState(false);
  const [queuedBrands, setQueuedBrands] = useState<SearchBrandResult[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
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
          return;
        }
        const data = (await res.json()) as SearchResponse;
        setResults(data.results ?? []);
      } catch {
        if (!controller.signal.aborted) {
          setResults([]);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 200);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!consentChecked || !file) {
      return;
    }
    onSelectPhoto(file);
  };

  const addBrand = (brand: SearchBrandResult) => {
    setQueuedBrands((prev) =>
      prev.some((b) => b.id === brand.id) ? prev : [...prev, brand],
    );
    setQuery('');
    setResults([]);
    setSearchTouched(false);
  };

  const removeQueued = (id: number) => {
    setQueuedBrands((prev) => prev.filter((b) => b.id !== id));
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-[#0F766E]">
        <ShieldCheck className="h-4 w-4 shrink-0" />
        <span>{t.home.trustBanner}</span>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          {t.home.heroTitle}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {t.home.heroSubtitle}
        </p>

        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <label className="flex cursor-pointer items-start gap-3 text-xs leading-relaxed text-slate-700">
            <input
              id="dpdp-consent"
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-[#0F766E]"
            />
            <span>{t.home.consentLabel}</span>
          </label>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          disabled={!consentChecked}
          onChange={handleFileChange}
          aria-label={t.home.uploadCta}
          className="sr-only"
        />

        <button
          type="button"
          disabled={!consentChecked}
          onClick={() => fileInputRef.current?.click()}
          className={`mt-4 flex w-full items-center justify-center gap-2.5 rounded-xl px-4 py-3.5 text-sm font-semibold transition ${
            consentChecked
              ? 'bg-[#0F766E] text-white shadow-sm hover:bg-[#0D655E] active:scale-[0.99]'
              : 'cursor-not-allowed bg-slate-200 text-slate-500'
          }`}
        >
          <Camera className="h-5 w-5" />
          <span>{t.home.uploadCta}</span>
        </button>

        <p className="mt-2 text-center text-xs text-slate-500">
          {consentChecked ? t.home.uploadSub : t.home.consentRequiredHint}
        </p>
      </section>

      <div className="relative flex items-center py-1">
        <div className="flex-grow border-t border-slate-200" />
        <span className="mx-3 shrink-0 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          {t.home.orDivider}
        </span>
        <div className="flex-grow border-t border-slate-200" />
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
        <div className="relative">
          <Search className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.home.searchPlaceholder}
            aria-label={t.home.searchPlaceholder}
            className="w-full rounded-xl border border-slate-300 bg-white py-3 pr-4 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F766E] focus:ring-2 focus:ring-teal-500/20 focus:outline-none"
          />
        </div>

        {searching && (
          <p className="mt-2 text-xs text-slate-500">{t.home.searching}</p>
        )}

        {!searching && searchTouched && query.trim().length >= 2 && results.length === 0 && (
          <p className="mt-2 text-xs text-slate-500">{t.home.noResults}</p>
        )}

        {results.length > 0 && (
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm">
            {results.map((brand) => (
              <li key={brand.id}>
                <button
                  type="button"
                  onClick={() => addBrand(brand)}
                  className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-teal-50/70"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-slate-900">
                        {brand.brandName}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 uppercase">
                        {brand.releaseType} · {brand.dosageForm}
                      </span>
                      {brand.isNti && (
                        <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">
                          NTI
                        </span>
                      )}
                    </div>
                    <p className="truncate text-xs text-slate-500">
                      {brand.salts.map((s) => `${s.canonicalSalt} ${s.strength}`).join(' + ')} ·{' '}
                      {brand.manufacturer}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs font-semibold text-slate-700">
                      ₹{brand.unitPriceInr.toFixed(2)}
                    </span>
                    <Plus className="h-4 w-4 text-[#0F766E]" />
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}

        {queuedBrands.length > 0 && (
          <div className="mt-4 space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-[#0F766E]">
              <span>
                {queuedBrands.length} {t.home.selectedCount}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {queuedBrands.map((b) => (
                <span
                  key={b.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-teal-300 bg-white px-3 py-1 text-xs font-medium text-slate-800"
                >
                  {b.brandName}
                  <button
                    type="button"
                    aria-label={`Remove ${b.brandName}`}
                    onClick={() => removeQueued(b.id)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onProceedWithSearch(queuedBrands)}
              className="w-full rounded-xl bg-[#0F766E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0D655E]"
            >
              {t.home.reviewQueueCta}
            </button>
          </div>
        )}
      </section>

      <footer className="pb-4 text-center text-xs text-slate-500">
        {t.home.attributionPrefix} | {t.home.asOn} {dataAsOn}
      </footer>
    </div>
  );
}
