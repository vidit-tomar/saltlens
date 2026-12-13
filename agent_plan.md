# SaltLens — Complete Engineering & Agent Execution Plan

> **Instructions for Antigravity Agent:** Read this entire document before writing any code. Execute **Phase 0 through Phase 6** sequentially. Do not advance to the next phase until every item in the current phase's **Definition of Done** passes. Never invent clinical advice, never use fuzzy matching for medicine substitutions, and never persist user prescription images or GPS coordinates.

## 1. Project Identity & Mission

* **Project Name:** `SaltLens` (independent, non-commercial, zero-revenue public utility).
* **Target Live URL:** `https://saltlens.pages.dev` (Cloudflare Pages Free Tier).
* **Branding Rule:** **NEVER** use "Jan Aushadhi," "PMBJP," "Jan Aushadhi Sugam," or any Indian government emblem in the app name, logo, or domain. Mention Jan Aushadhi strictly as a factual data source inside results with clear PMBI attribution.
* **Core Mission:** A frictionless, mobile-first Progressive Web App (PWA) where Indian patients upload a doctor's prescription photo (or type a medicine name) and receive an instant **4-in-1 Transparency Report**:
  1. **Jan Aushadhi Exact Match** (PMBI Drug Code, official MRP, per-strip & annualized savings).
  2. **Cheaper Branded Exact-Salt Fallbacks** (when a Jan Aushadhi equivalent is unavailable).
  3. **NPPA Legal Ceiling Price Check** (DPCO 2013 statutory ceiling comparison).
  4. **CDSCO Banned FDC Alert** (Section 26A prohibited Fixed-Dose Combination check).
* **Actionable Output:** A shareable/printable **Pharmacist Counter Slip** (with a counter-authenticity checklist) + the **3 nearest Jan Aushadhi Kendras** (with 1-tap Call, pre-filled WhatsApp stock check, and Google Maps directions).
* **Operating Cost Target:** **₹0/month recurring** using Cloudflare Pages + Pages Functions (Free Tier), Cloudflare D1 (Free Tier), client-side Leaflet/OpenStreetMap geospatial search, and Gemini Paid Tier 1 (`gemini-3.5-flash-lite`) funded via the owner's Google AI Pro $10/month Cloud credits (with a $9/month hard spend cap).

## 2. Non-Negotiable Safety, Privacy & Legal Guardrails

1. **Deterministic 5-Tuple Exact Matching Only (Zero Fuzzy Substitutions):**
   * Every medicine must be normalized into a strict 5-tuple:
     `(sorted_canonical_salts, salt_form_or_ester, exact_strength, release_type, dosage_form)`
   * Match **only on 5/5 equality**. Never return a "closest match." Different strengths (`40 mg` vs `80 mg`) or release kinetics (`IR` vs `SR`/`ER`/`XR`/`DR`/`DT`) are strictly non-interchangeable.
2. **Narrow Therapeutic Index (NTI) Safety Lock:**
   * Automatically display a prominent red warning banner for NTI drugs (`levothyroxine`, `warfarin`, `phenytoin`, `carbamazepine`, `lithium`, `digoxin`, `theophylline`, `tacrolimus`, `cyclosporine`, `valproate`, `amiodarone`) advising patients **not** to switch brands without explicit doctor sign-off.
3. **Human-in-the-Loop Verification:**
   * Never jump directly from prescription upload to results. Always present extracted medicines for user confirmation/editing first. Any item with `conf < 0.75` or `legible === false` must be flagged **`Needs Manual Check`** instead of guessed.
4. **Zero User Data Persistence (DPDP Act 2023 / Rules 2025 Hygiene):**
   * Resize images to max `1024px` JPEG, strip EXIF metadata, and force an **in-browser patient-name blackout canvas** before any bytes leave the user's device.
   * Process images strictly in Cloudflare Pages Function RAM. Never write images, extracted medicine lists, or GPS coordinates to D1, KV, R2, or console logs.
   * Gate uploads behind an explicit **18+ DPDP informational consent checkbox**.
   * Include **zero** third-party analytics, session replays, ads, or affiliate links.
5. **Informational Only (CDSCO & Rule 65 Compliance):**
   * No symptom checkers, dosage calculators, or drug-interaction clinical advice.
   * Label all outputs as informational public-catalog references requiring doctor/pharmacist confirmation under Rule 65 of the Drugs & Cosmetics Rules, 1945.
