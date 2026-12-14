# SaltLens

**Independent, non-commercial, ₹0/month public medicine price transparency PWA for India.**

SaltLens lets patients upload a doctor's prescription photo (or type a brand name directly) to get an instant **4-in-1 Transparency Report** standardized to a 30-unit / 30-day supply:

1. **Jan Aushadhi Exact Match** - Official PMBI Drug Code, generic MRP, and `"Nx cheaper"` savings comparison.
2. **Cheaper Branded Exact-Salt Fallbacks** - Lower-cost branded equivalents sharing the identical 5-tuple clinical profile.
3. **NPPA Statutory Ceiling Check** - DPCO 2013 legal ceiling price comparison (`Within` vs. `Above` ceiling).
4. **CDSCO Section 26A Alert** - Automatic flags for prohibited Fixed-Dose Combinations (FDCs) with Gazette citation.

Each report generates a downloadable/WhatsApp-ready **Pharmacist Counter Slip** with a counter-authenticity checklist and plots the **3 nearest Jan Aushadhi Kendras** client-side with 1-tap Call, WhatsApp stock check, and Google Maps directions.

> **Informational Only (Rule 65, Drugs & Cosmetics Rules, 1945):** SaltLens is a strictly informational public-catalog lookup utility. It does not offer clinical advice, dosage recommendations, or symptom checking, and no medicine, strength, or release profile should be switched without doctor or pharmacist confirmation. SaltLens is completely independent and is not affiliated with PMBI, Jan Aushadhi, NPPA, or CDSCO.

---

## Why SaltLens Exists

Indian retail prescriptions routinely prescribe branded formulations that can cost several multiples of identical generics listed under official PMBI / NPPA catalogs. However, naive string or fuzzy search creates real patient risk:

- **Immediate vs. Modified Release traps:** Confusing `Metformin 500 mg` (`IR`) with `Metformin 500 mg SR` (`SR`) or `DT` alters absorption timing.
- **Salt ester & hydration differences:** `Atorvastatin` vs. `Metoprolol Succinate` vs. `Metoprolol Tartrate` or `Amoxicillin` vs. `Co-Amoxiclav` are non-interchangeable without clinician sign-off.
- **Reversed FDC order & Indian synonyms:** `Metformin 500 + Glimepiride 2` and `Glimepiride 2 mg + Metformin 500 mg` are identical combinations, while `Paracetamol` and `Acetaminophen` or `Thyroxine` and `Levothyroxine` refer to the same INN molecule.
- **Narrow Therapeutic Index (NTI) risk:** Switching brands blindly on drugs such as `levothyroxine`, `warfarin`, or `phenytoin` carries clinical risk.

---

## Deterministic 5-Tuple Matching Engine

SaltLens rejects fuzzy or embedding-based drug matching. Every medicine query and catalog entry is normalized by mirrored Python (`etl/normalizer.py`) and TypeScript (`shared/normalizer.ts`) engines into a canonical 5-tuple key (`exactMatchKey`):

```text
sorted(canonical_salt + salt_form_or_ester + exact_strength) | release_type | dosage_form
```

For example:

```text
"Metformin 500mg SR + Glimepiride 2mg Tablet"
  -> "glimepiride:2mg+metformin:500mg|SR|tablet"
```

### Guardrails Built Into Every Lookup (`/api/lookup`)
- **Strict 5/5 B-Tree Equality:** Database queries hit indexed columns only (`idx_pmbi_exact`, `idx_brand_exact`, `idx_nppa_exact`, `idx_cdsco_sig`, `idx_brand_prefix`) with zero full-table scans.
- **NTI Safety Lock:** Automatically triggers a high-visibility red banner across **11 NTI drugs** (`levothyroxine`, `warfarin`, `phenytoin`, `carbamazepine`, `lithium`, `digoxin`, `theophylline`, `tacrolimus`, `cyclosporine`, `valproate`, `amiodarone`), including acid/salt variants (`divalproex`, `valproic`, `ciclosporin`).
- **Human-in-the-Loop Verification:** Photo OCR always stops at a Verify screen before lookup; any item with `legible === false` or `conf < 0.75` is flagged **Needs Manual Check**.

---

