import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  IndianRupee,
  MapPin,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type { LookupItemResult, LookupResponse } from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';
import {
  compute30DayPrice,
  formatCheaperMultiplier,
  formatInrAmount,
} from '../lib/pricing.ts';

interface ReportViewProps {
  report: LookupResponse;
  onOpenSlip: () => void;
  onJumpToKendras: () => void;
}

function MedicineReportCard({ item }: { item: LookupItemResult }) {
  const { t } = useI18n();
  const [altsOpen, setAltsOpen] = useState(item.pmbiMatch === null);

  const saltsLabel = item.normalized.salts
    .map((s) => `${s.canonicalSalt}${s.strength ? ` ${s.strength}` : ''}`)
    .join(' + ');

  const prescribed30 =
    item.baselineUnitPriceInr !== null ? compute30DayPrice(item.baselineUnitPriceInr) : null;

  const pmbi30 = item.pmbiMatch ? compute30DayPrice(item.pmbiMatch.unitPriceInr) : null;
  const pmbiBadge =
    pmbi30 !== null
      ? formatCheaperMultiplier(prescribed30, pmbi30, {
          cheaperSuffix: t.report.cheaperSuffix,
          similarPrice: t.report.similarPrice,
        })
      : null;

  const pmbiWidthPct =
    prescribed30 !== null && prescribed30 > 0 && pmbi30 !== null
      ? Math.max(6, Math.min(100, Math.round((pmbi30 / prescribed30) * 100)))
      : null;

  return (
    <article className="rounded-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-4 shadow-[0_1px_3px_rgba(36,31,25,0.05)] transition hover:border-[#CBBBA0] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E7DCC8] pb-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold tracking-[-0.015em] text-[#241F19] sm:text-lg">
              {item.inputBrandName || saltsLabel}
            </h3>
            <span className="rounded-md bg-[#E6DAC4] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#5A5144] uppercase ring-1 ring-[#D4C5AC]">
              {item.normalized.releaseType} · {item.normalized.dosageForm}
            </span>
          </div>
          <p className="mt-1 text-xs font-medium text-[#5A5144] capitalize">{saltsLabel}</p>
        </div>

        <div className="text-right">
          <p className="text-[11px] font-medium text-[#857968]">{t.report.prescribedLabel}</p>
          {prescribed30 !== null ? (
            <p className="tabular-nums text-sm font-bold text-[#241F19] sm:text-base">
              ₹{formatInrAmount(prescribed30)}{' '}
              <span className="text-xs font-normal text-[#5A5144]">{t.report.for30Tabs}</span>
            </p>
          ) : (
            <p className="text-xs font-medium text-[#5A5144]">{t.report.noPriceBaseline}</p>
          )}
        </div>
      </div>

      {item.cdscoBan.isBanned && (
        <div className="mt-3 rounded-xl border border-[#DBB0A6] border-l-[3px] border-l-[#A83B2E] bg-[#F5E2DD] p-3.5 text-[#7A241B]">
          <div className="flex items-start gap-2.5">
            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-[#A83B2E]" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold text-[#7A241B]">{t.report.cdscoTitle}</p>
              <p className="mt-0.5 text-[#7A241B]/90">{t.report.cdscoBody}</p>
              {item.cdscoBan.matches.map((m, idx) => (
                <p key={idx} className="mt-1 font-mono text-[11px] font-semibold text-[#7A241B]">
                  {t.report.gazetteRef}: {m.gazetteRef} ({t.report.banDate}: {m.banDate}) -{' '}
                  {m.officialDescription}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {item.normalized.isNti && (
        <div className="mt-3 rounded-xl border border-[#DBB0A6] border-l-[3px] border-l-[#A83B2E] bg-[#F5E2DD] p-3.5 text-[#7A241B]">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#A83B2E]" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold text-[#7A241B]">
                {t.report.ntiTitle} ({item.normalized.ntiDrugs.join(', ')})
              </p>
              <p className="mt-0.5 text-[#7A241B]/90">{t.report.ntiBody}</p>
            </div>
          </div>
        </div>
      )}

      {/* 1. Jan Aushadhi Exact Match (30-tab standardized + Nx cheaper badge) */}
      <div className="mt-3.5 rounded-xl border border-[#B8CCC0] bg-[#E3ECE6] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-bold tracking-wider text-[#1B5E53] uppercase">
            {t.report.pmbiSection}
          </p>
          {pmbiBadge && (
            <span className="inline-flex shrink-0 items-center rounded-full bg-[#256B52] px-3 py-0.5 text-xs font-bold text-[#FAF5EB] shadow-xs">
              {pmbiBadge.label}
            </span>
          )}
        </div>

        {item.pmbiMatch && pmbi30 !== null ? (
          <div className="mt-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-[#1B5E53] px-2 py-0.5 font-mono text-[11px] font-bold text-[#FAF5EB]">
                    {t.report.pmbiCode}: #{item.pmbiMatch.drugCode}
                  </span>
                  <span className="text-sm font-bold text-[#241F19]">
                    {item.pmbiMatch.genericName}
                  </span>
                </div>
                <p className="mt-1.5 tabular-nums text-xs font-medium text-[#5A5144]">
                  {prescribed30 !== null ? (
                    <>
                      <span className="text-[#5A5144]">₹{formatInrAmount(prescribed30)}</span>
                      <span className="mx-1.5 text-[#857968]">→</span>
                      <span className="text-sm font-extrabold text-[#1B5E53]">
                        ₹{formatInrAmount(pmbi30)}
                      </span>{' '}
                      <span>{t.report.for30Tabs}</span>
                    </>
                  ) : (
                    <>
                      <span className="text-sm font-extrabold text-[#1B5E53]">
                        ₹{formatInrAmount(pmbi30)}
                      </span>{' '}
                      <span>{t.report.for30Tabs}</span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {pmbiWidthPct !== null && pmbiWidthPct < 100 && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#C5D8CD]">
                <div
                  className="h-full rounded-full bg-[#1B5E53] transition-all duration-500"
                  style={{ width: `${pmbiWidthPct}%` }}
                />
              </div>
            )}
          </div>
        ) : (
          <p className="mt-1.5 text-xs font-medium text-[#5A5144]">{t.report.pmbiUnavailable}</p>
        )}
      </div>

      {/* 2. Cheaper Branded Exact-Salt Alternatives */}
      <div className="mt-3 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7]">
        <button
          type="button"
          onClick={() => setAltsOpen((o) => !o)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-[#241F19] transition hover:bg-[#E6DAC4]/70"
        >
          <span>
            {t.report.cheaperBrandedTitle} ({item.cheaperBranded.length})
          </span>
          {altsOpen ? (
            <ChevronUp className="h-4 w-4 text-[#5A5144]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#5A5144]" />
          )}
        </button>

        {altsOpen && (
          <div className="border-t border-[#DDD0BA] px-3.5 py-2">
            {item.cheaperBranded.length > 0 ? (
              <ul className="divide-y divide-[#DFD2BC]">
                {item.cheaperBranded.map((alt) => {
                  const alt30 = compute30DayPrice(alt.unitPriceInr);
                  const badge = formatCheaperMultiplier(prescribed30, alt30, {
                    cheaperSuffix: t.report.cheaperSuffix,
                    similarPrice: t.report.similarPrice,
                  });

                  return (
                    <li
                      key={alt.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="font-bold text-[#241F19]">{alt.brandName}</p>
                        <p className="truncate tabular-nums text-[11px] text-[#5A5144]">
                          {alt.manufacturer} ·{' '}
                          {prescribed30 !== null
                            ? `₹${formatInrAmount(prescribed30)} → ₹${formatInrAmount(alt30)} ${t.report.for30Tabs}`
                            : `₹${formatInrAmount(alt30)} ${t.report.for30Tabs}`}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="tabular-nums font-bold text-[#241F19]">
                          ₹{formatInrAmount(alt30)}
                        </span>
                        {badge && (
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                              badge.kind === 'similar'
                                ? 'bg-[#E6DAC4] text-[#5A5144]'
                                : 'bg-[#DCE8DF] text-[#154735] ring-1 ring-[#B5CAB9]'
                            }`}
                          >
                            {badge.label}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="py-1.5 text-xs text-[#5A5144]">{t.report.cheaperBrandedEmpty}</p>
            )}
          </div>
        )}
      </div>

      {/* 3. NPPA Legal Ceiling Price */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7]/60 px-3.5 py-2.5 text-xs">
        <div>
          <p className="font-semibold text-[#241F19]">{t.report.nppaTitle}</p>
          {item.nppaCeiling ? (
            <p className="mt-0.5 font-mono text-[11px] text-[#5A5144]">
              ₹{item.nppaCeiling.ceilingPricePerUnit.toFixed(2)} ({item.nppaCeiling.unitDesc}) ·{' '}
              {item.nppaCeiling.notificationRef}
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-[#5A5144]">{t.report.nppaNone}</p>
          )}
        </div>
        {item.nppaCeiling && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              item.nppaCeiling.aboveCeiling
                ? 'bg-[#F3E7CE] text-[#6A460A] ring-1 ring-[#D9BE8E]'
                : 'bg-[#DCE8DF] text-[#154735] ring-1 ring-[#B5CAB9]'
            }`}
          >
            {item.nppaCeiling.aboveCeiling ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>{t.report.nppaAbove}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>{t.report.nppaWithin}</span>
              </>
            )}
          </span>
        )}
      </div>
    </article>
  );
}

export function ReportView({ report, onOpenSlip, onJumpToKendras }: ReportViewProps) {
  const { t } = useI18n();

  const { total30DaySavings, maxRatio } = report.items.reduce(
    (acc, item) => {
      if (item.baselineUnitPriceInr === null) return acc;
      const prescribed30 = compute30DayPrice(item.baselineUnitPriceInr);
      const bestAltUnit =
        item.pmbiMatch?.unitPriceInr ?? item.cheaperBranded[0]?.unitPriceInr ?? null;
      if (bestAltUnit === null) return acc;
      const alt30 = compute30DayPrice(bestAltUnit);
      const ratio = alt30 > 0 ? prescribed30 / alt30 : 0;
      return {
        total30DaySavings: acc.total30DaySavings + Math.max(0, prescribed30 - alt30),
        maxRatio: Math.max(acc.maxRatio, ratio),
      };
    },
    { total30DaySavings: 0, maxRatio: 0 },
  );

  const formattedMaxRatio =
    maxRatio >= 1.2 ? `${Number(maxRatio.toFixed(1))}x ${t.report.cheaperSuffix}` : null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#DDD0BA] border-l-[3px] border-l-[#B87A19] bg-[#FAF5EB] px-3.5 py-2.5 text-xs leading-relaxed text-[#5A5144] shadow-2xs">
        {t.report.rule65Banner}
      </div>

      {/* 30-Day Supply Savings Hero Card */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#14483F] via-[#1B5E53] to-[#246D61] p-5 text-[#FAF5EB] shadow-md sm:p-6">
        <div className="pointer-events-none absolute -top-16 -right-16 h-48 w-48 rounded-full bg-[#89BFA9]/15 blur-2xl" />
        <div className="relative flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <p className="text-[11px] font-bold tracking-wider text-[#DDEAE3] uppercase">
              {t.report.savingsTitle}
            </p>
            <div className="mt-1.5 flex items-baseline gap-1">
              <IndianRupee className="h-6 w-6 self-center text-[#DDEAE3]" />
              <span className="tabular-nums text-4xl font-extrabold tracking-tight sm:text-5xl">
                {formatInrAmount(total30DaySavings)}
              </span>
              <span className="ml-1.5 text-xs font-medium text-[#DDEAE3]">
                {t.report.for30Tabs}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[#DDEAE3]">
              <span className="rounded-full bg-[#FAF5EB]/15 px-2.5 py-0.5 font-semibold text-[#FAF5EB]">
                {report.summary.itemCount} {t.report.itemsAnalyzed}
              </span>
              {formattedMaxRatio && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#89BFA9]/20 px-2.5 py-0.5 font-semibold text-[#FAF5EB] ring-1 ring-[#89BFA9]/35">
                  <Sparkles className="h-3 w-3" />
                  <span>
                    {t.report.savingsPercentLabel}: {formattedMaxRatio}
                  </span>
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:shrink-0">
            <button
              type="button"
              onClick={onOpenSlip}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#FAF5EB] px-4 py-2.5 text-xs font-bold text-[#1B5E53] shadow-xs transition hover:bg-[#F1E8D7] active:scale-[0.98] sm:text-sm"
            >
              <FileText className="h-4 w-4" />
              <span>{t.report.openSlip}</span>
            </button>
            <button
              type="button"
              onClick={onJumpToKendras}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#FAF5EB]/30 bg-[#FAF5EB]/12 px-4 py-2.5 text-xs font-semibold text-[#FAF5EB] backdrop-blur-xs transition hover:bg-[#FAF5EB]/20 active:scale-[0.98] sm:text-sm"
            >
              <MapPin className="h-4 w-4" />
              <span>{t.report.findKendras}</span>
            </button>
          </div>
        </div>
      </section>

      <div className="space-y-4">
        {report.items.map((item, idx) => (
          <MedicineReportCard key={`${item.normalized.exactMatchKey}-${idx}`} item={item} />
        ))}
      </div>
    </div>
  );
}