6. **Clean Data Sourcing Only:**
   * Use only official public government catalogs (PMBI Product & MRP List, PMBI Kendra Directory, NPPA DPCO Compendium, CDSCO Section 26A Gazettes) and openly licensed Indian branded medicine CSVs. **Never** write scrapers for commercial e-pharmacies (1mg, PharmEasy, Netmeds, Truemeds).

## 3. Tech Stack & Repository Structure

* **Frontend:** React 19 + TypeScript + Vite + Tailwind CSS + `vite-plugin-pwa` + Leaflet (OpenStreetMap tiles) + lightweight i18n (`en` / `hi`).
* **Hosting & Static Edge:** **Cloudflare Pages** (`saltlens.pages.dev`) — unlimited free static bandwidth for the React PWA and Kendra JSON shards.
* **Backend API:** **Cloudflare Pages Functions** (`functions/api/[[route]].ts`) powered by **Hono** (`hono/cloudflare-pages`) + `zod` validation. Static assets never invoke Functions; only `/api/*` requests count toward the 100,000 requests/day free tier.
* **Database:** Cloudflare D1 (SQLite) bound to Pages Functions as `DB`. Free tier: 5M row reads/day, 100k row writes/day, 5 GB storage. **Hard rule:** Every query must use a B-tree index (`EXPLAIN QUERY PLAN` must show zero `SCAN TABLE`).
* **Vision OCR:** `@google/genai` using **`gemini-3.5-flash-lite`** with strict structured JSON output. *(Do not use retired models like `gemini-2.0-flash-lite` or `gemini-2.5-flash-lite`.)*
* **Bot & Quota Protection:** Cloudflare Turnstile + per-IP sliding-window rate limit (8 scans/hour) on `/api/extract`.
* **Geospatial Engine:** Offline-geocoded PMBI Kendra JSON shards under `public/data/kendras/{pin2}.json` + `centroids.json`. Haversine distance runs 100% in the browser.

```text
saltlens/
├── AGENT_PLAN.md
├── wrangler.jsonc                 # Cloudflare Pages + D1 binding config
├── vite.config.ts                 # React + Tailwind + vite-plugin-pwa
├── package.json
├── db/
│   ├── schema.sql                 # D1 tables + mandatory B-tree indexes
│   └── seed_sample.sql            # 100+ realistic Indian Rx drugs for dev/test
├── etl/                           # Python 3.11+ offline data pipeline
│   ├── requirements.txt
│   ├── normalizer.py              # Canonical 5-tuple salt normalizer
│   ├── build_d1_sql.py            # Parses PMBI/NPPA/CDSCO/open brand CSV -> chunked SQL
│   ├── shard_kendras.py           # Shards PMBI Kendras by 2-digit PIN prefix
│   └── tests/
│       └── test_normalizer.py     # 100+ unit tests (IR/SR, strength, FDC traps)
├── shared/                        # Shared TS types & 5-tuple normalizer mirror
│   ├── types.ts
│   ├── nti_list.ts
│   ├── normalizer.ts
│   └── normalizer.test.ts         # Parity tests against Python normalizer
├── functions/                     # Cloudflare Pages Functions (Hono API)
│   ├── api/
│   │   └── [[route]].ts           # Catch-all Hono entry point (handle(app))
│   ├── routes/
│   │   ├── extract.ts             # POST /api/extract (Turnstile + Gemini Flash-Lite)
│   │   ├── lookup.ts              # POST /api/lookup (D1 indexed exact-match engine)
│   │   └── search.ts              # GET  /api/search?q= (prefix autocomplete)
│   └── lib/
│       ├── gemini.ts              # Structured JSON extraction + Zod validation
│       ├── turnstile.ts           # Siteverify check
│       └── ratelimit.ts           # Per-IP throttle (hashed IP only)
├── public/
│   └── data/
│       └── kendras/               # PIN-sharded static Kendra JSON + centroids.json
├── src/                           # Mobile-first React PWA
│   ├── main.tsx
│   ├── App.tsx
│   ├── i18n/
│   │   ├── en.json                # English UI strings & disclaimers
│   │   ├── hi.json                # Hindi (हिंदी) UI strings & disclaimers
│   │   └── useI18n.ts
│   ├── components/
│   │   ├── UploadHome.tsx         # Screen 1: Upload / Type + DPDP Consent + Lang toggle
│   │   ├── RedactCanvas.tsx       # Screen 2a: EXIF strip + resize + blackout overlay
│   │   ├── VerifyList.tsx         # Screen 2b: Human-in-the-loop edit/confirm chips
│   │   ├── ReportView.tsx         # Screen 3a: 4-in-1 Transparency & Savings Report
│   │   ├── KendraMap.tsx          # Screen 3b: Leaflet OSM + Call + WhatsApp Stock Check
│   │   └── CounterSlipModal.tsx   # Printable/PNG/WhatsApp Slip + Authenticity Guide
│   └── lib/
│       ├── imagePrep.ts           # Canvas resize (max 1024px) & EXIF stripping
│       ├── geo.ts                 # PIN shard loader + Haversine distance
│       └── slipExport.ts          # Canvas PNG generator + WhatsApp text formatter
├── eval/                          # Portfolio-grade accuracy benchmark
│   ├── benchmark_cases.json       # 60-100 ground-truth cases (including traps)
│   └── run_benchmark.ts           # Computes Precision, Recall, Unsafe Sub Rate
└── .github/workflows/ci.yml       # Typecheck, Vitest, Pytest, Eval Benchmark
```

