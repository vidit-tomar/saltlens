import { Check, Copy, Download, MessageCircle, Printer, ShieldCheck, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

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

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t.slip.title}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#241F19]/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
    >
      <div
        id="counter-slip-printable"
        onClick={(e) => e.stopPropagation()}
        className="animate-popover-enter max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-[#DDD0BA] bg-[#FAF5EB] p-5 shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E7DCC8] pb-3.5">
          <div>
            <p className="font-mono text-[10px] font-bold tracking-wider text-[#1B5E53] uppercase">
              {t.app.badge}
            </p>
            <h2 className="mt-0.5 text-lg font-extrabold tracking-[-0.02em] text-[#241F19]">
              SaltLens - {t.slip.title}
            </h2>
            <p className="mt-0.5 text-xs text-[#5A5144]">{t.slip.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.slip.close}
            className="rounded-lg p-1.5 text-[#5A5144] transition hover:bg-[#E6DAC4] hover:text-[#241F19]"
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
                className="rounded-xl border border-[#DDD0BA] bg-[#F1E8D7] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#241F19] capitalize">
                    {idx + 1}. {inn}
                  </span>
                  <span className="rounded-md bg-[#FAF5EB] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#5A5144] ring-1 ring-[#D4C5AC] uppercase">
                    {item.normalized.releaseType} · {item.normalized.dosageForm}
                  </span>
                </div>
                <div className="mt-1.5">
                  {item.pmbiMatch ? (
                    <span className="font-semibold text-[#1B5E53]">
                      <span className="font-mono">
                        {t.slip.drugCode}: #{item.pmbiMatch.drugCode}
                      </span>{' '}
                      - {item.pmbiMatch.genericName}
                    </span>
                  ) : (
                    <span className="text-[#5A5144]">{t.slip.noPmbiCode}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {nearestKendra && (
          <div className="mt-4 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7]/60 px-3.5 py-2.5 text-xs">
            <p className="font-bold text-[#241F19]">
              {t.slip.nearestKendra}: {nearestKendra.name} ({nearestKendra.kendra_code})
            </p>
            <p className="mt-0.5 font-mono text-[11px] text-[#5A5144]">
              {nearestKendra.phone.trim()
                ? `Tel: ${nearestKendra.phone.trim()} · PIN ${nearestKendra.pin}`
                : `PIN ${nearestKendra.pin} · ${nearestKendra.address}`}
            </p>
          </div>
        )}

        {/* Check It's Genuine at the Counter */}
        <div className="mt-4 rounded-xl border border-[#B8CCC0] bg-[#E3ECE6] p-3.5">
          <h3 className="flex items-center gap-1.5 text-xs font-bold text-[#1B5E53] uppercase">
            <ShieldCheck className="h-4 w-4" />
            <span>{t.slip.genuineTitle}</span>
          </h3>
          <ul className="mt-2 space-y-1 text-xs text-[#241F19]">
            <li>• {t.slip.genuine1}</li>
            <li>• {t.slip.genuine2}</li>
            <li>• {t.slip.genuine3}</li>
            <li className="font-bold text-[#1B5E53]">• {t.slip.genuine4}</li>
          </ul>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-[#5A5144]">
          {t.report.rule65Banner}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadPng}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1B5E53] px-3 py-2.5 text-xs font-semibold text-[#FAF5EB] transition hover:bg-[#144940] active:scale-[0.98]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{t.slip.downloadPng}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7] px-3 py-2.5 text-xs font-semibold text-[#241F19] transition hover:bg-[#E6DAC4] active:scale-[0.98]"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-[#1B5E53]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copied ? t.slip.copied : t.slip.copyWhatsApp}</span>
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#256B52] px-3 py-2.5 text-xs font-semibold text-[#FAF5EB] transition hover:bg-[#1C5440] active:scale-[0.98]"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>{t.slip.shareWhatsApp}</span>
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DDD0BA] bg-[#F1E8D7] px-3 py-2.5 text-xs font-semibold text-[#241F19] transition hover:bg-[#E6DAC4] active:scale-[0.98]"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>{t.slip.printSlip}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
