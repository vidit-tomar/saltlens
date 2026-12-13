import { ShieldCheck } from 'lucide-react';

export function App() {
  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F766E] text-white">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <span className="text-lg font-bold tracking-tight text-slate-900">
              SaltLens
            </span>
          </div>
          <span className="rounded-full bg-teal-50 px-2.5 py-1 text-xs font-medium text-[#0F766E] ring-1 ring-teal-200">
            Non-Commercial • Informational
          </span>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center px-4 py-12 text-center">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          SaltLens
        </h1>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          Public medicine price transparency utility scaffold is running.
        </p>
      </main>
    </div>
  );
}

export default App;