## 4. Phased Execution Plan

### Phase 0: Project Scaffolding & Cloudflare Pages Config

1. Initialize Vite + React + TypeScript project; install `hono`, `zod`, `@google/genai`, `leaflet`, `@types/leaflet`, `lucide-react`, `tailwindcss`, `vite-plugin-pwa`, and dev dependencies `wrangler`, `vitest`, `@cloudflare/workers-types`.
2. Configure `vite.config.ts` with React, Tailwind, and `vite-plugin-pwa` (app name `SaltLens`, theme color `#0F766E`, installable icons).
3. Create `wrangler.jsonc` for Cloudflare Pages:
   * `"name": "saltlens"`, `"compatibility_date": "2026-12-13"`, `"pages_build_output_dir": "./dist"`.
   * Bind D1 database as `DB` (`database_name: "saltlens-db"`).
   * Add `vars` (`TURNSTILE_SITE_KEY`, `DATA_AS_ON_DATE`). Keep `GEMINI_API_KEY` and `TURNSTILE_SECRET_KEY` strictly in `.dev.vars` (gitignored) and Cloudflare Pages Environment Variables (Encrypted Secrets).
4. Create `functions/api/[[route]].ts` using `Hono` + `handle` from `hono/cloudflare-pages` with base path `/api`, and add `GET /api/health` returning `{ ok: true, app: "SaltLens", dataAsOn: env.DATA_AS_ON_DATE }`.
5. Add npm scripts: `"dev:pages": "npm run build && wrangler pages dev dist"` (and optional Vite proxy for HMR).

* **Definition of Done:** Local Pages dev serves the React app and `GET /api/health` returns `200 OK`.

### Phase 1: Deterministic 5-Tuple Salt Normalizer & Test Suite

Implement identical normalization logic in `etl/normalizer.py` and `shared/normalizer.ts`:

1. **Salt Parsing:** Lowercase; split multi-salt FDCs on `+`, `/`, `with`, `&`; strip pharmacopoeia suffixes (`IP`, `BP`, `USP`, `Ph.Eur`); map Indian synonyms to WHO INN (`acetaminophen` -> `paracetamol`, `l-thyroxine`/`thyroxine sodium` -> `levothyroxine`, `amoxycillin` -> `amoxicillin`, `cholecalciferol` -> `vitamin d3`).
2. **Salt Form / Ester Retention:** Preserve clinically distinct forms (`metoprolol succinate` vs `metoprolol tartrate`, `diclofenac sodium` vs `diclofenac potassium`).
3. **Strength Normalization:** Standardize `mcg`/`µg` -> `mcg`, `gm`/`g` -> `mg` (for solids), `iu`, `mg/5ml`, `% w/v`. Sort multi-salt pairs alphabetically by canonical salt name so `Telmisartan 40mg + Amlodipine 5mg` == `Amlodipine 5mg + Telmisartan 40mg`.
4. **Release Kinetics Enum:** `IR` (default), `SR` (sustained/prolonged/PR), `ER` (extended/XR/XL), `CR` (controlled), `DR` (delayed/EC/enteric-coated/gastro-resistant), `DT` (dispersible/MD/ODT). Strictly non-interchangeable.
5. **Dosage Form Enum:** `tablet`, `capsule`, `syrup`, `suspension`, `injection`, `eye_drop`, `ear_drop`, `cream`, `ointment`, `gel`, `inhaler`, `powder`, `sachet`, `other`.
6. **Composite Exact Match Key:** `{sorted_salts_with_strengths}|{release_type}|{dosage_form}` (e.g., `amlodipine:5mg+telmisartan:40mg|IR|tablet`).
7. **NTI Flagging:** Check canonical salts against `shared/nti_list.ts`.