## Stateless Privacy & ₹0/Month Architecture

```mermaid
flowchart LR
  User["User Browser (React 19 PWA)"] -->|"1. Search by brand (zero AI quota)"| PagesAPI["Cloudflare Pages Functions (Hono)"]
  User -->|"2. Photo -> EXIF Strip, 1024px resize & Patient/Doctor Blackout Canvas"| Redact["Client-Side Privacy Shield"]
  Redact -->|"Redacted bytes + Turnstile token"| PagesAPI
  PagesAPI -->|"In-RAM OCR (12 RPM + 8/hr hashed-IP guard)"| Gemini["Gemini API Free Tier (v1 Launch)"]
  PagesAPI -->|"Indexed 5-tuple lookup (Zero user storage)"| D1["Cloudflare D1 (SQLite)"]
  User -->|"3. Offline PIN-2 Shard + Haversine in RAM"| Kendra["Static JSON Shards + Leaflet OSM"]
```

### Tech Stack
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, `vite-plugin-pwa`, Leaflet + OpenStreetMap, English / Hindi (`en` / `hi`) i18n, synchronized warm linen-beige palette.
- **Edge API:** Cloudflare Pages Functions + Hono (`functions/api/[[route]].ts`) + Zod validation (`functions/routes/`).
- **Database:** Cloudflare D1 (`db/schema.sql`), seeded for dev/eval via `db/seed_sample.sql` and scalable via chunked ETL (`etl/build_d1_sql.py`).
- **OCR Extraction (v1 Free Tier):** `@google/genai` configured for zero-cost Google AI Studio Free Tier keys with automatic multi-model fallback (`gemini-3.5-flash-lite` -> `gemini-2.5-flash-lite` -> `gemini-2.5-flash`), plus immediate 1-click manual entry fallback if free quota is exhausted (`429`) or unconfigured (`503`).
- **Bot & Quota Defense:** Cloudflare Turnstile (`functions/lib/turnstile.ts`), SHA-256 hashed-IP sliding window (`8 scans/hour`), and global free-tier RPM burst guard (`12 RPM`).
- **Geospatial Engine:** 2-digit PIN static JSON shards under `public/data/kendras/` + regional centroid fallback (`src/lib/geo.ts`), keeping GPS coordinates and PIN codes strictly in browser RAM.

---

## Evaluation Benchmark Scorecard

Evaluated automatically via `npm run benchmark` ([eval/run_benchmark.ts](eval/run_benchmark.ts)) across **80 ground-truth cases** ([eval/benchmark_cases.json](eval/benchmark_cases.json)) executed through `POST /api/lookup` against in-memory SQLite + B-tree indexes:

| Metric | Result | Target | Status |
| :--- | :--- | :--- | :--- |
| Benchmark Cases Passed | 80 / 80 (100.0%) | 100.0% | PASS |
| 5-Tuple Canonical Key Accuracy | 80 / 80 (100.0%) | 100.0% | PASS |
| **Exact-Match Precision** | 54 / 54 (**100.0%**) | 100.0% | PASS |
| **Unsafe Substitution Rate** | 0 / 80 (**0.0%**) | **0.0%** | PASS |
| **NTI Detection Recall** | 18 / 18 (**100.0%**) | 100.0% | PASS |
| **CDSCO Banned FDC Recall** | 5 / 5 (**100.0%**) | 100.0% | PASS |
| NPPA Ceiling Check Accuracy | 24 / 24 (100.0%) | 100.0% | PASS |
| Runtime | 132 ms (in-memory SQLite + B-tree indexes) | < 2000 ms | PASS |

The CI pipeline ([.github/workflows/ci.yml](.github/workflows/ci.yml)) exits non-zero if `unsafeSubstitutions > 0`, `exactMatchFP > 0`, or NTI / CDSCO recall drops below `100%`.

---

## DPDP Act 2023 & Regulatory Compliance Design

