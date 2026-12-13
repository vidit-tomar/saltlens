import { Languages, RotateCcw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { normalizeMedicine } from '../shared/normalizer.ts';
import type {
  ExtractedMedicineItem,
  LookupResponse,
  SearchBrandResult,
  VerifiedMedicineInput,
} from '../shared/types.ts';
import { CounterSlipModal } from './components/CounterSlipModal.tsx';
import { KendraMap } from './components/KendraMap.tsx';
import { RedactCanvas } from './components/RedactCanvas.tsx';
import { ReportView } from './components/ReportView.tsx';
import { UploadHome } from './components/UploadHome.tsx';
import { VerifyList, type EditableMedicineDraft } from './components/VerifyList.tsx';
import { I18nProvider, useI18n } from './i18n/useI18n.ts';
import type { KendraWithDistance } from './lib/geo.ts';

type Screen = 'home' | 'redact' | 'verify' | 'report';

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
      frequency: item.frequency || 'OD',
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
    frequency: 'OD',
    needsManualCheck: false,
    candidates: [],
    currentUnitPriceInr: b.unitPriceInr,
    currentMrpInr: b.mrpInr,
    packSize: b.packSize,
  }));
}

function SaltLensShell() {
  const { t, toggleLang } = useI18n();
  const [screen, setScreen] = useState<Screen>('home');
  const [config, setConfig] = useState<RuntimeConfig>({
    dataAsOn: '2026-12-13',
    turnstileSiteKey: '',
    localMode: false,
  });

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [drafts, setDrafts] = useState<EditableMedicineDraft[]>([]);
  const [report, setReport] = useState<LookupResponse | null>(null);
  const [nearestKendra, setNearestKendra] = useState<KendraWithDistance | null>(null);
  const [slipOpen, setSlipOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/config')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { dataAsOn?: string; turnstileSiteKey?: string; localMode?: boolean } | null) => {
        if (!cancelled && data) {
          setConfig({
            dataAsOn: data.dataAsOn || '2026-12-13',
            turnstileSiteKey: data.turnstileSiteKey || '',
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

  const stepOrder: Array<[Screen, string]> = [
    ['home', t.app.steps.home],
    ['redact', t.app.steps.redact],
    ['verify', t.app.steps.verify],
    ['report', t.app.steps.report],
  ];

  return (
    <div className="min-h-screen bg-slate-50/70 text-slate-900 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3.5 py-2.5 sm:px-6">
          <button
            type="button"
            onClick={handleStartOver}
            className="flex items-center gap-2 text-left"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-white">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <span className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
              {t.app.name}
            </span>
          </button>

          <div className="flex items-center gap-2">
            <span className="hidden rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-[#0F766E] ring-1 ring-teal-200 sm:inline-block">
              {t.app.badge}
            </span>
            <button
              type="button"
              onClick={toggleLang}
              aria-label="Toggle language"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Languages className="h-3.5 w-3.5 text-[#0F766E]" />
              <span>{t.app.langToggle}</span>
            </button>
          </div>
        </div>

        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 border-t border-slate-100 px-3.5 py-1.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
            {stepOrder.map(([key, label]) => (
              <span
                key={key}
                className={`rounded-md px-2 py-0.5 ${
                  screen === key
                    ? 'bg-[#0F766E] font-semibold text-white'
                    : 'text-slate-500'
                }`}
              >
                {label}
              </span>
            ))}
          </div>
          {screen !== 'home' && (
            <button
              type="button"
              onClick={handleStartOver}
              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[#0F766E] hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t.app.startOver}</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-3.5 py-5 sm:px-6 sm:py-7">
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
          />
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
                document.getElementById('kendra-map-section')?.scrollIntoView({
                  behavior: 'smooth',
                });
              }}
            />
            <KendraMap items={report.items} onNearestChange={handleNearestChange} />
            <CounterSlipModal
              open={slipOpen}
              items={report.items}
              nearestKendra={nearestKendra}
              onClose={() => setSlipOpen(false)}
            />
          </div>
        )}
      </main>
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
