import { Check, Copy, Download, MessageCircle, Printer, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import type { LookupItemResult } from '../../shared/types.ts';
import { useI18n } from '../i18n/useI18n.ts';
import type { KendraWithDistance } from '../lib/geo.ts';
import { formatCounterSlipWhatsAppText, renderCounterSlipPngBlob } from '../lib/slipExport.ts';

interface CounterSlipModalProps {
  open: boolean;
  items: readonly LookupItemResult[];
  nearestKendra: KendraWithDistance | null;
  onClose: () => void;
}

export function CounterSlipModal({
  open,
  items,
  nearestKendra,
  onClose,
}: CounterSlipModalProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);

  if (!open) return null;

  const whatsappText = formatCounterSlipWhatsAppText(items, nearestKendra, t);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback if permissions restrict clipboard API.
    }
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      const blob = await renderCounterSlipPngBlob(items, nearestKendra, t);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'saltlens-counter-slip.png';
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.slip.title}
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-0 sm:items-center sm:p-4"
    >
      <div
        id="counter-slip-printable"
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              SaltLens — {t.slip.title}
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">{t.slip.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.slip.close}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5">
          {items.map((item, idx) => {
            const inn = item.normalized.salts
              .map((s) => `${s.canonicalSalt}${s.strength ? ` ${s.strength}` : ''}`)
              .join(' + ');

            return (
              <div
                key={`${item.normalized.exactMatchKey}-${idx}`}
                className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 capitalize">
                    {idx + 1}. {inn}
                  </span>
                  <span className="rounded bg-white px-2 py-0.5 font-semibold text-slate-700 ring-1 ring-slate-200 uppercase">
                    {item.normalized.releaseType} · {item.normalized.dosageForm}
                  </span>
                </div>
                <div className="mt-1.5">
                  {item.pmbiMatch ? (
                    <span className="font-semibold text-[#0F766E]">
                      {t.slip.drugCode}: #{item.pmbiMatch.drugCode} — {item.pmbiMatch.genericName}
                    </span>
                  ) : (
                    <span className="text-slate-600">{t.slip.noPmbiCode}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {nearestKendra && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs">
            <p className="font-bold text-slate-900">
              {t.slip.nearestKendra}: {nearestKendra.name} ({nearestKendra.kendra_code})
            </p>
            <p className="mt-0.5 text-slate-600">
              Tel: {nearestKendra.phone} · PIN {nearestKendra.pin}
            </p>
          </div>
        )}

        {/* Check It's Genuine at the Counter */}
        <div className="mt-4 rounded-xl border border-teal-200 bg-teal-50 p-3.5">
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#0F766E] uppercase">
            <ShieldCheck className="h-4 w-4" />
            <span>{t.slip.genuineTitle}</span>
          </h3>
          <ul className="mt-2 space-y-1 text-xs text-slate-800">
            <li>• {t.slip.genuine1}</li>
            <li>• {t.slip.genuine2}</li>
            <li>• {t.slip.genuine3}</li>
            <li className="font-bold text-[#0F766E]">• {t.slip.genuine4}</li>
          </ul>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
          {t.report.rule65Banner}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPng}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F766E] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#0D655E]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t.slip.downloadPng}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? t.slip.copied : t.slip.copyWhatsApp}</span>
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>{t.slip.shareWhatsApp}</span>
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t.slip.printSlip}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
