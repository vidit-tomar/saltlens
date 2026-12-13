import { AlertTriangle, ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DOSAGE_FORMS, RELEASE_TYPES } from '../../shared/normalizer.ts';
import type {
  DosageForm,
  ReleaseType,
  SearchBrandResult,
  SearchResponse,
  StructuredSaltInput,
  VerifiedMedicineInput,
} from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';

export interface EditableMedicineDraft {
  localId: string;
  brandName: string;
  salts: StructuredSaltInput[];
  releaseType: ReleaseType;
  dosageForm: DosageForm;
  frequency: string;
  needsManualCheck: boolean;
  candidates: SearchBrandResult[];
  currentUnitPriceInr?: number | null;
  currentMrpInr?: number | null;
  packSize?: number | null;
}

interface VerifyListProps {
  initialItems: EditableMedicineDraft[];
  onConfirm: (items: VerifiedMedicineInput[]) => Promise<void>;
  onBack: () => void;
}

const FREQUENCY_OPTIONS = ['OD', 'BD', 'TDS', 'QID', '1-0-1', '1-1-1', '0-0-1', 'Weekly'];

function createBlankDraft(): EditableMedicineDraft {
  return {
    localId: `med-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    brandName: '',
    salts: [{ salt: '', strength: '' }],
    releaseType: 'IR',
    dosageForm: 'tablet',
    frequency: 'OD',
    needsManualCheck: false,
    candidates: [],
  };
}

export function VerifyList({ initialItems, onConfirm, onBack }: VerifyListProps) {
  const { t } = useI18n();
  const [items, setItems] = useState<EditableMedicineDraft[]>(
    initialItems.length > 0 ? initialItems : [createBlankDraft()],
  );
  const [activeSearchId, setActiveSearchId] = useState<string | null>(null);
  const [autocompleteResults, setAutocompleteResults] = useState<SearchBrandResult[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeBrandQuery =
    items.find((i) => i.localId === activeSearchId)?.brandName.trim() ?? '';

  useEffect(() => {
    if (!activeSearchId || activeBrandQuery.length < 2) {
      setAutocompleteResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(activeBrandQuery)}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as SearchResponse;
        setAutocompleteResults(data.results ?? []);
      } catch {
        if (!controller.signal.aborted) setAutocompleteResults([]);
      }
    }, 180);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [activeSearchId, activeBrandQuery]);

  const updateItem = (localId: string, updater: (item: EditableMedicineDraft) => EditableMedicineDraft) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? updater(it) : it)));
  };

  const applyCandidate = (localId: string, brand: SearchBrandResult) => {
    updateItem(localId, (it) => ({
      ...it,
      brandName: brand.brandName,
      salts: brand.salts.map((s) => ({ salt: s.canonicalSalt, strength: s.strength })),
      releaseType: brand.releaseType,
      dosageForm: brand.dosageForm,
      currentUnitPriceInr: brand.unitPriceInr,
      currentMrpInr: brand.mrpInr,
      packSize: brand.packSize,
      needsManualCheck: false,
    }));
    setActiveSearchId(null);
    setAutocompleteResults([]);
  };

  const handleSubmit = async () => {
    const valid = items
      .map((it) => {
        const cleanSalts = it.salts
          .map((s) => ({ salt: s.salt.trim(), strength: s.strength.trim() }))
          .filter((s) => s.salt.length > 0);
        return { item: it, cleanSalts };
      })
      .filter(({ item, cleanSalts }) => cleanSalts.length > 0 || item.brandName.trim().length > 0);

    if (valid.length === 0) {
      setError(t.verify.emptyError);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const payload: VerifiedMedicineInput[] = valid.map(({ item, cleanSalts }) => ({
        brandName: item.brandName.trim() || undefined,
        salts: cleanSalts.length > 0 ? cleanSalts : undefined,
        releaseType: item.releaseType,
        dosageForm: item.dosageForm,
        frequency: item.frequency,
        currentUnitPriceInr: item.currentUnitPriceInr ?? undefined,
        currentMrpInr: item.currentMrpInr ?? undefined,
        packSize: item.packSize ?? undefined,
      }));
      await onConfirm(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t.app.back}</span>
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
        <h2 className="text-lg font-bold text-slate-900">{t.verify.title}</h2>
        <p className="mt-1 text-xs text-slate-600">{t.verify.subtitle}</p>

        <div className="mt-4 space-y-4">
          {items.map((item) => (
            <div
              key={item.localId}
              className={`rounded-xl border p-3.5 ${
                item.needsManualCheck
                  ? 'border-amber-300 bg-amber-50/40'
                  : 'border-slate-200 bg-slate-50/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                {item.needsManualCheck ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    <span>{t.verify.needsManualCheck}</span>
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-[#0F766E]">✓</span>
                )}
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((x) => x.localId !== item.localId))}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t.verify.removeItem}</span>
                  </button>
                )}
              </div>

              {item.candidates.length > 0 && (
                <div className="mt-2.5">
                  <p className="text-[11px] font-medium text-slate-500">{t.verify.quickPicks}</p>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {item.candidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => applyCandidate(item.localId, cand)}
                        className="rounded-full border border-teal-200 bg-white px-2.5 py-1 text-xs font-medium text-[#0F766E] hover:bg-teal-50"
                      >
                        {cand.brandName} ({cand.releaseType})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="relative mt-3">
                <label className="block text-[11px] font-semibold text-slate-600">
                  {t.verify.brandLabel}
                </label>
                <div className="relative mt-1">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={item.brandName}
                    placeholder={t.verify.brandPlaceholder}
                    onFocus={() => setActiveSearchId(item.localId)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setActiveSearchId(item.localId);
                      updateItem(item.localId, (it) => ({
                        ...it,
                        brandName: val,
                        currentUnitPriceInr: null,
                        currentMrpInr: null,
                      }));
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-8 text-sm text-slate-900 focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                {activeSearchId === item.localId && autocompleteResults.length > 0 && (
                  <ul className="absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                    {autocompleteResults.map((cand) => (
                      <li key={cand.id}>
                        <button
                          type="button"
                          onClick={() => applyCandidate(item.localId, cand)}
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-teal-50"
                        >
                          <span className="font-semibold text-slate-800">{cand.brandName}</span>
                          <span className="text-slate-500">
                            {cand.salts.map((s) => `${s.canonicalSalt} ${s.strength}`).join(' + ')}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-3">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-slate-600">
                    {t.verify.saltsLabel}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      updateItem(item.localId, (it) => ({
                        ...it,
                        salts: [...it.salts, { salt: '', strength: '' }],
                      }))
                    }
                    className="text-[11px] font-semibold text-[#0F766E] hover:underline"
                  >
                    {t.verify.addSalt}
                  </button>
                </div>
                <div className="mt-1 space-y-2">
                  {item.salts.map((saltRow, sIdx) => (
                    <div key={sIdx} className="grid grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={saltRow.salt}
                        placeholder={t.verify.saltPlaceholder}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateItem(item.localId, (it) => ({
                            ...it,
                            salts: it.salts.map((s, idx) =>
                              idx === sIdx ? { ...s, salt: val } : s,
                            ),
                          }));
                        }}
                        className="col-span-7 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      />
                      <input
                        type="text"
                        value={saltRow.strength}
                        placeholder={t.verify.strengthPlaceholder}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateItem(item.localId, (it) => ({
                            ...it,
                            salts: it.salts.map((s, idx) =>
                              idx === sIdx ? { ...s, strength: val } : s,
                            ),
                          }));
                        }}
                        className="col-span-4 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-[#0F766E] focus:outline-none"
                      />
                      {item.salts.length > 1 && (
                        <button
                          type="button"
                          aria-label="Remove salt"
                          onClick={() =>
                            updateItem(item.localId, (it) => ({
                              ...it,
                              salts: it.salts.filter((_, idx) => idx !== sIdx),
                            }))
                          }
                          className="col-span-1 flex items-center justify-center text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {t.verify.releaseLabel}
                  </label>
                  <select
                    value={item.releaseType}
                    onChange={(e) =>
                      updateItem(item.localId, (it) => ({
                        ...it,
                        releaseType: e.target.value as ReleaseType,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                  >
                    {RELEASE_TYPES.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {t.verify.formLabel}
                  </label>
                  <select
                    value={item.dosageForm}
                    onChange={(e) =>
                      updateItem(item.localId, (it) => ({
                        ...it,
                        dosageForm: e.target.value as DosageForm,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                  >
                    {DOSAGE_FORMS.map((df) => (
                      <option key={df} value={df}>
                        {df}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600">
                    {t.verify.freqLabel}
                  </label>
                  <select
                    value={item.frequency}
                    onChange={(e) =>
                      updateItem(item.localId, (it) => ({ ...it, frequency: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
                  >
                    {FREQUENCY_OPTIONS.map((freq) => (
                      <option key={freq} value={freq}>
                        {freq}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setItems((prev) => [...prev, createBlankDraft()])}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2.5 text-xs font-semibold text-slate-700 hover:border-[#0F766E] hover:text-[#0F766E]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t.verify.addMedicine}</span>
        </button>

        {error && (
          <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmit}
          className="mt-4 w-full rounded-xl bg-[#0F766E] px-4 py-3 text-sm font-semibold text-white hover:bg-[#0D655E] disabled:bg-slate-300"
        >
          {submitting ? t.verify.lookingUp : t.verify.lookupCta}
        </button>
      </section>
    </div>
  );
}