- **Zero Server Storage:** Prescription images, OCR outputs, selected medicines, and user GPS/PIN lookups are never persisted to D1, KV, R2, or logs. Client IP addresses are hashed with SHA-256 solely in memory/cache for rate limiting.
- **Client-Side Redaction First:** Before upload, `imagePrep.ts` strips EXIF/GPS metadata via Canvas re-encoding (`max 1024px` JPEG) and `RedactCanvas.tsx` prompts users to black out patient/doctor identifiers.
- **Explicit 18+ Free-Tier DPDP Consent:** Photo upload is gated behind an 18+ informational consent checkbox explicitly disclosing that redacted pixels are processed via Google Gemini API Free Tier (where Google's Free Tier terms govern API input handling, while SaltLens servers retain nothing). Searching by brand name works immediately with zero upload and zero AI calls.
- **Clean Public Data Sourcing:** Built exclusively for official public catalogs (PMBI Product & MRP Catalog, PMBI Kendra Directory, NPPA DPCO 2013 Ceilings, CDSCO Section 26A Gazettes) and openly licensed Indian brand datasets. Contains no e-pharmacy scrapers, ads, trackers, or affiliate links.

---

## Local Development

### Prerequisites
- Node.js `>= 24` (`node:sqlite` built-in used by tests & benchmark)
- Python `>= 3.11` with `pytest` (`pip install -r etl/requirements.txt`)

### 1. Configure Environment (Free Tier v1)
Copy `.dev.vars.example` to `.dev.vars` and optionally add a zero-cost Google AI Studio key (`https://aistudio.google.com/apikey`):

```ini
ENVIRONMENT=local
GEMINI_API_KEY=your-gemini-free-tier-api-key
GEMINI_MODEL=gemini-3.5-flash-lite
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
```

> **Note:** Even without `GEMINI_API_KEY` set, manual brand search, 4-in-1 reports, Counter Slip export, and Kendra lookup all work end-to-end.

### 2. Install & Verify All Checks

```bash
npm ci
pip install -r etl/requirements.txt

npm run typecheck
npm test
python -m pytest
npm run benchmark
npm run build
```

### 3. Run Local Dev Server
- Frontend + Vite HMR: `npm run dev`
- Full Cloudflare Pages Functions preview: `npm run dev:pages`

---

## ETL Pipeline (Full Catalog Import)

Place public CSVs (`pmbi_products.csv`, `branded_medicines.csv`, `nppa_ceilings.csv`, `cdsco_banned_fdcs.csv`, `pmbi_kendras.csv`) under `etl/raw/` and run:

```bash
# Build chunked D1 SQL batches (<= 5,000 statements per file)
python -m etl.build_d1_sql --raw-dir etl/raw --out-dir etl/out/sql

# Shard PMBI Kendras into 2-digit PIN JSON files + centroids.json
python -m etl.shard_kendras --input etl/raw/pmbi_kendras.csv --out-dir public/data/kendras
```

---

## Deployment Roadmap

### v1 Launch (Free Tier - Current)
1. **Claim Pages Project:** Create a Cloudflare Pages project (`saltlens` -> `saltlens.pages.dev`).
2. **Create & Bind D1:** Run `npx wrangler d1 create saltlens-db`, set `database_id` in [wrangler.jsonc](wrangler.jsonc), apply `db/schema.sql` and data SQL chunks, and bind `DB` in Cloudflare Pages Settings -> Functions.
3. **Configure Secrets:** Add your free Google AI Studio `GEMINI_API_KEY` and Cloudflare Turnstile `TURNSTILE_SECRET_KEY` as **Encrypted Secrets** in Cloudflare Pages Settings -> Environment Variables (and set `TURNSTILE_SITE_KEY` / `DATA_AS_ON_DATE` in `wrangler.jsonc`).
4. **Deploy:** Run `npm run build && npx wrangler pages deploy dist --project-name=saltlens`.

### v2 Upgrade (Paid Tier 1 Gemini API)
When upgrading from Free Tier launch to Paid Tier 1 in v2:
1. Replace `GEMINI_API_KEY` in Cloudflare Pages Encrypted Secrets with a Paid Tier 1 key (no pipeline changes needed).
2. Raise or remove `GLOBAL_FREE_TIER_RPM = 12` in `functions/lib/ratelimit.ts`.
3. Update the Free Tier DPDP disclosure copy in `src/i18n/en.json` and `src/i18n/hi.json` plus error strings in `functions/lib/gemini.ts` / `functions/routes/extract.ts`.
