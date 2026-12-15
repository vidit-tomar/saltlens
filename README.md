# SaltLens

Compare Indian private-brand medicine MRPs against Jan Aushadhi (PMBI) generic equivalents and locate nearby Kendras.

Live App: https://saltlens.pages.dev

---

## Overview

SaltLens is an independent, non-commercial, stateless public medicine price transparency PWA for India. Patients can search medicines by brand name or scan a redacted prescription photo to compare 30-unit retail MRPs against official Pradhan Mantri Bhartiya Janaushadhi Pariyojana (PMBJP / PMBI) generics and cheaper exact-salt branded alternatives, then locate nearby Jan Aushadhi Kendras client-side.

---

## Key Features

- **Privacy-First Prescription OCR:** Client-side EXIF/GPS stripping (`max 1024px` JPEG in browser RAM), interactive Canvas PII blackout before upload, Cloudflare Turnstile verification, and structured extraction via Google Gemini 3.5 Flash-Lite with zero server storage.
- **Deterministic 5-Tuple Salt Matching:** Exact canonical matching on `(salts, ester, strength, release, form)` across mirrored Python and TypeScript normalizers so immediate-release (`IR`), sustained-release (`SR`), salt esters, and dosage forms are never confused.
- **Narrow Therapeutic Index (NTI) Alerts:** Automatic high-visibility clinical safety lock across 11 NTI molecules (such as `levothyroxine`, `warfarin`, `phenytoin`, and `carbamazepine`) requiring doctor sign-off before switching brands.
- **Standardized 30-Unit Cost Comparison & Counter Slip:** Side-by-side 30-tablet/unit price comparisons with `Nx cheaper` multipliers plus an exportable PNG / WhatsApp / printable Pharmacist Counter Slip featuring PMBI drug codes and authenticity checks.
- **Standalone & Report Jan Aushadhi Kendra Locator:** Client-side 6-digit PIN and browser GPS Haversine lookup across static 2-digit PIN JSON shards (`public/data/kendras/`), prioritizing exact-PIN stores first followed by neighboring stores within 15 km.

---

## Architecture & Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, `vite-plugin-pwa` (EN / हिंदी UI) |
| **Edge API** | Cloudflare Pages Functions + Hono (`/api/search`, `/api/extract`, `/api/lookup`, `/api/config`, `/api/health`) |
| **Database** | Cloudflare D1 (SQLite) with indexed B-tree lookups across ~2,453 PMBI generics and Indian branded medicines |
| **Kendra Directory** | Static 2-digit PIN JSON shards (`public/data/kendras/*.json` + `pins/*.json` + `centroids.json`) queried strictly in browser RAM |
| **Data Pipeline** | Python (`pdfplumber`, `pytest`) for PDF extraction, 5-tuple normalization, D1 SQL batch generation, and PIN sharding |

---

## Project Structure

```text
Salt Lens/
├── db/                     # D1 SQLite schema (schema.sql) and sample seed (seed_sample.sql)
├── etl/                    # Python PDF parser, 5-tuple normalizer, D1 SQL builder, and Kendra sharder
├── functions/api/          # Cloudflare Pages Functions Hono API router and handlers
├── public/data/kendras/    # Tracked static PIN2 Kendra JSON shards, centroids.json, and pins/ lookup
└── src/                    # React 19 frontend, privacy redaction canvas, i18n, and geo engine
```

---

## Local Development

### Prerequisites
- **Node.js 20+** (Node 24+ recommended for built-in `node:sqlite` tests)
- **Python 3.11+** (with `pip install -r etl/requirements.txt`)
- **Wrangler** (via `npx wrangler` dev dependency)

### Setup & Run

1. **Install dependencies:**
   ```bash
   npm install
   pip install -r etl/requirements.txt
   ```

2. **Configure local environment variables:**
   Copy `.dev.vars.example` to `.dev.vars` and optionally set a Google AI Studio key (`GEMINI_API_KEY`) for OCR extraction:
   ```bash
   cp .dev.vars.example .dev.vars
   ```

3. **Initialize local D1 database:**
   ```bash
   npx wrangler d1 execute saltlens-db --local --file=db/schema.sql
   npx wrangler d1 execute saltlens-db --local --file=db/seed_sample.sql
   ```

4. **Build and serve locally:**
   ```bash
   npm run build
   npx wrangler pages dev dist
   ```

5. **Run automated checks:**
   ```bash
   npm test
   python -m pytest
   ```

---

## Data Sources & Disclaimer

- **Data Sources:** Generic compositions, drug codes, MRPs, and store directories are derived from public PMBI (Pharmaceuticals & Medical Devices Bureau of India / Jan Aushadhi) catalogs, paired with open Indian brand datasets and postal PIN coordinates.
- **Price Estimates:** Branded MRPs shown in catalog results are reference estimates and should be verified against the printed MRP on the physical medicine strip or pharmacy bill.
- **Medical & Legal Disclaimer (Rule 65, Drugs & Cosmetics Rules, 1945):** SaltLens is an independent, non-commercial informational utility and is not affiliated with PMBI or Jan Aushadhi. It does not provide medical advice, diagnosis, or prescription substitution recommendations. Never switch medicines, strengths, or release profiles without confirmation from a qualified doctor or licensed pharmacist.

---

## License

Licensed under the [MIT License](./LICENSE).