* **Definition of Done:** 100+ unit tests pass in both `pytest etl/tests/test_normalizer.py` and `npx vitest run shared/normalizer.test.ts` with 100% cross-language parity, covering order invariance, strength isolation (`40mg` != `80mg`, `500mcg` != `500mg`), release-type isolation (`IR` != `SR`), and dosage-form isolation.

### Phase 2: Cloudflare D1 Schema & Offline ETL Pipeline

1. Create `db/schema.sql` with 4 tables and mandatory B-tree indexes:
   * `pmbi_generics` (`drug_code PK`, `generic_name`, `exact_match_key`, `salts_json`, `release_type`, `dosage_form`, `pack_size`, `pack_unit`, `mrp_inr`, `unit_price_inr`, `is_nti`, `updated_at`) -> `INDEX idx_pmbi_exact ON pmbi_generics(exact_match_key)`.
   * `branded_drugs` (`id PK`, `brand_name`, `brand_name_norm`, `manufacturer`, `exact_match_key`, `salts_json`, `release_type`, `dosage_form`, `pack_size`, `mrp_inr`, `unit_price_inr`, `is_nti`, `source_dataset`, `updated_at`) -> `INDEX idx_brand_prefix ON branded_drugs(brand_name_norm)` and `INDEX idx_brand_exact ON branded_drugs(exact_match_key, unit_price_inr ASC)`.
   * `nppa_ceilings` (`id PK`, `exact_match_key`, `formulation_desc`, `ceiling_price_per_unit`, `unit_desc`, `notification_ref`, `effective_date`) -> `INDEX idx_nppa_exact ON nppa_ceilings(exact_match_key)`.
   * `cdsco_banned_fdcs` (`id PK`, `salt_signature`, `gazette_ref`, `ban_date`, `official_description`) -> `INDEX idx_cdsco_sig ON cdsco_banned_fdcs(salt_signature)`.
