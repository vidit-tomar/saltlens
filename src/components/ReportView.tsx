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
} from 'lucide-react';
import { useState } from 'react';
import type { LookupItemResult, LookupResponse } from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';

type DurationKey = '10d' | '1m' | '1y';

interface ReportViewProps {
  report: LookupResponse;
  onOpenSlip: () => void;
  onJumpToKendras: () => void;
}

function scaleSavings(monthly: number, duration: DurationKey): number {
  if (duration === '10d') return Math.round((monthly / 3) * 100) / 100;
  if (duration === '1y') return Math.round(monthly * 12 * 100) / 100;
  return monthly;
}

function MedicineReportCard({
  item,
  duration,
}: {
  item: LookupItemResult;
  duration: DurationKey;
}) {
  const { t } = useI18n();
  const [altsOpen, setAltsOpen] = useState(item.pmbiMatch === null);

  const saltsLabel = item.normalized.salts
    .map((s) => `${s.canonicalSalt}${s.strength ? ` ${s.strength}` : ''}`)
    .join(' + ');

  const savedAmount =
    item.savings.monthlyInr !== null ? scaleSavings(item.savings.monthlyInr, duration) : null;

  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-bold text-slate-900">
              {item.inputBrandName || saltsLabel}
            </h3>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 uppercase">
              {item.normalized.releaseType} · {item.normalized.dosageForm}
            </span>
          </div>
          <p className="mt-1 text-xs font-medium text-slate-600 capitalize">{saltsLabel}</p>
        </div>

        <div className="text-right">
          <p className="text-[11px] font-medium text-slate-500">{t.report.prescribedLabel}</p>
          {item.baselineUnitPriceInr !== null ? (
            <p className="text-sm font-bold text-slate-900">
              ₹{item.baselineUnitPriceInr.toFixed(2)}{' '}
              <span className="text-xs font-normal text-slate-500">{t.report.perUnit}</span>
            </p>
          ) : (
            <p className="text-xs font-medium text-slate-500">{t.report.noPriceBaseline}</p>
          )}
        </div>
      </div>

      {item.cdscoBan.isBanned && (
        <div className="mt-3 rounded-xl border border-red-300 bg-red-50 p-3 text-red-900">
          <div className="flex items-start gap-2">
            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold text-red-800">{t.report.cdscoTitle}</p>
              <p className="mt-0.5">{t.report.cdscoBody}</p>
              {item.cdscoBan.matches.map((m, idx) => (
                <p key={idx} className="mt-1 font-medium text-red-800">
                  {t.report.gazetteRef}: {m.gazetteRef} ({t.report.banDate}: {m.banDate}) —{' '}
                  {m.officialDescription}
                </p>
              ))}
            </div>
          </div>
        </div>
      )}

      {item.normalized.isNti && (
        <div className="mt-3 rounded-xl border border-red-300 bg-red-50 p-3 text-red-900">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <div className="text-xs leading-relaxed">
              <p className="font-bold text-red-800">
                {t.report.ntiTitle} ({item.normalized.ntiDrugs.join(', ')})
              </p>
              <p className="mt-0.5">{t.report.ntiBody}</p>
            </div>
          </div>
        </div>
      )}

      {/* 1. Jan Aushadhi Exact Match */}
      <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3.5">
        <p className="text-[11px] font-bold tracking-wide text-[#0F766E] uppercase">
          {t.report.pmbiSection}
        </p>
        {item.pmbiMatch ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-[#0F766E] px-2 py-0.5 text-xs font-bold text-white">
                  {t.report.pmbiCode}: #{item.pmbiMatch.drugCode}
                </span>
                <span className="text-sm font-semibold text-slate-900">
                  {item.pmbiMatch.genericName}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                MRP ₹{item.pmbiMatch.mrpInr.toFixed(2)} ({item.pmbiMatch.packSize}{' '}
                {item.pmbiMatch.packUnit})
              </p>
            </div>

            <div className="text-right">
              <p className="text-base font-bold text-[#0F766E]">
                ₹{item.pmbiMatch.unitPriceInr.toFixed(2)}{' '}
                <span className="text-xs font-normal">{t.report.perUnit}</span>
              </p>
              {savedAmount !== null && item.savings.percentSaved !== null && (
                <p className="text-xs font-semibold text-emerald-700">
                  {t.report.pmbiSave} {item.savings.percentSaved.toFixed(0)}% (₹
                  {savedAmount.toFixed(0)})
                </p>
              )}
            </div>
          </div>
        ) : (
          <p className="mt-1.5 text-xs font-medium text-slate-600">{t.report.pmbiUnavailable}</p>
        )}
      </div>

      {/* 2. Cheaper Branded Exact-Salt Alternatives */}
      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/50">
        <button
          type="button"
          onClick={() => setAltsOpen((o) => !o)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800"
        >
          <span>
            {t.report.cheaperBrandedTitle} ({item.cheaperBranded.length})
          </span>
          {altsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {altsOpen && (
          <div className="border-t border-slate-200 px-3.5 py-2.5">
            {item.cheaperBranded.length > 0 ? (
              <ul className="divide-y divide-slate-200/70">
                {item.cheaperBranded.map((alt) => (
                  <li key={alt.id} className="flex items-center justify-between py-2 text-xs">
                    <div className="min-w-0 pr-2">
                      <p className="font-semibold text-slate-900">{alt.brandName}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {alt.manufacturer} · MRP ₹{alt.mrpInr.toFixed(2)} ({alt.packSize})
                      </p>
                    </div>
                    <span className="shrink-0 font-bold text-slate-800">
                      ₹{alt.unitPriceInr.toFixed(2)} {t.report.perUnit}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">{t.report.cheaperBrandedEmpty}</p>
            )}
          </div>
        )}
      </div>

      {/* 3. NPPA Legal Ceiling Price */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
        <div>
          <p className="font-semibold text-slate-700">{t.report.nppaTitle}</p>
          {item.nppaCeiling ? (
            <p className="text-[11px] text-slate-500">
              ₹{item.nppaCeiling.ceilingPricePerUnit.toFixed(2)} ({item.nppaCeiling.unitDesc}) ·{' '}
              {item.nppaCeiling.notificationRef}
            </p>
          ) : (
            <p className="text-[11px] text-slate-500">{t.report.nppaNone}</p>
          )}
        </div>
        {item.nppaCeiling && (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              item.nppaCeiling.aboveCeiling
                ? 'bg-amber-100 text-amber-800'
                : 'bg-emerald-100 text-emerald-800'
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
  const [duration, setDuration] = useState<DurationKey>('1m');

  const totalDisplayed = scaleSavings(report.summary.totalMonthlySavingsInr, duration);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
        {t.report.rule65Banner}
      </div>

      {/* Savings Hero Card */}
      <section className="rounded-2xl bg-[#0F766E] p-5 text-white shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold tracking-wide text-teal-100 uppercase">
              {t.report.savingsTitle}
            </p>
            <div className="mt-1 flex items-baseline gap-1">
              <IndianRupee className="h-6 w-6 self-center" />
              <span className="text-3xl font-extrabold tracking-tight sm:text-4xl">
                {totalDisplayed.toLocaleString('en-IN', {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 0,
                })}
              </span>
            </div>
            <p className="mt-1 text-xs text-teal-100">
              {report.summary.itemCount} {t.report.itemsAnalyzed}
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-teal-900/50 p-1">
            {(
              [
                ['10d', t.report.duration10d],
                ['1m', t.report.duration1m],
                ['1y', t.report.duration1y],
              ] as Array<[DurationKey, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setDuration(key)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  duration === key ? 'bg-white text-[#0F766E]' : 'text-teal-100 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={onOpenSlip}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-[#0F766E] shadow-xs hover:bg-teal-50"
          >
            <FileText className="h-4 w-4" />
            <span>{t.report.openSlip}</span>
          </button>
          <button
            type="button"
            onClick={onJumpToKendras}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-teal-300/60 bg-teal-800/40 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800/70"
          >
            <MapPin className="h-4 w-4" />
            <span>{t.report.findKendras}</span>
          </button>
        </div>
      </section>

      <div className="space-y-4">
        {report.items.map((item, idx) => (
          <MedicineReportCard key={`${item.normalized.exactMatchKey}-${idx}`} item={item} duration={duration} />
        ))}
      </div>
    </div>
  );
}
