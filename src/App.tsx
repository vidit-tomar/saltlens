import { ArrowLeft, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { normalizeMedicine } from '../shared/normalizer.ts';
import type {
  ExtractedMedicineItem,
  LookupResponse,
  SearchBrandResult,
  VerifiedMedicineInput,
} from '../shared/types.ts';
import { CounterSlipModal } from './components/CounterSlipModal.tsx';
import { KendraLocator } from './components/KendraLocator.tsx';
import { RedactCanvas } from './components/RedactCanvas.tsx';
import { ReportView } from './components/ReportView.tsx';
import { SaltLensLogo } from './components/SaltLensLogo.tsx';
import { UploadHome, type OpenKendraParams } from './components/UploadHome.tsx';
import { VerifyList, type EditableMedicineDraft } from './components/VerifyList.tsx';
import { I18nProvider, useI18n } from './i18n/useI18n.ts';
import type { KendraWithDistance } from './lib/geo.ts';
import { resolveTurnstileSiteKey } from './lib/turnstileClient.ts';

type Screen = 'home' | 'redact' | 'verify' | 'report' | 'kendras';

interface RuntimeConfig {
  dataAsOn: string;
  turnstileSiteKey: string;
  localMode: boolean;
}

function extractedToDrafts(items: ExtractedMedicineItem[]): EditableMedicineDraft[] {
  return items.map((item, idx) => {
    const rawCombo = `${item.saltText} ${item.strength}`.trim();
    const norm = rawCombo
      ? normalizeMedicine(rawCombo, {
          releaseType: item.releaseType || undefined,
          dosageForm: item.dosageForm || undefined,
        })
      : null;

    const parsedSalts =
      norm && norm.salts.length > 0
        ? norm.salts.map((s) => ({ salt: s.canonicalSalt, strength: s.strength }))
        : [{ salt: item.saltText, strength: item.strength }];

    return {
      localId: `ext-${Date.now()}-${idx}`,
      brandName: item.brandName,
      salts: parsedSalts,
      releaseType: (item.releaseType || norm?.releaseType || 'IR') as EditableMedicineDraft['releaseType'],
      dosageForm: (item.dosageForm || norm?.dosageForm || 'tablet') as EditableMedicineDraft['dosageForm'],
      hasExplicitFormMeta: Boolean(item.releaseType || item.dosageForm || norm),
      needsManualCheck: item.needsManualCheck,
      candidates: item.candidates ?? [],
    };
  });
}

function searchBrandsToDrafts(brands: SearchBrandResult[]): EditableMedicineDraft[] {
  return brands.map((b, idx) => ({
    localId: `search-${b.id}-${idx}`,
    brandName: b.brandName,
    salts: b.salts.map((s) => ({ salt: s.canonicalSalt, strength: s.strength })),
    releaseType: b.releaseType,
    dosageForm: b.dosageForm,
    hasExplicitFormMeta: true,
    needsManualCheck: false,
    candidates: [],
    currentUnitPriceInr: b.unitPriceInr,
    currentMrpInr: b.mrpInr,
    packSize: b.packSize,
  }));
}

function SaltLensShell() {
  const { lang, setLang, t } = useI18n();
  const [screen, setScreen] = useState<Screen>('home');
  const [config, setConfig] = useState<RuntimeConfig>(() => ({
    dataAsOn: '2026-12-13',
    turnstileSiteKey: resolveTurnstileSiteKey({
      viteSiteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY,
      isDev: import.meta.env.DEV,
    }),
    localMode: false,
  }));

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [drafts, setDrafts] = useState<EditableMedicineDraft[]>([]);
  const [report, setReport] = useState<LookupResponse | null>(null);
  const [nearestKendra, setNearestKendra] = useState<KendraWithDistance | null>(null);
  const [kendraLaunch, setKendraLaunch] = useState<OpenKendraParams>({});
  const [slipOpen, setSlipOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { dataAsOn?: string; turnstileSiteKey?: string; localMode?: boolean } | null) => {
        if (!cancelled && data) {
          setConfig({
            dataAsOn: data.dataAsOn || '2026-12-13',
            turnstileSiteKey: resolveTurnstileSiteKey({
              viteSiteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY,
              runtimeSiteKey: data.turnstileSiteKey,
              isDev: import.meta.env.DEV,
            }),
            localMode: Boolean(data.localMode),
          });
        }
      })
      .catch(() => {
        // Use safe default config if offline.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleStartOver = () => {
    setSelectedFile(null);
    setDrafts([]);
    setReport(null);
    setKendraLaunch({});
    setSlipOpen(false);
    setScreen('home');
  };

  const handleConfirmVerify = async (items: VerifiedMedicineInput[]) => {
    const res = await fetch('/api/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(errBody.error ?? 'Lookup request failed.');
    }
    const data = (await res.json()) as LookupResponse;
    setReport(data);
    setScreen('report');
  };

  const handleNearestChange = useCallback((nearest: KendraWithDistance | null) => {
    setNearestKendra(nearest);
  }, []);

  const workflowSteps: Array<{ key: Screen; label: string }> = [
    ...(selectedFile ? [{ key: 'redact' as const, label: t.app.steps.redact }] : []),
    { key: 'verify', label: t.app.steps.verify },
    { key: 'report', label: t.app.steps.report },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#EFE6D5] bg-[radial-gradient(ellipse_at_top,_rgba(250,245,235,0.7),_transparent_58%)] text-[#241F19]">
      <header className="sticky top-0 z-30 border-b border-[#DDD0BA] bg-[#F5EFE3]/88 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-3.5 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={handleStartOver}
            className="group flex items-center gap-2.5 text-left focus:outline-none"
          >
            <SaltLensLogo className="h-8 w-8 shrink-0 rounded-xl shadow-xs transition group-hover:scale-[1.03]" />
            <span className="text-base font-extrabold tracking-[-0.025em] text-[#241F19]">
              {t.app.name}
            </span>
          </button>

          {screen !== 'home' && screen !== 'kendras' && (
            <nav
              aria-label="Progress"
              className="hidden items-center gap-1 rounded-full bg-[#E6DAC4] p-1 ring-1 ring-[#D8C9B0] md:flex"
            >
              {workflowSteps.map((step, idx) => {
                const active = screen === step.key;
                return (
                  <span
                    key={step.key}
                    className={`rounded-full px-3 py-0.5 text-[11px] font-semibold transition ${
                      active
                        ? 'bg-[#FAF5EB] text-[#1B5E53] shadow-2xs ring-1 ring-[#DDD0BA]'
                        : 'text-[#5A5144]'
                    }`}
                  >
                    {idx + 1}. {step.label}
                  </span>
                );
              })}
            </nav>
          )}

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-full bg-[#E6DAC4] px-2.5 py-1 text-[11px] font-medium text-[#5A5144] ring-1 ring-[#DDD0BA] sm:inline-flex">
              <span className="h-1.5 w-1.5 rounded-full bg-[#256B52]" />
              {t.app.badge}
            </span>

            {screen !== 'home' && (
              <button
                type="button"
                onClick={handleStartOver}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD0BA] bg-[#FAF5EB] px-2.5 py-1.5 text-xs font-semibold text-[#241F19] shadow-2xs transition hover:border-[#CBBBA0] hover:bg-[#F1E8D7] active:scale-[0.98]"
              >
                <RotateCcw className="h-3 w-3 text-[#1B5E53]" />
                <span>{t.app.startOver}</span>
              </button>
            )}

            <div
              role="group"
              aria-label="Language selector"
              className="inline-flex items-center rounded-lg bg-[#E6DAC4] p-0.5 ring-1 ring-[#DDD0BA]"
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                aria-pressed={lang === 'en'}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                  lang === 'en'
                    ? 'bg-[#FAF5EB] text-[#241F19] shadow-2xs'
                    : 'text-[#5A5144] hover:text-[#241F19]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('hi')}
                aria-pressed={lang === 'hi'}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                  lang === 'hi'
                    ? 'bg-[#FAF5EB] text-[#241F19] shadow-2xs'
                    : 'text-[#5A5144] hover:text-[#241F19]'
                }`}
              >
                हिंदी
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-3.5 py-4 sm:px-6 sm:py-6">
        <div key={screen} className="animate-view-enter">
        {screen === 'home' && (
          <UploadHome
            dataAsOn={config.dataAsOn}
            onSelectPhoto={(file) => {
              setSelectedFile(file);
              setScreen('redact');
            }}
            onProceedWithSearch={(brands) => {
              setDrafts(searchBrandsToDrafts(brands));
              setScreen('verify');
            }}
            onOpenKendras={(params) => {
              setKendraLaunch(params ?? {});
              setScreen('kendras');
            }}
          />
        )}

        {screen === 'kendras' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setScreen('home')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD0BA] bg-[#FAF5EB] px-3 py-1.5 text-xs font-semibold text-[#241F19] shadow-2xs transition hover:border-[#CBBBA0] hover:bg-[#F1E8D7]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{t.app.back}</span>
              </button>
            </div>
            <KendraLocator
              initialPin={kendraLaunch.initialPin}
              initialCoords={kendraLaunch.initialCoords}
            />
          </div>
        )}

        {screen === 'redact' && selectedFile && (
          <RedactCanvas
            file={selectedFile}
            turnstileSiteKey={config.turnstileSiteKey}
            localMode={config.localMode}
            onExtracted={(extracted) => {
              setDrafts(extractedToDrafts(extracted));
              setScreen('verify');
            }}
            onManualFallback={() => {
              setDrafts([]);
              setScreen('verify');
            }}
            onBack={() => {
              setSelectedFile(null);
              setScreen('home');
            }}
          />
        )}

        {screen === 'verify' && (
          <VerifyList
            initialItems={drafts}
            onConfirm={handleConfirmVerify}
            onBack={() => setScreen(selectedFile ? 'redact' : 'home')}
          />
        )}

        {screen === 'report' && report && (
          <div className="space-y-6">
            <ReportView
              report={report}
              onOpenSlip={() => setSlipOpen(true)}
              onJumpToKendras={() => {
                document.getElementById('kendra-locator-section')?.scrollIntoView({
                  behavior: 'smooth',
                });
              }}
            />
            <KendraLocator onNearestChange={handleNearestChange} />
          </div>
        )}
        </div>
      </main>

      {report && (
        <CounterSlipModal
          open={slipOpen}
          items={report.items}
          nearestKendra={nearestKendra}
          onClose={() => setSlipOpen(false)}
        />
      )}
    </div>
  );
}

export function App() {
  return (
    <I18nProvider>
      <SaltLensShell />
    </I18nProvider>
  );
}

export default App;