2. Write `etl/build_d1_sql.py` to ingest raw public CSVs from `etl/raw/` and emit chunked `.sql` files (<= 5,000 statements per file to respect D1's 100k daily row-write cap).
3. Write `db/seed_sample.sql` with 100+ realistic Indian medicines (Telma 40, Telma 80, Pantocid 40, Glycomet 500, Glycomet 500 SR, Atorva 10, Ecosprin 75, Thyronorm 50mcg [NTI], Dolo 650, plus 5 real CDSCO-banned FDCs and NPPA ceiling entries).
4. Write `etl/shard_kendras.py` to output `public/data/kendras/{pin2}.json` (`kendra_code`, `name`, `address`, `pin`, `lat`, `lng`, `phone`, `state`) and `public/data/kendras/centroids.json`. Include sample shards (`12.json` Gurugram, `11.json` Delhi) for immediate local testing.

* **Definition of Done:** Local D1 executes `schema.sql` and `seed_sample.sql` cleanly; `EXPLAIN QUERY PLAN` confirms `SEARCH ... USING INDEX` on every lookup query with zero `SCAN TABLE`.

### Phase 3: Stateless Backend API (Pages Functions + Gemini 3.5 Flash-Lite)

Implement three Hono routes in `functions/routes/` wired into `functions/api/[[route]].ts`:

1. **`POST /api/extract`:**
   * Reject payloads > 1.5 MB.
   * Verify Cloudflare Turnstile token (bypassable only when `ENVIRONMENT === "local"`).
   * Enforce per-IP rate limit (8 scans/hour; store only hashed IP + counter, never prescription data).
   * Call **`gemini-3.5-flash-lite`** via `@google/genai` with `responseMimeType: "application/json"`, a concise `responseSchema`, and `maxOutputTokens: 2048`.
   * Prompt instruction: *"Extract only visible medicine names, strengths, dosage forms, and frequency notations from this Indian medical prescription. Ignore any patient or doctor details. If handwriting is illegible, set legible=false and conf < 0.5 instead of guessing."*
   * Validate response with `zod`, attach top 3 D1 prefix candidates per item for user verification, and return immediately without logging request/response payloads.
2. **`GET /api/search?q=<prefix>`:**
   * Normalize `q` (`trim().toLowerCase()`), require length >= 2.
   * Query `branded_drugs` using range prefix scan (`WHERE brand_name_norm >= ? AND brand_name_norm < ? LIMIT 10`) hitting `idx_brand_prefix`.
3. **`POST /api/lookup`:**
   * Accept user-verified medicines; compute `exact_match_key` via `shared/normalizer.ts`.
   * Query `pmbi_generics` (exact match), top 5 cheapest `branded_drugs` (exact match), `nppa_ceilings` (exact match + `above_ceiling` flag), and `cdsco_banned_fdcs` (`salt_signature` match).
   * Attach `is_nti` flag and compute per-unit, monthly (default 30 units/mo or frequency-based), and annualized INR savings.

* **Definition of Done:** Vitest integration tests pass for `/api/search`, `/api/lookup` (exact match, no-match fallback, NPPA flag, CDSCO ban flag, NTI lock), and mocked `/api/extract` validation + rate-limit rejection.

### Phase 4: Privacy-First Mobile PWA Frontend (3-Screen Flow + Trust Upgrades)

Design a crisp, high-trust medical-utility UI (white canvas, deep emerald/teal `#0F766E` accents, mobile-first `390px` layout scaling cleanly to desktop):

1. **Global Top Bar & Bilingual Toggle (`src/i18n/{en,hi}.json`):**
   * `SaltLens` logo + `Non-Commercial • Informational` badge + **English / हिंदी** language toggle (translates all UI labels, consent text, warnings, and counter-slip headers at ₹0 cost).
2. **Screen 1 — `UploadHome.tsx`:**
   * Banner: `No Login • No Data Stored • Zero Cost`.
   * Primary CTA: **Upload Prescription Photo** (`accept="image/*" capture="environment"`).
   * Secondary CTA: Instant medicine search bar powered by `/api/search` (0 Gemini quota).
   * Mandatory **DPDP Pre-Upload Consent Checkbox** (disables upload until checked): *"I confirm I am 18+, using this strictly for informational price lookup, and consent to stateless image text extraction via Google Gemini API with zero storage on SaltLens servers."*
   * Attribution footer: `Data sources: PMBI, NPPA DPCO 2013, CDSCO Gazettes | As on [Date]`.
3. **Screen 2a — `RedactCanvas.tsx` (In-Browser Privacy Shield):**
   * Strips EXIF metadata and resizes photo to max `1024px` JPEG in browser RAM.
   * Renders a draggable/resizable opaque black rectangle over the top 25% by default (*"Drag to hide patient name, age & phone"*) + freehand blackout brush.
   * Burns blackout permanently into the exported JPEG blob before requesting Turnstile and POSTing to `/api/extract`.
4. **Screen 2b — `VerifyList.tsx` (Human-in-the-Loop Verification):**
   * Editable list of extracted medicines showing Brand, Canonical Salt + Strength, Release Type, and Dosage Form.
   * Items with `conf < 0.75` or `legible === false` show an amber **`Needs Manual Check`** badge with inline `/api/search` autocomplete.
5. **Screen 3 — `ReportView.tsx`, `KendraMap.tsx`, & `CounterSlipModal.tsx`:**
   * **Savings Hero Card:** Monthly & projected annual INR savings with duration toggle (10 days / 1 month / 1 year).
   * **Medicine Cards:** Prescribed brand + per-unit MRP; Jan Aushadhi exact match (PMBI Drug Code, MRP, % saved) or explicit *"No Jan Aushadhi exact match available"* state; collapsible **Cheaper Branded Exact-Salt Alternatives**; **NPPA Ceiling Price** status; **NTI Red Warning Banner**; and **CDSCO Banned FDC Alert** banner.
   * **Nearest 3 Jan Aushadhi Kendras (`KendraMap.tsx`):** Supports browser GPS (`navigator.geolocation`) or 6-digit PIN input. Loads only relevant `public/data/kendras/{pin2}.json` shard(s), computes Haversine distances locally, renders pins on Leaflet/OSM, and gives each Kendra **3 action buttons**:
     * **Call** (`tel:+91...`)
     * **WhatsApp Stock Check** (`https://wa.me/91{phone}?text=...` pre-filled with: *"Namaste, kya aapke Kendra par PMBI Drug Code [CODE] ([Generic Name + Strength]) stock mein available hai?"*)
     * **Directions** (`https://www.google.com/maps/dir/?api=1&destination=LAT,LNG`)
   * **Pharmacist Counter Slip (`CounterSlipModal.tsx`):** Generates both a downloadable PNG card and WhatsApp-formatted text listing **PMBI Drug Code, Generic INN, Strength, Release Type**, nearest Kendra phone, the mandatory Rule 65 disclaimer, **AND a "Check It's Genuine at the Counter" box**:
     * Ask specifically by **PMBI Drug Code**
     * Verify the **PMBJP logo & `PMBJK…` store code**
     * Insist on a **printed bill at or below official MRP**
     * Official PMBI Helpline: **`1800-180-8080`**

* **Definition of Done:** Responsive pass on `390x844` and desktop; Hindi toggle updates all UI strings cleanly; DevTools Network tab confirms zero GPS or unredacted image transmission.

### Phase 5: Portfolio-Grade Evaluation Benchmark & CI

1. Create `eval/benchmark_cases.json` with **60–100 ground-truth cases**: single-salt chronic drugs, reversed-order multi-salt FDCs, `IR` vs `SR`/`ER`/`DR` traps, strength traps (`Telma 40` vs `Telma 80`, `50mcg` vs `75mcg`), NTI drugs, NPPA overpriced items, and CDSCO banned FDCs.
2. Create `eval/run_benchmark.ts` to run all cases against the deterministic matching engine and print a Markdown scorecard:
   * **Exact-Match Precision** (Target: `100%`)
   * **Unsafe Substitution Rate** (Target: `0.0%` — CI fails if `> 0`)
   * **NTI Detection Recall** (Target: `100%`)
   * **CDSCO Banned FDC Recall** (Target: `100%`)
3. Add `.github/workflows/ci.yml` running `tsc --noEmit`, `vitest`, `pytest`, and `npm run benchmark` on every push/PR.

* **Definition of Done:** `npm run benchmark` exits `0` with `0.0%` unsafe substitutions and outputs a clean Markdown table.

### Phase 6: Documentation & Build Verification

1. Write a recruiter-ready `README.md` covering: problem statement, stateless privacy architecture diagram, 5-tuple deterministic matching rationale + live benchmark table, ₹0/month Cloudflare Pages + D1 + Gemini 3.5 Flash-Lite architecture, public data attribution, and DPDP/CDSCO compliance design notes.
2. Verify `npm run build` compiles cleanly with zero TypeScript or bundler errors.

* **Definition of Done:** Clean production build in `dist/` ready for `npx wrangler pages deploy dist --project-name=saltlens`.

## 5. Human-Only Deployment Checklist (Post-Agent)

The user will perform these external account steps once Phase 6 is complete:

1. **Claim `saltlens.pages.dev` First:** In Cloudflare Dashboard -> **Workers & Pages** -> Create a Pages project named `saltlens` and confirm it assigns `saltlens.pages.dev` without a random suffix. **Do not delete the project once claimed.**
2. **Google AI Studio (₹0/mo recurring):** Sign in with primary Google AI Pro account -> claim **$10/month Developer Program Cloud credits** -> complete one-time $5 Prepay Cloud Billing activation -> set a **$9/month hard spend cap** -> create Paid Tier 1 `GEMINI_API_KEY`.
3. **Cloudflare D1 & Turnstile (Free Plan):** Run `npx wrangler login`, create D1 (`npx wrangler d1 create saltlens-db`), update `database_id` in `wrangler.jsonc`, bind `DB` in Cloudflare Pages Settings -> Functions -> D1 database bindings, and create a free Turnstile widget.
4. **Public Datasets:** Download official PMBI Product List, PMBI Kendra Directory, NPPA DPCO Compendium, CDSCO Section 26A list, and an openly licensed Indian branded medicines CSV into `etl/raw/`, then run `python etl/build_d1_sql.py` and `python etl/shard_kendras.py`.
5. **Seed, Secrets & Deploy:**
   * Apply D1 schema and chunked SQL batches (`npx wrangler d1 execute saltlens-db --remote --file=...`).
   * Add `GEMINI_API_KEY` and `TURNSTILE_SECRET_KEY` as Encrypted Secrets in Cloudflare Pages Dashboard -> Settings -> Environment Variables.
   * Deploy live via `npm run build && npx wrangler pages deploy dist --project-name=saltlens` (or connect GitHub for automatic deploys to `https://saltlens.pages.dev`).