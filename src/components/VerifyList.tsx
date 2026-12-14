import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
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
  hasExplicitFormMeta?: boolean;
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

function createBlankDraft(): EditableMedicineDraft {
  return {
    localId: `med-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    brandName: '',
    salts: [{ salt: '', strength: '' }],
    releaseType: 'IR',
    dosageForm: 'tablet',
    hasExplicitFormMeta: false,
    needsManualCheck: false,
    candidates: [],
  };
}

function formatPassiveSummary(item: EditableMedicineDraft): string {
  const saltSummary = item.salts
    .filter((s) => s.salt.trim().length > 0)
    .map((s) => `${s.salt.trim()}${s.strength.trim() ? ` ${s.strength.trim()}` : ''}`)
    .join(' + ');

  if (!saltSummary) {
    return item.hasExplicitFormMeta && item.releaseType !== 'IR' ? item.releaseType : '';
  }

  const releaseSuffix =
    item.hasExplicitFormMeta && item.releaseType !== 'IR' ? ` ${item.releaseType}` : '';
  const formSuffix = item.hasExplicitFormMeta ? ` · ${item.dosageForm}` : '';
  return `${saltSummary}${releaseSuffix}${formSuffix}`;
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

  const updateItem = (
    localId: string,
    updater: (item: EditableMedicineDraft) => EditableMedicineDraft,
  ) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? updater(it) : it)));
  };

  const applyCandidate = (localId: string, brand: SearchBrandResult) => {
    updateItem(localId, (it) => ({
      ...it,
      brandName: brand.brandName,
      salts: brand.salts.map((s) => ({ salt: s.canonicalSalt, strength: s.strength })),
      releaseType: brand.releaseType,
      dosageForm: brand.dosageForm,
      hasExplicitFormMeta: true,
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
      const payload: VerifiedMedicineInput[] = valid.map(({ item, cleanSalts }) => {
        if (item.hasExplicitFormMeta) {
          return {
            brandName: item.brandName.trim() || undefined,
            salts: cleanSalts.length > 0 ? cleanSalts : undefined,
            releaseType: item.releaseType,
            dosageForm: item.dosageForm,
            currentUnitPriceInr: item.currentUnitPriceInr ?? undefined,
            currentMrpInr: item.currentMrpInr ?? undefined,
            packSize: item.packSize ?? undefined,
          };
        }

        const manualRawText = cleanSalts
          .map((s) => `${s.salt} ${s.strength}`.trim())
          .join(' + ');
        return {
          brandName: item.brandName.trim() || undefined,
          rawText: manualRawText || undefined,
          currentUnitPriceInr: item.currentUnitPriceInr ?? undefined,
          currentMrpInr: item.currentMrpInr ?? undefined,
          packSize: item.packSize ?? undefined,
        };
      });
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
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD0BA] bg-[#FAF5EB] px-3 py-1.5 text-xs font-semibold text-[#241F19] shadow-2xs transition hover:border-[#CBBBA0] hover:bg-[#F1E8D7]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{t.app.back}</span>
        </button>
      </div>

      <section className="rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-4 shadow-[0_1px_3px_rgba(36,31,25,0.05)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DCC8] pb-4">
          <div>
            <h2 className="text-lg font-extrabold tracking-[-0.02em] text-[#241F19] sm:text-xl">
              {t.verify.title}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A5144]">{t.verify.subtitle}</p>
          </div>
          <span className="rounded-full bg-[#E6DAC4] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#241F19] ring-1 ring-[#D4C5AC]">
            {items.length}
          </span>
        </div>

        <div className="mt-4 space-y-3">
          {items.map((item, itemIdx) => {
            const passiveSummary = formatPassiveSummary(item);

            return (
              <div
                key={item.localId}
                className={`rounded-xl border p-3.5 transition sm:p-4 ${
                  item.needsManualCheck
                    ? 'border-[#D9BE8E] bg-[#F3E7CE]/75'
                    : 'border-[#DDD0BA] bg-[#F1E8D7] hover:border-[#CBBBA0]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#E6DAC4] font-mono text-[11px] font-bold text-[#241F19]">
                      {itemIdx + 1}
                    </span>
                    {item.needsManualCheck ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#EED9AF] px-2.5 py-0.5 text-[11px] font-semibold text-[#6A460A]">
                        <AlertTriangle className="h-3 w-3" />
                        <span>{t.verify.needsManualCheck}</span>
                      </span>
                    ) : (
                      <CheckCircle2 className="h-4 w-4 text-[#1B5E53]" />
                    )}
                    {passiveSummary && (
                      <span className="rounded-md bg-[#E3ECE6] px-2 py-0.5 font-mono text-[11px] font-medium text-[#1B5E53] ring-1 ring-[#B8CCC0] capitalize">
                        {passiveSummary}
                      </span>
                    )}
                  </div>

                  {items.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) => prev.filter((x) => x.localId !== item.localId))
                      }
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#5A5144] transition hover:bg-[#F5E2DD] hover:text-[#7A241B]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t.verify.removeItem}</span>
                    </button>
                  )}
                </div>

                {item.candidates.length > 0 && (
                  <div className="mt-2.5">
                    <p className="text-[11px] font-medium text-[#5A5144]">{t.verify.quickPicks}</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {item.candidates.map((cand) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={() => applyCandidate(item.localId, cand)}
                          className="rounded-full border border-[#B8CCC0] bg-[#FAF5EB] px-2.5 py-1 text-xs font-medium text-[#1B5E53] transition hover:bg-[#E3ECE6]"
                        >
                          {cand.brandName} ({cand.releaseType})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="relative sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-[#5A5144]">
                      {t.verify.brandLabel}
                    </label>
                    <div className="relative mt-1">
                      <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-[#857968]" />
                      <input
                        type="text"
                        value={item.brandName}
                        placeholder={t.verify.brandPlaceholder}
                        onFocus={() => setActiveSearchId(item.localId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            setActiveSearchId(null);
                            setAutocompleteResults([]);
                          }
                        }}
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
                        className="w-full rounded-lg border border-[#D4C5AC] bg-[#FAF5EB] py-2 pr-3 pl-8 text-xs font-medium text-[#241F19] transition placeholder:text-[#857968] focus:border-[#1B5E53] focus:ring-2 focus:ring-[#1B5E53]/15 focus:outline-none sm:text-sm"
                      />
                    </div>
                    {activeSearchId === item.localId && autocompleteResults.length > 0 && (
                      <ul className="animate-popover-enter absolute z-20 mt-1 max-h-48 w-full overflow-auto rounded-xl border border-[#DDD0BA] bg-[#FAF5EB] shadow-lg shadow-[#241F19]/8">
                        {autocompleteResults.map((cand) => (
                          <li key={cand.id}>
                            <button
                              type="button"
                              onClick={() => applyCandidate(item.localId, cand)}
                              className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-[#E3ECE6]"
                            >
                              <span className="font-semibold text-[#241F19]">{cand.brandName}</span>
                              <span className="truncate font-mono text-[11px] text-[#5A5144]">
                                {cand.salts.map((s) => `${s.canonicalSalt} ${s.strength}`).join(' + ')}{' '}
                                {cand.releaseType !== 'IR' ? cand.releaseType : ''}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="sm:col-span-7">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-[#5A5144]">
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
                        className="text-[11px] font-semibold text-[#1B5E53] hover:underline"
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
                            className="col-span-7 rounded-lg border border-[#D4C5AC] bg-[#FAF5EB] px-2.5 py-2 text-xs text-[#241F19] transition placeholder:text-[#857968] focus:border-[#1B5E53] focus:ring-2 focus:ring-[#1B5E53]/15 focus:outline-none sm:text-sm"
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
                            className={`${
                              item.salts.length > 1 ? 'col-span-4' : 'col-span-5'
                            } rounded-lg border border-[#D4C5AC] bg-[#FAF5EB] px-2.5 py-2 font-mono text-xs text-[#241F19] transition placeholder:text-[#857968] focus:border-[#1B5E53] focus:ring-2 focus:ring-[#1B5E53]/15 focus:outline-none sm:text-sm`}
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
                              className="col-span-1 flex items-center justify-center rounded-lg text-[#5A5144] transition hover:bg-[#F5E2DD] hover:text-[#7A241B]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setItems((prev) => [...prev, createBlankDraft()])}
          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#CBBBA0] bg-[#F1E8D7]/60 py-2.5 text-xs font-semibold text-[#5A5144] transition hover:border-[#1B5E53] hover:bg-[#E3ECE6]/70 hover:text-[#1B5E53]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{t.verify.addMedicine}</span>
        </button>

        {error && (
          <div className="mt-3 rounded-xl border border-[#DBB0A6] bg-[#F5E2DD] px-3.5 py-2.5 text-xs font-medium text-[#7A241B]">
            {error}
          </div>
        )}

        <button
          type="button"
          disabled={submitting}
          onClick={handleSubmit}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1B5E53] px-4 py-3 text-sm font-semibold text-[#FAF5EB] shadow-xs transition hover:bg-[#144940] active:scale-[0.99] disabled:bg-[#D8CBB6] disabled:text-[#6E6354]"
        >
          {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
          <span>{submitting ? t.verify.lookingUp : t.verify.lookupCta}</span>
          {!submitting && <ArrowRight className="h-4 w-4" />}
        </button>
      </section>
    </div>
  );
}
